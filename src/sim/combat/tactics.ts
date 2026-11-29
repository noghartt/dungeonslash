/**
 * The hero's AI: the player's tactics (GDD §5). Ordered rules `when <conditions> do <action>`; the first enabled
 * rule whose conditions hold AND whose action is possible right now wins; otherwise the best usable weapon skill.
 * Planning never touches the rng (so `evaluateTactics` is a pure preview); random picks happen at execution.
 */
import { BASIC_SKILLS, ENEMY_TIERS, PARTY_MAX, RUNE_SKILL, WEAPON_TYPE_SKILLS, spellOfBase } from '../../data/ids';
import type { ItemBaseId, Rank, RuneId, SkillId, SpellForm, SpellId, SpellRequirementKind } from '../../data/ids';
import { findEnemy } from '../../data/enemies';
import { findSkill, getSkill, getStatusDef } from '../../data/skills';
import { getSpell } from '../../data/spells';
import type {
  ActionCost,
  CombatState,
  Combatant,
  Comparison,
  ComputedStats,
  Effect,
  Hero,
  ItemBaseDef,
  ItemInstance,
  RequirementCheck,
  SkillDef,
  SpellDef,
  SpellRequirements,
  TacticAction,
  TacticCondition,
  TacticRule,
  TargetPreference,
  TargetSpec,
} from '../types';
import { heroBonusSkills } from './create';
import { improvisedSkills, mainGrip } from './improvised';
import type { WeaponCtx } from './effects';
import { effectiveLight, hasStatus, heroOf, hpPct, isHero, living, occupies, opponents, partOf } from './fight';
import { beltPlacements, heroCanRun, heroHands, heroIsBlind, heroLegs, itemBase, itemBroken, itemGrantsSkill, runeElement } from './peers';
import { cannotSee, effStat, hasRule } from './stats';
import { FLEE_MAX, FLEE_MIN, FLEE_PER_EXTRA_ENEMY, FLEE_RETRY_BONUS, OIL_ELEMENT, ONE_LEG_FLEE_FACTOR } from './tuning';

// --- conditions -------------------------------------------------------------------------------------------------

export function compare(op: Comparison, a: number, b: number): boolean {
  switch (op) {
    case 'lt':
      return a < b;
    case 'lte':
      return a <= b;
    case 'eq':
      return a === b;
    case 'gte':
      return a >= b;
    case 'gt':
      return a > b;
    default:
      return false;
  }
}

const isTargetScoped = (c: TacticCondition): boolean => (c.kind === 'enemyHpPct' || c.kind === 'enemyStatus') && c.who === 'target';

/**
 * Does a condition hold, seen from `self` (the hero for tactics, an enemy for `EnemySkillUse.when`)? "Enemy"
 * always means the other side. Target-scoped conditions test `target`; without one they read as "any".
 */
export function conditionHolds(state: CombatState, self: Combatant, cond: TacticCondition, hero: Hero | undefined, target?: Combatant): boolean {
  switch (cond.kind) {
    case 'always':
      return true;
    case 'selfHpPct':
      return compare(cond.op, hpPct(self), cond.value);
    case 'selfPartHpPct': {
      const p = partOf(self, cond.part);
      return !!p && compare(cond.op, p.maxHp > 0 ? (p.hp / p.maxHp) * 100 : 0, cond.value);
    }
    case 'selfPartCondition': {
      const p = partOf(self, cond.part);
      return !!p && p.condition === cond.condition;
    }
    case 'selfStatus':
      return hasStatus(self, cond.status) === cond.present;
    case 'selfDeathsDoor':
      return self.deathsDoor === cond.present;
    case 'selfBlind':
      return cannotSee(self, isHero(self) && !!hero && heroIsBlind(hero)) === cond.present;
    case 'selfAffliction':
      return (isHero(self) && !!hero?.mind.affliction) === cond.present;
    case 'selfVirtue':
      return (isHero(self) && !!hero?.mind.virtue) === cond.present;
    case 'selfEssencePct':
      return compare(cond.op, self.maxEssence > 0 ? (self.essence / self.maxEssence) * 100 : 0, cond.value);
    case 'stress':
      return compare(cond.op, self.stress, cond.value);
    case 'enemyCount':
      return compare(cond.op, opponents(state, self).length, cond.value);
    case 'enemyTag':
      return opponents(state, self).some((e) => e.tags.includes(cond.tag)) === cond.present;
    case 'enemyTier':
      return opponents(state, self).some((e) => e.tier === cond.tier) === cond.present;
    case 'enemyIs':
      return opponents(state, self).some((e) => e.defId === cond.id) === cond.present;
    case 'enemyAtRank':
      return opponents(state, self).some((e) => occupies(e, cond.rank)) === cond.present;
    case 'enemyHpPct': {
      if (cond.who === 'target' && target) return compare(cond.op, hpPct(target), cond.value);
      const foes = opponents(state, self);
      if (cond.who === 'all') return foes.length > 0 && foes.every((e) => compare(cond.op, hpPct(e), cond.value));
      return foes.some((e) => compare(cond.op, hpPct(e), cond.value));
    }
    case 'enemyStatus': {
      if (cond.who === 'target' && target) return hasStatus(target, cond.status) === cond.present;
      const foes = opponents(state, self);
      if (cond.who === 'all') return foes.length > 0 && foes.every((e) => hasStatus(e, cond.status) === cond.present);
      // "any enemy has it" / "no enemy has it"
      return cond.present ? foes.some((e) => hasStatus(e, cond.status)) : !foes.some((e) => hasStatus(e, cond.status));
    }
    case 'corpsePresent':
      return state.combatants.some((c) => c.corpse) === cond.present;
    case 'light':
      return compare(cond.op, effectiveLight(state), cond.value);
    case 'turn':
      return compare(cond.op, self.turns + 1, cond.value);
    default: {
      const never: never = cond;
      return never;
    }
  }
}

// --- skills the hero has ----------------------------------------------------------------------------------------

export interface SkillSource {
  skillId: SkillId;
  from: 'mainHand' | 'offHand' | 'rune' | 'tree' | 'basic';
  /** The granting item, when there is one. */
  itemId?: string;
  /** False when the hand that holds the weapon is unusable, ammo is missing, etc. */
  usable: boolean;
  /**
   * ADR 0024: a main-hand skill used with a makeshift grip: `off` (the weapon arm ruined, a one-hander taken up by
   * the free other hand: `OFF_HAND_GRIP`) or `oneArm` (a two-hander swung with the one arm left: `ONE_ARM_GRIP`).
   */
  grip?: 'off' | 'oneArm';
}

function beltCount(hero: Hero, baseId: ItemBaseId): number {
  let n = 0;
  for (const p of beltPlacements(hero)) if (p.item.baseId === baseId) n += p.item.stack;
  return n;
}

function ammoBaseOf(skill: SkillDef, weapon: ItemBaseDef | undefined): ItemBaseId | undefined {
  if (!skill.cost?.ammo) return undefined;
  return weapon?.weapon?.ammo ?? skill.cost.ammo.baseId;
}

/** Skills granted by the loadout: main hand, off hand, runes in their sockets, tree / relic skills, basics. */
export function skillSources(hero: Hero, bonusSkills: readonly SkillId[]): SkillSource[] {
  const out: SkillSource[] = [];
  const seen = new Map<string, number>();
  // One entry per skill: the first source that grants it — unless that one is unusable (ruined arm, no ammo) and a
  // later one is not (the same rune in both weapons, a tree skill a weapon also grants).
  const push = (s: SkillSource): void => {
    if (!findSkill(s.skillId)) return;
    const at = seen.get(s.skillId);
    if (at === undefined) {
      seen.set(s.skillId, out.length);
      out.push(s);
    } else if (!(out[at] as SkillSource).usable && s.usable) out[at] = s;
  };
  const hands = heroHands(hero);
  const eq = hero.inventory.equipment;
  const grip = mainGrip(hero);
  for (const slot of ['mainHand', 'offHand'] as const) {
    const item = eq[slot];
    // post-MVP durability (ADR 0031): a broken item grants no skills (a broken weapon leaves the body attacks).
    if (!item || itemBroken(item)) continue;
    const base = itemBase(item);
    const w = base.weapon;
    if (!w) continue;
    const handOk = slot === 'mainHand' ? grip !== 'none' : hands.offHand;
    const makeshift = slot === 'mainHand' && (grip === 'off' || grip === 'oneArm') ? grip : undefined;
    for (const id of WEAPON_TYPE_SKILLS[w.type]) {
      const skill = getSkill(id);
      const ammo = ammoBaseOf(skill, base);
      const hasAmmo = !ammo || beltCount(hero, ammo) >= (skill.cost?.ammo?.count ?? 1);
      // A makeshift grip strikes; it cannot hold a stance or a guard (`riposte_stance`, `dig_in`).
      push(makeshift ? { skillId: id, from: slot, itemId: item.id, usable: hasAmmo && skill.target.side !== 'self', grip: makeshift } : { skillId: id, from: slot, itemId: item.id, usable: handOk && hasAmmo });
    }
    for (const rune of item.sockets ?? []) {
      if (!rune) continue;
      const id = RUNE_SKILL[rune as RuneId];
      if (id) push(makeshift ? { skillId: id, from: 'rune', itemId: item.id, usable: true, grip: makeshift } : { skillId: id, from: 'rune', itemId: item.id, usable: handOk });
    }
  }
  // A skill granted by an equipped item (a relic: Aldric's Oath's Smite) keeps that item's id, so its damage, the
  // worn penalty and the wear all go through the same weapon (ADR 0031); tree skills have none.
  for (const id of bonusSkills) {
    const granter = grantingItem(hero, id);
    push(granter ? { skillId: id, from: 'tree', itemId: granter.id, usable: true } : { skillId: id, from: 'tree', usable: true });
  }
  // ADR 0024: what the body still does when the weapon cannot (granted only while disarmed).
  for (const id of improvisedSkills(hero)) push({ skillId: id, from: 'basic', usable: true });
  for (const id of BASIC_SKILLS) push({ skillId: id, from: 'basic', usable: id === 'flee' ? heroCanRun(hero) : true });
  return out;
}

/** The equipped, unbroken item whose own bonus grants a skill (relic skills), if any. */
function grantingItem(hero: Hero, skillId: SkillId): ItemInstance | null {
  const eq = hero.inventory.equipment;
  for (const item of Object.values(eq)) {
    if (!item || itemBroken(item)) continue;
    if (itemGrantsSkill(item, skillId)) return item;
  }
  return null;
}

/**
 * The held weapon item behind a skill source (null for body attacks and basics): the granting item when it is held,
 * else, for a tree / relic skill, the main-hand weapon. Broken items strike with nothing (ADR 0031). One answer for
 * the damage roll (`weaponFor`), the worn penalty and the wear.
 */
export function weaponItemFor(hero: Hero, src: SkillSource): ItemInstance | null {
  const eq = hero.inventory.equipment;
  let item: ItemInstance | null | undefined = null;
  if (src.itemId) item = eq.mainHand?.id === src.itemId ? eq.mainHand : eq.offHand?.id === src.itemId ? eq.offHand : null;
  if (!item && src.from === 'tree') item = eq.mainHand;
  if (!item || itemBroken(item) || !itemBase(item).weapon) return null;
  return item;
}

/** The weapon behind a skill source: damage roll, type, and the elements riding on it (runes, oil). */
export function weaponFor(hero: Hero, src: SkillSource): WeaponCtx | undefined {
  const item = weaponItemFor(hero, src);
  if (!item) return undefined;
  const w = itemBase(item).weapon;
  if (!w) return undefined;
  const riders: WeaponCtx['riders'] = [];
  for (const rune of item.sockets ?? []) {
    if (!rune) continue;
    const element = runeElement(rune as RuneId);
    if (element && !riders.includes(element)) riders.push(element);
  }
  if (item.coating) {
    const element = OIL_ELEMENT[item.coating.oil];
    if (!riders.includes(element)) riders.push(element);
  }
  return { damage: w.damage, damageType: w.damageType, type: w.type, riders };
}

// --- spell requirements -----------------------------------------------------------------------------------------

/** Key of a tome's cooldown in `Combatant.cooldowns` (skill ids and spell ids are separate namespaces). */
export const spellCooldownKey = (spell: SpellId): string => `spell:${spell}`;

/** What a cast costs in this form, with `blood_magic` turning essence into blood. */
export function spellCost(spell: SpellDef, form: SpellForm, bloodMagic: boolean): ActionCost {
  return costPaid(form === 'tome' ? spell.tomeCost : (spell.scrollCost ?? {}), bloodMagic);
}

export function spellRequirements(spell: SpellDef, form: SpellForm): SpellRequirements {
  if (form !== 'tome' || !spell.tomeRequirements) return spell.requirements;
  const a = spell.requirements;
  const b = spell.tomeRequirements;
  const out: SpellRequirements = { ...a, ...b };
  if (a.attributes || b.attributes) {
    const attributes: NonNullable<SpellRequirements['attributes']> = { ...(a.attributes ?? {}) };
    for (const [k, v] of Object.entries(b.attributes ?? {})) {
      const key = k as keyof typeof attributes;
      attributes[key] = Math.max(attributes[key] ?? 0, v ?? 0);
    }
    out.attributes = attributes;
  }
  return out;
}

export interface CasterView {
  attributes: ComputedStats['attributes'];
  rules: readonly string[];
  /** Blind right now (lost eyes or the status), after rules that ignore it. */
  blind: boolean;
  stress: number;
  torsoHp: number;
  corpse: boolean;
  /**
   * The `scrollSlots` stat right now. A prepared slot with an index at or beyond it is SEALED (contract-5): the
   * scroll stays where it is and cannot be cast until the stat recovers.
   */
  scrollSlots: number;
}

/** contract-5: the slot's index is at or beyond the `scrollSlots` stat (same test as sim/inventory's). */
export function isSealedSlot(slot: number, scrollSlots: number): boolean {
  return slot >= Math.floor(scrollSlots + 1e-9);
}

/**
 * How a sealed slot shows up in a `RequirementCheck`: as the `attribute` requirement (the slot is lost because
 * the mind no longer holds it: Intellect, a concussion, an expired boon).
 */
export const SEALED_SLOT_REQUIREMENT: SpellRequirementKind = 'attribute';

export function requirementCheck(hero: Hero, spell: SpellDef, form: SpellForm, view: CasterView): RequirementCheck {
  const req = spellRequirements(spell, form);
  const failed: SpellRequirementKind[] = [];
  if (req.attributes) {
    for (const [k, v] of Object.entries(req.attributes)) {
      if ((view.attributes[k as keyof typeof view.attributes] ?? 0) < (v ?? 0)) {
        failed.push('attribute');
        break;
      }
    }
  }
  if (req.sight && view.blind) failed.push('sight');
  const hands = heroHands(hero);
  const eq = hero.inventory.equipment;
  if (req.freeHand) {
    const twoHander = !!eq.mainHand && itemBase(eq.mainHand).weapon?.hands === 2;
    const free = (hands.mainHand && !eq.mainHand) || (hands.offHand && !eq.offHand && !twoHander);
    if (!free) failed.push('freeHand');
  }
  if (req.bothArms && !(hands.mainHand && hands.offHand)) failed.push('bothArms');
  if (req.catalyst) {
    const off = eq.offHand;
    if (!(off && hands.offHand && itemBase(off).weapon?.type === 'catalyst')) failed.push('catalyst');
  }
  if ((req.stressMin !== undefined && view.stress < req.stressMin) || (req.stressMax !== undefined && view.stress > req.stressMax)) failed.push('stress');
  const cost = spellCost(spell, form, view.rules.includes('blood_magic'));
  if (cost.hp && view.torsoHp <= cost.hp) failed.push('blood');
  if (req.corpse && !view.corpse) failed.push('corpse');
  return { ok: failed.length === 0, failed };
}

export function casterView(state: CombatState, hero: Hero): CasterView {
  const c = heroOf(state);
  return {
    attributes: c.attributes ?? { STR: 10, AGI: 10, VIT: 10, INT: 10, WIL: 10, PER: 10, LCK: 10 },
    rules: hasRule(c, 'blood_magic') ? [...c.rules, 'blood_magic'] : c.rules,
    blind: cannotSee(c, heroIsBlind(hero)),
    stress: hero.mind.stress,
    torsoHp: hero.body.parts.torso.hp,
    corpse: state.combatants.some((x) => x.corpse),
    scrollSlots: effStat(state, c, 'scrollSlots'),
  };
}

// --- plans ------------------------------------------------------------------------------------------------------

export type Plan =
  | { kind: 'skill'; skill: SkillDef; src: SkillSource; candidates: Combatant[]; prefer: TargetPreference; chosen?: Combatant }
  | { kind: 'spell'; spell: SpellDef; form: SpellForm; item: ItemInstance; slot: number; candidates: Combatant[]; prefer: TargetPreference; chosen?: Combatant }
  | { kind: 'item'; item: ItemInstance; base: ItemBaseDef; slot: number; spec: TargetSpec; candidates: Combatant[]; prefer: TargetPreference; chosen?: Combatant }
  | { kind: 'flee' };

/** Why a planned action cannot happen (for commands: the rejection reason). */
export type PlanFailure = 'invalid' | 'unavailable' | 'requirements' | 'cannot_flee' | 'hand_unusable' | 'blind';

const TIER_ORDER = ENEMY_TIERS;

/** ADR 0030: the hero's line is full (the hero and three hirelings standing): no place for a summon. Never true alone. */
export function lineFull(state: CombatState): boolean {
  let standing = 0;
  for (const c of state.combatants) if (c.alive && c.side === 'hero' && c.kind !== 'summon') standing += 1;
  return standing >= PARTY_MAX;
}

/** Would these effects call something to the hero's side with no place to stand? */
export function noRoomToSummon(state: CombatState, effects: readonly Effect[]): boolean {
  return effects.some((e) => e.kind === 'summon' && e.side === 'hero') && lineFull(state);
}

/** Enemy-side combatants a hero action can reach. `extended_reach` adds a rank to single-target skills. */
export function reachable(state: CombatState, actor: Combatant, spec: TargetSpec, extended: boolean): Combatant[] {
  if (spec.side === 'self') return [actor];
  if (spec.side === 'ally') return living(state, actor.side);
  const foes = opponents(state, actor);
  let ranks: readonly Rank[] = spec.ranks;
  if (extended && spec.scope === 'single' && ranks.length > 0 && ranks.length < 4) {
    const max = Math.max(...ranks);
    if (max < 4) ranks = [...ranks, (max + 1) as Rank];
  }
  return foes.filter((e) => ranks.some((r) => occupies(e, r)));
}

/** Deterministic choice by preference (`random` is resolved at execution). */
export function preferTarget(candidates: readonly Combatant[], prefer: TargetPreference): Combatant | undefined {
  if (candidates.length === 0) return undefined;
  const best = (score: (c: Combatant) => number): Combatant => {
    let pick = candidates[0] as Combatant;
    let s = score(pick);
    for (let i = 1; i < candidates.length; i++) {
      const c = candidates[i] as Combatant;
      const v = score(c);
      if (v > s || (v === s && c.rank < pick.rank)) {
        pick = c;
        s = v;
      }
    }
    return pick;
  };
  switch (prefer) {
    case 'front':
    case 'random':
      return best((c) => -c.rank);
    case 'back':
      return best((c) => c.rank);
    case 'lowestHp':
      return best((c) => -c.hp);
    case 'highestHp':
      return best((c) => c.hp);
    case 'lowestHpPct':
      return best((c) => -hpPct(c));
    case 'marked':
      return best((c) => (hasStatus(c, 'marked') ? 1 : 0));
    case 'elite':
      return best((c) => TIER_ORDER.indexOf(c.tier));
    case 'caster':
      return best((c) => {
        const def = c.defId ? findEnemy(c.defId) : undefined;
        return def && !def.preferredRanks.includes(1) ? 1 : 0;
      });
    default:
      return candidates[0];
  }
}

/** Would an effect on `receiver` change anything right now? Rules that would do nothing are skipped. */
function effectUseful(state: CombatState, hero: Hero, receiver: Combatant, e: Effect): boolean {
  switch (e.kind) {
    case 'heal':
      return receiver.hp < receiver.maxHp && receiver.parts.some((p) => p.condition === 'ok' && p.hp < p.maxHp);
    case 'essence':
      return e.amount > 0 && receiver.essence < receiver.maxEssence;
    case 'stress':
      return e.amount < 0 && receiver.stress > 0;
    case 'status': {
      const positive = getStatusDef(e.status).positive;
      return positive && !hasStatus(receiver, e.status);
    }
    case 'cleanse': {
      const list = e.statuses === 'negative' ? null : e.statuses;
      return receiver.statuses.some((s) => {
        if (list ? !list.includes(s.status) : getStatusDef(s.status).positive) return false;
        return !(s.status === 'bleed' && e.maxSeverity === 'light' && s.severity === 'heavy');
      });
    }
    case 'treatWound':
      return isHero(receiver) && hero.body.wounds.some((w) => w.type === e.wound && !w.treated);
    case 'buff':
      return (e.positive ?? true) && !receiver.buffs.some((b) => b.name === e.name);
    case 'light':
      return e.amount > 0 && state.light < 100;
    case 'coatWeapon': {
      const weapon = hero.inventory.equipment.mainHand;
      return !!weapon && weapon.coating?.oil !== e.oil;
    }
    case 'summon':
      // (a full line has no room for one: `noRoomToSummon`, an unconditional requirement of the cast)
      return e.side !== 'hero' || !lineFull(state);
    case 'gauge':
      return e.amount > 0;
    default:
      return false;
  }
}

/** A self-aimed action is worth a turn when at least one of its effects would do something. */
function selfUseful(state: CombatState, hero: Hero, self: Combatant, effects: readonly Effect[]): boolean {
  for (const e of effects) if (effectUseful(state, hero, self, e)) return true;
  return false;
}

const isHealing = (effects: readonly Effect[]): boolean => effects.some((e) => e.kind === 'heal' || (e.kind === 'status' && e.status === 'regen'));

export function planIsHealing(plan: Plan): boolean {
  if (plan.kind === 'spell') return isHealing(plan.spell.effects);
  if (plan.kind === 'item') return isHealing(plan.base.consumable?.effects ?? []);
  if (plan.kind === 'skill') return plan.skill.target.side === 'self' && isHealing(plan.skill.effects);
  return false;
}

/** A cost as it is paid: under `blood_magic` every essence cost is a blood cost (HP from the torso). */
export function costPaid(cost: ActionCost | undefined, bloodMagic: boolean): ActionCost {
  if (!cost) return {};
  if (!bloodMagic || !cost.essence) return cost;
  const out: ActionCost = { ...cost, hp: (cost.hp ?? 0) + cost.essence };
  delete out.essence;
  return out;
}

function affordable(state: CombatState, hero: Hero, self: Combatant, id: string, cost: ActionCost | undefined): boolean {
  if ((self.cooldowns[id] ?? 0) > 0) return false;
  if (!cost) return true;
  const paid = costPaid(cost, hasRule(self, 'blood_magic'));
  if (paid.essence && self.essence < paid.essence) return false;
  if (paid.hp && hero.body.parts.torso.hp <= paid.hp) return false;
  return true;
}

function filterByTargetConds(state: CombatState, self: Combatant, hero: Hero, candidates: Combatant[], conds: readonly TacticCondition[]): Combatant[] {
  const scoped = conds.filter(isTargetScoped);
  if (scoped.length === 0) return candidates;
  return candidates.filter((c) => scoped.every((cond) => conditionHolds(state, self, cond, hero, c)));
}

export function planSkill(
  state: CombatState,
  hero: Hero,
  skillId: SkillId,
  prefer: TargetPreference,
  conds: readonly TacticCondition[],
  requireUseful: boolean,
): Plan | PlanFailure {
  const self = heroOf(state);
  if (skillId === 'flee') return fleeChance(state, hero) > 0 ? { kind: 'flee' } : 'cannot_flee';
  const skill = findSkill(skillId);
  if (!skill) return 'invalid';
  // `berserker_heart`: you cannot flee or defend.
  if (skillId === 'defend' && hasRule(self, 'berserker_heart')) return 'unavailable';
  const src = skillSources(hero, heroBonusSkills(state, hero)).find((s) => s.skillId === skillId);
  if (!src) return 'unavailable';
  if (!src.usable) return 'hand_unusable';
  if (!affordable(state, hero, self, skill.id, skill.cost)) return 'unavailable';
  let candidates = reachable(state, self, skill.target, hasRule(self, 'extended_reach'));
  if (skill.target.side === 'enemy') candidates = filterByTargetConds(state, self, hero, candidates, conds);
  if (candidates.length === 0) return 'unavailable';
  if (requireUseful && skill.target.side === 'self' && !selfUseful(state, hero, self, skill.effects)) return 'unavailable';
  return { kind: 'skill', skill, src, candidates, prefer };
}

/** The prepared scroll / tome to cast a spell from: the first slot that has it, can pay and passes requirements. */
export function planSpell(
  state: CombatState,
  hero: Hero,
  spellId: SpellId,
  prefer: TargetPreference,
  conds: readonly TacticCondition[],
  requireUseful: boolean,
  onlySlot?: number,
): Plan | { failure: PlanFailure; failed: SpellRequirementKind[] } {
  const self = heroOf(state);
  const view = casterView(state, hero);
  let failed: SpellRequirementKind[] = [];
  let failure: PlanFailure = 'unavailable';
  const scrolls = hero.inventory.scrolls;
  for (let slot = 0; slot < scrolls.length; slot++) {
    if (onlySlot !== undefined && slot !== onlySlot) continue;
    const item = scrolls[slot];
    if (!item || spellOfBase(item.baseId) !== spellId) continue;
    if (isSealedSlot(slot, view.scrollSlots)) {
      // A sealed slot is skipped by rules and refused to commands; another copy in an open slot may still do.
      failed = [SEALED_SLOT_REQUIREMENT];
      failure = 'requirements';
      continue;
    }
    const form: SpellForm = item.baseId.startsWith('tome_') ? 'tome' : 'scroll';
    const spell = getSpell(spellId);
    if (form === 'scroll' && (item.charges ?? 0) <= 0) continue;
    const cost = spellCost(spell, form, view.rules.includes('blood_magic'));
    if (form === 'tome' && (self.cooldowns[spellCooldownKey(spell.id)] ?? 0) > 0) continue;
    if (cost.essence && self.essence < cost.essence) continue;
    const check = requirementCheck(hero, spell, form, view);
    if (!check.ok) {
      failed = check.failed;
      failure = 'requirements';
      continue;
    }
    // ADR 0030: a spell that calls something to the hero's side needs a free place in the line. Checked here, for
    // tactics AND queued commands, before anything is spent (charges, essence, the corpse).
    if (noRoomToSummon(state, spell.effects)) continue;
    let candidates = reachable(state, self, spell.target, false);
    if (spell.target.side === 'enemy') candidates = filterByTargetConds(state, self, hero, candidates, conds);
    if (candidates.length === 0) continue;
    if (requireUseful && spell.target.side === 'self' && !selfUseful(state, hero, self, spell.effects)) continue;
    return { kind: 'spell', spell, form, item, slot, candidates, prefer };
  }
  return { failure, failed };
}

const ITEM_TARGET: Record<NonNullable<ItemBaseDef['consumable']>['target'], TargetSpec> = {
  self: { side: 'self', ranks: [], scope: 'single' },
  weapon: { side: 'self', ranks: [], scope: 'single' },
  none: { side: 'self', ranks: [], scope: 'single' },
  enemy: { side: 'enemy', ranks: [1, 2, 3, 4], scope: 'single' },
  allEnemies: { side: 'enemy', ranks: [1, 2, 3, 4], scope: 'all' },
};

export function planItem(
  state: CombatState,
  hero: Hero,
  match: { baseId: ItemBaseId } | { slot: number },
  prefer: TargetPreference,
  conds: readonly TacticCondition[],
  requireUseful: boolean,
): Plan | PlanFailure {
  const self = heroOf(state);
  const placements = beltPlacements(hero);
  const placement = 'slot' in match ? placements.find((p) => p.x === match.slot) : placements.find((p) => p.item.baseId === match.baseId);
  if (!placement) return 'unavailable';
  const base = itemBase(placement.item);
  const use = base.consumable;
  if (!use || !use.usableIn.includes('combat')) return 'invalid';
  const spec = ITEM_TARGET[use.target];
  let candidates = reachable(state, self, spec, false);
  if (spec.side === 'enemy') candidates = filterByTargetConds(state, self, hero, candidates, conds);
  if (candidates.length === 0) return 'unavailable';
  if (requireUseful && spec.side === 'self' && !selfUseful(state, hero, self, use.effects)) return 'unavailable';
  return { kind: 'item', item: placement.item, base, slot: placement.x, spec, candidates, prefer };
}

export function planAction(state: CombatState, hero: Hero, action: TacticAction, conds: readonly TacticCondition[]): Plan | null {
  switch (action.kind) {
    case 'skill': {
      const p = planSkill(state, hero, action.skillId, action.prefer ?? 'front', conds, true);
      return typeof p === 'string' ? null : p;
    }
    case 'spell': {
      const p = planSpell(state, hero, action.spellId, action.prefer ?? 'front', conds, true);
      return 'failure' in p ? null : p;
    }
    case 'item': {
      const p = planItem(state, hero, { baseId: action.baseId }, action.prefer ?? 'front', conds, true);
      return typeof p === 'string' ? null : p;
    }
    case 'defend': {
      const p = planSkill(state, hero, 'defend', 'front', conds, false);
      return typeof p === 'string' ? null : p;
    }
    case 'flee':
      return fleeChance(state, hero) > 0 ? { kind: 'flee' } : null;
    default:
      return null;
  }
}

/**
 * Fallback (GDD §5): the best usable weapon skill by `SkillDef.priority`. Area skills are worth more with more
 * targets, finishers when they would finish; skills with priority 0 (stances, guards, ammo) are never picked.
 */
export function planFallback(state: CombatState, hero: Hero): Plan | null {
  const self = heroOf(state);
  const extended = hasRule(self, 'extended_reach');
  let best: Plan | null = null;
  let bestScore = -Infinity;
  for (const src of skillSources(hero, heroBonusSkills(state, hero))) {
    if (!src.usable) continue;
    const skill = getSkill(src.skillId);
    const priority = skill.priority ?? 0;
    if (priority <= 0 || skill.target.side !== 'enemy' || skill.cost?.ammo) continue;
    if (!affordable(state, hero, self, skill.id, skill.cost)) continue;
    const candidates = reachable(state, self, skill.target, extended);
    if (candidates.length === 0) continue;
    let score = priority;
    if (skill.target.scope === 'all') score += 3 * (candidates.length - 2);
    for (const e of skill.effects) {
      if (e.kind === 'damage' && e.executeBelowPct !== undefined && candidates.some((c) => hpPct(c) <= (e.executeBelowPct as number))) score += 10;
    }
    if (score > bestScore) {
      bestScore = score;
      const execute = skill.effects.find((e) => e.kind === 'damage' && e.executeBelowPct !== undefined);
      best = { kind: 'skill', skill, src, candidates, prefer: execute ? 'lowestHpPct' : 'lowestHp' };
    }
  }
  return best;
}

function aimsAtEnemy(plan: Plan): boolean {
  if (plan.kind === 'flee') return false;
  const spec = plan.kind === 'skill' ? plan.skill.target : plan.kind === 'spell' ? plan.spell.target : plan.spec;
  return spec.side === 'enemy';
}

/** Which rule fires now: index −1 = fallback. Null plan = nothing at all is possible. */
export function decide(state: CombatState, hero: Hero, tactics: readonly TacticRule[]): { index: number; rule: TacticRule | null; plan: Plan | null } {
  const self = heroOf(state);
  for (let i = 0; i < tactics.length; i++) {
    const rule = tactics[i] as TacticRule;
    if (!rule.enabled) continue;
    let ok = true;
    for (const cond of rule.when) {
      if (isTargetScoped(cond)) continue;
      if (!conditionHolds(state, self, cond, hero)) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    const plan = planAction(state, hero, rule.do, rule.when);
    if (!plan) continue;
    // An action that is not aimed at an enemy has no target to test: its `who: 'target'` conditions read as
    // "any enemy" (so "when the target bleeds → flee" does not fire against nobody bleeding).
    if (!aimsAtEnemy(plan)) {
      let holds = true;
      for (const cond of rule.when) if (isTargetScoped(cond) && !conditionHolds(state, self, cond, hero)) holds = false;
      if (!holds) continue;
    }
    return { index: i, rule, plan };
  }
  return { index: -1, rule: null, plan: planFallback(state, hero) };
}

export function planToAction(plan: Plan | null): TacticAction {
  if (!plan) return { kind: 'defend' };
  switch (plan.kind) {
    case 'skill':
      return plan.skill.id === 'defend' ? { kind: 'defend' } : { kind: 'skill', skillId: plan.skill.id, prefer: plan.prefer };
    case 'spell':
      return { kind: 'spell', spellId: plan.spell.id, prefer: plan.prefer };
    case 'item':
      return { kind: 'item', baseId: plan.item.baseId, prefer: plan.prefer };
    default:
      return { kind: 'flee' };
  }
}

// --- flee -------------------------------------------------------------------------------------------------------

/** Flee chance in percent right now (0 when fleeing is impossible). */
export function fleeChance(state: CombatState, hero: Hero): number {
  if (state.outcome || !state.context.canFlee || !heroCanRun(hero)) return 0;
  const self = heroOf(state);
  if (!self.alive || hasRule(self, 'berserker_heart')) return 0;
  const foes = living(state, 'enemy').length;
  const attempts = state.tally?.fleeAttempts ?? 0;
  const chance = effStat(state, self, 'fleeChance') - FLEE_PER_EXTRA_ENEMY * Math.max(0, foes - 1) + FLEE_RETRY_BONUS * attempts;
  const clamped = Math.max(FLEE_MIN, Math.min(FLEE_MAX, chance));
  // R5: one useless leg does not forbid flight, it makes it a crawl.
  return Math.max(1, Math.round(heroLegs(hero) >= 2 ? clamped : clamped * ONE_LEG_FLEE_FACTOR));
}
