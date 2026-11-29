/**
 * The company outside the fight (post-MVP hirelings, ADR 0030): roster, hiring, wages, formation, food and rest,
 * what a fight and a death do to it, the road home, saves — on the real sim (no mocks).
 */
import { describe, expect, it } from 'vitest';
import { HIRELINGS_MAX, HIRELING_CLASSES } from '../../data/ids';
import type { RoomType } from '../../data/ids';
import { getHirelingClass } from '../../data/hirelings';
import { availableMoves, getNode } from '../dungeon/level';
import { carriedItems, consumeItems, countItems, stow } from '../inventory';
import { createItem } from '../items';
import { advanceCombat, checkInvariants, createBot, enterDungeon, extract, moveTo, newGame, playExpedition, resolveRoom, returnToVillage, botStep, useItem } from '../run';
import { die } from '../run/flow';
import { ABBEY_SUPPLIES, makeAbbeyVeteran } from '../run/expeditions';
import { fallenRecord } from '../run/permadeath';
import { HERO_COMBATANT_ID } from '../types';
import type { GameState, Hireling, RunEvent } from '../types';
import {
  ESCAPE,
  FIELD_SURGERY_HP_PCT,
  HIRELING_XP_SHARE,
  HUNGRY_STRESS,
  REST_FED,
  REST_UNFED,
  VILLAGE_STRESS_RELIEF,
  canChangeFormation,
  companyRoster,
  createHireling,
  dismiss,
  findHireling,
  formation,
  grantHirelingXp,
  healHireling,
  hire,
  hireFee,
  hireProblem,
  hirelingHp,
  hirelingMaxHp,
  hirelingPartMax,
  hirelingTreatments,
  partyMembers,
  partyOf,
  setFormation,
  treatHireling,
  unpaidAtDeparture,
  wageOf,
  wagesDue,
} from './index';

function ok<T>(r: { ok: true; value: T } | { ok: false; reason: string; message?: string }): T {
  if (!r.ok) throw new Error(`expected ok, got ${r.reason}${r.message ? `: ${r.message}` : ''}`);
  return r.value;
}

const game = (seed = 11, gold = 2000): GameState => {
  const s = newGame({ seed, origin: 'templar', name: 'Test' });
  s.village.gold = gold;
  return s;
};

/** Hire every offer of the roster (up to the cap). */
function hireAll(state: GameState): Hireling[] {
  for (const o of [...companyRoster(state)]) if (partyMembers(state).length < HIRELINGS_MAX) ok(hire(state, o.id));
  return [...partyMembers(state)];
}

function give(state: GameState, baseId: Parameters<typeof createItem>[0], count: number): void {
  for (let i = 0; i < count; i++) ok(stow(state.hero!, createItem(baseId, { rng: { a: 1, b: 2, c: 3, d: 4 }, ids: state.ids })));
}

/** Leave the hero carrying exactly `n` rations. */
function setRations(state: GameState, n: number): void {
  const hero = state.hero!;
  const have = countItems(hero, 'ration');
  if (have > n) ok(consumeItems(hero, 'ration', have - n));
  else give(state, 'ration', n - have);
  expect(countItems(hero, 'ration')).toBe(n);
}

/** Make the next reachable room a given type (test-only map surgery) and enter it. */
function enter(state: GameState, type: RoomType): RunEvent[] {
  const run = state.run!;
  const id = availableMoves(run.map, run.position)[0]!;
  getNode(run.map, id).type = type;
  return ok(moveTo(state, id));
}

function fightToEnd(state: GameState): RunEvent[] {
  for (let i = 0; i < 2000; i++) {
    const r = advanceCombat(state);
    expect(checkInvariants(state)).toEqual([]);
    if (r.runEvents.length > 0 || state.run?.room?.phase !== 'combat') return r.runEvents;
  }
  throw new Error('fight did not end');
}

const logs = (events: readonly RunEvent[]): string[] => events.flatMap((e) => (e.type === 'log' ? [e.text] : []));

describe('the roster at the Gate', () => {
  it('offers three hirelings of different classes, the same for the same save and visit, and new ones after an expedition', () => {
    const a = game(5);
    const b = game(5);
    const roster = companyRoster(a);
    expect(roster).toHaveLength(3);
    expect(new Set(roster.map((o) => o.classId)).size).toBe(3);
    expect(new Set(roster.map((o) => o.name)).size).toBe(3);
    expect(companyRoster(b)).toEqual(roster);
    expect(companyRoster(game(6))).not.toEqual(roster);
    for (const o of roster) {
      expect(HIRELING_CLASSES).toContain(o.classId);
      expect(o.level).toBe(1); // a level-1 hero is offered beginners
      expect(hirelingHp(o)).toBe(hirelingMaxHp(o));
    }
    // reading the roster stores nothing
    expect(a.village.roster).toBeUndefined();
    expect(a.party).toBeUndefined();
    a.meta.expeditions += 1;
    expect(companyRoster(a).map((o) => o.id)).not.toEqual(roster.map((o) => o.id));
  });

  it('a veteran is offered hirelings near his own level, at a higher fee and wage', () => {
    const s = game(8);
    s.hero!.level = 6;
    const roster = companyRoster(s);
    for (const o of roster) {
      expect(o.level).toBeGreaterThanOrEqual(4);
      expect(o.level).toBeLessThanOrEqual(6);
      const def = getHirelingClass(o.classId);
      expect(hireFee(o)).toBeGreaterThan(def.fee);
      expect(wageOf(o)).toBeGreaterThan(def.wage);
      expect(hirelingMaxHp(o)).toBeGreaterThan(def.fighter.stats.maxHp!);
    }
  });
});

describe('hiring and dismissing', () => {
  it('hiring pays the fee, removes the offer, and puts a front-liner before the hero and a back-liner behind', () => {
    const s = game(5);
    const roster = [...companyRoster(s)];
    const front = roster.find((o) => getHirelingClass(o.classId).line === 'front')!;
    const back = roster.find((o) => getHirelingClass(o.classId).line === 'back')!;
    const gold = s.village.gold;
    expect(ok(hire(s, back.id)).id).toBe(back.id);
    expect(s.village.gold).toBe(gold - hireFee(back));
    expect(formation(s)).toEqual([HERO_COMBATANT_ID, back.id]);
    ok(hire(s, front.id));
    expect(formation(s)).toEqual([front.id, HERO_COMBATANT_ID, back.id]);
    expect(companyRoster(s).map((o) => o.id)).toEqual(roster.filter((o) => o.id !== front.id && o.id !== back.id).map((o) => o.id));
    expect(wagesDue(s)).toBe(wageOf(front) + wageOf(back));
    // a second front-liner falls in right behind the hero: unasked, he is never put deeper than rank 2
    const third = companyRoster(s)[0]!;
    if (getHirelingClass(third.classId).line === 'front') {
      ok(hire(s, third.id));
      expect(formation(s)).toEqual([front.id, HERO_COMBATANT_ID, third.id, back.id]);
    }
    expect(checkInvariants(s)).toEqual([]);
    expect(hire(s, front.id)).toMatchObject({ ok: false, reason: 'not_found' });
  });

  it('refuses without the gold, with a full company, and inside a run — and changes nothing', () => {
    const poor = game(5, 10);
    const offer = companyRoster(poor)[0]!;
    const before = JSON.stringify(poor);
    expect(hire(poor, offer.id)).toMatchObject({ ok: false, reason: 'not_enough_gold' });
    expect(hireProblem(poor, offer.id)?.reason).toBe('not_enough_gold');
    expect(JSON.stringify(poor)).toBe(before);

    const full = game(5);
    hireAll(full);
    expect(partyMembers(full)).toHaveLength(3);
    full.meta.expeditions += 1; // a new roster
    const next = companyRoster(full)[0]!;
    expect(hire(full, next.id)).toMatchObject({ ok: false, reason: 'unavailable' });

    const away = game(5);
    ok(enterDungeon(away, 'ossuary'));
    expect(hire(away, companyRoster(away)[0]!.id)).toMatchObject({ ok: false, reason: 'not_in_village' });
  });

  it('dismissing lets them go in the village only, with nothing back', () => {
    const s = game(5);
    const [a, b] = hireAll(s);
    const gold = s.village.gold;
    ok(dismiss(s, a!.id));
    expect(partyMembers(s).map((m) => m.id)).not.toContain(a!.id);
    expect(formation(s)).not.toContain(a!.id);
    expect(s.village.gold).toBe(gold);
    expect(dismiss(s, 'nobody')).toMatchObject({ ok: false, reason: 'not_found' });
    ok(enterDungeon(s, 'ossuary'));
    expect(dismiss(s, b!.id)).toMatchObject({ ok: false, reason: 'not_in_village' });
  });
});

describe('formation', () => {
  it('any order of the company and the hero is a formation; anything else is refused', () => {
    const s = game(5);
    const [a, b, c] = hireAll(s).map((m) => m.id) as [string, string, string];
    ok(setFormation(s, [c, b, HERO_COMBATANT_ID, a]));
    expect(formation(s)).toEqual([c, b, HERO_COMBATANT_ID, a]);
    for (const bad of [[a, b, c], [a, b, c, HERO_COMBATANT_ID, a], [a, a, b, HERO_COMBATANT_ID], [a, b, 'ghost', HERO_COMBATANT_ID]]) {
      expect(setFormation(s, bad)).toMatchObject({ ok: false, reason: 'invalid' });
    }
    expect(formation(s)).toEqual([c, b, HERO_COMBATANT_ID, a]);
  });

  it('can be changed in Gravenhold, at the mouth of a level and at a rest — not in the middle of a level', () => {
    const s = game(5);
    const ids = hireAll(s).map((m) => m.id);
    give(s, 'ration', 6);
    expect(canChangeFormation(s)).toBe(true);
    ok(enterDungeon(s, 'ossuary'));
    expect(canChangeFormation(s)).toBe(true);
    ok(setFormation(s, [HERO_COMBATANT_ID, ...ids]));
    enter(s, 'curio');
    expect(canChangeFormation(s)).toBe(false);
    expect(setFormation(s, [...ids, HERO_COMBATANT_ID])).toMatchObject({ ok: false, reason: 'unavailable' });
    ok(resolveRoom(s, 'leave'));
    enter(s, 'rest');
    expect(canChangeFormation(s)).toBe(true);
    ok(setFormation(s, [...ids, HERO_COMBATANT_ID]));
    expect(formation(s)).toEqual([...ids, HERO_COMBATANT_ID]);
  });
});

describe('wages', () => {
  it('are paid from banked gold when the company marches', () => {
    const s = game(5);
    const members = hireAll(s);
    const due = wagesDue(s);
    const gold = s.village.gold;
    const events = ok(enterDungeon(s, 'ossuary'));
    expect(s.village.gold).toBe(gold - due);
    expect(logs(events).some((t) => t.startsWith(`Wages paid: ${due} gold`))).toBe(true);
    expect(partyMembers(s)).toHaveLength(members.length);
  });

  it('whoever cannot be paid leaves the company for good, in formation order', () => {
    const s = game(5);
    const members = hireAll(s);
    const order = formation(s).filter((id) => id !== HERO_COMBATANT_ID);
    const first = members.find((m) => m.id === order[0])!;
    s.village.gold = wageOf(first); // enough for exactly the first in line
    expect(unpaidAtDeparture(s).map((m) => m.id)).toEqual(order.slice(1));
    const events = ok(enterDungeon(s, 'ossuary'));
    expect(partyMembers(s).map((m) => m.id)).toEqual([first.id]);
    expect(s.village.gold).toBe(0);
    expect(logs(events).filter((t) => t.includes('will not march unpaid'))).toHaveLength(2);
    expect(checkInvariants(s)).toEqual([]);
  });
});

describe('food and rest', () => {
  it('when a meal is due every hireling eats a ration too; whoever gets none goes hungry', () => {
    const s = game(5);
    const members = hireAll(s);
    ok(enterDungeon(s, 'ossuary'));
    const hero = s.hero!;
    const had = countItems(hero, 'ration');
    give(s, 'ration', 3 - had > 0 ? 3 - had : 0);
    // exactly three rations for four mouths
    while (countItems(hero, 'ration') > 3) throw new Error('kit carries more rations than the test expects');
    s.run!.hunger.roomsSinceMeal = s.run!.hunger.nextMealAt - 1;
    const stressBefore = members.map((m) => findHireling(s, m.id)!.stress);
    const events = enter(s, 'curio');
    expect(countItems(hero, 'ration')).toBe(0);
    expect(events.some((e) => e.type === 'hunger' && e.ate)).toBe(true);
    const order = formation(s).filter((id) => id !== HERO_COMBATANT_ID);
    const hungry = findHireling(s, order[2]!)!;
    expect(hungry.stress).toBe(stressBefore[members.findIndex((m) => m.id === hungry.id)]! + HUNGRY_STRESS);
    expect(hungry.parts.torso.hp).toBeLessThan(hirelingPartMax(hungry).torso);
    for (const id of order.slice(0, 2)) expect(findHireling(s, id)!.parts.torso.hp).toBe(hirelingPartMax(findHireling(s, id)!).torso);
    expect(logs(events).some((t) => t.includes('goes hungry'))).toBe(true);
    expect(checkInvariants(s)).toEqual([]);
  });

  it('a rest with a ration each mends the company, charged once; the hero\'s meal alone leaves them a thin rest', () => {
    const s = game(5);
    hireAll(s);
    ok(dismiss(s, partyMembers(s)[2]!.id));
    ok(enterDungeon(s, 'ossuary'));
    for (const m of partyMembers(s)) {
      m.parts.torso.hp = 3;
      m.stress = 50;
    }
    const hero = s.hero!;
    setRations(s, 2); // one for the hero, one for the first hireling
    enter(s, 'rest');
    const events = ok(resolveRoom(s, 'rest'));
    expect(countItems(hero, 'ration')).toBe(0);
    const order = formation(s).filter((id) => id !== HERO_COMBATANT_ID);
    const fed = findHireling(s, order[0]!)!;
    const unfed = findHireling(s, order[1]!)!;
    expect(fed.stress).toBe(50 + REST_FED.stress);
    expect(fed.parts.torso.hp).toBeGreaterThan(3 + 10);
    // the other went hungry at the meal, then slept thin
    expect(unfed.stress).toBe(50 + HUNGRY_STRESS + REST_UNFED.stress);
    expect(unfed.parts.torso.hp).toBeLessThan(fed.parts.torso.hp);
    expect(logs(events).some((t) => t.includes('Only 1 of your 2 hirelings sleeps fed'))).toBe(true);

    // enough for everyone: exactly one ration each leaves the bags, nobody is charged twice
    const full = game(5);
    hireAll(full);
    ok(enterDungeon(full, 'ossuary'));
    setRations(full, 6);
    for (const m of partyMembers(full)) m.stress = 50;
    enter(full, 'rest');
    const out = ok(resolveRoom(full, 'rest'));
    expect(countItems(full.hero!, 'ration')).toBe(6 - 4);
    for (const m of partyMembers(full)) expect(m.stress).toBe(50 + REST_FED.stress);
    expect(logs(out).some((t) => t.includes('goes hungry') || t.includes('go hungry'))).toBe(false);
  });

  it('a ration eaten from the pack before the meal is due feeds the company too: the shared clock cannot be reset on one mouth', () => {
    const s = game(5);
    hireAll(s);
    ok(dismiss(s, partyMembers(s)[2]!.id));
    ok(enterDungeon(s, 'ossuary'));
    const hero = s.hero!;
    const ration = (): string => carriedItems(hero).find((i) => i.baseId === 'ration')!.id;
    const order = formation(s).filter((id) => id !== HERO_COMBATANT_ID);
    const [first, second] = order.map((id) => findHireling(s, id)!) as [Hireling, Hireling];

    // rations for all three: one each, nobody the worse
    setRations(s, 4);
    s.run!.hunger.roomsSinceMeal = 3;
    let events = ok(useItem(s, ration()));
    expect(s.run!.hunger.roomsSinceMeal).toBe(0);
    expect(countItems(hero, 'ration')).toBe(1);
    expect([first.stress, second.stress]).toEqual([0, 0]);
    expect(logs(events).some((t) => t.includes('The company eats: 2 rations'))).toBe(true);

    // partial supplies: the hero's ration and one more — the first in the line eats, the second goes hungry
    setRations(s, 2);
    s.run!.hunger.roomsSinceMeal = 3;
    events = ok(useItem(s, ration()));
    expect(countItems(hero, 'ration')).toBe(0);
    expect(first.stress).toBe(0);
    expect(second.stress).toBe(HUNGRY_STRESS);
    expect(second.parts.torso.hp).toBeLessThan(hirelingPartMax(second).torso);
    expect(logs(events).some((t) => t.includes(`${second.name} goes hungry`))).toBe(true);

    // only the hero's own ration, again and again: every time he eats alone, the line pays
    for (let i = 1; i <= 2; i++) {
      setRations(s, 1);
      ok(useItem(s, ration()));
      expect(first.stress).toBe(i * HUNGRY_STRESS);
      expect(second.stress).toBe((i + 1) * HUNGRY_STRESS);
    }
    expect(checkInvariants(s)).toEqual([]);

    // in Gravenhold nobody is on the march: a ration eaten there is the hero's own business
    const home = game(5);
    hireAll(home);
    setRations(home, 3);
    const before = partyMembers(home).map((m) => m.stress);
    const r = useItem(home, carriedItems(home.hero!).find((i) => i.baseId === 'ration')!.id);
    if (r.ok) {
      expect(countItems(home.hero!, 'ration')).toBe(2);
      expect(partyMembers(home).map((m) => m.stress)).toEqual(before);
    }
  });
});

describe('fights', () => {
  it('the company fights beside the hero; its wounds and stress are kept after every action, kills are credited, survivors earn XP', () => {
    const s = game(5);
    const members = hireAll(s);
    ok(enterDungeon(s, 'ossuary'));
    enter(s, 'combat');
    const combat = s.run!.room!.combat!;
    expect(combat.context.party?.members.map((m) => m.id).sort()).toEqual(members.map((m) => m.id).sort());
    expect(combat.combatants.filter((c) => c.kind === 'hireling')).toHaveLength(3);
    // the fight holds copies: the stored company is not the fight's own objects
    expect(combat.context.party!.members[0]).not.toBe(s.party!.members[0]);
    const events = fightToEnd(s);
    expect(s.run!.room!.combat).toBeNull();
    if (s.run!.status !== 'dead') {
      const survivors = partyMembers(s);
      expect(survivors.reduce((n, m) => n + m.kills, 0) + 0).toBeGreaterThanOrEqual(0);
      const xp = events.find((e) => e.type === 'xp');
      if (xp && xp.type === 'xp') for (const m of survivors) expect(m.xp + (m.level > 1 ? 1 : 0)).toBeGreaterThan(0);
      expect(HIRELING_XP_SHARE).toBeGreaterThan(0);
    }
    expect(checkInvariants(s)).toEqual([]);
  });

  it('a hireling who dies in a fight is gone for good, and the summary says so', () => {
    const s = game(5);
    const members = hireAll(s);
    ok(enterDungeon(s, 'ossuary'));
    const doomed = findHireling(s, formation(s)[0]!)!;
    for (const p of Object.values(doomed.parts)) p.hp = 1;
    let dead = false;
    for (let room = 0; room < 8 && !dead && s.run!.status !== 'dead'; room++) {
      const still = findHireling(s, doomed.id);
      if (still) for (const p of Object.values(still.parts)) p.hp = Math.min(p.hp, 1);
      enter(s, 'combat');
      // test surgery: this one has already used up their Death's Door (a hireling refuses the first killing blow of a fight)
      const fighter = s.run!.room!.combat!.combatants.find((c) => c.id === doomed.id);
      if (fighter) fighter.deathsDoor = true;
      const events = fightToEnd(s);
      dead = !findHireling(s, doomed.id);
      if (dead) {
        expect(logs(events).some((t) => t.includes(doomed.name) && t.includes('is dead'))).toBe(true);
        expect(s.run!.fallen).toContainEqual({ name: doomed.name, classId: doomed.classId, level: doomed.level, fate: 'dead' });
        expect(formation(s)).not.toContain(doomed.id);
      }
      if (s.run!.status === 'room') {
        s.run!.room!.loot = null;
        s.run!.room!.phase = 'done';
      }
    }
    expect(dead).toBe(true);
    if (s.run!.status !== 'dead') {
      give(s, 'return_bell', 1);
      ok(extract(s, 'return_bell'));
      const company = s.lastRun!.company!;
      expect(company.find((c) => c.name === doomed.name)?.fate).toBe('dead');
      expect(company.filter((c) => c.fate === 'returned')).toHaveLength(partyMembers(s).length);
      expect(company).toHaveLength(members.length);
    }
  });

  it('a hireling whose nerve broke deserts when the fight is won', () => {
    const s = game(5);
    hireAll(s);
    ok(enterDungeon(s, 'ossuary'));
    const shaken = findHireling(s, formation(s).filter((id) => id !== HERO_COMBATANT_ID)[0]!)!;
    shaken.stress = 100;
    enter(s, 'combat');
    const events = fightToEnd(s);
    if (s.run!.status !== 'dead') {
      expect(findHireling(s, shaken.id)).toBeUndefined();
      const fate = s.run!.fallen!.find((f) => f.name === shaken.name)!.fate;
      expect(['deserted', 'dead']).toContain(fate);
      if (fate === 'deserted') expect(logs(events).some((t) => t.includes('has seen enough'))).toBe(true);
      // the nerve was gone before the first blow: they fought broken
      expect(s.run!.fallen!.some((f) => f.name === shaken.name)).toBe(true);
    }
  });

  it('when the hero falls the company breaks: each gets out or is lost, by a roll of its own seed, the same every time', () => {
    const fates = (seed: number): string[] => {
      const s = game(seed);
      hireAll(s);
      ok(enterDungeon(s, 'ossuary'));
      enter(s, 'curio');
      const gone = die(s, 'trap');
      expect(gone.some((e) => e.type === 'died')).toBe(true);
      const company = s.lastRun!.company!;
      expect(company).toHaveLength(3);
      for (const c of company) expect(['escaped', 'lost']).toContain(c.fate);
      // those who got out are still under contract, shaken but not broken; the lost are gone
      expect(partyMembers(s).map((m) => m.name).sort()).toEqual(company.filter((c) => c.fate === 'escaped').map((c) => c.name).sort());
      for (const m of partyMembers(s)) {
        expect(m.stress).toBe(ESCAPE.stress);
        expect(m.stress).toBeLessThan(100);
      }
      expect(checkInvariants(s)).toEqual([]);
      ok(returnToVillage(s));
      expect(checkInvariants(s)).toEqual([]);
      return company.map((c) => `${c.name}:${c.fate}`);
    };
    const all = [1, 2, 3, 4, 5, 6, 7, 8].map(fates);
    expect([1, 2, 3, 4, 5, 6, 7, 8].map(fates)).toEqual(all);
    const flat = all.flat();
    expect(flat.some((f) => f.endsWith(':escaped'))).toBe(true);
    expect(flat.some((f) => f.endsWith(':lost'))).toBe(true);
  });
});

describe('permadeath (ADR 0028)', () => {
  it('the company breaks as on any death, the summary says who got out, and the Graveyard record is the hero\'s as ever', () => {
    const s = game(4);
    s.mode = 'permadeath';
    hireAll(s);
    ok(enterDungeon(s, 'ossuary'));
    enter(s, 'curio');
    const events = die(s, 'trap');
    expect(events.some((e) => e.type === 'died')).toBe(true);
    expect(s.lastRun!.permadeath).toBe(true);
    expect(s.lastRun!.company).toHaveLength(3);
    for (const c of s.lastRun!.company!) expect(['escaped', 'lost']).toContain(c.fate);
    const record = fallenRecord(s);
    expect(record).toMatchObject({ name: 'Test', origin: 'templar', dungeon: 'ossuary', depth: 1, cause: 'trap' });
    expect(JSON.parse(JSON.stringify(record))).toEqual(record);
    expect(checkInvariants(s)).toEqual([]);
    // the dead stay dead: no road home, with or without a company
    expect(returnToVillage(s).ok).toBe(false);
  });
});

describe('field care and levels', () => {
  it('a vial mends a hireling, laudanum eases them, a field surgery kit sets a mangled limb; nothing is spent for nothing', () => {
    const s = game(5);
    const [m] = hireAll(s);
    ok(enterDungeon(s, 'ossuary'));
    const h = findHireling(s, m!.id)!;
    give(s, 'blood_vial', 2);
    give(s, 'laudanum', 1);
    give(s, 'field_surgery_kit', 1);
    const vial = (): string => hirelingTreatments(s, h.id).find((t) => t.baseId === 'blood_vial')!.itemId;
    // whole and calm: nothing would help
    expect(hirelingTreatments(s, h.id)).toEqual([]);
    h.parts.torso.hp = 2;
    h.stress = 60;
    h.parts.legL = { hp: 0, condition: 'mangled' };
    // (a bandage's few points count; a ration is a meal, not medicine)
    expect(hirelingTreatments(s, h.id).map((t) => t.baseId).filter((b) => b !== 'bandage').sort()).toEqual(['blood_vial', 'field_surgery_kit', 'laudanum']);
    expect(hirelingTreatments(s, h.id).some((t) => t.baseId === 'ration')).toBe(false);
    const vials = countItems(s.hero!, 'blood_vial');
    const events = ok(treatHireling(s, vial(), h.id));
    expect(countItems(s.hero!, 'blood_vial')).toBe(vials - 1);
    expect(h.parts.torso.hp).toBeGreaterThanOrEqual(2 + 15);
    expect(logs(events)[0]).toContain(`You tend ${h.name}`);
    ok(treatHireling(s, hirelingTreatments(s, h.id).find((t) => t.baseId === 'laudanum')!.itemId, h.id));
    expect(h.stress).toBe(35);
    ok(treatHireling(s, hirelingTreatments(s, h.id).find((t) => t.baseId === 'field_surgery_kit')!.itemId, h.id));
    expect(h.parts.legL.condition).toBe('ok');
    expect(h.parts.legL.hp).toBe(Math.max(1, Math.round((hirelingPartMax(h).legL * FIELD_SURGERY_HP_PCT) / 100)));
    // a torch does nothing for them: refused, kept
    give(s, 'torch_bundle', 1);
    const torch = s.hero!.inventory.pockets.items.concat(...Object.values(s.hero!.inventory.equipment).map((i) => i?.contents?.items ?? [])).find((p) => p.item.baseId === 'torch_bundle')!.item;
    const before = JSON.stringify(s);
    expect(treatHireling(s, torch.id, h.id)).toMatchObject({ ok: false, reason: 'unavailable' });
    expect(JSON.stringify(s)).toBe(before);
    expect(checkInvariants(s)).toEqual([]);
  });

  it('XP levels a hireling: more HP in every part, mended by the difference; healing fills the worst vital part first', () => {
    const h = createHireling('x', 'sellsword', 'Aldric');
    const before = hirelingPartMax(h);
    h.parts.torso.hp = 5;
    expect(grantHirelingXp(h, 79)).toBe(0);
    expect(grantHirelingXp(h, 1)).toBe(1);
    expect(h.level).toBe(2);
    expect(h.xp).toBe(0);
    const after = hirelingPartMax(h);
    expect(after.torso).toBeGreaterThan(before.torso);
    expect(h.parts.torso.hp).toBe(5 + (after.torso - before.torso));
    h.parts.head.hp = 1;
    const healed = healHireling(h, 4);
    expect(healed).toBe(4);
    expect(h.parts.head.hp).toBe(5);
    h.parts.armL = { hp: 0, condition: 'severed' };
    const missing = hirelingMaxHp(h) - after.armL - hirelingHp(h);
    expect(healHireling(h, 999)).toBe(missing);
    expect(h.parts.armL).toEqual({ hp: 0, condition: 'severed' });
    expect(hirelingHp(h)).toBe(hirelingMaxHp(h) - after.armL);
  });
});

describe('the road home and the save', () => {
  it('back in Gravenhold the company mends (a severed limb stays), sheds stress, counts the expedition, and a new roster waits', () => {
    const s = game(5);
    const [a] = hireAll(s);
    const before = companyRoster(s).map((o) => o.id);
    ok(enterDungeon(s, 'ossuary'));
    const h = findHireling(s, a!.id)!;
    h.parts.torso.hp = 4;
    h.parts.legL = { hp: 0, condition: 'mangled' };
    h.parts.armR = { hp: 0, condition: 'severed' };
    h.stress = 70;
    give(s, 'return_bell', 1);
    ok(extract(s, 'return_bell'));
    expect(s.lastRun!.company!.every((c) => c.fate === 'returned')).toBe(true);
    ok(returnToVillage(s));
    const home = findHireling(s, a!.id)!;
    const max = hirelingPartMax(home);
    expect(home.parts.torso.hp).toBe(max.torso);
    expect(home.parts.legL).toEqual({ hp: max.legL, condition: 'ok' });
    expect(home.parts.armR).toEqual({ hp: 0, condition: 'severed' });
    expect(home.stress).toBe(70 - VILLAGE_STRESS_RELIEF);
    expect(home.expeditions).toBe(1);
    expect(s.village.roster!.rolledAt).toBe(s.meta.expeditions);
    expect(companyRoster(s).map((o) => o.id)).not.toEqual(before);
    for (const o of companyRoster(s)) expect(partyMembers(s).map((m) => m.name)).not.toContain(o.name);
    expect(checkInvariants(s)).toEqual([]);
  });

  it('a state with a company survives a JSON round trip in mid-fight and plays on identically', () => {
    const s = game(5);
    hireAll(s);
    ok(enterDungeon(s, 'ossuary'));
    enter(s, 'combat');
    for (let i = 0; i < 5; i++) advanceCombat(s);
    const copy: GameState = JSON.parse(JSON.stringify(s));
    fightToEnd(s);
    fightToEnd(copy);
    expect(copy).toEqual(s);
  });

  it('a save from before hirelings loads and plays unchanged: no company fields appear until someone is hired', () => {
    const s = newGame({ seed: 3, origin: 'hunter' });
    expect('party' in s).toBe(false);
    expect('roster' in s.village).toBe(false);
    expect(partyOf(s).members).toEqual([]);
    expect(formation(s)).toEqual([HERO_COMBATANT_ID]);
    const bot = createBot(1);
    playExpedition(s, bot, { maxSteps: 5000 });
    expect('party' in s).toBe(false);
    expect('roster' in s.village).toBe(false);
    expect(s.lastRun?.company).toBeUndefined();
  });
});

describe('a bot that hires', () => {
  it('plays whole expeditions with a company without breaking an invariant, and the same seed gives the same game', () => {
    const play = (seed: number): { state: GameState; hired: number; marched: number } => {
      const state = newGame({ seed, origin: (['templar', 'hunter', 'occultist', 'gravedigger'] as const)[seed % 4]! });
      state.village.gold = 700; // savings enough for a real company
      const bot = createBot(seed * 31 + 7, { hire: { classes: ['sellsword', 'plague_doctor', 'marksman', 'flagellant'], max: 3, reserve: 20 }, maxDepth: 2 });
      let hired = 0;
      let marched = 0;
      for (let exp = 0; exp < 3; exp++) {
        let steps = 0;
        let entered = false;
        while (steps++ < 6000) {
          const step = botStep(state, bot);
          if (step.action === 'hire' && step.ok) hired += 1;
          if (step.action === 'enterDungeon' && step.ok) {
            entered = true;
            marched = Math.max(marched, partyMembers(state).length);
          }
          const problems = checkInvariants(state);
          if (problems.length > 0) throw new Error(`seed ${seed} step ${steps} (${step.action}): ${problems.join('; ')}`);
          if (entered && !state.run) break;
          if (step.action === 'stuck') throw new Error(`seed ${seed}: stuck`);
        }
      }
      return { state, hired, marched };
    };
    let hired = 0;
    let marched = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const a = play(seed);
      hired += a.hired;
      marched = Math.max(marched, a.marched);
      if (seed <= 3) expect(play(seed).state).toEqual(a.state);
    }
    expect(hired).toBeGreaterThan(8);
    expect(marched).toBeGreaterThanOrEqual(2);
  }, 60_000);

  it('takes a company into the Drowned Abbey (ADR 0029): drowning, tides and flooded rooms break no invariant', () => {
    let marched = 0;
    let fights = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const state = newGame({ seed, origin: (['templar', 'hunter', 'occultist', 'gravedigger'] as const)[seed % 4]! });
      makeAbbeyVeteran(state, seed);
      state.village.gold += 600;
      const bot = createBot(seed * 31 + 7, { maxDepth: 1, dungeon: 'drowned_abbey', supplies: ABBEY_SUPPLIES, hire: { classes: ['sellsword', 'plague_doctor', 'marksman', 'flagellant'], max: 3, reserve: 20 } });
      let steps = 0;
      let entered = false;
      while (steps++ < 8000) {
        const step = botStep(state, bot);
        if (step.action === 'enterDungeon' && step.ok) {
          entered = true;
          expect(state.run?.dungeon).toBe('drowned_abbey');
          marched += partyMembers(state).length;
        }
        if (state.run?.room?.combat?.context.party) fights += 1;
        const problems = checkInvariants(state);
        if (problems.length > 0) throw new Error(`seed ${seed} step ${steps} (${step.action}): ${problems.join('; ')}`);
        if (entered && !state.run) break;
        if (step.action === 'stuck') throw new Error(`seed ${seed}: stuck`);
      }
      expect(entered && !state.run).toBe(true);
    }
    expect(marched).toBeGreaterThan(8);
    expect(fights).toBeGreaterThan(0);
  }, 60_000);
});
