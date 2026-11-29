import { describe, expect, it } from 'vitest';
import { createMemoryStorage } from '../core/save';
import { seedRng } from '../core/rng';
import { blankHero, emptyGameState, emptyRunCounters, freshHunger } from '../sim/defaults';
import type { FallenHero, GameState } from '../sim/types';
import { GRAVEYARD_KEY, GRAVEYARD_MAX, buryIfFallen, createGraveyard, graveyard, isFallenHero, localDate } from './graveyard';
import { GAME_SAVE_KEY, createGameSave, validateGameState } from './store';

function hunt(mode: GameState['mode'], status: 'map' | 'dead'): GameState {
  const state = emptyGameState(7);
  if (mode) state.mode = mode;
  state.hero = blankHero({ name: 'Maud', origin: 'occultist' });
  state.run = {
    id: 'r9', seed: 1, rng: seedRng(1), dungeon: 'ossuary', depth: 2, status,
    map: { dungeon: 'ossuary', depth: 2, seed: 1, rows: 1, nodes: [], bossId: 'b' },
    position: null, previous: null, room: null, light: 50, hunger: freshHunger(), counters: emptyRunCounters(), attempts: {},
  } as unknown as GameState['run'];
  if (status === 'dead') state.run!.ended = { outcome: 'dead', cause: 'bleed' };
  return state;
}

const entry = (id: string): FallenHero => ({ id, name: id, origin: 'templar', level: 1, dungeon: 'ossuary', depth: 1, expeditions: 1, kills: 0 });

describe('graveyard (permadeath, ADR 0028)', () => {
  it('records once per death, newest first, capped, and survives junk in storage', () => {
    const storage = createMemoryStorage();
    const graves = createGraveyard(storage);
    expect(graves.load()).toEqual([]);
    graves.record(entry('a'));
    graves.record(entry('b'));
    graves.record(entry('a'));
    expect(graves.load().map((e) => e.id)).toEqual(['a', 'b']);
    for (let i = 0; i < GRAVEYARD_MAX + 5; i++) graves.record(entry(`x${i}`));
    expect(graves.load()).toHaveLength(GRAVEYARD_MAX);
    storage.setItem(GRAVEYARD_KEY, JSON.stringify({ version: 1, fallen: [entry('ok'), { id: 3 }, { ...entry('bad'), origin: 'pirate' }] }));
    expect(graves.load().map((e) => e.id)).toEqual(['ok']);
    storage.setItem(GRAVEYARD_KEY, '{not json');
    expect(graves.load()).toEqual([]);
    expect(isFallenHero(null)).toBe(false);
  });

  it('a fallen permadeath hunt is buried: entry written with a date, the save erased', () => {
    const storage = createMemoryStorage();
    const saves = createGameSave(storage);
    const graves = createGraveyard(storage);
    const alive = hunt('permadeath', 'map');
    expect(validateGameState(alive)).toEqual([]);
    saves.save(alive);
    const deps = { graves, clearSave: () => saves.clear(), today: () => '2026-11-29' };
    expect(buryIfFallen(alive, deps)).toBe(false);
    expect(storage.getItem(GAME_SAVE_KEY)).not.toBeNull();

    const dead = hunt('permadeath', 'dead');
    expect(buryIfFallen(dead, deps)).toBe(true);
    expect(storage.getItem(GAME_SAVE_KEY)).toBeNull();
    expect(saves.load()).toMatchObject({ ok: false, reason: 'empty' });
    expect(graves.load()).toEqual([expect.objectContaining({ id: '7:r9', name: 'Maud', origin: 'occultist', depth: 2, cause: 'bleed', date: '2026-11-29' })]);
    expect(graveyard.value.map((e) => e.id)).toEqual(['7:r9']);
    // again (every later commit, the autosave, a page-hide save): still one entry, the first date kept
    expect(buryIfFallen(dead, { ...deps, today: () => '2026-12-01' })).toBe(true);
    expect(graves.load()).toHaveLength(1);
    expect(graves.load()[0]!.date).toBe('2026-11-29');
  });

  it('a standard death is never buried', () => {
    const storage = createMemoryStorage();
    const saves = createGameSave(storage);
    const dead = hunt(undefined, 'dead');
    saves.save(dead);
    expect(buryIfFallen(dead, { graves: createGraveyard(storage), clearSave: () => saves.clear(), today: () => 'x' })).toBe(false);
    expect(storage.getItem(GAME_SAVE_KEY)).not.toBeNull();
    expect(storage.getItem(GRAVEYARD_KEY)).toBeNull();
  });

  it('validates the optional mode field', () => {
    expect(validateGameState({ ...hunt('permadeath', 'map') })).toEqual([]);
    expect(validateGameState({ ...hunt(undefined, 'map'), mode: 'hardcore' })).toContain('mode "hardcore" is not a game mode');
  });

  it('formats the local date', () => {
    expect(localDate(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});
