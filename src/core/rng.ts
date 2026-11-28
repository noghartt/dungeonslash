/**
 * Seeded random numbers for everything that must be reproducible (all of `src/sim`, procedural art variants).
 *
 * - `RngState` is plain JSON (four uint32 words of sfc32) so it can live inside `GameState` / `CombatState`.
 * - `rngFrom(state)` binds a generator to a state object and ADVANCES THAT OBJECT IN PLACE: keep the state in
 *   your serializable state (`run.rng`, `combat.rng`), wrap it when you need numbers, and nothing has to be
 *   written back.
 * - `fork(label)` gives an independent stream derived from the current state and the label WITHOUT advancing the
 *   parent. Use it to isolate subsystems ("map", "loot", `room:${id}`) so that adding a roll in one of them does
 *   not shift the others. Forking the same state with the same label twice gives the same stream: fork from a
 *   state that has moved on, or use distinct labels.
 *
 * No `Math.random()` anywhere in `src/sim` or `src/data`.
 */

export interface RngState {
  a: number;
  b: number;
  c: number;
  d: number;
}

export type Seed = number | string;

export interface Rng {
  /** The live state this generator advances (same object that was passed to `rngFrom`). */
  readonly state: RngState;
  /** Float in [0, 1). */
  next(): number;
  /** Integer in [min, max], both inclusive. `int(1, 6)` is a die. */
  int(min: number, max: number): number;
  /** Float in [min, max). */
  range(min: number, max: number): number;
  /** True with probability `p` (0..1). `p <= 0` is never true, `p >= 1` always; both still consume one roll. */
  chance(p: number): boolean;
  /** One element, uniformly. Throws on an empty list. */
  pick<T>(items: readonly T[]): T;
  /**
   * One element with probability proportional to its weight. Weights ≤ 0 (or NaN) are never chosen.
   * Throws when the list is empty or no weight is positive.
   */
  weighted<T>(items: readonly T[], weight: (item: T, index: number) => number): T;
  /** Index version of `weighted` for parallel arrays / records. */
  weightedIndex(weights: readonly number[]): number;
  /** A shuffled COPY (Fisher–Yates); the input is not modified. */
  shuffle<T>(items: readonly T[]): T[];
  /** `count` distinct elements (all of them, shuffled, when `count >= items.length`). */
  sample<T>(items: readonly T[], count: number): T[];
  /** Independent child stream; does not advance this generator. See the file comment. */
  fork(label: string | number): Rng;
  /** State of the child stream `fork(label)` would use, to store it (e.g. `combat.rng = run.forkState('fight')`). */
  forkState(label: string | number): RngState;
  /** A detached copy of the current state. */
  snapshot(): RngState;
}

/** FNV-1a over the string, then a murmur-style finalizer: a well-mixed uint32. */
export function hashString(text: string, seed = 0x811c9dc5): number {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return mix32(h);
}

function mix32(x: number): number {
  let h = x >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Combine values into one uint32 seed: `hashSeed(run.seed, 'level', depth)`. Order matters. */
export function hashSeed(...parts: readonly (string | number)[]): number {
  let h = 0x9e3779b9;
  for (const part of parts) {
    const v = typeof part === 'number' ? mix32(Math.floor(part) ^ 0x5bd1e995) : hashString(part);
    h = mix32(h ^ (v + 0x9e3779b9 + (h << 6) + (h >>> 2)));
  }
  return h >>> 0;
}

function step(s: RngState): number {
  const t = (((s.a + s.b) | 0) + s.d) | 0;
  s.d = (s.d + 1) >>> 0;
  s.a = (s.b ^ (s.b >>> 9)) >>> 0;
  s.b = (s.c + (s.c << 3)) >>> 0;
  s.c = ((s.c << 21) | (s.c >>> 11)) >>> 0;
  s.c = (s.c + t) >>> 0;
  return t >>> 0;
}

/** A fresh state for a seed. Equal seeds give equal streams; the number 7 and the string '7' differ. */
export function seedRng(seed: Seed): RngState {
  const base = typeof seed === 'number' ? mix32(Math.floor(seed) ^ 0x2545f491) : hashString(seed);
  const s: RngState = { a: base, b: mix32(base + 0x9e3779b9), c: mix32(base + 0x3c6ef372), d: 1 };
  for (let i = 0; i < 12; i++) step(s);
  return s;
}

export function isRngState(value: unknown): value is RngState {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return ['a', 'b', 'c', 'd'].every((k) => {
    const word = v[k];
    return typeof word === 'number' && Number.isInteger(word) && word >= 0 && word <= 0xffffffff;
  });
}

/** Bind a generator to `state`. The generator mutates `state` as numbers are drawn. */
export function rngFrom(state: RngState): Rng {
  const next = (): number => step(state) / 4294967296;

  const int = (min: number, max: number): number => {
    const lo = Math.ceil(Math.min(min, max));
    const hi = Math.floor(Math.max(min, max));
    return lo + Math.floor(next() * (hi - lo + 1));
  };

  const weightedIndex = (weights: readonly number[]): number => {
    let total = 0;
    for (const w of weights) if (w > 0) total += w;
    if (!(total > 0)) throw new Error('rng.weighted: no positive weight');
    let roll = next() * total;
    let last = -1;
    for (let i = 0; i < weights.length; i++) {
      const w = weights[i] ?? 0;
      if (!(w > 0)) continue;
      last = i;
      roll -= w;
      if (roll < 0) return i;
    }
    return last; // float rounding: fall back to the last positive weight
  };

  const shuffle = <T>(items: readonly T[]): T[] => {
    const out = items.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = int(0, i);
      const tmp = out[i] as T;
      out[i] = out[j] as T;
      out[j] = tmp;
    }
    return out;
  };

  const forkState = (label: string | number): RngState =>
    seedRng(hashSeed(state.a, state.b, state.c, state.d, typeof label === 'number' ? `#${label}` : label));

  return {
    state,
    next,
    int,
    range: (min, max) => min + next() * (max - min),
    chance: (p) => next() < p,
    pick: <T>(items: readonly T[]): T => {
      if (items.length === 0) throw new Error('rng.pick: empty list');
      return items[int(0, items.length - 1)] as T;
    },
    weighted: <T>(items: readonly T[], weight: (item: T, index: number) => number): T => {
      if (items.length === 0) throw new Error('rng.weighted: empty list');
      return items[weightedIndex(items.map(weight))] as T;
    },
    weightedIndex,
    shuffle,
    sample: <T>(items: readonly T[], count: number): T[] => shuffle(items).slice(0, Math.max(0, count)),
    fork: (label) => rngFrom(forkState(label)),
    forkState,
    snapshot: () => ({ ...state }),
  };
}

/** `rngFrom(seedRng(seed))`: a generator with its own fresh state. */
export function createRng(seed: Seed): Rng {
  return rngFrom(seedRng(seed));
}
