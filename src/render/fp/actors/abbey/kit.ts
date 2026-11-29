// Drawing kit of the Drowned Abbey (and extra) first-person billboards, STYLE RULES v2 (docs/ART_DIRECTION.md §0).
//
// Figures are authored in DESIGN UNITS (1 u = 1/100 world unit; x right, y DOWN so up is negative, z toward the
// camera; origin on the floor between the feet) and rasterised natively at each rank's pixels-per-unit: nothing is
// a resampled bitmap. A tiny 3-D layer (`Proj`) projects posed joints with the real perspective of the rank
// distance, so an arm thrust at the camera grows and foreshortens. Every surface is shaded from a 3-D normal
// (key light upper-left-front, sharp terminator, 60/40 lit/shadow), the silhouette gets a cold moon rim on the
// back-lit (right) edge and a warm lift on the key side, a 1 px outline (ink at ranks 1–2, night[1] at 3–4),
// and a dark contact shadow at the feet (v2 #7, #10, #11, #12).
//
// Owned by actors-3 (abbey/extra shard). Copied from, not shared with, the ossuary painter on purpose (shards
// evolve independently).

import { PixelBuffer } from '../../../pixel/buffer';
import { bayer4 } from '../../../pixel/dither';
import { INK, PAL, ramp, rampOf, shiftColor, type RampName } from '../../../pixel/palette';
import { outline, quantize } from '../../../pixel/post';

export const S = PAL.stone;
export const N = PAL.night;
export const B = PAL.bone;
export const BL = PAL.blood;
export const F = PAL.flesh;
export const T = PAL.teal;
export const V = PAL.violet;
export const G = PAL.gold;
export const R = PAL.rust;
export const K = PAL.sick;
export const ST = PAL.steel;
export { INK, PAL, ramp, shiftColor };

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const smooth = (t: number): number => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};

export type Pt = readonly [number, number];
export type V3 = readonly [number, number, number];

/** Key light (upper left, a little in front), normalised. */
const LX = -0.56;
const LY = -0.62;
const LZ = 0.55;
const LN = Math.hypot(LX, LY, LZ);
export const KEY: V3 = [LX / LN, LY / LN, LZ / LN];

/** A surface on one ramp: mid tone `base`, steps into shadow / light, wet specular, dithered band edges. */
export interface Mat {
  ramp: RampName;
  base: number;
  shadow?: number;
  light?: number;
  /** one more step on the brightest sliver (wet skin, metal, bone) */
  spec?: boolean;
  /** dither band edges (cloth) */
  soft?: boolean;
  /** cold shadow: the deepest step falls onto this ramp instead (hue shift, v2 #10) */
  coldRamp?: RampName;
  coldIndex?: number;
}

/**
 * Tone of a material for a light value v (n·L, −1..1, + = lit). Bands: core shadow < −0.42 < shadow < −0.02 (the
 * terminator) < mid < 0.5 < lit < 0.82 < spec. The deepest shadow can hop to a cold ramp (indigo), never grey.
 */
export function toneOf(m: Mat, v: number, x = 0, y = 0): number {
  const sh = m.shadow ?? 1;
  const li = m.light ?? 1;
  if (m.soft) v += (bayer4(x, y) - 0.5) * 0.16;
  let i: number;
  if (v < -0.42) {
    if (m.coldRamp) return ramp(m.coldRamp, m.coldIndex ?? 1);
    i = m.base - sh;
  } else if (v < -0.02) i = m.base - Math.min(1, sh);
  else if (v < 0.5) i = m.base;
  else if (v < 0.82 || !m.spec) i = m.base + Math.min(1, li);
  else i = m.base + li;
  return ramp(m.ramp, i);
}

/** Lambert-ish light value of a normal (unnormalised ok). */
export function lightOf(nx: number, ny: number, nz: number): number {
  const l = Math.hypot(nx, ny, nz) || 1;
  return (nx * KEY[0] + ny * KEY[1] + nz * KEY[2]) / l;
}

/** A PixelBuffer that remembers emissive pixels and supports a clip predicate. */
export class GlowBuffer extends PixelBuffer {
  readonly glow: Uint8Array;
  emitting = false;
  clip: ((x: number, y: number) => boolean) | undefined;
  constructor(w: number, h: number) {
    super(w, h);
    this.glow = new Uint8Array(w * h);
  }
  override plot(x: number, y: number, c: number): void {
    if (c >>> 24 === 0) return;
    x = Math.floor(x);
    y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    if (this.clip && !this.clip(x, y)) return;
    const i = y * this.w + x;
    this.data[i] = c >>> 0;
    this.glow[i] = this.emitting ? 1 : 0;
  }
  override set(x: number, y: number, c: number): void {
    x = Math.floor(x);
    y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const i = y * this.w + x;
    this.data[i] = c >>> 0;
    this.glow[i] = this.emitting && c >>> 24 !== 0 ? 1 : 0;
  }
}

/** 2×3 affine [a, b, c, d, e, f]: x' = a·x + c·y + e, y' = b·x + d·y + f. */
type Aff = readonly [number, number, number, number, number, number];
const mul = (m: Aff, n: Aff): Aff => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

/** Shade callback for limbs: nx, ny = unit offset across the limb on screen, nz = toward the viewer, t along it. */
export type LimbShade = (nx: number, ny: number, nz: number, t: number, x: number, y: number) => number;
/** Shade callback for blobs: normalised ellipse offset (nx, ny), nz the dome height. */
export type BlobShade = (nx: number, ny: number, nz: number, x: number, y: number) => number;

export interface XfOptions {
  pivot?: Pt;
  angle?: number;
  dx?: number;
  dy?: number;
  sx?: number;
  sy?: number;
}

/**
 * Design-space painter over a GlowBuffer. `detail` is 3 at rank 1 … 0 at rank 4 (v2 #6 detail falloff).
 */
export class Painter {
  readonly g: GlowBuffer;
  readonly detail: number;
  private m: Aff;
  private readonly stack: Aff[] = [];

  constructor(g: GlowBuffer, pxPerUnit: number, ox: number, oy: number, detail: number) {
    this.g = g;
    const s = pxPerUnit / 100;
    this.m = [s, 0, 0, s, ox, oy];
    this.detail = detail;
  }

  /** px per design unit at the current transform */
  get s(): number {
    return Math.hypot(this.m[0], this.m[1]);
  }

  P(x: number, y: number): [number, number] {
    const m = this.m;
    return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  }

  U(px: number, py: number): [number, number] {
    const [a, b, c, d, e, f] = this.m;
    const det = a * d - b * c;
    const x = px - e;
    const y = py - f;
    return [(d * x - c * y) / det, (-b * x + a * y) / det];
  }

  ip(x: number, y: number): [number, number] {
    const [a, b] = this.P(x, y);
    return [Math.floor(a), Math.floor(b)];
  }

  push(o: XfOptions): void {
    this.stack.push(this.m);
    const [px, py] = o.pivot ?? [0, 0];
    const a = o.angle ?? 0;
    const cs = Math.cos(a);
    const sn = Math.sin(a);
    let n: Aff = [1, 0, 0, 1, (o.dx ?? 0) + px, (o.dy ?? 0) + py];
    n = mul(n, [cs, sn, -sn, cs, 0, 0]);
    n = mul(n, [o.sx ?? 1, 0, 0, o.sy ?? 1, 0, 0]);
    n = mul(n, [1, 0, 0, 1, -px, -py]);
    this.m = mul(this.m, n);
  }

  pop(): void {
    const m = this.stack.pop();
    if (!m) throw new Error('Painter.pop: empty stack');
    this.m = m;
  }

  with(o: XfOptions, fn: () => void): void {
    this.push(o);
    try {
      fn();
    } finally {
      this.pop();
    }
  }

  /** Draw `fn` only where `inside(u, v)` (design coords of the current transform) holds. */
  clipTo(inside: (u: number, v: number) => boolean, fn: () => void): void {
    const was = this.g.clip;
    const [a, b, c, d, e, f] = this.m;
    const det = a * d - b * c;
    this.g.clip = (x, y) => {
      const px = x + 0.5 - e;
      const py = y + 0.5 - f;
      return inside((d * px - c * py) / det, (-b * px + a * py) / det) && (!was || was(x, y));
    };
    try {
      fn();
    } finally {
      this.g.clip = was;
    }
  }

  glow(fn: () => void): void {
    const was = this.g.emitting;
    this.g.emitting = true;
    try {
      fn();
    } finally {
      this.g.emitting = was;
    }
  }

  /** px radius of a design radius, never under minPx */
  rpx(u: number, minPx = 0.5): number {
    return Math.max(minPx, u * this.s);
  }

  /**
   * Tapered limb (round cross-section) shaded from a 3-D normal: `shade` gets the unit screen offset across the
   * limb (nx, ny), the bulge toward the viewer nz, and t along it.
   */
  limb(x0: number, y0: number, x1: number, y1: number, r0: number, r1: number, shade: LimbShade, minPx = 0.5): void {
    const [ax, ay] = this.P(x0, y0);
    const [bx, by] = this.P(x1, y1);
    const ra = this.rpx(r0, minPx);
    const rb = this.rpx(r1, minPx);
    const g = this.g;
    const minX = Math.floor(Math.min(ax - ra, bx - rb)) - 1;
    const maxX = Math.ceil(Math.max(ax + ra, bx + rb)) + 1;
    const minY = Math.floor(Math.min(ay - ra, by - rb)) - 1;
    const maxY = Math.ceil(Math.max(ay + ra, by + rb)) + 1;
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    for (let py = minY; py <= maxY; py++) {
      for (let px = minX; px <= maxX; px++) {
        const cx = px + 0.5;
        const cy = py + 0.5;
        let t = len2 === 0 ? 0 : ((cx - ax) * dx + (cy - ay) * dy) / len2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ox = cx - (ax + dx * t);
        const oy = cy - (ay + dy * t);
        const r = ra + (rb - ra) * t;
        const d2 = ox * ox + oy * oy;
        if (d2 > r * r + 0.15) continue;
        const rr = Math.max(r, 0.5);
        const nx = clamp(ox / rr, -1, 1);
        const ny = clamp(oy / rr, -1, 1);
        const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
        g.plot(px, py, shade(nx, ny, nz, t, px, py));
      }
    }
  }

  /**
   * A continuous tube through design points (one surface, no seams between segments): per pixel the covering
   * segment nearest the camera (largest `z`) gives the normal, so a body that loops over itself occludes right.
   * `shade` gets the unit offset across the tube, the bulge nz and the arc-length fraction t.
   */
  tube(pts: readonly Pt[], radii: readonly number[], zs: readonly number[], shade: LimbShade): void {
    const g = this.g;
    const P = pts.map(([x, y]) => this.P(x, y));
    const R = radii.map((r) => this.rpx(r, 0.5));
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    P.forEach(([x, y], i) => {
      minX = Math.min(minX, x - R[i]!);
      maxX = Math.max(maxX, x + R[i]!);
      minY = Math.min(minY, y - R[i]!);
      maxY = Math.max(maxY, y + R[i]!);
    });
    const lens: number[] = [0];
    for (let i = 1; i < P.length; i++) lens.push(lens[i - 1]! + Math.hypot(P[i]![0] - P[i - 1]![0], P[i]![1] - P[i - 1]![1]));
    const total = lens[lens.length - 1]! || 1;
    for (let py = Math.max(0, Math.floor(minY) - 1); py <= Math.min(g.h - 1, Math.ceil(maxY) + 1); py++) {
      for (let px = Math.max(0, Math.floor(minX) - 1); px <= Math.min(g.w - 1, Math.ceil(maxX) + 1); px++) {
        const cx = px + 0.5;
        const cy = py + 0.5;
        let best = -1;
        let bestZ = -Infinity;
        let bestD = Infinity;
        let bnx = 0;
        let bny = 0;
        let bt = 0;
        for (let i = 0; i + 1 < P.length; i++) {
          const [ax, ay] = P[i]!;
          const [bx, by] = P[i + 1]!;
          const dx = bx - ax;
          const dy = by - ay;
          const l2 = dx * dx + dy * dy;
          let t = l2 === 0 ? 0 : ((cx - ax) * dx + (cy - ay) * dy) / l2;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const ox = cx - (ax + dx * t);
          const oy = cy - (ay + dy * t);
          const r = R[i]! + (R[i + 1]! - R[i]!) * t;
          const d2 = ox * ox + oy * oy;
          if (d2 > r * r + 0.15) continue;
          const z = zs[i]! + (zs[i + 1]! - zs[i]!) * t;
          const dn = d2 / Math.max(0.25, r * r);
          // a genuinely nearer part of the body wins; neighbours on the same stretch: the closest axis wins
          const nearer = z > bestZ + 6;
          const same = Math.abs(z - bestZ) <= 6;
          if (!(best < 0 || nearer || (same && dn < bestD))) continue;
          bestZ = best < 0 || nearer ? z : Math.max(bestZ, z);
          bestD = dn;
          best = i;
          const rr = Math.max(r, 0.5);
          bnx = clamp(ox / rr, -1, 1);
          bny = clamp(oy / rr, -1, 1);
          bt = (lens[i]! + Math.sqrt(l2) * t) / total;
        }
        if (best < 0) continue;
        const nz = Math.sqrt(Math.max(0, 1 - bnx * bnx - bny * bny));
        g.plot(px, py, shade(bnx, bny, nz, bt, px, py));
      }
    }
  }

  /** A chain of limbs through points (radius interpolated r0 → r1). */
  chain(pts: readonly Pt[], r0: number, r1: number, shade: LimbShade, minPx = 0.5): void {
    const n = pts.length - 1;
    for (let i = 0; i < n; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      this.limb(a[0], a[1], b[0], b[1], lerp(r0, r1, i / n), lerp(r0, r1, (i + 1) / n), shade, minPx);
    }
  }

  /** Fill every pixel whose centre lies inside `inside(u, v)` within the design box. */
  region(x0: number, y0: number, x1: number, y1: number, inside: (u: number, v: number) => boolean, fill: (x: number, y: number, u: number, v: number) => number): void {
    const cs = [this.P(x0, y0), this.P(x1, y0), this.P(x0, y1), this.P(x1, y1)];
    const g = this.g;
    const minX = Math.max(0, Math.floor(Math.min(cs[0]![0], cs[1]![0], cs[2]![0], cs[3]![0])) - 1);
    const maxX = Math.min(g.w - 1, Math.ceil(Math.max(cs[0]![0], cs[1]![0], cs[2]![0], cs[3]![0])) + 1);
    const minY = Math.max(0, Math.floor(Math.min(cs[0]![1], cs[1]![1], cs[2]![1], cs[3]![1])) - 1);
    const maxY = Math.min(g.h - 1, Math.ceil(Math.max(cs[0]![1], cs[1]![1], cs[2]![1], cs[3]![1])) + 1);
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const [u, v] = this.U(x + 0.5, y + 0.5);
        if (!inside(u, v)) continue;
        g.plot(x, y, fill(x, y, u, v));
      }
    }
  }

  /** Ellipsoid blob: `shade` gets the normalised offset and the dome nz. */
  blob(cx: number, cy: number, rx: number, ry: number, shade: BlobShade): void {
    const ex = rx + 0.4 / this.s;
    const ey = ry + 0.4 / this.s;
    this.region(cx - ex, cy - ey, cx + ex, cy + ey, (u, v) => {
      const a = (u - cx) / ex;
      const b = (v - cy) / ey;
      return a * a + b * b <= 1;
    }, (x, y, u, v) => {
      const nx = clamp((u - cx) / rx, -1, 1);
      const ny = clamp((v - cy) / ry, -1, 1);
      const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
      return shade(nx, ny, nz, x, y);
    });
  }

  /** Filled polygon (design units). */
  poly(pts: readonly Pt[], fill: number | ((x: number, y: number) => number)): void {
    this.g.fillPolygon(pts.map(([x, y]) => this.P(x, y)), fill);
  }

  /** Polygon filled by a design-space function. */
  polyU(pts: readonly Pt[], fill: (x: number, y: number, u: number, v: number) => number): void {
    this.g.fillPolygon(pts.map(([x, y]) => this.P(x, y)), (x, y) => {
      const [u, v] = this.U(x + 0.5, y + 0.5);
      return fill(x, y, u, v);
    });
  }

  line(x0: number, y0: number, x1: number, y1: number, c: number | ((x: number, y: number) => number)): void {
    const [a, b] = this.ip(x0, y0);
    const [e, f] = this.ip(x1, y1);
    this.g.line(a, b, e, f, c);
  }

  polyline(pts: readonly Pt[], c: number | ((x: number, y: number) => number)): void {
    for (let i = 0; i + 1 < pts.length; i++) this.line(pts[i]![0], pts[i]![1], pts[i + 1]![0], pts[i + 1]![1], c);
  }

  dot(x: number, y: number, c: number): void {
    const [a, b] = this.ip(x, y);
    this.g.plot(a, b, c);
  }

  /** Recolour drawn (non-emissive) pixels inside a design region. */
  tint(x0: number, y0: number, x1: number, y1: number, inside: (u: number, v: number) => boolean, fn: (c: number, x: number, y: number) => number): void {
    const g = this.g;
    const cs = [this.P(x0, y0), this.P(x1, y0), this.P(x0, y1), this.P(x1, y1)];
    const minX = Math.max(0, Math.floor(Math.min(...cs.map((c) => c[0]))) - 1);
    const maxX = Math.min(g.w - 1, Math.ceil(Math.max(...cs.map((c) => c[0]))) + 1);
    const minY = Math.max(0, Math.floor(Math.min(...cs.map((c) => c[1]))) - 1);
    const maxY = Math.min(g.h - 1, Math.ceil(Math.max(...cs.map((c) => c[1]))) + 1);
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const i = y * g.w + x;
        const c = g.data[i]!;
        if (c >>> 24 === 0 || g.glow[i]) continue;
        if (g.clip && !g.clip(x, y)) continue;
        const [u, v] = this.U(x + 0.5, y + 0.5);
        if (!inside(u, v)) continue;
        g.data[i] = fn(c, x, y) >>> 0;
      }
    }
  }

  /** Cast shadow: darken drawn pixels inside an ellipse by `steps` (dithered rim). */
  shadowBlob(cx: number, cy: number, rx: number, ry: number, steps = 1): void {
    this.tint(cx - rx, cy - ry, cx + rx, cy + ry, (u, v) => ((u - cx) / rx) ** 2 + ((v - cy) / ry) ** 2 <= 1, (c, x, y) => {
      const [u, v] = this.U(x + 0.5, y + 0.5);
      const d = ((u - cx) / rx) ** 2 + ((v - cy) / ry) ** 2;
      const k = d > 0.65 ? (bayer4(x, y) < 0.5 ? steps - 1 : steps) : steps;
      return k > 0 ? deepen(c, k) : c;
    });
  }

  erase(x0: number, y0: number, x1: number, y1: number, inside: (u: number, v: number) => boolean): void {
    const g = this.g;
    const cs = [this.P(x0, y0), this.P(x1, y1), this.P(x0, y1), this.P(x1, y0)];
    const minX = Math.max(0, Math.floor(Math.min(...cs.map((c) => c[0]))) - 1);
    const maxX = Math.min(g.w - 1, Math.ceil(Math.max(...cs.map((c) => c[0]))) + 1);
    const minY = Math.max(0, Math.floor(Math.min(...cs.map((c) => c[1]))) - 1);
    const maxY = Math.min(g.h - 1, Math.ceil(Math.max(...cs.map((c) => c[1]))) + 1);
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const [u, v] = this.U(x + 0.5, y + 0.5);
        if (inside(u, v)) g.set(x, y, 0);
      }
    }
  }
}

/**
 * Darken a colour by `k` steps with a hue shift: below a ramp's second step every material sinks into the cold
 * indigo of `night` (v2 #10: shadows lean indigo, never grey / black).
 */
export function deepen(c: number, k: number): number {
  const ref = rampOf(c);
  if (!ref) return c;
  if (ref.ramp === 'stone' && ref.index === 0) return c;
  const i = ref.index - k;
  if (i >= 1 || ref.ramp === 'night' || ref.ramp === 'stone') return ramp(ref.ramp, Math.max(0, i));
  return N[Math.max(0, Math.min(2, i + 2))]!;
}

// ---- perspective ---------------------------------------------------------------------------------------------

/** Eye height in design units (EYE_HEIGHT 0.5 world units above the floor). */
export const EYE_Y = -50;

/**
 * Perspective of a billboard plane at distance D (design units): a point z units in front of the plane projects
 * k = D / (D − z) larger, about the eye point (0, EYE_Y).
 */
export class Proj {
  constructor(readonly D: number) {}
  k(z: number): number {
    return this.D / Math.max(this.D * 0.25, this.D - z);
  }
  p(v: V3): [number, number] {
    const k = this.k(v[2]);
    return [v[0] * k, EYE_Y + (v[1] - EYE_Y) * k];
  }
  /** projected radius of a design radius at depth z */
  r(r: number, z: number): number {
    return r * this.k(z);
  }
}

// ---- 3-D maths ---------------------------------------------------------------------------------------------------

export const add3 = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub3 = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scl3 = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const len3 = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
export const lerp3 = (a: V3, b: V3, t: number): V3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const norm3 = (a: V3): V3 => {
  const l = len3(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const cross3 = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot3 = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Rotation: pitch about x (+ tips the top toward the camera), roll about z (+ clockwise on screen), yaw about y. */
export function rot3(v: V3, pitch: number, roll: number, yaw = 0): V3 {
  let [x, y, z] = v;
  // yaw (about y)
  if (yaw) {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    [x, z] = [x * c + z * s, -x * s + z * c];
  }
  // pitch (about x): y up is negative, so the top (−y) moves to +z for pitch > 0
  if (pitch) {
    const c = Math.cos(pitch);
    const s = Math.sin(pitch);
    [y, z] = [y * c + z * s, -y * s + z * c];
  }
  if (roll) {
    const c = Math.cos(roll);
    const s = Math.sin(roll);
    [x, y] = [x * c - y * s, x * s + y * c];
  }
  return [x, y, z];
}

/**
 * Two-bone IK: from `root` reaching `target` with segment lengths a, b; `pole` says which way the middle joint
 * bends. Returns the middle joint and the (possibly shortened) end.
 */
export function ik2(root: V3, target: V3, a: number, b: number, pole: V3): [V3, V3] {
  let d = sub3(target, root);
  let L = len3(d);
  const max = (a + b) * 0.999;
  if (L > max) {
    d = scl3(d, max / L);
    L = max;
  }
  const min = Math.abs(a - b) + 0.01;
  if (L < min) {
    d = scl3(norm3(d.every((c) => c === 0) ? [0, 1, 0] : d), min);
    L = min;
  }
  const end = add3(root, d);
  const dir = norm3(d);
  // component of the pole perpendicular to the bone direction
  const pp = sub3(pole, scl3(dir, dot3(pole, dir)));
  const bend = len3(pp) < 1e-6 ? norm3(cross3(dir, [0, 0, 1])) : norm3(pp);
  const x = (a * a - b * b + L * L) / (2 * L);
  const h = Math.sqrt(Math.max(0, a * a - x * x));
  const mid = add3(add3(root, scl3(dir, x)), scl3(bend, h));
  return [mid, end];
}

// ---- finishing -----------------------------------------------------------------------------------------------

export interface FinishOptions {
  rank: number;
  /** 0..1 dithered bone-white hit flash */
  flash?: number;
  /** contact shadow under the feet: half width (px, in buffer coords) and the floor row; none if omitted */
  contact?: { x: number; y: number; rx: number; ry: number };
}

export interface Finished {
  buf: PixelBuffer;
  ox: number;
  oy: number;
  emissive?: Uint8Array;
}

/**
 * Cold rim colour on the back-lit (moon-side) edge (v2 #12): a continuous 1 px night[7] / teal[5] line at ranks
 * 1–2 (strong enough to cut a dark robe out of the dark), one step softer further away; light materials go pale.
 */
function coldRim(c: number, rank: number): number {
  const ref = rampOf(c);
  if (!ref) return c;
  const near = rank <= 1;
  if (ref.ramp === 'gold') return c;
  if (ref.ramp === 'blood') return shiftColor(c, 1);
  if (ref.ramp === 'teal' || ref.ramp === 'sick') return near ? T[5]! : T[4]!;
  const lum = ref.index / (PAL[ref.ramp].length - 1);
  if (lum > 0.6) return near ? N[9]! : N[8]!;
  return near ? N[7]! : N[6]!;
}

/**
 * Post passes: warm key lift on the upper-left silhouette edge, cold moon rim on the right edge (1 px; 2 px at
 * rank 1), the outline (ink at ranks 1–2, night[1] at 3–4: it fogs), hit flash, palette clamp, crop, emissive
 * mask, and a dithered dark contact shadow under the feet (drawn last, outside the outline: it lies on the floor).
 */
export function finish(g: GlowBuffer, ox: number, oy: number, o: FinishOptions): Finished {
  const { w, h } = g;
  const src = g.data.slice();
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && src[y * w + x]! >>> 24 !== 0;
  const rimW = o.rank === 0 ? 2 : 1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const c = src[i]!;
      if (c >>> 24 === 0 || g.glow[i] || c === INK) continue;
      const ref = rampOf(c);
      if (!ref || (ref.ramp === 'stone' && ref.index === 0)) continue;
      // back-lit right edge (and the upper-right), cold
      let edgeR = false;
      for (let k = 1; k <= rimW; k++) if (!solid(x + k, y) || (k === 1 && !solid(x + 1, y - 1) && !solid(x, y - 1))) edgeR = true;
      if (edgeR && !(y > 0 && !solid(x, y + 1) && solid(x, y - 1) && solid(x - 1, y))) {
        g.data[i] = coldRim(c, o.rank);
        continue;
      }
      // key-lit upper-left edge: one warm step up
      if (!solid(x - 1, y) || !solid(x, y - 1)) g.data[i] = shiftColor(c, 1);
    }
  }
  outline(g, { color: o.rank >= 2 ? N[1]! : INK });
  if (o.flash && o.flash > 0) hitFlash(g, o.flash);
  if (o.contact) contactShadow(g, o.contact);
  quantize(g);
  const bb = g.bounds();
  if (!bb) return { buf: new PixelBuffer(1, 1), ox: 0, oy: 0 };
  const buf = g.crop(bb.x, bb.y, bb.w, bb.h);
  let emissive: Uint8Array | undefined;
  for (let y = 0; y < bb.h; y++) {
    for (let x = 0; x < bb.w; x++) {
      if (g.glow[(y + bb.y) * g.w + x + bb.x] && buf.data[y * bb.w + x]! >>> 24 !== 0) {
        emissive ??= new Uint8Array(bb.w * bb.h);
        emissive[y * bb.w + x] = 1;
      }
    }
  }
  return { buf, ox: ox - bb.x, oy: oy - bb.y, emissive };
}

/** A squashed dark ellipse on the floor (only on empty pixels): night[1] core, night[2] dithered rim (v2 #7). */
export function contactShadow(g: GlowBuffer, c: { x: number; y: number; rx: number; ry: number }): void {
  const x0 = Math.floor(c.x - c.rx - 1);
  const x1 = Math.ceil(c.x + c.rx + 1);
  const y0 = Math.floor(c.y - c.ry - 1);
  const y1 = Math.ceil(c.y + c.ry + 1);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (x < 0 || y < 0 || x >= g.w || y >= g.h) continue;
      const i = y * g.w + x;
      if (g.data[i]! >>> 24 !== 0) continue;
      const nx = (x + 0.5 - c.x) / c.rx;
      const ny = (y + 0.5 - c.y) / c.ry;
      const d = nx * nx + ny * ny;
      if (d > 1) continue;
      if (d > 0.55 && bayer4(x, y) < (d - 0.55) / 0.45) continue;
      g.data[i] = (d < 0.35 ? N[0]! : N[1]!) >>> 0;
      g.glow[i] = 0;
    }
  }
}

/** Hit flash: colours jump up their ramp and a bone-white glow eats in from the silhouette edge (dithered). */
export function hitFlash(g: PixelBuffer, amount: number): void {
  const { w, h } = g;
  const steps = Math.round(amount * 3.4);
  const white = B[7]!;
  const dist = new Uint8Array(w * h);
  const queue: number[] = [];
  const out = (xx: number, yy: number) => xx < 0 || yy < 0 || xx >= w || yy >= h || dist[yy * w + xx] === 0;
  for (let i = 0; i < w * h; i++) {
    const c = g.data[i]!;
    dist[i] = c >>> 24 === 0 || c === INK || c === N[1] ? 0 : 255;
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (dist[i] !== 255) continue;
      if (out(x - 1, y) || out(x + 1, y) || out(x, y - 1) || out(x, y + 1)) {
        dist[i] = 1;
        queue.push(i);
      }
    }
  }
  for (let q = 0; q < queue.length; q++) {
    const i = queue[q]!;
    const d = dist[i]!;
    if (d >= 5) continue;
    const x = i % w;
    const y = (i - x) / w;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const j = ny * w + nx;
      if (dist[j] === 255) {
        dist[j] = d + 1;
        queue.push(j);
      }
    }
  }
  const reach = amount * 6;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const c = g.data[i]!;
      if (c >>> 24 === 0 || c === INK || c === N[1]) continue;
      const d = dist[i]!;
      const lifted = steps ? shiftColor(c, steps) : c;
      const t = d >= 255 ? 0 : 1 - (d - 1) / Math.max(1, reach);
      g.data[i] = (t >= 0.85 || (t > 0 && t > bayer4(x, y)) ? white : lifted) >>> 0;
    }
  }
}

/** Dithered pick between two colours by t (0 → a, 1 → b). */
export function dpick(a: number, b: number, t: number, x: number, y: number): number {
  return t > bayer4(x, y) ? b : a;
}
