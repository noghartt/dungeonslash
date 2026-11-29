// The working frame of the mind passes: one palette index per pixel, plus the generic passes every effect is
// built from (radial shade with Bayer-dithered bands, dithered remaps, warps, grain, palette-safe colour fringe)
// and small drawing helpers for apparitions.

import { PixelBuffer } from '../../../pixel/buffer';
import { BAYER4, BAYER8 } from '../../../pixel/dither';
import { PALETTE_U32 } from '../../../pixel/palette';
import { fbm2, hash3 } from '../../../pixel/prng';
import { INK_I, LUM, SHADE, SHADE_MAX, indexLut } from './pal';

const B4 = Uint8Array.from(BAYER4);
const B8 = Uint8Array.from(BAYER8);
const PAL32 = Uint32Array.from(PALETTE_U32);

/** Share of every level of a radial pass that stays flat before it starts to dither into the next (ART_DIRECTION §7: stepped bands, narrow Bayer edges). */
const BAND_HOLD = 0.62;

/** Transparent in an `IndexSprite`. */
export const CLEAR = 255;

/** A small piece of palette art as indices (CLEAR = nothing). */
export interface IndexSprite {
  w: number;
  h: number;
  data: Uint8Array;
}

export function toIndexSprite(buf: PixelBuffer): IndexSprite {
  const lut = indexLut();
  const data = new Uint8Array(buf.w * buf.h);
  for (let i = 0; i < data.length; i++) {
    const c = buf.data[i]!;
    data[i] = c >>> 24 < 128 ? CLEAR : lut[(((c & 255) >> 2) << 12) | ((((c >>> 8) & 255) >> 2) << 6) | (((c >>> 16) & 255) >> 2)]!;
  }
  return { w: buf.w, h: buf.h, data };
}

export interface RadialShape {
  cx: number;
  cy: number;
  /** half axes in pixels: distance 1 lies on this ellipse */
  rx: number;
  ry: number;
  /** how far the static noise field pushes the distance (0 = a clean ellipse, 0.15 = ragged) */
  ragged?: number;
}

export class MindFrame {
  readonly w: number;
  readonly h: number;
  idx: Uint8Array;
  tmp: Uint8Array;
  /** static fbm noise 0..255 (organic edges) */
  readonly noise: Uint8Array;
  /** distance to the nearest screen edge in pixels (capped at 255) */
  readonly edge: Uint8Array;
  private readonly lut = new Uint8Array(256);

  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.idx = new Uint8Array(w * h);
    this.tmp = new Uint8Array(w * h);
    this.noise = new Uint8Array(w * h);
    this.edge = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        this.noise[y * w + x] = Math.min(255, Math.floor(fbm2(x / 46, y / 34, 77, 4) * 256));
        this.edge[y * w + x] = Math.min(255, x, y, w - 1 - x, h - 1 - y);
      }
    }
  }

  load(frame: PixelBuffer): this {
    const lut = indexLut();
    const src = frame.data;
    const idx = this.idx;
    for (let i = 0; i < idx.length; i++) {
      const c = src[i]!;
      idx[i] = lut[(((c & 255) >> 2) << 12) | ((((c >>> 8) & 255) >> 2) << 6) | (((c >>> 16) & 255) >> 2)]!;
    }
    return this;
  }

  store(frame: PixelBuffer): void {
    const dst = frame.data;
    const idx = this.idx;
    for (let i = 0; i < idx.length; i++) dst[i] = PAL32[idx[i]!]!;
  }

  swap(): void {
    const t = this.idx;
    this.idx = this.tmp;
    this.tmp = t;
  }

  // ---- colour passes ---------------------------------------------------------------------------------------------

  /**
   * Remap by distance from a centre: `level(d)` gives a (fractional) level per distance (1 = on the ellipse), each
   * level holds flat and only its last third is Bayer-dithered into the next, and `tables[level]` remaps the pixel. With `SHADE` this is a stepped, dithered
   * vignette; with `[SAME, GREY]` a drain of colour that grows outward.
   */
  radial(shape: RadialShape, level: (d: number) => number, tables: readonly Uint8Array[] = SHADE): void {
    const { w, h, idx, noise, lut } = this;
    const maxLevel = tables.length - 1;
    // distance² is quantized to 0..255 over 0..MAXD²
    const MAXD = 2.2;
    let any = false;
    for (let q = 0; q < 256; q++) {
      const d = Math.sqrt((q + 0.5) / 256) * MAXD;
      let l = Math.max(0, Math.min(maxLevel, level(d)));
      // stepped like the world's light: each level holds flat, and only the last third of it dithers into the next
      const whole = Math.floor(l);
      const frac = l - whole;
      l = whole + (frac <= BAND_HOLD ? 0 : (frac - BAND_HOLD) / (1 - BAND_HOLD));
      const v = Math.round(l * 16);
      lut[q] = v > 255 ? 255 : v;
      if (v > 0) any = true;
    }
    if (!any) return;
    const ragged = Math.round((shape.ragged ?? 0) * 256);
    const kq = 256 / (MAXD * MAXD);
    const irx = 1 / shape.rx;
    const iry = 1 / shape.ry;
    // the untouched middle (a vignette's clear centre) is skipped row by row: find the first distance that does anything
    let qFirst = 0;
    while (qFirst < 256 && lut[qFirst] === 0) qFirst++;
    let qLast = 255;
    while (qLast >= 0 && lut[qLast] === 0) qLast--;
    const centreClear = qFirst > 0 && qLast === 255;
    const qSafe = Math.max(0, qFirst - (ragged >> 1) - 2);
    for (let y = 0; y < h; y++) {
      const dy = (y + 0.5 - shape.cy) * iry;
      const dy2 = dy * dy;
      const row = y * w;
      const by = (y & 3) << 2;
      let skip0 = w;
      let skip1 = w;
      if (centreClear) {
        const d2 = qSafe / kq - dy2;
        if (d2 > 0) {
          const half = Math.sqrt(d2) * shape.rx;
          skip0 = Math.ceil(shape.cx - half);
          skip1 = Math.floor(shape.cx + half);
        }
      }
      for (let x = 0; x < w; x++) {
        if (x === skip0) {
          x = skip1;
          if (x >= w) break;
        }
        const dx = (x + 0.5 - shape.cx) * irx;
        let q = ((dx * dx + dy2) * kq) | 0;
        if (ragged) q += ((noise[row + x]! - 128) * ragged) >> 8;
        const v = lut[q < 0 ? 0 : q > 255 ? 255 : q]!;
        if (v === 0) continue;
        const l = (v + B4[by | (x & 3)]!) >> 4;
        if (l > 0) idx[row + x] = tables[l > maxLevel ? maxLevel : l]![idx[row + x]!]!;
      }
    }
  }

  /** Remap a Bayer-dithered share (`amount` 0..1) of all pixels. */
  mix(tableTo: Uint8Array, amount: number): void {
    if (amount <= 0) return;
    const { w, h, idx } = this;
    const th = Math.round(amount * 64);
    if (th >= 64) {
      for (let i = 0; i < idx.length; i++) idx[i] = tableTo[idx[i]!]!;
      return;
    }
    for (let y = 0; y < h; y++) {
      const row = y * w;
      const by = (y & 7) << 3;
      for (let x = 0; x < w; x++) if (B8[by | (x & 7)]! < th) idx[row + x] = tableTo[idx[row + x]!]!;
    }
  }

  /** Remap every pixel. */
  remap(t: Uint8Array): void {
    const idx = this.idx;
    for (let i = 0; i < idx.length; i++) idx[i] = t[idx[i]!]!;
  }

  /**
   * Film grain: about one pixel in `gap` moves one step darker or lighter (`up`/`down` tables), at positions that
   * change with `frame` (step the time at 8–12 fps: the grain boils, it never crawls).
   */
  grain(gap: number, frame: number, down: Uint8Array, up: Uint8Array | null, seed = 0, minLum = 0): void {
    if (gap < 1) gap = 1;
    const idx = this.idx;
    const n = idx.length;
    let s = hash3(frame, seed, 911) | 1;
    let i = 0;
    const span = gap * 2 - 1;
    for (;;) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      i += 1 + (((s >>> 8) * span) >>> 24);
      if (i >= n) break;
      const p = idx[i]!;
      if (LUM[p]! < minLum) continue;
      idx[i] = up && s & 0x40000000 ? up[p]! : down[p]!;
    }
  }

  /**
   * Palette-safe colour fringe (the eye's chromatic split under stress): where brightness jumps along a row, the
   * dark pixel beside a bright one takes the bright one's value on another ramp: `left` when the bright pixel is
   * on its left, `right` when it is on its right. Only the sides of the view split: nothing inside `inner` (a
   * share of the half-width, e.g. 0.65 = the outer 35 %), 1 px beyond it, 2 px in the outermost part, so the
   * middle of the view (the focal enemy) stays crisp.
   */
  fringe(left: Uint8Array, right: Uint8Array, inner: number, contrast = 46): void {
    if (inner >= 1) return;
    const { w, h, idx, tmp } = this;
    tmp.set(idx);
    const cx = w / 2;
    const x1 = Math.min(cx - 2, Math.max(0, Math.ceil(inner * cx)));
    const x2 = Math.min(cx - 2, Math.ceil((inner + (1 - inner) * 0.55) * cx));
    const spans: readonly (readonly [number, number, number])[] = [
      [2, Math.floor(cx - x2), 2],
      [Math.max(2, Math.floor(cx - x2)), Math.floor(cx - x1), 1],
      [Math.ceil(cx + x1), Math.min(w - 2, Math.ceil(cx + x2)), 1],
      [Math.ceil(cx + x2), w - 2, 2],
    ];
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (const [xa, xb, reach] of spans) {
        let lPrev = LUM[tmp[row + xa - reach]!]!;
        for (let k = row + xa; k < row + xb; k++) {
          const l = LUM[tmp[k]!]!;
          if (lPrev - l > contrast) idx[k] = left[tmp[k - reach]!]!;
          else if (LUM[tmp[k + reach]!]! - l > contrast) idx[k] = right[tmp[k + reach]!]!;
          lPrev = reach === 1 ? l : LUM[tmp[k + 1 - reach]!]!;
        }
      }
    }
  }

  // ---- geometry passes -------------------------------------------------------------------------------------------

  /** Move the whole frame by whole pixels; the uncovered border repeats the edge (no black bars). */
  shake(dx: number, dy: number): void {
    dx |= 0;
    dy |= 0;
    if (dx === 0 && dy === 0) return;
    const { w, h, idx, tmp } = this;
    for (let y = 0; y < h; y++) {
      const sy = Math.min(h - 1, Math.max(0, y - dy)) * w;
      const row = y * w;
      for (let x = 0; x < w; x++) tmp[row + x] = idx[sy + Math.min(w - 1, Math.max(0, x - dx))]!;
    }
    this.swap();
  }

  /** Shift each row sideways by `dxOf(y)` whole pixels (tearing, shivers). */
  shiftRows(dxOf: (y: number) => number): void {
    const { w, h, idx, tmp } = this;
    for (let y = 0; y < h; y++) {
      const d = dxOf(y) | 0;
      const row = y * w;
      if (d === 0) {
        tmp.set(idx.subarray(row, row + w), row);
        continue;
      }
      for (let x = 0; x < w; x++) tmp[row + x] = idx[row + Math.min(w - 1, Math.max(0, x - d))]!;
    }
    this.swap();
  }

  /**
   * Breathing warp: every row is scaled sideways about `cx` by `sx(y)` and every column up and down about `cy` by
   * `sy(x)` (1 = unchanged, 1.03 = 3 % wider). Nearest sampling: pixels stay whole.
   */
  breathe(cx: number, cy: number, sx: (y: number) => number, sy: (x: number) => number): void {
    const { w, h, idx, tmp } = this;
    const colScale = new Int32Array(w);
    for (let x = 0; x < w; x++) colScale[x] = Math.round(65536 / sy(x));
    for (let y = 0; y < h; y++) {
      const rs = Math.round(65536 / sx(y));
      const row = y * w;
      for (let x = 0; x < w; x++) {
        let u = Math.round(cx + (((x - cx) * rs) >> 16));
        let v = Math.round(cy + (((y - cy) * colScale[x]!) >> 16));
        if (u < 0) u = 0;
        else if (u >= w) u = w - 1;
        if (v < 0) v = 0;
        else if (v >= h) v = h - 1;
        tmp[row + x] = idx[v * w + u]!;
      }
    }
    this.swap();
  }

  // ---- drawing ---------------------------------------------------------------------------------------------------

  inside(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }

  get(x: number, y: number): number {
    return x >= 0 && y >= 0 && x < this.w && y < this.h ? this.idx[y * this.w + x]! : INK_I;
  }

  lum(x: number, y: number): number {
    return LUM[this.get(x | 0, y | 0)]!;
  }

  put(x: number, y: number, i: number): void {
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.idx[y * this.w + x] = i;
  }

  /** Remap one pixel through a table. */
  map(x: number, y: number, t: Uint8Array): void {
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) {
      const k = y * this.w + x;
      this.idx[k] = t[this.idx[k]!]!;
    }
  }

  /** Remap a rectangle; `amount` < 1 dithers. */
  mapRect(x0: number, y0: number, rw: number, rh: number, t: Uint8Array, amount = 1): void {
    const x1 = Math.min(this.w, x0 + rw);
    const y1 = Math.min(this.h, y0 + rh);
    const th = Math.round(amount * 16);
    for (let y = Math.max(0, y0); y < y1; y++) {
      for (let x = Math.max(0, x0); x < x1; x++) {
        if (th < 16 && B4[((y & 3) << 2) | (x & 3)]! >= th) continue;
        const k = y * this.w + x;
        this.idx[k] = t[this.idx[k]!]!;
      }
    }
  }

  /**
   * Draw an index sprite. `amount` < 1 stipples it (ghosts); `map` remaps what is under each sprite pixel instead
   * of copying the sprite's colour (shadows, faint glyphs); `flipX` mirrors.
   */
  blit(s: IndexSprite, dx: number, dy: number, o: { amount?: number; map?: Uint8Array; flipX?: boolean; phase?: number; recolor?: Uint8Array } = {}): void {
    const { w, h, idx } = this;
    const th = Math.round((o.amount ?? 1) * 16);
    if (th <= 0) return;
    const ph = o.phase ?? 0;
    dx |= 0;
    dy |= 0;
    for (let sy = 0; sy < s.h; sy++) {
      const y = dy + sy;
      if (y < 0 || y >= h) continue;
      for (let sx = 0; sx < s.w; sx++) {
        const p = s.data[sy * s.w + (o.flipX ? s.w - 1 - sx : sx)]!;
        if (p === CLEAR) continue;
        const x = dx + sx;
        if (x < 0 || x >= w) continue;
        if (th < 16 && B4[(((y + ph) & 3) << 2) | ((x + ph) & 3)]! >= th) continue;
        const k = y * w + x;
        idx[k] = o.map ? o.map[idx[k]!]! : o.recolor ? o.recolor[p]! : p;
      }
    }
  }

  /** A line of single pixels through a table or as a colour. */
  line(x0: number, y0: number, x1: number, y1: number, color: number | Uint8Array): void {
    x0 = Math.round(x0);
    y0 = Math.round(y0);
    x1 = Math.round(x1);
    y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (let n = 0; n < 2000; n++) {
      if (typeof color === 'number') this.put(x0, y0, color);
      else this.map(x0, y0, color);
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

  /** Mean brightness (0..255) of a block, sampled sparsely. */
  blockLum(x0: number, y0: number, bw: number, bh: number): number {
    let sum = 0;
    let n = 0;
    for (let y = Math.max(0, y0); y < Math.min(this.h, y0 + bh); y += 2) {
      for (let x = Math.max(0, x0); x < Math.min(this.w, x0 + bw); x += 2) {
        sum += LUM[this.idx[y * this.w + x]!]!;
        n++;
      }
    }
    return n ? sum / n : 0;
  }
}

export { SHADE_MAX };

const frames = new Map<string, MindFrame>();
/** The shared working frame for a size (buffers are reused between calls). */
export function mindFrame(w: number, h: number): MindFrame {
  const key = `${w}x${h}`;
  let f = frames.get(key);
  if (!f) frames.set(key, (f = new MindFrame(w, h)));
  return f;
}
