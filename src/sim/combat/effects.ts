/**
 * Effects: the verbs of skills, spells, consumables and triggers applied inside a fight, the attack roll around
 * them, statuses, ripostes and triggered effects. Rules: docs/systems/combat.md.
 */
import { clamp } from '../../core/math';
import { PHYSICAL_DAMAGE_TYPES, RESIST_STAT } from '../../data/ids';
import type { BodyPartId, CreaturePartId, DamageType, ItemBaseId, Rank, StatusId, TagId, WeaponType } from '../../data/ids';
import { getEnemy } from '../../data/enemies';
import { BLEED_POTENCY, NEGATIVE_STATUSES, STATUS_DEFAULT_POTENCY, getSkill, getStatusDef } from '../../data/skills';
import { ATB_GAUGE_MAX } from '../types';
import type {
  Amount,
  CombatEventOf,
  Combatant,
  CombatantPart,
  Effect,
  IntRange,
  SkillDef,
  StatusInstance,
  TargetSpec,
  TriggerEvent,
} from '../types';
import { buildCreature, closeRanks, freeEnemyRanks, refreshHero, syncHeroBody } from './create';
import { falter, heal, inflict, kill, pickPart, reportHeroWounds, stressHeroBy, stressHireling } from './damage';
import { chooseIntent, disabledSkills } from './enemy-ai';
import { defOf, emit, emitExpired, escalationOf, hpPct, isHero, isHireling, living, partOf, roll } from './fight';
import type { Fight } from './fight';
import { treatHeroWound, woundChance, woundHero } from './peers';
import * as P from './prose';
import { say } from './prose';
import { conditionHolds, effStat, hasRule, resistOf, triggersOf } from './stats';
import type { StatCond } from './stats';
import { wearFromUse, wearGearEffect } from './wear';
import {
  DEFAULT_BUFF_TURNS,
  ELEMENT_RIDER_SHARE,
  HIRELING_STRESS,
  HIT_MAX,
  HIT_MIN,
  MIN_DAMAGE_MULT,
  STRESS,
  STUN_IMMUNITY_KEY,
  STUN_TIER_FACTOR,
} from './tuning';
import { PARTY_MAX } from '../../data/ids';

/** The weapon behind an action: its damage roll and type, plus the elements riding on it (runes, oil). */
export interface WeaponCtx {
  damage: IntRange;
  damageType: DamageType;
  type?: WeaponType;
  riders: DamageType[];
}

/** Anything that can be "used": a skill, a spell or a consumable, reduced to what resolution needs. */
export interface ActionDef {
  name: string;
  target: TargetSpec;
  accuracy?: number | undefined;
  critBonus?: number | undefined;
  calledShot?: SkillDef['calledShot'] | undefined;
  effects: readonly Effect[];
  tags?: readonly TagId[] | undefined;
  log?: readonly string[] | undefined;
  /** Default scaling of amounts and whether damage can crit by default. */
  kind: 'skill' | 'spell' | 'item';
  melee: boolean;
  /** Multiplies every damage amount (ripostes strike at a share of the weapon). */
  damageMult?: number;
  /** For `treatWound`. */
  itemBaseId?: ItemBaseId;
  /** ADR 0024: done without a weapon (improvised attacks, bare hands): a miss is told differently. */
  bare?: boolean;
}

const MELEE_ANIMS: ReadonlySet<string> = new Set(['swing_light', 'swing_heavy', 'thrust', 'stab', 'bite', 'claw', 'slam']);
const isPhysicalType = (t: DamageType): boolean => (PHYSICAL_DAMAGE_TYPES as readonly string[]).includes(t);

export function skillAction(skill: SkillDef): ActionDef {
  return {
    name: skill.name,
    target: skill.target,
    accuracy: skill.accuracy,
    critBonus: skill.critBonus,
    calledShot: skill.calledShot,
    effects: skill.effects,
    tags: skill.tags,
    log: skill.log,
    kind: 'skill',
    melee: MELEE_ANIMS.has(skill.anim),
    ...(skill.bodyAnim && skill.bodyAnim !== 'off_hand' ? { bare: true } : skill.id === 'unarmed_strike' ? { bare: true } : {}),
  };
}

// --- amounts ----------------------------------------------------------------------------------------------------

/**
 * Roll an `Amount`. `cond` is the context of the action (damage type, the other combatant, weapon type, skill
 * tags), so conditional `physDamage` / `spellPower` modifiers ("+25% spell power with blood spells") apply.
 */
function rollAmount(f: Fight, amount: Amount, actor: Combatant | undefined, receiver: Combatant, weapon: WeaponCtx | undefined, kind: ActionDef['kind'], cond?: StatCond): number {
  let value = amount.min >= amount.max ? amount.min : f.rng.int(amount.min, amount.max);
  if (amount.weapon && weapon && weapon.damage[1] > 0) value += f.rng.int(weapon.damage[0], weapon.damage[1]) * amount.weapon;
  if (amount.attr && actor) {
    for (const [attr, per] of Object.entries(amount.attr)) {
      value += (actor.attributes?.[attr as keyof NonNullable<Combatant['attributes']>] ?? 10) * (per ?? 0);
    }
  }
  if (amount.pctMaxHp) value += (receiver.maxHp * amount.pctMaxHp) / 100;
  const scale = amount.scale ?? (kind === 'skill' ? 'phys' : kind === 'spell' ? 'spell' : 'none');
  if (actor) {
    if (scale === 'phys') value *= Math.max(0, 1 + effStat(f.state, actor, 'physDamage', cond) / 100);
    else if (scale === 'spell') value *= Math.max(0, 1 + effStat(f.state, actor, 'spellPower', cond) / 100);
  }
  return value;
}

/** The context an action gives to conditional modifiers. */
function actionCond(action: ActionDef, other: Combatant | undefined, weapon: WeaponCtx | undefined, damageType?: DamageType): StatCond {
  const cond: StatCond = {};
  if (damageType) cond.damageType = damageType;
  if (other) cond.other = other;
  if (weapon?.type) cond.weaponType = weapon.type;
  if (action.tags) cond.skillTags = action.tags;
  return cond;
}

// --- statuses ---------------------------------------------------------------------------------------------------

export interface StatusSpec {
  status: StatusId;
  duration: number;
  potency?: number | undefined;
  stacks?: number | undefined;
  severity?: StatusInstance['severity'];
  part?: CreaturePartId | undefined;
}

/**
 * Try to put a status on a target. The skill's own `chance` was rolled by the caller; here the target RESISTS:
 * the status's resist stat (bleed, blight, fire…), tier resistance and immunity after a stun. The applier's
 * `statusChance` works against the resistance.
 */
export function applyStatus(f: Fight, actor: Combatant | undefined, target: Combatant, spec: StatusSpec): boolean {
  if (!target.alive) return false;
  // R5: once the dark has lost patience nothing regenerates, so the status does not take hold either.
  if (spec.status === 'regen' && !isHero(target) && escalationOf(f.state).active) {
    const ev: CombatEventOf<'statusResisted'> = { type: 'statusResisted', target: target.id, status: spec.status };
    if (actor) ev.actor = actor.id;
    emit(f, ev);
    return false;
  }
  const def = getStatusDef(spec.status);
  const hostile = !def.positive && !!actor && actor.side !== target.side;
  if (!def.positive) {
    let resist = 0;
    if (def.resist) resist = resistOf(f.state, target, RESIST_STAT[def.resist]) / 100;
    let chance = 1 - Math.max(0, resist);
    if (spec.status === 'stun') {
      chance *= STUN_TIER_FACTOR[target.tier];
      if ((target.cooldowns[STUN_IMMUNITY_KEY] ?? 0) > 0) chance = 0;
    }
    if (hostile && actor && chance < 1 && chance > 0) chance = Math.min(1, chance + effStat(f.state, actor, 'statusChance') / 100);
    if (!roll(f, chance)) {
      const ev: CombatEventOf<'statusResisted'> = { type: 'statusResisted', target: target.id, status: spec.status };
      if (actor) ev.actor = actor.id;
      emit(f, ev);
      // The immune (bones do not bleed) resist without comment; a real save is worth a line.
      if (chance > 0) say(f, 'status', P.voiceOf(target, P.STATUS_RESISTED), { target });
      return false;
    }
  }
  const severity = spec.status === 'bleed' ? (spec.severity ?? 'light') : undefined;
  let potency = spec.potency ?? (severity ? BLEED_POTENCY[severity] : STATUS_DEFAULT_POTENCY[spec.status]);
  if (def.tickDamage && actor) {
    const cond: StatCond = { damageType: def.tickDamage, other: target };
    potency = Math.max(1, Math.round(potency * Math.max(MIN_DAMAGE_MULT, 1 + effStat(f.state, actor, 'damage', cond) / 100)));
  }
  const stacks = Math.max(1, spec.stacks ?? 1);
  const existing = target.statuses.find((s) => s.status === spec.status && s.severity === severity);
  let inst: StatusInstance;
  if (existing) {
    // A NEW object replaces the old one: a status renewed during the bearer's own turn counts as applied on that
    // turn and is not counted down at its end (see `expire` in turn.ts).
    inst = { ...existing };
    target.statuses[target.statuses.indexOf(existing)] = inst;
    // A light bleed is a scratch: more scratches keep it open, they do not make it a hemorrhage.
    if (def.stacking === 'stack' && severity !== 'light') inst.stacks = Math.min(def.maxStacks, inst.stacks + stacks);
    inst.potency = Math.max(inst.potency, potency);
    if (inst.duration !== -1) inst.duration = spec.duration === -1 ? -1 : Math.max(inst.duration, spec.duration);
    // ADR 0029: a status whose ticks frighten (`tickStress`) is held by whoever applied it LAST: the panic of the
    // turns to come is that creature's, and counts against its measure of the hero, not the first holder's.
    if (def.tickStress && actor) inst.source = actor.id;
  } else {
    inst = { status: spec.status, duration: spec.duration, stacks: Math.min(def.maxStacks, stacks), potency };
    if (severity) inst.severity = severity;
    if (spec.part) inst.part = spec.part;
    if (actor) inst.source = actor.id;
    target.statuses.push(inst);
  }
  const ev: CombatEventOf<'statusApplied'> = { type: 'statusApplied', target: target.id, status: spec.status, duration: inst.duration, stacks: inst.stacks };
  if (actor) ev.actor = actor.id;
  if (severity) ev.severity = severity;
  emit(f, ev);
  if (!existing) {
    if (severity === 'heavy') say(f, 'status', P.voiceOf(target, P.HEAVY_BLEED), { target });
    else say(f, 'status', P.voiceOf(target, P.STATUS_ON[spec.status]), { target });
  }
  return true;
}

/** Remove statuses; returns how many went. `maxSeverity: 'light'` leaves heavy bleeds. */
export function removeStatuses(f: Fight, target: Combatant, statuses: readonly StatusId[] | 'negative', maxSeverity?: 'light' | 'heavy'): number {
  const list = statuses === 'negative' ? NEGATIVE_STATUSES : statuses;
  let removed = 0;
  const kept: StatusInstance[] = [];
  for (const s of target.statuses) {
    const match = list.includes(s.status) && !(s.status === 'bleed' && maxSeverity === 'light' && s.severity === 'heavy');
    if (match) {
      removed += 1;
      emitExpired(f, target, s, 'cleanse');
    } else kept.push(s);
  }
  target.statuses = kept;
  return removed;
}

// --- triggers ---------------------------------------------------------------------------------------------------

/**
 * Fire a combatant's "on X" effects. The natural target of hit / crit / kill / dismember is the victim, of
 * hitTaken / critTaken / dodge / block the attacker; everything else targets the owner. Triggered effects do
 * not fire triggers themselves.
 */
export function fireTriggers(f: Fight, owner: Combatant, on: TriggerEvent, other?: Combatant): void {
  if (f.triggerDepth > 0 || !owner.alive) return;
  const list = triggersOf(owner);
  if (list.length === 0) return;
  f.triggerDepth += 1;
  try {
    for (const t of list) {
      if (t.on !== on) continue;
      const cond: StatCond = {};
      if (other) cond.other = other;
      if (t.when && !conditionHolds(f.state, owner, t.when, cond)) continue;
      if (!roll(f, t.chance ?? 1)) continue;
      const action: ActionDef = { name: 'trigger', target: { side: 'enemy', ranks: [], scope: 'single' }, effects: t.effects, kind: 'item', melee: false };
      for (const e of t.effects) {
        const receiver = e.to === 'self' ? owner : (other ?? owner);
        if (!receiver.alive && e.kind !== 'consumeCorpse') continue;
        if (!roll(f, effectChance(f, e, receiver))) continue;
        const ctx: EffectCtx = { actor: owner, receiver, effect: e, action, source: 'trigger' };
        applyEffect(f, ctx);
        if (ctx.noCorpse) break;
      }
    }
  } finally {
    f.triggerDepth -= 1;
  }
}

// --- one effect -------------------------------------------------------------------------------------------------

/**
 * Chance (0..1) that an effect applies to a receiver: its own `chance`; for a wound on the hero the hero's
 * `injuryResist` comes off it in percent points (the same rule sim/body uses for the wounds of a blow).
 */
export function effectChance(f: Fight, e: Effect, receiver: Combatant): number {
  const base = e.chance ?? 1;
  if (e.kind === 'wound' && isHero(receiver)) return woundChance(base, effStat(f.state, receiver, 'injuryResist'));
  return base;
}

interface HitCtx {
  part: CombatantPart;
  crit: boolean;
}

interface EffectCtx {
  actor: Combatant | undefined;
  receiver: Combatant;
  effect: Effect;
  action: ActionDef;
  source: 'skill' | 'spell' | 'item' | 'trigger';
  weapon?: WeaponCtx | undefined;
  /** Location and crit of this action's attack on this receiver, once rolled. */
  hit?: HitCtx | undefined;
  /** Set by a `consumeCorpse` that found no corpse: what follows it in the list is skipped. */
  noCorpse?: boolean;
}

function critChance(f: Fight, actor: Combatant, target: Combatant, action: ActionDef, type: DamageType, weapon: WeaponCtx | undefined): number {
  const cond: StatCond = { damageType: type, other: target };
  if (weapon?.type) cond.weaponType = weapon.type;
  if (action.tags) cond.skillTags = action.tags;
  return clamp(effStat(f.state, actor, 'critChance', cond) + (action.critBonus ?? 0), 0, 100) / 100;
}

/** Location and crit for the first damaging effect of an action on a receiver; emits `hit`. */
function ensureHit(f: Fight, ctx: EffectCtx, type: DamageType, canCrit: boolean): HitCtx {
  if (ctx.hit) return ctx.hit;
  const { actor, receiver, action } = ctx;
  const part = pickPart(f, actor, receiver, action.calledShot);
  const crit = !!actor && canCrit && actor.side !== receiver.side && roll(f, critChance(f, actor, receiver, action, type, ctx.weapon));
  ctx.hit = { part, crit };
  if (actor && ctx.source !== 'trigger') {
    emit(f, { type: 'hit', actor: actor.id, target: receiver.id, part: part.id, crit });
    hitProse(f, ctx, type, part);
    if (crit) say(f, 'crit', isHero(actor) ? P.CRIT.hero : isHireling(actor) ? P.COMPANY.crit : isHireling(receiver) ? P.COMPANY.critTaken : P.CRIT.foe, { actor, target: receiver });
  }
  return ctx.hit;
}

function hitProse(f: Fight, ctx: EffectCtx, type: DamageType, part: CombatantPart): void {
  const { actor, receiver, action } = ctx;
  if (!actor || actor === receiver) return;
  const vars = { actor, target: receiver, part: part.name };
  const tone = isHero(receiver) || receiver.side === 'hero' ? 'hit' : 'hit';
  if (action.log && action.log.length > 0) say(f, tone, action.log, vars);
  else say(f, tone, isHero(actor) ? P.HIT_BY_TYPE[type].hero : P.HIT_BY_TYPE[type].foe, vars);
}

function damageEffect(f: Fight, ctx: EffectCtx, e: Extract<Effect, { kind: 'damage' }>): void {
  const { actor, receiver, action, weapon } = ctx;
  const type: DamageType = e.damageType === 'weapon' ? (weapon?.damageType ?? 'blunt') : e.damageType;

  if (type === 'stress') {
    let amount = rollAmount(f, e.amount, actor, receiver, weapon, action.kind, actionCond(action, receiver, weapon, type));
    if (isHero(receiver)) {
      stressHeroBy(f, amount, 'attack', actor && actor !== receiver ? actor : undefined);
      return;
    }
    // ADR 0030: a hireling has a mind to frighten, a simpler one
    if (isHireling(receiver)) {
      if (actor && actor !== receiver) say(f, 'stress', P.COMPANY.dread, { target: receiver });
      stressHireling(f, receiver, amount, 'attack', actor && actor !== receiver ? actor : undefined);
      return;
    }
    // Creatures only falter when the effect names what they are (GDD: "stress to undead").
    let factor = 0;
    if (e.versus) for (const tag of receiver.tags) factor = Math.max(factor, e.versus[tag] ?? 0);
    amount *= factor;
    if (actor) amount *= Math.max(0, 1 + effStat(f.state, actor, 'stressDealt') / 100);
    if (receiver.tier === 'boss') amount *= 0.5;
    falter(f, actor, receiver, amount);
    return;
  }

  const canCrit = e.canCrit ?? action.kind === 'skill';
  const hit = ctx.source === 'trigger' ? { part: pickPart(f, actor, receiver, undefined), crit: false } : ensureHit(f, ctx, type, canCrit);
  const cond = actionCond(action, receiver, weapon, type);
  let amount = rollAmount(f, e.amount, actor, receiver, weapon, action.kind, cond) * (action.damageMult ?? 1);
  if (actor) {
    amount *= Math.max(MIN_DAMAGE_MULT, 1 + effStat(f.state, actor, 'damage', cond) / 100);
    if (hit.crit) amount *= Math.max(100, effStat(f.state, actor, 'critMult', cond)) / 100;
  }
  if (e.versus) {
    let factor = 1;
    let matched = false;
    for (const tag of receiver.tags) {
      const v = e.versus[tag];
      if (v !== undefined) {
        factor = matched ? Math.max(factor, v) : v;
        matched = true;
      }
    }
    amount *= factor;
  }

  // Execute: kills outright below the threshold. The hero has Death's Door for that; bosses only take double.
  if (e.executeBelowPct !== undefined && !isHero(receiver) && actor && actor.side !== receiver.side && hpPct(receiver) <= e.executeBelowPct) {
    if (receiver.tier === 'boss') amount *= 2;
    else {
      emit(f, { type: 'gore', target: receiver.id, part: hit.part.id, kind: 'spray', intensity: 2 });
      kill(f, receiver, { killer: actor, cause: 'executed' });
      return;
    }
  }

  const out = inflict(f, {
    actor,
    target: receiver,
    amount,
    damageType: type,
    part: hit.part,
    crit: hit.crit,
    source: ctx.source,
    armorPierce: e.armorPierce,
    severChance: e.severChance,
    raw: actor === receiver,
  });

  if (actor && actor !== receiver && actor.alive) {
    if (out.dealt > 0) {
      const steal = effStat(f.state, actor, 'lifesteal', { damageType: type, other: receiver });
      if (steal > 0) {
        const healed = heal(f, actor, Math.max(1, Math.round((out.dealt * steal) / 100)), 'lifesteal', actor);
        if (healed > 0) say(f, 'heal', isHero(actor) ? P.LIFESTEAL.hero : P.LIFESTEAL.foe, { actor });
      }
    }
    fireTriggers(f, actor, hit.crit ? 'crit' : 'hit', receiver);
    if (hit.crit) {
      fireTriggers(f, actor, 'hit', receiver);
      if (isHero(actor)) stressHeroBy(f, STRESS.critDealt, 'relief');
      if (isHero(receiver) && receiver.alive) stressHeroBy(f, STRESS.critTaken, 'critTaken', actor);
      else if (isHireling(receiver) && receiver.alive) stressHireling(f, receiver, HIRELING_STRESS.critTaken, 'critTaken', actor);
      if (receiver.alive && hasRule(actor, 'crits_cause_hemorrhage')) {
        applyStatus(f, actor, receiver, { status: 'bleed', severity: 'heavy', duration: -1, part: hit.part.id });
      }
    }
  }

  // Runes and oils ride on every physical hit made with the weapon: a second, smaller hit in their element on
  // the same part.
  if (weapon && weapon.riders.length > 0 && (e.amount.weapon ?? 0) > 0 && isPhysicalType(type) && receiver.alive && out.dealt > 0) {
    for (const element of weapon.riders) {
      if (!receiver.alive) break;
      inflict(f, { actor, target: receiver, amount: Math.max(1, amount * ELEMENT_RIDER_SHARE), damageType: element, part: hit.part, crit: false, source: ctx.source });
    }
  }
}

function woundEffect(f: Fight, ctx: EffectCtx, e: Extract<Effect, { kind: 'wound' }>): void {
  const { actor, receiver } = ctx;
  const hitPart = ctx.hit?.part;
  if (isHero(receiver)) {
    // (`injuryResist` was taken off the effect's chance before the roll: `effectChance`.)
    const where: { part?: BodyPartId; eye?: 'eyeL' | 'eyeR' } = {};
    if (e.eye) where.eye = e.eye;
    if (e.wound === 'fracture' || e.wound === 'mangled' || e.wound === 'severed') {
      const limbs = (['armL', 'armR', 'legL', 'legR'] as const).filter((l) => f.hero.body.parts[l].condition === 'ok');
      let part: BodyPartId | undefined;
      if (typeof e.part === 'string' && e.part in f.hero.body.parts) part = e.part as BodyPartId;
      else if (hitPart && hitPart.role !== 'head' && hitPart.role !== 'torso') part = hitPart.id as BodyPartId;
      else if (limbs.length > 0) part = f.rng.pick(limbs);
      if (!part) return;
      where.part = part;
    } else if (e.wound === 'concussion') where.part = 'head';
    const w = woundHero(f.hero, e.wound, f.gen, where);
    if (!w) return;
    syncHeroBody(f);
    reportHeroWounds(f, [w], actor && actor !== receiver ? actor : undefined);
    if (f.heroDirty && receiver.alive) refreshHero(f);
    return;
  }
  // The creature's equivalent: broken limbs, put-out eyes, a rung skull.
  if (e.wound === 'fracture') {
    const part = hitPart && !hitPart.vital ? hitPart : receiver.parts.find((p) => !p.vital && p.condition === 'ok');
    if (!part || part.condition !== 'ok') return;
    emit(f, { type: 'wound', target: receiver.id, wound: 'fracture', part: part.id });
    say(f, 'wound', P.WOUND.fracture?.foe ?? [], { target: receiver, part: part.name });
    inflict(f, { actor, target: receiver, amount: Math.max(1, Math.ceil(part.hp / 2)), damageType: 'blunt', part, crit: false, source: ctx.source, raw: true, noInjuries: true });
  } else if (e.wound === 'eyeInjured' || e.wound === 'eyeLost') {
    const head = receiver.parts.find((p) => p.role === 'head' && p.condition === 'ok');
    if (!head || receiver.tags.includes('swarm')) return;
    emit(f, { type: 'wound', target: receiver.id, wound: e.wound, part: head.id });
    say(f, 'gore', (e.wound === 'eyeLost' ? P.WOUND.eyeLost?.foe : P.WOUND.eyeInjured?.foe) ?? [], { target: receiver, part: head.name });
    emit(f, { type: 'gore', target: receiver.id, part: head.id, kind: 'spray', intensity: 1 });
    applyStatus(f, actor, receiver, { status: 'blind', duration: -1 });
  } else if (e.wound === 'concussion') {
    applyStatus(f, actor, receiver, { status: 'stun', duration: 1 });
  }
}

function summonEffect(f: Fight, ctx: EffectCtx, e: Extract<Effect, { kind: 'summon' }>): void {
  const { actor } = ctx;
  const def = getEnemy(e.creature);
  const level = actor && !isHero(actor) ? actor.level : Math.max(1, f.state.context.depth);
  if (e.side === 'enemy') {
    if (freeEnemyRanks(f.state) < def.size) return;
    let rank = 1;
    for (const c of f.state.combatants) if (c.alive && c.side === 'enemy') rank = Math.max(rank, c.rank + c.size);
    const c = buildCreature(def, level, Math.min(4, rank) as Rank, 'enemy', 'summon', f.ids);
    if (e.turns !== undefined) c.turnsLeft = e.turns;
    c.gauge = 0;
    f.state.combatants.push(c);
    // Where the newcomer stands. A swarm has no place in a line: it pours over the floor straight at the hero
    // (front rank), so nothing that bites stays out of a blade's reach behind whoever bred it. A fighter (a
    // creature that likes the front rank) steps in front of the casters. Anything else joins at the back.
    const others = living(f.state, 'enemy')
      .filter((x) => x !== c)
      .sort((a, b) => a.rank - b.rank);
    const before = new Map<string, Rank>();
    for (const x of others) before.set(x.id, x.rank);
    let at = others.length;
    if (def.tags.includes('swarm')) at = 0;
    else if (def.preferredRanks.includes(1)) {
      const firstCaster = others.findIndex((x) => !(x.defId && getEnemy(x.defId).preferredRanks.includes(1)));
      if (firstCaster >= 0) at = firstCaster;
    }
    const order = [...others.slice(0, at), c, ...others.slice(at)];
    let next = 1;
    for (const x of order) {
      x.rank = Math.min(4, next) as Rank;
      next += x.size;
    }
    // Everyone who had to make room moves visibly (the summon event carries the newcomer's own rank).
    for (const x of others) {
      const from = before.get(x.id) as Rank;
      if (from !== x.rank) emit(f, { type: 'move', target: x.id, from, to: x.rank });
    }
    const ev: CombatEventOf<'summon'> = { type: 'summon', combatant: structuredClone(c) };
    if (actor) ev.actor = actor.id;
    emit(f, ev);
    say(f, 'info', P.SUMMON.foe, { target: c });
    chooseIntent(f, c);
    return;
  }
  // Hero side: at most one summon; it stands in front and the hero steps back (contract-2).
  for (const old of f.state.combatants) {
    if (old.alive && old.side === 'hero' && old.kind === 'summon') kill(f, old, { cause: 'expired' });
  }
  // ADR 0030: with a company the whole line steps back; a full line of PARTY_MAX has no room for a fifth
  const line = living(f.state, 'hero');
  if (line.length >= PARTY_MAX) {
    say(f, 'info', P.COMPANY.noRoom);
    return;
  }
  const c = buildCreature(def, level, 1, 'hero', 'summon', f.ids);
  c.turnsLeft = e.turns ?? 6;
  c.gauge = Math.round(ATB_GAUGE_MAX / 2);
  f.state.combatants.push(c);
  let rank = 2;
  for (const x of line) {
    const to = Math.min(4, rank) as Rank;
    if (x.rank !== to) {
      emit(f, { type: 'move', target: x.id, from: x.rank, to });
      x.rank = to;
    }
    rank += x.size;
  }
  const ev: CombatEventOf<'summon'> = { type: 'summon', combatant: structuredClone(c) };
  if (actor) ev.actor = actor.id;
  emit(f, ev);
  say(f, 'info', P.SUMMON.hero, { target: c });
  chooseIntent(f, c);
}

/** Apply one effect to one receiver. The caller has rolled `effect.chance`. */
export function applyEffect(f: Fight, ctx: EffectCtx): void {
  const { actor, receiver, effect: e } = ctx;
  switch (e.kind) {
    case 'damage':
      damageEffect(f, ctx, e);
      return;
    case 'heal': {
      const amount = rollAmount(f, e.amount, actor, receiver, ctx.weapon, ctx.action.kind, actionCond(ctx.action, receiver, ctx.weapon));
      const part = typeof e.part === 'string' && partOf(receiver, e.part as CreaturePartId) ? (e.part as CreaturePartId) : undefined;
      const healed = heal(f, receiver, amount, ctx.source === 'trigger' ? 'trigger' : ctx.source, actor, part);
      if (healed > 0 && !isHero(receiver) && receiver.side === 'enemy') say(f, 'heal', P.HEAL_LINES.foe, { target: receiver });
      return;
    }
    case 'essence': {
      if (receiver.maxEssence <= 0) return;
      const before = receiver.essence;
      receiver.essence = clamp(receiver.essence + Math.round(e.amount), 0, receiver.maxEssence);
      if (receiver.essence !== before) emit(f, { type: 'essence', target: receiver.id, delta: receiver.essence - before, essence: receiver.essence });
      return;
    }
    case 'stress':
      if (isHero(receiver)) stressHeroBy(f, e.amount, e.amount < 0 ? 'relief' : ctx.source === 'item' ? 'item' : 'attack', actor && actor !== receiver ? actor : undefined);
      else if (isHireling(receiver)) stressHireling(f, receiver, e.amount, e.amount < 0 ? 'relief' : 'attack', actor && actor !== receiver ? actor : undefined);
      return;
    case 'status': {
      const spec: StatusSpec = { status: e.status, duration: e.duration, potency: e.potency, stacks: e.stacks };
      if (e.severity) spec.severity = e.severity;
      if (ctx.hit) spec.part = ctx.hit.part.id;
      applyStatus(f, actor, receiver, spec);
      return;
    }
    case 'cleanse':
      removeStatuses(f, receiver, e.statuses, e.maxSeverity);
      return;
    case 'wound':
      woundEffect(f, ctx, e);
      return;
    case 'treatWound': {
      if (!isHero(receiver) || !ctx.action.itemBaseId) return;
      const r = treatHeroWound(f.hero, e.wound, ctx.action.itemBaseId);
      if (!r) return;
      say(f, 'heal', P.ITEM_USE.treat);
      f.heroDirty = true;
      refreshHero(f);
      return;
    }
    case 'move':
      moveRanks(f, receiver, e.ranks);
      return;
    case 'summon':
      summonEffect(f, ctx, e);
      return;
    case 'consumeCorpse': {
      // The receiver's own corpse when it is one (a `kill` trigger devours what it just killed); a spell or a
      // creature's skill takes any corpse on the field. Without one the rest of the effect list does not happen.
      const corpse = receiver.corpse ? receiver : ctx.source === 'trigger' ? undefined : f.state.combatants.find((c) => c.corpse);
      if (!corpse) {
        ctx.noCorpse = true;
        return;
      }
      corpse.corpse = false;
      emit(f, { type: 'corpseConsumed', target: corpse.id, by: (actor ?? receiver).id });
      if (ctx.source === 'trigger' && actor && isHero(actor)) say(f, 'gore', P.CORPSE_EATEN);
      return;
    }
    case 'light': {
      const before = f.state.light;
      f.state.light = clamp(Math.round(before + e.amount), 0, 100);
      if (f.state.light !== before) {
        emit(f, { type: 'light', delta: f.state.light - before, light: f.state.light });
        if (e.amount > 0) say(f, 'info', P.ITEM_USE.light);
        refreshHero(f);
      }
      return;
    }
    case 'coatWeapon': {
      const weapon = f.hero.inventory.equipment.mainHand;
      if (!isHero(receiver) || !weapon) return;
      weapon.coating = { oil: e.oil, fightsLeft: Math.max(1, e.fights) };
      say(f, 'info', P.ITEM_USE.coat, { name: ctx.action.name });
      return;
    }
    case 'buff': {
      const turns = e.turns ?? (e.rooms !== undefined || e.fights !== undefined ? -1 : DEFAULT_BUFF_TURNS);
      const positive = e.positive ?? true;
      const index = receiver.buffs.findIndex((b) => b.name === e.name);
      const existing = receiver.buffs[index];
      if (existing) {
        const turnsLeft = existing.turnsLeft === -1 || turns === -1 ? -1 : Math.max(existing.turnsLeft, turns);
        receiver.buffs[index] = { name: e.name, bonus: structuredClone(e.bonus), turnsLeft, positive };
      } else receiver.buffs.push({ name: e.name, bonus: structuredClone(e.bonus), turnsLeft: turns, positive }); // a copy each: one skill may mark a whole line (ADR 0030)
      emit(f, { type: 'buffApplied', target: receiver.id, name: e.name, turns, positive });
      return;
    }
    case 'gauge': {
      if (!receiver.alive) return;
      if (receiver === f.acting) {
        // On one's own turn the gauge is spent at the end of it: what is pushed now is what remains then.
        const kept = clamp(f.tempo + e.amount, 0, ATB_GAUGE_MAX - 1);
        const gained = Math.round(kept - f.tempo);
        f.tempo = kept;
        if (gained !== 0) {
          const ev: CombatEventOf<'gauge'> = { type: 'gauge', target: receiver.id, delta: gained, gauge: Math.round(kept) };
          if (actor) ev.actor = actor.id;
          emit(f, ev);
        }
        return;
      }
      const before = receiver.gauge;
      receiver.gauge = clamp(receiver.gauge + e.amount, 0, ATB_GAUGE_MAX - 1);
      const delta = Math.round(receiver.gauge - before);
      if (delta === 0) return;
      const ev: CombatEventOf<'gauge'> = { type: 'gauge', target: receiver.id, delta, gauge: Math.round(receiver.gauge) };
      if (actor) ev.actor = actor.id;
      emit(f, ev);
      if (delta < 0 && actor && actor.side !== receiver.side) say(f, 'status', isHireling(receiver) ? P.forCompany(P.FALTER) : P.FALTER, { target: receiver });
      return;
    }
    // post-MVP durability (ADR 0031): rust, acid, crushing blows on the hero's gear.
    case 'wearGear':
      wearGearEffect(f, receiver, ctx.hit?.part, e.amount, e.what);
      return;
    // Run-level verbs mean nothing in the middle of a fight.
    case 'repairGear':
    case 'reveal':
    case 'feed':
    case 'extract':
    case 'respec':
    case 'gold':
    case 'xp':
    case 'item':
    case 'loot':
    case 'removeItem':
    case 'trauma':
    case 'combat':
    case 'flag':
      return;
    default: {
      const never: never = e;
      return never;
    }
  }
}

/** Push (positive) or pull (negative) a creature along its line; everyone else closes up. */
function moveRanks(f: Fight, receiver: Combatant, ranks: number): void {
  if (!receiver.alive || ranks === 0 || isHero(receiver) || receiver.tier === 'boss') return;
  const line = living(f.state, receiver.side);
  const index = line.indexOf(receiver);
  if (index < 0 || line.length < 2) return;
  const to = clamp(index + Math.sign(ranks) * Math.min(Math.abs(ranks), line.length - 1), 0, line.length - 1);
  if (to === index) return;
  const before = new Map<string, Rank>();
  for (const c of line) before.set(c.id, c.rank);
  line.splice(index, 1);
  line.splice(to, 0, receiver);
  let rank = 1;
  for (const c of line) {
    c.rank = Math.min(4, rank) as Rank;
    rank += c.size;
  }
  for (const c of line) {
    const from = before.get(c.id) as Rank;
    if (from !== c.rank) emit(f, { type: 'move', target: c.id, from, to: c.rank });
  }
}

// --- a whole action ---------------------------------------------------------------------------------------------

/** Chance in 0..1 that `actor` hits `target` with an action of this accuracy. */
export function hitChance(f: Fight, actor: Combatant, target: Combatant, accuracy: number, cond?: StatCond): { hit: number; dodgeShare: number } {
  const acc = accuracy + effStat(f.state, actor, 'accuracy', cond);
  const dodge = clamp(effStat(f.state, target, 'dodge', { other: actor }), 0, 95);
  const hit = clamp(acc - dodge, HIT_MIN, HIT_MAX) / 100;
  // Of the misses, the share owed to the dodge is reported as `dodge`, the rest as `miss`.
  const rawMiss = clamp(100 - acc, 0, 100);
  const dodgeShare = dodge + rawMiss > 0 ? dodge / (dodge + rawMiss) : 0;
  return { hit, dodgeShare };
}

export interface ActionResult {
  hits: number;
  attacks: number;
}

/**
 * Resolve an action against its targets (one entry per attack: `random` scopes list a target several times).
 * Per target: attack roll when the action has `accuracy` and the target is on the other side; then every effect
 * aimed at the target, each with its own `chance`. Effects with `to: 'self'` apply once afterwards — unless the
 * action had an attack roll and nothing connected.
 */
export function runAction(f: Fight, actor: Combatant, action: ActionDef, targets: readonly Combatant[], source: 'skill' | 'spell' | 'item', weapon?: WeaponCtx, noRiposte = false): ActionResult {
  let hits = 0;
  let attacks = 0;
  const riposted = new Set<Combatant>();
  const selfTargeted = action.target.side === 'self';
  for (const target of targets) {
    if (!actor.alive && !selfTargeted) break;
    if (!target.alive) continue;
    const hostile = target.side !== actor.side;
    if (action.accuracy !== undefined && hostile) {
      attacks += 1;
      const cond: StatCond = { other: target };
      if (weapon?.type) cond.weaponType = weapon.type;
      if (action.tags) cond.skillTags = action.tags;
      const chance = hitChance(f, actor, target, action.accuracy, cond);
      if (!roll(f, chance.hit)) {
        const dodged = roll(f, chance.dodgeShare);
        if (dodged) {
          emit(f, { type: 'dodge', actor: actor.id, target: target.id });
          say(f, 'miss', isHero(actor) ? P.DODGE.hero : isHero(target) ? P.DODGE.foe : P.DODGE.foeOther, { actor, target });
          fireTriggers(f, target, 'dodge', actor);
        } else {
          emit(f, { type: 'miss', actor: actor.id, target: target.id });
          say(f, 'miss', isHero(actor) ? (action.bare ? P.MISS.heroBare : P.MISS.hero) : isHireling(actor) && !action.melee ? P.COMPANY.missRanged : P.MISS.foe, { actor, target });
        }
        if (!noRiposte) tryRiposte(f, target, actor, action, riposted);
        continue;
      }
    }
    hits += 1;
    const ctx: EffectCtx = { actor, receiver: target, effect: action.effects[0] as Effect, action, source, weapon };
    for (const e of action.effects) {
      if (!selfTargeted && e.to === 'self') continue;
      if (!target.alive && e.kind !== 'consumeCorpse') break;
      if (!roll(f, effectChance(f, e, target))) continue;
      ctx.effect = e;
      applyEffect(f, ctx);
      if (ctx.noCorpse) break;
    }
    if (hostile && !noRiposte) tryRiposte(f, target, actor, action, riposted);
  }
  if (!selfTargeted && actor.alive && !(attacks > 0 && hits === 0)) {
    for (const e of action.effects) {
      if (e.to !== 'self') continue;
      if (!actor.alive) break;
      if (!roll(f, effectChance(f, e, actor))) continue;
      applyEffect(f, { actor, receiver: actor, effect: e, action, source, weapon });
    }
  }
  return { hits, attacks };
}

/**
 * A bearer of `riposte` strikes back at a melee attacker, hit or miss, at `potency` % of its basic attack: once
 * per attack (a flurry that lands three times on the bearer is answered once).
 */
function tryRiposte(f: Fight, bearer: Combatant, attacker: Combatant, action: ActionDef, riposted: Set<Combatant>): void {
  if (!action.melee || !bearer.alive || !attacker.alive || bearer.side === attacker.side) return;
  // One answer per attack, however many times a flurry lands on the bearer.
  if (riposted.has(bearer)) return;
  const status = bearer.statuses.find((s) => s.status === 'riposte');
  if (!status) return;
  const counter = riposteAction(f, bearer);
  if (!counter) return;
  riposted.add(bearer);
  emit(f, { type: 'riposte', actor: attacker.id, target: bearer.id });
  say(f, 'hit', isHero(bearer) ? P.RIPOSTE.hero : P.RIPOSTE.foe, { actor: bearer, target: attacker });
  runAction(f, bearer, { ...counter.action, damageMult: (counter.action.damageMult ?? 1) * (clamp(status.potency, 10, 200) / 100) }, [attacker], 'skill', counter.weapon, true);
  // post-MVP durability (ADR 0031): the hero's weapon counter wears that weapon once
  if (counter.itemId && isHero(bearer) && bearer.alive) wearFromUse(f, counter.itemId);
}

/** Set by actions.ts (the hero's weapon lives in the inventory): what a combatant ripostes with. */
let riposteProvider: (f: Fight, bearer: Combatant) => { action: ActionDef; weapon?: WeaponCtx; itemId?: string } | null = () => null;

export function setRiposteProvider(fn: typeof riposteProvider): void {
  riposteProvider = fn;
}

function riposteAction(f: Fight, bearer: Combatant): { action: ActionDef; weapon?: WeaponCtx; itemId?: string } | null {
  if (isHero(bearer)) return riposteProvider(f, bearer);
  // A creature answers with its first plain melee attack.
  const def = defOf(bearer);
  if (!def) return null;
  const disabled = disabledSkills(bearer);
  for (const use of def.skills) {
    const skill = getSkill(use.skillId);
    if (disabled.has(skill.id)) continue;
    if (skill.accuracy === undefined || skill.target.side !== 'enemy' || skill.target.scope !== 'single') continue;
    if (!MELEE_ANIMS.has(skill.anim)) continue;
    return { action: skillAction(skill) };
  }
  return null;
}

