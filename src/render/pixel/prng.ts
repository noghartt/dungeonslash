// Small seeded PRNG for art generators (never Math.random: screenshots must be reproducible).
// The game's sim uses core/rng.ts; art only needs visual variety, so it keeps its own tiny generator here.

export interface Prng {
  /** float in [0, 1) */
  next(): number;
  /** integer in [min, max] (inclusive) */
  int(min: number, max: number): number;
  /** float in [min, max) */
  range(min: number, max: number): number;
  chance(p: number): boolean;
  pick<T>(items: readonly T[]): T;
  /** symmetric jitter in [-amount, amount] */
  jitter(amount: number): number;
  /** derive an independent stream (stable for the same label) */
  fork(label: string | number): Prng;
}

/** FNV-1a string hash -> uint32. */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Integer hash of 2-3 ints -> uint32 (for per-pixel/per-tile noise without state). */
export function hash3(x: number, y: number, z = 0): number {
  let h = (Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(z | 0, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** hash3 as a float in [0, 1). */
export function noise3(x: number, y: number, z = 0): number {
  return hash3(x, y, z) / 4294967296;
}

/** Smooth 1D value noise in [0, 1) (for flicker, sway). */
export function smoothNoise(t: number, seed = 0): number {
  const i = Math.floor(t);
  const f = t - i;
  const u = f * f * (3 - 2 * f);
  return noise3(i, seed) * (1 - u) + noise3(i + 1, seed) * u;
}

/** Smooth 2D value noise in [0, 1) (for fog, stains, stone wear). */
export function valueNoise2(x: number, y: number, seed = 0): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = noise3(xi, yi, seed);
  const b = noise3(xi + 1, yi, seed);
  const c = noise3(xi, yi + 1, seed);
  const d = noise3(xi + 1, yi + 1, seed);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

/** Fractal value noise (octaves of valueNoise2), roughly in [0, 1). */
export function fbm2(x: number, y: number, seed = 0, octaves = 3): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += valueNoise2(x * f, y * f, seed + o * 131) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

/** mulberry32-based seeded generator. */
export function prng(seed: number | string): Prng {
  let s = (typeof seed === 'string' ? hashString(seed) : seed >>> 0) || 0x9e3779b9;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const base = s;
  return {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    range: (min, max) => min + next() * (max - min),
    chance: (p) => next() < p,
    pick: (items) => {
      if (items.length === 0) throw new Error('pick from empty list');
      return items[Math.floor(next() * items.length)]!;
    },
    jitter: (amount) => (next() * 2 - 1) * amount,
    fork: (label) => prng(hash3(base, typeof label === 'number' ? label : hashString(label), 0x51ed)),
  };
}
