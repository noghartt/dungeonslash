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

  it('the abbey proxy (ADR 0029): level 12, rested, the abbey open at the Gate, and its bot walks into the Drowned Abbey', async () => {
    const { makeAbbeyVeteran, ABBEY_SUPPLIES } = await import('./expeditions');
    const { checkInvariants } = await import('./invariants');
    const { statsOf } = await import('./hero');
    const { totalHp } = await import('../body');
    const { botStep } = await import('./bot');
    const { isDungeonUnlocked } = await import('./index');
    const { tunedLevel } = await import('../combat');
    for (const origin of ['templar', 'hunter', 'occultist', 'gravedigger'] as const) {
      const state = newGame({ seed: 3, origin });
      expect(isDungeonUnlocked(state, 'drowned_abbey')).toBe(false);
      makeAbbeyVeteran(state, 3);
      const stats = statsOf(state);
      expect(state.hero!.level).toBe(tunedLevel('drowned_abbey', 1));
      expect(state.hero!.skillPoints).toBe(0);
      expect(totalHp(state.hero!.body)).toBe(stats.stats.maxHp);
      expect(state.hero!.essence).toBe(stats.stats.maxEssence);
      expect(isDungeonUnlocked(state, 'drowned_abbey')).toBe(true);
      expect(checkInvariants(state)).toEqual([]);
      // told where to go, the bot goes there; not told, it keeps to the dungeons of the MVP
      const there = structuredClone(state);
      const bot = createBot(7, { dungeon: 'drowned_abbey', supplies: ABBEY_SUPPLIES });
      for (let i = 0; i < 400 && !there.run; i++) botStep(there, bot);
      expect(there.run?.dungeon).toBe('drowned_abbey');
      const elsewhere = structuredClone(state);
      const plain = createBot(7);
      for (let i = 0; i < 400 && !elsewhere.run; i++) botStep(elsewhere, plain);
      expect(['ossuary', 'crimson_cathedral']).toContain(elsewhere.run?.dungeon);
    }
  });

  it('a bot sent to a dungeon the Gate has not opened goes where it always went', async () => {
    const { botStep } = await import('./bot');
    const state = newGame({ seed: 4, origin: 'hunter' });
    const bot = createBot(9, { dungeon: 'drowned_abbey' });
    for (let i = 0; i < 400 && !state.run; i++) botStep(state, bot);
    expect(state.run?.dungeon).toBe('ossuary');
  });
});
