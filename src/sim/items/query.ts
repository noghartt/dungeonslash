/**
 * Pure queries on item instances: base, size, name, tags, bonuses, armour, value, tooltip.
 */
import { getAffix } from '../../data/affixes';
import { TAGS } from '../../data/ids';
import type { ItemBaseId, TagId } from '../../data/ids';
import { getItemBase, getRelic, SPELL_ITEM_INFO } from '../../data/items';
import { getSet } from '../../data/sets';
import { findTreeNode } from '../../data/tree';
import type { Bonus, ItemBaseDef, ItemInstance, ItemView, Modifier, ModSource, Size } from '../types';
import { formatModifier, formatTrigger } from './format';
import { durabilityFraction, durabilityOf, maxDurability, repairPriceFor, wearState } from './durability';
import { WORN_ARMOR_MULT, WORN_DAMAGE_MULT, WORN_SELL_FLOOR } from '../../data/items';

/** The base definition of an instance. */
export function baseOf(item: ItemInstance): ItemBaseDef {
  return getItemBase(item.baseId);
}

/** Footprint in cells, swapped when the item is rotated. */
export function itemSize(item: ItemInstance): Size {
  const s = baseOf(item).size;
  return item.rotated ? { w: s.h, h: s.w } : { w: s.w, h: s.h };
}

/** Outer area of a base in cells (nesting rule, `Grid.owner`). */
export function outerArea(baseId: ItemBaseId): number {
  const s = getItemBase(baseId).size;
  return s.w * s.h;
}

/** Container items carry an inner grid (containers, belts, backpacks, pouches). */
export function isContainer(item: ItemInstance): boolean {
  return baseOf(item).container !== undefined;
}

/** Rolled affix → modifiers, values in the order of the tier's mods. */
export function affixModifiers(affix: ItemInstance['affixes'][number]): Modifier[] {
  const def = getAffix(affix.affixId);
  const tier = def.tiers.find((t) => t.tier === affix.tier) ?? def.tiers[def.tiers.length - 1];
  if (!tier) return [];
  return tier.mods.map((mod, i) => {
    const out: Modifier = { target: mod.target, kind: mod.kind, value: affix.values[i] ?? mod.min };
    if (mod.when) out.when = mod.when;
    return out;
  });
}

/** Affix modifiers that raise the piece's own armour instead of the global stat (see src/data/affixes). */
function isLocalArmor(base: ItemBaseDef, mod: Modifier): boolean {
  return base.armor !== undefined && mod.target === 'armor' && !mod.when;
}

/**
 * Armour value of an armour piece / shield including its local affixes:
 * `(base armour + Σ local flat) × (1 + Σ local increased / 100)`, rounded. 0 for items without an `armor` block.
 * Per body part: `itemArmor(item) × base.armor.covers[part]` (sim/stats builds `armorByPart` from it).
 */
export function itemArmor(item: ItemInstance): number {
  const base = baseOf(item);
  if (!base.armor) return 0;
  let add = 0;
  let pct = 0;
  for (const affix of item.affixes) {
    for (const mod of affixModifiers(affix)) {
      if (!isLocalArmor(base, mod)) continue;
      if (mod.kind === 'flat') add += mod.value;
      else pct += mod.value;
    }
  }
  // post-MVP durability (ADR 0031): a worn piece keeps 90 % of its armour, a broken one none.
  const wear = wearState(item);
  const wearMult = wear === 'broken' ? 0 : wear === 'worn' ? WORN_ARMOR_MULT : 1;
  return Math.max(0, Math.round((base.armor.armor + add) * (1 + pct / 100) * wearMult));
}

/** Display name: base name, magic "Prefix Base of Suffix", the stored rare / cursed name, or the relic's name. */
export function itemName(item: ItemInstance): string {
  const base = baseOf(item);
  if (item.rarity === 'relic' && item.relicId) return getRelic(item.relicId).name;
  if ((item.rarity === 'rare' || item.rarity === 'cursed') && item.name) return item.name;
  if (item.rarity === 'magic' || item.rarity === 'cursed') {
    let prefix = '';
    let suffix = '';
    for (const a of item.affixes) {
      const def = getAffix(a.affixId);
      if (def.type === 'prefix' && !prefix) prefix = def.name;
      else if (def.type !== 'prefix' && !suffix) suffix = def.name;
    }
    return [prefix, base.name, suffix].filter(Boolean).join(' ');
  }
  return base.name;
}

/** Tags of the base plus tags added by affixes, the relic and socketed runes; unique, in TAGS order. */
export function itemTags(item: ItemInstance): TagId[] {
  const set = new Set<TagId>(baseOf(item).tags);
  for (const a of item.affixes) {
    const tag = getAffix(a.affixId).addsTag;
    if (tag) set.add(tag);
  }
  if (item.rarity === 'relic' && item.relicId) for (const t of getRelic(item.relicId).extraTags ?? []) set.add(t);
  for (const rune of item.sockets ?? []) if (rune) for (const t of getItemBase(rune).tags) set.add(t);
  return TAGS.filter((t) => set.has(t));
}

function mergeBonus(into: Bonus, add: Bonus | undefined): void {
  if (!add) return;
  if (add.modifiers?.length) (into.modifiers ??= []).push(...add.modifiers.map((m) => ({ ...m })));
  if (add.rules?.length) for (const r of add.rules) if (!(into.rules ??= []).includes(r)) into.rules.push(r);
  if (add.triggers?.length) (into.triggers ??= []).push(...add.triggers);
  if (add.skills?.length) for (const s of add.skills) if (!(into.skills ??= []).includes(s)) into.skills.push(s);
}

function isEmpty(bonus: Bonus): boolean {
  return !bonus.modifiers?.length && !bonus.rules?.length && !bonus.triggers?.length && !bonus.skills?.length;
}

/**
 * A relic that grants a keystone's rule flag grants the WHOLE keystone (its modifiers and triggers: the downsides
 * of `glass_cannon`, the corpse trigger of `ghoul_hunger`…), read from the keystone node of the passive tree. Source
 * `{ kind: 'item', id: 'keystone:<id>' }` so sim/stats can skip it when the same keystone is also allocated.
 */
export function relicKeystones(rules: readonly string[]): { source: ModSource; bonus: Bonus }[] {
  const out: { source: ModSource; bonus: Bonus }[] = [];
  for (const rule of rules) {
    const node = findTreeNode(rule);
    if (!node || node.kind !== 'keystone') continue;
    const bonus: Bonus = {};
    mergeBonus(bonus, node.bonus);
    if (!isEmpty(bonus)) out.push({ source: { kind: 'item', id: `keystone:${node.id}`, label: node.name }, bonus });
  }
  return out;
}

/**
 * What an equipped item grants, split by source for stat tooltips: the base implicit (`item`), each affix
 * (`affix`), each socketed rune (`rune`) and the relic (`item`, relic id). Empty parts are left out.
 * Not included: armour coverage (`itemArmor`, per body part) and rune / weapon skills (sim/combat
 * `availableSkills`). Weapon accuracy / crit implicits are conditional on the weapon's skills.
 */
export function itemBonusParts(item: ItemInstance): { source: ModSource; bonus: Bonus }[] {
  const base = baseOf(item);
  const name = itemName(item);
  const out: { source: ModSource; bonus: Bonus }[] = [];

  const implicit: Bonus = {};
  mergeBonus(implicit, base.bonus);
  if (base.weapon) {
    const when = { weaponTypes: [base.weapon.type] };
    const extra: Modifier[] = [];
    if (base.weapon.accuracy) extra.push({ target: 'accuracy', kind: 'flat', value: base.weapon.accuracy, when });
    if (base.weapon.critChance) extra.push({ target: 'critChance', kind: 'flat', value: base.weapon.critChance, when });
    mergeBonus(implicit, { modifiers: extra });
  }
  if (base.light) mergeBonus(implicit, { modifiers: [{ target: 'lightBonus', kind: 'flat', value: base.light.lightBonus }] });
  if (!isEmpty(implicit)) out.push({ source: { kind: 'item', id: base.id, label: name }, bonus: implicit });

  for (const a of item.affixes) {
    const def = getAffix(a.affixId);
    const modifiers = affixModifiers(a).filter((m) => !isLocalArmor(base, m));
    if (modifiers.length) out.push({ source: { kind: 'affix', id: def.id, label: `${def.name} (${name})` }, bonus: { modifiers } });
  }
  for (const rune of item.sockets ?? []) {
    if (!rune) continue;
    const runeBase = getItemBase(rune);
    const bonus: Bonus = {};
    mergeBonus(bonus, runeBase.rune?.bonus);
    if (!isEmpty(bonus)) out.push({ source: { kind: 'rune', id: rune, label: runeBase.name }, bonus });
  }
  if (item.rarity === 'relic' && item.relicId) {
    const relic = getRelic(item.relicId);
    const bonus: Bonus = {};
    mergeBonus(bonus, relic.bonus);
    if (!isEmpty(bonus)) out.push({ source: { kind: 'item', id: relic.id, label: relic.name }, bonus });
    out.push(...relicKeystones(relic.bonus.rules ?? []));
  }
  return out;
}

/** Everything the item grants while equipped: base bonus, weapon / light implicit, rolled affixes, runes, relic. */
export function itemBonus(item: ItemInstance): Bonus {
  const out: Bonus = {};
  for (const part of itemBonusParts(item)) mergeBonus(out, part.bonus);
  return out;
}

/** Bonuses of items that act while merely carried (`cursed_idol`), for sim/stats (`ModSourceKind` 'carried'). */
export function carriedBonuses(items: readonly ItemInstance[]): { source: ModSource; bonus: Bonus }[] {
  const out: { source: ModSource; bonus: Bonus }[] = [];
  for (const item of items) {
    const base = baseOf(item);
    if (base.carriedBonus) out.push({ source: { kind: 'carried', id: base.id, label: base.name }, bonus: base.carriedBonus });
  }
  return out;
}

/** Stress per room from carried items (`carriedStressPerRoom`, one per unit). */
export function carriedStressPerRoom(items: readonly ItemInstance[]): number {
  let total = 0;
  for (const item of items) total += (baseOf(item).carriedStressPerRoom ?? 0) * item.stack;
  return total;
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const sockets = (i: ItemInstance): ItemInstance['sockets'] => (i.sockets && i.sockets.length ? i.sockets : undefined);
const affixes = (i: ItemInstance): ItemInstance['affixes'] | undefined => (i.affixes.length ? i.affixes : undefined);

/**
 * Are two instances the same KIND of stackable thing (units could share one stack)? Same base with `maxStack` > 1
 * and the same stack-relevant properties: rarity, affixes, generated name, relic, scroll charges, rune sockets,
 * weapon coating and the Gravedigger's `charity` mark (it changes the value). NOT compared: `ilvl` (a stackable's
 * item level changes nothing; the target keeps its own), rotation, and provenance (`foundThisRun` / `foundUnits`:
 * a merged stack counts its found units, `foundUnitsOf`).
 */
export function sameStackKind(a: ItemInstance, b: ItemInstance): boolean {
  if (a.baseId !== b.baseId || baseOf(a).maxStack <= 1) return false;
  if (a.rarity !== b.rarity || !!a.charity !== !!b.charity || a.relicId !== b.relicId || a.name !== b.name || a.charges !== b.charges) return false;
  return same(affixes(a), affixes(b)) && same(sockets(a), sockets(b)) && same(a.coating, b.coating);
}

/** Same stackable kind (`sameStackKind`), different instances, and room in at least one of them. */
export function canStack(a: ItemInstance, b: ItemInstance): boolean {
  if (a.id === b.id || !sameStackKind(a, b)) return false;
  const max = baseOf(a).maxStack;
  return a.stack < max || b.stack < max;
}

/**
 * Units of this stack picked up during the current expedition: none without `foundThisRun`, else `foundUnits`
 * (a stack that merged found and carried-in units) or the whole stack, never more than `stack` (units used out of a
 * mixed stack are the carried-in ones first).
 */
export function foundUnitsOf(item: ItemInstance): number {
  if (!item.foundThisRun) return 0;
  const n = item.foundUnits ?? item.stack;
  return Math.max(0, Math.min(item.stack, Number.isFinite(n) ? Math.floor(n) : item.stack));
}

/**
 * The found part of an item for the extraction summary / stake: the item itself when all of it was found, a copy
 * with `stack` = the found units of a mixed stack, null when nothing of it was found.
 */
export function foundPortion(item: ItemInstance): ItemInstance | null {
  const n = foundUnitsOf(item);
  if (n <= 0) return null;
  if (n >= item.stack) return item;
  const copy: ItemInstance = { ...item, stack: n };
  delete copy.foundUnits;
  return copy;
}

/** Price multiplier per rarity (GDD §10: prices scale with rarity and affixes). */
export const RARITY_VALUE: Record<ItemInstance['rarity'], number> = {
  common: 1,
  magic: 1.75,
  rare: 3,
  cursed: 2,
  relic: 10,
};

/** Value added per affix tier (non-curse affixes): +12% of the base value per tier. */
export const AFFIX_TIER_VALUE = 0.12;

/**
 * Gold value of the whole stack (contents of containers not included):
 * `base.value × RARITY_VALUE × (1 + 0.12 × Σ tiers of non-curse affixes) × charge factor + socketed runes`,
 * times the stack, rounded, at least 1. Charge factor (scrolls) = 0.4 + 0.6 × charges / fresh charges.
 * Charity items (contract-8, the burial kit) are worth 1 per unit.
 */
export function itemValue(item: ItemInstance): number {
  // contract-8: the Gravedigger's charity (burial kit) is worth 1 gold a unit, whatever it is.
  if (item.charity) return Math.max(1, item.stack);
  const base = baseOf(item);
  let tiers = 0;
  for (const a of item.affixes) if (getAffix(a.affixId).type !== 'curse') tiers += a.tier;
  let unit = base.value * RARITY_VALUE[item.rarity] * (1 + AFFIX_TIER_VALUE * tiers);
  if (base.spell?.form === 'scroll' && item.charges !== undefined) {
    const full = SPELL_ITEM_INFO[base.spell.spellId].charges;
    unit *= 0.4 + (0.6 * Math.min(item.charges, full)) / Math.max(1, full);
  }
  // post-MVP durability (ADR 0031): damaged gear is worth less (a broken piece 40 %); runes keep their worth.
  if (item.wear) unit *= WORN_SELL_FLOOR + (1 - WORN_SELL_FLOOR) * durabilityFraction(item);
  for (const rune of item.sockets ?? []) if (rune) unit += getItemBase(rune).value;
  return Math.max(1, Math.round(unit * item.stack));
}

const COVER_NAMES: Record<string, string> = { head: 'head', torso: 'torso', armL: 'left arm', armR: 'right arm', legL: 'left leg', legR: 'right leg' };

function coverText(covers: Record<string, number | undefined>): string {
  const parts: string[] = [];
  const pair = (a: string, b: string, name: string): void => {
    const fa = covers[a];
    const fb = covers[b];
    if (fa !== undefined && fa === fb) {
      parts.push(fa === 1 ? name : `${name} ×${fa}`);
    } else {
      if (fa !== undefined) parts.push(fa === 1 ? (COVER_NAMES[a] ?? a) : `${COVER_NAMES[a] ?? a} ×${fa}`);
      if (fb !== undefined) parts.push(fb === 1 ? (COVER_NAMES[b] ?? b) : `${COVER_NAMES[b] ?? b} ×${fb}`);
    }
  };
  for (const p of ['head', 'torso']) {
    const f = covers[p];
    if (f !== undefined) parts.push(f === 1 ? (COVER_NAMES[p] ?? p) : `${COVER_NAMES[p] ?? p} ×${f}`);
  }
  pair('armL', 'armR', 'arms');
  pair('legL', 'legR', 'legs');
  return parts.join(', ');
}

/** Tooltip model: implicit lines first, then affixes, runes, coating, charges, requirements, set. */
export function describeItem(item: ItemInstance): ItemView {
  const base = baseOf(item);
  const lines: string[] = [];
  if (base.weapon) {
    const w = base.weapon;
    if (w.damage[1] > 0) lines.push(`${w.damage[0]}–${w.damage[1]} ${w.damageType} damage`);
    lines.push(`${w.type}, ${w.hands === 2 ? 'two-handed' : 'one-handed'}${w.ammo ? `, fires ${getItemBase(w.ammo).name}` : ''}`);
  }
  if (base.armor) lines.push(`Armour ${itemArmor(item)} (${coverText(base.armor.covers)})`);
  if (base.container) {
    const c = base.container;
    lines.push(c.mode === 'slots' ? `${c.w * c.h} slots` : `Holds ${c.w}×${c.h}`);
    if (c.stashOnly) lines.push('Vault only');
  }
  for (const part of itemBonusParts(item)) {
    if (part.source.kind === 'rune') continue;
    for (const mod of part.bonus.modifiers ?? []) lines.push(formatModifier(mod));
    for (const rule of part.bonus.rules ?? []) lines.push(`Grants ${rule.replace(/_/g, ' ')}`);
    for (const skill of part.bonus.skills ?? []) lines.push(`Grants the skill ${skill.replace(/_/g, ' ')}`);
    for (const trig of part.bonus.triggers ?? []) lines.push(formatTrigger(trig));
  }
  if (base.weapon && base.weapon.sockets > 0) {
    const sockets = item.sockets ?? [];
    for (let i = 0; i < base.weapon.sockets; i++) {
      const rune = sockets[i] ?? null;
      lines.push(rune ? `Socket: ${getItemBase(rune).name}` : 'Empty socket');
    }
  }
  if (base.rune) lines.push(`Socket into a weapon: ${base.rune.element} hits, grants ${base.rune.skill.replace(/_/g, ' ')}`);
  if (item.coating) lines.push(`Coated with ${getItemBase(item.coating.oil).name} (${item.coating.fightsLeft} fights)`);
  if (base.spell) lines.push(base.spell.form === 'scroll' ? `Charges: ${item.charges ?? 0}` : 'Unlimited casts (cooldown, essence)');
  if (base.consumable) {
    const where = { combat: 'in a fight from the belt', dungeon: 'between rooms from any bag', village: 'in the village' } as const;
    const uses = base.consumable.uses && base.consumable.uses > 1 ? ` (${base.consumable.uses} uses)` : '';
    lines.push(`Use ${base.consumable.usableIn.map((u) => where[u]).join('; ')}${uses}`);
  }
  if (base.carriedStressPerRoom) lines.push(`While carried: +${base.carriedStressPerRoom} stress per room`);
  if (base.carriedBonus) for (const mod of base.carriedBonus.modifiers ?? []) lines.push(`While carried: ${formatModifier(mod)}`);
  if (base.requirements) {
    const req = Object.entries(base.requirements).map(([k, v]) => `${k} ${v}`);
    if (req.length) lines.push(`Requires ${req.join(', ')}`);
  }
  if (base.set) lines.push(`Set: ${getSet(base.set).name}`);
  if (item.charity) lines.push('The Gravedigger’s charity: worth nothing to a merchant');
  // post-MVP durability (ADR 0031)
  const max = maxDurability(item);
  const wear = wearState(item);
  if (max > 0 && wear) {
    const current = durabilityOf(item);
    lines.push(`Durability ${current}/${max}`);
    if (wear === 'worn') lines.push(base.armor ? `Worn: ${Math.round((1 - WORN_ARMOR_MULT) * 100)}% less armour${base.weapon && base.weapon.damage[1] > 0 ? ' and damage' : ''}` : `Worn: ${Math.round((1 - WORN_DAMAGE_MULT) * 100)}% less damage`);
    if (wear === 'broken') lines.push('Broken: gives nothing until it is repaired');
  }
  const view: ItemView = { name: itemName(item), base, rarity: item.rarity, size: itemSize(item), tags: itemTags(item), lines, value: itemValue(item) };
  if (max > 0 && wear) view.durability = { current: durabilityOf(item), max, state: wear };
  const relic = item.rarity === 'relic' && item.relicId ? getRelic(item.relicId) : undefined;
  const lore = relic ? relic.lore : base.lore;
  const visual = relic ? relic.visual : base.visual;
  if (lore) view.lore = lore;
  if (visual) view.visual = visual;
  if (relic?.easterEgg || base.easterEgg) view.easterEgg = true;
  if (relic || base.unique) view.unique = true;
  return view;
}

/** post-MVP durability (ADR 0031): the smithy's price to mend an item fully (0 when nothing is missing). */
export function repairPrice(item: ItemInstance): number {
  if (!item.wear) return 0;
  const whole: ItemInstance = { ...item };
  delete whole.wear;
  return repairPriceFor(item, itemValue(whole));
}
