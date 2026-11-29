// Front-view part painter for first-person enemy billboards (docs/explore/first-person/STYLE.md §6).
//
// Figures are authored in DESIGN UNITS (1 u = 1/100 world unit, y up is negative, origin between the feet) and
// rasterised natively at any pixels-per-unit: every primitive is vector-ish (capsules, polygons, ellipses with
// material shading sampled at pixel centres), so a figure is regenerated - never resampled - at each rank size.
// A transform stack (rotate about a pivot, translate) poses parts and spins gibs; shading stays lit from the
// upper left on screen because it is computed in screen space. Emissive pixels (ghost eyes) are tracked in a
// mask that later non-emissive draws clear.

import { PixelBuffer, LIGHT_DIR } from '../../../pixel/buffer';
import { bayer4 } from '../../../pixel/dither';
import { tone, type Material } from '../../../pixel/materials';
import { INK, PAL, ramp, rampOf, shiftColor } from '../../../pixel/palette';
import { flash as flashPass, outline, quantize } from '../../../pixel/post';

/** A PixelBuffer that remembers which pixels were drawn as emissive (glow) and which were overdrawn since. */
export class GlowBuffer extends PixelBuffer {
  readonly glow: Uint8Array;
  emitting = false;
  /** when set, only pixels it accepts are drawn (cutting a body in two) */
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

/** 2×3 affine matrix [a, b, c, d, e, f]: x' = a·x + c·y + e, y' = b·x + d·y + f. */
type Mat = readonly [number, number, number, number, number, number];
const mul = (m: Mat, n: Mat): Mat => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

export type Pt = readonly [number, number];
/** Per-pixel colour (screen px coordinates). Return 0 to skip the pixel. */
export type PxFill = number | ((x: number, y: number) => number);
/** Capsule shader: s in [-1, 1] across the limb (+1 faces the light), t in [0, 1] along it. */
export type ShadeFn = (s: number, t: number, x: number, y: number) => number;

export interface XfOptions {
  /** rotate about this design point (default origin) */
  pivot?: Pt;
  /** radians, clockwise on screen */
  angle?: number;
  /** translate (design units, applied after the rotation) */
  dx?: number;
  dy?: number;
  /** scale about the pivot */
  sx?: number;
  sy?: number;
}

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const lerpPt = (a: Pt, b: Pt, t: number): [number, number] => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** Material with an extra ramp shift (far side / shadowed parts). */
export function shifted(m: Material, delta: number): Material {
  return delta ? { ...m, base: m.base + delta } : m;
}

export class Painter {
  /** the buffer drawn into (swapped while a part is drawn for its cast shadow) */
  g: GlowBuffer;
  /** detail level: 3 at rank 1 (nearest, most detail) … 0 at rank 4 */
  readonly detail: number;
  private m: Mat;
  private readonly stack: Mat[] = [];
  /**
   * Surface wear added to the light value of material fills (capsules, spheres): stains and grime in design
   * coordinates, so they stick to a moving part instead of crawling over it.
   */
  wear: ((u: number, v: number) => number) | undefined;

  constructor(g: GlowBuffer, pxPerUnit: number, ox: number, oy: number, detail: number) {
    this.g = g;
    const s = pxPerUnit / 100;
    this.m = [s, 0, 0, s, ox, oy];
    this.detail = detail;
  }

  /** Pixels per design unit at the current transform. */
  get s(): number {
    return Math.hypot(this.m[0], this.m[1]);
  }

  /** Design point → screen px (float). */
  P(x: number, y: number): [number, number] {
    const m = this.m;
    return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  }

  /** Screen px → design point (inverse of the current transform). */
  U(px: number, py: number): [number, number] {
    const [a, b, c, d, e, f] = this.m;
    const det = a * d - b * c;
    const x = px - e;
    const y = py - f;
    return [(d * x - c * y) / det, (-b * x + a * y) / det];
  }

  /** Pixel (integer) that a design point falls in. */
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
    const sx = o.sx ?? 1;
    const sy = o.sy ?? 1;
    // T(dx,dy) · T(pivot) · R(a) · S · T(-pivot)
    let n: Mat = [1, 0, 0, 1, (o.dx ?? 0) + px, (o.dy ?? 0) + py];
    n = mul(n, [cs, sn, -sn, cs, 0, 0]);
    n = mul(n, [sx, 0, 0, sy, 0, 0]);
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

  /** Push a raw design→design affine [a, b, c, d, e, f] (x' = a·x + c·y + e, y' = b·x + d·y + f). */
  pushMatrix(n: readonly [number, number, number, number, number, number]): void {
    this.stack.push(this.m);
    this.m = mul(this.m, n);
  }

  withMatrix(n: readonly [number, number, number, number, number, number], fn: () => void): void {
    this.pushMatrix(n);
    try {
      fn();
    } finally {
      this.pop();
    }
  }

  /**
   * Draw `fn` and let it cast a shadow onto what is already drawn: its silhouette, offset down-right (away from the
   * upper-left key light) by (dx, dy) design units, darkens the pixels underneath by `steps` ramp steps (leaning cold,
   * ART_DIRECTION hue shift). Gives limbs, heads and weapons a contact with the body behind them.
   */
  shadowed(fn: () => void, dx = 1.1, dy = 1.8, steps = 1): void {
    const main = this.g;
    const tmp = new GlowBuffer(main.w, main.h);
    tmp.clip = main.clip;
    this.g = tmp;
    try {
      fn();
    } finally {
      this.g = main;
    }
    const ox = Math.max(1, Math.round(dx * this.s));
    const oy = Math.max(1, Math.round(dy * this.s));
    const { w, h } = main;
    const src = tmp.data;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (src[i]! >>> 24 === 0) continue;
        const tx = x + ox;
        const ty = y + oy;
        if (tx >= w || ty >= h) continue;
        const j = ty * w + tx;
        if (src[j]! >>> 24 !== 0 || main.glow[j]) continue;
        const c = main.data[j]!;
        if (c >>> 24 === 0) continue;
        main.data[j] = shadowColor(c, steps) >>> 0;
      }
    }
    for (let i = 0; i < w * h; i++) {
      const c = src[i]!;
      if (c >>> 24 === 0) continue;
      main.data[i] = c;
      main.glow[i] = tmp.glow[i]!;
    }
  }

  /** Draw `fn` clipped to the design-space region `inside` (evaluated in the transform current at the call). */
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

  /** Draw `fn` with a surface wear function (see `wear`). */
  withWear(wear: ((u: number, v: number) => number) | undefined, fn: () => void): void {
    const was = this.wear;
    this.wear = wear;
    try {
      fn();
    } finally {
      this.wear = was;
    }
  }

  /** Draw everything in `fn` as emissive (left unlit by the renderer). */
  glow(fn: () => void): void {
    const was = this.g.emitting;
    this.g.emitting = true;
    try {
      fn();
    } finally {
      this.g.emitting = was;
    }
  }

  /** Radius in px of a design radius, never thinner than `minPx`. */
  rpx(u: number, minPx = 0.5): number {
    return Math.max(minPx, u * this.s);
  }

  // ---- primitives ---------------------------------------------------------------------------------------------

  /** Tapered limb with material (or custom) shading; radii in design units (≥ minPx px). */
  capsule(x0: number, y0: number, x1: number, y1: number, r0: number, r1: number, fill: Material | ShadeFn, minPx = 0.5): void {
    const [a, b] = this.P(x0, y0);
    const [c, d] = this.P(x1, y1);
    const wear = this.wear;
    const sh: ShadeFn =
      typeof fill === 'function'
        ? fill
        : wear
          ? (s, _t, x, y) => {
              const [u, v] = this.U(x + 0.5, y + 0.5);
              return tone(fill, s + wear(u, v), x, y);
            }
          : (s, _t, x, y) => tone(fill, s, x, y);
    this.g.capsule(a, b, c, d, this.rpx(r0, minPx), this.rpx(r1, minPx), sh, LIGHT_DIR);
  }

  /** A chain of capsules through the points (radius interpolated from r0 to r1 along the chain). */
  chain(pts: readonly Pt[], r0: number, r1: number, fill: Material | ShadeFn, minPx = 0.5): void {
    const n = pts.length - 1;
    for (let i = 0; i < n; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      this.capsule(a[0], a[1], b[0], b[1], lerp(r0, r1, i / n), lerp(r0, r1, (i + 1) / n), fill, minPx);
    }
  }

  /** A 1 px dark rim just outside a polygon (an inner line separating overlapping parts), drawn before it. */
  rimPoly(pts: readonly Pt[], c: number): void {
    const d = 1 / this.s;
    for (const [ox, oy] of [[d, 0], [-d, 0], [0, d], [0, -d]] as const) this.poly(pts.map(([x, y]) => [x + ox, y + oy] as const), c);
  }

  /** Filled polygon in design units. */
  poly(pts: readonly Pt[], fill: PxFill): void {
    this.g.fillPolygon(
      pts.map(([x, y]) => this.P(x, y)),
      fill,
    );
  }

  /**
   * Fill every pixel whose centre satisfies `inside(u, v)` (design coords) inside the design-space box. The
   * fill receives screen px and design coords.
   */
  region(x0: number, y0: number, x1: number, y1: number, inside: (u: number, v: number) => boolean, fill: (x: number, y: number, u: number, v: number) => number): void {
    const corners = [this.P(x0, y0), this.P(x1, y0), this.P(x0, y1), this.P(x1, y1)];
    const minX = Math.floor(Math.min(...corners.map((c) => c[0]))) - 1;
    const maxX = Math.ceil(Math.max(...corners.map((c) => c[0]))) + 1;
    const minY = Math.floor(Math.min(...corners.map((c) => c[1]))) - 1;
    const maxY = Math.ceil(Math.max(...corners.map((c) => c[1]))) + 1;
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const [u, v] = this.U(x + 0.5, y + 0.5);
        if (!inside(u, v)) continue;
        this.g.plot(x, y, fill(x, y, u, v));
      }
    }
  }

  /** Filled ellipse (design centre and radii); the fill gets screen px and the normalised offset (nx, ny). */
  ellipse(cx: number, cy: number, rx: number, ry: number, fill: number | ((x: number, y: number, nx: number, ny: number) => number)): void {
    // grow by a hair so tiny ellipses still cover a pixel
    const ex = rx + 0.35 / this.s;
    const ey = ry + 0.35 / this.s;
    this.region(cx - ex, cy - ey, cx + ex, cy + ey, (u, v) => {
      const nx = (u - cx) / ex;
      const ny = (v - cy) / ey;
      return nx * nx + ny * ny <= 1;
    }, (x, y, u, v) => (typeof fill === 'number' ? fill : fill(x, y, (u - cx) / rx, (v - cy) / ry)));
  }

  /** Shaded ball / dome: light from the upper left on screen, `bias` lifts or sinks the whole thing. */
  sphere(cx: number, cy: number, rx: number, ry: number, m: Material, bias = 0): void {
    const wear = this.wear;
    this.ellipse(cx, cy, rx, ry, (x, y, nx, ny) => {
      let s = (-nx * 0.72 - ny * 0.7) * 0.95 + bias + 0.05;
      if (wear) {
        const [u, v] = this.U(x + 0.5, y + 0.5);
        s += wear(u, v);
      }
      const rim = nx * nx + ny * ny;
      return tone(m, rim > 0.82 && s < 0 ? s - 0.35 : s, x, y);
    });
  }

  /** 1 px line between two design points (pixel centres, Bresenham). */
  line(x0: number, y0: number, x1: number, y1: number, c: PxFill): void {
    const [a, b] = this.ip(x0, y0);
    const [e, f] = this.ip(x1, y1);
    this.g.line(a, b, e, f, c);
  }

  polyline(pts: readonly Pt[], c: PxFill): void {
    for (let i = 0; i + 1 < pts.length; i++) this.line(pts[i]![0], pts[i]![1], pts[i + 1]![0], pts[i + 1]![1], c);
  }

  /** One pixel at a design point. */
  dot(x: number, y: number, c: number): void {
    const [a, b] = this.ip(x, y);
    this.g.plot(a, b, c);
  }

  /** A pixel-sized block (w × h px) whose top-left pixel holds the design point. */
  block(x: number, y: number, w: number, h: number, c: number): void {
    const [a, b] = this.ip(x, y);
    this.g.fillRect(a, b, w, h, c);
  }

  /** Recolour already-drawn pixels inside a design region (shadows cast by brims, wet stains). */
  tint(x0: number, y0: number, x1: number, y1: number, inside: (u: number, v: number) => boolean, fn: (c: number, x: number, y: number) => number): void {
    const g = this.g;
    const corners = [this.P(x0, y0), this.P(x1, y0), this.P(x0, y1), this.P(x1, y1)];
    const minX = Math.max(0, Math.floor(Math.min(...corners.map((c) => c[0]))) - 1);
    const maxX = Math.min(g.w - 1, Math.ceil(Math.max(...corners.map((c) => c[0]))) + 1);
    const minY = Math.max(0, Math.floor(Math.min(...corners.map((c) => c[1]))) - 1);
    const maxY = Math.min(g.h - 1, Math.ceil(Math.max(...corners.map((c) => c[1]))) + 1);
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const i = y * g.w + x;
        const c = g.data[i]!;
        if (c >>> 24 === 0 || g.glow[i]) continue;
        const [u, v] = this.U(x + 0.5, y + 0.5);
        if (!inside(u, v)) continue;
        g.data[i] = fn(c, x, y) >>> 0;
      }
    }
  }

  /** Erase pixels (holes, notches) inside a design region. */
  erase(x0: number, y0: number, x1: number, y1: number, inside: (u: number, v: number) => boolean): void {
    const g = this.g;
    const corners = [this.P(x0, y0), this.P(x1, y1), this.P(x0, y1), this.P(x1, y0)];
    const minX = Math.max(0, Math.floor(Math.min(...corners.map((c) => c[0]))) - 1);
    const maxX = Math.min(g.w - 1, Math.ceil(Math.max(...corners.map((c) => c[0]))) + 1);
    const minY = Math.max(0, Math.floor(Math.min(...corners.map((c) => c[1]))) - 1);
    const maxY = Math.min(g.h - 1, Math.ceil(Math.max(...corners.map((c) => c[1]))) + 1);
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const [u, v] = this.U(x + 0.5, y + 0.5);
        if (inside(u, v)) g.set(x, y, 0);
      }
    }
  }
}

/** Soft cloth tone: light value v in [-1, 1] dithered at the band edges (ART_DIRECTION §6: cloth is soft). */
export function clothTone(m: Material, v: number, x: number, y: number): number {
  return tone({ ...m, soft: true }, v, x, y);
}

/**
 * A colour pushed `steps` down its own ramp for a cast shadow / occlusion. Below the bottom of a warm ramp it crosses
 * into cold violet-black (STYLE RULES v2 §10: darks lean indigo / violet, never neutral).
 */
export function shadowColor(c: number, steps = 1): number {
  if (c === INK) return c;
  const ref = rampOf(c);
  if (!ref) return c;
  const i = ref.index - steps;
  if (i >= 1 || (i === 0 && (ref.ramp === 'stone' || ref.ramp === 'blood' || ref.ramp === 'violet'))) return PAL[ref.ramp][Math.max(0, i)]!;
  if (ref.ramp === 'blood') return PAL.blood[0]!;
  if (ref.ramp === 'stone') return PAL.stone[1]!;
  // warm ramps cross into the cold indigo of the night ramp (STYLE RULES v2 §10)
  return PAL.night[i >= 0 ? 2 : 1]!;
}

/** Dithered pick between two colours. */
export function dpick(a: number, b: number, t: number, x: number, y: number): number {
  return t > bayer4(x, y) ? b : a;
}

export interface FinishOptions {
  /** 0..1 dithered bone-white flash */
  flash?: number;
  /** rim-light steps on the light-facing silhouette edge (default 1) */
  rim?: number;
  /** skip the ink outline (never for actors) */
  noOutline?: boolean;
  /** outline colour (default ink; far ranks use a fogged dark, STYLE RULES v2 §11) */
  outlineColor?: number;
  /** cold rim light on the right-hand (back-lit) silhouette edge, STYLE RULES v2 §12 */
  coldRim?: number;
  /** contact shadow ellipse on the floor (px, relative to the origin): centre x, half width, half height */
  contact?: { cx: number; rx: number; ry: number };
}

export interface Finished {
  buf: PixelBuffer;
  ox: number;
  oy: number;
  emissive?: Uint8Array;
}

/**
 * Post passes for a figure drawn in a GlowBuffer: rim light on the upper-left silhouette edge, 1 px ink outline
 * around the whole silhouette, optional hit flash, palette clamp, crop to the art (+1 px) with the origin moved
 * along. `ox, oy` is the origin inside the uncropped buffer.
 */
export function finish(g: GlowBuffer, ox: number, oy: number, o: FinishOptions = {}): Finished {
  const rimSteps = o.rim ?? 1;
  if (rimSteps) {
    const src = g.data.slice();
    const { w, h } = g;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const c = src[i]!;
        if (c >>> 24 === 0 || g.glow[i]) continue;
        const left = x === 0 ? 0 : src[i - 1]!;
        const up = y === 0 ? 0 : src[i - w]!;
        if (left >>> 24 === 0 || up >>> 24 === 0) {
          const ref = rampOf(c);
          // ink stays ink; the rim never lifts dark voids
          if (ref && !(ref.ramp === 'stone' && ref.index === 0)) g.data[i] = shiftColor(c, rimSteps);
        }
      }
    }
  }
  if (o.coldRim) {
    // the cold back light catches every edge that faces right (the moon side, STYLE RULES v2 §12): a continuous 1 px
    // line down the right of the silhouette and over its upper-right shoulders; ink, wounds and glow keep their colour
    const src = g.data.slice();
    const { w, h } = g;
    const op = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && src[y * w + x]! >>> 24 !== 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!op(x, y) || g.glow[i]) continue;
        const right = !op(x + 1, y);
        const upRight = !op(x + 1, y - 1) && !op(x, y - 1);
        if (!right && !upRight) continue;
        if (!op(x - 1, y)) continue; // 1 px slivers stay as they are
        const c = src[i]!;
        if (c === INK) continue;
        const ref = rampOf(c);
        if (ref && (ref.ramp === 'blood' || ref.ramp === 'gold')) continue;
        g.data[i] = o.coldRim >>> 0;
      }
    }
  }
  if (!o.noOutline) outline(g, { color: o.outlineColor ?? INK });
  if (o.flash && o.flash > 0) hitFlash(g, o.flash);
  if (o.contact) contactShadow(g, ox + o.contact.cx, oy, o.contact.rx, o.contact.ry);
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

/**
 * Squashed contact shadow on the floor under a figure (STYLE RULES v2 §7): fills only empty pixels, darkest at the
 * contact (night[1]) fading to night[2] at the rim; never outlined.
 */
export function contactShadow(g: PixelBuffer, cx: number, cy: number, rx: number, ry: number): void {
  if (rx < 1) return;
  ry = Math.max(1, ry);
  const x0 = Math.floor(cx - rx);
  const x1 = Math.ceil(cx + rx);
  const y0 = Math.floor(cy - ry);
  const y1 = Math.ceil(cy + ry);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (x < 0 || y < 0 || x >= g.w || y >= g.h) continue;
      const nx = (x + 0.5 - cx) / rx;
      const ny = (y + 0.5 - cy) / ry;
      const d = nx * nx + ny * ny;
      if (d > 1) continue;
      const i = y * g.w + x;
      if (g.data[i]! >>> 24 !== 0) continue;
      g.data[i] = (d < 0.45 ? PAL.night[1]! : PAL.night[2]!) >>> 0;
    }
  }
}

/**
 * Hit flash: every colour jumps up its own ramp and a bone-white glow eats in from the silhouette edge, solid at
 * the rim and Bayer-dithered further in, so the figure (face, wounds) stays readable under the flash.
 */
export function hitFlash(g: PixelBuffer, amount: number): void {
  const { w, h } = g;
  const steps = Math.round(amount * 3.4);
  const white = PAL.bone[7]!;
  // distance (in px, 4-connected) from the outside, up to 5
  const dist = new Uint8Array(w * h);
  const queue: number[] = [];
  for (let i = 0; i < w * h; i++) {
    const c = g.data[i]!;
    if (c >>> 24 === 0 || c === INK) {
      dist[i] = 0;
      continue;
    }
    dist[i] = 255;
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (dist[i] !== 255) continue;
      const out = (xx: number, yy: number) => xx < 0 || yy < 0 || xx >= w || yy >= h || dist[yy * w + xx] === 0;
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
  const reach = amount * 6; // how deep the white eats in (px)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const c = g.data[i]!;
      if (c >>> 24 === 0 || c === INK) continue;
      const d = dist[i]!;
      const lifted = steps ? shiftColor(c, steps) : c;
      const t = d >= 255 ? 0 : 1 - (d - 1) / Math.max(1, reach);
      g.data[i] = (t >= 0.85 || (t > 0 && t > bayer4(x, y)) ? white : lifted) >>> 0;
    }
  }
}

/** Colour helper: ramp colour with clamping (`c('bone', 5)`). */
export const c = ramp;

export { INK, PAL, shiftColor, tone };
