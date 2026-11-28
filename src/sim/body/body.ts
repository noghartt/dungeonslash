/**
 * Body parts, damage, healing, wounds, eyes and prosthetics (GDD §4.1–4.2, ADR 0006).
 * Formulas and tables: docs/systems/character.md §Body.
 */
import { nextId } from '../../core/ids';
import { clamp } from '../../core/math';
import {
  ARMS,
  BODY_PARTS,
  BODY_PART_HP_SHARE,
  EYES,
  LEGS,
  LIMBS,
  PHYSICAL_DAMAGE_TYPES,
  PROSTHETIC_SOCKETS,
  WOUNDS,
} from '../../data/ids';
import type { BodyPartId, DamageType, EyeId, EyeState, ItemBaseId, LimbId, ProstheticId, ProstheticSocket, WoundId } from '../../data/ids';
import {
  DEATHS_DOOR_RECOVERY_ROOMS,
  FIELD_CURED_WOUNDS,
  PROSTHETIC_EFFECTS,
  SEPSIS_AFTER_ROOMS,
  WOUND_DEFS,
} from '../../data/body';
import { healthyBody } from '../defaults';
import type { Body, GenContext, InstanceId, PartCondition, Result, Wound } from '../types';
import { roller, rollChance } from './roll';

// --- tuning (documented in docs/systems/character.md) -----------------------------------------------------------

/** Share of damage to a mangled / severed limb that goes on to the torso (GDD §4.1). */
export const OVERFLOW_SHARE = 0.5;
/** A hit counts as "big" for fractures, concussions and severing at this share of the part's max HP. */
export const BIG_HIT_SHARE = 0.25;
export const FRACTURE_CHANCE = { blunt: 0.35, other: 0.1 } as const;
export const EYE_CHANCE = { sharp: 0.15, other: 0.08 } as const;
export const CONCUSSION_CHANCE = 0.35;
export const SEVER_CHANCE = { bigHit: 0.2, slash: 0.1 } as const;
/** Added to every injury chance on a critical hit. */
export const CRIT_INJURY_BONUS = 0.15;
export const CRIT_SEVER_BONUS = 0.2;
/** `deathblowResist` is clamped to this before the roll. */
export const DEATHBLOW_RESIST_CAP = 95;

const isLimb = (part: BodyPartId): part is LimbId => (LIMBS as readonly string[]).includes(part);
const isEye = (socket: ProstheticSocket): socket is EyeId => (EYES as readonly string[]).includes(socket);
const isPhysical = (t: DamageType): boolean => (PHYSICAL_DAMAGE_TYPES as readonly string[]).includes(t);

/**
 * Injury chance after `injuryResist`, which is PERCENT POINTS OFF the chance (contract, StatBlock docs):
 * clamp(base − resist / 100, 0, 1). A 10% wound chance against 20 injury resist is 0; negative resist adds.
 */
export function injuryChance(base: number, injuryResist: number): number {
  return clamp(base - clamp(injuryResist, -100, 90) / 100, 0, 1);
}

// --- body parts -------------------------------------------------------------------------------------------------

/** Max HP of a part: BODY_PART_HP_SHARE of `maxHp`, rounded; the torso takes the rounding error (sums to maxHp). */
export function partMaxHp(maxHp: number, part: BodyPartId): number {
  const hp = Math.max(0, maxHp);
  if (part !== 'torso') return Math.round((hp * BODY_PART_HP_SHARE[part]) / 100);
  let rest = Math.round(hp);
  for (const p of BODY_PARTS) if (p !== 'torso') rest -= Math.round((hp * BODY_PART_HP_SHARE[p]) / 100);
  return Math.max(0, rest);
}

export function createBody(maxHp: number): Body {
  return healthyBody(maxHp);
}

export function totalHp(body: Body): number {
  let sum = 0;
  for (const p of BODY_PARTS) sum += body.parts[p].hp;
  return sum;
}

/** Σ of part maxima for a max HP (always `round(maxHp)`), for HP% bars. */
export function bodyHpPct(body: Body, maxHp: number): number {
  const max = Math.max(1, Math.round(maxHp));
  return (totalHp(body) / max) * 100;
}

export function clampBody(body: Body, maxHp: number): void {
  for (const p of BODY_PARTS) {
    const part = body.parts[p];
    const max = partMaxHp(maxHp, p);
    if (part.condition !== 'ok') part.hp = 0;
    else if (part.hp > max) part.hp = max;
    else if (part.hp < 0) part.hp = 0;
  }
  syncDeathsDoor(body);
}

/**
 * The hero's max HP changed (build change): every `ok` part with HP moves by the change of its own maximum, capped
 * at the new maximum and never below 1 (a build change cannot put the hero on Death's Door); parts at 0 (mangled,
 * severed, Death's Door) are left alone.
 */
export function adjustBodyMax(body: Body, oldMaxHp: number, newMaxHp: number): void {
  if (oldMaxHp === newMaxHp) return;
  for (const p of BODY_PARTS) {
    const part = body.parts[p];
    if (part.condition !== 'ok' || part.hp <= 0) continue;
    const max = partMaxHp(newMaxHp, p);
    const delta = max - partMaxHp(oldMaxHp, p);
    if (delta !== 0) part.hp = Math.max(1, Math.min(max, part.hp + delta));
  }
}

/** Head or torso at 0 ⇒ Death's Door (entering only; leaving goes through healing). */
function syncDeathsDoor(body: Body): boolean {
  if (!body.deathsDoor && (body.parts.head.hp <= 0 || body.parts.torso.hp <= 0)) {
    body.deathsDoor = true;
    return true;
  }
  return false;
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
  /** No wound rolls (fractures, eyes, concussion, severing): status ticks, blood costs. */
  noInjuries?: boolean;
  /** No deathblow roll on Death's Door (out-of-combat ticks cannot kill). */
  noDeathblow?: boolean;
}

export interface PartDamageResult {
  /** HP actually removed from the hit part. */
  dealt: number;
  /** HP the torso actually lost to overflow (50% of damage to a mangled limb, GDD §4.1). */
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

function hitVital(body: Body, part: 'head' | 'torso', amount: number, opts: PartDamageOptions, ctx: GenContext, res: PartDamageResult): number {
  const p = body.parts[part];
  const dealt = Math.min(p.hp, amount);
  p.hp -= dealt;
  if (body.deathsDoor) {
    if (!opts.noDeathblow) {
      const chance = clamp(opts.deathblowResist, 0, DEATHBLOW_RESIST_CAP) / 100;
      if (rollChance(ctx.rng, chance)) res.deathblowResisted = true;
      else {
        res.deathblowResisted = false;
        res.dead = true;
      }
    }
  } else if (syncDeathsDoor(body)) {
    res.enteredDeathsDoor = true;
  }
  return dealt;
}

/**
 * Apply already-mitigated damage to one part with all GDD §4.1 consequences (see docs/systems/character.md):
 *  - limb `ok`: HP down; at 0 it is mangled and 50% of the excess overflows to the torso; a big physical hit that
 *    does not mangle may fracture it;
 *  - limb mangled / severed: 50% overflows to the torso; a big physical hit on a mangled limb may sever it;
 *  - head / torso: HP down; at 0 → Death's Door; on Death's Door every hit rolls `deathblowResist` or dies;
 *    physical head hits may injure an eye or (blunt, big) concuss.
 */
export function applyDamageToPart(body: Body, part: BodyPartId, amount: number, opts: PartDamageOptions, ctx: GenContext): PartDamageResult {
  const p = body.parts[part];
  const res: PartDamageResult = { dealt: 0, overflow: 0, previous: p.condition, condition: p.condition, wounds: [], enteredDeathsDoor: false, dead: false };
  const dmg = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0;
  if (dmg === 0) return res;
  const max = Math.max(1, partMaxHp(opts.maxHp, part));
  const big = dmg >= max * BIG_HIT_SHARE;
  const physical = isPhysical(opts.damageType);
  const injuries = physical && !opts.noInjuries;
  const critBonus = opts.crit ? CRIT_INJURY_BONUS : 0;

  if (isLimb(part)) {
    let toTorso = 0;
    if (p.condition !== 'ok') {
      toTorso = dmg;
      if (p.condition === 'mangled' && injuries && !opts.cannotBeSevered) {
        const base = (big ? SEVER_CHANCE.bigHit : 0) + (opts.crit ? CRIT_SEVER_BONUS : 0) + (opts.damageType === 'slash' ? SEVER_CHANCE.slash : 0);
        const chance = big || opts.crit || (opts.severChance ?? 0) > 0 ? injuryChance(base + (opts.severChance ?? 0), opts.injuryResist) : 0;
        if (rollChance(ctx.rng, chance)) res.wounds.push(severLimb(body, part, ctx));
      }
    } else {
      res.dealt = Math.min(p.hp, dmg);
      p.hp -= res.dealt;
      if (p.hp <= 0) {
        const w = addWound(body, 'mangled', ctx, { part });
        if (w) res.wounds.push(w);
        toTorso = dmg - res.dealt;
      } else if (injuries && big) {
        const chance = injuryChance((opts.damageType === 'blunt' ? FRACTURE_CHANCE.blunt : FRACTURE_CHANCE.other) + critBonus, opts.injuryResist);
        if (rollChance(ctx.rng, chance)) {
          const w = addWound(body, 'fracture', ctx, { part });
          if (w) res.wounds.push(w);
        }
      }
    }
    if (toTorso > 0) {
      // The torso takes 50% (rounded); `overflow` reports the HP it actually lost. A Death's-Door torso still
      // rolls the deathblow for any positive overflow, even though it has no HP left to lose.
      const incoming = Math.round(toTorso * OVERFLOW_SHARE);
      if (incoming > 0) res.overflow = hitVital(body, 'torso', incoming, opts, ctx, res);
    }
  } else {
    res.dealt = hitVital(body, part as 'head' | 'torso', dmg, opts, ctx, res);
    if (part === 'head' && injuries && !res.dead) {
      const sharp = opts.damageType === 'slash' || opts.damageType === 'pierce';
      if (rollChance(ctx.rng, injuryChance((sharp ? EYE_CHANCE.sharp : EYE_CHANCE.other) + critBonus, opts.injuryResist))) {
        const w = damageEye(body, ctx);
        if (w) res.wounds.push(w);
      }
      if (opts.damageType === 'blunt' && big && rollChance(ctx.rng, injuryChance(CONCUSSION_CHANCE + critBonus, opts.injuryResist))) {
        const w = addWound(body, 'concussion', ctx, { part: 'head' });
        if (w) res.wounds.push(w);
      }
    }
  }
  res.condition = p.condition;
  return res;
}

/** Stress reached 200 (GDD §4.3): the heart gives out — torso to 0, Death's Door. Already on Death's Door: dead. */
export function heartAttack(body: Body): { dead: boolean; enteredDeathsDoor: boolean } {
  if (body.deathsDoor) return { dead: true, enteredDeathsDoor: false };
  body.parts.torso.hp = 0;
  syncDeathsDoor(body);
  return { dead: false, enteredDeathsDoor: true };
}

/**
 * Heal a part (or, without `part`, spread over damaged parts, lowest HP% first, head/torso first on ties).
 * Mangled and severed limbs do not heal. Healing head and torso above 0 leaves Death's Door and adds
 * `deathsDoorRecovery`. `amount` is final (apply `healingReceived` before calling).
 */
export function healBody(body: Body, amount: number, maxHp: number, ctx: GenContext, part?: BodyPartId): { healed: number; leftDeathsDoor: boolean } {
  let left = Number.isFinite(amount) ? Math.max(0, Math.round(amount)) : 0;
  let healed = 0;
  if (part) {
    const p = body.parts[part];
    if (p.condition === 'ok') {
      const gain = Math.min(left, Math.max(0, partMaxHp(maxHp, part) - p.hp));
      p.hp += gain;
      healed = gain;
    }
  } else {
    const maxima = BODY_PARTS.map((id) => partMaxHp(maxHp, id));
    while (left > 0) {
      let best = -1;
      let bestRatio = Infinity;
      for (let i = 0; i < BODY_PARTS.length; i++) {
        const p = body.parts[BODY_PARTS[i] as BodyPartId];
        const max = maxima[i] as number;
        if (p.condition !== 'ok' || p.hp >= max) continue;
        const ratio = p.hp / max;
        if (ratio < bestRatio) {
          bestRatio = ratio;
          best = i;
        }
      }
      if (best < 0) break;
      body.parts[BODY_PARTS[best] as BodyPartId].hp += 1;
      left -= 1;
      healed += 1;
    }
  }
  let leftDeathsDoor = false;
  if (body.deathsDoor && body.parts.head.hp > 0 && body.parts.torso.hp > 0) {
    body.deathsDoor = false;
    leftDeathsDoor = true;
    addWound(body, 'deathsDoorRecovery', ctx);
  }
  return { healed, leftDeathsDoor };
}

function newWound(type: WoundId, ctx: GenContext, where: { part?: BodyPartId; eye?: EyeId }): Wound {
  const w: Wound = { id: nextId(ctx.ids, 'w'), type, roomsUntreated: 0, treated: false };
  if (where.part) w.part = where.part;
  if (where.eye) w.eye = where.eye;
  if (type === 'deathsDoorRecovery') w.roomsLeft = DEATHS_DOOR_RECOVERY_ROOMS;
  return w;
}

function removeWhere(body: Body, pred: (w: Wound) => boolean): Wound[] {
  const removed: Wound[] = [];
  body.wounds = body.wounds.filter((w) => {
    if (pred(w)) {
      removed.push(w);
      return false;
    }
    return true;
  });
  return removed;
}

/** Cut a limb off: condition `severed`, wound `severed` (replaces `mangled` / `fracture` on it). */
export function severLimb(body: Body, limb: LimbId, ctx: GenContext): Wound {
  const existing = body.wounds.find((w) => w.type === 'severed' && w.part === limb);
  if (existing) return existing;
  removeWhere(body, (w) => w.part === limb && (w.type === 'mangled' || w.type === 'fracture'));
  const part = body.parts[limb];
  part.hp = 0;
  part.condition = 'severed';
  const w = newWound('severed', ctx, { part: limb });
  body.wounds.push(w);
  return w;
}

/** Worsen an eye (intact → injured → lost); picks a random non-lost eye when omitted. */
export function damageEye(body: Body, ctx: GenContext, eye?: EyeId): Wound | null {
  let target = eye;
  if (!target) {
    const candidates = EYES.filter((e) => body.eyes[e] !== 'lost');
    if (candidates.length === 0) return null;
    target = candidates.length === 1 ? candidates[0] : roller(ctx.rng).pick(candidates);
  }
  if (!target) return null;
  const state = body.eyes[target];
  if (state === 'lost') return null;
  return addWound(body, state === 'intact' ? 'eyeInjured' : 'eyeLost', ctx, { eye: target });
}

/** Effective state of an eye: a seeing prosthetic (eldritch_eye) makes it `intact`. */
export function eyeState(body: Body, eye: EyeId): EyeState {
  const p = body.prosthetics[eye];
  if (p && PROSTHETIC_EFFECTS[p]?.sees) return 'intact';
  return body.eyes[eye];
}

export function isBlind(body: Body): boolean {
  return eyeState(body, 'eyeL') === 'lost' && eyeState(body, 'eyeR') === 'lost';
}

type Grip = 'none' | 'oneHanded' | 'any';

function armGrip(body: Body, arm: 'armL' | 'armR'): Grip {
  const c = body.parts[arm].condition;
  if (c === 'ok') return 'any';
  if (c === 'severed') {
    const p = body.prosthetics[arm];
    const grip = p ? PROSTHETIC_EFFECTS[p]?.grip : undefined;
    if (grip) return grip;
  }
  return 'none';
}

/** mainHand = armR, offHand = armL (contract). Two-handers need both arms with a full grip. */
export function usableHands(body: Body): { mainHand: boolean; offHand: boolean; twoHanded: boolean } {
  const r = armGrip(body, 'armR');
  const l = armGrip(body, 'armL');
  return { mainHand: r !== 'none', offHand: l !== 'none', twoHanded: r === 'any' && l === 'any' };
}

/** Arms that are neither mangled nor severed without a prosthetic (spell `bothArms`). */
export function usableArms(body: Body): number {
  return ARMS.filter((a) => armGrip(body, a) !== 'none').length;
}

/** Legs that walk: `ok` (fractured is fine) or severed with a walking prosthetic. */
export function workingLegs(body: Body): number {
  return LEGS.filter((l) => {
    const c = body.parts[l].condition;
    if (c === 'ok') return true;
    const p = body.prosthetics[l];
    return c === 'severed' && !!p && !!PROSTHETIC_EFFECTS[p]?.walks;
  }).length;
}

export function canFlee(body: Body): boolean {
  return workingLegs(body) === LEGS.length;
}

// --- wounds -----------------------------------------------------------------------------------------------------

/**
 * Add a persistent wound, keeping `parts` / `eyes` in sync. Null when it cannot apply: already there, wrong
 * place (limb wounds need a limb, eye wounds an eye that is not lost), or superseded (fracture on a mangled limb,
 * infection while septic). `deathsDoorRecovery` already present: its timer is refreshed and null returned.
 * Eye wounds without `eye` pick a random eye that is not lost.
 */
export function addWound(body: Body, type: WoundId, ctx: GenContext, where: { part?: BodyPartId; eye?: EyeId } = {}): Wound | null {
  const has = (t: WoundId, pred: (w: Wound) => boolean = () => true): boolean => body.wounds.some((w) => w.type === t && pred(w));
  switch (type) {
    case 'fracture':
    case 'mangled':
    case 'severed': {
      const limb = where.part;
      if (!limb || !isLimb(limb)) return null;
      const part = body.parts[limb];
      if (type === 'severed') return part.condition === 'severed' ? null : severLimb(body, limb, ctx);
      if (part.condition !== 'ok') return null;
      if (type === 'fracture') {
        if (has('fracture', (w) => w.part === limb)) return null;
        const w = newWound('fracture', ctx, { part: limb });
        body.wounds.push(w);
        return w;
      }
      removeWhere(body, (w) => w.type === 'fracture' && w.part === limb);
      part.hp = 0;
      part.condition = 'mangled';
      const w = newWound('mangled', ctx, { part: limb });
      body.wounds.push(w);
      return w;
    }
    case 'concussion': {
      if (has('concussion')) return null;
      const w = newWound('concussion', ctx, { part: 'head' });
      body.wounds.push(w);
      return w;
    }
    case 'eyeInjured':
    case 'eyeLost': {
      let eye = where.eye;
      if (!eye) {
        const candidates = EYES.filter((e) => body.eyes[e] !== 'lost' && (type === 'eyeLost' || body.eyes[e] === 'intact'));
        if (candidates.length === 0) return null;
        eye = candidates.length === 1 ? candidates[0] : roller(ctx.rng).pick(candidates);
      }
      if (!eye) return null;
      const state = body.eyes[eye];
      if (state === 'lost' || (type === 'eyeInjured' && state === 'injured')) return null;
      removeWhere(body, (w) => w.type === 'eyeInjured' && w.eye === eye);
      body.eyes[eye] = type === 'eyeInjured' ? 'injured' : 'lost';
      const w = newWound(type, ctx, { eye });
      body.wounds.push(w);
      return w;
    }
    case 'infection': {
      if (has('infection') || has('sepsis')) return null;
      const w = newWound('infection', ctx, {});
      body.wounds.push(w);
      return w;
    }
    case 'sepsis': {
      if (has('sepsis')) return null;
      removeWhere(body, (w) => w.type === 'infection');
      const w = newWound('sepsis', ctx, {});
      body.wounds.push(w);
      return w;
    }
    case 'deathsDoorRecovery': {
      const existing = body.wounds.find((w) => w.type === 'deathsDoorRecovery');
      if (existing) {
        existing.roomsLeft = DEATHS_DOOR_RECOVERY_ROOMS;
        return null;
      }
      const w = newWound('deathsDoorRecovery', ctx, {});
      body.wounds.push(w);
      return w;
    }
    default:
      return null;
  }
}

/**
 * Field treatment with an item (GDD §4.2). `not_found` (no such wound), `unavailable` (the item does not treat
 * it), `invalid` (already treated). Effects: `treatedInto` changes the wound in place (mangled → fracture: the limb
 * works again at 1 HP); FIELD_CURED_WOUNDS (infection, concussion) are removed; anything else is marked `treated`
 * (stops festering; the Surgeon removes it).
 */
export function treatWoundWithItem(body: Body, woundId: InstanceId, item: ItemBaseId): Result<{ removed: boolean; became?: WoundId }> {
  const wound = body.wounds.find((w) => w.id === woundId);
  if (!wound) return { ok: false, reason: 'not_found' };
  const def = WOUND_DEFS[wound.type];
  if (!def.treatedBy.includes(item)) return { ok: false, reason: 'unavailable', message: `${item} does not treat ${def.name}` };
  if (def.treatedInto) {
    const into = def.treatedInto;
    if (wound.type === 'mangled' && wound.part) {
      const part = body.parts[wound.part];
      part.condition = 'ok';
      part.hp = Math.max(1, part.hp);
    }
    wound.type = into;
    wound.treated = false;
    wound.roomsUntreated = 0;
    return { ok: true, value: { removed: false, became: into } };
  }
  if (FIELD_CURED_WOUNDS.includes(wound.type)) {
    removeWhere(body, (w) => w.id === woundId);
    return { ok: true, value: { removed: true } };
  }
  if (wound.treated) return { ok: false, reason: 'invalid', message: 'already treated' };
  wound.treated = true;
  return { ok: true, value: { removed: false } };
}

/** Surgeon: remove the wound entirely. Severed limbs and lost eyes cannot be healed (`unavailable`). */
export function healWound(body: Body, woundId: InstanceId): Result {
  const wound = body.wounds.find((w) => w.id === woundId);
  if (!wound) return { ok: false, reason: 'not_found' };
  if (WOUND_DEFS[wound.type].surgeonCost === undefined) return { ok: false, reason: 'unavailable', message: 'needs a prosthetic or a transplant' };
  if (wound.type === 'mangled' && wound.part) {
    const part = body.parts[wound.part];
    part.condition = 'ok';
    part.hp = Math.max(1, part.hp);
  }
  if (wound.type === 'eyeInjured' && wound.eye) body.eyes[wound.eye] = 'intact';
  removeWhere(body, (w) => w.id === woundId);
  return { ok: true, value: undefined };
}

/**
 * Per room entered: timed wounds count down (removed at 0); untreated wounds age and, after
 * `infectsAfterRooms`, add one `infection`; an untreated infection becomes `sepsis` after SEPSIS_AFTER_ROOMS.
 */
export function tickWounds(body: Body, ctx: GenContext): { added: Wound[]; removed: Wound[] } {
  const added: Wound[] = [];
  const removed: Wound[] = [];
  for (const w of body.wounds.slice()) {
    if (w.roomsLeft !== undefined) {
      w.roomsLeft -= 1;
      if (w.roomsLeft <= 0) removed.push(...removeWhere(body, (x) => x.id === w.id));
      continue;
    }
    if (w.treated) continue;
    w.roomsUntreated += 1;
    if (w.type === 'infection') {
      if (w.roomsUntreated >= SEPSIS_AFTER_ROOMS) {
        removed.push(w);
        const sepsis = addWound(body, 'sepsis', ctx);
        if (sepsis) added.push(sepsis);
      }
      continue;
    }
    const after = WOUND_DEFS[w.type].infectsAfterRooms;
    if (after > 0 && w.roomsUntreated >= after) {
      const inf = addWound(body, 'infection', ctx);
      if (inf) added.push(inf);
    }
  }
  return { added, removed };
}

/**
 * Fit a prosthetic: `wrong_slot` (it does not go there), `invalid` (the limb is not severed / the eye not lost, or
 * the same prosthetic is already fitted). A different prosthetic already in the socket is REPLACED (upgrade:
 * glass eye → eldritch eye, peg leg → iron leg); fees are sim/village's. The stump wound is marked treated.
 */
export function fitProsthetic(body: Body, socket: ProstheticSocket, prosthetic: ProstheticId): Result {
  const effect = PROSTHETIC_EFFECTS[prosthetic];
  if (!effect || !(PROSTHETIC_SOCKETS as readonly string[]).includes(socket)) return { ok: false, reason: 'invalid' };
  if (!effect.sockets.includes(socket)) return { ok: false, reason: 'wrong_slot' };
  if (body.prosthetics[socket] === prosthetic) return { ok: false, reason: 'invalid', message: 'already fitted' };
  if (isEye(socket)) {
    if (body.eyes[socket] !== 'lost') return { ok: false, reason: 'invalid', message: 'the eye is not lost' };
    for (const w of body.wounds) if (w.type === 'eyeLost' && w.eye === socket) w.treated = true;
  } else {
    if (body.parts[socket].condition !== 'severed') return { ok: false, reason: 'invalid', message: 'the limb is not severed' };
    for (const w of body.wounds) if (w.type === 'severed' && w.part === socket) w.treated = true;
  }
  body.prosthetics[socket] = prosthetic;
  return { ok: true, value: undefined };
}

/** Take a prosthetic out (Surgeon); returns which one. `not_found` when the socket is empty. */
export function removeProsthetic(body: Body, socket: ProstheticSocket): Result<{ removed: ProstheticId }> {
  const fitted = body.prosthetics[socket];
  if (!fitted) return { ok: false, reason: 'not_found' };
  delete body.prosthetics[socket];
  return { ok: true, value: { removed: fitted } };
}

/** Problems with the `Body` invariant (empty = consistent). See docs/systems/character.md §Invariants. */
export function validateBody(body: Body): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  if (!body || typeof body !== 'object' || !body.parts || !Array.isArray(body.wounds) || !body.eyes || !body.prosthetics) {
    return ['body is missing parts, eyes, wounds or prosthetics'];
  }
  for (const p of BODY_PARTS) {
    const part = body.parts?.[p];
    if (!part) {
      errors.push(`missing part ${p}`);
      continue;
    }
    if (!Number.isInteger(part.hp) || part.hp < 0) errors.push(`${p}: hp ${part.hp} is not a non-negative integer`);
    if (part.condition !== 'ok' && part.hp !== 0) errors.push(`${p}: ${part.condition} with hp ${part.hp}`);
    if (!isLimb(p) && part.condition !== 'ok') errors.push(`${p}: condition ${part.condition} on a vital part`);
  }
  for (const w of body.wounds) {
    if (ids.has(w.id)) errors.push(`duplicate wound id ${w.id}`);
    ids.add(w.id);
    if (!(WOUNDS as readonly string[]).includes(w.type)) errors.push(`unknown wound ${w.type}`);
    if (!Number.isInteger(w.roomsUntreated) || w.roomsUntreated < 0) errors.push(`${w.id}: bad roomsUntreated`);
    const limbWound = w.type === 'fracture' || w.type === 'mangled' || w.type === 'severed';
    if (limbWound && (!w.part || !isLimb(w.part))) errors.push(`${w.id}: ${w.type} without a limb`);
    if ((w.type === 'eyeInjured' || w.type === 'eyeLost') && !w.eye) errors.push(`${w.id}: ${w.type} without an eye`);
    if (w.type === 'concussion' && w.part !== 'head') errors.push(`${w.id}: concussion not on the head`);
    if (w.type === 'deathsDoorRecovery' && w.roomsLeft === undefined) errors.push(`${w.id}: deathsDoorRecovery without roomsLeft`);
  }
  if (errors.some((e) => e.startsWith('missing part'))) return errors;
  const count = (pred: (w: Wound) => boolean): number => body.wounds.filter(pred).length;
  for (const limb of LIMBS) {
    const c = body.parts[limb]?.condition;
    const mangled = count((w) => w.type === 'mangled' && w.part === limb);
    const severed = count((w) => w.type === 'severed' && w.part === limb);
    const fracture = count((w) => w.type === 'fracture' && w.part === limb);
    if ((c === 'mangled') !== (mangled === 1) || mangled > 1) errors.push(`${limb}: condition ${c} but ${mangled} mangled wounds`);
    if ((c === 'severed') !== (severed === 1) || severed > 1) errors.push(`${limb}: condition ${c} but ${severed} severed wounds`);
    if (fracture > 1 || (fracture === 1 && c !== 'ok')) errors.push(`${limb}: ${fracture} fractures on a ${c} limb`);
  }
  for (const eye of EYES) {
    const s = body.eyes?.[eye];
    const injured = count((w) => w.type === 'eyeInjured' && w.eye === eye);
    const lost = count((w) => w.type === 'eyeLost' && w.eye === eye);
    if ((s === 'injured') !== (injured === 1) || injured > 1) errors.push(`${eye}: state ${s} but ${injured} eyeInjured wounds`);
    if ((s === 'lost') !== (lost === 1) || lost > 1) errors.push(`${eye}: state ${s} but ${lost} eyeLost wounds`);
  }
  for (const t of ['concussion', 'infection', 'sepsis', 'deathsDoorRecovery'] as const) {
    if (count((w) => w.type === t) > 1) errors.push(`more than one ${t}`);
  }
  if (count((w) => w.type === 'infection') && count((w) => w.type === 'sepsis')) errors.push('infection and sepsis together');
  const vitalZero = body.parts.head.hp <= 0 || body.parts.torso.hp <= 0;
  if (body.deathsDoor !== vitalZero) errors.push(`deathsDoor ${body.deathsDoor} but head ${body.parts.head.hp} / torso ${body.parts.torso.hp}`);
  for (const [socket, id] of Object.entries(body.prosthetics) as [ProstheticSocket, ProstheticId | undefined][]) {
    if (!id) continue;
    const effect = PROSTHETIC_EFFECTS[id];
    if (!effect) errors.push(`${socket}: unknown prosthetic ${id}`);
    else if (!effect.sockets.includes(socket)) errors.push(`${socket}: ${id} does not fit there`);
    if (isEye(socket) ? body.eyes[socket] !== 'lost' : body.parts[socket]?.condition !== 'severed') errors.push(`${socket}: prosthetic on a part that is not missing`);
  }
  return errors;
}
