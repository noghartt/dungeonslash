/**
 * Stacking rules (user report: identical stackables did not stack): which instances share a stack, merges and
 * overflow on every path items enter or move (drag, quick-move / Take all, stow, autoPlace, belt, split, sort), and
 * provenance (found units) carried through merges and splits.
 */
import { describe, expect, it } from 'vitest';
import { canStack, foundPortion, foundUnitsOf, sameStackKind } from '../items/query';
import type { GameState, Grid, ItemInstance } from '../types';
import { autoPlace, canPlace, findItem, heroGrids, moveItem, placeInGrid, quickMove, sortGrid, splitStack, stow, stackRoomFor } from '.';
import { createGrid } from './grid';
import { enterRoom, foundTotals, inventoryProblems, unitTotals, villageKit } from './testkit';
import type { Kit } from './testkit';
import { Tx } from './tx';

const backpack = (k: Kit): Grid => heroGrids(k.hero).backpack as Grid;
const belt = (k: Kit): Grid => heroGrids(k.hero).belt as Grid;
const loot = (s: GameState): Grid => s.run?.room?.loot as Grid;
const found = (item: ItemInstance): ItemInstance => {
  item.foundThisRun = true;
  return item;
};
const clean = (k: Kit): void => expect(inventoryProblems(k.state)).toEqual([]);

describe('which instances stack (sameStackKind / canStack)', () => {
  it('same base and stack-relevant properties stack; ilvl, rotation and provenance do not matter', () => {
    const k = villageKit();
    const a = k.make('bandage', 2);
    const b = k.make('bandage', 1);
    expect(sameStackKind(a, b)).toBe(true);
    expect(canStack(a, b)).toBe(true);
    b.ilvl = 6;
    b.rotated = true;
    found(b);
    expect(canStack(a, b)).toBe(true);
    // an empty socket list or affix list equals none
    b.sockets = [];
    expect(canStack(a, b)).toBe(true);
  });

  it('different base, rarity, affixes, charges, relic, name, charity or a non-stackable base never stack', () => {
    const k = villageKit();
    const a = k.make('bandage', 1);
    expect(canStack(a, k.make('tourniquet', 1))).toBe(false);
    expect(canStack(a, { ...k.make('bandage', 1), rarity: 'magic' })).toBe(false);
    expect(canStack(a, { ...k.make('bandage', 1), affixes: [{ affixId: 'x' as never, tier: 1, value: 1 } as never] })).toBe(false);
    expect(canStack(a, { ...k.make('bandage', 1), charges: 2 })).toBe(false);
    expect(canStack(a, { ...k.make('bandage', 1), name: 'Odd Bandage' })).toBe(false);
    expect(canStack(a, { ...k.make('bandage', 1), relicId: 'r' as never })).toBe(false);
    expect(canStack(a, { ...k.make('bandage', 1), charity: true })).toBe(false);
    expect(canStack(k.make('torch'), k.make('torch'))).toBe(false); // maxStack 1
    expect(canStack(a, a)).toBe(false); // the same instance
    // both full: nothing to merge
    expect(canStack(k.make('bandage', 5), k.make('bandage', 5))).toBe(false);
  });

  it('different rarity is refused on drop: no merge, the cell is occupied', () => {
    const k = villageKit();
    const mine = k.put(backpack(k), k.make('bandage', 1), 0, 0);
    const odd = k.put(k.state.village.stash, { ...k.make('bandage', 1), rarity: 'magic' }, 0, 0);
    expect(canPlace(k.state, odd.id, { kind: 'grid', gridId: backpack(k).id, x: 0, y: 0 })).toMatchObject({ ok: false, reason: 'overlap' });
    expect(mine.stack).toBe(1);
  });
});

describe('merging on drop (moveItem)', () => {
  it('drops onto an identical stack merge; found and carried-in units share it', () => {
    const k = villageKit();
    const mine = k.put(backpack(k), k.make('torch_bundle', 1), 0, 0);
    enterRoom(k.state);
    const pile = found(k.put(loot(k.state), k.make('torch_bundle', 2), 0, 0));
    expect(canPlace(k.state, pile.id, { kind: 'grid', gridId: backpack(k).id, x: 0, y: 1 })).toMatchObject({ ok: true, mergeInto: mine.id });
    expect(moveItem(k.state, pile.id, { kind: 'grid', gridId: backpack(k).id, x: 0, y: 0 })).toEqual({ ok: true, value: { merged: true } });
    expect(mine).toMatchObject({ stack: 3, foundThisRun: true, foundUnits: 2 });
    expect(findItem(k.state, pile.id)).toBeNull();
    clean(k);
  });

  it('overflow stays on the source (in hand / where it came from), capped at maxStack', () => {
    const k = villageKit();
    const mine = k.put(backpack(k), k.make('torch_bundle', 2), 0, 0);
    enterRoom(k.state);
    const pile = found(k.put(loot(k.state), k.make('torch_bundle', 2), 3, 0));
    expect(moveItem(k.state, pile.id, { kind: 'grid', gridId: backpack(k).id, x: 0, y: 0 })).toMatchObject({ ok: true, value: { merged: true } });
    expect(mine).toMatchObject({ stack: 3, foundUnits: 1 }); // torch bundles stack to 3
    expect(pile).toMatchObject({ stack: 1, foundThisRun: true });
    expect(pile.foundUnits).toBeUndefined();
    expect(findItem(k.state, pile.id)?.location).toEqual({ kind: 'grid', gridId: 'loot', x: 3, y: 0 });
    // a full stack takes nothing: the drop is an overlap
    expect(canPlace(k.state, pile.id, { kind: 'grid', gridId: backpack(k).id, x: 0, y: 0 })).toMatchObject({ ok: false, reason: 'overlap' });
    expect(unitTotals(k.state).torch_bundle).toBe(4);
    expect(foundTotals(k.state).torch_bundle).toBe(2);
    clean(k);
  });

  it('the belt merges stacks it accepts and refuses what its filter does not', () => {
    const k = villageKit();
    const vial = k.put(belt(k), k.make('blood_vial', 3), 0, 0);
    const more = k.put(backpack(k), k.make('blood_vial', 4), 0, 0);
    expect(moveItem(k.state, more.id, { kind: 'grid', gridId: belt(k).id, x: 0, y: 0 })).toMatchObject({ ok: true, value: { merged: true } });
    expect(vial.stack).toBe(5);
    expect(more.stack).toBe(2);
    const ruby = k.put(backpack(k), k.make('ruby'), 3, 2);
    expect(canPlace(k.state, ruby.id, { kind: 'grid', gridId: belt(k).id, x: 1, y: 0 })).toMatchObject({ ok: false, reason: 'filter' });
    clean(k);
  });

  it('splitting part of a stack onto an identical stack merges; found units travel first', () => {
    const k = villageKit();
    const target = k.put(backpack(k), k.make('bandage', 1), 0, 0);
    enterRoom(k.state);
    const src = found(k.put(loot(k.state), k.make('bandage', 4), 0, 0));
    expect(splitStack(k.state, src.id, 2, { kind: 'grid', gridId: backpack(k).id, x: 0, y: 0 })).toEqual({ ok: true, value: { newItemId: target.id } });
    expect(target).toMatchObject({ stack: 3, foundUnits: 2 });
    expect(src).toMatchObject({ stack: 2, foundThisRun: true });
    // a split into a free cell: a new stack with the source's provenance split by units
    const res = splitStack(k.state, target.id, 2, { kind: 'grid', gridId: backpack(k).id, x: 3, y: 2 });
    expect(res.ok).toBe(true);
    const piece = res.ok ? findItem(k.state, res.value.newItemId)?.item : undefined;
    expect(piece).toMatchObject({ stack: 2, foundThisRun: true });
    expect(piece?.foundUnits).toBeUndefined();
    expect(target).toMatchObject({ stack: 1 });
    expect(target.foundThisRun).toBeUndefined();
    expect(foundTotals(k.state).bandage).toBe(4);
    clean(k);
  });
});

describe('auto-placement prefers partial stacks', () => {
  it('autoPlace tops up an existing partial stack before taking a free cell, then splits the overflow', () => {
    const grid = createGrid('stash', 4, 4);
    const k = villageKit();
    const a = k.make('bandage', 3);
    placeInGrid(grid, a, 3, 3);
    const b = k.make('bandage', 4);
    expect(autoPlace(grid, b)).toMatchObject({ ok: true });
    expect(a.stack).toBe(5);
    expect(b.stack).toBe(2);
    expect(grid.items.map((p) => [p.item.id, p.x, p.y, p.item.stack])).toEqual([
      [a.id, 3, 3, 5],
      [b.id, 0, 0, 2],
    ]);
  });

  it('stow tops up stacks in every hero grid (belt, pockets, pack) before a free cell', () => {
    const k = villageKit();
    enterRoom(k.state);
    const onBelt = k.put(belt(k), k.make('bandage', 2), 0, 0);
    const inPocket = k.put(k.hero.inventory.pockets, k.make('bandage', 4), 2, 0);
    const pick = found(k.make('bandage', 4));
    expect(stow(k.hero, pick)).toMatchObject({ ok: true });
    expect(onBelt.stack).toBe(5);
    expect(inPocket.stack).toBe(5);
    expect(pick.stack).toBe(0);
    expect(foundTotals(k.state).bandage).toBe(4);
    clean(k);
  });

  it('a belt stack the player hung by hand is topped up too, though stow would not put a new one there', () => {
    const k = villageKit();
    const rations = k.put(belt(k), k.make('ration', 1), 0, 0); // rations are not combat items: stow keeps them off the belt
    expect(stackRoomFor(k.hero, k.make('ration', 1))).toBe(2);
    const more = k.make('ration', 3);
    expect(stow(k.hero, more)).toMatchObject({ ok: true });
    expect(rations.stack).toBe(3);
    expect(more.stack).toBe(1);
    expect(backpack(k).items.map((p) => p.item.id)).toEqual([more.id]);
    expect(belt(k).items).toHaveLength(1);
  });
});

describe('Take all (quickMove from the pile) onto partial stacks', () => {
  it('every pile stack tops up existing ones, the overflow lands in free cells, nothing is lost', () => {
    const k = villageKit();
    const bundles = k.put(backpack(k), k.make('torch_bundle', 2), 0, 0);
    const bandages = k.put(k.hero.inventory.pockets, k.make('bandage', 3), 0, 0);
    enterRoom(k.state);
    const pile = loot(k.state);
    const t = found(k.put(pile, k.make('torch_bundle', 2), 0, 0));
    const b = found(k.put(pile, k.make('bandage', 4), 1, 0));
    const before = unitTotals(k.state);
    for (const id of pile.items.map((p) => p.item.id)) expect(quickMove(k.state, id)).toMatchObject({ ok: true });
    expect(pile.items).toEqual([]);
    expect(bundles).toMatchObject({ stack: 3, foundUnits: 1 });
    expect(bandages).toMatchObject({ stack: 5, foundUnits: 2 });
    expect(t.stack).toBe(1);
    expect(b.stack).toBe(2);
    expect(findItem(k.state, t.id)).not.toBeNull();
    expect(unitTotals(k.state)).toEqual(before);
    expect(foundTotals(k.state)).toEqual({ torch_bundle: 2, bandage: 4 });
    clean(k);
  });

  it('a pile stack that only partly fits tops up what it can and the rest stays on the pile', () => {
    const k = villageKit(1, { bare: true }); // pockets only
    const pocket = k.put(k.hero.inventory.pockets, k.make('bandage', 4), 0, 0);
    for (let x = 1; x < 4; x++) k.put(k.hero.inventory.pockets, k.make(x === 1 ? 'tourniquet' : x === 2 ? 'antidote' : 'laudanum', 1), x, 0);
    enterRoom(k.state);
    const pile = found(k.put(loot(k.state), k.make('bandage', 3), 0, 0));
    expect(quickMove(k.state, pile.id)).toMatchObject({ ok: true });
    expect(pocket).toMatchObject({ stack: 5, foundUnits: 1 });
    expect(pile.stack).toBe(2);
    expect(findItem(k.state, pile.id)?.location).toMatchObject({ gridId: 'loot' });
    clean(k);
  });
});

describe('sorting and provenance bookkeeping', () => {
  it('sortGrid merges identical stacks whatever their provenance and keeps the found count', () => {
    const k = villageKit();
    const bag = backpack(k);
    k.put(bag, k.make('bandage', 2), 0, 0);
    enterRoom(k.state);
    k.put(bag, found(k.make('bandage', 2)), 3, 2);
    expect(sortGrid(k.state, bag.id)).toMatchObject({ ok: true });
    expect(bag.items).toHaveLength(1);
    expect(bag.items[0]?.item).toMatchObject({ stack: 4, foundUnits: 2 });
    clean(k);
  });

  it('foundUnitsOf / foundPortion clamp to the stack (carried-in units are used first)', () => {
    const k = villageKit();
    const s = k.make('bandage', 4);
    expect(foundUnitsOf(s)).toBe(0);
    expect(foundPortion(s)).toBeNull();
    s.foundThisRun = true;
    expect(foundUnitsOf(s)).toBe(4);
    expect(foundPortion(s)).toBe(s);
    s.foundUnits = 3;
    expect(foundPortion(s)).toMatchObject({ stack: 3 });
    s.stack = 2; // two used (combat consumes directly)
    expect(foundUnitsOf(s)).toBe(2);
  });

  it('a refused move with a provenance change rolls back to the same JSON (Tx.unset keeps key order)', () => {
    const item = { a: 1, b: 2, c: 3 } as Record<string, number>;
    const tx = new Tx();
    tx.unset(item, 'b');
    tx.set(item, 'a', 5);
    expect(JSON.stringify(item)).toBe('{"a":5,"c":3}');
    tx.rollback();
    expect(JSON.stringify(item)).toBe('{"a":1,"b":2,"c":3}');
    // dry runs of merges with provenance leave the state byte-identical
    const k = villageKit();
    k.put(backpack(k), k.make('bandage', 4), 0, 0);
    enterRoom(k.state);
    const pile = found(k.put(loot(k.state), k.make('bandage', 3), 0, 0));
    const before = JSON.stringify(k.state);
    canPlace(k.state, pile.id, { kind: 'grid', gridId: backpack(k).id, x: 0, y: 0 });
    splitStack(k.state, pile.id, 1, { kind: 'grid', gridId: backpack(k).id, x: 9, y: 9 });
    expect(JSON.stringify(k.state)).toBe(before);
  });
});
