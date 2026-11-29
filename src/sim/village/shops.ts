/**
 * Shops: stock, prices, buy / sell / buyback (GDD §10, §9.3 peddler). Tables in docs/systems/world.md "Economy".
 *
 * - Offers store the shop's list price (no hero modifiers); `buyPrice` adds the hero's `priceMod`.
 * - Unlimited staples (stock −1) are created fresh on each purchase; limited stock is handed over as the very
 *   instance on offer (affixes and all) when the last unit goes, otherwise fresh units are created.
 * - Village shops trade in banked gold and only while no run is active; the peddler trades in carried
 *   `gold_coins` and only inside its merchant room.
 */
import { rngFrom } from '../../core/rng';
import { clamp } from '../../core/math';
import { DEBT_PRICE_PCT, type ItemBaseId, type Rarity, type ShopId } from '../../data/ids';
import { bankGold } from './coins';
import { marketPressure, pressured, recordTrade, tickMarket } from './market';
import { getShop, SHOP_DEFS } from '../../data/shops';
import { createItem, generateItem, itemValue } from '../items';
import { autoPlace, canAccess, carriedItems, canPlaceInGrid, consumeItems, countItems, discard, findGrid, findItem, placeInGrid, stow } from '../inventory';
import { computeStats } from '../stats';
import type { GameState, GenContext, InstanceId, ItemBaseDef, ItemInstance, ItemLocation, ItemTarget, Result, ShopDef, ShopOffer, ShopState } from '../types';
import { findItemBase, itemBaseList } from './registry';
import { fail, ok, transact, villageCtx, villageTier } from './util';

export const BUYBACK_LIMIT = 12;

/** Rarity weights of a stock entry at a tier: magic +15% and rare +30% per tier above 1. */
export function rarityWeights(base: Partial<Record<Rarity, number>> | undefined, tier: number): Partial<Record<Rarity, number>> {
  if (!base) return { common: 1 };
  const t = Math.max(0, tier - 1);
  return {
    common: base.common ?? 0,
    magic: (base.magic ?? 0) * (1 + 0.15 * t),
    rare: (base.rare ?? 0) * (1 + 0.3 * t),
    cursed: base.cursed ?? 0,
  };
}

function candidates(entry: ShopDef['stock'][number], depth: number): ItemBaseDef[] {
  const out: ItemBaseDef[] = [];
  for (const id of entry.baseIds ?? []) {
    const b = findItemBase(id);
    if (b && (b.minIlvl ?? 1) <= Math.max(depth, 1)) out.push(b);
  }
  if (entry.kinds) for (const b of itemBaseList()) if (entry.kinds.includes(b.kind) && b.dropWeight > 0 && (b.minIlvl ?? 1) <= depth && !out.includes(b)) out.push(b);
  return out;
}

/** List price of one unit (no hero modifiers): value × buyPct, at least 1. */
export function listPrice(def: ShopDef, item: ItemInstance): number {
  return Math.max(1, Math.ceil((itemValue({ ...item, stack: 1 }) * def.buyPct) / 100));
}

/**
 * R4a (#709): the market always sells the cheapest base of every weapon type and of every armour slot, derived from
 * the item data (so a new base never breaks the rule); a class whose only base drops deeper (the scythe) is sold too,
 * at that base's item level.
 */
export function cheapestPerClass(): ItemBaseId[] {
  const best = new Map<string, ItemBaseDef>();
  for (const b of itemBaseList()) {
    const key = b.weapon ? `weapon:${b.weapon.type}` : b.armor && b.slots?.[0] ? `armor:${b.slots[0]}` : null;
    if (!key) continue;
    const cur = best.get(key);
    if (!cur || b.value < cur.value || (b.value === cur.value && b.id < cur.id)) best.set(key, b);
  }
  return [...best.values()].map((b) => b.id).sort();
}

export function stockShop(shopId: ShopId, ctx: GenContext, opts: { depth: number; expedition: number }): ShopState {
  const def = getShop(shopId);
  const rng = rngFrom(ctx.rng);
  const depth = clamp(Math.floor(opts.depth), 1, 99);
  const offers: ShopOffer[] = [];
  const staples = shopId === 'market' ? [...new Set([...def.staples, ...cheapestPerClass()])] : def.staples;
  for (const id of staples) {
    const base = findItemBase(id);
    if (!base) continue;
    // a base that only drops from a deeper level (war_scythe) is sold at its own item level
    const item = createItem(id, ctx, { count: 1, ilvl: Math.max(1, base.minIlvl ?? 1) });
    offers.push({ item, price: listPrice(def, item), stock: -1 });
  }
  for (const entry of def.stock) {
    const pool = candidates(entry, depth);
    if (pool.length === 0) continue;
    const n = rng.int(entry.count[0], entry.count[1]) + (depth >= 3 && entry.count[1] > 1 ? 1 : 0);
    const weights = rarityWeights(entry.rarities, depth);
    for (let i = 0; i < n; i++) {
      const base = rng.weighted(pool, (b) => Math.max(1, b.dropWeight));
      if (base.maxStack > 1) {
        const existing = offers.find((o) => o.stock > 0 && o.item.baseId === base.id);
        const units = rng.int(2, 4);
        if (existing) {
          existing.stock += units;
          continue;
        }
        const item = createItem(base.id, ctx, { count: 1, ilvl: depth });
        offers.push({ item, price: listPrice(def, item), stock: units });
        continue;
      }
      const rarities = Object.entries(weights).filter(([, w]) => (w ?? 0) > 0) as [Rarity, number][];
      const rarity: Rarity = base.canHaveAffixes && rarities.length > 0 ? rng.weighted(rarities, ([, w]) => w)[0] : 'common';
      const item = rarity === 'common' ? createItem(base.id, ctx, { count: 1, ilvl: depth }) : generateItem(base.id, ctx, { ilvl: depth, rarity });
      offers.push({ item, price: listPrice(def, item), stock: 1 });
    }
  }
  return { id: shopId, offers, buyback: [], restockedAt: opts.expedition };
}

export function restockShops(state: GameState): void {
  // time passes on the flea board first (ADR 0032): buyers come, then the visit's trades become prices
  tickMarket(state);
  const ctx = villageCtx(state, 'restock', state.meta.expeditions);
  const depth = villageTier(state);
  for (const def of SHOP_DEFS) {
    if (!def.building) continue;
    state.village.shops[def.id] = stockShop(def.id, ctx, { depth, expedition: state.meta.expeditions });
  }
}

export function getShopState(state: GameState, shopId: ShopId): ShopState | null {
  if (shopId === 'peddler') {
    const d = state.run?.room?.detail;
    return d && d.type === 'merchant' ? d.shop : null;
  }
  return state.village.shops[shopId] ?? null;
}

function heroPriceMod(state: GameState): number {
  return state.hero ? (computeStats(state.hero).stats.priceMod ?? 0) : 0;
}

/**
 * A shop's own common staples (rations, the basic kit) are sold at list whatever the market does, and buying them
 * is not demand (ADR 0032): the guild fixes their price.
 */
let cheapestCache: Set<ItemBaseId> | null = null;

export function isFixedPrice(shopId: ShopId, item: ItemInstance): boolean {
  if (item.rarity !== 'common' || item.affixes.length > 0) return false;
  const def = getShop(shopId);
  return def.staples.includes(item.baseId) || (shopId === 'market' && (cheapestCache ??= new Set(cheapestPerClass())).has(item.baseId));
}

/** List price under market pressure: a glut never makes a merchant sell below list (ADR 0032). */
function pressuredListPrice(state: GameState, shopId: ShopId, item: ItemInstance): number {
  const def = getShop(shopId);
  const p = isFixedPrice(shopId, item) ? 0 : Math.max(0, marketPressure(state, item.baseId));
  if (p === 0) return listPrice(def, item);
  return Math.max(1, Math.ceil(pressured(itemValue({ ...item, stack: 1 }) * def.buyPct, p)));
}

export function buyPrice(state: GameState, shopId: ShopId, item: ItemInstance): number {
  const mod = clamp(heroPriceMod(state), -75, 300);
  // in debt to the Gravedigger, the village charges more (contract-4); the peddler does not care
  const debt = shopId !== 'peddler' && (state.village.debt ?? 0) > 0 ? DEBT_PRICE_PCT : 0;
  return Math.max(1, Math.ceil(pressuredListPrice(state, shopId, item) * (1 + mod / 100) * (1 + debt / 100)));
}

function baseKind(item: ItemInstance): ItemBaseDef['kind'] | null {
  return findItemBase(item.baseId)?.kind ?? null;
}

export function shopBuys(def: ShopDef, item: ItemInstance): boolean {
  const kind = baseKind(item);
  if (!kind || kind === 'currency') return false;
  return def.buys === 'all' || (def.buys ?? []).includes(kind);
}

/**
 * What the shop pays for ONE unit of the item (whole gold, at least 1 when it has any value); 0 when it does not buy
 * it. With a state, the market pressure of the base applies (ADR 0032; pressure 0 = the plain price).
 */
export function sellUnitPrice(shopId: ShopId, item: ItemInstance, state?: GameState): number {
  const def = getShop(shopId);
  if (!shopBuys(def, item)) return 0;
  const value = itemValue({ ...item, stack: 1 });
  if (value <= 0) return 0;
  // the Gravedigger's charity is worth nothing to a merchant (contract-8): at most 1 gold a unit
  if (item.charity) return 1;
  const p = state ? marketPressure(state, item.baseId) : 0;
  return Math.max(1, Math.floor(pressured(value * def.sellPct, p)));
}

/** What the shop pays for the whole stack: the unit price × units, so any part of a stack sells pro rata exactly. */
export function sellPrice(state: GameState, shopId: ShopId, item: ItemInstance): number {
  return sellUnitPrice(shopId, item, state) * item.stack;
}

/** Why the player cannot trade with this shop right now, or null. */
export function tradeProblem(state: GameState, shopId: ShopId): Result | null {
  if (!state.hero) return fail('invalid', 'no hero');
  if (shopId === 'peddler') {
    const room = state.run?.room;
    if (!state.run || state.run.status !== 'room' || !room || room.detail.type !== 'merchant') return fail('unavailable', 'no peddler here');
    if (room.phase === 'combat') return fail('in_combat');
    return null;
  }
  if (state.run) return fail('not_in_village');
  if (!state.village.shops[shopId]) return fail('not_found', `shop ${shopId} not stocked`);
  return null;
}

/** Spendable money for this shop: banked gold, or carried coins for the peddler. */
export function purse(state: GameState, shopId: ShopId): number {
  if (shopId === 'peddler') return state.hero ? countItems(state.hero, 'gold_coins') : 0;
  return state.village.gold;
}

function pay(state: GameState, shopId: ShopId, amount: number): Result {
  if (amount <= 0) return ok(undefined);
  if (shopId === 'peddler') return consumeItems(state.hero!, 'gold_coins', amount);
  if (state.village.gold < amount) return fail('not_enough_gold');
  state.village.gold -= amount;
  return ok(undefined);
}

/** Give coins: banked gold, or `gold_coins` stowed on the hero for the peddler. */
function receive(state: GameState, shopId: ShopId, amount: number): Result {
  if (amount <= 0) return ok(undefined);
  if (shopId !== 'peddler') {
    bankGold(state, amount, undefined, null); // sale proceeds pay the debt first (contract-4)
    return ok(undefined);
  }
  const r = giveCoins(state, amount);
  return r.ok ? ok(undefined) : (r as Result);
}

/**
 * Stow `amount` gold_coins on the hero (pockets, belt, backpack, coin purses). Returns the id of a coin stack.
 * INTERNAL: may leave part of the coins placed on `no_space`; callers run inside `transact` (sell, withdraw).
 */
export function giveCoins(state: GameState, amount: number): Result<InstanceId> {
  const hero = state.hero;
  if (!hero) return fail('invalid');
  const max = findItemBase('gold_coins')?.maxStack ?? 9999;
  let left = amount;
  let lastId: InstanceId = '';
  while (left > 0) {
    const n = Math.min(left, max);
    const coins = createItem('gold_coins', villageCtx(state, 'coins', state.ids.next), { count: n });
    const r = stow(hero, coins);
    if (!r.ok) return fail('no_space', 'no room for the coins');
    lastId = coins.id;
    left -= n;
  }
  if (!carriedItems(hero).some((i) => i.id === lastId)) lastId = carriedItems(hero).find((i) => i.baseId === 'gold_coins')?.id ?? lastId;
  return ok(lastId);
}

/** Id of the item at a grid cell (the stack a merge went into). */
function itemAt(state: GameState, location: ItemLocation): InstanceId | null {
  if (location.kind !== 'grid') return null;
  const grid = findGrid(state, location.gridId);
  const p = grid?.items.find((x) => x.x === location.x && x.y === location.y);
  return p ? p.item.id : null;
}

/**
 * Place a newly bought item: at `target` (a grid cell), else stowed on the hero, else (village) in the stash.
 * Every unit must land (a partial merge is `no_space`); returns the id of the item or stack that holds them.
 */
function placeBought(state: GameState, shopId: ShopId, item: ItemInstance, target?: ItemTarget): Result<InstanceId> {
  const id = item.id;
  const resolve = (location: ItemLocation): Result<InstanceId> => {
    if (findItem(state, id)) return ok(id);
    const at = itemAt(state, location);
    return at ? ok(at) : fail('no_space');
  };
  if (target) {
    if (target.kind !== 'grid') return fail('invalid', 'buy into a grid cell');
    const access = canAccess(state, target.gridId);
    if (!access.ok) return access as Result<never>;
    const grid = findGrid(state, target.gridId);
    if (!grid) return fail('not_found');
    const check = canPlaceInGrid(grid, item, target.x, target.y, target.rotated);
    if (!check.ok) return fail(check.reason ?? 'invalid');
    const r = placeInGrid(grid, item, target.x, target.y, target.rotated);
    if (!r.ok) return r as Result<never>;
    if (r.value.merged && check.mergeInto) {
      // the stack under the cursor took what it could: the rest (still `item`, `stack` = leftover) is stowed like
      // an untargeted buy, so buying onto a nearly full stack splits instead of failing
      if (r.value.leftover > 0) {
        const rest = placeBought(state, shopId, item);
        if (!rest.ok) return fail('no_space', 'not all of it fits');
      }
      return ok(check.mergeInto);
    }
    if (r.value.leftover > 0) return fail('no_space', 'not all of it fits there');
    return resolve({ kind: 'grid', gridId: target.gridId, x: target.x, y: target.y });
  }
  const stowed = stow(state.hero!, item);
  if (stowed.ok) return resolve(stowed.value);
  if (shopId !== 'peddler') {
    const placed = autoPlace(state.village.stash, item);
    if (placed.ok) return resolve({ kind: 'grid', gridId: 'stash', x: placed.value.x, y: placed.value.y });
  }
  return fail('no_space');
}

export function buy(state: GameState, shopId: ShopId, offerItemId: InstanceId, count = 1, target?: ItemTarget): Result<{ itemId: InstanceId; paid: number }> {
  const problem = tradeProblem(state, shopId);
  if (problem) return problem as Result<never>;
  return transact(state, (draft) => {
    const shop = getShopState(draft, shopId) as ShopState;
    let list = shop.offers;
    let index = list.findIndex((o) => o.item.id === offerItemId);
    const fromBuyback = index < 0;
    if (fromBuyback) {
      list = shop.buyback;
      index = list.findIndex((o) => o.item.id === offerItemId);
    }
    const offer = list[index];
    if (!offer) return fail('not_found', 'no such offer');
    if (!Number.isSafeInteger(count)) return fail('invalid', 'count must be a whole number');
    const n = count;
    const base = findItemBase(offer.item.baseId);
    if (n < 1 || (offer.stock >= 0 && n > offer.stock)) return fail('invalid', 'not that many in stock');
    if (n > 1 && (base?.maxStack ?? 1) < n) return fail('stack_full');
    const lotExhausted = fromBuyback && offer.stock >= 0 && n === offer.stock;
    const unit = fromBuyback ? offer.price : buyPrice(draft, shopId, offer.item);
    const price = unit * n;
    if (purse(draft, shopId) < price) return fail('not_enough_gold');
    let item: ItemInstance;
    if (offer.stock >= 0 && n === offer.stock) {
      item = offer.item;
      item.stack = n;
      list.splice(index, 1);
    } else {
      item = createItem(offer.item.baseId, { rng: villageCtx(draft, 'buy', draft.ids.next).rng, ids: draft.ids }, { count: n, ilvl: offer.item.ilvl });
      if (offer.item.charity) item.charity = true; // a buyback lot keeps the Gravedigger's mark (contract-8)
      if (offer.stock > 0) {
        offer.stock -= n;
        if (fromBuyback) offer.item.stack = offer.stock;
      }
    }
    // the peddler's own stock is found this run; a buyback lot keeps the provenance it was sold with
    if (shopId === 'peddler') {
      if (fromBuyback ? offer.item.foundThisRun : true) item.foundThisRun = true;
      else delete item.foundThisRun;
    }
    const paid = pay(draft, shopId, price);
    if (!paid.ok) return paid as Result<never>;
    // demand for the base (counted at the next restock); a staple is fixed and counts nothing; buying back a whole lot
    // undoes its sale, so its supply is cancelled (sell and buy back leaves the pressure where it was)
    if (fromBuyback ? lotExhausted && offer.supplyCounted === true : !isFixedPrice(shopId, offer.item)) recordTrade(draft, offer.item, 1);
    const placed = placeBought(draft, shopId, item, target);
    if (!placed.ok) return placed as Result<never>;
    return ok({ itemId: placed.value, paid: price });
  });
}

export function sell(state: GameState, shopId: ShopId, itemId: InstanceId, count?: number): Result<{ gained: number }> {
  const problem = tradeProblem(state, shopId);
  if (problem) return problem as Result<never>;
  return transact(state, (draft) => {
    const found = findItem(draft, itemId);
    if (!found) return fail('not_found');
    const access = canAccess(draft, found.location);
    if (!access.ok) return access as Result<never>;
    const item = found.item;
    const def = getShop(shopId);
    if (!shopBuys(def, item)) return fail('unavailable', `${def.name} does not buy that`);
    if (item.contents && item.contents.items.length > 0) return fail('invalid', 'empty it first');
    const n = count ?? item.stack;
    if (!Number.isSafeInteger(n) || n < 1 || n > item.stack) return fail('invalid', 'count must be a whole number of units held');
    // whole-gold unit price × units: buying back any number of them costs exactly what they sold for
    const unit = sellUnitPrice(shopId, item, draft);
    const gained = unit * n;
    const counted = recordTrade(draft, item, -1); // supply: the base's price falls at the next restock (ADR 0032)
    let sold: ItemInstance;
    if (n === item.stack) {
      const r = discard(draft, itemId);
      if (!r.ok) return r as Result<never>;
      sold = item;
    } else {
      item.stack -= n;
      sold = createItem(item.baseId, { rng: villageCtx(draft, 'sell', draft.ids.next).rng, ids: draft.ids }, { count: n, ilvl: item.ilvl });
      if (item.charity) sold.charity = true; // the mark is permanent (contract-8)
    }
    // provenance travels with a peddler buyback lot (the run's summary must not count one's own kit as found);
    // the village clears it anyway (no run)
    if (shopId === 'peddler' && item.foundThisRun) sold.foundThisRun = true;
    else delete sold.foundThisRun;
    const shop = getShopState(draft, shopId) as ShopState;
    shop.buyback.push(counted ? { item: sold, price: unit, stock: n, supplyCounted: true } : { item: sold, price: unit, stock: n });
    while (shop.buyback.length > BUYBACK_LIMIT) shop.buyback.shift();
    const got = receive(draft, shopId, gained);
    if (!got.ok) return got as Result<never>;
    return ok({ gained });
  });
}

/** Ids of base items a shop def sells as staples (for tests / UI). */
export const staplesOf = (shopId: ShopId): readonly ItemBaseId[] => getShop(shopId).staples;
