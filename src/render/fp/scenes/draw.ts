// A tiny billboard painter for the scene dressing (scenes/dressing.ts): shapes in DESIGN UNITS (1 u = 1/100 world
// unit, x right, z up from the floor), rasterised natively at the requested pxPerUnit so a prop authored for its
// distance blits 1:1. Light from the upper left, 1 px ink outline, emissive mask for flames / glints.

import { PixelBuffer, type Fill } from '../../pixel/buffer';
import { PAL, type RampName } from '../../pixel/palette';
import { outline } from '../../pixel/post';
import { noise3 } from '../../pixel/prng';
import type { FpSprite } from '../types';

export type Pt = readonly [number, number];

export class Draw {
  readonly buf: PixelBuffer;
  readonly em: Uint8Array;
  /** pixels per design unit */
  readonly u: number;
  readonly ox: number;
  readonly oy: number;
  private glowing = false;

  /** `x0..x1` × `0..top` (design units) is the box the prop lives in; the origin is (0, 0): the floor point. */
  constructor(readonly pxPerUnit: number, x0: number, x1: number, top: number, bottom = 0) {
    this.u = pxPerUnit / 100;
    const pad = 2;
    this.ox = Math.ceil(-x0 * this.u) + pad;
    this.oy = Math.ceil(top * this.u) + pad;
    this.buf = new PixelBuffer(Math.max(3, this.ox + Math.ceil(x1 * this.u) + pad + 1), Math.max(3, this.oy + Math.ceil(-bottom * this.u) + pad + 1));
    this.em = new Uint8Array(this.buf.w * this.buf.h);
  }

  X(x: number): number {
    return Math.round(this.ox + x * this.u);
  }
  Y(z: number): number {
    return Math.round(this.oy - z * this.u);
  }
  /** design length → pixels (at least `min`) */
  L(d: number, min = 1): number {
    return Math.max(min, Math.round(d * this.u));
  }

  private mark(before: Uint32Array): void {
    const d = this.buf.data;
    for (let i = 0; i < d.length; i++) if (d[i] !== before[i]) this.em[i] = this.glowing ? 1 : 0;
  }
  private paint(fn: () => void): void {
    const before = this.buf.data.slice();
    fn();
    this.mark(before);
  }

  /** Everything drawn inside `fn` is emissive. */
  glow(fn: () => void): void {
    const was = this.glowing;
    this.glowing = true;
    fn();
    this.glowing = was;
  }

  rect(x0: number, z0: number, x1: number, z1: number, f: Fill): this {
    const px = this.X(Math.min(x0, x1));
    const py = this.Y(Math.max(z0, z1));
    const w = Math.max(1, this.X(Math.max(x0, x1)) - px);
    const h = Math.max(1, this.Y(Math.min(z0, z1)) - py);
    this.paint(() => this.buf.fillRect(px, py, w, h, f));
    return this;
  }

  poly(pts: readonly Pt[], f: Fill): this {
    this.paint(() => this.buf.fillPolygon(pts.map(([x, z]) => [this.X(x), this.Y(z)] as const), f));
    return this;
  }

  ell(cx: number, cz: number, rx: number, rz: number, f: Fill): this {
    const w = Math.max(1, Math.round(rx * 2 * this.u));
    const h = Math.max(1, Math.round(rz * 2 * this.u));
    this.paint(() => this.buf.fillEllipse(Math.round(this.ox + (cx - rx) * this.u), Math.round(this.oy - (cz + rz) * this.u), w, h, f));
    return this;
  }

  line(x0: number, z0: number, x1: number, z1: number, c: number): this {
    this.paint(() => this.buf.line(this.X(x0), this.Y(z0), this.X(x1), this.Y(z1), c));
    return this;
  }

  /** A thick round bar / limb / bone of `w` design units (at least 1 px), shaded across its width. */
  bar(x0: number, z0: number, x1: number, z1: number, w: number, ramp: RampName, base: number, w1 = w): this {
    const R = PAL[ramp];
    const r0 = Math.max(0.5, (w * this.u) / 2);
    const r1 = Math.max(0.5, (w1 * this.u) / 2);
    const pick = (i: number): number => R[Math.max(0, Math.min(R.length - 1, i))]!;
    this.paint(() => this.buf.capsule(this.ox + x0 * this.u, this.oy - z0 * this.u, this.ox + x1 * this.u, this.oy - z1 * this.u, r0, r1, (s) => pick(base + (s > 0.35 ? 1 : s < -0.35 ? -1 : 0))));
    return this;
  }

  dot(x: number, z: number, c: number): this {
    const px = this.X(x);
    const py = this.Y(z);
    if (this.buf.inBounds(px, py)) {
      this.buf.set(px, py, c);
      this.em[py * this.buf.w + px] = this.glowing ? 1 : 0;
    }
    return this;
  }

  /** A box with a bevel: lit top / left arris, shadowed bottom / right, faint wear. */
  box(x0: number, z0: number, x1: number, z1: number, ramp: RampName, base: number, seed = 1): this {
    const R = PAL[ramp];
    const px0 = this.X(Math.min(x0, x1));
    const px1 = Math.max(px0 + 1, this.X(Math.max(x0, x1))) - 1;
    const py0 = this.Y(Math.max(z0, z1));
    const py1 = Math.max(py0 + 1, this.Y(Math.min(z0, z1))) - 1;
    const pick = (i: number): number => R[Math.max(0, Math.min(R.length - 1, i))]!;
    return this.rect(x0, z0, x1, z1, (x, y) => {
      let s = base;
      if (y === py0 || x === px0) s += 1;
      else if (y === py1 || x === px1) s -= 1;
      else if (noise3(x, y, seed) < 0.09) s -= 1;
      return pick(s);
    });
  }

  /** An upright cylinder (column, candle, post): lit left flank, dark right flank. */
  cyl(x0: number, z0: number, x1: number, z1: number, ramp: RampName, base: number): this {
    const R = PAL[ramp];
    const px0 = this.X(Math.min(x0, x1));
    const w = Math.max(1, this.X(Math.max(x0, x1)) - px0);
    return this.rect(x0, z0, x1, z1, (x) => {
      const t = (x - px0 + 0.5) / w;
      const s = base + (t < 0.3 ? 1 : t > 0.72 ? -1 : 0) + (t > 0.9 && w > 4 ? -1 : 0);
      return R[Math.max(0, Math.min(R.length - 1, s))]!;
    });
  }

  /** Outline, crop and hand back the billboard (origin on the floor point). */
  sprite(opts: { outline?: boolean } = {}): FpSprite {
    const b = this.buf;
    if (opts.outline !== false) {
      const before = b.data.slice();
      outline(b);
      for (let i = 0; i < before.length; i++) if (before[i] !== b.data[i]) this.em[i] = 0;
    }
    const r = b.bounds();
    if (!r) return { buf: new PixelBuffer(1, 1), ox: 0, oy: 0, pxPerUnit: this.pxPerUnit };
    const buf = b.crop(r.x, r.y, r.w, r.h);
    const emissive = new Uint8Array(r.w * r.h);
    let any = false;
    for (let y = 0; y < r.h; y++) {
      for (let x = 0; x < r.w; x++) {
        if (this.em[(r.y + y) * b.w + r.x + x]) {
          emissive[y * r.w + x] = 1;
          any = true;
        }
      }
    }
    const s: FpSprite = { buf, ox: this.ox - r.x, oy: this.oy - r.y, pxPerUnit: this.pxPerUnit };
    if (any) s.emissive = emissive;
    return s;
  }
}

/** Ramp colour with a clamped index. */
export function rc(ramp: RampName, i: number): number {
  const R = PAL[ramp];
  return R[Math.max(0, Math.min(R.length - 1, Math.round(i)))]!;
}
