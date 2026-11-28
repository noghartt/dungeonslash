/**
 * Bridge to sim-combat's enemy registry (src/data/enemies): encounter tables, preferred ranks, sizes, names.
 * Kept in one file so the rest of sim/dungeon does not care whether the registry has landed.
 */
import type { CreatureId, DungeonId } from '../../data/ids';
import type { EncounterDef } from '../types';

const ENCOUNTERS: readonly EncounterDef[] = [];

/** Back-rank enemies when no EnemyDef is available. */
const BACKLINE = new Set<CreatureId>(['skeleton_archer', 'crypt_acolyte', 'crimson_priest', 'abyssal_priest']);

/**
 * Encounter defs of a dungeon and kind usable at a depth. Deeper than every table (endless depths) the deepest
 * tables are reused: an encounter whose `maxDepth` is the dungeon's maximum stays available.
 */
export function encounterTable(dungeon: DungeonId, kind: 'combat' | 'elite' | 'boss', depth: number): EncounterDef[] {
  const own = ENCOUNTERS.filter((e) => e.dungeon === dungeon && e.kind === kind && e.weight > 0);
  if (own.length === 0) return [];
  const deepest = Math.max(...own.map((e) => e.minDepth));
  const d = Math.min(depth, deepest);
  return own.filter((e) => e.minDepth <= d && (e.maxDepth === undefined || e.maxDepth >= d));
}

export function findEncounterDef(id: string): EncounterDef | undefined {
  return ENCOUNTERS.find((e) => e.id === id);
}

export function preferredRank(id: CreatureId): number {
  return BACKLINE.has(id) ? 3 : 1;
}

export function creatureSize(_id: CreatureId): 1 | 2 {
  return 1;
}

export function creatureName(id: CreatureId): string {
  return id
    .split('_')
    .map((w) => (w.length > 0 ? (w[0] as string).toUpperCase() + w.slice(1) : w))
    .join(' ');
}
