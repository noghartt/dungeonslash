/**
 * Expedition-level measurements for balance work (docs/systems/world.md "Expedition targets"): the bot plays
 * seeded expeditions through the public API and we count how many survive, reach and kill the boss, and how the
 * deaths happen. Pure and deterministic; used by expeditions.bench.test.ts and by tools' `sim:expeditions`.
 */
import { createRng, hashSeed, seedRng } from '../../core/rng';
import { EQUIP_SLOTS, ORIGINS, RULE_FLAGS, type DungeonId, type OriginId, type RoomType } from '../../data/ids';
import { allocatableNodes, allocateNode, grantXp, xpToNext } from '../stats';
import { tunedLevel } from '../combat';
import { generateItem } from '../items';
import type { EquipSlot } from '../../data/ids';
import type { DeathCause, GameState } from '../types';
import { createBot, newGame, playExpedition, type BotPolicy } from './index';
import { settleHero, statsOf } from './hero';
import { healBody, partMaxHp, totalHp } from '../body';

/**
 * "Healthy on entry" (coordinator #914, one definition for sim-world and tools): total HP hides the danger, so it
 * is judged by the vital parts and the limbs that decide fights. The hero walks into the room with
 *  - head and torso each at ≥ HEALTHY_VITAL_PCT % of their own maximum,
 *  - no mangled or severed weapon arm (armR) or leg without a prosthetic,
 *  - not starving, and light ≥ HEALTHY_MIN_LIGHT.
 */
export const HEALTHY_VITAL_PCT = 50;
export const HEALTHY_MIN_LIGHT = 20;

export function healthyOnEntry(state: GameState): boolean {
  const hero = state.hero;
  const run = state.run;
  if (!hero || !run) return false;
  const maxHp = statsOf(state).stats.maxHp;
  for (const part of ['head', 'torso'] as const) {
    if (100 * hero.body.parts[part].hp < HEALTHY_VITAL_PCT * partMaxHp(maxHp, part)) return false;
  }
  for (const limb of ['armR', 'legL', 'legR'] as const) {
    const c = hero.body.parts[limb].condition;
    if ((c === 'mangled' || c === 'severed') && !hero.body.prosthetics[limb]) return false;
  }
  return !run.hunger.starving && run.light >= HEALTHY_MIN_LIGHT;
}

/**
 * Why an expedition ended in death (one classifier, #914 / #958), in this order:
 *  - `hazard`: the step that killed was the move itself (starvation or bleeding on the way, a sprung trap, an
 *    entry effect), whatever the room and the hero's health; also deaths between rooms;
 *  - `boss` / `elite`: died in that room, whatever his health;
 *  - in a standard room's fight: `healthy` when he walked in healthy (`healthyOnEntry`; the number #357 caps at
 *    25 %, judged on ALL of them, #996), else `greed` (pushed on while not healthy);
 *  - any other room: `greed` when walked into while not healthy, else `hazard`.
 * `underLevelled` (`isUnderLevelled`: any death below the fatal depth's tuned level − 2) is an extra,
 * informational count across the classes, never subtracted from the judged share (#996).
 */
export type DeathClass = 'boss' | 'elite' | 'healthy' | 'greed' | 'hazard';
export const DEATH_CLASSES: readonly DeathClass[] = ['greed', 'boss', 'elite', 'healthy', 'hazard'];
/** At tier = level ≥ tunedLevel − AT_TIER_SLACK (#958). */
export const AT_TIER_SLACK = 2;

export interface DeathFacts {
  /** The bot action of the fatal step. */
  action: string;
  /** The room the hero was in ('map' = between rooms). */
  room: RoomType | 'map';
  /** Healthy (`healthyOnEntry`) on the step before walking into that room. */
  healthyAtEntry: boolean;
  heroLevel: number;
  /** The level the depth is tuned for (sim/combat `tunedLevel`); undefined = unknown, never under-levelled. */
  tunedLevel?: number;
}

export function classifyDeath(f: DeathFacts): DeathClass {
  if (f.action === 'moveTo' || f.room === 'map') return 'hazard';
  if (f.room === 'boss') return 'boss';
  if (f.room === 'elite') return 'elite';
  if (f.room === 'combat' && isFightStep(f.action)) return f.healthyAtEntry ? 'healthy' : 'greed';
  return f.healthyAtEntry ? 'hazard' : 'greed';
}

const isFightStep = (action: string): boolean => action === 'advanceCombat' || action === 'commandCombat';

/** Informational (#996): any death of a hero below the fatal depth's tuned level − 2, whatever its class. */
export function isUnderLevelled(f: DeathFacts): boolean {
  return f.tunedLevel !== undefined && f.heroLevel < f.tunedLevel - AT_TIER_SLACK;
}

/** One expedition, for reporters (tools' `sim:expeditions`). */
export interface ExpeditionRun {
  seed: number;
  origin: OriginId;
  outcome: 'dead' | 'extracted' | 'stuck';
  depth: number;
  reachedBoss: boolean;
  killedBoss: boolean;
  rooms: number;
  deathClass: DeathClass | null;
  cause: DeathCause | null;
  /** The room type of the death ('map' = between rooms). */
  deathRoom: RoomType | 'map' | null;
}

export type ExpeditionScenario = 'first' | 'veteran' | 'abbey';
/** Every scenario `measureExpeditions` knows, in the order reporters print them (tools' `sim:expeditions` reads it). */
export const EXPEDITION_SCENARIOS: readonly ExpeditionScenario[] = ['first', 'veteran', 'abbey'];

export interface ExpeditionStats {
  scenario: ExpeditionScenario;
  n: number;
  /** Fractions 0..1. */
  survived: number;
  reachedBoss: number;
  killedBoss: number;
  reachedDepth2: number;
  extractedFromDepth2: number;
  /** Deaths of class `healthy`: a standard room's fight, entered healthy (`healthyOnEntry`). */
  healthyStandardDeaths: number;
  /** Deaths by class (see `DeathClass`). */
  deathClasses: Record<DeathClass, number>;
  /** Informational: deaths below the fatal depth's tuned level − 2 (`isUnderLevelled`), counted inside the classes. */
  underLevelledDeaths: number;
  deaths: number;
  /** Mean hero level (fractional: XP into the level counts) and rooms entered when walking into the depth-1 boss. */
  meanLevelAtBoss: number;
  meanRoomsAtBoss: number;
  /** Mean light when walking into the depth-1 boss (after the room's own decay). */
  meanLightAtBoss: number;
  meanStressAtBoss: number;
  /** Mean fights fought before walking into the depth-1 boss. */
  meanFightsAtBoss: number;
  /** Arrivals at the depth-1 boss after at most 2 fights (a careful road, #935), and how many were level 3+. */
  fewFightsAtBoss: { arrived: number; level3: number };
  /** Arrivals at the depth-1 boss by actual hero level, how many killed it, and the subset that walked in at ≥ 90% HP. */
  bossByLevel: Record<number, { arrived: number; killed: number; healthy: number; healthyKilled: number }>;
  /** Expeditions that ran out of steps or got stuck (neither dead nor extracted). */
  stuck: number;
  deathCauses: Partial<Record<DeathCause, number>>;
  deathRooms: Partial<Record<RoomType | 'map', number>>;
  meanRooms: number;
  meanFights: number;
  byOrigin: Record<OriginId, { n: number; survived: number; killedBoss: number }>;
}

const GEAR_SLOTS: readonly EquipSlot[] = ['head', 'chest', 'hands', 'legs', 'feet', 'mainHand', 'offHand'];

/** A level-4 hero whose worn gear is one tier up (magic, item level 2) and some savings: the "veteran" proxy. */
export function makeVeteran(state: GameState, seed: number): void {
  const hero = state.hero!;
  let need = 0;
  for (let l = 1; l < 4; l++) need += xpToNext(l);
  grantXp(hero, need);
  while (hero.skillPoints > 0) {
    const node = allocatableNodes(hero)[0];
    if (!node || !allocateNode(hero, node).ok) break;
  }
  const ctx = { rng: seedRng(seed * 7 + 1), ids: state.ids };
  for (const slot of GEAR_SLOTS) {
    const item = hero.inventory.equipment[slot];
    if (!item || item.contents) continue;
    const up = generateItem(item.baseId, ctx, { ilvl: 2, rarity: 'magic' });
    hero.inventory.equipment[slot] = up;
  }
  // a rested village hero: full HP and essence at the new maxima, prepared slots matching the build
  const stats = statsOf(state);
  healBody(hero.body, stats.stats.maxHp * 2, stats.stats.maxHp, ctx);
  hero.essence = Math.max(0, stats.stats.maxEssence);
  settleHero(state);
  state.village.gold += 300;
}

/** The hero the Drowned Abbey's first level is tuned for (ADR 0029): `tunedLevel('drowned_abbey', 1)`, gear two tiers up. */
export const ABBEY_PROXY = { ilvl: 6, rarity: 'rare', gold: 600 } as const;
/** What a level-12 hunter packs for the third dungeon (the bot buys it from the proxy's savings). */
export const ABBEY_SUPPLIES: BotPolicy['supplies'] = { ration: 3, return_bell: 1, torch_bundle: 4, blood_vial: 5, field_surgery_kit: 1, bandage: 3, splint: 1, antiseptic: 2, tourniquet: 1 };

/**
 * The abbey's proxy: a hero at the level its first level is tuned for (12), the points on seeded nodes that are not
 * keystones, everything worn but the containers regenerated as rare at item level 6 (the `l12` tier of the fight
 * yardstick, sim/combat `veteran`), rested, with savings for supplies — and the first boss of the Crimson
 * Cathedral dead, which is what opens the abbey at the Gate.
 */
export function makeAbbeyVeteran(state: GameState, seed: number): void {
  const hero = state.hero!;
  const level = tunedLevel('drowned_abbey', 1);
  let need = 0;
  for (let l = 1; l < level; l++) need += xpToNext(l);
  grantXp(hero, need);
  const rng = createRng(hashSeed(seed, 'abbey proxy'));
  const keystones: readonly string[] = RULE_FLAGS;
  for (let guard = 0; hero.skillPoints > 0 && guard < 200; guard++) {
    const nodes = allocatableNodes(hero);
    const plain = nodes.filter((id) => !keystones.includes(id));
    const options = plain.length > 0 ? plain : nodes;
    if (options.length === 0 || !allocateNode(hero, rng.pick(options)).ok) break;
  }
  const ctx = { rng: rng.state, ids: state.ids };
  for (const slot of EQUIP_SLOTS) {
    const item = hero.inventory.equipment[slot];
    if (!item || item.contents) continue;
    hero.inventory.equipment[slot] = generateItem(item.baseId, ctx, { ilvl: ABBEY_PROXY.ilvl, rarity: ABBEY_PROXY.rarity });
  }
  const stats = statsOf(state);
  healBody(hero.body, stats.stats.maxHp * 2, stats.stats.maxHp, ctx);
  hero.essence = Math.max(0, stats.stats.maxEssence);
  settleHero(state);
  state.village.gold += ABBEY_PROXY.gold;
  state.village.progress = { ...state.village.progress, ossuary: Math.max(1, state.village.progress.ossuary ?? 0), crimson_cathedral: Math.max(1, state.village.progress.crimson_cathedral ?? 0) };
  for (const d of ['crimson_cathedral', 'drowned_abbey'] as const) if (!state.village.unlockedDungeons.includes(d)) state.village.unlockedDungeons.push(d);
}

function hpPct(state: GameState): number {
  const max = statsOf(state).stats.maxHp;
  return max > 0 ? (100 * totalHp(state.hero!.body)) / max : 0;
}

export function measureExpeditions(opts: {
  seeds: number;
  scenario: ExpeditionScenario;
  seed0?: number;
  policy?: Partial<BotPolicy>;
  /** Origins to cycle through (default all four). */
  origins?: readonly OriginId[];
  /** Called with every expedition's record. */
  onRun?: (run: ExpeditionRun) => void;
  /**
   * The level a depth is tuned for, for the informational `underLevelled` count. Default: sim/combat `tunedLevel`
   * (#958), with its boss level for a death in the boss room.
   */
  tunedLevel?: (dungeon: DungeonId, depth: number, what: 'rooms' | 'boss') => number;
}): ExpeditionStats {
  const out: ExpeditionStats = {
    scenario: opts.scenario,
    n: 0,
    survived: 0,
    reachedBoss: 0,
    killedBoss: 0,
    reachedDepth2: 0,
    extractedFromDepth2: 0,
    healthyStandardDeaths: 0,
    deathClasses: { greed: 0, boss: 0, elite: 0, healthy: 0, hazard: 0 },
    underLevelledDeaths: 0,
    deaths: 0,
    stuck: 0,
    meanLevelAtBoss: 0,
    meanRoomsAtBoss: 0,
    meanLightAtBoss: 0,
    meanStressAtBoss: 0,
    meanFightsAtBoss: 0,
    fewFightsAtBoss: { arrived: 0, level3: 0 },
    bossByLevel: {},
    deathCauses: {},
    deathRooms: {},
    meanRooms: 0,
    meanFights: 0,
    byOrigin: Object.fromEntries(ORIGINS.map((o) => [o, { n: 0, survived: 0, killedBoss: 0 }])) as ExpeditionStats['byOrigin'],
  };
  const seed0 = opts.seed0 ?? 1;
  for (let i = 0; i < opts.seeds; i++) {
    const seed = seed0 + i;
    const origins = opts.origins && opts.origins.length > 0 ? opts.origins : ORIGINS;
    const origin = origins[i % origins.length] as OriginId;
    const state = newGame({ seed, origin, name: `Proxy ${seed}` });
    if (opts.scenario === 'veteran') makeVeteran(state, seed);
    if (opts.scenario === 'abbey') makeAbbeyVeteran(state, seed);
    const bot = createBot(seed * 31 + 7, { maxDepth: opts.scenario === 'veteran' ? 2 : 1, ...(opts.scenario === 'abbey' ? { dungeon: 'drowned_abbey' as const, supplies: ABBEY_SUPPLIES } : {}), ...opts.policy });
    let reachedBoss = false;
    let levelAtBoss = 0;
    let healthyAtBoss = false;
    let healthyBefore = true;
    let healthyAtEntry = true;
    let roomType: RoomType | 'map' = 'map';
    let deathClass: DeathClass | null = null;
    let deathCause: DeathCause | null = null;
    let deathRoom: RoomType | 'map' | null = null;
    const r = playExpedition(state, bot, {
      maxSteps: 20000,
      onStep: (step, s) => {
        const run = s.run;
        if (!run) return;
        // the room the hero walked into, even when the entry itself killed him (starvation, a sprung trap…)
        const entered = step.runEvents.find((e) => e.type === 'roomEntered');
        if (entered && entered.type === 'roomEntered') {
          roomType = entered.roomType;
          healthyAtEntry = healthyBefore;
          if (entered.roomType === 'boss' && run.depth === 1 && !reachedBoss) {
            reachedBoss = true;
            const h = s.hero!;
            levelAtBoss = h.level;
            healthyAtBoss = hpPct(s) >= 90;
            out.meanLevelAtBoss += h.level + h.xp / xpToNext(h.level);
            out.meanRoomsAtBoss += run.counters.roomsEntered;
            out.meanLightAtBoss += run.light;
            out.meanStressAtBoss += h.mind.stress;
            out.meanFightsAtBoss += run.counters.fights;
            if (run.counters.fights <= 2) {
              out.fewFightsAtBoss.arrived += 1;
              if (h.level >= 3) out.fewFightsAtBoss.level3 += 1;
            }
          }
        }
        if (step.action !== 'moveTo') healthyBefore = healthyOnEntry(s);
        if (step.runEvents.some((e) => e.type === 'died')) {
          const cause = run.ended?.outcome === 'dead' ? run.ended.cause : 'damage';
          const where: RoomType | 'map' = step.action === 'moveTo' && !entered ? 'map' : roomType;
          out.deathCauses[cause] = (out.deathCauses[cause] ?? 0) + 1;
          out.deathRooms[where] = (out.deathRooms[where] ?? 0) + 1;
          const tuned = (opts.tunedLevel ?? tunedLevel)(run.dungeon, run.depth, where === 'boss' ? 'boss' : 'rooms');
          const facts = { action: step.action, room: where, healthyAtEntry, heroLevel: s.hero!.level, tunedLevel: tuned };
          const cls = classifyDeath(facts);
          if (isUnderLevelled(facts)) out.underLevelledDeaths += 1;
          out.deathClasses[cls] += 1;
          if (cls === 'healthy') out.healthyStandardDeaths += 1;
          deathClass = cls;
          deathCause = cause;
          deathRoom = where;
        }
      },
    });
    const last = state.lastRun;
    opts.onRun?.({
      seed,
      origin,
      outcome: r.outcome,
      depth: last?.counters.deepest ?? r.depth,
      reachedBoss,
      killedBoss: (last?.counters.bossesKilled ?? 0) > 0,
      rooms: last?.counters.roomsEntered ?? 0,
      deathClass,
      cause: deathCause,
      deathRoom,
    });
    const o = out.byOrigin[origin];
    out.n += 1;
    o.n += 1;
    if (r.outcome === 'extracted') {
      out.survived += 1;
      o.survived += 1;
      if ((last?.depth ?? 1) >= 2) out.extractedFromDepth2 += 1;
    } else if (r.outcome === 'dead') out.deaths += 1;
    else out.stuck += 1;
    if (reachedBoss) {
      out.reachedBoss += 1;
      const b = (out.bossByLevel[levelAtBoss] ??= { arrived: 0, killed: 0, healthy: 0, healthyKilled: 0 });
      const won = (last?.counters.bossesKilled ?? 0) > 0;
      b.arrived += 1;
      if (won) b.killed += 1;
      if (healthyAtBoss) {
        b.healthy += 1;
        if (won) b.healthyKilled += 1;
      }
    }
    if ((last?.counters.bossesKilled ?? 0) > 0) {
      out.killedBoss += 1;
      o.killedBoss += 1;
    }
    if ((last?.counters.deepest ?? 1) >= 2) out.reachedDepth2 += 1;
    out.meanRooms += last?.counters.roomsEntered ?? 0;
    out.meanFights += last?.counters.fights ?? 0;
  }
  const n = Math.max(1, out.n);
  const atBoss = Math.max(1, Math.round(out.reachedBoss));
  out.meanLevelAtBoss = Math.round((100 * out.meanLevelAtBoss) / atBoss) / 100;
  out.meanRoomsAtBoss = Math.round((10 * out.meanRoomsAtBoss) / atBoss) / 10;
  out.meanLightAtBoss = Math.round(out.meanLightAtBoss / atBoss);
  out.meanStressAtBoss = Math.round(out.meanStressAtBoss / atBoss);
  out.meanFightsAtBoss = Math.round((10 * out.meanFightsAtBoss) / atBoss) / 10;
  for (const k of ['survived', 'reachedBoss', 'killedBoss', 'reachedDepth2', 'extractedFromDepth2'] as const) out[k] = Math.round((1000 * out[k]) / n) / 1000;
  out.meanRooms = Math.round((10 * out.meanRooms) / n) / 10;
  out.meanFights = Math.round((10 * out.meanFights) / n) / 10;
  return out;
}

export function formatExpeditionStats(s: ExpeditionStats): string {
  const pct = (x: number): string => `${Math.round(x * 100)}%`;
  const origins = Object.entries(s.byOrigin)
    .map(([o, v]) => `${o} ${v.survived}/${v.n} surv, ${v.killedBoss} boss`)
    .join(' · ');
  return [
    `${s.scenario}: n=${s.n} survived ${pct(s.survived)} · reached boss ${pct(s.reachedBoss)} · killed boss ${pct(s.killedBoss)} · depth 2 ${pct(s.reachedDepth2)} · extracted from depth 2 ${pct(s.extractedFromDepth2)}`,
    `  deaths ${s.deaths}, stuck ${s.stuck} classes ${JSON.stringify(s.deathClasses)} (of them under-levelled: ${s.underLevelledDeaths}) causes ${JSON.stringify(s.deathCauses)} rooms ${JSON.stringify(s.deathRooms)} · rooms/run ${s.meanRooms} fights/run ${s.meanFights} · at the boss: level ${s.meanLevelAtBoss} after ${s.meanRoomsAtBoss} rooms and ${s.meanFightsAtBoss} fights, light ${s.meanLightAtBoss}, stress ${s.meanStressAtBoss}`,
    `  ≤ 2 fights before the boss: ${s.fewFightsAtBoss.arrived} arrived, ${s.fewFightsAtBoss.level3} at level 3+ · boss by arrival level: ${Object.entries(s.bossByLevel)
      .map(([l, b]) => `L${l} ${b.arrived} arrived, ${b.killed} killed (${pct(b.arrived ? b.killed / b.arrived : 0)}); at ≥90% HP ${b.healthy}, ${b.healthyKilled} killed (${pct(b.healthy ? b.healthyKilled / b.healthy : 0)})`)
      .join(' · ')}`,
    `  ${origins}`,
  ].join('\n');
}
