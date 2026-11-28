import { describe, expect, it } from 'vitest';
import { createRng, seedRng } from '../../core/rng';
import type { ItemBaseId } from '../../data/ids';
import { getItemBase } from '../../data/items';
import { emptyPockets, emptyStash } from '../defaults';
import { createItem } from '../items/create';
import type { GenContext, Grid, ItemInstance } from '../types';
import {
  acceptsItem,
  autoPlace,
  canPlaceInGrid,
  createGrid,
  findSpace,
  occupancy,
  placeInGrid,
  removeFromGrid,
  rotateInGrid,
} from '.';

const ctx = (): GenContext => ({ rng: seedRng(1), ids: { next: 1 } });

describe('grid basics', () => {
  it('createGrid / occupancy', () => {
    const c = ctx();
    const g = createGrid('stash', 4, 3);
    expect(g).toEqual({ id: 'stash', w: 4, h: 3, mode: 'cells', items: [] });
    const sword = createItem('longsword', c); // 1×4
    expect(placeInGrid(g, sword, 0, 0, true).ok).toBe(true); // rotated: 4×1
    expect(occupancy(g)).toEqual([
      [sword.id, sword.id, sword.id, sword.id],
      [null, null, null, null],
      [null, null, null, null],
    ]);
    expect(removeFromGrid(g, sword.id)).toBe(sword);
    expect(removeFromGrid(g, sword.id)).toBeNull();
    expect(g.items).toEqual([]);
  });

  it('acceptsItem: kinds / baseIds alternatives, excludeKinds, unrotated max size', () => {
    const c = ctx();
    const bandage = createItem('bandage', c);
    const torch = createItem('torch', c);
    const sword = createItem('longsword', c);
    const belt = { kinds: ['consumable' as const], baseIds: ['torch' as const] };
    expect(acceptsItem(undefined, sword)).toBe(true);
    expect(acceptsItem(belt, bandage)).toBe(true);
    expect(acceptsItem(belt, torch)).toBe(true);
    expect(acceptsItem(belt, sword)).toBe(false);
    expect(acceptsItem({ excludeKinds: ['weapon'] }, sword)).toBe(false);
    expect(acceptsItem({ maxW: 1, maxH: 1 }, bandage)).toBe(true);
    expect(acceptsItem({ maxW: 1, maxH: 1 }, torch)).toBe(false);
  });
});

describe('canPlaceInGrid', () => {
  it('checks bounds and overlap with the rotated footprint, and reports the cells', () => {
    const c = ctx();
    const g = createGrid('stash', 5, 5);
    const plate = createItem('plate_cuirass', c); // 3×3
    expect(canPlaceInGrid(g, plate, 3, 0)).toMatchObject({ ok: false, reason: 'out_of_bounds' });
    expect(canPlaceInGrid(g, plate, 3, 0).cells).toHaveLength(6);
    placeInGrid(g, plate, 0, 0);
    const spear = createItem('spear', c); // 1×5
    expect(canPlaceInGrid(g, spear, 2, 0)).toMatchObject({ ok: false, reason: 'overlap' });
    expect(canPlaceInGrid(g, spear, 3, 0)).toMatchObject({ ok: true });
    expect(canPlaceInGrid(g, spear, 0, 3, true)).toMatchObject({ ok: true, cells: [0, 1, 2, 3, 4].map((x) => ({ x, y: 3 })) });
    expect(canPlaceInGrid(g, spear, 1, 3, true)).toMatchObject({ ok: false, reason: 'out_of_bounds' });
    // an item already in the grid ignores itself (moving within the grid)
    expect(canPlaceInGrid(g, plate, 1, 1)).toMatchObject({ ok: true });
  });

  it('reports a merge onto a stack with room, and an overlap onto a full one', () => {
    const c = ctx();
    const g = createGrid('stash', 3, 3);
    const a = createItem('bandage', c, { count: 3 });
    const full = createItem('bandage', c, { count: 5 });
    placeInGrid(g, a, 0, 0);
    placeInGrid(g, full, 1, 0);
    const b = createItem('bandage', c, { count: 4 });
    expect(canPlaceInGrid(g, b, 0, 0)).toMatchObject({ ok: true, mergeInto: a.id });
    expect(canPlaceInGrid(g, b, 1, 0)).toMatchObject({ ok: false, reason: 'overlap' });
    const res = placeInGrid(g, b, 0, 0);
    expect(res).toEqual({ ok: true, value: { merged: true, leftover: 2 } });
    expect(a.stack).toBe(5);
    expect(b.stack).toBe(2);
    expect(g.items).toHaveLength(2);
  });

  it('slots grids: one item per cell whatever its size; occupied slot reports the swap', () => {
    const c = ctx();
    const belt = createItem('leather_belt', c).contents as Grid;
    const bomb = createItem('fire_bomb', c);
    const torchBundle = createItem('torch_bundle', c); // 1×2 but a slot holds it
    const torch = createItem('torch', c);
    expect(placeInGrid(belt, torchBundle, 0, 0, true).ok).toBe(true);
    expect(torchBundle.rotated).toBe(false);
    expect(canPlaceInGrid(belt, torch, 1, 0)).toMatchObject({ ok: true, cells: [{ x: 1, y: 0 }] });
    expect(canPlaceInGrid(belt, bomb, 0, 0)).toMatchObject({ ok: false, reason: 'overlap', swapWith: torchBundle.id });
    expect(canPlaceInGrid(belt, createItem('longsword', c), 1, 0)).toMatchObject({ ok: false, reason: 'filter' });
    expect(canPlaceInGrid(belt, bomb, 3, 0)).toMatchObject({ ok: false, reason: 'out_of_bounds' });
    expect(rotateInGrid(belt, torchBundle.id)).toMatchObject({ ok: false, reason: 'invalid' });
  });

  it('pockets take only 1×1 items', () => {
    const c = ctx();
    const pockets = emptyPockets();
    expect(canPlaceInGrid(pockets, createItem('ruby', c), 2, 0).ok).toBe(true);
    expect(canPlaceInGrid(pockets, createItem('splint', c), 0, 0)).toMatchObject({ ok: false, reason: 'filter' });
    expect(canPlaceInGrid(pockets, createItem('coin_purse', c), 0, 0).ok).toBe(true);
  });

  it('nesting: a container only goes into a strictly larger owner, never into itself', () => {
    const c = ctx();
    const satchel = createItem('satchel', c); // 2×3 = 6
    const rucksack = createItem('rucksack', c); // 3×3 = 9
    const box = createItem('apothecary_box', c); // 2×2 = 4
    const box2 = createItem('apothecary_box', c);
    const sGrid = satchel.contents as Grid;
    expect(canPlaceInGrid(sGrid, satchel, 0, 0)).toMatchObject({ ok: false, reason: 'container_rule' });
    expect(canPlaceInGrid(sGrid, rucksack, 0, 0)).toMatchObject({ ok: false, reason: 'container_rule' });
    expect(canPlaceInGrid(rucksack.contents as Grid, satchel, 0, 0)).toMatchObject({ ok: true });
    expect(canPlaceInGrid(sGrid, box, 0, 0)).toMatchObject({ ok: true });
    // the apothecary box only takes consumables; another box is a filter failure first
    expect(canPlaceInGrid(box.contents as Grid, box2, 0, 0).ok).toBe(false);
    const pouch = createItem('reliquary_pouch', c).contents as Grid; // owner area 2
    expect(canPlaceInGrid(pouch, createItem('coin_purse', c), 0, 0).ok).toBe(true);
    expect(canPlaceInGrid(pouch, createItem('scroll_case', c), 0, 0)).toMatchObject({ ok: false, reason: 'container_rule' });
  });

  it('stash-only containers go only into the stash', () => {
    const c = ctx();
    const relicCase = createItem('relic_case', c);
    expect(canPlaceInGrid(emptyStash(), relicCase, 0, 0).ok).toBe(true);
    expect(canPlaceInGrid(createGrid('loot', 5, 5), relicCase, 0, 0)).toMatchObject({ ok: false, reason: 'stash_only' });
    expect(canPlaceInGrid(createItem('rucksack', c).contents as Grid, relicCase, 0, 0)).toMatchObject({ ok: false, reason: 'stash_only' });
  });

  it('stack caps: the coin purse holds huge stacks, other grids refuse them', () => {
    const c = ctx();
    const purse = createItem('coin_purse', c).contents as Grid;
    const coins = createItem('gold_coins', c, { count: 100 });
    expect(placeInGrid(purse, coins, 0, 0).ok).toBe(true);
    const more = createItem('gold_coins', c, { count: 100 });
    expect(placeInGrid(purse, more, 0, 0)).toEqual({ ok: true, value: { merged: true, leftover: 0 } });
    expect(coins.stack).toBe(200);
    expect(more.stack).toBe(0);
    expect(canPlaceInGrid(emptyStash(), coins, 0, 0)).toMatchObject({ ok: false, reason: 'stack_full' });
    expect(findSpace(emptyStash(), coins)).toBeNull();
    expect(autoPlace(emptyStash(), coins)).toMatchObject({ ok: false, reason: 'no_space' });
    expect(canPlaceInGrid(purse, createItem('ruby', c), 1, 0)).toMatchObject({ ok: false, reason: 'filter' });
  });
});

describe('charity units (contract-8)', () => {
  it('never merge with ordinary units of the same base', () => {
    const c = ctx();
    const g = createGrid('stash', 3, 1);
    const own = createItem('ration', c, { count: 1 });
    placeInGrid(g, own, 0, 0);
    const gift = { ...createItem('ration', c, { count: 1 }), charity: true };
    expect(canPlaceInGrid(g, gift, 0, 0)).toMatchObject({ ok: false, reason: 'overlap' });
    expect(autoPlace(g, gift)).toEqual({ ok: true, value: { x: 1, y: 0, merged: false } });
    const gift2 = { ...createItem('ration', c, { count: 1 }), charity: true };
    expect(autoPlace(g, gift2)).toEqual({ ok: true, value: { x: 1, y: 0, merged: true } });
    expect(own.stack).toBe(1);
  });
});

describe('findSpace / autoPlace / rotateInGrid', () => {
  it('scans rows unrotated first, then tries rotated', () => {
    const c = ctx();
    const pack = createItem('gravedigger_pack', c).contents as Grid; // 6×5
    const halberd = createItem('halberd', c); // 2×6: only fits rotated
    expect(findSpace(pack, halberd)).toEqual({ x: 0, y: 0, rotated: true });
    const g = createGrid('stash', 3, 3);
    placeInGrid(g, createItem('ruby', c), 0, 0);
    expect(findSpace(g, createItem('splint', c))).toEqual({ x: 1, y: 0, rotated: false });
  });

  it('autoPlace merges first, then places the rest; no_space leaves grid and item unchanged', () => {
    const c = ctx();
    const g = createGrid('loot', 2, 1);
    const a = createItem('ration', c, { count: 2 });
    placeInGrid(g, a, 0, 0);
    const b = createItem('ration', c, { count: 3 });
    expect(autoPlace(g, b)).toEqual({ ok: true, value: { x: 1, y: 0, merged: true } });
    expect(a.stack).toBe(3);
    expect(b.stack).toBe(2);
    const c3 = createItem('ration', c, { count: 3 });
    const before = JSON.stringify(g);
    expect(autoPlace(g, c3)).toMatchObject({ ok: false, reason: 'no_space' });
    expect(JSON.stringify(g)).toBe(before);
    expect(c3.stack).toBe(3);
    const d = createItem('ration', c, { count: 1 });
    expect(autoPlace(g, d)).toEqual({ ok: true, value: { x: 1, y: 0, merged: true } });
    expect(d.stack).toBe(0);
  });

  it('rotates in place only when the rotated footprint fits', () => {
    const c = ctx();
    const g = createGrid('stash', 4, 4);
    const sword = createItem('longsword', c);
    placeInGrid(g, sword, 0, 0);
    expect(rotateInGrid(g, sword.id)).toEqual({ ok: true, value: undefined });
    expect(sword.rotated).toBe(true);
    placeInGrid(g, createItem('ruby', c), 0, 1);
    expect(rotateInGrid(g, sword.id)).toMatchObject({ ok: false, reason: 'overlap' });
    expect(sword.rotated).toBe(true);
    expect(rotateInGrid(g, 'missing')).toMatchObject({ ok: false, reason: 'not_found' });
  });
});

describe('grid fuzz', () => {
  const POOL: ItemBaseId[] = ['longsword', 'ruby', 'bandage', 'splint', 'plate_cuirass', 'satchel', 'apothecary_box', 'oil_painting', 'ration', 'halberd', 'scroll_pyre', 'torch'];

  function check(grid: Grid, outside: ItemInstance[], total: number): void {
    const seen = new Map<string, string>();
    let units = 0;
    for (const p of grid.items) {
      units += p.item.stack;
      const w = p.item.rotated ? baseSize(p.item).h : baseSize(p.item).w;
      const h = p.item.rotated ? baseSize(p.item).w : baseSize(p.item).h;
      expect(p.x >= 0 && p.y >= 0 && p.x + w <= grid.w && p.y + h <= grid.h).toBe(true);
      for (let dy = 0; dy < h; dy++) {
        for (let dx = 0; dx < w; dx++) {
          const key = `${p.x + dx},${p.y + dy}`;
          expect(seen.has(key), `overlap at ${key}`).toBe(false);
          seen.set(key, p.item.id);
        }
      }
    }
    for (const it of outside) units += it.stack;
    expect(units).toBe(total);
    expect(JSON.parse(JSON.stringify(grid))).toEqual(grid);
  }
  const baseSize = (it: ItemInstance): { w: number; h: number } => getItemBase(it.baseId).size;

  it('keeps every invariant over thousands of random places, moves, rotations, merges and removals', { timeout: 60_000 }, () => {
    for (let seed = 1; seed <= 12; seed++) {
      const c: GenContext = { rng: seedRng(seed), ids: { next: 1 } };
      const rng = createRng(`grid-fuzz-${seed}`);
      const grid = createGrid('stash', 7, 6);
      let outside: ItemInstance[] = [];
      for (let i = 0; i < 18; i++) {
        const base = rng.pick(POOL);
        outside.push(createItem(base, c, { count: rng.int(1, 5) }));
      }
      const total = outside.reduce((n, it) => n + it.stack, 0);
      for (let step = 0; step < 400; step++) {
        const op = rng.int(0, 4);
        if (op === 0 && outside.length) {
          const it = rng.pick(outside);
          const before = JSON.stringify(grid);
          const stackBefore = it.stack;
          const res = placeInGrid(grid, it, rng.int(-1, grid.w), rng.int(-1, grid.h), rng.chance(0.5));
          if (!res.ok) {
            expect(JSON.stringify(grid)).toBe(before);
            expect(it.stack).toBe(stackBefore);
          }
        } else if (op === 1 && outside.length) {
          const it = rng.pick(outside);
          const before = JSON.stringify(grid);
          const res = autoPlace(grid, it);
          if (!res.ok) expect(JSON.stringify(grid)).toBe(before);
        } else if (op === 2 && grid.items.length) {
          const p = rng.pick(grid.items);
          const removed = removeFromGrid(grid, p.item.id);
          if (removed) outside.push(removed);
        } else if (op === 3 && grid.items.length) {
          const p = rng.pick(grid.items);
          const before = JSON.stringify(grid);
          const res = rotateInGrid(grid, p.item.id);
          if (!res.ok) expect(JSON.stringify(grid)).toBe(before);
        } else if (op === 4 && grid.items.length) {
          const p = rng.pick(grid.items);
          const before = JSON.stringify(grid);
          const res = placeInGrid(grid, p.item, rng.int(0, grid.w - 1), rng.int(0, grid.h - 1), rng.chance(0.3) ? !p.item.rotated : p.item.rotated);
          if (!res.ok) expect(JSON.stringify(grid)).toBe(before);
        }
        // drop used-up / placed instances from the outside pool
        const inGrid = new Set(grid.items.map((p) => p.item));
        outside = outside.filter((it) => it.stack > 0 && !inGrid.has(it));
        check(grid, outside, total);
      }
    }
  });
});

describe('autoPlace of an item already in the grid (rev-sim #131)', () => {
  it('re-places it instead of leaving a 0-unit placement behind', () => {
    const c = ctx();
    const g = createGrid('stash', 3, 1);
    const a = createItem('bandage', c, { count: 3 });
    const b = createItem('bandage', c, { count: 2 });
    placeInGrid(g, a, 0, 0);
    placeInGrid(g, b, 2, 0);
    expect(autoPlace(g, b)).toEqual({ ok: true, value: { x: 0, y: 0, merged: true } });
    expect(g.items.map((p) => [p.item.id, p.item.stack])).toEqual([[a.id, 5]]);
    const r = createItem('ruby', c);
    placeInGrid(g, r, 2, 0);
    expect(autoPlace(g, r)).toEqual({ ok: true, value: { x: 1, y: 0, merged: false } });
    expect(g.items).toHaveLength(2);
  });
});
