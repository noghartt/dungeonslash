/**
 * What the body and mind feed into sim/stats, and the per-room tick of persistent statuses.
 */
import { LIMBS } from '../../data/ids';
import type { BodyPartId, ProstheticSocket, StatusId } from '../../data/ids';
import {
  AFFLICTION_DEFS,
  BLIND_MODIFIERS,
  LIMB_WOUND_EFFECTS,
  PROSTHETIC_EFFECTS,
  TRAUMA_DEFS,
  VIRTUE_DEFS,
  WOUND_DEFS,
} from '../../data/body';
import type { Bonus, GenContext, Hero, ModSource, SourcedModifier } from '../types';
import { applyDamageToPart, isBlind } from './body';

export const PART_LABELS: Record<ProstheticSocket | BodyPartId, string> = {
  head: 'head',
  torso: 'torso',
  armL: 'left arm',
  armR: 'right arm',
  legL: 'left leg',
  legR: 'right leg',
  eyeL: 'left eye',
  eyeR: 'right eye',
};

/** Source id of the Blind penalty (`eldritch_sight` drops modifiers with this source). */
export const BLIND_SOURCE: ModSource = { kind: 'eye', id: 'blind', label: 'Blind' };

const isLimb = (p: string): boolean => (LIMBS as readonly string[]).includes(p);

/**
 * Every bonus the body and mind give, with its source: wounds (plus limb effects by part), prosthetics, Blind,
 * traumas, affliction, virtue. Allocation-light: no lookups beyond the def tables.
 */
export function bodyBonuses(hero: Hero): { source: ModSource; bonus: Bonus }[] {
  const out: { source: ModSource; bonus: Bonus }[] = [];
  const body = hero.body;
  for (const w of body.wounds) {
    const def = WOUND_DEFS[w.type];
    if (!def) continue;
    const where = w.part ?? w.eye;
    const label = where ? `${def.name} (${PART_LABELS[where]})` : def.name;
    // A seeing prosthetic replaces the lost eye's penalty.
    if (w.type === 'eyeLost' && w.eye) {
      const p = body.prosthetics[w.eye];
      if (p && PROSTHETIC_EFFECTS[p]?.sees) continue;
    }
    let modifiers = def.bonus.modifiers ?? [];
    if ((w.type === 'fracture' || w.type === 'mangled' || w.type === 'severed') && w.part && isLimb(w.part)) {
      const fitted = w.type === 'severed' ? body.prosthetics[w.part as ProstheticSocket] : undefined;
      const fn = fitted ? Math.min(1, Math.max(0, PROSTHETIC_EFFECTS[fitted]?.function ?? 0)) : 0;
      if (fn < 1) {
        const role = w.part === 'armL' || w.part === 'armR' ? 'arm' : 'leg';
        const penalty = LIMB_WOUND_EFFECTS[w.type][role];
        // A prosthetic gives back `function` of the lost limb: the penalty is scaled by (1 − function).
        modifiers = [...modifiers, ...(fn > 0 ? penalty.map((m) => ({ ...m, value: Math.round(m.value * (1 - fn) * 100) / 100 })) : penalty)];
      }
    }
    if (modifiers.length > 0 || def.bonus.rules || def.bonus.triggers) {
      out.push({ source: { kind: 'wound', id: w.id, label }, bonus: modifiers === def.bonus.modifiers ? def.bonus : { ...def.bonus, modifiers } });
    }
  }
  for (const [socket, id] of Object.entries(body.prosthetics) as [ProstheticSocket, keyof typeof PROSTHETIC_EFFECTS | undefined][]) {
    if (!id) continue;
    const effect = PROSTHETIC_EFFECTS[id];
    if (!effect) continue;
    out.push({ source: { kind: 'prosthetic', id, label: `${effect.name} (${PART_LABELS[socket]})` }, bonus: { modifiers: effect.modifiers } });
  }
  if (isBlind(body)) out.push({ source: BLIND_SOURCE, bonus: { modifiers: [...BLIND_MODIFIERS] } });
  for (const t of hero.mind.traumas) {
    const def = TRAUMA_DEFS[t];
    if (def) out.push({ source: { kind: 'trauma', id: t, label: def.name }, bonus: def.bonus });
  }
  if (hero.mind.affliction) {
    const def = AFFLICTION_DEFS[hero.mind.affliction];
    if (def) out.push({ source: { kind: 'affliction', id: def.id, label: def.name }, bonus: def.bonus });
  }
  if (hero.mind.virtue) {
    const def = VIRTUE_DEFS[hero.mind.virtue];
    if (def) out.push({ source: { kind: 'virtue', id: def.id, label: def.name }, bonus: def.bonus });
  }
  return out;
}

/** Modifiers from wounds, eye states, prosthetics, traumas, affliction / virtue. */
export function bodyModifiers(hero: Hero): SourcedModifier[] {
  const out: SourcedModifier[] = [];
  for (const { source, bonus } of bodyBonuses(hero)) for (const m of bonus.modifiers ?? []) out.push({ ...m, source });
  return out;
}

/** Statuses that hurt per room outside combat. */
const TICKING: readonly StatusId[] = ['bleed', 'blight'];

/**
 * Persistent statuses, ticked once per room entered (outside combat): `bleed` and `blight` deal
 * potency × stacks to their part (blight and unlocated bleeds: torso) without injury rolls and without killing
 * (no deathblow roll; the torso can only go to 0 = Death's Door). Durations > 0 count down by one per room;
 * −1 lasts until treated.
 */
export function tickPersistentStatuses(hero: Hero, maxHp: number, ctx: GenContext): { damage: number; expired: StatusId[] } {
  let damage = 0;
  const expired: StatusId[] = [];
  for (const s of hero.statuses) {
    if (!TICKING.includes(s.status)) continue;
    const amount = Math.max(0, Math.round(s.potency * Math.max(1, s.stacks)));
    if (amount <= 0) continue;
    const part: BodyPartId = s.status === 'bleed' && s.part && s.part in hero.body.parts ? (s.part as BodyPartId) : 'torso';
    const r = applyDamageToPart(
      hero.body,
      part,
      amount,
      { maxHp, damageType: 'slash', injuryResist: 0, deathblowResist: 100, noInjuries: true, noDeathblow: true },
      ctx,
    );
    damage += r.dealt + r.overflow;
  }
  hero.statuses = hero.statuses.filter((s) => {
    if (s.duration > 0) s.duration -= 1;
    else return true;
    if (s.duration === 0) {
      expired.push(s.status);
      return false;
    }
    return true;
  });
  return { damage, expired };
}
