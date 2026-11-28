/**
 * sim/combat — the autobattle engine: ATB, tactics AI, skills, spells, statuses, events (GDD §5–6, ADR 0004).
 * Owner: sim-combat (Phase 2).
 *
 * STUB: signatures are the contract; bodies arrive in Phase 2.
 * Content: src/data/skills (getSkill, getStatusDef), src/data/spells (getSpell), src/data/enemies (getEnemy,
 * getEncounter).
 *
 * Protocol (ADR 0004): `createCombat` → repeat `next` (one action per call, returns its `CombatEvent`s; the first
 * call also returns `combatStart`) until `isOver` → the last call returned `combatEnd` with the `CombatResult`.
 * `command` queues player interventions. `next` keeps the passed `Hero` in sync with the hero combatant (body,
 * mind, essence, persistent statuses) and consumes belt items / scroll charges / ammo from `hero.inventory`.
 * Same state + same commands ⇒ same events.
 *
 * RANDOMNESS (contract-2): every roll of a fight draws from `CombatState.rng`, which `createCombat` seeds from
 * `CombatContext.seed`. The `ctx: GenContext` parameters exist to mint instance ids: only `ctx.ids` is used;
 * `ctx.rng` is never read or advanced by `createCombat`, `next` or `createEngine`. When the engine calls into
 * sim/body or sim/items it passes `{ rng: state.rng, ids: ctx.ids }`.
 */
import { notImplemented } from '../../core/errors';
import type { SkillId, SpellForm, SpellId } from '../../data/ids';
import type {
  CombatCommand,
  CombatContext,
  CombatEngine,
  CombatEvent,
  CombatState,
  Combatant,
  CombatantId,
  EncounterInstance,
  FightResult,
  GenContext,
  Hero,
  InstanceId,
  RequirementCheck,
  Result,
  TacticAction,
  TacticProblem,
  TacticRule,
} from '../types';

const todo = (fn: string): never => notImplemented(`sim/combat.${fn}`);

/** Set up a fight: hero combatant from `computeStats`, enemies from their defs scaled by level, ambush, gauges. */
export function createCombat(hero: Hero, encounter: EncounterInstance, context: CombatContext, ctx: GenContext): CombatState {
  return todo('createCombat');
}

/** Resolve exactly one action (or one tick of statuses) and return its events in order. Empty when over. */
export function next(state: CombatState, hero: Hero, ctx: GenContext): CombatEvent[] {
  return todo('next');
}

/** Queue a player command; returns `commandQueued` or `commandRejected` (and applies `setTactics` / `cancel` now). */
export function command(state: CombatState, hero: Hero, cmd: CombatCommand): CombatEvent[] {
  return todo('command');
}

export function isOver(state: CombatState): boolean {
  return todo('isOver');
}

/** Object form over the same functions (`engine.next()`, `engine.command(cmd)`). */
export function createEngine(state: CombatState, hero: Hero, ctx: GenContext): CombatEngine {
  return todo('createEngine');
}

/**
 * Headless fight to the end on a COPY of the hero (tests, balance tools). `maxTurns` guards against stalemates
 * (default 500 → outcome 'defeat').
 */
export function simulateFight(
  hero: Hero,
  encounter: EncounterInstance,
  seed: number,
  opts?: { context?: Partial<CombatContext>; commands?: { atTurn: number; command: CombatCommand }[]; keepEvents?: boolean; maxTurns?: number },
): FightResult {
  return todo('simulateFight');
}

/** The next `count` actors in ATB order, for the turn-order strip. */
export function previewTurnOrder(state: CombatState, count: number): CombatantId[] {
  return todo('previewTurnOrder');
}

export function heroCombatant(state: CombatState): Combatant {
  return todo('heroCombatant');
}

/** Living enemies, front rank first. */
export function livingEnemies(state: CombatState): Combatant[] {
  return todo('livingEnemies');
}

export interface SkillSource {
  skillId: SkillId;
  from: 'mainHand' | 'offHand' | 'rune' | 'tree' | 'basic';
  /** The granting item, when there is one. */
  itemId?: InstanceId;
  /** False when the hand that holds the weapon is unusable, ammo is missing, etc. */
  usable: boolean;
}

/** Skills the hero's current loadout grants (weapons by type, runes, tree, basics) — also for the tactics editor. */
export function availableSkills(hero: Hero): SkillSource[] {
  return todo('availableSkills');
}

/** Can the hero cast this spell from a scroll / tome right now (GDD §6 requirements)? `state` omitted = outside combat. */
export function checkSpellRequirements(hero: Hero, spellId: SpellId, form: SpellForm, state?: CombatState): RequirementCheck {
  return todo('checkSpellRequirements');
}

/** Which tactic rule would fire now and what it would do (index −1 = fallback). For the tactics editor preview. */
export function evaluateTactics(state: CombatState, hero: Hero, tactics: readonly TacticRule[]): { index: number; action: TacticAction } {
  return todo('evaluateTactics');
}

/**
 * contract-2: check tactic rules against the contract and the hero's loadout: unknown skill / spell / item ids
 * and malformed conditions are errors; a skill the current weapons do not grant, a spell that is not prepared or
 * a belt item that is not carried are warnings (the rule is skipped at runtime). Empty = fine.
 */
export function validateTactics(hero: Hero, tactics: readonly TacticRule[]): TacticProblem[] {
  return todo('validateTactics');
}

/**
 * contract-2: replace the hero's tactics outside a fight (character screen editor). Rejects lists with errors
 * (`invalid`); warnings are allowed. In a fight use the `setTactics` command instead.
 */
export function setTactics(hero: Hero, tactics: TacticRule[]): Result {
  return todo('setTactics');
}

/** Flee chance in percent right now (0 when fleeing is impossible). */
export function fleeChance(state: CombatState, hero: Hero): number {
  return todo('fleeChance');
}
