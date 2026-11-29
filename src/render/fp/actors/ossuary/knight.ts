// grave_knight (elite), first-person front view on the 3D rig: buried in his harness and risen, 8 heads and two
// heads across the shoulders in blackened, pitted plate with grave dirt in every seam, a barrel great helm crowned
// with rusted iron spikes (his silhouette) and ghost-teal light through the eye slit, a tattered surcoat with a
// faded crowned skull, a heater shield on the left arm, a long notched sword in the right. A dark figure (STYLE
// RULES v2 §12): low-contrast darks read through the cold rim, the plate's lit edges and the eye light.
// Clips: idle (sword point down, a slow heavy breath), attack = grave cleave (two-handed wind-up over the right
// shoulder held 300 ms → smear → impact → long recovery), cast = crushing blow (an overhead smash straight down at
// the camera), block = shield wall, dodge (a heavy side step), hit, dying → a heap of armour.
// Undead: the corpse inside is dried flesh and bone; wounds ooze clotted ichor.

import { fbm2, hash3 } from '../../../pixel/prng';
import { PAL } from '../../../pixel/palette';
import { tone, type Material } from '../../../pixel/materials';
import { lerp, type Painter, type Pt } from './paint';
import { drip, hpWounds, pool, pulpedHead, spatter, splinteredBone, stain, woundRing } from './gore';
import { BONE, boneClaw, ribcage, skull, sinewLine } from './bones';
import { CLIP_FRAMES, DYING_LAND, dodgeClip, drawOrdered, landBounce, paintBurn, poseFor, rigFor, type DrawItem, guardClip } from './figure';
import { add, depth, humanDims, kOf, lerp3, mulv, norm, onFrame, onHead, onTorso, pr, restPose, rot, torsoDir, torsoPt, type Clip, type HPose, type Limb, type Rig, type V3 } from './rig';
import { eyeOf, hpCuts, isMangled, isSevered, partOf, type FpActorPose } from './state';
import type { FpEnemyDef, FpGibPart, FrameCtx } from './types';
import { blade, hilt, smear } from './weapons';

const ST = PAL.steel;
const R = PAL.rust;
const S = PAL.stone;
const T = PAL.teal;
const BL = PAL.blood;
const INK = S[0]!;
const KIND = 'undead' as const;

const D = humanDims(92, 8, { shoulderW: (92 / 8) * 1.22, hipW: (92 / 8) * 0.5 });
const H = D.head;

/** Blackened plate: steel 1–5, the lit edge streak steel[6]. */
const PLATE: Material = { ramp: 'steel', base: 2, shadow: 1, light: 2, specular: true };

/** Plate shade with pitting and rust bloom, in design coordinates (sticks to the part). */
function plate(s: number, x: number, y: number, u: number, v: number, seed = 0): number {
  const rust = fbm2(u * 0.5 + seed, v * 0.5, 83);
  if (rust > 0.75) return s > 0.3 ? R[3]! : R[2]!;
  if (rust < 0.26 && s < 0.4) return S[2]!; // grave dirt in the pits
  return tone(PLATE, s, x, y);
}

function plateShade(p: Painter, seed = 0): (s: number, t: number, x: number, y: number) => number {
  return (s, _t, x, y) => {
    const [u, v] = p.U(x + 0.5, y + 0.5);
    return plate(s, x, y, u, v, seed);
  };
}

/** Surcoat: a dark, rotten wool (stone / violet), no brighter than blood[3] for the faded device. */
function surcoat(s: number): number {
  return s > 0.5 ? S[4]! : s > 0 ? S[3]! : s > -0.5 ? PAL.violet[1]! : S[1]!;
}

// ---- poses ------------------------------------------------------------------------------------------------------------------

/** aux[0] = eye light level */
function idle(frame: number, n: number): HPose {
  const ph = (frame / n) * Math.PI * 2;
  const breath = Math.sin(ph);
  const p = restPose(D, [2]);
  return {
    ...p,
    // contrapposto: the weight on the left leg, the hip dropped on the right, the shoulders counter-tilted
    pelvis: [1.4, 1.2 + (breath > 0.4 ? 0.6 : 0), 0],
    hipRoll: 0.05,
    lean: Math.sin(ph) * 0.008 - 0.035,
    head: [0.04, 0.08, -0.04],
    breath: breath > 0 ? 0.8 : 0.2,
    // sword point down before him, the right hand on the grip; the shield on the left arm, its face to us
    handR: [H * 0.55, H * 1.85, H * 1.15],
    poleR: [-0.9, 0.3, -0.4],
    toolR: [0.05, 1, 0.12],
    gripR: 1,
    handL: [H * 0.05, H * 1.75, H * 0.9],
    poleL: [0.9, 0.3, -0.3],
    toolL: [0.3, 0.05, 1],
    gripL: 1,
    footR: [-D.stance * 1.25, -D.ankleH, H * 0.1],
    footL: [D.stance * 1.2, -D.ankleH, 0],
    aux: [frame % 16 === 9 ? 1 : 2],
  };
}

const CLEAVE: Clip = {
  frames: CLIP_FRAMES.attack,
  loop: false,
  impact: 6,
  keys: [
    [0, {}],
    [2, { pelvis: [-1.5, 3, -2], twist: 0.38, lean: -0.08, head: [0, 0.05, -0.12], handR: [-H * 0.1, -H * 1.0, -H * 0.4], poleR: [-1, 0.2, 0], toolR: [0.45, -0.6, -0.6], handL: [H * 0.3, H * 1.4, H * 1.2] }, 'out'],
    [4, { pelvis: [-1.5, 3.4, -2.4], twist: 0.42, lean: -0.09, head: [0, 0.05, -0.12], handR: [-H * 0.15, -H * 1.1, -H * 0.5], poleR: [-1, 0.2, 0], toolR: [0.45, -0.55, -0.65], handL: [H * 0.3, H * 1.4, H * 1.2] }, 'lin'],
    [5, { pelvis: [1, 2.5, 3], twist: -0.05, pitch: 0.1, handR: [H * 0.8, H * 0.4, H * 1.7], poleR: [-1, -0.2, 0], toolR: [0.55, -0.1, 0.85], handL: [H * 0.2, H * 1.6, H * 1.0] }, 'in'],
    [6, { pelvis: [2.5, 4, 6], twist: -0.36, lean: 0.06, pitch: 0.18, head: [0.04, 0.15, 0.1], handR: [H * 1.4, H * 1.8, H * 1.6], poleR: [-1, -0.3, 0.2], toolR: [0.75, 0.6, 0.3], handL: [H * 0.2, H * 1.7, H * 0.8] }, 'out'],
    [7, { pelvis: [2.5, 4.2, 6], twist: -0.38, lean: 0.06, pitch: 0.19, head: [0.04, 0.15, 0.1], handR: [H * 1.45, H * 1.9, H * 1.55], poleR: [-1, -0.3, 0.2], toolR: [0.75, 0.62, 0.28], handL: [H * 0.2, H * 1.7, H * 0.8] }, 'lin'],
    [8, { pelvis: [2, 3.6, 5], twist: -0.44, lean: 0.07, pitch: 0.14, handR: [H * 1.6, H * 2.2, H * 1.1], poleR: [-1, -0.3, 0.2], toolR: [0.7, 0.7, 0.1] }, 'out'],
    [11, { pelvis: [-0.5, 1.6, -0.5], twist: 0.05 }, 'io'],
    [13, {}, 'io'],
  ],
};

/** cast = crushing blow: the sword lifted straight overhead, then brought down at the camera. */
const CRUSH: Clip = {
  frames: CLIP_FRAMES.cast,
  loop: false,
  impact: 7,
  keys: [
    [0, {}],
    [3, { pelvis: [0, 1, -3], pitch: -0.14, head: [0, -0.1, 0], handR: [H * 0.6, -H * 1.6, -H * 0.2], poleR: [-1, 0.5, 0], toolR: [0.05, -0.4, -0.9], handL: [H * 0.2, H * 1.5, H * 1.1] }, 'out'],
    [6, { pelvis: [0, 1.2, -3.4], pitch: -0.16, head: [0, -0.12, 0], handR: [H * 0.6, -H * 1.7, -H * 0.3], poleR: [-1, 0.5, 0], toolR: [0.05, -0.35, -0.94], handL: [H * 0.2, H * 1.5, H * 1.1] }, 'lin'],
    [7, { pelvis: [0, 6, 7], pitch: 0.32, head: [0, 0.2, 0], handR: [H * 0.85, H * 1.2, H * 2.4], poleR: [-1, 0, 0], toolR: [0.02, 0.45, 0.9], handL: [H * 0.2, H * 1.6, H * 1.0] }, 'in'],
    [9, { pelvis: [0, 6.2, 7], pitch: 0.33, head: [0, 0.2, 0], handR: [H * 0.85, H * 1.25, H * 2.35], poleR: [-1, 0, 0], toolR: [0.02, 0.5, 0.86], handL: [H * 0.2, H * 1.6, H * 1.0] }, 'lin'],
    [12, { pelvis: [0, 2, 1] }, 'io'],
    [13, {}, 'io'],
  ],
};

const WALL: Clip = guardClip({ pelvis: [0, 4, -1], pitch: 0.1, head: [0, 0.25, 0], handL: [-H * 0.85, H * 0.7, H * 1.5], poleL: [1, 0.4, -0.2], toolL: [-0.05, 0.05, 1], handR: [H * 0.2, H * 1.0, H * 0.6], toolR: [-0.3, -1, 0.3] });

const CLIPS: Partial<Record<FpActorPose, Clip>> = { attack: CLEAVE, cast: CRUSH, block: WALL, dodge: dodgeClip(D, -1) };

// ---- armour pieces ------------------------------------------------------------------------------------------------------------

/** A plate tube between two world points with a lit edge streak and a dark seam at its end. */
function plateTube(p: Painter, r: Rig, a: V3, b: V3, ra: number, rb: number, seed = 0): void {
  const [ax, ay] = pr(r, a);
  const [bx, by] = pr(r, b);
  const ka = kOf(r, a);
  const kb = kOf(r, b);
  p.capsule(ax, ay, bx, by, ra * ka, rb * kb, plateShade(p, seed));
  if (p.detail >= 1) {
    // the lit edge (upper-left), 1 px
    const L = Math.hypot(bx - ax, by - ay) || 1;
    const nx = -(by - ay) / L;
    const ny = (bx - ax) / L;
    const sgn = nx * -0.7 + ny * -0.7 > 0 ? 1 : -1;
    p.line(ax + nx * sgn * ra * ka * 0.62, ay + ny * sgn * ra * ka * 0.62, bx + nx * sgn * rb * kb * 0.62, by + ny * sgn * rb * kb * 0.62, ST[7]!);
    // the plate's edge lames: thin dark seams across the tube
    if (p.detail >= 2) for (const t of [0.33, 0.66]) {
      const cx = ax + (bx - ax) * t;
      const cy = ay + (by - ay) * t;
      const r0 = (ra + (rb - ra) * t) * (ka + (kb - ka) * t);
      p.line(cx - nx * r0 * 0.85, cy - ny * r0 * 0.85, cx + nx * r0 * 0.85, cy + ny * r0 * 0.85, ST[1]!);
    }
  }
}

/** An articulated cop (poleyn / couter): lames above and below, a fluted cap with a ridge, a fan on the outside. */
function cop(p: Painter, r: Rig, at: V3, rad: number, side: -1 | 1): void {
  const [x, y] = pr(r, at);
  const k = kOf(r, at);
  const R0 = rad * k;
  // the fan (wing) on the outside of the joint
  p.poly([[x + side * R0 * 0.4, y - R0 * 0.9], [x + side * R0 * 1.9, y - R0 * 0.3], [x + side * R0 * 1.7, y + R0 * 0.7], [x + side * R0 * 0.5, y + R0 * 0.6]], (px, py) => plate(side < 0 ? 0.35 : -0.45, px, py, px, py, 3));
  // lames above and below, each with a lit lip
  for (const [dy, w] of [[-R0 * 1.05, 0.85], [R0 * 1.05, 0.8]] as const) {
    p.ellipse(x, y + dy, R0 * w, R0 * 0.38, (px, py, nx, ny) => (ny < -0.45 ? ST[nx < 0 ? 6 : 4]! : plate(-nx * 0.8 - 0.1, px, py, px, py, 4)));
  }
  // the cap: a ridge down the middle, lit on the left
  p.ellipse(x, y, R0, R0 * 0.85, (px, py, nx, ny) => {
    if (Math.abs(nx) < 0.12) return ny < 0 ? ST[7]! : ST[5]!;
    return plate(-nx * 0.9 - ny * 0.5 + 0.1, px, py, px, py, 5);
  });
  if (p.detail >= 1) p.dot(x - R0 * 0.45, y - R0 * 0.4, ST[8]!);
  if (p.detail >= 2) for (const a of [0.6, 2.5]) p.dot(x + Math.cos(a) * R0 * 0.75, y + Math.sin(a) * R0 * 0.62, ST[6]!);
}

/** A plate leg: cuisse, poleyn, greave, a pointed sabaton toward the camera. */
function plateLeg(p: Painter, f: FrameCtx, r: Rig, l: Limb, side: -1 | 1, cond: 'ok' | 'mangled' | 'severed'): void {
  const K = H / 11.5;
  if (cond === 'severed') {
    const end = lerp3(l.a, l.b, 0.5);
    plateTube(p, r, l.a, end, 3.0 * K, 2.7 * K, 1);
    const [ex, ey] = pr(r, end);
    const [dx, dy] = pr(r, add(end, norm([l.b[0] - l.a[0], l.b[1] - l.a[1], l.b[2] - l.a[2]])));
    // inside the cut: dried meat, the femur, black ichor
    woundRing(p, ex, ey, 2.6 * K, 1.4 * K, KIND, 3 + side);
    splinteredBone(p, ex, ey - 0.5, (dx - ex) * 2.5, (dy - ey) * 2.5, 1.2 * K, KIND, 4 + side);
    drip(p, ex, ey + 1.4 * K, 2.6, f.frame, KIND, 8 + side, 0.6, true, 0);
    return;
  }
  plateTube(p, r, l.a, l.b, 3.6 * K, 2.9 * K, 1);
  plateTube(p, r, add(l.b, [0, 1.5, 0]), l.c, 2.9 * K, 2.2 * K, 2);
  cop(p, r, add(l.b, [0, 0.3, 0.6]), 3.0 * K, side);
  // sabaton: lames over the foot, pointed toward us
  const toe: V3 = add(l.c, [side * 0.8, D.ankleH * 0.85, H * 0.95]);
  const heel: V3 = add(l.c, [0, D.ankleH * 0.6, -H * 0.1]);
  const [hx, hy] = pr(r, heel);
  const [tx, ty] = pr(r, toe);
  p.capsule(hx, hy, tx, ty, 2.3 * K * kOf(r, heel), 1.0 * K * kOf(r, toe), plateShade(p, 4));
  if (p.detail >= 1) for (const t of [0.3, 0.55]) p.line(lerp(hx, tx, t) - 2 * K, lerp(hy, ty, t), lerp(hx, tx, t) + 2 * K, lerp(hy, ty, t) + 0.3, ST[1]!);
  if (cond === 'mangled') {
    const c = lerp3(l.b, l.c, 0.45);
    const [cx, cy] = pr(r, c);
    p.poly([[cx - 2.4 * K, cy - 1.6 * K], [cx + 2.2 * K, cy - 0.6 * K], [cx + 1.4 * K, cy + 1.8 * K], [cx - 1.8 * K, cy + 1.0 * K]], (x, y) => (hash3(x, y, 2) % 3 ? BL[1]! : PAL.flesh[1]!));
    p.dot(cx, cy, PAL.bone[6]!);
    stain(p, [[cx, cy + 1.4 * K], [cx - 0.3, cy + 5 * K], [cx + 0.2, cy + 9 * K]], 0.6 * K, KIND, 4 + side);
  }
}

/** A plate arm: pauldron, rerebrace, couter, vambrace; the gauntlet is drawn by `hand`. */
function plateArm(p: Painter, f: FrameCtx, r: Rig, l: Limb, side: -1 | 1, cond: 'ok' | 'mangled', hand: (w: Pt, dir: Pt, k: number) => void): void {
  const K = H / 11.5;
  plateTube(p, r, l.a, l.b, 3.0 * K, 2.6 * K, 5);
  let wrist = l.c;
  if (cond === 'mangled') wrist = add(lerp3(l.b, l.c, 0.5), [side * H * 0.25, H * 0.85, H * 0.1]);
  plateTube(p, r, l.b, wrist, 2.6 * K, 2.2 * K, 6);
  cop(p, r, l.b, 2.5 * K, side);
  const [wx, wy] = pr(r, wrist);
  if (cond === 'mangled') {
    // the vambrace split, the forearm bones snapped inside, ichor
    const [mx, my] = pr(r, lerp3(l.b, wrist, 0.5));
    p.line(mx - 2 * K, my - 1, mx + 2 * K, my + 1, INK);
    splinteredBone(p, mx, my, -side * 1.6, -2.2, 0.7 * K, KIND, 5 + side);
    drip(p, wx, wy + 2.5 * K, 2.4, f.frame + 1, KIND, 2 + side, 0.6, true, 0);
    hand([wx, wy], [side * 0.2, 1], kOf(r, wrist));
    return;
  }
  const [dx, dy] = pr(r, add(wrist, l.dir));
  hand([wx, wy], [dx - wx, dy - wy], kOf(r, wrist));
}

/** A gauntlet: a plated cuff, knuckle plates closed round a grip running along gripDir. */
function gauntlet(p: Painter, w: Pt, gripDir: Pt, k: number): void {
  const K = (H / 11.5) * k;
  const L = Math.hypot(gripDir[0], gripDir[1]) || 1;
  const dir: Pt = [gripDir[0] / L, gripDir[1] / L];
  const nrm: Pt = [-dir[1], dir[0]];
  p.ellipse(w[0], w[1], 2.1 * K, 2.3 * K, (x, y, nx, ny) => tone(PLATE, -nx * 0.7 - ny * 0.6, x, y));
  for (let i = 0; i < 3; i++) {
    const d = (-1 + i) * 1.1 * K;
    const a: Pt = [w[0] + dir[0] * (d + 2 * K) - nrm[0] * 1.4 * K, w[1] + dir[1] * (d + 2 * K) - nrm[1] * 1.4 * K];
    const b: Pt = [w[0] + dir[0] * (d + 2 * K) + nrm[0] * 1.3 * K, w[1] + dir[1] * (d + 2 * K) + nrm[1] * 1.3 * K];
    p.capsule(a[0], a[1], b[0], b[1], 0.65 * K, 0.6 * K, PLATE);
  }
}

/** Pauldron: layered lames over a shoulder (world point), wide — the elite's two-head shoulders. */
function pauldron(p: Painter, r: Rig, at: V3, side: -1 | 1): void {
  const [x, y] = pr(r, at);
  const k = kOf(r, at) * (H / 11.5) * 1.2;
  for (let i = 2; i >= 0; i--) {
    const cy = y + (i * 1.9 - 1.6) * k;
    const rx = (5.4 - i * 0.5) * k;
    const ry = (3.6 - i * 0.4) * k;
    p.region(x - rx * 1.2, cy - ry, x + rx * 1.2, cy + ry, (u, v) => ((u - x - side * 0.8 * k) / rx) ** 2 + ((v - cy) / ry) ** 2 <= 1 && v < cy + ry * 0.45, (px, py, u, v) => {
      const nx = (u - x) / rx;
      const ny = (v - cy) / ry;
      const lip = cy + ry * 0.45 - v;
      if (lip < 0.6 * k) return nx < -0.3 ? ST[7]! : nx < 0.3 ? ST[5]! : ST[3]!;
      if (lip < 1.0 * k) return ST[0]!;
      return plate(-nx * 0.8 - ny * 0.6 + (i === 0 ? 0.2 : 0), px, py, u, v, 7 + i);
    });
  }
  if (p.detail >= 1) {
    // a ridge of rusted iron spikes on the top lame
    for (const o of [-1.5, 0, 1.5]) p.poly([[x + o * k - 0.6 * k, y - 4.2 * k], [x + o * k + 0.6 * k, y - 4.2 * k], [x + o * k + side * 0.3 * k, y - 7 * k]], (px) => (px % 2 ? R[3]! : R[2]!));
  }
}

/** The breastplate, fauld and the tattered surcoat with its faded device (torso card, rest coordinates). */
function cuirass(p: Painter, f: FrameCtx, breath: number, caved: boolean): void {
  const top = -(D.shoulderY + H * 0.15);
  const waist = -(D.hipY + H * 0.75);
  const bot = -(D.hipY - H * 0.6);
  const w = (v: number) => (v < waist ? lerp(D.shoulderW * 0.98, D.shoulderW * 0.74, (v - top) / (waist - top)) : lerp(D.shoulderW * 0.74, D.hipW * 2.4, (v - waist) / (bot - waist)));
  // gorget
  p.ellipse(0, top - H * 0.1, H * 0.5, H * 0.28, (x, y, nx, ny) => tone(PLATE, -nx * 0.8 - ny * 0.4, x, y));
  // the breastplate: a globose chest with a ridge down the middle (lit edge left, dark seam right), a plackart
  // riveted over the belly with a cusped upper edge, the arm openings turned back in a roll
  const plk = (u: number) => waist - H * 0.95 + Math.abs(u) * 0.35 - Math.cos(u * 0.5) * H * 0.08;
  p.region(-D.shoulderW, top, D.shoulderW, waist + 1, (u, v) => v > top && v < waist + 0.5 && Math.abs(u) < w(v), (x, y, u, v) => {
    const nx = u / w(v);
    const ny = (v - (top + (waist - top) * 0.45)) / ((waist - top) * 0.6);
    // a globe: lit upper left, falling off toward the right and the bottom
    let s = -nx * 0.85 - ny * 0.35 + 0.15 - nx * nx * 0.2 + breath * 0.05;
    if (u > -0.6 && u < 0) s += 0.6; // the medial ridge's lit edge
    else if (u >= 0 && u < 0.6) s -= 0.6; // its shadowed side
    if (Math.abs(nx) > 0.86) s += nx < 0 ? 0.35 : -0.5; // the turned-back roll at the armholes
    if (v > plk(u)) {
      // the plackart: a second plate, a dark gap above its edge
      if (v < plk(u) + 0.7) return ST[0]!;
      if (v < plk(u) + 1.3) return nx < 0.2 ? ST[6]! : ST[4]!;
      s -= 0.15;
    }
    return plate(s, x, y, u, v, 11);
  });
  if (f.detail >= 1) {
    // rivets along the plackart's edge, and long scratches from blades across the chest
    for (let i = -2; i <= 2; i++) {
      const u = i * D.shoulderW * 0.28;
      p.dot(u, plk(u) + 2.2, ST[6]!);
      if (f.detail >= 2) p.dot(u + 0.45, plk(u) + 2.6, ST[1]!);
    }
    p.line(-D.shoulderW * 0.6, top + H * 0.5, -D.shoulderW * 0.1, top + H * 0.9, ST[5]!);
    p.line(D.shoulderW * 0.15, top + H * 0.35, D.shoulderW * 0.55, top + H * 0.7, ST[4]!);
    if (f.detail >= 2) {
      // grave roots and dirt still clinging in the seams
      p.chain([[-D.shoulderW * 0.75, top + H * 0.2], [-D.shoulderW * 0.82, top + H * 0.9], [-D.shoulderW * 0.7, top + H * 1.5]], 0.45, 0.3, (sh) => (sh > 0 ? PAL.rust[2]! : PAL.rust[1]!));
      p.chain([[D.shoulderW * 0.62, plk(D.shoulderW * 0.62) + 1], [D.shoulderW * 0.7, plk(D.shoulderW * 0.62) + 6]], 0.4, 0.25, () => PAL.rust[1]!);
    }
  }
  // fauld: lames over the belly and hips
  for (let i = 0; i < 4; i++) {
    const y0 = waist + i * H * 0.32;
    p.region(-w(y0 + 1) - 1, y0, w(y0 + 1) + 1, y0 + H * 0.34, (u, v) => v > y0 && v < y0 + H * 0.3 && Math.abs(u) < w(v) + 0.4, (x, y, u, v) => {
      const lip = y0 + H * 0.3 - v;
      if (lip < 0.6) return u < 0 ? ST[5]! : ST[3]!;
      return plate(-u / w(v) * 0.8 - 0.1, x, y, u, v, 13 + i);
    });
  }
  // the surcoat: a front panel hanging from the belt to mid-thigh, ragged, a faded crowned skull on the chest
  p.region(-H * 0.85, waist - H * 0.2, H * 0.85, bot + H * 2.2, (u, v) => {
    const hem = bot + H * 1.9 + ((hash3(Math.floor((u + 20) * 0.8), 3, 5) % 4) - 1.5) * H * 0.15;
    return Math.abs(u) < H * 0.72 + (v - waist) * 0.04 && v > waist + H * 0.4 && v < hem;
  }, (_x, _y, u, v) => surcoat(Math.sin(u * 0.8 + 0.4) * 0.6 - u * 0.04 - (v > bot + H * 1.4 ? 0.3 : 0)));
  // a belt with a corroded buckle
  p.chain([[-w(waist) - 0.5, waist + H * 0.45], [0, waist + H * 0.5], [w(waist) + 0.5, waist + H * 0.42]], 0.9, 0.9, { ramp: 'rust', base: 2, shadow: 1, light: 1 });
  p.ellipse(0, waist + H * 0.5, 1.4, 1.2, (x, y, nx, ny) => tone({ ramp: 'rust', base: 4, shadow: 2, light: 1 }, -nx - ny, x, y));
  if (f.detail >= 1) {
    // the faded device: a crowned skull scratched into the breastplate, grave dirt in the lines
    const cy = top + H * 1.1;
    p.ellipse(0, cy, H * 0.28, H * 0.3, (x, y) => (hash3(x, y, 6) % 4 ? S[3]! : S[2]!));
    p.ellipse(-H * 0.11, cy - H * 0.02, H * 0.07, H * 0.06, INK);
    p.ellipse(H * 0.11, cy - H * 0.02, H * 0.07, H * 0.06, INK);
    for (const o of [-1, 0, 1]) p.poly([[o * H * 0.15 - H * 0.05, cy - H * 0.28], [o * H * 0.15 + H * 0.05, cy - H * 0.28], [o * H * 0.15, cy - H * 0.45]], S[3]!);
  }
  // rivets down the edges and dirt streaks
  if (f.detail >= 2) for (let i = 0; i < 5; i++) for (const k of [-1, 1]) p.dot(k * (w(top + i * H * 0.35) - 1), top + 1 + i * H * 0.35, ST[5]!);
  if (caved) {
    // the breastplate split and caved: the ribs of the corpse inside, dried meat, ichor welling
    p.with({ dy: 0 }, () => {
      p.region(-H * 0.9, top + H * 0.3, H * 0.6, waist - H * 0.1, (u, v) => {
        const c = top + H * 1.2 + u * 0.3;
        return Math.abs(v - c) < H * (0.55 - Math.abs(u) / H * 0.25) && u > -H * 0.85;
      }, (x, y, u, v) => {
        const band = Math.floor((v - top) / (H * 0.18));
        if (band % 2 === 0 && hash3(Math.floor(u), band, 3) % 4) return PAL.bone[3]!;
        return hash3(x, y, 4) % 3 ? BL[1]! : PAL.flesh[0]!;
      });
      // bent plate edges round the cave-in
      p.polyline([[-H * 0.9, top + H * 0.75], [-H * 0.3, top + H * 0.55], [H * 0.55, top + H * 0.9]], ST[5]!);
      p.polyline([[-H * 0.85, top + H * 1.75], [-H * 0.1, top + H * 1.6], [H * 0.6, top + H * 1.75]], ST[1]!);
      stain(p, [[-H * 0.2, top + H * 1.6], [-H * 0.25, waist], [-H * 0.15, waist + H * 0.9]], H * 0.1, KIND, 21);
      drip(p, -H * 0.15, waist + H * 0.9, 2.4, f.frame, KIND, 22, 0.6, true, 0);
    });
  }
}

/** The barrel great helm with a crown of iron spikes, the eye slit, breaths; teal ghost light inside. */
function greatHelm(p: Painter, f: FrameCtx, eye: number, cracked: boolean): void {
  const cy = -(D.height - H * 0.5);
  const hw = H * 0.48;
  const top = cy - H * 0.58;
  const bot = cy + H * 0.55;
  // the crown of spikes behind the dome
  const n = f.detail >= 1 ? 7 : 5;
  for (let i = 0; i < n; i++) {
    const x = lerp(-hw * 0.9, hw * 0.9, i / (n - 1));
    const tall = H * (0.35 + (i % 2) * 0.22 + (i === (n - 1) / 2 ? 0.2 : 0));
    p.poly([[x - H * 0.08, top + H * 0.08], [x + H * 0.08, top + H * 0.08], [x + (hash3(i, 1, 2) % 3 - 1) * 0.4, top - tall]], (px, py) => (hash3(px, py, i) % 3 ? R[2]! : R[3]!));
  }
  // the barrel
  p.region(-hw - 1, top - 1, hw + 1, bot + 1, (u, v) => Math.abs(u) < hw - Math.max(0, top + H * 0.15 - v) * 0.6 && v > top && v < bot, (x, y, u, v) => {
    const nx = u / hw;
    let s = -nx * 0.95 + 0.15;
    if (Math.abs(nx) > 0.8) s -= 0.45;
    if (v < top + H * 0.15) s += 0.35; // the flat top's rim
    if (Math.abs(u) < 0.5 && v > cy) s += 0.4; // the ridge down the face plate
    return plate(s, x, y, u, v, 17);
  });
  // crisp lit edges: the left side of the barrel and the flat top's rim
  if (f.detail >= 1) {
    p.line(-hw + 0.6, top + H * 0.2, -hw + 0.6, bot - H * 0.1, ST[7]!);
    p.line(-hw * 0.7, top + 0.4, hw * 0.5, top + 0.4, ST[7]!);
  }
  // the eye slit: ink with the ghost light behind it
  const sy = cy - H * 0.06;
  p.region(-hw * 0.82, sy - H * 0.06, hw * 0.82, sy + H * 0.06, (u, v) => Math.abs(v - sy) < H * 0.045 && Math.abs(u) < hw * 0.8 && Math.abs(u) > H * 0.035, () => INK);
  for (const id of ['eyeR', 'eyeL'] as const) {
    const k = id === 'eyeR' ? -1 : 1;
    const st = eyeOf(f.body, id);
    const ex = k * H * 0.2;
    if (st === 'lost') {
      stain(p, [[ex, sy + H * 0.05], [ex + k * 0.3, sy + H * 0.4], [ex, sy + H * 0.75]], H * 0.05, KIND, 3 + k);
      drip(p, ex, sy + H * 0.75, 2, f.frame, KIND, 7 + k, 0.6, true, 0);
      continue;
    }
    const lv = st === 'injured' ? (f.frame % 3 === 0 ? 0 : 1) : eye;
    if (lv <= 0) continue;
    p.glow(() => {
      const [cx, cyy] = p.ip(ex, sy);
      p.g.plot(cx, cyy, lv >= 2 ? T[7]! : T[5]!);
      if (f.detail >= 2) {
        p.g.plot(cx - 1, cyy, T[5]!);
        p.g.plot(cx + 1, cyy, T[4]!);
      }
    });
  }
  // breaths: a cross of small holes on the right cheek
  if (f.detail >= 1) for (const [dx, dy] of [[0, 0], [0, 1], [0, -1], [1, 0], [-1, 0]] as const) p.dot(H * 0.25 + dx * H * 0.06, cy + H * 0.25 + dy * H * 0.06, INK);
  // the brim of the helm sits on the gorget: a dark seam
  p.line(-hw + 1, bot - 0.5, hw - 1, bot - 0.5, ST[0]!);
  if (cracked) {
    // a split down the face plate: the skull behind it, one cold eye
    p.region(-H * 0.3, top + H * 0.1, H * 0.1, bot, (u, v) => Math.abs(u + H * 0.08 + (v - cy) * 0.25) < H * (0.08 + Math.max(0, (v - top) / H) * 0.05), (x, y, u, v) => {
      if (Math.abs(u + H * 0.08 + (v - cy) * 0.25) < H * 0.04) return INK;
      return hash3(x, y, 4) % 3 ? PAL.bone[3]! : PAL.bone[2]!;
    });
    p.polyline([[-H * 0.25, top + H * 0.1], [-H * 0.4, top - H * 0.05], [-H * 0.35, top - H * 0.2]], ST[5]!);
    stain(p, [[-H * 0.1, cy + H * 0.2], [-H * 0.12, bot], [-H * 0.05, bot + H * 0.6]], H * 0.07, KIND, 31);
  }
}

// ---- figure ---------------------------------------------------------------------------------------------------------------

function swordAt(p: Painter, f: FrameCtx, r: Rig, wrist: V3, tool: V3): { base: Pt; tip: Pt; grip: Pt } {
  const dir = norm(torsoDir(r, tool));
  const hand = add(wrist, mulv(r.armR.dir, H * 0.3));
  const base3 = add(hand, mulv(dir, H * 0.3));
  const tip3 = add(hand, mulv(dir, H * 3.3));
  const base = pr(r, base3);
  const tip = pr(r, tip3);
  const grip = pr(r, hand);
  const k = kOf(r, base3) * (H / 11.5);
  blade(p, base, tip, { hw: 1.7, point: 0.86, notches: f.detail >= 1 ? [0.3, 0.52, 0.71] : [], fuller: true, seed: 29, rust: 0.6, blood: 0.4 }, k);
  const L = Math.hypot(tip[0] - base[0], tip[1] - base[1]) || 1;
  hilt(p, base, [(tip[0] - base[0]) / L, (tip[1] - base[1]) / L], k, 4.2, 5.4, { ramp: 'steel', base: 3, shadow: 2, light: 2, specular: true });
  return { base, tip, grip };
}

/** Heater shield: a tall pointed shield on the forearm, blackened, a rusted boss and the crowned-skull device. */
function heater(p: Painter, f: FrameCtx, r: Rig, centre: V3, n: V3): void {
  let e1 = norm([n[2], 0, -n[0]]);
  if (!Number.isFinite(e1[0])) e1 = [1, 0, 0];
  const e2: V3 = norm([n[1] * e1[2] - n[2] * e1[1], n[2] * e1[0] - n[0] * e1[2], n[0] * e1[1] - n[1] * e1[0]]);
  const up: V3 = e2[1] > 0 ? [-e2[0], -e2[1], -e2[2]] : e2;
  const Wd = H * 1.05;
  const Ht = H * 1.6;
  const shape = (u: number, v: number) => {
    // flat top, sides curving to a point at the bottom
    if (v < -Ht * 0.45 || v > Ht * 0.6) return false;
    const t = (v + Ht * 0.45) / (Ht * 1.05);
    const half = t < 0.45 ? Wd : Wd * Math.cos(((t - 0.45) / 0.55) * Math.PI * 0.5);
    return Math.abs(u) < half;
  };
  onFrame(p, r, add(centre, mulv(n, -1.2)), e1, [-up[0], -up[1], -up[2]], [0, 0], () => p.region(-Wd - 1, -Ht, Wd + 1, Ht, (u, v) => shape(u * 0.97, v * 0.97), () => ST[0]!), 8);
  onFrame(p, r, centre, e1, [-up[0], -up[1], -up[2]], [0, 0], () => {
    p.region(-Wd - 1, -Ht, Wd + 1, Ht, (u, v) => shape(u + 0.8, v) && shape(u - 0.8, v), (x, y, u, v) => {
      const edge = !(shape(u + 2, v + 1.6) && shape(u - 2, v + 1.6) && shape(u, v - 1.6));
      const lit = -u / Wd * 0.8 - v / Ht * 0.4;
      if (edge) return lit > 0.3 ? ST[8]! : lit > 0 ? ST[6]! : ST[3]!;
      if (f.detail >= 1 && Math.abs(u) < H * 0.32 && Math.abs(v + Ht * 0.05) < H * 0.32) {
        // the device: a crowned skull in old bone paint
        const dx = u / (H * 0.3);
        const dy = (v + Ht * 0.05) / (H * 0.3);
        if (dx * dx + dy * dy < 0.62 && !((Math.abs(dx + 0.35) < 0.18 || Math.abs(dx - 0.35) < 0.18) && Math.abs(dy + 0.05) < 0.16)) return fbm2(u * 0.6, v * 0.6, 3) > 0.55 ? S[3]! : PAL.bone[2]!;
        if (dy < -0.75 && dy > -1.05 && Math.abs(Math.sin(dx * 5)) > 0.4) return PAL.bone[2]!;
      }
      return plate(lit * 0.9 - 0.2, x, y, u, v, 19);
    });
    if (f.detail >= 1) for (const [u, v] of [[-Wd * 0.75, -Ht * 0.35], [Wd * 0.75, -Ht * 0.35], [0, Ht * 0.45]] as const) p.dot(u, v, ST[6]!);
  }, 8);
}

function paintKnight(p: Painter, f: FrameCtx): void {
  if (f.pose === 'dead' || (f.pose === 'dying' && f.frame >= DYING_LAND)) {
    p.with({ dy: -landBounce(f.frame) }, () => paintDead(p, f));
    return;
  }
  const pose = poseFor(D, f, idle, CLIPS);
  const r = rigFor(D, pose, f);
  const body = f.body;
  const eye = f.pose === 'dying' ? (f.frame < 3 ? 1 : 0) : pose.aux[0] ?? 2;
  const items: DrawItem[] = [];
  // the back of the surcoat behind the legs
  items.push({ z: -40, draw: () => onFrame(p, r, r.pelvis, rot([1, 0, 0], pose.twist * 0.35, 0, pose.hipRoll), [0, 1, 0], [0, -D.hipY], () => {
    p.region(-H * 1.2, -D.hipY - 2, H * 1.2, -D.hipY + H * 2.4, (u, v) => Math.abs(u) < H * 1.05 && v < -D.hipY + H * 2.1 + ((hash3(Math.floor(u * 0.8 + 20), 1, 3) % 3) - 1) * 1.4, (_x, _y, u) => surcoat(Math.sin(u * 0.7) * 0.4 - 0.7));
  }, 8) });
  for (const side of [-1, 1] as const) {
    const id = side < 0 ? 'legR' : 'legL';
    const l = side < 0 ? r.legR : r.legL;
    items.push({ z: depth(l.a, l.b) - 6, draw: () => plateLeg(p, f, r, l, side, partOf(body, id)) });
  }
  items.push({ z: 0, draw: () => onTorso(p, r, () => {
    cuirass(p, f, pose.breath, isMangled(body, 'torso'));
    hpWounds(p, f.frame, hpCuts(body), KIND, [-D.shoulderW * 0.8, -(D.shoulderY - H * 0.1), D.shoulderW * 0.8, -(D.hipY - H * 0.2)], 'plate', 17);
  }) });
  // head
  const headZ = depth(r.neck) + 2;
  if (isSevered(body, 'head')) {
    items.push({ z: headZ, draw: () => {
      const n = torsoPt(r, [0, -D.neckY - H * 0.1, 0]);
      const [x, y] = pr(r, n);
      const k = kOf(r, n) * (H / 11.5);
      // the open gorget: dried neck meat, a snapped vertebra, ichor welling
      p.ellipse(x, y, H * 0.45 * k, H * 0.2 * k, (px, py, nx, ny) => tone(PLATE, -nx * 0.8 - ny * 0.3, px, py));
      if (body.pulped) {
        // the helm crushed flat onto the gorget, what was inside squeezing out of the split
        pulpedHead(p, x, y - 1, k * 1.5, f.frame, KIND, true);
        p.poly([[x - H * 0.5 * k, y - H * 0.25 * k], [x + H * 0.45 * k, y - H * 0.35 * k], [x + H * 0.4 * k, y - H * 0.05 * k], [x - H * 0.45 * k, y]], (px, py) => plate(-0.2 + ((px + py) % 3) * 0.2, px, py, px, py, 17));
        return;
      }
      p.ellipse(x, y - 0.4 * k, H * 0.3 * k, H * 0.12 * k, (px, py) => (hash3(px, py, 2) % 3 ? BL[1]! : PAL.flesh[0]!));
      splinteredBone(p, x, y - 0.5 * k, 0.2, -3 * k, 0.8 * k, KIND, 3);
      stain(p, [[x - 1, y + 1], [x - 1.4, y + H * 0.6 * k], [x - 1, y + H * 1.3 * k]], 0.6 * k, KIND, 4);
      drip(p, x - 1, y + H * 1.3 * k, 2.4, f.frame, KIND, 5, 0.6, true, 0);
    } });
  } else {
    items.push({ z: headZ, shadow: true, draw: () => onHead(p, r, () => {
      if (body.jaw) {
        // the bevor torn away: under the helm's rim the jawless skull hangs open
        p.with({ dx: 0, dy: H * 0.55 }, () => p.withMatrix([0.5, 0, 0, 0.5, 0, -(D.height - H * 0.5) * 0.5], () => skull(p, f, { jaw: 0, eye: 0, body: {}, jawState: 'torn' })));
      }
      greatHelm(p, f, eye, isMangled(body, 'head'));
    }) });
  }
  // shoulders
  for (const side of [-1, 1] as const) {
    const l = side < 0 ? r.armR : r.armL;
    const cond = partOf(body, side < 0 ? 'armR' : 'armL');
    if (cond === 'severed') {
      items.push({ z: depth(l.a) + 1, draw: () => {
        pauldron(p, r, l.a, side);
        const [sx, sy] = pr(r, l.a);
        const K = H / 11.5;
        woundRing(p, sx + side * 1.5 * K, sy + 4 * K, 2.6 * K, 1.6 * K, KIND, 7);
        splinteredBone(p, sx + side * 1.5 * K, sy + 4 * K, side * 1.0, 3.2, 1.1 * K, KIND, 3);
        sinewLine(p, [[sx + side * 2 * K, sy + 5 * K], [sx + side * 2.6 * K, sy + 8 * K]]);
        stain(p, [[sx - side * 0.5, sy + 5 * K], [sx - side * 1.2, sy + 10 * K], [sx - side * 0.8, sy + 15 * K]], 0.7 * K, KIND, 11);
        drip(p, sx - side * 0.8, sy + 15 * K, 2.6, f.frame, KIND, 2, 0.6, true, 0);
      } });
      continue;
    }
    const armZ = depth(l.b, l.c) + 1;
    if (side < 0) {
      items.push({ z: armZ, shadow: true, draw: () => {
        if (f.pose === 'attack' && (f.frame === 5 || f.frame === 6) && cond === 'ok') {
          const prev = rigFor(D, poseFor(D, { ...f, frame: f.frame - 1 }, idle, CLIPS), f);
          const tipOf = (rr: Rig) => pr(rr, add(add(rr.armR.c, mulv(rr.armR.dir, H * 0.3)), mulv(norm(torsoDir(rr, rr.pose.toolR)), H * 3.3)));
          const piv = pr(r, l.a);
          const t0 = tipOf(prev);
          const t1 = tipOf(r);
          const a0 = Math.atan2(t0[1] - piv[1], t0[0] - piv[0]);
          let a1 = Math.atan2(t1[1] - piv[1], t1[0] - piv[0]);
          if (a1 - a0 > Math.PI) a1 -= Math.PI * 2;
          if (a0 - a1 > Math.PI) a1 += Math.PI * 2;
          const rad = Math.max(Math.hypot(t1[0] - piv[0], t1[1] - piv[1]), Math.hypot(t0[0] - piv[0], t0[1] - piv[1]));
          if (f.frame === 5) smear(p, piv, rad * 0.6, rad, a0, a1);
          else smear(p, piv, rad * 0.72, rad, a1 - (a1 - a0) * 0.4, a1, ST[7]!, ST[6]!, ST[5]!);
        }
        if (f.pose === 'cast' && f.frame === 7 && cond === 'ok') {
          const piv = pr(r, l.a);
          const tip = pr(r, add(add(l.c, mulv(l.dir, H * 0.3)), mulv(norm(torsoDir(r, pose.toolR)), H * 3.3)));
          const rad = Math.hypot(tip[0] - piv[0], tip[1] - piv[1]);
          const a1 = Math.atan2(tip[1] - piv[1], tip[0] - piv[0]);
          smear(p, piv, rad * 0.68, rad, a1 - 0.9, a1);
        }
        plateArm(p, f, r, l, side, cond, (w, dir, k) => {
          if (cond === 'mangled') boneClaw(p, w, dir, 1, 0, k * (H / 12));
        });
        if (cond === 'ok') {
          const g = swordAt(p, f, r, l.c, pose.toolR);
          const L = Math.hypot(g.tip[0] - g.base[0], g.tip[1] - g.base[1]) || 1;
          gauntlet(p, g.grip, [(g.tip[0] - g.base[0]) / L, (g.tip[1] - g.base[1]) / L], kOf(r, l.c));
        }
      } });
    } else {
      items.push({ z: armZ, shadow: true, draw: () => plateArm(p, f, r, l, side, cond, (w, dir, k) => gauntlet(p, w, dir, k)) });
      if (cond === 'ok') {
        const n = norm(torsoDir(r, pose.toolL));
        const centre = add(lerp3(l.b, l.c, 0.5), mulv(n, H * 0.35));
        items.push({ z: centre[2] + 2, shadow: true, draw: () => heater(p, f, r, centre, n) });
      }
    }
    items.push({ z: depth(l.a) + 2, draw: () => pauldron(p, r, l.a, side) });
  }
  drawOrdered(p, items);
  paintBurn(p, f, KNIGHT.box);
}

function paintDead(p: Painter, f: FrameCtx): void {
  const body = f.body;
  pool(p, 0, -1.6, 30, 3.4, KIND, 13);
  p.with({ pivot: [0, 0], sy: 0.72 }, () => {
    // the surcoat spread under the fallen armour
    p.region(-30, -14, 30, 0, (u, v) => v > -9 - Math.sin((u + 30) / 60 * Math.PI) * 4 && v < -0.5 && Math.abs(u) < 29, (_x, _y, u, v) => surcoat(Math.sin(u * 0.5 + v * 0.4) * 0.6 - 0.2));
    // the breastplate on its back, the helm rolled off, greaves and the sword
    p.ellipse(2, -10, 13, 8, (x, y, nx, ny) => plate(-nx * 0.8 - ny * 0.6 + 0.1, x, y, nx * 20, ny * 20, 11));
    if (isMangled(body, 'torso')) p.with({ pivot: [0, -58], angle: -Math.PI / 2, dx: 2, dy: 48, sx: 0.8, sy: 0.8 }, () => ribcage(p, { ...f, pose: 'dead' }, true));
    for (const [x0, y0, x1, y1] of [[14, -6, 30, -3], [16, -12, 31, -10]] as const) p.capsule(x0, y0, x1, y1, 2.6, 2.1, PLATE);
    if (!isSevered(body, 'armR')) {
      blade(p, [-30, -2], [6, -5], { hw: 1.8, point: 0.88, notches: [0.3, 0.5], fuller: true, seed: 29, rust: 0.6 });
      hilt(p, [-30, -2], [1, -0.08], 1, 4.2, 5.4, PLATE);
    }
    if (!isSevered(body, 'head')) p.with({ dx: -18, dy: 92 - 12, angle: 0.4, pivot: [0, -(D.height - H * 0.5)] }, () => greatHelm(p, { ...f, pose: 'dead' }, 0, isMangled(body, 'head')));
  });
  stain(p, [[4, -3], [6, -1]], 0.7, KIND, 8);
  if (f.detail >= 1) spatter(p, 4, -5, 9, f.detail >= 2 ? 7 : 3, KIND, 6);
  paintBurn(p, f, KNIGHT.box);
}

function paintGib(p: Painter, part: FpGibPart, f: FrameCtx): void {
  const df: FrameCtx = { ...f, pose: 'dead' };
  if (part === 'head') {
    p.with({ dy: D.height - H * 0.5 }, () => greatHelm(p, df, 0, false));
    return;
  }
  if (part === 'leg') {
    p.capsule(0, -18, 0, 2, 3, 2.4, PLATE);
    p.sphere(0, 2, 2.6, 2.3, PLATE);
    p.capsule(0, 3, 0, 18, 2.4, 1.9, PLATE);
    woundRing(p, 0, -18, 2.6, 1.3, KIND, 3);
    return;
  }
  p.capsule(0, -14, 1, 0, 2.4, 2.1, PLATE);
  p.sphere(1, 0, 2.2, 2, PLATE);
  p.capsule(1, 0, 2, 12, 2.1, 1.8, PLATE);
  gauntlet(p, [2, 13], [0, 1], 1);
  woundRing(p, 0, -14, 2.4, 1.2, KIND, 4);
  splinteredBone(p, 0, -14, 0.3, -2.6, 1, KIND, 2);
  void BONE;
}

export const KNIGHT: FpEnemyDef = {
  id: 'grave_knight',
  height: 0.98,
  blood: 'undead',
  box: [-66, -120, 66, 14],
  frames: (s) => CLIP_FRAMES[s],
  impact: (s) => (s === 'attack' ? CLEAVE.impact : s === 'cast' ? CRUSH.impact : undefined),
  paint: paintKnight,
  gibBox: 24,
  gibs: ['head', 'arm', 'leg'],
  paintGib,
  contact: 20,
  rim: T[5]!,
};
