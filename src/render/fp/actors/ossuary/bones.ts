// The undead skeleton body on the rig, shared by skeleton_soldier, skeleton_archer and (under its harness)
// grave_knight: skull with ghost-teal eyes, neck vertebrae, ribcage on the torso card, pelvis, long bones between
// projected joints with knobbed ends, fists / claws, and every wound the sim can deal (splintered stumps that ooze
// clotted ichor, a caved skull, a torn jaw, smashed ribs, gouged sockets, charring).
// Design units: 1 u = 1/100 world unit. The torso and skull are authored in the old 0.86 front-view coordinates
// (src/render/fp/actors/ossuary/skeleton.ts history) and mapped onto the rig's cards by TORSO_MAP / headMap.

import { fbm2, hash3 } from '../../../pixel/prng';
import { PAL } from '../../../pixel/palette';
import { tone, type Material } from '../../../pixel/materials';
import { lerp, lerpPt, shifted, type Painter, type Pt } from './paint';
import { bloodTones, drip, neckNub, splinteredBone, stain, woundRing, spatter } from './gore';
import { add, kOf, limbCapsule, mulv, norm, pr, sub, type HumanDims, type Limb, type Rig, type V3 } from './rig';
import { eyeOf, isMangled, type FpBodyState } from './state';
import type { FrameCtx } from './types';

const B = PAL.bone;
const BL = PAL.blood;
const T = PAL.teal;
export const INK = PAL.stone[0]!;
const KIND = 'undead' as const;

export const BONE: Material = { ramp: 'bone', base: 4, shadow: 2, light: 2, specular: true };
export const BONE_D = shifted(BONE, -1);

/** Age stains and grave dirt on old bone (design coordinates, so they move with the part). */
export function boneWear(u: number, v: number): number {
  const n = fbm2(u * 0.4, v * 0.4, 11);
  const dirt = v > -16 ? ((v + 16) / 16) * 0.45 : 0;
  return (n > 0.64 ? -0.6 : n > 0.6 ? -0.25 : 0) - dirt;
}

export function sinewLine(p: Painter, pts: readonly Pt[]): void {
  if (p.detail < 1) return;
  p.polyline(pts, (x, y) => ((x + y) % 3 === 0 ? PAL.flesh[1]! : BL[2]!));
}

// ---- coordinate maps -------------------------------------------------------------------------------------------------

/** Old torso coordinates (hips at −39, shoulders ±12.8 at −65.4) → the rig's rest coordinates. */
export function torsoMap(d: HumanDims): [number, number, number, number, number, number] {
  const sy = (d.shoulderY - d.hipY) / 26.4;
  const sx = d.shoulderW / 12.8;
  return [sx, 0, 0, sy, 0, -d.hipY + 39 * sy];
}

/** Old skull coordinates (eyes at −74.2, chin −65.8, crown ≈ −83.5) → the rig's rest head coordinates. */
export function headMap(d: HumanDims): [number, number, number, number, number, number] {
  const sc = d.head / 17.7;
  const eyeY = -(d.height - d.head * 0.52);
  return [sc, 0, 0, sc, 0, eyeY + 74.2 * sc];
}

// ---- long bones -------------------------------------------------------------------------------------------------------

/** A long bone between two world points: shaft + knobbed ends (scaled by depth). */
export function longBone(p: Painter, r: Rig, a: V3, b: V3, ra: number, rb: number, m: Material, knobs = true): void {
  limbCapsule(p, r, a, b, ra, rb, m);
  if (!knobs) return;
  const [ax, ay] = pr(r, a);
  const [bx, by] = pr(r, b);
  const ka = kOf(r, a);
  const kb = kOf(r, b);
  p.sphere(ax, ay, ra * 1.3 * ka, ra * 1.2 * ka, m);
  p.sphere(bx, by, rb * 1.35 * kb, rb * 1.2 * kb, m);
}

/** Two parallel bones (radius + ulna, tibia + fibula) between two world points. */
export function pairedBones(p: Painter, r: Rig, a: V3, b: V3, ra: number, rb: number, m: Material, gap = 0.9): void {
  const [ax, ay] = pr(r, a);
  const [bx, by] = pr(r, b);
  const len = Math.hypot(bx - ax, by - ay) || 1;
  const nx = (-(by - ay) / len) * gap;
  const ny = ((bx - ax) / len) * gap;
  const ka = kOf(r, a);
  const kb = kOf(r, b);
  p.capsule(ax + nx * ka, ay + ny * ka, bx + nx * 0.7 * kb, by + ny * 0.7 * kb, ra * ka, rb * kb, m);
  p.capsule(ax - nx * ka, ay - ny * ka, bx - nx * 0.7 * kb, by - ny * 0.7 * kb, ra * 0.85 * ka, rb * 0.85 * kb, shifted(m, -1));
}

/**
 * A skeleton leg on the rig: bowed femur, kneecap, tibia + fibula, ankle knobs and a foot of tarsals and toes
 * reaching toward the camera. `cond`: 'mangled' cracks the shin and leaks ichor, 'severed' leaves a splintered
 * femur stump.
 */
export function boneLeg(p: Painter, f: FrameCtx, r: Rig, l: Limb, side: -1 | 1, cond: 'ok' | 'mangled' | 'severed', scale = 1): void {
  const m = shifted(BONE, side > 0 ? -1 : 0);
  const H = r.dims.head;
  const R = (v: number) => v * scale * (H / 12);
  if (cond === 'severed') {
    const end = add(l.a, mulv(sub(l.b, l.a), 0.45));
    longBone(p, r, l.a, end, R(1.8), R(1.6), m, false);
    const [hx, hy] = pr(r, l.a);
    p.sphere(hx, hy, R(2.2), R(2.0), m);
    const [ex, ey] = pr(r, end);
    const [dx, dy] = pr(r, add(end, mulv(norm(sub(l.b, l.a)), 3)));
    splinteredBone(p, ex, ey, dx - ex, dy - ey, R(1.5), KIND, 7 + side);
    woundRing(p, ex, ey, R(2.0), R(1.2), KIND, 3 + side);
    drip(p, ex, ey + R(1.2), 2.4, f.frame, KIND, 9 + side, 0.6, true, 0);
    return;
  }
  // femur, bowed out a hair, then the knee: tibial plateau, condyles, kneecap
  const mid = add(lerp3(l.a, l.b, 0.5), [side * 0.6, 0, 0]);
  limbCapsule(p, r, l.a, mid, R(1.85), R(1.55), m);
  limbCapsule(p, r, mid, l.b, R(1.55), R(1.45), m);
  const [kx, ky] = pr(r, l.b);
  const kk = kOf(r, l.b);
  pairedBones(p, r, add(l.b, [0, 1.2, 0]), l.c, R(1.35), R(0.95), m, R(1.0));
  p.sphere(kx, ky + R(1.0) * kk, R(2.4) * kk, R(1.0) * kk, m);
  p.sphere(kx, ky - R(0.3) * kk, R(2.4) * kk, R(1.45) * kk, m);
  p.sphere(kx - side * 0.2, ky - R(0.8) * kk, R(1.3) * kk, R(1.5) * kk, m, 0.2);
  if (p.detail >= 2) p.dot(kx - side * 0.2 - 0.4, ky - R(1.6) * kk, B[7]!);
  // foot: malleoli, tarsal block, metatarsals and toes fanned toward the camera
  const [ax, ay] = pr(r, l.c);
  const ka = kOf(r, l.c);
  p.sphere(ax - side * R(1.4) * ka, ay - R(0.3) * ka, R(0.95) * ka, R(0.95) * ka, m);
  p.sphere(ax + side * R(1.5) * ka, ay, R(0.85) * ka, R(0.85) * ka, shifted(m, -1));
  const heel: V3 = add(l.c, [0, R(2.4), -R(1.0)]);
  const ball: V3 = add(l.c, [side * R(0.8), r.dims.ankleH * 0.82, R(5.5)]);
  limbCapsule(p, r, heel, ball, R(2.0), R(1.7), m);
  const toes = p.detail >= 2 ? [-1.7, -0.6, 0.5, 1.6] : p.detail === 1 ? [-1.4, 0, 1.4] : [-1, 1];
  for (const o of toes) {
    const t0: V3 = add(ball, [o * R(1.0), 0, 0]);
    const t1: V3 = add(ball, [o * R(1.35) + side * R(0.3), r.dims.ankleH * 0.15, R(3.4)]);
    limbCapsule(p, r, t0, t1, R(0.48), R(0.4), m);
    if (p.detail >= 1) {
      const [tx, ty] = pr(r, t1);
      p.dot(tx, ty + 0.3, B[5]!);
    }
  }
  // sinew across the knee and ankle
  sinewLine(p, [[kx - side * 2.2, ky - 2.2], [kx - side * 1.4, ky + 0.6], [kx - side * 1.8, ky + 3.4]]);
  if (cond === 'mangled') {
    // the shin snapped: a jagged crack with the ends grinding, ichor leaking down to the foot
    const c = lerp3(add(l.b, [0, 1.2, 0]), l.c, 0.45);
    const [cx, cy] = pr(r, c);
    p.polyline([[cx - R(1.8), cy - R(0.6)], [cx - R(0.4), cy + R(0.5)], [cx + R(0.5), cy - R(0.4)], [cx + R(1.8), cy + R(0.5)]], INK);
    p.dot(cx + R(0.9), cy - R(1.0), B[7]!);
    p.dot(cx - R(1.1), cy + R(1.0), B[6]!);
    stain(p, [[cx, cy + R(0.6)], [cx - R(0.3), cy + R(4)], [cx + R(0.2), cy + R(8)]], R(0.55), KIND, 3 + side);
    drip(p, cx + R(0.2), cy + R(8), 1.8, f.frame + 2, KIND, 4 + side, 0.6, true, 0);
  }
}

const lerp3 = (a: V3, b: V3, t: number): V3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/**
 * A skeleton arm on the rig: shoulder ball, humerus, elbow, radius + ulna; `hand` draws the hand at the wrist
 * (its direction). `cond` 'mangled': the forearm hangs broken at an angle with a splinter through, 'severed' is
 * drawn by `boneShoulderStump` instead.
 */
export function boneArm(p: Painter, f: FrameCtx, r: Rig, l: Limb, side: -1 | 1, cond: 'ok' | 'mangled', hand: (wrist: Pt, dir: Pt, k: number) => void): void {
  const sh = side > 0 ? -1 : 0;
  const m = shifted(BONE, sh);
  const H = r.dims.head;
  const R = (v: number) => v * (H / 12);
  const [sx, sy] = pr(r, l.a);
  const ks = kOf(r, l.a);
  p.sphere(sx, sy, R(2.1) * ks, R(2.0) * ks, m);
  longBone(p, r, l.a, l.b, R(1.6), R(1.3), m, false);
  const [ex, ey] = pr(r, l.b);
  const ke = kOf(r, l.b);
  p.sphere(ex, ey, R(1.8) * ke, R(1.35) * ke, m);
  let wrist = l.c;
  if (cond === 'mangled') {
    // broken mid-forearm: the lower half hangs off at a sick angle, held by a strip of sinew
    const mid = lerp3(l.b, l.c, 0.5);
    pairedBones(p, r, l.b, mid, R(0.85), R(0.75), m, R(0.85));
    const hang = add(mid, [side * R(2.5), R(7.5), R(1.5)]);
    pairedBones(p, r, add(mid, [side * R(0.6), R(0.8), 0]), hang, R(0.75), R(0.6), shifted(m, -1), R(0.8));
    const [mx, my] = pr(r, mid);
    splinteredBone(p, mx, my, -side * R(1.2), -R(2.6), R(0.7), KIND, 5 + side);
    woundRing(p, mx, my + R(0.6), R(1.3), R(0.8), KIND, 6);
    sinewLine(p, [[mx, my], [mx + side * R(1.4), my + R(1.6)]]);
    wrist = hang;
    const [hx, hy] = pr(r, hang);
    drip(p, hx, hy + R(1.5), 2.2, f.frame + 1, KIND, 2 + side, 0.6, true, 0);
    hand([hx, hy], [side * 0.3, 1], kOf(r, hang));
    return;
  }
  pairedBones(p, r, l.b, wrist, R(0.85), R(0.65), m, R(0.85));
  sinewLine(p, [[ex - side * 1.6, ey - 2], [ex - side * 0.4, ey + 0.8], [ex - side * 1.2, ey + 3.2]]);
  const [wx, wy] = pr(r, wrist);
  const [dx, dy] = pr(r, add(wrist, l.dir));
  hand([wx, wy], [dx - wx, dy - wy], kOf(r, wrist));
}

/** A bony claw (fingers curled 0..1) at a wrist, pointing along dir. */
export function boneClaw(p: Painter, w: Pt, dir: Pt, curl: number, sh: number, k = 1): void {
  const m = shifted(BONE, sh);
  const len = Math.hypot(dir[0], dir[1]) || 1;
  const ux = dir[0] / len;
  const uy = dir[1] / len;
  const nx = -uy;
  const ny = ux;
  const at = (d: number, s: number): Pt => [w[0] + (ux * d + nx * s) * k, w[1] + (uy * d + ny * s) * k];
  const palm = at(1.2, 0);
  p.sphere(palm[0], palm[1], 1.25 * k, 1.05 * k, m);
  const fingers = p.detail >= 1 ? [-1.5, -0.5, 0.5, 1.5] : [-1, 1];
  for (const o of fingers) {
    const kn = at(3.2, o * 0.75);
    const b0 = at(1.4, o * 0.45);
    p.capsule(b0[0], b0[1], kn[0], kn[1], 0.45 * k, 0.4 * k, m);
    const md = at(4.9 - curl * 0.4, o * 0.95 - curl * 0.3);
    p.capsule(kn[0], kn[1], md[0], md[1], 0.4 * k, 0.36 * k, m);
    const tp = at(5.9 - curl * 1.3, o * 0.95 - 0.5 - curl * 0.6);
    p.capsule(md[0], md[1], tp[0], tp[1], 0.34 * k, 0.25 * k, shifted(m, -1));
    if (p.detail >= 2) p.dot(kn[0] - 0.3, kn[1] - 0.2, B[6]!);
  }
  const t1 = at(2.4, -2.0);
  const t2 = at(3.8, -2.3);
  p.chain([at(1.0, -1.0), t1, t2], 0.45 * k, 0.32 * k, m);
}

/** A bony fist closed round a grip running along `gripDir` (2D). */
export function boneFist(p: Painter, hand: Pt, gripDir: Pt, sh: number, k = 1): void {
  const len = Math.hypot(gripDir[0], gripDir[1]) || 1;
  const dir: Pt = [gripDir[0] / len, gripDir[1] / len];
  const nrm: Pt = [-dir[1], dir[0]];
  const m = shifted(BONE, sh);
  const n = p.detail >= 2 ? 4 : p.detail === 1 ? 3 : 2;
  for (let i = 0; i < n; i++) {
    const d = (-1.2 + (i / Math.max(1, n - 1)) * 2.4) * k;
    const a: Pt = [hand[0] + dir[0] * d - nrm[0] * 1.4 * k, hand[1] + dir[1] * d - nrm[1] * 1.4 * k];
    const b: Pt = [hand[0] + dir[0] * d + nrm[0] * 1.1 * k, hand[1] + dir[1] * d + nrm[1] * 1.1 * k];
    p.capsule(a[0], a[1], b[0], b[1], 0.55 * k, 0.5 * k, m);
    if (p.detail >= 2) p.dot(b[0] - 0.3, b[1] - 0.3, B[6]!);
  }
}

/** The splintered humerus nub of a lost arm, oozing ichor down the ribs. */
export function boneShoulderStump(p: Painter, f: FrameCtx, r: Rig, l: Limb, side: -1 | 1): void {
  const H = r.dims.head;
  const R = (v: number) => v * (H / 12);
  const [sx, sy] = pr(r, l.a);
  p.sphere(sx, sy, R(2.0), R(1.9), BONE_D);
  splinteredBone(p, sx + side * R(0.4), sy + R(0.6), side * R(1.6), R(3.6), R(1.3), KIND, 3);
  woundRing(p, sx + side * R(0.2), sy + R(0.4), R(2.1), R(1.5), KIND, 4);
  stain(p, [[sx - side * R(0.6), sy + R(1.6)], [sx - side * R(1.6), sy + R(4.4)], [sx - side * R(2.0), sy + R(7.8)]], R(0.5), KIND, 11);
  drip(p, sx - side * R(2.0), sy + R(7.8), 2.4, f.frame, KIND, 2, 0.6, true, 0);
  if (f.detail >= 2) drip(p, sx + side * R(1.8), sy + R(4.6), 1.4, f.frame + 3, KIND, 5, 0.6, true, 0);
}

// ---- torso (old coordinates, drawn on the torso card through torsoMap) -------------------------------------------

export function pelvisWings(p: Painter): void {
  for (const k of [-1, 1] as const) {
    const sh = k > 0 ? -1 : 0;
    const pts: Pt[] = [[k * 3.4, -44.0], [k * 5.6, -46.7], [k * 8.6, -47.4], [k * 10.3, -46.0], [k * 10.1, -43.2], [k * 7.6, -42.0]];
    const m = sh ? BONE_D : BONE;
    p.poly(pts, (x, y) => {
      const [u, v] = p.U(x + 0.5, y + 0.5);
      const crest = v < -46.3 + Math.abs(Math.abs(u) - 8) * 0.15;
      const fossa = Math.abs(u) < 8.6 && v > -45.8;
      return tone(m, crest ? 0.7 : fossa ? -0.4 : 0.1, x, y);
    });
  }
  // sacrum and the hip sockets
  p.poly([[-3.4, -44.6], [3.4, -44.6], [2.2, -40.4], [0, -39.0], [-2.2, -40.4]], (x, y) => {
    const [u, v] = p.U(x + 0.5, y + 0.5);
    return tone(BONE_D, u < -0.6 ? 0.3 : -0.2 - (v > -41 ? 0.4 : 0), x, y);
  });
  for (const k of [-1, 1] as const) p.sphere(k * 6.4, -40.2, 2.0, 1.7, k > 0 ? BONE_D : BONE);
}

export function lumbar(p: Painter): void {
  for (const y of [-46.4, -48.6, -50.8]) {
    p.capsule(-1.5, y + 0.1, -3.6, y - 0.3, 0.45, 0.35, BONE_D);
    p.capsule(1.5, y + 0.1, 3.6, y - 0.3, 0.45, 0.35, BONE_D);
    p.sphere(0, y, 1.85, 0.85, BONE);
  }
}

/** Ribcage, sternum, clavicles. `smashed`: the left side caved in, ribs snapped, splinters, ichor. */
export function ribcage(p: Painter, f: FrameCtx, smashed = false): void {
  const n = [4, 5, 6, 7][f.detail]!;
  const top = -64.2;
  const bot = -54.0;
  const pitchPx = ((bot - top) / (n - 1)) * p.s;
  const thickPx = Math.max(1, Math.round(pitchPx * 0.5));
  const r = (thickPx * 0.5) / p.s;
  const width = (v: number) => 6.6 + 4.6 * Math.sin(Math.min(1, v * 1.2) * Math.PI * 0.58);
  const ribPts = (i: number, k: number): Pt[] => {
    const v = i / (n - 1);
    const ys = lerp(top, bot, v);
    const w = width(v);
    const fa = Math.max(0, (v - 0.5) / 0.5);
    const fr = 1.4 + fa * 4.4;
    const y0 = ys + fa * 2.2;
    const drop = 4.6 + v * 1.4;
    return [
      [k * fr, y0],
      [k * lerp(fr, w, 0.32), y0 + 0.35 - fa * 0.5],
      [k * lerp(fr, w, 0.68), y0 + drop * 0.4],
      [k * w * 0.95, y0 + drop * 0.75],
      [k * w, y0 + drop * 1.05],
      [k * (w - 0.6), y0 + drop * 1.05 + 1.4],
    ];
  };
  // the dark inside of the chest and the back ribs glimpsed through the gaps
  p.poly([[-6.4, -64.6], [6.4, -64.6], [10.4, -60], [11.0, -54.5], [9.8, -50.2], [5.2, -51.8], [0, -54.0], [-5.2, -51.8], [-9.8, -50.2], [-11.0, -54.5], [-10.4, -60]], (x, y) => {
    const [u, v] = p.U(x + 0.5, y + 0.5);
    // the hollow of the chest: the back ribs and the spine dimly lit through the gaps, darker toward the far side
    if (Math.abs(u) < 1.2) return u < 0 ? B[1]! : B[0]!;
    return u > 3 || v > -56 ? PAL.violet[1]! : PAL.stone[2]!;
  });
  if (f.detail >= 1) {
    for (let i = 0; i < n - 1; i++) {
      for (const k of [-1, 1] as const) {
        const a = ribPts(i, k);
        const b = ribPts(i + 1, k);
        const m = a.map((pa, j) => lerpPt(pa, b[j]!, 0.5));
        p.line(m[1]![0], m[1]![1] + 0.6, m[3]![0], m[3]![1] + 1.4, k < 0 ? B[1]! : B[0]!);
      }
    }
  }
  lumbar(p);
  for (let i = 0; i < n; i++) {
    for (const k of [-1, 1] as const) {
      let pts = ribPts(i, k);
      const sh = k > 0 ? -1 : 0;
      if (smashed && k > 0 && i >= 1 && i <= n - 2) {
        // caved in: the rib snaps halfway and its outer half is gone or bent down and in
        pts = pts.slice(0, 3 + (i % 2));
        const end = pts[pts.length - 1]!;
        p.chain(pts.slice(1), r, r * 0.85, shifted(BONE, sh - 1), 0.5);
        p.capsule(pts[0]![0], pts[0]![1], pts[1]![0], pts[1]![1], r * 0.9, r, shifted(BONE, sh - 1), 0.5);
        p.dot(end[0] + 0.3, end[1] + 0.2, B[6]!);
        continue;
      }
      p.capsule(pts[0]![0], pts[0]![1], pts[1]![0], pts[1]![1], r * 0.9, r, shifted(BONE, sh - 1), 0.5);
      p.chain(pts.slice(1), r, r * 0.85, shifted(BONE, sh), 0.5);
      if (f.detail >= 3) p.dot(pts[2]![0] - 0.3 * k, pts[2]![1] - r * 0.6, B[6 + sh]!);
    }
  }
  // sternum
  p.poly([[-2.0, -65.3], [2.0, -65.3], [1.6, -62.6], [1.3, -55], [0.55, -53.2], [0, -52.2], [-0.55, -53.2], [-1.3, -55], [-1.6, -62.6]], (x, y) => {
    const [u] = p.U(x + 0.5, y + 0.5);
    return tone(BONE, u < -0.5 ? 0.62 : u < 0.5 ? 0.2 : -0.3, x, y);
  });
  if (f.detail >= 2) for (const y of [-62.6, -59.6, -56.8]) p.line(-1.1, y, 1.1, y, B[3]!);
  // clavicles
  for (const k of [-1, 1] as const) {
    p.chain([[k * 1.8, -65.0], [k * 5.6, -66.1], [k * 9.6, -66.3], [k * 12.0, -67.4]], 0.9, 0.8, shifted(BONE, k > 0 ? -1 : 0));
  }
  if (f.detail >= 1) {
    p.chain([[5.0, -57.6], [5.7, -55.2], [5.2, -53.0], [5.9, -50.2]], 0.55, 0.3, (s, _t, x, y) => (s > 0.3 ? PAL.flesh[2]! : hash3(x, y, 3) % 3 ? PAL.flesh[1]! : BL[2]!));
    stain(p, [[-6.2, -58.8], [-6.8, -56.6]], 0.45, KIND, 5);
  }
  if (f.detail >= 2) sinewLine(p, [[-8.8, -60.4], [-8.2, -57.4], [-8.9, -54.8]]);
  if (smashed) {
    // the sternum cracked through, splinters, black ichor welling in the cave-in
    p.polyline([[0.4, -62.4], [-0.5, -60.2], [0.6, -58.4], [-0.2, -56.0]], INK);
    for (const [x, y] of [[6.6, -60.4], [8.0, -57.0], [7.2, -54.2]] as const) {
      p.capsule(x, y, x - 1.4, y + 1.6, 0.35, 0.15, BONE);
      p.dot(x - 1.4, y + 1.6, B[7]!);
    }
    stain(p, [[5.5, -59.0], [6.5, -55.0], [6.0, -51.0]], 0.8, KIND, 13);
    spatter(p, 6, -58, 3.4, f.detail >= 2 ? 7 : 3, KIND, 17);
    drip(p, 6.0, -51.0, 2.4, f.frame, KIND, 8, 0.6, true, 0);
  }
}

// ---- skull (old coordinates, drawn on the head card through headMap) ---------------------------------------------

const EYE_POS = { eyeR: [-2.6, -74.2] as Pt, eyeL: [2.6, -74.2] as Pt };

function socketInside(c: Pt, u: number, v: number, grow = 0): boolean {
  const k = c[0] < 0 ? 1 : -1;
  const du = u - c[0];
  const dv = v - c[1];
  const nx = Math.abs(du / (2.0 + grow));
  const ny = Math.abs((dv - 0.1) / (1.75 + grow));
  if (nx ** 2.6 + ny ** 2.6 > 1) return false;
  return dv > -1.1 - grow + du * k * 0.55;
}

export function teethRow(p: Painter, f: FrameCtx, x0: number, x1: number, y0: number, y1: number, seed: number, upper: boolean): void {
  const n = Math.max(3, Math.min(8, Math.floor(((x1 - x0) * p.s) / 3.1)));
  const tw = (x1 - x0) / n;
  const sep = Math.max(0.24, 1.02 / (tw * p.s));
  p.region(x0 - 0.3, upper ? y0 - 0.5 : y1, x1 + 0.3, upper ? y0 : y1 + 0.5, () => true, () => B[2]!);
  p.region(x0, y0, x1, y1, (u, v) => {
    if (u < x0 || u > x1 || v < y0 || v > y1) return false;
    const i = Math.floor((u - x0) / tw);
    if (hash3(i, seed, 2) % 6 === 0 && f.detail >= 1 && i > 0 && i < n - 1) return false;
    const fx = (u - x0) / tw - i;
    const tip = Math.abs(fx - 0.6) * 0.5 * (y1 - y0);
    const len = (hash3(i, seed, 4) % 3) * 0.12 * (y1 - y0);
    return upper ? v < y1 - len - tip * 0.5 : v > y0 + len + tip * 0.5;
  }, (_x, _y, u, v) => {
    const i = Math.floor((u - x0) / tw);
    const fx = (u - x0) / tw - i;
    const root = upper ? v < y0 + (y1 - y0) * 0.3 : v > y1 - (y1 - y0) * 0.3;
    if (fx < sep) return root ? B[2]! : INK;
    if (root) return B[3]!;
    if (hash3(i, seed, 8) % 4 === 0) return fx < 0.62 ? B[4]! : B[3]!;
    return fx < 0.62 ? B[u < 0 ? 7 : 6]! : B[4]!;
  });
}

function eyeLight(p: Painter, f: FrameCtx, e: Pt, level: number): void {
  if (level <= 0) return;
  const k = e[0] < 0 ? 1 : -1;
  const [cx, cy] = p.ip(e[0] + k * 0.4, e[1] + 0.55);
  const core = level >= 2 ? T[7]! : T[5]!;
  p.glow(() => {
    const g = p.g;
    if (f.detail >= 3) {
      g.fillRect(cx - 1, cy - 1, 2, 2, core);
      g.plot(cx - 1, cy - 1, level >= 2 ? T[6]! : T[4]!);
      g.plot(cx + (k > 0 ? -2 : 1), cy, T[4]!);
      g.plot(cx - 1, cy + 1, T[3]!);
      g.plot(cx, cy + 1, T[4]!);
    } else if (f.detail === 2) {
      g.fillRect(cx - 1, cy, 2, 1, core);
      g.plot(cx - (k > 0 ? 1 : 0), cy - 1, T[4]!);
    } else {
      g.plot(cx, cy, core);
    }
  });
}

function gougedSocket(p: Painter, f: FrameCtx, e: Pt): void {
  const t = bloodTones(KIND);
  const k = e[0] < 0 ? 1 : -1;
  p.region(e[0] - 3.2, e[1] - 2.6, e[0] + 3.2, e[1] + 3.4, (u, v) => {
    const du = (u - e[0]) * k;
    const dv = v - e[1];
    return (du + 0.5) ** 2 / 2.5 ** 2 + (dv - 0.6) ** 2 / 2.4 ** 2 <= 1 && hash3(Math.floor(u * 3), Math.floor(v * 3), 8) % 5 !== 0;
  }, () => INK);
  p.region(e[0] - 2.6, e[1] - 0.2, e[0] + 2.6, e[1] + 3.0, (u, v) => {
    const du = (u - e[0]) * k + 0.5;
    const dv = v - e[1] - 0.6;
    return (du * du) / 2.1 ** 2 + (dv * dv) / 2.0 ** 2 <= 1 && dv > 0.2 - Math.abs(du) * 0.15;
  }, (x, y, u) => (hash3(x, y, 3) % 4 === 0 ? t.light : (u - e[0]) * k < -0.8 ? t.mid : t.dark));
  p.dot(e[0] - k * 1.0, e[1] + 1.0, t.wet);
  p.polyline([[e[0] - k * 2.8, e[1] + 1.9], [e[0] - k * 3.9, e[1] + 2.7], [e[0] - k * 4.3, e[1] + 3.7]], B[2]!);
  p.polyline([[e[0] + k * 1.5, e[1] - 1.7], [e[0] + k * 2.5, e[1] - 2.7]], B[2]!);
  if (f.detail >= 2) {
    p.dot(e[0] - k * 2.6, e[1] + 2.1, B[7]!);
    p.dot(e[0] + k * 1.8, e[1] - 1.3, B[6]!);
  }
  stain(p, [[e[0] - k * 0.6, e[1] + 2.4], [e[0] - k * 1.0, e[1] + 4.0], [e[0] - k * 0.7, e[1] + 5.6], [e[0] - k * 1.1, e[1] + 7.8]], 0.5, KIND, 9);
  drip(p, e[0] - k * 1.1, e[1] + 7.8, 2.2, f.frame, KIND, 4, 0.6, true, 0);
}

/** A cracked socket: the ghost light gutters, a fracture runs from the brow, a tear of ichor. */
function injuredSocket(p: Painter, f: FrameCtx, e: Pt): void {
  const k = e[0] < 0 ? 1 : -1;
  p.polyline([[e[0] - k * 0.6, e[1] - 4.2], [e[0] - k * 0.2, e[1] - 2.8], [e[0] - k * 0.9, e[1] - 1.6]], INK);
  if (f.detail >= 1) p.polyline([[e[0] + k * 1.6, e[1] + 1.6], [e[0] + k * 2.2, e[1] + 3.1]], B[2]!);
  stain(p, [[e[0] + k * 0.3, e[1] + 1.8], [e[0] + k * 0.5, e[1] + 4.0]], 0.4, KIND, 23);
}

export interface SkullOpts {
  /** jaw drop (design units in skull coordinates) */
  jaw: number;
  /** ghost light 0 (out) .. 2 */
  eye: number;
  body: FpBodyState;
  /** lower jaw: drawn, torn (hanging from one hinge) or gone */
  jawState?: 'ok' | 'torn';
}

/** The skull with the body's wounds: eye sockets (gouged / cracked), torn jaw, caved cranium. */
export function skull(p: Painter, f: FrameCtx, o: SkullOpts): void {
  const torn = o.jawState === 'torn';
  const caved = isMangled(o.body, 'head');
  const jawPts: Pt[] = [[-5.2, -72.6], [-4.8, -69.6], [-3.8, -67.5], [-1.8, -66.1], [0, -65.8], [1.8, -66.1], [3.8, -67.5], [4.8, -69.6], [5.2, -72.6], [4.2, -72.6], [3.2, -69.0], [-3.2, -69.0], [-4.2, -72.6]];
  const mandible = () => {
    p.poly(jawPts, (x, y) => {
      const [u, v] = p.U(x + 0.5, y + 0.5);
      let s = 0.25 - u * 0.11;
      if (v > -67.0) s -= 0.6;
      if (Math.abs(u) > 4.0) s -= 0.5;
      if (v < -68.2 && Math.abs(u) < 3.0) s += 0.15;
      return tone(BONE, s, x, y);
    });
    teethRow(p, f, -2.8, 2.8, -69.1, -67.7, 3, false);
  };
  if (!torn) {
    p.with({ dy: o.jaw + 0.6 }, mandible);
  } else {
    // hanging from the left hinge by a strip of sinew, swinging
    const sw = 0.05 * Math.sin((f.frame / Math.max(1, f.frames)) * Math.PI * 4);
    p.with({ pivot: [4.6, -72.0], angle: 1.25 + sw, dy: 3.4 }, mandible);
    sinewLine(p, [[4.4, -72.4], [5.0, -70.2], [4.8, -68.4]]);
  }
  const face: Pt[] = [[-6.2, -78.0], [-6.8, -75.8], [-7.1, -73.6], [-6.4, -72.0], [-4.6, -71.0], [-3.4, -70.4], [-3.1, -69.8], [3.1, -69.8], [3.4, -70.4], [4.6, -71.0], [6.4, -72.0], [7.1, -73.6], [6.8, -75.8], [6.2, -78.0], [5.0, -81.6], [2.4, -83.4], [0, -83.8], [-2.4, -83.4], [-5.0, -81.6]];
  p.poly(face, (x, y) => {
    const [u, v] = p.U(x + 0.5, y + 0.5);
    let s = 0.18 - u * 0.1;
    if (v < -78.2) s += 0.35 - (u + 2) * 0.05; // the dome
    if (v < -75.9 && v > -77.3) s += 0.45;
    if (Math.abs(u) > 5.5 && v < -74.4 && v > -78.5) s -= 0.55;
    if (v > -74.0 && v < -72.6 && Math.abs(u) > 3.9) s += u < 0 ? 0.5 : 0.2;
    if (v > -72.6 && Math.abs(u) > 2.6) s -= 0.95;
    if (v > -71.2 && Math.abs(u) < 3.2) s -= 0.15;
    if (Math.abs(u) < 0.9 && v > -75.8 && v < -73.4) s += 0.25;
    const n = fbm2(u * 0.5, v * 0.5, 12);
    if (n > 0.64) s -= 0.5;
    return tone(BONE, s, x, y);
  });
  for (const k of [-1, 1] as const) {
    p.poly([[k * 6.3, -72.1], [k * 3.5, -71.0], [k * 4.3, -69.6], [k * 5.3, -70.4]], k < 0 ? B[2]! : B[1]!);
  }
  if (torn) {
    // the open throat under the upper teeth: torn sinew and clotted ichor where the jaw hung
    p.poly([[-3.4, -69.9], [3.4, -69.9], [2.4, -67.4], [-2.4, -67.4]], INK);
    stain(p, [[-1.6, -69.2], [-1.8, -67.0], [-1.2, -64.8]], 0.5, KIND, 31);
    drip(p, -1.2, -64.8, 2.0, f.frame, KIND, 12, 0.6, true, 0);
  }
  teethRow(p, f, -3.0, 3.0, -70.6, -68.9, 7, true);
  p.poly([[0, -73.6], [-1.2, -71.5], [-0.8, -70.7], [0, -71.0], [0.8, -70.7], [1.2, -71.5]], INK);
  if (f.detail >= 2) p.line(0, -73.0, 0, -71.4, B[2]!);
  for (const id of ['eyeR', 'eyeL'] as const) {
    const e = EYE_POS[id];
    p.region(e[0] - 2.4, e[1] - 2.2, e[0] + 2.4, e[1] + 2.2, (u, v) => socketInside(e, u, v), () => INK);
    if (f.detail >= 1) {
      p.region(e[0] - 2.6, e[1] - 2.2, e[0] + 2.6, e[1] + 2.6, (u, v) => socketInside(e, u, v, 0.42) && !socketInside(e, u, v) && v > e[1] + 0.7, (x) => (x % 4 === 0 ? B[4]! : B[6]!));
    }
  }
  if (f.detail >= 1) p.polyline([[-1.3, -77.7], [-0.8, -76.9], [-1.4, -76.2], [-1.1, -75.6]], B[2]!);
  if (f.detail >= 2) {
    p.polyline([[4.6, -72.7], [5.4, -71.9], [5.0, -71.2]], B[2]!);
    p.polyline([[-6.0, -75.2], [-5.3, -74.4]], B[3]!);
  }
  for (const id of ['eyeR', 'eyeL'] as const) {
    const st = eyeOf(o.body, id);
    const e = EYE_POS[id];
    if (st === 'lost') gougedSocket(p, f, e);
    else {
      eyeLight(p, f, e, st === 'injured' ? Math.min(1, o.eye) * (f.frame % 3 === 0 ? 0 : 1) : o.eye);
      if (st === 'injured') injuredSocket(p, f, e);
    }
  }
  if (caved) {
    cavedCranium(p, f);
    // the blow split the face: a fissure from the brow through the left socket to the teeth, ichor in it
    const crack: Pt[] = [[1.2, -79.6], [0.6, -77.6], [1.6, -76.2], [1.0, -74.4], [2.2, -72.8], [1.6, -71.2], [2.4, -69.6]];
    p.polyline(crack.map(([x, y]) => [x + 0.35, y] as const), PAL.blood[1]!);
    p.polyline(crack, INK);
    p.polyline(crack.map(([x, y]) => [x - 0.4, y] as const), B[6]!);
    stain(p, [[1.8, -72.6], [2.0, -70.0], [1.7, -67.4]], 0.5, KIND, 47);
    drip(p, 1.7, -67.0, 2.2, f.frame + 2, KIND, 49, 0.6, true, -20);
  }
}

/** A blow stove in the top of the skull: a dark hole with bone shards round the rim and ichor running. */
function cavedCranium(p: Painter, f: FrameCtx): void {
  const c: Pt = [-2.2, -80.6];
  p.region(c[0] - 3.4, c[1] - 2.6, c[0] + 3.4, c[1] + 2.6, (u, v) => {
    const a = Math.atan2(v - c[1], u - c[0]);
    const rr = 1 + 0.25 * Math.sin(a * 5) + 0.12 * Math.sin(a * 9);
    return ((u - c[0]) / 2.8) ** 2 + ((v - c[1]) / 2.0) ** 2 <= rr * rr;
  }, (x, y, u, v) => {
    const d = ((u - c[0]) / 2.8) ** 2 + ((v - c[1]) / 2.0) ** 2;
    if (d > 0.7) return hash3(x, y, 4) % 3 ? B[2]! : B[1]!;
    return v > c[1] + 0.6 ? BL[1]! : INK;
  });
  for (const [a, l] of [[0.3, 3.6], [2.4, 3.2], [4.2, 3.9], [5.5, 2.6]] as const) {
    p.line(c[0] + Math.cos(a) * 2.6, c[1] + Math.sin(a) * 1.9, c[0] + Math.cos(a) * (2.6 + l), c[1] + Math.sin(a) * (1.9 + l * 0.7), INK);
  }
  p.dot(c[0] + 2.2, c[1] - 1.2, B[7]!);
  stain(p, [[c[0] + 0.8, c[1] + 1.8], [c[0] + 1.2, c[1] + 4.6], [c[0] + 0.7, c[1] + 7.0]], 0.45, KIND, 41);
  if (f.detail >= 1) drip(p, c[0] + 0.7, c[1] + 7.0, 1.6, f.frame + 5, KIND, 33, 0.6, true, 0);
}

/** Cervical vertebrae from the neck base to the skull (world points). */
export function neckBones(p: Painter, r: Rig, base: V3, top: V3): void {
  const H = r.dims.head;
  for (let i = 0; i < 3; i++) {
    const c = lerp3(base, top, (i + 0.5) / 3);
    const [x, y] = pr(r, c);
    const k = kOf(r, c);
    p.sphere(x, y, (H / 12) * 1.35 * k, (H / 12) * 0.62 * k, i % 2 ? BONE : BONE_D);
  }
}

/** Decapitated: the top vertebra splintered, ichor welling and running down the sternum. */
export function boneNeckStump(p: Painter, f: FrameCtx, at: Pt, k: number): void {
  neckNub(p, at[0], at[1], 1.5 * k, f.frame, KIND);
  stain(p, [[at[0] - 0.6 * k, at[1] + 1.0 * k], [at[0] - 1.0 * k, at[1] + 3.0 * k], [at[0] - 0.7 * k, at[1] + 5.6 * k]], 0.5 * k, KIND, 3);
  drip(p, at[0] - 0.7 * k, at[1] + 5.6 * k, 2.6, f.frame, KIND, 6, 0.6, true, 0);
}

export { lerp3 };

/** Radius + ulna between two design points (the dead heap, gibs). */
export function forearmOnly(p: Painter, a: Pt, b: Pt, sh = 0): void {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  const nx = (-dy / len) * 0.85;
  const ny = (dx / len) * 0.85;
  p.capsule(a[0] + nx, a[1] + ny, b[0] + nx * 0.7, b[1] + ny * 0.7, 0.85, 0.65, shifted(BONE, sh));
  p.capsule(a[0] - nx, a[1] - ny, b[0] - nx * 0.7, b[1] - ny * 0.7, 0.75, 0.6, shifted(BONE, sh - 1));
}
