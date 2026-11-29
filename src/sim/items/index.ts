/**
 * sim/items — item creation, rarity and affixes, loot tables, tags / sets / synergies, prices (GDD §7.3–7.5).
 * Owner: sim-items. Content: src/data/items (getItemBase, getRelic, getLootTable), src/data/affixes (getAffix),
 * src/data/sets (getSet, getSynergy). Rules and tables: docs/systems/items.md.
 */
export { createItem, generateItem, affixFits, rarityWeights, rollAffixes, rollRarity, rareName } from './create';
export { rollLoot, lootEntryActive, bandOfLight, pickBaseOfKind, LIGHT_LOOT, GOLD_PER_DEPTH } from './loot';
export {
  baseOf,
  itemSize,
  itemName,
  itemTags,
  itemBonus,
  itemBonusParts,
  itemArmor,
  itemValue,
  describeItem,
  canStack,
  sameStackKind,
  foundUnitsOf,
  foundPortion,
  carriedBonuses,
  carriedStressPerRoom,
  affixModifiers,
  isContainer,
  outerArea,
  RARITY_VALUE,
  AFFIX_TIER_VALUE,
  repairPrice,
} from './query';
export { equipmentSynergies, equipmentBonuses, beltLantern, beltLanternBonuses, BELT_WORN_BASES, BELT_LANTERN_STATS } from './synergy';
export { formatModifier, STAT_LABELS } from './format';
// post-MVP item durability (ADR 0031)
export {
  maxDurability,
  hasDurability,
  durabilityOf,
  durabilityFraction,
  wearState,
  isBroken,
  isWorn,
  addWear,
  restoreDurability,
  missingDurability,
  repairPriceFor,
} from './durability';
export type { WearChange } from './durability';
