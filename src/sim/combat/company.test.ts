/**
 * The fight with a company (post-MVP hirelings, ADR 0030): formation and ranks, the hirelings' own turns, stress and
 * the broken nerve, death, the dungeon's answer to numbers — and that a hero who hired nobody fights exactly as before.
 */
import { describe, expect, it } from 'vitest';
import { getHirelingClass } from '../../data/hirelings';
import { getSkill } from '../../data/skills';
import { createHireling } from '../party';
import { HERO_COMBATANT_ID } from '../types';
import type { CombatContext, CombatEvent, Hireling, PartyState } from '../types';
import { command, companyAnswerPct, companyHardening, BACK_RANK_MELEE, COMPANY_BOSS_BACK_SHARE, COMPANY_ENEMY_HP_PCT, COMPANY_LEVEL_STEP, COMPANY_OUT_OF_DEPTH_MIN, COMPANY_STACK, HERO_STRESS_HIRELING_FELL, HIRELING_BROKEN, companyReport, createCombat, next, simulateFight } from './index';
import { inflict, stressHireling } from './damage';
import { intendedPlan, planCreature, refreshIntents, mendablePct } from './enemy-ai';
import { hpPct, makeFight } from './fight';
import { actNext, encounterOf, eventsOf, genContext, makeHero, startFight } from './testkit';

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

  it('the dungeon answers numbers: while hirelings STAND its creatures are harder to hurt — and no longer once they have fallen', () => {
    const ctx = { seed: 9, light: 100, dungeon: 'ossuary', depth: 1, roomType: 'combat', ambush: 'none', canFlee: true } as const;
    const alone = createCombat(makeHero('templar'), PACK, { ...ctx }, genContext());
    const two = createCombat(makeHero('templar'), PACK, { ...ctx, party: { members: [sellsword(), marksman()], order: ['h1', HERO_COMBATANT_ID, 'h2'] } }, genContext());
    const foes = (st: typeof alone) => st.combatants.filter((c) => c.side === 'enemy');
    // nothing about the creatures themselves is changed: the same HP, the same damage
    foes(alone).forEach((c, i) => {
      expect(foes(two)[i]!.maxHp).toBe(c.maxHp);
      expect(foes(two)[i]!.stats.damage).toBe(c.stats.damage);
    });
    const ghoul = foes(two)[1]!;
    const share = COMPANY_ENEMY_HP_PCT.normal / 100;
    expect(companyHardening(alone, foes(alone)[1]!)).toBe(1);
    // two level-1 heads: the first whole, the second at its stack share
    expect(companyHardening(two, ghoul)).toBeCloseTo(1 + share * (COMPANY_STACK[0]! + COMPANY_STACK[1]!), 5);
    // the hero's side is never hardened
    expect(companyHardening(two, two.combatants[0]!)).toBe(1);
    // a packet of 29 raw damage lands as 29 / hardening
    const f = makeFight(two, makeHero('templar'), { next: 1 });
    const torso = ghoul.parts.find((p) => p.id === 'torso')!;
    torso.hp = torso.maxHp = 200;
    inflict(f, { target: ghoul, amount: 29, damageType: 'slash', part: torso, crit: false, source: 'skill', raw: true });
    expect(200 - torso.hp).toBe(Math.round(29 / (1 + share * (COMPANY_STACK[0]! + COMPANY_STACK[1]!))));
    // one of them falls: what they drew falls away with them
    two.combatants.find((c) => c.id === 'h2')!.alive = false;
    expect(companyHardening(two, ghoul)).toBeCloseTo(1 + share, 5);
    two.combatants.find((c) => c.id === 'h1')!.alive = false;
    expect(companyHardening(two, ghoul)).toBe(1);
    const before = torso.hp;
    inflict(f, { target: ghoul, amount: 29, damageType: 'slash', part: torso, crit: false, source: 'skill', raw: true });
    expect(before - torso.hp).toBe(29); // a hero whose company is dead fights the creature he would have met alone
  });

  it('hardening never makes a creature immune: what would deal 1 alone still deals 1, what would deal nothing still deals nothing', () => {
    // three level-4 sellswords against a ghoul: every packet is more than halved
    const members = [sellsword('h1', 4), sellsword('h5', 4), sellsword('h6', 4)];
    const t = startFight(makeHero('templar'), ['ghoul'], { seed: 7, context: { party: { members, order: ['h1', 'h5', HERO_COMBATANT_ID, 'h6'] } } });
    const ghoul = t.enemies[0]!;
    const torso = ghoul.parts.find((p) => p.id === 'torso')!;
    expect(companyHardening(t.state, ghoul)).toBeGreaterThan(2);
    torso.hp = torso.maxHp = 500;
    const lost = (fn: () => void): number => {
      const before = torso.hp;
      fn();
      return before - torso.hp;
    };
    const blow = (amount: number, damageType: 'slash' | 'fire' = 'slash') => inflict(t.f, { target: ghoul, actor: t.heroC, amount, damageType, part: torso, crit: false, source: 'skill' });
    const tick = (amount: number) => inflict(t.f, { target: ghoul, amount, damageType: 'fire', part: torso, crit: false, source: 'status', raw: true, noInjuries: true, noDeathblow: true, cause: 'burn' });
    // a landed blow of 1 and a tick of 1 (0.47 after the division): still 1
    expect(lost(() => blow(1))).toBe(1);
    expect(lost(() => tick(1))).toBe(1);
    // armour first, as alone, then the answer: a 2-point blow that armour blunts to its floor is still a blow
    torso.armor = 400;
    expect(lost(() => blow(2))).toBe(1);
    torso.armor = 0;
    // bigger packets are divided as before
    expect(lost(() => tick(30))).toBe(Math.round(30 / companyHardening(t.state, ghoul)));
    // nothing stays nothing: an empty packet, a tick that rounds to none alone, a full resistance
    expect(lost(() => blow(0))).toBe(0);
    expect(lost(() => tick(0.4))).toBe(0);
    ghoul.stats.resistFire = 100;
    expect(lost(() => blow(40, 'fire'))).toBe(0);
    ghoul.stats.resistFire = 0;
    // a real burn of potency 1 on its turn: the tick bites
    ghoul.statuses.push({ status: 'burn', duration: 3, stacks: 1, potency: 1 });
    actNext(t, ghoul);
    const events = eventsOf(t.step(), 'damage').filter((e) => e.target === ghoul.id && e.source === 'status');
    expect(events.map((e) => e.amount)).toEqual([1]);
    // the company falls: the same packets are what they are alone (no arithmetic of the answer at all)
    for (const c of t.state.combatants) if (c.kind === 'hireling') c.alive = false;
    expect(companyHardening(t.state, ghoul)).toBe(1);
    expect(lost(() => blow(1))).toBe(1);
    expect(lost(() => tick(1))).toBe(1);
    expect(lost(() => tick(30))).toBe(30);
    expect(lost(() => tick(0.4))).toBe(0);
  });

  it('a head is weighed: by level, by line at a boss, by its place in the count, and for less when out of its depth', () => {
    const pct = (members: Hireling[], enemy: 'ghoul' | 'bone_warden', over: Partial<CombatContext> = {}): number => {
      const state = createCombat(makeHero('templar'), encounterOf([enemy]), { seed: 9, light: 100, dungeon: 'ossuary', depth: 1, roomType: enemy === 'ghoul' ? 'combat' : 'boss', ambush: 'none', canFlee: true, party: { members, order: [HERO_COMBATANT_ID, ...members.map((m) => m.id)] }, ...over }, genContext());
      return (companyHardening(state, state.combatants.find((c) => c.side === 'enemy')!) - 1) * 100;
    };
    const room = COMPANY_ENEMY_HP_PCT.normal;
    const boss = COMPANY_ENEMY_HP_PCT.boss;
    // level: +COMPANY_LEVEL_STEP of a head per level beyond the first
    expect(pct([sellsword('a', 1)], 'ghoul')).toBeCloseTo(room, 5);
    expect(pct([sellsword('a', 5)], 'ghoul')).toBeCloseTo(room * (1 + 4 * COMPANY_LEVEL_STEP), 5);
    expect(companyAnswerPct(sellsword('a', 5), 'normal')).toBeCloseTo(room * (1 + 4 * COMPANY_LEVEL_STEP), 5);
    // line: at a boss a back-liner is COMPANY_BOSS_BACK_SHARE of a head; on the road he is a whole one
    expect(pct([sellsword('a')], 'bone_warden')).toBeCloseTo(boss, 5);
    expect(pct([marksman('b')], 'bone_warden')).toBeCloseTo(boss * COMPANY_BOSS_BACK_SHARE, 5);
    expect(pct([marksman('b')], 'ghoul')).toBeCloseTo(room, 5);
    // the count: the heaviest head whole, the next ones for less
    expect(pct([sellsword('a'), marksman('b'), doctor('c')], 'bone_warden')).toBeCloseTo(boss * (COMPANY_STACK[0]! + COMPANY_BOSS_BACK_SHARE * (COMPANY_STACK[1]! + COMPANY_STACK[2]!)), 5);
    expect(pct([sellsword('a'), flagellant('b'), sellsword('c')], 'ghoul')).toBeCloseTo(room * (COMPANY_STACK[0]! + COMPANY_STACK[1]! + COMPANY_STACK[2]!), 5);
    // out of their depth: level 2 on the Ossuary's second level (tuned for 8) is answered at the floor
    expect(pct([sellsword('a', 2)], 'ghoul', { depth: 2 })).toBeCloseTo(room * (1 + COMPANY_LEVEL_STEP) * COMPANY_OUT_OF_DEPTH_MIN, 5);
    expect(pct([sellsword('a', 8)], 'ghoul', { depth: 2 })).toBeCloseTo(room * (1 + 7 * COMPANY_LEVEL_STEP), 5);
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
  const caster = () => makeHero('occultist', { scrolls: ['scroll_bone_thrall'], tactics: [{ id: 't', enabled: true, when: [{ kind: 'corpsePresent', present: true }], do: { kind: 'spell', spellId: 'bone_thrall' } }] });
  const three = (): PartyState => ({ members: [sellsword('a'), marksman('b'), doctor('c')], order: ['a', HERO_COMBATANT_ID, 'b', 'c'] });
  /** A fight with one of two ghouls already a corpse on the floor, the hero next to act. */
  const withCorpse = (party: PartyState | undefined) => {
    const t = startFight(caster(), ['ghoul', 'ghoul'], { seed: 3, context: party ? { party } : {} });
    t.step(); // the opening
    const dead = t.enemies[0]!;
    dead.alive = false;
    dead.corpse = true;
    dead.hp = 0;
    for (const p of dead.parts) p.hp = 0;
    t.enemies[1]!.rank = 1; // the line closed up
    return t;
  };

  it('a thrall called by a hero with a company pushes the whole line back one rank', () => {
    const t = withCorpse({ members: [sellsword()], order: ['h1', HERO_COMBATANT_ID] });
    actNext(t, t.heroC);
    const events = t.step();
    const at = events.findIndex((e) => e.type === 'summon' && e.combatant.side === 'hero');
    expect(at).toBeGreaterThan(0);
    expect((events[at] as Extract<CombatEvent, { type: 'summon' }>).combatant.rank).toBe(1);
    expect(events.slice(0, at).filter((e) => e.type === 'move').map((e) => (e.type === 'move' ? [e.target, e.from, e.to] : []))).toEqual([['h1', 1, 2], [HERO_COMBATANT_ID, 2, 3]]);
    expect(t.state.combatants.filter((c) => c.alive && c.side === 'hero').map((c) => c.rank).sort()).toEqual([1, 2, 3]);
  });

  it('a full line of four has no room: a QUEUED cast is refused before anything is spent', () => {
    const t = withCorpse(three());
    const scroll = t.hero.inventory.scrolls[0]!;
    const charges = scroll.charges;
    const essence = t.heroC.essence;
    expect(command(t.state, t.hero, { kind: 'castScroll', slot: 0 }).some((e) => e.type === 'commandQueued')).toBe(true);
    actNext(t, t.heroC);
    const events = t.step();
    // refused, said why, and the hero did something else with the turn
    expect(events.some((e) => e.type === 'commandRejected' && e.reason === 'unavailable')).toBe(true);
    expect(events.some((e) => e.type === 'log' && e.text.includes('no room in the line'))).toBe(true);
    expect(events.some((e) => e.type === 'spellCast' || e.type === 'summon' || e.type === 'corpseConsumed' || e.type === 'itemConsumed')).toBe(false);
    expect(events.some((e) => e.type === 'skillUsed' && e.actor === HERO_COMBATANT_ID)).toBe(true);
    // nothing was paid
    expect(t.hero.inventory.scrolls[0]).toBe(scroll);
    expect(scroll.charges).toBe(charges);
    expect(t.heroC.essence).toBeGreaterThanOrEqual(essence);
    expect(t.state.combatants.some((c) => c.corpse)).toBe(true);
    expect(t.state.combatants.filter((c) => c.alive && c.side === 'hero')).toHaveLength(4);
  });

  it('a full line: the TACTIC rule is skipped too, and fires once somebody has fallen', () => {
    const t = withCorpse(three());
    actNext(t, t.heroC);
    let events = t.step();
    expect(events.some((e) => e.type === 'spellCast')).toBe(false);
    expect(eventsOf(events, 'tacticMatched')[0]?.index).toBe(-1);
    expect(t.hero.inventory.scrolls[0]?.charges).toBe(1);
    // the marksman falls: now there is a place
    const gone = t.state.combatants.find((c) => c.id === 'b')!;
    gone.alive = false;
    gone.hp = 0;
    actNext(t, t.heroC);
    events = t.step();
    expect(events.some((e) => e.type === 'spellCast' && e.spellId === 'bone_thrall')).toBe(true);
    expect(events.some((e) => e.type === 'summon' && e.combatant.side === 'hero')).toBe(true);
    expect(t.state.combatants.filter((c) => c.alive && c.side === 'hero')).toHaveLength(4);
  });

  it('alone, the cast is what it always was', () => {
    const t = withCorpse(undefined);
    command(t.state, t.hero, { kind: 'castScroll', slot: 0 });
    actNext(t, t.heroC);
    const events = t.step();
    expect(events.some((e) => e.type === 'summon' && e.combatant.side === 'hero')).toBe(true);
    expect(events.some((e) => e.type === 'commandRejected')).toBe(false);
  });
});

describe('intents stay true when the line changes', () => {
  it('a flurry or a sweep announced at someone who left its reach is announced anew (company fights only)', () => {
    const t = startFight(makeHero('templar'), ['bone_rat_swarm'], { seed: 5, context: { party: { members: [sellsword()], order: ['h1', HERO_COMBATANT_ID] } } });
    t.step();
    const swarm = t.enemies[0]!;
    const front = t.state.combatants.find((c) => c.id === 'h1')!;
    // announced: three bites at the front rank, where the sellsword stands
    swarm.intent = { skillId: 'enemy_swarm_overrun', targets: ['h1', 'h1', 'h1'], kind: 'attack' };
    swarm.cooldowns = {};
    // the sellsword falls to the rear (as at Death's Door): the hero has the front
    front.rank = 2;
    t.heroC.rank = 1;
    const f = makeFight(t.state, t.hero, t.ctx.ids);
    refreshIntents(f);
    expect(swarm.intent?.targets.includes('h1')).toBe(false);
    expect(swarm.intent?.targets.every((id) => id === HERO_COMBATANT_ID)).toBe(true);
    const said = eventsOf(f.out, 'intent').filter((e) => e.actor === swarm.id);
    expect(said).toHaveLength(1);
    expect(said[0]!.intent.targets).toEqual(swarm.intent!.targets);
    // and when it acts, it does what it now says
    actNext(t, swarm);
    const events = t.step();
    const used = eventsOf(events, 'skillUsed').find((e) => e.actor === swarm.id)!;
    expect(used.targets.includes('h1')).toBe(false);
  });

  it('with only a thrall beside him (no hireling) the old rule stands: the announced flurry is kept, roll for roll', () => {
    const t = startFight(makeHero('templar'), ['bone_rat_swarm'], { seed: 5 });
    t.step();
    const swarm = t.enemies[0]!;
    swarm.intent = { skillId: 'enemy_swarm_overrun', targets: ['gone', 'gone', 'gone'], kind: 'attack' };
    swarm.cooldowns = {};
    const before = JSON.stringify(t.state.rng);
    const f = makeFight(t.state, t.hero, t.ctx.ids);
    refreshIntents(f);
    expect(swarm.intent.targets).toEqual(['gone', 'gone', 'gone']);
    expect(f.out).toEqual([]);
    expect(JSON.stringify(t.state.rng)).toBe(before);
  });
});

describe('the plague doctor tends what can be tended', () => {
  it('a missing limb is not a wound: the tincture goes to whoever has HP to restore, and is not wasted on nobody', () => {
    const maimed = sellsword('a');
    maimed.parts.armL = { hp: 0, condition: 'severed' };
    maimed.parts.legL = { hp: 0, condition: 'severed' };
    maimed.parts.legR = { hp: 0, condition: 'mangled' };
    const t = startFight(makeHero('templar'), ['skeleton_soldier'], { seed: 2, context: { party: { members: [maimed, doctor('c')], order: ['a', HERO_COMBATANT_ID, 'c'] } } });
    t.step();
    const doc = t.state.combatants.find((c) => c.id === 'c')!;
    const lame = t.state.combatants.find((c) => c.id === 'a')!;
    // by total HP the sellsword is the worst off (three limbs gone), but every part he has left is whole
    expect(hpPct(lame)).toBeLessThan(80);
    expect(mendablePct(lame)).toBe(100);
    const f = makeFight(t.state, t.hero, t.ctx.ids);
    for (let i = 0; i < 20; i++) {
      doc.cooldowns = {};
      const plan = planCreature(f, doc)!;
      expect(plan.skill.id, 'nobody can be mended: no tincture').not.toBe('hireling_tincture');
    }
    // the hero is scratched (still the healthiest by total HP share): the tincture is for him, not for the maimed one
    t.hero.body.parts.torso.hp -= 12;
    t.heroC.parts.find((p) => p.id === 'torso')!.hp -= 12;
    t.heroC.hp -= 12;
    t.heroC.parts.find((p) => p.id === 'legL')!.hp -= 12;
    t.hero.body.parts.legL.hp -= 12;
    t.heroC.hp -= 12;
    let tinctures = 0;
    for (let i = 0; i < 40; i++) {
      doc.cooldowns = {};
      const plan = planCreature(f, doc)!;
      if (plan.skill.id !== 'hireling_tincture') continue;
      tinctures += 1;
      expect(plan.targets.map((x) => x.id)).toEqual([HERO_COMBATANT_ID]);
    }
    expect(tinctures).toBeGreaterThan(10);
  });

  it('an announced tincture is for the one it names: when that one is whole again it is announced anew, for whoever is not', () => {
    const t = startFight(makeHero('templar'), ['skeleton_soldier'], { seed: 2, context: { party: { members: [sellsword('a'), doctor('c')], order: ['a', HERO_COMBATANT_ID, 'c'] } } });
    t.step();
    const doc = t.state.combatants.find((c) => c.id === 'c')!;
    const front = t.state.combatants.find((c) => c.id === 'a')!;
    const hurt = (c: typeof front, by: number): void => {
      const torso = c.parts.find((p) => p.id === 'torso')!;
      torso.hp -= by;
      c.hp -= by;
    };
    // the sellsword is wounded and waiting; the tincture stands announced for the hero, who is whole
    hurt(front, 18);
    expect(mendablePct(t.heroC)).toBe(100);
    expect(mendablePct(front)).toBeLessThan(80);
    doc.cooldowns = {};
    doc.intent = { skillId: 'hireling_tincture', targets: [HERO_COMBATANT_ID], kind: 'heal' };
    const f = makeFight(t.state, t.hero, t.ctx.ids);
    refreshIntents(f);
    // announced anew: never again a tincture for the hero; when it is a tincture, it is the sellsword's
    expect(doc.intent?.skillId === 'hireling_tincture' && doc.intent.targets.includes(HERO_COMBATANT_ID)).toBe(false);
    expect(eventsOf(f.out, 'intent').some((e) => e.actor === 'c')).toBe(true);
    // and on the doctor's turn the stale announcement is not carried out either
    for (let i = 0; i < 30; i++) {
      doc.cooldowns = {};
      doc.intent = { skillId: 'hireling_tincture', targets: [HERO_COMBATANT_ID], kind: 'heal' };
      const plan = intendedPlan(f, doc)!;
      if (plan.skill.id === 'hireling_tincture') expect(plan.targets.map((x) => x.id)).toEqual(['a']);
    }
    // an announcement that is still true stands, with no roll spent on it
    doc.cooldowns = {};
    doc.intent = { skillId: 'hireling_tincture', targets: ['a'], kind: 'heal' };
    const g = makeFight(t.state, t.hero, t.ctx.ids);
    refreshIntents(g, t.enemies[0]);
    expect(doc.intent).toEqual({ skillId: 'hireling_tincture', targets: ['a'], kind: 'heal' });
    expect(eventsOf(g.out, 'intent').some((e) => e.actor === 'c')).toBe(false);
    expect(intendedPlan(g, doc)!.targets.map((x) => x.id)).toEqual(['a']);
  });
});
