/**
 * sim/dungeon — level map generation (layered DAG), rooms, encounters, light bands (GDD §9).
 * Owner: sim-world (Phase 2).
 *
 * STUB: signatures are the contract; bodies arrive in Phase 2.
 * Content: src/data/dungeons (getDungeon), src/data/events (getEvent), src/data/enemies (getEncounter).
 * Everything here is seeded: the same (dungeon, depth, seed) gives the same map and the same rooms.
 */
import { notImplemented } from '../../core/errors';
import type { DungeonId, LightBand, RoomType } from '../../data/ids';
import type { EncounterInstance, GameState, LevelMap, MapNode, RoomId, RoomPrompt, RoomState, RngState } from '../types';

const todo = (fn: string): never => notImplemented(`sim/dungeon.${fn}`);

/** A level map: 9–12 rows, 2–4 nodes per row, every node reachable, one boss in the last row (GDD §9.1). */
export function generateLevel(dungeon: DungeonId, depth: number, seed: number): LevelMap {
  return todo('generateLevel');
}

/** Problems of a map (unreachable nodes, dead ends before the boss, edges skipping rows…); empty = valid. */
export function validateLevel(map: LevelMap): string[] {
  return todo('validateLevel');
}

export function getNode(map: LevelMap, id: RoomId): MapNode {
  return todo('getNode');
}

/** Rooms the hero may enter next: row 0 when `position` is null, else the `next` of the current node. */
export function availableMoves(map: LevelMap, position: RoomId | null): RoomId[] {
  return todo('availableMoves');
}

/** Light band of a light value (LIGHT_BAND_MIN). */
export function lightBand(light: number): LightBand {
  return todo('lightBand');
}

/** An encounter for a room: 1–4 enemies in ranks, scaled by depth and darkness. */
export function rollEncounter(dungeon: DungeonId, depth: number, kind: 'combat' | 'elite' | 'boss', light: number, rng: RngState): EncounterInstance {
  return todo('rollEncounter');
}

/**
 * Build the state of the room at `nodeId` for the current run (encounter, event, chest, merchant stock…),
 * seeded from the run seed and the node id. Does not enter it; sim/run does.
 */
export function generateRoom(state: GameState, nodeId: RoomId): RoomState {
  return todo('generateRoom');
}

/** The prompt of a room in its current state (choices enabled / disabled for this hero). */
export function roomPrompt(state: GameState, room: RoomState): RoomPrompt | null {
  return todo('roomPrompt');
}

/** Chance in percent that a room of this type is an ambush at this light for this hero. */
export function ambushChance(state: GameState, roomType: RoomType): number {
  return todo('ambushChance');
}
