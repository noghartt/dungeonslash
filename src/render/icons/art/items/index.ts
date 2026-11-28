// Item icon registry: base id → generator. Sizes come from the item base (src/data/items), unrotated.

import type { ItemBaseId, Rarity } from '../../../../data/ids';
import { findItemBase } from '../../../../data/items';
import { PixelBuffer } from '../kit';
import { applyRarity } from '../rarity';
import { ARMOR_ART } from './armor';
import { GEAR_ART } from './gear';
import { CONSUMABLE_ART } from './consumables';
import { MISC_ART } from './misc';
import { isScrollBase, isTomeBase, scrollArt, tomeArt } from './spells';
import { WEAPON_ART, type Draw } from './weapons';

const REGISTRY: Record<string, Draw> = {
  ...WEAPON_ART,
  ...ARMOR_ART,
  ...GEAR_ART,
  ...CONSUMABLE_ART,
  ...MISC_ART,
};

export const CELL_PX = 24;

/** Pixel size of an item base's icon (1×1 for an unknown base). */
export function itemArtSize(baseId: string): { w: number; h: number } {
  const size = findItemBase(baseId)?.size;
  return { w: Math.max(1, size?.w ?? 1) * CELL_PX, h: Math.max(1, size?.h ?? 1) * CELL_PX };
}

/** Is there hand-made art for this base (else a generic fallback by kind)? */
export function hasItemArt(baseId: string): boolean {
  return baseId in REGISTRY || resolveFamily(baseId) !== undefined;
}

function resolveFamily(baseId: string): Draw | undefined {
  return REGISTRY[baseId] ?? FAMILIES.find(([test]) => test(baseId))?.[1];
}

/** Families resolved by pattern (scrolls / tomes per spell). Filled by registerFamily. */
const FAMILIES: [(id: string) => boolean, Draw][] = [
  [isScrollBase, scrollArt],
  [isTomeBase, tomeArt],
];

export function registerItemArt(entries: Record<string, Draw>): void {
  Object.assign(REGISTRY, entries);
}

export function registerFamily(test: (id: string) => boolean, draw: Draw): void {
  FAMILIES.push([test, draw]);
}

/** The finished icon art of an item base: art + rarity cue (+ relic variant). */
export function itemArt(baseId: ItemBaseId | string, rarity: Rarity = 'common', relicId?: string): PixelBuffer {
  const { w, h } = itemArtSize(baseId);
  const draw = resolveFamily(baseId);
  const art = draw ? draw(w, h, rarity === 'relic' ? relicId : undefined, baseId) : fallback(w, h);
  return applyRarity(art, rarity);
}

function fallback(w: number, h: number): PixelBuffer {
  const g = new PixelBuffer(w, h);
  g.fillRect(3, 3, w - 6, h - 6, 0xff5a5462);
  return g;
}
