/**
 * sim/stats — attributes, derived stats, leveling, passive tree (GDD §3, §8). Owner: sim-character (Phase 2).
 *
 * STUB: signatures are the contract UI and other sim areas code against; bodies arrive in Phase 2.
 * Content: src/data/origins (getOrigin), src/data/tree (getTreeNode).
 * Queries are pure; actions mutate their first argument and return a Result (see src/sim/types.ts, rule 4).
 */
import { notImplemented } from '../../core/errors';
import type { AttributeId, OriginId } from '../../data/ids';
import type {
  Attributes,
  ComputedStats,
  GenContext,
  Hero,
  Modifier,
  Result,
  SourcedModifier,
  StatContext,
  TreeNodeId,
} from '../types';

const todo = (fn: string): never => notImplemented(`sim/stats.${fn}`);

// --- hero creation and leveling -------------------------------------------------------------------------------

/** XP needed to go from `level` to `level + 1`: round(80 × level^1.6) (GDD §3.4). */
export function xpToNext(level: number): number {
  return todo('xpToNext');
}

/** Base 10 + the origin's spread. */
export function originAttributes(origin: OriginId): Attributes {
  return todo('originAttributes');
}

/**
 * A level-1 hero of the origin: attributes, start node allocated, full body, starting kit equipped / packed
 * (pouch included), default tactics. Uses sim/items and sim/inventory for the kit.
 */
export function createHero(opts: { name: string; origin: OriginId }, ctx: GenContext): Hero {
  return todo('createHero');
}

/** Add XP (already scaled by `xpGain`), level up as often as it reaches, grant 1 skill point per level. */
export function grantXp(hero: Hero, amount: number): { levelsGained: number; level: number } {
  return todo('grantXp');
}

// --- stats ------------------------------------------------------------------------------------------------------

/** One stat through the layers: (base + Σflat) × (1 + Σincreased / 100) × Π(1 + more / 100). */
export function applyModifiers(base: number, modifiers: readonly Modifier[]): number {
  return todo('applyModifiers');
}

/**
 * Every modifier acting on the hero with its source: tree, equipment (base, affixes, runes), sets, synergies,
 * prosthetics, wounds, eyes, traumas, affliction / virtue, persistent statuses, light, run buffs.
 */
export function collectModifiers(hero: Hero, ctx?: StatContext): SourcedModifier[] {
  return todo('collectModifiers');
}

/** The hero's final attributes, stats, per-part armour, rules and triggers. Pure; never stored. */
export function computeStats(hero: Hero, ctx?: StatContext): ComputedStats {
  return todo('computeStats');
}

/** Missing attribute minimums (empty = requirements met). */
export function unmetRequirements(attributes: Attributes, requirements: Partial<Attributes>): AttributeId[] {
  return todo('unmetRequirements');
}

// --- passive tree (GDD §8) -----------------------------------------------------------------------------------

/** Unallocated nodes adjacent to an allocated one. */
export function allocatableNodes(hero: Hero): TreeNodeId[] {
  return todo('allocatableNodes');
}

/** `not_enough_points`, `not_adjacent`, `invalid` (already allocated / unknown). */
export function canAllocate(hero: Hero, nodeId: TreeNodeId): Result {
  return todo('canAllocate');
}

/** Spend one skill point on a node adjacent to the allocated set. */
export function allocateNode(hero: Hero, nodeId: TreeNodeId): Result {
  return todo('allocateNode');
}

/** A refund is allowed when the node is not the start node and the rest stays connected to it. */
export function canRefund(hero: Hero, nodeId: TreeNodeId): Result {
  return todo('canRefund');
}

/**
 * Refund one node and give the point back. Pure tree rule: it does not know about items. The `lethe_water` cost
 * is applied by `useItem(state, itemId, { nodeId })` in sim/run, which calls this (contract-2); the UI never
 * calls `refundNode` directly.
 */
export function refundNode(hero: Hero, nodeId: TreeNodeId): Result {
  return todo('refundNode');
}

/** Shortest chain of unallocated nodes from the allocated set to `nodeId`, target last (path preview). */
export function pathToNode(hero: Hero, nodeId: TreeNodeId): TreeNodeId[] {
  return todo('pathToNode');
}
