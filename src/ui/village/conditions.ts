/**
 * Active timed conditions on a hero (GDD §4.1–§4.2, #1059): projects timed wounds (`roomsLeft !== undefined` or
 * `deathsDoorRecovery`, matching `sim/run/flow.ts` & `ui/character/body-tab.tsx`) and active `hero.statuses`
 * (room-based duration per `sim/body/modifiers.ts:tickPersistentStatuses`) directly from `src/data/body`,
 * `src/data/skills` and `sim/stats.formatBonus` — zero rules duplicated in UI.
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
  /** Human-readable remaining duration ("3 rooms left", "Until treated"), or null when unknown/unbounded. */
  readonly duration: string | null;
  /** Compact chip suffix ("3 rooms", "1 room"), or null. */
  readonly shortDuration: string | null;
  readonly positive: boolean;
}

function formatRooms(n: number): { duration: string; shortDuration: string } {
  const rooms = Math.max(0, Math.floor(n));
  const unit = rooms === 1 ? 'room' : 'rooms';
  return { duration: `${rooms} ${unit} left`, shortDuration: `${rooms} ${unit}` };
}

/** Canonical timed-condition predicate matching `sim/run` (`RunSummary.conditions`) and `ui/character` Body tab. */
export function isTimedCondition(w: Wound): boolean {
  return w.roomsLeft !== undefined || w.type === 'deathsDoorRecovery';
}

/** Timed wounds (e.g. `deathsDoorRecovery`) and any active statuses on the hero. */
export function heroConditions(hero: Hero): HeroConditionInfo[] {
  const out: HeroConditionInfo[] = [];

  for (const w of hero.body.wounds) {
    if (!isTimedCondition(w)) continue;
    const def = getWoundDef(w.type);
    const timing = w.roomsLeft !== undefined ? formatRooms(w.roomsLeft) : null;
    out.push({
      key: `wound:${w.id}`,
      id: w.type,
      name: def.name,
      description: def.description,
      effects: formatBonus(def.bonus),
      duration: timing?.duration ?? null,
      shortDuration: timing?.shortDuration ?? null,
      positive: false,
    });
  }

  for (let i = 0; i < hero.statuses.length; i++) {
    const st = hero.statuses[i]!;
    const def = getStatusDef(st.status);
    const timing = st.duration > 0 ? formatRooms(st.duration) : null;
    out.push({
      key: `status:${st.status}:${i}`,
      id: st.status,
      name: st.stacks > 1 ? `${def.name} ×${st.stacks}` : def.name,
      description: def.description,
      effects: def.bonus ? formatBonus(def.bonus) : [],
      duration: timing ? timing.duration : def.persistent ? 'Until treated' : null,
      shortDuration: timing?.shortDuration ?? null,
      positive: def.positive,
    });
  }

  return out;
}
