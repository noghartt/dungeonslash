import { describe, expect, it } from 'vitest';
import { ATTRIBUTES, EXTRA_RULE_FLAGS, KEYSTONES, ORIGINS, RULE_FLAGS, STAT_KEYS, TREE_START_NODES } from '../ids';
import type { Bonus, ModCondition } from '../../sim/types';
import { TREE_BOUNDS, TREE_NODES, findTreeNode, formatModifier, getTreeNode } from './index';

const TARGETS = new Set<string>([...ATTRIBUTES, ...STAT_KEYS]);

function bonusTargets(bonus: Bonus): string[] {
  const out = (bonus.modifiers ?? []).map((m) => m.target as string);
  return out;
}

function bfs(start: string): Set<string> {
  const seen = new Set([start]);
  const queue = [start];
  while (queue.length) {
    const id = queue.shift() as string;
    for (const next of getTreeNode(id).links) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return seen;
}

describe('data/tree', () => {
  it('has ~200 nodes with unique ids', () => {
    expect(TREE_NODES.length).toBeGreaterThanOrEqual(180);
    expect(TREE_NODES.length).toBeLessThanOrEqual(220);
    expect(new Set(TREE_NODES.map((n) => n.id)).size).toBe(TREE_NODES.length);
  });

  it('is connected and links are symmetric, unique and valid', () => {
    for (const node of TREE_NODES) {
      expect(new Set(node.links).size).toBe(node.links.length);
      expect(node.links).not.toContain(node.id);
      for (const l of node.links) {
        const other = findTreeNode(l);
        expect(other, `${node.id} → ${l}`).toBeDefined();
        expect(other?.links, `${l} ↔ ${node.id}`).toContain(node.id);
      }
    }
    expect(bfs(TREE_START_NODES.templar).size).toBe(TREE_NODES.length);
  });

  it('has the four origin starts at N/E/S/W', () => {
    const t = getTreeNode(TREE_START_NODES.templar);
    const h = getTreeNode(TREE_START_NODES.hunter);
    const o = getTreeNode(TREE_START_NODES.occultist);
    const g = getTreeNode(TREE_START_NODES.gravedigger);
    expect(t.y).toBeLessThan(0);
    expect(t.x).toBe(0);
    expect(h.x).toBeGreaterThan(0);
    expect(o.y).toBeGreaterThan(0);
    expect(g.x).toBeLessThan(0);
    for (const origin of ORIGINS) {
      const start = getTreeNode(TREE_START_NODES[origin]);
      expect(start.kind).toBe('start');
      expect(start.origin).toBe(origin);
    }
    expect(TREE_NODES.filter((n) => n.kind === 'start')).toHaveLength(4);
  });

  it('has no overlapping coordinates (min distance 40 units)', () => {
    let min = Infinity;
    let pair = '';
    for (let i = 0; i < TREE_NODES.length; i++) {
      for (let j = i + 1; j < TREE_NODES.length; j++) {
        const a = TREE_NODES[i]!;
        const b = TREE_NODES[j]!;
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d < min) {
          min = d;
          pair = `${a.id}/${b.id}`;
        }
      }
    }
    expect(min, pair).toBeGreaterThanOrEqual(40);
    for (const n of TREE_NODES) {
      expect(Number.isInteger(n.x) && Number.isInteger(n.y)).toBe(true);
    }
    expect(TREE_BOUNDS.maxX).toBeGreaterThan(800);
  });

  it('links are short enough to draw (no edge longer than 200 units)', () => {
    for (const n of TREE_NODES) {
      for (const l of n.links) {
        const o = getTreeNode(l);
        expect(Math.hypot(n.x - o.x, n.y - o.y), `${n.id}-${l}`).toBeLessThanOrEqual(200);
      }
    }
  });

  it('every modifier targets a real attribute or stat key and is described', () => {
    for (const n of TREE_NODES) {
      for (const t of bonusTargets(n.bonus)) expect(TARGETS.has(t), `${n.id}: ${t}`).toBe(true);
      for (const m of n.bonus.modifiers ?? []) {
        expect(Number.isFinite(m.value)).toBe(true);
        expect(['flat', 'increased', 'more']).toContain(m.kind);
        expect(formatModifier(m).length).toBeGreaterThan(3);
      }
      for (const r of n.bonus.rules ?? []) expect(RULE_FLAGS as readonly string[]).toContain(r);
      expect(n.name.length).toBeGreaterThan(0);
      if (n.kind !== 'start') expect(n.description.length).toBeGreaterThan(0);
    }
  });

  it('has every GDD keystone as a keystone node with its rule, plus the extra keystones', () => {
    for (const k of KEYSTONES) {
      const node = getTreeNode(k);
      expect(node.kind).toBe('keystone');
      expect(node.keystone).toBe(k);
      expect(node.bonus.rules).toContain(k);
    }
    const keystones = TREE_NODES.filter((n) => n.kind === 'keystone');
    expect(keystones.length).toBe(12);
    for (const n of keystones) {
      expect(n.bonus.rules?.[0]).toBe(n.id);
      expect(n.links).toHaveLength(1);
      if (!n.keystone) expect(EXTRA_RULE_FLAGS as readonly string[]).toContain(n.id);
    }
  });

  it('has ~30 named notables with flavour', () => {
    const notables = TREE_NODES.filter((n) => n.kind === 'notable');
    expect(notables.length).toBeGreaterThanOrEqual(28);
    expect(new Set(notables.map((n) => n.name)).size).toBe(notables.length);
    for (const n of notables) {
      expect(n.description.split('\n').length).toBeGreaterThanOrEqual(2);
      expect(n.cluster).toBeTruthy();
    }
  });

  it('conditions only use known fields', () => {
    const keys = new Set<keyof ModCondition>([
      'damageTypes',
      'versusTags',
      'versusTiers',
      'versusStatus',
      'weaponTypes',
      'skillTags',
      'lightBands',
      'selfStatus',
      'selfHpBelowPct',
      'selfHpAbovePct',
      'selfStressAtLeast',
      'selfOnDeathsDoor',
      'inCombat',
    ]);
    for (const n of TREE_NODES) for (const m of n.bonus.modifiers ?? []) for (const k of Object.keys(m.when ?? {})) expect(keys.has(k as keyof ModCondition)).toBe(true);
  });

  it('is plain JSON', () => {
    expect(JSON.parse(JSON.stringify(TREE_NODES))).toEqual(TREE_NODES);
  });

  it('getTreeNode throws on unknown ids', () => {
    expect(() => getTreeNode('nope')).toThrow();
    expect(findTreeNode('nope')).toBeUndefined();
  });
});
