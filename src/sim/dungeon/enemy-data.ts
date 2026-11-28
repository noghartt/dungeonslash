/**
 * Bridge to sim-combat's enemy registry (src/data/enemies): encounter tables, preferred ranks, sizes, names.
 */
import type { CreatureId, DungeonId } from '../../data/ids';
import { encountersFor, findEncounter, findEnemy } from '../../data/enemies';
import type { EncounterDef } from '../types';

/** Encounter defs of a dungeon and kind usable at a depth (sim-combat clamps endless depths). */
export function encounterTable(dungeon: DungeonId, kind: 'combat' | 'elite' | 'boss', depth: number): EncounterDef[] {
  return encountersFor(dungeon, depth, kind).filter((e) => e.weight > 0);
}

export function findEncounterDef(id: string): EncounterDef | undefined {
  return findEncounter(id);
}

export function preferredRank(id: CreatureId): number {
  return findEnemy(id)?.preferredRanks[0] ?? 1;
}

export function creatureSize(id: CreatureId): 1 | 2 {
  return findEnemy(id)?.size ?? 1;
}

export function creatureName(id: CreatureId): string {
  return (
    findEnemy(id)?.name ??
    id
      .split('_')
      .map((w) => (w.length > 0 ? (w[0] as string).toUpperCase() + w.slice(1) : w))
      .join(' ')
  );
}

/** The boss of an encounter (tier 'boss'), whatever its escort; falls back to the first enemy. */
export function bossOf(encounter: { enemies: readonly { id: CreatureId }[] }): CreatureId | undefined {
  return encounter.enemies.find((e) => findEnemy(e.id)?.tier === 'boss')?.id ?? encounter.enemies[0]?.id;
}
