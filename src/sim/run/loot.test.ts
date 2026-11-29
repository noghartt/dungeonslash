import { describe, expect, it } from 'vitest';
import { seedRng } from '../../core/rng';
import { createItem } from '../items';
import { checkInvariants } from './invariants';
import { makeLootGrid } from './loot';
import { newGame } from './index';
import type { ItemBaseId } from '../../data/ids';

describe('loot piles', () => {
  it('grow in place and conserve every unit, whatever the order of stacks and big items', () => {
    const ctx = { rng: seedRng(1), ids: { next: 1 } };
    const bases: ItemBaseId[] = ['ration', 'oil_painting', 'bandage', 'zweihander', 'gold_coins', 'ration', 'plate_cuirass', 'bandage', 'onyx'];
    const items = Array.from({ length: 60 }, (_, i) => createItem(bases[i % bases.length] as ItemBaseId, ctx, { count: 1 + (i % 3) }));
    const want = new Map<string, number>();
    for (const it of items) want.set(it.baseId, (want.get(it.baseId) ?? 0) + it.stack);
    const grid = makeLootGrid(items);
    const got = new Map<string, number>();
    for (const p of grid.items) got.set(p.item.baseId, (got.get(p.item.baseId) ?? 0) + p.item.stack);
    expect(got).toEqual(want);
    expect(grid.items.every((p) => p.item.stack > 0)).toBe(true);
    const state = newGame({ seed: 1 });
    state.village.stash = { ...grid, id: 'stash', w: 10, h: 40, items: [] };
    expect(checkInvariants(state)).toEqual([]);
    expect(grid.h).toBeGreaterThan(4);
  });
});

describe('seed secrets in run loot', () => {
  it('safeRollLoot gets the save seed: the grey cartridge exists only in saves with seed ≡ 3 mod 7', async () => {
    const { enterDungeon } = await import('./index');
    const { applyEffects, newEnv } = await import('./effects');
    const found = (seed: number): boolean => {
      const state = newGame({ seed });
      expect(enterDungeon(state, 'ossuary').ok).toBe(true);
      const env = newEnv('event');
      for (let i = 0; i < 300; i++) applyEffects(state, [{ kind: 'loot', table: 'curio_bookshelf' }], env);
      return env.pending.some((it) => it.baseId === 'grey_cartridge');
    };
    expect(found(10)).toBe(true);
    expect(found(11)).toBe(false);
  });
});
