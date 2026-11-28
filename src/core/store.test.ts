import { effect } from '@preact/signals';
import { describe, expect, it, vi } from 'vitest';
import { createStore } from './store';

interface S {
  gold: number;
  hero: { name: string; hp: number } | null;
  items: { id: string }[];
}
const initial = (): S => ({ gold: 250, hero: { name: 'Ysolde', hp: 10 }, items: [{ id: 'a' }] });

describe('store', () => {
  it('update mutates a draft and commits a new object graph', () => {
    const store = createStore(initial());
    const before = store.get();
    const result = store.update((s) => {
      s.gold -= 50;
      s.items.push({ id: 'b' });
      return 'done';
    });
    expect(result).toBe('done');
    expect(store.get().gold).toBe(200);
    expect(store.get().items).toHaveLength(2);
    expect(before.gold).toBe(250); // the old state is untouched
    expect(before.items).toHaveLength(1);
    expect(store.get()).not.toBe(before);
    expect(store.get().hero).not.toBe(before.hero);
    expect(store.revision.value).toBe(1);
  });

  it('is atomic: a throw or a failed Result leaves the state alone', () => {
    const store = createStore(initial());
    const listener = vi.fn();
    store.subscribe(listener);
    expect(() =>
      store.update((s) => {
        s.gold = 0;
        throw new Error('nope');
      }),
    ).toThrow('nope');
    const failed = store.update((s) => {
      s.gold = 0;
      return { ok: false as const, reason: 'not_enough_gold' };
    });
    expect(failed.ok).toBe(false);
    expect(store.get().gold).toBe(250);
    expect(listener).not.toHaveBeenCalled();
    expect(store.revision.value).toBe(0);
    // and the store still works afterwards
    store.update((s) => void (s.gold = 1));
    expect(store.get().gold).toBe(1);
  });

  it('signals and selections notify on change', () => {
    const store = createStore(initial());
    const heroHp = store.select((s) => s.hero?.hp ?? 0);
    const hero = store.select((s) => s.hero);
    const seenHp: number[] = [];
    const seenHero: (string | undefined)[] = [];
    const stopA = effect(() => void seenHp.push(heroHp.value));
    const stopB = effect(() => void seenHero.push(`${hero.value?.name}:${hero.value?.hp}`));
    store.update((s) => void (s.hero!.hp = 7));
    store.update((s) => void (s.gold = 1)); // hp unchanged: the primitive selection stays quiet
    store.update((s) => void (s.hero = null));
    expect(seenHp).toEqual([10, 7, 0]);
    // object selections see every commit, because every commit is a new graph
    expect(seenHero).toEqual(['Ysolde:10', 'Ysolde:7', 'Ysolde:7', 'undefined:undefined']);
    stopA();
    stopB();
  });

  it('nested updates join the outer transaction and notify once', () => {
    const store = createStore(initial());
    const listener = vi.fn();
    store.subscribe(listener);
    store.update((s) => {
      s.gold += 1;
      store.update((inner) => {
        expect(inner).toBe(s);
        inner.gold += 1;
      });
    });
    expect(store.get().gold).toBe(252);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0]?.[1].gold).toBe(250);
  });

  it('a failure in a nested update discards the whole transaction, even when the outer one carries on', () => {
    const store = createStore(initial());
    const listener = vi.fn();
    store.subscribe(listener);
    // nested throw, caught by the outer function, which then reports success
    const a = store.update((s) => {
      s.gold = 1;
      try {
        store.update((inner) => {
          inner.items.push({ id: 'half-done' });
          throw new Error('nested bug');
        });
      } catch {
        // swallowed
      }
      return { ok: true as const, value: undefined };
    });
    expect(a.ok).toBe(true);
    expect(store.get()).toEqual(initial());
    // nested failed Result, ignored by the outer function
    store.update((s) => {
      s.gold = 2;
      store.update((inner) => {
        inner.hero = null;
        return { ok: false as const, reason: 'no_space' };
      });
      s.items = [];
    });
    expect(store.get()).toEqual(initial());
    expect(listener).not.toHaveBeenCalled();
    expect(store.revision.value).toBe(0);
    // the poison does not leak into the next transaction
    store.update((s) => void (s.gold = 3));
    expect(store.get().gold).toBe(3);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('set replaces the state; subscribe can be cancelled', () => {
    const store = createStore(initial());
    const listener = vi.fn();
    const off = store.subscribe(listener);
    store.set({ gold: 1, hero: null, items: [] });
    off();
    store.set(initial());
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.signal.value.gold).toBe(250);
    expect(() => store.update(() => store.set(initial()))).toThrow();
  });
});
