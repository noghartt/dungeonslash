// Fire (STYLE.md §8): a small cellular fire - a coarse heat field fed at the bottom, averaged upward, cooled as it
// rises and pushed sideways by wind - sampled smoothly at the sprite's native resolution and banded onto the
// `gold` ramp (5-7 core, 2-4 edges, `rust` smoke tips). Flames are emissive FpSprites generated natively at the
// requested pxPerUnit (no resampling), with their fixtures: a pitch torch, a candle, a brazier and the complete
// rest-room campfire (stone ring, logs, fire, rising embers, optional pot on a tripod).
//
// Deterministic and history-free: frame n of a fire depends only on (kind, seed, n) - the heat field is rebuilt
// from the last `rows` cell steps of its hashed source - so any tMs can be asked in any order.
//
//   const s = fireSprite('torch', tMs, RANK_PX_PER_UNIT[1], { seed: 3 });   // FpSprite, origin at the torch foot
//   const l = fireLight('torch', x, y, z, { seed: 3 });                     // matching FpLight (z = torch foot)

import { PixelBuffer } from '../../pixel/buffer';
import { bayer4 } from '../../pixel/dither';
import { LIGHT, flickerAt, type RGB } from '../../pixel/light';
import { MAT, shader } from '../../pixel/materials';
import { INK, PAL } from '../../pixel/palette';
import { outline } from '../../pixel/post';
import { hash3, noise3, smoothNoise, valueNoise2 } from '../../pixel/prng';
import type { FpLight, FpPoint, FpSprite } from '../types';

export type FireKind = 'torch' | 'candle' | 'brazier' | 'campfire';

/** Fire animation rate (frames per second) and cell steps per frame. */
export const FIRE_FPS = 14;
const SUB = 3;

interface FireSpec {
  /** coarse heat grid */
  cols: number;
  rows: number;
  /** flame box in world units */
  w: number;
  h: number;
  /** source strength, turbulence, sway */
  heat: number;
  rough: number;
  sway: number;
  /** cooling per step (higher = shorter flame) */
  cool: number;
  /** how much the edges cool faster than the axis (higher = slimmer, more pointed) */
  taper: number;
  /** share of the height over which the foot narrows to the wick / bed */
  foot: number;
  light: { radius: number; color: RGB; intensity: number; flicker: number; dz: number };
}

const SPEC: Record<FireKind, FireSpec> = {
  torch: { cols: 11, rows: 20, w: 0.13, h: 0.25, heat: 1.25, rough: 0.5, sway: 0.5, cool: 0.026, taper: 0.1, foot: 0.24, light: { radius: 4.2, color: LIGHT.torch, intensity: 1, flicker: 0.16, dz: 0.3 } },
  candle: { cols: 7, rows: 13, w: 0.04, h: 0.08, heat: 1.25, rough: 0.12, sway: 0.3, cool: 0.034, taper: 0.15, foot: 0.34, light: { radius: 1.4, color: LIGHT.candle, intensity: 0.6, flicker: 0.1, dz: 0.13 } },
  brazier: { cols: 19, rows: 18, w: 0.3, h: 0.3, heat: 1.2, rough: 0.9, sway: 0.4, cool: 0.026, taper: 0.1, foot: 0.12, light: { radius: 4.8, color: LIGHT.torch, intensity: 1.05, flicker: 0.2, dz: 0.5 } },
  campfire: { cols: 21, rows: 22, w: 0.36, h: 0.42, heat: 1.3, rough: 0.95, sway: 0.45, cool: 0.02, taper: 0.13, foot: 0.14, light: { radius: 5.5, color: LIGHT.torch, intensity: 1.1, flicker: 0.22, dz: 0.3 } },
};

export interface FireOptions {
  seed?: number;
  /** draw the holder (torch shaft, candle, brazier bowl, logs and stones); false = the bare flame, origin at its base */
  fixture?: boolean;
  /** campfire: a pot hanging from a tripod over the fire */
  pot?: boolean;
  /** steady wind, -1 (left) .. 1 (right) */
  wind?: number;
  /** 0..1 flame strength (the light meter dims fixtures: 1 radiant, ~0.6 shadowy, ~0.3 guttering) */
  level?: number;
}

/** Frame index of a fire at tMs. */
export const fireFrame = (tMs: number): number => Math.floor((Math.max(0, tMs) * FIRE_FPS) / 1000);

// ---- the cellular heat field ------------------------------------------------------------------------------------

interface HeatState {
  step: number;
  a: Float32Array;
  b: Float32Array;
}
const heatCache = new Map<string, HeatState>();

function heatStep(spec: FireSpec, src: Float32Array, dst: Float32Array, s: number, seed: number, wind: number, level: number): void {
  const { cols, rows } = spec;
  const t = s / (FIRE_FPS * SUB);
  // the source row: a hot bed with wandering hot spots
  const cxm = (cols - 1) / 2;
  for (let x = 0; x < cols; x++) {
    const nx = (x - cxm) / (cxm + 0.5);
    const bed = Math.max(0, 1 - nx * nx * 0.9);
    const lick = 0.55 + 0.9 * valueNoise2(x * 0.55 + seed * 3.1, t * 4.6, seed + 1) * spec.rough + (1 - spec.rough) * 0.42;
    dst[(rows - 1) * cols + x] = spec.heat * level * bed * lick;
  }
  // gusts lean the whole flame; higher rows lean more
  const gust = wind * 0.8 + (smoothNoise(t * 1.7, seed + 5) - 0.5) * 2 * spec.sway + (smoothNoise(t * 5.1, seed + 6) - 0.5) * spec.sway * 0.7;
  for (let y = rows - 2; y >= 0; y--) {
    const up = 1 - y / (rows - 1); // 0 at the bed, 1 at the tip
    for (let x = 0; x < cols; x++) {
      const r = hash3(x + y * cols, s, seed);
      // sample the row below, shifted against the gust (so heat drifts with it)
      const pg = Math.abs(gust) * (0.25 + up * 0.75);
      const sh = (r & 1023) / 1023 < pg ? (gust > 0 ? -1 : 1) : 0;
      const xs = x + sh;
      const l = xs - 1 >= 0 && xs - 1 < cols ? src[(y + 1) * cols + xs - 1]! : 0;
      const c = xs >= 0 && xs < cols ? src[(y + 1) * cols + xs]! : 0;
      const rr = xs + 1 >= 0 && xs + 1 < cols ? src[(y + 1) * cols + xs + 1]! : 0;
      const d2 = y + 2 < rows && x >= 0 ? src[(y + 2) * cols + x]! : c;
      const avg = (l + c * 2 + rr + d2) / 5;
      const nx = Math.abs(x - cxm) / (cxm + 0.5);
      // cooling: a base rate, cold streaks that travel up WITH the flame (they carve it into tongues), and the
      // edges cooling faster than the axis (the taper)
      const streak = valueNoise2(x * 0.8 + seed * 1.3, (y + s) * 0.27, seed + 9);
      const cool =
        spec.cool * (0.7 + (((r >>> 10) & 1023) / 1023) * 0.6) +
        spec.rough * 0.24 * Math.max(0, streak - 0.4) * (0.25 + up) +
        spec.taper * nx * nx * (0.4 + up) +
        (1 - level) * 0.03;
      const v = avg - cool;
      dst[y * cols + x] = v > 0 ? v : 0;
    }
  }
}

/** The heat field (cols × rows, row 0 = top, values ~0..1.3) of a fire at animation frame `frame`. */
export function fireHeat(kind: FireKind, frame: number, seed = 1, wind = 0, level = 1): { cols: number; rows: number; heat: Float32Array } {
  const spec = SPEC[kind];
  const key = `${kind}:${seed}:${wind}:${level}`;
  const target = (frame + 1) * SUB;
  let st = heatCache.get(key);
  const n = spec.cols * spec.rows;
  if (!st || st.step > target || target - st.step > spec.rows + 6) {
    st = { step: target - (spec.rows + 6), a: st?.a.fill(0) ?? new Float32Array(n), b: st?.b ?? new Float32Array(n) };
    heatCache.set(key, st);
  }
  while (st.step < target) {
    st.step++;
    heatStep(spec, st.a, st.b, st.step, seed, wind, level);
    const tmp = st.a;
    st.a = st.b;
    st.b = tmp;
  }
  return { cols: spec.cols, rows: spec.rows, heat: st.a };
}

/** Total heat of the field, 0..~1 (drives the light so it breathes with the flame). */
export function fireEnergy(kind: FireKind, tMs: number, seed = 1, level = 1): number {
  const { heat, cols, rows } = fireHeat(kind, fireFrame(tMs), seed, 0, level);
  let s = 0;
  for (let i = 0; i < heat.length; i++) s += heat[i]!;
  return Math.min(1.5, s / (cols * rows * 0.36));
}

const G = PAL.gold;
/** heat -> colour bands (index into this list by threshold) */
const BANDS: readonly { at: number; c: number; smoke?: boolean }[] = [
  { at: 1.0, c: G[7]! },
  { at: 0.8, c: G[6]! },
  { at: 0.6, c: G[5]! },
  { at: 0.43, c: G[4]! },
  { at: 0.3, c: G[3]! },
  { at: 0.2, c: G[2]! },
];

/**
 * Draw the flame of `kind` into `buf` with its base centre at (bx, by) (the flame rises above `by`); marks
 * `emissive` when given. Returns the flame box in pixels.
 */
export function drawFlame(buf: PixelBuffer, emissive: Uint8Array | undefined, kind: FireKind, tMs: number, pxPerUnit: number, bx: number, by: number, o: FireOptions = {}): { w: number; h: number } {
  const spec = SPEC[kind];
  const seed = o.seed ?? 1;
  const level = Math.max(0.15, Math.min(1, o.level ?? 1));
  const { cols, rows, heat } = fireHeat(kind, fireFrame(tMs), seed, o.wind ?? 0, level);
  const W = Math.max(3, Math.round(spec.w * pxPerUnit));
  const H = Math.max(5, Math.round(spec.h * pxPerUnit));
  const x0 = Math.round(bx - W / 2);
  const y0 = by - H;
  const at = (gx: number, gy: number): number => (gx < 0 || gx >= cols || gy < 0 ? 0 : heat[Math.min(rows - 1, gy) * cols + gx]!);
  for (let py = 0; py < H; py++) {
    // heat grid coordinates of this pixel centre
    const fy = ((py + 0.5) / H) * rows - 0.5;
    const gy = Math.floor(fy);
    const ty = fy - gy;
    for (let px = 0; px < W; px++) {
      const fx = ((px + 0.5) / W) * cols - 0.5;
      const gx = Math.floor(fx);
      const tx = fx - gx;
      let v = (at(gx, gy) * (1 - tx) + at(gx + 1, gy) * tx) * (1 - ty) + (at(gx, gy + 1) * (1 - tx) + at(gx + 1, gy + 1) * tx) * ty;
      // the foot of the flame hugs its wick: narrow at the very bottom, full width a fifth of the way up
      const upf = 1 - (py + 0.5) / H;
      if (upf < spec.foot) {
        const half = 0.42 + 0.58 * Math.sqrt(upf / spec.foot);
        const nxp = Math.abs((px + 0.5) / W - 0.5) * 2;
        v *= Math.max(0, Math.min(1, (half - nxp) / 0.22));
      }
      if (v < 0.115) continue;
      const X = x0 + px;
      const Y = y0 + py;
      if (X < 0 || Y < 0 || X >= buf.w || Y >= buf.h) continue;
      let c = 0;
      if (v < 0.2) {
        // the fringe: dark rust smoke where the tips gutter out, a dim ember edge lower down; stippled so it frays
        if (v < 0.15 && bayer4(X, Y) > (v - 0.115) / 0.035) continue;
        c = upf > 0.5 ? PAL.rust[v < 0.155 ? 2 : 3]! : G[1]!;
      } else {
        for (const b of BANDS) {
          if (v >= b.at) {
            c = b.c;
            break;
          }
        }
      }
      buf.data[Y * buf.w + X] = c;
      if (emissive) emissive[Y * buf.w + X] = 1;
    }
  }
  return { w: W, h: H };
}

// ---- fixtures --------------------------------------------------------------------------------------------------

interface Fixture {
  buf: PixelBuffer;
  /** origin (the foot of the prop) and the base of the flame, in buf pixels */
  ox: number;
  oy: number;
  fx: number;
  fy: number;
  /** emissive pixels of the fixture itself (coals, glowing cracks) */
  emissive: Uint8Array;
  /** parts drawn in front of the flame (near logs, stones, the pot) */
  front?: PixelBuffer;
}

const fixtureCache = new Map<string, Fixture>();
const R = PAL.rust;
const ST = PAL.steel;
const S = PAL.stone;
const B = PAL.bone;

function px(v: number, ppu: number, min = 1): number {
  return Math.max(min, Math.round(v * ppu));
}

function torchFixture(ppu: number, bare: boolean): Fixture {
  const spec = SPEC.torch;
  const fw = px(spec.w, ppu, 3);
  const fh = px(spec.h, ppu, 5);
  const shaft = bare ? 0 : px(0.2, ppu, 4);
  const headH = bare ? 0 : px(0.05, ppu, 2);
  const headW = px(0.05, ppu, 3);
  const W = fw + 8;
  const H = fh + shaft + headH + 6;
  const buf = new PixelBuffer(W, H);
  const cx = W >> 1;
  const fy = fh + 3;
  if (!bare) {
    const sw = Math.max(1, px(0.022, ppu));
    // shaft
    g_capsule(buf, cx, fy + headH, cx, fy + headH + shaft - 1, sw / 2 + 0.3, MAT.wood);
    // pitch-soaked rag head, bound with an iron band
    for (let y = 0; y < headH; y++) {
      const wv = Math.round(headW / 2 + (y < headH / 2 ? 0 : -0.6));
      for (let x = -wv; x <= wv; x++) {
        const lit = x < -wv * 0.3;
        buf.set(cx + x, fy + y, (x + y) % 3 === 0 ? S[1]! : lit ? R[3]! : R[1]!);
      }
    }
    buf.hline(cx - Math.round(headW / 2), cx + Math.round(headW / 2), fy + headH, ST[3]!);
    buf.set(cx - Math.round(headW / 2), fy + headH, ST[5]!);
    outline(buf);
  }
  return { buf, ox: cx, oy: bare ? fy : H - 3, fx: cx, fy: fy + (bare ? 0 : 1), emissive: new Uint8Array(W * H) };
}

function g_capsule(buf: PixelBuffer, x0: number, y0: number, x1: number, y1: number, r: number, m: (typeof MAT)[keyof typeof MAT]): void {
  buf.capsule(x0 + 0.5, y0 + 0.5, x1 + 0.5, y1 + 0.5, r, r, shader(m));
}

function candleFixture(ppu: number, bare: boolean): Fixture {
  const spec = SPEC.candle;
  const fw = px(spec.w, ppu, 3);
  const fh = px(spec.h, ppu, 5);
  const bw = bare ? 0 : px(0.034, ppu, 2);
  const bh = bare ? 0 : px(0.1, ppu, 4);
  const W = Math.max(fw, bw + 6) + 6;
  const H = fh + bh + 7;
  const buf = new PixelBuffer(W, H);
  const cx = W >> 1;
  const fy = fh + 3;
  if (!bare) {
    const x0 = cx - Math.floor(bw / 2);
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        const t = bw === 1 ? 0 : x / (bw - 1);
        buf.set(x0 + x, fy + 1 + y, y === 0 ? B[7]! : t < 0.34 ? B[6]! : t < 0.7 ? B[5]! : B[3]!);
      }
    }
    // the melted lip glows a little under the flame; runs of wax down the side; a puddle at the foot
    if (bw >= 3) buf.set(cx, fy + 1, G[6]!);
    const runs = Math.max(1, Math.round(bw / 3));
    for (let k = 0; k < runs; k++) {
      const rx = x0 + ((hash3(k, 3, Math.round(ppu)) % (bw + 1)) | 0) - (k & 1);
      const len = 2 + (hash3(k, 4, Math.round(ppu)) % Math.max(2, Math.round(bh * 0.6)));
      for (let y = 0; y < len; y++) buf.set(rx, fy + 1 + y, y === len - 1 ? B[7]! : B[6]!);
    }
    buf.hline(x0 - 2, x0 + bw + 1, fy + bh + 1, B[4]!);
    buf.hline(x0 - 1, x0 + bw - 1, fy + bh + 1, B[5]!);
    buf.set(x0 - 1, fy + bh, B[5]!);
    // wick
    buf.set(cx, fy, INK);
    outline(buf);
  }
  return { buf, ox: cx, oy: bare ? fy : fy + bh + 2, fx: cx, fy: bare ? fy : fy, emissive: new Uint8Array(W * H) };
}

function brazierFixture(ppu: number, bare: boolean): Fixture {
  const spec = SPEC.brazier;
  const fw = px(spec.w, ppu, 5);
  const fh = px(spec.h, ppu, 6);
  const bowlW = px(0.36, ppu, 7);
  const bowlH = px(0.11, ppu, 3);
  const legH = bare ? 0 : px(0.34, ppu, 5);
  const W = Math.max(fw, bowlW) + 10;
  const H = fh + (bare ? 4 : bowlH + legH + 6);
  const buf = new PixelBuffer(W, H);
  const emissive = new Uint8Array(W * H);
  const cx = W >> 1;
  const fy = fh + 2;
  if (!bare) {
    const top = fy;
    const hw = bowlW / 2;
    // legs: three splayed iron bars with a ring
    const footY = top + bowlH + legH - 1;
    for (const [dx, shade] of [
      [-1, 3],
      [1, 2],
      [0, 1],
    ] as const) {
      const xTop = cx + dx * hw * 0.55;
      const xBot = cx + dx * hw * 0.95;
      buf.line(Math.round(xTop), top + bowlH - 1, Math.round(xBot), footY - (dx === 0 ? 2 : 0), ST[shade]!);
      if (ppu > 110) buf.line(Math.round(xTop) + 1, top + bowlH - 1, Math.round(xBot) + 1, footY - (dx === 0 ? 2 : 0), ST[Math.max(1, shade - 1)]!);
    }
    const ringY = top + bowlH + Math.round(legH * 0.55);
    buf.hline(Math.round(cx - hw * 0.76), Math.round(cx + hw * 0.76), ringY, ST[2]!);
    buf.set(Math.round(cx - hw * 0.76), ringY, ST[4]!);
    // bowl: a hammered iron basin - a lit rolled rim, ribs, a dark belly, rust creeping from the rim and the ribs
    const ribs = Math.max(3, Math.round(bowlW / 14));
    for (let y = 0; y < bowlH; y++) {
      const k = y / Math.max(1, bowlH - 1);
      const rw = Math.round(hw * Math.sqrt(Math.max(0.05, 1 - k * k * 0.82)));
      for (let x = -rw; x <= rw; x++) {
        const t = (x + rw) / Math.max(1, 2 * rw);
        // cylinder-ish shading from the upper left, darker toward the underside
        let lv = (t < 0.12 ? 3 : t < 0.3 ? 4 : t < 0.55 ? 3 : t < 0.8 ? 2 : 1) - (k > 0.6 ? 1 : 0);
        const rib = Math.abs(((t * ribs) % 1) - 0.5) > 0.44;
        if (rib) lv -= 1;
        let c = ST[Math.max(1, lv)]!;
        if (y <= Math.max(1, Math.round(bowlH * 0.16)) - 1) c = y === 0 ? (t < 0.55 ? ST[6]! : ST[4]!) : t < 0.5 ? ST[4]! : ST[3]!;
        else if (valueNoise2((cx + x) / 5, y / 3, 77) > 0.66 - (rib ? 0.1 : 0) - (k < 0.35 ? 0.08 : 0)) c = R[t < 0.5 ? 3 : 2]!;
        if (y === bowlH - 1) c = ST[1]!;
        buf.set(cx + x, top + y, c);
      }
    }
    // coals heaped in the bowl mouth (a low dome), some of them alive
    const cw = Math.round(hw * 0.84);
    for (let x = -cw; x <= cw; x++) {
      const dome = Math.sqrt(Math.max(0, 1 - (x / (cw + 1)) ** 2));
      const hgt = Math.max(1, Math.round(bowlH * 0.38 * dome + (hash3(x >> 1, 5, 9) % 2)));
      for (let y = 0; y < hgt; y++) {
        const hot = hash3(x >> 1, y, 3) % 4;
        const c = hot === 0 ? G[4]! : hot === 1 ? G[2]! : hot === 2 ? R[1]! : S[1]!;
        buf.set(cx + x, top - 1 - y, c);
        if (hot < 2) emissive[(top - 1 - y) * W + cx + x] = 1;
      }
    }
    outline(buf);
  }
  return { buf, ox: cx, oy: bare ? fy : H - 3, fx: cx, fy: bare ? fy : fy - 1, emissive };
}

function campfireFixture(ppu: number, bare: boolean, pot: boolean): Fixture {
  const spec = SPEC.campfire;
  const fw = px(spec.w, ppu, 6);
  const fh = px(spec.h, ppu, 8);
  const ringW = px(0.66, ppu, 12);
  const ringH = Math.max(4, Math.round(ringW * 0.3));
  const tripodH = pot ? px(0.8, ppu, 14) : 0;
  const W = Math.max(ringW, fw) + 12;
  const top = Math.max(fh + px(0.12, ppu, 2), tripodH) + 4;
  const H = top + ringH + 6;
  const buf = new PixelBuffer(W, H);
  const front = new PixelBuffer(W, H);
  const emissive = new Uint8Array(W * H);
  const cx = W >> 1;
  const cy = top + Math.round(ringH * 0.45); // centre of the ring on the floor
  const fy = cy + 1;
  if (bare) return { buf, ox: cx, oy: fy, fx: cx, fy, emissive };
  const rx = ringW / 2;
  const ry = ringH / 2;
  // scorched ground and ash inside the ring
  for (let y = -Math.ceil(ry); y <= Math.ceil(ry); y++) {
    for (let x = -Math.ceil(rx); x <= Math.ceil(rx); x++) {
      const d = Math.hypot(x / (rx * 0.86), y / (ry * 0.86));
      if (d > 1) continue;
      const n = noise3(x, y, 41);
      buf.set(cx + x, cy + y, d < 0.5 ? (n < 0.3 ? S[4]! : S[2]!) : n < 0.25 ? S[3]! : S[1]!);
    }
  }
  // ring of stones: back half first (behind the fire), front half goes in `front`
  const stones = Math.max(8, Math.round(ringW / Math.max(4, px(0.085, ppu, 3))));
  for (let k = 0; k < stones; k++) {
    const a = (k / stones) * Math.PI * 2 + 0.2;
    const sx = cx + Math.cos(a) * rx * 0.95;
    const sy = cy + Math.sin(a) * ry * 0.95;
    const sw = px(0.05, ppu, 2) + (hash3(k, 1, 5) % Math.max(1, px(0.025, ppu)));
    const sh = Math.max(2, Math.round(sw * 0.72));
    const dst = Math.sin(a) > 0.05 ? front : buf;
    const base = 5 + (hash3(k, 2, 5) % 2);
    dst.fillEllipse(Math.round(sx - sw), Math.round(sy - sh), sw * 2, sh * 2, (X, Y) => {
      const lx = (X + 0.5 - sx) / sw;
      const ly = (Y + 0.5 - sy) / sh;
      // lit from the fire side (toward the ring centre) and from above
      const s = -(lx * Math.cos(a) + ly * Math.sin(a)) * 0.6 - ly * 0.55;
      return S[Math.max(3, Math.min(8, Math.round(base + s * 2.4)))]!;
    });
  }
  // logs: a teepee of three split logs leaning to the centre, charred, with glowing cracks
  const logLen = px(0.27, ppu, 6);
  const logR = Math.max(1, px(0.026, ppu));
  const logs: readonly (readonly [number, number, boolean])[] = [
    [-0.95, -0.25, false],
    [0.9, -0.3, false],
    [-0.45, 0.55, true],
    [0.55, 0.5, true],
  ];
  logs.forEach(([ux, uy, isFront], k) => {
    const dst = isFront ? front : buf;
    const x0 = cx + ux * logLen * 0.95;
    const y0 = cy + uy * ry * 0.9 + (isFront ? 1 : 0);
    const x1 = cx - ux * logLen * 0.12;
    const y1 = cy - Math.round(logLen * 0.34) + (isFront ? 2 : 0);
    dst.capsule(x0, y0, x1, y1, logR + 0.4, logR, (s, t, X, Y) => {
      // bark at the outer end, char toward the fire, ember cracks
      const crack = t > 0.35 && hash3(X >> 1, Y, 13 + k) % 7 === 0;
      if (crack) {
        emissive[Y * W + X] = 1;
        return t > 0.7 ? G[5]! : G[3]!;
      }
      if (t > 0.72) return s > 0.2 ? S[2]! : S[1]!;
      if (t > 0.45) return s > 0.3 ? R[2]! : R[1]!;
      return s > 0.35 ? R[4]! : s > -0.2 ? R[3]! : R[2]!;
    });
    // the cut end
    dst.fillCircle(Math.round(x0), Math.round(y0), Math.max(1, logR - 0.2), R[5]!);
    if (logR >= 2) dst.set(Math.round(x0), Math.round(y0), R[3]!);
  });
  // glowing bed under the flame
  for (let x = -Math.round(fw * 0.42); x <= Math.round(fw * 0.42); x++) {
    const hh = 1 + (hash3(x, 2, 19) % Math.max(1, Math.round(ry * 0.5)));
    for (let y = 0; y < hh; y++) {
      const hot = hash3(x, y, 21) % 4;
      const Y = cy + 1 - y;
      buf.set(cx + x, Y, hot === 0 ? G[5]! : hot === 1 ? G[3]! : hot === 2 ? G[2]! : R[1]!);
      if (hot !== 3) emissive[Y * W + cx + x] = 1;
    }
  }
  if (pot) {
    // tripod: two near poles and a far one, meeting above the fire; a chain; a sooty pot with a lit lip
    const apexY = cy - tripodH + 3;
    const spread = rx * 0.98;
    const pole = (x0: number, y0: number, c: number, c2: number, dst: PixelBuffer) => {
      dst.line(Math.round(x0), Math.round(y0), cx, apexY, c);
      if (ppu > 100) dst.line(Math.round(x0) + 1, Math.round(y0), cx + 1, apexY, c2);
    };
    pole(cx + spread * 0.2, cy - ry * 0.9, R[1]!, R[0]!, buf);
    pole(cx - spread, cy + ry * 0.5, R[4]!, R[2]!, front);
    pole(cx + spread, cy + ry * 0.5, R[3]!, R[1]!, front);
    front.fillRect(cx - 1, apexY - 1, 3, 2, R[2]!);
    const potW = px(0.2, ppu, 5);
    const potH = px(0.13, ppu, 4);
    const potY = cy - Math.round(fh * 0.86) - potH;
    for (let y = apexY + 1; y < potY - 1; y++) front.set(cx, y, (y & 1) === 0 ? ST[4]! : ST[2]!);
    // bail
    front.strokeEllipse(cx - Math.round(potW * 0.42), potY - Math.max(2, Math.round(potH * 0.5)), Math.round(potW * 0.84), Math.max(4, potH), ST[3]!);
    for (let y = 0; y < potH; y++) {
      const k = y / Math.max(1, potH - 1);
      const rw = Math.round((potW / 2) * (0.82 + 0.18 * Math.sin(k * Math.PI)) * (k > 0.8 ? 0.86 : 1));
      for (let x = -rw; x <= rw; x++) {
        const t = (x + rw) / Math.max(1, rw * 2);
        // soot-black iron; the belly glows faintly from the fire beneath
        let c = y === 0 ? (t < 0.6 ? ST[5]! : ST[3]!) : t < 0.18 ? ST[4]! : t < 0.55 ? ST[2]! : ST[1]!;
        if (y >= potH - 2 && t > 0.2 && t < 0.8) c = y === potH - 1 ? R[4]! : R[2]!;
        front.set(cx + x, potY + y, c);
      }
    }
    front.hline(cx - Math.round(potW / 2) - 1, cx + Math.round(potW / 2) + 1, potY, ST[4]!);
  }
  outline(buf);
  // the front layer gets its outline only against empty space, so it does not ink the flame behind it
  const fo = front.clone();
  outline(fo);
  for (let i = 0; i < fo.data.length; i++) {
    if (fo.data[i] === INK && front.data[i] === 0 && buf.data[i] !== 0 && buf.data[i] !== INK) fo.data[i] = INK;
  }
  return { buf, ox: cx, oy: cy + Math.round(ry) + 1, fx: cx, fy, emissive, front: fo };
}

function fixtureOf(kind: FireKind, ppu: number, bare: boolean, pot: boolean): Fixture {
  const key = `${kind}:${ppu.toFixed(2)}:${bare ? 1 : 0}:${pot ? 1 : 0}`;
  let f = fixtureCache.get(key);
  if (!f) {
    f = kind === 'torch' ? torchFixture(ppu, bare) : kind === 'candle' ? candleFixture(ppu, bare) : kind === 'brazier' ? brazierFixture(ppu, bare) : campfireFixture(ppu, bare, pot);
    fixtureCache.set(key, f);
  }
  return f;
}

/** Where the flame's base sits relative to the sprite origin, in world units ([right, up]). */
export function fireFlameOffset(kind: FireKind, pxPerUnit: number, o: FireOptions = {}): [number, number] {
  const f = fixtureOf(kind, pxPerUnit, o.fixture === false, !!o.pot);
  return [(f.fx - f.ox) / pxPerUnit, (f.oy - f.fy) / pxPerUnit];
}

const spriteCache = new Map<string, { frame: number; sprite: FpSprite }>();

/**
 * The fire of `kind` at time tMs as an emissive billboard, generated at `pxPerUnit` (use RANK_PX_PER_UNIT[r] for
 * a fire standing at rank distance r so it draws 1:1). Origin: the foot of the prop (the base of the flame with
 * `fixture: false`). The last frame per (kind, scale, options) is cached.
 */
export function fireSprite(kind: FireKind, tMs: number, pxPerUnit: number, o: FireOptions = {}): FpSprite {
  const bare = o.fixture === false;
  const frame = fireFrame(tMs);
  const key = `${kind}:${pxPerUnit.toFixed(2)}:${o.seed ?? 1}:${bare ? 1 : 0}:${o.pot ? 1 : 0}:${o.wind ?? 0}:${o.level ?? 1}`;
  const hit = spriteCache.get(key);
  if (hit && hit.frame === frame) return hit.sprite;
  const fx = fixtureOf(kind, pxPerUnit, bare, !!o.pot);
  const buf = fx.buf.clone();
  const emissive = fx.emissive.slice();
  const ft = (frame * 1000) / FIRE_FPS;
  drawFlame(buf, emissive, kind, ft, pxPerUnit, fx.fx, fx.fy, o);
  if (kind === 'campfire' || kind === 'brazier') drawSpriteEmbers(buf, emissive, kind, frame, pxPerUnit, fx.fx, fx.fy, o.seed ?? 1);
  if (fx.front) {
    for (let i = 0; i < buf.data.length; i++) {
      const c = fx.front.data[i]!;
      if (c >>> 24) {
        buf.data[i] = c;
        emissive[i] = 0;
      }
    }
  }
  const sprite: FpSprite = { buf, ox: fx.ox, oy: fx.oy, pxPerUnit, emissive };
  spriteCache.set(key, { frame, sprite });
  return sprite;
}

/** Embers baked into the sprite: a few bright motes rising and guttering above the flame (stateless in time). */
function drawSpriteEmbers(buf: PixelBuffer, emissive: Uint8Array, kind: FireKind, frame: number, ppu: number, bx: number, by: number, seed: number): void {
  const spec = SPEC[kind];
  const n = kind === 'campfire' ? 9 : 5;
  const t = frame / FIRE_FPS;
  const top = spec.h * 1.75 * ppu;
  for (let k = 0; k < n; k++) {
    const period = 1.1 + (hash3(k, 1, seed) % 100) / 70;
    const ph = t / period + (hash3(k, 2, seed) % 100) / 100;
    const cyc = Math.floor(ph);
    const f = ph - cyc;
    const x0 = ((hash3(k, cyc, seed + 3) % 1000) / 1000 - 0.5) * spec.w * 0.7 * ppu;
    const drift = ((hash3(k, cyc, seed + 4) % 1000) / 1000 - 0.5) * spec.w * 0.9 * ppu;
    const x = Math.round(bx + x0 + drift * f + Math.sin(f * 9 + k) * 0.012 * ppu);
    const y = Math.round(by - spec.h * 0.35 * ppu - f * (top - spec.h * 0.35 * ppu));
    if (f > 0.8 && (hash3(k, frame, 5) & 1) === 0) continue;
    if (x < 0 || y < 0 || x >= buf.w || y >= buf.h) continue;
    const c = f < 0.3 ? G[6]! : f < 0.6 ? G[5]! : f < 0.85 ? G[4]! : G[3]!;
    const i = y * buf.w + x;
    if (buf.data[i]! >>> 24 && emissive[i]) continue; // inside the flame
    buf.data[i] = c;
    emissive[i] = 1;
    if (ppu > 150 && f < 0.5 && y + 1 < buf.h) {
      buf.data[i + buf.w] = G[4]!;
      emissive[i + buf.w] = 1;
    }
  }
}

/**
 * Embers of a fire as world particles (drawn z-buffered by the renderer, so they pass behind and in front of
 * things): stateless in time. (x, y, z) = the base of the flame.
 */
export function fireEmbers(kind: FireKind, x: number, y: number, z: number, tMs: number, seed = 1, count?: number): FpPoint[] {
  const spec = SPEC[kind];
  const n = count ?? (kind === 'campfire' ? 14 : kind === 'brazier' ? 8 : kind === 'torch' ? 3 : 0);
  const out: FpPoint[] = [];
  const t = Math.max(0, tMs) / 1000;
  for (let k = 0; k < n; k++) {
    const period = 1.3 + (hash3(k, 1, seed) % 100) / 60;
    const ph = t / period + (hash3(k, 2, seed) % 100) / 100;
    const cyc = Math.floor(ph);
    const f = ph - cyc;
    const a = ((hash3(k, cyc, seed + 3) % 1000) / 1000) * Math.PI * 2;
    const r0 = ((hash3(k, cyc, seed + 4) % 1000) / 1000) * spec.w * 0.35;
    const dr = spec.w * (0.3 + f * 0.9) * (0.5 + (hash3(k, cyc, seed + 5) % 100) / 100);
    const wob = Math.sin(f * 7 + k * 1.3) * 0.02;
    const lv = f < 0.25 ? 7 : f < 0.5 ? 6 : f < 0.75 ? 5 : f < 0.9 ? 4 : 3;
    if (f > 0.8 && (hash3(k, Math.floor(t * 10), 5) & 1) === 0) continue;
    out.push({
      x: x + Math.cos(a) * (r0 + dr * f) + wob,
      y: y + Math.sin(a) * (r0 + dr * f) - wob,
      z: z + spec.h * (0.4 + f * 2.4 * (0.6 + (hash3(k, cyc, seed + 6) % 100) / 160)),
      color: G[lv]!,
      size: 2.4,
      emissive: true,
    });
  }
  return out;
}

/**
 * The light of a fire standing with its foot (sprite origin) at (x, y, z). With `tMs` the intensity follows the
 * flame's own energy and flicker (and `flicker` is 0: already applied); without it the light carries
 * `flicker` + `seed` for the renderer to animate.
 */
export function fireLight(kind: FireKind, x: number, y: number, z: number, o: { tMs?: number; seed?: number; level?: number } = {}): FpLight {
  const l = SPEC[kind].light;
  const level = Math.max(0, Math.min(1, o.level ?? 1));
  const seed = o.seed ?? 1;
  const base: FpLight = { x, y, z: z + l.dz, radius: l.radius * (0.45 + 0.55 * level), color: l.color, intensity: l.intensity * (0.4 + 0.6 * level), flicker: l.flicker, seed };
  if (o.tMs === undefined) return base;
  const e = fireEnergy(kind, o.tMs, seed, Math.max(0.15, level));
  const k = (0.8 + 0.2 * Math.min(1.2, e)) * flickerAt(o.tMs, seed, l.flicker);
  return { ...base, intensity: base.intensity! * k, radius: base.radius * (0.94 + 0.06 * k), flicker: 0 };
}

/** World size of a fire's flame box and coarse grid (for layout and tests). */
export function fireSpec(kind: FireKind): { w: number; h: number; cols: number; rows: number } {
  const s = SPEC[kind];
  return { w: s.w, h: s.h, cols: s.cols, rows: s.rows };
}
