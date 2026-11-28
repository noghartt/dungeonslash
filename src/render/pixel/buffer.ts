// PixelBuffer: a DOM-free RGBA pixel grid with pixel-perfect drawing primitives.
//
// All art is built in PixelBuffers (deterministic, testable under Node) and turned into canvases only at the end
// (see canvas.ts). Colours are packed 0xAABBGGRR ints from palette.ts; alpha 0 = transparent. Drawing never
// anti-aliases: shapes are sampled at pixel centres.

import { alpha, blue, green, red, rgba } from './palette';
import { bayer4 } from './dither';

export type ColorFn = (x: number, y: number) => number;
export type Fill = number | ColorFn;

const resolve = (f: Fill, x: number, y: number): number => (typeof f === 'number' ? f : f(x, y));

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface BlitOptions {
  flipX?: boolean;
  flipY?: boolean;
  /** Map each source colour before writing (palette swaps, flashes, shading). Return 0 to skip. */
  map?: (c: number, x: number, y: number) => number;
  /** Only write where the destination is already opaque (clip to existing art). */
  clipToDest?: boolean;
}

export class PixelBuffer {
  readonly w: number;
  readonly h: number;
  readonly data: Uint32Array;

  constructor(w: number, h: number, data?: Uint32Array) {
    if (!Number.isInteger(w) || !Number.isInteger(h) || w <= 0 || h <= 0) throw new Error(`bad size ${w}x${h}`);
    this.w = w;
    this.h = h;
    this.data = data ?? new Uint32Array(w * h);
    if (this.data.length !== w * h) throw new Error('data length mismatch');
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }

  get(x: number, y: number): number {
    x |= 0;
    y |= 0;
    return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.data[y * this.w + x]! : 0;
  }

  /** Raw write (also writes transparent). */
  set(x: number, y: number, c: number): void {
    x = Math.floor(x);
    y = Math.floor(y);
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.data[y * this.w + x] = c >>> 0;
  }

  /** Write an opaque colour; transparent colours are a no-op (so ColorFns can return 0 to skip). */
  plot(x: number, y: number, c: number): void {
    if (c >>> 24 === 0) return;
    x = Math.floor(x);
    y = Math.floor(y);
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.data[y * this.w + x] = c >>> 0;
  }

  /**
   * Source-over blend of `c` (its own alpha times `a`, in [0,1]) onto the pixel (fog, glows; quantize
   * afterwards). A transparent `c` changes nothing.
   */
  blend(x: number, y: number, c: number, a: number): void {
    x = Math.floor(x);
    y = Math.floor(y);
    a *= alpha(c) / 255;
    if (a <= 0 || x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    c = (c | 0xff000000) >>> 0;
    const i = y * this.w + x;
    const d = this.data[i]!;
    if (a >= 1 || alpha(d) === 0) {
      this.data[i] = a >= 1 ? c >>> 0 : rgba(red(c), green(c), blue(c), Math.round(255 * a));
      return;
    }
    // Porter-Duff source-over: out = src + dst * (1 - src)
    const da = alpha(d) / 255;
    const oa = a + da * (1 - a);
    const k = (da * (1 - a)) / oa;
    const s = a / oa;
    this.data[i] = rgba(
      red(d) * k + red(c) * s,
      green(d) * k + green(c) * s,
      blue(d) * k + blue(c) * s,
      Math.round(255 * oa),
    );
  }

  /** Ordered-dither "transparency": writes `c` where alpha beats the Bayer threshold (stays on-palette). */
  stipple(x: number, y: number, c: number, a: number): void {
    if (a > bayer4(x, y)) this.plot(x, y, c);
  }

  clear(c = 0): this {
    this.data.fill(c >>> 0);
    return this;
  }

  clone(): PixelBuffer {
    return new PixelBuffer(this.w, this.h, this.data.slice());
  }

  copyFrom(src: PixelBuffer): this {
    if (src.w !== this.w || src.h !== this.h) throw new Error('copyFrom size mismatch');
    this.data.set(src.data);
    return this;
  }

  crop(x: number, y: number, w: number, h: number): PixelBuffer {
    const out = new PixelBuffer(w, h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) out.data[j * w + i] = this.get(x + i, y + j);
    return out;
  }

  /** Bounding box of opaque pixels (undefined if empty). */
  bounds(): Rect | undefined {
    let x0 = this.w;
    let y0 = this.h;
    let x1 = -1;
    let y1 = -1;
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (this.data[y * this.w + x]! >>> 24 !== 0) {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
    return x1 < 0 ? undefined : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }

  /** Replace every opaque pixel by fn(c, x, y). */
  map(fn: (c: number, x: number, y: number) => number): this {
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const i = y * this.w + x;
        const c = this.data[i]!;
        if (c >>> 24 !== 0) this.data[i] = fn(c, x, y) >>> 0;
      }
    }
    return this;
  }

  // ---- shapes -------------------------------------------------------------------------------------------------

  fillRect(x: number, y: number, w: number, h: number, f: Fill): this {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.w, Math.floor(x + w));
    const y1 = Math.min(this.h, Math.floor(y + h));
    for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) this.plot(i, j, resolve(f, i, j));
    return this;
  }

  strokeRect(x: number, y: number, w: number, h: number, f: Fill): this {
    this.hline(x, x + w - 1, y, f);
    this.hline(x, x + w - 1, y + h - 1, f);
    this.vline(x, y, y + h - 1, f);
    this.vline(x + w - 1, y, y + h - 1, f);
    return this;
  }

  hline(x0: number, x1: number, y: number, f: Fill): this {
    const a = Math.min(x0, x1);
    const b = Math.max(x0, x1);
    for (let x = a; x <= b; x++) this.plot(x, y, resolve(f, x, y));
    return this;
  }

  vline(x: number, y0: number, y1: number, f: Fill): this {
    const a = Math.min(y0, y1);
    const b = Math.max(y0, y1);
    for (let y = a; y <= b; y++) this.plot(x, y, resolve(f, x, y));
    return this;
  }

  /** Bresenham line between integer points (inclusive). */
  line(x0: number, y0: number, x1: number, y1: number, f: Fill): this {
    linePoints(x0, y0, x1, y1, (x, y) => this.plot(x, y, resolve(f, x, y)));
    return this;
  }

  polyline(points: readonly (readonly [number, number])[], f: Fill, closed = false): this {
    for (let i = 0; i + 1 < points.length; i++) {
      const a = points[i]!;
      const b = points[i + 1]!;
      this.line(a[0], a[1], b[0], b[1], f);
    }
    if (closed && points.length > 2) {
      const a = points[points.length - 1]!;
      const b = points[0]!;
      this.line(a[0], a[1], b[0], b[1], f);
    }
    return this;
  }

  /** Filled ellipse inscribed in the box [x, x+w) x [y, y+h), sampled at pixel centres. */
  fillEllipse(x: number, y: number, w: number, h: number, f: Fill): this {
    ellipsePixels(x, y, w, h, false, (px, py) => this.plot(px, py, resolve(f, px, py)));
    return this;
  }

  /** 1px ellipse outline inscribed in the box (the filled ellipse's 4-connected border). */
  strokeEllipse(x: number, y: number, w: number, h: number, f: Fill): this {
    ellipsePixels(x, y, w, h, true, (px, py) => this.plot(px, py, resolve(f, px, py)));
    return this;
  }

  /** Filled circle centred on pixel (cx, cy) with radius r (diameter 2r+1). */
  fillCircle(cx: number, cy: number, r: number, f: Fill): this {
    return this.fillEllipse(Math.round(cx - r), Math.round(cy - r), Math.round(r * 2) + 1, Math.round(r * 2) + 1, f);
  }

  /** Even-odd scanline fill of a polygon (continuous coordinates, sampled at pixel centres). */
  fillPolygon(points: readonly (readonly [number, number])[], f: Fill): this {
    polygonPixels(points, (x, y) => this.plot(x, y, resolve(f, x, y)));
    return this;
  }

  /**
   * Thick tapered segment from (x0,y0) radius r0 to (x1,y1) radius r1, coloured per pixel by `shade`, which
   * receives `s` in [-1, 1] across the limb (+1 = side facing the light, upper-left by default) and `t` in
   * [0, 1] along it. The workhorse for procedural limbs, bones, blades and drapery.
   */
  capsule(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    r0: number,
    r1: number,
    shade: (s: number, t: number, x: number, y: number) => number,
    light: readonly [number, number] = LIGHT_DIR,
  ): this {
    const minX = Math.floor(Math.min(x0 - r0, x1 - r1)) - 1;
    const maxX = Math.ceil(Math.max(x0 + r0, x1 + r1)) + 1;
    const minY = Math.floor(Math.min(y0 - r0, y1 - r1)) - 1;
    const maxY = Math.ceil(Math.max(y0 + r0, y1 + r1)) + 1;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len2 = dx * dx + dy * dy;
    for (let py = minY; py <= maxY; py++) {
      for (let px = minX; px <= maxX; px++) {
        const cx = px + 0.5;
        const cy = py + 0.5;
        let t = len2 === 0 ? 0 : ((cx - x0) * dx + (cy - y0) * dy) / len2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const qx = x0 + dx * t;
        const qy = y0 + dy * t;
        const ox = cx - qx;
        const oy = cy - qy;
        const r = r0 + (r1 - r0) * t;
        const d2 = ox * ox + oy * oy;
        if (d2 > r * r + 0.15) continue;
        const s = r > 0 ? Math.max(-1, Math.min(1, (ox * light[0] + oy * light[1]) / Math.max(r, 0.5))) : 0;
        this.plot(px, py, shade(s, t, px, py));
      }
    }
    return this;
  }

  // ---- compositing --------------------------------------------------------------------------------------------

  /** Copy opaque pixels of `src` with its top-left at (dx, dy). */
  blit(src: PixelBuffer, dx: number, dy: number, opts: BlitOptions = {}): this {
    dx = Math.round(dx);
    dy = Math.round(dy);
    const { flipX = false, flipY = false, map, clipToDest = false } = opts;
    const x0 = Math.max(0, -dx);
    const y0 = Math.max(0, -dy);
    const x1 = Math.min(src.w, this.w - dx);
    const y1 = Math.min(src.h, this.h - dy);
    for (let y = y0; y < y1; y++) {
      const sy = flipY ? src.h - 1 - y : y;
      for (let x = x0; x < x1; x++) {
        const sx = flipX ? src.w - 1 - x : x;
        let c = src.data[sy * src.w + sx]!;
        if (c >>> 24 === 0) continue;
        const di = (dy + y) * this.w + dx + x;
        if (clipToDest && this.data[di]! >>> 24 === 0) continue;
        if (map) {
          c = map(c, dx + x, dy + y);
          if (c >>> 24 === 0) continue;
        }
        this.data[di] = c >>> 0;
      }
    }
    return this;
  }

  /**
   * Nearest-neighbour rotated blit: source pivot (px, py) lands on (dx, dy), rotated by `angle` radians
   * (clockwise on screen, y down). Pixel-perfect: no blending, no off-palette colours.
   */
  blitRotated(src: PixelBuffer, px: number, py: number, dx: number, dy: number, angle: number, opts: BlitOptions = {}): this {
    // Snap tiny angles: avoids single-pixel shears on parts that are meant to be upright.
    if (Math.abs(angle) < 0.06) return this.blit(src, dx - px, dy - py, opts);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const corners: [number, number][] = [
      [-px, -py],
      [src.w - px, -py],
      [-px, src.h - py],
      [src.w - px, src.h - py],
    ];
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const [cx, cy] of corners) {
      const rx = cx * cos - cy * sin;
      const ry = cx * sin + cy * cos;
      minX = Math.min(minX, rx);
      maxX = Math.max(maxX, rx);
      minY = Math.min(minY, ry);
      maxY = Math.max(maxY, ry);
    }
    const { flipX = false, flipY = false, map, clipToDest = false } = opts;
    for (let y = Math.floor(dy + minY); y <= Math.ceil(dy + maxY); y++) {
      for (let x = Math.floor(dx + minX); x <= Math.ceil(dx + maxX); x++) {
        if (x < 0 || y < 0 || x >= this.w || y >= this.h) continue;
        const ox = x + 0.5 - dx;
        const oy = y + 0.5 - dy;
        // inverse rotation
        let sx = Math.floor(ox * cos + oy * sin + px);
        let sy = Math.floor(-ox * sin + oy * cos + py);
        if (sx < 0 || sy < 0 || sx >= src.w || sy >= src.h) continue;
        if (flipX) sx = src.w - 1 - sx;
        if (flipY) sy = src.h - 1 - sy;
        let c = src.data[sy * src.w + sx]!;
        if (c >>> 24 === 0) continue;
        const di = y * this.w + x;
        if (clipToDest && this.data[di]! >>> 24 === 0) continue;
        if (map) {
          c = map(c, x, y);
          if (c >>> 24 === 0) continue;
        }
        this.data[di] = c >>> 0;
      }
    }
    return this;
  }

  /** Blit with ordered-dither opacity in [0,1] (pixel-art "transparency" that stays on-palette). */
  blitDithered(src: PixelBuffer, dx: number, dy: number, opacity: number, opts: BlitOptions = {}): this {
    const map = opts.map;
    return this.blit(src, dx, dy, {
      ...opts,
      map: (c, x, y) => (opacity > bayer4(x, y) ? (map ? map(c, x, y) : c) : 0),
    });
  }
}

/** Default light direction for form shading: from the upper left (unit vector pointing *towards* the light). */
export const LIGHT_DIR: readonly [number, number] = [-Math.SQRT1_2, -Math.SQRT1_2];

export function linePoints(x0: number, y0: number, x1: number, y1: number, fn: (x: number, y: number, i: number) => void): void {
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
    fn(x0, y0, i++);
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

export function ellipsePixels(x: number, y: number, w: number, h: number, outlineOnly: boolean, fn: (x: number, y: number) => void): void {
  if (w <= 0 || h <= 0) return;
  const cx = x + w / 2;
  const cy = y + h / 2;
  const rx = w / 2;
  const ry = h / 2;
  const inside = (px: number, py: number) => {
    const nx = (px + 0.5 - cx) / rx;
    const ny = (py + 0.5 - cy) / ry;
    return nx * nx + ny * ny <= 1.0 + 0.5 / Math.max(rx, ry);
  };
  for (let py = Math.floor(y); py < Math.ceil(y + h); py++) {
    for (let px = Math.floor(x); px < Math.ceil(x + w); px++) {
      if (!inside(px, py)) continue;
      if (outlineOnly && inside(px - 1, py) && inside(px + 1, py) && inside(px, py - 1) && inside(px, py + 1)) continue;
      fn(px, py);
    }
  }
}

export function polygonPixels(points: readonly (readonly [number, number])[], fn: (x: number, y: number) => void): void {
  if (points.length < 3) return;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    minY = Math.min(minY, p[1]);
    maxY = Math.max(maxY, p[1]);
  }
  const xs: number[] = [];
  for (let py = Math.floor(minY); py <= Math.ceil(maxY); py++) {
    const sy = py + 0.5;
    xs.length = 0;
    for (let i = 0; i < points.length; i++) {
      const a = points[i]!;
      const b = points[(i + 1) % points.length]!;
      if ((a[1] <= sy && b[1] > sy) || (b[1] <= sy && a[1] > sy)) {
        xs.push(a[0] + ((sy - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      }
    }
    xs.sort((m, n) => m - n);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const from = Math.ceil(xs[k]! - 0.5);
      const to = Math.floor(xs[k + 1]! - 0.5);
      for (let px = from; px <= to; px++) fn(px, py);
    }
  }
}
