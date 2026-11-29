/**
 * Balance measurement over `simulateFight` (ADR 0004): thousands of seeded headless fights per scenario, with the
 * numbers the targets in docs/systems/combat.md are written in. Used by balance.test.ts (bands as assertions),
 * by the bench that prints the table of the doc, and reusable by tools (`sim:balance`).
 */
import { createRng, hashSeed } from '../../core/rng';
import { BODY_PARTS, EQUIP_SLOTS, ORIGINS, RULE_FLAGS } from '../../data/ids';
import type { CreatureId, DungeonId, ItemBaseId, OriginId } from '../../data/ids';
import { encountersFor, getEncounter, instantiateEncounter } from '../../data/enemies';
import { addWound, bodyHpPct, healBody, partMaxHp } from '../body';
import { heroGrids, removeFromGrid } from '../inventory';
import { generateItem } from '../items';
import { allocatableNodes, allocateNode, computeStats, grantXp, xpToNext } from '../stats';
import type { CombatContext, DeathCause, EncounterDef, EncounterInstance, Hero } from '../types';
import { simulateFight } from './index';
import { beltCount, give as giveTo, makeHero, restore } from './testkit';
import type { HeroOptions } from './testkit';

export interface FightStats {
  fights: number;
  /** Shares 0..1. */
  win: number;
  defeat: number;
  fled: number;
  /** Mean actions resolved (all sides) and mean hero turns among them. */
  turns: number;
  /** Share of fights inside the 8–20 action window. */
  turnsInBand: number;
  /** Mean % of max HP lost over the fight (won fights only). */
  hpLostPct: number;
  /** Mean stress gained (won fights only). */
  stress: number;
  /** Mean persistent wounds received per fight (won fights only), and limbs lost. */
  wounds: number;
  severed: number;
  /** Mean belt units used per fight (won fights only). */
  itemsUsed: number;
  /** Share of won fights that ended on Death's Door. */
  deathsDoor: number;
  /** Fights that hit the turn cap. */
  stalemates: number;
  deathCauses: Partial<Record<DeathCause, number>>;
}

const BELT_ITEMS: readonly ItemBaseId[] = ['blood_vial', 'greater_blood_vial', 'bandage', 'tourniquet', 'antidote', 'laudanum', 'fire_bomb', 'throwing_knives', 'smelling_salts'];

function beltUnits(hero: Hero): number {
  let n = 0;
  for (const id of BELT_ITEMS) n += beltCount(hero, id);
  return n;
}

export interface MeasureOptions {
  fights: number;
  seed?: number;
  context?: Partial<CombatContext>;
  /**
   * Fights fought in a row by the same hero without a rest room; stats are per fight. Default 1. Between fights
   * the hero does what a player does on the map (`fieldCare`): binds bleeds, drinks when badly hurt.
   */
  gauntlet?: number;
  maxTurns?: number;
}

/** Fight `pick(i)` again and again with fresh (or, in a gauntlet, carried-over) heroes and average what happened. */
export function measure(hero: () => Hero, pick: (i: number, rng: ReturnType<typeof createRng>) => EncounterInstance, opts: MeasureOptions): FightStats {
  const rng = createRng(opts.seed ?? 12345);
  const gauntlet = Math.max(1, opts.gauntlet ?? 1);
  const maxTurns = opts.maxTurns ?? 300;
  const s: FightStats = { fights: 0, win: 0, defeat: 0, fled: 0, turns: 0, turnsInBand: 0, hpLostPct: 0, stress: 0, wounds: 0, severed: 0, itemsUsed: 0, deathsDoor: 0, stalemates: 0, deathCauses: {} };
  let wins = 0;
  let i = 0;
  while (s.fights < opts.fights) {
    let h = hero();
    for (let g = 0; g < gauntlet && s.fights < opts.fights; g++) {
      const maxHp = computeStats(h).stats.maxHp;
      const hpBefore = bodyHpPct(h.body, maxHp);
      const itemsBefore = beltUnits(h);
      const sim: Parameters<typeof simulateFight>[3] = { maxTurns, keepEvents: true };
      if (opts.context) sim.context = opts.context;
      const r = simulateFight(h, pick(i++, rng), rng.int(1, 0x7fffffff), sim);
      s.fights += 1;
      s.turns += r.turns;
      if (r.turns >= 8 && r.turns <= 20) s.turnsInBand += 1;
      if (r.turns >= maxTurns) s.stalemates += 1;
      if (r.outcome === 'victory') {
        wins += 1;
        s.hpLostPct += hpBefore - bodyHpPct(r.hero.body, computeStats(r.hero).stats.maxHp);
        s.stress += r.result.stressGained;
        s.wounds += r.result.woundsTaken.filter((w) => w.type !== 'deathsDoorRecovery').length;
        s.severed += r.result.woundsTaken.filter((w) => w.type === 'severed').length;
        s.itemsUsed += itemsBefore - beltUnits(r.hero);
        if (r.hero.body.deathsDoor) s.deathsDoor += 1;
        h = r.hero;
        if (gauntlet > 1) fieldCare(h);
      } else {
        if (r.outcome === 'fled') s.fled += 1;
        else {
          s.defeat += 1;
          for (const e of r.events ?? []) {
            if (e.type === 'death' && e.target === 'hero') s.deathCauses[e.cause] = (s.deathCauses[e.cause] ?? 0) + 1;
          }
        }
        break;
      }
    }
  }
  const n = Math.max(1, s.fights);
  const w = Math.max(1, wins);
  s.win = wins / n;
  s.defeat /= n;
  s.fled /= n;
  s.turns /= n;
  s.turnsInBand /= n;
  s.hpLostPct /= w;
  s.stress /= w;
  s.wounds /= w;
  s.severed /= w;
  s.itemsUsed /= w;
  s.deathsDoor /= w;
  return s;
}

/**
 * What a careful player does with the belt between two fights: a tourniquet on a heavy bleed and an antidote on
 * blight when he carries them, a bandage on a light bleed or on a part below half,
 * a vial when on Death's Door, below 65% HP, with a part still below 40% or with the head or torso below 60%.
 * Same item numbers, through sim/body.
 */
export function fieldCare(hero: Hero): void {
  const ctx = { rng: { a: 9, b: 9, c: 9, d: 9 }, ids: { next: 900_000_000 } };
  const maxHp = (): number => computeStats(hero).stats.maxHp;
  const take = (baseId: ItemBaseId): boolean => {
    const belt = heroGrids(hero).belt;
    const p = belt?.items.find((x) => x.item.baseId === baseId);
    if (!belt || !p) return false;
    p.item.stack -= 1;
    if (p.item.stack <= 0) removeFromGrid(belt, p.item.id);
    return true;
  };
  const worstPct = (): number => {
    let worst = 100;
    for (const part of BODY_PARTS) {
      const bp = hero.body.parts[part];
      if (bp.condition !== 'ok') continue;
      worst = Math.min(worst, (bp.hp / Math.max(1, partMaxHp(maxHp(), part))) * 100);
    }
    return worst;
  };
  // What keeps draining between rooms goes first (ruling #709): a heavy bleed is tied off, rot is purged, when
  // the belt has the means. (A light bleed is the bandage's, below.)
  if (hero.statuses.some((x) => x.status === 'bleed' && x.severity === 'heavy') && take('tourniquet')) hero.statuses = hero.statuses.filter((x) => x.status !== 'bleed');
  if (hero.statuses.some((x) => x.status === 'blight') && take('antidote')) hero.statuses = hero.statuses.filter((x) => x.status !== 'blight');
  for (let i = 0; i < 4; i++) {
    const lightBleed = hero.statuses.some((x) => x.status === 'bleed' && x.severity !== 'heavy');
    if (!(lightBleed || worstPct() < 50) || !take('bandage')) break;
    hero.statuses = hero.statuses.filter((x) => !(x.status === 'bleed' && x.severity !== 'heavy'));
    healBody(hero.body, 4, maxHp(), ctx);
  }
  // The vital parts first (ruling #709): a head or a torso below 60% is mended before the next room, whatever
  // the total says.
  const vitalPct = (): number => Math.min(...(['head', 'torso'] as const).map((part) => (hero.body.parts[part].hp / Math.max(1, partMaxHp(maxHp(), part))) * 100));
  for (let i = 0; i < 4; i++) {
    if (!(hero.body.deathsDoor || bodyHpPct(hero.body, maxHp()) < 65 || worstPct() < 40 || vitalPct() < 60) || !take('blood_vial')) break;
    healBody(hero.body, 18, maxHp(), ctx);
  }
}

/** A weighted pick from an encounter table, at the table's depth. */
export function tablePicker(dungeon: DungeonId, depth: number, kind: 'combat' | 'elite' | 'boss'): (i: number, rng: ReturnType<typeof createRng>) => EncounterInstance {
  const table: EncounterDef[] = encountersFor(dungeon, depth, kind);
  if (table.length === 0) throw new Error(`no ${kind} encounters for ${dungeon} depth ${depth}`);
  return (_i, rng) => instantiateEncounter(rng.weighted(table, (e) => e.weight), depth);
}

export function fixedPicker(creatures: readonly CreatureId[], level = 1): () => EncounterInstance {
  return () => ({ enemies: creatures.map((id, i) => ({ id, rank: Math.min(4, i + 1) as 1 | 2 | 3 | 4, level })) });
}

export function encounterPicker(id: string, depth: number): () => EncounterInstance {
  return () => instantiateEncounter(getEncounter(id), depth);
}

// --- the archetypes the targets are written for -----------------------------------------------------------------

/** The starter: level 1, the origin's kit as `createHero` packs it. */
export function starter(origin: OriginId, extra: HeroOptions = {}): () => Hero {
  const base = makeHero(origin, extra);
  return () => structuredClone(base);
}

/** What a shop visit before a boss buys with a first expedition's gold, per origin (belt slots are few). */
export const BOSS_SUPPLIES: Record<OriginId, Partial<Record<ItemBaseId, number>>> = {
  templar: { blood_vial: 3, bandage: 2, fire_bomb: 2 },
  hunter: { blood_vial: 3, bandage: 2, quicksilver_bullets: 6 },
  occultist: { blood_vial: 4, bandage: 2 },
  gravedigger: { blood_vial: 4, bandage: 2, fire_bomb: 2 },
};

/**
 * The first-boss challenger: level 4 (three tree points), starting kit, a belt refilled at the Apothecary
 * (BOSS_SUPPLIES on top of the kit; the ration leaves the belt for them), fresh scrolls for the occultist.
 */
export function challenger(origin: OriginId, extra: HeroOptions = {}): () => Hero {
  const base = makeHero(origin, { level: 4, ...extra });
  // Rations are not for fighting: free their quick slot, then stock up.
  const belt = heroGrids(base).belt;
  for (const p of belt?.items.slice() ?? []) if (belt && p.item.baseId === 'ration') removeFromGrid(belt, p.item.id);
  const withSupplies = makeSupplies(base, BOSS_SUPPLIES[origin]);
  restore(withSupplies);
  return () => structuredClone(withSupplies);
}

/** Later tiers, as `pnpm sim:balance` builds them: a challenger levelled up, with the kit's gear re-rolled better. */
export const VETERAN_TIERS = {
  l8: { level: 8, ilvl: 4, rarity: 'magic' },
  l12: { level: 12, ilvl: 6, rarity: 'rare' },
  // post-MVP drowned abbey (ADR 0029): the tier its second level is tuned for
  l16: { level: 16, ilvl: 8, rarity: 'rare' },
} as const;

/**
 * A veteran: the challenger raised to the tier's level (points on seeded allocatable nodes that are not
 * keystones) wearing the same kit bases regenerated at the tier's item level and rarity. `variants` differently
 * rolled heroes are built once and handed out in turn, so one lucky ring does not decide a cell.
 */
export function veteran(origin: OriginId, tier: keyof typeof VETERAN_TIERS, variants = 6, seed = 1): () => Hero {
  const spec = VETERAN_TIERS[tier];
  const keystones: readonly string[] = RULE_FLAGS;
  const pool: Hero[] = [];
  for (let v = 0; v < variants; v++) {
    const hero = challenger(origin)();
    const rng = createRng(hashSeed(seed, origin, tier, v));
    const ctx = { rng: rng.state, ids: { next: 600_000 + v * 1000 } };
    while (hero.level < spec.level) grantXp(hero, Math.max(1, xpToNext(hero.level) - hero.xp));
    for (let guard = 0; hero.skillPoints > 0 && guard < 200; guard++) {
      const nodes = allocatableNodes(hero);
      const plain = nodes.filter((id) => !keystones.includes(id));
      const options = plain.length > 0 ? plain : nodes;
      if (options.length === 0 || !allocateNode(hero, rng.pick(options)).ok) break;
    }
    for (const slot of EQUIP_SLOTS) {
      const item = hero.inventory.equipment[slot];
      if (!item || slot === 'belt' || slot === 'backpack' || slot === 'pouch') continue;
      hero.inventory.equipment[slot] = generateItem(item.baseId, ctx, { ilvl: spec.ilvl, rarity: spec.rarity });
    }
    restore(hero);
    pool.push(hero);
  }
  let next = 0;
  return () => structuredClone(pool[next++ % pool.length] as Hero);
}

function makeSupplies(hero: Hero, supplies: Partial<Record<ItemBaseId, number>>): Hero {
  // Re-use makeHero's stowing through a throwaway hero would lose the level; stow directly instead.
  const ctx = { rng: { a: 1, b: 2, c: 3, d: 4 }, ids: { next: 500_000 } };
  for (const [baseId, count] of Object.entries(supplies)) giveTo(hero, baseId as ItemBaseId, count ?? 0, ctx);
  return hero;
}


/**
 * The limb cliff (ADR 0024): a level-3 hero with three vials and three bandages arrives at the Bone Warden whole,
 * with the right leg mangled, or with the weapon arm (the right, the main hand) mangled.
 */
export const LIMB_CLIFF_STATES = ['whole', 'leg', 'weapon arm'] as const;
export type LimbCliffState = (typeof LIMB_CLIFF_STATES)[number];

export function limbCliffHero(origin: OriginId, state: LimbCliffState): () => Hero {
  const base = makeHero(origin, { level: 3, belt: { blood_vial: 3, bandage: 3 } });
  const ctx = { rng: { a: 7, b: 7, c: 7, d: 7 }, ids: { next: 700_000 } };
  if (state === 'leg') addWound(base.body, 'mangled', ctx, { part: 'legR' });
  if (state === 'weapon arm') addWound(base.body, 'mangled', ctx, { part: 'armR' });
  return () => structuredClone(base);
}

export function limbCliffTable(fights: number, seed = 77): BalanceRow[] {
  const rows: BalanceRow[] = [];
  for (const state of LIMB_CLIFF_STATES) {
    for (const origin of ORIGINS) {
      const stats = measure(limbCliffHero(origin, state), tablePicker('ossuary', 1, 'boss'), { fights, seed, context: { roomType: 'boss', canFlee: false } });
      rows.push({ scenario: `bone_warden, level 3, ${state}`, origin, stats });
    }
  }
  return rows;
}

export interface BalanceRow {
  scenario: string;
  origin: OriginId;
  stats: FightStats;
}

/** The table of docs/systems/combat.md. `fights` per cell. */
export function balanceTable(fights: number, seed = 2024): BalanceRow[] {
  const rows: BalanceRow[] = [];
  const add = (scenario: string, origin: OriginId, stats: FightStats): void => {
    rows.push({ scenario, origin, stats });
  };
  for (const origin of ORIGINS) {
    add('ossuary L1 combat, fresh starter', origin, measure(starter(origin), tablePicker('ossuary', 1, 'combat'), { fights, seed }));
    add('ossuary L1 combat, 3 in a row', origin, measure(starter(origin), tablePicker('ossuary', 1, 'combat'), { fights, seed: seed + 1, gauntlet: 3 }));
    add('ossuary L1 elite, fresh starter', origin, measure(starter(origin), tablePicker('ossuary', 1, 'elite'), { fights, seed: seed + 2 }));
    add('bone_warden, level 4 + supplies', origin, measure(challenger(origin), tablePicker('ossuary', 1, 'boss'), { fights, seed: seed + 3, context: { roomType: 'boss', canFlee: false } }));
    add('bone_warden, level 2 + 3 vials, 3 bandages', origin, measure(starter(origin, { level: 2, belt: { blood_vial: 3, bandage: 3 } }), tablePicker('ossuary', 1, 'boss'), { fights, seed: seed + 4, context: { roomType: 'boss', canFlee: false } }));
  }
  return rows;
}

/**
 * The intended tier of every level (coordinator's ruling for balance pass 2): Ossuary depth 1 ≈ levels 1–4,
 * depth 2 ≈ level 8, depth 3 ≈ level 12; the Crimson Cathedral one tier later at equal depth, so its depth 3 is
 * fought one tier under-levelled by the level-12 hero (`under`: targets 20 points lower); the Drowned Abbey one
 * tier later again (12 / 16 / 20), its depth 3 one tier under-levelled by the level-16 hero.
 */
export const TIER_ROWS: readonly { dungeon: DungeonId; depth: number; tier: 'starter' | 'l4' | keyof typeof VETERAN_TIERS; kinds: readonly ('combat' | 'elite' | 'boss')[]; under?: boolean }[] = [
  { dungeon: 'ossuary', depth: 1, tier: 'starter', kinds: ['combat', 'elite'] },
  { dungeon: 'ossuary', depth: 1, tier: 'l4', kinds: ['boss'] },
  { dungeon: 'ossuary', depth: 2, tier: 'l8', kinds: ['combat', 'elite', 'boss'] },
  { dungeon: 'ossuary', depth: 3, tier: 'l12', kinds: ['combat', 'elite', 'boss'] },
  { dungeon: 'crimson_cathedral', depth: 1, tier: 'l8', kinds: ['combat', 'elite', 'boss'] },
  { dungeon: 'crimson_cathedral', depth: 2, tier: 'l12', kinds: ['combat', 'elite', 'boss'] },
  { dungeon: 'crimson_cathedral', depth: 3, tier: 'l12', kinds: ['combat', 'elite', 'boss'], under: true },
  // post-MVP (ADR 0029): the Drowned Abbey, one tier after the Cathedral at equal depth. Appended: every row is
  // measured on its own seeded stream, so the rows above read exactly what they read before.
  { dungeon: 'drowned_abbey', depth: 1, tier: 'l12', kinds: ['combat', 'elite', 'boss'] },
  { dungeon: 'drowned_abbey', depth: 2, tier: 'l16', kinds: ['combat', 'elite', 'boss'] },
  { dungeon: 'drowned_abbey', depth: 3, tier: 'l16', kinds: ['combat', 'elite', 'boss'], under: true },
];

/** Win-rate targets at the intended tier, in percent (`under` rows: 20 points lower). */
export const TIER_TARGETS = { combat: [85, 95], elite: [60, 75], boss: [45, 65] } as const;

/** The hero of a tier: the starter, the challenger (level 4) or a veteran. */
export function tierHero(origin: OriginId, tier: 'starter' | 'l4' | keyof typeof VETERAN_TIERS): () => Hero {
  return tier === 'starter' ? starter(origin) : tier === 'l4' ? challenger(origin) : veteran(origin, tier);
}

/** Every level of both dungeons at its intended tier: one row per (level, kind, origin). */
export function deepTable(fights: number, seed = 3): BalanceRow[] {
  const rows: BalanceRow[] = [];
  const heroes = new Map<string, () => Hero>();
  const heroOf = (origin: OriginId, tier: (typeof TIER_ROWS)[number]['tier']): (() => Hero) => {
    const key = `${origin}/${tier}`;
    let mk = heroes.get(key);
    if (!mk) heroes.set(key, (mk = tierHero(origin, tier)));
    return mk;
  };
  for (const row of TIER_ROWS) {
    for (const kind of row.kinds) {
      for (const origin of ORIGINS) {
        const context = { dungeon: row.dungeon, depth: row.depth, canFlee: kind !== 'boss', light: 80 };
        const stats = measure(heroOf(origin, row.tier), tablePicker(row.dungeon, row.depth, kind), { fights, seed, context });
        rows.push({ scenario: `${row.dungeon} L${row.depth} ${kind}, ${row.tier}${row.under ? ' (one tier under)' : ''}`, origin, stats });
      }
    }
  }
  return rows;
}

/** Fights per origin and cell of the reference run (doc table, bench and the strict test use the same run). */
export const TIER_FIGHTS = 240;
/** #338: every origin within this many points of its cell's mean. */
export const ORIGIN_SPREAD = 15;
/** #338: mean actions (all sides) of a standard fight, and the most a boss fight may take. */
export const ACTION_TARGETS = { combat: [8, 20], boss: [0, 35] } as const;

export interface TierMiss {
  /** `<scenario>: <what>`, the key the documented exceptions are listed by. */
  key: string;
  scenario: string;
  what: 'mean' | 'actions' | OriginId | `${OriginId} never lost` | `${OriginId} never won`;
  value: number;
  target: string;
}

/**
 * The #338 targets checked strictly on a `deepTable`: the cell mean against its band (20 points lower in an
 * under-levelled row), no cell that is never lost or never won, mean actions, and every origin within
 * `ORIGIN_SPREAD` points of the mean. Nothing is rounded away: whatever misses is listed.
 */
export function tierMisses(rows: readonly BalanceRow[]): TierMiss[] {
  const out: TierMiss[] = [];
  for (const scenario of [...new Set(rows.map((r) => r.scenario))]) {
    const cells = rows.filter((r) => r.scenario === scenario);
    const kind = (['combat', 'elite', 'boss'] as const).find((k) => scenario.includes(` ${k},`));
    if (!kind) continue;
    const under = scenario.includes('one tier under') ? 20 : 0;
    const [lo, hi] = [TIER_TARGETS[kind][0] - under, TIER_TARGETS[kind][1] - under];
    const mean = (cells.reduce((n, c) => n + c.stats.win, 0) / cells.length) * 100;
    const turns = cells.reduce((n, c) => n + c.stats.turns, 0) / cells.length;
    const add = (what: TierMiss['what'], value: number, target: string): void => {
      out.push({ key: `${scenario}: ${what}`, scenario, what, value: Math.round(value * 10) / 10, target });
    };
    // Per origin: a hero who never loses, or never wins, a cell is listed by name even when the mean and the
    // spread hide it (100 / 94 / 92 / 94 is a mean of 95 with everyone "inside").
    for (const c of cells) {
      if (c.stats.fights > 0 && c.stats.win >= 1) add(`${c.origin} never lost`, 100, 'no cell at 100%');
      else if (c.stats.fights > 0 && c.stats.win <= 0) add(`${c.origin} never won`, 0, 'no cell at 0%');
    }
    if (mean < lo || mean > hi) add('mean', mean, `${lo}–${hi}%`);
    const range = kind === 'elite' ? undefined : ACTION_TARGETS[kind];
    if (range && (turns < range[0] || turns > range[1])) add('actions', turns, kind === 'boss' ? `≤ ${range[1]}` : `${range[0]}–${range[1]}`);
    for (const c of cells) {
      const win = c.stats.win * 100;
      if (Math.abs(win - mean) > ORIGIN_SPREAD) add(c.origin, win, `${Math.round(mean - ORIGIN_SPREAD)}–${Math.round(mean + ORIGIN_SPREAD)}% (mean ± ${ORIGIN_SPREAD})`);
    }
  }
  return out;
}

/**
 * The misses of the reference run (`tierMisses(deepTable(TIER_FIGHTS))`) that are known and written down in
 * docs/systems/combat.md §9 with their reason; `balance.test.ts` fails on any miss that is not listed here and on
 * any entry that no longer misses. Shrinking this list is the open work of the balance pass.
 */
export const KNOWN_MISSES: readonly string[] = [
  // WAIVED (coordinator, #801): a fresh starter's first standard room of the Ossuary may read 97–100% — a
  // healthy new hero should not die in room one. "No cell at 100%" applies from the third fight of a run on
  // (`balance.test.ts` checks the third in a row: below 99.5% for every origin).
  'ossuary L1 combat, starter: mean',
  'ossuary L1 combat, starter: templar never lost',
  'ossuary L1 combat, starter: hunter never lost',
  'ossuary L1 combat, starter: gravedigger never lost',
  // ADR 0024: an occultist who loses the dagger arm in room one now kicks on instead of slapping (the dagger is
  // his weakest blow anyway): the waived room reads 100% for him too.
  'ossuary L1 combat, starter: occultist never lost',
  // The Rat Mother lies behind her litter and the level-8 hunter shoots over it: at speed 128 he gives her and
  // her brood two turns for the three the others give them, and neither her damage nor her brood's pace moves
  // his number (tried). He is the answer to this boss, a point or two past the ±15.
  'ossuary L2 boss, l8: hunter',
  // The other side of the same cell: the occultist was its low origin at the edge of the band (48% against 48–78);
  // the boss tier's damage raised for ADR 0024 (1.55 → 1.7) puts him 1–4 points under it.
  'ossuary L2 boss, l8: occultist',
  // ADR 0024: the Bleeding Saint is the boss the improvised attacks help most (her embrace takes arms, and a hero
  // who kicks on finishes her: 63% → 69%); the boss tier's damage is set for the Bone Warden's arrivals
  // (55–58% for a healthy level-3 hero, ADR 0023), not for her. Her own numbers are the next step.
  'crimson_cathedral L2 boss, l12: mean',
  // ADR 0024: the under-levelled Cathedral rooms gained a point and a half (74% → 75.5%, band 65–75) and lost
  // their fraction of an action (20.2 → under 20).
  'crimson_cathedral L3 combat, l12 (one tier under): mean',
];

export function formatMisses(misses: readonly TierMiss[]): string {
  return ['| cell | what | measured | target |', '|---|---|---|---|', ...misses.map((m) => `| ${m.scenario} | ${m.what} | ${m.what === 'actions' ? m.value.toFixed(1) : `${Math.round(m.value)}%`} | ${m.target} |`)].join('\n');
}

/** One line per scenario, a win-rate column per origin. */
export function formatWinGrid(rows: readonly BalanceRow[]): string {
  const scenarios = [...new Set(rows.map((r) => r.scenario))];
  const lines = scenarios.map((sc) => {
    const cells = ORIGINS.map((o) => rows.find((r) => r.scenario === sc && r.origin === o)?.stats);
    const mean = cells.reduce((n, c) => n + (c?.win ?? 0), 0) / cells.length;
    const turns = cells.reduce((n, c) => n + (c?.turns ?? 0), 0) / cells.length;
    return `| ${sc} | ${cells.map((c) => (c ? pct(c.win) : '')).join(' | ')} | ${pct(mean)} | ${num(turns, 0)} |`;
  });
  return [`| scenario | ${ORIGINS.join(' | ')} | mean | actions |`, `|---|${ORIGINS.map(() => '---').join('|')}|---|---|`, ...lines].join('\n');
}

const pct = (v: number): string => `${Math.round(v * 100)}%`;
const num = (v: number, d = 1): string => v.toFixed(d);

export function formatTable(rows: readonly BalanceRow[]): string {
  const head = '| scenario | origin | win | fled | actions | in 8–20 | HP lost | stress | wounds | items | on Death\'s Door |';
  const sep = '|---|---|---|---|---|---|---|---|---|---|---|';
  const lines = rows.map(
    (r) =>
      `| ${r.scenario} | ${r.origin} | ${pct(r.stats.win)} | ${pct(r.stats.fled)} | ${num(r.stats.turns)} | ${pct(r.stats.turnsInBand)} | ${num(r.stats.hpLostPct, 0)}% | ${num(r.stats.stress)} | ${num(r.stats.wounds, 2)} | ${num(r.stats.itemsUsed, 2)} | ${pct(r.stats.deathsDoor)} |`,
  );
  return [head, sep, ...lines].join('\n');
}
