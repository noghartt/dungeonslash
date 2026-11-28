/**
 * Encounters for combat / elite / boss rooms and ambush odds (GDD §9.1).
 *
 * Encounter data (EncounterDef) belongs to sim-combat (src/data/enemies ENCOUNTERS); this module picks from it by
 * dungeon / kind / depth (endless depths reuse the deepest tables) and falls back to composing a group from the
 * DungeonDef's enemy lists when no table fits. Darkness adds enemies and levels (LIGHT_BAND_EFFECTS).
 */
import { rngFrom, type Rng } from '../../core/rng';
import { clamp } from '../../core/math';
import { MAX_ENEMIES, type CreatureId, type DungeonId, type Rank, type RoomType } from '../../data/ids';
import { bossForDepth, getDungeon } from '../../data/dungeons';
import type { EncounterDef, EncounterInstance, GameState, RngState } from '../types';
import { lightEffects } from './light';
import { effectiveLight, heroStats } from './checks';
import { creatureSize, encounterTable, preferredRank } from './enemy-data';

export type EncounterKind = 'combat' | 'elite' | 'boss';

/** Enemies in a normal fight by depth: [min, max]. */
export function groupSize(depth: number): [number, number] {
  if (depth <= 1) return [2, 3];
  if (depth === 2) return [2, 4];
  return [3, 4];
}

function place(ids: CreatureId[], level: number): EncounterInstance['enemies'] {
  const sorted = ids
    .map((id, i) => ({ id, i, pref: preferredRank(id) }))
    .sort((a, b) => a.pref - b.pref || a.i - b.i)
    .slice(0, MAX_ENEMIES);
  return sorted.map((e, i) => ({ id: e.id, rank: (i + 1) as Rank, level }));
}

function compose(dungeon: DungeonId, depth: number, kind: EncounterKind, rng: Rng, level: number): EncounterInstance {
  const def = getDungeon(dungeon);
  if (kind === 'boss') {
    const boss = bossForDepth(dungeon, depth);
    return { encounterId: `boss_${boss}`, enemies: [{ id: boss, rank: 1, level }] };
  }
  const [lo, hi] = groupSize(depth);
  const ids: CreatureId[] = [];
  if (kind === 'elite' && def.elites.length > 0) ids.push(rng.pick(def.elites));
  const n = kind === 'elite' ? rng.int(1, Math.max(1, hi - 2)) : rng.int(lo, hi);
  for (let i = 0; i < n; i++) ids.push(rng.pick(def.enemies));
  return { enemies: place(ids, level) };
}

function fromDef(enc: EncounterDef, level: number): EncounterInstance {
  const enemies = enc.enemies.map((e) => ({ id: e.id, rank: e.rank, level })).sort((a, b) => a.rank - b.rank);
  return { encounterId: enc.id, enemies };
}

/** Free ranks after the last occupied one (size-2 creatures fill two). */
function nextFreeRank(enc: EncounterInstance): Rank | null {
  let last = 0;
  for (const e of enc.enemies) last = Math.max(last, e.rank + creatureSize(e.id) - 1);
  return last < MAX_ENEMIES ? ((last + 1) as Rank) : null;
}

export function rollEncounter(dungeon: DungeonId, depth: number, kind: EncounterKind, light: number, rngState: RngState): EncounterInstance {
  const rng = rngFrom(rngState);
  const d = Math.max(1, Math.floor(depth));
  const band = lightEffects(light);
  const level = d + (kind === 'boss' ? 0 : band.enemyLevels);
  const table = encounterTable(dungeon, kind, d);
  let enc: EncounterInstance;
  if (kind === 'boss') {
    const boss = bossForDepth(dungeon, d);
    const own = table.filter((e) => e.enemies.some((x) => x.id === boss));
    enc = own.length > 0 ? fromDef(rng.weighted(own, (e) => e.weight), level) : compose(dungeon, d, kind, rng, level);
    return enc;
  }
  enc = table.length > 0 ? fromDef(rng.weighted(table, (e) => e.weight), level) : compose(dungeon, d, kind, rng, level);
  // darkness: one more enemy from the dungeon's list
  if (rng.chance(band.extraEnemy) && enc.enemies.length < MAX_ENEMIES) {
    const rank = nextFreeRank(enc);
    if (rank !== null) {
      const id = rng.pick(getDungeon(dungeon).enemies);
      enc.enemies.push({ id, rank, level });
    }
  }
  return enc;
}

/**
 * Ambush chance in percent (combat and elite rooms only; bosses and the rest never ambush): the light band's base
 * chance − 1.5 per PER above 10 + the hero's `ambushChance` stat, 0 with `cannot_be_surprised`, clamped 0..75.
 */
export function ambushChance(state: GameState, roomType: RoomType): number {
  if (roomType !== 'combat' && roomType !== 'elite') return 0;
  const run = state.run;
  if (!run || !state.hero) return 0;
  const stats = heroStats(state);
  if (stats.rules.includes('cannot_be_surprised')) return 0;
  const base = lightEffects(effectiveLight(state, stats)).ambush;
  const per = stats.attributes.PER ?? 10;
  return Math.round(clamp(base - 1.5 * (per - 10) + (stats.stats.ambushChance ?? 0), 0, 75));
}

/** Chance in percent that the hero catches the enemies unaware instead (bright light, sharp eyes). */
export function surpriseChance(state: GameState, roomType: RoomType): number {
  if (roomType !== 'combat' && roomType !== 'elite') return 0;
  const run = state.run;
  if (!run || !state.hero) return 0;
  const stats = heroStats(state);
  const light = effectiveLight(state, stats);
  const per = stats.attributes.PER ?? 10;
  return Math.round(clamp(4 + 2 * (per - 10) + (light >= 76 ? 6 : light >= 51 ? 3 : 0), 0, 40));
}
