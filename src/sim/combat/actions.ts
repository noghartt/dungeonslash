/**
 * Carrying out actions: the hero's plans (skills, prepared spells, belt items, flee), queued player commands,
 * affliction behaviour, and creature turns.
 */
import type { CreaturePartId, ImprovisedSkillId, ItemBaseId, SpellRequirementKind } from '../../data/ids';
import { IMPROVISED_RULES, getSkill } from '../../data/skills';
import { getSpell } from '../../data/spells';
import type { BodyAnim, CombatCommand, CombatEventOf, Combatant, FailReason, Hero, SkillDef } from '../types';
import { inflict, stressHeroBy } from './damage';
import { applyStatus, fireTriggers, runAction, setRiposteProvider, skillAction } from './effects';
import { creatureLimb, gripPenalty, heroBodyAnim, isImprovised } from './improvised';
import type { ActionDef, WeaponCtx } from './effects';
import { foeImprovisedMult, intendedPlan, isFoeImprovised } from './enemy-ai';
import { byId, emit, heroOf, isHero, partOf, roll } from './fight';
import type { Fight } from './fight';
import { afflictionDef, beltPlacements, itemBase, itemWorn, spendBeltItem } from './peers';
import { WORN_DAMAGE_MULT } from '../../data/items';
import { wearHeroItem } from './wear';
import { WEAR } from '../../data/items';
import * as P from './prose';
import { fill, say, sayRaw } from './prose';
import { hasRule } from './stats';
import { heroBonusSkills } from './create';
import {
  costPaid,
  decide,
  fleeChance,
  planFallback,
  planIsHealing,
  planItem,
  planSkill,
  noRoomToSummon,
  planSpell,
  preferTarget,
  spellCooldownKey,
  skillSources,
  spellCost,
  weaponFor,
  weaponItemFor,
} from './tactics';
import type { Plan, SkillSource } from './tactics';
import { BACK_RANK_MELEE, IMPROVISED_LEVEL_STEP, STRESS } from './tuning';

// --- helpers ----------------------------------------------------------------------------------------------------

/** Final receivers of a plan: `all` = every candidate, `random` = `count` rolls, `single` = by preference. */
function resolveTargets(f: Fight, plan: Exclude<Plan, { kind: 'flee' }>): Combatant[] {
  const spec = plan.kind === 'skill' ? plan.skill.target : plan.kind === 'spell' ? plan.spell.target : plan.spec;
  const pool = plan.candidates.filter((c) => c.alive);
  if (pool.length === 0) return [];
  if (spec.side === 'self') return [pool[0] as Combatant];
  if (spec.scope === 'all') return pool;
  if (spec.scope === 'random') {
    const out: Combatant[] = [];
    const count = Math.max(1, spec.count ?? 1);
    for (let i = 0; i < count; i++) out.push(pool.length === 1 ? (pool[0] as Combatant) : f.rng.pick(pool));
    return out;
  }
  if (plan.chosen && pool.includes(plan.chosen)) return [plan.chosen];
  if (plan.prefer === 'random' && pool.length > 1) return [f.rng.pick(pool)];
  const t = preferTarget(pool, plan.prefer);
  return t ? [t] : [];
}

const uniqueIds = (targets: readonly Combatant[]): string[] => [...new Set(targets.map((t) => t.id))];

/** Does the action tell its own story through hits (HP damage on others)? Otherwise its line is said once. */
function hasHitProse(action: ActionDef): boolean {
  if (action.target.side === 'self') return false;
  return action.effects.some((e) => e.kind === 'damage' && e.damageType !== 'stress' && e.to !== 'self');
}

function payEssence(f: Fight, c: Combatant, amount: number): void {
  if (amount <= 0) return;
  c.essence = Math.max(0, c.essence - amount);
  if (isHero(c)) f.hero.essence = c.essence;
  emit(f, { type: 'essence', target: c.id, delta: -amount, essence: c.essence });
}

/** Blood cost: HP from the torso, never lethal, no wounds. */
function payBlood(f: Fight, c: Combatant, amount: number): void {
  if (amount <= 0) return;
  const torso = partOf(c, 'torso');
  if (!torso) return;
  say(f, 'info', P.SPELL.blood);
  inflict(f, { target: c, amount, damageType: 'slash', part: torso, crit: false, source: 'cost', raw: true, noInjuries: true, noDeathblow: true });
}

function setCooldown(c: Combatant, id: string, turns: number | undefined): void {
  // Counted down at the start of each own turn: N + 1 now means N turns must pass.
  if (turns && turns > 0) c.cooldowns[id] = turns + 1;
}

function spendAmmo(f: Fight, baseId: ItemBaseId, count: number): void {
  let left = count;
  for (const p of beltPlacements(f.hero).slice()) {
    if (left <= 0) break;
    if (p.item.baseId !== baseId) continue;
    while (left > 0 && p.item.stack > 0) {
      const stackLeft = spendBeltItem(f.hero, p.item);
      left -= 1;
      emit(f, { type: 'itemConsumed', itemId: p.item.id, baseId, reason: 'ammo', stackLeft });
      if (stackLeft === 0) break;
    }
  }
}

// --- the hero's actions -----------------------------------------------------------------------------------------

type ActionSource = CombatEventOf<'skillUsed'>['source'];

/** How a skill is used this time (ADR 0024): the body animation, an off-hand grip's penalty, improvised scaling. */
interface SkillUse {
  bodyAnim?: BodyAnim | undefined;
  limb?: CreaturePartId | undefined;
  /** Added to the skill's accuracy (an off-hand grip). */
  accuracy?: number;
  /** Multiplies every damage amount (an off-hand grip; improvised attacks by level). */
  damageMult?: number;
}

function useSkill(f: Fight, actor: Combatant, skill: SkillDef, targets: Combatant[], source: ActionSource, weapon: WeaponCtx | undefined, use: SkillUse = {}): void {
  const ev: CombatEventOf<'skillUsed'> = { type: 'skillUsed', actor: actor.id, skillId: skill.id, targets: uniqueIds(targets), anim: skill.anim, source };
  if (skill.sfx) ev.sfx = skill.sfx;
  if (use.bodyAnim) ev.bodyAnim = use.bodyAnim;
  if (use.limb) ev.limb = use.limb;
  emit(f, ev);
  const cost = costPaid(skill.cost, hasRule(actor, 'blood_magic'));
  if (cost.essence) payEssence(f, actor, cost.essence);
  if (cost.hp) payBlood(f, actor, cost.hp);
  setCooldown(actor, skill.id, cost.cooldown);
  let action = skillAction(skill);
  if (use.accuracy && action.accuracy !== undefined) action = { ...action, accuracy: Math.max(1, action.accuracy + use.accuracy) };
  if (use.damageMult !== undefined && use.damageMult !== 1) action = { ...action, damageMult: use.damageMult };
  if (!hasHitProse(action) && skill.log && skill.log.length > 0) say(f, 'info', skill.log, { actor, target: targets[0] });
  const result = runAction(f, actor, action, targets, 'skill', weapon);
  if (isHero(actor) && isImprovised(skill.id) && result.hits > 0 && actor.alive) recoil(f, actor, skill.id, use.limb);
}

/** The price of an improvised blow that landed (ADR 0024): the stump opens, the head rings. Rolled once. */
function recoil(f: Fight, actor: Combatant, id: ImprovisedSkillId, limb: CreaturePartId | undefined): void {
  const r = IMPROVISED_RULES[id].recoil;
  if (!r || !roll(f, r.chance)) return;
  const part = (limb && partOf(actor, limb)) || partOf(actor, 'torso');
  if (!part) return;
  if (r.bleed) {
    say(f, 'wound', P.RECOIL.stump);
    applyStatus(f, undefined, actor, { status: 'bleed', severity: 'light', duration: 3, part: part.id });
  }
  if (r.damage) {
    // Never below 1 HP, no wounds, no deathblow: a headbutt does not open Death's Door by itself.
    const amount = Math.min(f.rng.int(r.damage[0], r.damage[1]), Math.floor(part.hp) - 1);
    if (amount <= 0) return;
    say(f, 'wound', P.RECOIL.head);
    inflict(f, { actor, target: actor, amount, damageType: 'blunt', part, crit: false, source: 'cost', raw: true, noInjuries: true, noDeathblow: true });
  }
}

/** The hero's skill as it is used now: off-hand grip, improvised scaling, the body animation and limb. */
function heroUse(f: Fight, actor: Combatant, skill: SkillDef, src: SkillSource): SkillUse {
  const use: SkillUse = {};
  const body = heroBodyAnim(f.hero, skill.id, skill.bodyAnim, src.grip);
  if (body) {
    use.bodyAnim = body.bodyAnim;
    use.limb = body.limb;
  }
  const penalty = gripPenalty(src.grip);
  if (penalty) {
    use.accuracy = penalty.accuracy;
    use.damageMult = penalty.damageMult;
  } else if (isImprovised(skill.id)) use.damageMult = 1 + IMPROVISED_LEVEL_STEP * Math.max(0, actor.level - 1);
  // ADR 0030: from rank 3 or 4 of the party a melee blow reaches past two fighters' shoulders
  if (actor.rank >= BACK_RANK_MELEE.fromRank && skillAction(skill).melee) {
    use.accuracy = (use.accuracy ?? 0) + BACK_RANK_MELEE.accuracy;
    use.damageMult = (use.damageMult ?? 1) * BACK_RANK_MELEE.damageMult;
  }
  // post-MVP durability (ADR 0031): a worn weapon hits softer (the same item that rolls the damage and wears).
  const item = weaponItemFor(f.hero, src);
  if (item && itemWorn(item)) use.damageMult = (use.damageMult ?? 1) * WORN_DAMAGE_MULT;
  return use;
}

function attemptFlee(f: Fight, actor: Combatant, source: ActionSource): void {
  const chance = fleeChance(f.state, f.hero);
  if (f.state.tally) f.state.tally.fleeAttempts += 1;
  const success = roll(f, chance / 100);
  emit(f, { type: 'skillUsed', actor: actor.id, skillId: 'flee', targets: [actor.id], anim: 'flee', sfx: 'footsteps_stone', source });
  emit(f, { type: 'fleeAttempt', actor: actor.id, chance, success });
  if (success) {
    say(f, 'info', P.FLEE.success);
    f.state.outcome = 'fled';
    return;
  }
  emit(f, { type: 'turnSkipped', actor: actor.id, reason: 'fleeFailed' });
  say(f, 'stress', P.SKIPPED.fleeFailed.hero);
  stressHeroBy(f, STRESS.fleeFailed, 'fleeFailed');
}

function castSpell(f: Fight, actor: Combatant, plan: Extract<Plan, { kind: 'spell' }>): void {
  const { spell, form, item, slot } = plan;
  const targets = resolveTargets(f, plan);
  const cost = spellCost(spell, form, hasRule(actor, 'blood_magic'));
  let chargesLeft: number | undefined;
  if (form === 'scroll') {
    item.charges = Math.max(0, (item.charges ?? 1) - 1);
    chargesLeft = item.charges;
  }
  const ev: CombatEventOf<'spellCast'> = { type: 'spellCast', actor: actor.id, spellId: spell.id, form, itemId: item.id, slot, targets: uniqueIds(targets), anim: spell.anim };
  if (spell.sfx) ev.sfx = spell.sfx;
  if (chargesLeft !== undefined) ev.chargesLeft = chargesLeft;
  emit(f, ev);
  if (cost.essence) payEssence(f, actor, cost.essence);
  if (cost.hp) payBlood(f, actor, cost.hp);
  if (form === 'tome') setCooldown(actor, spellCooldownKey(spell.id), cost.cooldown);
  const action: ActionDef = {
    name: spell.name,
    target: spell.target,
    accuracy: spell.accuracy,
    effects: spell.effects,
    tags: spell.tags,
    log: spell.log,
    kind: 'spell',
    melee: false,
  };
  if (!hasHitProse(action) && spell.log && spell.log.length > 0) say(f, 'info', spell.log, { actor, target: targets[0] });
  if (actor.alive) runAction(f, actor, action, targets, 'spell');
  if (form === 'scroll' && chargesLeft === 0) {
    f.hero.inventory.scrolls[slot] = null;
    emit(f, { type: 'itemConsumed', itemId: item.id, baseId: item.baseId, reason: 'crumbled', stackLeft: 0 });
    say(f, 'info', P.SPELL.crumble);
  }
  if (actor.alive) fireTriggers(f, actor, 'spellCast');
}

function useItem(f: Fight, actor: Combatant, plan: Extract<Plan, { kind: 'item' }>): void {
  const { item, base, slot } = plan;
  const use = base.consumable;
  if (!use) return;
  const targets = resolveTargets(f, plan);
  const ev: CombatEventOf<'itemUsed'> = { type: 'itemUsed', actor: actor.id, itemId: item.id, baseId: item.baseId, slot, targets: uniqueIds(targets) };
  if (use.sfx) ev.sfx = use.sfx;
  emit(f, ev);
  // A unit with several uses keeps the count in `charges`; the stack shrinks when a unit is used up.
  const uses = Math.max(1, use.uses ?? 1);
  let stackLeft = item.stack;
  if (uses > 1) {
    const left = (item.charges ?? uses) - 1;
    if (left > 0) item.charges = left;
    else {
      delete item.charges;
      stackLeft = spendBeltItem(f.hero, item);
    }
  } else stackLeft = spendBeltItem(f.hero, item);
  emit(f, { type: 'itemConsumed', itemId: item.id, baseId: item.baseId, reason: 'used', stackLeft });

  const hostile = plan.spec.side === 'enemy';
  const heals = use.effects.some((e) => e.kind === 'heal');
  const pool = hostile ? P.ITEM_USE.throwAt : heals ? P.ITEM_USE.heal : P.ITEM_USE.generic;
  say(f, heals ? 'heal' : 'info', pool, { actor, name: base.name.toLowerCase() });
  const action: ActionDef = { name: base.name, target: plan.spec, effects: use.effects, tags: base.tags, kind: 'item', melee: false, itemBaseId: item.baseId };
  runAction(f, actor, action, targets, 'item');
}

/** Carry out a hero plan. */
export function executePlan(f: Fight, actor: Combatant, plan: Plan, source: ActionSource): void {
  switch (plan.kind) {
    case 'flee':
      attemptFlee(f, actor, source);
      return;
    case 'skill': {
      const targets = resolveTargets(f, plan);
      const ammo = plan.skill.cost?.ammo;
      if (ammo) {
        const eq = f.hero.inventory.equipment;
        const holder = plan.src.itemId === eq.offHand?.id ? eq.offHand : plan.src.itemId === eq.mainHand?.id ? eq.mainHand : null;
        spendAmmo(f, (holder && itemBase(holder).weapon?.ammo) || ammo.baseId, ammo.count);
      }
      useSkill(f, actor, plan.skill, targets, source, weaponFor(f.hero, plan.src), heroUse(f, actor, plan.skill, plan.src));
      // post-MVP durability (ADR 0031): the item the skill came from takes the wear (a firearm per shot).
      if (actor.alive) wearHeroItem(f, weaponItemFor(f.hero, plan.src), WEAR.use);
      return;
    }
    case 'spell':
      castSpell(f, actor, plan);
      return;
    case 'item':
      useItem(f, actor, plan);
      return;
    default:
      return;
  }
}

// The hero ripostes with the plain attack of the main-hand weapon (or bare hands).
setRiposteProvider((f) => {
  const sources = skillSources(f.hero, heroBonusSkills(f.state, f.hero));
  let best: { skill: SkillDef; src: (typeof sources)[number] } | null = null;
  for (const src of sources) {
    if (!src.usable || src.from === 'offHand') continue;
    const skill = getSkill(src.skillId);
    if (skill.accuracy === undefined || skill.target.side !== 'enemy' || skill.cost?.cooldown || skill.cost?.ammo || skill.cost?.essence) continue;
    if (!best || (skill.priority ?? 0) > (best.skill.priority ?? 0)) best = { skill, src };
  }
  if (!best) return null;
  const weapon = weaponFor(f.hero, best.src);
  let base = skillAction(best.skill);
  const use = heroUse(f, heroOf(f.state), best.skill, best.src);
  if (use.accuracy && base.accuracy !== undefined) base = { ...base, accuracy: Math.max(1, base.accuracy + use.accuracy) };
  if (use.damageMult !== undefined && use.damageMult !== 1) base = { ...base, damageMult: use.damageMult };
  // post-MVP durability (ADR 0031): a weapon counter wears that weapon once (body attacks wear nothing)
  const held = weaponItemFor(f.hero, best.src);
  if (weapon) return held ? { action: { ...base, target: { ...base.target, scope: 'single' } }, weapon, itemId: held.id } : { action: { ...base, target: { ...base.target, scope: 'single' } }, weapon };
  return { action: base };
});

// --- commands ---------------------------------------------------------------------------------------------------

function reject(f: Fight, command: CombatCommand, reason: FailReason): void {
  emit(f, { type: 'commandRejected', command, reason });
}

function withChosen<T extends Exclude<Plan, { kind: 'flee' }>>(f: Fight, plan: T, target: string | undefined): T {
  if (!target) return plan;
  const chosen = byId(f.state, target);
  if (chosen && plan.candidates.includes(chosen)) plan.chosen = chosen;
  return plan;
}

/**
 * Take the oldest queued action command and turn it into a plan. Commands that cannot be carried out are
 * rejected (with the reason) and the next one is tried; with none left the tactics decide.
 */
function planFromQueue(f: Fight): Plan | null {
  const queue = f.state.queue;
  while (queue.length > 0) {
    const cmd = queue.shift() as CombatCommand;
    if (cmd.kind === 'flee') {
      if (fleeChance(f.state, f.hero) > 0) return { kind: 'flee' };
      reject(f, cmd, 'cannot_flee');
    } else if (cmd.kind === 'useBeltItem') {
      const p = planItem(f.state, f.hero, { slot: cmd.slot }, 'front', [], false);
      if (typeof p !== 'string' && p.kind === 'item') return withChosen(f, p, cmd.target);
      reject(f, cmd, typeof p === 'string' && p === 'invalid' ? 'invalid' : 'unavailable');
    } else if (cmd.kind === 'castScroll') {
      const item = f.hero.inventory.scrolls[cmd.slot];
      const spellId = item ? (item.baseId.replace(/^(scroll|tome)_/, '') as Parameters<typeof planSpell>[2]) : undefined;
      if (!item || !spellId) {
        reject(f, cmd, 'not_found');
        continue;
      }
      const p = planSpell(f.state, f.hero, spellId, 'front', [], false, cmd.slot);
      if (!('failure' in p) && p.kind === 'spell') return withChosen(f, p, cmd.target);
      const failed: SpellRequirementKind[] = 'failure' in p ? p.failed : [];
      // ADR 0030: refused for want of a place in the line (nothing was spent): say why
      if (failed.length === 0 && noRoomToSummon(f.state, getSpell(spellId).effects)) say(f, 'info', P.COMPANY.noRoom);
      if (failed.length > 0) {
        emit(f, { type: 'spellFailed', actor: heroOf(f.state).id, spellId, failed });
        sayRaw(f, 'info', fill(P.SPELL.failed[0] as string, { name: failed.join(', ') }));
      }
      reject(f, cmd, failed.includes('sight') ? 'blind' : failed.length > 0 ? 'requirements' : 'unavailable');
    }
    // setTactics / cancel never sit in the queue (applied by `command`).
  }
  return null;
}

// --- afflictions ------------------------------------------------------------------------------------------------

type ActOut = ReturnType<typeof afflictionDef>['actOut'][number];

/** The afflicted mind acting on its own (GDD §4.3). Returns true when the turn is used up. */
function actOut(f: Fight, hero: Hero, actor: Combatant, plan: Plan | null): { done: boolean; plan: Plan | null; source: ActionSource } {
  const id = hero.mind.affliction;
  const keep = { done: false, plan, source: 'tactic' as ActionSource };
  if (!id) return keep;
  const def = afflictionDef(id);
  if (def.actOut.length === 0 || !roll(f, def.actOutChance)) return keep;
  const what: ActOut = def.actOut.length === 1 ? (def.actOut[0] as ActOut) : f.rng.pick(def.actOut);
  const bark = (): void => {
    if (def.barks.length > 0) sayRaw(f, 'stress', `"${def.barks[f.out.length % def.barks.length] as string}"`);
  };
  switch (what) {
    case 'skipTurn':
      bark();
      emit(f, { type: 'turnSkipped', actor: actor.id, reason: 'affliction' });
      say(f, 'stress', P.ACT_OUT.skipTurn);
      return { done: true, plan: null, source: 'affliction' };
    case 'refuseHeal':
      if (!plan || !planIsHealing(plan)) return keep;
      bark();
      emit(f, { type: 'turnSkipped', actor: actor.id, reason: 'affliction' });
      say(f, 'stress', P.ACT_OUT.refuseHeal);
      return { done: true, plan: null, source: 'affliction' };
    case 'refuseItem':
      if (!plan || plan.kind !== 'item') return keep;
      bark();
      emit(f, { type: 'turnSkipped', actor: actor.id, reason: 'affliction' });
      say(f, 'stress', P.ACT_OUT.refuseItem);
      return { done: true, plan: null, source: 'affliction' };
    case 'flee': {
      if (fleeChance(f.state, hero) <= 0) return keep;
      bark();
      say(f, 'stress', P.ACT_OUT.flee);
      return { done: false, plan: { kind: 'flee' }, source: 'affliction' };
    }
    case 'attackSelf': {
      bark();
      say(f, 'stress', P.ACT_OUT.attackSelf);
      const sources = skillSources(hero, heroBonusSkills(f.state, hero));
      const src = sources.find((s) => s.usable && (s.from === 'mainHand' || s.skillId === 'unarmed_strike'));
      const weapon = src ? weaponFor(hero, src) : undefined;
      const amount = weapon && weapon.damage[1] > 0 ? f.rng.int(weapon.damage[0], weapon.damage[1]) * 0.5 : f.rng.int(2, 4);
      const limbs = actor.parts.filter((p) => p.role !== 'head' && p.condition === 'ok');
      const part = limbs.length > 0 ? f.rng.pick(limbs) : (partOf(actor, 'torso') ?? (actor.parts[0] as Combatant['parts'][number]));
      emit(f, { type: 'skillUsed', actor: actor.id, skillId: 'unarmed_strike', targets: [actor.id], anim: 'stab', source: 'affliction' });
      emit(f, { type: 'hit', actor: actor.id, target: actor.id, part: part.id, crit: false });
      inflict(f, { actor, target: actor, amount: Math.max(1, amount), damageType: weapon?.damageType ?? 'blunt', part, crit: false, source: 'skill', raw: true, noInjuries: true });
      return { done: true, plan: null, source: 'affliction' };
    }
    case 'randomSkill': {
      const options: Plan[] = [];
      for (const src of skillSources(hero, heroBonusSkills(f.state, hero))) {
        const skill = getSkill(src.skillId);
        if (skill.target.side !== 'enemy') continue;
        const p = planSkill(f.state, hero, src.skillId, 'random', [], false);
        if (typeof p !== 'string') options.push(p);
      }
      if (options.length === 0) return keep;
      bark();
      say(f, 'stress', P.ACT_OUT.randomSkill);
      return { done: false, plan: options.length === 1 ? (options[0] as Plan) : f.rng.pick(options), source: 'affliction' };
    }
    default:
      return keep;
  }
}

// --- turns ------------------------------------------------------------------------------------------------------

/** The hero's action: queued command → tactics → fallback, with the affliction having its say. */
export function heroTurn(f: Fight, actor: Combatant): void {
  const hero = f.hero;
  let source: ActionSource = 'command';
  let plan = planFromQueue(f);
  if (!plan) {
    const d = decide(f.state, hero, f.state.tactics);
    emit(f, { type: 'tacticMatched', ruleId: d.rule ? d.rule.id : null, index: d.index });
    plan = d.plan;
    source = d.index >= 0 ? 'tactic' : 'fallback';
  }
  const mind = actOut(f, hero, actor, plan);
  if (mind.done) return;
  if (mind.source === 'affliction') {
    plan = mind.plan;
    source = 'affliction';
  }
  if (!plan) plan = planFallback(f.state, hero);
  if (!plan) {
    emit(f, { type: 'turnSkipped', actor: actor.id, reason: 'noAction' });
    say(f, 'info', P.SKIPPED.noAction.hero);
    return;
  }
  executePlan(f, actor, plan, source);
}

/** A creature's action: its announced intent when still possible, else a new choice. */
export function creatureTurn(f: Fight, actor: Combatant): void {
  const plan = intendedPlan(f, actor);
  if (!plan) {
    emit(f, { type: 'turnSkipped', actor: actor.id, reason: 'noAction' });
    say(f, 'info', P.SKIPPED.noAction.foe, { actor });
    return;
  }
  const use: SkillUse = {};
  if (plan.skill.bodyAnim) {
    use.bodyAnim = plan.skill.bodyAnim;
    use.limb = creatureLimb(actor, plan.skill.bodyAnim);
  }
  if (isFoeImprovised(plan.skill.id)) use.damageMult = foeImprovisedMult(actor, plan.skill);
  useSkill(f, actor, plan.skill, plan.targets, 'ai', undefined, use);
}

