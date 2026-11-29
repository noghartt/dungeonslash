/**
 * Item pictures for the Equipment tab: the first-person HUD's procedural icons (src/render/fp/hud/items.ts,
 * @items-art) where they draw the base, else the classic icon seam (src/render/icons). Both are cached canvases at
 * the item's grid size (24 px per cell); never draw on them.
 */
import type { ItemBaseId, Rarity } from '../../data/ids';
import { bufferToCanvas } from '../../render/pixel/canvas';
import { ITEM_SIZES, itemIconBuffer } from '../../render/fp/hud/items';
import type { HudItemId } from '../../render/fp/hud/items';
import { itemArt } from '../inventory/icon-source';

const fpCache = new Map<string, HTMLCanvasElement>();

export function hasFpIcon(baseId: string): baseId is HudItemId {
  return Object.prototype.hasOwnProperty.call(ITEM_SIZES, baseId);
}

/** The picture of an item, unrotated. */
export function equipmentIcon(baseId: ItemBaseId, rarity: Rarity, relicId?: string): HTMLCanvasElement {
  // a relic's unique art lives in the classic seam only
  if (hasFpIcon(baseId) && !(rarity === 'relic' && relicId)) {
    let c = fpCache.get(baseId);
    if (!c) {
      c = bufferToCanvas(itemIconBuffer(baseId));
      fpCache.set(baseId, c);
    }
    return c;
  }
  return itemArt(baseId, rarity, relicId);
}
