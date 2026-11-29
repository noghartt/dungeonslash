// Micro-detail of the cathedral cast (STYLE RULES v2 #19): stitched seams, embroidered bands, buttons, tears,
// wax runs, blood spatter, rivets. Each stays within a ramp step or two of its ground so the value planes hold,
// follows the form (seams along edges, wax runs down, spatter flies from wounds) and appears only where the rank
// has the pixels for it.

import { noise3 } from '../../../pixel/prng';
import { K, M } from './mats';
import { add, along, dir, lerp, type Mat, type Painter, type Pt } from './paint';

/** A stitched seam: short ticks across a polyline, every `step` design units. */
export function stitches(p: Painter, pts: readonly Pt[], col: number, step = 2): void {
  if (p.detail < 2) return;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const d = dir(a, b);
    const n = Math.max(1, Math.floor(d.len / step));
    for (let k = 0; k < n; k++) {
      const q = along(a, b, (k + 0.5) / n);
      p.line(col, add(q, -d.nx * 0.6, -d.ny * 0.6), add(q, d.nx * 0.6, d.ny * 0.6));
    }
  }
}

/** Draw `fn` only over pixels already painted (details that must stay on the cloth they decorate). */
export function onCloth(p: Painter, fn: () => void): void {
  const c = p.c;
  p.clipped((x, y) => c.data[y * c.w + x]! >>> 24 !== 0, fn);
}

/** An embroidered band along a polyline: a gilt border and a repeating lozenge between (clipped to the cloth). */
export function band(p: Painter, pts: readonly Pt[], w: number, o: { thread?: Mat; ground?: number } = {}): void {
  if (p.detail < 1) return;
  onCloth(p, () => bandRaw(p, pts, w, o));
}
function bandRaw(p: Painter, pts: readonly Pt[], w: number, o: { thread?: Mat; ground?: number }): void {
  const t = o.thread ?? M.gilt;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const d = dir(a, b);
    if (o.ground !== undefined) p.fill(o.ground, [add(a, d.nx * w, d.ny * w), add(b, d.nx * w, d.ny * w), add(b, -d.nx * w, -d.ny * w), add(a, -d.nx * w, -d.ny * w)]);
    p.line(t[3]!, add(a, d.nx * w, d.ny * w), add(b, d.nx * w, d.ny * w));
    p.line(t[1]!, add(a, -d.nx * w, -d.ny * w), add(b, -d.nx * w, -d.ny * w));
    if (p.detail < 2) continue;
    const n = Math.max(1, Math.floor(d.len / (w * 2.2)));
    for (let k = 0; k < n; k++) {
      const q = along(a, b, (k + 0.5) / n);
      const r = w * 0.55;
      p.fill(t[k % 2 ? 2 : 4]!, [add(q, -d.dx * r, -d.dy * r), add(q, d.nx * r, d.ny * r), add(q, d.dx * r, d.dy * r), add(q, -d.nx * r, -d.ny * r)]);
    }
  }
}

/** A row of buttons from a to b. */
export function buttons(p: Painter, a: Pt, b: Pt, n: number, m: Mat = M.gilt, r = 0.8): void {
  if (p.detail < 1) return;
  for (let k = 0; k < n; k++) {
    const q = along(a, b, n === 1 ? 0.5 : k / (n - 1));
    p.ball(m, q[0], q[1], r, r, { mid: 4, gloss: true });
  }
}

/** A tear in cloth: a ragged dark hole showing the layer (or skin) beneath, frayed threads round it. */
export function tear(p: Painter, at: Pt, size: number, under: number, fray: number, seed = 0): void {
  if (p.detail < 1) return;
  onCloth(p, () => tearRaw(p, at, size, under, fray, seed));
}
function tearRaw(p: Painter, at: Pt, size: number, under: number, fray: number, seed: number): void {
  const pts: Pt[] = [];
  const n = 7;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    const r = size * (0.55 + noise3(k, seed, 31) * 0.6) * (k % 2 ? 0.6 : 1);
    pts.push([at[0] + Math.cos(a) * r * 0.7, at[1] + Math.sin(a) * r]);
  }
  p.fill(under, pts);
  if (p.detail >= 2) for (let k = 0; k < 3; k++) p.line(fray, pts[k * 2]!, add(pts[k * 2]!, (noise3(k, seed, 2) - 0.5) * 1.5, 1.2));
}

/** Wax run: a candle's drips hardened down a surface from `at`. */
export function wax(p: Painter, at: Pt, len: number, seed = 0): void {
  if (p.detail < 1) return;
  for (let k = 0; k < 3; k++) {
    const x = at[0] + (k - 1) * 0.7 + (noise3(k, seed, 4) - 0.5) * 0.6;
    const l = len * (0.4 + noise3(k, seed, 5) * 0.6);
    p.limb(M.bone, [x, at[1]], [x, at[1] + l], 0.35, 0.3, { mid: 3 });
    p.ball(M.bone, x, at[1] + l, 0.45, 0.4, { mid: 3 });
  }
  p.ball(M.bone, at[0], at[1], 1.1, 0.55, { mid: 3 });
}

/** Spatter: droplets flung from `from` along `aim`, elongated along their flight, glint on the lit ones. */
export function spatter(p: Painter, from: Pt, aim: Pt, n: number, reach: number, seed = 0, dried = false): void {
  if (p.detail < 1) return;
  const al = Math.hypot(aim[0], aim[1]) || 1;
  for (let k = 0; k < n; k++) {
    const t = 0.2 + noise3(k, seed, 6) * 0.8;
    const sw = (noise3(k, seed, 7) - 0.5) * 0.9;
    const dx = (aim[0] / al) * Math.cos(sw) - (aim[1] / al) * Math.sin(sw);
    const dy = (aim[0] / al) * Math.sin(sw) + (aim[1] / al) * Math.cos(sw);
    const q: Pt = [from[0] + dx * reach * t, from[1] + dy * reach * t];
    const len = 0.6 + (1 - t) * 1.4;
    p.stroke(dried ? K.dried : k % 3 ? K.blood : K.fresh, 0.32 + (1 - t) * 0.3, add(q, -dx * len, -dy * len), q);
    if (!dried && k % 4 === 0 && p.detail >= 2) p.dot(K.glint, q[0] - dx * 0.3, q[1] - dy * 0.3);
  }
}

/** Rivets along a line. */
export function rivets(p: Painter, a: Pt, b: Pt, n: number, m: Mat = M.iron): void {
  if (p.detail < 2) return;
  for (let k = 0; k < n; k++) {
    const q = along(a, b, (k + 0.5) / n);
    p.dot(m[5]!, q[0] - 0.3, q[1] - 0.3);
    p.dot(m[2]!, q[0] + 0.3, q[1] + 0.3);
  }
}

/** Scallops of lace along a hem polyline (smaller than the vestments' lace). */
export function scallops(p: Painter, a: Pt, b: Pt, r: number, m: Mat = M.linen): void {
  if (p.detail < 1) return;
  const d = dir(a, b);
  const n = Math.max(1, Math.round(d.len / (r * 2)));
  for (let k = 0; k < n; k++) {
    const q = along(a, b, (k + 0.5) / n);
    p.ball(m, q[0], q[1] + r * 0.3, r, r * 0.7, { mid: 4 });
    if (p.detail >= 2) p.dot(m[1]!, q[0], q[1] + r * 0.2);
  }
}

/** A dark stain spreading on cloth (old blood, mud): a few overlapping blotches one or two steps darker. */
export function stain(p: Painter, at: Pt, r: number, steps = 1, seed = 0): void {
  for (let k = 0; k < 4; k++) {
    const q: Pt = [at[0] + (noise3(k, seed, 8) - 0.5) * r * 1.4, at[1] + (noise3(k, seed, 9) - 0.3) * r * 1.6];
    p.shadeDisc(q[0], q[1], r * (0.5 + noise3(k, seed, 10) * 0.5), r * (0.6 + noise3(k, seed, 11) * 0.6), -steps);
  }
}

export { lerp };
