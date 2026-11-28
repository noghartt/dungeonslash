import { describe, expect, it } from 'vitest';
import { TREE_START_NODES } from '../../data/ids';
import { TREE_NODES } from '../../data/tree';
import { blankHero } from '../../sim/defaults';
import { computeStats, pathToNode } from '../../sim/stats';
import { CLUSTER_LABELS, ZOOMS, conditionalLines, diffStats, layerPos, layerSize, nodeStates, nodeText, searchNodes, treeDelta } from './model';

describe('tree view model', () => {
  it('classifies nodes: start allocated, its neighbours available, foreign starts locked', () => {
    const h = blankHero({ origin: 'templar' });
    const states = nodeStates(h);
    expect(states.get(TREE_START_NODES.templar)).toBe('allocated');
    expect(states.get(TREE_START_NODES.hunter)).toBe('locked');
    expect(states.get('ring_0')).toBe('available');
    expect(states.get('bastion_of_iron')).toBe('unallocated');
    expect(states.size).toBe(TREE_NODES.length);
  });

  it('searches by name, stat line and cluster (all words must match)', () => {
    expect(searchNodes('')).toEqual([]);
    expect(searchNodes('iron flesh')).toContain('iron_flesh');
    const armour = searchNodes('armour');
    expect(armour).toContain('bastion_of_iron');
    expect(armour.length).toBeGreaterThan(3);
    expect(searchNodes('bulwark').length).toBeGreaterThan(4);
    expect(searchNodes('zzzz-nothing')).toEqual([]);
  });

  it('splits keystone prose into flavour and rule, keeps modifier lines', () => {
    const iron = TREE_NODES.find((n) => n.id === 'iron_flesh');
    if (!iron) throw new Error('missing iron_flesh');
    const text = nodeText(iron);
    expect(text.rule).toBe('Your limbs cannot be severed.');
    expect(text.flavour).toMatch(/Sinew/);
    expect(text.lines.some((l) => /Dodge/.test(l))).toBe(true);
    const small = TREE_NODES.find((n) => n.id === 'ring_0');
    expect(small && nodeText(small).flavour).toBeNull();
  });

  it('previews the stat delta of a path through computeStats', () => {
    const h = blankHero({ origin: 'templar' });
    const path = pathToNode(h, 'bastion_of_iron');
    const delta = treeDelta(h, path);
    expect(delta.length).toBeGreaterThan(0);
    // the delta is exactly what sim/stats computes
    const after = computeStats({ ...h, tree: { allocated: [...h.tree.allocated, ...path] } });
    const before = computeStats(h);
    const hp = delta.find((d) => d.key === 'maxHp');
    expect(hp?.delta).toBe(after.stats.maxHp - before.stats.maxHp);
    expect(hp?.text).toMatch(/^\+\d+ Maximum HP$/);
    // refunding what was added gives the opposite
    const h2 = { ...h, tree: { allocated: [...h.tree.allocated, ...path] } };
    const back = treeDelta(h2, [], ['bastion_of_iron']);
    expect(back.every((d) => d.delta < 0)).toBe(true);
    expect(diffStats(before, before)).toEqual([]);
  });

  it('lists conditional modifiers separately', () => {
    expect(conditionalLines(['beast_slayer']).some((l) => /vs beast/.test(l))).toBe(true);
    expect(conditionalLines(['ring_0'])).toEqual([]);
  });

  it('places nodes on integer pixels inside the layer at every zoom', () => {
    for (let z = 0; z < ZOOMS.length; z++) {
      const size = layerSize(z);
      for (const n of TREE_NODES) {
        const p = layerPos(n, z);
        expect(Number.isInteger(p.x) && Number.isInteger(p.y)).toBe(true);
        expect(p.x).toBeGreaterThan(0);
        expect(p.x).toBeLessThan(size);
        expect(p.y).toBeGreaterThan(0);
        expect(p.y).toBeLessThan(size);
      }
    }
    expect(CLUSTER_LABELS.length).toBe(16);
  });
});
