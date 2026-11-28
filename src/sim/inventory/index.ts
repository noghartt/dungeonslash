/**
 * sim/inventory — grid placement, rotation, stacking, nested containers, equipment rules, stash (ADR 0005).
 * Owner: sim-items (Phase 2).
 *
 * STUB: signatures are the contract; bodies arrive in Phase 2.
 * Two levels:
 *  - GRID level: pure-ish functions on one `Grid` (queries are pure, actions mutate the grid).
 *  - STATE level: functions on `GameState` that find items anywhere (hero, stash, room loot, containers) and
 *    move them between places. The drag-and-drop UI uses `canPlace` for feedback and `moveItem` to commit.
 */
import { notImplemented } from '../../core/errors';
import type { EquipSlot, ItemBaseId } from '../../data/ids';
import type {
  GameState,
  Grid,
  GridId,
  GridMode,
  Hero,
  InstanceId,
  ItemFilter,
  ItemInstance,
  ItemLocation,
  ItemTarget,
  PlacementCheck,
  Result,
} from '../types';

const todo = (fn: string): never => notImplemented(`sim/inventory.${fn}`);

// --- grid level -------------------------------------------------------------------------------------------------

export function createGrid(id: GridId, w: number, h: number, mode?: GridMode, filter?: ItemFilter): Grid {
  return todo('createGrid');
}

/** Does the filter accept the item (see `ItemFilter`)? */
export function acceptsItem(filter: ItemFilter | undefined, item: ItemInstance): boolean {
  return todo('acceptsItem');
}

/** `h` rows × `w` columns of item ids (null = free), for rendering and tests. */
export function occupancy(grid: Grid): (InstanceId | null)[][] {
  return todo('occupancy');
}

/**
 * Can `item` go at (x, y) with this rotation? Checks bounds, overlap (ignoring `item` itself when it is already in
 * this grid), filter, the container-in-container rule and `stashOnly`; reports stack merges and slot swaps.
 */
export function canPlaceInGrid(grid: Grid, item: ItemInstance, x: number, y: number, rotated?: boolean): PlacementCheck {
  return todo('canPlaceInGrid');
}

/** Put the item at (x, y) (merging into a stack when that is what the cell holds). Sets `item.rotated`. */
export function placeInGrid(grid: Grid, item: ItemInstance, x: number, y: number, rotated?: boolean): Result<{ merged: boolean; leftover: number }> {
  return todo('placeInGrid');
}

/** Take the item out; null when it is not in this grid. */
export function removeFromGrid(grid: Grid, itemId: InstanceId): ItemInstance | null {
  return todo('removeFromGrid');
}

/** First free spot scanning rows, trying both rotations; null when it does not fit. */
export function findSpace(grid: Grid, item: ItemInstance): { x: number; y: number; rotated: boolean } | null {
  return todo('findSpace');
}

/** Merge into existing stacks first, then place the rest in the first free spot. `no_space` leaves the grid as is. */
export function autoPlace(grid: Grid, item: ItemInstance): Result<{ x: number; y: number; merged: boolean }> {
  return todo('autoPlace');
}

/** Rotate an item in place (R key) when the rotated footprint fits. */
export function rotateInGrid(grid: Grid, itemId: InstanceId): Result {
  return todo('rotateInGrid');
}

// --- hero level -------------------------------------------------------------------------------------------------

/** The hero's grids: pockets always; belt / backpack / pouch are the contents of the equipped items (or null). */
export function heroGrids(hero: Hero): { pockets: Grid; belt: Grid | null; backpack: Grid | null; pouch: Grid | null } {
  return todo('heroGrids');
}

/** Every item the hero has, at any depth (equipment, prepared scrolls, grids, nested containers). */
export function carriedItems(hero: Hero): ItemInstance[] {
  return todo('carriedItems');
}

/** Units of a base the hero carries anywhere (rations, torches, keys for the HUD). */
export function countItems(hero: Hero, baseId: ItemBaseId): number {
  return todo('countItems');
}

/** Remove `count` units of a base from the hero (belt first, then pockets, backpack, containers). */
export function consumeItems(hero: Hero, baseId: ItemBaseId, count: number): Result {
  return todo('consumeItems');
}

/** Can the item go into this equipment slot (slot type, requirements, two-hand rules, usable hands)? */
export function canEquip(hero: Hero, item: ItemInstance, slot: EquipSlot): Result {
  return todo('canEquip');
}

/** Auto-stow into the hero's grids (belt for belt items first, then pockets, backpack, fitting containers). */
export function stow(hero: Hero, item: ItemInstance): Result<ItemLocation> {
  return todo('stow');
}

/** Resize prepared scroll slots to `slots`; scrolls that no longer fit are stowed, or returned when no space. */
export function syncScrollSlots(hero: Hero, slots: number): ItemInstance[] {
  return todo('syncScrollSlots');
}

/** Death (GDD §9.1): remove everything equipped and carried except the pouch and its contents. Returns the lost items. */
export function loseCarried(hero: Hero): ItemInstance[] {
  return todo('loseCarried');
}

// --- state level ------------------------------------------------------------------------------------------------

/** Find a grid by id anywhere in the state (hero, stash, room loot, any container item). */
export function findGrid(state: GameState, gridId: GridId): Grid | null {
  return todo('findGrid');
}

/** Find an item by id anywhere in the state and say where it is. */
export function findItem(state: GameState, itemId: InstanceId): { item: ItemInstance; location: ItemLocation } | null {
  return todo('findItem');
}

/** Drag-and-drop validity of moving an existing item to a target (grid cell, equipment slot, scroll slot). */
export function canPlace(state: GameState, itemId: InstanceId, target: ItemTarget): PlacementCheck {
  return todo('canPlace');
}

/**
 * Move an item (or `count` units of a stack) to a target: grid cell (with rotation), equipment slot (swaps with
 * the current occupant when that fits back) or prepared scroll slot (village / Rest room only).
 */
export function moveItem(state: GameState, itemId: InstanceId, target: ItemTarget, count?: number): Result<{ swapped?: InstanceId; merged: boolean }> {
  return todo('moveItem');
}

/** Equip from anywhere into `slot` (default: the first fitting slot). */
export function equip(state: GameState, itemId: InstanceId, slot?: EquipSlot): Result<{ slot: EquipSlot; swapped?: InstanceId }> {
  return todo('equip');
}

/** Take off the item in `slot` and stow it (or put it at `target`). */
export function unequip(state: GameState, slot: EquipSlot, target?: ItemTarget): Result {
  return todo('unequip');
}

/** Rotate an item wherever it is. */
export function rotate(state: GameState, itemId: InstanceId): Result {
  return todo('rotate');
}

/** Split `count` units off a stack into a target cell. */
export function splitStack(state: GameState, itemId: InstanceId, count: number, target: ItemTarget): Result<{ newItemId: InstanceId }> {
  return todo('splitStack');
}

/** Quick-move (shift-click): loot / stash → hero, hero → stash or loot, depending on where the item is. */
export function quickMove(state: GameState, itemId: InstanceId): Result<ItemLocation> {
  return todo('quickMove');
}

/** Destroy an item for good (drag out of the window + confirm). */
export function discard(state: GameState, itemId: InstanceId): Result {
  return todo('discard');
}

/** Prepare a scroll / tome into a scroll slot. `unavailable` outside the village and Rest rooms (GDD §6). */
export function prepareScroll(state: GameState, itemId: InstanceId, index: number): Result {
  return todo('prepareScroll');
}

export function unprepareScroll(state: GameState, index: number): Result {
  return todo('unprepareScroll');
}
