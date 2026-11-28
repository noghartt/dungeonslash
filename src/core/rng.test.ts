import { describe, expect, it } from 'vitest';
import { createRng, hashSeed, hashString, isRngState, rngFrom, seedRng } from './rng';

const draw = (seed: number | string, n: number): number[] => {
  const r = createRng(seed);
  return Array.from({ length: n }, () => r.next());
};

describe('rng', () => {
  it('is deterministic per seed and differs between seeds', () => {
    expect(draw(42, 20)).toEqual(draw(42, 20));
    expect(draw(42, 20)).not.toEqual(draw(43, 20));
    expect(draw('ossuary', 5)).toEqual(draw('ossuary', 5));
    expect(draw(7, 5)).not.toEqual(draw('7', 5));
  });

  it('next() stays in [0, 1) and is roughly uniform', () => {
    const r = createRng(1);
    const buckets = new Array<number>(10).fill(0);
    const n = 50_000;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const v = r.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      sum += v;
      const b = Math.floor(v * 10);
      buckets[b] = (buckets[b] ?? 0) + 1;
    }
    expect(sum / n).toBeGreaterThan(0.49);
    expect(sum / n).toBeLessThan(0.51);
    for (const count of buckets) {
      expect(count).toBeGreaterThan(n / 10 - 400);
      expect(count).toBeLessThan(n / 10 + 400);
    }
  });

  it('nearby seeds are not correlated', () => {
    const firsts = Array.from({ length: 200 }, (_, seed) => createRng(seed).next());
    const mean = firsts.reduce((a, b) => a + b, 0) / firsts.length;
    expect(mean).toBeGreaterThan(0.4);
    expect(mean).toBeLessThan(0.6);
    expect(new Set(firsts.map((v) => Math.floor(v * 1000))).size).toBeGreaterThan(150);
  });

  it('int() is inclusive on both ends and covers the range', () => {
    const r = createRng(3);
    const seen = new Set<number>();
    for (let i = 0; i < 2000; i++) {
      const v = r.int(1, 6);
      expect(Number.isInteger(v)).toBe(true);
      seen.add(v);
    }
    expect([...seen].sort()).toEqual([1, 2, 3, 4, 5, 6]);
    expect(r.int(5, 5)).toBe(5);
    expect([2, 3]).toContain(r.int(3, 2)); // swapped bounds are tolerated
  });

  it('range() is half-open', () => {
    const r = createRng(4);
    for (let i = 0; i < 1000; i++) {
      const v = r.range(-2, 3);
      expect(v).toBeGreaterThanOrEqual(-2);
      expect(v).toBeLessThan(3);
    }
  });

  it('chance() respects 0, 1 and the probability', () => {
    const r = createRng(5);
    let hits = 0;
    for (let i = 0; i < 20_000; i++) {
      expect(r.chance(0)).toBe(false);
      expect(r.chance(1)).toBe(true);
      if (r.chance(0.25)) hits++;
    }
    expect(hits / 20_000).toBeGreaterThan(0.23);
    expect(hits / 20_000).toBeLessThan(0.27);
  });

  it('pick() returns members and throws on empty', () => {
    const r = createRng(6);
    const items = ['a', 'b', 'c'] as const;
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) seen.add(r.pick(items));
    expect(seen.size).toBe(3);
    expect(() => r.pick([])).toThrow();
  });

  it('weighted() follows the weights and never picks weight <= 0', () => {
    const r = createRng(7);
    const items = [
      { id: 'never', w: 0 },
      { id: 'rare', w: 1 },
      { id: 'common', w: 9 },
      { id: 'negative', w: -5 },
    ];
    const counts: Record<string, number> = {};
    for (let i = 0; i < 20_000; i++) {
      const id = r.weighted(items, (it) => it.w).id;
      counts[id] = (counts[id] ?? 0) + 1;
    }
    expect(counts['never']).toBeUndefined();
    expect(counts['negative']).toBeUndefined();
    expect((counts['rare'] ?? 0) / 20_000).toBeGreaterThan(0.08);
    expect((counts['rare'] ?? 0) / 20_000).toBeLessThan(0.12);
    expect(() => r.weighted(items, () => 0)).toThrow();
    expect(() => r.weighted([], () => 1)).toThrow();
    expect(r.weightedIndex([0, 0, 3])).toBe(2);
  });

  it('shuffle() returns a permuted copy and sample() distinct elements', () => {
    const r = createRng(8);
    const items = [1, 2, 3, 4, 5, 6, 7, 8];
    const out = r.shuffle(items);
    expect(items).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(out).not.toBe(items);
    expect(out.slice().sort((a, b) => a - b)).toEqual(items);
    const s = r.sample(items, 3);
    expect(s).toHaveLength(3);
    expect(new Set(s).size).toBe(3);
    expect(r.sample(items, 99)).toHaveLength(8);
    expect(r.sample(items, -1)).toEqual([]);
  });

  it('state is plain JSON and resumes exactly', () => {
    const r = createRng(9);
    for (let i = 0; i < 10; i++) r.next();
    const saved = JSON.parse(JSON.stringify(r.snapshot())) as unknown;
    expect(isRngState(saved)).toBe(true);
    const expected = [r.next(), r.int(0, 100), r.next()];
    const resumed = rngFrom(saved as ReturnType<typeof seedRng>);
    expect([resumed.next(), resumed.int(0, 100), resumed.next()]).toEqual(expected);
  });

  it('rngFrom() advances the bound state object in place', () => {
    const holder = { rng: seedRng(10) };
    const before = { ...holder.rng };
    const first = rngFrom(holder.rng).next();
    expect(holder.rng).not.toEqual(before);
    // a second wrapper continues the stream instead of repeating it
    const second = rngFrom(holder.rng).next();
    expect(second).not.toBe(first);
    expect([first, second]).toEqual(draw(10, 2));
  });

  it('fork() is independent, label-dependent and does not advance the parent', () => {
    const parent = createRng(11);
    const before = parent.snapshot();
    const loot = parent.fork('loot');
    const map = parent.fork('map');
    expect(parent.snapshot()).toEqual(before);
    const lootValues = Array.from({ length: 5 }, () => loot.next());
    const mapValues = Array.from({ length: 5 }, () => map.next());
    expect(lootValues).not.toEqual(mapValues);
    expect(parent.snapshot()).toEqual(before);
    // same state + same label = same stream; numeric and string labels are distinct
    const again = parent.fork('loot');
    expect(Array.from({ length: 5 }, () => again.next())).toEqual(lootValues);
    expect(parent.fork(1).next()).not.toBe(parent.fork('1').next());
    // after the parent moves on, the same label gives a new stream
    parent.next();
    expect(parent.fork('loot').next()).not.toBe(lootValues[0]);
    expect(rngFrom(parent.forkState('x')).next()).toBe(parent.fork('x').next());
  });

  it('hash helpers are stable uint32', () => {
    expect(hashString('gravenhold')).toBe(hashString('gravenhold'));
    expect(hashString('a')).not.toBe(hashString('b'));
    expect(hashSeed(1, 'level', 2)).toBe(hashSeed(1, 'level', 2));
    expect(hashSeed(1, 'level', 2)).not.toBe(hashSeed(1, 'level', 3));
    expect(hashSeed(1, 2)).not.toBe(hashSeed(2, 1));
    for (const v of [hashString(''), hashSeed(), hashSeed(-5, 'x')]) {
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(0xffffffff);
    }
  });

  it('isRngState rejects junk', () => {
    expect(isRngState(null)).toBe(false);
    expect(isRngState({ a: 1, b: 2, c: 3 })).toBe(false);
    expect(isRngState({ a: 1, b: 2, c: 3, d: 1.5 })).toBe(false);
    expect(isRngState({ a: 1, b: 2, c: 3, d: -1 })).toBe(false);
    expect(isRngState({ a: 1, b: 2, c: 3, d: 0x100000000 })).toBe(false);
    expect(isRngState({ a: 0, b: 0xffffffff, c: 3, d: 4 })).toBe(true);
    expect(isRngState(seedRng(1))).toBe(true);
  });
});
