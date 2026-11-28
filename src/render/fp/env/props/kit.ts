// Prop drawing kit: a canvas in world units (origin on the floor / mount / hook, y up), generated natively for the
// requested pixels-per-unit (never resampled), shading helpers, and the finishing pass (1 px ink outline around the
// silhouette, then emissive flames drawn on top, unoutlined).

import { PixelBuffer } from '../../../pixel/buffer';
import { bayer4 } from '../../../pixel/dither';
import { INK, ramp, type RampName } from '../../../pixel/palette';
import { outline } from '../../../pixel/post';
import type { FpSprite } from '../../types';

export interface PropFrame {
  /** world bounds relative to the origin (units): left, right, below the origin, above it */
  left: number;
  right: number;
  down: number;
  up: number;
}

/** A drawing surface in world units: X(u) / Y(v) map units (y up from the origin) to pixels. */
export class PropCanvas {
  readonly g: PixelBuffer;
  readonly k: number;
  readonly ox: number;
  readonly oy: number;
  /** flame / glint pixels to flag as emissive (indices) */
  readonly emissive: Set<number> = new Set();
  /** emissive draws deferred until after the outline (flames, glints) */
  readonly late: ((c: PropCanvas) => void)[] = [];

  constructor(k: number, f: PropFrame, pad = 2) {
    this.k = k;
    const w = Math.ceil((f.left + f.right) * k) + pad * 2 + 1;
    const h = Math.ceil((f.down + f.up) * k) + pad * 2 + 1;
    this.g = new PixelBuffer(Math.max(3, w), Math.max(3, h));
    this.ox = pad + Math.round(f.left * k);
    this.oy = pad + Math.round(f.up * k);
  }

  /** world x (units, + right) → pixel column */
  X(u: number): number {
    return this.ox + u * this.k;
  }
  /** world y (units, + up) → pixel row */
  Y(v: number): number {
    return this.oy - v * this.k;
  }
  /** a length in units → pixels (at least `min`) */
  L(u: number, min = 1): number {
    return Math.max(min, Math.round(u * this.k));
  }

  set(x: number, y: number, c: number): void {
    this.g.set(Math.round(x), Math.round(y), c);
  }

  /** Fill every pixel whose centre passes `inside` (in pixel coords) within the box, coloured by `shade`. */
  fill(x0: number, y0: number, x1: number, y1: number, inside: (x: number, y: number) => boolean, shade: (x: number, y: number) => number): void {
    for (let y = Math.floor(Math.min(y0, y1)); y <= Math.ceil(Math.max(y0, y1)); y++) {
      for (let x = Math.floor(Math.min(x0, x1)); x <= Math.ceil(Math.max(x0, x1)); x++) {
        if (inside(x + 0.5, y + 0.5)) this.g.plot(x, y, shade(x, y));
      }
    }
  }

  /** Emissive pixel (drawn now, kept by the outline pass and flagged in the mask). */
  glow(x: number, y: number, c: number): void {
    x = Math.round(x);
    y = Math.round(y);
    if (!this.g.inBounds(x, y)) return;
    this.g.set(x, y, c);
    this.emissive.add(y * this.g.w + x);
  }

  /** Finish: ink outline around the silhouette, then the deferred emissive draws. */
  finish(): FpSprite {
    // keep emissive pixels drawn before the outline out of it (they are re-asserted after)
    const keep = [...this.emissive].map((i) => [i, this.g.data[i]!] as const);
    for (const [i] of keep) this.g.data[i] = 0;
    outline(this.g, { color: INK });
    for (const [i, c] of keep) this.g.data[i] = c;
    for (const fn of this.late) fn(this);
    let mask: Uint8Array | undefined;
    if (this.emissive.size) {
      mask = new Uint8Array(this.g.w * this.g.h);
      for (const i of this.emissive) mask[i] = 1;
    }
    return { buf: this.g, ox: this.ox, oy: this.oy, pxPerUnit: this.k, ...(mask ? { emissive: mask } : {}) };
  }
}

/** Step `v` on a ramp with an ordered dither of the fraction (amount 0 = hard bands). */
export function tone(name: RampName, v: number, x: number, y: number, amount = 0.5): number {
  return ramp(name, Math.floor(v + (bayer4(x, y) - 0.5) * amount + 0.5));
}

/** Cylinder bands across a vertical shaft (u 0..1 left→right), lit from the left. */
export function cylinder(u: number, base: number): number {
  if (u < 0.12) return base + 0.6;
  if (u < 0.3) return base + 1.6;
  if (u < 0.55) return base + 0.8;
  if (u < 0.8) return base;
  if (u < 0.93) return base - 1;
  return base - 0.5;
}

/** Thick segment with round caps in pixel space, shaded across its width (s -1..1, +1 faces the upper left). */
export function stroke(g: PixelBuffer, x0: number, y0: number, x1: number, y1: number, r: number, shade: (s: number, t: number, x: number, y: number) => number): void {
  g.capsule(x0, y0, x1, y1, r, r, shade);
}

/** Point-in-polygon (pixel coords). */
export function inPoly(pts: readonly (readonly [number, number])[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]!;
    const [xj, yj] = pts[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
