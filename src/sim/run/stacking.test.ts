/**
 * Stacking across the run's loot paths: loot rewards into the pile, Take all onto carried partial stacks, shop buys
 * (village and the peddler), and the extraction summary counting only the found units of a merged stack.
 */
import { describe, expect, it } from 'vitest';
import type { RoomType } from '../../data/ids';
import { availableMoves, getNode } from '../dungeon/level';
import { carriedItems, findItem, heroGrids, quickMove, stow } from '../inventory';
import { createItem, foundUnitsOf } from '../items';
import type { GameState, Grid, GridId, ItemInstance } from '../types';
import { buy, getShopState } from '../village';
import { checkInvariants } from './invariants';
import { addToRoomLoot } from './loot';
import { enterDungeon, extract, moveTo, newGame, returnToVillage } from './index';

function ok<T>(r: { ok: true; value: T } | { ok: false; reason: string; message?: string }): T {
  if (!r.ok) throw new Error(`expected ok, got ${r.reason}${r.message ? `: ${r.message}` : ''}`);
  return r.value;
}

function enter(state: GameState, type: RoomType): void {
  const run = state.run!;
  const id = availableMoves(run.map, run.position)[0]!;
  getNode(run.map, id).type = type;
  ok(moveTo(state, id));
}

const ctx = (state: GameState) => ({ rng: state.run!.rng, ids: state.ids });
const carriedOf = (state: GameState, baseId: string): ItemInstance[] => carriedItems(state.hero!).filter((i) => i.baseId === baseId);
const units = (items: readonly ItemInstance[]): number => items.reduce((n, i) => n + i.stack, 0);

/** A carried, not-found stack of `count` in the backpack, everything else of that base removed. */
function carry(state: GameState, baseId: 'bandage' | 'torch_bundle', count: number): ItemInstance {
  const bag = heroGrids(state.hero!).backpack as Grid;
  for (const grid of [bag, heroGrids(state.hero!).belt, state.hero!.inventory.pockets]) {
    if (grid) grid.items = grid.items.filter((p) => p.item.baseId !== baseId);
  }
  const item = createItem(baseId, { rng: state.run?.rng ?? { a: 1, b: 2, c: 3, d: 4 }, ids: state.ids }, { count });
  ok(stow(state.hero!, item));
  return item;
}

describe('stacking on the run loot paths', () => {
  it('loot rewards merge into the pile, Take all tops up the carried stack, the summary counts only found units', () => {
    const state = newGame({ seed: 11, origin: 'templar', name: 'Test' });
    ok(enterDungeon(state, 'ossuary'));
    const mine = carry(state, 'torch_bundle', 2);
    enter(state, 'rest');
    const events: never[] = [];
    addToRoomLoot(state, [createItem('torch_bundle', ctx(state), { count: 1 }), createItem('torch_bundle', ctx(state), { count: 1 })], events);
    const pile = state.run!.room!.loot!;
    expect(pile.items.map((p) => p.item.stack)).toEqual([2]); // the two rewards merged on the pile
    const before = units(carriedOf(state, 'torch_bundle'));
    // Take all = quickMove of every pile item
    for (const id of pile.items.map((p) => p.item.id)) ok(quickMove(state, id));
    expect(pile.items).toEqual([]);
    expect(mine).toMatchObject({ stack: 3, foundThisRun: true, foundUnits: 1 });
    const all = carriedOf(state, 'torch_bundle');
    expect(units(all)).toBe(before + 2);
    expect(all.reduce((n, i) => n + foundUnitsOf(i), 0)).toBe(2);
    expect(checkInvariants(state)).toEqual([]);
    state.run!.status = 'aftermath';
    state.run!.room = null;
    ok(extract(state, 'boss'));
    expect(state.lastRun!.items.find((r) => r.baseId === 'torch_bundle')?.count).toBe(2);
    ok(returnToVillage(state));
    for (const i of carriedOf(state, 'torch_bundle')) {
      expect(i.foundThisRun).toBeUndefined();
      expect(i.foundUnits).toBeUndefined();
    }
  });

  it('buying in the village tops up an existing partial stack first', () => {
    const state = newGame({ seed: 5, origin: 'gravedigger' });
    state.village.gold = 1000;
    const mine = carry(state, 'bandage', 3);
    const offer = getShopState(state, 'apothecary')!.offers.find((o) => o.item.baseId === 'bandage')!;
    const r = ok(buy(state, 'apothecary', offer.item.id, 4));
    expect(r.paid).toBeGreaterThan(0);
    expect(mine.stack).toBe(5);
    expect(units(carriedOf(state, 'bandage'))).toBe(7);
    expect(carriedOf(state, 'bandage')).toHaveLength(2);
    // bought onto the stack's cell: merges when it fits whole
    const rest = carriedOf(state, 'bandage').find((i) => i.id !== mine.id)!;
    const at = findItem(state, rest.id)!.location as { gridId: GridId; x: number; y: number };
    const r2 = ok(buy(state, 'apothecary', offer.item.id, 1, { kind: 'grid', gridId: at.gridId, x: at.x, y: at.y }));
    expect(r2.paid).toBeGreaterThan(0);
    expect(rest.stack).toBe(3);
    // bought onto a nearly full stack: it fills up and the rest splits off elsewhere instead of failing
    const r3 = ok(buy(state, 'apothecary', offer.item.id, 4, { kind: 'grid', gridId: at.gridId, x: at.x, y: at.y }));
    expect(r3.paid).toBeGreaterThan(0);
    expect(rest.stack).toBe(5);
    expect(units(carriedOf(state, 'bandage'))).toBe(12);
    expect(carriedOf(state, 'bandage').every((i) => i.stack <= 5)).toBe(true);
  });

  it('a peddler purchase merges with the carried stack and counts as found units', () => {
    const state = newGame({ seed: 11, origin: 'templar', name: 'Test' });
    ok(enterDungeon(state, 'ossuary'));
    const mine = carry(state, 'bandage', 2);
    ok(stow(state.hero!, createItem('gold_coins', ctx(state), { count: 300 })));
    enter(state, 'merchant');
    const shop = getShopState(state, 'peddler')!;
    let offer = shop.offers.find((o) => o.item.baseId === 'bandage');
    if (!offer) {
      const item = createItem('bandage', ctx(state), { count: 1 });
      offer = { item, price: 5, stock: -1 };
      shop.offers.push(offer);
    }
    ok(buy(state, 'peddler', offer.item.id, 1));
    expect(mine).toMatchObject({ stack: 3, foundThisRun: true, foundUnits: 1 });
    expect(checkInvariants(state)).toEqual([]);
  });
});
