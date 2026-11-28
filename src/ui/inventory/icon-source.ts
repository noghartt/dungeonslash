/** Where item art comes from: the icon seam (src/render/icons, placeholder art until art-ui fills it). */
import type { ItemBaseId, Rarity } from '../../data/ids';
import { CELL, itemIcon } from '../../render/icons';

export { CELL };

/** The item's picture, (w·24)×(h·24) unrotated, cached and shared (never draw on it). */
export function itemArt(baseId: ItemBaseId, rarity: Rarity = 'common'): HTMLCanvasElement {
  return itemIcon(baseId, { rarity });
}
