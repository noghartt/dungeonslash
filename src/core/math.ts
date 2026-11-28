/** Small numeric helpers shared by sim, render and ui. Pure, no randomness (that is core/rng.ts). */

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

/** Linear interpolation: `t = 0` → a, `t = 1` → b (not clamped). */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Where `value` sits between a and b (0..1, not clamped); 0 when a === b. */
export function invLerp(a: number, b: number, value: number): number {
  return a === b ? 0 : (value - a) / (b - a);
}

/** Map `value` from [inMin, inMax] to [outMin, outMax], clamped to the output range. */
export function remap(value: number, inMin: number, inMax: number, outMin: number, outMax: number): number {
  return lerp(outMin, outMax, clamp01(invLerp(inMin, inMax, value)));
}

/** Move `current` toward `target` by at most `maxDelta`, without overshooting. */
export function approach(current: number, target: number, maxDelta: number): number {
  if (current < target) return Math.min(current + maxDelta, target);
  return Math.max(current - maxDelta, target);
}

/** Positive modulo: `wrap(-1, 4)` is 3. */
export function wrap(value: number, modulus: number): number {
  return ((value % modulus) + modulus) % modulus;
}

/** Round to a multiple of `step` (default 1). `roundTo(7, 5)` is 5; `roundTo(0.126, 0.01)` is 0.13. */
export function roundTo(value: number, step = 1): number {
  if (step === 0) return value;
  const scaled = Math.round(value / step) * step;
  // trim float noise such as 0.30000000000000004
  return Number.parseFloat(scaled.toFixed(10));
}

export function sum(values: readonly number[]): number {
  let total = 0;
  for (const v of values) total += v;
  return total;
}

export function average(values: readonly number[]): number {
  return values.length === 0 ? 0 : sum(values) / values.length;
}

/** `percentOf(25, 80)` is 20: percent POINTS of a value (the unit used across the sim). */
export function percentOf(percent: number, value: number): number {
  return (value * percent) / 100;
}

/** `part / whole` as percent points, 0 when the whole is 0. */
export function toPercent(part: number, whole: number): number {
  return whole === 0 ? 0 : (part / whole) * 100;
}

/** `value × (1 + percent / 100)`: apply an increase / reduction given in percent points. */
export function scaleByPercent(value: number, percent: number): number {
  return value * (1 + percent / 100);
}

export function distance(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(bx - ax, by - ay);
}

export function sign(value: number): -1 | 0 | 1 {
  return value > 0 ? 1 : value < 0 ? -1 : 0;
}

/** Hermite smoothing of t in 0..1. */
export function smoothstep(t: number): number {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
}

/** Easing curves for tweens; all take and return 0..1. */
export const ease = {
  linear: (t: number): number => clamp01(t),
  inQuad: (t: number): number => clamp01(t) ** 2,
  outQuad: (t: number): number => 1 - (1 - clamp01(t)) ** 2,
  inOutQuad: (t: number): number => {
    const x = clamp01(t);
    return x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2;
  },
  outCubic: (t: number): number => 1 - (1 - clamp01(t)) ** 3,
  inCubic: (t: number): number => clamp01(t) ** 3,
  /** Overshoots a little, then settles (hit reactions, popping UI). */
  outBack: (t: number): number => {
    const x = clamp01(t) - 1;
    return 1 + 2.70158 * x * x * x + 1.70158 * x * x;
  },
  /** Stepped, for a deliberately choppy pixel-art feel. */
  steps:
    (count: number) =>
    (t: number): number =>
      count <= 0 ? clamp01(t) : Math.min(count, Math.floor(clamp01(t) * (count + 1))) / count,
} as const;

/** Integer rectangle helpers for grids and hit tests. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function rectContains(outer: Rect, inner: Rect): boolean {
  return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;
}

export function pointInRect(x: number, y: number, r: Rect): boolean {
  return x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
}
