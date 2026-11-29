// ghoul, first-person front view on the 3D rig: an emaciated corpse-eater (a gravedigger who got hungry), hunched
// to ~6 heads on splayed bent legs, grey dead skin over ribs and knuckles, a hump of spine behind the thrust-forward
// head, long arms with hooked yellow claws, a distended jaw hanging open on jagged teeth, a bloody mouth and chin,
// milky blind eyes, pointed ears, torn burial rags. Living (if foul): it bleeds fresh red and stumps spurt.
// Clips: idle (chewing crouch), attack = claw rake (coil 300 ms → smear → impact → recovery), cast = howl (head
// thrown back, jaw wide), block = cower behind crossed arms, dodge (a low spring aside), hit, dying.

import { PAL } from '../../../pixel/palette';
import { fbm2, hash3 } from '../../../pixel/prng';
import { tone, type Material } from '../../../pixel/materials';
import { clamp, lerp, type Painter, type Pt, type ShadeFn } from './paint';
import { bloodTones, disembowel, drip, neckNub, pool, spatter, spurt, stain, woundRing } from './gore';
import { CLIP_FRAMES, DYING_LAND, dodgeClip, drawOrdered, landBounce, paintBurn, poseFor, rigFor, type DrawItem } from './figure';
import { add, depth, humanDims, kOf, lerp3, mulv, norm, onFrame, onHead, onTorso, pr, restPose, rot, sub, torsoPt, type Clip, type HPose, type Limb, type Rig, type V3 } from './rig';
import { eyeOf, isMangled, isSevered, partOf, type FpActorPose, type FpBodyState } from './state';
import type { FpEnemyDef, FpGibPart, FrameCtx } from './types';
import { clawSmear } from './weapons';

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

function torso(p: Painter, f: FrameCtx, breath: number): void {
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
    const ys = -54.2 + t * 7.2 + breath * 0.25;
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

function loincloth(p: Painter, f: FrameCtx): void {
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

function arm(p: Painter, f: FrameCtx, shoulder: Pt, elbow: Pt, wrist: Pt, sh: number, curl: number, wraps: boolean, withHand = true): void {
  skinBall(p, shoulder[0], shoulder[1], 2.9, 2.7, sh, 0.1);
  p.capsule(shoulder[0], shoulder[1], elbow[0], elbow[1], 2.25, 1.55, skinShade(p, sh));
  skinBall(p, elbow[0], elbow[1], 1.95, 1.8, sh, 0.1);
  if (f.detail >= 2) {
    // loose skin folds at the elbow
    for (const o of [-0.7, 0.2]) p.line(elbow[0] - 0.9, elbow[1] + o, elbow[0] + 0.6, elbow[1] + o + 0.5, SKIN[1]!);
  }
  p.capsule(elbow[0], elbow[1], wrist[0], wrist[1], 1.75, 1.2, skinShade(p, sh));
  skinBall(p, wrist[0], wrist[1], 1.4, 1.25, sh, 0.1);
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
  if (withHand) hand(p, f, wrist, dir, sh, curl);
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

function head(p: Painter, f: FrameCtx, o: { jaw: number; body: FpBodyState }): void {
  const jaw = 0.8 + o.jaw;
  const torn = !!o.body.jaw;
  // pointed ears, swept back
  for (const k of [-1, 1] as const) {
    p.poly([[k * 4.4, -66.6], [k * 9.6, -70.8], [k * 7.8, -66.2], [k * 5.4, -62.2]], (x, y) => {
      const [u, v] = p.U(x + 0.5, y + 0.5);
      const inner = Math.abs(u) > 5.5 && Math.abs(u) < 7.8 && v > -68.6 + (Math.abs(u) - 5.5) * -0.3 && v < -64.0;
      if (inner && f.detail >= 1) return k < 0 ? F[1]! : F[0]!;
      return skinTone(k < 0 ? 0.3 : -0.4);
    });
  }
  // lower jaw: unhinged, hanging far down; stretched cheeks at the sides of the gape (or torn away)
  if (!torn) p.with({ dy: jaw }, () => {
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
  const mouthBot = torn ? -53.4 : -51.0 + jaw;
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
  // milky eyes (or what a blade left of them)
  for (const id of ['eyeR', 'eyeL'] as const) {
    const e = id === 'eyeR' ? EYE_L : EYE_R;
    const st = eyeOf(o.body, id);
    if (st === 'lost') gougedEye(p, f, jaw, e);
    else {
      milkyEye(p, f, e);
      if (st === 'injured') injuredEye(p, f, e);
    }
  }
  if (torn) tornJaw(p, f);
  if (isMangled(o.body, 'head')) splitScalp(p, f);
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
  if (!torn) {
    drip(p, -1.0, -47.4 + jaw, 2.6, f.frame, KIND, 3, 0.6, true, -20);
    if (f.detail >= 1) stain(p, [[-2.6, -50.2 + jaw], [-2.9, -48.2 + jaw]], 0.45, KIND, 4);
    if (f.detail >= 2) drip(p, 2.2, -48.0 + jaw, 1.6, f.frame + 4, KIND, 7, 0.6, true, -20);
  }
}

/** The lower jaw torn off: the tongue lolls out of the open throat over ragged cheeks, blood pouring off it. */
function tornJaw(p: Painter, f: FrameCtx): void {
  const t = bloodTones(KIND);
  // ragged cheek flaps and the raw underside
  p.region(-5.6, -58.6, 5.6, -50.0, (u, v) => v > -58.4 && v < -53.0 + Math.sin(u * 2.3) * 0.9 + (hash3(Math.floor(u * 2), 1, 3) % 3) * 0.5 && Math.abs(u) < 5.2 - (v + 58) * 0.2, (x, y, u, v) => {
    if (Math.abs(u) < 2.6 && v < -55.5) return INK; // the throat
    return hash3(x, y, 5) % 4 === 0 ? t.light : v > -54.5 ? t.dark : t.mid;
  });
  // the tongue hanging out, swinging a little
  const sw = Math.sin((f.frame / Math.max(1, f.frames)) * Math.PI * 4) * 0.4;
  p.chain([[0, -55.6], [0.3 + sw * 0.5, -52.4], [-0.2 + sw, -49.2], [0.4 + sw * 1.4, -46.8]], 1.5, 0.9, (s, _t, x, y) => (s > 0.4 ? (hash3(x, y, 2) % 3 ? F[3]! : t.light) : s > -0.3 ? F[2]! : t.dark));
  // strips of flesh and a white splinter of the broken jaw
  p.chain([[-4.4, -53.6], [-4.8, -51.0], [-4.3, -49.4]], 0.6, 0.3, (s) => (s > 0.2 ? F[2]! : t.dark));
  p.capsule(3.8, -54.0, 4.6, -51.8, 0.5, 0.3, { ramp: 'bone', base: 5, shadow: 2, light: 1 });
  p.dot(4.6, -51.8, B[7]!);
  drip(p, 0.4 + sw * 1.4, -46.4, 3.2, f.frame, KIND, 13, 0.6, true, -20);
  drip(p, -3.6, -51.0, 2.2, f.frame + 3, KIND, 14, 0.6, true, -20);
}

/** A split scalp: a gash across the dome, the white of the skull in it, blood sheeting down over the brow. */
function splitScalp(p: Painter, f: FrameCtx): void {
  const t = bloodTones(KIND);
  p.region(-5, -72.4, 4, -66.0, (u, v) => Math.abs(v - (-69.6 + u * 0.35)) < 0.9 - Math.abs(u) * 0.08, (x, y, u, v) => {
    const c = -69.6 + u * 0.35;
    if (Math.abs(v - c) < 0.3 && hash3(x, y, 9) % 3) return B[5]!;
    return hash3(x, y, 4) % 3 ? t.dark : t.mid;
  });
  stain(p, [[-2.6, -69.4], [-3.0, -66.8], [-2.6, -64.6]], 0.7, KIND, 21);
  stain(p, [[1.4, -68.6], [1.8, -66.0]], 0.5, KIND, 22);
  drip(p, -2.6, -64.6, 1.6, f.frame + 1, KIND, 23, 0.6, true, -20);
}

/** A slashed eye: the lids swollen shut, purple-black, a tear of blood. */
function injuredEye(p: Painter, f: FrameCtx, e: Pt): void {
  const t = bloodTones(KIND);
  const k = e[0] < 0 ? 1 : -1;
  p.ellipse(e[0], e[1] + 0.2, 1.9, 1.3, (x, y, nx, ny) => (ny < -0.3 ? PAL.violet[3]! : nx * k > 0.2 ? PAL.violet[2]! : hash3(x, y, 1) % 3 ? PAL.violet[4]! : PAL.violet[3]!));
  p.line(e[0] - 1.4, e[1] + 0.3, e[0] + 1.4, e[1] + 0.2, t.dark);
  stain(p, [[e[0] + k * 0.3, e[1] + 1.0], [e[0] + k * 0.1, e[1] + 3.4], [e[0] + k * 0.4, e[1] + 5.0]], 0.4, KIND, 25);
  void f;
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
  if (f.pose !== 'dead') p.glow(() => p.dot(e[0] + k * 0.2 - 0.3, e[1] + 0.2, f.detail >= 2 ? PAL.teal[7]! : PAL.steel[8]!));
}

function gougedEye(p: Painter, f: FrameCtx, jaw: number, e: Pt): void {
  const t = bloodTones(KIND);
  // a torn, empty socket brimming with blood
  p.ellipse(e[0], e[1] + 0.1, 1.95, 1.5, (x, y, nx, ny) => (nx * nx + ny * ny > 0.65 ? t.rim : ny > 0.1 ? (hash3(x, y, 2) % 3 ? t.mid : t.light) : INK));
  p.dot(e[0] - 0.6, e[1] + 0.4, t.wet);
  // running down the cheek and into the open mouth
  stain(p, [[e[0] - 0.4, e[1] + 1.2], [e[0] - 0.9, e[1] + 3.4], [e[0] - 0.7, e[1] + 5.2], [e[0] - 1.2, e[1] + 7.6]], 0.55, KIND, 5);
  if (f.detail >= 1) stain(p, [[e[0] + 0.8, e[1] + 1.2], [e[0] + 1.1, e[1] + 3.0]], 0.35, KIND, 6);
  spatter(p, e[0], e[1] - 1.6, 2.4, f.detail >= 2 ? 5 : 2, KIND, 8);
  drip(p, e[0] - 1.2, e[1] + 7.6, 1.6 + jaw * 0.2, f.frame + 2, KIND, 2, 0.6, true, -20);
}

// ---- rig, poses and clips ------------------------------------------------------------------------------------------

/** Unbent it would stand 0.86; hunched on bent legs it reads ~6 heads at 0.74. Long arms, big hands. */
export const GHOUL_DIMS = humanDims(86, 7, {});
const D = { ...GHOUL_DIMS, upperArm: GHOUL_DIMS.upperArm * 1.12, foreArm: GHOUL_DIMS.foreArm * 1.18, stance: GHOUL_DIMS.stance * 1.5 };
const H = D.head;

/** Old front-view torso (hips −35.5, shoulders ±13.6 at −56.4) → rest coordinates. */
const TORSO_MAP: [number, number, number, number, number, number] = (() => {
  const sy = (D.shoulderY - D.hipY) / 20.9;
  const sx = (D.shoulderW / 13.6) * 1.12;
  return [sx, 0, 0, sy, 0, -D.hipY + 35.5 * sy];
})();
/** Old head (crown −72, eyes −62.7) → rest head coordinates. */
const HEAD_MAP: [number, number, number, number, number, number] = (() => {
  const sc = H / 15.5;
  const eyeY = -(D.height - H * 0.45);
  return [sc, 0, 0, sc, 0, eyeY + 62.7 * sc];
})();

/** aux[0] = finger curl */
function idle(frame: number, n: number): HPose {
  const ph = (frame / n) * Math.PI * 2;
  const breath = Math.sin(ph);
  const chew = [0, 0.3, 0.7, 1.0, 1.1, 0.8, 0.4, 0.1][Math.floor(frame / 2) % 8]!;
  const p = restPose(D, [0]);
  return {
    ...p,
    pelvis: [0, 9 + (breath > 0.3 ? 0.7 : breath < -0.3 ? 0 : 0.35), -2],
    pitch: 0.26,
    lean: Math.sin(ph) * 0.015,
    head: [Math.sin(ph + 0.7) * 0.04, -0.42, 0],
    jaw: chew,
    breath: breath > 0 ? 0.8 : 0.2,
    kneeOut: 1.1,
    // right claw (screen left) raised, elbow out, claws spread toward us; left hangs by the knee
    handR: [-H * 0.25, H * 1.75, H * 1.7 + Math.sin(ph + 0.3) * 0.4],
    poleR: [-1, 0.1, -0.5],
    handL: [H * 0.75, H * 2.6 + Math.sin(ph + 1.9) * 0.4, H * 1.0],
    poleL: [1, 0, -0.6],
    gripR: frame % 16 < 9 ? 0.45 : 0.85,
    gripL: frame % 16 < 9 ? 0.2 : 0.7,
    footR: [-D.stance, -D.ankleH, H * 0.2],
    footL: [D.stance, -D.ankleH, 0],
  };
}

const ATTACK: Clip = {
  frames: CLIP_FRAMES.attack,
  loop: false,
  impact: 6,
  keys: [
    [0, {}],
    // coil: sinks low, the right claw drawn up and back past the ear, jaw wide; held
    [2, { pelvis: [-2, 13, -5], pitch: 0.3, twist: 0.35, lean: -0.08, head: [0, -0.55, -0.1], jaw: 1.6, handR: [-H * 0.9, -H * 0.9, -H * 0.4], poleR: [-1, 0.3, 0], gripR: 0.2 }, 'out'],
    [4, { pelvis: [-2, 13.5, -5.5], pitch: 0.3, twist: 0.38, lean: -0.09, head: [0, -0.58, -0.1], jaw: 1.7, handR: [-H * 0.95, -H * 1.0, -H * 0.5], poleR: [-1, 0.3, 0], gripR: 0.15 }, 'lin'],
    // the rake: down and across at the camera
    [5, { pelvis: [2, 8, 6], pitch: 0.55, twist: -0.1, lean: 0.04, head: [0.05, -0.35, 0.1], jaw: 1.2, handR: [H * 0.6, H * 0.9, H * 2.6], poleR: [-1, -0.2, 0], gripR: 0.5 }, 'in'],
    [6, { pelvis: [3, 9, 8], pitch: 0.5, twist: -0.3, lean: 0.08, head: [0.08, -0.3, 0.15], jaw: 1.0, handR: [H * 1.0, H * 1.6, H * 2.4], poleR: [-1, 0.2, -0.2], gripR: 0.9 }, 'out'],
    [7, { pelvis: [3, 9.2, 8], pitch: 0.52, twist: -0.32, lean: 0.08, head: [0.08, -0.3, 0.15], jaw: 0.9, handR: [H * 1.1, H * 1.75, H * 2.3], poleR: [-1, 0.2, -0.2], gripR: 0.95 }, 'lin'],
    [8, { pelvis: [2, 9, 6], pitch: 0.45, twist: -0.4, lean: 0.07, head: [0.06, -0.35, 0.1], jaw: 0.6, handR: [H * 1.5, H * 2.4, H * 1.5], poleR: [-1, 0, 0], gripR: 1 }, 'out'],
    [11, { pelvis: [-0.5, 9.4, -2.5], twist: 0.05 }, 'io'],
    [13, {}, 'io'],
  ],
};

/** cast = the howl: rears up, head thrown back, jaw unhinged, arms flung wide. */
const HOWL: Clip = {
  frames: CLIP_FRAMES.cast,
  loop: false,
  release: 5,
  keys: [
    [0, {}],
    [2, { pelvis: [0, 12, -3], pitch: 0.55, head: [0, 0.2, 0], jaw: 0.3, handR: [-H * 0.3, H * 1.6, H * 1.2], handL: [H * 0.3, H * 1.6, H * 1.2] }, 'out'],
    [4, { pelvis: [0, 12.5, -3.5], pitch: 0.58, head: [0, 0.25, 0], jaw: 0.2, handR: [-H * 0.3, H * 1.55, H * 1.1], handL: [H * 0.3, H * 1.55, H * 1.1] }, 'lin'],
    [5, { pelvis: [0, 4, -2], pitch: 0.05, head: [0, -0.75, 0], jaw: 2.4, handR: [-H * 2.0, -H * 0.2, H * 0.6], poleR: [-0.4, 1, 0], handL: [H * 2.0, -H * 0.2, H * 0.6], poleL: [0.4, 1, 0], gripR: 0, gripL: 0 }, 'in'],
    [9, { pelvis: [0, 4.4, -2], pitch: 0.07, head: [0.04, -0.72, 0], jaw: 2.3, handR: [-H * 2.0, -H * 0.1, H * 0.6], poleR: [-0.4, 1, 0], handL: [H * 2.0, -H * 0.1, H * 0.6], poleL: [0.4, 1, 0], gripR: 0.1, gripL: 0.1 }, 'lin'],
    [13, {}, 'io'],
  ],
};

const BLOCK: Clip = {
  frames: CLIP_FRAMES.block,
  loop: false,
  impact: 3,
  keys: [
    [0, {}],
    [2, { pelvis: [0, 14, -4], pitch: 0.55, head: [0, 0.15, 0], jaw: 0.4, handR: [H * 0.9, H * 0.4, H * 1.6], poleR: [-1, 0.6, 0], handL: [-H * 0.9, H * 0.2, H * 1.7], poleL: [1, 0.6, 0], gripR: 1, gripL: 1 }, 'out'],
    [3, { pelvis: [-1.5, 14.5, -6.5], pitch: 0.45, lean: -0.05, head: [-0.05, 0.25, 0], jaw: 1.2, handR: [H * 0.85, H * 0.35, H * 1.3], poleR: [-1, 0.6, 0], handL: [-H * 0.85, H * 0.15, H * 1.4], poleL: [1, 0.6, 0], gripR: 1, gripL: 1 }, 'out'],
    [7, { pelvis: [0, 14, -4.5], pitch: 0.55, head: [0, 0.15, 0], jaw: 0.4, handR: [H * 0.9, H * 0.4, H * 1.6], poleR: [-1, 0.6, 0], handL: [-H * 0.9, H * 0.2, H * 1.7], poleL: [1, 0.6, 0], gripR: 1, gripL: 1 }, 'io'],
    [9, {}, 'io'],
  ],
};

const CLIPS: Partial<Record<FpActorPose, Clip>> = { attack: ATTACK, cast: HOWL, block: BLOCK, dodge: dodgeClip(D, 1) };

// ---- part painters on the rig --------------------------------------------------------------------------------------

function ghoulLeg(p: Painter, f: FrameCtx, r: Rig, l: Limb, side: -1 | 1, cond: 'ok' | 'mangled' | 'severed'): void {
  const sh = 0;
  const R = (v: number) => v * (H / 12);
  if (cond === 'severed') {
    // a ragged thigh stump: the raw face toward us, white femur, an arterial pulse
    const end = lerp3(l.a, l.b, 0.42);
    const [ax, ay] = pr(r, l.a);
    const [ex, ey] = pr(r, end);
    p.capsule(ax, ay, ex, ey, R(2.6), R(2.3), skinShade(p, sh));
    woundRing(p, ex, ey + R(0.6), R(2.4), R(1.3), KIND, 3 + side);
    p.sphere(ex, ey + R(0.3), R(0.8), R(0.7), { ramp: 'bone', base: 5, shadow: 2, light: 2, specular: true });
    spurt(p, ex, ey + R(1), side * 1.2, 0.4, f.frame, KIND, f.body.bleed ? 1.2 : 0.8, 5 + side);
    drip(p, ex - R(0.8), ey + R(1.6), 2.2, f.frame + 2, KIND, 8 + side, 0.6, true, 0);
    return;
  }
  const [hx, hy] = pr(r, l.a);
  const [kx, ky] = pr(r, l.b);
  const [ax, ay] = pr(r, l.c);
  const kk = kOf(r, l.b);
  const mid: Pt = [lerp(hx, kx, 0.55), lerp(hy, ky, 0.55) - 1.0];
  p.chain([[hx, hy], mid, [kx, ky]], R(3.3) * kk, R(2.2) * kk, skinShade(p, sh));
  p.chain([[kx, ky], [lerp(kx, ax, 0.35) - side * 0.6, lerp(ky, ay, 0.35)], [ax, ay]], R(2.3) * kk, R(1.35), skinShade(p, sh));
  if (p.detail >= 2) p.line(kx + side * 0.6, ky + 2, ax + side * 0.3, ay - 2, SKIN[5]!);
  skinBall(p, kx, ky - 0.4, R(2.9) * kk, R(2.7) * kk, sh, 0.15);
  if (p.detail >= 2) p.dot(kx - 0.8, ky - 1.4, SKIN[6]!);
  // ankle knob and a long splayed foot, toes clawing at the floor toward us
  skinBall(p, ax, ay + 0.8, R(1.7), R(1.5), sh);
  const toes = p.detail >= 2 ? [-1.5, -0.5, 0.5, 1.5] : p.detail === 1 ? [-1.2, 0, 1.2] : [-1, 1];
  for (const o of toes) {
    const t0: V3 = add(l.c, [o * R(0.8), D.ankleH * 0.6, R(1)]);
    const t1: V3 = add(l.c, [side * R(1.4) + o * R(1.7), D.ankleH * 0.92, R(6)]);
    const [x0, y0] = pr(r, t0);
    const [x1, y1] = pr(r, t1);
    p.capsule(x0, y0, x1, y1, R(0.78), R(0.55), skinShade(p, sh));
    if (p.detail >= 1) p.dot(x1, y1 + 0.5, B[2]!);
  }
  if (cond === 'mangled') {
    // the shin hacked open to the bone, bleeding down over the foot
    const c = lerp3(l.b, l.c, 0.45);
    const [cx, cy] = pr(r, c);
    woundRing(p, cx, cy, R(1.6), R(2.4), KIND, 7 + side);
    p.capsule(cx - R(0.2), cy - R(1.4), cx + R(0.2), cy + R(1.2), R(0.4), R(0.4), { ramp: 'bone', base: 5, shadow: 2, light: 1 });
    stain(p, [[cx, cy + R(2)], [cx - R(0.3), cy + R(6)], [cx + R(0.2), cy + R(9)]], R(0.6), KIND, 4 + side);
    drip(p, cx + R(0.2), cy + R(9), 2.0, f.frame + 2, KIND, 4 + side, 0.6, true, 0);
  }
}

/** The arm on the rig (or its stump): projected joints into the old arm painter. */
function ghoulArm(p: Painter, f: FrameCtx, r: Rig, l: Limb, side: -1 | 1, cond: 'ok' | 'mangled' | 'severed', curl: number): void {
  const sh = side > 0 ? -1 : 0;
  const R = (v: number) => v * (H / 12);
  const s2 = pr(r, l.a);
  const e2 = pr(r, l.b);
  if (cond === 'severed') {
    skinBall(p, s2[0], s2[1], R(2.4), R(2.2), sh, 0.1);
    const cut: Pt = [s2[0] + side * R(1.8), s2[1] + R(3.0)];
    p.capsule(s2[0], s2[1], cut[0], cut[1], R(1.9), R(1.8), skinShade(p, sh));
    woundRing(p, cut[0] + side * R(0.2), cut[1] + R(0.3), R(2.0), R(1.5), KIND, 7);
    p.sphere(cut[0], cut[1], R(0.75), R(0.65), { ramp: 'bone', base: 5, shadow: 2, light: 2, specular: true });
    p.dot(cut[0] - 0.2, cut[1] - 0.2, B[7]!);
    spurt(p, cut[0], cut[1] + R(0.4), side * 1.4, 0.2, f.frame, KIND, f.body.bleed ? 1.25 : 0.9, 3 + side);
    stain(p, [[s2[0] - side * R(0.4), s2[1] + R(2.4)], [s2[0] - side * R(1.0), s2[1] + R(6.0)], [s2[0] - side * R(0.6), s2[1] + R(10.4)]], R(0.7), KIND, 11);
    drip(p, s2[0] - side * R(0.6), s2[1] + R(10.4), 3.0, f.frame, KIND, 2, 0.6, true, 0);
    return;
  }
  if (cond === 'mangled') {
    // broken at the forearm: bone through the skin, the hand dangling, blood running off the fingers
    const mid = lerp3(l.b, l.c, 0.45);
    const hang = add(mid, [side * R(2), R(10), R(1)]);
    const m2 = pr(r, mid);
    const h2 = pr(r, hang);
    arm(p, f, s2, e2, m2, sh, 1, side < 0, false);
    p.capsule(m2[0], m2[1], h2[0], h2[1], R(1.2), R(0.95), skinShade(p, sh - 1));
    woundRing(p, m2[0], m2[1], R(1.5), R(1.1), KIND, 9);
    p.capsule(m2[0], m2[1], m2[0] - side * R(1.2), m2[1] - R(2.4), R(0.45), R(0.3), { ramp: 'bone', base: 5, shadow: 2, light: 2, specular: true });
    p.dot(m2[0] - side * R(1.2), m2[1] - R(2.4), B[7]!);
    hand(p, f, h2, [side * 0.2, 1], sh, 1);
    drip(p, h2[0], h2[1] + R(6), 2.4, f.frame + 1, KIND, 5 + side, 0.6, true, 0);
    return;
  }
  arm(p, f, s2, e2, pr(r, l.c), sh, curl, side < 0, true);
}

function paintGhoul(p: Painter, f: FrameCtx): void {
  if (f.pose === 'dead' || (f.pose === 'dying' && f.frame >= DYING_LAND)) {
    p.with({ dy: -landBounce(f.frame) }, () => paintDead(p, f));
    return;
  }
  const pose = poseFor(D, f, idle, CLIPS);
  const r = rigFor(D, pose, f);
  const body = f.body;
  const items: DrawItem[] = [];
  const onT = (fn: () => void) => onTorso(p, r, () => p.withMatrix(TORSO_MAP, fn));
  for (const side of [-1, 1] as const) {
    const id = side < 0 ? 'legR' : 'legL';
    const l = side < 0 ? r.legR : r.legL;
    items.push({ z: depth(l.a, l.b) - 6, draw: () => ghoulLeg(p, f, r, l, side, partOf(body, id)) });
  }
  const headless = isSevered(body, 'head');
  items.push({ z: -2, draw: () => onT(() => {
    hump(p, f, headless);
    torso(p, f, pose.breath);
    loincloth(p, f);
    if (isMangled(body, 'torso')) disembowel(p, 0.5, -44.5, 7.5, f.frame, KIND, 3);
    if (partOf(body, 'armL') !== 'severed') shroudStrip(p, f);
  }) });
  for (const side of [-1, 1] as const) {
    const id = side < 0 ? 'armR' : 'armL';
    const l = side < 0 ? r.armR : r.armL;
    const cond = partOf(body, id);
    items.push({ z: depth(l.b, l.c) + 1, shadow: cond !== 'severed', draw: () => ghoulArm(p, f, r, l, side, cond, side < 0 ? pose.gripR : pose.gripL) });
  }
  if (f.pose === 'attack' && (f.frame === 5 || f.frame === 6) && partOf(body, 'armR') === 'ok') {
    const prev = rigFor(D, poseFor(D, { ...f, frame: f.frame - 1 }, idle, CLIPS), f);
    const a = pr(prev, add(prev.armR.c, mulv(prev.armR.dir, H * 0.6)));
    const b = pr(r, add(r.armR.c, mulv(r.armR.dir, H * 0.6)));
    items.push({ z: 60, draw: () => clawSmear(p, a, b, -H * 0.5, H * 0.32 * kOf(r, r.armR.c), 4) });
  }
  if (headless) {
    items.push({ z: depth(r.neck) + 1, draw: () => onT(() => {
      p.capsule(0, -56.0, 0.3, -62.4, 3.4, 3.1, skinShade(p, 0));
      woundRing(p, 0.3, -62.8, 3.3, 1.5, KIND, 5);
      p.ellipse(1.6, -62.6, 0.75, 0.5, INK);
      neckNub(p, -0.5, -63.0, 1.8, f.frame, KIND);
      spurt(p, 0.6, -63.4, 0.3, -1.6, f.frame, KIND, f.body.bleed ? 1.3 : 1, 9);
      if (f.detail >= 1) {
        p.chain([[-3.0, -62.2], [-3.4, -60.4], [-3.0, -59.0]], 0.65, 0.35, skinShade(p, 0));
        p.chain([[3.2, -62.0], [3.6, -60.6]], 0.55, 0.3, skinShade(p, -1));
      }
      stain(p, [[-1.0, -60.0], [-1.4, -56.6], [-1.0, -52.0], [-1.5, -48.4]], 0.7, KIND, 3);
      drip(p, -1.5, -48.4, 2.6, f.frame, KIND, 6, 0.6, true, -20);
    }) });
  } else {
    items.push({ z: depth(r.neck) + 3, shadow: true, draw: () => onHead(p, r, () => p.withMatrix(HEAD_MAP, () => head(p, f, { jaw: pose.jaw, body }))) });
  }
  drawOrdered(p, items);
  paintBurn(p, f, GHOUL.box);
}

// ---- dead: a heap on the floor ---------------------------------------------------------------------------------------

function paintDead(p: Painter, f: FrameCtx): void {
  const df: FrameCtx = { ...f, pose: 'dead' };
  const body = f.body;
  pool(p, -6, -1.6, 34, 3.8, KIND, 9);
  p.with({ pivot: [0, 0], sy: 0.74 }, () => {
    if (!isSevered(body, 'armR')) arm(p, df, [-12.6, -2.4], [-20.6, -1.8], [-28.4, -2.6], -1, 1, false, true);
    if (!isSevered(body, 'legL')) {
      p.chain([[8.5, -13.4], [18.6, -26.0], [24.6, -9.0]], 2.3, 1.4, skinShade(p, 0));
      skinBall(p, 18.6, -26.0, 2.1, 2.0, 0, 0.15);
      p.chain([[24.6, -9.0], [30.6, -6.2]], 1.2, 0.8, skinShade(p, 0));
    }
    if (!isSevered(body, 'legR')) {
      p.chain([[8.5, -8.6], [20.4, -5.6], [32.6, -3.4]], 2.3, 1.2, skinShade(p, -1));
      skinBall(p, 20.4, -5.6, 2.0, 1.9, -1, 0.15);
      p.chain([[32.6, -3.4], [36.4, -2.0]], 1.0, 0.7, skinShade(p, -1));
    }
    p.with({ pivot: [0, -45], angle: -Math.PI / 2 + 0.05, dx: -1, dy: 33.5 }, () => {
      torso(p, df, 0);
      if (isMangled(body, 'torso')) disembowel(p, 0, -41.5, 5.5, 0, KIND, 3);
      loincloth(p, df);
    });
    if (!isSevered(body, 'head')) p.with({ pivot: [0, -58], angle: -Math.PI / 2 - 0.12, dx: -14.4, dy: 46.2 }, () => head(p, df, { jaw: 1.4, body }));
    if (!isSevered(body, 'armL')) arm(p, df, [-12.4, -24.6], [-2.6, -27.4], [7.0, -22.4], 0, 1, true, true);
  });
  stain(p, [[-23.0, -3.4], [-25.4, -1.8], [-28.0, -1.4]], 0.7, KIND, 12);
  if (f.detail >= 1) spatter(p, -20, -6, 8, f.detail >= 2 ? 9 : 4, KIND, 5);
  paintBurn(p, f, GHOUL.box);
}

// ---- gibs --------------------------------------------------------------------------------------------------------------

function paintGib(p: Painter, part: FpGibPart, f: FrameCtx): void {
  if (part === 'head' || part === 'jaw') {
    p.with({ dy: 58 * 0.8, sx: 0.8, sy: 0.8 }, () => {
      woundRing(p, 0, -55.4, 2.6, 1.4, KIND, 3);
      head(p, f, { jaw: 0.4, body: part === 'jaw' ? {} : {} });
    });
    return;
  }
  if (part === 'leg') {
    p.with({ dy: 16 }, () => {
      p.chain([[0, -34], [-1.5, -20], [0, -18]], 2.4, 1.7, skinShade(p, 0));
      skinBall(p, 0, -18.4, 2.2, 2.1, 0, 0.15);
      p.chain([[0, -18], [0.6, -8], [0, -2]], 1.7, 1.0, skinShade(p, 0));
      p.capsule(0, -1, 4, 0.5, 0.9, 0.6, skinShade(p, 0));
      woundRing(p, 0, -34.6, 2.4, 1.3, KIND, 4);
      p.sphere(0, -34.6, 0.8, 0.7, { ramp: 'bone', base: 5, shadow: 2, light: 2, specular: true });
    });
    return;
  }
  p.with({ dx: -19, dy: 44 }, () => {
    arm(p, f, SH_R, [22.6, -44.0], [25.4, -30.6], 0, 0.8, false, true);
    woundRing(p, SH_R[0] - 0.4, SH_R[1] - 0.8, 2.2, 1.6, KIND, 4);
    p.sphere(SH_R[0] - 0.4, SH_R[1] - 1.0, 0.9, 0.8, { ramp: 'bone', base: 5, shadow: 2, light: 2, specular: true });
  });
}

export const GHOUL: FpEnemyDef = {
  id: 'ghoul',
  height: 0.74,
  blood: 'fresh',
  box: [-62, -96, 62, 12],
  frames: (s) => CLIP_FRAMES[s],
  impact: (s) => (s === 'attack' ? ATTACK.impact : s === 'block' ? BLOCK.impact : undefined),
  release: (s) => (s === 'cast' ? HOWL.release : undefined),
  paint: paintGhoul,
  gibBox: 26,
  gibs: ['head', 'arm', 'leg'],
  paintGib,
  contact: 22,
};

export { clamp, fbm2, tone, type Material, bloodTones, eyeOf, mulv, norm, onFrame, rot, sub, torsoPt, kOf, type FpBodyState };
