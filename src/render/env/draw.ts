// Shared drawing helpers for environments: skull sprites, masonry, arches, candles, sconces, flames, banners,
// cages, chains, cobwebs, bone piles, perspective floors, fog fields, light shafts and dust motes.
//
// Generalized from the style frame (src/render/pixel/styleframe/ossuary.ts). Everything is DOM-free and seeded;
// environments have no outlines (ART_DIRECTION.md §5), props do (they are drawn in props/).

import { PixelBuffer } from '../pixel/buffer';
import { bayer4, bayer8 } from '../pixel/dither';
import { INK, PAL, ramp, type RampName } from '../pixel/palette';
import { fbm2, hash3, noise3, prng, smoothNoise, valueNoise2 } from '../pixel/prng';
import { parseSprite } from '../pixel/sprite';
import { osc, stepTime } from '../pixel/rig';
import type { LightMap } from '../pixel/light';
import { ROOM_H, ROOM_W, STAGE, floorRowY, floorX } from './stage';

export const S = PAL.stone;
export const B = PAL.bone;
export const R = PAL.rust;
export const G = PAL.gold;
export const T = PAL.teal;
export const ST = PAL.steel;
export const BL = PAL.blood;
export const V = PAL.violet;
export const SK = PAL.sick;
export const FL = PAL.flesh;

// ---- skulls ----------------------------------------------------------------------------------------------------

const SKULL_LEGEND = { w: B[7]!, B: B[6]!, b: B[5]!, m: B[4]!, d: B[3]!, x: S[0]!, n: S[1]!, c: B[3]! };

/** Small front-view skulls (7 px). */
export const SKULLS = [
  `
  .bBBBb.
  bBwBBBb
  bxxBxxm
  bxxbxxm
  mbbnbbd
  .dmmmd.
  ..d.d..
  `,
  `
  .bBBBb.
  bBwBxBb
  bxxBxxm
  mxxbxxm
  .mbnbd.
  ..ddd..
  `,
  `
  ..bBBb.
  .bBwBBb
  .xxbxxm
  .xxbxxd
  .mbnbd.
  ..mdm..
  `,
].map((rows) => parseSprite(rows, SKULL_LEGEND));

/** Medium skulls (10 px) for the battle framing's bone courses. */
export const SKULLS_M = [
  `
  ..bBBBBb..
  .bBwwBBBb.
  bBwBBBBBbm
  bBBBBBBbbm
  bxxxBBxxxm
  bxxxbbxxxd
  mbbbnnbbbd
  .mbbnnbbd.
  ..dmBmBd..
  ..d.d.d...
  `,
  `
  ..bBBBBb..
  .bBwBcBBb.
  bBwBBcBBbm
  bBBBBBcbbm
  bxxxBBxxxm
  bxxxbbxxxd
  mbbbnnbbbd
  .mbbnnbbd.
  ..dmmmmd..
  `,
  `
  ...bBBBb..
  ..bBwBBBb.
  .bBBBBBbbm
  .xxxBBxxxm
  .xxxbbxxxd
  .bbbnnbbbd
  ..mbnnbbd.
  ..dmBmBd..
  ...d.d.d..
  `,
].map((rows) => parseSprite(rows, SKULL_LEGEND));

/** Jawless skull with an open, screaming jaw hanging below (choir of teeth, rat nests). */
export const SKULL_JAW = parseSprite(
  `
  ..bBBBBb..
  .bBwwBBBb.
  bBwBBBBBbm
  bxxxBBxxxm
  bxxxbbxxxd
  mbbbnnbbbd
  .mbxxxxbd.
  .dBxxxxmd.
  .dBxxxxmd.
  ..dmBmmd..
  `,
  SKULL_LEGEND,
);

export const SKULL_BIG = parseSprite(
  `
  ...bBBBBb...
  .bBBwwBBBbb.
  bBBwBBBBBbbm
  bBBBBBBBbbbm
  bxxxBBBxxxbm
  bxxxbBbxxxmd
  bbxbbnbbxbmd
  .mbbbnnbbmd.
  ..dmBmBmBd..
  ..d.d.d.d...
  `,
  SKULL_LEGEND,
);

/** Blit map: push bone colours `n` steps darker (old, dusty bone deeper in the wall). */
export function dimBone(n: number): (c: number) => number {
  return (c) => {
    const i = B.indexOf(c);
    return i >= 0 ? ramp('bone', i - n) : c;
  };
}

/** Blit map: recolour any ramp colour onto `to` at the same index offset by `shift`. */
export function toRamp(to: RampName, shift = 0): (c: number) => number {
  return (c) => {
    for (const name of ['bone', 'stone', 'rust', 'blood', 'flesh', 'steel'] as const) {
      const i = PAL[name].indexOf(c);
      if (i >= 0) return c === INK ? c : ramp(to, Math.round((i / Math.max(1, PAL[name].length - 1)) * (PAL[to].length - 1)) + shift);
    }
    return c;
  };
}

/** Index of a colour on its ramp (bone/stone/blood/rust), or -1. */
export function rampIndex(c: number): number {
  for (const name of ['bone', 'stone', 'blood', 'rust', 'flesh', 'steel', 'gold', 'teal', 'violet', 'sick'] as const) {
    const i = PAL[name].indexOf(c);
    if (i >= 0) return i;
  }
  return -1;
}

// ---- geometry --------------------------------------------------------------------------------------------------

/** Inside a pointed (two-centred) arch [xa, xb) that springs at `spring`; ratio ~0.56–0.65 of the span. */
export function pointedArch(x: number, y: number, xa: number, xb: number, spring: number, ratio: number): boolean {
  if (y >= spring) return x >= xa && x < xb;
  const r = (xb - xa) * ratio;
  return (x + 0.5 - (xa + r)) ** 2 + (y + 0.5 - spring) ** 2 < r * r && (x + 0.5 - (xb - r)) ** 2 + (y + 0.5 - spring) ** 2 < r * r;
}

/** Inside a round arch [xa, xb) springing at `spring`. */
export function roundArch(x: number, y: number, xa: number, xb: number, spring: number): boolean {
  if (y >= spring) return x >= xa && x < xb;
  const r = (xb - xa) / 2;
  return (x + 0.5 - (xa + r)) ** 2 + (y + 0.5 - spring) ** 2 < r * r;
}

/** Fill a pointed-arch opening with a colour function (y from its apex down to `bottom`). */
export function fillPointed(g: PixelBuffer, xa: number, xb: number, spring: number, bottom: number, ratio: number, f: (x: number, y: number) => number): void {
  const top = Math.floor(spring - (xb - xa) * Math.sqrt(Math.max(0, ratio * ratio - (ratio - 0.5) ** 2)) - 1);
  for (let y = Math.max(0, top); y < bottom; y++) for (let x = xa; x < xb; x++) if (pointedArch(x, y, xa, xb, spring, ratio)) g.plot(x, y, f(x, y));
}

/** Apex y of a pointed arch. */
export function archApex(xa: number, xb: number, spring: number, ratio: number): number {
  const r = (xb - xa) * ratio;
  const half = (xb - xa) / 2;
  return spring - Math.sqrt(Math.max(0, r * r - (r - half) ** 2));
}

/**
 * Moulded archivolt around a pointed opening: voussoirs with joints, a lit inner edge and a dark outer moulding.
 * `band` px wide. Draws only outside the opening.
 */
export function archivolt(g: PixelBuffer, xa: number, xb: number, spring: number, ratio: number, band: number, k: number, rampName: RampName = 'stone', base = 5, seed = 3): void {
  const r = (xb - xa) * ratio;
  const c1 = xa + r;
  const c2 = xb - r;
  const apex = archApex(xa, xb, spring, ratio);
  for (let y = Math.max(0, Math.floor(apex - band - 2)); y <= spring; y++) {
    for (let x = xa - band - 2; x < xb + band + 2; x++) {
      if (pointedArch(x, y, xa, xb, spring, ratio)) continue;
      const cx = x < (xa + xb) / 2 ? c1 : c2;
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - spring) - r;
      if (d < 0 || d > band) continue;
      if (y === spring && (x < xa - band || x >= xb + band)) continue;
      const a = Math.atan2(y - spring, x - cx);
      const joint = Math.abs((((a * 12 * k) % 1) + 1) % 1 - 0.5) > 0.45;
      const dd = d / k;
      let c: number;
      if (dd < 1.2) c = ramp(rampName, base + 2);
      else if (dd < 2.5) c = ramp(rampName, base + 1);
      else if (d > band - 1.5) c = ramp(rampName, Math.max(1, base - 3));
      else if (d > band - 3.5 && d < band - 2.5) c = ramp(rampName, base - 2);
      else c = joint ? ramp(rampName, base - 3) : ramp(rampName, base + (noise3(Math.floor(a * 12 * k), 1, seed) - 0.5) * 1.4 + (bayer4(x, y) - 0.5) * 0.6);
      g.set(x, y, c);
    }
  }
}

// ---- stone -----------------------------------------------------------------------------------------------------

/** Ashlar masonry tone at (x, y): running bond blocks, dark joints, lit top edge, wear under half a step. */
export function masonry(x: number, y: number, seed: number, base: number, k: number, rampName: RampName = 'stone', blockW = 22, blockH = 9): number {
  const bh = Math.max(3, Math.round(blockH * k));
  const bw = Math.max(4, Math.round(blockW * k));
  const row = Math.floor(y / bh);
  const off = (((row * Math.round(13 * k)) % bw) + bw) % bw;
  const col = Math.floor((x + off) / bw);
  const bx = (((x + off) % bw) + bw) % bw;
  const by = ((y % bh) + bh) % bh;
  if (by === 0 || bx === 0) return ramp(rampName, Math.max(1, base - 2.2));
  const tone = base + (noise3(col, row, seed) - 0.5) * 1.4 + (valueNoise2(x / (4 * k), y / (3 * k), seed) - 0.5) * 0.9;
  if (by === 1) return ramp(rampName, tone + 1);
  return ramp(rampName, tone + (bayer4(x, y) - 0.5) * 0.8);
}

/** Cracks running down a wall from (x, y): a dark jagged line with a lit lip on its left. */
export function crack(g: PixelBuffer, x: number, y: number, len: number, seed: number, dark = S[1]!, lip = S[6]!): void {
  const rng = prng(seed);
  let cx = x;
  let cy = y;
  for (let i = 0; i < len; i++) {
    g.set(Math.round(cx), Math.round(cy), dark);
    if (rng.chance(0.5)) g.set(Math.round(cx) - 1, Math.round(cy), lip);
    cx += rng.jitter(0.9);
    cy += 1;
    if (rng.chance(0.08)) {
      // a branch
      let bx = cx;
      let by = cy;
      const dir = rng.chance(0.5) ? 1 : -1;
      for (let j = 0; j < rng.int(3, 8); j++) {
        bx += dir * rng.range(0.4, 1.2);
        by += rng.range(0.2, 1);
        g.set(Math.round(bx), Math.round(by), dark);
      }
    }
  }
}

/** Cobweb in a corner: radial threads + sagging rings, `stone[7]`, thin (a back-layer detail). */
export function cobweb(g: PixelBuffer, x: number, y: number, size: number, corner: 'tl' | 'tr', seed: number, col = S[6]!): void {
  const sx = corner === 'tl' ? 1 : -1;
  const rng = prng(seed);
  const spokes = 5;
  const ends: [number, number][] = [];
  for (let i = 0; i < spokes; i++) {
    const a = (i / (spokes - 1)) * (Math.PI / 2);
    const len = size * rng.range(0.75, 1.05);
    const ex = x + sx * Math.cos(a) * len;
    const ey = y + Math.sin(a) * len;
    ends.push([ex, ey]);
    g.line(x, y, Math.round(ex), Math.round(ey), col);
  }
  for (const f of [0.35, 0.62, 0.88]) {
    for (let i = 0; i + 1 < spokes; i++) {
      const a = ends[i]!;
      const b = ends[i + 1]!;
      const ax = x + (a[0] - x) * f;
      const ay = y + (a[1] - y) * f;
      const bx = x + (b[0] - x) * f;
      const by = y + (b[1] - y) * f;
      // sag toward the corner's opposite
      const mx = (ax + bx) / 2 - sx * 1.5 * f;
      const my = (ay + by) / 2 + 1.5 * f;
      g.line(Math.round(ax), Math.round(ay), Math.round(mx), Math.round(my), col);
      g.line(Math.round(mx), Math.round(my), Math.round(bx), Math.round(by), col);
    }
  }
  // a dangling strand
  const [dx, dy] = ends[2]!;
  g.vline(Math.round(dx), Math.round(dy), Math.round(dy) + rng.int(3, 9), col);
}

// ---- floors ----------------------------------------------------------------------------------------------------

export interface FloorTile {
  /** row index from the wall (0 = farthest) */
  r: number;
  /** world X of the tile's left edge */
  X: number;
  /** stable per-tile hash */
  seed: number;
  y0: number;
  y1: number;
}

/**
 * Perspective floor from the wall foot to below the screen: rows that grow toward the viewer, tiles `tileW` world
 * units wide in running bond (or grid). `fill(x, y, tile)` colours each tile; `mortar` the far edge and left seam,
 * `lip` (optional) the near edge highlight. Returns the floor mask (1 = floor pixel).
 */
export function perspectiveFloor(
  g: PixelBuffer,
  tileW: number,
  fill: (x: number, y: number, t: FloorTile) => number,
  opts: { mortar?: number | ((t: FloorTile) => number); lip?: (t: FloorTile) => number; bond?: boolean; rowStep?: number; seams?: boolean } = {},
): void {
  const zNear = (STAGE.wallY - STAGE.horizon) / (ROOM_H + 8 - STAGE.horizon);
  const rows: number[] = [];
  const step = opts.rowStep ?? 0.085;
  for (let z = 1; z > zNear; z -= step * z) rows.push(z);
  rows.push(zNear - 0.05);
  const bond = opts.bond ?? true;
  for (let r = 0; r + 1 < rows.length; r++) {
    const zf = rows[r]!;
    const zn = rows[r + 1]!;
    const y0 = Math.round(floorRowY(zf));
    const y1 = Math.round(floorRowY(zn));
    const off = bond ? (r % 2) * (tileW / 2) + ((r * 7) % 11) : 0;
    for (let X = -1100 + off; X < 1100; X += tileW) {
      const tile: FloorTile = { r, X, seed: hash3(r, Math.round(X), 3), y0, y1 };
      const a: [number, number] = [floorX(X, zf), y0];
      const b: [number, number] = [floorX(X + tileW, zf), y0];
      const c: [number, number] = [floorX(X + tileW, zn), y1];
      const d: [number, number] = [floorX(X, zn), y1];
      if (Math.max(a[0], d[0]) < -2 && Math.max(b[0], c[0]) < -2) continue;
      if (Math.min(a[0], d[0]) > ROOM_W + 2) continue;
      g.fillPolygon([a, b, c, d], (x, y) => fill(x, y, tile));
      const m = opts.mortar === undefined ? S[2]! : typeof opts.mortar === 'number' ? opts.mortar : opts.mortar(tile);
      g.line(Math.round(a[0]), y0, Math.round(b[0]), y0, m);
      if (opts.lip) g.line(Math.round(d[0]), y1 - 1, Math.round(c[0]), y1 - 1, opts.lip(tile));
      if (opts.seams !== false) g.line(Math.round(a[0]), y0, Math.round(d[0]), y1, m);
    }
  }
}

/** Dithered soft shadow cast by the wall onto the floor just below the wall foot. */
export function wallFootShadow(g: PixelBuffer, x0 = 0, x1 = ROOM_W, depth = 12, col = S[1]!): void {
  for (let y = STAGE.wallY; y < STAGE.wallY + depth; y++) {
    for (let x = x0; x < x1; x++) if ((y - STAGE.wallY) / depth < bayer4(x, y) * 0.9) g.set(x, y, col);
  }
}

/** Cracks across a floor tile. */
export function floorCrack(g: PixelBuffer, x: number, y0: number, y1: number, seed: number, col = S[2]!): void {
  const rng = prng(seed);
  let cx = x;
  let cy = y0 + 1;
  while (cy < y1 - 1) {
    const nx = cx + rng.jitter(2.2);
    const ny = cy + 1 + rng.int(0, 1);
    g.line(Math.round(cx), Math.round(cy), Math.round(nx), Math.round(ny), col);
    cx = nx;
    cy = ny;
  }
}

/** Scattered floor debris: stone chips, bone shards, the odd skull (dimmed). */
export function debris(g: PixelBuffer, seed: number, count: number, opts: { skulls?: boolean; bones?: boolean; x0?: number; x1?: number } = {}): void {
  const rng = prng(seed);
  const k = STAGE.k;
  const { skulls = true, bones = true, x0 = 20, x1 = 620 } = opts;
  for (let i = 0; i < count; i++) {
    const x = rng.int(x0, x1);
    const y = rng.int(STAGE.wallY + 6, ROOM_H - 4);
    const r = rng.next();
    if (r < 0.4 || !bones) {
      g.set(x, y, S[6]!);
      g.set(x + 1, y, S[3]!);
      g.set(x, y + 1, S[2]!);
      g.set(x + 1, y + 1, S[2]!);
    } else if (r < 0.8) {
      const len = Math.round(rng.int(4, 8) * k);
      const dy = rng.int(-1, 1);
      g.line(x, y, x + len, y + dy, B[4]!);
      g.line(x, y + 1, x + len, y + dy + 1, B[2]!);
      g.set(x - 1, y, B[5]!);
      g.set(x + len + 1, y + dy, B[5]!);
    } else if (r > 0.92 && skulls && y > STAGE.wallY + 14) {
      g.blit(SKULLS_M[rng.int(0, SKULLS_M.length - 1)]!, x, y - 8, { map: dimBone(1) });
    }
  }
}

// ---- props of the walls ----------------------------------------------------------------------------------------

export interface Spot {
  x: number;
  y: number;
}

function candleShape(g: PixelBuffer, x: number, baseY: number, h: number, wide: boolean, seed: number, wax: RampName = 'bone'): void {
  const rng = prng(seed);
  const w = wide ? 3 : 2;
  const W = PAL[wax];
  const hi = wax === 'bone' ? 6 : 5;
  g.fillRect(x, baseY - h, w, h, (px, py) => (px === x ? W[hi]! : px === x + w - 1 && wide ? W[hi - 3]! : py > baseY - 3 ? W[hi - 3]! : W[hi - 2]!));
  if (rng.chance(0.7)) g.vline(x - 1, baseY - h + 2, baseY - h + 2 + rng.int(1, 4), W[hi - 1]!);
  if (rng.chance(0.5)) g.vline(x + w, baseY - h + 1, baseY - h + 1 + rng.int(1, 3), W[hi - 2]!);
  g.set(x + Math.floor(w / 2), baseY - h - 1, S[1]!);
}

/** A cluster of `n` candles with a wax puddle; pushes each flame position to `flames`. */
export function candleCluster(g: PixelBuffer, cx: number, baseY: number, n: number, seed: number, flames: Spot[], opts: { wax?: RampName; tall?: number } = {}): void {
  const rng = prng(seed);
  const pitch = 6;
  const W = PAL[opts.wax ?? 'bone'];
  const lo = opts.wax === 'blood' ? 3 : 3;
  g.fillEllipse(cx - n * (pitch / 2) - 2, baseY - 2, n * pitch + 5, 5, W[lo]!);
  g.hline(cx - n * (pitch / 2), cx + n * (pitch / 2) + 1, baseY - 2, W[lo + 1]!);
  for (let i = 0; i < n; i++) {
    const x = cx - n * (pitch / 2) + i * pitch + rng.int(0, 1);
    const h = Math.round(rng.int(4, 11) * STAGE.k * (opts.tall ?? 1));
    candleShape(g, x, baseY - rng.int(0, 1), h, true, seed + i, opts.wax ?? 'bone');
    flames.push({ x: x + 1, y: baseY - h - 3 });
  }
}

/** Wrought-iron wall bracket with a pitch torch; (x, y) = flame base. */
export function sconce(g: PixelBuffer, x: number, y: number): void {
  const k = STAGE.k;
  const arm = Math.round(12 * k);
  g.line(x - 2, y + arm + 4, x, y + 5, ST[3]!);
  g.line(x + 2, y + arm + 4, x, y + 5, ST[2]!);
  g.fillRect(x - 3, y + arm + 4, 7, 2, ST[3]!);
  g.set(x - 3, y + arm + 4, ST[5]!);
  const tw = 6;
  const th = Math.round(7 * k);
  g.fillRect(x - tw / 2, y, tw, th, (px, py) => (py < y + 3 ? R[1]! : px === x - tw / 2 ? R[4]! : R[3]!));
  g.hline(x - tw / 2 - 1, x + tw / 2, y + 2, ST[2]!);
  g.hline(x - tw / 2 - 1, x + tw / 2, y + th - 2, ST[2]!);
}

/** Free-standing iron brazier on three legs; (x, baseY) = feet; returns the flame base. */
export function brazier(g: PixelBuffer, x: number, baseY: number, h = 40, bowl: 'iron' | 'bone' = 'iron'): Spot {
  const top = baseY - h;
  // legs
  g.line(x - 9, baseY, x - 3, top + 8, ST[3]!);
  g.line(x + 9, baseY, x + 3, top + 8, ST[2]!);
  g.line(x, baseY - 2, x, top + 8, ST[2]!);
  g.hline(x - 6, x + 6, baseY - Math.round(h * 0.4), ST[3]!);
  g.set(x - 9, baseY, ST[5]!);
  // bowl
  const bw = 22;
  for (let j = 0; j < 8; j++) {
    const w = Math.round(bw / 2 - j * 0.9);
    for (let i = -w; i <= w; i++) {
      let c = i < -w + 3 ? ST[5]! : i > w - 3 ? ST[2]! : ST[3]!;
      if (bowl === 'bone') c = i < -w + 3 ? B[4]! : i > w - 3 ? B[2]! : B[3]!;
      if (j === 0) c = bowl === 'bone' ? B[5]! : ST[6]!;
      g.set(x + i, top + j, c);
    }
  }
  if (bowl === 'bone') {
    for (let i = -8; i <= 6; i += 7) g.blit(SKULLS[(i + 8) % 3]!, x + i, top + 1, { map: dimBone(1) });
  } else {
    for (let i = -9; i <= 9; i += 3) g.set(x + i, top + 3, ST[1]!);
  }
  // coals
  g.hline(x - 9, x + 9, top - 1, R[2]!);
  g.hline(x - 7, x + 7, top - 2, R[1]!);
  return { x, y: top - 2 };
}

/** Teardrop flame (10 fps); size 1 = candle, 3–5 = torch/brazier. Pure emissive gold. */
export function drawFlame(g: PixelBuffer, x: number, y: number, size: number, t: number, seed: number, palette: 'fire' | 'ghost' | 'blood' = 'fire'): void {
  const f = Math.floor(stepTime(t, 10) / 100);
  const h = Math.round(size * 3 + 2 + (noise3(f, seed, 1) < 0.5 ? 1 : 0));
  const lean = Math.round((noise3(f, seed, 2) - 0.5) * size);
  const P = palette === 'ghost' ? T : palette === 'blood' ? BL : G;
  const [c4, c5, c6, c7] = palette === 'ghost' ? [P[4]!, P[5]!, P[6]!, P[7]!] : palette === 'blood' ? [P[4]!, P[5]!, P[6]!, P[7]!] : [P[4]!, P[5]!, P[6]!, P[7]!];
  for (let i = 0; i < h; i++) {
    const k = i / h;
    const w = Math.max(0, Math.round(size * (1 - k) * 1.2 + (k < 0.3 ? 0.5 : 0)));
    const cx = x + Math.round(lean * k);
    for (let dx = -w; dx <= w; dx++) {
      const edge = Math.abs(dx) === w;
      const c = k > 0.75 || edge ? c4 : k > 0.45 ? c5 : Math.abs(dx) <= w / 2 ? c7 : c6;
      g.set(cx + dx, y - i, c);
    }
  }
  if (size > 1) g.set(x, y + 1, P[3]!);
}

/** Dithered glow ring around a flame (after lighting). */
export function halo(g: PixelBuffer, x: number, y: number, r: number, inner = G[4]!, outer = G[2]!): void {
  for (let yy = y - r; yy <= y + r; yy++) {
    for (let xx = x - r; xx <= x + r; xx++) {
      const d = Math.hypot(xx - x, (yy - y) * 1.2) / r;
      if (d > 1) continue;
      if ((1 - d) * 0.55 > bayer4(xx, yy)) g.set(xx, yy, d < 0.45 ? inner : outer);
    }
  }
}

/** Rising embers above a fire. */
export function embers(g: PixelBuffer, x: number, y: number, t: number, seed: number, n = 6, rise = 46): void {
  for (let i = 0; i < n; i++) {
    const life = 1600;
    const ph = noise3(i, seed, 5) * life;
    const k = ((t + ph) % life) / life;
    const ex = x + Math.sin(k * 7 + i) * 4 * k + (noise3(i, seed, 6) - 0.5) * 6;
    const ey = y - 4 - k * rise;
    if (k > 0.85 && bayer4(i, Math.floor(t / 80)) < 0.5) continue;
    g.set(Math.round(ex), Math.round(ey), k < 0.3 ? G[7]! : k < 0.6 ? G[5]! : G[3]!);
  }
}

/** Hanging gibbet cage with a slumped corpse, swaying (drawn in the albedo, lit with the room). */
export function cage(g: PixelBuffer, cx: number, top: number, chain: number, t: number, ph = 0, occupant: 'corpse' | 'skeleton' | 'empty' = 'corpse'): void {
  const sway = Math.round(osc(stepTime(t, 6), 5200, 2, ph));
  const y0 = top + chain;
  const x = cx + sway;
  g.line(cx, top, x, y0 - 6, ST[2]!);
  g.line(cx + 1, top, x + 1, y0 - 6, ST[1]!);
  for (let k = 0; k < chain - 6; k += 3) g.set(cx + Math.round((sway * k) / Math.max(1, chain - 6)), top + k, ST[4]!);
  const w = 22;
  const h = 34;
  if (occupant !== 'empty') {
    g.fillEllipse(x - 4, y0 + 4, 9, 9, B[4]!);
    g.set(x - 2, y0 + 7, S[0]!);
    g.set(x + 1, y0 + 7, S[0]!);
    if (occupant === 'corpse') g.fillRect(x - 5, y0 + 13, 10, 12, (px, py) => ((px + py) % 3 === 0 ? FL[1]! : R[2]!));
    else for (let r = 0; r < 5; r++) g.hline(x - 4, x + 3, y0 + 14 + r * 2, B[3 + (r % 2)]!);
    g.line(x - 5, y0 + 14, x - 8, y0 + 26, B[4]!);
    g.line(x + 4, y0 + 14, x + 6, y0 + 30, B[3]!);
    g.line(x - 2, y0 + 25, x - 3, y0 + h + 6, B[4]!);
    g.line(x + 2, y0 + 25, x + 3, y0 + h + 9, B[3]!);
  }
  g.strokeEllipse(x - w / 2, y0 - 8, w, 10, ST[3]!);
  for (let i = 0; i <= 5; i++) {
    const bx = x - w / 2 + Math.round((i * (w - 1)) / 5);
    g.vline(bx, y0 - 3, y0 + h, i === 0 ? ST[4]! : ST[2]!);
  }
  g.hline(x - w / 2, x + w / 2 - 1, y0 + h, ST[3]!);
  g.hline(x - w / 2, x + w / 2 - 1, y0 + 14, ST[2]!);
  g.set(x - 1, y0 - 9, ST[5]!);
}

export type BannerStyle = 'eye' | 'crimson' | 'flayed' | 'skull';

/** Tattered banner hanging from an iron rod, swaying. `eye`: crimson with the gold-thread eye sigil. */
export function banner(g: PixelBuffer, x: number, top: number, len: number, w: number, t: number, ph: number, style: BannerStyle = 'eye'): void {
  g.hline(x - 3, x + w + 2, top, ST[2]!);
  g.set(x - 3, top, ST[4]!);
  g.set(x + w + 2, top, ST[4]!);
  const sway = osc(stepTime(t, 8), 3800, 2, ph);
  const cloth = style === 'flayed' ? FL : BL;
  const [c0, c1, c2, c3] = style === 'flayed' ? [cloth[1]!, cloth[3]!, cloth[2]!, cloth[4]!] : [cloth[1]!, cloth[3]!, cloth[2]!, cloth[4]!];
  for (let y = 1; y < len + 8; y++) {
    const k = y / len;
    const off = Math.round(sway * k * k);
    for (let i = 0; i < w; i++) {
      const tail = len + 7 - Math.abs(((i + 2) % 6) - 3) * 3 - (noise3(i, 3, ph * 10) < 0.3 ? 2 : 0);
      if (y > tail) continue;
      if (y > len - 4 && noise3(i, y, 77) < 0.15) continue;
      const fold = i % 4;
      let c = fold === 0 ? c0 : fold === 1 ? c1 : c2;
      if (i === 0 || i === w - 1) c = c0;
      if (y < 3) c = c3;
      if (style === 'flayed') {
        // stretched hide: stitches and old blood
        if (i === Math.floor(w / 3) && y % 3 === 0) c = BL[2]!;
        if (noise3(i >> 1, y >> 1, 5) < 0.12) c = BL[3]!;
      }
      g.set(x + i + off, top + y, c);
    }
  }
  const cx = x + Math.floor(w / 2);
  const cy = top + 16;
  const off = Math.round(sway * (16 / len) ** 2);
  if (style === 'eye') {
    g.strokeEllipse(cx - 5 + off, cy - 5, 11, 11, G[2]!);
    g.hline(cx - 3 + off, cx + 3 + off, cy - 1, B[4]!);
    g.hline(cx - 3 + off, cx + 3 + off, cy + 1, B[4]!);
    g.set(cx - 4 + off, cy, B[4]!);
    g.set(cx + 4 + off, cy, B[4]!);
    g.fillRect(cx - 1 + off, cy - 1, 3, 3, B[5]!);
    g.set(cx + off, cy, INK);
    g.vline(cx + off, cy + 6, cy + 12, G[2]!);
  } else if (style === 'skull') {
    g.blit(SKULLS_M[0]!, cx - 5 + off, cy - 5, { map: dimBone(1) });
    g.line(cx - 6 + off, cy + 7, cx + 5 + off, cy + 12, B[3]!);
    g.line(cx + 5 + off, cy + 7, cx - 6 + off, cy + 12, B[3]!);
  } else if (style === 'flayed') {
    // a blood sigil daubed on the hide: a ring pierced by a vertical stroke
    g.strokeEllipse(cx - 5 + off, cy - 4, 11, 11, BL[3]!);
    g.vline(cx + off, cy - 7, cy + 12, BL[3]!);
    g.hline(cx - 3 + off, cx + 3 + off, cy + 1, BL[4]!);
  } else {
    // crimson cathedral: gilt chalice
    g.fillRect(cx - 3 + off, cy - 3, 7, 3, G[3]!);
    g.hline(cx - 3 + off, cx + 3 + off, cy - 3, G[4]!);
    g.vline(cx + off, cy, cy + 4, G[2]!);
    g.hline(cx - 2 + off, cx + 2 + off, cy + 5, G[3]!);
    g.set(cx + off, cy - 2, BL[5]!);
  }
}

/** A hanging chain in the back layers (lit with the room), with a hook or nothing at the end. */
export function backChain(g: PixelBuffer, x: number, y0: number, len: number, t: number, ph: number, end: 'hook' | 'none' | 'meat' = 'hook'): void {
  const sway = osc(stepTime(t, 8), 4600, 1.5, ph);
  for (let y = 0; y < len; y++) {
    const xx = Math.round(x + (sway * y) / len);
    if (Math.floor(y / 3) % 2) g.set(xx, y0 + y, ST[3]!);
    else {
      g.set(xx - 1, y0 + y, ST[2]!);
      g.set(xx + 1, y0 + y, ST[1]!);
      if (y % 3 === 1) g.set(xx, y0 + y, ST[5]!);
    }
  }
  const hx = Math.round(x + sway);
  const hy = y0 + len;
  if (end === 'hook') {
    g.line(hx, hy, hx, hy + 6, ST[4]!);
    g.line(hx, hy + 6, hx - 3, hy + 9, ST[4]!);
    g.line(hx - 3, hy + 9, hx - 5, hy + 6, ST[3]!);
    g.set(hx - 5, hy + 5, ST[6]!);
  } else if (end === 'meat') {
    g.line(hx, hy, hx, hy + 4, ST[4]!);
    g.fillEllipse(hx - 5, hy + 3, 10, 18, (px, py) => (px < hx - 2 ? FL[3]! : (px + py) % 4 === 0 ? BL[4]! : BL[3]!));
    g.vline(hx - 1, hy + 6, hy + 18, B[4]!);
    g.set(hx + 1, hy + 21, BL[3]!);
  }
}

/** Pile of bones and skulls (dimmed back-layer prop). */
export function bonePile(g: PixelBuffer, cx: number, baseY: number, w: number, h: number, seed: number, dim = 0): void {
  const rng = prng(seed);
  for (let y = baseY - h; y <= baseY; y++) {
    for (let x = Math.floor(cx - w / 2); x <= cx + w / 2; x++) {
      const dx = (x - cx) / (w / 2);
      const dy = (baseY - y) / h;
      if (dx * dx + dy * dy * 1.1 > 1 + (noise3(x, y, seed) - 0.5) * 0.3) continue;
      g.set(x, y, ramp('bone', 1.5 + dy * 1.8 - dim + (bayer4(x, y) - 0.5)));
    }
  }
  for (let i = 0; i < w * 0.7; i++) {
    const x = cx + rng.jitter(w / 2 - 3);
    const top = baseY - h * Math.sqrt(Math.max(0, 1 - ((x - cx) / (w / 2)) ** 2));
    const y = rng.range(top + 2, baseY - 1);
    const a = rng.jitter(0.8);
    const len = rng.int(5, 10) * STAGE.k;
    const x2 = x + Math.cos(a) * len;
    const y2 = y + Math.sin(a) * len * 0.5;
    g.line(Math.round(x), Math.round(y), Math.round(x2), Math.round(y2), ramp('bone', (rng.chance(0.5) ? 5 : 4) - dim));
    g.set(Math.round(x2), Math.round(y2), ramp('bone', 6 - dim));
  }
  for (let i = 0; i < w / 6; i++) {
    const x = cx + rng.jitter(w / 2 - 6);
    const top = baseY - h * Math.sqrt(Math.max(0, 1 - ((x - cx) / (w / 2)) ** 2));
    g.blit(SKULLS_M[rng.int(0, SKULLS_M.length - 1)]!, Math.round(x) - 5, Math.round(rng.range(top - 3, baseY - 9)), { map: dimBone(dim) });
  }
}

// ---- dynamic overlays ------------------------------------------------------------------------------------------

const FOG_W = 1024;

export interface FogField {
  top: number;
  a: Float32Array;
  b: Float32Array;
}
const fogFields = new Map<number, FogField>();

/** Two x-tileable noise fields for drifting fog bands (shared by every room; built once). */
export function fogField(seed = 71): FogField {
  let f = fogFields.get(seed);
  if (f) return f;
  const k = STAGE.k;
  const top = Math.round(STAGE.wallY - 34 * k);
  const rows = ROOM_H - top;
  const a = new Float32Array(FOG_W * rows);
  const b = new Float32Array(FOG_W * rows);
  for (let r = 0; r < rows; r++) {
    for (let x = 0; x < FOG_W; x++) {
      const w = x / FOG_W;
      const y = top + r;
      a[r * FOG_W + x] = fbm2(x / (46 * k), y / (9 * k), seed, 3) * (1 - w) + fbm2((x - FOG_W) / (46 * k), y / (9 * k), seed, 3) * w;
      b[r * FOG_W + x] = fbm2(x / (38 * k), y / (7 * k), seed + 1, 2) * (1 - w) + fbm2((x - FOG_W) / (38 * k), y / (7 * k), seed + 1, 2) * w;
    }
  }
  fogFields.set(seed, (f = { top, a, b }));
  return f;
}

export interface FogSpec {
  /** colour blended into the albedo (lit with the frame afterwards) */
  color: number;
  /** strength 0..1 of the band at the wall foot (drawn behind actors) */
  back: number;
  /** strength 0..1 of the band over the floor in front of the actors */
  front: number;
  /** max blend alpha */
  maxAlpha: number;
}

/**
 * Lit fog (ART_DIRECTION.md §6: the one translucent exception): the `back` band hugs the wall foot (before actors),
 * the `front` band rolls over the floor at the actors' feet (after them).
 */
export function drawFog(g: PixelBuffer, spec: FogSpec, t: number, layer: 'back' | 'front', seed = 71): void {
  const { top, a: fa, b: fb } = fogField(seed);
  const d1 = Math.floor(t * 0.008);
  const d2 = Math.floor(t * 0.011);
  const k = STAGE.k;
  const s = layer === 'back' ? spec.back : spec.front;
  if (s <= 0) return;
  const cr = spec.color & 255;
  const cg = (spec.color >>> 8) & 255;
  const cb = (spec.color >>> 16) & 255;
  const data = g.data;
  const W = g.w;
  const o1 = ((d1 % FOG_W) + FOG_W) % FOG_W;
  const o2 = (((-d2) % FOG_W) + FOG_W) % FOG_W;
  for (let y = top; y < ROOM_H; y++) {
    const band1 = layer === 'back' ? Math.max(0, 1 - Math.abs(y - (STAGE.wallY + 2)) / (30 * k)) * s : 0;
    const band2 = layer === 'front' ? Math.max(0, 1 - Math.abs(y - (STAGE.floorY + 16 * k)) / (22 * k)) * 0.7 * s : 0;
    if (band1 + band2 <= 0.01) continue;
    const row = (y - top) * FOG_W;
    const k1 = band1 * 1.8;
    const k2 = band2 * 1.6;
    for (let x = 0; x < ROOM_W; x++) {
      let d = 0;
      if (k1 > 0) d += k1 * (fa[row + ((x + o1) % FOG_W)]! - 0.35);
      if (k2 > 0) d += k2 * (fb[row + ((x + o2) % FOG_W)]! - 0.4);
      if (d <= 0) continue;
      // translucent, then lit and palette-clamped with the frame: soft banded wisps rather than stipple
      const a = Math.min(spec.maxAlpha, d * 0.9);
      const i = y * W + x;
      const c = data[i]!;
      if (c >>> 24 !== 255) {
        g.blend(x, y, spec.color, a);
        continue;
      }
      const ia = 1 - a;
      data[i] = (0xff000000 | (((((c >>> 16) & 255) * ia + cb * a) | 0) << 16) | (((((c >>> 8) & 255) * ia + cg * a) | 0) << 8) | (((c & 255) * ia + cr * a) | 0)) >>> 0;
    }
  }
}

export interface Shaft {
  x0: number;
  y0: number;
  /** x shift per y */
  slope: number;
  /** half width at the top */
  w0: number;
  /** half width growth per y */
  spread: number;
  /** y where it fades out (default floor line + 8) */
  end?: number;
  /** stipple strength (default 0.42) */
  strength?: number;
  tint: 'moon' | 'blood' | 'violet' | 'ghost' | 'gold';
}

/** Volumetric light shaft (stippled, after lighting); passes behind actors (`occ` mask). */
export function drawShaft(g: PixelBuffer, s: Shaft, t: number, occ?: Uint8Array): void {
  const end = s.end ?? STAGE.floorY + 8;
  const P = s.tint === 'moon' ? [T[2]!, T[3]!, T[5]!] : s.tint === 'blood' ? [BL[2]!, BL[4]!, BL[6]!] : s.tint === 'violet' ? [V[2]!, V[4]!, V[6]!] : s.tint === 'ghost' ? [T[3]!, T[5]!, T[7]!] : [G[2]!, G[4]!, G[6]!];
  const str = s.strength ?? 0.42;
  for (let y = Math.max(0, Math.floor(s.y0)); y < end && y < ROOM_H; y++) {
    const cx = s.x0 + (y - s.y0) * s.slope;
    const half = s.w0 + (y - s.y0) * s.spread;
    for (let x = Math.floor(cx - half); x <= cx + half; x++) {
      if (x < 0 || x >= ROOM_W) continue;
      const k = 1 - Math.abs(x - cx) / half;
      const fall = Math.min(1, (y - s.y0) / 30) * (1 - (y - s.y0) / (end - s.y0));
      const flick = 0.85 + 0.15 * smoothNoise(t / 700 + x / 30, 4);
      if (k * fall * str * flick <= bayer8(x, y)) continue;
      if (occ && occ[y * ROOM_W + x]) continue;
      const c = g.get(x, y);
      const lum = (c & 255) + ((c >>> 8) & 255) + ((c >>> 16) & 255);
      g.set(x, y, lum < 120 ? P[0]! : lum < 260 ? P[1]! : P[2]!);
    }
  }
}

/** Dust motes drifting through the light: drawn after lighting where the light map is bright enough. */
export function drawMotes(g: PixelBuffer, lm: LightMap, t: number, seed = 91, n = 90): void {
  const rng = prng(seed);
  for (let i = 0; i < n; i++) {
    const x0 = rng.range(0, ROOM_W);
    const y0 = rng.range(40, ROOM_H - 20);
    const sp = rng.range(0.002, 0.006);
    const ph = rng.range(0, 1000);
    const x = (x0 + t * sp * 3 + Math.sin((t + ph) / 900) * 6 + ROOM_W) % ROOM_W;
    const y = y0 - ((t * sp) % 40) + Math.cos((t + ph) / 1300) * 4;
    const [r, gg, b] = lm.at(x, y);
    const l = (r + gg + b) / 3;
    if (l < 0.45) continue;
    g.set(Math.round(x), Math.round(y), l > 0.8 ? B[6]! : r > b ? G[3]! : T[4]!);
  }
}

/** Mark the opaque pixels of a sprite blitted at (x, y) in a 640×360 mask. */
export function occlude(mask: Uint8Array, buf: PixelBuffer, x: number, y: number): void {
  x = Math.round(x);
  y = Math.round(y);
  for (let j = 0; j < buf.h; j++) {
    const ty = y + j;
    if (ty < 0 || ty >= ROOM_H) continue;
    for (let i = 0; i < buf.w; i++) {
      const tx = x + i;
      if (tx >= 0 && tx < ROOM_W && buf.data[j * buf.w + i]! >>> 24) mask[ty * ROOM_W + tx] = 1;
    }
  }
}

/** Dithered contact shadow (an ellipse of ink) under something standing on the floor. */
export function contactShadow(g: PixelBuffer, cx: number, cy: number, w: number, h = 3): void {
  for (let y = -h; y <= h; y++) {
    for (let x = -w; x <= w; x++) {
      const d = (x / w) ** 2 + (y / h) ** 2;
      if (d < 1 && 1 - d > bayer4(cx + x, cy + y) * 0.8) g.set(cx + x, cy + y, S[0]!);
    }
  }
}

// ---- foreground (drawn after lighting: ink silhouettes with a rim from the light map) -------------------------

export type RimFn = (x: number, y: number) => number;

/** Rim colour picker from the light map: warm rims where the light behind is hot, cold where it is moonlit. */
export function rimFrom(lm: LightMap, warm: RampName = 'rust'): RimFn {
  const W = PAL[warm];
  return (x, y) => {
    const [r, , b] = lm.at(x, y);
    if (b > r * 1.15 && b > 0.45) return b > 0.8 ? T[3]! : S[3]!;
    return r > 0.95 ? W[3]! : r > 0.55 ? W[2]! : r > 0.28 ? S[2]! : S[1]!;
  };
}

/** A broken column silhouette from the screen's left or right edge. */
export function fgColumn(g: PixelBuffer, side: 'left' | 'right', width: number, topY: number, rim: RimFn, seed: number): void {
  const k = STAGE.k;
  const snapTop = (u: number) => topY + Math.round(noise3(u >> 2, 0, seed) * 14) + (u > width - 12 ? Math.round((u - (width - 12)) * 1.6) : 0);
  for (let u = 0; u < width + 6; u++) {
    const x = side === 'left' ? u : ROOM_W - 1 - u;
    for (let y = snapTop(u); y < ROOM_H; y++) {
      const edge = width + Math.round(Math.sin(y / 23) * 1.5) + (y > ROOM_H - 70 ? Math.round((y - ROOM_H + 70) * 0.35) : 0);
      if (u >= edge) continue;
      const lx = side === 'left' ? x + 6 : x - 6;
      let c: number = INK;
      if (u === edge - 1 || y === snapTop(u)) c = rim(lx, y - 2);
      else if (u === edge - 2 && bayer4(x, y) < 0.5) c = rim(lx, y) === R[3]! ? R[1]! : S[1]!;
      else if (y % Math.round(18 * k) === 0 && u < edge - 3) c = S[1]!;
      else if (u === Math.round(9 * k) || u === Math.round(20 * k)) c = S[1]!;
      g.set(x, y, c);
    }
  }
}

/** Rubble mounds along the bottom edge (ink with a rim on top). */
export function fgRubble(g: PixelBuffer, rim: RimFn, seed: number, left = 24, right = 0.2, rightStart = 530): void {
  const k = STAGE.k;
  for (let x = 0; x < ROOM_W; x++) {
    const hL = Math.max(0, left * k - x * 0.12) + fbm2(x / 9, 0, seed) * 10 - 4;
    const hR = Math.max(0, (x - rightStart) * right) + fbm2(x / 8, 3, seed + 1) * 9 - 4;
    const h = Math.max(hL, hR, 0);
    for (let y = ROOM_H - Math.round(h); y < ROOM_H; y++) g.set(x, y, y === ROOM_H - Math.round(h) ? rim(x, y - 8) : INK);
  }
}

/** Ink silhouette of a sprite with a rim where its light-facing pixels are bright. */
export function fgSprite(g: PixelBuffer, src: PixelBuffer, x: number, y: number, rim: RimFn, threshold = 5): void {
  g.blit(src, x, y, { map: (c, px, py) => (rampIndex(c) > threshold ? rim(px, py - 10) : INK) });
}

/** Hanging foreground chains (ink, rim-lit links), with hooks or bone bundles. */
export function fgChains(g: PixelBuffer, chains: readonly (readonly [number, number, number, 'hook' | 'bones' | 'none'])[], rim: RimFn, t: number): void {
  for (const [cx, len, ph, end] of chains) {
    const sway = osc(stepTime(t, 8), 4300, 2, ph);
    for (let y = 0; y < len; y++) {
      const x = Math.round(cx + (sway * y) / len);
      if (Math.floor(y / 3) % 2) g.set(x, y, INK);
      else {
        g.set(x - 1, y, INK);
        g.set(x + 1, y, INK);
        g.set(x, y, y % 3 === 1 ? rim(x - 3, y) : INK);
      }
    }
    const hx = Math.round(cx + sway);
    if (end === 'hook') {
      g.line(hx, len, hx, len + 7, INK);
      g.line(hx, len + 7, hx - 4, len + 10, INK);
      g.line(hx - 4, len + 10, hx - 6, len + 6, INK);
      g.set(hx + 1, len + 3, rim(hx - 4, len + 3));
    } else if (end === 'bones') {
      for (let q = 0; q < 4; q++) g.line(hx - 4 + q * 2, len - 1 + (q % 2), hx - 2 + q * 2, len + 9 + (q % 2), INK);
      g.set(hx - 3, len + 1, rim(hx - 6, len));
      g.set(hx + 1, len + 2, rim(hx - 6, len));
    }
  }
}

/** Foreground hanging drapery / curtain edge from the top corner (ink with a crimson rim). */
export function fgCurtain(g: PixelBuffer, side: 'left' | 'right', width: number, depth: number, rim: RimFn, t: number, seed: number): void {
  const sway = osc(stepTime(t, 8), 5200, 1.5, seed);
  for (let y = 0; y < depth + 30; y++) {
    const k = y / depth;
    const w = Math.round(width * (1 - k * 0.55) + Math.sin(y / 11 + seed) * 3 + sway * k);
    const fold = (u: number) => Math.sin((u + y * 0.1) / 5) > 0.75;
    if (y > depth + noise3(0, seed, 3) * 30) break;
    for (let u = 0; u < w; u++) {
      const x = side === 'left' ? u : ROOM_W - 1 - u;
      let c: number = INK;
      if (u === w - 1) c = rim(side === 'left' ? x + 4 : x - 4, y) === INK ? INK : BL[1]!;
      else if (fold(u) && u > 2) c = BL[0]!;
      g.set(x, y, c);
    }
  }
}

/** A gibbet cage hanging in the foreground from the top edge (ink, rim-lit bars, a dangling arm). */
export function fgCage(g: PixelBuffer, cx: number, chain: number, rim: RimFn, t: number, ph = 0): void {
  const sway = Math.round(osc(stepTime(t, 6), 5600, 2, ph));
  const x = cx + sway;
  for (let y = 0; y < chain; y++) {
    const xx = Math.round(cx + (sway * y) / chain);
    g.set(xx, y, INK);
    g.set(xx + 1, y, Math.floor(y / 3) % 2 ? INK : rim(xx - 4, y));
  }
  const w = 34;
  const h = 52;
  const y0 = chain;
  g.fillEllipse(x - w / 2, y0 - 6, w, 12, INK);
  for (let i = 0; i <= 7; i++) {
    const bx = x - w / 2 + Math.round((i * (w - 1)) / 7);
    g.vline(bx, y0, y0 + h, INK);
    g.vline(bx + 1, y0, y0 + h, INK);
    if (i < 3) for (let y = y0 + 2; y < y0 + h; y += 2) g.set(bx, y, rim(bx - 6, y));
  }
  g.fillRect(x - w / 2, y0 + h, w + 1, 3, INK);
  g.hline(x - w / 2, x + w / 2, y0 + 20, INK);
  // what is left inside: a slumped shape and an arm through the bars
  g.fillEllipse(x - 8, y0 + 18, 16, 30, INK);
  g.line(x - 12, y0 + 30, x - 24, y0 + 56, INK);
  g.line(x - 11, y0 + 30, x - 23, y0 + 56, INK);
  g.set(x - 24, y0 + 57, rim(x - 30, y0 + 56));
}

/** A heap of bones and skulls in a bottom corner of the frame (ink with rim-lit tops). */
export function fgBonePile(g: PixelBuffer, side: 'left' | 'right', rim: RimFn, seed: number): void {
  const rng = prng(seed);
  const w = 150;
  for (let u = 0; u < w; u++) {
    const x = side === 'left' ? u : ROOM_W - 1 - u;
    const h = Math.round(Math.max(0, 70 * Math.cos((u / w) * Math.PI * 0.5)) + fbm2(u / 7, 0, seed) * 12 - 4);
    for (let y = ROOM_H - h; y < ROOM_H; y++) g.set(x, y, y === ROOM_H - h ? rim(x, y - 6) : INK);
  }
  for (let i = 0; i < 9; i++) {
    const u = rng.int(6, w - 30);
    const x = side === 'left' ? u : ROOM_W - 1 - u - 12;
    const top = ROOM_H - Math.round(70 * Math.cos((u / w) * Math.PI * 0.5));
    fgSprite(g, SKULL_BIG, x, top - 4 + rng.int(0, 10), rim);
  }
  for (let i = 0; i < 6; i++) {
    const u = rng.int(10, w - 20);
    const x = side === 'left' ? u : ROOM_W - 1 - u;
    const top = ROOM_H - Math.round(70 * Math.cos((u / w) * Math.PI * 0.5)) + 6;
    const a = rng.range(-2.6, -0.4);
    const ex = Math.round(x + Math.cos(a) * 22);
    const ey = Math.round(top + Math.sin(a) * 14);
    g.line(x, top, ex, ey, INK);
    g.line(x, top + 1, ex, ey + 1, INK);
    g.fillRect(ex - 2, ey - 1, 4, 3, INK);
    g.set(ex - 1, ey - 2, rim(ex - 4, ey - 4));
  }
}

/** A tall iron candelabrum in the foreground (ink, its candle flames still burning: emissive gold). */
export function fgCandelabrum(g: PixelBuffer, x: number, rim: RimFn, t: number): void {
  const top = 120;
  g.fillRect(x - 1, top, 4, ROOM_H - top, INK);
  g.fillPolygon(
    [
      [x - 16, ROOM_H],
      [x + 1, ROOM_H - 30],
      [x + 18, ROOM_H],
    ],
    () => INK,
  );
  for (let y = top + 8; y < ROOM_H - 30; y += 46) g.fillEllipse(x - 4, y, 10, 6, INK);
  for (let i = -2; i <= 2; i++) {
    const cx = x + 1 + i * 11;
    const cy = top - 4 - (i === 0 ? 8 : Math.abs(i) === 1 ? 3 : 0);
    g.line(x + 1, top + 10, cx, cy + 6, INK);
    g.fillRect(cx - 3, cy + 5, 7, 2, INK);
    g.fillRect(cx - 1, cy - 6, 4, 11, INK);
    g.set(cx - 1, cy - 4, rim(cx - 4, cy));
    drawFlame(g, cx + 1, cy - 8, 1, t, 90 + i);
  }
  g.vline(x - 1, top, ROOM_H - 30, rim(x - 6, top + 40));
}

/** A great censer swinging on its chain in the foreground, trailing smoke (ink, a coal glowing through). */
export function fgCenser(g: PixelBuffer, x: number, len: number, rim: RimFn, t: number, ph = 0): void {
  const a = osc(stepTime(t, 10), 4200, 0.18, ph);
  const px = Math.round(x + Math.sin(a) * len);
  const py = Math.round(Math.cos(a) * len);
  for (let k = 0; k < len; k++) {
    const cx = Math.round(x + (Math.sin(a) * len * k) / len);
    const cy = Math.round((py * k) / len);
    g.set(cx, cy, INK);
    if (Math.floor(k / 3) % 2) g.set(cx + 1, cy, rim(cx - 4, cy));
  }
  g.fillEllipse(px - 12, py, 24, 22, INK);
  g.fillPolygon([[px - 8, py + 2], [px, py - 10], [px + 8, py + 2]], () => INK);
  for (const [dx, dy] of [
    [-5, 8],
    [0, 12],
    [5, 8],
  ] as const) {
    g.set(px + dx, py + dy, G[5]!);
    g.set(px + dx, py + dy + 1, G[4]!);
  }
  g.set(px - 9, py + 6, rim(px - 14, py + 4));
  g.set(px - 10, py + 9, rim(px - 14, py + 8));
  for (let i = 0; i < 30; i++) {
    const sx = px + Math.round(Math.sin(i * 0.45 + t / 600) * (i * 0.4));
    const sy = py - 4 - i * 3;
    if (sy < 0) break;
    if (bayer4(sx, sy) < 0.55 - i / 60) g.set(sx, sy, S[2]!);
  }
}

/** Seeded helper: integer jitter around a value. */
export function jit(rng: ReturnType<typeof prng>, v: number, a: number): number {
  return Math.round(v + rng.jitter(a));
}

/** Clamp to [lo, hi]. */
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
