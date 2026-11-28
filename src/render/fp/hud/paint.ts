// Small painting helpers shared by the HUD and the item icons: light-from-the-upper-left fills for shapes, a
// blade painter, rotation by 90°, the dithered veil and bars. Palette colours only.

import { PixelBuffer, type ColorFn } from '../../pixel/buffer';
import { bayer4 } from '../../pixel/dither';
import { tone, type Material } from '../../pixel/materials';
import { PAL, rampOf, ramp, shiftColor, type RampName } from '../../pixel/palette';
import { noise3 } from '../../pixel/prng';

export const S = PAL.stone;
export const BN = PAL.bone;
export const BL = PAL.blood;
export const RU = PAL.rust;
export const FL = PAL.flesh;
export const GO = PAL.gold;
export const SI = PAL.sick;
export const VI = PAL.violet;
export const TE = PAL.teal;
export const ST = PAL.steel;

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** Light-facing value of (x, y) on a ball centred at (cx, cy) with radius r: +1 toward the upper left. */
export function facing(x: number, y: number, cx: number, cy: number, r: number): number {
  return clamp(((cx - x - 0.5) + (cy - y - 0.5)) * 0.7071 / Math.max(1, r), -1, 1);
}

/** A fill that shades a convex shape like a ball / cylinder lit from the upper left. */
export function ballFill(m: Material, cx: number, cy: number, r: number, bias = 0): ColorFn {
  return (x, y) => tone(m, clamp(facing(x, y, cx, cy, r) + bias, -1, 1), x, y);
}

/** A fill that shades a horizontal cylinder (lit along y only, top bright). */
export function cylY(m: Material, cy: number, r: number, bias = 0): ColorFn {
  return (x, y) => tone(m, clamp((cy - y - 0.5) / Math.max(1, r) + bias, -1, 1), x, y);
}

/** A fill that shades a vertical cylinder (lit along x only, left bright). */
export function cylX(m: Material, cx: number, r: number, bias = 0): ColorFn {
  return (x, y) => tone(m, clamp((cx - x - 0.5) / Math.max(1, r) + bias, -1, 1), x, y);
}

/** Dithered vertical ramp between two indices of a ramp (top → bottom). */
export function vramp(name: RampName, top: number, bottom: number, y0: number, y1: number): ColorFn {
  return (x, y) => {
    const t = clamp((y - y0) / Math.max(1, y1 - y0), 0, 1);
    return ramp(name, Math.round(top + (bottom - top) * t + (bayer4(x, y) - 0.5) * 0.9));
  };
}

/**
 * A straight vertical blade (tip at y0, base at y1) centred on cx with half width hw: bright left edge, lit left
 * flat, fuller, darker right flat, dark right edge. `taper` rows at the tip narrow to a point.
 */
export function blade(g: PixelBuffer, cx: number, y0: number, y1: number, hw: number, taper: number, opts: { fuller?: boolean; rust?: number } = {}): void {
  for (let y = y0; y <= y1; y++) {
    const w = y - y0 < taper ? Math.floor(((y - y0 + 1) / taper) * hw + 0.3) : hw;
    for (let x = cx - w; x <= cx + w; x++) {
      const u = x - cx;
      let c: number;
      if (u === -w) c = ST[7]!;
      else if (u === w) c = ST[3]!;
      else if (u === 0 && opts.fuller && y > y0 + taper + 1 && y < y1 - 2) c = ST[3]!;
      else c = u < 0 ? ST[6]! : ST[5]!;
      if (opts.rust && noise3(x >> 1, y >> 1, 77) * 0.6 + noise3(x, y, 78) * 0.4 < opts.rust * (0.4 + 0.6 * ((y - y0) / Math.max(1, y1 - y0)))) c = u <= 0 ? RU[4]! : RU[3]!;
      g.set(x, y, c);
    }
  }
}

/** Rotate a buffer 90° clockwise (icons stored rotated in the grid). */
export function rot90(src: PixelBuffer): PixelBuffer {
  const out = new PixelBuffer(src.h, src.w);
  for (let y = 0; y < src.h; y++) for (let x = 0; x < src.w; x++) out.set(src.h - 1 - y, x, src.get(x, y));
  return out;
}

/** Shift a palette colour along its ramp (stays on its ramp; non-ramp colours unchanged). */
export const shift = (c: number, d: number): number => shiftColor(c, d);

/**
 * Darken a region into a subdued, still-readable veil: every pixel steps `steps` down its own ramp and a Bayer
 * pattern of `density` lays stone[0–1] over it.
 */
export function veil(buf: PixelBuffer, x0: number, y0: number, w: number, h: number, steps: number, density: number): void {
  for (let y = Math.max(0, y0); y < Math.min(buf.h, y0 + h); y++) {
    for (let x = Math.max(0, x0); x < Math.min(buf.w, x0 + w); x++) {
      const c = buf.get(x, y);
      const t = bayer4(x, y);
      if (t < density) {
        buf.set(x, y, t < density * 0.5 ? S[0]! : S[1]!);
        continue;
      }
      if (c >>> 24 === 0) {
        buf.set(x, y, S[1]!);
        continue;
      }
      const ref = rampOf(c);
      if (!ref) continue;
      // fall to the cold dark: a material at its ramp's bottom sinks into stone
      const ni = ref.index - steps;
      buf.set(x, y, ni >= 0 ? PAL[ref.ramp][ni]! : S[Math.max(0, Math.min(2, ni + 3))]!);
    }
  }
}

/** A bevelled bar (track + fill) with a bright top row on the fill; `segments` > 0 draws notches. */
export function bar(
  g: PixelBuffer,
  x: number,
  y: number,
  w: number,
  h: number,
  frac: number,
  rampName: RampName,
  hi: number,
  opts: { segments?: number; track?: number; ghost?: number } = {},
): void {
  const R = PAL[rampName];
  g.fillRect(x, y, w, h, S[0]!);
  const iw = w - 2;
  const ih = h - 2;
  g.fillRect(x + 1, y + 1, iw, ih, opts.track ?? S[2]!);
  g.hline(x + 1, x + iw, y + ih, S[1]!);
  const fw = Math.round(clamp(frac, 0, 1) * iw);
  if (opts.ghost !== undefined) {
    const gw = Math.round(clamp(opts.ghost, 0, 1) * iw);
    if (gw > fw) g.fillRect(x + 1 + fw, y + 1, gw - fw, ih, BN[6]!);
  }
  for (let yy = 0; yy < ih; yy++) {
    const c = yy === 0 ? R[Math.min(R.length - 1, hi + 1)]! : yy === ih - 1 && ih > 2 ? R[hi - 2]! : R[hi]!;
    if (fw > 0) g.hline(x + 1, x + fw, y + 1 + yy, c);
  }
  if (fw > 1 && fw < iw) g.vline(x + fw, y + 1, y + ih, R[Math.min(R.length - 1, hi + 1)]!);
  const seg = opts.segments ?? 0;
  if (seg > 1) for (let i = 1; i < seg; i++) g.vline(x + 1 + Math.round((i * iw) / seg), y + 1, y + ih, S[0]!);
}
