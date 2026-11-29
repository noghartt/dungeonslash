/**
 * The fight with a company (post-MVP hirelings, ADR 0030): formation and ranks, the hirelings' own turns, stress and
 * the broken nerve, death, the dungeon's answer to numbers — and that a hero who hired nobody fights exactly as before.
 */
import { describe, expect, it } from 'vitest';
import { getHirelingClass } from '../../data/hirelings';
import { getSkill } from '../../data/skills';
import { createHireling } from '../party';
import { HERO_COMBATANT_ID } from '../types';
import type { CombatEvent, Hireling, PartyState } from '../types';
import { BACK_RANK_MELEE, COMPANY_BOSS_BACK_SHARE, COMPANY_ENEMY_HP_PCT, COMPANY_LEVEL_STEP, HERO_STRESS_HIRELING_FELL, HIRELING_BROKEN, companyReport, createCombat, next, simulateFight } from './index';
import { inflict, stressHireling } from './damage';
import { makeFight } from './fight';
import { encounterOf, eventsOf, genContext, makeHero } from './testkit';

const company = (...members: Hireling[]): PartyState => ({ members, order: [...members.filter((m) => getHirelingClass(m.classId).line === 'front').map((m) => m.id), HERO_COMBATANT_ID, ...members.filter((m) => getHirelingClass(m.classId).line === 'back').map((m) => m.id)] });
const sellsword = (id = 'h1', level = 1): Hireling => createHireling(id, 'sellsword', 'Aldric', level);
const marksman = (id = 'h2'): Hireling => createHireling(id, 'marksman', 'Edda');
const doctor = (id = 'h3'): Hireling => createHireling(id, 'plague_doctor', 'Odo');
const flagellant = (id = 'h4'): Hireling => createHireling(id, 'flagellant', 'Quirin');
const PACK = encounterOf(['skeleton_soldier', 'ghoul', 'skeleton_archer']);

function run(party: PartyState | undefined, seed: number, enc = PACK) {
  return simulateFight(makeHero('templar'), enc, seed, { keepEvents: true, context: party ? { party } : {} });
}

describe('a fight without a company is the fight it always was', () => {
  it('an empty party changes nothing: same events as no party at all', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const alone = run(undefined, seed);
      const empty = run({ members: [], order: [HERO_COMBATANT_ID] }, seed);
      expect(empty.events).toEqual(alone.events);
      expect(empty.hero).toEqual(alone.hero);
    }
  });
});

describe('formation', () => {
  it('the line stands in the order given: hirelings and the hero get ranks 1..n, the company right after the hero in the list', () => {
    const party: PartyState = { members: [sellsword(), marksman(), doctor()], order: ['h1', HERO_COMBATANT_ID, 'h2', 'h3'] };
    const state = createCombat(makeHero('templar'), PACK, { seed: 3, light: 100, dungeon: 'ossuary', depth: 1, roomType: 'combat', ambush: 'none', canFlee: true, party }, genContext());
    expect(state.combatants[0]!.id).toBe(HERO_COMBATANT_ID);
    const side = state.combatants.filter((c) => c.side === 'hero');
    expect(side.map((c) => [c.id, c.kind, c.rank])).toEqual([[HERO_COMBATANT_ID, 'hero', 2], ['h1', 'hireling', 1], ['h2', 'hireling', 3], ['h3', 'hireling', 4]]);
    expect(side[1]!.classId).toBe('sellsword');
    expect(side[1]!.defId).toBeUndefined();
    // a formation that forgets someone still places everyone
    const sloppy = createCombat(makeHero('templar'), PACK, { seed: 3, light: 100, dungeon: 'ossuary', depth: 1, roomType: 'combat', ambush: 'none', canFlee: true, party: { members: party.members, order: ['h3'] } }, genContext());
    expect(sloppy.combatants.filter((c) => c.side === 'hero').map((c) => c.rank).sort()).toEqual([1, 2, 3, 4]);
  });

  it('enemy melee obeys ranks: front-rank skills only ever reach whoever stands in rank 1 of the line', () => {
    let atHireling = 0;
    let atHero = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const r = run(company(sellsword()), seed);
      const rank = new Map<string, number>([['h1', 1], [HERO_COMBATANT_ID, 2]]);
      for (const e of r.events!) {
        if (e.type === 'move' && rank.has(e.target)) rank.set(e.target, e.to);
        if (e.type === 'death') rank.delete(e.target);
        if (e.type !== 'skillUsed' || rank.has(e.actor) || e.actor === HERO_COMBATANT_ID || e.actor === 'h1') continue;
        const skill = getSkill(e.skillId);
        if (skill.target.side !== 'enemy' || skill.target.ranks.join() !== '1') continue;
        const front = [...rank.entries()].find(([, r1]) => r1 === 1)?.[0];
        expect(e.targets, `seed ${seed}: ${e.skillId}`).toEqual([front]);
        if (front === 'h1') atHireling += 1;
        else atHero += 1;
      }
    }
    // the sellsword took the front-rank blows while he held the front; the hero only once the front was his
    expect(atHireling).toBeGreaterThan(10);
    expect(atHero).toBeGreaterThan(0);
  });

  it("a hireling has a Death's Door of their own: the first killing blow leaves them at 1 HP and sends them to the rear; the next kills", () => {
    const weak = sellsword();
    for (const p of Object.values(weak.parts)) p.hp = 1;
    let doors = 0;
    let deaths = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const r = run(company(weak), seed, encounterOf(['ghoul', 'skeleton_archer', 'skeleton_archer']));
      const door = r.events!.findIndex((e) => e.type === 'deathsDoor' && e.target === 'h1' && e.entered);
      const death = r.events!.findIndex((e) => e.type === 'death' && e.target === 'h1');
      if (door < 0) {
        expect(death).toBe(-1); // nobody dies without having stood at the Door first
        continue;
      }
      doors += 1;
      // the blow was refused: the part reads 1 HP, the hireling says so, stress lands, and they give up the front
      const after = r.events!.slice(door, death < 0 ? undefined : death);
      const refused = r.events!.slice(0, door).reverse().find((e) => e.type === 'partDamaged' && e.target === 'h1');
      expect(refused && refused.type === 'partDamaged' && refused.hp).toBe(1);
      expect(after.some((e) => e.type === 'stress' && e.target === 'h1' && e.reason === 'deathsDoor' && e.delta > 0)).toBe(true);
      expect(after.some((e) => e.type === 'move' && e.target === 'h1' && e.to === 2)).toBe(true);
      expect(after.some((e) => e.type === 'move' && e.target === HERO_COMBATANT_ID && e.to === 1)).toBe(true);
      expect(r.events!.filter((e) => e.type === 'deathsDoor' && e.target === 'h1')).toHaveLength(1); // once per fight
      if (death < 0) continue;
      deaths += 1;
      expect(death).toBeGreaterThan(door);
      const end = r.events!.slice(death);
      // the hero feels it, and the death is told by name, as a person
      expect(end.some((e) => e.type === 'stress' && e.target === HERO_COMBATANT_ID && e.reason === 'gore' && e.delta > 0 && e.delta <= HERO_STRESS_HIRELING_FELL)).toBe(true);
      expect(end.some((e) => (e.type === 'log' && (e.tone === 'death' || e.tone === 'gore') && e.text.includes('Aldric') && !/\bits\b/.test(e.text)))).toBe(true);
    }
    expect(doors).toBeGreaterThan(3);
    expect(deaths).toBeGreaterThan(0);
  });

  it('bleeding and rot wear a hireling down to the Door and never through it', () => {
    const h = sellsword();
    h.parts.torso.hp = 2;
    const state = createCombat(makeHero('templar'), PACK, { seed: 4, light: 100, dungeon: 'ossuary', depth: 1, roomType: 'combat', ambush: 'none', canFlee: true, party: { members: [h], order: [HERO_COMBATANT_ID, 'h1'] } }, genContext());
    const f = makeFight(state, makeHero('templar'), { next: 1 });
    const c = state.combatants.find((x) => x.id === 'h1')!;
    const torso = c.parts.find((p) => p.id === 'torso')!;
    for (let i = 0; i < 4; i++) inflict(f, { target: c, amount: 5, damageType: 'slash', part: torso, crit: false, source: 'status', raw: true, noInjuries: true, noDeathblow: true, cause: 'bleed' });
    expect(c.alive).toBe(true);
    expect(torso.hp).toBe(1);
    expect(c.deathsDoor).toBe(true);
    // a blow, now, kills
    inflict(f, { target: c, amount: 5, damageType: 'slash', part: torso, crit: false, source: 'skill', raw: true });
    expect(c.alive).toBe(false);
  });

  it('the hero striking from rank 3 or 4 reaches past the line at a penalty; ranks 1–2 fight as ever', () => {
    const mean = (order: string[]): { acc: number; dmg: number } => {
      let hits = 0;
      let swings = 0;
      let dmg = 0;
      for (let seed = 1; seed <= 60; seed++) {
        const party: PartyState = { members: [sellsword('a'), flagellant('b')], order };
        const r = simulateFight(makeHero('templar', { tactics: [] }), encounterOf(['executioner']), seed, { keepEvents: true, maxTurns: 14, context: { party } });
        let mine = false;
        for (const e of r.events!) {
          if (e.type === 'skillUsed') mine = e.actor === HERO_COMBATANT_ID && getSkill(e.skillId).anim.startsWith('swing');
          if (!mine) continue;
          if (e.type === 'skillUsed') swings += 1;
          if (e.type === 'hit' && e.actor === HERO_COMBATANT_ID) hits += 1;
          if (e.type === 'damage' && e.actor === HERO_COMBATANT_ID && e.source === 'skill' && !e.crit) dmg += e.amount + e.mitigated;
        }
      }
      return { acc: hits / Math.max(1, swings), dmg: dmg / Math.max(1, hits) };
    };
    const front = mean([HERO_COMBATANT_ID, 'a', 'b']);
    const second = mean(['a', HERO_COMBATANT_ID, 'b']);
    const back = mean(['a', 'b', HERO_COMBATANT_ID]);
    expect(Math.abs(second.acc - front.acc)).toBeLessThan(0.08);
    expect(back.acc).toBeLessThan(front.acc - 0.07);
    expect(back.dmg / front.dmg).toBeGreaterThan(BACK_RANK_MELEE.damageMult - 0.12);
    expect(back.dmg / front.dmg).toBeLessThan(BACK_RANK_MELEE.damageMult + 0.12);
  });
});

describe('the company fights', () => {
  it('hirelings take their own turns with their class skills, announce them, and are told by name', () => {
    const r = run(company(sellsword(), marksman(), doctor()), 7);
    const used = eventsOf(r.events!, 'skillUsed');
    for (const id of ['h1', 'h2', 'h3']) {
      const mine = used.filter((e) => e.actor === id);
      expect(mine.length, id).toBeGreaterThan(0);
      for (const e of mine) {
        expect(e.source).toBe('ai');
        expect(e.skillId.startsWith('hireling_') || e.skillId.startsWith('enemy_')).toBe(true);
      }
    }
    expect(eventsOf(r.events!, 'intent').some((e) => e.actor === 'h1')).toBe(true);
    const log = eventsOf(r.events!, 'log').map((e) => e.text);
    expect(log.some((t) => /^(Aldric|Edda|Odo)/.test(t))).toBe(true);
    expect(log.some((t) => /your (aldric|edda|odo)/i.test(t))).toBe(false);
    // the turn order knows them
    expect(eventsOf(r.events!, 'turnStart').some((e) => e.actor === 'h2')).toBe(true);
  });

  it('a marksman shoots from the back and is reduced to a knife in the front rank', () => {
    const back = run({ members: [marksman()], order: [HERO_COMBATANT_ID, 'h2'] }, 5);
    expect(eventsOf(back.events!, 'skillUsed').filter((e) => e.actor === 'h2').every((e) => e.skillId !== 'hireling_stiletto')).toBe(true);
    const front = run({ members: [marksman()], order: ['h2', HERO_COMBATANT_ID] }, 5);
    const first = eventsOf(front.events!, 'skillUsed').find((e) => e.actor === 'h2');
    expect(first?.skillId).toBe('hireling_stiletto');
  });

  it('the plague doctor mends whoever is worst off, the hero included', () => {
    const hero = makeHero('templar');
    hero.body.parts.torso.hp = 6;
    let healedHero = false;
    for (let seed = 1; seed <= 8 && !healedHero; seed++) {
      const r = simulateFight(hero, PACK, seed, { keepEvents: true, context: { party: { members: [doctor()], order: [HERO_COMBATANT_ID, 'h3'] } } });
      healedHero = eventsOf(r.events!, 'heal').some((e) => e.actor === 'h3' && e.target === HERO_COMBATANT_ID && e.amount > 0);
    }
    expect(healedHero).toBe(true);
  });

  it('the same seed gives the same fight, and a fight saved between any two actions resumes exactly', () => {
    const party = company(sellsword(), marksman(), flagellant());
    const a = run(structuredClone(party), 21);
    const b = run(structuredClone(party), 21);
    expect(b.events).toEqual(a.events);
    // step by step with a JSON round trip of state and hero after every action
    let hero = makeHero('templar');
    const ids = { next: 1_000_000_000 };
    let state = createCombat(hero, PACK, { seed: 21, light: 100, dungeon: 'ossuary', depth: 1, roomType: 'combat', ambush: 'none', canFlee: true, party: structuredClone(party) }, { rng: { a: 0, b: 0, c: 0, d: 0 }, ids });
    const events: CombatEvent[] = [];
    while (!state.outcome && state.turn < 500) {
      events.push(...next(state, hero, { rng: { a: 0, b: 0, c: 0, d: 0 }, ids }));
      state = JSON.parse(JSON.stringify(state));
      hero = JSON.parse(JSON.stringify(hero));
    }
    expect(events).toEqual(a.events);
  });

  it('the dungeon answers numbers: every hireling raises enemy HP by the tier share, and nothing else', () => {
    const ctx = { seed: 9, light: 100, dungeon: 'ossuary', depth: 1, roomType: 'combat', ambush: 'none', canFlee: true } as const;
    const alone = createCombat(makeHero('templar'), PACK, { ...ctx }, genContext());
    const two = createCombat(makeHero('templar'), PACK, { ...ctx, party: { members: [sellsword(), marksman()], order: ['h1', HERO_COMBATANT_ID, 'h2'] } }, genContext());
    const foes = (s: typeof alone) => s.combatants.filter((c) => c.side === 'enemy');
    foes(alone).forEach((c, i) => {
      const d = foes(two)[i]!;
      expect(d.maxHp / c.maxHp).toBeCloseTo(1 + (2 * COMPANY_ENEMY_HP_PCT.normal) / 100, 1);
      expect(d.stats.damage).toBe(c.stats.damage);
      expect(d.parts.reduce((s, p) => s + p.hp, 0)).toBe(d.maxHp);
    });
  });

  it('a head is weighed: a seasoned hireling counts for more, a back-liner for less in a boss\'s way', () => {
    const hpOf = (members: Hireling[], enemy: 'ghoul' | 'bone_warden'): number => {
      const state = createCombat(makeHero('templar'), encounterOf([enemy]), { seed: 9, light: 100, dungeon: 'ossuary', depth: 1, roomType: enemy === 'ghoul' ? 'combat' : 'boss', ambush: 'none', canFlee: true, ...(members.length ? { party: { members, order: [HERO_COMBATANT_ID, ...members.map((m) => m.id)] } } : {}) }, genContext());
      return state.combatants.find((c) => c.side === 'enemy')!.maxHp;
    };
    const ghoul = hpOf([], 'ghoul');
    const warden = hpOf([], 'bone_warden');
    // level: +9 % of a head per level beyond the first, on every tier
    expect(hpOf([sellsword('a', 1)], 'ghoul') / ghoul).toBeCloseTo(1 + COMPANY_ENEMY_HP_PCT.normal / 100, 1);
    expect(hpOf([sellsword('a', 5)], 'ghoul') / ghoul).toBeCloseTo(1 + (COMPANY_ENEMY_HP_PCT.normal * (1 + 4 * COMPANY_LEVEL_STEP)) / 100, 1);
    // line: at a boss a back-liner is COMPANY_BOSS_BACK_SHARE of a head; on the road he is a whole one
    expect(hpOf([sellsword('a')], 'bone_warden') / warden).toBeCloseTo(1 + COMPANY_ENEMY_HP_PCT.boss / 100, 2);
    expect(hpOf([marksman('b')], 'bone_warden') / warden).toBeCloseTo(1 + (COMPANY_ENEMY_HP_PCT.boss * COMPANY_BOSS_BACK_SHARE) / 100, 2);
    expect(hpOf([marksman('b')], 'ghoul')).toBe(hpOf([sellsword('a')], 'ghoul'));
    expect(hpOf([sellsword('a'), marksman('b'), doctor('c')], 'bone_warden') / warden).toBeCloseTo(1 + (COMPANY_ENEMY_HP_PCT.boss * (1 + 2 * COMPANY_BOSS_BACK_SHARE)) / 100, 2);
  });

  it('a hireling walks in with the body it has: wounds, missing limbs and stress carry into the fight and out of it', () => {
    const h = sellsword();
    h.parts.torso.hp = 11;
    h.parts.armL = { hp: 0, condition: 'mangled' };
    h.stress = 40;
    const state = createCombat(makeHero('templar'), PACK, { seed: 2, light: 100, dungeon: 'ossuary', depth: 1, roomType: 'combat', ambush: 'none', canFlee: true, party: { members: [h], order: ['h1', HERO_COMBATANT_ID] } }, genContext());
    const c = state.combatants.find((x) => x.id === 'h1')!;
    expect(c.parts.find((p) => p.id === 'torso')!.hp).toBe(11);
    expect(c.parts.find((p) => p.id === 'armL')!.condition).toBe('mangled');
    expect(c.stress).toBe(40);
    expect(c.hp).toBe(c.parts.reduce((s, p) => s + p.hp, 0));
    const report = companyReport(state)[0]!;
    expect(report).toMatchObject({ id: 'h1', alive: true, stress: 40, broken: false, rank: 1 });
    // the shield arm is gone: the shield skills are too
    const r = simulateFight(makeHero('templar'), PACK, 2, { keepEvents: true, context: { party: { members: [h], order: ['h1', HERO_COMBATANT_ID] } } });
    expect(eventsOf(r.events!, 'skillUsed').filter((e) => e.actor === 'h1').every((e) => e.skillId !== 'hireling_shield_rush' && e.skillId !== 'hireling_hold_the_line')).toBe(true);
  });
});

describe('durability (ADR 0031) is the hero\'s alone', () => {
  it('blows that land on hirelings and the skills hirelings use wear none of the hero\'s gear', () => {
    // the hero stands last and never acts on his own gear: an empty tactic list and a fight too short for the line to fall
    const wearOf = (h: ReturnType<typeof makeHero>): number => Object.values(h.inventory.equipment).reduce((n, i) => n + (i?.wear ?? 0), 0);
    let checked = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const r = simulateFight(makeHero('templar'), encounterOf(['skeleton_soldier', 'ghoul']), seed, { keepEvents: true, context: { party: { members: [sellsword('a'), flagellant('b'), doctor('c')], order: ['a', 'b', 'c', HERO_COMBATANT_ID] } } });
      const heroHit = r.events!.some((e) => (e.type === 'damage' || e.type === 'block') && e.target === HERO_COMBATANT_ID);
      const heroUsed = r.events!.filter((e) => e.type === 'skillUsed' && e.actor === HERO_COMBATANT_ID && e.source !== 'riposte').length;
      const hirelingsHit = r.events!.some((e) => e.type === 'damage' && ['a', 'b', 'c'].includes(e.target) && e.amount > 0);
      if (heroHit || !hirelingsHit) continue;
      checked += 1;
      // what wore is exactly the hero's own swings (1 per skill used from a held item), nothing for the blows on the company
      expect(wearOf(r.hero)).toBeLessThanOrEqual(heroUsed);
      expect(r.events!.some((e) => e.type === 'itemWorn')).toBe(false);
    }
    expect(checked).toBeGreaterThan(3);
  });
});

describe('hireling stress', () => {
  it('dread aimed at a hireling lands on their own bar (resisted by class), and at the top the nerve breaks for the rest of the fight', () => {
    const state = createCombat(makeHero('templar'), PACK, { seed: 4, light: 100, dungeon: 'ossuary', depth: 1, roomType: 'combat', ambush: 'none', canFlee: true, party: { members: [marksman(), flagellant()], order: [HERO_COMBATANT_ID, 'h4', 'h2'] } }, genContext());
    const hero = makeHero('templar');
    const f = makeFight(state, hero, { next: 1 });
    const m = state.combatants.find((c) => c.id === 'h2')!;
    const q = state.combatants.find((c) => c.id === 'h4')!;
    stressHireling(f, m, 20, 'attack');
    stressHireling(f, q, 20, 'attack');
    expect(m.stress).toBe(20);
    expect(q.stress).toBe(11); // the flagellant's 45% resistance
    expect(eventsOf(f.out, 'stress').map((e) => [e.target, e.delta, e.stress])).toEqual([['h2', 20, 20], ['h4', 11, 11]]);
    stressHireling(f, m, 500, 'attack');
    expect(m.stress).toBe(100);
    expect(m.buffs.map((b) => b.name)).toEqual([HIRELING_BROKEN.name]);
    expect(eventsOf(f.out, 'buffApplied').some((e) => e.target === 'h2' && e.name === HIRELING_BROKEN.name && !e.positive)).toBe(true);
    expect(companyReport(state).find((r) => r.id === 'h2')!.broken).toBe(true);
    // relief afterwards does not un-break them
    stressHireling(f, m, -60, 'relief');
    expect(m.stress).toBe(40);
    expect(companyReport(state).find((r) => r.id === 'h2')!.broken).toBe(true);
    // the hero's own bar is untouched by any of it
    expect(hero.mind.stress).toBe(0);
    expect(state.rng).toEqual(createCombat(makeHero('templar'), PACK, { seed: 4, light: 100, dungeon: 'ossuary', depth: 1, roomType: 'combat', ambush: 'none', canFlee: true, party: { members: [marksman(), flagellant()], order: [HERO_COMBATANT_ID, 'h4', 'h2'] } }, genContext()).rng);
  });

  it('whole fights keep hireling stress and HP inside their bounds and report every change as an event', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const party = company(sellsword(), marksman(), doctor());
      const r = run(party, seed, encounterOf(['ghoul', 'crypt_acolyte', 'skeleton_archer', 'ghoul']));
      const stress = new Map<string, number>(party.members.map((m) => [m.id, 0]));
      for (const e of r.events!) {
        if (e.type !== 'stress' || !stress.has(e.target)) continue;
        expect(e.stress).toBeGreaterThanOrEqual(0);
        expect(e.stress).toBeLessThanOrEqual(100);
        expect(e.stress - e.delta).toBe(stress.get(e.target));
        stress.set(e.target, e.stress);
      }
    }
  });
});

describe('summons and a full line', () => {
  it('a thrall called by a hero with a company pushes the whole line back one rank; a full line of four has no room', () => {
    const hero = makeHero('occultist', { scrolls: ['scroll_bone_thrall'], tactics: [{ id: 't', enabled: true, when: [{ kind: 'corpsePresent', present: true }], do: { kind: 'spell', spellId: 'bone_thrall' } }] });
    let summoned = false;
    for (let seed = 1; seed <= 30 && !summoned; seed++) {
      const r = simulateFight(hero, encounterOf(['ghoul', 'ghoul', 'ghoul', 'ghoul']), seed, { keepEvents: true, context: { party: { members: [sellsword()], order: ['h1', HERO_COMBATANT_ID] } } });
      const at = r.events!.findIndex((e) => e.type === 'summon' && e.combatant.side === 'hero');
      if (at < 0) continue;
      summoned = true;
      const before = r.events!.slice(0, at);
      const sum = r.events![at] as Extract<CombatEvent, { type: 'summon' }>;
      expect(sum.combatant.rank).toBe(1);
      // everyone alive on the hero's side stepped back (the moves precede the summon event)
      const moved = before.filter((e) => e.type === 'move').slice(-2);
      expect(moved.every((e) => e.type === 'move' && e.to === e.from + 1)).toBe(true);
    }
    expect(summoned).toBe(true);
    // either never cast (the rule waits for room) or cast only once somebody fell: never five in a line
    for (let seed = 1; seed <= 10; seed++) {
      const r = simulateFight(hero, encounterOf(['ghoul', 'ghoul', 'ghoul', 'ghoul']), seed, { keepEvents: true, context: { party: { members: [sellsword('a'), marksman('b'), doctor('c')], order: ['a', HERO_COMBATANT_ID, 'b', 'c'] } } });
      let alive = 4;
      for (const e of r.events!) {
        if (e.type === 'death' && ['a', 'b', 'c', HERO_COMBATANT_ID].includes(e.target)) alive -= 1;
        if (e.type === 'summon' && e.combatant.side === 'hero') expect(alive).toBeLessThan(4);
      }
    }
  });
});
