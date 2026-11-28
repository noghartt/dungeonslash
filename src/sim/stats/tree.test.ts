import { describe, expect, it } from 'vitest';
import { createRng } from '../../core/rng';
import { BODY_PARTS, ORIGINS, TREE_START_NODES } from '../../data/ids';
import { partMaxHp, validateBody } from '../body';
import { TREE_NODES, getTreeNode } from '../../data/tree';
import { blankHero } from '../defaults';
import { createBody } from '../body';
import type { Hero } from '../types';
import { computeStats, allocatableNodes, allocateNode, allocatePath, canAllocate, canRefund, pathToNode, refundNode } from './index';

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

describe('resources after a tree change', () => {
  const path = (h: Hero, id: string): void => {
    h.skillPoints = 100;
    expect(allocatePath(h, id).ok).toBe(true);
  };

  it('a higher max HP refills nothing, a lower one clamps; cycling cannot farm HP', () => {
    const h = blankHero({ origin: 'templar' });
    h.skillPoints = 100;
    const full = computeStats(h).stats.maxHp;
    expect(allocatePath(h, 'bastion_of_iron').ok).toBe(true);
    const mid = computeStats(h).stats.maxHp;
    expect(mid).toBeGreaterThan(full);
    let total = 0;
    for (const p of BODY_PARTS) total += h.body.parts[p].hp;
    expect(total).toBe(full); // not refilled
    h.body = createBody(mid);
    h.body.parts.torso.hp = 3;
    for (let i = 0; i < 3; i++) {
      expect(refundNode(h, 'bastion_of_iron').ok).toBe(true);
      expect(allocateNode(h, 'bastion_of_iron').ok).toBe(true);
    }
    expect(h.body.parts.torso.hp).toBe(3);
    for (const p of BODY_PARTS) expect(h.body.parts[p].hp).toBeLessThanOrEqual(partMaxHp(mid, p));
    expect(validateBody(h.body)).toEqual([]);
  });

  it('essence: blood_magic and back never refills', () => {
    const h = blankHero({ origin: 'occultist' });
    h.skillPoints = 100;
    h.essence = 0;
    expect(allocatePath(h, 'the_black_library').ok).toBe(true);
    expect(h.essence).toBe(0);
  });

  it('allocating glass_cannon at full HP lowers part HP to the new maxima', () => {
    const h = blankHero({ origin: 'hunter' });
    h.skillPoints = 100;
    const route = pathToNode(h, 'glass_cannon');
    for (const id of route.slice(0, -1)) expect(allocateNode(h, id).ok).toBe(true);
    h.body = createBody(computeStats(h).stats.maxHp);
    expect(allocateNode(h, 'glass_cannon').ok).toBe(true);
    const max = computeStats(h).stats.maxHp;
    for (const p of BODY_PARTS) expect(h.body.parts[p].hp).toBe(partMaxHp(max, p));
    expect(validateBody(h.body)).toEqual([]);
  });

  it('respects run buffs when given the run context', () => {
    const boon = { buffs: [{ id: 'b', name: 'Boon', positive: true, bonus: { modifiers: [{ target: 'maxHp' as const, kind: 'increased' as const, value: 50 }] } }] };
    const h = blankHero({ origin: 'templar' });
    h.skillPoints = 5;
    h.body = createBody(computeStats(h, boon).stats.maxHp); // 150, above the village max of 100
    const next = allocatableNodes(h).find((id) => id.startsWith('ring_')) as string;
    expect(allocateNode(h, next, boon).ok).toBe(true); // +2 STR or VIT: buffed max moves by the delta only
    const max = computeStats(h, boon).stats.maxHp;
    let total = 0;
    for (const p of BODY_PARTS) total += h.body.parts[p].hp;
    expect(total).toBe(max);
    expect(refundNode(h, next, boon).ok).toBe(true);
    total = 0;
    for (const p of BODY_PARTS) total += h.body.parts[p].hp;
    expect(total).toBe(150);
  });

  it('a wounded part keeps at least 1 HP and parts at 0 stay at 0', () => {
    const h = blankHero({ origin: 'hunter' });
    path(h, 'e_predator_0');
    h.body.parts.armL.hp = 1;
    h.body.parts.legL = { hp: 0, condition: 'ok' };
    expect(allocatePath(h, 'glass_cannon').ok).toBe(true);
    expect(h.body.parts.armL.hp).toBe(1);
    expect(h.body.parts.legL.hp).toBe(0);
  });

  it('blood_magic drains essence to 0; scroll slots grow with the_black_library', () => {
    const h = blankHero({ origin: 'occultist' });
    h.essence = 50;
    path(h, 'blood_magic');
    expect(h.essence).toBe(0);
    const o = blankHero({ origin: 'occultist' });
    expect(o.inventory.scrolls).toHaveLength(1);
    path(o, 'the_black_library');
    const n = computeStats(o).stats.scrollSlots;
    expect(n).toBeGreaterThanOrEqual(2);
    expect(o.inventory.scrolls).toEqual(Array.from({ length: n }, () => null));
    expect(refundNode(o, 'the_black_library').ok).toBe(true);
    expect(o.inventory.scrolls).toHaveLength(n - 1);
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
      h.essence = computeStats(h).stats.maxEssence;
      h.inventory.scrolls = Array.from({ length: computeStats(h).stats.scrollSlots }, () => null);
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
        const stats = computeStats(h);
        expect(validateBody(h.body)).toEqual([]);
        for (const p of BODY_PARTS) expect(h.body.parts[p].hp).toBeLessThanOrEqual(partMaxHp(stats.stats.maxHp, p));
        expect(h.essence).toBeLessThanOrEqual(stats.stats.maxEssence);
        expect(h.inventory.scrolls.length).toBeGreaterThanOrEqual(stats.stats.scrollSlots);
        if (h.inventory.scrolls.length > stats.stats.scrollSlots) expect(h.inventory.scrolls[h.inventory.scrolls.length - 1]).not.toBeNull();
      }
    }
  }, 30_000); // ~2 s alone, slower under full-suite load
});
