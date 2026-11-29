/**
 * sim/run — the expedition flow: new game, enter, move, resolve rooms, fights, descend, extract, die
 * (GDD §2, §9, ADR 0007). Owner: sim-world. Rules: docs/systems/world.md.
 *
 * Every action takes the whole `GameState`, mutates it and returns `RunEvent`s for the presentation layer.
 * Flow: `enterDungeon` → [`moveTo` → (`resolveRoom`)* → (`advanceCombat`)* → loot → `leaveRoom`]* → boss →
 * `descend` | `extract` … or `die`; then `returnToVillage` clears the finished run.
 */
export { newGame, loadoutWarnings, type LoadoutWarning } from './new-game';
import * as flow from './flow';
import * as rooms from './rooms';
import * as fight from './fight';
import * as items from './use-item';
import { settleHero } from './hero';
import type { CombatEvent, DeathCause, ExtractionMethod, GameState, InstanceId, Result, RoomId, RunEvent, UseItemTarget } from '../types';
import type { DungeonId } from '../../data/ids';

/** Every successful public action ends with `settleHero` (maxima, essence, scroll slots follow the build). */
function settled<T>(state: GameState, r: T): T {
  if (typeof r === 'object' && r !== null && 'ok' in r && (r as { ok: boolean }).ok === false) return r;
  const events: RunEvent[] = [];
  settleHero(state, events);
  if (events.length > 0) {
    // hand the settle's events back with the action's own
    if (Array.isArray(r)) (r as RunEvent[]).push(...events);
    else if (typeof r === 'object' && r !== null && 'ok' in r && Array.isArray((r as { value?: unknown }).value)) ((r as unknown as { value: RunEvent[] }).value).push(...events);
    else if (typeof r === 'object' && r !== null && 'runEvents' in r) (r as { runEvents: RunEvent[] }).runEvents.push(...events);
  }
  return r;
}

export const enterDungeon = (state: GameState, dungeon: DungeonId): Result<RunEvent[]> => settled(state, flow.enterDungeon(state, dungeon));
export const moveTo = (state: GameState, roomId: RoomId): Result<RunEvent[]> => settled(state, flow.moveTo(state, roomId));
export const leaveRoom = (state: GameState): Result<RunEvent[]> => settled(state, flow.leaveRoom(state));
export const descend = (state: GameState): Result<RunEvent[]> => settled(state, flow.descend(state));
export const extract = (state: GameState, method: ExtractionMethod): Result<RunEvent[]> => settled(state, flow.extract(state, method));
export const die = (state: GameState, cause: DeathCause): RunEvent[] => {
  const events = flow.die(state, cause);
  return events.length > 0 ? settled(state, events) : events;
};
export const returnToVillage = (state: GameState): Result => settled(state, flow.returnToVillage(state));
export const resolveRoom = (state: GameState, choiceId: string): Result<RunEvent[]> => settled(state, rooms.resolveRoom(state, choiceId));
export const useItem = (state: GameState, itemId: InstanceId, target?: UseItemTarget): Result<RunEvent[]> => settled(state, items.useItem(state, itemId, target));
export const advanceCombat = (state: GameState): { events: CombatEvent[]; runEvents: RunEvent[] } => {
  const r = fight.advanceCombat(state);
  return r.runEvents.length > 0 ? settled(state, r) : r;
};
export { commandCombat } from './fight';
export { settleHero } from './hero';
export {
  isDungeonUnlocked,
  roomFlood,
  floodLightLoss,
  canExtract,
  extractionMethods,
  ROOM_XP_PER_DEPTH,
  BOSS_XP_PER_DEPTH,
  STARVATION_HP_PCT,
  STARVATION_STRESS,
  DEATH_PATCH_HP_PCT,
  DEATH_STRESS_CAP,
} from './flow';
export { depthDamageScale } from './effects';
export { gameMode, huntKey, isPermadeath, isFallen, fallenRecord } from './permadeath';
export { RESOLVED_ROOM_XP_PER_DEPTH } from './rooms';
export { createBot, botStep, playExpedition, DEFAULT_POLICY, type Bot, type BotPolicy, type BotStep, type ExpeditionResult } from './bot';
export { checkInvariants, jsonProblems } from './invariants';
