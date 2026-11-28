import { describe, expect, it } from 'vitest';
import { createRng } from '../../core/rng';
import { ORIGINS, TREE_START_NODES } from '../../data/ids';
import { TREE_NODES, getTreeNode } from '../../data/tree';
import { blankHero } from '../defaults';
import type { Hero } from '../types';
import { allocatableNodes, allocateNode, allocatePath, canAllocate, canRefund, pathToNode, refundNode } from './index';

const withPoints = (points: number, origin: Hero['origin'] = 'templar'): Hero => {
  const h = blankHero({ origin });
  h.skillPoints = points;
  return h;
};

function connected(h: Hero): boolean {
  const allocated = new Set(h.tree.allocated);
  const start: string = TREE_START_NODES[h.origin];
  const seen = new Set<string>([start]);
  const q: string[] = [start];
  while (q.length) for (const n of getTreeNode(q.shift() as string).links) if (allocated.has(n) && !seen.has(n)) (seen.add(n), q.push(n));
  return seen.size === allocated.size;
}

describe('allocation', () => {
  it('starts with the start node and its neighbours allocatable', () => {
    const h = withPoints(1);
    expect(allocatableNodes(h).sort()).toEqual([...getTreeNode(TREE_START_NODES.templar).links].sort());
  });

  it('checks points, adjacency and validity', () => {
    const h = withPoints(0);
    const next = allocatableNodes(h)[0] as string;
    expect(canAllocate(h, next)).toMatchObject({ ok: false, reason: 'not_enough_points' });
    h.skillPoints = 1;
    expect(canAllocate(h, 'iron_flesh')).toMatchObject({ ok: false, reason: 'not_adjacent' });
    expect(canAllocate(h, 'nope')).toMatchObject({ ok: false, reason: 'invalid' });
    expect(canAllocate(h, TREE_START_NODES.templar)).toMatchObject({ ok: false, reason: 'invalid' });
    const before = structuredClone(h);
    expect(allocateNode(h, 'iron_flesh').ok).toBe(false);
    expect(h).toEqual(before);
    expect(allocateNode(h, next).ok).toBe(true);
    expect(h.skillPoints).toBe(0);
    expect(h.tree.allocated).toContain(next);
  });

  it('other origins’ start nodes are locked', () => {
    const h = withPoints(10);
    // ring_4 neighbours the hunter start
    for (const id of pathToNode(h, 'ring_4')) allocateNode(h, id);
    expect(allocatableNodes(h)).not.toContain(TREE_START_NODES.hunter);
    expect(canAllocate(h, TREE_START_NODES.hunter)).toMatchObject({ ok: false, reason: 'locked' });
    expect(pathToNode(h, TREE_START_NODES.hunter)).toEqual([]);
  });

  it('refunds only leaves, never the start', () => {
    const h = withPoints(3);
    const path = pathToNode(h, 'n_spoke_1');
    expect(path).toEqual(['ring_0', 'n_spoke_0', 'n_spoke_1']);
    expect(allocatePath(h, 'n_spoke_1').ok).toBe(true);
    expect(h.skillPoints).toBe(0);
    expect(canRefund(h, TREE_START_NODES.templar)).toMatchObject({ ok: false, reason: 'locked' });
    expect(canRefund(h, 'n_spoke_0')).toMatchObject({ ok: false, reason: 'disconnects_tree' });
    expect(canRefund(h, 'ring_5')).toMatchObject({ ok: false, reason: 'invalid' });
    expect(refundNode(h, 'n_spoke_1').ok).toBe(true);
    expect(h.skillPoints).toBe(1);
    expect(refundNode(h, 'n_spoke_0').ok).toBe(true);
  });

  it('allows refunding a node on a loop', () => {
    const h = withPoints(10);
    // start_templar links to ring_15, ring_0 and ring_1; allocate all three: each can be refunded alone.
    for (const id of ['ring_0', 'ring_1', 'ring_15']) expect(allocateNode(h, id).ok).toBe(true);
    expect(canRefund(h, 'ring_0').ok).toBe(true);
  });
});

describe('pathToNode', () => {
  it('finds the shortest path to every node and is stable', () => {
    for (const origin of ORIGINS) {
      const h = withPoints(0, origin);
      for (const node of TREE_NODES) {
        const path = pathToNode(h, node.id);
        if (node.id === TREE_START_NODES[origin] || (node.kind === 'start' && node.origin !== origin)) {
          expect(path).toEqual([]);
          continue;
        }
        expect(path.length, `${origin} → ${node.id}`).toBeGreaterThan(0);
        expect(path[path.length - 1]).toBe(node.id);
        // every step is linked to the previous one (or the allocated set)
        expect(getTreeNode(path[0] as string).links).toContain(TREE_START_NODES[origin]);
        for (let i = 1; i < path.length; i++) expect(getTreeNode(path[i] as string).links).toContain(path[i - 1]);
        expect(pathToNode(h, node.id)).toEqual(path);
      }
    }
  });

  it('keystones are a reasonable distance from their start', () => {
    const h = withPoints(0);
    const d = pathToNode(h, 'iron_flesh').length;
    expect(d).toBeGreaterThanOrEqual(10);
    expect(d).toBeLessThanOrEqual(16);
    expect(pathToNode(h, 'eldritch_sight').length).toBeGreaterThan(d);
  });

  it('allocatePath needs enough points and leaves the hero untouched otherwise', () => {
    const h = withPoints(3);
    const before = structuredClone(h);
    expect(allocatePath(h, 'iron_flesh')).toMatchObject({ ok: false, reason: 'not_enough_points' });
    expect(h).toEqual(before);
  });
});

describe('fuzz: random allocate / refund', () => {
  it('keeps the tree connected and points conserved', () => {
    for (const origin of ORIGINS) {
      const rng = createRng(`tree-${origin}`);
      const h = withPoints(60, origin);
      const total = h.skillPoints + h.tree.allocated.length;
      for (let i = 0; i < 2000; i++) {
        if (rng.chance(0.65)) {
          const options = allocatableNodes(h);
          if (options.length && h.skillPoints > 0) expect(allocateNode(h, rng.pick(options)).ok).toBe(true);
        } else {
          const id = rng.pick(h.tree.allocated);
          const ok = canRefund(h, id).ok;
          expect(refundNode(h, id).ok).toBe(ok);
        }
        expect(h.skillPoints + h.tree.allocated.length).toBe(total);
        expect(new Set(h.tree.allocated).size).toBe(h.tree.allocated.length);
        expect(h.tree.allocated).toContain(TREE_START_NODES[origin]);
        expect(connected(h)).toBe(true);
      }
    }
  });
});
