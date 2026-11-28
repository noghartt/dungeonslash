/**
 * Invariant fuzz: 1500 random fights (origins, levels, weapons, scrolls, belt items, wounds, stress, light,
 * ambushes, every encounter of both dungeons at several depths, random player commands), checked after every
 * `next()`: HP bounds, the dead do not act, events are well formed, the Hero mirrors the fight, the state is
 * plain finite JSON, and every fight ends.
 */
import { describe, expect, it } from 'vitest';
import { createRng } from '../../core/rng';
import type { Rng } from '../../core/rng';
import { ATTRIBUTES, CREATURE_PARTS, DAMAGE_TYPES, MAIN_HAND_BASES, OFF_HAND_BASES, ORIGINS, RUNES, SPELLS, STATUSES, STRESS_MAX } from '../../data/ids';
import type { ItemBaseId, SpellId } from '../../data/ids';
import { ENCOUNTERS, instantiateEncounter } from '../../data/enemies';
import { findSkill, getStatusDef } from '../../data/skills';
import { addStress, addWound, applyDamageToPart, partMaxHp, validateBody, validateMind } from '../body';
import { computeStats } from '../stats';
import { ATB_GAUGE_MAX, HERO_COMBATANT_ID } from '../types';
import type { CombatCommand, CombatEvent, CombatState, Hero } from '../types';
import { command, createCombat, isOver, next } from './index';
import { defaultTactics } from '../../data/skills';
import { genContext, makeHero, restore, sharedReferences } from './testkit';

const BELT_EXTRAS: ItemBaseId[] = ['fire_bomb', 'throwing_knives', 'tourniquet', 'laudanum', 'antidote', 'holy_water', 'fire_oil', 'frost_resin', 'smelling_salts', 'greater_blood_vial', 'torch_bundle', 'quicksilver_bullets', 'splint'];

function randomHero(rng: Rng): Hero {
  const origin = rng.pick(ORIGINS);
  const scrolls: ItemBaseId[] = [];
  const nScrolls = rng.int(0, 3);
  for (let i = 0; i < nScrolls; i++) {
    const spell: SpellId = rng.pick(SPELLS);
    scrolls.push(`${rng.chance(0.3) ? 'tome' : 'scroll'}_${spell}` as ItemBaseId);
  }
  const belt: Partial<Record<ItemBaseId, number>> = {};
  for (let i = rng.int(0, 3); i > 0; i--) belt[rng.pick(BELT_EXTRAS)] = rng.int(1, 3);
  const opts: Parameters<typeof makeHero>[1] = { seed: rng.int(1, 1e6), level: rng.int(1, 7), belt };
  if (nScrolls > 0) opts.scrolls = scrolls;
  if (rng.chance(0.6)) {
    // Any weapon in any hand: requirements are the inventory's business, the engine must cope with whatever is held.
    opts.equip = { mainHand: rng.chance(0.1) ? null : rng.pick(MAIN_HAND_BASES), offHand: rng.chance(0.3) ? null : rng.pick(OFF_HAND_BASES) };
  }
  const hero = makeHero(origin, opts);
  const eq = hero.inventory.equipment;
  if (eq.mainHand?.sockets?.length && rng.chance(0.5)) eq.mainHand.sockets[0] = rng.pick(RUNES);
  if (eq.mainHand && rng.chance(0.2)) eq.mainHand.coating = { oil: rng.pick(['fire_oil', 'holy_water', 'frost_resin'] as const), fightsLeft: rng.int(1, 3) };
  const ctx = genContext(rng.int(1, 1e6));
  ctx.ids.next = 700_000;
  // A hero who has already been through something.
  if (rng.chance(0.5)) {
    const stats = computeStats(hero).stats;
    for (let i = rng.int(0, 8); i > 0; i--) {
      const part = rng.pick(['head', 'torso', 'armL', 'armR', 'legL', 'legR'] as const);
      applyDamageToPart(hero.body, part, rng.int(1, 14), { maxHp: stats.maxHp, damageType: rng.pick(['slash', 'blunt', 'pierce'] as const), injuryResist: 0, deathblowResist: 100 }, ctx);
    }
    if (rng.chance(0.2)) addWound(hero.body, rng.pick(['eyeLost', 'eyeInjured', 'concussion', 'infection'] as const), ctx);
    if (rng.chance(0.1)) {
      addWound(hero.body, 'eyeLost', ctx, { eye: 'eyeL' });
      addWound(hero.body, 'eyeLost', ctx, { eye: 'eyeR' });
    }
    if (rng.chance(0.15)) addWound(hero.body, 'severed', ctx, { part: rng.pick(['armL', 'armR', 'legL', 'legR'] as const) });
  } else restore(hero);
  if (rng.chance(0.5)) addStress(hero.mind, rng.int(10, 195), { stressResist: 0, virtueChance: 25, reason: 'event' }, ctx.rng);
  if (rng.chance(0.2)) hero.statuses.push({ status: 'bleed', severity: rng.chance(0.5) ? 'heavy' : 'light', duration: rng.chance(0.5) ? -1 : 3, stacks: 1, potency: 2, part: 'armL' });
  if (rng.chance(0.3)) hero.tactics = rng.chance(0.5) ? [] : defaultTactics(rng.pick(ORIGINS));
  return hero;
}

function randomCommand(rng: Rng): CombatCommand {
  const roll = rng.int(0, 5);
  if (roll === 0) return { kind: 'flee' };
  if (roll === 1) return { kind: 'useBeltItem', slot: rng.int(0, 5) };
  if (roll === 2) return { kind: 'castScroll', slot: rng.int(0, 3) };
  if (roll === 3) return { kind: 'cancel' };
  if (roll === 4) return { kind: 'setTactics', tactics: rng.chance(0.5) ? [] : defaultTactics(rng.pick(ORIGINS)) };
  return { kind: 'useBeltItem', slot: rng.int(0, 2), target: 'nobody' };
}

function allFinite(value: unknown, path: string, problems: string[]): void {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) problems.push(`${path} = ${value}`);
  } else if (value === undefined) problems.push(`${path} is undefined`);
  else if (Array.isArray(value)) value.forEach((v, i) => allFinite(v, `${path}[${i}]`, problems));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) allFinite(v, `${path}.${k}`, problems);
  }
}

function checkState(state: CombatState, hero: Hero, problems: string[]): void {
  const ids = new Set<string>();
  const enemyRanks = new Map<number, string>();
  let heroSideSummons = 0;
  for (const c of state.combatants) {
    if (ids.has(c.id)) problems.push(`duplicate combatant id ${c.id}`);
    ids.add(c.id);
    let sum = 0;
    for (const p of c.parts) {
      if (!Number.isInteger(p.hp) || p.hp < 0 || p.hp > p.maxHp) problems.push(`${c.id}.${p.id} hp ${p.hp}/${p.maxHp}`);
      if (p.condition !== 'ok' && p.hp !== 0) problems.push(`${c.id}.${p.id} ${p.condition} with hp ${p.hp}`);
      sum += p.hp;
    }
    if (c.hp !== sum) problems.push(`${c.id} hp ${c.hp} != parts ${sum}`);
    if (c.hp < 0 || c.hp > c.maxHp) problems.push(`${c.id} hp ${c.hp}/${c.maxHp}`);
    if (!(c.gauge >= 0 && c.gauge <= ATB_GAUGE_MAX)) problems.push(`${c.id} gauge ${c.gauge}`);
    if (c.rank < 1 || c.rank > 4) problems.push(`${c.id} rank ${c.rank}`);
    if (!c.alive && (c.statuses.length > 0 || c.intent)) problems.push(`${c.id} is dead with statuses / intent`);
    if (c.corpse && c.alive) problems.push(`${c.id} is a living corpse`);
    for (const s of c.statuses) {
      const def = getStatusDef(s.status);
      if (!(s.duration === -1 || s.duration > 0)) problems.push(`${c.id} status ${s.status} duration ${s.duration}`);
      if (s.stacks < 1 || s.stacks > def.maxStacks) problems.push(`${c.id} status ${s.status} stacks ${s.stacks}`);
      if (!(s.potency > 0)) problems.push(`${c.id} status ${s.status} potency ${s.potency}`);
    }
    for (const [k, v] of Object.entries(c.cooldowns)) if (!Number.isInteger(v) || v < 1) problems.push(`${c.id} cooldown ${k} = ${v}`);
    if (c.alive && c.side === 'enemy') {
      for (let r = c.rank; r < c.rank + c.size; r++) {
        if (enemyRanks.has(r)) problems.push(`rank ${r} held by ${enemyRanks.get(r)} and ${c.id}`);
        enemyRanks.set(r, c.id);
      }
      if (c.rank + c.size - 1 > 4) problems.push(`${c.id} stands beyond rank 4`);
    }
    if (c.alive && c.side === 'hero' && c.kind === 'summon') heroSideSummons += 1;
    if (c.intent && !findSkill(c.intent.skillId)) problems.push(`${c.id} intends unknown skill`);
    if (c.essence < 0 || c.essence > c.maxEssence) problems.push(`${c.id} essence ${c.essence}/${c.maxEssence}`);
  }
  const h = state.combatants[0];
  if (!h || h.id !== HERO_COMBATANT_ID) problems.push('hero is not combatants[0]');
  else {
    if (heroSideSummons > 1) problems.push('more than one hero-side summon');
    if (h.alive && h.rank !== (heroSideSummons > 0 ? 2 : 1)) problems.push(`hero rank ${h.rank} with ${heroSideSummons} summons`);
    if (h.stress !== hero.mind.stress || h.stress < 0 || h.stress > STRESS_MAX) problems.push(`stress ${h.stress} vs ${hero.mind.stress}`);
    if (h.essence !== hero.essence) problems.push(`essence ${h.essence} vs ${hero.essence}`);
    if (h.deathsDoor !== hero.body.deathsDoor) problems.push('deathsDoor not mirrored');
    for (const p of h.parts) {
      const bp = hero.body.parts[p.id as keyof typeof hero.body.parts];
      if (bp.hp !== p.hp || bp.condition !== p.condition) problems.push(`hero part ${p.id} not mirrored`);
    }
  }
  if (!Number.isInteger(state.light) || state.light < 0 || state.light > 100) problems.push(`light ${state.light}`);
  for (const e of sharedReferences({ state, hero }, 3)) problems.push(`shared reference ${e}`);
  {
    // Part HP never exceeds what the hero's stats allow right now (a max HP lost mid-fight clamps at once).
    const maxHp = computeStats(hero, { light: state.light, ...(state.context.buffs ? { buffs: state.context.buffs } : {}) }).stats.maxHp;
    for (const part of ['head', 'torso', 'armL', 'armR', 'legL', 'legR'] as const) {
      const max = partMaxHp(maxHp, part);
      if (hero.body.parts[part].hp > max) problems.push(`hero ${part} hp ${hero.body.parts[part].hp} > max ${max}`);
    }
  }
  for (const e of validateBody(hero.body)) problems.push(`body: ${e}`);
  for (const e of validateMind(hero.mind)) problems.push(`mind: ${e}`);
  for (const s of hero.statuses) if (!getStatusDef(s.status).persistent) problems.push(`hero keeps fight-only status ${s.status}`);
  for (const slot of hero.inventory.scrolls) if (slot && slot.charges !== undefined && slot.charges <= 0) problems.push('an empty scroll is still prepared');
  const belt = hero.inventory.equipment.belt?.contents;
  for (const p of belt?.items ?? []) if (p.item.stack <= 0) problems.push(`belt stack ${p.item.baseId} is ${p.item.stack}`);
}

function checkEvents(events: readonly CombatEvent[], state: CombatState, dead: Set<string>, known: Set<string>, problems: string[]): void {
  const nat = (n: number, what: string): void => {
    if (!Number.isInteger(n) || n < 0) problems.push(`${what} = ${n}`);
  };
  for (const e of events) {
    if (e.type === 'summon') known.add(e.combatant.id);
    const actor = 'actor' in e ? e.actor : undefined;
    const target = 'target' in e ? e.target : undefined;
    if (actor !== undefined && !known.has(actor)) problems.push(`${e.type}: unknown actor ${actor}`);
    if (target !== undefined && !known.has(target)) problems.push(`${e.type}: unknown target ${target}`);
    if (actor !== undefined && dead.has(actor) && (e.type === 'turnStart' || e.type === 'skillUsed' || e.type === 'spellCast' || e.type === 'itemUsed' || e.type === 'hit' || e.type === 'intent')) {
      problems.push(`${e.type} by the dead ${actor}`);
    }
    switch (e.type) {
      case 'damage':
        nat(e.amount, 'damage.amount');
        nat(e.mitigated, 'damage.mitigated');
        nat(e.hp, 'damage.hp');
        if (!DAMAGE_TYPES.includes(e.damageType) || e.damageType === 'stress') problems.push(`damage of type ${e.damageType}`);
        if (e.part && !CREATURE_PARTS.includes(e.part)) problems.push(`damage part ${e.part}`);
        if (dead.has(e.target)) problems.push(`damage to the dead ${e.target}`);
        break;
      case 'heal':
        nat(e.amount, 'heal.amount');
        nat(e.hp, 'heal.hp');
        break;
      case 'partDamaged':
        nat(e.hp, 'partDamaged.hp');
        if (e.hp > e.maxHp) problems.push(`partDamaged ${e.hp}/${e.maxHp}`);
        break;
      case 'hit':
      case 'dismember':
        if (!CREATURE_PARTS.includes(e.part)) problems.push(`${e.type} part ${e.part}`);
        break;
      case 'statusApplied':
      case 'statusResisted':
      case 'statusTicked':
      case 'statusExpired':
        if (!STATUSES.includes(e.status)) problems.push(`${e.type}: ${e.status}`);
        break;
      case 'stress':
        if (!Number.isInteger(e.delta) || e.delta === 0 || e.stress < 0 || e.stress > STRESS_MAX) problems.push(`stress ${e.delta} → ${e.stress}`);
        break;
      case 'skillUsed':
        if (!findSkill(e.skillId)) problems.push(`skillUsed ${e.skillId}`);
        for (const t of e.targets) if (!known.has(t)) problems.push(`skillUsed target ${t}`);
        break;
      case 'death':
        if (dead.has(e.target)) problems.push(`${e.target} dies twice`);
        dead.add(e.target);
        break;
      case 'log':
        if (e.text.length < 3 || /[{}]|undefined|NaN|\[object/.test(e.text)) problems.push(`log: "${e.text}"`);
        if (!/^["'A-Z0-9]/.test(e.text)) problems.push(`log not capitalised: "${e.text}"`);
        break;
      case 'fleeAttempt':
        if (e.chance < 0 || e.chance > 100) problems.push(`flee chance ${e.chance}`);
        break;
      case 'light':
        if (e.light < 0 || e.light > 100) problems.push(`light event ${e.light}`);
        break;
      case 'xp':
        nat(e.amount, 'xp');
        break;
      case 'gauge':
        if (e.gauge < 0 || e.gauge > ATB_GAUGE_MAX) problems.push(`gauge event ${e.gauge}`);
        break;
      default:
        break;
    }
  }
  for (const c of state.combatants) if (!c.alive && !dead.has(c.id)) problems.push(`${c.id} is dead without a death event`);
}

function fuzzFight(seed: number): { turns: number; outcome: string; types: Set<string> } {
  const rng = createRng(seed);
  const hero = randomHero(rng);
  const def = rng.pick(ENCOUNTERS);
  const depth = Math.max(def.minDepth, rng.int(1, 5));
  const encounter = instantiateEncounter(def, depth);
  const ctx = genContext(1);
  ctx.ids.next = 800_000;
  const state = createCombat(
    hero,
    encounter,
    {
      seed: rng.int(1, 0x7fffffff),
      light: rng.pick([100, 80, 60, 40, 15, 0]),
      dungeon: def.dungeon,
      depth,
      roomType: def.kind === 'boss' ? 'boss' : def.kind === 'elite' ? 'elite' : 'combat',
      ambush: rng.pick(['none', 'none', 'heroSurprised', 'enemySurprised'] as const),
      canFlee: def.kind !== 'boss',
    },
    ctx,
  );
  const dead = new Set<string>();
  const known = new Set<string>(state.combatants.map((c) => c.id));
  const types = new Set<string>();
  const problems: string[] = [];
  const label = `seed ${seed} (${hero.origin} L${hero.level} vs ${def.id} @${depth})`;
  checkState(state, hero, problems);
  let steps = 0;
  while (!isOver(state)) {
    if (rng.chance(0.15)) {
      const out = command(state, hero, randomCommand(rng));
      if (out.length !== 1 || (out[0]?.type !== 'commandQueued' && out[0]?.type !== 'commandRejected')) problems.push('command() must answer with one queued / rejected event');
    }
    const events = next(state, hero, ctx);
    steps += 1;
    for (const e of events) types.add(e.type);
    const starts = events.filter((e) => e.type === 'turnStart').length;
    // One turn per call — except when the opening itself ends the fight (a hero already at the edge can die of
    // fright at the sight of a boss before anyone moves).
    if (starts !== 1 && !(starts === 0 && steps === 1 && isOver(state))) problems.push(`step ${steps}: ${starts} turnStart events`);
    checkEvents(events, state, dead, known, problems);
    checkState(state, hero, problems);
    if (steps % 7 === 0 || isOver(state)) {
      allFinite(state, 'state', problems);
      if (JSON.stringify(JSON.parse(JSON.stringify(state))) !== JSON.stringify(state)) problems.push('state does not survive JSON');
    }
    if (problems.length > 0) throw new Error(`${label}, step ${steps}:\n  ${problems.slice(0, 8).join('\n  ')}`);
    if (steps > 400) throw new Error(`${label}: fight does not end`);
  }
  const h = state.combatants[0];
  const livingFoes = state.combatants.filter((c) => c.alive && c.side === 'enemy').length;
  if (state.outcome === 'victory' && !(h?.alive && livingFoes === 0)) throw new Error(`${label}: victory with ${livingFoes} foes alive`);
  if (state.outcome === 'defeat' && h?.alive) throw new Error(`${label}: defeat with a living hero`);
  if (state.outcome === 'fled' && !(h?.alive && state.context.canFlee)) throw new Error(`${label}: fled where it was impossible`);
  if (!state.result || state.result.outcome !== state.outcome || state.result.turns !== state.turn) throw new Error(`${label}: bad result`);
  if (state.queue.length !== 0) throw new Error(`${label}: commands left in the queue`);
  for (const a of ATTRIBUTES) if (!((h?.attributes?.[a] ?? 0) >= 1)) throw new Error(`${label}: attribute ${a}`);
  return { turns: state.turn, outcome: state.outcome ?? '?', types };
}

describe('combat invariants (fuzz)', () => {
  it('1500 random fights keep every invariant and end', () => {
    const types = new Set<string>();
    const outcomes: Record<string, number> = {};
    let turns = 0;
    const n = 1500;
    for (let seed = 1; seed <= n; seed++) {
      const r = fuzzFight(seed);
      turns += r.turns;
      outcomes[r.outcome] = (outcomes[r.outcome] ?? 0) + 1;
      for (const t of r.types) types.add(t);
    }
    expect(outcomes.victory ?? 0).toBeGreaterThan(50);
    expect(outcomes.defeat ?? 0).toBeGreaterThan(50);
    expect(outcomes.fled ?? 0).toBeGreaterThan(3);
    expect(turns / n).toBeGreaterThan(5);
    // The fuzz reaches every kind of event the engine can emit.
    const expected = [
      'combatStart', 'turnStart', 'turnSkipped', 'tacticMatched', 'skillUsed', 'spellCast', 'spellFailed', 'itemUsed', 'itemConsumed', 'hit', 'miss', 'dodge', 'block',
      'riposte', 'damage', 'partDamaged', 'wound', 'dismember', 'gore', 'heal', 'essence', 'statusApplied', 'statusResisted', 'statusTicked', 'statusExpired',
      'buffApplied', 'buffExpired', 'stress', 'resolveTest', 'affliction', 'virtue', 'heartAttack', 'deathsDoor', 'deathblowResisted', 'death', 'corpseConsumed',
      'move', 'gauge', 'summon', 'phaseChange', 'intent', 'fleeAttempt', 'commandRejected', 'light', 'xp', 'loot', 'combatEnd', 'log',
    ];
    for (const t of expected) expect(types.has(t), `no fight produced a "${t}" event`).toBe(true);
  }, 120_000);
});
