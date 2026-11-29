/**
 * Effective stats inside a fight: `Combatant.stats` (fight start) with everything that lives in the fight applied
 * on top when the number is used — statuses, buffs, conditional modifiers, lost parts, boss phases, darkness.
 * Layers as everywhere (GDD §3.3): (base + Σflat) × (1 + Σincreased / 100) × Π(1 + more / 100), with the
 * percent-bonus rule of sim/stats. In-fight bonuses target StatKeys only (contract-2): attribute targets are
 * ignored here.
 */
import { clamp } from '../../core/math';
import { STAT_KEYS } from '../../data/ids';
import type { CreatureTag, DamageType, RuleFlagId, StatKey, TagId, WeaponType } from '../../data/ids';
import { getStatusDef } from '../../data/skills';
import { PERCENT_BONUS_STATS, STAT_CLAMPS } from '../stats';
import type { Bonus, CombatState, Combatant, ModCondition, Modifier, TriggeredEffect } from '../types';
import { defOf, effectiveLight, hasStatus, hpPct, isHero, lightBandOf } from './fight';
import { ENRAGE_PER_TURN, ENRAGE_TURN, LIGHT_ENEMY_BONUS, RESIST_MAX, RESIST_MIN, ROLE_LOST_MODIFIERS } from './tuning';

const STAT_KEY_SET: ReadonlySet<string> = new Set<string>(STAT_KEYS);

const CREATURE_CLAMPS: Partial<Record<StatKey, readonly [number, number]>> = {
  dodge: [0, 90],
  critChance: [0, 100],
  critMult: [100, Infinity],
  damageTaken: [-90, Infinity],
  lifesteal: [0, 100],
  speed: [10, Infinity],
};

/** What a conditional modifier may depend on besides the bearer. */
export interface StatCond {
  damageType?: DamageType;
  /** The other combatant: the target when dealing, the attacker when taking. */
  other?: Combatant;
  weaponType?: WeaponType;
  skillTags?: readonly TagId[];
}

function hasAnyTag(tags: readonly CreatureTag[], wanted: readonly CreatureTag[]): boolean {
  for (const t of wanted) if (tags.includes(t)) return true;
  return false;
}

export function conditionHolds(state: CombatState, c: Combatant, when: ModCondition, cond: StatCond | undefined): boolean {
  if (when.inCombat === false) return false;
  if (when.damageTypes && !(cond?.damageType && when.damageTypes.includes(cond.damageType))) return false;
  if (when.versusTags && !(cond?.other && hasAnyTag(cond.other.tags, when.versusTags))) return false;
  if (when.versusTiers && !(cond?.other && when.versusTiers.includes(cond.other.tier))) return false;
  if (when.versusStatus && !(cond?.other && hasStatus(cond.other, when.versusStatus))) return false;
  if (when.weaponTypes && !(cond?.weaponType && when.weaponTypes.includes(cond.weaponType))) return false;
  if (when.skillTags) {
    let any = false;
    if (cond?.skillTags) for (const t of when.skillTags) if (cond.skillTags.includes(t)) any = true;
    if (!any) return false;
  }
  if (when.lightBands && !when.lightBands.includes(lightBandOf(effectiveLight(state)))) return false;
  if (when.selfStatus && !hasStatus(c, when.selfStatus)) return false;
  if (when.selfHpBelowPct !== undefined && !(hpPct(c) <= when.selfHpBelowPct)) return false;
  if (when.selfHpAbovePct !== undefined && !(hpPct(c) >= when.selfHpAbovePct)) return false;
  if (when.selfStressAtLeast !== undefined && !(c.stress >= when.selfStressAtLeast)) return false;
  if (when.selfOnDeathsDoor !== undefined && c.deathsDoor !== when.selfOnDeathsDoor) return false;
  return true;
}

/** Every bonus acting on a combatant from inside the fight (not its base stats). */
function forEachBonus(c: Combatant, fn: (bonus: Bonus, times: number) => void): void {
  for (const s of c.statuses) {
    const def = getStatusDef(s.status);
    if (!def.bonus) continue;
    // Who sees without eyes is not hindered by blindness (`eldritch_sight`, the Sight Beyond spell).
    if (s.status === 'blind' && hasRule(c, 'eldritch_sight')) continue;
    fn(def.bonus, def.stacking === 'stack' ? Math.max(1, s.stacks) : 1);
  }
  for (const b of c.buffs) fn(b.bonus, 1);
  if (c.defId || c.classId) {
    const def = defOf(c);
    if (!def) return;
    for (const p of c.parts) {
      if (p.condition === 'ok') continue;
      const pd = def.parts.find((x) => x.id === p.id);
      if (pd?.lostBonus) fn(pd.lostBonus, 1);
    }
    if (def.phases && c.phase !== undefined) {
      for (let i = 0; i <= c.phase && i < def.phases.length; i++) {
        const bonus = def.phases[i]?.bonus;
        if (bonus) fn(bonus, 1);
      }
    }
  }
}

/**
 * The value of a stat right now. `cond` gives conditional modifiers their context (damage type, opponent…).
 *
 * Layers: a creature's base is `Combatant.stats`; the hero's are the uncollapsed layers of `computeStats`
 * (`tally.heroLayers`), so an unconditional "more" keeps multiplying what is added in the fight. "Percent bonus"
 * stats (damage, damageTaken, physDamage, spellPower, healingReceived, stressDealt…) follow sim/stats:
 * V = (100 + Σflat + Σincreased) × Πmore − 100. The result is clamped like `computeStats` clamps it.
 */
export function effStat(state: CombatState, c: Combatant, key: StatKey, cond?: StatCond): number {
  let flat = c.stats[key] ?? 0;
  let inc = 0;
  let more = 1;
  if (isHero(c)) {
    const layer = state.tally?.heroLayers?.[key];
    if (layer) {
      flat = layer[0];
      inc = layer[1];
      more = layer[2];
    }
    // A hero with lost eyes who sees for a while (the Sight Beyond buff grants `eldritch_sight`): the permanent
    // Blind penalty is lifted exactly while that lasts. With the keystone itself sim/stats never applied it.
    const blind = state.tally?.heroBlind;
    if (blind && !c.rules.includes('eldritch_sight') && hasRule(c, 'eldritch_sight')) {
      for (const m of blind) {
        if (m.target !== key) continue;
        if (m.kind === 'flat') flat -= m.value;
        else if (m.kind === 'increased') inc -= m.value;
        else if (m.value !== -100) more /= 1 + m.value / 100;
      }
    }
  }
  const add = (m: Modifier, times: number): void => {
    if (m.target !== key) return;
    if (m.when && !conditionHolds(state, c, m.when, cond)) return;
    if (m.kind === 'flat') flat += m.value * times;
    else if (m.kind === 'increased') inc += m.value * times;
    else more *= (1 + m.value / 100) ** times;
  };
  forEachBonus(c, (bonus, times) => {
    if (bonus.modifiers) for (const m of bonus.modifiers) add(m, times);
  });
  for (const m of c.conditional) add(m, 1);

  if (c.defId || c.classId) {
    // Lost parts without a `lostBonus` of their own cost what their role costs.
    const def = defOf(c);
    for (const p of c.parts) {
      if (p.condition === 'ok') continue;
      if (def?.parts.find((x) => x.id === p.id)?.lostBonus) continue;
      for (const m of ROLE_LOST_MODIFIERS[p.role]) add(m, 1);
    }
  }
  if (c.side === 'enemy') {
    const band = LIGHT_ENEMY_BONUS[lightBandOf(effectiveLight(state))];
    if (key === 'damage') {
      inc += band.damage;
      if (state.turn > ENRAGE_TURN) inc += (state.turn - ENRAGE_TURN) * ENRAGE_PER_TURN;
    } else if (key === 'accuracy') flat += band.accuracy;
    else if (key === 'critChance') flat += band.crit;
  }

  let value = PERCENT_BONUS_STATS.has(key) ? (100 + flat + inc) * Math.max(0, more) - 100 : flat * Math.max(0, 1 + inc / 100) * Math.max(0, more);
  if (isHero(c)) {
    const limits = STAT_CLAMPS[key];
    if (limits) value = clamp(value, limits[0], limits[1]);
  } else {
    // Creatures are not bound by the hero's caps: a resist of 100 is immunity (bones do not bleed).
    const limits = CREATURE_CLAMPS[key];
    if (limits) value = clamp(value, limits[0], limits[1]);
  }
  return value;
}

/** Collapse a hero's `ComputedStats.breakdown` into per-stat layers for `tally.heroLayers`. */
export function layersOf(breakdown: readonly Modifier[]): NonNullable<NonNullable<CombatState['tally']>['heroLayers']> {
  const out: NonNullable<NonNullable<CombatState['tally']>['heroLayers']> = {};
  for (const m of breakdown) {
    if (!STAT_KEY_SET.has(m.target)) continue;
    const key = m.target as StatKey;
    let l = out[key];
    if (!l) out[key] = l = [0, 0, 1];
    if (m.kind === 'flat') l[0] += m.value;
    else if (m.kind === 'increased') l[1] += m.value;
    else l[2] *= 1 + m.value / 100;
  }
  return out;
}

/** A resist in percent points: the hero's is capped at RESIST_MAX, a creature's can reach 100 (immune). */
export function resistOf(state: CombatState, c: Combatant, key: StatKey, cond?: StatCond): number {
  return clamp(effStat(state, c, key, cond), RESIST_MIN, isHero(c) ? RESIST_MAX : 100);
}

export function hasRule(c: Combatant, rule: RuleFlagId): boolean {
  if (c.rules.includes(rule)) return true;
  for (const b of c.buffs) if (b.bonus.rules?.includes(rule)) return true;
  for (const s of c.statuses) if (getStatusDef(s.status).bonus?.rules?.includes(rule)) return true;
  return false;
}

/** Triggers in force: the build's (`Combatant.triggers`) plus those of statuses and buffs. */
export function triggersOf(c: Combatant): TriggeredEffect[] {
  const extra: TriggeredEffect[] = [];
  forEachBonus(c, (bonus) => {
    if (bonus.triggers) for (const t of bonus.triggers) extra.push(t);
  });
  return extra.length === 0 ? c.triggers : [...c.triggers, ...extra];
}

/** ATB speed, never below 10. */
export function speedOf(state: CombatState, c: Combatant): number {
  return Math.max(10, effStat(state, c, 'speed'));
}

/** Blind for scrolls and aim: the `blind` status or lost eyes, unless a rule lets the bearer see anyway. */
export function cannotSee(c: Combatant, permanentlyBlind: boolean): boolean {
  if (hasRule(c, 'eldritch_sight')) return false;
  return permanentlyBlind || hasStatus(c, 'blind');
}

export { isHero };
