/**
 * sim/run — the expedition flow: new game, enter, move, resolve rooms, fights, descend, extract, die
 * (GDD §2, §9, ADR 0007). Owner: sim-world (Phase 2).
 *
 * STUB: signatures are the contract; bodies arrive in Phase 2.
 * Every action takes the whole `GameState`, mutates it and returns `RunEvent`s for the presentation layer.
 * Flow: `enterDungeon` → [`moveTo` → (`resolveRoom`)* → (`advanceCombat`)* → loot → `leaveRoom`]* → boss →
 * `descend` | `extract` … or `die`; then `returnToVillage` clears the finished run.
 */
import { notImplemented } from '../../core/errors';
import type { DungeonId } from '../../data/ids';
import type {
  CombatCommand,
  CombatEvent,
  ExtractionMethod,
  GameState,
  InstanceId,
  NewGameOptions,
  Result,
  RoomId,
  RunEvent,
  DeathCause,
  UseItemTarget,
} from '../types';

const todo = (fn: string): never => notImplemented(`sim/run.${fn}`);

/**
 * A fresh save: hero of the origin with its kit (sim/stats.createHero), village with 250 gold, empty stash and
 * stocked shops, no run. Defaults: name "Nameless", origin `templar`, seed 1.
 */
export function newGame(opts?: NewGameOptions): GameState {
  return todo('newGame');
}

/** Things worth warning about at the Gate: no light source, no rations, empty belt, unspent points… */
export function loadoutWarnings(state: GameState): { id: string; text: string; severe: boolean }[] {
  return todo('loadoutWarnings');
}

/** Start an expedition at depth 1: creates `state.run` (map, light 100, hunger), restocks nothing yet. */
export function enterDungeon(state: GameState, dungeon: DungeonId): Result<RunEvent[]> {
  return todo('enterDungeon');
}

/**
 * Enter a room reachable from the current position: light −6, hunger, wounds and statuses tick, darkness stress,
 * then the room is generated; fights start at once on an ambush or for combat rooms (`room.phase` 'combat').
 */
export function moveTo(state: GameState, roomId: RoomId): Result<RunEvent[]> {
  return todo('moveTo');
}

/** Pick a choice of the current room prompt (search the curio, open the chest, pray, rest, take the ladder…). */
export function resolveRoom(state: GameState, choiceId: string): Result<RunEvent[]> {
  return todo('resolveRoom');
}

/**
 * Resolve the next action of the room's fight (sim/combat.next on `run.room.combat`). When the fight ends this
 * also applies the result: XP and level-ups, loot grid, room phase, boss aftermath, death (it calls `die`
 * itself) or the retreat of a fled fight — the exact state after each outcome is specified on `AfterFight` in
 * types.ts (contract-2).
 * `runEvents` is non-empty only on the call that ends the fight.
 */
export function advanceCombat(state: GameState): { events: CombatEvent[]; runEvents: RunEvent[] } {
  return todo('advanceCombat');
}

/** Queue a player command for the room's fight. */
export function commandCombat(state: GameState, cmd: CombatCommand): CombatEvent[] {
  return todo('commandCombat');
}

/**
 * Use a consumable outside combat (bandage a wound, eat, light a torch bundle, ring the return bell, drink
 * lethe water to refund `target.nodeId`…). See `UseItemTarget` (contract-2: same shape as before plus `nodeId`).
 */
export function useItem(state: GameState, itemId: InstanceId, target?: UseItemTarget): Result<RunEvent[]> {
  return todo('useItem');
}

/** Leave a finished room (loot left behind is lost): back to the map, or to the aftermath after a boss. */
export function leaveRoom(state: GameState): Result<RunEvent[]> {
  return todo('leaveRoom');
}

/** How the hero could leave the dungeon right now, if at all (GDD §9.1 "Extraction"). */
export function canExtract(state: GameState): ExtractionMethod | null {
  return todo('canExtract');
}

/** After a boss: go one level deeper (new map, harder, better loot; everything is kept). */
export function descend(state: GameState): Result<RunEvent[]> {
  return todo('descend');
}

/** Leave alive: deposit carried coins, fill `lastRun`, run status `extracted`. */
export function extract(state: GameState, method: ExtractionMethod): Result<RunEvent[]> {
  return todo('extract');
}

/**
 * Death (ADR 0007): lose everything equipped and carried except the pouch, gain a negative trauma, the hero is
 * patched up to walk (Death's Door cleared, HP low), fill `lastRun`, run status `dead`.
 */
export function die(state: GameState, cause: DeathCause): RunEvent[] {
  return todo('die');
}

/** After the death / extraction screen: remove the finished run, restock shops, count the expedition. */
export function returnToVillage(state: GameState): Result {
  return todo('returnToVillage');
}
