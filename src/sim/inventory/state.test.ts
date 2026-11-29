import { describe, expect, it } from 'vitest';
import { createRng } from '../../core/rng';
import type { Rng } from '../../core/rng';
import { BODY_PARTS, EQUIP_SLOTS } from '../../data/ids';
import { partMaxHp } from '../body';
import { healthyBody } from '../defaults';
import { computeStats } from '../stats';
import type { ItemBaseId } from '../../data/ids';
import type { GameState, Grid, GridId, ItemInstance, ItemTarget } from '../types';
import {
  canAccess,
  canPlace,
  discard,
  equip,
  findGrid,
  findItem,
  findSpace,
  isScrollSlotSealed,
  heroGrids,
  moveItem,
  placeInGrid,
  prepareScroll,
  quickMove,
  rotate,
  sortGrid,
  splitStack,
  stow,
  unequip,
  unprepareScroll,
} from '.';
import { enterRoom, foundTotals, inventoryProblems, unitTotals, villageKit, walkState } from './testkit';
import { foundUnitsOf } from '../items/query';
import type { Kit } from './testkit';

const snap = (s: GameState): string => JSON.stringify(s);
const backpack = (k: Kit): Grid => heroGrids(k.hero).backpack as Grid;
const belt = (k: Kit): Grid => heroGrids(k.hero).belt as Grid;
const pouch = (k: Kit): Grid => heroGrids(k.hero).pouch as Grid;

describe('findItem / findGrid', () => {
  it('finds items and grids at any depth in hero, stash and loot', () => {
    const k = villageKit();
    const box = k.put(backpack(k), k.make('apothecary_box'), 0, 0);
    const vial = k.put(box.contents as Grid, k.make('blood_vial'), 1, 1);
    const sword = k.wear('mainHand', 'longsword');
    const chest = k.put(k.state.village.stash, k.make('rucksack'), 0, 0);
    const gem = k.put(chest.contents as Grid, k.make('ruby'), 2, 2);
    k.hero.inventory.scrolls[0] = k.make('scroll_pyre');
    expect(findItem(k.state, vial.id)).toEqual({ item: vial, location: { kind: 'grid', gridId: `item:${box.id}`, x: 1, y: 1 } });
    expect(findItem(k.state, sword.id)?.location).toEqual({ kind: 'equip', slot: 'mainHand' });
    expect(findItem(k.state, gem.id)?.location).toEqual({ kind: 'grid', gridId: `item:${chest.id}`, x: 2, y: 2 });
    expect(findItem(k.state, k.hero.inventory.scrolls[0]?.id ?? '')?.location).toEqual({ kind: 'scroll', index: 0 });
    expect(findItem(k.state, 'nope')).toBeNull();
    expect(findGrid(k.state, `item:${box.id}`)).toBe(box.contents);
    expect(findGrid(k.state, 'stash')).toBe(k.state.village.stash);
    expect(findGrid(k.state, 'loot')).toBeNull();
    expect(findGrid(k.state, 'item:nope')).toBeNull();
    const run = enterRoom(k.state);
    expect(findGrid(k.state, 'loot')).toBe(run.room?.loot);
  });
});

describe('canAccess (the InventoryAccess table)', () => {
  it('village: hero, scrolls and stash yes; loot no', () => {
    const k = villageKit();
    const chest = k.put(k.state.village.stash, k.make('rucksack'), 0, 0);
    expect(canAccess(k.state, 'pockets').ok).toBe(true);
    expect(canAccess(k.state, { kind: 'equip', slot: 'head' }).ok).toBe(true);
    expect(canAccess(k.state, { kind: 'scroll', index: 0 }).ok).toBe(true);
    expect(canAccess(k.state, 'stash').ok).toBe(true);
    expect(canAccess(k.state, `item:${chest.id}`).ok).toBe(true);
    expect(canAccess(k.state, 'loot')).toMatchObject({ ok: false, reason: 'not_in_run' });
    expect(canAccess(k.state, 'item:nope')).toMatchObject({ ok: false, reason: 'not_found' });
  });

  it('run, no fight: hero yes, stash not_in_village (nested too), scrolls only at a Rest, loot while it exists', () => {
    const k = villageKit();
    const chest = k.put(k.state.village.stash, k.make('rucksack'), 0, 0);
    enterRoom(k.state, { type: 'treasure', phase: 'loot' });
    expect(canAccess(k.state, 'pockets').ok).toBe(true);
    expect(canAccess(k.state, `item:${k.hero.inventory.equipment.backpack?.id}`).ok).toBe(true);
    expect(canAccess(k.state, 'stash')).toMatchObject({ ok: false, reason: 'not_in_village' });
    expect(canAccess(k.state, `item:${chest.id}`)).toMatchObject({ ok: false, reason: 'not_in_village' });
    expect(canAccess(k.state, { kind: 'scroll', index: 0 })).toMatchObject({ ok: false, reason: 'unavailable' });
    expect(canAccess(k.state, 'loot').ok).toBe(true);
    enterRoom(k.state, { type: 'rest', phase: 'done', loot: false });
    expect(canAccess(k.state, { kind: 'scroll', index: 0 }).ok).toBe(true);
    expect(canAccess(k.state, 'loot')).toMatchObject({ ok: false, reason: 'unavailable' });
  });

  it('fight in progress: nothing; run over: nothing', () => {
    const k = villageKit();
    enterRoom(k.state, { type: 'combat', phase: 'combat' });
    for (const place of ['pockets', 'loot', 'stash'] as GridId[]) expect(canAccess(k.state, place)).toMatchObject({ ok: false, reason: 'in_combat' });
    expect(canAccess(k.state, { kind: 'equip', slot: 'mainHand' })).toMatchObject({ ok: false, reason: 'in_combat' });
    enterRoom(k.state, { status: 'dead' });
    expect(canAccess(k.state, 'pockets')).toMatchObject({ ok: false, reason: 'not_in_run' });
    enterRoom(k.state, { status: 'extracted' });
    expect(canAccess(k.state, { kind: 'scroll', index: 0 })).toMatchObject({ ok: false, reason: 'not_in_run' });
  });

  it('every state-level action refuses during a fight and leaves the state untouched', () => {
    const k = villageKit();
    const vial = k.put(belt(k), k.make('blood_vial', 2), 0, 0);
    const sword = k.put(backpack(k), k.make('longsword'), 0, 0, true);
    enterRoom(k.state, { type: 'combat', phase: 'combat' });
    const before = snap(k.state);
    expect(moveItem(k.state, vial.id, { kind: 'grid', gridId: 'pockets', x: 0, y: 0 })).toMatchObject({ ok: false, reason: 'in_combat' });
    expect(equip(k.state, sword.id)).toMatchObject({ ok: false, reason: 'in_combat' });
    expect(unequip(k.state, 'belt')).toMatchObject({ ok: false, reason: 'in_combat' });
    expect(rotate(k.state, sword.id)).toMatchObject({ ok: false, reason: 'in_combat' });
    expect(splitStack(k.state, vial.id, 1, { kind: 'grid', gridId: 'pockets', x: 0, y: 0 })).toMatchObject({ ok: false, reason: 'in_combat' });
    expect(quickMove(k.state, vial.id)).toMatchObject({ ok: false, reason: 'in_combat' });
    expect(discard(k.state, vial.id)).toMatchObject({ ok: false, reason: 'in_combat' });
    expect(canPlace(k.state, vial.id, { kind: 'grid', gridId: 'pockets', x: 0, y: 0 })).toMatchObject({ ok: false, reason: 'in_combat' });
    expect(snap(k.state)).toBe(before);
  });
});

describe('moveItem', () => {
  it('moves within and between grids, with rotation', () => {
    const k = villageKit();
    const sword = k.put(backpack(k), k.make('longsword'), 0, 0, true);
    expect(moveItem(k.state, sword.id, { kind: 'grid', gridId: backpack(k).id, x: 0, y: 2 })).toEqual({ ok: true, value: { merged: false } });
    expect(findItem(k.state, sword.id)?.location).toEqual({ kind: 'grid', gridId: backpack(k).id, x: 0, y: 2 });
    expect(sword.rotated).toBe(true);
    expect(moveItem(k.state, sword.id, { kind: 'grid', gridId: backpack(k).id, x: 0, y: 2, rotated: false })).toMatchObject({ ok: false, reason: 'out_of_bounds' });
    expect(moveItem(k.state, sword.id, { kind: 'grid', gridId: 'stash', x: 9, y: 0, rotated: false })).toMatchObject({ ok: true });
    expect(backpack(k).items).toHaveLength(0);
    expect(sword.rotated).toBe(false);
    expect(moveItem(k.state, sword.id, { kind: 'grid', gridId: 'stash', x: 9, y: 9 })).toMatchObject({ ok: false, reason: 'out_of_bounds' });
    expect(moveItem(k.state, sword.id, { kind: 'grid', gridId: 'pockets', x: 0, y: 0 })).toMatchObject({ ok: false, reason: 'filter' });
    expect(moveItem(k.state, 'nope', { kind: 'grid', gridId: 'stash', x: 0, y: 0 })).toMatchObject({ ok: false, reason: 'not_found' });
  });

  it('merges stacks and splits off counts', () => {
    const k = villageKit();
    const a = k.put(backpack(k), k.make('bandage', 4), 0, 0);
    const b = k.put(backpack(k), k.make('bandage', 3), 1, 0);
    expect(moveItem(k.state, b.id, { kind: 'grid', gridId: backpack(k).id, x: 0, y: 0 })).toEqual({ ok: true, value: { merged: true } });
    expect(a.stack).toBe(5);
    expect(b.stack).toBe(2);
    expect(moveItem(k.state, a.id, { kind: 'grid', gridId: 'pockets', x: 1, y: 0 }, 2)).toMatchObject({ ok: true });
    expect(a.stack).toBe(3);
    const pocketStack = k.hero.inventory.pockets.items[0]?.item;
    expect(pocketStack).toMatchObject({ baseId: 'bandage', stack: 2 });
    expect(pocketStack?.id).not.toBe(a.id);
    expect(moveItem(k.state, a.id, { kind: 'grid', gridId: 'pockets', x: 1, y: 0 }, 9)).toMatchObject({ ok: false, reason: 'invalid' });
    // splitting onto its own cell is meaningless
    expect(moveItem(k.state, a.id, { kind: 'grid', gridId: backpack(k).id, x: 0, y: 0 }, 1)).toMatchObject({ ok: false });
  });

  it('swaps items in slot grids (belt)', () => {
    const k = villageKit();
    const bomb = k.put(belt(k), k.make('fire_bomb'), 0, 0);
    const vial = k.put(backpack(k), k.make('blood_vial'), 2, 1);
    const res = moveItem(k.state, vial.id, { kind: 'grid', gridId: belt(k).id, x: 0, y: 0 });
    expect(res).toEqual({ ok: true, value: { merged: false, swapped: bomb.id } });
    expect(findItem(k.state, vial.id)?.location).toMatchObject({ gridId: belt(k).id, x: 0 });
    expect(findItem(k.state, bomb.id)?.location).toMatchObject({ gridId: backpack(k).id, x: 2, y: 1 });
  });

  it('never moves a container into itself or into something it holds', () => {
    const k = villageKit();
    const rucksack = k.put(k.state.village.stash, k.make('rucksack'), 0, 0);
    const box = k.put(rucksack.contents as Grid, k.make('apothecary_box'), 0, 0);
    const before = snap(k.state);
    expect(moveItem(k.state, rucksack.id, { kind: 'grid', gridId: `item:${rucksack.id}`, x: 2, y: 1 })).toMatchObject({ ok: false, reason: 'container_rule' });
    expect(moveItem(k.state, rucksack.id, { kind: 'grid', gridId: `item:${box.id}`, x: 0, y: 0 }).ok).toBe(false);
    expect(snap(k.state)).toBe(before);
  });

  it('the pouch is locked in its slot (contract-2)', () => {
    const k = villageKit();
    const p = k.hero.inventory.equipment.pouch as ItemInstance;
    expect(moveItem(k.state, p.id, { kind: 'grid', gridId: 'stash', x: 0, y: 0 })).toMatchObject({ ok: false, reason: 'slot_blocked' });
    expect(unequip(k.state, 'pouch')).toMatchObject({ ok: false, reason: 'slot_blocked' });
    expect(quickMove(k.state, p.id)).toMatchObject({ ok: false, reason: 'slot_blocked' });
    expect(discard(k.state, p.id)).toMatchObject({ ok: false, reason: 'slot_blocked' });
    const other = k.put(k.state.village.stash, k.make('reliquary_pouch'), 0, 0);
    expect(equip(k.state, other.id)).toMatchObject({ ok: false, reason: 'slot_blocked' });
    // its contents move freely, also during a run
    const gem = k.put(k.state.village.stash, k.make('ruby'), 5, 5);
    expect(moveItem(k.state, gem.id, { kind: 'grid', gridId: pouch(k).id, x: 1, y: 1 })).toMatchObject({ ok: true });
    enterRoom(k.state);
    expect(moveItem(k.state, gem.id, { kind: 'grid', gridId: 'pockets', x: 0, y: 0 })).toMatchObject({ ok: true });
  });

  it('provenance survives the loot pile: found loot stays found, own items dropped and retaken do not (#626.4)', () => {
    const k = villageKit();
    const run = enterRoom(k.state);
    const loot = run.room?.loot as Grid;
    const gem = k.make('ruby');
    gem.foundThisRun = true; // sim/run flags loot it creates
    placeInGrid(loot, gem, 0, 0);
    const coins = k.make('gold_coins', 40);
    coins.foundThisRun = true;
    placeInGrid(loot, coins, 1, 0);
    expect(moveItem(k.state, gem.id, { kind: 'grid', gridId: 'pockets', x: 0, y: 0 })).toMatchObject({ ok: true });
    expect(gem.foundThisRun).toBe(true);
    expect(quickMove(k.state, coins.id)).toMatchObject({ ok: true });
    expect(coins.foundThisRun).toBe(true);
    // the hero's own ruby: onto the pile and back, by drag and by quick-move. Identical rubies merge whatever their
    // provenance; the merged stack remembers how many of its units were found
    const own = k.put(k.hero.inventory.pockets, k.make('ruby'), 3, 0);
    expect(quickMove(k.state, own.id)).toMatchObject({ ok: true, value: { kind: 'grid', gridId: 'loot' } });
    expect(quickMove(k.state, own.id)).toMatchObject({ ok: true });
    expect(gem).toMatchObject({ stack: 2, foundThisRun: true, foundUnits: 1 });
    expect(own.stack).toBe(0); // used up by the merge
    expect(moveItem(k.state, gem.id, { kind: 'grid', gridId: 'loot', x: 5, y: 5 })).toMatchObject({ ok: true });
    expect(quickMove(k.state, gem.id)).toMatchObject({ ok: true });
    expect(foundUnitsOf(gem)).toBe(1);
    // stash is out of reach in a run
    expect(quickMove(k.state, gem.id)).toMatchObject({ ok: true, value: { kind: 'grid', gridId: 'loot' } });
    expect(moveItem(k.state, gem.id, { kind: 'grid', gridId: 'stash', x: 0, y: 0 })).toMatchObject({ ok: false, reason: 'not_in_village' });
  });

  it('a stack too big for the target (coin purse → elsewhere) moves only what fits', () => {
    const k = villageKit();
    const purse = k.put(k.hero.inventory.pockets, k.make('coin_purse'), 0, 0);
    const coins = k.make('gold_coins', 100);
    k.put(purse.contents as Grid, coins, 0, 0);
    coins.stack = 450;
    expect(moveItem(k.state, coins.id, { kind: 'grid', gridId: 'stash', x: 0, y: 0 })).toMatchObject({ ok: true });
    expect(coins.stack).toBe(350);
    expect(k.state.village.stash.items[0]?.item.stack).toBe(100);
    expect(quickMove(k.state, coins.id)).toMatchObject({ ok: true, value: { gridId: 'stash' } });
    expect(unitTotals(k.state).gold_coins).toBe(450);
    expect(k.state.village.stash.items.map((p) => p.item.stack).sort((a, b) => a - b)).toEqual([50, 100, 100, 100, 100]);
    expect(inventoryProblems(k.state)).toEqual([]);
  });
});

describe('equipment', () => {
  it('equip swaps the occupant back to where the new item came from', () => {
    const k = villageKit();
    const old = k.wear('mainHand', 'hatchet');
    const sword = k.put(backpack(k), k.make('stiletto'), 1, 0);
    expect(equip(k.state, sword.id)).toEqual({ ok: true, value: { slot: 'mainHand', swapped: old.id } });
    expect(k.hero.inventory.equipment.mainHand).toBe(sword);
    expect(findItem(k.state, old.id)?.location).toEqual({ kind: 'grid', gridId: backpack(k).id, x: 1, y: 0 });
  });

  it('rings: equip picks the empty ring slot; ring ↔ ring swaps', () => {
    const k = villageKit();
    const r1 = k.put(k.hero.inventory.pockets, k.make('iron_band'), 0, 0);
    const r2 = k.put(k.hero.inventory.pockets, k.make('silver_ring'), 1, 0);
    expect(equip(k.state, r1.id)).toMatchObject({ ok: true, value: { slot: 'ring1' } });
    expect(equip(k.state, r2.id)).toMatchObject({ ok: true, value: { slot: 'ring2' } });
    expect(moveItem(k.state, r1.id, { kind: 'equip', slot: 'ring2' })).toEqual({ ok: true, value: { merged: false, swapped: r2.id } });
    expect(k.hero.inventory.equipment.ring1).toBe(r2);
    expect(k.hero.inventory.equipment.ring2).toBe(r1);
  });

  it('a two-hander pushes the off-hand item into the bags; the off hand is blocked while it is held', () => {
    const k = villageKit(1, { attributes: 18 });
    k.wear('mainHand', 'longsword');
    const shield = k.wear('offHand', 'wooden_buckler');
    const big = k.put(k.state.village.stash, k.make('warhammer'), 0, 0);
    expect(equip(k.state, big.id)).toMatchObject({ ok: true });
    expect(k.hero.inventory.equipment.offHand).toBeNull();
    expect(findItem(k.state, shield.id)?.location.kind).toBe('grid');
    expect(equip(k.state, shield.id)).toMatchObject({ ok: false, reason: 'two_handed' });
    expect(inventoryProblems(k.state)).toEqual([]);
  });

  it('requirements and wrong slots fail without changes', () => {
    const k = villageKit(1, { attributes: 10 });
    const sword = k.put(backpack(k), k.make('longsword'), 0, 0, true);
    const before = snap(k.state);
    expect(equip(k.state, sword.id)).toMatchObject({ ok: false, reason: 'requirements' });
    expect(moveItem(k.state, sword.id, { kind: 'equip', slot: 'head' })).toMatchObject({ ok: false, reason: 'wrong_slot' });
    expect(snap(k.state)).toBe(before);
  });

  it('unequip stows, falls back to the stash in the village, honours a target', () => {
    const k = villageKit();
    const helm = k.wear('head', 'iron_sallet');
    expect(unequip(k.state, 'head')).toMatchObject({ ok: true });
    expect(findItem(k.state, helm.id)?.location).toMatchObject({ gridId: backpack(k).id });
    const bag = k.hero.inventory.equipment.backpack as ItemInstance;
    expect(unequip(k.state, 'backpack')).toMatchObject({ ok: true });
    expect(findItem(k.state, bag.id)?.location).toMatchObject({ gridId: 'stash' });
    expect(findItem(k.state, helm.id)?.location).toMatchObject({ gridId: `item:${bag.id}` });
    expect(unequip(k.state, 'head')).toMatchObject({ ok: false, reason: 'not_found' });
    const b = k.hero.inventory.equipment.belt as ItemInstance;
    expect(unequip(k.state, 'belt', { kind: 'grid', gridId: 'stash', x: 9, y: 11, rotated: false })).toMatchObject({ ok: false, reason: 'out_of_bounds' });
    expect(unequip(k.state, 'belt', { kind: 'grid', gridId: 'stash', x: 8, y: 11 })).toMatchObject({ ok: true });
    expect(findItem(k.state, b.id)?.location).toEqual({ kind: 'grid', gridId: 'stash', x: 8, y: 11 });
  });

  it('in a run, unequip without room fails (no stash)', () => {
    const k = villageKit();
    enterRoom(k.state, { loot: false });
    const bag = k.hero.inventory.equipment.backpack as ItemInstance;
    expect(unequip(k.state, 'backpack')).toMatchObject({ ok: false, reason: 'no_space' });
    expect(k.hero.inventory.equipment.backpack).toBe(bag);
  });
});

describe('scroll slots', () => {
  it('prepare / unprepare in the village, only at a Rest in a run', () => {
    const k = villageKit();
    k.hero.inventory.scrolls = [null, null];
    const s1 = k.put(backpack(k), k.make('scroll_pyre'), 0, 0);
    const s2 = k.put(backpack(k), k.make('scroll_rime_shard'), 1, 0);
    const sword = k.put(backpack(k), k.make('stiletto'), 2, 0);
    expect(prepareScroll(k.state, s1.id, 0)).toEqual({ ok: true, value: undefined });
    expect(prepareScroll(k.state, sword.id, 1)).toMatchObject({ ok: false, reason: 'wrong_slot' });
    expect(prepareScroll(k.state, s2.id, 2)).toMatchObject({ ok: false, reason: 'out_of_bounds' });
    expect(moveItem(k.state, s2.id, { kind: 'scroll', index: 0 })).toMatchObject({ ok: true, value: { swapped: s1.id } });
    expect(findItem(k.state, s1.id)?.location).toMatchObject({ gridId: backpack(k).id, x: 1, y: 0 });
    enterRoom(k.state, { type: 'combat', phase: 'done', loot: false });
    expect(unprepareScroll(k.state, 0)).toMatchObject({ ok: false, reason: 'unavailable' });
    expect(prepareScroll(k.state, s1.id, 1)).toMatchObject({ ok: false, reason: 'unavailable' });
    enterRoom(k.state, { type: 'rest', phase: 'prompt', loot: false });
    expect(prepareScroll(k.state, s1.id, 1)).toMatchObject({ ok: true });
    expect(unprepareScroll(k.state, 0)).toMatchObject({ ok: true });
    expect(k.hero.inventory.scrolls).toEqual([null, s1]);
    expect(unprepareScroll(k.state, 0)).toMatchObject({ ok: false, reason: 'not_found' });
  });
});

describe('quickMove / splitStack / rotate / discard', () => {
  it('quickMove: stash ↔ hero in the village', () => {
    const k = villageKit();
    const gem = k.put(k.state.village.stash, k.make('ruby'), 4, 4);
    expect(quickMove(k.state, gem.id)).toEqual({ ok: true, value: { kind: 'grid', gridId: backpack(k).id, x: 0, y: 0 } });
    expect(quickMove(k.state, gem.id)).toEqual({ ok: true, value: { kind: 'grid', gridId: 'stash', x: 0, y: 0 } });
    const helm = k.wear('head', 'leather_hood');
    expect(quickMove(k.state, helm.id)).toMatchObject({ ok: true, value: { gridId: 'stash' } });
    enterRoom(k.state, { loot: false });
    const ration = k.put(k.hero.inventory.pockets, k.make('ration'), 0, 0);
    expect(quickMove(k.state, ration.id)).toMatchObject({ ok: false, reason: 'unavailable' });
  });

  it('quick-move of a stack that only partly fits tops up what it can and leaves the rest (#661: 43 coins, room for 41)', () => {
    const k = villageKit();
    // fill the bags so only existing coin stacks have room
    const purse = k.put(backpack(k), k.make('coin_purse'), 0, 0);
    const held = k.make('gold_coins', 100);
    k.put(purse.contents as Grid, held, 0, 0);
    held.stack = 959; // purse cap 1000 → 41 free in this slot
    const other = k.make('gold_coins', 100);
    k.put(purse.contents as Grid, other, 1, 0);
    other.stack = 1000;
    for (let i = 0; i < 60; i++) if (!stow(k.hero, k.make('saint_finger_bone')).ok) break;
    const pile = k.put(k.state.village.stash, k.make('gold_coins', 43), 5, 5);
    const before = unitTotals(k.state);
    expect(quickMove(k.state, pile.id)).toEqual({ ok: true, value: { kind: 'grid', gridId: purse.contents?.id, x: 0, y: 0 } });
    expect(held.stack).toBe(1000);
    expect(pile.stack).toBe(2);
    expect(findItem(k.state, pile.id)?.location).toMatchObject({ gridId: 'stash', x: 5, y: 5 });
    expect(unitTotals(k.state)).toEqual(before);
    // nothing at all fits: refused, unchanged
    const snapBefore = snap(k.state);
    expect(quickMove(k.state, pile.id)).toMatchObject({ ok: false, reason: 'no_space' });
    expect(snap(k.state)).toBe(snapBefore);
    expect(inventoryProblems(k.state)).toEqual([]);
  });

  it('partial quick-move also fills free cells with capped stacks (rev-sim #676)', () => {
    const k = villageKit();
    const purse = k.put(k.hero.inventory.pockets, k.make('coin_purse'), 0, 0);
    const coins = k.make('gold_coins', 100);
    k.put(purse.contents as Grid, coins, 0, 0);
    coins.stack = 450;
    const stash = k.state.village.stash;
    for (let y = 0; y < stash.h; y++) for (let x = 0; x < stash.w; x++) if (x !== 4 || y !== 7) k.put(stash, k.make('saint_finger_bone'), x, y);
    const before = unitTotals(k.state);
    const next = k.state.ids.next;
    expect(quickMove(k.state, coins.id)).toEqual({ ok: true, value: { kind: 'grid', gridId: 'stash', x: 4, y: 7 } });
    expect(coins.stack).toBe(350);
    const piece = findItem(k.state, `i${next.toString(36)}`)?.item;
    expect(piece).toMatchObject({ baseId: 'gold_coins', stack: 100 });
    expect(unitTotals(k.state)).toEqual(before);
    expect(inventoryProblems(k.state)).toEqual([]);
    const snapBefore = snap(k.state);
    expect(quickMove(k.state, coins.id)).toMatchObject({ ok: false, reason: 'no_space' });
    expect(snap(k.state)).toBe(snapBefore);
  });

  it('splitStack makes a new stack with a fresh id, or merges into a stack at the target', () => {
    const k = villageKit();
    const a = k.put(backpack(k), k.make('blood_vial', 5), 0, 0);
    const next = k.state.ids.next;
    const res = splitStack(k.state, a.id, 2, { kind: 'grid', gridId: backpack(k).id, x: 3, y: 2 });
    expect(res).toEqual({ ok: true, value: { newItemId: `i${next.toString(36)}` } });
    expect(k.state.ids.next).toBe(next + 1);
    expect(a.stack).toBe(3);
    const b = findItem(k.state, res.ok ? res.value.newItemId : '')?.item;
    expect(b?.stack).toBe(2);
    expect(splitStack(k.state, a.id, 1, { kind: 'grid', gridId: backpack(k).id, x: 3, y: 2 })).toEqual({ ok: true, value: { newItemId: b?.id } });
    expect(b?.stack).toBe(3);
    expect(splitStack(k.state, a.id, 1, { kind: 'grid', gridId: backpack(k).id, x: 3, y: 2 })).toMatchObject({ ok: true });
    expect(b?.stack).toBe(4);
    expect(splitStack(k.state, a.id, 1, { kind: 'equip', slot: 'belt' })).toMatchObject({ ok: false, reason: 'invalid' });
    expect(splitStack(k.state, a.id, 0, { kind: 'grid', gridId: 'pockets', x: 0, y: 0 })).toMatchObject({ ok: false, reason: 'invalid' });
    const before = snap(k.state);
    expect(splitStack(k.state, b?.id ?? '', 1, { kind: 'grid', gridId: 'pockets', x: 9, y: 0 })).toMatchObject({ ok: false, reason: 'out_of_bounds' });
    expect(snap(k.state)).toBe(before);
  });

  it('rotate works in cells grids only; discard destroys a container with its contents', () => {
    const k = villageKit();
    const sword = k.put(backpack(k), k.make('stiletto'), 0, 0);
    expect(rotate(k.state, sword.id)).toMatchObject({ ok: true });
    expect(sword.rotated).toBe(true);
    const ring = k.wear('ring1', 'iron_band');
    expect(rotate(k.state, ring.id)).toMatchObject({ ok: false, reason: 'invalid' });
    const box = k.put(k.state.village.stash, k.make('apothecary_box'), 0, 0);
    k.put(box.contents as Grid, k.make('bandage'), 0, 0);
    expect(discard(k.state, box.id)).toMatchObject({ ok: true });
    expect(unitTotals(k.state).bandage).toBeUndefined();
  });
});

describe('canPlace is an exact dry run of moveItem', () => {
  it('agrees with moveItem on random targets and never changes the state', { timeout: 60_000 }, () => {
    for (let seed = 1; seed <= 6; seed++) {
      const { k, rng } = stockedVillage(seed);
      for (let i = 0; i < 150; i++) {
        const { item, target } = randomMove(k, rng);
        const before = snap(k.state);
        const check = canPlace(k.state, item.id, target);
        expect(snap(k.state)).toBe(before);
        const res = moveItem(k.state, item.id, target);
        expect(res.ok, JSON.stringify({ target, check, res })).toBe(check.ok);
        if (!res.ok) {
          expect(res.reason).toBe(check.reason);
          expect(snap(k.state)).toBe(before);
        }
      }
    }
  });
});

// --- fuzz ---------------------------------------------------------------------------------------------------------

const STOCK: ItemBaseId[] = [
  'longsword', 'zweihander', 'kite_shield', 'lantern', 'stiletto', 'iron_sallet', 'chainmail', 'plate_cuirass',
  'leather_gloves', 'worn_boots', 'cloth_trousers', 'rosary', 'iron_band', 'silver_ring', 'blood_medallion',
  'bandolier', 'rucksack', 'scroll_case', 'apothecary_box', 'coin_purse', 'relic_case', 'bandage', 'blood_vial',
  'ration', 'torch_bundle', 'quicksilver_bullets', 'fire_oil', 'scroll_pyre', 'tome_sanctuary', 'rune_flame',
  'gold_coins', 'ruby', 'candelabra', 'oil_painting', 'crypt_key', 'torch',
];

function stockedVillage(seed: number): { k: Kit; rng: Rng } {
  const k = villageKit(seed, { attributes: 16 });
  const rng = createRng(`inv-fuzz-${seed}`);
  const stats = computeStats(k.hero).stats;
  k.hero.inventory.scrolls = Array.from({ length: stats.scrollSlots }, () => null);
  k.hero.body = healthyBody(stats.maxHp);
  k.hero.essence = stats.maxEssence;
  for (const id of STOCK) {
    const it = k.make(id, rng.int(1, 6));
    const spot = (() => {
      for (let y = 0; y < k.state.village.stash.h; y++) for (let x = 0; x < k.state.village.stash.w; x++) if (placeInGrid(k.state.village.stash, it, x, y).ok) return true;
      return false;
    })();
    if (!spot) throw new Error(`fixture: ${id}`);
  }
  return { k, rng };
}

function allGrids(state: GameState): Grid[] {
  const out: Grid[] = [];
  const add = (g: Grid | null | undefined): void => {
    if (!g) return;
    out.push(g);
    for (const p of g.items) add(p.item.contents);
  };
  const hero = state.hero;
  if (hero) {
    add(hero.inventory.pockets);
    for (const slot of EQUIP_SLOTS) add(hero.inventory.equipment[slot]?.contents);
  }
  add(state.village.stash);
  add(state.run?.room?.loot);
  return out;
}

function randomMove(k: Kit, rng: Rng): { item: ItemInstance; target: ItemTarget } {
  const items = walkState(k.state).items.map((w) => w.item);
  const item = rng.pick(items);
  const roll = rng.int(0, 9);
  if (roll < 6) {
    const grid = rng.pick(allGrids(k.state));
    const spot = rng.chance(0.5) ? findSpace(grid, item) : null;
    if (spot) return { item, target: { kind: 'grid', gridId: grid.id, x: spot.x, y: spot.y, rotated: spot.rotated } };
    return { item, target: { kind: 'grid', gridId: grid.id, x: rng.int(-1, grid.w), y: rng.int(-1, grid.h), rotated: rng.chance(0.4) } };
  }
  if (roll < 9) return { item, target: { kind: 'equip', slot: rng.pick(EQUIP_SLOTS) } };
  return { item, target: { kind: 'scroll', index: rng.int(-1, 3) } };
}

describe('inventory fuzz', () => {
  it('keeps every invariant over thousands of random actions (village and run)', { timeout: 60_000 }, () => {
    let actions = 0;
    let successes = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const { k, rng } = stockedVillage(seed);
      let totals = unitTotals(k.state);
      for (let step = 0; step < 600; step++) {
        if (step === 350) {
          // descend: the run starts with a loot pile; the stash is locked from now on
          enterRoom(k.state, { type: rng.pick(['treasure', 'rest'] as const), phase: 'loot' });
          const loot = k.state.run?.room?.loot as Grid;
          for (const id of ['ruby', 'bandage', 'longsword', 'gold_coins'] as ItemBaseId[]) {
            const it = k.make(id, 3);
            placeInGrid(loot, it, rng.int(0, 6), rng.int(0, 4));
          }
          totals = unitTotals(k.state);
        }
        const before = snap(k.state);
        const stashBefore = JSON.stringify(k.state.village.stash);
        const items = walkState(k.state).items.map((w) => w.item);
        const op = rng.int(0, 9);
        let res: { ok: boolean };
        let discarded: ItemInstance | null = null;
        if (op <= 4) {
          const { item, target } = randomMove(k, rng);
          const count = rng.chance(0.25) ? rng.int(1, item.stack) : undefined;
          res = moveItem(k.state, item.id, target, count);
        } else if (op === 5) {
          res = rotate(k.state, rng.pick(items).id);
        } else if (op === 6) {
          res = quickMove(k.state, rng.pick(items).id);
        } else if (op === 7) {
          const item = rng.pick(items);
          res = rng.chance(0.5) ? equip(k.state, item.id) : unequip(k.state, rng.pick(EQUIP_SLOTS));
        } else if (op === 8) {
          const { item, target } = randomMove(k, rng);
          res = splitStack(k.state, item.id, rng.int(1, Math.max(1, item.stack - 1)), target);
        } else {
          const item = rng.pick(items);
          if (rng.chance(0.1)) {
            res = discard(k.state, item.id);
            if (res.ok) discarded = item;
          } else res = { ok: false };
        }
        actions++;
        if (!res.ok) {
          expect(snap(k.state), `seed ${seed} step ${step}: failed action changed the state`).toBe(before);
          continue;
        }
        successes++;
        const problems = inventoryProblems(k.state);
        expect(problems, `seed ${seed} step ${step}`).toEqual([]);
        if (discarded) {
          totals = unitTotals(k.state);
        } else {
          expect(unitTotals(k.state), `seed ${seed} step ${step}: units not conserved`).toEqual(totals);
        }
        if (k.state.run) expect(JSON.stringify(k.state.village.stash)).toBe(stashBefore);
        const run = k.state.run;
        const now = computeStats(k.hero, run ? { light: run.light, buffs: run.buffs } : {}).stats;
        const sc = k.hero.inventory.scrolls;
        expect(sc.length === now.scrollSlots || (sc.length > now.scrollSlots && sc[sc.length - 1] != null), `seed ${seed} step ${step}: scroll slots ${sc.length} vs ${now.scrollSlots}`).toBe(true);
        expect(k.hero.essence).toBeLessThanOrEqual(now.maxEssence);
        for (const p of BODY_PARTS) expect(k.hero.body.parts[p].hp).toBeLessThanOrEqual(partMaxHp(now.maxHp, p));
        expect(k.hero.inventory.equipment.pouch?.baseId).toBe('reliquary_pouch');
      }
    }
    expect(actions).toBe(6000);
    console.info(`inventory fuzz: ${actions} actions, ${successes} succeeded`);
    expect(successes).toBeGreaterThan(800);
  });
});

describe('stats follow equipment changes (rev-sim #131)', () => {
  it('maxima drop: essence and part HP are capped; gains never heal', () => {
    const k = villageKit(1, { attributes: 14 });
    const vest = k.put(k.state.village.stash, k.make('occult_vestments'), 0, 0);
    expect(equip(k.state, vest.id)).toMatchObject({ ok: true });
    const full = computeStats(k.hero).stats;
    k.hero.essence = full.maxEssence;
    k.hero.body = healthyBody(full.maxHp);
    expect(unequip(k.state, 'chest')).toMatchObject({ ok: true });
    const bare = computeStats(k.hero).stats;
    expect(bare.maxEssence).toBe(full.maxEssence - 10);
    expect(k.hero.essence).toBe(bare.maxEssence);
    // re-equipping does not refill
    expect(equip(k.state, vest.id)).toMatchObject({ ok: true });
    expect(k.hero.essence).toBe(bare.maxEssence);
    // rev-sim #137: empty essence stays empty across off/on cycles
    k.hero.essence = 0;
    for (let i = 0; i < 3; i++) {
      expect(unequip(k.state, 'chest')).toMatchObject({ ok: true });
      expect(equip(k.state, vest.id)).toMatchObject({ ok: true });
      expect(k.hero.essence).toBe(0);
    }
    const ring = k.put(k.state.village.stash, k.make('iron_band'), 5, 5);
    expect(equip(k.state, ring.id)).toMatchObject({ ok: true });
    const withRing = computeStats(k.hero).stats.maxHp;
    k.hero.body = healthyBody(withRing);
    expect(unequip(k.state, 'ring1')).toMatchObject({ ok: true });
    const max = computeStats(k.hero).stats.maxHp;
    for (const p of BODY_PARTS) expect(k.hero.body.parts[p].hp).toBeLessThanOrEqual(partMaxHp(max, p));
    const hpAfter = JSON.stringify(k.hero.body);
    expect(equip(k.state, ring.id)).toMatchObject({ ok: true });
    expect(JSON.stringify(k.hero.body)).toBe(hpAfter);
  });

  it('scroll slots follow INT from gear; a filled slot that is lost is sealed, not emptied (#476)', () => {
    const k = villageKit(1, { attributes: 12 });
    const slots0 = computeStats(k.hero).stats.scrollSlots;
    k.hero.inventory.scrolls = Array.from({ length: slots0 }, () => null);
    const crown = k.put(k.state.village.stash, k.make('bone_crown'), 0, 0);
    expect(equip(k.state, crown.id)).toMatchObject({ ok: true });
    const slots1 = computeStats(k.hero).stats.scrollSlots;
    expect(slots1).toBe(slots0 + 1);
    expect(k.hero.inventory.scrolls).toHaveLength(slots1);
    const prepared: ItemInstance[] = [];
    for (let i = 0; i < slots1; i++) {
      const s = k.put(k.state.village.stash, k.make('scroll_pyre'), i, 5);
      expect(prepareScroll(k.state, s.id, i)).toMatchObject({ ok: true });
      prepared.push(s);
    }
    expect(canPlace(k.state, crown.id, { kind: 'grid', gridId: 'stash', x: 0, y: 0 })).toMatchObject({ ok: true });
    expect(unequip(k.state, 'head')).toMatchObject({ ok: true });
    // the last scroll stays where it was, sealed
    expect(k.hero.inventory.scrolls).toEqual(prepared);
    expect(isScrollSlotSealed(slots1 - 1, computeStats(k.hero).stats.scrollSlots)).toBe(true);
    // nothing new goes into a sealed slot
    const spare = k.put(k.state.village.stash, k.make('scroll_rime_shard'), 0, 7);
    expect(prepareScroll(k.state, spare.id, slots1 - 1)).toMatchObject({ ok: false, reason: 'unavailable' });
    // unpreparing it trims the empty sealed slot
    expect(unprepareScroll(k.state, slots1 - 1)).toMatchObject({ ok: true });
    expect(k.hero.inventory.scrolls).toHaveLength(slots0);
    // the stat recovers: the slot comes back empty
    expect(equip(k.state, crown.id)).toMatchObject({ ok: true });
    expect(k.hero.inventory.scrolls).toHaveLength(slots1);
    expect(k.hero.inventory.scrolls[slots1 - 1]).toBeNull();
  });

  it('unpreparing a sealed scroll in front of another sealed one leaves a hole (#483)', () => {
    const k = villageKit(1, { attributes: 10 });
    const stat = computeStats(k.hero).stats.scrollSlots;
    const [a, b] = [k.make('scroll_pyre'), k.make('scroll_rime_shard')];
    k.hero.inventory.scrolls = [...Array.from({ length: stat }, () => null), a, b];
    expect(unprepareScroll(k.state, stat)).toMatchObject({ ok: true });
    expect(k.hero.inventory.scrolls).toEqual([...Array.from({ length: stat }, () => null), null, b]);
    expect(unprepareScroll(k.state, stat + 1)).toMatchObject({ ok: true });
    expect(k.hero.inventory.scrolls).toHaveLength(stat);
  });

  it('equip of an already equipped item still honours the access table', () => {
    const k = villageKit();
    const helm = k.wear('head', 'iron_sallet');
    expect(equip(k.state, helm.id)).toEqual({ ok: true, value: { slot: 'head' } });
    enterRoom(k.state, { type: 'combat', phase: 'combat' });
    expect(equip(k.state, helm.id)).toMatchObject({ ok: false, reason: 'in_combat' });
    enterRoom(k.state, { status: 'dead' });
    expect(equip(k.state, helm.id)).toMatchObject({ ok: false, reason: 'not_in_run' });
  });

  it('found and carried-in units share a stack during a run, which counts its found units', () => {
    const k = villageKit();
    const mine = k.put(backpack(k), k.make('bandage', 2), 0, 0);
    const run = enterRoom(k.state);
    const found = k.make('bandage', 2);
    found.foundThisRun = true;
    placeInGrid(run.room?.loot as Grid, found, 0, 0);
    expect(moveItem(k.state, found.id, { kind: 'grid', gridId: backpack(k).id, x: 0, y: 0 })).toMatchObject({ ok: true, value: { merged: true } });
    expect(mine).toMatchObject({ stack: 4, foundThisRun: true, foundUnits: 2 });
    const other = k.make('bandage', 3);
    other.foundThisRun = true;
    placeInGrid(run.room?.loot as Grid, other, 0, 0);
    expect(quickMove(k.state, other.id)).toMatchObject({ ok: true });
    expect(mine).toMatchObject({ stack: 5, foundUnits: 3 }); // topped up to the cap, the rest in a new stack
    expect(foundTotals(k.state).bandage).toBe(5);
    expect(unitTotals(k.state).bandage).toBe(7);
    expect(inventoryProblems(k.state)).toEqual([]);
  });
});

describe('sortGrid', () => {
  it('re-packs a grid by kind, larger first, merging stacks; conserves units; deterministic', () => {
    const k = villageKit();
    const stash = k.state.village.stash;
    k.put(stash, k.make('ruby', 2), 9, 11);
    k.put(stash, k.make('bandage', 3), 5, 5);
    k.put(stash, k.make('bandage', 4), 7, 7);
    k.put(stash, k.make('zweihander'), 3, 2);
    k.put(stash, k.make('iron_sallet'), 0, 9);
    k.put(stash, k.make('longsword'), 8, 0);
    const totals = unitTotals(k.state);
    const copy = JSON.parse(JSON.stringify(k.state)) as GameState;
    expect(sortGrid(k.state, 'stash')).toEqual({ ok: true, value: undefined });
    expect(inventoryProblems(k.state)).toEqual([]);
    expect(unitTotals(k.state)).toEqual(totals);
    expect(stash.items.map((p) => p.item.baseId)).toEqual(['zweihander', 'longsword', 'iron_sallet', 'bandage', 'bandage', 'ruby']);
    expect(stash.items.filter((p) => p.item.baseId === 'bandage').map((p) => p.item.stack)).toEqual([5, 2]);
    expect(stash.items[0]).toMatchObject({ x: 0, y: 0 });
    expect(sortGrid(copy, 'stash')).toMatchObject({ ok: true });
    expect(JSON.stringify(copy.village.stash)).toBe(JSON.stringify(stash));
    expect(sortGrid(k.state, 'stash', 'value')).toMatchObject({ ok: true });
    expect(stash.items[0]?.item.baseId).toBe('ruby'); // 2 × 80 gold beats the zweihander's 110
    expect(inventoryProblems(k.state)).toEqual([]);
  });

  it('packs a bag tightly enough, honours access, no-op on slots grids', () => {
    const k = villageKit();
    const bag = backpack(k); // 4×3
    k.put(bag, k.make('ruby'), 0, 0);
    k.put(bag, k.make('longsword'), 0, 2, true);
    k.put(bag, k.make('splint'), 3, 0);
    k.put(bag, k.make('tome_pyre'), 1, 0);
    expect(sortGrid(k.state, bag.id, 'name')).toMatchObject({ ok: true });
    expect(inventoryProblems(k.state)).toEqual([]);
    const pockets = snap(k.state);
    expect(sortGrid(k.state, 'pockets')).toEqual({ ok: true, value: undefined });
    expect(snap(k.state)).toBe(pockets);
    expect(sortGrid(k.state, 'item:nope')).toMatchObject({ ok: false, reason: 'not_found' });
    enterRoom(k.state, { loot: false });
    expect(sortGrid(k.state, 'stash')).toMatchObject({ ok: false, reason: 'not_in_village' });
    expect(sortGrid(k.state, bag.id)).toMatchObject({ ok: true });
    enterRoom(k.state, { type: 'combat', phase: 'combat' });
    expect(sortGrid(k.state, bag.id)).toMatchObject({ ok: false, reason: 'in_combat' });
  });
});

describe('sortGrid when the re-pack does not fit (rev-sim #181)', () => {
  it('returns no_space and leaves the whole state unchanged', () => {
    const k = villageKit();
    const bag = backpack(k); // 4×3, packed by hand in a way first-fit cannot reproduce
    k.put(bag, k.make('bearded_axe'), 1, 0, true);
    k.put(bag, k.make('longsword'), 0, 2, true);
    k.put(bag, k.make('ruby'), 0, 0);
    const before = snap(k.state);
    for (const by of ['kind', 'size', 'name', 'value'] as const) {
      expect(sortGrid(k.state, bag.id, by)).toMatchObject({ ok: false, reason: 'no_space' });
      expect(snap(k.state)).toBe(before);
    }
  });

  it('orders names by code units, independent of the system locale', () => {
    const k = villageKit();
    const stash = k.state.village.stash;
    k.put(stash, k.make('cursed_idol'), 5, 5);
    k.put(stash, k.make('chainmail'), 0, 6);
    expect(sortGrid(k.state, 'stash', 'name')).toMatchObject({ ok: true });
    expect(stash.items.map((p) => p.item.baseId)).toEqual(['chainmail', 'cursed_idol']);
  });
});
