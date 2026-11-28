// Small pieces of an illuminated woodcut. No canvas transforms or alpha sprites: the
// line, material ridge and occasional single hot pixel are all authored at game scale.
import { PixelBuffer } from '../pixel/buffer';
import { bayer4 } from '../pixel/dither';
import { ramp, type RampName } from '../pixel/palette';
import { noise3 } from '../pixel/prng';
export type P = readonly [number, number];
export const TAU = 2 * Math.PI,
  clamp = (n: number) => Math.max(0, Math.min(1, n)),
  mix = (a: number, b: number, k: number) => a + (b - a) * k;
export const sin = Math.sin,
  cos = Math.cos;
export function path(g: PixelBuffer, points: readonly P[], c: number) {
  for (let i = 1; i < points.length; i++) g.line(...points[i - 1]!, ...points[i]!, c);
}
export function arc(g: PixelBuffer, x: number, y: number, rx: number, ry: number, a: number, b: number, c: number) {
  let px = x + rx * cos(a),
    py = y + ry * sin(a);
  const count = Math.max(4, Math.ceil((Math.abs(b - a) * Math.max(rx, ry)) / 3));
  for (let j = 1; j <= count; j++) {
    const t = mix(a, b, j / count),
      xx = x + rx * cos(t),
      yy = y + ry * sin(t);
    g.line(px, py, xx, yy, c);
    px = xx;
    py = yy;
  }
}
/** Knotted, interrupted crescent. Narrow bright bevel along the striking edge. */
export function blade(
  g: PixelBuffer,
  x: number,
  y: number,
  rx: number,
  ry: number,
  a: number,
  b: number,
  n: RampName = 'steel',
  thick = 4,
  tilt = 0,
) {
  let px = x + rx * cos(a),
    py = y + ry * sin(a) + rx * cos(a) * tilt;
  const count = Math.max(14, Math.ceil((Math.abs(b - a) * rx) / 2));
  for (let j = 1; j <= count; j++) {
    const k = j / count,
      t = mix(a, b, k),
      dx = rx * cos(t),
      xx = x + dx,
      yy = y + ry * sin(t) + dx * tilt,
      w = Math.max(0.1, Math.sin(Math.PI * k) * thick);
    if (k > 0.22 || j % 4 !== 0) {
      g.line(px, py, xx, yy, ramp(n, 3));
      for (let l = 1; l <= w; l++) g.line(px, py + l, xx, yy + l, ramp(n, l === 1 ? 7 : 4));
    }
    px = xx;
    py = yy;
  }
}
/** Radiating fiducials and interlocking vesicae on the flattened plane of a ritual seal. */
export function seal(
  g: PixelBuffer,
  x: number,
  y: number,
  rx: number,
  ry: number,
  n: RampName,
  t: number,
  spokes = 8,
) {
  if (rx < 3) return;
  arc(g, x, y, rx, ry, 0, TAU, ramp(n, 4));
  arc(g, x, y, rx - 3, Math.max(1, ry - 1), 0, TAU, ramp(n, 2));
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * TAU;
    arc(g, x, y, rx * 0.82, ry * 0.82, a + 0.08, a + TAU / spokes - 0.08, ramp(n, 5));
    let px = x + rx * cos(a),
      py = y + ry * sin(a);
    g.line(px, py, x + (rx + 4) * cos(a), y + (ry + 2) * sin(a), ramp(n, 6));
    g.set(px, py, ramp(n, 7));
    if (i % 2 === 0) {
      const b = a + (TAU * 2) / spokes;
      g.line(
        x + rx * 0.72 * cos(a),
        y + ry * 0.72 * sin(a),
        x + rx * 0.72 * cos(b),
        y + ry * 0.72 * sin(b),
        ramp(n, 4),
      );
    }
  }
  arc(g, x, y, rx * 0.45, ry * 0.45, t, t + Math.PI * 1.6, ramp(n, 6));
}
/** Forked dielectric fracture. Reuse the seed within a held frame rather than boiling the bolt. */
export function lightning(
  g: PixelBuffer,
  x: number,
  y: number,
  tx: number,
  ty: number,
  seed: number,
  n: RampName = 'steel',
  width = 1,
) {
  const dx = tx - x,
    dy = ty - y,
    len = Math.max(1, Math.hypot(dx, dy)),
    count = Math.ceil(len / 12);
  let px = x,
    py = y;
  for (let i = 1; i <= count; i++) {
    const u = i / count,
      w = i === count ? 0 : (noise3(i, 2, seed) - 0.5) * Math.min(23, len * 0.35);
    const xx = x + dx * u - (dy * w) / len,
      yy = y + dy * u + (dx * w) / len;
    g.line(px + 1, py + 1, xx + 1, yy + 1, ramp(n, 3));
    g.line(px, py, xx, yy, ramp(n, 8));
    if (width > 1) g.line(px - 1, py, xx - 1, yy, ramp(n, 6));
    if (i % 3 === 1 && i !== count) {
      let bx = xx + dx * 0.08 + dy * 0.08,
        by = yy + dy * 0.07 - dx * 0.07;
      path(
        g,
        [
          [xx, yy],
          [bx, by],
          [bx + dx * 0.03, by + dy * 0.09],
        ],
        ramp(n, 5),
      );
    }
    px = xx;
    py = yy;
  }
}
/** Sculpted translucent smoke bank: soft albedo rather than an opaque coloured circle. */
export function wisp(
  g: PixelBuffer,
  x: number,
  y: number,
  w: number,
  h: number,
  n: RampName,
  k: number,
  seed: number,
) {
  if (k <= 0 || w < 1 || h < 1) return;
  const c = ramp(n, 6);
  for (let i = -Math.ceil(w); i <= w; i++) {
    const q = i / w,
      depth = (1 - q * q) * (1 + 0.23 * sin(i * 0.12 + seed)),
      cy = y + sin(i * 0.11 + seed) * h * 0.32;
    for (let j = -Math.ceil(h * depth); j < h * depth; j++) {
      const a = depth - Math.abs(j) / h;
      if (a > 0) g.blend(Math.round(x + i), Math.round(cy + j), c, a * k);
    }
  }
}
/** A tapering gothic flame with hollow pockets and a cream-coloured wick. */
export function tongue(g: PixelBuffer, x: number, y: number, w: number, h: number, t: number, n: RampName = 'gold') {
  for (let j = 0; j < h; j++) {
    const k = j / h,
      jerk = sin(k * 7 + t) * k * 0.21 * h,
      half = w * (1 - k) * (0.75 + 0.25 * sin(k * 9 + t)),
      cx = x + jerk;
    const yy = Math.round(y - j),
      l = Math.round(cx - half),
      r = Math.round(cx + half);
    g.hline(l, r, yy, ramp(n, k > 0.75 ? 4 : 3));
    if (k < 0.83) g.hline(Math.round(cx - half * 0.67), Math.round(cx + half * 0.55), yy, ramp(n, 5));
    if (k < 0.55 && sin(k * 14 + t) > 0.05)
      g.hline(Math.round(cx - half * 0.29), Math.round(cx + half * 0.2), yy, ramp(n, 7));
  }
}
/** Watching socket or sewn mouth: sculpted lid, tapered iris and single wet glint. */
export function socket(
  g: PixelBuffer,
  x: number,
  y: number,
  w: number,
  h: number,
  n: RampName,
  pupil: number,
  teeth = false,
) {
  if (w < 0.5 || h <= 0) return;
  const hh = Math.max(1, h);
  for (let i = -Math.ceil(w); i <= w; i++) {
    const u = i / w,
      lip = Math.max(0, 1 - u * u) * hh,
      yy = y + sin(u * 3) * 1.3;
    g.vline(x + i, yy - lip, yy + lip, ramp(n, 1));
    g.set(x + i, yy - lip - 1, ramp(n, 4));
    g.set(x + i, yy - lip, ramp(n, 6));
    if (i % 4 !== 1) g.set(x + i, yy + lip, ramp(n, 4));
    if (teeth && i % 4 === 0 && Math.abs(u) < 0.86) {
      g.vline(x + i, yy - lip + 1, yy - lip + 1 + lip * 0.38, ramp('bone', 4));
      g.set(x + i, yy + lip - 1, ramp('bone', 3));
    } else if (!teeth && Math.abs(i - pupil) < hh * 0.7) {
      const a = (i - pupil) / (hh * 0.7),
        v = Math.sqrt(1 - a * a) * lip;
      g.vline(x + i, yy - v, yy + v, ramp(n, Math.abs(a) > 0.75 ? 3 : 6));
      if (Math.abs(a) < 0.18) g.vline(x + i, yy - v, yy + v, ramp('stone', 0));
    }
  }
  if (!teeth && hh > 2) g.set(x + pupil - 2, y - h * 0.4, ramp('bone', 7));
}
export function stripe(
  g: PixelBuffer,
  x: number,
  y: number,
  tx: number,
  ty: number,
  w: number,
  n: RampName,
  k: number,
) {
  const x0 = Math.round(Math.min(x, tx) - w),
    x1 = Math.ceil(Math.max(x, tx) + w),
    y0 = Math.round(Math.min(y, ty)),
    y1 = Math.ceil(Math.max(y, ty));
  for (let yy = y0; yy <= y1; yy++) {
    const u = (yy - y) / (ty - y || 1),
      cx = mix(x, tx, u),
      ww = (0.44 + 0.56 * u) * w;
    for (let xx = Math.max(x0, Math.floor(cx - ww)); xx <= Math.min(x1, cx + ww); xx++) {
      const d = Math.abs(xx - cx) / ww,
        v = (1 - d) * k;
      if (v > bayer4(xx, yy) * 0.65 + 0.17) g.set(xx, yy, ramp(n, d < 0.1 ? 6 : d < 0.3 ? 5 : 3));
    }
  }
}
