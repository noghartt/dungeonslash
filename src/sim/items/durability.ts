/**
 * Item durability (post-MVP, ADR 0031). Pure reads and small mutations of one `ItemInstance`; the numbers live in
 * src/data/items/durability.ts. `ItemInstance.wear` holds the points LOST, so a missing field (every item of an
 * older save, every fresh drop) is a whole item.
 *
 *  - whole: ≥ 25 % left · worn: below 25 % (−10 % damage / armour) · broken: 0 left (no stats, armour, skills).
 */
import { DURABILITY_BASE, DURABILITY_RARITY, REPAIR_PRICE_FACTOR, WORN_FRACTION, durabilityClass, getItemBase } from '../../data/items';
import type { ItemInstance, WearState } from '../types';

/** Maximum durability of an item; 0 = it does not wear (jewellery, bags, catalysts, consumables…). */
export function maxDurability(item: ItemInstance): number {
  const cls = durabilityClass(getItemBase(item.baseId));
  if (!cls) return 0;
  return Math.round(DURABILITY_BASE[cls] * DURABILITY_RARITY[item.rarity]);
}

export const hasDurability = (item: ItemInstance): boolean => maxDurability(item) > 0;

/** Points lost, clamped to 0..max (a corrupt or foreign value never breaks more than the whole item). */
function lost(item: ItemInstance, max: number): number {
  const w = item.wear;
  if (w === undefined || !Number.isFinite(w) || w <= 0) return 0;
  return Math.min(max, Math.floor(w));
}

/** Durability points left (max for items that do not wear). */
export function durabilityOf(item: ItemInstance): number {
  const max = maxDurability(item);
  return max - lost(item, max);
}

/** Fraction 0..1 left; 1 for items that do not wear. */
export function durabilityFraction(item: ItemInstance): number {
  const max = maxDurability(item);
  return max > 0 ? (max - lost(item, max)) / max : 1;
}

function stateOf(current: number, max: number): WearState {
  if (current <= 0) return 'broken';
  return current < max * WORN_FRACTION ? 'worn' : 'whole';
}

/** whole / worn / broken; null when the item has no durability. */
export function wearState(item: ItemInstance): WearState | null {
  const max = maxDurability(item);
  if (max <= 0) return null;
  return stateOf(max - lost(item, max), max);
}

export const isBroken = (item: ItemInstance | null | undefined): boolean => !!item && wearState(item) === 'broken';
export const isWorn = (item: ItemInstance | null | undefined): boolean => !!item && wearState(item) === 'worn';

export interface WearChange {
  before: number;
  after: number;
  max: number;
  previous: WearState;
  state: WearState;
}

/** Take `points` of durability off an item (never below 0). Null when it does not wear or nothing changed. */
export function addWear(item: ItemInstance, points: number): WearChange | null {
  const max = maxDurability(item);
  if (max <= 0 || !(points > 0)) return null;
  const was = lost(item, max);
  if (was >= max) return null;
  const now = Math.min(max, was + Math.round(points));
  if (now === was) return null;
  item.wear = now;
  return { before: max - was, after: max - now, max, previous: stateOf(max - was, max), state: stateOf(max - now, max) };
}

/** Give back up to `points` of durability (all when omitted); returns the points restored. Whole items lose the field. */
export function restoreDurability(item: ItemInstance, points?: number): number {
  const max = maxDurability(item);
  if (max <= 0) return 0;
  const was = lost(item, max);
  const back = points === undefined ? was : Math.max(0, Math.min(was, Math.round(points)));
  const now = was - back;
  if (now <= 0) delete item.wear;
  else item.wear = now;
  return back;
}

/** Durability points missing (0 for whole items and items that do not wear). */
export function missingDurability(item: ItemInstance): number {
  const max = maxDurability(item);
  return max > 0 ? lost(item, max) : 0;
}

/**
 * Smithy price to mend an item fully: `⌈ value of the whole item × missing fraction × REPAIR_PRICE_FACTOR ⌉`,
 * at least 1 when anything is missing, 0 otherwise. `wholeValue` is the item's `itemValue` with no wear.
 */
export function repairPriceFor(item: ItemInstance, wholeValue: number): number {
  const max = maxDurability(item);
  const missing = missingDurability(item);
  if (max <= 0 || missing <= 0) return 0;
  return Math.max(1, Math.ceil(wholeValue * (missing / max) * REPAIR_PRICE_FACTOR));
}
