/**
 * sim/combat — the autobattle engine: ATB, tactics AI, skills, spells, statuses, events (GDD §5–6, ADR 0004).
 * Owner: sim-combat. Rules, formulas and the balance table: docs/systems/combat.md.
 *
 * Content: src/data/skills (getSkill, getStatusDef, DEFAULT_TACTICS), src/data/spells (getSpell),
 * src/data/enemies (getEnemy, getEncounter, encountersFor).
 *
 * Protocol (ADR 0004): `createCombat` → repeat `next` (one combatant's turn per call: its status ticks, then its
 * action or the loss of it; the first call also returns `combatStart`) until `isOver` → the last call returned
 * `combatEnd` with the `CombatResult`. `command` queues player interventions. `next` keeps the passed `Hero` in
 * sync with the hero combatant (body, mind, essence, persistent statuses) and consumes belt items / scroll
 * charges / ammo from `hero.inventory`. Same state + same commands ⇒ same events.
 *
 * RANDOMNESS (contract-2): every roll of a fight draws from `CombatState.rng`, which `createCombat` seeds from
 * `CombatContext.seed`. The `ctx: GenContext` parameters exist to mint instance ids: only `ctx.ids` is used;
 * `ctx.rng` is never read or advanced by `createCombat`, `next` or `createEngine`. When the engine calls into
 * sim/body or sim/items it passes `{ rng: state.rng, ids: ctx.ids }`. Log prose is picked by a hash of the seed
 * and the position in the fight, not by the rng.
 */
import { BODY_PARTS, CREATURES, CREATURE_TAGS, ENEMY_TIERS, RANKS, SPELLS, STATUSES, isItemBaseId } from '../../data/ids';
import type { LightBand, SkillId, SpellForm, SpellId } from '../../data/ids';
import { findSkill } from '../../data/skills';
import { getSpell } from '../../data/spells';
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
  RequirementCheck,
  Result,
  TacticAction,
  TacticCondition,
  TacticProblem,
  TacticRule,
} from '../types';
import { buildCombat } from './create';
import { chooseIntent } from './enemy-ai';
import { isImprovised } from './improvised';
import { effectiveLight, escalationOf, heroOf, hirelings, lightBandOf, living, makeFight } from './fight';
import { beltPlacements, heroCanRun, heroIsBlind, heroStats, itemBase, itemBaseName } from './peers';
import { SEALED_SLOT_REQUIREMENT, casterView, decide, fleeChance as fleeChanceNow, isSealedSlot, planToAction, requirementCheck, skillSources } from './tactics';
import type { CasterView, SkillSource } from './tactics';
import { hasRule } from './stats';
import { step, turnOrder } from './turn';
import { DEFAULT_MAX_TURNS } from './tuning';

export type { SkillSource } from './tactics';

/** Commands waiting for the hero's turn are capped: the HUD queues one or two, never a script. */
const MAX_QUEUE = 8;

/**
 * Set up a fight: hero combatant from `computeStats`, enemies from their defs scaled by level, ambush, gauges,
 * first intents. The hero is only normalised (part HP and essence clamped to their maxima through sim/body).
 */
export function createCombat(hero: Hero, encounter: EncounterInstance, context: CombatContext, ctx: GenContext): CombatState {
  const state = buildCombat(hero, encounter, context, ctx);
  // Every enemy has an intent from the start (the plates show it before the first action); the `intent` events
  // are part of the opening of the first `next()`.
  const f = makeFight(state, hero, ctx.ids);
  for (const c of living(state, 'enemy')) chooseIntent(f, c);
  // ADR 0030: the company announces its first moves like any creature (no hirelings: no rolls)
  for (const c of hirelings(state)) chooseIntent(f, c);
  return state;
}

/** Resolve exactly one action (or one tick of statuses) and return its events in order. Empty when over. */
export function next(state: CombatState, hero: Hero, ctx: GenContext): CombatEvent[] {
  return step(state, hero, ctx.ids);
}

function cloneTactics(tactics: readonly TacticRule[]): TacticRule[] {
  return tactics.map((r) => ({ id: r.id, enabled: r.enabled, when: r.when.map((w) => ({ ...w })), do: { ...r.do } }));
}

/** Queue a player command; returns `commandQueued` or `commandRejected` (and applies `setTactics` / `cancel` now). */
export function command(state: CombatState, hero: Hero, cmd: CombatCommand): CombatEvent[] {
  const reject = (reason: Extract<CombatEvent, { type: 'commandRejected' }>['reason']): CombatEvent[] => [{ type: 'commandRejected', command: cmd, reason }];
  if (state.outcome) return reject('invalid');
  switch (cmd.kind) {
    case 'cancel':
      state.queue = [];
      return [{ type: 'commandQueued', command: cmd }];
    case 'setTactics': {
      if (validateTactics(hero, cmd.tactics).some((p) => p.severity === 'error')) return reject('invalid');
      state.tactics = cloneTactics(cmd.tactics);
      hero.tactics = cloneTactics(cmd.tactics);
      return [{ type: 'commandQueued', command: cmd }];
    }
    case 'flee':
      if (!state.context.canFlee || !heroCanRun(hero) || hasRule(heroOf(state), 'berserker_heart')) return reject('cannot_flee');
      break;
    case 'useBeltItem': {
      const placement = beltPlacements(hero).find((p) => p.x === cmd.slot);
      if (!placement) return reject('not_found');
      if (!itemBase(placement.item).consumable?.usableIn.includes('combat')) return reject('unavailable');
      break;
    }
    case 'castScroll': {
      const item = hero.inventory.scrolls[cmd.slot];
      if (!item) return reject('not_found');
      // contract-5: a sealed slot cannot be cast from (the turn checks again: the stat may change until then).
      if (isSealedSlot(cmd.slot, casterView(state, hero).scrollSlots)) return reject('requirements');
      break;
    }
    default:
      return reject('invalid');
  }
  if (state.queue.length >= MAX_QUEUE) return reject('unavailable');
  state.queue.push(structuredClone(cmd));
  return [{ type: 'commandQueued', command: cmd }];
}

export function isOver(state: CombatState): boolean {
  return state.outcome !== null;
}

/** Object form over the same functions (`engine.next()`, `engine.command(cmd)`). */
export function createEngine(state: CombatState, hero: Hero, ctx: GenContext): CombatEngine {
  return {
    state,
    next: () => next(state, hero, ctx),
    command: (cmd) => command(state, hero, cmd),
    isOver: () => isOver(state),
  };
}

/**
 * Headless fight to the end on a COPY of the hero (tests, balance tools). `maxTurns` guards against stalemates
 * (default 500 → outcome 'defeat'). Defaults of the context: light 100, ossuary, depth = the highest enemy
 * level, a `combat` room, no ambush, fleeing allowed. `commands[i]` is queued once `atTurn` turns are resolved.
 */
export function simulateFight(
  hero: Hero,
  encounter: EncounterInstance,
  seed: number,
  opts?: { context?: Partial<CombatContext>; commands?: { atTurn: number; command: CombatCommand }[]; keepEvents?: boolean; maxTurns?: number },
): FightResult {
  const copy = structuredClone(hero);
  let depth = 1;
  for (const e of encounter.enemies) depth = Math.max(depth, e.level);
  const context: CombatContext = { seed, light: 100, dungeon: 'ossuary', depth, roomType: 'combat', ambush: 'none', canFlee: true, ...(opts?.context ?? {}) };
  // Ids of a simulated fight start far above anything a save has minted, so wounds and loot cannot collide.
  const ctx: GenContext = { rng: { a: 0, b: 0, c: 0, d: 0 }, ids: { next: 1_000_000_000 } };
  const state = createCombat(copy, encounter, context, ctx);
  const events: CombatEvent[] = [];
  const keep = !!opts?.keepEvents;
  const maxTurns = opts?.maxTurns ?? DEFAULT_MAX_TURNS;
  const commands = (opts?.commands ?? []).slice().sort((a, b) => a.atTurn - b.atTurn);
  let ci = 0;
  while (!state.outcome && state.turn < maxTurns) {
    while (ci < commands.length && (commands[ci] as (typeof commands)[number]).atTurn <= state.turn) {
      const out = command(state, copy, (commands[ci] as (typeof commands)[number]).command);
      if (keep) for (const e of out) events.push(e);
      ci += 1;
    }
    const out = next(state, copy, ctx);
    if (keep) for (const e of out) events.push(e);
  }
  if (!state.outcome || !state.result) {
    // Stalemate: counted as a defeat, with what the fight had come to.
    state.outcome = 'defeat';
    const before = new Set(state.tally?.woundIdsAtStart ?? []);
    state.result = {
      outcome: 'defeat',
      turns: state.turn,
      xp: 0,
      loot: [],
      kills: [],
      woundsTaken: copy.body.wounds.filter((w) => !before.has(w.id)).map((w) => ({ ...w })),
      stressGained: copy.mind.stress - (state.tally?.stressAtStart ?? copy.mind.stress),
    };
    if (keep) events.push({ type: 'combatEnd', outcome: 'defeat', result: structuredClone(state.result) });
  }
  const result: FightResult = { outcome: state.outcome, turns: state.turn, hero: copy, result: state.result };
  if (keep) result.events = events;
  return result;
}

/** The next `count` actors in ATB order, for the turn-order strip. */
export function previewTurnOrder(state: CombatState, count: number): CombatantId[] {
  return turnOrder(state, Math.max(0, Math.floor(count)));
}

export function heroCombatant(state: CombatState): Combatant {
  return heroOf(state);
}

/** Living enemies, front rank first. */
export function livingEnemies(state: CombatState): Combatant[] {
  return living(state, 'enemy');
}

/** Skills the hero's current loadout grants (weapons by type, runes, tree, basics) — also for the tactics editor. */
export function availableSkills(hero: Hero): SkillSource[] {
  const cs = heroStats(hero, 100, undefined);
  const sources = skillSources(hero, cs.bonusSkills);
  // `berserker_heart`: you cannot flee or defend.
  if (cs.rules.includes('berserker_heart')) for (const s of sources) if (s.skillId === 'flee' || s.skillId === 'defend') s.usable = false;
  return sources;
}

/**
 * Can the hero cast this spell from a scroll / tome right now (GDD §6 requirements)? `state` omitted = outside
 * combat. contract-5, sealed slots: with `slot`, the answer is for the scroll prepared in that slot; without it,
 * for the hero's prepared copies of the spell in that form. A sealed slot (index ≥ the `scrollSlots` stat) fails
 * as `attribute`; without `slot` only when every prepared copy sits in a sealed slot (no copy prepared = the
 * spell's own requirements alone, as for an item still in the bags).
 */
export function checkSpellRequirements(hero: Hero, spellId: SpellId, form: SpellForm, state?: CombatState, slot?: number): RequirementCheck {
  const spell = getSpell(spellId);
  let view: CasterView;
  if (state) view = casterView(state, hero);
  else {
    const cs = heroStats(hero, 100, undefined);
    view = {
      attributes: cs.attributes,
      rules: cs.rules,
      blind: heroIsBlind(hero) && !cs.rules.includes('eldritch_sight'),
      stress: hero.mind.stress,
      torsoHp: hero.body.parts.torso.hp,
      corpse: false,
      scrollSlots: cs.stats.scrollSlots,
    };
  }
  const check = requirementCheck(hero, spell, form, view);
  let sealed: boolean;
  if (slot !== undefined) sealed = isSealedSlot(slot, view.scrollSlots);
  else {
    const baseId = `${form}_${spellId}`;
    const held = hero.inventory.scrolls.map((item, i) => (item?.baseId === baseId ? i : -1)).filter((i) => i >= 0);
    sealed = held.length > 0 && held.every((i) => isSealedSlot(i, view.scrollSlots));
  }
  if (!sealed) return check;
  return { ok: false, failed: check.failed.includes(SEALED_SLOT_REQUIREMENT) ? check.failed : [SEALED_SLOT_REQUIREMENT, ...check.failed] };
}

/**
 * contract-5: how many prepared scroll slots are open right now — the `scrollSlots` stat as the fight computes it
 * (wounds, buffs and conditional modifiers included), floored; slots with an index at or beyond it are sealed.
 * `state` omitted = outside combat (the hero's standing stats at full light, no run buffs).
 */
export function scrollSlotsNow(hero: Hero, state?: CombatState): number {
  const raw = state ? casterView(state, hero).scrollSlots : heroStats(hero, 100, undefined).stats.scrollSlots;
  return Math.max(0, Math.floor(raw + 1e-9));
}

/** Which tactic rule would fire now and what it would do (index −1 = fallback). For the tactics editor preview. */
export function evaluateTactics(state: CombatState, hero: Hero, tactics: readonly TacticRule[]): { index: number; action: TacticAction } {
  const d = decide(state, hero, tactics);
  return { index: d.index, action: d.rule && d.plan ? d.rule.do : planToAction(d.plan) };
}

// --- tactics outside a fight (contract-2) -----------------------------------------------------------------------

const OPS: readonly string[] = ['lt', 'lte', 'eq', 'gte', 'gt'];
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
const oneOf = (list: readonly (string | number)[], v: unknown): boolean => (typeof v === 'string' || typeof v === 'number') && list.includes(v);

function conditionError(c: TacticCondition): string | null {
  const any = c as unknown as Record<string, unknown>;
  const cmp = (): string | null => (!oneOf(OPS, any.op) ? 'unknown comparison' : !isNum(any.value) ? 'value is not a number' : null);
  switch (c.kind) {
    case 'always':
      return null;
    case 'selfHpPct':
    case 'selfEssencePct':
    case 'stress':
    case 'enemyCount':
    case 'light':
    case 'turn':
      return cmp();
    case 'selfPartHpPct':
      return !oneOf(BODY_PARTS, any.part) ? 'unknown body part' : cmp();
    case 'selfPartCondition':
      return !oneOf(BODY_PARTS, any.part) ? 'unknown body part' : !oneOf(['ok', 'mangled', 'severed'], any.condition) ? 'unknown part condition' : null;
    case 'selfStatus':
      return !oneOf(STATUSES, any.status) ? 'unknown status' : !isBool(any.present) ? 'present must be true or false' : null;
    case 'selfDeathsDoor':
    case 'selfBlind':
    case 'selfAffliction':
    case 'selfVirtue':
    case 'corpsePresent':
      return !isBool(any.present) ? 'present must be true or false' : null;
    case 'enemyTag':
      return !oneOf(CREATURE_TAGS, any.tag) ? 'unknown creature tag' : !isBool(any.present) ? 'present must be true or false' : null;
    case 'enemyTier':
      return !oneOf(ENEMY_TIERS, any.tier) ? 'unknown tier' : !isBool(any.present) ? 'present must be true or false' : null;
    case 'enemyIs':
      return !oneOf(CREATURES, any.id) ? 'unknown creature' : !isBool(any.present) ? 'present must be true or false' : null;
    case 'enemyAtRank':
      return !oneOf(RANKS, any.rank) ? 'rank must be 1–4' : !isBool(any.present) ? 'present must be true or false' : null;
    case 'enemyHpPct':
      return !oneOf(['any', 'all', 'target'], any.who) ? 'who must be any, all or target' : cmp();
    case 'enemyStatus':
      return !oneOf(['any', 'all', 'target'], any.who) ? 'who must be any, all or target' : !oneOf(STATUSES, any.status) ? 'unknown status' : !isBool(any.present) ? 'present must be true or false' : null;
    default:
      return `unknown condition "${String(any.kind)}"`;
  }
}

/**
 * contract-2: check tactic rules against the contract and the hero's loadout: unknown skill / spell / item ids
 * and malformed conditions are errors; a skill the current weapons do not grant, a spell that is not prepared or
 * a belt item that is not carried are warnings (the rule is skipped at runtime). Empty = fine.
 */
export function validateTactics(hero: Hero, tactics: readonly TacticRule[]): TacticProblem[] {
  const problems: TacticProblem[] = [];
  let sources: SkillSource[] | null = null;
  const have = (id: SkillId): SkillSource | undefined => {
    if (!sources) sources = availableSkills(hero);
    return sources.find((s) => s.skillId === id);
  };
  let slots: number | null = null;
  const scrollSlots = (): number => (slots ??= heroStats(hero, 100, undefined).stats.scrollSlots);
  const seen = new Set<string>();
  tactics.forEach((rule, index) => {
    const ruleId = typeof rule?.id === 'string' ? rule.id : '';
    const add = (severity: TacticProblem['severity'], message: string): void => {
      problems.push({ index, ruleId, severity, message });
    };
    if (!rule || typeof rule !== 'object' || !rule.do || !Array.isArray(rule.when)) {
      add('error', 'malformed rule');
      return;
    }
    if (!ruleId) add('error', 'rule has no id');
    else if (seen.has(ruleId)) add('error', `duplicate rule id "${ruleId}"`);
    seen.add(ruleId);
    for (const cond of rule.when) {
      const err = cond && typeof cond === 'object' ? conditionError(cond) : 'malformed condition';
      if (err) add('error', `condition ${String((cond as { kind?: unknown } | null)?.kind)}: ${err}`);
    }
    const action = rule.do;
    switch (action.kind) {
      case 'skill': {
        const skill = findSkill(action.skillId);
        if (!skill || skill.source === 'enemy') add('error', `unknown skill "${String(action.skillId)}"`);
        else {
          const src = have(skill.id);
          // ADR 0024: an improvised attack is the body's, granted once the weapon cannot be used: the rule waits.
          if (!src && isImprovised(skill.id)) add('info', `Waits until your weapon cannot be used (${skill.name} is what the body does then).`);
          else if (!src) add('warning', `${skill.name}: no equipped weapon grants it`);
          else if (!src.usable) add('warning', `${skill.name}: not usable right now (hand, ammo)`);
        }
        break;
      }
      case 'spell': {
        if (!(SPELLS as readonly string[]).includes(action.spellId)) add('error', `unknown spell "${String(action.spellId)}"`);
        else {
          const held = hero.inventory.scrolls.map((s, i) => (s && (s.baseId === `scroll_${action.spellId}` || s.baseId === `tome_${action.spellId}`) ? i : -1)).filter((i) => i >= 0);
          if (held.length === 0) add('info', `Waits until ${getSpell(action.spellId).name} is prepared (scroll or tome).`);
          else if (held.every((i) => isSealedSlot(i, scrollSlots()))) add('warning', `${getSpell(action.spellId).name}: its scroll slot is sealed`);
        }
        break;
      }
      case 'item': {
        if (!isItemBaseId(action.baseId)) add('error', `unknown item "${String(action.baseId)}"`);
        else if (!beltPlacements(hero).some((p) => p.item.baseId === action.baseId)) add('info', `Waits until you carry ${itemBaseName(action.baseId)} on the belt.`);
        break;
      }
      case 'defend':
      case 'flee':
        break;
      default:
        add('error', `unknown action "${String((action as { kind?: unknown }).kind)}"`);
    }
    if ('prefer' in action && action.prefer !== undefined && !oneOf(['front', 'back', 'lowestHp', 'highestHp', 'lowestHpPct', 'marked', 'elite', 'caster', 'random'], action.prefer)) {
      add('error', `unknown target preference "${String(action.prefer)}"`);
    }
  });
  return problems;
}

/**
 * contract-2: replace the hero's tactics outside a fight (character screen editor). Rejects lists with errors
 * (`invalid`); warnings are allowed. In a fight use the `setTactics` command instead.
 */
export function setTactics(hero: Hero, tactics: TacticRule[]): Result {
  const errors = validateTactics(hero, tactics).filter((p) => p.severity === 'error');
  if (errors.length > 0) return { ok: false, reason: 'invalid', message: errors.map((e) => `rule ${e.index + 1}: ${e.message}`).join('; ') };
  hero.tactics = cloneTactics(tactics);
  return { ok: true, value: undefined };
}

/** Flee chance in percent right now (0 when fleeing is impossible). */
export function fleeChance(state: CombatState, hero: Hero): number {
  return fleeChanceNow(state, hero);
}

// --- light -----------------------------------------------------------------------------------------------------

/**
 * The light a fight is fought in (0..100): the torch meter `state.light` plus the hero's `lightBonus` (a lantern,
 * a held torch). Bands, darkness stress, enemy bonuses and loot all follow this value, not the raw meter.
 */
export function fightLight(state: CombatState): { raw: number; bonus: number; effective: number; band: LightBand } {
  const effective = effectiveLight(state);
  return { raw: state.light, bonus: heroOf(state).stats.lightBonus ?? 0, effective, band: lightBandOf(effective) };
}

/** The light the fight is fought at: `state.light` plus the hero's `lightBonus`, clamped to 0..100 (see `fightLight`). */
export { effectiveLight } from './fight';

// --- R5: the dark loses patience --------------------------------------------------------------------------------

/**
 * How far a fight has escalated (rulings #709, #939), for the HUD: from the hero's `startsAtTurn`-th own turn (it
 * depends on the fight: standard 10, elite 13, boss 15; `ESCALATION_START`) every packet of HP damage from either
 * side is raised by `damageBonus` (0.25 = +25%, one more step per hero turn), and a hero at Death's Door refuses
 * a deathblow 10 points less often per step. `regenStopped`: CREATURES no longer heal or regenerate; what the
 * hero does for himself (vials, spells, his own `regen`) still works. `heroTurn` is the hero turn in progress or
 * about to start (1-based). The engine says a log line on the turn it begins; there is no event for it.
 */
export function escalation(state: CombatState): { active: boolean; damageBonus: number; startsAtTurn: number; heroTurn: number; regenStopped: boolean } {
  const e = escalationOf(state);
  return { active: e.active, damageBonus: e.damageBonus, startsAtTurn: e.startsAtTurn, heroTurn: (state.combatants[0]?.turns ?? 0) + 1, regenStopped: e.active };
}

// --- post-MVP hirelings (ADR 0030) --------------------------------------------------------------------------------

export { companyReport } from './company';
export type { CompanyReport } from './company';
export { buildHireling, companyAnswerPct, companyHardening, hirelingMaxHp, hirelingPartMaxHp } from './create';
export { BACK_RANK_MELEE, COMPANY_BOSS_BACK_SHARE, COMPANY_ENEMY_HP_PCT, COMPANY_LEVEL_STEP, COMPANY_OUT_OF_DEPTH_MIN, COMPANY_STACK, HERO_STRESS_HIRELING_FELL, HIRELING_BROKEN, HIRELING_STRESS } from './tuning';

// --- descriptions for tooltips ----------------------------------------------------------------------------------

export { describeSkill, describeSpell } from './describe';
// ADR 0024: what a body without a usable weapon still does (renderers and the UI may ask).
export { improvisedSkills, isDisarmed, mainGrip, oneArmFor } from './improvised';
export { OFF_HAND_GRIP, ONE_ARM_GRIP } from './tuning';
/** The hero level a depth is tuned for (ruling #958); defined once, in data/enemies. */
export { tunedLevel } from '../../data/enemies';
/** ADR 0029: the phases a boss of a level has (`BossPhaseDef.minLevel`), for plates that mark where the next form waits. */
export { phasesAt } from './damage';
export type { ActionDescription, DescriptionLine } from './describe';
