// Code animation over the painted stills of the v2 scenes (ADR 0036): the art is a picture, its life is made here —
// drifting cloud and mist veils, guttering windows, flames that waver, smoke that climbs. Everything works ON THE
// PALETTE: a pixel is moved a step up or down its own ramp, or rows of the painting are shifted by whole pixels,
// so a frame is always the painter's colours and needs no quantizer. DOM-free and deterministic in t.

import type { PixelBuffer } from '../../pixel/buffer';
import { bayer4 } from '../../pixel/dither';
import { PAL, PALETTE_U32, quantizeKey, type RampName } from '../../pixel/palette';
import { fbm2, noise3 } from '../../pixel/prng';
import { RELIGHT_CHAIN, paletteIndexLut } from '../../pixel/relight';

/** Per palette index: the colour one step down / up its ramp (accents walk the ramp they continue). */
export interface StepTables {
  down: Uint32Array;
  up: Uint32Array;
  /** up, but only for the cold stone / night / steel / violet / frost ramps (mist does not lighten a lit window) */
  upCool: Uint32Array;
  /** down, but only for the warm light colours gold / ember / bone (a window guttering) */
  downWarm: Uint32Array;
  /** up, but only for blood / crimson (stained glass breathing) */
  upRed: Uint32Array;
  /** down, but only for blood / crimson (a second step of cloud shadow on a blood moon, none on the night sky) */
  downRed: Uint32Array;
  /** up, only gold / ember / bone / rust (a hovered building's windows) */
  upWarm: Uint32Array;
}

let tables: StepTables | undefined;

const COOL: readonly RampName[] = ['stone', 'night', 'steel', 'violet', 'frost'];
const WARM: readonly RampName[] = ['gold', 'ember', 'bone'];
const RED: readonly RampName[] = ['blood', 'crimson'];

export function stepTables(): StepTables {
  if (tables) return tables;
  const n = PALETTE_U32.length;
  const t: StepTables = { down: new Uint32Array(n), up: new Uint32Array(n), upCool: new Uint32Array(n), downWarm: new Uint32Array(n), upRed: new Uint32Array(n), downRed: new Uint32Array(n), upWarm: new Uint32Array(n) };
  const at = new Map<number, number>();
  PALETTE_U32.forEach((c, i) => at.set(c, i));
  for (const name of Object.keys(PAL) as RampName[]) {
    const own = PAL[name];
    const chain = RELIGHT_CHAIN[name] ?? own;
    for (const c of own) {
      const i = at.get(c)!;
      const k = chain.indexOf(c);
      const down = chain[Math.max(0, k - 1)]!;
      const up = chain[Math.min(chain.length - 1, k + 1)]!;
      t.down[i] = down;
      t.up[i] = up;
      t.upCool[i] = COOL.includes(name) ? up : c;
      t.downWarm[i] = WARM.includes(name) ? down : c;
      t.upRed[i] = RED.includes(name) ? up : c;
      t.downRed[i] = RED.includes(name) ? down : c;
      t.upWarm[i] = WARM.includes(name) || name === 'rust' ? up : c;
    }
  }
  return (tables = t);
}

/** Move the pixels of a rect a step along `table` (off-palette pixels are left alone). */
export function stepRect(g: PixelBuffer, x0: number, y0: number, w: number, h: number, table: Uint32Array): void {
  const idx = paletteIndexLut();
  const d = g.data;
  const xa = Math.max(0, x0);
  const xb = Math.min(g.w, x0 + w);
  for (let y = Math.max(0, y0); y < Math.min(g.h, y0 + h); y++) {
    for (let x = xa; x < xb; x++) {
      const p = idx[quantizeKey(d[y * g.w + x]!)]!;
      if (p >= 0) d[y * g.w + x] = table[p]!;
    }
  }
}

/** A noise field that tiles horizontally (0..255), wide soft shapes: what a veil drifts through. */
export function driftNoise(w: number, h: number, sx: number, sy: number, seed: number): Uint8Array {
  const raw = new Float32Array(w * h);
  let lo = Infinity;
  let hi = -Infinity;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const k = x / w;
      // two copies one period apart, cross-faded: the field wraps without a seam
      const v = fbm2(x / sx, y / sy, seed, 3) * (1 - k) + fbm2((x - w) / sx, y / sy, seed, 3) * k;
      raw[y * w + x] = v;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
  }
  const out = new Uint8Array(w * h);
  const span = Math.max(1e-6, hi - lo);
  for (let i = 0; i < raw.length; i++) out[i] = Math.round(((raw[i]! - lo) / span) * 255);
  return out;
}

export interface VeilLayer {
  noise: Uint8Array;
  /** the field's size (it tiles in x; rows beyond `h` clamp) */
  w: number;
  h: number;
  /** pixels the field has moved (any real number; + = the shapes move left) */
  shift: number;
  /** rows the zone starts at (the field's row 0) */
  y0: number;
  weight: number;
}

/**
 * A veil over the pixels of `zone` whose byte is `cls`: where the summed noise of the layers passes `t1` the pixel
 * moves one step along `one`, past `t2` one more along `two` (omit it for a one-step veil). The edge is an ordered
 * dither, so it reads as drawn.
 */
export function veil(
  g: PixelBuffer,
  zone: Uint8Array,
  cls: number,
  rows: readonly [number, number],
  layers: readonly VeilLayer[],
  t1: number,
  t2: number,
  one: Uint32Array,
  two?: Uint32Array,
  /** per row of the frame: added to both thresholds (the veil thins out toward a horizon); `soft` = dither width */
  o: { bias?: Float32Array; soft?: number } = {},
): void {
  const soft = o.soft ?? 0.07;
  const idx = paletteIndexLut();
  const d = g.data;
  const W = g.w;
  const y1 = Math.min(g.h, rows[1]);
  for (let y = Math.max(0, rows[0]); y < y1; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (zone[i] !== cls) continue;
      let v = 0;
      for (const L of layers) {
        const ny = Math.max(0, Math.min(L.h - 1, y - L.y0));
        const nx = (((x + Math.floor(L.shift)) % L.w) + L.w) % L.w;
        v += L.noise[ny * L.w + nx]! * L.weight;
      }
      v = v / 255 + (bayer4(x, y) - 0.5) * soft - (o.bias ? o.bias[y]! : 0);
      if (v <= t1) continue;
      const p = idx[quantizeKey(d[i]!)]!;
      if (p < 0) continue;
      const c = one[p]!;
      if (two && v > t2) {
        const q = idx[quantizeKey(c)]!;
        d[i] = q >= 0 ? two[q]! : c;
      } else d[i] = c;
    }
  }
}

/**
 * Which zone each pixel of a `zones.png` belongs to: byte k + 1 for the k-th colour of `colors`, 0 elsewhere.
 * (A zone image is the pack's way to say "the sky", "the mist", "this building" per pixel.)
 */
export function zoneBytes(img: PixelBuffer, colors: readonly (number | undefined)[]): Uint8Array {
  const out = new Uint8Array(img.w * img.h);
  for (let i = 0; i < out.length; i++) {
    const c = img.data[i]!;
    if (c >>> 24 === 0) continue;
    const k = colors.indexOf(c);
    if (k >= 0) out[i] = k + 1;
  }
  return out;
}

/**
 * A painted flame (or forge mouth) wavers: its rows are redrawn from `src` shifted sideways by whole pixels, more
 * toward the top, a new pattern every `ms`. Only the rect is touched; `src` is the untouched still.
 */
export function waverRect(g: PixelBuffer, src: PixelBuffer, x0: number, y0: number, w: number, h: number, t: number, seed: number, amp = 1.2, ms = 110): void {
  const f = Math.floor(t / ms);
  // only the part of the rect that lies on the buffer is walked (a mark is data: never loop over its raw size)
  const xa = Math.max(0, x0);
  const xb = Math.min(g.w, src.w, x0 + w);
  const r0 = Math.max(0, -y0);
  const r1 = Math.min(h, Math.min(g.h, src.h) - y0);
  if (xb <= xa) return;
  for (let row = r0; row < r1; row++) {
    const y = y0 + row;
    const k = 1 - row / Math.max(1, h - 1); // 1 at the top of the flame
    const dx = Math.round((noise3(f, row >> 1, seed) - 0.5) * 2 * amp * k);
    if (dx === 0) continue;
    for (let x = xa; x < xb; x++) {
      const sx = Math.max(xa, Math.min(xb - 1, x - dx));
      g.data[y * g.w + x] = src.data[y * src.w + sx]!;
    }
  }
}

/**
 * Painted smoke climbs: the rect's rows are redrawn from `src` displaced along a sine that travels upward, wider
 * toward the top. The plume stays the painter's; only its curl moves.
 */
export function curlRect(g: PixelBuffer, src: PixelBuffer, x0: number, y0: number, w: number, h: number, t: number, seed: number, amp = 2, periodMs = 2600): void {
  const ph = (t / periodMs) * Math.PI * 2 + seed;
  const xa = Math.max(0, x0);
  const xb = Math.min(g.w, src.w, x0 + w);
  const r0 = Math.max(0, -y0);
  const r1 = Math.min(h, Math.min(g.h, src.h) - y0);
  if (xb <= xa) return;
  for (let row = r0; row < r1; row++) {
    const y = y0 + row;
    const k = 1 - row / Math.max(1, h - 1);
    const dx = Math.round(Math.sin(row * 0.42 + ph) * amp * k);
    if (dx === 0) continue;
    for (let x = xa; x < xb; x++) {
      const sx = x - dx;
      // outside the rect (or the buffer) the plume has no pixels of its own: keep what is there
      if (sx < xa || sx >= xb) continue;
      g.data[y * g.w + x] = src.data[y * src.w + sx]!;
    }
  }
}

/**
 * Lit windows gutter: each rect of `lights` ([x, y, w, h]) dims a step for a moment now and then (a different
 * moment each), and a few stay dim longer. `chance` = the share of windows dimmed at any time.
 */
export function gutter(g: PixelBuffer, lights: readonly (readonly number[])[], t: number, seed: number, chance = 0.06, ms = 170): void {
  const f = Math.floor(t / ms);
  const slow = Math.floor(t / 2300);
  const table = stepTables().downWarm;
  for (let i = 0; i < lights.length; i++) {
    const r = lights[i]!;
    if (r.length < 2) continue;
    const quick = noise3(i, f, seed) < chance;
    const long = noise3(i, slow, seed + 9) < chance * 0.5;
    if (!quick && !long) continue;
    stepRect(g, r[0]!, r[1]!, r[2] ?? 1, r[3] ?? 1, table);
  }
}

/** Ash and dust in the air: `n` single pixels drifting on their own slow paths, wrapping at the frame's edges. */
export function motes(g: PixelBuffer, t: number, n: number, seed: number, colors: readonly number[], vx = -0.004, vy = 0.006, rows: readonly [number, number] = [0, g.h]): void {
  const span = rows[1] - rows[0];
  for (let i = 0; i < n; i++) {
    const sp = 0.6 + noise3(i, 0, seed) * 0.9;
    const x = Math.floor((((noise3(i, 1, seed) * g.w + Math.sin(t / 1700 + i) * 9 + t * vx * sp) % g.w) + g.w) % g.w);
    const y = rows[0] + Math.floor((((noise3(i, 2, seed) * span + t * vy * sp) % span) + span) % span);
    g.data[y * g.w + x] = colors[i % colors.length]!;
  }
}
