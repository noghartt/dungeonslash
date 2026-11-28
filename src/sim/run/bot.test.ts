import { describe, expect, it } from 'vitest';
import { chooseRoom, createBot } from './bot';
import { enterDungeon, newGame } from './index';

describe('bot', () => {
  it('plans only with what the player sees: hidden rooms do not change its choice', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const a = newGame({ seed });
      expect(enterDungeon(a, 'ossuary').ok).toBe(true);
      const b = structuredClone(a);
      for (const n of a.run!.map.nodes) if (!n.revealed) n.type = 'rest';
      for (const n of b.run!.map.nodes) if (!n.revealed) n.type = 'elite';
      expect(chooseRoom(a, createBot(seed))).toBe(chooseRoom(b, createBot(seed)));
    }
  });
});

describe('expedition proxies', () => {
  it('the veteran starts rested: level 4, full HP and essence, consistent slots', async () => {
    const { makeVeteran } = await import('./expeditions');
    const { checkInvariants } = await import('./invariants');
    const { statsOf } = await import('./hero');
    const { totalHp } = await import('../body');
    for (const origin of ['templar', 'hunter', 'occultist', 'gravedigger'] as const) {
      const state = newGame({ seed: 3, origin });
      makeVeteran(state, 3);
      const stats = statsOf(state);
      expect(state.hero!.level).toBe(4);
      expect(totalHp(state.hero!.body)).toBe(stats.stats.maxHp);
      expect(state.hero!.essence).toBe(stats.stats.maxEssence);
      expect(checkInvariants(state)).toEqual([]);
    }
  });
});
