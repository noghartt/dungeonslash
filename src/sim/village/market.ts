/**
 * The Pale Market's flea board and its price memory (ADR 0032, docs/systems/world.md §6.2). Single-player, so the
 * "players" are a simulated crowd that reacts to the hero:
 *
 * - **Pressure** per item base, in percent points (−50 … +20): trades are counted in `pending` during a visit
 *   (a sale −1, a purchase of a non-staple +1) and folded in at the restock: the old pressure halves toward 0, then
 *   `PRESSURE_STEP` × pending is added. Prices therefore never move inside one visit (no pump-and-dump) and a save
 *   that never traded is at pressure 0, where every price is exactly what it was before this module existed.
 * - **Merchants** read it: they pay `sellPct × (100 + p) %` and sell at `buyPct × (100 + max(0, p)) %`: a glut makes
 *   them pay less, never sell below their list price (a floor that keeps "buy cheap in a glut" from being a loop);
 *   a shop's common staples (rations, the basic kit) always sell at list.
 * - **Fair value** on the flea board = `FLEA_FAIR_PCT` % of the item's value × (100 + p) %. Listing costs a fee that
 *   grows with the fourth power of ask / fair (Tarkov-like); at the restock every listing is bought with a chance read
 *   from `SALE_CURVE` at ask / (fair × demand premium), rolled from a label seed. Income is income: it is banked
 *   through `bankGold`, so half of it pays a death debt (ADR 0007 addendum).
 *
 * No arbitrage: the cheapest a merchant sells at is value × (1 − 25 %) (the best price modifier in the game is
 * −12 %), the highest fair value is 0.55 × 1.2 = 0.66 × value, and the fee outgrows the expected gain of any
 * overpricing (`market.test.ts` checks the bound over every base and a simulated buy-list loop).
 */
import { hashSeed, rngFrom, seedRng } from '../../core/rng';
import { clamp } from '../../core/math';
import { RARITIES } from '../../data/ids';
import type { ItemBaseId, Rarity } from '../../data/ids';
import { findAffix } from '../../data/affixes';
import { findItemBase as findBase, findRelic } from '../../data/items';
import { findItem, discard, placeInStash } from '../inventory';
import { itemName, itemValue } from '../items';
import type { AffixId, RelicId, FleaListing, FleaSaleNotice, GameState, InstanceId, ItemInstance, MarketState, Result } from '../types';
import { bankGold } from './coins';
import { findItemBase } from './registry';
import { fail, ok, transact } from './util';

export const PRESSURE_STEP = 8;
export const PRESSURE_MIN = -50;
export const PRESSURE_MAX = 20;
/** Points of history kept per base. */
export const HISTORY_LEN = 8;
export const MAX_LISTINGS = 12;
/** Fair value on the flea board, % of `itemValue` (merchants pay 25–45 %). */
export const FLEA_FAIR_PCT = 55;
/** Highest asking price, × fair. */
export const MAX_ASK_RATIO = 3;
/** Fee = FEE_BASE_PCT % of fair × (ask / fair)^FEE_EXP, at least 1. */
export const FEE_BASE_PCT = 4;
export const FEE_EXP = 4;
/** The price buttons of the listing flow: −20 %, fair, +20 %, +50 %. */
export const ASK_PRESETS = [80, 100, 120, 150] as const;
/** Buyers' chance per restock by ask / fair (linear between the points; 0 beyond the last). */
export const SALE_CURVE: readonly (readonly [number, number])[] = [
  [0.5, 0.98],
  [0.8, 0.9],
  [1.0, 0.55],
  [1.2, 0.36],
  [1.5, 0.2],
  [2.0, 0.06],
  [2.5, 0],
];
/** Demand premium by rarity (ask is divided by it before the curve); a set piece counts at least `SET_PREMIUM`. */
export const RARITY_PREMIUM: Record<Rarity, number> = { common: 1, magic: 1, rare: 1.1, cursed: 0.85, relic: 1.25 };
export const SET_PREMIUM = 1.15;

// --- save validation ------------------------------------------------------------------------------------------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isWhole = (v: unknown): v is number => isNum(v) && Number.isInteger(v) && v >= 0;
const optional = (v: unknown, ok: (x: unknown) => boolean): boolean => v === undefined || ok(v);

/**
 * Why an escrowed item could not be valued or drawn, or null: every field `itemValue`, `itemName`, the icon and the
 * tooltip read (canonical base, rarity, affixes with known ids and tiers, relic, sockets, charges, coating, wear,
 * an empty container grid). There is no general item validator in the save path, so the board checks its own.
 */
export function escrowItemProblem(item: unknown): string | null {
  if (!isObj(item)) return 'not an item';
  if (typeof item['id'] !== 'string' || !item['id']) return 'id';
  if (typeof item['baseId'] !== 'string' || !findBase(item['baseId'])) return 'baseId';
  if (!(RARITIES as readonly unknown[]).includes(item['rarity'])) return 'rarity';
  if (!isNum(item['ilvl'])) return 'ilvl';
  if (!isWhole(item['stack']) || (item['stack'] as number) < 1) return 'stack';
  const affixes = item['affixes'];
  if (!Array.isArray(affixes)) return 'affixes';
  for (const a of affixes) {
    if (!isObj(a) || typeof a['affixId'] !== 'string') return 'affix';
    const def = findAffix(a['affixId'] as AffixId);
    if (!def || !isWhole(a['tier']) || (a['tier'] as number) < 1 || (a['tier'] as number) > def.tiers.length) return 'affix';
    if (!Array.isArray(a['values']) || !a['values'].every(isNum)) return 'affix';
  }
  if (!optional(item['rotated'], (v) => typeof v === 'boolean')) return 'rotated';
  if (!optional(item['name'], (v) => typeof v === 'string')) return 'name';
  if (!optional(item['relicId'], (v) => typeof v === 'string' && !!findRelic(v as RelicId))) return 'relicId';
  if (!optional(item['charges'], isNum)) return 'charges';
  if (!optional(item['sockets'], (v) => Array.isArray(v) && v.every((r) => r === null || (typeof r === 'string' && !!findBase(r))))) return 'sockets';
  if (!optional(item['coating'], (v) => isObj(v) && typeof v['oil'] === 'string' && isNum(v['fightsLeft']))) return 'coating';
  if (!optional(item['wear'], isNum)) return 'wear';
  if (!optional(item['charity'], (v) => typeof v === 'boolean')) return 'charity';
  if (!optional(item['contents'], (v) => isObj(v) && Array.isArray(v['items']) && v['items'].length === 0)) return 'contents';
  return null;
}

/**
 * Problems of a stored `VillageState.market` (the app's save validator calls it; `undefined` is fine: an old save or
 * an untouched market). Checks every shape the sim and the UI read, so a malformed import is refused, not crashed on.
 */
export function marketProblems(m: unknown): string[] {
  if (m === undefined) return [];
  if (!isObj(m)) return ['village.market malformed'];
  const out: string[] = [];
  for (const key of ['pressure', 'pending'] as const) {
    const rec = m[key];
    if (rec !== undefined && (!isObj(rec) || !Object.values(rec).every(isNum))) out.push(`village.market.${key} malformed`);
  }
  const history = m['history'];
  if (history !== undefined && (!isObj(history) || !Object.values(history).every((h) => Array.isArray(h) && h.every(isNum)))) out.push('village.market.history malformed');
  const list = m['listings'];
  if (list !== undefined) {
    const okListing = (l: unknown): boolean =>
      isObj(l) &&
      typeof l['id'] === 'string' &&
      escrowItemProblem(l['item']) === null &&
      (l['item'] as Record<string, unknown>)['id'] === l['id'] &&
      isWhole(l['ask']) &&
      isWhole(l['fee']) &&
      isWhole(l['listedAt']) &&
      (l['status'] === 'listed' || l['status'] === 'unsold');
    if (!Array.isArray(list) || list.length > MAX_LISTINGS || !list.every(okListing)) out.push('village.market.listings malformed');
  }
  const report = m['report'];
  if (report !== undefined) {
    const okLine = (x: unknown): boolean =>
      isObj(x) && typeof x['baseId'] === 'string' && typeof x['name'] === 'string' && typeof x['rarity'] === 'string' && isWhole(x['stack']) && isWhole(x['price']) && isWhole(x['repaid']) && isWhole(x['banked']);
    if (
      !isObj(report) ||
      !isWhole(report['expedition']) ||
      !isWhole(report['unsold']) ||
      !Array.isArray(report['sold']) ||
      !report['sold'].every(okLine) ||
      (report['seen'] !== undefined && typeof report['seen'] !== 'boolean')
    )
      out.push('village.market.report malformed');
  }
  return out;
}

// --- pressure ------------------------------------------------------------------------------------------------------

/** The market as stored (read only; never creates it). */
export function marketOf(state: GameState): MarketState {
  return state.village.market ?? {};
}

function ensureMarket(state: GameState): MarketState {
  if (!state.village.market) state.village.market = {};
  return state.village.market;
}

/** Pressure of a base in percent points (0 when untouched), clamped to the legal range. */
export function marketPressure(state: GameState, baseId: ItemBaseId): number {
  const p = state.village.market?.pressure?.[baseId] ?? 0;
  return Number.isFinite(p) ? clamp(Math.trunc(p), PRESSURE_MIN, PRESSURE_MAX) : 0;
}

/** Money and charity are not traded goods: they have no pressure. */
function tracked(item: ItemInstance): boolean {
  if (item.charity) return false;
  const base = findItemBase(item.baseId);
  return !!base && base.kind !== 'currency';
}

/** Count a trade of `item` for the next restock: `dir` −1 a sale (supply), +1 a purchase (demand). True if counted. */
export function recordTrade(state: GameState, item: ItemInstance, dir: 1 | -1): boolean {
  if (!tracked(item)) return false;
  const m = ensureMarket(state);
  const pending = (m.pending ??= {});
  const n = (pending[item.baseId] ?? 0) + dir;
  if (n === 0) delete pending[item.baseId];
  else pending[item.baseId] = n;
  return true;
}

/** `value × pct / 100 × (100 + p) / 100`, with the exact pre-market arithmetic at p = 0. */
export function pressured(valueTimesPct: number, p: number): number {
  return p === 0 ? valueTimesPct / 100 : (valueTimesPct * (100 + p)) / 10000;
}

/** Fold the visit's trades into the pressure (old pressure halves toward 0) and append the trend points. */
export function foldPressure(state: GameState): void {
  const m = state.village.market;
  if (!m) return;
  const pressure = m.pressure ?? {};
  const pending = m.pending ?? {};
  const history = m.history ?? {};
  const bases = new Set<ItemBaseId>([...(Object.keys(pressure) as ItemBaseId[]), ...(Object.keys(pending) as ItemBaseId[]), ...(Object.keys(history) as ItemBaseId[])]);
  const next: Partial<Record<ItemBaseId, number>> = {};
  const hist: Partial<Record<ItemBaseId, number[]>> = {};
  for (const id of [...bases].sort()) {
    const old = marketPressure(state, id);
    const p = clamp(Math.trunc(old / 2) + PRESSURE_STEP * (pending[id] ?? 0), PRESSURE_MIN, PRESSURE_MAX);
    if (p !== 0) next[id] = p;
    const h = [...(history[id] ?? []), p].slice(-HISTORY_LEN);
    // a base whose remembered points are all neutral is forgotten
    if (h.some((x) => x !== 0)) hist[id] = h;
  }
  if (Object.keys(next).length) m.pressure = next;
  else delete m.pressure;
  if (Object.keys(hist).length) m.history = hist;
  else delete m.history;
  delete m.pending;
}

/** The trend of a base at the market: current pressure, its remembered points (oldest first) and the direction. */
export function priceTrend(state: GameState, baseId: ItemBaseId): { pressure: number; history: number[]; dir: -1 | 0 | 1 } {
  const pressure = marketPressure(state, baseId);
  const history = [...(state.village.market?.history?.[baseId] ?? [])];
  const prev = history.length >= 2 ? (history[history.length - 2] as number) : 0;
  const dir = pressure > prev ? 1 : pressure < prev ? -1 : 0;
  return { pressure, history, dir };
}

// --- the flea board ---------------------------------------------------------------------------------------------

/** Fair value of the whole stack on the flea board (whole gold, at least 1). */
export function fairValue(state: GameState, item: ItemInstance): number {
  return Math.max(1, Math.round(pressured(itemValue(item) * FLEA_FAIR_PCT, marketPressure(state, item.baseId))));
}

/** Listing fee for an asking price against a fair value. */
export function listingFee(fair: number, ask: number): number {
  const r = ask / Math.max(1, fair);
  return Math.max(1, Math.ceil((fair * FEE_BASE_PCT * r ** FEE_EXP) / 100));
}

/** Demand premium of an item: rarity, a set piece at least SET_PREMIUM (cursed stays unloved). */
export function demandPremium(item: ItemInstance): number {
  const r = RARITY_PREMIUM[item.rarity] ?? 1;
  return findItemBase(item.baseId)?.set && item.rarity !== 'cursed' ? Math.max(r, SET_PREMIUM) : r;
}

/** Chance per restock that a buyer takes the listing, from the curve at the effective ratio. */
export function curveChance(ratio: number): number {
  const first = SALE_CURVE[0] as readonly [number, number];
  if (!(ratio > first[0])) return first[1];
  for (let i = 1; i < SALE_CURVE.length; i++) {
    const [x1, y1] = SALE_CURVE[i] as readonly [number, number];
    const [x0, y0] = SALE_CURVE[i - 1] as readonly [number, number];
    if (ratio <= x1) return y0 + ((y1 - y0) * (ratio - x0)) / (x1 - x0);
  }
  return 0;
}

export function saleChance(item: ItemInstance, ask: number, fair: number): number {
  return curveChance(ask / Math.max(1, fair) / demandPremium(item));
}

/** What the listing flow shows for an asking price. */
export interface ListingQuote {
  fair: number;
  ask: number;
  fee: number;
  chance: number;
  maxAsk: number;
}

export function maxAsk(fair: number): number {
  return Math.max(1, Math.floor(fair * MAX_ASK_RATIO));
}

export function quoteListing(state: GameState, item: ItemInstance, ask: number): ListingQuote {
  const fair = fairValue(state, item);
  return { fair, ask, fee: listingFee(fair, ask), chance: saleChance(item, ask, fair), maxAsk: maxAsk(fair) };
}

/** Asking price of a preset (% of fair), whole gold, within the legal range. */
export function presetAsk(fair: number, pct: number): number {
  return clamp(Math.round((fair * pct) / 100), 1, maxAsk(fair));
}

/** The board's listings the sim can value (an unreadable one from a hand-edited save is left out, then dropped). */
export function listings(state: GameState): readonly FleaListing[] {
  const all = state.village.market?.listings ?? [];
  return all.every((l) => escrowItemProblem(l.item) === null) ? all : all.filter((l) => escrowItemProblem(l.item) === null);
}

/** Is the item somewhere in the stash (nested containers in it included)? */
function inStash(state: GameState, itemId: InstanceId, depth = 0): boolean {
  const found = findItem(state, itemId);
  if (!found || found.location.kind !== 'grid' || depth > 8) return false;
  if (found.location.gridId === 'stash') return true;
  const holder = /^item:(.+)$/.exec(found.location.gridId)?.[1];
  return !!holder && inStash(state, holder, depth + 1);
}

/** Why this item cannot go on the board right now, or null. */
export function listingProblem(state: GameState, itemId: InstanceId): Result | null {
  if (state.run) return fail('not_in_village');
  if (!state.hero) return fail('invalid', 'no hero');
  const found = findItem(state, itemId);
  if (!found) return fail('not_found');
  if (!inStash(state, itemId)) return fail('unavailable', 'only what lies in the Vault can be listed');
  const item = found.item;
  if (!tracked(item)) return fail('unavailable', item.charity ? 'nobody pays for charity' : 'coin is not for sale');
  if (item.contents && item.contents.items.length > 0) return fail('invalid', 'empty it first');
  if (listings(state).length >= MAX_LISTINGS) return fail('unavailable', `at most ${MAX_LISTINGS} listings`);
  return null;
}

function validAsk(ask: number, fair: number): boolean {
  return Number.isSafeInteger(ask) && ask >= 1 && ask <= maxAsk(fair);
}

/** Put a stash item on the flea board at `ask` gold (the whole stack); pays the fee from banked gold. */
export function listItem(state: GameState, itemId: InstanceId, ask: number): Result<{ listingId: InstanceId; fee: number }> {
  const problem = listingProblem(state, itemId);
  if (problem) return problem as Result<never>;
  return transact(state, (draft) => {
    const item = findItem(draft, itemId)!.item;
    const fair = fairValue(draft, item);
    if (!validAsk(ask, fair)) return fail('invalid', `ask between 1 and ${maxAsk(fair)} gold`);
    const fee = listingFee(fair, ask);
    if (draft.village.gold < fee) return fail('not_enough_gold');
    const r = discard(draft, itemId);
    if (!r.ok) return r as Result<never>;
    draft.village.gold -= fee;
    delete item.foundThisRun;
    delete item.foundUnits;
    const m = ensureMarket(draft);
    (m.listings ??= []).push({ id: item.id, item, ask, fee, listedAt: draft.meta.expeditions, status: 'listed' });
    return ok({ listingId: item.id, fee });
  });
}

/** Take a listing back into the stash (the fee is not refunded); returns the id of the stack it ended in. */
export function withdrawListing(state: GameState, listingId: InstanceId): Result<{ itemId: InstanceId }> {
  if (state.run) return fail('not_in_village');
  const list = state.village.market?.listings ?? [];
  const index = list.findIndex((l) => l.id === listingId);
  if (index < 0) return fail('not_found');
  if (escrowItemProblem(list[index]?.item) !== null) return fail('invalid', 'that listing is unreadable');
  return transact(state, (draft) => {
    const m = draft.village.market as MarketState;
    const l = (m.listings as FleaListing[])[index] as FleaListing;
    (m.listings as FleaListing[]).splice(index, 1);
    if (!m.listings?.length) delete m.listings;
    // merges and splits like any stow (a purse-sized stack comes back as Vault-sized stacks with fresh ids)
    const placed = placeInStash(draft, l.item);
    if (!placed.ok) return fail('no_space', 'no room in the Vault');
    return ok({ itemId: placed.value.itemId });
  });
}

/** Put an unsold (or still listed) listing up again at a new price: a new fee. */
export function relistListing(state: GameState, listingId: InstanceId, ask: number): Result<{ fee: number }> {
  if (state.run) return fail('not_in_village');
  const l = (state.village.market?.listings ?? []).find((x) => x.id === listingId);
  if (!l) return fail('not_found');
  if (escrowItemProblem(l.item) !== null) return fail('invalid', 'that listing is unreadable');
  return transact(state, (draft) => {
    const m = draft.village.market as MarketState;
    const cur = (m.listings as FleaListing[]).find((x) => x.id === listingId) as FleaListing;
    const fair = fairValue(draft, cur.item);
    if (!validAsk(ask, fair)) return fail('invalid', `ask between 1 and ${maxAsk(fair)} gold`);
    const fee = listingFee(fair, ask);
    if (draft.village.gold < fee) return fail('not_enough_gold');
    draft.village.gold -= fee;
    cur.ask = ask;
    cur.fee = fee;
    cur.status = 'listed';
    cur.listedAt = draft.meta.expeditions;
    return ok({ fee });
  });
}

/** The player read the "sold while you were away" notice. */
export function dismissMarketReport(state: GameState): Result {
  const r = state.village.market?.report;
  if (!r) return fail('not_found');
  r.seen = true;
  return ok(undefined);
}

/**
 * Time passes (called by `restockShops`, i.e. after every expedition): buyers visit every `listed` listing, then
 * the visit's trades fold into the pressure. A sale is banked through `bankGold` (debt share first) and counted
 * as supply; a listing nobody bought turns `unsold`.
 */
export function tickMarket(state: GameState): void {
  const m = state.village.market;
  if (!m) return;
  // a listing whose item cannot be valued (a hand-edited save) is dropped, never crashed on
  if (m.listings) {
    const sound = m.listings.filter((l) => escrowItemProblem(l.item) === null);
    if (sound.length !== m.listings.length) {
      if (sound.length) m.listings = sound;
      else delete m.listings;
    }
  }
  const active = (m.listings ?? []).filter((l) => l.status === 'listed');
  if (active.length) {
    const sold: FleaSaleNotice[] = [];
    let unsold = 0;
    const keep: FleaListing[] = [];
    for (const l of m.listings ?? []) {
      if (l.status !== 'listed') {
        keep.push(l);
        continue;
      }
      const chance = saleChance(l.item, l.ask, fairValue(state, l.item));
      const rng = rngFrom(seedRng(hashSeed(state.seed, 'village', 'flea', state.meta.expeditions, l.id)));
      if (rng.chance(chance)) {
        const r = bankGold(state, l.ask, undefined, null);
        recordTrade(state, l.item, -1);
        sold.push({ baseId: l.item.baseId, name: itemName(l.item), rarity: l.item.rarity, stack: l.item.stack, price: l.ask, repaid: r.repaid, banked: r.banked });
      } else {
        unsold += 1;
        keep.push({ ...l, status: 'unsold' });
      }
    }
    if (keep.length) m.listings = keep;
    else delete m.listings;
    m.report = { expedition: state.meta.expeditions, sold, unsold };
  }
  foldPressure(state);
}
