/**
 * Hero changes outside combat (rooms, items, hunger), each turned into RunEvents. All body and mind mutation goes
 * through sim/body; this file only decides amounts and translates results to events.
 */
import { rngFrom } from '../../core/rng';
import { clamp } from '../../core/math';
import { BODY_PARTS, HIT_LOCATION_WEIGHT, NEGATIVE_TRAUMAS, type BodyPartId, type DamageType, type TraumaId, type WoundId } from '../../data/ids';
import { addStress, addTrauma, addWound, applyDamageToPart, clampBody, damageEye, healBody, heartAttack, heroVirtueChance, removeTrauma } from '../body';
import { computeStats, grantXp } from '../stats';
import type { ComputedStats, GameState, GenContext, Hero, ItemInstance, PartSelector, RunEvent, StressReason } from '../types';
import { addToRoomLoot } from './loot';
import { villageCtx } from '../village/util';
import { autoPlace, syncScrollSlots } from '../inventory';
import { lightBand } from '../dungeon/light';

export function heroOf(state: GameState): Hero {
  if (!state.hero) throw new Error('no hero');
  return state.hero;
}

export function statsOf(state: GameState): ComputedStats {
  const run = state.run;
  return computeStats(heroOf(state), run ? { light: run.light, buffs: run.buffs } : {});
}

/** Generation context: the run stream in a dungeon, a derived village stream otherwise. */
export function genCtx(state: GameState): GenContext {
  return state.run ? { rng: state.run.rng, ids: state.ids } : villageCtx(state, 'act', state.ids.next);
}

export function totalHp(hero: Hero): number {
  let t = 0;
  for (const p of BODY_PARTS) t += hero.body.parts[p].hp;
  return t;
}

/** Add or relieve stress with resist, resolve test and heart attack. Returns true when the hero died of it. */
export function heroStress(state: GameState, amount: number, reason: StressReason, events: RunEvent[]): boolean {
  if (amount === 0) return false;
  const hero = heroOf(state);
  const stats = statsOf(state);
  const ctx = genCtx(state);
  const r = addStress(hero.mind, Math.round(amount), { stressResist: stats.stats.stressResist ?? 0, virtueChance: heroVirtueChance(stats), reason }, ctx.rng);
  if (r.delta !== 0) events.push({ type: 'stress', delta: r.delta, stress: r.stress, reason });
  if (r.resolve) {
    events.push({ type: 'resolveTest', virtueChance: r.resolve.virtueChance });
    if (r.resolve.affliction) events.push({ type: 'affliction', affliction: r.resolve.affliction });
    if (r.resolve.virtue) events.push({ type: 'virtue', virtue: r.resolve.virtue });
  }
  if (r.heartAttack) {
    // sim/body: addStress already set stress to 150; the heart gives out (Death's Door, or death when already there)
    events.push({ type: 'log', text: 'Your heart seizes. The world narrows to a red pinhole.', tone: 'stress' });
    const h = heartAttack(hero.body);
    if (h.enteredDeathsDoor) events.push({ type: 'deathsDoor', entered: true });
    return h.dead;
  }
  return false;
}

/** Weighted hit location for damage outside combat. */
export function rollPart(state: GameState): BodyPartId {
  const rng = rngFrom(genCtx(state).rng);
  return rng.weighted(BODY_PARTS, (p) => HIT_LOCATION_WEIGHT[p]);
}

function resolvePart(state: GameState, selector: PartSelector | undefined, limbsOnly: boolean): BodyPartId {
  const rng = rngFrom(genCtx(state).rng);
  if (selector === 'arm') return rng.pick(['armL', 'armR'] as const);
  if (selector === 'leg') return rng.pick(['legL', 'legR'] as const);
  if (selector && (BODY_PARTS as readonly string[]).includes(selector)) return selector as BodyPartId;
  if (limbsOnly) return rng.pick(['armL', 'armR', 'legL', 'legR'] as const);
  return rollPart(state);
}

/** Damage to one part (rolled when omitted). Returns true when the hero died. */
export function damageHero(state: GameState, amount: number, damageType: DamageType, events: RunEvent[], part?: BodyPartId): boolean {
  const hero = heroOf(state);
  const stats = statsOf(state);
  const where = part ?? rollPart(state);
  const resist = damageType === 'slash' || damageType === 'pierce' || damageType === 'blunt' ? 0 : (stats.stats[`resist${damageType[0]?.toUpperCase()}${damageType.slice(1)}` as 'resistFire'] ?? 0);
  const dmg = Math.max(1, Math.round(amount * (1 - clamp(resist, -100, 90) / 100)));
  const res = applyDamageToPart(hero.body, where, dmg, {
    maxHp: stats.stats.maxHp,
    damageType,
    injuryResist: stats.stats.injuryResist ?? 0,
    deathblowResist: stats.stats.deathblowResist ?? 60,
    cannotBeSevered: stats.rules.includes('iron_flesh'),
  }, genCtx(state));
  events.push({ type: 'damage', part: where, amount: res.dealt, damageType, hp: hero.body.parts[where].hp });
  if (res.overflow > 0) events.push({ type: 'damage', part: 'torso', amount: res.overflow, damageType, hp: hero.body.parts.torso.hp });
  for (const w of res.wounds) pushWound(events, w.type, w.part, w.eye);
  if (res.enteredDeathsDoor) events.push({ type: 'deathsDoor', entered: true });
  return res.dead;
}

function pushWound(events: RunEvent[], wound: WoundId, part?: BodyPartId, eye?: 'eyeL' | 'eyeR'): void {
  const e: RunEvent = { type: 'wound', wound };
  if (part) e.part = part;
  if (eye) e.eye = eye;
  events.push(e);
}

export function healHero(state: GameState, amount: number, events: RunEvent[], part?: BodyPartId): number {
  const hero = heroOf(state);
  const maxHp = statsOf(state).stats.maxHp;
  const r = healBody(hero.body, Math.max(0, Math.round(amount)), maxHp, genCtx(state), part);
  if (r.healed > 0) {
    const e: RunEvent = { type: 'heal', amount: r.healed, hp: totalHp(hero) };
    if (part) e.part = part;
    events.push(e);
  }
  if (r.leftDeathsDoor) events.push({ type: 'deathsDoor', entered: false });
  return r.healed;
}

/** A persistent wound, its chance reduced by `injuryResist` for injuries. */
export function woundHero(state: GameState, wound: WoundId, events: RunEvent[], selector?: PartSelector, eye?: 'eyeL' | 'eyeR'): void {
  const hero = heroOf(state);
  const ctx = genCtx(state);
  if (wound === 'eyeInjured' || wound === 'eyeLost') {
    const w = damageEye(hero.body, ctx, eye);
    if (w && wound === 'eyeLost' && w.type === 'eyeInjured') {
      const w2 = damageEye(hero.body, ctx, w.eye);
      if (w2) pushWound(events, w2.type, undefined, w2.eye);
    } else if (w) pushWound(events, w.type, undefined, w.eye);
    return;
  }
  const needsLimb = wound === 'fracture' || wound === 'mangled' || wound === 'severed';
  const where = wound === 'concussion' ? { part: 'head' as BodyPartId } : needsLimb ? { part: resolvePart(state, selector, true) } : {};
  const w = addWound(hero.body, wound, ctx, where);
  if (w) pushWound(events, w.type, w.part, w.eye);
}

export function traumaHero(state: GameState, trauma: TraumaId | 'randomNegative' | 'randomPositive', remove: boolean, events: RunEvent[]): void {
  const hero = heroOf(state);
  if (remove) {
    let target: TraumaId | undefined = trauma === 'randomNegative' || trauma === 'randomPositive' ? undefined : trauma;
    if (!target) {
      // a seeded pick among the held traumas of that polarity; nothing to cure is a no-op
      const pool = hero.mind.traumas.filter((t) => (NEGATIVE_TRAUMAS as readonly string[]).includes(t) === (trauma === 'randomNegative'));
      if (pool.length === 0) return;
      target = rngFrom(genCtx(state).rng).pick(pool);
    }
    if (removeTrauma(hero.mind, target).ok) events.push({ type: 'trauma', trauma: target, gained: false });
    return;
  }
  const t = addTrauma(hero.mind, trauma, genCtx(state).rng);
  if (t) events.push({ type: 'trauma', trauma: t, gained: true });
}

/** Grant XP scaled by `xpGain` (unless already scaled); emits xp and levelUp. */
export function xpHero(state: GameState, amount: number, events: RunEvent[], alreadyScaled = false): void {
  if (amount <= 0) return;
  const hero = heroOf(state);
  const scaled = alreadyScaled ? Math.round(amount) : Math.round(amount * (1 + (statsOf(state).stats.xpGain ?? 0) / 100));
  if (scaled <= 0) return;
  const r = grantXp(hero, scaled);
  events.push({ type: 'xp', amount: scaled });
  if (state.run) state.run.counters.xpGained += scaled;
  if (r.levelsGained > 0) events.push({ type: 'levelUp', level: r.level, skillPoints: hero.skillPoints });
}

export function lightRun(state: GameState, delta: number, events: RunEvent[]): void {
  const run = state.run;
  if (!run || delta === 0) return;
  const before = run.light;
  run.light = clamp(Math.round(run.light + delta), 0, 100);
  if (run.light !== before) events.push({ type: 'light', delta: run.light - before, light: run.light, band: lightBand(run.light) });
}


/**
 * After anything that can change the hero's maxima (gear lost on death, buffs expiring, wounds, traumas, levels,
 * Surgeon / Chapel services): clamp part HP and essence to the current maxima (never raise them) and resize the
 * prepared scroll slots. A scroll that loses its slot is stowed, else put in the stash (village) or on the room's
 * loot pile (created if needed). Where neither exists (on the map between rooms, a full stash) it stays prepared
 * beyond the slot count until the next room is entered (sim/run settles before any fight starts) — never deleted.
 * Not during a fight (the engine owns the hero then).
 */
export function settleHero(state: GameState): void {
  const hero = state.hero;
  if (!hero || state.run?.room?.phase === 'combat') return;
  const stats = statsOf(state);
  clampBody(hero.body, stats.stats.maxHp);
  hero.essence = clamp(hero.essence, 0, Math.max(0, stats.stats.maxEssence));
  const slots = Math.max(0, stats.stats.scrollSlots);
  if (hero.inventory.scrolls.length === slots) return;
  const homeless = syncScrollSlots(hero, slots);
  const deferred: ItemInstance[] = [];
  for (const scroll of homeless) {
    if (!state.run && autoPlace(state.village.stash, scroll).ok) continue;
    if (state.run?.room) {
      addToRoomLoot(state, [scroll], []);
      continue;
    }
    deferred.push(scroll);
  }
  hero.inventory.scrolls.push(...deferred);
}
