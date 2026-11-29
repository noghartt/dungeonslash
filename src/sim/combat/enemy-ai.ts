/**
 * Creature AI (enemies and summons): a weighted choice among the skills that are usable right now, announced as
 * a visible intent at the end of the creature's own turn and carried out on its next one (GDD §11 "intent").
 */
import type { SkillId } from '../../data/ids';
import { findSkill, getSkill } from '../../data/skills';
import type { Combatant, EnemySkillUse, Intent, SkillDef } from '../types';
import { freeEnemyRanks } from './create';
import { allies, defOf, emit, escalationOf, fightKind, hasStatus, hpPct, isHero, isHireling, occupies, opponents } from './fight';
import type { Fight } from './fight';
import { conditionHolds } from './tactics';
import { FIGHT_STRESS_BUDGET, HERO_TARGET_WEIGHT, IMPROVISED_FOE_SHARE, MAX_SUMMONS, STRESS_CAP_PER_ENEMY } from './tuning';

const FLAIL: SkillId = 'enemy_flail';
/** How much more a hireling's single-target attack is drawn to an enemy at 0% HP than to one at full HP. */
const HIRELING_FOCUS = 3;

/**
 * ADR 0024: a creature whose every arm is ruined cannot use what needs hands (blades, bows, claws); it kicks,
 * butts and bites instead, with the share of its choices those skills had.
 */
const ARMED_ANIMS: ReadonlySet<string> = new Set(['swing_light', 'swing_heavy', 'thrust', 'stab', 'shoot', 'throw', 'claw']);
const FOE_IMPROVISED: readonly SkillId[] = ['enemy_kick', 'enemy_headbutt', 'enemy_bite'];

/** Has arms, and none of them works. */
export function armless(c: Combatant): boolean {
  let arms = 0;
  for (const p of c.parts) {
    if (p.role !== 'arm') continue;
    if (p.condition === 'ok') return false;
    arms += 1;
  }
  return arms > 0;
}

export const isFoeImprovised = (id: string): boolean => (FOE_IMPROVISED as readonly string[]).includes(id);

/**
 * How hard an armless creature's kick or bite lands: `IMPROVISED_FOE_SHARE` of the mean damage of the armed skills
 * it lost (by their weights), never less than the skill's own numbers.
 */
export function foeImprovisedMult(c: Combatant, skill: SkillDef): number {
  const mean = (d: SkillDef): number => {
    const e = d.effects.find((x) => x.kind === 'damage' && x.damageType !== 'stress');
    return e && e.kind === 'damage' ? (e.amount.min + e.amount.max) / 2 : 0;
  };
  let sum = 0;
  let weight = 0;
  for (const use of skillUses(c)) {
    const s = findSkill(use.skillId);
    if (!s || !ARMED_ANIMS.has(s.anim) || use.weight <= 0) continue;
    const m = mean(s);
    if (m <= 0) continue;
    sum += m * use.weight;
    weight += use.weight;
  }
  const own = mean(skill);
  return weight > 0 && own > 0 ? Math.max(1, (IMPROVISED_FOE_SHARE * sum) / weight / own) : 1;
}

/** Can this body still do the improvised attack: a leg that works for a kick, a head for the rest. */
function improvisedPossible(c: Combatant, id: SkillId): boolean {
  if (id === 'enemy_kick') return c.parts.some((p) => p.role === 'leg' && p.condition === 'ok');
  return c.parts.some((p) => p.role === 'head' && p.condition === 'ok');
}

/** The skill list in force: the current boss phase's, else the def's. */
export function skillUses(c: Combatant): readonly EnemySkillUse[] {
  const def = defOf(c);
  if (!def) return [];
  if (def.phases && c.phase !== undefined) {
    for (let i = Math.min(c.phase, def.phases.length - 1); i >= 0; i--) {
      const skills = def.phases[i]?.skills;
      if (skills) return skills;
    }
  }
  return def.skills;
}

/** Skills a creature can no longer use because the part they need is mangled or gone (all arms: armed skills). */
export function disabledSkills(c: Combatant): Set<string> {
  const out = new Set<string>();
  const def = defOf(c);
  if (!def) return out;
  for (const p of c.parts) {
    if (p.condition === 'ok') continue;
    const pd = def.parts.find((x) => x.id === p.id);
    if (pd?.disablesSkills) for (const s of pd.disablesSkills) out.add(s);
  }
  if (armless(c)) {
    for (const use of skillUses(c)) {
      const skill = findSkill(use.skillId);
      if (skill && ARMED_ANIMS.has(skill.anim)) out.add(skill.id);
    }
  }
  return out;
}

/** ADR 0030: did a hireling walk into this fight (alive or not)? */
const hadCompany = (f: Fight): boolean => f.state.combatants.some((x) => x.kind === 'hireling');

/** HP of the parts that still work, as a percent of their maxima: what mending can still restore is `100 −` this. */
export function mendablePct(t: Combatant): number {
  let hp = 0;
  let max = 0;
  for (const p of t.parts) {
    if (p.condition !== 'ok') continue;
    hp += p.hp;
    max += p.maxHp;
  }
  return max > 0 ? (hp / max) * 100 : 100;
}

/** Would this mending skill do anything for `t`: HP to restore in a working part, or a status it removes. */
function helped(t: Combatant, skill: SkillDef): boolean {
  for (const e of skill.effects) {
    if (e.kind === 'heal' && mendablePct(t) < 100) return true;
    if (e.kind === 'cleanse' && t.statuses.some((s) => (e.statuses === 'negative' ? true : e.statuses.includes(s.status)))) return true;
  }
  return false;
}

/** Possible receivers of a creature's skill (before the pick). */
function candidates(f: Fight, c: Combatant, skill: SkillDef): Combatant[] {
  const spec = skill.target;
  if (spec.side === 'self') return [c];
  if (spec.side === 'ally') return allies(f.state, c);
  return opponents(f.state, c).filter((t) => spec.ranks.length === 0 || spec.ranks.some((r) => occupies(t, r)));
}

function wouldDoSomething(f: Fight, c: Combatant, skill: SkillDef, targets: readonly Combatant[]): boolean {
  let useful = false;
  // R5: once the dark has lost patience no creature heals or regenerates, so mending one is a wasted turn.
  const mends = (t: Combatant): boolean => isHero(t) || isHireling(t) || !escalationOf(f.state).active;
  for (const e of skill.effects) {
    const self = e.to === 'self' || skill.target.side === 'self';
    switch (e.kind) {
      case 'summon': {
        if (e.side === 'enemy' && freeEnemyRanks(f.state) < 1) return false;
        // A summoner keeps at most MAX_SUMMONS of its calling on the field.
        let summoned = 0;
        for (const x of f.state.combatants) if (x.alive && x.side === c.side && x.kind === 'summon') summoned += 1;
        if (summoned >= MAX_SUMMONS) return false;
        useful = true;
        break;
      }
      case 'consumeCorpse':
        if (!f.state.combatants.some((x) => x.corpse)) return false;
        break;
      case 'heal':
        // (a hireling judges by what can be mended: HP missing from parts that still work)
        if (isHireling(c) ? (self ? mendablePct(c) < 90 : targets.some((t) => mendablePct(t) < 80)) : self ? hpPct(c) < 90 && mends(c) : targets.some((t) => hpPct(t) < 80 && mends(t))) useful = true;
        break;
      case 'status':
        if (e.status === 'regen' && !(self ? mends(c) : targets.some(mends))) break;
        if (self ? !hasStatus(c, e.status) : true) useful = true;
        break;
      case 'buff':
        if (self ? !c.buffs.some((b) => b.name === e.name) : true) useful = true;
        break;
      // ADR 0030 (hireling skills; no creature of the bestiary cleanses or soothes): worth a turn only when
      // somebody carries what it removes / is frightened at all.
      case 'cleanse': {
        const has = (t: Combatant): boolean => t.statuses.some((s) => (e.statuses === 'negative' ? true : e.statuses.includes(s.status)));
        if (self ? has(c) : targets.some(has)) useful = true;
        break;
      }
      case 'stress':
        if (e.amount >= 0) useful = true;
        else if (self ? c.stress > 0 : targets.some((t) => t.stress > 0)) useful = true;
        break;
      case 'damage':
        // Dread that can no longer land is not worth a turn: its own measure of this hero is spent
        // (`STRESS_CAP_PER_ENEMY`), or the fight's (`FIGHT_STRESS_BUDGET`).
        if (e.damageType === 'stress' && !self && c.side === 'enemy' && targets.every(isHero)) {
          const tally = f.state.tally;
          const own = STRESS_CAP_PER_ENEMY[c.tier] - (tally?.stressBy?.[c.id] ?? 0);
          const fight = FIGHT_STRESS_BUDGET[fightKind(f.state)] - (tally?.stressTotal ?? 0);
          if (own > 0 && fight > 0) useful = true;
          break;
        }
        useful = true;
        break;
      default:
        useful = true;
    }
  }
  return useful;
}

function usable(f: Fight, c: Combatant, use: EnemySkillUse, disabled: Set<string>): { skill: SkillDef; targets: Combatant[] } | null {
  const skill = findSkill(use.skillId);
  if (!skill || disabled.has(skill.id)) return null;
  if ((c.cooldowns[skill.id] ?? 0) > 0) return null;
  if (skill.userRanks && !skill.userRanks.some((r) => occupies(c, r))) return null;
  if (use.when) for (const cond of use.when) if (!conditionHolds(f.state, c, cond, undefined)) return null;
  const targets = candidates(f, c, skill);
  if (targets.length === 0) return null;
  if (!wouldDoSomething(f, c, skill, targets)) return null;
  return { skill, targets };
}

function intentKind(skill: SkillDef): Intent['kind'] {
  let damage = false;
  let heavy = false;
  let stress = false;
  let debuff = false;
  for (const e of skill.effects) {
    if (e.kind === 'summon') return 'summon';
    if (e.kind === 'damage') {
      if (e.damageType === 'stress') stress = true;
      else if (e.to !== 'self' && skill.target.side !== 'self') {
        damage = true;
        if (e.amount.max >= 14 || (skill.cost?.cooldown ?? 0) >= 4) heavy = true;
      }
    }
    if (e.kind === 'status' && e.to !== 'self' && skill.target.side === 'enemy') debuff = true;
    if (e.kind === 'stress' && e.amount > 0) stress = stress || !damage;
  }
  if (damage) return heavy ? 'heavy' : 'attack';
  if (stress) return 'stress';
  if (skill.target.side === 'ally') return skill.effects.some((e) => e.kind === 'heal') ? 'heal' : 'buff';
  if (skill.target.side === 'self') {
    if (skill.effects.some((e) => e.kind === 'status' && e.status === 'guard')) return 'guard';
    if (skill.effects.some((e) => e.kind === 'heal' || (e.kind === 'status' && e.status === 'regen'))) return 'heal';
    return 'buff';
  }
  return debuff ? 'debuff' : 'unknown';
}

/** Pick the receivers of a creature's skill from the candidates (uses the fight's rng). */
function pickTargets(f: Fight, c: Combatant, skill: SkillDef, pool: Combatant[]): Combatant[] {
  const spec = skill.target;
  if (spec.side === 'self') return [c];
  if (spec.scope === 'all') return pool;
  if (spec.scope === 'random') {
    const out: Combatant[] = [];
    const count = Math.max(1, spec.count ?? 1);
    for (let i = 0; i < count; i++) out.push(pool.length === 1 ? (pool[0] as Combatant) : f.rng.pick(pool));
    return out;
  }
  if (pool.length === 1) return [pool[0] as Combatant];
  if (spec.side === 'ally') {
    // Menders go to whoever is worst off; other help is spread at random.
    if (skill.effects.some((e) => e.kind === 'heal')) {
      // ADR 0030: a hireling who mends looks at what CAN be mended — a missing limb is not a wound to tend
      const tend = isHireling(c) ? pool.filter((t) => helped(t, skill)) : pool;
      const from = tend.length > 0 ? tend : pool;
      const need = (t: Combatant): number => (isHireling(c) ? mendablePct(t) : hpPct(t));
      let worst = from[0] as Combatant;
      for (const t of from) if (need(t) < need(worst)) worst = t;
      return [worst];
    }
    return [f.rng.pick(pool)];
  }
  // ADR 0030: a hireling leans toward whoever is already hurt (a company finishes what it started)
  if (isHireling(c)) return [f.rng.weighted(pool, (t) => 1 + HIRELING_FOCUS * (1 - Math.max(0, Math.min(100, hpPct(t))) / 100))];
  return [f.rng.weighted(pool, (t) => (isHero(t) ? HERO_TARGET_WEIGHT : 1))];
}

export interface CreaturePlan {
  skill: SkillDef;
  targets: Combatant[];
}

/** Decide what a creature does next (uses the rng). Null: nothing it knows is possible. */
export function planCreature(f: Fight, c: Combatant): CreaturePlan | null {
  const disabled = disabledSkills(c);
  const options: { skill: SkillDef; targets: Combatant[]; weight: number }[] = [];
  let armedWeight = 0;
  for (const use of skillUses(c)) {
    const u = usable(f, c, use, disabled);
    if (u && use.weight > 0) options.push({ ...u, weight: use.weight });
    else if (!u && use.weight > 0 && disabled.has(use.skillId) && ARMED_ANIMS.has(findSkill(use.skillId)?.anim ?? '')) armedWeight += use.weight;
  }
  if (armedWeight > 0 && armless(c)) {
    // What the hands did, the feet and the teeth do now.
    const improvised: { skill: SkillDef; targets: Combatant[] }[] = [];
    for (const id of FOE_IMPROVISED) {
      if (!improvisedPossible(c, id)) continue;
      const u = usable(f, c, { skillId: id, weight: 1 }, disabled);
      if (u) improvised.push(u);
    }
    for (const u of improvised) options.push({ ...u, weight: armedWeight / improvised.length });
  }
  if (options.length === 0) {
    // Every skill needs a part it has lost, or is out of place: it flails at whatever is in front of it.
    const flail = getSkill(FLAIL);
    const pool = opponents(f.state, c).filter((t) => occupies(t, 1));
    if (pool.length === 0) return null;
    return { skill: flail, targets: [pool[0] as Combatant] };
  }
  const pick = options.length === 1 ? (options[0] as (typeof options)[number]) : f.rng.weighted(options, (o) => o.weight);
  return { skill: pick.skill, targets: pickTargets(f, c, pick.skill, pick.targets) };
}

/** Choose and announce a creature's next action. */
export function chooseIntent(f: Fight, c: Combatant): void {
  if (!c.alive || isHero(c)) return;
  const plan = planCreature(f, c);
  if (!plan) {
    delete c.intent;
    return;
  }
  // A flurry (`random` scope) announces its hits in order, so a target may be named more than once.
  const ids = plan.targets.map((t) => t.id);
  const intent: Intent = { skillId: plan.skill.id, targets: plan.skill.target.scope === 'random' ? ids : [...new Set(ids)], kind: intentKind(plan.skill) };
  c.intent = intent;
  emit(f, { type: 'intent', actor: c.id, intent: { ...intent, targets: intent.targets.slice() } });
}

/**
 * The announced intent as a plan, when it is still possible (skill not disabled, in place, off cooldown, targets
 * alive, and — for uses marked `recheck` — its `when` still true).
 */
function planFromIntent(f: Fight, c: Combatant, repick: boolean): CreaturePlan | null {
  const intent = c.intent;
  if (!intent) return null;
  const skill = findSkill(intent.skillId);
  if (!skill || disabledSkills(c).has(skill.id) || (c.cooldowns[skill.id] ?? 0) > 0) return null;
  if (isFoeImprovised(skill.id) && !improvisedPossible(c, skill.id)) return null;
  if (skill.userRanks && !skill.userRanks.some((r) => occupies(c, r))) return null;
  // ADR 0029 (`EnemySkillUse.recheck`): a condition that must still hold when the turn comes. Another creature may
  // have done in the meantime what this one announced (the hero is already under): the intent falls.
  const use = skillUses(c).find((u) => u.skillId === skill.id);
  if (use?.recheck && use.when) for (const cond of use.when) if (!conditionHolds(f.state, c, cond, undefined)) return null;
  const pool = candidates(f, c, skill);
  if (pool.length === 0 || !(skill.id === FLAIL || wouldDoSomething(f, c, skill, pool))) return null;
  if (skill.target.side === 'self') return { skill, targets: [c] };
  // ADR 0030: with a company the hero's line changes under an announced blow (a death, a fall to the rear, a shove).
  // A sweep or a flurry announced at people it can no longer reach is no longer the truth: it is announced anew
  // (plates and their threat counts read `intent.targets`). Only in a fight a hireling walked into: a hero alone or
  // with a thrall keeps the rule below, roll for roll.
  if (hadCompany(f) && skill.target.scope !== 'single') {
    const reach = new Set(pool.map((t) => t.id));
    const named = new Set(intent.targets);
    if (intent.targets.some((id) => !reach.has(id))) return null;
    if (skill.target.scope === 'all' && pool.some((t) => !named.has(t.id))) return null;
  }
  if (skill.target.scope === 'all') return { skill, targets: pool };
  if (skill.target.scope === 'random') {
    // The announced sequence stands; a hit whose target is gone falls on someone still in reach.
    if (!repick) return { skill, targets: pool };
    const targets: Combatant[] = [];
    for (const id of intent.targets) {
      const t = pool.find((x) => x.id === id);
      targets.push(t ?? (pool.length === 1 ? (pool[0] as Combatant) : f.rng.pick(pool)));
    }
    return targets.length > 0 ? { skill, targets } : { skill, targets: pickTargets(f, c, skill, pool) };
  }
  const kept = pool.filter((t) => intent.targets.includes(t.id));
  // ADR 0030: a hireling's mending was announced for somebody. If that one no longer needs it (healed in the
  // meantime, the status gone) the intent falls and is chosen anew — for whoever does — however many others in the
  // line are hurt: the pool being worth a turn is not the named patient being worth it.
  if (kept.length > 0 && isHireling(c) && skill.target.side === 'ally' && !helped(kept[0] as Combatant, skill)) return null;
  if (kept.length > 0) return { skill, targets: [kept[0] as Combatant] };
  return null;
}

/**
 * The plan a creature carries out on its turn: its announced intent when that is still possible, otherwise a
 * fresh choice.
 */
export function intendedPlan(f: Fight, c: Combatant): CreaturePlan | null {
  return planFromIntent(f, c, true) ?? planCreature(f, c);
}

/**
 * Keep the plates honest: after something changed the field (a death, a shove, a severed arm), any creature whose
 * announced intent is no longer possible announces a new one.
 */
export function refreshIntents(f: Fight, except?: Combatant): void {
  for (const c of f.state.combatants) {
    if (!c.alive || isHero(c) || c === except) continue;
    if (!planFromIntent(f, c, false)) chooseIntent(f, c);
  }
}
