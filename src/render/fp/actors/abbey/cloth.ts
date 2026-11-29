// Shared surface painters of the abbey / extra shard: drapery with folds radiating from pull points, bloated
// drowned skin, wet sheen, barnacle clusters, kelp strands, water drips and chains. Everything is shaded from a
// pseudo 3-D normal (key light upper-left-front) on one ramp, micro-detail within ±1 step (v2 #19).

import { bayer4 } from '../../../pixel/dither';
import { fbm2, hash3 } from '../../../pixel/prng';
import { B, clamp, K, lerp, lightOf, N, R, ramp, S, ST, T, toneOf, V, type Mat, type Painter, type Pt } from './kit';

/** Waterlogged wool of a habit: near-black indigo, folds lift to slate, wet ridges catch a cold sheen. */
export const HABIT: Mat = { ramp: 'night', base: 2, shadow: 1, light: 2, soft: true };
/** Drowned skin: slate-blue, lit to pale moon-grey, deep shadow indigo. */
export const DROWNED: Mat = { ramp: 'night', base: 6, shadow: 2, light: 2, spec: true };

/**
 * A drapery polygon shaded as a cylinder across `[cx − hw, cx + hw]` with folds radiating from the nearest pull
 * point (`pull`: one or several — belt knot, shoulders), deeper toward the hem: lit ridges one step up, creases
 * down to the darkest step, and (with `sheen`) a 1 px wet night[6] highlight running along the lit ridges.
 */
export function drape(p: Painter, pts: readonly Pt[], cx: number, hw: number, mat: Mat, o: { folds?: number; pull?: Pt | readonly Pt[]; seed?: number; top?: number; bottom?: number; sheen?: boolean; wear?: (u: number, v: number) => number } = {}): void {
  const folds = Math.max(1, o.folds ?? 5);
  const seed = o.seed ?? 0;
  const top = o.top ?? Math.min(...pts.map((q) => q[1]));
  const bottom = o.bottom ?? Math.max(...pts.map((q) => q[1]));
  // the drapery's left / right edge at each height: folds fan out between them, converging toward the top
  const edgeAt = (v: number): [number, number] => {
    let l = Infinity;
    let r = -Infinity;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % pts.length]!;
      if ((a[1] <= v && b[1] >= v) || (b[1] <= v && a[1] >= v)) {
        const x = a[1] === b[1] ? a[0] : a[0] + ((v - a[1]) / (b[1] - a[1])) * (b[0] - a[0]);
        l = Math.min(l, x);
        r = Math.max(r, x);
      }
    }
    return [l, r];
  };
  const rows = new Map<number, [number, number]>();
  const pull = o.pull === undefined ? undefined : typeof o.pull[0] === 'number' ? (o.pull as Pt) : (o.pull as readonly Pt[])[0];
  p.polyU(pts, (x, y, u, v) => {
    const t = clamp((v - top) / Math.max(1, bottom - top), 0, 1);
    const key = Math.round(v * 4);
    let e = rows.get(key);
    if (!e) {
      e = edgeAt(v);
      rows.set(key, e);
    }
    const w = Math.max(1, e[1] - e[0]);
    // position across the drapery 0..1, bent toward the pull point near the top
    let sx = (u - e[0]) / w;
    if (pull) sx = lerp((u - pull[0]) / Math.max(4, w) + 0.5, sx, 0.35 + 0.65 * t);
    const n = fbm2(u * 0.06, v * 0.025, seed) - 0.5;
    const ph = (sx * folds + n * 0.9 + seed * 0.37) * Math.PI * 2;
    const f = Math.cos(ph);
    const amp = 0.25 + 0.75 * t;
    let nx = clamp((u - cx) / hw, -1, 1);
    // the fold's own slope: lit on the side facing the key light, shadowed on the other
    nx = clamp(nx * 0.55 - Math.sin(ph) * 0.85 * amp, -1.3, 1.3);
    const nz = Math.sqrt(Math.max(0.05, 1 - Math.min(1, nx * nx)));
    let lv = lightOf(nx, -0.15 + t * 0.15, nz);
    if (o.wear) lv += o.wear(u, v);
    // a crease in the trough of each fold, the ridge one step up, a thin wet sheen along the lit ridge
    if (f < -0.9 && amp > 0.45) return ramp(mat.ramp, mat.base - 2);
    let c = toneOf(mat, lv * 1.15 + 0.05, x, y);
    if (f > 0.78 && lv > -0.15 && amp > 0.4) c = ramp(mat.ramp, mat.base + (lv > 0.3 ? 2 : 1));
    if (o.sheen && f > 0.965 && lv > 0.05 && amp > 0.45) c = ramp(mat.ramp, mat.base + (p.detail >= 2 ? 4 : 3));
    return c;
  });
}

/** A round limb of cloth (sleeve) with a few ring folds. */
export function sleeve(p: Painter, a: Pt, b: Pt, r0: number, r1: number, mat: Mat, seed = 0): void {
  p.limb(a[0], a[1], b[0], b[1], r0, r1, (nx, ny, nz, t, x, y) => {
    // bunched ring folds (stronger toward the cuff), a crease in each trough, the ridge one step up
    const ring = Math.sin(t * 10 + seed * 1.7 + nx * 1.8);
    const amp = 0.4 + 0.6 * t;
    const lv = lightOf(nx + ring * 0.25 * amp, ny + ring * 0.5 * amp, nz);
    if (ring < -0.9 && amp > 0.5 && nz > 0.3) return ramp(mat.ramp, mat.base - 2);
    if (ring > 0.85 && lv > 0 && nz > 0.4) return ramp(mat.ramp, mat.base + (lv > 0.35 ? 2 : 1));
    return toneOf(mat, lv * 1.1, x, y);
  });
}

/** Bloated drowned skin for a limb (mottled teal-green marbling, violet bruises, wrinkled wet glints). */
export function skinShade(p: Painter, mat: Mat = DROWNED, seed = 0) {
  return (nx: number, ny: number, nz: number, _t: number, x: number, y: number): number => {
    const v = lightOf(nx, ny, nz);
    const [u, w] = p.U(x + 0.5, y + 0.5);
    if (p.detail >= 1) {
      const m = fbm2(u * 0.2 + seed, w * 0.2, 31);
      if (m > 0.72) return v > 0.3 ? T[4]! : v > -0.2 ? T[3]! : N[3]!;
      if (m < 0.2) return v > 0.3 ? V[4]! : V[3]!;
    }
    return toneOf(mat, v * 1.1, x, y);
  };
}

/** Skin blob (head, hand, knuckles) with the same marbling. */
export function skinBlob(p: Painter, cx: number, cy: number, rx: number, ry: number, mat: Mat = DROWNED, bias = 0, seed = 0): void {
  const sh = skinShade(p, mat, seed);
  p.blob(cx, cy, rx, ry, (nx, ny, nz, x, y) => sh(nx, ny, nz + bias, 0, x, y));
}

/** A cluster of barnacles (little volcano cones with dark mouths) around (x, y) within radius r. */
export function barnacles(p: Painter, x: number, y: number, r: number, n: number, seed = 0): void {
  if (p.detail < 1) {
    p.dot(x, y, B[3]!);
    return;
  }
  for (let i = 0; i < n; i++) {
    const a = (hash3(seed, i, 1) / 4294967296) * Math.PI * 2;
    const d = r * Math.sqrt(hash3(seed, i, 2) / 4294967296);
    const cx = x + Math.cos(a) * d;
    const cy = y + Math.sin(a) * d * 0.8;
    const rr = r * (0.22 + (hash3(seed, i, 3) / 4294967296) * 0.18);
    p.blob(cx, cy, rr, rr * 0.85, (nx, ny, nz) => {
      const v = lightOf(nx, ny, nz);
      const d2 = nx * nx + ny * ny;
      if (d2 < 0.18) return S[1]!;
      if (d2 < 0.35) return B[2]!;
      return v > 0.45 ? B[5]! : v > 0 ? B[4]! : B[2]!;
    });
  }
}

/** A mussel shell (dark violet-black, a lit rib). */
export function mussel(p: Painter, x: number, y: number, r: number, ang: number): void {
  const ca = Math.cos(ang);
  const sa = Math.sin(ang);
  p.with({ pivot: [x, y], angle: ang }, () => {
    p.blob(x, y, r * 0.5, r, (nx, ny, nz) => {
      const v = lightOf(nx, ny, nz);
      return v > 0.55 ? V[3]! : v > 0 ? V[1]! : S[1]!;
    });
  });
  if (p.detail >= 2) p.dot(x - sa * r * 0.3 - ca * r * 0.15, y - ca * r * 0.5, N[5]!);
}

/**
 * A kelp strand hanging from (x, y): a wavy ribbon `len` long, swaying with the frame, sick-green with a lit edge,
 * a bladder bulb or two. `w` is the half width.
 */
export function kelp(p: Painter, x: number, y: number, len: number, w: number, frame: number, seed = 0): void {
  const pts: Pt[] = [];
  const n = 7;
  const sway = Math.sin((frame / 16) * Math.PI * 2 + seed) * w * 0.9;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push([x + Math.sin(t * 5 + seed) * w * 0.9 + sway * t * t, y + t * len]);
  }
  p.chain(pts, w, w * 0.45, (nx, ny, nz, _t, px, py) => {
    const v = lightOf(nx, ny, nz);
    if (v > 0.6) return K[4]!;
    if (v > 0.15) return K[3]!;
    if (v > -0.35) return K[2]!;
    return hash3(px, py, seed) % 3 ? K[1]! : N[1]!;
  });
  if (p.detail >= 2) {
    const b = pts[3]!;
    p.blob(b[0] + w * 0.6, b[1], w * 0.75, w * 0.9, (nx, ny, nz) => (lightOf(nx, ny, nz) > 0.4 ? K[5]! : K[3]!));
  }
}

/** A water drop falling from (x, y): a 1–2 px bead with a cold glint that falls on an 8-frame loop. */
export function waterDrip(p: Painter, x: number, y: number, frame: number, seed = 0, fall = 14): void {
  const ph = (frame + (seed % 8)) % 8;
  const [px, py] = p.ip(x, y);
  if (ph < 4) {
    p.g.plot(px, py, N[6]!);
    if (ph >= 2) p.g.plot(px, py + 1, T[6]!);
    return;
  }
  const d = Math.round(((ph - 3) / 4) * fall * p.s);
  p.g.plot(px, py + d, T[6]!);
  if (p.s > 1.3) p.g.plot(px, py + d - 1, N[5]!);
}

/** A chain of links from a to b sagging by `sag`, alternating face-on and edge-on links (rusted iron). */
export function chainLinks(p: Painter, a: Pt, b: Pt, sag: number, link = 1.4, rusty = true): void {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.max(2, Math.round(L / (link * 1.5)));
  for (let i = 0; i < n; i++) {
    const t0 = i / n;
    const t1 = (i + 1) / n;
    const x0 = lerp(a[0], b[0], t0);
    const y0 = lerp(a[1], b[1], t0) + sag * 4 * t0 * (1 - t0);
    const x1 = lerp(a[0], b[0], t1);
    const y1 = lerp(a[1], b[1], t1) + sag * 4 * t1 * (1 - t1);
    if (i % 2 === 0) {
      p.limb(x0, y0, x1, y1, link * 0.55, link * 0.55, (nx, ny, nz, _t, x, y) => {
        const v = lightOf(nx, ny, nz);
        const inner = nx * nx + ny * ny < 0.2 && p.s * link > 2.2;
        if (inner) return S[0]!;
        if (rusty && hash3(x, y, 7) % 4 === 0) return v > 0.3 ? R[4]! : R[2]!;
        return v > 0.55 ? ST[6]! : v > 0 ? ST[4]! : ST[2]!;
      });
    } else {
      p.limb(x0, y0, x1, y1, link * 0.28, link * 0.28, (nx, ny, nz) => (lightOf(nx, ny, nz) > 0.3 ? ST[5]! : ST[2]!), 0.5);
    }
  }
}

/** Salt crust / tide line: pale specks along a band of drawn cloth (bone[3–4]), sparse and clustered. */
export function saltLine(p: Painter, x0: number, x1: number, y: number, h: number, seed = 0): void {
  p.tint(x0, y - h, x1, y + h, (u, v) => Math.abs(v - y - Math.sin(u * 0.4 + seed) * h * 0.4) < h * 0.5, (c, x, yy) => {
    const n = hash3(x, yy, seed) % 9;
    return n === 0 ? B[4]! : n === 1 ? B[3]! : n === 2 && bayer4(x, yy) > 0.5 ? T[3]! : c;
  });
}
