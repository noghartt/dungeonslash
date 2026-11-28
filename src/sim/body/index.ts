/**
 * sim/body — body parts, wounds, eyes, prosthetics, stress, afflictions, virtues, traumas (GDD §4, ADR 0006).
 * Owner: sim-character. Formulas and tables: docs/systems/character.md.
 *
 * Content: src/data/body (getWoundDef, getTraumaDef, getAfflictionDef, getVirtueDef, PROSTHETIC_EFFECTS).
 * All mutation of `Body` and `Mind` goes through this module (it keeps the invariant documented on `Body`).
 */
export {
  applyDamageToPart,
  addWound,
  adjustBodyMax,
  bodyHpPct,
  canFlee,
  clampBody,
  createBody,
  damageEye,
  eyeState,
  fitProsthetic,
  healBody,
  healWound,
  heartAttack,
  injuryChance,
  isBlind,
  partMaxHp,
  removeProsthetic,
  severLimb,
  tickWounds,
  totalHp,
  treatWoundWithItem,
  usableArms,
  usableHands,
  validateBody,
  workingLegs,
  BIG_HIT_SHARE,
  CONCUSSION_CHANCE,
  CRIT_INJURY_BONUS,
  CRIT_SEVER_BONUS,
  DEATHBLOW_RESIST_CAP,
  EYE_CHANCE,
  FRACTURE_CHANCE,
  OVERFLOW_SHARE,
  SEVER_CHANCE,
} from './body';
export type { PartDamageOptions, PartDamageResult } from './body';
export {
  addStress,
  addTrauma,
  clearVirtue,
  cureAffliction,
  heroVirtueChance,
  removeTrauma,
  stressAfterResist,
  validateMind,
  virtueChance,
  STRESS_AFTER_HEART_ATTACK,
} from './mind';
export type { StressResult } from './mind';
export { BLIND_SOURCE, PART_LABELS, bodyBonuses, bodyModifiers, tickPersistentStatuses } from './modifiers';
