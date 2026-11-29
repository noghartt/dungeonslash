/**
 * Building combatants and the fight, and keeping the hero combatant a mirror of the `Hero` (contract: after every
 * `next()` the hero's body, mind, essence and persistent statuses are current).
 */
import { nextId } from '../../core/ids';
import { seedRng } from '../../core/rng';
import { ATTRIBUTES, BODY_PARTS, BODY_PART_ROLE, EYES, HIRELINGS_MAX, HIRELING_STRESS_MAX, MAX_ENEMIES } from '../../data/ids';
import type { BodyPartId, CreatureId, Rank, SkillId } from '../../data/ids';
import { getEnemy, tunedLevel } from '../../data/enemies';
import { findHirelingClass } from '../../data/hirelings';
import { getStatusDef } from '../../data/skills';
import { zeroStats } from '../defaults';
import { ATB_GAUGE_MAX, HERO_COMBATANT_ID } from '../types';
import type {
  Attributes,
  CombatContext,
  CombatSide,
  CombatState,
  Combatant,
  CombatantPart,
  ComputedStats,
  EncounterInstance,
  EnemyDef,
  FighterDef,
  GenContext,
  Hero,
  Hireling,
  IdSource,
  StatusInstance,
} from '../types';
import { emit, heroOf, partOf, rngOf, sumHp, trunkOf } from './fight';
import type { Fight } from './fight';
import { blindPenalty, clampHeroBody, heroHitWeight, heroPartMaxHp, heroStats, heroTotalHp } from './peers';
import { layersOf, speedOf } from './stats';
import { COMPANY_BOSS_BACK_SHARE, COMPANY_ENEMY_HP_PCT, COMPANY_LEVEL_STEP, COMPANY_OUT_OF_DEPTH_MIN, COMPANY_STACK, ENEMY_DAMAGE_MULT, ENEMY_HP_MULT, HIRELING_ATTRIBUTE_PER_LEVEL, HIRELING_BROKEN, START_GAUGE_ROLL } from './tuning';

/** Names of the hero's parts in logs and on plates. */
export const HERO_PART_NAMES: Record<BodyPartId, string> = {
  head: 'head',
  torso: 'chest',
  armL: 'left arm',
  armR: 'right arm',
  legL: 'left leg',
  legR: 'right leg',
};

/** Tree / relic skills of the hero, derived data kept beside the state (recomputed when missing, e.g. after a load). */
const bonusSkillCache = new WeakMap<CombatState, SkillId[]>();

export function heroBonusSkills(state: CombatState, hero: Hero): SkillId[] {
  let skills = bonusSkillCache.get(state);
  if (!skills) {
    skills = heroStats(hero, state.light, state.context.buffs).bonusSkills;
    bonusSkillCache.set(state, skills);
  }
  return skills;
}

function setBlindPenalty(tally: NonNullable<CombatState['tally']>, cs: ComputedStats): void {
  const blind = blindPenalty(cs);
  if (blind.length > 0) tally.heroBlind = blind;
  else delete tally.heroBlind;
}

/** A deep copy in which no object appears twice (`structuredClone` would keep shared objects shared). */
export function unshared<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function applyComputed(state: CombatState | null, c: Combatant, hero: Hero, cs: ComputedStats): void {
  if (state?.tally) {
    state.tally.heroLayers = layersOf(cs.breakdown);
    setBlindPenalty(state.tally, cs);
  }
  // Copies with nothing shared: sim/stats hands out modifiers whose `when` / `source` (and triggers whose effects)
  // are one object referenced from several entries. A save splits such an object into copies, so the state must
  // never hold it twice (and never hold anything of the Hero or of the content tables by reference).
  c.stats = { ...cs.stats };
  c.conditional = unshared(cs.conditional);
  c.rules = [...cs.rules];
  c.triggers = unshared(cs.triggers);
  c.attributes = { ...cs.attributes };
  const maxHp = cs.stats.maxHp;
  let total = 0;
  for (const p of c.parts) {
    const id = p.id as BodyPartId;
    p.maxHp = heroPartMaxHp(maxHp, id);
    p.armor = cs.armorByPart[id] ?? 0;
    total += p.maxHp;
  }
  c.maxHp = total;
  c.maxEssence = Math.max(0, Math.round(cs.stats.maxEssence));
  if (hero.essence > c.maxEssence) hero.essence = c.maxEssence;
  if (hero.essence < 0) hero.essence = 0;
  c.essence = hero.essence;
}

export function buildHeroCombatant(hero: Hero, cs: ComputedStats): Combatant {
  const parts: CombatantPart[] = BODY_PARTS.map((id) => ({
    id,
    role: BODY_PART_ROLE[id],
    name: HERO_PART_NAMES[id],
    hp: hero.body.parts[id].hp,
    maxHp: 0,
    armor: 0,
    hitWeight: heroHitWeight(id),
    condition: hero.body.parts[id].condition,
    vital: id === 'head' || id === 'torso',
    severable: id !== 'head' && id !== 'torso',
  }));
  const c: Combatant = {
    id: HERO_COMBATANT_ID,
    side: 'hero',
    kind: 'hero',
    name: hero.name,
    level: hero.level,
    tier: 'normal',
    tags: ['human'],
    rank: 1,
    size: 1,
    parts,
    eyes: { eyeL: hero.body.eyes.eyeL, eyeR: hero.body.eyes.eyeR },
    hp: 0,
    maxHp: 0,
    essence: hero.essence,
    maxEssence: 0,
    stress: hero.mind.stress,
    stats: cs.stats,
    conditional: [],
    rules: [],
    triggers: [],
    statuses: hero.statuses.map((s): StatusInstance => ({ ...s })),
    buffs: [],
    gauge: 0,
    turns: 0,
    cooldowns: {},
    alive: true,
    deathsDoor: hero.body.deathsDoor,
    corpse: false,
    attributes: cs.attributes,
  };
  applyComputed(null, c, hero, cs);
  clampHeroBody(hero, cs.stats.maxHp);
  for (const p of c.parts) {
    const bp = hero.body.parts[p.id as BodyPartId];
    p.hp = bp.hp;
    p.condition = bp.condition;
  }
  c.deathsDoor = hero.body.deathsDoor;
  c.hp = heroTotalHp(hero);
  return c;
}

function baseAttributes(def: EnemyDef | FighterDef): Attributes {
  const out = {} as Attributes;
  for (const a of ATTRIBUTES) out[a] = def.attributes?.[a] ?? 10;
  return out;
}

// --- post-MVP hirelings (ADR 0030) --------------------------------------------------------------------------------

/** Max HP of a hireling of this fighter at `level`: the class's level-1 HP grown by `scaling.hpPct` per level. */
export function hirelingMaxHp(def: FighterDef, level: number): number {
  const lvl = Math.max(1, Math.floor(level));
  return Math.max(1, Math.round((def.stats.maxHp ?? 1) * (1 + (def.scaling.hpPct / 100) * (lvl - 1))));
}

/** Max HP of each part of a hireling (the trunk takes the rounding error, as for creatures). */
export function hirelingPartMaxHp(def: FighterDef, level: number): Record<string, number> {
  const maxHp = hirelingMaxHp(def, level);
  const out: Record<string, number> = {};
  let total = 0;
  for (const p of def.parts) {
    out[p.id] = Math.max(1, Math.round((maxHp * p.hpShare) / 100));
    total += out[p.id] as number;
  }
  const trunk = def.parts.find((p) => p.vital && p.role === 'torso') ?? def.parts[0];
  if (trunk) out[trunk.id] = Math.max(1, (out[trunk.id] as number) + (maxHp - total));
  return out;
}

/**
 * A hireling as a combatant: the class's fighter at the hireling's level, wearing the body the hireling walked in
 * with (part HP and conditions) and their stress. No tier multipliers: those are the bestiary's balance knobs.
 */
export function buildHireling(h: Hireling, rank: Rank): Combatant | null {
  const def = findHirelingClass(h.classId)?.fighter;
  if (!def) return null;
  const lvl = Math.max(1, Math.floor(h.level));
  const stats = zeroStats();
  stats.speed = 100;
  stats.critMult = 150;
  for (const [key, value] of Object.entries(def.stats)) {
    if (typeof value === 'number') stats[key as keyof typeof stats] = value;
  }
  stats.damage += def.scaling.damagePct * (lvl - 1);
  const maxByPart = hirelingPartMaxHp(def, lvl);
  const parts: CombatantPart[] = def.parts.map((p) => {
    const own = h.parts[p.id as BodyPartId];
    const maxHp = maxByPart[p.id] ?? 1;
    const condition = own?.condition ?? 'ok';
    // a vital part never starts a fight at 0 (the hireling would be a corpse that walks in)
    const floor = p.vital ? 1 : 0;
    return {
      id: p.id,
      role: p.role,
      name: p.name,
      hp: condition === 'ok' ? Math.max(floor, Math.min(maxHp, Math.round(own?.hp ?? maxHp))) : 0,
      maxHp,
      armor: p.armor,
      hitWeight: p.hitWeight,
      condition,
      vital: p.vital,
      severable: p.severable,
    };
  });
  let total = 0;
  let max = 0;
  for (const p of parts) {
    total += p.hp;
    max += p.maxHp;
  }
  stats.maxHp = max;
  const attributes = baseAttributes(def);
  for (const a of ATTRIBUTES) if ((def.attributes?.[a] ?? 10) > 10) attributes[a] += HIRELING_ATTRIBUTE_PER_LEVEL * (lvl - 1);
  const stress = Math.max(0, Math.min(HIRELING_STRESS_MAX, Math.round(h.stress)));
  return {
    id: h.id,
    side: 'hero',
    kind: 'hireling',
    classId: h.classId,
    name: h.name,
    level: lvl,
    tier: def.tier,
    tags: def.tags.slice(),
    rank,
    size: 1,
    parts,
    hp: total,
    maxHp: max,
    essence: 0,
    maxEssence: 0,
    stress,
    stats,
    conditional: [],
    rules: [],
    triggers: [],
    statuses: [],
    // whoever walks in with the nerve already gone (a hungry march after a bad fight) fights broken from the start
    buffs: stress >= HIRELING_STRESS_MAX ? [{ name: HIRELING_BROKEN.name, bonus: { modifiers: HIRELING_BROKEN.modifiers.map((m) => ({ ...m })) }, turnsLeft: -1, positive: false }] : [],
    gauge: 0,
    turns: 0,
    cooldowns: {},
    alive: true,
    deathsDoor: false,
    corpse: false,
    attributes,
  };
}

/** The hero's side of a new fight in formation order: who stands in which rank (the hero's combatant included). */
function placeParty(state: CombatState, heroC: Combatant, context: CombatContext): void {
  const party = context.party;
  if (!party || party.members.length === 0) return;
  const members = party.members.slice(0, HIRELINGS_MAX);
  const order = party.order.filter((id, i, all) => all.indexOf(id) === i && (id === heroC.id || members.some((m) => m.id === id)));
  if (!order.includes(heroC.id)) order.push(heroC.id);
  for (const m of members) if (!order.includes(m.id)) order.push(m.id);
  let rank = 1;
  const built: Combatant[] = [];
  for (const id of order) {
    if (id === heroC.id) {
      heroC.rank = Math.min(4, rank) as Rank;
      rank += 1;
      continue;
    }
    const h = members.find((m) => m.id === id);
    const c = h ? buildHireling(h, Math.min(4, rank) as Rank) : null;
    if (!c) continue;
    built.push(c);
    rank += 1;
  }
  // hero first (contract), then the company in formation order, then the enemies
  for (const c of built) state.combatants.push(c);
}

/**
 * ADR 0030, "the dungeon answers numbers": the percent by which ONE hireling standing in a fight hardens every
 * creature of a tier — the tier's share times the hireling's weight (grown with level; at a boss a back-liner counts
 * for less: who is answered there is who stands in its way). The hire screen shows exactly this before the player
 * signs.
 */
export function companyAnswerPct(m: Pick<Hireling, 'classId' | 'level'>, tier: EnemyDef['tier'], place?: Pick<CombatContext, 'dungeon' | 'depth'>): number {
  const level = Math.max(1, Math.floor(m.level));
  const grown = 1 + COMPANY_LEVEL_STEP * (level - 1);
  const line = tier === 'boss' && findHirelingClass(m.classId)?.line === 'back' ? COMPANY_BOSS_BACK_SHARE : 1;
  // out of their depth: a hireling below the level the place is tuned for is answered with less, down to a floor
  const depth = place ? Math.max(COMPANY_OUT_OF_DEPTH_MIN, Math.min(1, level / Math.max(1, tunedLevel(place.dungeon, place.depth, 'rooms')))) : 1;
  return COMPANY_ENEMY_HP_PCT[tier] * grown * line * depth;
}

/**
 * ADR 0030: how hard the creatures of the dungeon are to hurt right now because of the company — every packet of HP
 * damage to an enemy is divided by this (1 = nobody of the company stands; 1.45 = it takes 45 % more to bring them
 * down). Counted from the hirelings STANDING at this moment, the heaviest head whole and the next ones for less
 * (`COMPANY_STACK`): when a hireling falls, what they drew falls away with them, so a hero whose company is dead
 * never fights fatter enemies than a hero who came alone.
 */
export function companyHardening(state: CombatState, target: Pick<Combatant, 'side' | 'tier'>): number {
  if (target.side !== 'enemy') return 1;
  let heads: number[] | null = null;
  for (const c of state.combatants) {
    if (!c.alive || c.kind !== 'hireling' || !c.classId) continue;
    (heads ??= []).push(companyAnswerPct({ classId: c.classId, level: c.level }, target.tier, state.context));
  }
  if (!heads) return 1;
  heads.sort((x, y) => y - x);
  let pct = 0;
  heads.slice(0, HIRELINGS_MAX).forEach((h, i) => (pct += h * (COMPANY_STACK[i] ?? 0)));
  return 1 + pct / 100;
}

/** A creature of `def` at `level`: HP and damage scaled by `EnemyDef.scaling`, parts split by `hpShare`. */
export function buildCreature(def: EnemyDef, level: number, rank: Rank, side: CombatSide, kind: 'enemy' | 'summon', ids: IdSource): Combatant {
  const lvl = Math.max(1, Math.floor(level));
  const stats = zeroStats();
  stats.speed = 100;
  stats.critMult = 150;
  for (const [key, value] of Object.entries(def.stats)) {
    if (typeof value === 'number') stats[key as keyof typeof stats] = value;
  }
  const hpScale = ENEMY_HP_MULT[def.tier] * (1 + (def.scaling.hpPct / 100) * (lvl - 1));
  const dmgScale = ENEMY_DAMAGE_MULT[def.tier] * (1 + (def.scaling.damagePct / 100) * (lvl - 1));
  const maxHp = Math.max(1, Math.round((def.stats.maxHp ?? 1) * hpScale));
  stats.maxHp = maxHp;
  stats.damage += (dmgScale - 1) * 100;
  stats.stressDealt += (def.scaling.damagePct * (lvl - 1)) / 2;

  const parts: CombatantPart[] = def.parts.map((p) => ({
    id: p.id,
    role: p.role,
    name: p.name,
    hp: Math.max(1, Math.round((maxHp * p.hpShare) / 100)),
    maxHp: 0,
    armor: p.armor,
    hitWeight: p.hitWeight,
    condition: 'ok',
    vital: p.vital,
    severable: p.severable,
  }));
  const c: Combatant = {
    id: nextId(ids, 'c'),
    side,
    kind,
    defId: def.id,
    name: def.name,
    level: lvl,
    tier: def.tier,
    tags: def.tags.slice(),
    rank,
    size: def.size,
    parts,
    hp: 0,
    maxHp: 0,
    essence: 0,
    maxEssence: 0,
    stress: 0,
    stats,
    conditional: [],
    rules: [],
    triggers: [],
    statuses: [],
    buffs: [],
    gauge: 0,
    turns: 0,
    cooldowns: {},
    alive: true,
    deathsDoor: false,
    corpse: false,
    attributes: baseAttributes(def),
  };
  // The trunk takes the rounding error so the parts sum to max HP.
  let total = 0;
  for (const p of parts) total += p.hp;
  const trunk = trunkOf(c);
  trunk.hp = Math.max(1, trunk.hp + (maxHp - total));
  total = 0;
  for (const p of parts) {
    p.maxHp = p.hp;
    total += p.hp;
  }
  c.hp = total;
  c.maxHp = total;
  stats.maxHp = total;
  if (def.phases && def.phases.length > 0) {
    c.phase = -1;
    c.form = 'base';
  }
  return c;
}

/** Give the living combatants of a side consecutive ranks in their current order. Returns who moved. */
export function closeRanks(state: CombatState, side: CombatSide): { c: Combatant; from: Rank; to: Rank }[] {
  const moved: { c: Combatant; from: Rank; to: Rank }[] = [];
  const line = state.combatants.filter((c) => c.alive && c.side === side).sort((a, b) => a.rank - b.rank);
  let rank = 1;
  for (const c of line) {
    const to = Math.min(4, rank) as Rank;
    if (c.rank !== to) {
      moved.push({ c, from: c.rank, to });
      c.rank = to;
    }
    rank += c.size;
  }
  return moved;
}

/** Ranks still free on the enemy side (for summons). */
export function freeEnemyRanks(state: CombatState): number {
  let used = 0;
  let count = 0;
  for (const c of state.combatants) {
    if (!c.alive || c.side !== 'enemy') continue;
    used += c.size;
    count += 1;
  }
  return count >= MAX_ENEMIES ? 0 : Math.max(0, 4 - used);
}

/** Set up a fight (see `createCombat` in index.ts). */
export function buildCombat(hero: Hero, encounter: EncounterInstance, context: CombatContext, ctx: GenContext): CombatState {
  const cs = heroStats(hero, context.light, context.buffs);
  const heroC = buildHeroCombatant(hero, cs);
  const state: CombatState = {
    id: nextId(ctx.ids, 'f'),
    rng: seedRng(context.seed),
    context: unshared(context),
    turn: 0,
    combatants: [heroC],
    queue: [],
    light: Math.max(0, Math.min(100, Math.round(context.light))),
    tactics: hero.tactics.map((r) => ({ ...r, when: r.when.map((w) => ({ ...w })), do: { ...r.do } })),
    outcome: null,
    result: null,
    started: false,
    tally: {
      stressAtStart: hero.mind.stress,
      woundIdsAtStart: hero.body.wounds.map((w) => w.id),
      lightClock: 0,
      fleeAttempts: 0,
      heroLayers: layersOf(cs.breakdown),
    },
  };
  if (state.tally) setBlindPenalty(state.tally, cs);
  bonusSkillCache.set(state, cs.bonusSkills);
  placeParty(state, heroC, context);

  // Enemies in rank order; whoever does not fit into four ranks stays out.
  const wanted = encounter.enemies.map((e, i) => ({ ...e, i })).sort((a, b) => a.rank - b.rank || a.i - b.i);
  let rank = 1;
  let count = 0;
  for (const e of wanted) {
    const def = getEnemy(e.id as CreatureId);
    if (count >= MAX_ENEMIES || rank + def.size - 1 > 4) continue;
    state.combatants.push(buildCreature(def, e.level, rank as Rank, 'enemy', 'enemy', ctx.ids));
    rank += def.size;
    count += 1;
  }

  const rng = rngOf(state.rng);
  for (const c of state.combatants) {
    c.gauge = Math.min(ATB_GAUGE_MAX - 1, Math.round(speedOf(state, c) + rng.int(0, START_GAUGE_ROLL)));
  }
  return state;
}

// --- hero mirror ------------------------------------------------------------------------------------------------

/**
 * Copy the hero's body into the hero combatant, emitting `partDamaged` for every part whose HP or condition
 * changed and `deathsDoor` when that flag flipped. Call after anything touched `hero.body`.
 */
export function syncHeroBody(f: Fight, quiet = false): void {
  const c = heroOf(f.state);
  const body = f.hero.body;
  for (const id of BODY_PARTS) {
    const p = partOf(c, id);
    if (!p) continue;
    const bp = body.parts[id];
    if (p.hp === bp.hp && p.condition === bp.condition) continue;
    const previous = p.condition;
    p.hp = bp.hp;
    p.condition = bp.condition;
    if (!quiet) emit(f, { type: 'partDamaged', target: c.id, part: id, hp: p.hp, maxHp: p.maxHp, condition: p.condition, previous });
  }
  if (c.eyes) for (const e of EYES) c.eyes[e] = body.eyes[e];
  c.hp = heroTotalHp(f.hero);
  if (c.deathsDoor !== body.deathsDoor) {
    c.deathsDoor = body.deathsDoor;
    if (!quiet) emit(f, { type: 'deathsDoor', target: c.id, entered: body.deathsDoor });
  }
}

/** Recompute the hero's stats from the `Hero` (wounds, affliction, light…) and re-mirror the body. */
export function refreshHero(f: Fight): void {
  f.heroDirty = false;
  const c = heroOf(f.state);
  const cs = heroStats(f.hero, f.state.light, f.state.context.buffs);
  bonusSkillCache.set(f.state, cs.bonusSkills);
  const essenceBefore = c.essence;
  const before = c.parts.map((p) => ({ maxHp: p.maxHp, hp: p.hp, condition: p.condition }));
  applyComputed(f.state, c, f.hero, cs);
  clampHeroBody(f.hero, cs.stats.maxHp);
  syncHeroBody(f);
  // What a recompute changes on the plates is told too: essence clamped to a lower maximum, and a part whose
  // maximum moved while its HP did not (syncHeroBody reports the ones whose HP or condition changed).
  if (c.essence !== essenceBefore) emit(f, { type: 'essence', target: c.id, delta: c.essence - essenceBefore, essence: c.essence });
  c.parts.forEach((p, i) => {
    const was = before[i];
    if (was && p.maxHp !== was.maxHp && p.hp === was.hp && p.condition === was.condition) {
      emit(f, { type: 'partDamaged', target: c.id, part: p.id, hp: p.hp, maxHp: p.maxHp, condition: p.condition, previous: p.condition });
    }
  });
}

/** Mirror what lives on the combatant back into the hero: stress is written by sim/body, the rest here. */
export function mirrorHeroOut(f: Fight): void {
  const c = heroOf(f.state);
  f.hero.essence = c.essence;
  c.stress = f.hero.mind.stress;
  const persistent: StatusInstance[] = [];
  for (const s of c.statuses) {
    if (!getStatusDef(s.status).persistent) continue;
    const copy: StatusInstance = { ...s };
    delete copy.source; // the applier does not outlive the fight
    persistent.push(copy);
  }
  f.hero.statuses = persistent;
  c.hp = sumHp(c);
}
