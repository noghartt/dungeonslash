/**
 * Empty / neutral values of the contract's state types. Pure constructors with no game rules in them, shared by
 * the app shell, the sim areas and tests so nobody hand-writes a `GameState` literal.
 *
 * Owned by `foundation` together with src/sim/types.ts. Real content (origin kits, stats, stocked shops) comes
 * from the sim areas: `sim/run.newGame`, `sim/stats.createHero`, `sim/village.createVillage`.
 */
import {
  ATTRIBUTES,
  BODY_PARTS,
  BODY_PART_HP_SHARE,
  EQUIP_SLOTS,
  POCKET_COUNT,
  SETS,
  STARTING_GOLD,
  STASH_BASE_ROWS,
  STASH_WIDTH,
  STAT_KEYS,
  TAGS,
  TREE_START_NODES,
  LIGHT_MAX,
} from '../data/ids';
import type { BodyPartId, OriginId, SetId, StatKey, TagId } from '../data/ids';
import { GAME_STATE_VERSION } from './types';
import type {
  Attributes,
  Body,
  ComputedStats,
  Equipment,
  GameMeta,
  GameState,
  Grid,
  GridId,
  GridMode,
  Hero,
  HeroInventory,
  HungerState,
  ItemFilter,
  Mind,
  RunCounters,
  Settings,
  StatBlock,
  VillageState,
} from './types';

/** HP of a hero with VIT 10 and nothing else, used by `blankHero`. The real formula is sim/stats'. */
export const BLANK_HERO_HP = 100;

export const SETTINGS_VERSION = 1;

/** Every attribute at `value` (GDD §3.1: base 10). */
export function baseAttributes(value = 10): Attributes {
  const out = {} as Attributes;
  for (const a of ATTRIBUTES) out[a] = value;
  return out;
}

/** Every stat at 0. */
export function zeroStats(): StatBlock {
  const out = {} as StatBlock;
  for (const k of STAT_KEYS) out[k as StatKey] = 0;
  return out;
}

export function emptyGrid(id: GridId, w: number, h: number, mode: GridMode = 'cells', filter?: ItemFilter): Grid {
  const grid: Grid = { id, w, h, mode, items: [] };
  if (filter) grid.filter = filter;
  return grid;
}

/** Pockets: 4 one-cell slots, nothing larger than 1×1 (GDD §7.1). */
export function emptyPockets(): Grid {
  return emptyGrid('pockets', POCKET_COUNT, 1, 'slots', { maxW: 1, maxH: 1 });
}

export function emptyStash(rows: number = STASH_BASE_ROWS): Grid {
  return emptyGrid('stash', STASH_WIDTH, rows);
}

export function emptyEquipment(): Equipment {
  const out = {} as Equipment;
  for (const slot of EQUIP_SLOTS) out[slot] = null;
  return out;
}

export function emptyInventory(scrollSlots = 1): HeroInventory {
  return {
    equipment: emptyEquipment(),
    pockets: emptyPockets(),
    scrolls: Array.from({ length: scrollSlots }, () => null),
  };
}

/** Part maxima for a max HP: BODY_PART_HP_SHARE, rounded, with the torso absorbing the rounding error. */
export function partHpSplit(maxHp: number): Record<BodyPartId, number> {
  const out = {} as Record<BodyPartId, number>;
  let rest = Math.max(0, Math.round(maxHp));
  for (const part of BODY_PARTS) {
    if (part === 'torso') continue;
    out[part] = Math.round((Math.max(0, maxHp) * BODY_PART_HP_SHARE[part]) / 100);
    rest -= out[part];
  }
  out.torso = Math.max(0, rest);
  return out;
}

/** A healthy body at full HP: no wounds, both eyes intact, no prosthetics. */
export function healthyBody(maxHp: number = BLANK_HERO_HP): Body {
  const hp = partHpSplit(maxHp);
  const parts = {} as Body['parts'];
  for (const part of BODY_PARTS) parts[part] = { hp: hp[part], condition: 'ok' };
  return { parts, eyes: { eyeL: 'intact', eyeR: 'intact' }, wounds: [], prosthetics: {}, deathsDoor: false };
}

export function calmMind(): Mind {
  return { stress: 0, affliction: null, virtue: null, traumas: [] };
}

/**
 * A naked level-1 hero: base attributes, start node allocated, healthy body, empty inventory, no tactics.
 * For tests and as a placeholder; real heroes come from `sim/stats.createHero` (origin spread and kit).
 */
export function blankHero(opts: { id?: string; name?: string; origin?: OriginId } = {}): Hero {
  const origin = opts.origin ?? 'templar';
  return {
    id: opts.id ?? 'hero',
    name: opts.name ?? 'Nameless',
    origin,
    level: 1,
    xp: 0,
    skillPoints: 0,
    baseAttributes: baseAttributes(),
    tree: { allocated: [TREE_START_NODES[origin]] },
    body: healthyBody(),
    mind: calmMind(),
    essence: 0,
    statuses: [],
    inventory: emptyInventory(),
    tactics: [],
  };
}

export function emptyVillage(): VillageState {
  return {
    gold: STARTING_GOLD,
    stash: emptyStash(),
    vaultLevel: 0,
    pouchLevel: 0,
    shops: {},
    unlockedDungeons: ['ossuary'],
    progress: {},
    debt: 0,
  };
}

export function emptyMeta(): GameMeta {
  return { expeditions: 0, deaths: 0, extractions: 0, kills: 0, bossesKilled: 0 };
}

/** A save with no hero yet (title screen), an untouched village and no run. */
export function emptyGameState(seed = 1): GameState {
  return {
    version: GAME_STATE_VERSION,
    seed: seed >>> 0,
    ids: { next: 1 },
    hero: null,
    village: emptyVillage(),
    run: null,
    lastRun: null,
    meta: emptyMeta(),
    flags: {},
  };
}

export function emptyRunCounters(): RunCounters {
  return { roomsEntered: 0, roomsCleared: 0, fights: 0, kills: 0, bossesKilled: 0, xpGained: 0, deepest: 1 };
}

export function freshHunger(nextMealAt = 6): HungerState {
  return { roomsSinceMeal: 0, nextMealAt, starving: false };
}

export const FULL_LIGHT = LIGHT_MAX;

export function defaultSettings(): Settings {
  return {
    version: SETTINGS_VERSION,
    volume: { master: 0.8, music: 0.7, sfx: 0.9 },
    gore: 'full',
    screenShake: 1,
    combatSpeed: 1,
  };
}

/** A `ComputedStats` with base attributes and all-zero stats: a neutral starting point for sim/stats and fixtures. */
export function neutralComputedStats(): ComputedStats {
  const tagCounts = {} as Record<TagId, number>;
  for (const t of TAGS) tagCounts[t] = 0;
  const setCounts = {} as Record<SetId, number>;
  for (const s of SETS) setCounts[s] = 0;
  const armorByPart = {} as Record<BodyPartId, number>;
  for (const p of BODY_PARTS) armorByPart[p] = 0;
  return {
    attributes: baseAttributes(),
    stats: zeroStats(),
    armorByPart,
    conditional: [],
    rules: [],
    triggers: [],
    bonusSkills: [],
    tagCounts,
    setCounts,
    breakdown: [],
  };
}
