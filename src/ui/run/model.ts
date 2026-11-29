/**
 * What the exploration HUD and the expedition screens show, derived from the GameState with sim queries only
 * (computeStats, countItems, lightBand, effectiveLight, the band table). Pure, unit-tested.
 */
import type { ItemBaseId, LightBand, Rarity, WoundId } from '../../data/ids';
import { partMaxHp, totalHp } from '../../sim/body';
import { LIGHT_BAND_EFFECTS, availableMoves, effectiveLight, lightBand } from '../../sim/dungeon';
import { moveTo } from '../../sim/run';
import { carriedItems, countItems, itemsInGrid } from '../../sim/inventory';
import { foundPortion, itemValue } from '../../sim/items';
import { computeStats, formatBonus } from '../../sim/stats';
import type { Bonus, GameState, Hero, ItemInstance, RoomId, RunState } from '../../sim/types';
import type { BandEffects } from './labels';

export interface HudWarning {
  id: 'starving' | 'pitch_black' | 'deaths_door' | 'no_light' | 'no_rations' | 'meal_due' | 'affliction' | 'bleeding';
  /** one or two words for the chip */
  text: string;
  /** what to do about it, for the tooltip */
  hint: string;
  severe: boolean;
}

export interface HudModel {
  dungeon: RunState['dungeon'];
  depth: number;
  /** the run's light meter 0..100 */
  light: number;
  /** light + the hero's light bonus: what the band rules use */
  effective: number;
  band: LightBand;
  bandFx: BandEffects;
  lightBonus: number;
  /** light the next room will cost (the sim's own step; null when no move is possible) */
  nextDecay: number | null;
  torches: number;
  rations: number;
  /** rooms until the next meal (0 = due now) */
  mealIn: number;
  starving: boolean;
  gold: number;
  hp: number;
  maxHp: number;
  stress: number;
  /** the weaker of head and torso (the vital parts: either at 0 is Death's Door) */
  vital: { part: 'head' | 'torso'; hp: number; max: number; pct: number };
  /** run boons and curses with what is left of them */
  buffs: { id: string; name: string; description?: string; positive: boolean; left: string | null; lines: string[] }[];
  wounds: { id: string; type: WoundId; part?: string; treated: boolean }[];
  deathsDoor: boolean;
  affliction: string | null;
  virtue: string | null;
  bleeding: boolean;
  warnings: HudWarning[];
}

export function hudModel(state: GameState): HudModel | null {
  const run = state.run;
  const hero = state.hero;
  if (!run || !hero) return null;
  const stats = computeStats(hero, { light: run.light, buffs: run.buffs });
  const effective = effectiveLight(state, stats);
  const band = lightBand(effective);
  const torches = countItems(hero, 'torch_bundle');
  const rations = countItems(hero, 'ration');
  const mealIn = Math.max(0, run.hunger.nextMealAt - run.hunger.roomsSinceMeal);
  const hp = totalHp(hero.body);
  const maxHp = Math.max(1, Math.round(stats.stats.maxHp));
  const bleeding = hero.statuses.some((s) => s.status === 'bleed');
  const vitalOf = (part: 'head' | 'torso') => {
    const max = Math.max(1, partMaxHp(stats.stats.maxHp, part));
    const hp = Math.min(max, hero.body.parts[part].hp);
    return { part, hp, max, pct: Math.round((hp / max) * 100) };
  };
  const head = vitalOf('head');
  const torso = vitalOf('torso');
  const vital = head.pct < torso.pct ? head : torso;
  const warnings: HudWarning[] = [];
  if (hero.body.deathsDoor) warnings.push({ id: 'deaths_door', text: "Death's Door", hint: 'Head or torso at 0 HP: the next blow there may kill. Heal above 0.', severe: true });
  if (run.hunger.starving)
    warnings.push({ id: 'starving', text: 'Starving', hint: rations ? 'Eat a ration from your pack (Use).' : 'No rations: every room costs HP and stress until you eat.', severe: true });
  else if (mealIn <= 1 && rations === 0) warnings.push({ id: 'no_rations', text: 'No rations', hint: 'A meal is due next room and you have nothing to eat.', severe: true });
  if (band === 'pitch_black')
    warnings.push({ id: 'pitch_black', text: 'Pitch black', hint: torches ? 'Use a torch bundle from your pack.' : 'No torches left. Stress, ambushes and stronger foes.', severe: true });
  else if (torches === 0 && movePreview(state)?.bandAfter === 'pitch_black') warnings.push({ id: 'no_light', text: 'Torch dying', hint: 'The next room goes pitch black and you carry no torch bundle.', severe: false });
  if (bleeding) warnings.push({ id: 'bleeding', text: 'Bleeding', hint: 'Bleeding persists between rooms: bandage it (light) or tourniquet (heavy).', severe: false });
  if (hero.mind.affliction) warnings.push({ id: 'affliction', text: 'Afflicted', hint: 'Your mind has cracked. Reduce stress to 0 or visit the Chapel.', severe: false });
  return {
    dungeon: run.dungeon,
    depth: run.depth,
    light: run.light,
    effective,
    band,
    bandFx: LIGHT_BAND_EFFECTS[band],
    lightBonus: Math.round(stats.stats.lightBonus ?? 0),
    nextDecay: movePreview(state)?.decay ?? null,
    torches,
    rations,
    mealIn,
    starving: run.hunger.starving,
    gold: countItems(hero, 'gold_coins'),
    hp,
    maxHp,
    stress: hero.mind.stress,
    vital,
    buffs: run.buffs.map((b) => ({
      id: b.id,
      name: b.name,
      ...(b.description ? { description: b.description } : {}),
      positive: b.positive,
      left: b.roomsLeft !== undefined ? `${b.roomsLeft} room${b.roomsLeft === 1 ? '' : 's'} left` : b.fightsLeft !== undefined ? `${b.fightsLeft} fight${b.fightsLeft === 1 ? '' : 's'} left` : null,
      lines: safeLines(b.bonus),
    })),
    wounds: hero.body.wounds.map((w) => ({ id: w.id, type: w.type, ...(w.part ? { part: w.part } : w.eye ? { part: w.eye } : {}), treated: w.treated })),
    deathsDoor: hero.body.deathsDoor,
    affliction: hero.mind.affliction,
    virtue: hero.mind.virtue,
    bleeding,
    warnings,
  };
}

/** What walking into one more room costs (map tooltip, path panel, HUD warnings). */
export interface MovePreview {
  /** run light after entering (the sim's decay: −6, −3 with lantern_bearer …) */
  lightAfter: number;
  /** light lost on the way in */
  decay: number;
  /** band of the EFFECTIVE light after entering (buffs that expire on the way are gone) */
  bandAfter: LightBand;
  bandFx: BandEffects;
  /** a meal is eaten on entering (ration spent) / missed (starving) */
  meal: 'none' | 'eat' | 'starve';
}

const previews = new WeakMap<GameState, Map<string, MovePreview | null>>();

/**
 * Ask the sim: walk into `target` (default: the first room you may enter) on a copy of the state and read what
 * changed. Exact by construction (light decay incl. keystones, buffs expiring, hunger); memoised per state object.
 */
export function movePreview(state: GameState, target?: RoomId): MovePreview | null {
  const run = state.run;
  if (!run || !state.hero || (run.status !== 'map' && run.status !== 'room')) return null;
  const id = target ?? availableMoves(run.map, run.position)[0];
  if (!id) return null;
  let memo = previews.get(state);
  if (!memo) previews.set(state, (memo = new Map()));
  if (memo.has(id)) return memo.get(id) ?? null;
  let out: MovePreview | null = null;
  try {
    const copy = structuredClone(state);
    const res = moveTo(copy, id);
    if (res.ok && copy.run && copy.hero) {
      const lightAfter = copy.run.light;
      const bandAfter = lightBand(effectiveLight(copy));
      const rationsBefore = countItems(state.hero, 'ration');
      const ate = res.value.some((e) => e.type === 'hunger' && e.ate) || countItems(copy.hero, 'ration') < rationsBefore;
      const meal = ate ? 'eat' : copy.run.hunger.starving ? 'starve' : 'none';
      out = { lightAfter, decay: Math.max(0, run.light - lightAfter), bandAfter, bandFx: LIGHT_BAND_EFFECTS[bandAfter], meal };
    }
  } catch {
    out = null;
  }
  memo.set(id, out);
  return out;
}

// ---- what is carried, what is at stake ---------------------------------------------------------------------------

export interface ItemRow {
  baseId: ItemBaseId;
  rarity: Rarity;
  count: number;
  /** sell value of the row (all units) */
  value: number;
}

export interface Stake {
  /** loot picked up this expedition (still carried) */
  found: ItemRow[];
  foundValue: number;
  /** everything that would be lost on death: all carried and worn but the pouch */
  atRiskValue: number;
  atRiskCount: number;
  /** gold coins outside / inside the pouch */
  coins: number;
  pouchCoins: number;
  /** what the secure pouch holds */
  pouch: ItemRow[];
}

function rows(items: readonly ItemInstance[]): ItemRow[] {
  const map = new Map<string, ItemRow>();
  for (const i of items) {
    if (i.baseId === 'gold_coins') continue;
    const key = `${i.baseId}|${i.rarity}`;
    const v = safeValue(i);
    const row = map.get(key);
    if (row) {
      row.count += i.stack;
      row.value += v;
    } else map.set(key, { baseId: i.baseId, rarity: i.rarity, count: i.stack, value: v });
  }
  return [...map.values()].sort((a, b) => b.value - a.value);
}

function safeValue(i: ItemInstance): number {
  try {
    return itemValue(i);
  } catch {
    return 0;
  }
}

/** The stake of the expedition right now (aftermath, extraction preview): sim queries only. */
export function stakeOf(hero: Hero): Stake {
  const all = carriedItems(hero);
  const pouchItem = hero.inventory.equipment.pouch;
  const pouchInner = pouchItem?.contents ? itemsInGrid(pouchItem.contents) : [];
  const safe = new Set([pouchItem?.id, ...pouchInner.map((i) => i.id)].filter(Boolean) as string[]);
  const risk = all.filter((i) => !safe.has(i.id));
  const coinsOf = (list: readonly ItemInstance[]): number => list.reduce((n, i) => n + (i.baseId === 'gold_coins' ? i.stack : 0), 0);
  const found = rows(all.flatMap((i) => foundPortion(i) ?? []));
  return {
    found,
    foundValue: found.reduce((n, r) => n + r.value, 0),
    atRiskValue: risk.reduce((n, i) => n + (i.baseId === 'gold_coins' ? 0 : safeValue(i)), 0),
    atRiskCount: risk.filter((i) => i.baseId !== 'gold_coins').length,
    coins: coinsOf(risk),
    pouchCoins: coinsOf(pouchInner),
    pouch: rows(pouchInner),
  };
}

/** Rows of a RunSummary's item list, with values looked up (the summary carries only the total). */
export function summaryRows(items: readonly { baseId: ItemBaseId; rarity: Rarity; count: number }[]): ItemRow[] {
  return items.map((r) => ({ ...r, value: 0 }));
}

function safeLines(bonus: Bonus): string[] {
  try {
    return formatBonus(bonus);
  } catch {
    return [];
  }
}
