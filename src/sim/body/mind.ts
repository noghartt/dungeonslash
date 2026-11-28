/**
 * Stress, resolve, afflictions, virtues and traumas (GDD §4.3). Formulas: docs/systems/character.md §Mind.
 */
import { clamp } from '../../core/math';
import { AFFLICTIONS, NEGATIVE_TRAUMAS, POSITIVE_TRAUMAS, STRESS_MAX, STRESS_RESOLVE_THRESHOLD, TRAUMAS, VIRTUES } from '../../data/ids';
import type { AfflictionId, TraumaId, VirtueId } from '../../data/ids';
import { VIRTUE_DEFS } from '../../data/body';
import type { ComputedStats, Mind, Result, RngState, StressReason } from '../types';
import { roller } from './roll';

/** Stress right after a heart attack (the hero survives it on Death's Door). */
export const STRESS_AFTER_HEART_ATTACK = 150;
export const VIRTUE_CHANCE_BASE = 25;
export const VIRTUE_CHANCE_PER_WIL = 2;
export const VIRTUE_CHANCE_MIN = 5;
export const VIRTUE_CHANCE_MAX = 90;

export interface StressResult {
  /** Change actually applied (after resist and clamping, including a virtue's relief). */
  delta: number;
  stress: number;
  /** Set when this change triggered the resolve test at 100. */
  resolve?: { virtueChance: number; affliction?: AfflictionId; virtue?: VirtueId };
  /** Stress hit 200. */
  heartAttack: boolean;
}

/** Stress actually gained from `amount` (> 0) with `stressResist` (clamped −100..90): round(amount × (1 − r/100)). */
export function stressAfterResist(amount: number, stressResist: number): number {
  return Math.max(0, Math.round(amount * (1 - clamp(stressResist, -100, 90) / 100)));
}

/**
 * Add (positive) or relieve (negative) stress.
 *  - Gains are reduced by `stressResist`; relief is not.
 *  - Crossing 100 with no affliction / virtue active rolls the resolve test: `virtueChance`% for a random virtue
 *    (its `stressHeal` is removed at once), else a random affliction.
 *  - Reaching 200 is a heart attack: stress drops to STRESS_AFTER_HEART_ATTACK; the caller applies
 *    `heartAttack(body)` (Death's Door, or death when already there).
 *  - Relief down to 0 ends the affliction or virtue.
 */
export function addStress(
  mind: Mind,
  amount: number,
  opts: { stressResist: number; virtueChance: number; reason: StressReason },
  rng: RngState,
): StressResult {
  const before = mind.stress;
  const raw = Number.isFinite(amount) ? Math.round(amount) : 0;
  const change = raw > 0 ? stressAfterResist(raw, opts.stressResist) : raw;
  mind.stress = clamp(before + change, 0, STRESS_MAX);
  const result: StressResult = { delta: 0, stress: mind.stress, heartAttack: false };

  if (change > 0 && before < STRESS_RESOLVE_THRESHOLD && mind.stress >= STRESS_RESOLVE_THRESHOLD && !mind.affliction && !mind.virtue) {
    const chance = clamp(opts.virtueChance, 0, 100);
    const r = roller(rng);
    if (r.next() * 100 < chance) {
      const virtue = r.pick(VIRTUES);
      mind.virtue = virtue;
      result.resolve = { virtueChance: chance, virtue };
      mind.stress = clamp(mind.stress - VIRTUE_DEFS[virtue].stressHeal, 0, STRESS_MAX);
    } else {
      const affliction = r.pick(AFFLICTIONS);
      mind.affliction = affliction;
      result.resolve = { virtueChance: chance, affliction };
    }
  }
  if (change > 0 && before < STRESS_MAX && mind.stress >= STRESS_MAX) {
    result.heartAttack = true;
    mind.stress = STRESS_AFTER_HEART_ATTACK;
  }
  if (mind.stress <= 0 && before > 0) {
    mind.affliction = null;
    mind.virtue = null;
  }
  result.stress = mind.stress;
  result.delta = mind.stress - before;
  return result;
}

/** Virtue chance in percent: 25 + 2 × (WIL − 10), clamped 5..90. */
export function virtueChance(wil: number): number {
  return clamp(VIRTUE_CHANCE_BASE + VIRTUE_CHANCE_PER_WIL * (wil - 10), VIRTUE_CHANCE_MIN, VIRTUE_CHANCE_MAX);
}

/** The value to pass as `addStress(…, { virtueChance })`: 100 with `iron_will`, else `virtueChance(WIL)`. */
export function heroVirtueChance(stats: Pick<ComputedStats, 'attributes' | 'rules'>): number {
  if (stats.rules.includes('iron_will')) return 100;
  return virtueChance(stats.attributes.WIL);
}

export function cureAffliction(mind: Mind): Result {
  if (!mind.affliction) return { ok: false, reason: 'invalid', message: 'no affliction' };
  mind.affliction = null;
  return { ok: true, value: undefined };
}

/** End the virtue (the expedition ended). */
export function clearVirtue(mind: Mind): void {
  mind.virtue = null;
}

export function addTrauma(mind: Mind, trauma: TraumaId | 'randomNegative' | 'randomPositive', rng: RngState): TraumaId | null {
  if (trauma === 'randomNegative' || trauma === 'randomPositive') {
    const pool: readonly TraumaId[] = trauma === 'randomNegative' ? NEGATIVE_TRAUMAS : POSITIVE_TRAUMAS;
    const candidates = pool.filter((t) => !mind.traumas.includes(t));
    if (candidates.length === 0) return null;
    const pick = roller(rng).pick(candidates);
    mind.traumas.push(pick);
    return pick;
  }
  if (!(TRAUMAS as readonly string[]).includes(trauma) || mind.traumas.includes(trauma)) return null;
  mind.traumas.push(trauma);
  return trauma;
}

export function removeTrauma(mind: Mind, trauma: TraumaId): Result {
  const i = mind.traumas.indexOf(trauma);
  if (i < 0) return { ok: false, reason: 'not_found' };
  mind.traumas.splice(i, 1);
  return { ok: true, value: undefined };
}

/** Problems with a `Mind` (empty = consistent). */
export function validateMind(mind: Mind): string[] {
  const errors: string[] = [];
  if (!Number.isInteger(mind.stress) || mind.stress < 0 || mind.stress > STRESS_MAX) errors.push(`stress ${mind.stress} out of 0..${STRESS_MAX}`);
  if (mind.affliction && mind.virtue) errors.push('affliction and virtue together');
  if (mind.affliction && !(AFFLICTIONS as readonly string[]).includes(mind.affliction)) errors.push(`unknown affliction ${mind.affliction}`);
  if (mind.virtue && !(VIRTUES as readonly string[]).includes(mind.virtue)) errors.push(`unknown virtue ${mind.virtue}`);
  if (new Set(mind.traumas).size !== mind.traumas.length) errors.push('duplicate traumas');
  for (const t of mind.traumas) if (!(TRAUMAS as readonly string[]).includes(t)) errors.push(`unknown trauma ${t}`);
  return errors;
}
