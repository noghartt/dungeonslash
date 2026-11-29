// Flames for candles, torches and braziers: a teardrop on the gold ramp, flickering at 10 fps (height, lean, a
// detached tip now and then). Flames are emissive: drawFlame returns the indices of the pixels it wrote so the
// caller can flag them in its emissive mask (they stay unlit by the world light).

import type { PixelBuffer } from '../../pixel/buffer';
import { PAL } from '../../pixel/palette';
import { noise3 } from '../../pixel/prng';

const G = PAL.gold;

/** Flame animation rate (frames per second, ART_DIRECTION §9: 8–12). */
export const FLAME_FPS = 10;

/** The colours a flame uses (all emissive). */
export const FLAME_COLORS: readonly number[] = [G[3]!, G[4]!, G[5]!, G[6]!, G[7]!];

/**
 * Draw a flame whose base (the wick) is at (x, y), `size` = flame height in pixels (≥ 2; a candle at rank 1 is
 * ~6–9, a torch ~20–30). Deterministic in (tMs, seed); 10 fps. Returns the buffer indices of the emissive pixels.
 * If `mask` is given (buf.w × buf.h bytes) those pixels are also flagged in it.
 */
export function drawFlame(buf: PixelBuffer, x: number, y: number, size: number, tMs: number, seed: number, mask?: Uint8Array): number[] {
  const out: number[] = [];
  const put = (px: number, py: number, c: number) => {
    px = Math.round(px);
    py = Math.round(py);
    if (px < 0 || py < 0 || px >= buf.w || py >= buf.h) return;
    const i = py * buf.w + px;
    buf.data[i] = c >>> 0;
    out.push(i);
    if (mask) mask[i] = 1;
  };
  const f = Math.floor(Math.max(0, tMs) / (1000 / FLAME_FPS));
  const r1 = noise3(f, seed, 1);
  const r2 = noise3(f, seed, 2);
  const r3 = noise3(f, seed, 3);
  x = Math.round(x);
  y = Math.round(y);
  if (size < 4) {
    // tiny candle flame: 1-2 px wide, 2-4 tall
    const h = Math.max(2, Math.round(size + (r1 < 0.3 ? -1 : r1 > 0.75 ? 1 : 0)));
    for (let i = 0; i < h; i++) put(x, y - i, i === 0 ? G[6]! : i === h - 1 ? G[4]! : G[5]!);
    if (size >= 3 && r2 > 0.4) put(x + (r2 > 0.7 ? 1 : -1), y - 1, G[4]!);
    if (r3 > 0.85) put(x, y - h - 1, G[3]!);
    return out;
  }
  const h = Math.max(3, Math.round(size * (0.88 + r1 * 0.24)));
  const hw = Math.max(1.2, size * 0.27);
  const lean = (r2 - 0.5) * size * 0.35;
  for (let i = 0; i < h; i++) {
    const k = (i + 0.5) / h;
    // teardrop width profile: swells to ~30 % height, tapers to a point
    const prof = k < 0.3 ? Math.sqrt(k / 0.3) * 0.85 + 0.15 : Math.pow(1 - (k - 0.3) / 0.7, 0.85);
    const half = hw * prof;
    const cx = x + lean * k * k + Math.sin(k * 5 + f * 0.9 + seed) * size * 0.04 * k;
    const x0 = Math.round(cx - half);
    const x1 = Math.round(cx + half);
    for (let px = x0; px <= x1; px++) {
      const u = half > 0.01 ? Math.abs(px + 0.5 - cx) / (half + 0.5) : 0;
      let c: number;
      if (k > 0.82) c = u > 0.4 ? G[3]! : G[4]!;
      else if (u > 0.78) c = k < 0.12 ? G[3]! : G[4]!;
      else if (u > 0.45 || k > 0.6) c = G[5]!;
      else c = k < 0.42 && u < 0.3 && k > 0.08 ? G[7]! : G[6]!;
      put(px, y - i, c);
    }
  }
  // a detached tongue of flame above the tip now and then
  if (r3 > 0.7 && size >= 6) {
    const tx = x + lean + (r3 - 0.85) * 4;
    put(tx, y - h - 1 - Math.round(r1 * 2), G[4]!);
    if (size >= 12) put(tx, y - h - 2 - Math.round(r1 * 2), G[3]!);
  }
  return out;
}
