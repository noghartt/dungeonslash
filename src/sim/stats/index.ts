/**
 * sim/stats — attributes, derived stats, leveling, passive tree (GDD §3, §8). Owner: sim-character.
 * Formulas and tables: docs/systems/character.md.
 *
 * `refundNode` is a pure tree rule: it does not know about items. The `lethe_water` cost is applied by
 * `useItem(state, itemId, { nodeId })` in sim/run, which calls it (contract-2); the UI never calls it directly.
 *
 * Content: src/data/origins (getOrigin), src/data/tree (getTreeNode).
 * Queries are pure; actions mutate their first argument and return a Result (see src/sim/types.ts, rule 4).
 */
export { applyModifiers, collectBonuses, collectModifiers, computeStats, contextualStat, effectiveEquipment, statBreakdown, unmetRequirements } from './compute';
export type { BonusSource } from './compute';
export { createHero, grantXp, originAttributes, totalXpForLevel, xpToNext } from './hero';
export { reconcileStatChange, sealedScrollSlots, syncScrollSlotCount } from './reconcile';
export { allocateNodeIn, allocatePathIn, buildAccess, canAllocateIn, canRefundIn, refundNodeIn, runStatContext } from './state';
export { allocatableNodes, allocateNode, allocatePath, canAllocate, canRefund, pathToNode, refundNode } from './tree';
export {
  ATTRIBUTE_SCALING,
  INTEGER_STATS,
  LEVEL_GAINS,
  LIGHT_MODIFIERS,
  PERCENT_BONUS_STATS,
  STAT_BASE,
  STAT_CLAMPS,
  lightBandOf,
  scrollSlotsFromInt,
} from './formulas';
export { ATTRIBUTE_LABELS, STAT_LABELS, describeCondition, formatBonus, formatModifier, targetLabel } from '../../data/tree/format';
