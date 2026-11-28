// ghoul, first-person front view: an emaciated, hunched corpse-eater crouched on splayed legs, grey dead skin
// over ribs and knuckles, a hump of spine behind the thrust-forward head, long arms hanging to the knees with
// hooked yellow claws, a distended jaw hanging open on jagged teeth, a bloody mouth and chin, milky blind eyes,
// pointed ears, torn burial rags. It is a living (if foul) thing: it bleeds fresh red.
// Design units: 1 u = 1/100 world unit, origin between the feet, y up is negative. Hunched height 0.74.

import { bayer4 } from '../../../pixel/dither';
import { PAL } from '../../../pixel/palette';
import { fbm2, hash3 } from '../../../pixel/prng';
import { tone, type Material } from '../../../pixel/materials';
import { clamp, lerp, type Painter, type Pt, type ShadeFn } from './paint';
import { bloodTones, drip, neckNub, pool, spatter, stain, woundRing } from './gore';
import type { FpEnemyDef, FpEnemyState, FpGibPart, FrameCtx } from './types';

const S = PAL.stone;
const B = PAL.bone;
const BL = PAL.blood;
const F = PAL.flesh;
const INK = S[0]!;
const KIND = 'fresh' as const;

/** Dead grey skin: cold violet-grey shadows, ashen lights. Index 0..6. */
/** dead grey skin: cold violet-grey, catching a jaundiced ashen glint on the most lit ridges */
const SKIN = [S[4]!, S[5]!, S[6]!, S[7]!, S[8]!, S[9]!, B[4]!];
const CLAW: Material = { ramp: 'bone', base: 2, shadow: 1, light: 2, specular: true };
const RAG: Material = { ramp: 'bone', base: 2, shadow: 1, light: 2 };

/** Skin tone for a light value s (+1 faces the light); `shift` moves the whole band (far side darker). */
function skinTone(s: number, shift = 0): number {
  const i = s < -0.62 ? 0 : s < -0.22 ? 1 : s < 0.1 ? 2 : s < 0.42 ? 3 : s < 0.72 ? 4 : s < 0.92 ? 5 : 6;
  return SKIN[clamp(i + shift, 0, SKIN.length - 1)]!;
}

/** Rot and bruising on the skin, in design coordinates (sticks to the moving part). */
function skinMark(u: number, v: number): number {
  const rot = fbm2(u * 0.22, v * 0.22, 51);
  if (rot > 0.74) return 2; // greenish rot
  const bruise = fbm2(u * 0.3 + 9, v * 0.3, 52);
  if (bruise > 0.76) return 1; // violet bruise
  return 0;
}

function markColor(m: number, s: number): number {
  if (m === 2) return s > 0.4 ? PAL.sick[3]! : s > -0.3 ? PAL.sick[2]! : S[5]!;
  return s > 0.4 ? PAL.violet[3]! : s > -0.3 ? PAL.violet[2]! : S[5]!;
}

/** Capsule shader for skin with marks. */
function skinShade(p: Painter, shift = 0): ShadeFn {
  return (s, _t, x, y) => {
    const [u, v] = p.U(x + 0.5, y + 0.5);
    const m = p.detail >= 1 ? skinMark(u, v) : 0;
    return m ? markColor(m, s + shift * 0.4) : skinTone(s, shift);
  };
}

function skinBall(p: Painter, cx: number, cy: number, rx: number, ry: number, shift = 0, bias = 0): void {
  p.ellipse(cx, cy, rx, ry, (x, y, nx, ny) => {
    const s = (-nx * 0.72 - ny * 0.7) * 0.95 + bias + 0.05;
    const [u, v] = p.U(x + 0.5, y + 0.5);
    const m = p.detail >= 1 ? skinMark(u, v) : 0;
    return m ? markColor(m, s) : skinTone(nx * nx + ny * ny > 0.8 && s < 0 ? s - 0.3 : s, shift);
  });
}

interface GPose {
  /** chest heave (design units) */
  breath: number;
  lean: number;
  head: number;
  /** jaw drop extra (design units) */
  jaw: number;
  armL: number;
  armR: number;
  /** finger curl 0..1 */
  curl: number;
  dx: number;
}

function poseFor(f: FrameCtx): GPose {
  const ph = (f.frame / f.frames) * Math.PI * 2;
  const breath = Math.sin(ph);
  // the jaw works: a slow chew with a snap
  const chew = [0, 0.3, 0.7, 1.0, 1.1, 0.8, 0.4, 0.1][Math.floor(f.frame / 2) % 8]!;
  const base: GPose = {
    breath: breath > 0.3 ? 0.9 : breath < -0.3 ? 0 : 0.45,
    lean: Math.sin(ph) * 0.015,
    head: Math.sin(ph + 0.7) * 0.035,
    jaw: chew,
    armL: Math.sin(ph + 0.3) * 0.035,
    armR: Math.sin(ph + 1.9) * 0.05,
    curl: f.frame % 16 < 9 ? 0.2 : 0.75,
    dx: 0,
  };
  if (f.state === 'hit') {
    const k = [1, 0.85, 0.6, 0.35, 0.15, 0.05, 0, 0][f.frame] ?? 0;
    return { ...base, breath: 1.2 * k, lean: 0.12 * k, head: 0.12 * k, jaw: 1.8 * k + base.jaw * (1 - k), armL: -0.25 * k, armR: 0.2 * k, curl: 1, dx: 2.4 * k };
  }
  if (f.state === 'decapitated') {
    return { ...base, lean: Math.sin(ph) * 0.05 - 0.04, armL: -0.12 + Math.sin(ph) * 0.08, armR: 0.1 + Math.sin(ph + 1) * 0.08, curl: 1, dx: Math.sin(ph) * 0.8 };
  }
  if (f.state === 'severed_arm') return { ...base, lean: -0.05 + base.lean };
  return base;
}

// ---- legs ------------------------------------------------------------------------------------------------------

interface Leg {
  hip: Pt;
  knee: Pt;
  ankle: Pt;
  side: -1 | 1;
}

const LEGS: [Leg, Leg] = [
  { hip: [-7.0, -35.5], knee: [-17.4, -24.2], ankle: [-15.6, -4.6], side: -1 },
  { hip: [7.0, -35.5], knee: [17.4, -24.2], ankle: [15.6, -4.6], side: 1 },
];

function leg(p: Painter, l: Leg): void {
  const k = l.side;
  const sh = 0;
  const [hx, hy] = l.hip;
  const [kx, ky] = l.knee;
  const [ax, ay] = l.ankle;
  // thigh: wasted muscle over bone
  p.chain([[hx, hy], [lerp(hx, kx, 0.55), lerp(hy, ky, 0.55) - 1.0], [kx, ky]], 2.4, 1.6, skinShade(p, sh));
  // shin with a sharp tibia ridge, calf behind
  p.chain([[kx, ky], [lerp(kx, ax, 0.35) + k * 0.6, lerp(ky, ay, 0.35)], [ax, ay]], 1.7, 1.0, skinShade(p, sh));
  if (p.detail >= 2) p.line(kx - k * 0.6, ky + 2, ax - k * 0.3, ay - 2, SKIN[5 + sh]!);
  // knobby knee
  skinBall(p, kx - k * 0.3, ky - 0.4, 2.2, 2.1, sh, 0.15);
  if (p.detail >= 2) p.dot(kx - k * 0.3 - 0.8, ky - 1.4, SKIN[6]!);
  // ankle knob and a long splayed foot, toes clawing at the floor
  skinBall(p, ax, ay + 0.8, 1.7, 1.5, sh);
  const toes = p.detail >= 2 ? [-1.5, -0.5, 0.5, 1.5] : p.detail === 1 ? [-1.2, 0, 1.2] : [-1, 1];
  for (const o of toes) {
    const tx = ax + k * 1.8 + o * 1.7;
    const ty = -0.8;
    p.capsule(ax + o * 0.8, ay + 2.0, tx, ty, 0.75, 0.55, skinShade(p, sh));
    if (p.detail >= 1) {
      p.dot(tx + k * 0.3, ty + 0.5, B[2]!);
      if (p.detail >= 2) p.dot(tx + k * 0.6, ty + 0.4, B[4]!);
    }
  }
}

// ---- torso, hump, rags ---------------------------------------------------------------------------------------

function torsoHalf(v: number): number {
  // hips → wasted waist → ribcage → hunched shoulders
  if (v > -41) return lerp(6.2, 5.0, (-35 - v) / 6);
  if (v > -50) return lerp(5.0, 9.4, (-41 - v) / 9);
  if (v > -55) return lerp(9.4, 11.4, (-50 - v) / 5);
  return lerp(11.4, 7.0, clamp((-55 - v) / 5, 0, 1));
}

function hump(p: Painter, f: FrameCtx, low = false): void {
  // the hunched upper back rising behind the head (sunk lower when there is no head to hold up)
  p.ellipse(0, low ? -58.0 : -59.4, 10.4, low ? 4.0 : 5.8, (x, y, nx, ny) => {
    let s = -nx * 0.7 - ny * 0.75 + 0.05;
    if (nx * nx + ny * ny > 0.82 && s < 0.1) s -= 0.3;
    const [u, v] = p.U(x + 0.5, y + 0.5);
    const m = p.detail >= 1 ? skinMark(u, v) : 0;
    return m ? markColor(m, s) : skinTone(s, -1);
  });
  // the trapezius pulled up toward the ears
  for (const k of [-1, 1] as const) {
    p.poly([[k * 4.2, -64.4], [k * 12.6, -58.8], [k * 13.2, -56.4], [k * 5.4, -60.0]], (x, y) => {
      const [u, v] = p.U(x + 0.5, y + 0.5);
      const below = v - (-64.4 + (Math.abs(u) - 4.2) * 0.64); // distance under the ridge line
      return skinTone((below < 0.8 ? 0.5 : below < 1.8 ? 0.15 : -0.3) - k * 0.3, 0);
    });
  }
}

function torso(p: Painter, f: FrameCtx, pose: GPose): void {
  const top = -60.5;
  p.region(-13, top, 13, -34.5, (u, v) => v > top && v < -34.6 && Math.abs(u) < torsoHalf(v), (x, y, u, v) => {
    const hw = torsoHalf(v);
    const nx = u / hw;
    let s = -nx * 0.72 + 0.3;
    if (Math.abs(nx) > 0.86) s -= 0.5;
    // collarbones: a lit ridge with a hollow under it
    const clav = -57.4 - Math.abs(u) * 0.06 + (Math.abs(u) > 9 ? (Math.abs(u) - 9) * 0.25 : 0);
    if (Math.abs(u) > 1.0 && Math.abs(v - clav) < 0.55) s += 0.55;
    else if (Math.abs(u) > 1.0 && v > clav && v < clav + 1.2) s -= 0.6;
    // the belly sunk under the costal arch (the lower edge of the ribcage), breastbone crease
    const arch = -45.6 + Math.abs(u) * 0.62;
    if (Math.abs(u) < 0.55 && v < -46 && v > -57) s -= 0.45;
    if (v > arch && v < arch + 1.5) s -= 0.7;
    else if (v >= arch + 1.5 && v < -37) s += 0.05 - Math.abs(nx) * 0.2;
    // ribcage bulging over the flanks
    if (v < arch && v > -55 && Math.abs(nx) > 0.5) s += 0.1;
    const [mu, mv] = [u, v];
    const m = f.detail >= 1 ? skinMark(mu, mv) : 0;
    return m ? markColor(m, s) : skinTone(s);
  });
  if (f.detail >= 1) p.dot(0.3, -39.6, SKIN[0]!);
  // ribs pressing through the skin: a lit crest over a dark groove, curving down and round the flanks
  const n = [0, 3, 4, 5][f.detail]!;
  for (let i = 0; i < n; i++) {
    const t = i / Math.max(1, n - 1);
    const ys = -54.2 + t * 7.2 + pose.breath * 0.25;
    for (const k of [-1, 1] as const) {
      const w = torsoHalf(ys + 2.5) - 0.6;
      const fr = 1.4 + Math.max(0, t - 0.45) * 7.5;
      const pts: Pt[] = [[k * fr, ys + Math.max(0, t - 0.45) * 2.6], [k * w * 0.5, ys + 0.9], [k * w * 0.82, ys + 2.3], [k * w * 0.98, ys + 4.0]];
      const d = 1 / p.s;
      p.polyline(pts.map(([x, y]) => [x, y + d] as const), SKIN[k < 0 ? 1 : 0]!);
      p.polyline(pts, SKIN[k < 0 ? 4 : 3]!);
    }
  }
  // neck tendons from behind the jaw down to the collarbones
  if (f.detail >= 2) {
    p.line(-3.4, -60.2, -1.6, -57.4, SKIN[4]!);
    p.line(3.4, -60.2, 1.6, -57.4, SKIN[2]!);
  }
  // hip bones jutting at the waist
  for (const k of [-1, 1] as const) skinBall(p, k * 5.6, -37.4, 1.4, 1.1, k > 0 ? -1 : 0, 0.3);
  // old blood dried down the chest from feeding
  if (f.detail >= 1) {
    stain(p, [[-1.2, -51.0], [-1.6, -47.2], [-0.9, -43.0]], 0.55, KIND, 21);
    stain(p, [[2.2, -50.0], [2.7, -46.8]], 0.4, KIND, 22);
  }
}

function loincloth(p: Painter, f: FrameCtx, pose: GPose): void {
  const sway = Math.round(Math.sin(f.frame / f.frames * Math.PI * 2 + 1) * 0.8);
  // a wrap round the hips
  p.region(-9.5, -39.4, 9.5, -33.8, (u, v) => v > -39.0 + Math.abs(u) * 0.05 && v < -34.4 + Math.sin(u * 1.7) * 0.4 && Math.abs(u) < torsoHalf(-37) + 0.9, (x, y, u, v) => {
    const fold = Math.sin(u * 1.4 + v * 0.8);
    let s = fold * 0.6 - u * 0.05;
    if (v > -35.6) s -= 0.35;
    return rag(s, x, y, u, v);
  });
  // front flap hanging between the legs, torn into strips
  p.region(-5, -35, 5, -20, (u, v) => {
    const hw = lerp(4.3, 3.2, (v + 35) / 13);
    const col = Math.floor((u + 10) * 1.2);
    const hem = -23.6 + (hash3(col, 2, 4) % 5) * 0.8 + sway * 0.4;
    return v > -35 && Math.abs(u - sway * 0.15 * ((v + 35) / 13)) < hw && v < hem;
  }, (x, y, u, v) => {
    const s = Math.sin(u * 2.1 + 0.4) * 0.7 - (v < -34 ? 0.5 : 0);
    return rag(s, x, y, u, v);
  });
  // a loose strip hanging off the hip
  p.chain([[-8.2, -36.4], [-9.0 + sway * 0.3, -31.0], [-8.4 + sway * 0.5, -26.6]], 0.9, 0.55, (s, _t, x, y) => {
    const [u, v] = p.U(x + 0.5, y + 0.5);
    return rag(s, x, y, u, v);
  });
  void pose;
}

/** Burial linen: dirty bone, stained with old blood and grave mould. */
function rag(s: number, x: number, y: number, u: number, v: number): number {
  const st = fbm2(u * 0.3, v * 0.3, 61);
  if (st > 0.7) return s > 0.2 ? BL[3]! : BL[2]!;
  if (st < 0.27) return s > 0.2 ? PAL.rust[3]! : PAL.rust[2]!;
  return tone(RAG, s, x, y);
}

function shroudStrip(p: Painter, f: FrameCtx): void {
  // a torn shroud strip over the right shoulder, hanging down the flank
  const pts: Pt[] = [[8.6, -60.4], [12.4, -57.2], [12.0, -51.0], [12.8, -45.0], [12.2, -41.0]];
  p.chain(pts, 1.6, 1.1, (s, _t, x, y) => {
    const [u, v] = p.U(x + 0.5, y + 0.5);
    return rag(s - 0.25, x, y, u, v);
  });
  if (f.detail >= 1) {
    p.chain([[12.2, -41.0], [12.9, -37.5], [12.4, -34.8]], 0.7, 0.35, (s, _t, x, y) => {
      const [u, v] = p.U(x + 0.5, y + 0.5);
      return rag(s - 0.4, x, y, u, v);
    });
  }
}

// ---- arms and claws --------------------------------------------------------------------------------------------

const SH_L: Pt = [-13.6, -56.4];
const SH_R: Pt = [13.6, -56.4];

function arm(p: Painter, f: FrameCtx, shoulder: Pt, elbow: Pt, wrist: Pt, sh: number, curl: number, wraps: boolean): void {
  skinBall(p, shoulder[0], shoulder[1], 2.4, 2.2, sh, 0.1);
  p.capsule(shoulder[0], shoulder[1], elbow[0], elbow[1], 1.75, 1.2, skinShade(p, sh));
  skinBall(p, elbow[0], elbow[1], 1.55, 1.45, sh, 0.1);
  if (f.detail >= 2) {
    // loose skin folds at the elbow
    for (const o of [-0.7, 0.2]) p.line(elbow[0] - 0.9, elbow[1] + o, elbow[0] + 0.6, elbow[1] + o + 0.5, SKIN[1]!);
  }
  p.capsule(elbow[0], elbow[1], wrist[0], wrist[1], 1.35, 0.95, skinShade(p, sh));
  skinBall(p, wrist[0], wrist[1], 1.15, 1.0, sh, 0.1);
  if (f.detail >= 2) {
    // a tendon along the forearm
    p.line(lerp(elbow[0], wrist[0], 0.2) - 0.5, lerp(elbow[1], wrist[1], 0.2), lerp(elbow[0], wrist[0], 0.85) - 0.4, lerp(elbow[1], wrist[1], 0.85), SKIN[5 + sh]!);
  }
  if (wraps && f.detail >= 1) {
    // burial bandage wound round the forearm
    for (const t of f.detail >= 2 ? [0.3, 0.48, 0.66] : [0.45]) {
      const cx = lerp(elbow[0], wrist[0], t);
      const cy = lerp(elbow[1], wrist[1], t);
      p.capsule(cx - 1.9, cy - 0.4, cx + 1.9, cy + 0.5, 0.55, 0.55, (s, _t, x, y) => {
        const [u, v] = p.U(x + 0.5, y + 0.5);
        return rag(s, x, y, u * 3, v * 3);
      });
    }
  }
  const dir: Pt = [wrist[0] - elbow[0], wrist[1] - elbow[1]];
  hand(p, f, wrist, dir, sh, curl);
}

/** A long-fingered hand with hooked claws, fingers fanned around the forearm direction. */
function hand(p: Painter, f: FrameCtx, wrist: Pt, d: Pt, sh: number, curl: number): void {
  const len = Math.hypot(d[0], d[1]) || 1;
  const ux = d[0] / len;
  const uy = d[1] / len;
  const side = ux >= 0 ? 1 : -1; // thumb toward the body
  const palm: Pt = [wrist[0] + ux * 2.0, wrist[1] + uy * 2.0];
  skinBall(p, palm[0], palm[1], 1.9, 2.1, sh);
  if (f.detail >= 2) p.dot(palm[0] - 0.6, palm[1] - 0.8, SKIN[5]!);
  const fingers = f.detail >= 1 ? [-0.5, -0.17, 0.17, 0.5] : [-0.35, 0.35];
  fingers.forEach((a, i) => {
    let ang = Math.atan2(uy, ux) + a;
    let x = palm[0] + Math.cos(ang) * 1.6;
    let y = palm[1] + Math.sin(ang) * 1.6;
    const segs = [2.4, 2.0, 1.6];
    for (let k = 0; k < 3; k++) {
      ang += (curl * 0.45 + 0.12) * -side * (k + 1) * 0.5;
      const nx = x + Math.cos(ang) * segs[k]!;
      const ny = y + Math.sin(ang) * segs[k]!;
      p.capsule(x, y, nx, ny, 0.62 - k * 0.08, 0.55 - k * 0.08, skinShade(p, sh));
      if (k < 2 && f.detail >= 2) p.dot(nx - 0.3, ny - 0.3, SKIN[5]!);
      x = nx;
      y = ny;
    }
    // the claw: a long hooked horn, yellowed, bloody at the tip on two fingers
    ang += (0.6 + curl * 0.3) * -side;
    const cl = 2.6 + (i === 1 || i === 2 ? 0.5 : 0);
    const mx = x + Math.cos(ang - 0.25 * -side) * cl * 0.55;
    const my = y + Math.sin(ang - 0.25 * -side) * cl * 0.55;
    const tx = x + Math.cos(ang) * cl;
    const ty = y + Math.sin(ang) * cl;
    p.capsule(x, y, mx, my, 0.5, 0.36, CLAW);
    p.capsule(mx, my, tx, ty, 0.36, 0.12, CLAW);
    if ((i === 1 || i === 2) && f.detail >= 1) p.dot(tx, ty, BL[4]!);
  });
  // thumb
  const ta = Math.atan2(uy, ux) - side * 1.0;
  const t1: Pt = [palm[0] + Math.cos(ta) * 2.6, palm[1] + Math.sin(ta) * 2.6];
  p.capsule(palm[0], palm[1], t1[0], t1[1], 0.7, 0.55, skinShade(p, sh));
  const tc: Pt = [t1[0] + Math.cos(ta + side * 0.9) * 1.8, t1[1] + Math.sin(ta + side * 0.9) * 1.8];
  p.capsule(t1[0], t1[1], tc[0], tc[1], 0.42, 0.12, CLAW);
}

// ---- head ------------------------------------------------------------------------------------------------------

const EYE_L: Pt = [-2.75, -62.7];
const EYE_R: Pt = [2.75, -62.7];

function head(p: Painter, f: FrameCtx, pose: GPose, gouged: boolean): void {
  const jaw = 0.8 + pose.jaw;
  // pointed ears, swept back
  for (const k of [-1, 1] as const) {
    p.poly([[k * 4.4, -66.6], [k * 9.6, -70.8], [k * 7.8, -66.2], [k * 5.4, -62.2]], (x, y) => {
      const [u, v] = p.U(x + 0.5, y + 0.5);
      const inner = Math.abs(u) > 5.5 && Math.abs(u) < 7.8 && v > -68.6 + (Math.abs(u) - 5.5) * -0.3 && v < -64.0;
      if (inner && f.detail >= 1) return k < 0 ? F[1]! : F[0]!;
      return skinTone(k < 0 ? 0.3 : -0.4);
    });
  }
  // lower jaw: unhinged, hanging far down; stretched cheeks at the sides of the gape
  p.with({ dy: jaw }, () => {
    const jawPts: Pt[] = [[-5.2, -60.2], [-5.4, -55.6], [-4.8, -51.4], [-3.0, -48.4], [0, -47.6], [3.0, -48.4], [4.8, -51.4], [5.4, -55.6], [5.2, -60.2]];
    p.poly(jawPts, (x, y) => {
      const [u, v] = p.U(x + 0.5, y + 0.5);
      let s = 0.2 - u * 0.12;
      if (v > -49.6) s -= 0.55; // under the chin
      if (Math.abs(u) > 4.3) s -= 0.45;
      return skinTone(s);
    });
    // lower lip (bloody) and lower teeth pointing up
    p.region(-4.2, -51.6, 4.2, -49.4, (u, v) => Math.abs(u) < 3.9 && v > -51.1 + u * u * 0.04 && v < -49.8 + u * u * 0.02, (x, y) => (hash3(x, y, 4) % 3 ? BL[3]! : F[1]!));
    fangs(p, f, -3.1, 3.1, -51.0, 1.9, false, 13);
  });
  // the gape between the jaws: throat dark, tongue at the bottom, cheeks torn into strands at the corners
  const mouthTop = -58.4;
  const mouthBot = -51.0 + jaw;
  p.region(-4.4, mouthTop, 4.4, mouthBot, (u, v) => {
    const t = (v - mouthTop) / (mouthBot - mouthTop);
    const hw = 3.7 * Math.sin(Math.PI * clamp(t * 0.8 + 0.2, 0, 1)) + 0.3;
    return v >= mouthTop && v <= mouthBot && Math.abs(u) < hw;
  }, (x, y, u, v) => {
    const t = (v - mouthTop) / (mouthBot - mouthTop);
    const hw = 3.7 * Math.sin(Math.PI * clamp(t * 0.8 + 0.2, 0, 1)) + 0.3;
    if (hw - Math.abs(u) < 0.5 && t > 0.15 && t < 0.85) return hash3(x, y, 6) % 3 ? F[1]! : BL[2]!; // raw inner cheek
    if (t > 0.7 && Math.abs(u) < 2.5) return t > 0.88 ? BL[2]! : hash3(x, y, 9) % 4 === 0 ? BL[4]! : BL[3]!; // tongue
    return t < 0.2 ? BL[1]! : INK;
  });
  if (f.detail >= 2) {
    // strings of bloody spit between the jaws
    p.line(-1.7, mouthTop + 1.6, -1.9, mouthBot - 1.4, BL[2]!);
    p.line(2.1, mouthTop + 1.2, 2.3, mouthBot - 2.2, BL[3]!);
  }
  // the skull under tight skin: narrow dome, heavy brow, sharp cheekbones, a muzzle of an upper jaw
  const facePts: Pt[] = [[-4.4, -71.0], [-5.6, -69.0], [-6.0, -66.0], [-6.2, -63.2], [-5.6, -60.8], [-4.4, -59.4], [-3.8, -58.2], [3.8, -58.2], [4.4, -59.4], [5.6, -60.8], [6.2, -63.2], [6.0, -66.0], [5.6, -69.0], [4.4, -71.0], [0, -72.0]];
  // a dark line where the skull meets the hunched shoulders behind it
  p.rimPoly(facePts, S[3]!);
  p.poly(facePts, (x, y) => {
    const [u, v] = p.U(x + 0.5, y + 0.5);
    const nx = u / 6.2;
    const ny = (v + 64) / 7;
    let s = 0.4 - nx * 0.6 - ny * 0.25 - nx * nx * 0.25;
    if (v < -69.6 && u < 0) s += 0.2; // the dome catches the light
    if (Math.abs(u) > 4.6 && v > -68.5 && v < -64.8) s -= 0.5; // temples
    if (v > -65.3 && v < -64.4) s += 0.55; // brow ridge
    if (v > -61.6 && v < -60.6 && Math.abs(u) > 3.2) s += 0.5; // cheekbones
    if (v > -60.6 && Math.abs(u) > 3.0) s -= 0.8; // hollow cheeks
    if (Math.abs(u) < 0.9 && v > -63.6 && v < -61.6) s += 0.25; // the bridge of the nose
    if (v > -59.4 && Math.abs(u) < 3.2) s += 0.15; // the muzzle above the lip
    if (f.detail >= 2 && v < -66.2 && v > -68.6 && Math.floor((v + 70) * 1.2) % 2 === 0 && Math.abs(u) < 2.6 - Math.abs(v + 67.4) && hash3(Math.floor(u * 0.8), Math.floor(v * 1.2), 3) % 3 !== 0) s -= 0.35; // furrowed brow
    const m = f.detail >= 1 ? skinMark(u, v + 8) : 0;
    return m === 1 ? markColor(1, s) : skinTone(s);
  });
  // deep sockets under the brow: darkest under the ridge, the lower lid catching a little light
  for (const e of [EYE_L, EYE_R]) {
    const k = e[0] < 0 ? 1 : -1;
    p.ellipse(e[0], e[1] + 0.25, 1.75, 1.4, (_x, _y, nx, ny) => (ny - nx * k * 0.4 < -0.15 ? S[2]! : ny > 0.55 ? S[5]! : S[3]!));
  }
  // collapsed nose: a ragged hole with two slits
  p.poly([[0, -61.8], [-1.1, -59.8], [-0.4, -59.4], [0, -59.8], [0.4, -59.4], [1.1, -59.8]], INK);
  if (f.detail >= 2) p.line(-1.2, -59.6, -0.4, -61.4, F[2]!);
  // gums and the upper lip torn back from long jagged teeth
  p.region(-4.0, -59.0, 4.0, -57.7, (u, v) => Math.abs(u) < 3.9 - (v + 58) * 0.4 && v > -59.0 + u * u * 0.03 && v < -57.8, (x, y) => (hash3(x, y, 2) % 3 ? F[2]! : BL[3]!));
  fangs(p, f, -3.4, 3.4, -58.0, 2.6, true, 7);
  // milky eyes
  for (const e of [EYE_L, EYE_R]) {
    if (gouged && e === EYE_L) continue;
    milkyEye(p, f, e);
  }
  if (gouged) gougedEye(p, f, jaw);
  // lank hair strands from the scalp
  if (f.detail >= 1) {
    const strands: Pt[][] = [
      [[-4.4, -70.4], [-6.4, -67.8], [-7.2, -63.6], [-7.0, -59.2]],
      [[4.6, -70.0], [6.6, -66.8], [7.2, -62.4]],
    ];
    if (f.detail >= 2) strands.push([[-3.0, -71.2], [-5.4, -69.6], [-6.8, -66.2], [-7.8, -61.8]], [[3.4, -71.0], [5.6, -69.4], [7.6, -65.6]]);
    strands.forEach((st, i) => p.polyline(st, i % 2 ? S[3]! : S[5]!));
  }
  // blood drooling off the lower lip and chin
  drip(p, -1.0, -47.4 + jaw, 2.6, f.frame, KIND, 3);
  if (f.detail >= 1) stain(p, [[-2.6, -50.2 + jaw], [-2.9, -48.2 + jaw]], 0.45, KIND, 4);
  if (f.detail >= 2) drip(p, 2.2, -48.0 + jaw, 1.6, f.frame + 4, KIND, 7);
}

/** A row of jagged teeth (upper: hanging down from y0; lower: pointing up from y0). */
function fangs(p: Painter, f: FrameCtx, x0: number, x1: number, y0: number, len: number, upper: boolean, seed: number): void {
  const n = Math.max(3, Math.min(9, Math.floor(((x1 - x0) * p.s) / 2.6)));
  const tw = (x1 - x0) / n;
  for (let i = 0; i < n; i++) {
    const cx = x0 + tw * (i + 0.5);
    const big = i === 1 || i === n - 2;
    const l = len * (big ? 1.15 : 0.55 + (hash3(i, seed, 1) % 4) * 0.12);
    const dir = upper ? 1 : -1;
    const lean = ((hash3(i, seed, 2) % 3) - 1) * 0.25;
    p.poly([[cx - tw * 0.42, y0], [cx + tw * 0.42, y0], [cx + lean, y0 + dir * l]], (x) => {
      const [u] = p.U(x + 0.5, 0);
      const bloody = hash3(i, seed, 5) % 3 === 0;
      if (bloody && f.detail >= 1) return u < cx ? BL[4]! : BL[3]!;
      return u < cx ? B[5]! : B[3]!;
    });
  }
}

function milkyEye(p: Painter, f: FrameCtx, e: Pt): void {
  // a small cataract-white eye deep in the socket, no pupil; a cold glint (emissive so it reads in the dark)
  const k = e[0] < 0 ? 1 : -1;
  p.ellipse(e[0] + k * 0.2, e[1] + 0.35, 0.9, 0.55, (_x, _y, nx, ny) => (ny < -0.4 ? PAL.steel[4]! : nx * k > 0.3 ? PAL.steel[5]! : PAL.steel[6]!));
  if (f.state !== 'dead') p.glow(() => p.dot(e[0] + k * 0.2 - 0.3, e[1] + 0.2, f.detail >= 2 ? PAL.teal[7]! : PAL.steel[8]!));
}

function gougedEye(p: Painter, f: FrameCtx, jaw: number): void {
  const e = EYE_L;
  const t = bloodTones(KIND);
  // a torn, empty socket brimming with blood
  p.ellipse(e[0], e[1] + 0.1, 1.95, 1.5, (x, y, nx, ny) => (nx * nx + ny * ny > 0.65 ? t.rim : ny > 0.1 ? (hash3(x, y, 2) % 3 ? t.mid : t.light) : INK));
  p.dot(e[0] - 0.6, e[1] + 0.4, t.wet);
  // running down the cheek and into the open mouth
  stain(p, [[e[0] - 0.4, e[1] + 1.2], [e[0] - 0.9, e[1] + 3.4], [e[0] - 0.7, e[1] + 5.2], [e[0] - 1.2, e[1] + 7.6]], 0.55, KIND, 5);
  if (f.detail >= 1) stain(p, [[e[0] + 0.8, e[1] + 1.2], [e[0] + 1.1, e[1] + 3.0]], 0.35, KIND, 6);
  spatter(p, e[0], e[1] - 1.6, 2.4, f.detail >= 2 ? 5 : 2, KIND, 8);
  drip(p, e[0] - 1.2, e[1] + 7.6, 1.6 + jaw * 0.2, f.frame + 2, KIND, 2);
}

// ---- figure ----------------------------------------------------------------------------------------------------

function paintGhoul(p: Painter, f: FrameCtx): void {
  if (f.state === 'dead') return paintDead(p, f);
  const pose = poseFor(f);
  const severed = f.state === 'severed_arm';
  const headless = f.state === 'decapitated';
  const gouged = f.state === 'eye_gouged';
  p.with({ dx: pose.dx }, () => {
    leg(p, LEGS[0]);
    leg(p, LEGS[1]);
    p.with({ pivot: [0, -36], angle: pose.lean, dy: pose.breath * 0.6 }, () => {
      hump(p, f, headless);
      torso(p, f, pose);
      loincloth(p, f, pose);
      if (!severed) shroudStrip(p, f);
      // right arm (screen right): hangs low, claws by the knee — or its stump
      if (!severed) {
        p.with({ pivot: SH_R, angle: pose.armR }, () => arm(p, f, SH_R, [22.6, -44.0], [25.4, -30.6], -1, pose.curl, false));
      } else {
        armStump(p, f);
      }
      // left arm (screen left): elbow out, claws spread forward
      p.with({ pivot: SH_L, angle: pose.armL }, () => arm(p, f, SH_L, [-21.6, -43.0], [-25.4, -51.6], 0, 0.55 + pose.curl * 0.4, true));
      if (headless) {
        // the torn stub of the neck jutting from between the shoulders
        p.capsule(0, -56.0, 0.3, -62.4, 3.4, 3.1, skinShade(p, 0));
        woundRing(p, 0.3, -62.8, 3.3, 1.5, KIND, 5);
        p.ellipse(1.6, -62.6, 0.75, 0.5, INK); // the windpipe
        neckNub(p, -0.5, -63.0, 1.8, f.frame, KIND);
        if (f.detail >= 1) {
          // flaps of skin hanging from the cut
          p.chain([[-3.0, -62.2], [-3.4, -60.4], [-3.0, -59.0]], 0.65, 0.35, skinShade(p, 0));
          p.chain([[3.2, -62.0], [3.6, -60.6]], 0.55, 0.3, skinShade(p, -1));
        }
        stain(p, [[-1.0, -60.0], [-1.4, -56.6], [-1.0, -52.0], [-1.5, -48.4]], 0.7, KIND, 3);
        stain(p, [[1.2, -60.0], [1.8, -57.2]], 0.45, KIND, 4);
        drip(p, -1.5, -48.4, 2.6, f.frame, KIND, 6);
      } else {
        p.with({ pivot: [0, -58], angle: pose.head }, () => head(p, f, pose, gouged));
      }
    });
  });
}

function armStump(p: Painter, f: FrameCtx): void {
  const [sx, sy] = SH_R;
  skinBall(p, sx, sy, 2.4, 2.2, -1, 0.1);
  // a ragged stub of the upper arm, the cut facing us: raw ring, white bone, fresh blood down the flank
  p.capsule(sx, sy, sx + 2.0, sy + 3.0, 1.9, 1.8, skinShade(p, -1));
  woundRing(p, sx + 2.1, sy + 3.2, 2.0, 1.5, KIND, 7);
  p.sphere(sx + 2.0, sy + 3.0, 0.75, 0.65, { ramp: 'bone', base: 5, shadow: 2, light: 2, specular: true });
  p.dot(sx + 1.8, sy + 2.8, B[7]!);
  if (f.detail >= 1) p.chain([[sx + 0.6, sy + 4.0], [sx + 0.3, sy + 5.6], [sx + 0.8, sy + 6.6]], 0.55, 0.3, skinShade(p, -1));
  stain(p, [[sx - 0.4, sy + 2.4], [sx - 1.0, sy + 6.0], [sx - 0.6, sy + 10.4], [sx - 1.2, sy + 13.6]], 0.7, KIND, 11);
  drip(p, sx - 1.2, sy + 13.6, 3.0, f.frame, KIND, 2);
  drip(p, sx + 2.4, sy + 3.0, 1.8, f.frame + 3, KIND, 5);
  if (f.detail >= 1) spatter(p, sx + 1, sy + 1, 4.2, f.detail >= 2 ? 7 : 3, KIND, 4);
}

// ---- dead: a heap on the floor ---------------------------------------------------------------------------------

function paintDead(p: Painter, f: FrameCtx): void {
  const df: FrameCtx = { ...f, state: 'dead' };
  const pose: GPose = { breath: 0, lean: 0, head: 0, jaw: 1.4, armL: 0, armR: 0, curl: 1, dx: 0 };
  pool(p, -6, -1.6, 34, 3.8, KIND, 9);
  // a body lying on its side across the floor, face toward us, foreshortened by the low view
  p.with({ pivot: [0, 0], sy: 0.74 }, () => {
    // the arm under it, flung out along the floor, claws curled
    arm(p, df, [-12.6, -2.4], [-20.6, -1.8], [-28.4, -2.6], -1, 1, false);
    // legs: one drawn up, one kicked out
    p.chain([[8.5, -13.4], [18.6, -26.0], [24.6, -9.0]], 2.3, 1.4, skinShade(p, 0));
    skinBall(p, 18.6, -26.0, 2.1, 2.0, 0, 0.15);
    p.chain([[24.6, -9.0], [30.6, -6.2]], 1.2, 0.8, skinShade(p, 0));
    p.chain([[8.5, -8.6], [20.4, -5.6], [32.6, -3.4]], 2.3, 1.2, skinShade(p, -1));
    skinBall(p, 20.4, -5.6, 2.0, 1.9, -1, 0.15);
    p.chain([[32.6, -3.4], [36.4, -2.0]], 1.0, 0.7, skinShade(p, -1));
    // torso and rags, turned on their side
    p.with({ pivot: [0, -45], angle: -Math.PI / 2 + 0.05, dx: -1, dy: 33.5 }, () => {
      torso(p, df, pose);
      loincloth(p, df, pose);
    });
    // the head at the end of it, jaw gaping, eyes dull
    p.with({ pivot: [0, -58], angle: -Math.PI / 2 - 0.12, dx: -14.4, dy: 46.2 }, () => head(p, df, pose, false));
    // the other arm draped over the chest
    arm(p, df, [-12.4, -24.6], [-2.6, -27.4], [7.0, -22.4], 0, 1, true);
  });
  // blood still leaking from the mouth
  stain(p, [[-23.0, -3.4], [-25.4, -1.8], [-28.0, -1.4]], 0.7, KIND, 12);
  if (f.detail >= 1) spatter(p, -20, -6, 8, f.detail >= 2 ? 9 : 4, KIND, 5);
}

// ---- gibs ------------------------------------------------------------------------------------------------------

function paintGib(p: Painter, part: FpGibPart, f: FrameCtx): void {
  if (part === 'head') {
    p.with({ dy: 58 }, () => {
      woundRing(p, 0, -55.4, 2.6, 1.4, KIND, 3);
      const pose: GPose = { breath: 0, lean: 0, head: 0, jaw: 0.4, armL: 0, armR: 0, curl: 1, dx: 0 };
      head(p, f, pose, false);
    });
    return;
  }
  p.with({ dx: -19, dy: 44 }, () => {
    arm(p, f, SH_R, [22.6, -44.0], [25.4, -30.6], 0, 0.8, false);
    woundRing(p, SH_R[0] - 0.4, SH_R[1] - 0.8, 2.2, 1.6, KIND, 4);
    p.sphere(SH_R[0] - 0.4, SH_R[1] - 1.0, 0.9, 0.8, { ramp: 'bone', base: 5, shadow: 2, light: 2, specular: true });
  });
}

export const GHOUL: FpEnemyDef = {
  id: 'ghoul',
  height: 0.74,
  box: [-44, -80, 44, 6],
  frames: (s: FpEnemyState) => (s === 'dead' ? 1 : s === 'hit' ? 8 : 16),
  paint: paintGhoul,
  gibBox: 24,
  paintGib,
};

export { bayer4 };
