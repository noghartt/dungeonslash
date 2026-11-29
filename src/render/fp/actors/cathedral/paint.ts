// Crimson Cathedral billboard painter (STYLE RULES v2): figures are authored in DESIGN UNITS (1 u = 1/100 world
// unit, origin on the floor between the feet, y grows DOWN so the crown of a man is at y = -85) and rasterised
// natively at each rank's pixels-per-unit. Every primitive shades itself for volume, lit from the upper left on
// screen: tapered limbs are cylinders, heads and muscles are ellipsoids, cloth is a cylinder with folds. Shading
// uses hard terminators (no pillow shading, no dither inside moving sprites); colours come from MATERIALS, short
// dark → light lists that hue-shift (shadows lean violet / indigo, lights lean warm).

import { PixelBuffer, polygonPixels } from '../../../pixel/buffer';
import { PAL, shiftColor, type RampName } from '../../../pixel/palette';
import { noise3 } from '../../../pixel/prng';

export type Pt = readonly [number, number];
/** A material: colours from darkest to lightest. `mid` (default round((n-1)/2)) is the lit-flat colour. */
export type Mat = readonly number[];

export const c = (r: RampName, i: number): number => PAL[r][i]!;

/** Canvas that also tracks emissive pixels (eyes, embers, sacred glass). Non-emissive draws clear the flag. */
export class Canvas extends PixelBuffer {
  readonly glow: Uint8Array;
  emitting = false;
  /** only pixels the predicate accepts are written (cutting a body in two, clipping a hem) */
  clip: ((x: number, y: number) => boolean) | undefined;
  constructor(w: number, h: number) {
    super(w, h);
    this.glow = new Uint8Array(w * h);
  }
  override plot(x: number, y: number, col: number): void {
    if (col >>> 24 === 0) return;
    x = Math.floor(x);
    y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    if (this.clip && !this.clip(x, y)) return;
    const i = y * this.w + x;
    this.data[i] = col >>> 0;
    this.glow[i] = this.emitting ? 1 : 0;
  }
}

/** 2×3 affine [a b c d e f]: x' = a·x + c·y + e, y' = b·x + d·y + f. */
type Aff = readonly [number, number, number, number, number, number];
const mul = (m: Aff, n: Aff): Aff => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

/** Light direction in screen space (towards the light): upper left, a little in front. */
const LX = -0.58;
const LY = -0.62;
const LZ = 0.53;

export interface ShadeOpts {
  /** ramp index of the lit-flat tone (default middle of the material) */
  mid?: number;
  /** glossy: the brightest step appears as a narrow specular band */
  gloss?: boolean;
  /** shift the whole result (−1 = far side, one step darker) */
  shift?: number;
  /** reflected light: the very edge of the shadow side climbs one step (rounder forms); default true */
  bounce?: boolean;
}

/** Light value (−1 … 1) → material colour with hard steps: 60/40 lit / shadow split, sharp terminator. */
export function toneOf(m: Mat, l: number, o: ShadeOpts = {}): number {
  const n = m.length;
  const mid = o.mid ?? Math.round((n - 1) / 2);
  let d = l > 0.78 ? (o.gloss ? 2 : 1) : l > 0.3 ? 1 : l > -0.22 ? 0 : l > -0.72 ? -1 : -2;
  if (o.gloss && l > 0.93) d = 3;
  d += o.shift ?? 0;
  return m[Math.max(0, Math.min(n - 1, mid + d))]!;
}

export class Painter {
  readonly c: Canvas;
  /** detail level: 3 at rank 1 (nearest) … 0 at rank 4 */
  readonly detail: number;
  private m: Aff;
  private readonly stack: Aff[] = [];

  constructor(c: Canvas, pxPerUnit: number, ox: number, oy: number, detail: number) {
    this.c = c;
    const s = pxPerUnit / 100;
    this.m = [s, 0, 0, s, ox, oy];
    this.detail = detail;
  }

  /** Pixels per design unit at the current transform. */
  get s(): number {
    return Math.hypot(this.m[0], this.m[1]);
  }
  P(x: number, y: number): [number, number] {
    const m = this.m;
    return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  }
  /** Run `fn` with a transform: rotate `angle` (clockwise) about `pivot`, scale, then translate. */
  with(o: { pivot?: Pt; angle?: number; sx?: number; sy?: number; dx?: number; dy?: number }, fn: () => void): void {
    this.stack.push(this.m);
    const [px, py] = o.pivot ?? [0, 0];
    const a = o.angle ?? 0;
    const cs = Math.cos(a);
    const sn = Math.sin(a);
    const sx = o.sx ?? 1;
    const sy = o.sy ?? 1;
    // T(pivot + d) · R · S · T(−pivot)
    const local: Aff = [cs * sx, sn * sx, -sn * sy, cs * sy, 0, 0];
    const t1: Aff = [1, 0, 0, 1, -px, -py];
    const t2: Aff = [1, 0, 0, 1, px + (o.dx ?? 0), py + (o.dy ?? 0)];
    this.m = mul(this.m, mul(t2, mul(local, t1)));
    try {
      fn();
    } finally {
      this.m = this.stack.pop()!;
    }
  }
  /** Draw `fn` as emissive (unlit by the world lights). */
  glow(fn: () => void): void {
    const was = this.c.emitting;
    this.c.emitting = true;
    try {
      fn();
    } finally {
      this.c.emitting = was;
    }
  }
  /** Draw `fn` clipped to screen pixels accepted by `keep`. */
  clipped(keep: (x: number, y: number) => boolean, fn: () => void): void {
    const was = this.c.clip;
    this.c.clip = was ? (x, y) => was(x, y) && keep(x, y) : keep;
    try {
      fn();
    } finally {
      this.c.clip = was;
    }
  }

  // ---- volume primitives -----------------------------------------------------------------------------------

  /** Tapered cylinder from a (radius ra) to b (rb), shaded across its axis. */
  limb(m: Mat, a: Pt, b: Pt, ra: number, rb: number, o: ShadeOpts = {}): void {
    const s = this.s;
    const [x0, y0] = this.P(a[0], a[1]);
    const [x1, y1] = this.P(b[0], b[1]);
    const r0 = Math.max(0.5, ra * s);
    const r1 = Math.max(0.5, rb * s);
    const bounce = o.bounce ?? true;
    this.c.capsule(x0, y0, x1, y1, r0, r1, (cs, t) => {
      // cs: −1 … 1 across the limb (+1 faces the light). Cylinder normal → lambert with a front component.
      const nz = Math.sqrt(Math.max(0, 1 - cs * cs));
      let l = cs * 0.78 + nz * LZ * 0.55 - 0.08 - t * 0.12;
      if (bounce && cs < -0.86) l += 0.5;
      return toneOf(m, l, o);
    }, [LX / Math.hypot(LX, LY), LY / Math.hypot(LX, LY)]);
  }

  /** Ellipsoid (heads, muscles, joints, bellies) shaded as a sphere; `rot` tilts it (radians). */
  ball(m: Mat, cx: number, cy: number, rx: number, ry: number, o: ShadeOpts & { rot?: number; flat?: number; taper?: number } = {}): void {
    const [px, py] = this.P(cx, cy);
    const s = this.s;
    const ax = Math.max(0.6, rx * s);
    const ay = Math.max(0.6, ry * s);
    const rot = o.rot ?? 0;
    const cs = Math.cos(rot);
    const sn = Math.sin(rot);
    const R = Math.max(ax, ay) + 1;
    const bounce = o.bounce ?? true;
    const flat = o.flat ?? 0;
    const taper = o.taper ?? 0;
    for (let y = Math.floor(py - R); y <= Math.ceil(py + R); y++) {
      for (let x = Math.floor(px - R); x <= Math.ceil(px + R); x++) {
        const dx = x + 0.5 - px;
        const dy = y + 0.5 - py;
        const v = (-dx * sn + dy * cs) / ay;
        const u = (dx * cs + dy * sn) / (ax * (1 - taper * Math.max(0, v) ** 1.6));
        const d2 = u * u + v * v;
        if (d2 > 1) continue;
        // normal in screen space (rotate back)
        const nx = u * cs - v * sn;
        const ny = u * sn + v * cs;
        const nz = Math.sqrt(Math.max(0, 1 - d2)) * (1 + flat);
        const len = Math.hypot(nx, ny, nz);
        let l = (nx * LX + ny * LY + nz * LZ) / len;
        l = l * 1.25 - 0.18;
        if (bounce && d2 > 0.8 && nx > 0.4 && ny > -0.2) l += 0.45;
        this.c.plot(x, y, toneOf(m, l, o));
      }
    }
  }

  /**
   * Cloth / torso panel: a polygon shaded as a vertical cylinder (per scanline, left = lit) with optional
   * folds — ridges running from the top of the panel down, fanned by `fan` — and a top-to-bottom falloff.
   */
  cloth(
    m: Mat,
    pts: readonly Pt[],
    o: ShadeOpts & { folds?: number; phase?: number; fan?: number; depth?: number; cyl?: number; drop?: number; seed?: number; pull?: Pt } = {},
  ): void {
    const scr = pts.map((q) => this.P(q[0], q[1]));
    // folds radiating from a pull point (a belt, a shoulder, a clasp): fold coordinate = angle round it
    const pull = o.pull ? this.P(o.pull[0], o.pull[1]) : undefined;
    let a0 = 0;
    let a1 = 1;
    if (pull) {
      const angs = scr.map((q) => Math.atan2(q[0] - pull[0], Math.max(0.5, q[1] - pull[1])));
      a0 = Math.min(...angs);
      a1 = Math.max(...angs);
    }
    const rows = new Map<number, [number, number]>();
    polygonPixels(scr, (x, y) => {
      const r = rows.get(y);
      if (!r) rows.set(y, [x, x]);
      else {
        if (x < r[0]) r[0] = x;
        if (x > r[1]) r[1] = x;
      }
    });
    if (!rows.size) return;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (const y of rows.keys()) {
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    const folds = o.folds ?? 0;
    const phase = o.phase ?? 0;
    const fan = o.fan ?? 0;
    const depth = o.depth ?? 0.75;
    const cyl = o.cyl ?? 1;
    const drop = o.drop ?? 0.25;
    const seed = o.seed ?? 1;
    const hh = Math.max(1, y1 - y0);
    polygonPixels(scr, (x, y) => {
      const r = rows.get(y)!;
      const w = Math.max(1, r[1] - r[0]);
      const u = (x + 0.5 - r[0]) / (w + 1);
      const v = (y - y0) / hh;
      const nx = (u * 2 - 1) * cyl;
      let l = -nx * 0.72 + Math.sqrt(Math.max(0, 1 - nx * nx)) * 0.3 - 0.12 - v * drop;
      if (folds) {
        // fold ridges fanning out downwards, irregularly spaced: a narrow lit crest, a broad flat, then a
        // shadowed crease (sharp terminators, no stripes)
        const fu = pull
          ? ((Math.atan2(x + 0.5 - pull[0], Math.max(0.5, y + 0.5 - pull[1])) - a0) / Math.max(0.05, a1 - a0) - 0.5) * folds + phase
          : (u - 0.5) * (1 + fan * v) * folds + phase + v * 0.3;
        const k = Math.floor(fu);
        const jit = (noise3(k, seed, 3) - 0.5) * 0.5;
        const w2 = fu - k + jit * 0.3;
        const w3 = w2 - Math.floor(w2);
        const amp = depth * (0.35 + 0.65 * v) * (0.6 + noise3(k, seed, 5) * 0.6);
        l += (w3 < 0.05 && amp > 0.3 ? 0.95 : w3 < 0.14 ? 0.55 : w3 < 0.7 ? 0 : w3 < 0.86 ? -0.55 : -1.0) * amp;
      }
      this.c.plot(x, y, toneOf(m, l, o));
    });
  }

  /** Cast shadow / occlusion: shift the pixels already drawn inside the polygon `steps` along their ramps. */
  shade(pts: readonly Pt[], steps: number): void {
    const c = this.c;
    polygonPixels(
      pts.map((q) => this.P(q[0], q[1])),
      (x, y) => {
        if (x < 0 || y < 0 || x >= c.w || y >= c.h) return;
        const i = y * c.w + x;
        const v = c.data[i]!;
        if (v >>> 24 === 0 || c.glow[i]) return;
        if (c.clip && !c.clip(x, y)) return;
        c.data[i] = shiftColor(v, steps) >>> 0;
      },
    );
  }
  /** Same as `shade` for an ellipse. */
  shadeDisc(cx: number, cy: number, rx: number, ry: number, steps: number): void {
    const n = 14;
    const pts: Pt[] = [];
    for (let i = 0; i < n; i++) pts.push([cx + Math.cos((i / n) * Math.PI * 2) * rx, cy + Math.sin((i / n) * Math.PI * 2) * ry]);
    this.shade(pts, steps);
  }

  /** Flat polygon in one colour (shadows, voids, decals, sharp facets). */
  fill(col: number, pts: readonly Pt[]): void {
    this.c.fillPolygon(
      pts.map((q) => this.P(q[0], q[1])),
      col,
    );
  }
  /** Facet: polygon with a linear light ramp along a direction (planes of armour, blades, bark). */
  facet(m: Mat, pts: readonly Pt[], l: number, o: ShadeOpts = {}): void {
    this.fill(toneOf(m, l, o), pts);
  }
  /** Flat ellipse. */
  disc(col: number, cx: number, cy: number, rx: number, ry: number): void {
    const [px, py] = this.P(cx, cy);
    const s = this.s;
    const ax = Math.max(0.5, rx * s);
    const ay = Math.max(0.5, ry * s);
    this.c.fillEllipse(px - ax, py - ay, ax * 2, ay * 2, col);
  }
  /** 1 px polyline in design coordinates. */
  line(col: number, ...pts: Pt[]): void {
    const scr = pts.map((q) => {
      const [x, y] = this.P(q[0], q[1]);
      return [Math.floor(x), Math.floor(y)] as const;
    });
    this.c.polyline(scr, col);
  }
  /** Constant-radius stroke (thick line) in one colour. */
  stroke(col: number, r: number, ...pts: Pt[]): void {
    const s = this.s;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [x0, y0] = this.P(pts[i]![0], pts[i]![1]);
      const [x1, y1] = this.P(pts[i + 1]![0], pts[i + 1]![1]);
      this.c.capsule(x0, y0, x1, y1, Math.max(0.5, r * s), Math.max(0.5, r * s), () => col);
    }
  }
  /** A single pixel at a design point. */
  dot(col: number, x: number, y: number): void {
    const [px, py] = this.P(x, y);
    this.c.plot(px, py, col);
  }
  /** Pixel size in design units (for 1 px details). */
  get px(): number {
    return 1 / this.s;
  }
}

// ---- helpers --------------------------------------------------------------------------------------------------

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const mix2 = (a: Pt, b: Pt, t: number): [number, number] => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
export const add = (a: Pt, dx: number, dy: number): [number, number] => [a[0] + dx, a[1] + dy];
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const dist = (a: Pt, b: Pt): number => Math.hypot(b[0] - a[0], b[1] - a[1]);
/** Unit direction a → b and its left normal. */
export function dir(a: Pt, b: Pt): { dx: number; dy: number; nx: number; ny: number; len: number } {
  const len = Math.max(1e-6, dist(a, b));
  const dx = (b[0] - a[0]) / len;
  const dy = (b[1] - a[1]) / len;
  return { dx, dy, nx: -dy, ny: dx, len };
}
/** Point along a → b at t, pushed sideways by `off` along the normal. */
export function along(a: Pt, b: Pt, t: number, off = 0): [number, number] {
  const d = dir(a, b);
  return [a[0] + (b[0] - a[0]) * t + d.nx * off, a[1] + (b[1] - a[1]) * t + d.ny * off];
}
