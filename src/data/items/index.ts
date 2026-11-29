/**
 * Item registry (sim-items): every item base of GDD §7.5, relics and loot tables.
 * See docs/systems/items.md for the tables.
 */
import type { ItemBaseId, ItemKind } from '../ids';
import type { ItemBaseDef, LootTableDef, LootTableId, RelicDef, RelicId } from '../../sim/types';
import { CHEST_DEFS, FEET_DEFS, HANDS_DEFS, HEAD_DEFS, LEGS_DEFS } from './armor';
import { CONSUMABLE_DEFS, RUNE_DEFS } from './consumables';
import { BACKPACK_DEFS, BELT_DEFS, CONTAINER_DEFS, MEDALLION_DEFS, NECK_DEFS, POUCH_DEFS, RING_DEFS } from './gear';
import { LOOT_TABLE_DEFS } from './loot';
import { KEY_DEFS, PROSTHETIC_DEFS, VALUABLE_DEFS } from './misc';
import { RELIC_DEFS } from './relics';
import { SPELL_ITEM_DEFS } from './spells';
import { UNIQUE_BASE_DEFS, UNIQUE_RELIC_DEFS } from './uniques';
import { MAIN_HAND_DEFS, OFF_HAND_DEFS } from './weapons';
import { REPAIR_DEFS } from './durability';

export { BELT_FILTER } from './build';
export { BOSS_FAVOURED, DUNGEON_FAVOURED, LOOT_ROOM_TYPES, enemyLootTable, roomLootTable } from './loot';
export { SPELL_ITEM_INFO } from './spells';
// post-MVP item durability (ADR 0031)
export {
  DURABILITY_BASE,
  DURABILITY_RARITY,
  REPAIR_KIT_PCT,
  REPAIR_PRICE_FACTOR,
  WEAR,
  WORN_ARMOR_MULT,
  WORN_DAMAGE_MULT,
  WORN_FRACTION,
  WORN_SELL_FLOOR,
  durabilityClass,
} from './durability';
export type { DurabilityClass } from './durability';
export type { SpellItemInfo } from './spells';

/** Every item base, in the order of ITEM_BASES groups. */
export const ITEM_BASE_DEFS: readonly ItemBaseDef[] = [
  ...MAIN_HAND_DEFS,
  ...OFF_HAND_DEFS,
  ...HEAD_DEFS,
  ...CHEST_DEFS,
  ...HANDS_DEFS,
  ...LEGS_DEFS,
  ...FEET_DEFS,
  ...NECK_DEFS,
  ...MEDALLION_DEFS,
  ...RING_DEFS,
  ...BELT_DEFS,
  ...BACKPACK_DEFS,
  ...POUCH_DEFS,
  ...CONTAINER_DEFS,
  ...CONSUMABLE_DEFS,
  ...RUNE_DEFS,
  ...SPELL_ITEM_DEFS,
  ...KEY_DEFS,
  ...VALUABLE_DEFS,
  ...PROSTHETIC_DEFS,
  ...UNIQUE_BASE_DEFS,
  ...REPAIR_DEFS, // post-MVP item durability (ADR 0031)
];

const BASE_BY_ID = new Map<string, ItemBaseDef>(ITEM_BASE_DEFS.map((d) => [d.id, d]));

export function findItemBase(id: string): ItemBaseDef | undefined {
  return BASE_BY_ID.get(id);
}

export function getItemBase(id: ItemBaseId): ItemBaseDef {
  const def = BASE_BY_ID.get(id);
  if (!def) throw new Error(`unknown item base: ${id}`);
  return def;
}

/** Bases of a kind, in registry order. */
export function itemBasesOfKind(kind: ItemKind): readonly ItemBaseDef[] {
  return BASES_BY_KIND.get(kind) ?? [];
}

const BASES_BY_KIND = new Map<ItemKind, ItemBaseDef[]>();
for (const def of ITEM_BASE_DEFS) {
  const list = BASES_BY_KIND.get(def.kind) ?? [];
  list.push(def);
  BASES_BY_KIND.set(def.kind, list);
}

export const RELICS: readonly RelicDef[] = [...RELIC_DEFS, ...UNIQUE_RELIC_DEFS];
const RELIC_BY_ID = new Map<string, RelicDef>(RELICS.map((r) => [r.id, r]));

export function findRelic(id: RelicId): RelicDef | undefined {
  return RELIC_BY_ID.get(id);
}

export function getRelic(id: RelicId): RelicDef {
  const def = RELIC_BY_ID.get(id);
  if (!def) throw new Error(`unknown relic: ${id}`);
  return def;
}

/** Relics that use a base. */
export function relicsOfBase(baseId: ItemBaseId): readonly RelicDef[] {
  return RELICS.filter((r) => r.baseId === baseId);
}

/** Relics of a base that the random `relic` rarity roll may produce (not `exclusive`). */
export function randomRelicsOfBase(baseId: ItemBaseId): readonly RelicDef[] {
  return RELICS.filter((r) => r.baseId === baseId && !r.exclusive);
}

/** Uniques that only drop from loot entries naming them. */
export const EXCLUSIVE_RELICS: readonly RelicDef[] = RELICS.filter((r) => r.exclusive);

export const LOOT_TABLES: readonly LootTableDef[] = LOOT_TABLE_DEFS;
const LOOT_BY_ID = new Map<string, LootTableDef>(LOOT_TABLES.map((t) => [t.id, t]));

export function findLootTable(id: LootTableId): LootTableDef | undefined {
  return LOOT_BY_ID.get(id);
}

export function getLootTable(id: LootTableId): LootTableDef {
  const def = LOOT_BY_ID.get(id);
  if (!def) throw new Error(`unknown loot table: ${id}`);
  return def;
}
