import { describe, expect, it } from 'vitest';
import { createMemoryStorage, createSaveManager } from './save';

interface V3 {
  hero: { name: string; level: number };
  gold: number;
}

const migrations = {
  // v1 { name } → v2 { hero: { name } }
  1: (d: unknown) => ({ hero: { name: (d as { name: string }).name } }),
  // v2 → v3 adds level and gold
  2: (d: unknown) => ({ hero: { ...(d as { hero: { name: string } }).hero, level: 1 }, gold: 250 }),
};

const manager = (storage = createMemoryStorage()) =>
  createSaveManager<V3>({
    key: 'ds.test',
    version: 3,
    migrations,
    storage,
    now: () => 1000,
    validate: (d) => (typeof (d as V3).hero?.name === 'string' ? [] : ['hero.name missing']),
  });

describe('save', () => {
  it('round-trips data', () => {
    const m = manager();
    expect(m.exists()).toBe(false);
    expect(m.load()).toMatchObject({ ok: false, reason: 'empty' });
    expect(m.save({ hero: { name: 'Ysolde', level: 4 }, gold: 12 })).toBe(true);
    expect(m.exists()).toBe(true);
    expect(m.load()).toEqual({ ok: true, data: { hero: { name: 'Ysolde', level: 4 }, gold: 12 }, version: 3, savedAt: 1000 });
    m.clear();
    expect(m.exists()).toBe(false);
  });

  it('migrates old versions step by step', () => {
    const storage = createMemoryStorage({ 'ds.test': JSON.stringify({ app: 'dungeonslash', version: 1, savedAt: 5, data: { name: 'Old' } }) });
    const loaded = manager(storage).load();
    expect(loaded).toEqual({ ok: true, data: { hero: { name: 'Old', level: 1 }, gold: 250 }, version: 3, migratedFrom: 1, savedAt: 5 });
  });

  it('refuses newer and foreign saves without destroying them', () => {
    const newer = JSON.stringify({ app: 'dungeonslash', version: 9, savedAt: 0, data: {} });
    const storage = createMemoryStorage({ 'ds.test': newer });
    expect(manager(storage).load()).toMatchObject({ ok: false, reason: 'newer' });
    expect(storage.getItem('ds.test')).toBe(newer);
    storage.setItem('ds.test', JSON.stringify({ app: 'other', version: 3, savedAt: 0, data: {} }));
    expect(manager(storage).load()).toMatchObject({ ok: false, reason: 'foreign' });
  });

  it('moves unreadable saves aside', () => {
    for (const [bad, reason] of [
      ['{not json', 'corrupt'],
      ['42', 'corrupt'],
      [JSON.stringify({ app: 'dungeonslash', version: 3, savedAt: 0, data: { hero: {} } }), 'invalid'],
      [JSON.stringify({ app: 'dungeonslash', version: 0, savedAt: 0, data: {} }), 'migration'],
    ] as const) {
      const storage = createMemoryStorage({ 'ds.test': bad });
      expect(manager(storage).load()).toMatchObject({ ok: false, reason });
      expect(storage.getItem('ds.test')).toBeNull();
      expect(storage.getItem('ds.test.corrupt')).toBe(bad);
    }
  });

  it('reports a failing migration', () => {
    const m = createSaveManager<V3>({
      key: 'k',
      version: 2,
      storage: createMemoryStorage({ k: JSON.stringify({ app: 'dungeonslash', version: 1, savedAt: 0, data: null }) }),
      migrations: {
        1: () => {
          throw new Error('bad shape');
        },
      },
    });
    expect(m.load()).toMatchObject({ ok: false, reason: 'migration', message: expect.stringContaining('bad shape') });
  });

  it('survives a storage that throws', () => {
    const m = createSaveManager<V3>({
      key: 'k',
      version: 1,
      storage: {
        getItem: () => {
          throw new Error('denied');
        },
        setItem: () => {
          throw new Error('quota');
        },
        removeItem: () => {
          throw new Error('denied');
        },
      },
    });
    expect(m.save({ hero: { name: 'a', level: 1 }, gold: 0 })).toBe(false);
    expect(m.load()).toMatchObject({ ok: false, reason: 'storage' });
    expect(m.exists()).toBe(false);
    expect(() => m.clear()).not.toThrow();
  });

  it('serialize / parse work without storage', () => {
    const m = manager();
    const text = m.serialize({ hero: { name: 'X', level: 2 }, gold: 1 });
    expect(m.parse(text)).toMatchObject({ ok: true, data: { gold: 1 } });
    expect(m.exists()).toBe(false);
  });
});
