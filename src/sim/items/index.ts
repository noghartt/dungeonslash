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
} from './query';
export { equipmentSynergies, equipmentBonuses, beltLantern, beltLanternBonuses, BELT_WORN_BASES, BELT_LANTERN_STATS } from './synergy';
export { formatModifier, STAT_LABELS } from './format';
