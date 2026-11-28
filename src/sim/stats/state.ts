/**
 * State-level entry points for build changes (play-astra #626 bug 3, coordinator #628): the passive tree must not
 * change during a live fight — the combatant's stats were taken at fight start, so a mid-fight allocation would
 * change the hero but not the fight. The UI calls these instead of the hero-level functions; they also pass the
 * run's light and buffs, so buffed maxima count during an expedition.
 */
import type { GameState, Result, StatContext, TreeNodeId } from '../types';
import { allocateNode, allocatePath, canAllocate, canRefund, refundNode } from './tree';

/**
 * May the build (tree) change now? `invalid` without a hero; `in_combat` while the current room's fight runs
 * (`run.room.phase === 'combat'` or a fight without an outcome). Everything else is allowed (village, map,
 * rooms, after the run ended).
 */
export function buildAccess(state: GameState): Result {
  if (!state.hero) return { ok: false, reason: 'invalid', message: 'no hero' };
  const room = state.run?.room;
  if (room && (room.phase === 'combat' || (room.combat !== null && room.combat.outcome === null))) {
    return { ok: false, reason: 'in_combat', message: 'the build cannot change during a fight' };
  }
  return { ok: true, value: undefined };
}

/** Run light and buffs while in an expedition (undefined in the village). */
export function runStatContext(state: GameState): StatContext | undefined {
  const run = state.run;
  if (!run || run.status === 'dead' || run.status === 'extracted') return undefined;
  return { light: run.light, buffs: run.buffs };
}

export function canAllocateIn(state: GameState, nodeId: TreeNodeId): Result {
  const access = buildAccess(state);
  if (!access.ok || !state.hero) return access;
  return canAllocate(state.hero, nodeId);
}

export function allocateNodeIn(state: GameState, nodeId: TreeNodeId): Result {
  const access = buildAccess(state);
  if (!access.ok || !state.hero) return access;
  return allocateNode(state.hero, nodeId, runStatContext(state));
}

export function allocatePathIn(state: GameState, nodeId: TreeNodeId): Result<{ allocated: TreeNodeId[] }> {
  const access = buildAccess(state);
  if (!access.ok) return access;
  if (!state.hero) return { ok: false, reason: 'invalid' };
  return allocatePath(state.hero, nodeId, runStatContext(state));
}

export function canRefundIn(state: GameState, nodeId: TreeNodeId): Result {
  const access = buildAccess(state);
  if (!access.ok || !state.hero) return access;
  return canRefund(state.hero, nodeId, runStatContext(state));
}

/** Pure tree refund at state level (sim/run's `lethe_water` useItem spends the flask around it). */
export function refundNodeIn(state: GameState, nodeId: TreeNodeId): Result {
  const access = buildAccess(state);
  if (!access.ok || !state.hero) return access;
  return refundNode(state.hero, nodeId, runStatContext(state));
}
