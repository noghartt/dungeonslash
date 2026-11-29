/**
 * Saves and the company (post-MVP hirelings, ADR 0030): the save version did not move, so a version-1 save from
 * before hirelings must load as it is, one with a company must load too, and a damaged company must be refused.
 */
import { describe, expect, it } from 'vitest';
import { advanceCombat, enterDungeon, moveTo, newGame } from '../sim/run';
import { availableMoves } from '../sim/dungeon/level';
import { companyRoster, hire } from '../sim/party';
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
      ['null among the members', withParty([null])],
      ['a roster without its roll', { ...base, village: { ...base.village, roster: { offers: [] } } }],
      ['a roster offering a broken hireling', { ...base, village: { ...base.village, roster: { rolledAt: 0, offers: [good({ parts: {} })] } } }],
      ['a roster offering someone already hired', { ...base, party: { members: [good()], order: ['hero', 'hl_0_0'] }, village: { ...base.village, roster: { rolledAt: 0, offers: [good()] } } }],
    ];
    for (const [label, state] of bad) expect(validateGameState(state).length, label).toBeGreaterThan(0);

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
