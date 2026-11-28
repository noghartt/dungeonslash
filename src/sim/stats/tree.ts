/**
 * Passive tree allocation (GDD §8): adjacency, connected refunds, shortest-path preview.
 */
import { ORIGINS, TREE_START_NODES } from '../../data/ids';
import { findTreeNode } from '../../data/tree';
import type { Hero, Result, TreeNodeId } from '../types';

const FOREIGN_STARTS: ReadonlySet<string> = new Set(ORIGINS.map((o) => TREE_START_NODES[o]));

const linksOf = (id: TreeNodeId): readonly TreeNodeId[] => findTreeNode(id)?.links ?? [];

/** Other origins' start nodes can never be allocated or pathed through. */
function isLockedFor(hero: Hero, id: TreeNodeId): boolean {
  return FOREIGN_STARTS.has(id) && id !== TREE_START_NODES[hero.origin];
}

export function allocatableNodes(hero: Hero): TreeNodeId[] {
  const allocated = new Set(hero.tree.allocated);
  const out: TreeNodeId[] = [];
  const seen = new Set<TreeNodeId>();
  for (const id of hero.tree.allocated) {
    for (const next of linksOf(id)) {
      if (allocated.has(next) || seen.has(next) || isLockedFor(hero, next)) continue;
      seen.add(next);
      out.push(next);
    }
  }
  return out;
}

/** `invalid` (unknown / already allocated), `locked` (another origin's start), `not_enough_points`, `not_adjacent`. */
export function canAllocate(hero: Hero, nodeId: TreeNodeId): Result {
  if (!findTreeNode(nodeId)) return { ok: false, reason: 'invalid', message: `unknown node ${nodeId}` };
  if (hero.tree.allocated.includes(nodeId)) return { ok: false, reason: 'invalid', message: 'already allocated' };
  if (isLockedFor(hero, nodeId)) return { ok: false, reason: 'locked', message: "another origin's start" };
  if (hero.skillPoints < 1) return { ok: false, reason: 'not_enough_points' };
  if (!linksOf(nodeId).some((l) => hero.tree.allocated.includes(l))) return { ok: false, reason: 'not_adjacent' };
  return { ok: true, value: undefined };
}

export function allocateNode(hero: Hero, nodeId: TreeNodeId): Result {
  const check = canAllocate(hero, nodeId);
  if (!check.ok) return check;
  hero.tree.allocated.push(nodeId);
  hero.skillPoints -= 1;
  return { ok: true, value: undefined };
}

/** Allocated nodes reachable from the start through allocated nodes, ignoring `without`. */
function reachable(hero: Hero, without: TreeNodeId | null): Set<TreeNodeId> {
  const allocated = new Set(hero.tree.allocated);
  const start = TREE_START_NODES[hero.origin];
  const seen = new Set<TreeNodeId>();
  if (!allocated.has(start) || start === without) return seen;
  seen.add(start);
  const queue = [start as TreeNodeId];
  for (let i = 0; i < queue.length; i++) {
    for (const next of linksOf(queue[i] as TreeNodeId)) {
      if (next === without || seen.has(next) || !allocated.has(next)) continue;
      seen.add(next);
      queue.push(next);
    }
  }
  return seen;
}

/** `invalid` (unknown / not allocated), `locked` (the start node), `disconnects_tree`. */
export function canRefund(hero: Hero, nodeId: TreeNodeId): Result {
  if (!findTreeNode(nodeId) || !hero.tree.allocated.includes(nodeId)) return { ok: false, reason: 'invalid', message: 'not allocated' };
  if (nodeId === TREE_START_NODES[hero.origin]) return { ok: false, reason: 'locked', message: 'the start node cannot be refunded' };
  const rest = reachable(hero, nodeId);
  const remaining = new Set(hero.tree.allocated.filter((id) => id !== nodeId && findTreeNode(id)));
  if (rest.size !== remaining.size) return { ok: false, reason: 'disconnects_tree' };
  return { ok: true, value: undefined };
}

export function refundNode(hero: Hero, nodeId: TreeNodeId): Result {
  const check = canRefund(hero, nodeId);
  if (!check.ok) return check;
  hero.tree.allocated = hero.tree.allocated.filter((id) => id !== nodeId);
  hero.skillPoints += 1;
  return { ok: true, value: undefined };
}

/**
 * Shortest chain of unallocated nodes from the allocated set to `nodeId`, target last (path preview; its length
 * is the points needed). Empty when the node is allocated, unknown or unreachable. Ties break by allocation order,
 * then link order, so the preview is stable.
 */
export function pathToNode(hero: Hero, nodeId: TreeNodeId): TreeNodeId[] {
  if (!findTreeNode(nodeId) || hero.tree.allocated.includes(nodeId) || isLockedFor(hero, nodeId)) return [];
  const allocated = new Set(hero.tree.allocated);
  const prev = new Map<TreeNodeId, TreeNodeId | null>();
  const queue: TreeNodeId[] = [];
  for (const id of hero.tree.allocated) {
    if (!prev.has(id)) {
      prev.set(id, null);
      queue.push(id);
    }
  }
  for (let i = 0; i < queue.length; i++) {
    const cur = queue[i] as TreeNodeId;
    for (const next of linksOf(cur)) {
      if (prev.has(next) || isLockedFor(hero, next)) continue;
      prev.set(next, cur);
      if (next === nodeId) {
        const path: TreeNodeId[] = [];
        let at: TreeNodeId | null | undefined = next;
        while (at && !allocated.has(at)) {
          path.push(at);
          at = prev.get(at);
        }
        return path.reverse();
      }
      queue.push(next);
    }
  }
  return [];
}

/** Allocate every node of `pathToNode` in order (UI "allocate path"). Stops at the first failure. */
export function allocatePath(hero: Hero, nodeId: TreeNodeId): Result<{ allocated: TreeNodeId[] }> {
  const path = pathToNode(hero, nodeId);
  if (path.length === 0) return { ok: false, reason: hero.tree.allocated.includes(nodeId) ? 'invalid' : 'not_adjacent' };
  if (hero.skillPoints < path.length) return { ok: false, reason: 'not_enough_points' };
  for (const id of path) {
    const r = allocateNode(hero, id);
    if (!r.ok) return r;
  }
  return { ok: true, value: { allocated: path } };
}
