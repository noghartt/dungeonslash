/**
 * Active timed conditions on a hero (GDD §4.1–§4.2, #1059): projects timed wounds (`roomsLeft !== undefined`,
 * such as `deathsDoorRecovery`) and active `hero.statuses` directly from `src/data/body`, `src/data/skills`
 * and `sim/stats.formatBonus` — zero rules duplicated in UI.
 */
import { getWoundDef } from '../../data/body';
import { getStatusDef } from '../../data/skills';
import { formatBonus } from '../../sim/stats';
import type { Hero, Wound } from '../../sim/types';

export interface HeroConditionInfo {
  readonly key: string;
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly effects: readonly string[];
  /** Human-readable remaining duration ("3 rooms left", "2 turns left", "Until treated"), or null. */
  readonly duration: string | null;
  /** Compact chip suffix ("3r", "2t"), or null. */
  readonly shortDuration: string | null;
  readonly positive: boolean;
}

/** True for timed conditions stored in `hero.body.wounds` (e.g. `deathsDoorRecovery`, or any wound with `roomsLeft`). */
export function isTimedCondition(w: Wound): boolean {
  return w.roomsLeft !== undefined || w.type === 'deathsDoorRecovery';
}

/** Timed wounds (e.g. `deathsDoorRecovery`) and any active statuses on the hero. */
export function heroConditions(hero: Hero): HeroConditionInfo[] {
  const out: HeroConditionInfo[] = [];

  for (const w of hero.body.wounds) {
    if (!isTimedCondition(w)) continue;
    const def = getWoundDef(w.type);
    const rooms = w.roomsLeft !== undefined ? Math.max(0, Math.floor(w.roomsLeft)) : null;
    out.push({
      key: `wound:${w.id}`,
      id: w.type,
      name: def.name,
      description: def.description,
      effects: formatBonus(def.bonus),
      duration: rooms !== null ? `${rooms} room${rooms === 1 ? '' : 's'} left` : null,
      shortDuration: rooms !== null ? `${rooms}r` : null,
      positive: false,
    });
  }

  for (let i = 0; i < hero.statuses.length; i++) {
    const st = hero.statuses[i]!;
    const def = getStatusDef(st.status);
    const effects = def.bonus ? [...formatBonus(def.bonus)] : [];
    const totalPotency = Math.max(0, Math.round(st.potency * st.stacks));
    if (def.tickDamage && totalPotency > 0) effects.push(`${totalPotency} ${def.tickDamage} / turn`);
    if (def.tickHeal && totalPotency > 0) effects.push(`+${totalPotency} HP / turn`);
    const duration =
      st.duration > 0
        ? `${st.duration} turn${st.duration === 1 ? '' : 's'} left`
        : def.persistent
          ? 'Until treated'
          : null;
    out.push({
      key: `status:${st.status}:${i}`,
      id: st.status,
      name: st.stacks > 1 ? `${def.name} ×${st.stacks}` : def.name,
      description: def.description,
      effects,
      duration,
      shortDuration: st.duration > 0 ? `${st.duration}t` : null,
      positive: def.positive,
    });
  }

  return out;
}
