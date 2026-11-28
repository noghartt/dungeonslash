// Shared drawing kit for the icon art (DOM-free, deterministic). Everything draws into PixelBuffers with master
// palette colours; the seam (../index.ts) turns finished buffers into cached canvases.
//
// Conventions (docs/ART_DIRECTION.md §4–§6, §11):
//  - light from the upper left: lit side = left / top, shadow = right / bottom;
//  - 3–4 tones per surface (materials), no pillow shading, no noise dithering on small features;
//  - one ink outline around the whole silhouette (`finish`), inner lines in ramp darks;
//  - item art keeps a 1 px clear margin inside its canvas (outline included).

import { PixelBuffer } from '../../pixel/buffer';
import { bayer4 } from '../../pixel/dither';
import { tone, type Material } from '../../pixel/materials';
import { INK, PAL, color, ramp, rampOf, type RampName } from '../../pixel/palette';
import { outline } from '../../pixel/post';
import { parseSprite } from '../../pixel/sprite';

export { PixelBuffer, INK, PAL, ramp, tone, bayer4, rampOf };
export type { Material, RampName };

export type Pt = readonly [number, number];

/** Ramp shortcuts: `st(3)` = stone[3] … clamped. */
export const st = (i: number): number => ramp('stone', i);
export const bn = (i: number): number => ramp('bone', i);
export const bl = (i: number): number => ramp('blood', i);
export const ru = (i: number): number => ramp('rust', i);
export const fl = (i: number): number => ramp('flesh', i);
export const go = (i: number): number => ramp('gold', i);
export const sk = (i: number): number => ramp('sick', i);
export const vi = (i: number): number => ramp('violet', i);
export const te = (i: number): number => ramp('teal', i);
export const sl = (i: number): number => ramp('steel', i);

/** Materials used by the icons (bases tuned for small, readable icons on a dark cell). */
const MATS = {
  steel: { ramp: 'steel', base: 5, shadow: 2, light: 2, specular: true },
  darkSteel: { ramp: 'steel', base: 3, shadow: 1, light: 2, specular: true },
  iron: { ramp: 'steel', base: 4, shadow: 2, light: 1 },
  silver: { ramp: 'steel', base: 6, shadow: 2, light: 2, specular: true },
  rust: { ramp: 'rust', base: 4, shadow: 2, light: 1 },
  wood: { ramp: 'rust', base: 4, shadow: 2, light: 1 },
  darkWood: { ramp: 'rust', base: 3, shadow: 1, light: 1 },
  leather: { ramp: 'rust', base: 3, shadow: 1, light: 2 },
  darkLeather: { ramp: 'rust', base: 2, shadow: 1, light: 1 },
  bone: { ramp: 'bone', base: 5, shadow: 2, light: 1, specular: true },
  oldBone: { ramp: 'bone', base: 4, shadow: 2, light: 1 },
  parchment: { ramp: 'bone', base: 5, shadow: 1, light: 1 },
  cloth: { ramp: 'stone', base: 5, shadow: 2, light: 1 },
  darkCloth: { ramp: 'stone', base: 3, shadow: 1, light: 2 },
  redCloth: { ramp: 'blood', base: 3, shadow: 2, light: 1 },
  violetCloth: { ramp: 'violet', base: 3, shadow: 2, light: 1 },
  gold: { ramp: 'gold', base: 4, shadow: 2, light: 2, specular: true },
  brass: { ramp: 'gold', base: 3, shadow: 2, light: 2, specular: true },
  blood: { ramp: 'blood', base: 4, shadow: 2, light: 2, specular: true },
  flesh: { ramp: 'flesh', base: 3, shadow: 2, light: 1 },
  glass: { ramp: 'teal', base: 3, shadow: 2, light: 3, specular: true },
  stone: { ramp: 'stone', base: 6, shadow: 2, light: 2 },
  sick: { ramp: 'sick', base: 4, shadow: 2, light: 2, specular: true },
  violet: { ramp: 'violet', base: 4, shadow: 2, light: 2, specular: true },
  teal: { ramp: 'teal', base: 4, shadow: 2, light: 2, specular: true },
} as const satisfies Record<string, Material>;

export const M: Readonly<Record<keyof typeof MATS, Material>> = MATS;

export const mat = (m: Material, delta: number): Material => ({ ...m, base: m.base + delta });

/** Plot a colour (opaque only). */
export function px(g: PixelBuffer, x: number, y: number, c: number): void {
  g.plot(Math.round(x), Math.round(y), c);
}

/** Plot a list of points in one colour. */
export function pts(g: PixelBuffer, list: readonly Pt[], c: number): void {
  for (const [x, y] of list) g.plot(x, y, c);
}

/** Recolour existing opaque pixels only (decals on a surface). */
export function paint(g: PixelBuffer, x: number, y: number, c: number): void {
  if (g.get(x, y) >>> 24 !== 0) g.set(x, y, c);
}

/** Vertical cylinder (lit on the left): bottles, hafts, rolls. `x`,`y` top-left, `w`×`h`. */
export function cyl(g: PixelBuffer, x: number, y: number, w: number, h: number, m: Material, clip?: (x: number, y: number) => boolean): void {
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const X = x + i;
      const Y = y + j;
      if (clip && !clip(X, Y)) continue;
      const u = w <= 1 ? 0 : (i + 0.5) / w; // 0 left .. 1 right
      const s = 1 - 2 * u * 1.15 + 0.25;
      g.plot(X, Y, tone(m, s, X, Y));
    }
  }
}

/** Horizontal cylinder (lit on top). */
export function cylH(g: PixelBuffer, x: number, y: number, w: number, h: number, m: Material): void {
  for (let j = 0; j < h; j++) {
    const v = h <= 1 ? 0 : (j + 0.5) / h;
    const s = 1 - 2 * v * 1.15 + 0.25;
    for (let i = 0; i < w; i++) g.plot(x + i, y + j, tone(m, s, x + i, y + j));
  }
}

/** Shaded ellipse (sphere-ish, lit upper-left) inscribed in the box. */
export function ball(g: PixelBuffer, x: number, y: number, w: number, h: number, m: Material, bias = 0): void {
  const cx = x + w / 2;
  const cy = y + h / 2;
  g.fillEllipse(x, y, w, h, (px2, py2) => {
    const nx = (px2 + 0.5 - cx) / (w / 2);
    const ny = (py2 + 0.5 - cy) / (h / 2);
    const s = -(nx * 0.75 + ny * 0.75) * 1.1 + bias;
    return tone(m, s, px2, py2);
  });
}

/** Ellipse centred on (cx, cy) with radii. */
export function orb(g: PixelBuffer, cx: number, cy: number, rx: number, ry: number, m: Material, bias = 0): void {
  ball(g, Math.round(cx - rx), Math.round(cy - ry), Math.round(rx * 2) + 1, Math.round(ry * 2) + 1, m, bias);
}

/** Polygon shaded by a function of the pixel (returns s in [-1, 1], +1 lit). */
export function polyS(g: PixelBuffer, poly: readonly Pt[], m: Material, s: (x: number, y: number) => number): void {
  g.fillPolygon(poly, (x, y) => tone(m, s(x, y), x, y));
}

/** Polygon lit from the left: s from the x position inside [x0, x1]. */
export function polyX(g: PixelBuffer, poly: readonly Pt[], m: Material, bias = 0): void {
  let x0 = Infinity;
  let x1 = -Infinity;
  for (const [x] of poly) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
  }
  polyS(g, poly, m, (x) => 1 - 2 * ((x + 0.5 - x0) / Math.max(1, x1 - x0)) * 1.1 + 0.3 + bias);
}

/** Polygon lit from the top-left (diagonal gradient). */
export function polyD(g: PixelBuffer, poly: readonly Pt[], m: Material, bias = 0): void {
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const [x, y] of poly) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  const w = Math.max(1, x1 - x0);
  const h = Math.max(1, y1 - y0);
  polyS(g, poly, m, (x, y) => 1.1 - ((x + 0.5 - x0) / w + (y + 0.5 - y0) / h) * 1.2 + bias);
}

/** Flat polygon. */
export function poly(g: PixelBuffer, p: readonly Pt[], c: number): void {
  g.fillPolygon(p, c);
}

/** Thick segment shaded with a material (capsule with the house light). */
export function rod(g: PixelBuffer, x0: number, y0: number, x1: number, y1: number, r0: number, r1: number, m: Material): void {
  g.capsule(x0, y0, x1, y1, r0, r1, (s, _t, x, y) => tone(m, s, x, y));
}

/** 1 px line. */
export function line(g: PixelBuffer, x0: number, y0: number, x1: number, y1: number, c: number): void {
  g.line(x0, y0, x1, y1, c);
}

/** Rectangle filled with one colour. */
export function rect(g: PixelBuffer, x: number, y: number, w: number, h: number, c: number): void {
  g.fillRect(x, y, w, h, c);
}

/** Parse a hand-placed DSL detail with a legend of colour refs or packed colours. */
export function dsl(rows: string, legend: Record<string, string | number>): PixelBuffer {
  return parseSprite(rows, legend);
}

/** Stamp a DSL detail (opaque pixels) at (x, y). */
export function stamp(g: PixelBuffer, rows: string, legend: Record<string, string | number>, x: number, y: number, opts: { flipX?: boolean } = {}): void {
  g.blit(parseSprite(rows, legend), x, y, opts);
}

/** A 1-bit mask (`#` = on) drawn in one colour. */
export function mask(g: PixelBuffer, rows: readonly string[] | string, x: number, y: number, c: number | ((x: number, y: number) => number)): void {
  const list = typeof rows === 'string' ? rows.split('\n').map((r) => r.trim()).filter((r) => r.length > 0) : rows;
  list.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      if (row[i] === '#') g.plot(x + i, y + j, typeof c === 'number' ? c : c(x + i, y + j));
    }
  });
}

/** Stable per-pixel hash in [0, 1). */
export function hpx(x: number, y: number, seed = 0): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** FNV-1a hash of a string. */
export function hashId(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Shift every pixel of one ramp by `delta` steps inside a region (wear, stains). */
export function shiftWhere(g: PixelBuffer, pred: (x: number, y: number, c: number) => boolean, delta: number): void {
  g.map((c, x, y) => {
    if (!pred(x, y, c)) return c;
    const ref = rampOf(c);
    return ref ? ramp(ref.ramp, ref.index + delta) : c;
  });
}

/** Sprinkle stains (rust, blood) on opaque pixels matching `on` with a hash threshold. */
export function stain(g: PixelBuffer, area: { x: number; y: number; w: number; h: number }, density: number, colours: readonly number[], seed: number, on?: (c: number) => boolean): void {
  for (let y = area.y; y < area.y + area.h; y++) {
    for (let x = area.x; x < area.x + area.w; x++) {
      const c = g.get(x, y);
      if (c >>> 24 === 0 || c === INK) continue;
      if (on && !on(c)) continue;
      const r = hpx(x, y, seed);
      if (r < density) g.set(x, y, colours[Math.floor((r / density) * colours.length) % colours.length] ?? c);
    }
  }
}

/** Blood smear: a wet streak with a darker rim along a polyline, clipped to the art. */
export function bloodOn(g: PixelBuffer, path: readonly Pt[], seed = 1): void {
  for (let i = 0; i + 1 < path.length; i++) {
    const [x0, y0] = path[i]!;
    const [x1, y1] = path[i + 1]!;
    g.line(x0, y0, x1, y1, (x, y) => (g.get(x, y) >>> 24 === 0 ? 0 : hpx(x, y, seed) < 0.3 ? bl(6) : bl(4)));
  }
}

/** Ink outline around the silhouette (4-connected), the house rule for every icon. */
export function finish(g: PixelBuffer): PixelBuffer {
  return outline(g, { color: INK });
}

/** Inner dark rim on the shadow side (bottom-right) of a silhouette: crisper volume on tiny icons. */
export function shadowRim(g: PixelBuffer, delta = -1): PixelBuffer {
  const src = g.data.slice();
  const { w, h } = g;
  const opaque = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && src[y * w + x]! >>> 24 !== 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = src[y * w + x]!;
      if (c >>> 24 === 0 || c === INK) continue;
      if (!opaque(x + 1, y) || !opaque(x, y + 1)) {
        const ref = rampOf(c);
        if (ref) g.data[y * w + x] = ramp(ref.ramp, ref.index + delta);
      }
    }
  }
  return g;
}

/** Light rim on the lit side (top-left) of a silhouette. */
export function litRim(g: PixelBuffer, delta = 1): PixelBuffer {
  const src = g.data.slice();
  const { w, h } = g;
  const opaque = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && src[y * w + x]! >>> 24 !== 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = src[y * w + x]!;
      if (c >>> 24 === 0 || c === INK) continue;
      if (!opaque(x - 1, y) || !opaque(x, y - 1)) {
        const ref = rampOf(c);
        if (ref) g.data[y * w + x] = ramp(ref.ramp, ref.index + delta);
      }
    }
  }
  return g;
}

/** Centre `src` inside a w×h buffer (integer offsets). */
export function centred(src: PixelBuffer, w: number, h: number, dx = 0, dy = 0): PixelBuffer {
  const out = new PixelBuffer(w, h);
  out.blit(src, Math.floor((w - src.w) / 2) + dx, Math.floor((h - src.h) / 2) + dy);
  return out;
}

/** Translate the art so its bounding box is centred in the canvas. */
export function recentre(g: PixelBuffer, dx = 0, dy = 0): PixelBuffer {
  const b = g.bounds();
  if (!b) return g;
  const out = new PixelBuffer(g.w, g.h);
  out.blit(g.crop(b.x, b.y, b.w, b.h), Math.floor((g.w - b.w) / 2) + dx, Math.floor((g.h - b.h) / 2) + dy);
  return out;
}

/** Colour by ref string ('bone.5'). */
export const col = color;

/** Mirror the left half of a buffer onto the right half (symmetric objects), keeping the light on the left. */
export function mirrorX(g: PixelBuffer, axis2: number, darken = true): void {
  // axis2 = twice the symmetry axis (so odd/even widths both work)
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      const mx = axis2 - x;
      if (mx <= x || mx >= g.w) continue;
      const c = g.get(x, y);
      if (c >>> 24 === 0) continue;
      let out = c;
      if (darken && c !== INK) {
        const ref = rampOf(c);
        if (ref) out = ramp(ref.ramp, ref.index - 1);
      }
      g.set(mx, y, out);
    }
  }
}

/** The ramp step for a light-facing value (when not using a material). */
export function stepOf(r: RampName, base: number, s: number): number {
  return ramp(r, base + (s > 0.6 ? 2 : s > 0.15 ? 1 : s > -0.35 ? 0 : s > -0.75 ? -1 : -2));
}
