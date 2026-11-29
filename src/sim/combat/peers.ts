/**
 * The ONE place where the combat engine calls into other sim areas (sim/stats, sim/body, sim/items,
 * sim/inventory) and their registries. Everything the engine needs from them is wrapped here so the rest of
 * sim/combat reads like rules, and so a change of a peer's API is a change of this file.
 */
import { HIT_LOCATION_WEIGHT } from '../../data/ids';
import type { AfflictionId, BodyPartId, DamageType, ItemBaseId, RuneId, VirtueId, WoundId } from '../../data/ids';
import { PROSTHETIC_EFFECTS, getAfflictionDef, getVirtueDef } from '../../data/body';
import { findItemBase } from '../../data/items';
import {
  BLIND_SOURCE,
  addStress,
  addWound,
  applyDamageToPart,
  stressAfterResist,
  workingLegs,
  clampBody,
  healBody,
  heartAttack,
  heroVirtueChance,
  injuryChance,
  isBlind,
  partMaxHp,
  totalHp,
  treatWoundWithItem,
  usableHands,
} from '../body';
import type { PartDamageResult, StressResult } from '../body';
import { heroGrids, removeFromGrid } from '../inventory';
import { addWear, baseOf, isBroken, isWorn, itemBonusParts, itemName, rollLoot } from '../items';
import type { WearChange } from '../items';
import { computeStats } from '../stats';
import type {
  AfflictionDef,
  ComputedStats,
  GenContext,
  Hero,
  ItemBaseDef,
  ItemInstance,
  LootTableId,
  Modifier,
  Placement,
  RngState,
  StressReason,
  TimedBonus,
  VirtueDef,
  Wound,
} from '../types';

export type { PartDamageResult, StressResult };

// --- stats ------------------------------------------------------------------------------------------------------

export function heroStats(hero: Hero, light: number, buffs: TimedBonus[] | undefined): ComputedStats {
  return buffs && buffs.length > 0 ? computeStats(hero, { light, buffs }) : computeStats(hero, { light });
}

/** The unconditional modifiers of the permanent Blind penalty inside a hero's computed stats (empty when not blind). */
export function blindPenalty(cs: ComputedStats): Modifier[] {
  const out: Modifier[] = [];
  for (const m of cs.breakdown) {
    if (m.source.kind === BLIND_SOURCE.kind && m.source.id === BLIND_SOURCE.id) out.push({ target: m.target, kind: m.kind, value: m.value });
  }
  return out;
}

// --- body -------------------------------------------------------------------------------------------------------

export const heroPartMaxHp = (maxHp: number, part: BodyPartId): number => partMaxHp(maxHp, part);
export const heroTotalHp = (hero: Hero): number => totalHp(hero.body);
export const heroIsBlind = (hero: Hero): boolean => isBlind(hero.body);
export const heroHands = (hero: Hero): { mainHand: boolean; offHand: boolean; twoHanded: boolean } => usableHands(hero.body);
/** R5: flight needs one leg that walks (sim/body's own `canFlee` asks for both; the fight is more forgiving). */
export const heroCanRun = (hero: Hero): boolean => workingLegs(hero.body) >= 1;
/** Legs that walk: 2, 1 or 0 (a walking prosthetic counts). */
export const heroLegs = (hero: Hero): number => workingLegs(hero.body);
export const heroHitWeight = (part: BodyPartId): number => HIT_LOCATION_WEIGHT[part];

/**
 * What one arm can hold (sim/body's rule, per arm): `any` (whole, or a fully gripping prosthetic), `oneHanded` (a
 * hook: a one-hander, never a two-hander), `none` (mangled, or severed without a gripping prosthetic).
 */
export function heroArmGrip(hero: Hero, arm: 'armL' | 'armR'): 'any' | 'oneHanded' | 'none' {
  const c = hero.body.parts[arm].condition;
  if (c === 'ok') return 'any';
  const p = c === 'severed' ? hero.body.prosthetics[arm] : undefined;
  return (p && PROSTHETIC_EFFECTS[p]?.grip) || 'none';
}

/** Does this leg walk: `ok` (fractured is fine) or severed with a walking prosthetic (sim/body's `workingLegs`). */
export function heroLegWalks(hero: Hero, leg: 'legL' | 'legR'): boolean {
  const c = hero.body.parts[leg].condition;
  if (c === 'ok') return true;
  const p = c === 'severed' ? hero.body.prosthetics[leg] : undefined;
  return !!p && !!PROSTHETIC_EFFECTS[p]?.walks;
}

export interface HeroDamageOptions {
  maxHp: number;
  damageType: DamageType;
  injuryResist: number;
  deathblowResist: number;
  severChance?: number;
  cannotBeSevered?: boolean;
  crit?: boolean;
  /** Status ticks and blood costs: no wound rolls. */
  noInjuries?: boolean;
  /** Blood costs never kill. */
  noDeathblow?: boolean;
}

export function damageHeroPart(hero: Hero, part: BodyPartId, amount: number, opts: HeroDamageOptions, ctx: GenContext): PartDamageResult {
  return applyDamageToPart(hero.body, part, amount, opts, ctx);
}

export function healHero(hero: Hero, amount: number, maxHp: number, ctx: GenContext, part?: BodyPartId): { healed: number; leftDeathsDoor: boolean } {
  return healBody(hero.body, amount, maxHp, ctx, part);
}

export function clampHeroBody(hero: Hero, maxHp: number): void {
  clampBody(hero.body, maxHp);
}

/** Stress reached 200: Death's Door, or death when already there (sim/body owns the rule). */
export function heroHeartAttack(hero: Hero): { dead: boolean; enteredDeathsDoor: boolean } {
  return heartAttack(hero.body);
}

export function woundHero(hero: Hero, type: WoundId, ctx: GenContext, where?: { part?: BodyPartId; eye?: 'eyeL' | 'eyeR' }): Wound | null {
  return addWound(hero.body, type, ctx, where);
}

/** Chance of a wound after `injuryResist` (percent points off, sim/body's rule). */
export const woundChance = (base: number, injuryResist: number): number => injuryChance(base, injuryResist);

/** Field-treat the first untreated wound of a type with an item. Null when there is none or the item does not treat it. */
export function treatHeroWound(hero: Hero, type: WoundId, item: ItemBaseId): { wound: Wound; removed: boolean; became?: WoundId } | null {
  for (const wound of hero.body.wounds) {
    if (wound.type !== type || wound.treated) continue;
    const before: Wound = { ...wound };
    const r = treatWoundWithItem(hero.body, wound.id, item);
    if (r.ok) return r.value.became !== undefined ? { wound: before, removed: r.value.removed, became: r.value.became } : { wound: before, removed: r.value.removed };
  }
  return null;
}

/** Stress a gain of `amount` becomes after the hero's `stressResist` (sim/body's own rounding and clamp). */
export const stressAfterHeroResist = (amount: number, stressResist: number): number => stressAfterResist(Math.round(amount), stressResist);

export function stressHero(hero: Hero, amount: number, stats: Pick<ComputedStats, 'attributes' | 'rules'>, stressResist: number, reason: StressReason, rng: RngState): StressResult {
  return addStress(hero.mind, amount, { stressResist, virtueChance: heroVirtueChance(stats), reason }, rng);
}

export const afflictionDef = (id: AfflictionId): AfflictionDef => getAfflictionDef(id);
export const virtueDef = (id: VirtueId): VirtueDef => getVirtueDef(id);

// --- items and inventory ----------------------------------------------------------------------------------------

export const itemBase = (item: ItemInstance): ItemBaseDef => baseOf(item);
/** A base's display name by id (the id itself for an unknown one). */
export const itemBaseName = (baseId: string): string => findItemBase(baseId)?.name ?? baseId;

/** Element a socketed rune adds to its weapon's hits. */
export const runeElement = (rune: RuneId): DamageType | undefined => findItemBase(rune)?.rune?.element;

/** Belt quick slots in slot order (empty when no belt is worn). */
export function beltPlacements(hero: Hero): Placement[] {
  if (!hero.inventory.equipment.belt) return [];
  const belt = heroGrids(hero).belt;
  return belt ? belt.items : [];
}

/** Spend one unit of a belt item; removes the stack at 0. Returns the units left in that stack. */
export function spendBeltItem(hero: Hero, item: ItemInstance): number {
  item.stack -= 1;
  if (item.stack > 0) return item.stack;
  const belt = heroGrids(hero).belt;
  if (belt) removeFromGrid(belt, item.id);
  return 0;
}

export function lootOf(table: LootTableId, ctx: GenContext, opts: { depth: number; light: number; magicFind: number; goldFind: number }): ItemInstance[] {
  return rollLoot(table, ctx, opts);
}

// --- post-MVP item durability (ADR 0031) -------------------------------------------------------------------------

export type { WearChange };
/** Take fixed wear off one item (sim/items' rule); null when it does not wear or nothing changed. */
export const wearItem = (item: ItemInstance, points: number): WearChange | null => addWear(item, points);
/** A broken item gives nothing: no stats, armour or skills (it stays in its slot). */
export const itemBroken = (item: ItemInstance | null | undefined): boolean => isBroken(item);
/** A worn item (below 25 %): its skills hit softer (`WORN_DAMAGE_MULT`). */
export const itemWorn = (item: ItemInstance | null | undefined): boolean => isWorn(item);
/** "longsword" for plain things, the given name for magic, rare and unique ones. */
export const itemLogName = (item: ItemInstance): string => (item.rarity === 'common' ? baseOf(item).name.toLowerCase() : itemName(item));
/** Does this item's own bonus (implicit, affixes, relic) grant the skill? */
export const itemGrantsSkill = (item: ItemInstance, skillId: string): boolean => itemBonusParts(item).some((p) => (p.bonus.skills ?? []).includes(skillId as never));
