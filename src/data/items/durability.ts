/**
 * Item durability (post-MVP, ADR 0031): which bases wear, how much they take, what wear costs and what the field
 * repair kit is. Rules: docs/systems/items.md "Durability". Logic: src/sim/items/durability.ts.
 *
 * Numbers were tuned by measurement (`durability.bench.test.ts`): a careful first expedition with the kit costs
 * the main weapon and the chest roughly 15–35 % of their durability.
 */
import type { EquipSlot, Rarity } from '../ids';
import type { ItemBaseDef } from '../../sim/types';
import { base } from './build';

/** What kind of gear a base is, for its durability (`null` = it does not wear). */
export type DurabilityClass = 'weapon1h' | 'weapon2h' | 'firearm' | 'shield' | 'head' | 'chest' | 'hands' | 'legs' | 'feet';

/** Maximum durability of a common item of each class (points; one point is one blow struck or taken). */
export const DURABILITY_BASE: Record<DurabilityClass, number> = {
  weapon1h: 260,
  weapon2h: 320,
  firearm: 120,
  shield: 160,
  head: 120,
  chest: 200,
  hands: 120,
  legs: 140,
  feet: 140,
};

/** Rarity multiplier of the maximum: relics are sturdy, cursed things no sturdier than plain ones. */
export const DURABILITY_RARITY: Record<Rarity, number> = {
  common: 1,
  magic: 1.1,
  rare: 1.25,
  cursed: 1,
  relic: 1.6,
};

/** Below this fraction of its maximum an item is worn. */
export const WORN_FRACTION = 0.25;
/** A worn weapon's damage multiplier (its skills hit 10 % softer). */
export const WORN_DAMAGE_MULT = 0.9;
/** A worn armour piece's or shield's armour multiplier. */
export const WORN_ARMOR_MULT = 0.9;

/** Fixed wear per event (never rolled, so wear consumes no random numbers). */
export const WEAR = {
  /** Each use of a skill of the item (a swing, a shot, a bash, a brace). */
  use: 1,
  /** Each blow that lands on a part an armour piece covers (per covering piece). */
  hit: 1,
  /** A shield held while a raised guard soaks a blow. */
  block: 1,
  /** A sprung trap that was not dodged: every armour piece worn. */
  trap: 8,
} as const;

/** Repair price: `⌈ full value × missing fraction × REPAIR_PRICE_FACTOR ⌉` (at least 1 for anything missing). */
export const REPAIR_PRICE_FACTOR = 0.5;
/** Sell value of a damaged item: `value × (SELL_FLOOR + (1 − SELL_FLOOR) × durability fraction)`. */
export const WORN_SELL_FLOOR = 0.4;
/** What one repair kit restores: this percentage of the item's maximum. */
export const REPAIR_KIT_PCT = 40;

/** Durability class of an equipment base (null: jewellery, belts, bags, catalysts, torches, lanterns, consumables…). */
export function durabilityClass(def: ItemBaseDef): DurabilityClass | null {
  if (def.kind === 'weapon' && def.weapon) return def.weapon.hands === 2 ? 'weapon2h' : 'weapon1h';
  if (def.kind === 'offhand' && def.weapon) {
    if (def.weapon.type === 'shield') return 'shield';
    if (def.weapon.type === 'firearm') return 'firearm';
    return null;
  }
  if (def.kind === 'armor') {
    const slot: EquipSlot | undefined = def.slots?.[0];
    if (slot === 'head' || slot === 'chest' || slot === 'hands' || slot === 'legs' || slot === 'feet') return slot;
  }
  return null;
}

export const REPAIR_DEFS: ItemBaseDef[] = [
  base({
    id: 'repair_kit',
    name: 'Repair Kit',
    description: 'A whetstone, a fistful of rivets, waxed thread and a little hammer, rolled in oilcloth. Mends the most worn piece you wear, a good part of the way.',
    kind: 'consumable',
    size: { w: 1, h: 1 },
    maxStack: 3,
    consumable: { usableIn: ['dungeon', 'village'], target: 'none', effects: [{ kind: 'repairGear', pct: REPAIR_KIT_PCT }], sfx: 'item_equip' },
    tags: ['iron'],
    value: 30,
    dropWeight: 4,
  }),
];
