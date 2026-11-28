// Fog wisps and dust motes (STYLE.md §5, ART_DIRECTION §6: fog is the one blended thing, clamped to the palette
// after).
//
// A wisp is a large soft billboard: a drifting, domain-warped noise density inside an elliptical envelope.
//   * mode 'alpha'  - one cold fog colour with per-pixel alpha (0..~150): the renderer source-over blends it into
//     the albedo before lighting and the final palette clamp bands it (see `blendFogSprite`);
//   * mode 'dither' - alpha 0 / 255 only (Bayer 8 stipple of `stone[6-9]`) for a renderer that cannot blend.
// Dust motes are FpPoints wandering inside a light shaft; they twinkle as they turn in the light.
// Everything is a stateless function of (seed, tMs).

import { PixelBuffer } from '../../pixel/buffer';
import { bayer8 } from '../../pixel/dither';
import { PAL, rgba } from '../../pixel/palette';
import { fbm2, hash3, valueNoise2 } from '../../pixel/prng';
import type { FpPoint, FpSprite } from '../types';

export type FogMode = 'alpha' | 'dither';

export interface FogWispOptions {
  seed: number;
  tMs: number;
  pxPerUnit: number;
  /** size in world units (default 1.7 × 0.55) */
  w?: number;
  h?: number;
  mode?: FogMode;
  /** 0..1 thickness (default 0.6) */
  density?: number;
}

/** Fog animates at this rate (frames per second). */
export const FOG_FPS = 10;
const FOG_RGB = [0x8f, 0x88, 0x92] as const; // stone[9]
const wispCache = new Map<string, { frame: number; sprite: FpSprite }>();

/** One fog wisp at tMs (origin = its centre). The last frame per (seed, scale, size, mode) is cached. */
export function fogWispSprite(o: FogWispOptions): FpSprite {
  const mode = o.mode ?? 'alpha';
  const wU = o.w ?? 1.7;
  const hU = o.h ?? 0.55;
  const dens = o.density ?? 0.6;
  const frame = Math.floor((Math.max(0, o.tMs) * FOG_FPS) / 1000);
  const key = `${o.seed}:${o.pxPerUnit.toFixed(1)}:${wU}:${hU}:${mode}:${dens}`;
  const hit = wispCache.get(key);
  if (hit && hit.frame === frame) return hit.sprite;
  const W = Math.max(8, Math.round(wU * o.pxPerUnit));
  const H = Math.max(4, Math.round(hU * o.pxPerUnit));
  // density on a coarse grid (3 px), bilinear to pixels: soft at any scale and cheap
  const CELL = 3;
  const gw = Math.ceil(W / CELL) + 2;
  const gh = Math.ceil(H / CELL) + 2;
  const grid = new Float32Array(gw * gh);
  const t = frame / FOG_FPS;
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      // world-ish coordinates: the same wisp at any pxPerUnit
      const u = (gx * CELL) / W;
      const v = (gy * CELL) / H;
      const ex = (u - 0.5) * 2;
      const ey = (v - 0.5) * 2;
      // envelope: a long soft lens with tapering ends, a little heavier toward the bottom (fog hugs the floor)
      const ax = Math.max(0, 1 - ex * ex);
      const ay = Math.max(0, 1 - (ey + 0.1) * (ey + 0.1) * 1.15);
      const env = ax * ay;
      if (env <= 0) continue;
      const wx = u * wU * 2.2;
      const wy = v * hU * 8;
      const warp = valueNoise2(wx * 0.7 + t * 0.05, wy * 0.6 - t * 0.03, o.seed + 3) - 0.5;
      const n = fbm2(wx + t * 0.16 + warp * 1.1, wy + warp * 0.8 + t * 0.02, o.seed, 3);
      // tendrils: ridged, stretched along x
      const ridge = 1 - Math.abs(valueNoise2(wx * 0.5 + t * 0.09, wy * 1.7 + warp, o.seed + 9) - 0.5) * 2;
      // the noise decides where the wisp ends (ragged, not a lens outline); the envelope only thins it
      const body = Math.max(0, Math.min(1, (n * 1.2 + ridge * 0.5 - 1.2 + env * 0.8) * 2.2));
      grid[gy * gw + gx] = body * (0.3 + 0.7 * env);
    }
  }
  const buf = new PixelBuffer(W, H);
  const S = PAL.stone;
  for (let y = 0; y < H; y++) {
    const fy = y / CELL;
    const gy = Math.floor(fy);
    const ty = fy - gy;
    for (let x = 0; x < W; x++) {
      const fx = x / CELL;
      const gx = Math.floor(fx);
      const tx = fx - gx;
      const i = gy * gw + gx;
      const d = ((grid[i]! * (1 - tx) + grid[i + 1]! * tx) * (1 - ty) + (grid[i + gw]! * (1 - tx) + grid[i + gw + 1]! * tx) * ty) * dens;
      if (d <= 0.02) continue;
      if (mode === 'alpha') {
        buf.data[y * W + x] = rgba(FOG_RGB[0], FOG_RGB[1], FOG_RGB[2], Math.min(170, Math.round(d * 300)));
      } else if (d * 1.7 > bayer8(x, y)) {
        buf.data[y * W + x] = S[d > 0.42 ? 9 : d > 0.26 ? 8 : d > 0.12 ? 7 : 6]!;
      }
    }
  }
  const sprite: FpSprite = { buf, ox: W >> 1, oy: H >> 1, pxPerUnit: o.pxPerUnit };
  wispCache.set(key, { frame, sprite });
  return sprite;
}

/** Source-over blend of an 'alpha' fog sprite with its origin at (sx, sy); quantize the frame afterwards. */
export function blendFogSprite(dst: PixelBuffer, sprite: FpSprite, sx: number, sy: number, alpha = 1): void {
  const src = sprite.buf;
  const x0 = Math.round(sx) - sprite.ox;
  const y0 = Math.round(sy) - sprite.oy;
  for (let y = 0; y < src.h; y++) {
    const Y = y0 + y;
    if (Y < 0 || Y >= dst.h) continue;
    for (let x = 0; x < src.w; x++) {
      const c = src.data[y * src.w + x]!;
      if (c >>> 24 === 0) continue;
      dst.blend(x0 + x, Y, c, alpha);
    }
  }
}

export interface FogWisp {
  sprite: FpSprite;
  x: number;
  y: number;
  z: number;
}

export interface FogFieldOptions {
  seed: number;
  tMs: number;
  /** world rectangle the wisps wander in */
  area: { x0: number; y0: number; x1: number; y1: number };
  count: number;
  pxPerUnit: number;
  /** height of the wisp centres above the floor (default 0.22: knee-high) and how much they vary (default 0.12) */
  z?: number;
  zSpread?: number;
  mode?: FogMode;
  density?: number;
  /** drift in cells / s (default [0.05, 0.012]) */
  drift?: readonly [number, number];
}

/** A handful of wisps drifting through an area (they wrap around it). */
export function fogWisps(o: FogFieldOptions): FogWisp[] {
  const out: FogWisp[] = [];
  const { x0, y0, x1, y1 } = o.area;
  const w = Math.max(1e-6, x1 - x0);
  const h = Math.max(1e-6, y1 - y0);
  const t = Math.max(0, o.tMs) / 1000;
  const [dx, dy] = o.drift ?? [0.05, 0.012];
  for (let k = 0; k < o.count; k++) {
    const hx = (hash3(k, 1, o.seed) % 10000) / 10000;
    const hy = (hash3(k, 2, o.seed) % 10000) / 10000;
    const sp = 0.6 + (hash3(k, 3, o.seed) % 100) / 120;
    const wrap = (v: number, m: number) => ((v % m) + m) % m;
    out.push({
      sprite: fogWispSprite({ seed: o.seed * 31 + k, tMs: o.tMs + k * 137, pxPerUnit: o.pxPerUnit, mode: o.mode, density: o.density, w: 1.3 + (hash3(k, 4, o.seed) % 100) / 110, h: 0.42 + (hash3(k, 5, o.seed) % 100) / 400 }),
      x: x0 + wrap(hx * w + dx * sp * t, w),
      y: y0 + wrap(hy * h + dy * sp * t, h),
      z: (o.z ?? 0.22) + ((hash3(k, 6, o.seed) % 100) / 100 - 0.5) * (o.zSpread ?? 0.12),
    });
  }
  return out;
}

export interface DustOptions {
  seed: number;
  tMs: number;
  /** the shaft: from `from` (the window, the grate) to `to` (where it lands), world units */
  from: readonly [number, number, number];
  to: readonly [number, number, number];
  /** shaft radius at `from` and at `to` */
  r0: number;
  r1: number;
  count: number;
}

/** Dust motes in a light shaft: slow sinking, wandering, twinkling. FpPoints (not emissive: the shaft lights them). */
export function dustMotes(o: DustOptions): FpPoint[] {
  const out: FpPoint[] = [];
  const t = Math.max(0, o.tMs) / 1000;
  const ax = o.to[0] - o.from[0];
  const ay = o.to[1] - o.from[1];
  const az = o.to[2] - o.from[2];
  const len = Math.hypot(ax, ay, az) || 1;
  const d: [number, number, number] = [ax / len, ay / len, az / len];
  // two axes across the shaft
  const up: [number, number, number] = Math.abs(d[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
  let e1: [number, number, number] = [d[1] * up[2] - d[2] * up[1], d[2] * up[0] - d[0] * up[2], d[0] * up[1] - d[1] * up[0]];
  const l1 = Math.hypot(e1[0], e1[1], e1[2]) || 1;
  e1 = [e1[0] / l1, e1[1] / l1, e1[2] / l1];
  const e2: [number, number, number] = [d[1] * e1[2] - d[2] * e1[1], d[2] * e1[0] - d[0] * e1[2], d[0] * e1[1] - d[1] * e1[0]];
  const B = PAL.bone;
  const S = PAL.stone;
  for (let k = 0; k < o.count; k++) {
    const h1 = (hash3(k, 1, o.seed) % 10000) / 10000;
    const h2 = (hash3(k, 2, o.seed) % 10000) / 10000;
    const h3 = (hash3(k, 3, o.seed) % 10000) / 10000;
    const h4 = (hash3(k, 4, o.seed) % 10000) / 10000;
    // sinks along the shaft very slowly, wraps
    const s = (h1 + t * (0.012 + h4 * 0.02)) % 1;
    const rad = (o.r0 + (o.r1 - o.r0) * s) * Math.sqrt(h2) * 0.95;
    const ang = h3 * Math.PI * 2 + Math.sin(t * (0.2 + h4 * 0.3) + k) * 0.8;
    const wob1 = Math.sin(t * (0.5 + h2) + k * 1.7) * 0.025;
    const wob2 = Math.cos(t * (0.37 + h3) + k * 0.9) * 0.025;
    const c1 = Math.cos(ang) * rad + wob1;
    const c2 = Math.sin(ang) * rad + wob2;
    // twinkle: a mote flashes when it turns its face to the light
    const tw = Math.sin(t * (0.9 + h4 * 1.6) + h1 * 40);
    if (tw < -0.55) continue;
    const edge = rad / Math.max(1e-6, o.r0 + (o.r1 - o.r0) * s);
    const color = tw > 0.8 && edge < 0.7 ? B[7]! : tw > 0.3 ? (edge < 0.6 ? B[6]! : S[10]!) : tw > -0.2 ? S[9]! : S[8]!;
    out.push({
      x: o.from[0] + d[0] * s * len + e1[0] * c1 + e2[0] * c2,
      y: o.from[1] + d[1] * s * len + e1[1] * c1 + e2[1] * c2,
      z: o.from[2] + d[2] * s * len + e1[2] * c1 + e2[2] * c2,
      color,
      size: tw > 0.8 ? 2.6 : 1.6,
    });
  }
  return out;
}
