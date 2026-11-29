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

  it('a damaged company or roster is refused, not crashed on', () => {
    const s = JSON.parse(JSON.stringify(newGame({ seed: 3 })));
    for (const party of [{ members: 'nobody', order: [] }, { members: [{ id: 'x', classId: 'dragon', name: 'X', level: 1, stress: 0, parts: {} }], order: [] }, { members: [{ id: 'x', classId: 'sellsword', name: 'X', level: 1, stress: 0, parts: { head: { hp: 1 } } }], order: ['hero'] }]) {
      expect(validateGameState({ ...s, party }), JSON.stringify(party)).toContain('party malformed');
    }
    expect(validateGameState({ ...s, village: { ...s.village, roster: { offers: [] } } })).toContain('village.roster malformed');
  });
});
