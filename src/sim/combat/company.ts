/**
 * post-MVP hirelings (ADR 0030): what a fight tells sim/party about the company. Kept in a file of its own so
 * sim/party depends on this and on `create.ts`, not on the whole engine.
 */
import { HIRELING_STRESS_MAX } from '../../data/ids';
import type { CombatState, CombatantId, PartCondition } from '../types';
import { HIRELING_BROKEN } from './tuning';

/**
 * One row per hireling that marched into the fight (the dead included), read by sim/party after every action to
 * mirror bodies and stress into `GameState.party`. `broken`: the nerve gave way (they leave when the fight ends).
 */
export interface CompanyReport {
  id: CombatantId;
  alive: boolean;
  parts: { id: string; hp: number; condition: PartCondition }[];
  stress: number;
  broken: boolean;
  rank: number;
}

export function companyReport(state: CombatState): CompanyReport[] {
  const out: CompanyReport[] = [];
  for (const c of state.combatants) {
    if (c.kind !== 'hireling') continue;
    out.push({
      id: c.id,
      alive: c.alive,
      parts: c.parts.map((p) => ({ id: p.id, hp: p.hp, condition: p.condition })),
      stress: c.stress,
      broken: c.stress >= HIRELING_STRESS_MAX || c.buffs.some((b) => b.name === HIRELING_BROKEN.name),
      rank: c.rank,
    });
  }
  return out;
}
