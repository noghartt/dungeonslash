/**
 * Saves and the company (post-MVP hirelings, ADR 0030): the save version did not move, so a version-1 save from
 * before hirelings must load as it is, one with a company must load too, and a damaged company must be refused.
 */
import { describe, expect, it } from 'vitest';
import { advanceCombat, botStep, createBot, enterDungeon, moveTo, newGame } from '../sim/run';
import { availableMoves } from '../sim/dungeon/level';
import { companyRoster, hire, partyMembers } from '../sim/party';
import { GAME_STATE_VERSION } from '../sim/types';
import { GAME_MIGRATIONS, validateGameState } from './store';

describe('saves with and without a company', () => {
  it('the save version is still 1 and no migration was added', () => {
    expect(GAME_STATE_VERSION).toBe(1);
    expect(Object.keys(GAME_MIGRATIONS)).toEqual([]);
  });

  it('a save from before hirelings (no party, no roster) is valid as it is', () => {
    const s = JSON.parse(JSON.stringify(newGame({ seed: 3, origin: 'hunter' })));
    expect('party' in s).toBe(false);
    expect('roster' in s.village).toBe(false);
    expect(validateGameState(s)).toEqual([]);
  });

  it('a save with a company, in the village and in the middle of a fight, is valid after a JSON round trip', () => {
    const s = newGame({ seed: 5, origin: 'templar' });
    s.village.gold = 2000;
    for (const o of [...companyRoster(s)]) expect(hire(s, o.id).ok).toBe(true);
    expect(validateGameState(JSON.parse(JSON.stringify(s)))).toEqual([]);
    expect(enterDungeon(s, 'ossuary').ok).toBe(true);
    expect(moveTo(s, availableMoves(s.run!.map, s.run!.position)[0]!).ok).toBe(true);
    for (let i = 0; i < 4; i++) advanceCombat(s);
    expect(validateGameState(JSON.parse(JSON.stringify(s)))).toEqual([]);
  });

  it('every state a hiring game passes through is a valid save, the middle of a fight with a fallen hireling included', () => {
    let fallenMidFight = 0;
    let wounded = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const s = newGame({ seed, origin: (['templar', 'hunter', 'occultist', 'gravedigger'] as const)[seed % 4]! });
      s.village.gold = 700;
      const bot = createBot(seed * 31 + 7, { hire: { classes: ['sellsword', 'plague_doctor', 'marksman', 'flagellant'], max: 3, reserve: 20, matched: true }, maxDepth: 2 });
      for (let exp = 0; exp < 3; exp++) {
        let entered = false;
        for (let steps = 0; steps < 6000; steps++) {
          const step = botStep(s, bot);
          if (step.action === 'enterDungeon' && step.ok) entered = true;
          const members = partyMembers(s);
          const inFight = s.run?.room?.phase === 'combat';
          const dead = inFight && members.some((m) => m.parts.torso.hp === 0 || m.parts.head.hp === 0);
          if (dead) fallenMidFight += 1;
          if (members.some((m) => Object.values(m.parts).some((p) => p.condition !== 'ok'))) wounded += 1;
          // (a JSON round trip where it matters most and every few steps; the live state otherwise)
          const saved = dead || steps % 9 === 0 ? JSON.parse(JSON.stringify(s)) : s;
          const problems = validateGameState(saved);
          if (problems.length > 0) throw new Error(`seed ${seed} expedition ${exp} step ${steps} (${step.action}): ${problems.join('; ')}`);
          if (entered && !s.run) break;
          if (step.action === 'stuck') break;
        }
      }
    }
    expect(fallenMidFight).toBeGreaterThan(0);
    expect(wounded).toBeGreaterThan(0);
  }, 60_000);

  it('hostile saves: a damaged company, roster or fate list is refused field by field, never crashed on', () => {
    const base = JSON.parse(JSON.stringify(newGame({ seed: 3 })));
    const good = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
      id: 'hl_0_0',
      classId: 'sellsword',
      name: 'Aldric',
      level: 1,
      xp: 0,
      stress: 0,
      expeditions: 0,
      kills: 0,
      parts: Object.fromEntries(['head', 'torso', 'armL', 'armR', 'legL', 'legR'].map((p) => [p, { hp: 5, condition: 'ok' }])),
      ...over,
    });
    const withParty = (members: unknown, order: unknown = ['hero']): unknown => ({ ...base, party: { members, order } });
    // the sound one loads
    expect(validateGameState(withParty([good()], ['hl_0_0', 'hero']))).toEqual([]);
    const bad: [string, unknown][] = [
      ['members not a list', withParty('nobody', [])],
      ['an unknown class', withParty([good({ classId: 'dragon' })])],
      ['no xp (NaN after the first victory)', withParty([good({ xp: undefined })])],
      ['xp not a number', withParty([good({ xp: 'lots' })])],
      ['a negative level', withParty([good({ level: -3 })])],
      ['a level beyond the cap', withParty([good({ level: 99 })])],
      ['a fractional level', withParty([good({ level: 1.5 })])],
      ['stress beyond the bar', withParty([good({ stress: 500 })])],
      ['kills missing', withParty([good({ kills: null })])],
      ['parts empty', withParty([good({ parts: {} })])],
      ['a part without hp', withParty([good({ parts: { ...(good()['parts'] as object), torso: { condition: 'ok' } } })])],
      ['a part with a made-up condition', withParty([good({ parts: { ...(good()['parts'] as object), armL: { hp: 0, condition: 'eaten' } } })])],
      ['a part with negative hp', withParty([good({ parts: { ...(good()['parts'] as object), head: { hp: -4, condition: 'ok' } } })])],
      ["a hireling with the hero's id", withParty([good({ id: 'hero' })], ['hero'])],
      ['an empty id', withParty([good({ id: '' })])],
      ['two hirelings with one id', withParty([good(), good({ name: 'Edda' })], ['hl_0_0', 'hero'])],
      ['four hirelings', withParty([good({ id: 'a' }), good({ id: 'b' }), good({ id: 'c' }), good({ id: 'd' })], ['hero', 'a', 'b', 'c', 'd'])],
      ['a formation naming a stranger', withParty([good()], ['hero', 'ghost'])],
      ['a formation naming someone twice', withParty([good()], ['hl_0_0', 'hl_0_0', 'hero'])],
      ['a formation of non-strings', withParty([good()], ['hero', 7])],
      ['an empty formation', withParty([good()], [])],
      ['a formation without the hero', withParty([good()], ['hl_0_0'])],
      ['a formation that leaves a member out', withParty([good(), good({ id: 'b' })], ['hero', 'hl_0_0'])],
      ['an empty company with an empty formation', withParty([], [])],
      ['a severed torso holding 50000 HP', withParty([good({ parts: { ...(good()['parts'] as object), torso: { hp: 50000, condition: 'severed' } } })], ['hl_0_0', 'hero'])],
      ['a part above its max', withParty([good({ parts: { ...(good()['parts'] as object), armL: { hp: 8, condition: 'ok' } } })], ['hl_0_0', 'hero'])],
      ['a mangled arm that still holds HP', withParty([good({ parts: { ...(good()['parts'] as object), armL: { hp: 3, condition: 'mangled' } } })], ['hl_0_0', 'hero'])],
      ['a severed head on a hireling in the village', withParty([good({ parts: { ...(good()['parts'] as object), head: { hp: 0, condition: 'severed' } } })], ['hl_0_0', 'hero'])],
      ['a torso at 0 on a hireling in the village', withParty([good({ parts: { ...(good()['parts'] as object), torso: { hp: 0, condition: 'ok' } } })], ['hl_0_0', 'hero'])],
      ['a roster offering a corpse', { ...base, village: { ...base.village, roster: { rolledAt: 0, offers: [good({ parts: { ...(good()['parts'] as object), torso: { hp: 0, condition: 'ok' } } })] } } }],
      ['null among the members', withParty([null])],
      ['a roster without its roll', { ...base, village: { ...base.village, roster: { offers: [] } } }],
      ['a roster offering a broken hireling', { ...base, village: { ...base.village, roster: { rolledAt: 0, offers: [good({ parts: {} })] } } }],
      ['a roster offering someone already hired', { ...base, party: { members: [good()], order: ['hero', 'hl_0_0'] }, village: { ...base.village, roster: { rolledAt: 0, offers: [good()] } } }],
    ];
    for (const [label, state] of bad) expect(validateGameState(state).length, label).toBeGreaterThan(0);
    // sound edges: an empty company is the hero alone; a severed limb at 0 and a part at exactly its max are a life lived
    expect(validateGameState(withParty([], ['hero']))).toEqual([]);
    expect(validateGameState(withParty([good({ parts: { ...(good()['parts'] as object), armL: { hp: 0, condition: 'severed' }, torso: { hp: 26, condition: 'ok' } } })], ['hero', 'hl_0_0']))).toEqual([]);

    // a dead member is valid only as the fight being fought mirrors them
    const live = newGame({ seed: 5, origin: 'templar' });
    live.village.gold = 2000;
    for (const o of [...companyRoster(live)]) expect(hire(live, o.id).ok).toBe(true);
    expect(enterDungeon(live, 'ossuary').ok).toBe(true);
    const corpse = (state: typeof live, id: string): void => {
      const m = state.party!.members.find((x) => x.id === id)!;
      m.parts.torso = { hp: 0, condition: 'ok' };
    };
    const victim = live.party!.members[0]!.id;
    // … not between rooms (no fight at all)
    const onTheRoad = JSON.parse(JSON.stringify(live)) as typeof live;
    corpse(onTheRoad, victim);
    expect(validateGameState(onTheRoad).length, 'a corpse between rooms').toBeGreaterThan(0);
    expect(moveTo(live, availableMoves(live.run!.map, live.run!.position)[0]!).ok).toBe(true);
    expect(live.run!.room!.phase).toBe('combat');
    // … not in a fight in which that fighter still stands
    const standing = JSON.parse(JSON.stringify(live)) as typeof live;
    corpse(standing, victim);
    expect(validateGameState(standing).length, 'a corpse whose fighter stands').toBeGreaterThan(0);
    // … only when the fight holds them dead too
    const mirrored = JSON.parse(JSON.stringify(live)) as typeof live;
    corpse(mirrored, victim);
    const fighter = mirrored.run!.room!.combat!.combatants.find((c) => c.id === victim)!;
    fighter.alive = false;
    expect(validateGameState(mirrored)).toEqual([]);
    // … and never for someone the fight does not hold as a hireling
    fighter.kind = 'enemy';
    expect(validateGameState(mirrored).length, 'a corpse whose fighter is not a hireling').toBeGreaterThan(0);

    // fate lists: the end screens print every field of every record
    const dead = JSON.parse(JSON.stringify(newGame({ seed: 3 })));
    expect(enterDungeon(dead, 'ossuary').ok).toBe(true);
    const lastRun = { outcome: 'dead', dungeon: 'ossuary', depth: 1, gold: 0, itemsValue: 0, levelsGained: 0, counters: {}, traumasGained: [], wounds: [], items: [] };
    const fate = { name: 'Aldric', classId: 'sellsword', level: 1, fate: 'lost' };
    expect(validateGameState({ ...dead, lastRun: { ...lastRun, company: [fate] } })).toEqual([]);
    expect(validateGameState({ ...dead, run: { ...dead.run, fallen: [fate] } })).toEqual([]);
    for (const company of [[null], 'everyone', [{ ...fate, fate: 'promoted' }], [{ ...fate, classId: 'dragon' }], [{ ...fate, name: 7 }], [{ ...fate, level: 'high' }]]) {
      expect(validateGameState({ ...dead, lastRun: { ...lastRun, company } }).length, `lastRun.company ${JSON.stringify(company)}`).toBeGreaterThan(0);
      expect(validateGameState({ ...dead, run: { ...dead.run, fallen: company } }).length, `run.fallen ${JSON.stringify(company)}`).toBeGreaterThan(0);
    }
  });
});
