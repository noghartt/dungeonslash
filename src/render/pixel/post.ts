// Post-process passes on PixelBuffers: outlines, ramp shading, flashes, palette clamp.

import { PixelBuffer } from './buffer';
import { INK, PAL, isV2Accent, quantizeLut, quantizeKey, rampOf, shiftColor, type RampName } from './palette';
import { bayer4 } from './dither';

const N4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;
const N8 = [...N4, [1, 1], [-1, 1], [1, -1], [-1, -1]] as const;

export interface OutlineOptions {
  /** Outline colour, or 'selective': the darkest-but-one colour of the touching pixel's ramp. Default INK. */
  color?: number | 'selective';
  /** Include diagonal neighbours (thicker, rounder outline). Default false (crisp 4-connected). */
  diagonal?: boolean;
  /** Only outline transparent pixels adjacent to *this* predicate's opaque pixels. */
  where?: (c: number) => boolean;
}

/**
 * Add a 1px outline around opaque pixels, written into transparent pixels (the art grows by 1px: leave
 * padding). Every actor and prop gets one (ink), backgrounds do not (see ART_DIRECTION.md "Outlines").
 */
export function outline(buf: PixelBuffer, opts: OutlineOptions = {}): PixelBuffer {
  const { color = INK, diagonal = false, where } = opts;
  const src = buf.data.slice();
  const nb = diagonal ? N8 : N4;
  const { w, h } = buf;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (src[y * w + x]! >>> 24 !== 0) continue;
      let touch = 0;
      for (const [ox, oy] of nb) {
        const nx = x + ox;
        const ny = y + oy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const c = src[ny * w + nx]!;
        if (c >>> 24 !== 0 && (!where || where(c))) {
          touch = c;
          break;
        }
      }
      if (!touch) continue;
      if (color === 'selective') {
        const ref = rampOf(touch);
        buf.data[y * w + x] = ref ? PAL[ref.ramp][Math.min(1, ref.index)]! : INK;
      } else {
        buf.data[y * w + x] = color >>> 0;
      }
    }
  }
  return buf;
}

/**
 * Inner rim: recolour opaque pixels that touch transparency on the given side (e.g. rim light on the
 * light-facing edge, or a dark inner edge on the shadow side).
 */
export function rim(buf: PixelBuffer, side: readonly [number, number], fn: (c: number) => number): PixelBuffer {
  const src = buf.data.slice();
  const { w, h } = buf;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = src[y * w + x]!;
      if (c >>> 24 === 0) continue;
      const nx = x + side[0];
      const ny = y + side[1];
      const n = nx < 0 || ny < 0 || nx >= w || ny >= h ? 0 : src[ny * w + nx]!;
      if (n >>> 24 === 0) buf.data[y * w + x] = fn(c) >>> 0;
    }
  }
  return buf;
}

/** Shift every palette colour `delta` steps along its own ramp (negative = darker). */
export function shade(buf: PixelBuffer, delta: number): PixelBuffer {
  return buf.map((c) => shiftColor(c, delta));
}

/** Swap ramps: every colour of ramp `from` becomes the same index of ramp `to` (clamped). Variants, tints. */
export function swapRamp(buf: PixelBuffer, from: RampName, to: RampName, offset = 0): PixelBuffer {
  const target = PAL[to];
  return buf.map((c) => {
    const ref = rampOf(c);
    if (!ref || ref.ramp !== from) return c;
    return target[Math.max(0, Math.min(target.length - 1, ref.index + offset))]!;
  });
}

/** Colour-for-colour swap table (palette swap). */
export function recolor(buf: PixelBuffer, table: ReadonlyMap<number, number> | Record<number, number>): PixelBuffer {
  const get = table instanceof Map ? (c: number) => table.get(c) : (c: number) => (table as Record<number, number>)[c];
  return buf.map((c) => get(c) ?? c);
}

/** Replace every opaque pixel by one colour (hit flash, silhouettes, shadows). */
export function silhouette(buf: PixelBuffer, color: number): PixelBuffer {
  return buf.map(() => color);
}

/** Dithered flash: mix opaque pixels toward `color` by `amount` (0..1) with a Bayer pattern. */
export function flash(buf: PixelBuffer, color: number, amount: number): PixelBuffer {
  return buf.map((c, x, y) => (amount > bayer4(x, y) ? color : c));
}

/** Clamp every pixel to the nearest master-palette colour (alpha kept; semi-transparent becomes opaque or clear). */
export function quantize(buf: PixelBuffer, alphaCutoff = 128): PixelBuffer {
  const lut = quantizeLut();
  const d = buf.data;
  let last = -1;
  let lastOut = 0;
  for (let i = 0; i < d.length; i++) {
    const c = d[i]!;
    if (c >>> 24 < alphaCutoff) {
      d[i] = 0;
      continue;
    }
    if (c === last) {
      d[i] = lastOut;
      continue;
    }
    last = c;
    // a v2 accent stays only as the exact colour that was painted; anything else resolves on the master palette
    lastOut = isV2Accent(c) ? (c | 0xff000000) >>> 0 : (lut[quantizeKey(c)]! | 0xff000000) >>> 0;
    d[i] = lastOut;
  }
  return buf;
}

/** Drop shadow: a flattened dark ellipse under a sprite's feet is usually better; this offsets a silhouette. */
export function dropShadow(buf: PixelBuffer, dx: number, dy: number, color = INK): PixelBuffer {
  const sil = silhouette(buf.clone(), color);
  const out = new PixelBuffer(buf.w, buf.h);
  out.blit(sil, dx, dy);
  out.blit(buf, 0, 0);
  buf.data.set(out.data);
  return buf;
}
