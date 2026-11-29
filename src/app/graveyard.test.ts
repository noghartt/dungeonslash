import { describe, expect, it } from 'vitest';
import { createMemoryStorage } from '../core/save';
import type { KeyValueStorage } from '../core/save';
import { seedRng } from '../core/rng';
import { blankHero, emptyGameState, emptyRunCounters, freshHunger } from '../sim/defaults';
import type { FallenHero, GameState } from '../sim/types';
import { GRAVEYARD_KEY, GRAVEYARD_MAX, createGraveyard, readSaveSlot, slotTombstone, createPermadeathGuard, graveyard, isFallenHero, localDate, newHuntId } from './graveyard';
import { GAME_SAVE_KEY, createGameSave, validateGameState } from './store';

function hunt(mode: GameState['mode'], status: 'map' | 'dead', huntId?: string, seed = 7, name = 'Maud'): GameState {
  const state = emptyGameState(seed);
  if (mode) state.mode = mode;
  if (huntId) state.huntId = huntId;
  state.hero = blankHero({ name, origin: 'occultist' });
  state.run = {
    id: 'r9', seed: 1, rng: seedRng(1), dungeon: 'ossuary', depth: 2, status,
    map: { dungeon: 'ossuary', depth: 2, seed: 1, rows: 1, nodes: [], bossId: 'b' },
    position: null, room: null, light: 50, hunger: freshHunger(), buffs: [], counters: emptyRunCounters(), seenEvents: [],
  };
  if (status === 'dead') state.run.ended = { outcome: 'dead', cause: 'bleed' };
  return state;
}

const die = (s: GameState): GameState => {
  const d = structuredClone(s);
  d.run!.status = 'dead';
  d.run!.ended = { outcome: 'dead', cause: 'bleed' };
  return d;
};

const entry = (id: string): FallenHero => ({ id, name: id, origin: 'templar', level: 1, dungeon: 'ossuary', depth: 1, expeditions: 1, kills: 0 });

/** One open tab: its own save manager, graveyard and guard over the SHARED storage, and the app's save rule. */
function tab(storage: KeyValueStorage, today = '2026-11-29') {
  const saves = createGameSave(storage);
  const graves = createGraveyard(storage);
  const guard = createPermadeathGuard({ graves, storage, today: () => today });
  return {
    saves,
    graves,
    guard,
    /** bootstrap.ts boot: what Continue would resume (a tombstone slot is empty) */
    boot: (): GameState | null => {
      if (readSaveSlot(storage).kind === 'tombstone') return null;
      const l = saves.load();
      return l.ok && guard.maySave(l.data) ? l.data : null;
    },
    /** bootstrap.ts `saveNow` (autosave, page hide, manual) */
    save: (s: GameState): boolean => (guard.bury(s) || !guard.maySave(s) ? false : saves.save(s)),
    /** bootstrap.ts: every commit */
    commit: (s: GameState): boolean => guard.bury(s),
  };
}

describe('graveyard (permadeath, ADR 0028)', () => {
  it('records once per id, newest first, capped, and survives junk in storage', () => {
    const storage = createMemoryStorage();
    const graves = createGraveyard(storage);
    expect(graves.load()).toEqual([]);
    graves.record(entry('a'));
    graves.record(entry('b'));
    graves.record(entry('a'));
    expect(graves.load().map((e) => e.id)).toEqual(['a', 'b']);
    for (let i = 0; i < GRAVEYARD_MAX + 5; i++) graves.record(entry(`x${i}`));
    expect(graves.load()).toHaveLength(GRAVEYARD_MAX);
    expect(graves.isBuried('a')).toBe(true); // the tombstone outlives the capped entry
    storage.setItem(GRAVEYARD_KEY, JSON.stringify({ version: 1, fallen: [entry('ok'), { id: 3 }, { ...entry('bad'), origin: 'pirate' }] }));
    expect(graves.load().map((e) => e.id)).toEqual(['ok']);
    storage.setItem(GRAVEYARD_KEY, '{not json');
    expect(graves.load()).toEqual([]);
    expect(isFallenHero(null)).toBe(false);
  });

  it('drops an unknown cause instead of showing it', () => {
    const storage = createMemoryStorage();
    storage.setItem(GRAVEYARD_KEY, JSON.stringify({ version: 1, fallen: [{ ...entry('a'), cause: 'gremlins' }, { ...entry('b'), cause: 'bleed' }] }));
    const [a, b] = createGraveyard(storage).load();
    expect(a!.cause).toBeUndefined();
    expect(b!.cause).toBe('bleed');
  });

  it('keeps entries whose writes were refused and merges them into the next write', () => {
    const real = createMemoryStorage();
    let refuse = true;
    const storage: KeyValueStorage = {
      getItem: (k) => real.getItem(k),
      removeItem: (k) => real.removeItem(k),
      setItem: (k, v) => {
        if (refuse) throw new Error('QuotaExceededError');
        real.setItem(k, v);
      },
    };
    const graves = createGraveyard(storage);
    graves.record(entry('a'));
    graves.record(entry('b'));
    expect(real.getItem(GRAVEYARD_KEY)).toBeNull();
    expect(graves.load().map((e) => e.id)).toEqual(['b', 'a']);
    expect(graves.isBuried('a') && graves.isBuried('b')).toBe(true);
    refuse = false;
    graves.record(entry('c'));
    expect(createGraveyard(real).load().map((e) => e.id)).toEqual(['c', 'b', 'a']);
    expect(createGraveyard(real).isBuried('a')).toBe(true);
  });

  it('a fallen hunt is buried: tombstone + entry with a date, its save erased, once', () => {
    const storage = createMemoryStorage();
    const t = tab(storage);
    const alive = hunt('permadeath', 'map', 'H1');
    expect(validateGameState(alive)).toEqual([]);
    expect(t.save(alive)).toBe(true);
    expect(t.commit(alive)).toBe(false);
    expect(storage.getItem(GAME_SAVE_KEY)).not.toBeNull();

    const dead = die(alive);
    expect(t.commit(dead)).toBe(true);
    expect(storage.getItem(GAME_SAVE_KEY)).toBe(slotTombstone('H1'));
    expect(t.graves.isBuried('H1')).toBe(true);
    expect(t.graves.load()).toEqual([expect.objectContaining({ id: 'H1', name: 'Maud', origin: 'occultist', depth: 2, cause: 'bleed', date: '2026-11-29' })]);
    expect(graveyard.value.map((e) => e.id)).toEqual(['H1']);
    // again (every later commit, the autosave, a page-hide save, another day): still one entry, the first date
    const later = tab(storage, '2026-12-01');
    expect(later.save(dead)).toBe(false);
    expect(later.commit(dead)).toBe(true);
    expect(t.graves.load()).toHaveLength(1);
    expect(t.graves.load()[0]!.date).toBe('2026-11-29');
    expect(storage.getItem(GAME_SAVE_KEY)).toBe(slotTombstone('H1'));
  });

  it('two hunts with the same seed are two graves', () => {
    const storage = createMemoryStorage();
    const t = tab(storage);
    t.commit(hunt('permadeath', 'dead', 'H1', 21, 'Ysolde'));
    t.commit(hunt('permadeath', 'dead', 'H2', 21, 'Aldric'));
    expect(t.graves.load().map((e) => e.name)).toEqual(['Aldric', 'Ysolde']);
  });

  it('two tabs, same hunt: A dies, B hides — B can never write the living hunt back', () => {
    const storage = createMemoryStorage();
    const a = tab(storage);
    const b = tab(storage);
    const alive = hunt('permadeath', 'map', 'H1');
    a.save(alive);
    b.save(alive);
    a.commit(die(alive)); // A: the fatal blow
    expect(storage.getItem(GAME_SAVE_KEY)).toBe(slotTombstone('H1'));
    expect(b.guard.buriedElsewhere(alive)).toBe(true); // B leaves it on the storage event
    expect(b.save(alive)).toBe(false); // B's page-hide save / autosave
    expect(storage.getItem(GAME_SAVE_KEY)).toBe(slotTombstone('H1'));
    expect(b.boot()).toBeNull();
    // a reload anywhere: nothing to continue (bootstrap loads only what maySave)
    expect(tab(storage).guard.maySave(alive)).toBe(false);
  });

  it('two tabs under quota: the Graveyard write fails, yet B cannot write the living hunt back; the burial is retried', () => {
    const real = createMemoryStorage();
    let graveFull = true;
    const storage: KeyValueStorage = {
      getItem: (k) => real.getItem(k),
      removeItem: (k) => real.removeItem(k),
      setItem: (k, v) => {
        if (k === GRAVEYARD_KEY && graveFull) throw new Error('QuotaExceededError');
        real.setItem(k, v);
      },
    };
    const a = tab(storage);
    const b = tab(storage);
    const alive = hunt('permadeath', 'map', 'H1');
    a.save(alive);
    b.save(alive);
    const dead = die(alive);
    expect(a.commit(dead)).toBe(true);
    expect(real.getItem(GRAVEYARD_KEY)).toBeNull(); // the Graveyard write was refused
    expect(real.getItem(GAME_SAVE_KEY)).toBe(slotTombstone('H1')); // but the slot is the tombstone
    expect(b.guard.buriedElsewhere(alive)).toBe(true);
    expect(b.save(alive)).toBe(false); // B's save would fit, and is refused
    expect(real.getItem(GAME_SAVE_KEY)).toBe(slotTombstone('H1'));
    expect(b.boot()).toBeNull();
    expect(tab(storage).boot()).toBeNull(); // a reload: no Continue
    // room again: the next commit (or save) of A retries the pending burial
    graveFull = false;
    a.commit(dead);
    expect(createGraveyard(real).load().map((e) => e.id)).toEqual(['H1']);
    expect(createGraveyard(real).isBuried('H1')).toBe(true);
  });

  it('two tabs: B starts a new hunt while A sits on the death screen — hiding A keeps B\'s save', () => {
    const storage = createMemoryStorage();
    const a = tab(storage);
    const b = tab(storage);
    const old = hunt('permadeath', 'map', 'H1');
    a.save(old);
    const dead = die(old);
    a.commit(dead);
    const fresh = hunt('permadeath', 'map', 'H2', 7, 'Fresh'); // same seed, new hunt
    expect(b.save(fresh)).toBe(true);
    expect(a.save(dead)).toBe(false); // A hidden on the death screen
    expect(a.commit(dead)).toBe(true);
    const stored = b.saves.load();
    expect(stored.ok && stored.data.huntId).toBe('H2');
    // and a standard save B made is never touched either
    const std = hunt(undefined, 'map', undefined, 7, 'Std');
    b.save(std);
    a.commit(dead);
    expect(b.saves.load()).toMatchObject({ ok: true, data: { hero: { name: 'Std' } } });
  });

  it('a standard death is never buried', () => {
    const storage = createMemoryStorage();
    const t = tab(storage);
    const dead = hunt(undefined, 'dead');
    t.saves.save(dead);
    expect(t.commit(dead)).toBe(false);
    expect(t.guard.maySave(dead)).toBe(true);
    expect(storage.getItem(GAME_SAVE_KEY)).not.toBeNull();
    expect(storage.getItem(GRAVEYARD_KEY)).toBeNull();
  });

  it('validates the optional mode and huntId fields', () => {
    expect(validateGameState({ ...hunt('permadeath', 'map', 'H') })).toEqual([]);
    expect(validateGameState({ ...hunt(undefined, 'map'), mode: 'hardcore' })).toContain('mode "hardcore" is not a game mode');
    expect(validateGameState({ ...hunt('permadeath', 'map'), huntId: 4 })).toContain('huntId malformed');
  });

  it('makes unique hunt ids and formats the local date', () => {
    expect(newHuntId()).not.toBe(newHuntId());
    expect(localDate(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});
