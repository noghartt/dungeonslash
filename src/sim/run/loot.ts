/** Loot piles of rooms (grid id `loot`). */
import { createGrid, autoPlace, stow } from '../inventory';
import { rollLoot } from '../items';
import type { GameState, GenContext, Grid, ItemInstance, LootTableId, RunEvent } from '../types';

export const LOOT_GRID_W = 8;
export const LOOT_GRID_MIN_H = 4;
export const LOOT_GRID_MAX_H = 24;

/**
 * rollLoot that tolerates an unknown table id (content drift): logs nothing, drops nothing. Callers pass the save's
 * master seed (`state.seed`) so seed-secret loot entries (docs/systems/items.md "Uniques") can apply.
 */
export function safeRollLoot(table: LootTableId, ctx: GenContext, opts: { depth: number; light: number; magicFind: number; goldFind: number; seed?: number }): ItemInstance[] {
  try {
    return rollLoot(table, ctx, opts);
  } catch (e) {
    if (e instanceof Error && /not implemented/.test(e.message)) throw e;
    return [];
  }
}

/**
 * Put items into a loot grid, growing it IN PLACE by 4 rows whenever one does not fit (a failed `autoPlace` leaves
 * grid and item untouched, so nothing is merged twice or lost). Loot piles have no height cap.
 */
export function placeInLootGrid(grid: Grid, items: readonly ItemInstance[]): void {
  for (const item of items) {
    while (!autoPlace(grid, item).ok) {
      if (grid.h >= LOOT_GRID_MAX_H * 10) throw new Error(`loot pile cannot hold ${item.baseId}`);
      grid.h += 4;
    }
  }
}

/** A fresh loot grid holding every item. */
export function makeLootGrid(items: readonly ItemInstance[]): Grid {
  const grid = createGrid('loot', LOOT_GRID_W, LOOT_GRID_MIN_H, 'cells');
  placeInLootGrid(grid, items);
  return grid;
}

/**
 * Put items into the current room's loot pile (creating or growing it). `found` (default) marks them found this
 * run; items the hero already owned (a scroll that lost its slot) keep their provenance.
 */
export function addToRoomLoot(state: GameState, items: readonly ItemInstance[], events: RunEvent[], found = true): void {
  const room = state.run?.room;
  if (!room || items.length === 0) return;
  if (found) for (const item of items) item.foundThisRun = true;
  if (!room.loot) room.loot = createGrid('loot', LOOT_GRID_W, LOOT_GRID_MIN_H, 'cells');
  const grid = room.loot;
  const before = new Map(grid.items.map((p) => [p.item.id, p.item.stack]));
  placeInLootGrid(grid, items);
  if (room.phase === 'done') room.phase = 'loot';
  // ids of the piles that received something (an item merged into an existing stack reports that stack)
  const touched = grid.items.filter((p) => before.get(p.item.id) !== p.item.stack).map((p) => p.item.id);
  events.push({ type: 'loot', items: touched });
}

/** Outside rooms (village item use): stow on the hero, dropping what does not fit. */
export function stowOrDrop(state: GameState, items: readonly ItemInstance[], events: RunEvent[]): void {
  const hero = state.hero;
  if (!hero) return;
  for (const item of items) {
    // spoils created during an expedition are found this run (pickup no longer flags anything, sim-items #637)
    if (state.run) item.foundThisRun = true;
    if (stow(hero, item).ok) events.push({ type: 'itemGained', itemId: item.id, baseId: item.baseId, count: item.stack });
    else events.push({ type: 'itemLost', baseId: item.baseId, count: item.stack, reason: 'noSpace' });
  }
}
