/** Where item art comes from: the icon seam (src/render/icons, placeholder art until art-ui fills it). */
import type { ItemBaseId, Rarity } from '../../data/ids';
import { CELL, itemIcon } from '../../render/icons';

export { CELL };

/**
 * The item's picture, (w·24)×(h·24) unrotated, cached and shared (never draw on it). `relicId` picks a relic's
 * unique art where the seam supports it (art-ui's optional `relicId`; ignored by older seams).
 */
export function itemArt(baseId: ItemBaseId, rarity: Rarity = 'common', relicId?: string): HTMLCanvasElement {
  const opts = (relicId ? { rarity, relicId } : { rarity }) as Parameters<typeof itemIcon>[1];
  return itemIcon(baseId, opts);
}
