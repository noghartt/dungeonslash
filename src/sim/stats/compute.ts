/**
 * Modifier collection and stat computation (GDD §3.3, ADR 0006). Formulas: docs/systems/character.md §Stats.
 *
 * Order: attributes = ⌊layers(base attribute)⌋ → stats = layers(base + attribute contributions + level) →
 * clamps and rounding → per-part armour. A layer is `(base + Σflat) × (1 + Σincreased / 100) × Π(1 + more / 100)`.
 * Conditional modifiers (`when`) are not folded in: they are returned in `conditional` for combat / run.
 */
import { clamp, roundTo } from '../../core/math';
import { ATTRIBUTES, BODY_PARTS, EQUIP_SLOTS, LIGHT_MAX, SETS, STAT_KEYS, TAGS } from '../../data/ids';
import type { AttributeId, BodyPartId, RuleFlagId, SetId, SkillId, StatKey, TagId } from '../../data/ids';
import { getOrigin } from '../../data/origins';
import { findTreeNode } from '../../data/tree';
import { BLIND_SOURCE, bodyBonuses, usableHands } from '../body';
import { carriedItems } from '../inventory';
import { baseOf, equipmentBonuses, equipmentSynergies, isBroken, itemArmor } from '../items';
import type {
  Attributes,
  Bonus,
  ComputedStats,
  Equipment,
  Hero,
  ModSource,
  ModTarget,
  Modifier,
  SourcedModifier,
  StatBlock,
  StatContext,
  TriggeredEffect,
} from '../types';
import {
  ATTRIBUTE_SCALING,
  INTEGER_STATS,
  LEVEL_GAINS,
  LIGHT_BAND_LABELS,
  LIGHT_MODIFIERS,
  MIN_ATTRIBUTE,
  STAT_BASE,
  PERCENT_BONUS_STATS,
  STAT_CLAMPS,
  lightBandOf,
  scrollSlotsFromInt,
} from './formulas';
import { ATTRIBUTE_LABELS, STAT_LABELS } from '../../data/tree/format';

/** One stat through the layers: (base + Σflat) × (1 + Σincreased / 100) × Π(1 + more / 100). */
export function applyModifiers(base: number, modifiers: readonly Modifier[]): number {
  let flat = 0;
  let inc = 0;
  let more = 1;
  for (const m of modifiers) {
    if (m.kind === 'flat') flat += m.value;
    else if (m.kind === 'increased') inc += m.value;
    else more *= 1 + m.value / 100;
  }
  return (base + flat) * Math.max(0, 1 + inc / 100) * Math.max(0, more);
}

/** Missing attribute minimums (empty = met). */
export function unmetRequirements(attributes: Attributes, requirements: Partial<Attributes>): AttributeId[] {
  const out: AttributeId[] = [];
  for (const a of ATTRIBUTES) {
    const need = requirements[a];
    if (need !== undefined && attributes[a] < need) out.push(a);
  }
  return out;
}

export interface BonusSource {
  source: ModSource;
  bonus: Bonus;
}

function hasEquipment(eq: Equipment): boolean {
  for (const slot of EQUIP_SLOTS) if (eq[slot]) return true;
  return false;
}

/**
 * The equipment whose bonuses apply: items held by an unusable hand do not count (GDD §4.1: "items in that hand
 * unusable"; a two-hander needs both hands), nor do broken items (ADR 0031). Returns the hero's own object when
 * nothing is dropped.
 */
export function effectiveEquipment(hero: Hero): Equipment {
  const all = hero.inventory.equipment;
  // post-MVP durability (ADR 0031): a broken piece stays in its slot but gives nothing until repaired.
  let eq = all;
  for (const slot of EQUIP_SLOTS) {
    if (!isBroken(all[slot])) continue;
    if (eq === all) eq = { ...all };
    eq[slot] = null;
  }
  const main = eq.mainHand;
  const off = eq.offHand;
  if (!main && !off) return eq;
  const hands = usableHands(hero.body);
  const dropMain = !!main && (!hands.mainHand || (!hands.twoHanded && baseOf(main).weapon?.hands === 2));
  const dropOff = !!off && !hands.offHand;
  if (!dropMain && !dropOff) return eq;
  return { ...eq, mainHand: dropMain ? null : main, offHand: dropOff ? null : off };
}

function hasCarried(hero: Hero): boolean {
  return hasEquipment(hero.inventory.equipment) || hero.inventory.pockets.items.length > 0 || hero.inventory.scrolls.some((s) => s !== null);
}

/** Every bonus acting on the hero, with its source, in a stable order (see collectModifiers). */
export function collectBonuses(
  hero: Hero,
  ctx: StatContext = {},
  equipment: Equipment = effectiveEquipment(hero),
  synergies: ReturnType<typeof equipmentSynergies> | null = hasEquipment(equipment) ? equipmentSynergies(equipment) : null,
): BonusSource[] {
  const out: BonusSource[] = [];
  const origin = getOrigin(hero.origin);
  if (origin.bonus) out.push({ source: { kind: 'origin', id: origin.id, label: origin.name }, bonus: origin.bonus });
  if (hero.level > 1) {
    const modifiers: Modifier[] = [];
    for (const [stat, per] of Object.entries(LEVEL_GAINS) as [StatKey, number][]) modifiers.push({ target: stat, kind: 'flat', value: per * (hero.level - 1) });
    out.push({ source: { kind: 'level', id: String(hero.level), label: `Level ${hero.level}` }, bonus: { modifiers } });
  }
  for (const id of hero.tree.allocated) {
    const node = findTreeNode(id);
    if (node) out.push({ source: { kind: 'tree', id, label: node.name }, bonus: node.bonus });
  }
  if (hasEquipment(equipment)) {
    // Relics that grant a keystone add the keystone node's bonus as a part with source id `keystone:<id>`
    // (sim-items). It must not stack with the allocated node, nor with a second relic of the same keystone.
    const keystones = new Set<string>();
    for (const b of equipmentBonuses(equipment)) {
      if (b.source.id.startsWith('keystone:')) {
        const k = b.source.id.slice('keystone:'.length);
        if (hero.tree.allocated.includes(k) || keystones.has(k)) continue;
        keystones.add(k);
      }
      out.push(b);
    }
    for (const a of synergies?.active ?? []) out.push({ source: a.source, bonus: a.bonus });
  }
  if (hasCarried(hero)) {
    for (const item of carriedItems(hero)) {
      const carried = baseOf(item).carriedBonus;
      if (carried) out.push({ source: { kind: 'carried', id: item.id, label: baseOf(item).name }, bonus: carried });
    }
  }
  for (const b of bodyBonuses(hero)) out.push(b);
  for (const buff of ctx.buffs ?? []) out.push({ source: { kind: 'buff', id: buff.id, label: buff.name }, bonus: buff.bonus });
  if (ctx.light !== undefined) {
    // Light band from run light + lightBonus (light modifiers never target lightBonus, so one pass is enough).
    const lightMods: Modifier[] = [];
    for (const b of out) for (const m of b.bonus.modifiers ?? []) if (m.target === 'lightBonus' && !m.when) lightMods.push(m);
    const effective = clamp(ctx.light + applyModifiers(0, lightMods), 0, LIGHT_MAX);
    const band = lightBandOf(effective);
    const modifiers = LIGHT_MODIFIERS[band];
    if (modifiers.length > 0) out.push({ source: { kind: 'light', id: band, label: LIGHT_BAND_LABELS[band] }, bonus: { modifiers: [...modifiers] } });
  }
  return out;
}

/**
 * Every modifier acting on the hero with its source: origin, level, tree, equipment (bases, affixes, runes, sets,
 * synergies; not items in an unusable hand), carried items, wounds, eyes, prosthetics, traumas, affliction /
 * virtue, run buffs, light band. Base values and attribute contributions are not included (see computeStats).
 */
export function collectModifiers(hero: Hero, ctx?: StatContext): SourcedModifier[] {
  const out: SourcedModifier[] = [];
  for (const { source, bonus } of collectBonuses(hero, ctx)) for (const m of bonus.modifiers ?? []) out.push({ ...m, source });
  return out;
}

interface Layer {
  flat: number;
  inc: number;
  more: number;
}

const zeroLayer = (): Layer => ({ flat: 0, inc: 0, more: 1 });
const layerValue = (base: number, l: Layer): number => (base + l.flat) * Math.max(0, 1 + l.inc / 100) * Math.max(0, l.more);
const percentLayerValue = (base: number, l: Layer): number => (100 + base + l.flat + l.inc) * Math.max(0, l.more) - 100;

function addToLayer(l: Layer, m: Modifier): void {
  if (m.kind === 'flat') l.flat += m.value;
  else if (m.kind === 'increased') l.inc += m.value;
  else l.more *= 1 + m.value / 100;
}

/** Layers → clamp → rounding of one stat (shared by computeStats and contextualStat). */
function finishStat(k: StatKey, base: number, l: Layer | undefined): number {
  let v = !l ? base : PERCENT_BONUS_STATS.has(k) ? percentLayerValue(base, l) : layerValue(base, l);
  const c = STAT_CLAMPS[k];
  if (c) v = clamp(v, c[0], c[1]);
  if (k === 'scrollSlots') v = Math.floor(v + 1e-9);
  else if (INTEGER_STATS.has(k)) v = Math.round(v);
  else v = roundTo(v, 0.01);
  return v + 0;
}

/**
 * A stat in a context: the unconditional layers of `computed` (re-built from `breakdown`, so `more` multipliers
 * stay separate) plus the conditional modifiers that apply right now (the caller decides which `when` holds:
 * target tags, light band, own HP%…), then the usual clamps and rounding. With no extra modifiers it equals
 * `computed.stats[stat]`. Example: glass_cannon (40% more damage) + beast_slayer (20% increased damage vs beasts)
 * against a beast → (100 + 20) × 1.4 − 100 = 68.
 */
export function contextualStat(computed: ComputedStats, stat: StatKey, conditionals: readonly Modifier[] = []): number {
  const l = zeroLayer();
  let any = false;
  for (const m of computed.breakdown) {
    if (m.target !== stat) continue;
    addToLayer(l, m);
    any = true;
  }
  for (const m of conditionals) {
    if (m.target !== stat) continue;
    addToLayer(l, m);
    any = true;
  }
  return finishStat(stat, 0, any ? l : undefined);
}

const BASE_SOURCE: ModSource = { kind: 'base', id: 'base', label: 'Base' };

/** The hero's final attributes, stats, per-part armour, rules and triggers. Pure; never stored. */
export function computeStats(hero: Hero, ctx?: StatContext): ComputedStats {
  const equipment = effectiveEquipment(hero);
  const synergies = hasEquipment(equipment) ? equipmentSynergies(equipment) : null;
  const bonuses = collectBonuses(hero, ctx, equipment, synergies);

  const rules: RuleFlagId[] = [];
  const triggers: TriggeredEffect[] = [];
  const bonusSkills: SkillId[] = [];
  const conditional: SourcedModifier[] = [];
  const breakdown: SourcedModifier[] = [];
  const layers = new Map<ModTarget, Layer>();

  for (const { bonus } of bonuses) for (const r of bonus.rules ?? []) if (!rules.includes(r)) rules.push(r);
  const eldritchSight = rules.includes('eldritch_sight');

  for (const { source, bonus } of bonuses) {
    for (const t of bonus.triggers ?? []) triggers.push(t);
    for (const s of bonus.skills ?? []) if (!bonusSkills.includes(s)) bonusSkills.push(s);
    if (eldritchSight && source.kind === BLIND_SOURCE.kind && source.id === BLIND_SOURCE.id) continue;
    for (const m of bonus.modifiers ?? []) {
      const sm: SourcedModifier = { ...m, source };
      if (m.when) {
        conditional.push(sm);
        continue;
      }
      breakdown.push(sm);
      let l = layers.get(m.target);
      if (!l) layers.set(m.target, (l = zeroLayer()));
      addToLayer(l, m);
    }
  }

  // Attributes.
  const attributes = {} as Attributes;
  for (const a of ATTRIBUTES) {
    const l = layers.get(a);
    const base = hero.baseAttributes[a] ?? 10;
    attributes[a] = Math.max(MIN_ATTRIBUTE, Math.floor(l ? layerValue(base, l) + 1e-9 : base));
  }
  if (eldritchSight) attributes.PER = attributes.INT;

  // Base and attribute contributions go into the flat layer (and the breakdown).
  const derived = new Map<StatKey, number>();
  for (const k of STAT_KEYS) {
    const base = STAT_BASE[k] ?? 0;
    derived.set(k, base);
    if (base !== 0) breakdown.push({ target: k, kind: 'flat', value: base, source: BASE_SOURCE });
  }
  for (const s of ATTRIBUTE_SCALING) {
    const value = roundTo(s.per * (attributes[s.attr] - s.pivot), 0.01);
    if (value === 0) continue;
    derived.set(s.stat, (derived.get(s.stat) ?? 0) + value);
    breakdown.push({ target: s.stat, kind: 'flat', value, source: { kind: 'attribute', id: s.attr, label: ATTRIBUTE_LABELS[s.attr] } });
  }
  const slotsFromInt = scrollSlotsFromInt(attributes.INT);
  if (slotsFromInt !== 0) {
    derived.set('scrollSlots', (derived.get('scrollSlots') ?? 0) + slotsFromInt);
    breakdown.push({ target: 'scrollSlots', kind: 'flat', value: slotsFromInt, source: { kind: 'attribute', id: 'INT', label: ATTRIBUTE_LABELS.INT } });
  }

  const stats = {} as StatBlock;
  for (const k of STAT_KEYS) stats[k] = finishStat(k, derived.get(k) ?? 0, layers.get(k));

  // Per-part armour: coverage of equipped armour (itemArmor × covers), then the `armor` stat's layers on top.
  const coverage = {} as Record<BodyPartId, number>;
  for (const p of BODY_PARTS) coverage[p] = 0;
  for (const slot of EQUIP_SLOTS) {
    const item = equipment[slot];
    if (!item) continue;
    const armor = baseOf(item).armor;
    if (!armor) continue;
    // itemArmor includes the piece's LOCAL armour affixes (sim-items rule); global `armor` mods come below.
    const value = itemArmor(item);
    for (const p of BODY_PARTS) coverage[p] += value * (armor.covers[p] ?? 0);
  }
  const armorLayer = layers.get('armor') ?? zeroLayer();
  const armorByPart = {} as Record<BodyPartId, number>;
  for (const p of BODY_PARTS) armorByPart[p] = Math.max(0, Math.round(layerValue(coverage[p], armorLayer))) + 0;

  // Tags and sets.
  const tagCounts = {} as Record<TagId, number>;
  for (const t of TAGS) tagCounts[t] = 0;
  const setCounts = {} as Record<SetId, number>;
  for (const s of SETS) setCounts[s] = 0;
  if (synergies) {
    for (const t of TAGS) tagCounts[t] = synergies.tagCounts[t] ?? 0;
    for (const s of SETS) setCounts[s] = synergies.setCounts[s] ?? 0;
  }

  return { attributes, stats, armorByPart, conditional, rules, triggers, bonusSkills, tagCounts, setCounts, breakdown };
}

/** Tooltip lines for one stat: every unconditional modifier on it with its source. */
export function statBreakdown(computed: ComputedStats, target: ModTarget): SourcedModifier[] {
  return computed.breakdown.filter((m) => m.target === target);
}

export { STAT_LABELS, ATTRIBUTE_LABELS };
