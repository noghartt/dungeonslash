/**
 * Damage and what follows from it: hit location, mitigation, part damage on creatures and (through sim/body) on
 * the hero, dismemberment, death, boss phases, stress and healing. Rules: docs/systems/combat.md.
 */
import { clamp } from '../../core/math';
import { DAMAGE_RESIST, HIRELING_STRESS_MAX, PHYSICAL_DAMAGE_TYPES, RESIST_STAT, STRESS_MAX } from '../../data/ids';
import type { BodyPartId, CreaturePartId, DamageType, ElementalDamageType, PartRole, StatKey } from '../../data/ids';
import { ATB_GAUGE_MAX } from '../types';
import type { Attributes, BossPhaseDef, CombatEventOf, Combatant, CombatantPart, DeathCause, GoreIntensity, SkillDef, StressReason, Wound } from '../types';
import { closeRanks, companyHardening, refreshHero, syncHeroBody } from './create';
import { defOf, emit, emitExpired, escalationOf, fightKind, hirelings, hpPct, isHero, isHireling, living, partOf, roll, sumHp, trunkOf } from './fight';
import type { Fight } from './fight';
import { afflictionDef, damageHeroPart, healHero, heroHeartAttack, stressAfterHeroResist, stressHero, virtueDef } from './peers';
import * as P from './prose';
import { say, sayRaw } from './prose';
import { effStat, hasRule, resistOf } from './stats';
import type { StatCond } from './stats';
import { wearFromBlock, wearFromHit } from './wear';
import { fireTriggers } from './effects';
import { chooseIntent } from './enemy-ai';
import {
  ARMOR_K,
  ARMOR_MAX_REDUCTION,
  ENEMY_OVERFLOW_SHARE,
  GIB_SHARE,
  MIN_DAMAGE_MULT,
  PER_HEAD_WEIGHT,
  ESCALATION_DOOR_STEP,
  FIGHT_STRESS_BUDGET,
  HERO_STRESS_HIRELING_FELL,
  HIRELING_BROKEN,
  HIRELING_STRESS,
  SEVER,
  STRESS,
  STRESS_CAP_PER_ENEMY,
} from './tuning';

const isPhysical = (t: DamageType): boolean => (PHYSICAL_DAMAGE_TYPES as readonly string[]).includes(t);
const bleeds = (c: Combatant): boolean => (c.stats.resistBleed ?? 0) < 100 && !c.tags.includes('swarm');

// --- hit location -----------------------------------------------------------------------------------------------

/**
 * Roll the part a hit lands on: `hitWeight` of every part that is still attached (a mangled part can be hit again:
 * that is how it comes off), times the skill's called-shot weight, times the hero's PER bonus on heads.
 */
export function pickPart(f: Fight, actor: Combatant | undefined, target: Combatant, called?: SkillDef['calledShot']): CombatantPart {
  const weights: number[] = [];
  const headFactor = actor && isHero(actor) ? Math.max(0.5, 1 + PER_HEAD_WEIGHT * ((actor.attributes?.PER ?? 10) - 10)) : 1;
  let any = false;
  for (const p of target.parts) {
    let w = p.condition === 'severed' ? 0 : p.hitWeight;
    if (w > 0) {
      if (called && (called.parts.includes(p.role) || called.parts.includes(p.id))) w *= called.weight;
      if (p.role === 'head') w *= headFactor;
      // A destroyed part of a creature that is not a limb to cut (a burst sac, a smashed mouth) draws fewer hits.
      if (p.condition === 'mangled' && !p.severable) w *= 0.5;
    }
    if (w > 0) any = true;
    weights.push(w);
  }
  if (!any) return trunkOf(target);
  return target.parts[f.rng.weightedIndex(weights)] as CombatantPart;
}

// --- mitigation -------------------------------------------------------------------------------------------------

export interface DamageSpec {
  actor?: Combatant | undefined;
  target: Combatant;
  /** After the attacker's multipliers, before the defender's. */
  amount: number;
  /** Never `stress` (that is `stressHeroBy` / `falter`). */
  damageType: DamageType;
  part: CombatantPart;
  crit: boolean;
  source: 'skill' | 'spell' | 'item' | 'status' | 'cost' | 'trigger';
  armorPierce?: number | undefined;
  severChance?: number | undefined;
  /** Already final: no armour, resist, `damageTaken` or guard (status ticks, costs, self-harm). */
  raw?: boolean;
  /** No wound rolls on the hero (ticks, costs). */
  noInjuries?: boolean;
  /** Cannot kill the hero (blood costs). */
  noDeathblow?: boolean;
  /** Death cause when this kills (ticks: bleed / blight / burn). */
  cause?: DeathCause;
}

/** Armour of a part right now: its own value plus in-fight changes of the `armor` stat. */
export function armorOf(f: Fight, c: Combatant, part: CombatantPart): number {
  const stat = effStat(f.state, c, 'armor');
  const inFight = isHero(c) ? stat - (c.stats.armor ?? 0) : stat;
  return Math.max(0, part.armor + inFight);
}

/**
 * What a packet comes to. `hardening` (ADR 0030, `companyHardening`; 1 = nobody of a company stands, and then no
 * arithmetic of it is done at all): the packet is first resolved as it would be on a creature met alone, and what
 * gets through is then divided. Whatever would have dealt at least 1 alone still deals at least 1 — hardening
 * blunts a blow or a tick, it never makes a creature immune to one — and what would have dealt nothing (a full
 * resistance, an empty packet) still deals nothing.
 */
function mitigate(f: Fight, spec: DamageSpec, hardening = 1): { amount: number; mitigated: number; absorbed: number } {
  const before = Math.max(0, spec.amount);
  if (spec.raw) {
    const alone = Math.round(before);
    return { amount: hardening === 1 || alone < 1 ? alone : Math.max(1, Math.round(before / hardening)), mitigated: 0, absorbed: 0 };
  }
  let dmg = before;
  const { target, actor, damageType } = spec;
  if (isPhysical(damageType)) {
    const armor = armorOf(f, target, spec.part) * (1 - clamp(spec.armorPierce ?? 0, 0, 1));
    dmg *= 1 - Math.min(ARMOR_MAX_REDUCTION, armor / (armor + ARMOR_K));
  } else if (damageType !== 'stress') {
    const key: StatKey = RESIST_STAT[DAMAGE_RESIST[damageType as ElementalDamageType]];
    dmg *= 1 - resistOf(f.state, target, key) / 100;
  }
  const cond: StatCond = { damageType };
  if (actor) cond.other = actor;
  dmg *= Math.max(MIN_DAMAGE_MULT, 1 + effStat(f.state, target, 'damageTaken', cond) / 100);
  // What gets through armour, resistance and `damageTaken` at all (a full resistance lets nothing through).
  const through = dmg > 0;
  let absorbed = 0;
  let soakedRaw = 0;
  if (actor && actor.side !== target.side) {
    let guard = 0;
    for (const s of target.statuses) if (s.status === 'guard') guard = Math.max(guard, s.potency);
    if (guard > 0) {
      const soaked = dmg * (clamp(guard, 0, 90) / 100);
      dmg -= soaked;
      soakedRaw = soaked;
      absorbed = Math.round(soaked);
    }
  }
  // A blow that lands always does at least 1 (ruling #709): armour and a raised guard blunt it, they never
  // make a creature untouchable for a weak weapon.
  let amount = Math.round(dmg);
  if (amount < 1 && before >= 1 && through) amount = 1;
  amount = Math.max(0, amount);
  if (hardening !== 1) {
    // `amount` is what a hero alone would have dealt: at least 1 of it stays 1 or more, none of it stays none
    const hard = amount >= 1 ? Math.max(1, Math.round(dmg / hardening)) : 0;
    const shown = Math.round(before / hardening);
    const soaked = Math.max(0, Math.min(Math.round(soakedRaw / hardening), shown - hard));
    return { amount: hard, mitigated: Math.max(0, shown - hard - soaked), absorbed: soaked };
  }
  absorbed = Math.max(0, Math.min(absorbed, Math.round(before) - amount));
  return { amount, mitigated: Math.max(0, Math.round(before) - amount - absorbed), absorbed };
}

// --- the blow ---------------------------------------------------------------------------------------------------

export interface DamageOutcome {
  /** HP actually removed from the target (hit part plus overflow). */
  dealt: number;
  killed: boolean;
}

/** Apply one packet of HP damage to a part with every consequence and event. */
export function inflict(f: Fight, given: DamageSpec): DamageOutcome {
  const { target } = given;
  if (!target.alive) return { dealt: 0, killed: false };
  // R5: once the dark has lost patience every blow, tick and burn bites harder, whoever deals it (a price paid
  // in one's own blood stays what it is).
  const escalation = given.source === 'cost' ? 0 : escalationOf(f.state).damageBonus;
  // ADR 0030, the dungeon answers numbers: while hirelings stand, every creature of the dungeon is that much harder
  // to hurt (blows, spells and ticks alike). 1 — and no arithmetic at all — when nobody of a company stands.
  const hardening = given.source === 'cost' ? 1 : companyHardening(f.state, target);
  const spec = escalation > 0 ? { ...given, amount: given.amount * (1 + escalation) } : given;
  const m = mitigate(f, spec, hardening);
  if (m.absorbed > 0 && spec.actor) {
    emit(f, { type: 'block', actor: spec.actor.id, target: target.id, absorbed: m.absorbed });
    say(f, 'info', P.voiceOf(target, P.BLOCK), { target });
    fireTriggers(f, target, 'block', spec.actor);
  }
  const outcome = isHero(target) ? hurtHero(f, spec, m.amount, m.mitigated) : hurtCreature(f, spec, m.amount, m.mitigated);
  // post-MVP durability (ADR 0031): a blow on the hero wears the armour on that part, a raised guard the shield.
  if (isHero(target) && target.alive && spec.actor && spec.actor.side !== target.side && !spec.raw && spec.source !== 'status' && spec.source !== 'cost') {
    if (isPhysical(spec.damageType) && m.amount + m.mitigated > 0) wearFromHit(f, target, spec.part);
    if (m.absorbed > 0 && target.alive) wearFromBlock(f, target);
  }
  if (target.alive && spec.actor && spec.actor !== target) {
    fireTriggers(f, target, spec.crit ? 'critTaken' : 'hitTaken', spec.actor);
    if (spec.crit && target.alive) fireTriggers(f, target, 'hitTaken', spec.actor);
  }
  return outcome;
}

function goreFor(f: Fight, spec: DamageSpec, dealt: number): void {
  const { target } = spec;
  if (dealt <= 0 || !bleeds(target)) return;
  if (spec.source === 'status') {
    if (spec.cause === 'bleed') emit(f, { type: 'gore', target: target.id, part: spec.part.id, kind: 'pool', intensity: 1 });
    return;
  }
  if (!isPhysical(spec.damageType)) return;
  const big = dealt >= spec.part.maxHp * 0.5;
  if (spec.crit) emit(f, { type: 'gore', target: target.id, part: spec.part.id, kind: big ? 'spray' : 'mist', intensity: big ? 2 : 1 });
  else if (big) emit(f, { type: 'gore', target: target.id, part: spec.part.id, kind: 'spray', intensity: 1 });
}

// --- creatures --------------------------------------------------------------------------------------------------

function hurtCreature(f: Fight, spec: DamageSpec, amount: number, mitigated: number): DamageOutcome {
  const { target, part } = spec;
  const actorId = spec.actor?.id;
  const trunk = trunkOf(target);
  const before = part.condition;
  const hpBefore = part.hp;
  const dealt = Math.min(part.hp, amount);
  part.hp -= dealt;
  let overflow = 0;
  if (part !== trunk && amount > dealt) overflow = Math.min(trunk.hp, Math.round((amount - dealt) * ENEMY_OVERFLOW_SHARE));
  target.hp = sumHp(target);

  if (dealt > 0 || overflow === 0) {
    const ev: CombatEventOf<'damage'> = {
      type: 'damage',
      target: target.id,
      part: part.id,
      amount: dealt,
      mitigated,
      damageType: spec.damageType,
      crit: spec.crit,
      hp: target.hp,
      source: spec.source,
    };
    if (actorId) ev.actor = actorId;
    emit(f, ev);
  }
  goreFor(f, spec, dealt);

  let severed = false;
  let died = false;
  let cause: DeathCause = spec.cause ?? 'damage';
  let gib = false;

  if (part.hp <= 0 && !part.vital && before === 'ok') part.condition = 'mangled';
  if (dealt > 0 || part.condition !== before) {
    emit(f, { type: 'partDamaged', target: target.id, part: part.id, hp: part.hp, maxHp: part.maxHp, condition: part.condition, previous: before });
  }

  // Dismemberment: a severable part that is (now) at 0 may come off.
  if (part.hp <= 0 && part.severable && part.condition !== 'severed' && !spec.noInjuries && spec.source !== 'status') {
    let chance = spec.severChance ?? 0;
    const sharp = spec.damageType === 'slash';
    if (sharp || chance > 0) {
      if (sharp) chance += SEVER.slash;
      if (spec.crit) chance += SEVER.crit;
      if (amount >= Math.max(1, hpBefore) * 2 && hpBefore > 0) chance += SEVER.overkill;
      if (before === 'mangled') chance += SEVER.alreadyMangled;
      if (part.vital && part.role === 'head') chance += SEVER.decapitate;
      if (roll(f, chance)) severed = true;
    }
  }

  if (part.vital && part.hp <= 0) {
    died = true;
    if (severed && part.role === 'head') cause = 'decapitated';
  }
  // ADR 0030: a hireling has a Death's Door of their own — the first blow of a fight that would kill leaves them
  // standing at it, the part at 1 HP (and what only wears a body down never kills them, as with the hero).
  let door = false;
  if (died && refusesDeath(target, spec)) {
    died = false;
    severed = false;
    cause = spec.cause ?? 'damage';
    part.hp = 1;
    target.hp = sumHp(target);
    emit(f, { type: 'partDamaged', target: target.id, part: part.id, hp: part.hp, maxHp: part.maxHp, condition: part.condition, previous: part.condition });
    door = true;
  }

  if (severed && !(died && pendingPhase(target))) {
    part.condition = 'severed';
    const kind = part.role === 'head' ? 'decapitate' : 'sever';
    const intensity: GoreIntensity = part.role === 'head' ? 3 : 2;
    const ev: CombatEventOf<'dismember'> = { type: 'dismember', target: target.id, part: part.id, role: part.role, kind, intensity };
    if (actorId) ev.actor = actorId;
    emit(f, ev);
    emit(f, { type: 'partDamaged', target: target.id, part: part.id, hp: 0, maxHp: part.maxHp, condition: 'severed', previous: before === 'ok' ? 'mangled' : before });
    const dry = !bleeds(target);
    // a blow struck by (or at) a hireling is not told as the hero's own (ADR 0030)
    const company = isHireling(target) || (!!spec.actor && isHireling(spec.actor));
    const told = (pool: readonly string[]): readonly string[] => (company ? P.forCompany(pool) : pool);
    if (part.role === 'head') say(f, 'gore', isHireling(target) ? P.COMPANY.decapitated : told(dry ? P.DECAPITATED.foeDry : P.DECAPITATED.foe), { target, part: part.name });
    else say(f, 'gore', told(dry ? P.SEVERED.foeDry : P.SEVERED.foe), { target, part: part.name });
    onDismember(f, spec.actor, target);
    if (isHireling(target) && target.alive && !died) stressHireling(f, target, HIRELING_STRESS.severed, 'wound');
  } else if (part.condition === 'mangled' && before === 'ok') {
    say(f, 'gore', P.MANGLED.foe, { target, part: part.name });
    if (isHireling(target) && !died) stressHireling(f, target, HIRELING_STRESS.mangled, 'wound');
  }

  // Overflow only counts when it is written: a blow that already killed through a vital part spills nothing.
  let spilled = 0;
  if (overflow > 0 && !died) {
    spilled = overflow;
    trunk.hp -= overflow;
    target.hp = sumHp(target);
    emit(f, { type: 'damage', target: target.id, part: trunk.id, amount: overflow, mitigated: 0, damageType: spec.damageType, crit: false, hp: target.hp, source: 'overflow' });
    emit(f, { type: 'partDamaged', target: target.id, part: trunk.id, hp: trunk.hp, maxHp: trunk.maxHp, condition: trunk.condition, previous: trunk.condition });
    if (trunk.hp <= 0) {
      if (refusesDeath(target, spec)) {
        trunk.hp = 1;
        target.hp = sumHp(target);
        emit(f, { type: 'partDamaged', target: target.id, part: trunk.id, hp: trunk.hp, maxHp: trunk.maxHp, condition: trunk.condition, previous: trunk.condition });
        door = true;
      } else died = true;
    }
  }
  if (door && !target.deathsDoor) {
    target.deathsDoor = true;
    emit(f, { type: 'deathsDoor', target: target.id, entered: true });
    say(f, 'death', P.COMPANY.door, { target });
    stressHireling(f, target, HIRELING_STRESS.deathsDoor, 'deathsDoor');
    fallBack(f, target);
  }

  const total = dealt + spilled;
  if (died) {
    if (enterPhase(f, target, true)) return { dealt: total, killed: false };
    if (!severed && part.vital && part.role === 'head' && spec.damageType === 'blunt' && (spec.crit || amount >= hpBefore * 2) && spec.source !== 'status') {
      const ev: CombatEventOf<'dismember'> = { type: 'dismember', target: target.id, part: part.id, role: part.role, kind: 'gib', intensity: 2 };
      if (actorId) ev.actor = actorId;
      emit(f, ev);
      say(f, 'gore', isHireling(target) || (!!spec.actor && isHireling(spec.actor)) ? P.forCompany(P.HEAD_PULPED) : P.HEAD_PULPED, { target, part: part.name });
      part.condition = 'severed';
      onDismember(f, spec.actor, target);
    }
    if (spec.source !== 'status' && amount >= target.maxHp * GIB_SHARE && target.tier !== 'boss') gib = true;
    kill(f, target, { killer: spec.actor, cause, gib });
    return { dealt: total, killed: true };
  }
  enterPhase(f, target, false);
  return { dealt: total, killed: false };
}

/**
 * ADR 0030: does a hireling refuse this death? Once per fight (not yet at Death's Door), and always against what
 * cannot deliver a deathblow (bleeding, rot, fire, a price paid): those wear a hireling down to the Door and keep
 * them there, as they do the hero.
 */
function refusesDeath(target: Combatant, spec: DamageSpec): boolean {
  return isHireling(target) && (!!spec.noDeathblow || !target.deathsDoor);
}

/**
 * ADR 0030: a hireling at Death's Door gives up the place in the line — they stagger to the rear rank and whoever
 * stood behind steps up (the hero too: a company's captain ends up holding the front himself).
 */
function fallBack(f: Fight, target: Combatant): void {
  const line = living(f.state, target.side);
  const at = line.indexOf(target);
  if (at < 0 || at === line.length - 1) return;
  line.splice(at, 1);
  line.push(target);
  let rank = 1;
  say(f, 'info', P.COMPANY.fallBack, { target });
  line.forEach((c) => {
    const to = Math.min(4, rank) as Combatant['rank'];
    rank += c.size;
    if (c.rank === to) return;
    emit(f, { type: 'move', target: c.id, from: c.rank, to });
    c.rank = to;
  });
}

function onDismember(f: Fight, actor: Combatant | undefined, victim: Combatant): void {
  if (actor && actor.alive) fireTriggers(f, actor, 'dismember', victim);
  for (const c of f.state.combatants) if (c.alive) fireTriggers(f, c, 'goreSeen', victim);
}

/** Heal a creature: the trunk first, then the other parts in order. Destroyed limbs stay destroyed. */
function healCreature(c: Combatant, amount: number, changed?: CombatantPart[]): number {
  let left = Math.max(0, Math.round(amount));
  let healed = 0;
  const trunk = trunkOf(c);
  const order = [trunk, ...c.parts.filter((p) => p !== trunk)];
  for (const p of order) {
    if (left <= 0) break;
    if (p.condition !== 'ok') continue;
    const gain = Math.min(left, p.maxHp - p.hp);
    if (gain <= 0) continue;
    p.hp += gain;
    left -= gain;
    healed += gain;
    if (changed) changed.push(p);
  }
  c.hp = sumHp(c);
  return healed;
}

// --- boss phases ------------------------------------------------------------------------------------------------

/**
 * The phases a boss of this level has (ADR 0029): a `minLevel`-gated phase exists only from that level on. Gated
 * phases are the last of the list (data test), so this is a prefix of it and phase indices mean the same thing at
 * every level.
 */
export function phasesAt(def: { phases?: BossPhaseDef[] } | undefined, level: number): readonly BossPhaseDef[] {
  const all = def?.phases ?? [];
  let n = 0;
  while (n < all.length && ((all[n] as BossPhaseDef).minLevel ?? 1) <= level) n++;
  return n === all.length ? all : all.slice(0, n);
}

function pendingPhase(c: Combatant): boolean {
  const def = defOf(c);
  return !!def?.phases && c.phase !== undefined && c.phase + 1 < phasesAt(def, c.level).length;
}

/**
 * Enter boss phases. `forced`: the boss was about to die with a phase still unseen — the next phase triggers
 * instead. Otherwise every phase whose HP threshold has been passed is entered, in order.
 * Returns true when at least one phase was entered.
 */
function enterPhase(f: Fight, c: Combatant, forced: boolean): boolean {
  const def = defOf(c);
  if (!def?.phases || c.phase === undefined) return false;
  let entered = false;
  let force = forced;
  for (;;) {
    const index: number = (c.phase ?? -1) + 1;
    const phase = phasesAt(def, c.level)[index];
    if (!phase) break;
    if (!force && hpPct(c) > phase.atHpPct) break;
    force = false;
    entered = true;
    c.phase = index;
    c.form = phase.form;
    if (phase.name) c.name = phase.name;
    for (const p of c.parts) {
      if (p.vital && p.hp <= 0) p.hp = Math.max(1, Math.round(p.maxHp * 0.25));
    }
    c.hp = sumHp(c);
    emit(f, { type: 'phaseChange', target: c.id, phase: index, form: phase.form, text: phase.text });
    sayRaw(f, 'boss', phase.text);
    // The change shakes off what held it.
    const kept = [];
    for (const s of c.statuses) {
      if (s.status === 'stun' || s.status === 'frostbite' || s.status === 'shocked' || s.status === 'blind') {
        emitExpired(f, c, s, 'replaced');
      } else kept.push(s);
    }
    c.statuses = kept;
    const hpBefore = c.parts.map((p) => p.hp);
    if (phase.healPct && phase.healPct > 0) {
      const healed = healCreature(c, (c.maxHp * phase.healPct) / 100);
      if (healed > 0) emit(f, { type: 'heal', target: c.id, amount: healed, hp: c.hp, source: 'trigger' });
    }
    // Every part the change touched is reported (the vital ones always: they were just saved from 0).
    c.parts.forEach((p, i) => {
      if (p.vital || p.hp !== hpBefore[i]) emit(f, { type: 'partDamaged', target: c.id, part: p.id, hp: p.hp, maxHp: p.maxHp, condition: p.condition, previous: p.condition });
    });
    c.cooldowns = {};
  }
  if (entered) chooseIntent(f, c);
  return entered;
}

// --- death ------------------------------------------------------------------------------------------------------

export function kill(f: Fight, target: Combatant, opts: { killer?: Combatant | undefined; cause: DeathCause; gib?: boolean }): void {
  if (!target.alive) return;
  const def = defOf(target);
  const cause = opts.cause;
  const leavesCorpse = !isHero(target) && !opts.gib && !!def?.leavesCorpse && opts.cause !== 'expired';
  target.alive = false;
  target.corpse = leavesCorpse;
  target.gauge = 0;
  delete target.intent;
  target.statuses = [];
  target.buffs = [];
  if (!isHero(target)) {
    // `hp` is Σ parts (contract): a dead creature has nothing left anywhere; `condition` keeps what was cut off.
    for (const p of target.parts) p.hp = 0;
    target.hp = 0;
  }

  if (opts.gib) {
    const trunk = trunkOf(target);
    const ev: CombatEventOf<'dismember'> = { type: 'dismember', target: target.id, part: trunk.id, role: trunk.role, kind: 'gib', intensity: 3 };
    if (opts.killer) ev.actor = opts.killer.id;
    emit(f, ev);
    emit(f, { type: 'gore', target: target.id, kind: 'gibs', intensity: 3 });
  }
  const death: CombatEventOf<'death'> = { type: 'death', target: target.id, cause: opts.cause, leavesCorpse };
  if (opts.killer && opts.killer !== target) death.killer = opts.killer.id;
  emit(f, death);

  if (isHero(target)) {
    say(f, 'death', P.HERO_DEATH[opts.cause] ?? P.HERO_DEATH.default, { target });
    return;
  }
  if (opts.gib) say(f, 'gore', P.GIBBED, { target });
  else if (isHireling(target)) {
    // one of the company (ADR 0030): told by name, never as a thing
    if (cause !== 'decapitated') say(f, 'death', cause === 'bleed' || cause === 'burn' || cause === 'blight' ? P.COMPANY.deathSlow : P.COMPANY.death, { target });
  } else if (cause === 'executed' || cause === 'bleed' || cause === 'burn' || cause === 'blight' || cause === 'expired') {
    say(f, 'death', P.FOE_DEATH[cause], { target });
  } else if (cause !== 'decapitated') {
    const pool = target.tags.includes('swarm')
      ? P.FOE_DEATH.swarm
      : target.tags.includes('undead')
        ? P.FOE_DEATH.undead
        : target.tags.includes('eldritch')
          ? P.FOE_DEATH.eldritch
          : target.tags.includes('beast')
            ? P.FOE_DEATH.beast
            : target.tags.includes('human')
              ? P.FOE_DEATH.human
              : P.FOE_DEATH.default;
    say(f, 'death', pool, { target });
  }
  if (opts.gib) onDismember(f, opts.killer, target);

  // The line closes up; a fallen summon gives the hero the front rank back.
  for (const m of closeRanks(f.state, target.side)) emit(f, { type: 'move', target: m.c.id, from: m.from, to: m.to });

  const killer = opts.killer;
  if (killer && killer.alive && killer.side !== target.side) {
    fireTriggers(f, killer, 'kill', target);
    if (isHero(killer) && target.side === 'enemy') {
      stressHeroBy(f, target.tier === 'boss' ? STRESS.killBoss : target.tier === 'elite' ? STRESS.killElite : STRESS.kill, 'kill');
    }
    if (isHireling(killer) && target.side === 'enemy') stressHireling(f, killer, HIRELING_STRESS.kill, 'kill');
  }
  // ADR 0030: a comrade down shakes whoever is left of the company, the hero included
  if (isHireling(target)) {
    for (const c of hirelings(f.state)) stressHireling(f, c, HIRELING_STRESS.comradeFell, 'gore', killer && killer.side !== target.side ? killer : undefined);
    if (heroCombatant(f).alive) stressHeroBy(f, HERO_STRESS_HIRELING_FELL, 'gore');
  }
  // (A `kill` trigger may already have devoured it: `ghoul_hunger`.)
  if (leavesCorpse && target.corpse) {
    for (const c of living(f.state, 'hero')) fireTriggers(f, c, 'corpseCreated', target);
    for (const c of living(f.state, 'enemy')) fireTriggers(f, c, 'corpseCreated', target);
  }
}

// --- the hero ---------------------------------------------------------------------------------------------------

const WOUND_STRESS: Partial<Record<Wound['type'], number>> = {
  mangled: STRESS.mangled,
  severed: STRESS.severed,
  eyeInjured: STRESS.eyeInjured,
  eyeLost: STRESS.eyeLost,
  fracture: STRESS.fracture,
  concussion: STRESS.concussion,
};

/** Events, prose, stress and triggers for wounds the hero just received. */
export function reportHeroWounds(f: Fight, wounds: readonly Wound[], actor?: Combatant): void {
  if (wounds.length === 0) return;
  const c = f.state.combatants[0] as Combatant;
  f.heroDirty = true;
  for (const w of wounds) {
    const ev: CombatEventOf<'wound'> = { type: 'wound', target: c.id, wound: w.type };
    if (w.part) ev.part = w.part;
    if (w.eye) ev.eye = w.eye;
    emit(f, ev);
    const partName = w.eye ? P.EYE_NAMES[w.eye] : w.part ? (partOf(c, w.part)?.name ?? w.part) : 'body';
    if (w.type === 'severed' && w.part) {
      const role: PartRole = partOf(c, w.part)?.role ?? 'arm';
      const dis: CombatEventOf<'dismember'> = { type: 'dismember', target: c.id, part: w.part, role, kind: 'sever', intensity: 3 };
      if (actor) dis.actor = actor.id;
      emit(f, dis);
      say(f, 'gore', P.SEVERED.hero, { target: c, part: partName });
      for (const other of f.state.combatants) if (other.alive) fireTriggers(f, other, 'goreSeen', c);
      if (actor && actor.alive) fireTriggers(f, actor, 'dismember', c);
    } else if (w.type === 'mangled') {
      emit(f, { type: 'gore', target: c.id, part: w.part as CreaturePartId, kind: 'spray', intensity: 2 });
      say(f, 'gore', P.MANGLED.hero, { target: c, part: partName });
    } else {
      const pool = P.WOUND[w.type];
      if (pool) say(f, 'wound', pool.hero, { actor: actor ?? c, target: c, part: partName });
    }
    const stress = WOUND_STRESS[w.type];
    if (stress && c.alive) stressHeroBy(f, stress, 'wound');
    if (c.alive) fireTriggers(f, c, 'woundTaken', actor);
  }
}

function hurtHero(f: Fight, spec: DamageSpec, amount: number, mitigated: number): DamageOutcome {
  const c = spec.target;
  const hero = f.hero;
  const part = spec.part.id as BodyPartId;
  const wasOnDoor = hero.body.deathsDoor;
  const hpBefore = c.hp;
  // R5: the Door grows heavier with every step of the escalation.
  const doorResist = effStat(f.state, c, 'deathblowResist') - ESCALATION_DOOR_STEP * escalationOf(f.state).steps;
  const res = damageHeroPart(
    hero,
    part,
    amount,
    {
      maxHp: c.stats.maxHp,
      damageType: spec.damageType,
      injuryResist: effStat(f.state, c, 'injuryResist'),
      deathblowResist: doorResist,
      severChance: spec.severChance ?? 0,
      cannotBeSevered: hasRule(c, 'iron_flesh'),
      crit: spec.crit,
      noInjuries: !!spec.noInjuries,
      noDeathblow: !!spec.noDeathblow,
    },
    f.gen,
  );
  const actorId = spec.actor?.id;
  const total = res.dealt + res.overflow;
  if (res.dealt > 0 || res.overflow === 0) {
    const ev: CombatEventOf<'damage'> = {
      type: 'damage',
      target: c.id,
      part,
      amount: res.dealt,
      mitigated,
      damageType: spec.damageType,
      crit: spec.crit,
      hp: hpBefore - res.dealt,
      source: spec.source,
    };
    if (actorId) ev.actor = actorId;
    emit(f, ev);
  }
  if (res.overflow > 0) {
    emit(f, { type: 'damage', target: c.id, part: 'torso', amount: res.overflow, mitigated: 0, damageType: spec.damageType, crit: false, hp: hpBefore - total, source: 'overflow' });
  }
  goreFor(f, spec, res.dealt);
  // Mirror first (partDamaged / deathsDoor events), then tell what it means.
  syncHeroBody(f);
  if (res.enteredDeathsDoor || (!wasOnDoor && hero.body.deathsDoor)) {
    emit(f, { type: 'gore', target: c.id, kind: 'pool', intensity: 2 });
    say(f, 'death', P.DEATHS_DOOR.enter);
  }
  reportHeroWounds(f, res.wounds, spec.actor);
  if (res.dead) {
    kill(f, c, { killer: spec.actor, cause: spec.cause ?? (wasOnDoor ? 'deathblow' : 'damage') });
    return { dealt: total, killed: true };
  }
  if (res.deathblowResisted === true) {
    emit(f, { type: 'deathblowResisted', target: c.id, chance: clamp(doorResist, 0, 95) });
    say(f, 'death', P.DEATHS_DOOR.resisted);
  }
  if (!wasOnDoor && hero.body.deathsDoor && c.alive) {
    stressHeroBy(f, STRESS.deathsDoor, 'deathsDoor');
    if (c.alive) fireTriggers(f, c, 'deathsDoor');
    // ADR 0030: the company sees its paymaster go down on one knee
    for (const h of hirelings(f.state)) stressHireling(f, h, HIRELING_STRESS.heroAtDeathsDoor, 'horror');
  }
  if (f.heroDirty && c.alive) refreshHero(f);
  return { dealt: total, killed: false };
}

// --- stress -----------------------------------------------------------------------------------------------------

/** Add (or relieve) hero stress with every consequence: resolve test, affliction / virtue, heart attack. */
export function stressHeroBy(f: Fight, amount: number, reason: StressReason, actor?: Combatant): void {
  const c = f.state.combatants[0] as Combatant;
  if (!c.alive || amount === 0) return;
  let value = amount;
  if (value > 0 && actor) value *= Math.max(0, 1 + effStat(f.state, actor, 'stressDealt') / 100);
  const mind = f.hero.mind;
  let resist = effStat(f.state, c, 'stressResist');
  // One enemy can frighten only so much in one fight (`STRESS_CAP_PER_ENEMY`): the rest of its dread is spent.
  // The measure is the stress that actually LANDS — after the hero's resistance (a vulnerable mind fills the
  // measure sooner, it does not overflow it) and before what the landing sets off (a virtue's relief or a heart
  // attack's reset lower the mind, not the enemy's count).
  // And one FIGHT only so much, from every source together (`FIGHT_STRESS_BUDGET`): wounds, Death's Door and the
  // dark count here too, measured the same way.
  const tally = f.state.tally;
  if (value > 0 && tally) {
    const capped = actor && actor.side !== c.side ? actor : undefined;
    const dealt = capped ? (tally.stressBy?.[capped.id] ?? 0) : 0;
    const total = tally.stressTotal ?? 0;
    let landing = Math.min(stressAfterHeroResist(value, resist), Math.max(0, FIGHT_STRESS_BUDGET[fightKind(f.state)] - total));
    if (capped) landing = Math.min(landing, Math.max(0, STRESS_CAP_PER_ENEMY[capped.tier] - dealt));
    if (landing <= 0) return;
    const counted = Math.min(landing, Math.max(0, STRESS_MAX - mind.stress));
    tally.stressTotal = total + counted;
    if (capped) (tally.stressBy ??= {})[capped.id] = dealt + counted;
    // Already resisted: hand sim/body the final amount.
    value = landing;
    resist = 0;
  }
  const hadAffliction = mind.affliction;
  const hadVirtue = mind.virtue;
  const res = stressHero(f.hero, value, { attributes: c.attributes ?? defaultAttributes(), rules: c.rules }, resist, reason, f.state.rng);
  c.stress = mind.stress;
  if (res.delta !== 0) {
    const ev: CombatEventOf<'stress'> = { type: 'stress', target: c.id, delta: res.delta, stress: res.stress, reason };
    // contract-11: who did it, when someone did (the attacker, the creature whose sight is the horror).
    if (actor && actor !== c) ev.actor = actor.id;
    emit(f, ev);
  }
  if (res.resolve) {
    emit(f, { type: 'resolveTest', target: c.id, virtueChance: res.resolve.virtueChance });
    say(f, 'stress', P.RESOLVE.test);
    if (res.resolve.affliction) {
      const def = afflictionDef(res.resolve.affliction);
      const bark = def.barks.length > 0 ? (def.barks[f.out.length % def.barks.length] as string) : undefined;
      emit(f, bark ? { type: 'affliction', target: c.id, affliction: def.id, bark } : { type: 'affliction', target: c.id, affliction: def.id });
      say(f, 'stress', P.RESOLVE.affliction, { name: def.name });
      fireTriggers(f, c, 'afflicted');
    } else if (res.resolve.virtue) {
      const def = virtueDef(res.resolve.virtue);
      const bark = def.barks.length > 0 ? (def.barks[f.out.length % def.barks.length] as string) : undefined;
      emit(f, bark ? { type: 'virtue', target: c.id, virtue: def.id, bark } : { type: 'virtue', target: c.id, virtue: def.id });
      say(f, 'stress', P.RESOLVE.virtue, { name: def.name });
      fireTriggers(f, c, 'virtuous');
    }
  }
  if (mind.affliction !== hadAffliction || mind.virtue !== hadVirtue) f.heroDirty = true;
  if (res.heartAttack) {
    emit(f, { type: 'heartAttack', target: c.id });
    say(f, 'death', P.DEATHS_DOOR.heartAttack);
    const r = heroHeartAttack(f.hero);
    syncHeroBody(f);
    if (r.dead) {
      kill(f, c, { cause: 'heartAttack' });
      return;
    }
    say(f, 'death', P.DEATHS_DOOR.enter);
    fireTriggers(f, c, 'deathsDoor');
  }
  if (f.heroDirty && c.alive) refreshHero(f);
}

function defaultAttributes(): Attributes {
  return { STR: 10, AGI: 10, VIT: 10, INT: 10, WIL: 10, PER: 10, LCK: 10 };
}

const heroCombatant = (f: Fight): Combatant => f.state.combatants[0] as Combatant;

/**
 * post-MVP hirelings (ADR 0030): stress on a hired fighter. One bar, 0..HIRELING_STRESS_MAX, one consequence: at
 * the top the nerve breaks (`HIRELING_BROKEN` until the fight ends; sim/party lets them go when it does). Positive
 * amounts go through the dealer's `stressDealt` and the class's `stressResist`; relief is taken as given.
 * No budget and no per-enemy cap: those protect the hero's 200-point bar and its heart attack, which a hireling
 * does not have. Draws nothing from the rng.
 */
export function stressHireling(f: Fight, c: Combatant, amount: number, reason: StressReason, actor?: Combatant): void {
  if (!c.alive || !isHireling(c) || amount === 0) return;
  let value = amount;
  if (value > 0) {
    if (actor) value *= Math.max(0, 1 + effStat(f.state, actor, 'stressDealt') / 100);
    value *= Math.max(0, 1 - clamp(effStat(f.state, c, 'stressResist'), -100, 90) / 100);
    value = Math.max(1, Math.round(value));
  } else value = Math.round(value);
  const before = c.stress;
  c.stress = clamp(before + value, 0, HIRELING_STRESS_MAX);
  const delta = c.stress - before;
  if (delta === 0) return;
  const ev: CombatEventOf<'stress'> = { type: 'stress', target: c.id, delta, stress: c.stress, reason };
  if (actor && actor !== c) ev.actor = actor.id;
  emit(f, ev);
  if (before < HIRELING_STRESS_MAX && c.stress >= HIRELING_STRESS_MAX && !c.buffs.some((b) => b.name === HIRELING_BROKEN.name)) {
    c.buffs.push({ name: HIRELING_BROKEN.name, bonus: { modifiers: HIRELING_BROKEN.modifiers.map((m) => ({ ...m })) }, turnsLeft: -1, positive: false });
    emit(f, { type: 'buffApplied', target: c.id, name: HIRELING_BROKEN.name, turns: -1, positive: false });
    say(f, 'stress', P.COMPANY.broken, { target: c });
  }
}

/** Stress "damage" against a creature: it has no mind to break, so it loses its moment instead (ATB gauge). */
export function falter(f: Fight, actor: Combatant | undefined, target: Combatant, amount: number): void {
  if (!target.alive || amount <= 0) return;
  const before = target.gauge;
  target.gauge = clamp(target.gauge - amount * 20, 0, ATB_GAUGE_MAX);
  const delta = Math.round(target.gauge - before);
  if (delta === 0) return;
  const ev: CombatEventOf<'gauge'> = { type: 'gauge', target: target.id, delta, gauge: Math.round(target.gauge) };
  if (actor) ev.actor = actor.id;
  emit(f, ev);
  say(f, 'status', isHireling(target) ? P.forCompany(P.FALTER) : P.FALTER, { target });
}

// --- healing ----------------------------------------------------------------------------------------------------

/** Heal a combatant; returns HP restored. The hero heals through sim/body (worst part first, or `part`). */
export function heal(
  f: Fight,
  target: Combatant,
  amount: number,
  source: 'skill' | 'spell' | 'item' | 'status' | 'lifesteal' | 'trigger',
  actor?: Combatant,
  part?: CreaturePartId,
): number {
  if (!target.alive || amount <= 0) return 0;
  // R5: creatures stop mending once the dark has lost patience (the hero's vials and prayers still work).
  // (ADR 0030: a hireling is of the hero's making too — what mends them keeps working.)
  if (!isHero(target) && !isHireling(target) && escalationOf(f.state).active) return 0;
  let healed = 0;
  if (isHero(target)) {
    const scaled = amount * Math.max(0, 1 + effStat(f.state, target, 'healingReceived') / 100);
    const before = f.hero.body.wounds.length;
    const r = healHero(f.hero, Math.max(1, Math.round(scaled)), target.stats.maxHp, f.gen, part && part in f.hero.body.parts ? (part as BodyPartId) : undefined);
    healed = r.healed;
    if (healed > 0 || r.leftDeathsDoor) {
      const hpAfter = target.hp + healed;
      const ev: CombatEventOf<'heal'> = { type: 'heal', target: target.id, amount: healed, hp: hpAfter, source };
      if (actor) ev.actor = actor.id;
      if (part) ev.part = part;
      emit(f, ev);
    }
    syncHeroBody(f);
    if (r.leftDeathsDoor) {
      say(f, 'heal', P.DEATHS_DOOR.leave);
      if (f.hero.body.wounds.length > before) {
        const w = f.hero.body.wounds[f.hero.body.wounds.length - 1] as Wound;
        emit(f, { type: 'wound', target: target.id, wound: w.type });
      }
      refreshHero(f);
    }
    return healed;
  }
  const changed: CombatantPart[] = [];
  healed = healCreature(target, amount, changed);
  if (healed > 0) {
    const ev: CombatEventOf<'heal'> = { type: 'heal', target: target.id, amount: healed, hp: target.hp, source };
    if (actor) ev.actor = actor.id;
    emit(f, ev);
    for (const p of changed) emit(f, { type: 'partDamaged', target: target.id, part: p.id, hp: p.hp, maxHp: p.maxHp, condition: p.condition, previous: p.condition });
  }
  return healed;
}

