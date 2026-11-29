// Liturgical kit of the cathedral clergy: mitres, stoles with the eye of the Cathedral, pectorals, a censer that
// breathes embers and smoke, a chalice brimming with the good blood, a missal bound in red leather.

import { noise3 } from '../../../pixel/prng';
import { headBox } from './human';
import { K, M } from './mats';
import { add, along, lerp, type Mat, type Painter, type Pt } from './paint';
import type { Skel } from './rig';

/** The open eye of the Cathedral embroidered / chased at `c` (w = half width). */
export function eyeSigil(p: Painter, c: Pt, w: number, o: { thread?: Mat; glow?: boolean } = {}): void {
  const t = o.thread ?? M.gilt;
  const [x, y] = c;
  p.fill(t[3]!, [
    [x - w, y],
    [x - w * 0.4, y - w * 0.42],
    [x + w * 0.4, y - w * 0.42],
    [x + w, y],
    [x + w * 0.4, y + w * 0.42],
    [x - w * 0.4, y + w * 0.42],
  ]);
  p.fill(t[5]!, [
    [x - w, y],
    [x - w * 0.4, y - w * 0.42],
    [x + w * 0.4, y - w * 0.42],
    [x + w * 0.7, y - w * 0.2],
    [x - w * 0.5, y - w * 0.18],
  ]);
  p.disc(K.void, x, y, w * 0.4, w * 0.36);
  if (o.glow) p.glow(() => p.disc(K.eyeRed, x, y, Math.max(p.px * 0.5, w * 0.18), Math.max(p.px * 0.5, w * 0.18)));
  else p.disc(M.blood[4]!, x, y, Math.max(p.px * 0.5, w * 0.16), Math.max(p.px * 0.5, w * 0.16));
  if (p.detail >= 2) {
    // rays
    for (let k = 0; k < 5; k++) {
      const a = -Math.PI / 2 + (k - 2) * 0.42;
      p.line(t[4]!, [x + Math.cos(a) * w * 0.6, y + Math.sin(a) * w * 0.6], [x + Math.cos(a) * w * 1.05, y + Math.sin(a) * w * 1.05]);
    }
  }
}

/** A mitre: two stiff horns of cloth rising from a band, gilt orphreys, the eye on the front; lappets behind. */
export function mitre(p: Painter, sk: Skel, o: { cloth: Mat; tall?: number; band?: Mat; lappets?: boolean }): void {
  const { x, y, hd, hw } = headBox(sk);
  const tall = o.tall ?? 1;
  const base = y - hd * 0.3;
  const top = base - hd * 0.95 * tall;
  const w0 = hw * 1.08;
  const lean = sk.tilt * hd * 0.6;
  if (o.lappets) {
    for (const s of [-1, 1]) {
      p.limb(o.cloth, [x + s * hw * 0.7, base + hd * 0.1], [x + s * hw * 1.0 + sk.sway * 0.4, base + hd * 1.3], hw * 0.22, hw * 0.2, { mid: 3 });
      p.limb(M.gilt, [x + s * hw * 1.0 + sk.sway * 0.4, base + hd * 1.25], [x + s * hw * 1.0 + sk.sway * 0.4, base + hd * 1.32], hw * 0.22, hw * 0.22, { mid: 4 });
    }
  }
  const pts: Pt[] = [
    [x - w0, base + hd * 0.05],
    [x - w0 * 1.02, base - hd * 0.3 * tall],
    [x - w0 * 0.55 + lean, top + hd * 0.25 * tall],
    [x + lean, top],
    [x + w0 * 0.55 + lean, top + hd * 0.25 * tall],
    [x + w0 * 1.02, base - hd * 0.3 * tall],
    [x + w0, base + hd * 0.05],
  ];
  p.cloth(o.cloth, pts, { folds: 0, mid: 4, cyl: 1.1, drop: -0.2 });
  // the cleft between the two horns
  p.line(o.cloth[1]!, [x + lean, top + hd * 0.05], [x + lean * 0.6, base - hd * 0.55 * tall]);
  // orphreys: a gilt band round the base and up the middle
  const band = o.band ?? M.gilt;
  p.cloth(band, [
    [x - w0 * 1.02, base - hd * 0.12],
    [x + w0 * 1.02, base - hd * 0.12],
    [x + w0, base + hd * 0.08],
    [x - w0, base + hd * 0.08],
  ], { mid: 4, cyl: 1 });
  p.cloth(band, [
    [x - hw * 0.18 + lean * 0.5, base - hd * 0.12],
    [x - hw * 0.12 + lean * 0.9, top + hd * 0.12],
    [x + hw * 0.12 + lean * 0.9, top + hd * 0.12],
    [x + hw * 0.18 + lean * 0.5, base - hd * 0.12],
  ], { mid: 4, cyl: 1 });
  eyeSigil(p, [x + lean * 0.4, base - hd * 0.45 * tall], hw * 0.42, { thread: band });
  if (p.detail >= 2) {
    for (let k = 0; k < 6; k++) p.dot(K.ember, x - w0 * 0.9 + k * w0 * 0.36, base - hd * 0.02);
  }
}

/** Stole hanging down the front from the neck, each end weighted with a gilt tassel and the eye. */
export function stole(p: Painter, sk: Skel, top: number, bottom: number, w: number, m: Mat): void {
  for (const s of [-1, 1]) {
    const a = add(sk.chest, s * w * 1.2, top);
    const b: Pt = [sk.pelvis[0] + s * w * 1.4 + sk.sway * 0.8, bottom];
    p.cloth(m, [add(a, -w * 0.5, 0), add(a, w * 0.5, 0), add(b, w * 0.62, 0), add(b, 0, w * 0.5), add(b, -w * 0.62, 0)], { mid: 4, folds: 1, depth: 0.3 });
    p.line(M.gilt[4]!, add(a, -w * 0.35, 1), add(b, -w * 0.45, -0.5));
    p.line(M.gilt[3]!, add(a, w * 0.35, 1), add(b, w * 0.45, -0.5));
    eyeSigil(p, add(b, 0, -w * 1.1), w * 0.55);
    p.limb(M.gilt, add(b, 0, w * 0.4), add(b, 0, w * 1.4), w * 0.18, w * 0.3, { mid: 4 });
  }
}

/** Censer on its chains at `hand`, the bowl at `bowl`: gilt pierced globe, embers inside (emissive), smoke. */
export function censer(p: Painter, hand: Pt, bowl: Pt, r: number, tMs: number): void {
  for (const k of [-1, 0, 1]) {
    const a: Pt = [hand[0] + k * 0.4, hand[1]];
    const b: Pt = add(bowl, k * r * 0.8, -r * 0.6);
    const n = 6;
    for (let i = 0; i < n; i++) p.dot(M.gilt[i % 2 ? 4 : 6]!, lerp(a[0], b[0], (i + 0.5) / n), lerp(a[1], b[1], (i + 0.5) / n));
  }
  p.ball(M.gilt, bowl[0], bowl[1], r, r * 0.92, { mid: 4, gloss: true });
  // pierced lid: ember light through the holes
  p.glow(() => {
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + tMs * 0.0005;
      const q: Pt = [bowl[0] + Math.cos(a) * r * 0.55, bowl[1] - r * 0.2 + Math.sin(a) * r * 0.25];
      if (Math.sin(a) > -0.3) p.disc(noise3(k, Math.floor(tMs / 120), 3) > 0.4 ? K.ember : K.emberDim, q[0], q[1], Math.max(p.px * 0.5, r * 0.13), Math.max(p.px * 0.5, r * 0.13));
    }
  });
  p.limb(M.gilt, add(bowl, 0, -r * 0.85), add(bowl, 0, -r * 1.25), r * 0.25, r * 0.12, { mid: 4 });
  p.limb(M.gilt, add(bowl, 0, r * 0.85), add(bowl, 0, r * 1.1), r * 0.3, r * 0.2, { mid: 2 });
}

/** Censer smoke rising and drifting (overlay; dithered-free solid wisps in two greys). */
export function smoke(p: Painter, at: Pt, tMs: number, r: number): void {
  for (let k = 0; k < 5; k++) {
    const life = ((tMs / 1400 + k / 5) % 1 + 1) % 1;
    const y = at[1] - r * 1.2 - life * r * 9;
    const x = at[0] + Math.sin(life * 5 + k) * r * 1.2 + life * r * 2;
    const rr = r * (0.35 + life * 0.7);
    if (life > 0.85) continue;
    p.disc(life < 0.4 ? M.hair[2]! : M.hair[1]!, x, y, rr, rr * 0.7);
  }
}

/** A chalice held at `at` (base), height h: gilt cup, knop and foot; the good blood brimming (glows when hot). */
export function chalice(p: Painter, at: Pt, h: number, o: { hot?: boolean } = {}): void {
  const [x, y] = at;
  p.limb(M.gilt, [x, y], [x, y - h * 0.08], h * 0.32, h * 0.26, { mid: 4 });
  p.limb(M.gilt, [x, y - h * 0.08], [x, y - h * 0.45], h * 0.07, h * 0.06, { mid: 4, gloss: true });
  p.ball(M.gilt, x, y - h * 0.35, h * 0.12, h * 0.09, { mid: 4, gloss: true });
  p.cloth(M.gilt, [
    [x - h * 0.34, y - h],
    [x + h * 0.34, y - h],
    [x + h * 0.22, y - h * 0.62],
    [x, y - h * 0.48],
    [x - h * 0.22, y - h * 0.62],
  ], { mid: 4, cyl: 1 });
  const fill = () => {
    p.disc(M.blood[4]!, x, y - h, h * 0.33, h * 0.1);
    p.disc(M.blood[5]!, x - h * 0.08, y - h * 1.01, h * 0.16, h * 0.05);
  };
  if (o.hot) p.glow(fill);
  else fill();
  // blood over the lip
  p.limb(M.blood, [x + h * 0.25, y - h * 0.98], [x + h * 0.27, y - h * 0.75], h * 0.05, h * 0.04, { mid: 3 });
  if (p.detail >= 2) for (let k = 0; k < 3; k++) p.dot(K.eyeRed, x - h * 0.2 + k * h * 0.2, y - h * 0.78);
}

/** A missal bound in red leather with gilt corners and clasp, held at `at`, tilted `ang`. */
export function missal(p: Painter, at: Pt, w: number, ang: number): void {
  p.with({ pivot: at, angle: ang }, () => {
    const [x, y] = at;
    p.facet(M.linen, [
      [x - w * 0.62, y - w * 0.68],
      [x + w * 0.7, y - w * 0.62],
      [x + w * 0.7, y + w * 0.66],
      [x - w * 0.62, y + w * 0.72],
    ], 0.3);
    p.cloth(M.soaked, [
      [x - w * 0.7, y - w * 0.75],
      [x + w * 0.6, y - w * 0.75],
      [x + w * 0.6, y + w * 0.75],
      [x - w * 0.7, y + w * 0.75],
    ], { mid: 3, cyl: 0.6 });
    for (const [cx, cy] of [
      [-0.62, -0.68],
      [0.52, -0.68],
      [0.52, 0.68],
      [-0.62, 0.68],
    ] as const)
      p.disc(M.gilt[4]!, x + cx * w, y + cy * w, w * 0.12, w * 0.12);
    p.limb(M.gilt, [x + w * 0.55, y - w * 0.12], [x + w * 0.85, y - w * 0.12], w * 0.08, w * 0.08, { mid: 4 });
    p.disc(M.gilt[3]!, x - w * 0.05, y, w * 0.25, w * 0.3);
    p.disc(M.blood[3]!, x - w * 0.05, y, w * 0.1, w * 0.12);
  });
}

/** Lace / scalloped hem along a polyline (white surplice). */
export function lace(p: Painter, pts: readonly Pt[], r: number, m: Mat = M.linen): void {
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / (r * 2)));
    for (let k = 0; k < n; k++) {
      const q = along(a, b, (k + 0.5) / n);
      p.ball(m, q[0], q[1], r, r * 0.8, { mid: 4 });
      if (p.detail >= 2) p.dot(K.void, q[0], q[1]);
    }
  }
}
