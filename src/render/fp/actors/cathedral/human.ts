// The humanoid kit of the cathedral cast: faces, hands, arms, legs, trunks and robes drawn on the rig's joints,
// plus the paint pipeline that orders them (back → far arm → legs → skirt → trunk → head → near arms) and swaps
// any part the sim has destroyed for its gore (stumps, limp broken arms, a neck stump, an opened belly).

import { noise3 } from '../../../pixel/prng';
import type { Frame } from './def';
import * as gore from './gore';
import { K, M } from './mats';
import { add, along, dir, lerp, mix2, type Mat, type Painter, type Pt } from './paint';
import type { Limb, Pose, Skel } from './rig';
import type { Gore } from './state';

export interface HeadMarks {
  /** eye centres (index 0 = the creature's right = screen left) and radius */
  eyes: [Pt, Pt];
  er: number;
  /** mouth centre, half width, height unit for the jaw */
  mouth: Pt;
  mw: number;
  mh: number;
}

/** Head centre, height and half width (after the bow scale). */
export function headBox(sk: Skel): { x: number; y: number; hd: number; hw: number } {
  return { x: sk.head[0], y: sk.head[1], hd: sk.b.head * sk.hs, hw: sk.b.headW * sk.hs };
}

export interface FaceOpts {
  skin: Mat;
  /** hollow cheeks 0..1 */
  gaunt?: number;
  eyes?: 'wild' | 'glow' | 'sunken' | 'dead' | 'none';
  /** emissive eye colour for 'glow' */
  glow?: number;
  mouth?: 'grim' | 'snarl' | 'fangs' | 'slack' | 'scream';
  /** blood smeared round the mouth and chin */
  bloodMouth?: boolean;
  hair?: Mat;
  hairStyle?: 'none' | 'long' | 'wild' | 'crown';
  ears?: boolean;
  /** wrinkles / age lines 0..1 */
  age?: number;
  /** bleeding tears from both eyes */
  tears?: boolean;
  /** lower face hidden (masks, veils): no mouth */
  noMouth?: boolean;
  /** shadow over the upper face (hoods): ramp steps */
  hoodShade?: number;
}

/**
 * A face in front / slight three-quarter view, lit from the upper left: an egg of a skull, deep sockets, brow
 * and cheekbone planes, nose wedge, lips. Returns where the eyes and mouth are for the gore.
 */
export function face(p: Painter, sk: Skel, f: Frame, o: FaceOpts): HeadMarks {
  const { x, y, hd, hw } = headBox(sk);
  const sk2 = o.skin;
  const fx = x + sk.face * hw * 0.32;
  const nod = sk.nod * hd * 0.08;
  const eyeY = y + hd * 0.04 + nod;
  const eyeDX = hw * 0.43;
  const er = Math.max(hw * 0.2, 0.7 * p.px);
  const mouthY = y + hd * 0.33 + nod * 0.6;
  const jaw = sk.jaw;
  const det = f.detail;
  // hair behind the head
  if (o.hair && (o.hairStyle === 'long' || o.hairStyle === 'wild')) {
    // two curtains of hair beside the face, falling behind the shoulders (the neck stays in front)
    const cx = p.P(x, y)[0];
    const half = hw * 0.8 * p.s;
    const below = p.P(x, y + hd * 0.12)[1];
    p.clipped((px, py) => py < below || Math.abs(px + 0.5 - cx) > half, () => p.cloth(o.hair!, [
      [x - hw * 1.15, y - hd * 0.3],
      [x - hw * 1.3, y + hd * 0.9],
      [x - hw * 0.4, y + hd * 0.75],
      [x + hw * 0.4, y + hd * 0.75],
      [x + hw * 1.3, y + hd * 0.9],
      [x + hw * 1.15, y - hd * 0.3],
    ], { folds: 5, depth: 0.6, mid: 2 }));
  }
  // ears
  if (o.ears !== false) {
    for (const s of [-1, 1]) p.ball(sk2, x + s * hw * 0.98, eyeY + hd * 0.05, hw * 0.2, hd * 0.12, { mid: 3 });
  }
  // neck shadow line is the trunk's; the skull: egg tapering to the chin
  p.ball(sk2, x, y + hd * 0.02, hw, hd * 0.5, { taper: 0.42 + (o.gaunt ?? 0) * 0.08, mid: 5, flat: 0.15 });
  // jaw open: the chin drops, the mouth becomes a dark hole
  const chinDrop = jaw * hd * 0.18;
  if (chinDrop > 0.2) p.ball(sk2, x, y + hd * 0.38 + chinDrop, hw * 0.55, hd * 0.16, { mid: 4 });
  // temples / cheek hollows (cast shadow planes on the shadow side, gauntness both sides)
  const g = o.gaunt ?? 0.3;
  p.shade([
    [fx + hw * 0.35, eyeY + hd * 0.1],
    [fx + hw * 0.95, eyeY - hd * 0.05],
    [fx + hw * 0.85, y + hd * 0.42],
    [fx + hw * 0.3, y + hd * 0.4],
  ], -1);
  if (g > 0.2) {
    for (const s of [-1, 1]) {
      p.shade([
        [fx + s * hw * 0.35, eyeY + hd * 0.16],
        [fx + s * hw * 0.8, eyeY + hd * 0.12],
        [fx + s * hw * 0.7, mouthY + hd * 0.02],
        [fx + s * hw * 0.38, mouthY - hd * 0.03],
      ], s < 0 ? -1 : -1);
    }
  }
  // brow ridge: lit plane above the sockets
  if (det >= 1) {
    p.line(sk2[5]!, [fx - hw * 0.75, eyeY - hd * 0.12], [fx - hw * 0.15, eyeY - hd * 0.14]);
    p.line(sk2[4]!, [fx + hw * 0.15, eyeY - hd * 0.14], [fx + hw * 0.6, eyeY - hd * 0.12]);
  }
  // sockets
  const eyes: [Pt, Pt] = [
    [fx - eyeDX, eyeY],
    [fx + eyeDX, eyeY],
  ];
  const ek = o.eyes ?? 'wild';
  for (const [i, e] of eyes.entries()) {
    const state = f.gore.eye[i]!;
    p.disc(sk2[1]!, e[0], e[1] + er * 0.1, er * 1.35, er * 0.9);
    p.disc(sk2[0]!, e[0] + er * 0.15, e[1] + er * 0.15, er * 1.0, er * 0.62);
    if (state !== 'intact' || ek === 'none') continue;
    if (ek === 'glow') {
      p.glow(() => {
        p.disc(o.glow ?? K.eyeRed, e[0], e[1], Math.max(er * 0.55, p.px * 0.6), Math.max(er * 0.4, p.px * 0.5));
        p.dot(K.emberHot, e[0] - er * 0.2, e[1] - er * 0.1);
      });
    } else if (ek === 'dead') {
      p.disc(M.linen[4]!, e[0], e[1], er * 0.7, er * 0.38);
    } else {
      // whites, iris, catchlight
      if (det >= 2) p.disc(M.bone[ek === 'wild' ? 5 : 3]!, e[0], e[1], er * 0.85, er * 0.42);
      p.disc(ek === 'sunken' ? K.clot : K.void, e[0] + er * 0.05, e[1], Math.max(p.px * 0.5, er * 0.34), Math.max(p.px * 0.5, er * 0.36));
      if (det >= 2) p.dot(M.bone[6]!, e[0] - er * 0.2, e[1] - er * 0.2);
    }
  }
  // nose: lit bridge on the left, shadow wedge on the right, nostrils
  const nb = eyeY - hd * 0.02;
  const nt = y + hd * 0.24 + nod * 0.6;
  p.fill(sk2[2]!, [
    [fx + hw * 0.02, nb],
    [fx + hw * 0.24, nt],
    [fx + hw * 0.02, nt + hd * 0.02],
  ]);
  if (det >= 1) p.line(sk2[6]!, [fx - hw * 0.06, nb + hd * 0.04], [fx - hw * 0.1, nt - hd * 0.02]);
  p.disc(sk2[1]!, fx + hw * 0.05, nt + hd * 0.035, hw * 0.2, hd * 0.03);
  // cheekbone light
  if (det >= 2) p.line(sk2[6]!, [fx - hw * 0.72, eyeY + hd * 0.1], [fx - hw * 0.45, eyeY + hd * 0.14]);
  // age lines
  if ((o.age ?? 0) > 0 && det >= 2) {
    p.line(sk2[2]!, [fx - hw * 0.3, nt], [fx - hw * 0.42, mouthY + hd * 0.02]);
    p.line(sk2[2]!, [fx + hw * 0.32, nt], [fx + hw * 0.44, mouthY + hd * 0.02]);
    p.line(sk2[3]!, [fx - hw * 0.4, eyeY - hd * 0.2], [fx + hw * 0.4, eyeY - hd * 0.21]);
  }
  // mouth
  const mw = hw * 0.42;
  const mh = hd;
  if (!o.noMouth && !f.gore.jaw) {
    const mk = o.mouth ?? 'grim';
    const open = Math.max(jaw, mk === 'scream' ? 0.8 : mk === 'snarl' ? 0.35 : mk === 'slack' ? 0.25 : 0);
    if (open > 0.1) {
      const oh = hd * 0.06 + open * hd * 0.17;
      p.disc(K.void, fx, mouthY + oh * 0.4, mw * (0.8 + open * 0.2), oh);
      p.disc(K.clot, fx + mw * 0.1, mouthY + oh * 0.75, mw * 0.55, oh * 0.4);
      // teeth
      if (det >= 1) {
        const n = Math.max(2, Math.round(mw * 2 * p.s * 0.5));
        for (let i = 0; i < n; i++) {
          const tx = fx - mw * 0.7 + (i + 0.5) * ((mw * 1.4) / n);
          const fang = (mk === 'fangs' || mk === 'snarl') && (i === 0 || i === n - 1);
          p.stroke(M.bone[i < n / 2 ? 5 : 4]!, Math.max(p.px * 0.45, mw * 0.08), [tx, mouthY - oh * 0.5], [tx, mouthY - oh * 0.5 + (fang ? oh * 0.9 : oh * 0.3)]);
          if (mk === 'fangs' || mk === 'scream') p.stroke(M.bone[3]!, Math.max(p.px * 0.45, mw * 0.07), [tx, mouthY + oh * 1.25], [tx, mouthY + oh * (fang ? 0.45 : 1.0)]);
        }
      }
    } else {
      p.line(sk2[0]!, [fx - mw, mouthY], [fx - mw * 0.3, mouthY + hd * 0.01], [fx + mw * 0.3, mouthY + hd * 0.01], [fx + mw, mouthY - hd * 0.005]);
      if (det >= 2) p.line(sk2[5]!, [fx - mw * 0.5, mouthY + hd * 0.045], [fx + mw * 0.3, mouthY + hd * 0.045]);
    }
    if (o.bloodMouth) {
      p.fill(K.dried, [
        [fx - mw * 1.1, mouthY - hd * 0.01],
        [fx + mw * 1.0, mouthY - hd * 0.02],
        [fx + mw * 0.7, mouthY + hd * 0.1],
        [fx + mw * 0.2, y + hd * 0.48],
        [fx - mw * 0.4, mouthY + hd * 0.09],
      ]);
      gore.trickle(p, [fx - mw * 0.2, mouthY + hd * 0.06], hd * 0.35, { n: 2, spread: mw * 0.6, seed: 17, w: Math.max(0.3 * p.px, mw * 0.12) });
    }
  }
  if (o.tears) {
    for (const [i, e] of eyes.entries()) {
      if (f.gore.eye[i] !== 'intact') continue;
      gore.trickle(p, [e[0] + er * 0.1, e[1] + er * 0.6], hd * 0.45, { n: 1, seed: 30 + i, w: Math.max(0.3 * p.px, er * 0.25) });
    }
  }
  // hair on top
  if (o.hair && o.hairStyle && o.hairStyle !== 'none') {
    const top: Pt[] = [
      [x - hw * 1.08, eyeY - hd * 0.05],
      [x - hw * 0.95, y - hd * 0.38],
      [x - hw * 0.4, y - hd * 0.56],
      [x + hw * 0.45, y - hd * 0.54],
      [x + hw * 1.0, y - hd * 0.34],
      [x + hw * 1.08, eyeY - hd * 0.05],
      [x + hw * 0.7, y - hd * 0.22],
      [x + hw * 0.1, y - hd * 0.3],
      [x - hw * 0.5, y - hd * 0.24],
      [x - hw * 0.85, y - hd * 0.1],
    ];
    if (o.hairStyle === 'crown') {
      // tonsure: bare crown, ring of hair
      p.cloth(o.hair, top.map((q, i) => (i >= 2 && i <= 3 ? ([q[0], q[1] + hd * 0.12] as const) : q)), { folds: 7, depth: 0.5, mid: 3 });
    } else p.cloth(o.hair, top, { folds: 8, depth: 0.7, mid: 3, fan: 0.4 });
  }
  if (o.hoodShade) {
    p.shade([
      [x - hw * 1.2, y - hd * 0.6],
      [x + hw * 1.2, y - hd * 0.6],
      [x + hw * 1.1, eyeY + hd * 0.12],
      [x + hw * 0.4, eyeY + hd * 0.2],
      [x - hw * 0.2, eyeY + hd * 0.08],
      [x - hw * 1.1, eyeY + hd * 0.02],
    ], -o.hoodShade);
  }
  return { eyes, er, mouth: [fx, mouthY], mw, mh };
}

/** Eye and jaw gore on a painted head (after the head's own painter). */
export function headGore(p: Painter, f: Frame, m: HeadMarks, o: { teeth?: Mat; fangs?: boolean } = {}): void {
  for (const [i, e] of m.eyes.entries()) {
    const st = f.gore.eye[i];
    if (st === 'lost') gore.eyeLost(p, e[0], e[1], m.er * 1.05, m.mh * 0.55, i);
    else if (st === 'injured') gore.eyeHurt(p, e[0], e[1], m.er, i);
  }
  if (f.gore.jaw) gore.jawTorn(p, m.mouth, m.mw * 1.25, m.mh * 0.3, o);
}

// ---- hands, arms, legs ----------------------------------------------------------------------------------------

export type HandKind = 'fist' | 'open' | 'claw' | 'grip' | 'limp' | 'talon';

/** A hand from the wrist toward `tip`, `size` = hand length (design units). */
export function hand(p: Painter, wrist: Pt, tip: Pt, size: number, kind: HandKind, skin: Mat, side: number, o: { nails?: Mat; rings?: boolean } = {}): void {
  const d = dir(wrist, tip);
  const palmC = add(wrist, d.dx * size * 0.32, d.dy * size * 0.32);
  const w = size * 0.3;
  const ang = Math.atan2(d.dy, d.dx) - Math.PI / 2;
  if (kind === 'fist' || kind === 'grip') {
    p.ball(skin, palmC[0], palmC[1], w * 1.15, size * 0.36, { rot: ang, mid: 4 });
    // knuckles
    if (p.detail >= 2) {
      for (let i = 0; i < 4; i++) {
        const t = (i / 3 - 0.5) * 1.6;
        const k = add(palmC, d.dx * size * 0.22 + d.nx * t * w, d.dy * size * 0.22 + d.ny * t * w);
        p.dot(skin[i < 2 ? 6 : 5]!, k[0], k[1]);
      }
    }
    // thumb over the fingers
    p.limb(skin, add(palmC, -d.nx * side * w * 0.9, -d.ny * side * w * 0.9), add(palmC, d.dx * size * 0.2 + d.nx * side * w * 0.2, d.dy * size * 0.2 + d.ny * side * w * 0.2), w * 0.36, w * 0.3, { mid: 4 });
    if (o.rings && p.detail >= 1) p.dot(K.eyeGold, palmC[0] + d.dx * size * 0.15, palmC[1] + d.dy * size * 0.15);
    return;
  }
  // palm
  p.ball(skin, palmC[0], palmC[1], w * 1.05, size * 0.3, { rot: ang, mid: 4 });
  const fingers = 4;
  const curl = kind === 'claw' ? 0.6 : kind === 'talon' ? 0.35 : kind === 'limp' ? 0.25 : 0.1;
  const len = size * (kind === 'talon' ? 0.95 : kind === 'claw' ? 0.72 : 0.6);
  for (let i = 0; i < fingers; i++) {
    const t = (i / (fingers - 1) - 0.5) * 2;
    const base = add(palmC, d.dx * size * 0.22 + d.nx * t * w * 0.75, d.dy * size * 0.22 + d.ny * t * w * 0.75);
    const spread = t * (kind === 'open' ? 0.35 : kind === 'claw' || kind === 'talon' ? 0.3 : 0.12);
    const a1 = Math.atan2(d.dy, d.dx) + spread * side;
    const l1 = len * (i === 0 || i === 3 ? 0.82 : 1) * 0.55;
    const k1: Pt = [base[0] + Math.cos(a1) * l1, base[1] + Math.sin(a1) * l1];
    const a2 = a1 + curl * side * (kind === 'talon' ? -1 : 1);
    const l2 = len * (i === 0 || i === 3 ? 0.8 : 1) * 0.5;
    const k2: Pt = [k1[0] + Math.cos(a2) * l2, k1[1] + Math.sin(a2) * l2];
    const fr = w * (kind === 'talon' ? 0.24 : 0.28);
    p.limb(skin, base, k1, fr, fr * 0.9, { mid: 4 });
    p.limb(skin, k1, k2, fr * 0.9, fr * 0.7, { mid: 4 });
    if (o.nails || kind === 'claw' || kind === 'talon') {
      const a3 = a2 + curl * side * 0.8;
      const nl = len * (kind === 'talon' ? 0.55 : 0.3);
      const k3: Pt = [k2[0] + Math.cos(a3) * nl, k2[1] + Math.sin(a3) * nl];
      p.limb(o.nails ?? M.bone, k2, k3, fr * 0.6, fr * 0.15, { mid: 4, gloss: true });
    }
  }
  // thumb
  const tb = add(palmC, -d.nx * side * w * 0.9, -d.ny * side * w * 0.9);
  const tt = add(tb, d.dx * size * 0.35 - d.nx * side * size * 0.18, d.dy * size * 0.35 - d.ny * side * size * 0.18);
  p.limb(skin, tb, tt, w * 0.34, w * 0.24, { mid: 4 });
  if (o.rings && p.detail >= 1) {
    const r = add(palmC, d.dx * size * 0.3 - d.nx * w * 0.3, d.dy * size * 0.3 - d.ny * w * 0.3);
    p.ball(M.gilt, r[0], r[1], w * 0.3, w * 0.22, { mid: 5, gloss: true });
  }
}

export interface ArmLook {
  skin: Mat;
  /** sleeve material (omit for a bare arm) */
  sleeve?: Mat;
  /** sleeve flare at the wrist (bell sleeves), × the wrist radius */
  bell?: number;
  /** bare-arm musculature (deltoid, biceps) */
  bare?: boolean;
  hand?: HandKind;
  nails?: Mat;
  rings?: boolean;
  /** radius multiplier */
  thick?: number;
  /** extra: draw a leather bracer / cuff on the forearm */
  bracer?: Mat;
  /** hand size multiplier */
  handScale?: number;
}

/** A whole arm on the rig, shoulder to fingertips. */
export function arm(p: Painter, sk: Skel, i: 0 | 1, o: ArmLook): void {
  const b = sk.b;
  const side = i === 0 ? -1 : 1;
  const th = o.thick ?? 1;
  const [r0, r1, r2] = b.rArm.map((r) => r * th) as [number, number, number];
  const s = sk.sh[i];
  const e = sk.el[i];
  const w = sk.wr[i];
  const hs = sk.handS[i];
  if (o.bare) {
    // deltoid cap sloping off the shoulder, the upper arm swelling at the biceps, a forearm tapering to the wrist
    p.limb(o.skin, along(s, e, 0.35), e, r0 * 1.12, r1 * 1.0, { mid: 4 });
    p.limb(o.skin, add(s, -side * r0 * 0.5, -r0 * 0.25), along(s, e, 0.45), r0 * 1.2, r0 * 1.0, { mid: 4 });
    p.limb(o.skin, e, w, r1 * 1.08, r2 * hs, { mid: 4 });
    p.limb(o.skin, along(e, w, 0.05), along(e, w, 0.5), r1 * 1.18, r1 * 0.95, { mid: 4 });
    if (p.detail >= 2) {
      // muscle separations: deltoid / biceps, the forearm's ridge
      const d1 = along(s, e, 0.42, side * r0 * 0.5);
      p.line(o.skin[2]!, along(s, e, 0.3, -side * r0 * 0.9), d1);
      p.line(o.skin[6]!, along(e, w, 0.12, -side * r1 * 0.7), along(e, w, 0.45, -side * r1 * 0.6));
      p.line(o.skin[6]!, along(s, e, 0.5, -side * r0 * 0.75), along(s, e, 0.85, -side * r0 * 0.6));
    }
  } else if (o.sleeve) {
    const bell = o.bell ?? 1.3;
    // the shoulder seam sits inside the trunk and below its slope; the sleeve hangs from it
    p.limb(o.sleeve, add(s, -side * r0 * 0.4, r0 * 0.75), e, r0 * 1.45, r1 * 1.6, { mid: 3 });
    // the forearm sleeve flares and hangs: its lower edge droops below the wrist, the opening is dark
    const d = dir(e, w);
    const wr = r2 * bell * 2.1 * hs;
    const droop = Math.max(0, d.dy) * 0.4 + 0.6;
    const lip = add(w, 0, wr * droop * 0.6);
    p.cloth(o.sleeve, [
      add(e, -d.nx * r1 * 1.5, -d.ny * r1 * 1.5),
      add(e, d.nx * r1 * 1.5, d.ny * r1 * 1.5),
      add(lip, d.nx * wr, d.ny * wr + wr * 0.3),
      add(lip, d.dx * wr * 0.3, d.dy * wr * 0.3 + wr * 0.6),
      add(lip, -d.nx * wr, -d.ny * wr + wr * 0.3),
    ], { folds: 2, depth: 0.6, mid: 3, cyl: 0.8 });
  }
  if (o.bracer) {
    const a = along(e, w, 0.45);
    p.limb(o.bracer, a, along(e, w, 0.92), r1 * 1.15, r2 * 1.3 * hs, { mid: 3, gloss: true });
  }
  if (o.sleeve) {
    // dark opening of the cuff, then the hand coming out of it
    const d = dir(e, w);
    const wr = r2 * (o.bell ?? 1.3) * 1.6 * hs;
    p.disc(K.void, w[0] + d.dx * r2 * 0.5, w[1] + d.dy * r2 * 0.5 + r2 * 0.4, wr, wr * 0.55);
  }
  if (!o.bare && !o.sleeve) p.limb(o.skin, e, w, r1, r2, { mid: 4 });
  hand(p, w, sk.hand[i], b.hand * hs * (o.handScale ?? 1), o.hand ?? 'open', o.skin, side, { ...(o.nails ? { nails: o.nails } : {}), ...(o.rings ? { rings: true } : {}) });
}
const dist2 = (a: Pt, b: Pt) => Math.hypot(b[0] - a[0], b[1] - a[1]);

export interface LegLook {
  mat: Mat;
  /** boot / shoe material; 'bare' feet use the skin */
  boot?: Mat;
  skin?: Mat;
  bare?: boolean;
  thick?: number;
}

/** A leg on the rig (hip → knee → ankle → foot). */
export function leg(p: Painter, sk: Skel, i: 0 | 1, o: LegLook): void {
  const b = sk.b;
  const side = i === 0 ? -1 : 1;
  const th = o.thick ?? 1;
  const [r0, r1, r2] = b.rLeg.map((r) => r * th) as [number, number, number];
  const h = sk.hip[i];
  const k = sk.kn[i];
  const a = sk.an[i];
  const hidden = dist2(k, a) < b.shin * 0.4;
  p.limb(o.mat, h, k, r0, r1 * 1.1, { mid: 3 });
  if (!hidden) {
    // calf belly
    const cm = along(k, a, 0.3, side * r1 * 0.15);
    p.limb(o.mat, k, a, r1 * 1.05, r2, { mid: 3 });
    p.ball(o.mat, cm[0], cm[1], r1 * 1.1, dist2(k, a) * 0.28, { mid: 3 });
  }
  p.ball(o.mat, k[0], k[1], r1 * 1.1, r1 * 0.95, { mid: 3 });
  if (hidden) return;
  const foot = o.bare ? o.skin ?? M.skin : o.boot ?? M.leather;
  const fs = sk.footS[i];
  const toe = sk.toe[i];
  p.limb(foot, a, [a[0], a[1] + r2 * 0.9], r2 * 1.15 * fs, r2 * 1.25 * fs, { mid: 3 });
  // the foot points at the camera: a short, wide wedge
  p.ball(foot, toe[0], toe[1] - r2 * 0.25, b.foot * 0.3 * fs, r2 * 0.75 * fs, { mid: 3 });
  if (o.bare && p.detail >= 2) {
    for (let t = 0; t < 4; t++) p.dot(foot[5]!, toe[0] - b.foot * 0.2 * fs + t * b.foot * 0.12 * fs, toe[1] + r2 * 0.25);
  }
}

// ---- trunk and robes --------------------------------------------------------------------------------------------

/** Silhouette of the trunk: neck, shoulders, armpits, waist, hips (design points). */
export function trunk(sk: Skel, o: { neck?: number; chest?: number; waist?: number; hip?: number; shoulderUp?: number } = {}): Pt[] {
  const b = sk.b;
  const pel = sk.pelvis;
  const ch = sk.chest;
  const up = dir(pel, ch);
  const L = up.len;
  const at = (t: number, off: number): Pt => [pel[0] + up.dx * L * t + up.nx * off, pel[1] + up.dy * L * t + up.ny * off];
  const neck = o.neck ?? b.headW * 0.55;
  const chest = o.chest ?? b.chest;
  const waist = o.waist ?? b.waist;
  const hip = o.hip ?? b.hipW;
  const su = o.shoulderUp ?? b.rArm[0] * 0.9;
  const [s0, s1] = sk.sh;
  return [
    add(ch, -neck, -b.neck * 0.15),
    [s0[0] + b.rArm[0] * 0.2, s0[1] - su],
    [s0[0] - b.rArm[0] * 0.6, s0[1] + b.rArm[0] * 0.4],
    at(0.72, -chest),
    at(0.38, -waist),
    at(0.05, -hip),
    at(-0.18, -hip * 0.92),
    at(-0.18, hip * 0.92),
    at(0.05, hip),
    at(0.38, waist),
    at(0.72, chest),
    [s1[0] + b.rArm[0] * 0.6, s1[1] + b.rArm[0] * 0.4],
    [s1[0] - b.rArm[0] * 0.2, s1[1] - su],
    add(ch, neck, -b.neck * 0.15),
  ];
}

/** Point on the trunk axis: t = 0 at the pelvis, 1 at the neck base; `off` across (+ = screen right). */
export function onTrunk(sk: Skel, t: number, off = 0): Pt {
  const up = dir(sk.pelvis, sk.chest);
  const L = up.len;
  return [sk.pelvis[0] + up.dx * L * t + up.nx * off, sk.pelvis[1] + up.dy * L * t + up.ny * off];
}

/** Neck: a cylinder from inside the trunk up under the chin, with the chin's cast shadow on it. */
export function neck(p: Painter, sk: Skel, skin: Mat, r?: number): void {
  const rr = r ?? sk.b.headW * 0.42;
  p.limb(skin, add(sk.chest, 0, sk.b.neck * 0.4), add(sk.chin, 0, -sk.b.head * 0.1), rr, rr * 0.95, { mid: 3 });
  p.shadeDisc(sk.chin[0] + rr * 0.15, sk.chin[1] + rr * 0.2, rr * 1.1, rr * 0.55, -1);
}

/**
 * Anatomy on a bare trunk: collarbones, pectorals, sternum, ribs, abdominals, navel (by detail level).
 * `lean` 0..1 = how starved (ribs show more).
 */
export function anatomy(p: Painter, sk: Skel, skin: Mat, o: { lean?: number; bulk?: number; gut?: boolean; hair?: Mat } = {}): void {
  const b = sk.b;
  const lean = o.lean ?? 0.3;
  const bulk = o.bulk ?? 1;
  const det = p.detail;
  // pectorals: flattened domes with a cast shadow under their lower edge
  for (const s of [-1, 1]) {
    const lo0 = onTrunk(sk, 0.6, s * b.chest * 0.05);
    const lo1 = onTrunk(sk, 0.62, s * b.chest * 0.95);
    p.shade([lo0, lo1, add(lo1, 0, b.chest * 0.18), add(lo0, 0, b.chest * 0.22)], -1);
    const c = onTrunk(sk, 0.72, s * b.chest * 0.47);
    p.ball(skin, c[0], c[1], b.chest * 0.5 * bulk, b.chest * 0.3 * bulk, { mid: 4, rot: s * 0.12, flat: 0.6, bounce: false });
  }
  // collarbones
  if (det >= 1) {
    for (const s of [-1, 1]) {
      const a = onTrunk(sk, 0.96, s * b.headW * 0.4);
      const c = add(sk.sh[s < 0 ? 0 : 1], -s * b.rArm[0] * 0.4, -b.rArm[0] * 0.3);
      p.line(skin[s < 0 ? 6 : 5]!, a, mix2(a, c, 0.5), c);
    }
  }
  // sternum
  p.line(skin[2]!, onTrunk(sk, 0.92), onTrunk(sk, 0.6));
  // ribs (starved)
  if (det >= 1 && lean > 0.15) {
    const n = det >= 2 ? 4 : 2;
    for (const s of [-1, 1]) {
      for (let r = 0; r < n; r++) {
        const t = 0.56 - r * 0.07;
        const a = onTrunk(sk, t, s * b.chest * 0.25);
        const m = onTrunk(sk, t - 0.03, s * b.chest * 0.6);
        const e = onTrunk(sk, t - 0.09, s * b.chest * 0.82);
        p.line(skin[s < 0 ? 2 : 1]!, a, m, e);
        if (det >= 2 && s < 0) p.line(skin[5]!, add(a, 0, -0.6), add(m, 0, -0.6));
      }
    }
  }
  // belly: a gut on the big ones, a cord of abdominals on the lean
  if (o.gut) {
    const g = onTrunk(sk, 0.28, b.waist * 0.05);
    p.ball(skin, g[0], g[1], b.waist * 1.05, b.waist * 0.85, { mid: 4, flat: 0.3 });
    p.shade([onTrunk(sk, 0.08, -b.waist), onTrunk(sk, 0.08, b.waist), onTrunk(sk, -0.05, b.waist), onTrunk(sk, -0.05, -b.waist)], -1);
  } else if (det >= 1) {
    p.line(skin[3]!, onTrunk(sk, 0.48), onTrunk(sk, 0.14));
    if (det >= 2) {
      for (let r = 0; r < 3; r++) {
        const t = 0.44 - r * 0.1;
        for (const s of [-1, 1]) p.shade([onTrunk(sk, t, s * b.waist * 0.1), onTrunk(sk, t, s * b.waist * 0.5), onTrunk(sk, t - 0.025, s * b.waist * 0.5), onTrunk(sk, t - 0.02, s * b.waist * 0.1)], -1);
      }
    }
  }
  if (det >= 1) {
    const nv = onTrunk(sk, 0.16);
    p.disc(skin[1]!, nv[0], nv[1], b.waist * 0.08, b.waist * 0.1);
  }
  // chest hair
  if (o.hair && det >= 2) {
    for (let k = 0; k < 18; k++) {
      const t = 0.62 + noise3(k, 3, 9) * 0.3;
      const off = (noise3(k, 4, 9) - 0.5) * b.chest * 0.9;
      const q = onTrunk(sk, t, off);
      p.dot(o.hair[2]!, q[0], q[1]);
    }
  }
}

export interface RobeOpts {
  /** where the skirt starts on the trunk (0 pelvis … 1 neck) */
  top?: number;
  /** hem flare beyond the knees / feet */
  flare?: number;
  /** hem height above the floor */
  lift?: number;
  folds?: number;
  /** front split showing the legs (0 = closed) */
  split?: number;
  /** ragged hem */
  rag?: number;
  seed?: number;
  mid?: number;
  phase?: number;
}

/** A skirt / robe from the waist to the hem, following the legs (a kneeling figure's robe pools on the floor). */
export function robe(p: Painter, sk: Skel, m: Mat, o: RobeOpts = {}): void {
  const b = sk.b;
  const top = o.top ?? 0.3;
  const flare = o.flare ?? b.hipW * 0.5;
  const lift = o.lift ?? 2;
  const w0 = onTrunk(sk, top, -b.waist * 1.08);
  const w1 = onTrunk(sk, top, b.waist * 1.08);
  const hemY = Math.max(sk.an[0][1], sk.an[1][1], sk.kn[0][1], sk.kn[1][1]) + b.rLeg[2] - lift;
  const x0 = Math.min(sk.kn[0][0] - b.rLeg[1], sk.an[0][0] - b.rLeg[2]) - flare + sk.sway * 2;
  const x1 = Math.max(sk.kn[1][0] + b.rLeg[1], sk.an[1][0] + b.rLeg[2]) + flare + sk.sway * 2;
  const seed = o.seed ?? 3;
  const pts: Pt[] = [w0];
  pts.push([lerp(w0[0], x0, 0.55) - b.hipW * 0.25, lerp(w0[1], hemY, 0.45)]);
  const n = 9;
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    const x = lerp(x0, x1, t);
    const rag = o.rag ? (noise3(k, seed, 2) - 0.3) * o.rag * (k % 2 ? 1 : -0.6) : 0;
    const scallop = Math.sin(t * Math.PI * 4 + sk.sway) * 0.8;
    pts.push([x, hemY + rag + scallop]);
  }
  pts.push([lerp(w1[0], x1, 0.55) + b.hipW * 0.25, lerp(w1[1], hemY, 0.45)]);
  pts.push(w1);
  p.cloth(m, pts, { folds: o.folds ?? 5, fan: 0.9, depth: 0.85, phase: (o.phase ?? 0.2) + sk.sway * 0.1, mid: o.mid ?? 3, seed: o.seed ?? 3, pull: onTrunk(sk, top + 0.25, 0) });
  if (o.split) {
    const c = onTrunk(sk, top * 0.5);
    p.fill(K.void, [
      [c[0] - o.split * 0.3, c[1]],
      [c[0] + o.split * 0.3, c[1]],
      [c[0] + o.split, hemY],
      [c[0] - o.split, hemY],
    ]);
  }
}

// ---- gore-aware pose ------------------------------------------------------------------------------------------

/** Adjust a clip pose for what the body has lost: limp broken arms, kneeling on one leg, crawling on none. */
export function goreAdjust(pose: Pose, g: Gore, frameT: number): Pose {
  const arm = [0, 1].map((i) => ({ ...(pose.arm?.[i] ?? {}) })) as [Limb, Limb];
  const leg = [0, 1].map((i) => ({ ...(pose.leg?.[i] ?? {}) })) as [Limb, Limb];
  const out: Pose = { ...pose, arm, leg };
  for (const i of [0, 1] as const) {
    if (g.arm[i] === 'mangled') arm[i] = { a: 0.1 + Math.sin(frameT * 6.28) * 0.04, b: -0.35, w: 0.5, z: 1 };
    if (g.arm[i] === 'severed') arm[i] = { a: 0.35, b: 0, z: 1 };
  }
  const lost = (g.leg[0] === 'severed' ? 1 : 0) + (g.leg[1] === 'severed' ? 1 : 0);
  if (lost === 2) {
    out.crawl = true;
    out.bow = 1;
    out.nod = -0.6;
    out.hy = (pose.hy ?? 0) + 2;
    for (const i of [0, 1] as const) {
      if (g.arm[i] === 'ok') arm[i] = { ...arm[i], a: 0.55 + (pose.arm?.[i]?.a ?? 0.12) * 0.15, b: -0.25, fu: 0.85, fl: 0.9 };
    }
    leg[0] = { a: 0.4, fu: 0.3 };
    leg[1] = { a: 0.4, fu: 0.3 };
  } else if (lost === 1) {
    const cut = g.leg[0] === 'severed' ? 0 : 1;
    const keep = 1 - cut;
    // kneel on the remaining leg; the stump juts forward
    leg[keep] = { a: 0.18, b: 0.05, fu: 1, fl: 0.18 };
    leg[cut] = { a: 0.55, fu: 0.55 };
    out.lean = (pose.lean ?? 0) + (cut === 0 ? 0.08 : -0.08);
    out.bow = Math.max(pose.bow ?? 0, 0.2);
    // the hand on the lost side props the body when it is free
    if (g.arm[cut] === 'ok' && (pose.arm?.[cut]?.a ?? 0) < 0.6) arm[cut] = { ...arm[cut], a: 0.45, b: -0.1 };
  } else {
    for (const i of [0, 1] as const) {
      if (g.leg[i] !== 'mangled') continue;
      // limp: the broken leg bends and drags, weight on the other
      leg[i] = { a: 0.22, b: -0.3, fu: 0.95, fl: 0.85, w: 0.5 };
      out.lean = (pose.lean ?? 0) + (i === 0 ? 0.1 : -0.1);
    }
  }
  return out;
}

// ---- the pipeline -------------------------------------------------------------------------------------------------

export interface Look {
  skin: Mat;
  /** cloth around a stump (omit for bare limbs) */
  sleeve?: Mat;
  trouser?: Mat;
  /** the robe's cloth, torn round a leg stump */
  robeMat?: Mat;
  /** clotted (undead) gore */
  undead?: boolean;
  teeth?: Mat;
  fangs?: boolean;
  back?(p: Painter, sk: Skel, f: Frame): void;
  leg(p: Painter, sk: Skel, f: Frame, i: 0 | 1): void;
  skirt?(p: Painter, sk: Skel, f: Frame): void;
  torso(p: Painter, sk: Skel, f: Frame): void;
  front?(p: Painter, sk: Skel, f: Frame): void;
  head(p: Painter, sk: Skel, f: Frame): HeadMarks;
  /** over the head (hood rims, mitres, veils) */
  crown?(p: Painter, sk: Skel, f: Frame, m: HeadMarks): void;
  /** an intact arm with what it holds */
  arm(p: Painter, sk: Skel, f: Frame, i: 0 | 1): void;
  /** what an intact arm holds when the arm is drawn behind the body */
  /** belly for the disembowelling (trunk t of the ribs / navel), default 0.55 / 0.18 */
  belly?: [number, number];
  /** neck radius for the beheading */
  neckR?: number;
}

/** Stump end of a severed arm (a hand's breadth of upper arm left). */
export function armStump(sk: Skel, i: 0 | 1): [Pt, Pt] {
  const s = sk.sh[i];
  const e = sk.el[i];
  return [s, along(s, e, 0.42)];
}
/** Stump end of a severed leg (upper thigh). */
export function legStump(sk: Skel, i: 0 | 1): [Pt, Pt] {
  const h = sk.hip[i];
  const k = sk.kn[i];
  return [h, along(h, k, 0.55)];
}

/** Broken, hanging arm: torn sleeve, forearm snapped with a bone shard out, fingers slack. */
export function mangledArm(p: Painter, sk: Skel, i: 0 | 1, look: Look): void {
  const b = sk.b;
  const side = i === 0 ? -1 : 1;
  const s = sk.sh[i];
  const e = sk.el[i];
  const w = sk.wr[i];
  const [r0, r1, r2] = b.rArm;
  if (look.sleeve) {
    p.limb(look.sleeve, s, along(s, e, 0.7), r0 * 1.3, r1 * 1.25, { mid: 3 });
    p.ball(look.sleeve, s[0] + side * r0 * 0.15, s[1] + r0 * 0.25, r0 * 1.45, r0 * 1.35, { mid: 3 });
  } else p.limb(look.skin, s, e, r0, r1, { mid: 4 });
  const u = along(s, e, 0.7);
  p.limb(M.meat, u, e, r1 * 1.1, r1 * 1.05, { mid: 3 });
  // the forearm snapped: kinked outward halfway
  const mid = along(e, w, 0.5, side * r1 * 1.6);
  p.limb(look.skin, e, mid, r1, r1 * 0.9, { mid: 3 });
  p.limb(M.meat, mid, add(mid, 0, r1 * 0.6), r1 * 1.05, r1 * 0.9, { mid: 2 });
  p.limb(look.skin, mid, w, r1 * 0.9, r2, { mid: 3 });
  // bone shard
  p.limb(M.bone, add(mid, -side * r1 * 0.2, r1 * 0.3), add(mid, side * r1 * 1.4, -r1 * 0.9), r1 * 0.32, r1 * 0.12, { mid: 5 });
  p.dot(K.boneTip, mid[0] + side * r1 * 1.3, mid[1] - r1 * 0.85);
  hand(p, w, sk.hand[i], b.hand, 'limp', look.skin, side);
  gore.trickle(p, add(e, 0, r1), dist2(e, w) * 1.2, { n: 2, spread: r1 * 0.8, seed: 40 + i, w: r1 * 0.22 });
}

/** Mangled leg: torn trouser, a red ruin at the shin, bone through. */
export function mangledLeg(p: Painter, sk: Skel, i: 0 | 1, look: Look): void {
  const b = sk.b;
  const side = i === 0 ? -1 : 1;
  const [r0, r1, r2] = b.rLeg;
  const h = sk.hip[i];
  const k = sk.kn[i];
  const a = sk.an[i];
  p.limb(look.trouser ?? look.skin, h, k, r0, r1 * 1.1, { mid: 3 });
  const m = along(k, a, 0.45, side * r1 * 0.5);
  p.limb(M.meat, k, m, r1 * 1.1, r1, { mid: 3 });
  p.limb(look.skin, m, a, r1 * 0.9, r2, { mid: 3 });
  p.limb(M.bone, m, add(m, side * r1 * 1.2, -r1 * 0.6), r1 * 0.3, r1 * 0.12, { mid: 5 });
  p.ball(M.leather, a[0] + side * r2, a[1] + r2 * 0.6, b.foot * 0.3, r2 * 0.8, { mid: 2 });
  gore.trickle(p, m, dist2(m, a) * 0.9, { n: 2, spread: r1 * 0.6, seed: 50 + i, w: r1 * 0.2 });
}

export function paintHumanoid(p: Painter, sk: Skel, f: Frame, look: Look): void {
  const g = f.gore;
  look.back?.(p, sk, f);
  // arms behind the body
  for (const i of [0, 1] as const) if (g.arm[i] === 'ok' && sk.armZ[i] < 0) look.arm(p, sk, f, i);
  // legs (a robe hides the legs, so their wounds are drawn over it: the stump juts out from under the hem)
  const legGore = (i: 0 | 1) => {
    if (g.leg[i] === 'severed') {
      const [h, e] = legStump(sk, i);
      gore.stump(p, look.skirt ? along(h, e, 0.35) : h, e, sk.b.rLeg[0] * 0.92, { skin: look.skin, ...((look.skirt ? look.robeMat : look.trouser) ? { sleeve: (look.skirt ? look.robeMat : look.trouser)! } : {}), ...(look.undead ? { undead: true } : {}), seed: 60 + i });
    } else if (look.skirt) {
      const k = sk.kn[i];
      p.clipped((_x, y) => y > p.P(0, k[1] + sk.b.shin * 0.45)[1], () => mangledLeg(p, sk, i, look));
    } else mangledLeg(p, sk, i, look);
  };
  if (!sk.crawl) {
    for (const i of [0, 1] as const) {
      if (g.leg[i] === 'ok') look.leg(p, sk, f, i);
      else if (!look.skirt) legGore(i);
    }
  }
  look.skirt?.(p, sk, f);
  if (look.skirt && !sk.crawl) for (const i of [0, 1] as const) if (g.leg[i] !== 'ok') legGore(i);
  look.torso(p, sk, f);
  look.front?.(p, sk, f);
  if (g.torso === 'mangled') {
    const [t0, t1] = look.belly ?? [0.48, 0.12];
    const a = onTrunk(sk, t0);
    const c = onTrunk(sk, t1);
    const hang = Math.min(-2, c[1] + sk.b.thigh * 0.85);
    gore.disembowel(p, (a[0] + c[0]) / 2, a[1], c[1], sk.b.waist * 0.8, hang, look.undead ? { undead: true } : {});
  }
  // cuts accumulate as the hit points drop: across the trunk, the arms, the thighs
  if (g.cuts > 0) {
    const spots: [number, number, number][] = [[0.75, -0.4, 0.5], [0.45, 0.5, -0.6], [0.6, 0.1, 0.8], [0.3, -0.6, 0.3], [0.85, 0.55, -0.4], [0.2, 0.2, 0.7]];
    for (let k = 0; k < g.cuts; k++) {
      const [t, off, slope] = spots[k]!;
      const c0 = onTrunk(sk, t, off * sk.b.chest);
      gore.cut(p, add(c0, -2.2, -slope * 2.2), add(c0, 2.2, slope * 2.2), 0.7, k);
    }
  }
  if (g.head === 'severed') {
    const nr = look.neckR ?? sk.b.headW * 0.42;
    const top = add(sk.chin, 0, sk.b.neck * 0.25);
    gore.stump(p, add(sk.chest, 0, sk.b.neck * 0.6), top, nr, { skin: look.skin, ...(look.undead ? { undead: true } : {}), seed: 70 });
    if (g.pulped) gore.pulped(p, top, sk.b.headW * 0.6, 71);
    // trachea and the ring of the cut
    p.disc(K.void, top[0] + nr * 0.25, top[1] + nr * 0.05, nr * 0.2, nr * 0.12);
    gore.trickle(p, add(top, 0, nr * 0.5), sk.b.head * 1.6, { n: 4, spread: nr * 0.5, seed: 71, w: nr * 0.16 });
  } else {
    const m = look.head(p, sk, f);
    look.crown?.(p, sk, f, m);
    headGore(p, f, m, { ...(look.teeth ? { teeth: look.teeth } : {}), ...(look.fangs ? { fangs: true } : {}) });
  }
  // arms in front
  for (const i of [0, 1] as const) {
    if (g.arm[i] === 'severed') {
      const [s, e] = armStump(sk, i);
      gore.stump(p, s, e, sk.b.rArm[0] * 1.05, { skin: look.skin, ...(look.sleeve ? { sleeve: look.sleeve } : {}), ...(look.undead ? { undead: true } : {}), seed: 80 + i });
      gore.trickle(p, add(e, 0, sk.b.rArm[0]), sk.b.upper * 0.9, { n: 2, spread: sk.b.rArm[0] * 0.6, seed: 82 + i, w: sk.b.rArm[0] * 0.22 });
    } else if (g.arm[i] === 'mangled') mangledArm(p, sk, i, look);
    else if (sk.armZ[i] >= 0) {
      look.arm(p, sk, f, i);
      if (g.cuts > 2 + i) {
        const q = along(sk.sh[i], sk.el[i], 0.55);
        gore.cut(p, add(q, -1.6, -0.8), add(q, 1.6, 1), 0.6, 10 + i);
      }
    }
  }
}

/** Spurts from stumps and the neck, drips under wounds (overlay). */
export function overHumanoid(p: Painter, sk: Skel, f: Frame, look: Look): void {
  const g = f.gore;
  if (f.pose === 'dead') return;
  const undead = !!look.undead;
  const pump = g.bleed && f.pose !== 'dying';
  for (const i of [0, 1] as const) {
    if (g.arm[i] === 'severed') {
      const [s, e] = armStump(sk, i);
      const aim = gore.stumpAim(s, e);
      if (pump) gore.spurt(p, e, [aim[0] + (i === 0 ? -0.5 : 0.5), aim[1]], f.tMs, { seed: i, undead, power: 0.9 });
      gore.drips(p, add(e, 0, sk.b.upper * 0.9), f.tMs, { seed: i, dark: undead });
    }
    if (g.leg[i] === 'severed' && !sk.crawl) {
      const [h, e] = legStump(sk, i);
      if (pump) gore.spurt(p, e, gore.stumpAim(h, e), f.tMs + 300, { seed: 5 + i, undead, power: 0.7 });
    }
    if (g.arm[i] === 'mangled') gore.drips(p, sk.wr[i], f.tMs, { seed: 9 + i, n: 1, dark: undead });
  }
  if (g.head === 'severed' && !g.pulped) {
    const top = add(sk.chin, 0, sk.b.neck * 0.25);
    if (pump) gore.spurt(p, top, [sk.lean * 2 + 0.15, -1], f.tMs + 150, { seed: 11, undead, power: 1.15, period: 800 });
  }
  if (g.torso === 'mangled') gore.drips(p, onTrunk(sk, 0.05), f.tMs, { seed: 13, n: 3, dark: undead });
}

/** Contact shadow and the pool under a wounded or dead body (underlay). */
export function underHumanoid(p: Painter, sk: Skel, f: Frame, look: Look): void {
  const g = f.gore;
  const b = sk.b;
  const dead = f.pose === 'dead';
  const wounded = g.arm.includes('severed') || g.leg.includes('severed') || g.head === 'severed' || g.torso === 'mangled';
  const cx = sk.pelvis[0];
  if (dead) {
    gore.pool(p, 0, b.H * 0.62, b.H * 0.075, { seed: 3, undead: !!look.undead });
    return;
  }
  if (wounded) gore.pool(p, cx + (g.arm[1] === 'severed' ? b.sh * 0.6 : 0), b.sh * 1.25, b.sh * 0.2, { seed: 4, undead: !!look.undead });
  gore.contact(p, cx, b.sh * 1.25 + Math.abs(sk.an[1][0] - sk.an[0][0]) * 0.3, b.H * 0.03);
}
