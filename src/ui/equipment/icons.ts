/**
 * Item pictures for the Equipment tab: the first-person forge (`drawItemIcon` of src/render/fp/hud/items.ts,
 * @items-art), every base at its grid size (24 px per cell) with its rarity finish and a relic's bespoke art.
 * Converted to canvases once and cached; never draw on them.
 */
import type { ItemBaseId, Rarity } from '../../data/ids';
import { bufferToCanvas } from '../../render/pixel/canvas';
import { ITEM_SIZES, drawItemIcon } from '../../render/fp/hud/items';
import { itemArt } from '../inventory/icon-source';

const cache = new Map<string, HTMLCanvasElement>();

export function hasFpIcon(baseId: string): boolean {
  return Object.prototype.hasOwnProperty.call(ITEM_SIZES, baseId);
}

/** The picture of an item, unrotated. */
export function equipmentIcon(baseId: ItemBaseId, rarity: Rarity, relicId?: string): HTMLCanvasElement {
  const key = `${baseId}|${rarity}|${relicId ?? ''}`;
  let c = cache.get(key);
  if (!c) {
    try {
      c = bufferToCanvas(drawItemIcon(baseId, { rarity, ...(relicId ? { relicId } : {}) }));
    } catch {
      // a base the forge does not know (yet): the classic seam
      c = itemArt(baseId, rarity, relicId);
    }
    cache.set(key, c);
  }
  return c;
}
