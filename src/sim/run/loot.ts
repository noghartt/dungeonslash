/** Loot piles of rooms (grid id `loot`). */
import { createGrid, autoPlace, stow } from '../inventory';
import { rollLoot } from '../items';
import type { GameState, GenContext, Grid, ItemInstance, LootTableId, RunEvent } from '../types';

export const LOOT_GRID_W = 8;
export const LOOT_GRID_MIN_H = 4;
export const LOOT_GRID_MAX_H = 24;

/** rollLoot that tolerates an unknown table id (content drift): logs nothing, drops nothing. */
export function safeRollLoot(table: LootTableId, ctx: GenContext, opts: { depth: number; light: number; magicFind: number; goldFind: number }): ItemInstance[] {
  try {
    return rollLoot(table, ctx, opts);
  } catch (e) {
    if (e instanceof Error && /not implemented/.test(e.message)) throw e;
    return [];
  }
}

/** A loot grid holding every item, growing rows as needed (items that never fit are dropped). */
export function makeLootGrid(items: readonly ItemInstance[]): { grid: Grid; dropped: ItemInstance[] } {
  let h = LOOT_GRID_MIN_H;
  for (;;) {
    const grid = createGrid('loot', LOOT_GRID_W, h, 'cells');
    const dropped: ItemInstance[] = [];
    let overflow = false;
    for (const item of items) {
      item.foundThisRun = true;
      if (!autoPlace(grid, item).ok) {
        if (h < LOOT_GRID_MAX_H) {
          overflow = true;
          break;
        }
        dropped.push(item);
      }
    }
    if (!overflow) return { grid, dropped };
    h += 4;
  }
}

/** Put items into the current room's loot pile (creating or growing it). */
export function addToRoomLoot(state: GameState, items: readonly ItemInstance[], events: RunEvent[]): void {
  const room = state.run?.room;
  if (!room || items.length === 0) return;
  const existing = room.loot ? room.loot.items.map((p) => p.item) : [];
  const { grid } = makeLootGrid([...existing, ...items]);
  room.loot = grid;
  if (room.phase === 'done') room.phase = 'loot';
  events.push({ type: 'loot', items: items.map((i) => i.id) });
}

/** Outside rooms (village item use): stow on the hero, dropping what does not fit. */
export function stowOrDrop(state: GameState, items: readonly ItemInstance[], events: RunEvent[]): void {
  const hero = state.hero;
  if (!hero) return;
  for (const item of items) {
    if (stow(hero, item).ok) events.push({ type: 'itemGained', itemId: item.id, baseId: item.baseId, count: item.stack });
    else events.push({ type: 'itemLost', baseId: item.baseId, count: item.stack, reason: 'noSpace' });
  }
}
