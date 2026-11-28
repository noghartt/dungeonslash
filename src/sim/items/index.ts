/**
 * sim/items — item creation, rarity and affixes, loot tables, tags / sets / synergies, prices (GDD §7.3–7.5).
 * Owner: sim-items (Phase 2).
 *
 * STUB: signatures are the contract; bodies arrive in Phase 2.
 * Content: src/data/items (getItemBase, getRelic, getLootTable), src/data/affixes (getAffix),
 * src/data/sets (getSet, getSynergy).
 */
import { notImplemented } from '../../core/errors';
import type { ItemBaseId, SetId, TagId } from '../../data/ids';
import type {
  Bonus,
  Equipment,
  GenContext,
  ItemBaseDef,
  ItemGenOptions,
  ItemInstance,
  ItemView,
  LootTableId,
  ModSource,
  Size,
} from '../types';

const todo = (fn: string): never => notImplemented(`sim/items.${fn}`);

/**
 * A plain `common` instance of a base: `stack` = count (clamped to maxStack), scroll charges, empty sockets, and
 * for containers / belts / backpacks / pouches an empty inner grid with id `item:<id>` and
 * `owner: { itemId, baseId }` (see `Grid.owner`).
 */
export function createItem(baseId: ItemBaseId, ctx: GenContext, opts?: { count?: number; ilvl?: number }): ItemInstance {
  return todo('createItem');
}

/** A dropped instance: rolls rarity (unless forced), affixes by item level, name; relics become their unique. */
export function generateItem(baseId: ItemBaseId, ctx: GenContext, opts: ItemGenOptions): ItemInstance {
  return todo('generateItem');
}

/** Roll a loot table. Lower light and higher magic find improve rarity (GDD §9.1); gold find scales coins. */
export function rollLoot(
  table: LootTableId,
  ctx: GenContext,
  opts: { depth: number; light: number; magicFind: number; goldFind: number },
): ItemInstance[] {
  return todo('rollLoot');
}

/** The base definition of an instance. */
export function baseOf(item: ItemInstance): ItemBaseDef {
  return todo('baseOf');
}

/** Footprint in cells, swapped when the item is rotated. */
export function itemSize(item: ItemInstance): Size {
  return todo('itemSize');
}

/** Display name: base name, magic "Prefix Base of Suffix", the stored rare name, or the relic's name. */
export function itemName(item: ItemInstance): string {
  return todo('itemName');
}

/** Tags of the base plus tags added by affixes / relic. */
export function itemTags(item: ItemInstance): TagId[] {
  return todo('itemTags');
}

/** Everything the item grants while equipped: base bonus, weapon/armour implicit, rolled affixes, runes. */
export function itemBonus(item: ItemInstance): Bonus {
  return todo('itemBonus');
}

/** Gold value of the whole stack: base value × rarity and affix factors (GDD §10); contents not included. */
export function itemValue(item: ItemInstance): number {
  return todo('itemValue');
}

/** Tooltip model. */
export function describeItem(item: ItemInstance): ItemView {
  return todo('describeItem');
}

/** Same base, stackable, and both below max stack. */
export function canStack(a: ItemInstance, b: ItemInstance): boolean {
  return todo('canStack');
}

/** Tag counts, set piece counts and the bonuses they unlock, for sim/stats and the character sheet. */
export function equipmentSynergies(equipment: Equipment): {
  tagCounts: Record<TagId, number>;
  setCounts: Record<SetId, number>;
  active: { source: ModSource; description: string; bonus: Bonus }[];
} {
  return todo('equipmentSynergies');
}

/** All bonuses of equipped items (per item, with source) — the equipment input of `collectModifiers`. */
export function equipmentBonuses(equipment: Equipment): { source: ModSource; bonus: Bonus }[] {
  return todo('equipmentBonuses');
}
