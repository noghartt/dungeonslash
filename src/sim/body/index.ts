/**
 * sim/body — body parts, wounds, eyes, prosthetics, stress, afflictions, virtues, traumas (GDD §4, ADR 0006).
 * Owner: sim-character (Phase 2).
 *
 * STUB: signatures are the contract; bodies arrive in Phase 2.
 * Content: src/data/body (getWoundDef, getTraumaDef, getAfflictionDef, getVirtueDef).
 * All mutation of `Body` and `Mind` goes through this module (it keeps the invariant documented on `Body`).
 */
import { notImplemented } from '../../core/errors';
import type {
  AfflictionId,
  BodyPartId,
  DamageType,
  EyeId,
  EyeState,
  ItemBaseId,
  LimbId,
  ProstheticId,
  ProstheticSocket,
  StatusId,
  TraumaId,
  VirtueId,
  WoundId,
} from '../../data/ids';
import type {
  Body,
  GenContext,
  Hero,
  InstanceId,
  Mind,
  PartCondition,
  Result,
  RngState,
  SourcedModifier,
  StressReason,
  Wound,
} from '../types';

const todo = (fn: string): never => notImplemented(`sim/body.${fn}`);

// --- body parts -------------------------------------------------------------------------------------------------

/** Max HP of a part: BODY_PART_HP_SHARE of `maxHp`, rounded so the parts sum to `maxHp`. */
export function partMaxHp(maxHp: number, part: BodyPartId): number {
  return todo('partMaxHp');
}

/** A healthy body with every part at its maximum. */
export function createBody(maxHp: number): Body {
  return todo('createBody');
}

/** Σ part HP. */
export function totalHp(body: Body): number {
  return todo('totalHp');
}

/** Clamp part HP to the (possibly changed) maximum, e.g. after unequipping +HP gear. */
export function clampBody(body: Body, maxHp: number): void {
  todo('clampBody');
}

export interface PartDamageOptions {
  maxHp: number;
  damageType: DamageType;
  /** `injuryResist` in percent points. */
  injuryResist: number;
  /** `deathblowResist` in percent points. */
  deathblowResist: number;
  /** Extra sever chance (0..1) from the skill. */
  severChance?: number;
  /** `iron_flesh` and similar. */
  cannotBeSevered?: boolean;
  crit?: boolean;
}

export interface PartDamageResult {
  /** HP actually removed from the hit part. */
  dealt: number;
  /** HP that overflowed to the torso (50% of damage to a mangled limb, GDD §4.1). */
  overflow: number;
  previous: PartCondition;
  condition: PartCondition;
  /** Wounds added by this hit (mangled, severed, fracture, eye…). */
  wounds: Wound[];
  enteredDeathsDoor: boolean;
  /** A hit on head/torso while on Death's Door: true when the deathblow was resisted. */
  deathblowResisted?: boolean;
  dead: boolean;
}

/**
 * Apply already-mitigated damage to one part with all GDD §4.1 consequences: mangling at 0, overflow, severing a
 * mangled limb on a big hit, eye damage on head hits, Death's Door and the deathblow roll.
 */
export function applyDamageToPart(body: Body, part: BodyPartId, amount: number, opts: PartDamageOptions, ctx: GenContext): PartDamageResult {
  return todo('applyDamageToPart');
}

/**
 * Heal a part (or, without `part`, spread over damaged parts, worst first). Mangled limbs do not heal above 0
 * until treated. Healing head/torso above 0 leaves Death's Door and adds `deathsDoorRecovery`.
 */
export function healBody(body: Body, amount: number, maxHp: number, ctx: GenContext, part?: BodyPartId): { healed: number; leftDeathsDoor: boolean } {
  return todo('healBody');
}

/** Cut a limb off: condition `severed`, wound `severed` (replaces `mangled` / `fracture` on it). */
export function severLimb(body: Body, limb: LimbId, ctx: GenContext): Wound {
  return todo('severLimb');
}

/** Worsen an eye (intact → injured → lost); picks one when `eye` is omitted. Returns the wound added. */
export function damageEye(body: Body, ctx: GenContext, eye?: EyeId): Wound | null {
  return todo('damageEye');
}

/** Both eyes lost and no working eye prosthetic (GDD §4.1 "Blind"). */
export function isBlind(body: Body): boolean {
  return todo('isBlind');
}

/** Effective state of an eye, counting prosthetics. */
export function eyeState(body: Body, eye: EyeId): EyeState {
  return todo('eyeState');
}

/** Whether each hand can hold and use items (arm not mangled; severed needs a prosthetic). mainHand = armR. */
export function usableHands(body: Body): { mainHand: boolean; offHand: boolean; twoHanded: boolean } {
  return todo('usableHands');
}

/** False with a mangled / missing leg (GDD §4.1). */
export function canFlee(body: Body): boolean {
  return todo('canFlee');
}

// --- wounds -----------------------------------------------------------------------------------------------------

/** Add a persistent wound, keeping `parts` / `eyes` in sync. Returns null when it cannot apply (already there). */
export function addWound(body: Body, type: WoundId, ctx: GenContext, where?: { part?: BodyPartId; eye?: EyeId }): Wound | null {
  return todo('addWound');
}

/** Field treatment with an item (GDD §4.2). `unavailable` when the item does not treat that wound. */
export function treatWoundWithItem(body: Body, woundId: InstanceId, item: ItemBaseId): Result<{ removed: boolean; became?: WoundId }> {
  return todo('treatWoundWithItem');
}

/** Surgeon: remove the wound entirely (and restore the limb to 1 HP when it was mangled). */
export function healWound(body: Body, woundId: InstanceId): Result {
  return todo('healWound');
}

/** Per room entered: age wounds, add `infection` to untreated ones, escalate to `sepsis`, expire timed ones. */
export function tickWounds(body: Body, ctx: GenContext): { added: Wound[]; removed: Wound[] } {
  return todo('tickWounds');
}

/** Fit a prosthetic into a socket whose limb is severed / eye is lost. */
export function fitProsthetic(body: Body, socket: ProstheticSocket, prosthetic: ProstheticId): Result {
  return todo('fitProsthetic');
}

/** Problems with the `Body` invariant (empty = consistent). For tests and the debug hook. */
export function validateBody(body: Body): string[] {
  return todo('validateBody');
}

// --- mind (GDD §4.3) ------------------------------------------------------------------------------------------

export interface StressResult {
  /** Change actually applied (after resist and clamping). */
  delta: number;
  stress: number;
  /** Set when this change triggered the resolve test at 100. */
  resolve?: { virtueChance: number; affliction?: AfflictionId; virtue?: VirtueId };
  /** Stress hit 200. */
  heartAttack: boolean;
}

/**
 * Add (positive) or relieve (negative) stress. Positive amounts are reduced by `stressResist`. Rolls the resolve
 * test when 100 is first reached (virtue chance 25% + WIL bonus) and reports a heart attack at 200.
 */
export function addStress(mind: Mind, amount: number, opts: { stressResist: number; virtueChance: number; reason: StressReason }, rng: RngState): StressResult {
  return todo('addStress');
}

/** Virtue chance in percent for a WIL value: 25 + WIL bonus. */
export function virtueChance(wil: number): number {
  return todo('virtueChance');
}

/** Remove the active affliction (Chapel). */
export function cureAffliction(mind: Mind): Result {
  return todo('cureAffliction');
}

/** Add a trauma (`randomNegative` after death, etc.). Null when the hero already has every candidate. */
export function addTrauma(mind: Mind, trauma: TraumaId | 'randomNegative' | 'randomPositive', rng: RngState): TraumaId | null {
  return todo('addTrauma');
}

export function removeTrauma(mind: Mind, trauma: TraumaId): Result {
  return todo('removeTrauma');
}

// --- for sim/stats ----------------------------------------------------------------------------------------------

/** Modifiers from wounds, eye states, prosthetics, traumas, affliction / virtue and persistent statuses. */
export function bodyModifiers(hero: Hero): SourcedModifier[] {
  return todo('bodyModifiers');
}

/** Persistent statuses to tick when a room is entered (bleed, blight): damage done and statuses that ended. */
export function tickPersistentStatuses(hero: Hero, maxHp: number, ctx: GenContext): { damage: number; expired: StatusId[] } {
  return todo('tickPersistentStatuses');
}
