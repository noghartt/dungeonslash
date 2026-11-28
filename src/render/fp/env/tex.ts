// Texture toolkit for the first-person environment (src/render/fp/env): tileable noise, wrapped drawing, bevelled
// blocks, dithered ramp picks. DOM-free and deterministic. Every texture is drawn FULLY LIT (albedo, mid-to-light
// ramp steps); world lights are applied later by the renderer (material-preserving relight), so nothing here bakes
// darkness: light from the upper left is only a gentle bevel (lit top/left lips, a darker bottom/right edge).

import { PixelBuffer } from '../../pixel/buffer';
import { bayer4 } from '../../pixel/dither';
import { PAL, ramp, type RampName } from '../../pixel/palette';
import { hash3, noise3 } from '../../pixel/prng';
import { TEX } from '../types';

export const S = PAL.stone;
export const B = PAL.bone;
export const BL = PAL.blood;
export const R = PAL.rust;
export const G = PAL.gold;
export const ST = PAL.steel;
export const V = PAL.violet;
export const F = PAL.flesh;
export const SK = PAL.sick;
export const T = PAL.teal;

export const mod = (a: number, n: number): number => ((a % n) + n) % n;
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const smooth = (t: number): number => t * t * (3 - 2 * t);

/** New TEX × TEX (or w × h) texture buffer. */
export function texBuf(w = TEX, h = TEX): PixelBuffer {
  return new PixelBuffer(w, h);
}

/**
 * Periodic value noise in [0, 1): (x, y) in texels, lattice spacing ≈ `scale` texels, wrapping every `w` × `h`
 * texels, so a texture built from it tiles seamlessly.
 */
export function tnoise(x: number, y: number, scale: number, seed: number, w = TEX, h = TEX): number {
  const cx = Math.max(1, Math.round(w / scale));
  const cy = Math.max(1, Math.round(h / scale));
  const lx = (x / w) * cx;
  const ly = (y / h) * cy;
  const xi = Math.floor(lx);
  const yi = Math.floor(ly);
  const u = smooth(lx - xi);
  const v = smooth(ly - yi);
  const x0 = mod(xi, cx);
  const x1 = mod(xi + 1, cx);
  const y0 = mod(yi, cy);
  const y1 = mod(yi + 1, cy);
  const a = noise3(x0, y0, seed);
  const b = noise3(x1, y0, seed);
  const c = noise3(x0, y1, seed);
  const d = noise3(x1, y1, seed);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

/** Periodic fractal noise (octaves of tnoise), roughly in [0, 1). */
export function tfbm(x: number, y: number, scale: number, seed: number, octaves = 3, w = TEX, h = TEX): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let s = scale;
  for (let o = 0; o < octaves; o++) {
    sum += tnoise(x, y, s, seed + o * 131, w, h) * amp;
    norm += amp;
    amp *= 0.5;
    s /= 2;
  }
  return sum / norm;
}

/** Ramp step `v` (continuous) with an ordered-dither of the fraction (amount 1 = full Bayer between two steps). */
export function rd(name: RampName, v: number, x: number, y: number, amount = 1): number {
  return ramp(name, Math.floor(v + (bayer4(x, y) - 0.5) * amount + 0.5));
}

/** Write with wrap-around (tileable stamps). */
export function wset(g: PixelBuffer, x: number, y: number, c: number): void {
  if (c >>> 24 === 0) return;
  g.data[mod(Math.floor(y), g.h) * g.w + mod(Math.floor(x), g.w)] = c >>> 0;
}

export function wget(g: PixelBuffer, x: number, y: number): number {
  return g.data[mod(Math.floor(y), g.h) * g.w + mod(Math.floor(x), g.w)]!;
}

/** Blit with wrap-around (opaque pixels only, optional colour map). */
export function wblit(g: PixelBuffer, src: PixelBuffer, dx: number, dy: number, map?: (c: number) => number, flipX = false): void {
  for (let y = 0; y < src.h; y++) {
    for (let x = 0; x < src.w; x++) {
      let c = src.data[y * src.w + (flipX ? src.w - 1 - x : x)]!;
      if (c >>> 24 === 0) continue;
      if (map) c = map(c);
      wset(g, dx + x, dy + y, c);
    }
  }
}

/** Wrapped Bresenham line. */
export function wline(g: PixelBuffer, x0: number, y0: number, x1: number, y1: number, c: number | ((x: number, y: number, i: number) => number)): void {
  x0 = Math.round(x0);
  y0 = Math.round(y0);
  x1 = Math.round(x1);
  y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  let i = 0;
  for (;;) {
    wset(g, x0, y0, typeof c === 'number' ? c : c(x0, y0, i));
    i++;
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x0 += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y0 += sy;
    }
  }
}

/** Index of a palette colour on its ramp (or -1). */
export function stepOf(c: number, name: RampName): number {
  return PAL[name].indexOf((c | 0xff000000) >>> 0);
}

/** Shift a colour along its own ramp if it is on `names` (darken / lighten stamps). */
export function shiftOn(c: number, delta: number, names: readonly RampName[] = ['bone', 'stone']): number {
  for (const n of names) {
    const i = PAL[n].indexOf((c | 0xff000000) >>> 0);
    if (i >= 0) return ramp(n, i + delta);
  }
  return c;
}

/** A rectangle block with wrap (for running bond courses): every texel calls fn with local coordinates. */
export function forBlockWrapped(g: PixelBuffer, x: number, y: number, w: number, h: number, fn: (lx: number, ly: number, gx: number, gy: number) => number): void {
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const gx = mod(x + i, g.w);
      const gy = mod(y + j, g.h);
      const c = fn(i, j, gx, gy);
      if (c >>> 24 !== 0) g.data[gy * g.w + gx] = c >>> 0;
    }
  }
}

export interface BlockStyle {
  ramp: RampName;
  /** mid tone (continuous ramp index) */
  base: number;
  /** wear-noise amplitude in ramp steps (keep < 0.5) */
  wear?: number;
  /** noise scale in texels */
  grain?: number;
  seed: number;
  /** rows/cols of lit lip at the top/left (default 1) */
  lip?: number;
  /** chip the corners (0..1 chance per corner) */
  chip?: number;
  /** largest chip (texels, default 1) */
  chipSize?: number;
  /** colour of chips / joints */
  joint: number;
}

/**
 * Bevelled block (masonry, flagstones): a lit 1 px lip on the top and left, a darker bottom/right edge, wear noise
 * under half a step, chipped corners that show the joint colour. Coordinates wrap.
 */
export function drawBlock(g: PixelBuffer, x: number, y: number, w: number, h: number, st: BlockStyle): void {
  const wear = st.wear ?? 0.4;
  const grain = st.grain ?? 6;
  const lip = st.lip ?? 1;
  const chip = st.chip ?? 0.35;
  const chipMax = st.chipSize ?? 1;
  const cs: number[] = [0, 1, 2, 3].map((k) => (noise3(st.seed, k, 77) < chip ? 1 + (hash3(st.seed, k, 78) % chipMax) : 0));
  forBlockWrapped(g, x, y, w, h, (i, j, gx, gy) => {
    // chipped corners: a small triangle of joint colour
    const corner = (cx: number, cy: number, n: number) => n > 0 && Math.abs(i - cx) + Math.abs(j - cy) < n;
    if (corner(0, 0, cs[0]!) || corner(w - 1, 0, cs[1]!) || corner(0, h - 1, cs[2]!) || corner(w - 1, h - 1, cs[3]!)) return st.joint;
    let v = st.base + (tfbm(gx, gy, grain, st.seed % 997, 2, g.w, g.h) - 0.5) * wear * 2;
    if (j < lip || i < lip) v += 1;
    else if (j === h - 1 || i === w - 1) v -= 1;
    return rd(st.ramp, v, gx, gy, 0.6);
  });
}

/**
 * Region map of a periodic layout: `id(x, y)` → region id per texel (ids ≥ 0; -1 = joint). Returns the ids and a
 * helper that renders every region as a bevelled block: joints where a texel's left or upper neighbour belongs to
 * another region, a lit lip below/right of a joint on the top/left, a darker rim on the bottom/right.
 */
export function regionMap(w: number, h: number, id: (x: number, y: number) => number): Int32Array {
  const m = new Int32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) m[y * w + x] = id(x, y);
  return m;
}

export interface RegionStyle {
  /** per-region material: ramp + base tone */
  tone(id: number): { ramp: RampName; base: number };
  joint: (x: number, y: number) => number;
  wear?: number;
  grain?: number;
  seed: number;
  /** dither amount of the fractional tone (default 0.6) */
  dither?: number;
  /** extra per-texel tone offset (worn hollows, soot) */
  extra?: (id: number, x: number, y: number) => number;
}

/** Render a region map: joints, lit top/left lips, shadowed bottom/right rims, wear under half a step. */
export function renderRegions(g: PixelBuffer, m: Int32Array, st: RegionStyle, x0 = 0, y0 = 0, rw = g.w, rh = g.h): void {
  const w = g.w;
  const h = g.h;
  const at = (x: number, y: number) => m[mod(y, h) * w + mod(x, w)]!;
  const wear = st.wear ?? 0.4;
  const grain = st.grain ?? 6;
  for (let y = y0; y < y0 + rh; y++) {
    for (let x = x0; x < x0 + rw; x++) {
      const id = at(x, y);
      if (id < 0) {
        g.set(x, y, st.joint(x, y));
        continue;
      }
      const up = at(x, y - 1);
      const left = at(x - 1, y);
      if (up !== id || left !== id) {
        g.set(x, y, st.joint(x, y));
        continue;
      }
      const { ramp: rn, base } = st.tone(id);
      let v = base + (tfbm(x, y, grain, (st.seed + id * 7) % 9973, 2, w, h) - 0.5) * wear * 2;
      if (st.extra) v += st.extra(id, x, y);
      const up2 = at(x, y - 2);
      const left2 = at(x - 2, y);
      const down = at(x, y + 1);
      const right = at(x + 1, y);
      if (up2 !== id || left2 !== id) v += 1;
      else if (down !== id || right !== id) v -= 1;
      g.set(x, y, rd(rn, v, x, y, st.dither ?? 0.6));
    }
  }
}

/**
 * Crack: a random walk inside a region (dark line, a lit lip under it on some steps), turning back when it would
 * leave the region; occasional short branches.
 */
export function crackIn(g: PixelBuffer, x: number, y: number, len: number, dir: number, seed: number, dark: number, lit: number, inside: (x: number, y: number) => boolean, depth = 0, wiggle = 1): void {
  let cx = x;
  let cy = y;
  let a = dir;
  let px = Math.round(cx);
  let py = Math.round(cy);
  for (let i = 0; i < len; i++) {
    let moved = false;
    for (let tries = 0; tries < 4 && !moved; tries++) {
      const na = a + (noise3(i, seed, 5 + tries) - 0.5) * (0.9 * wiggle + tries * 0.8);
      const nx = cx + Math.cos(na);
      const ny = cy + Math.sin(na);
      const qx = Math.round(nx);
      const qy = Math.round(ny);
      if (!inside(mod(qx, g.w), mod(qy, g.h))) continue;
      a = na;
      cx = nx;
      cy = ny;
      moved = true;
      if (qx !== px || qy !== py) {
        // keep the line 4-connected so it reads as one crack
        if (qx !== px && qy !== py && inside(mod(qx, g.w), mod(py, g.h))) wset(g, qx, py, dark);
        px = qx;
        py = qy;
        wset(g, px, py, dark);
        if (lit && noise3(i, seed, 6) < 0.5 && inside(mod(px, g.w), mod(py + 1, g.h)) && wget(g, px, py + 1) !== dark) wset(g, px, py + 1, lit);
      }
    }
    if (!moved) break;
    if (depth < 1 && noise3(i, seed, 9) < 0.07) crackIn(g, px, py, Math.floor(len / 3), a + (noise3(i, seed, 10) < 0.5 ? 1 : -1), seed + 31 + i, dark, 0, inside, depth + 1, wiggle);
  }
}

/** A short crack polyline (dark line with a 1 px lit lower lip), wrapped. Returns nothing. */
export function drawCrack(g: PixelBuffer, x: number, y: number, len: number, dir: number, seed: number, dark: number, lit: number, within?: (x: number, y: number) => boolean): void {
  let cx = x;
  let cy = y;
  let a = dir;
  for (let i = 0; i < len; i++) {
    a += (noise3(i, seed, 5) - 0.5) * 1.1;
    const nx = cx + Math.cos(a);
    const ny = cy + Math.sin(a);
    const px = Math.round(nx);
    const py = Math.round(ny);
    if (within && !within(mod(px, g.w), mod(py, g.h))) break;
    wset(g, px, py, dark);
    if (lit && noise3(i, seed, 6) < 0.6) {
      if (!within || within(mod(px, g.w), mod(py + 1, g.h))) wset(g, px, py + 1, lit);
    }
    cx = nx;
    cy = ny;
    if (noise3(i, seed, 9) < 0.08) {
      // a short branch
      drawCrack(g, px, py, Math.floor(len / 3), a + (noise3(i, seed, 10) < 0.5 ? 0.9 : -0.9), seed + 17 + i, dark, 0, within);
    }
  }
}

/** Is (x, y) inside a pointed (two-centred) arch [xa, xb) springing at `spring` (ratio 0.5 = round, ~0.8 = lancet)? */
export function inPointedArch(x: number, y: number, xa: number, xb: number, spring: number, ratio: number): boolean {
  const px = x + 0.5;
  const py = y + 0.5;
  if (py >= spring) return px >= xa && px < xb;
  const r = (xb - xa) * ratio;
  return (px - (xa + r)) ** 2 + (py - spring) ** 2 < r * r && (px - (xb - r)) ** 2 + (py - spring) ** 2 < r * r;
}

/** Signed distance-ish to a pointed arch's outline (negative inside), in texels. */
export function archDist(x: number, y: number, xa: number, xb: number, spring: number, ratio: number): number {
  const px = x + 0.5;
  const py = y + 0.5;
  if (py >= spring) return Math.max(xa - px, px - xb);
  const r = (xb - xa) * ratio;
  const d1 = Math.hypot(px - (xa + r), py - spring) - r;
  const d2 = Math.hypot(px - (xb - r), py - spring) - r;
  return Math.max(d1, d2);
}

/** Emissive mask from a predicate over the texture. */
export function maskWhere(g: PixelBuffer, fn: (c: number, x: number, y: number) => boolean): Uint8Array {
  const m = new Uint8Array(g.w * g.h);
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    const c = g.data[y * g.w + x]!;
    if (c >>> 24 !== 0 && fn(c, x, y)) m[y * g.w + x] = 1;
  }
  return m;
}
