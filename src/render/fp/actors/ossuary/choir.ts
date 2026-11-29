// choir_of_teeth (boss, size 2), first-person front view: at the bottom of the Ossuary the jawbones were stacked
// apart from the rest, and they found each other. A towering arch of fused mandibles (the wall of jaws, `mass`)
// whose rows of mouths sing — the small soprano mouths high up (`head`), the great bass mouths low (`extraHead`) —
// with the conductor (`core`) standing before it, a gaunt thing of jaws keeping time with a femur baton, a violet
// void where its heart should be; at its feet the great maw (`maw`) opens in the floor and a toothed tongue
// (`tentacle`) lashes out of it toward the camera.
// Forms: 'chorus' (second verse: every mouth open wider), 'crescendo' (the conductor split down the middle, both
// halves keeping time; every jaw unhinged).
// Clips: idle (the mouths sing in a wave, the baton beats 4/4), attack = gnashing (the conductor's downbeat held →
// every mouth snaps shut and the great maw lunges, the tongue whipping at the camera), cast = dirge (the arms
// thrown up, every mouth wide), block (the jaws clench shut), dodge (the conductor sways aside), hit, dying → the
// wall comes down in a landslide of jaws.

import { fbm2, hash3 } from '../../../pixel/prng';
import { PAL } from '../../../pixel/palette';
import { tone, type Material } from '../../../pixel/materials';
import { lerp, shifted, type Painter, type Pt } from './paint';
import { drip, hpWounds, pool, spatter, spurt, stain, woundRing } from './gore';
import { CLIP_FRAMES, DYING_LAND, drawOrdered, landBounce, paintBurn, type DrawItem } from './figure';
import { hpCuts, isMangled, isSevered, type FpActorPose } from './state';
import type { FpEnemyDef, FpGibPart, FrameCtx } from './types';
import { EYE, type V3 } from './rig';

const B = PAL.bone;
const BL = PAL.blood;
const V = PAL.violet;
const T = PAL.teal;
const S = PAL.stone;
const INK = S[0]!;
const KIND = 'undead' as const;

const JAW: Material = { ramp: 'bone', base: 3, shadow: 2, light: 2, specular: true };
const OLD: Material = { ramp: 'bone', base: 2, shadow: 1, light: 2 };

// ---- timing -------------------------------------------------------------------------------------------------------------------

interface CPose {
  /** baton / arm beat angle (radians) */
  beat: number;
  /** arms up (cast) 0..1 */
  raise: number;
  /** mouth openness multiplier and the singing wave phase */
  open: number;
  wave: number;
  /** jaws clenched shut 0..1 */
  clench: number;
  /** great maw bite / tongue lash toward the camera 0..1 */
  lash: number;
  /** conductor sway (design units) */
  sway: number;
  /** wall collapse 0..1 */
  fall: number;
}

function poseOf(f: FrameCtx): CPose {
  const fr = f.frame;
  const chorus = f.form === 'chorus' ? 0.35 : f.form === 'crescendo' ? 0.7 : 0;
  // 4/4: down, left, right, up — one beat every 4 frames
  const beats = [0.5, 0.15, -0.25, -0.55];
  const base: CPose = { beat: beats[Math.floor(fr / 4) % 4]! + (fr % 4) * 0.04, raise: 0, open: 0.55 + chorus, wave: fr * 0.7, clench: 0, lash: 0, sway: Math.sin(fr * 0.4) * 1.2, fall: 0 };
  const k = (arr: readonly number[]) => arr[Math.min(arr.length - 1, fr)] ?? 0;
  switch (f.pose) {
    case 'attack':
      return { ...base, beat: k([0.5, -0.9, -1.1, -1.15, -1.15, 0.9, 1.0, 0.9, 0.6, 0.4, 0.3, 0.2, 0.3, 0.4]), clench: k([0, 0, 0.2, 0.3, 0.3, 1, 1, 0.8, 0.4, 0.2, 0, 0, 0, 0]), lash: k([0, 0, -0.2, -0.25, -0.25, 0.8, 1, 0.9, 0.6, 0.35, 0.2, 0.1, 0, 0]), open: base.open * (1 - k([0, 0, 0.2, 0.3, 0.3, 1, 1, 0.8, 0.4, 0.2, 0, 0, 0, 0])) };
    case 'cast':
      return { ...base, raise: k([0, 0.3, 0.6, 0.8, 0.9, 1, 1, 1, 1, 1, 0.8, 0.5, 0.2, 0]), open: base.open + k([0, 0.2, 0.4, 0.6, 0.8, 1, 1, 1, 1, 0.9, 0.6, 0.4, 0.2, 0]) * 0.8 };
    case 'block':
      return { ...base, clench: k([0.4, 0.9, 1, 1, 1, 0.95, 0.9, 0.95, 1, 1, 1, 1]), open: 0.1, beat: -0.2, raise: 0.4 };
    case 'dodge':
      return { ...base, sway: k([0, -10, -16, -17, -16, -10, -4, 0]) };
    case 'hit':
      return { ...base, sway: k([5, 4, 2, 1, 0, 0, 0, 0]), clench: k([1, 0.6, 0.3, 0, 0, 0, 0, 0]), open: base.open + k([0.6, 0.4, 0.2, 0, 0, 0, 0, 0]) };
    case 'dying':
      return { ...base, open: 1.3, fall: Math.min(1, fr / 7), beat: 0.9, sway: fr * 1.5 };
    default:
      return base;
  }
}

// ---- projection -----------------------------------------------------------------------------------------------------------------

function projector(f: FrameCtx) {
  const Dd = f.dist * 100;
  const k = (z: number) => Dd / Math.max(Dd * 0.3, Dd - z);
  const P = (v: V3): [number, number] => {
    const kk = k(v[2]);
    return [v[0] * kk, -EYE + (v[1] + EYE) * kk];
  };
  return { P, k };
}

// ---- mouths -------------------------------------------------------------------------------------------------------------------

/**
 * One singing mouth (design centre, width w): an upper arc of teeth on a strip of maxilla, a lower jaw that drops by
 * `open`, the dark throat between; `broken` knocks teeth out and bleeds ichor.
 */
function mouth(p: Painter, f: FrameCtx, cx: number, cy: number, w: number, open: number, seed: number, broken = false): void {
  const h = w * 0.55;
  const gap = Math.max(0.15, open) * h * 0.8;
  // the throat
  p.ellipse(cx, cy + gap * 0.5, w * 0.42, gap * 0.55 + w * 0.05, (_x, _y, _nx, ny) => (ny > 0.4 ? PAL.violet[0]! : INK));
  // maxilla strip and the lower jaw
  p.ellipse(cx, cy - h * 0.25, w * 0.5, h * 0.3, (x, y, nx, ny) => tone(JAW, -nx * 0.6 - ny * 0.8 + 0.1, x, y));
  p.ellipse(cx, cy + gap + h * 0.25, w * 0.47, h * 0.34, (x, y, nx, ny) => tone(OLD, -nx * 0.6 - ny * 0.6 + 0.1, x, y));
  // teeth: upper hanging, lower pointing up; count follows the pixel budget
  const n = Math.max(3, Math.min(9, Math.floor((w * p.s) / 2.6)));
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const x = cx - w * 0.38 + t * w * 0.76;
    const curve = Math.sin(t * Math.PI) * h * 0.12;
    const knocked = broken && hash3(i, seed, 3) % 3 === 0;
    const len = h * (0.22 + (hash3(i, seed, 1) % 3) * 0.05) * (i === 1 || i === n - 2 ? 1.4 : 1);
    const tw = (w * 0.76) / n;
    if (!knocked) {
      p.poly([[x - tw * 0.42, cy - h * 0.05 + curve], [x + tw * 0.42, cy - h * 0.05 + curve], [x, cy - h * 0.05 + curve + len]], (px) => (px % 3 === 0 ? B[4]! : hash3(i, seed, 7) % 4 === 0 ? B[3]! : B[6]!));
      p.poly([[x - tw * 0.4, cy + gap + h * 0.02 - curve], [x + tw * 0.4, cy + gap + h * 0.02 - curve], [x, cy + gap + h * 0.02 - curve - len * 0.85]], (px) => (px % 3 === 0 ? B[3]! : B[5]!));
    } else {
      p.dot(x, cy - h * 0.02 + curve, BL[2]!);
    }
  }
  if (broken) {
    stain(p, [[cx - w * 0.1, cy + gap + h * 0.3], [cx - w * 0.12, cy + gap + h * 0.9], [cx - w * 0.08, cy + gap + h * 1.5]], w * 0.06, KIND, seed);
    drip(p, cx - w * 0.08, cy + gap + h * 1.5, 2, f.frame, KIND, seed + 1, 0.6, true, 0);
  }
}

/** The wall of jaws: an arch of fused mandibles, rows of mouths singing in a wave. */
function wall(p: Painter, f: FrameCtx, c: CPose, opts: { sopranoBroken: boolean; bassBroken: boolean; cracked: boolean }): void {
  const W2 = 118;
  const top = -168;
  const inside = (u: number, v: number) => {
    if (v > 0 || v < top) return false;
    const archY = top + (u / W2) ** 2 * 70;
    return Math.abs(u) < W2 && v > archY;
  };
  // the mass: stacked mandibles (U shapes) shaded as a dark relief
  p.region(-W2 - 2, top - 2, W2 + 2, 0, inside, (x, y, u, v) => {
    const row = Math.floor((v - top) / 9);
    const off = row % 2 ? 6 : 0;
    const cell = Math.floor((u + 200 + off) / 12);
    const lu = (((u + 200 + off) % 12) + 12) % 12 / 12;
    const lv = (((v - top) % 9) + 9) % 9 / 9;
    // a U of jawbone in every cell
    const ux = lu * 2 - 1;
    const inU = Math.abs(Math.hypot(ux, (lv - 0.2) * 1.6) - 0.72) < 0.24 && lv > 0.15;
    const fade = (v - top) / -top; // lower = nearer the light of the floor
    let s = (inU ? 0.2 - ux * 0.5 : -0.75) + fade * 0.25 - Math.abs(u) / W2 * 0.4;
    if (opts.cracked && fbm2(u * 0.05, v * 0.05, 7) > 0.66) return fbm2(u * 0.2, v * 0.2, 8) > 0.5 ? INK : BL[1]!;
    if (hash3(cell, row, 5) % 13 === 0) s -= 0.5;
    return s > 0.45 ? B[3]! : s > 0 ? B[2]! : s > -0.45 ? B[1]! : S[2]!;
  });
  // soprano mouths: small, in arcs high on the wall
  for (let ri = 0; ri < 3; ri++) {
    const y = top + 36 + ri * 20;
    const n = 4 + ri;
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1) - 0.5) * (70 + ri * 45);
      if (!inside(x, y - 6)) continue;
      const open = Math.max(0, Math.sin(c.wave + i * 0.9 + ri * 1.3)) * c.open * (1 - c.clench);
      mouth(p, f, x, y, 13 - ri, open, 11 + ri * 7 + i, opts.sopranoBroken && (i + ri) % 2 === 0);
    }
  }
  // bass mouths: two great mouths low on either side
  for (const sd of [-1, 1]) {
    const open = Math.max(0.1, Math.sin(c.wave * 0.5 + sd)) * c.open * (1 - c.clench);
    mouth(p, f, sd * 70, -62, 34, open, 31 + sd, opts.bassBroken);
  }
}

/** The great maw in the floor at the conductor's feet: concentric rings of teeth round a black throat. */
function greatMaw(p: Painter, f: FrameCtx, c: CPose, P: (v: V3) => Pt, k: (z: number) => number, broken: boolean): void {
  const z = 10 + c.lash * 18;
  const [cx, cy] = P([0, -4 - c.lash * 6, z]);
  const kk = k(z);
  const rx = 44 * kk;
  const ry = 12 * kk * (1 + c.lash * 0.5);
  const open = 0.4 + c.open * 0.4 + c.lash * 0.5 - c.clench * 0.4;
  p.ellipse(cx, cy, rx * 1.12, ry * 1.25, (x, y, nx, ny) => tone({ ramp: 'bone', base: 1, shadow: 1, light: 1 }, -nx * 0.5 - ny * 0.7, x, y));
  p.ellipse(cx, cy, rx * Math.max(0.3, open), ry * Math.max(0.3, open), (_x, _y, nx, ny) => (Math.hypot(nx, ny) > 0.7 ? BL[1]! : INK));
  // the rings of teeth, pointing inward
  for (const ring of [1.0, 0.78]) {
    const n = Math.max(8, Math.floor(rx * ring * p.s * 0.5));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      if (broken && hash3(i, 3, 9) % 3 === 0) continue;
      const x0 = cx + Math.cos(a) * rx * ring * Math.max(0.35, open);
      const y0 = cy + Math.sin(a) * ry * ring * Math.max(0.35, open);
      const x1 = cx + Math.cos(a) * rx * (ring - 0.2) * Math.max(0.35, open);
      const y1 = cy + Math.sin(a) * ry * (ring - 0.25) * Math.max(0.35, open);
      p.capsule(x0, y0, x1, y1, 1.3 * kk, 0.2, (s) => (s > 0.2 ? B[6]! : B[4]!));
    }
  }
  if (broken) {
    pool(p, cx, 1, rx * 1.2, 3, KIND, 17);
    stain(p, [[cx - rx * 0.5, cy], [cx - rx * 0.55, cy + 5]], 1.2, KIND, 19);
  }
}

/** The toothed tongue lashing out of the maw toward the camera (or its spurting stump). */
function tongue(p: Painter, f: FrameCtx, c: CPose, P: (v: V3) => Pt, k: (z: number) => number, severed: boolean): void {
  const pts: V3[] = [];
  const n = 16;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const swing = Math.sin(t * 4 + f.frame * 0.6) * (18 - c.lash * 10);
    pts.push([Math.sin(t * 3.2) * 30 + swing * t + 20 * t, -4 - Math.sin(t * Math.PI) * (40 + c.lash * 30) + t * 1.5, 10 + t * (30 + c.lash * 60)]);
  }
  const cut = severed ? 4 : n;
  const P2 = pts.slice(0, cut + 1).map(P);
  p.chain(P2, 6 * k(10), 3.2 * k(pts[cut]![2]), (s, t, x, y) => {
    const band = Math.floor(t * 14) % 2;
    if (s > 0.55) return hash3(x, y, 3) % 4 ? BL[4]! : BL[5]!;
    if (s > -0.2) return band ? BL[3]! : PAL.flesh[1]!;
    return BL[1]!;
  });
  // teeth along the tongue's edges
  for (let i = 1; i < P2.length - 1; i += 1) {
    const [x0, y0] = P2[i]!;
    const [x1, y1] = P2[i + 1]!;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const L = Math.hypot(dx, dy) || 1;
    const kk = k(pts[i]![2]);
    for (const sd of [-1, 1]) {
      const bx = x0 - (dy / L) * sd * 5 * kk;
      const by = y0 + (dx / L) * sd * 5 * kk;
      p.poly([[bx - (dx / L) * 1.2 * kk, by - (dy / L) * 1.2 * kk], [bx + (dx / L) * 1.2 * kk, by + (dy / L) * 1.2 * kk], [bx - (dy / L) * sd * 3.4 * kk, by + (dx / L) * sd * 3.4 * kk]], B[5]!);
    }
  }
  if (severed) {
    const [ex, ey] = P2[P2.length - 1]!;
    woundRing(p, ex, ey, 5, 3.6, 'fresh', 7);
    spurt(p, ex, ey, 1, -1, f.frame, 'fresh', f.body.bleed ? 1.3 : 1, 3);
    const lost = pts.slice(cut + 2).map((v) => P([v[0] + 20, -2, v[2] - 6]));
    if (lost.length > 1) p.chain(lost, 4, 2.4, (s) => (s > 0.3 ? BL[4]! : BL[2]!));
  }
}

/** The conductor: a gaunt figure of fused jaws, a femur baton, a violet void for a heart. */
function conductor(p: Painter, f: FrameCtx, c: CPose, half: 0 | -1 | 1, opts: { caved: boolean }): void {
  const sw = c.sway + half * 14;
  const hipY = -58;
  const shY = -112;
  const clip = half === 0 ? undefined : (u: number) => (half < 0 ? u < sw + 0.5 : u > sw - 0.5);
  const draw = () => {
    // legs: long shanks of stacked jaws
    for (const sd of [-1, 1]) {
      p.capsule(sw + sd * 7, hipY, sw + sd * 11, -26, 3.4, 2.8, JAW);
      p.capsule(sw + sd * 11, -26, sw + sd * 10, -2, 2.8, 2.2, shifted(JAW, -1));
      p.ellipse(sw + sd * 12, -1, 5, 2, (x, y, nx, ny) => tone(OLD, -nx - ny, x, y));
    }
    // the trunk: rows of mandibles nested like ribs, the void heart between
    p.ellipse(sw, (hipY + shY) / 2, 17, 30, S[1]!);
    p.glow(() => {
      p.ellipse(sw, -88, 6.5, 8, (x, y, nx, ny) => {
        const d = Math.hypot(nx, ny);
        return d > 0.8 ? ((x + y + f.frame) % 2 ? V[3]! : 0) : d > 0.45 ? V[5]! : V[6]!;
      });
      p.dot(sw, -88, B[7]!);
    });
    for (let i = 0; i < 7; i++) {
      const y = shY + 6 + i * 7.6;
      const wv = 15 - Math.abs(i - 3) * 1.6;
      if (opts.caved && i >= 2 && i <= 4) {
        p.chain([[sw - wv, y], [sw - wv * 0.4, y + 3]], 1.5, 1.2, OLD);
        p.dot(sw - wv * 0.4, y + 3, B[6]!);
        continue;
      }
      p.chain([[sw - wv, y], [sw - wv * 0.5, y + 3.2], [sw, y + 3.8], [sw + wv * 0.5, y + 3.2], [sw + wv, y]], 1.5, 1.5, i % 2 ? JAW : OLD);
      if (p.detail >= 2) for (let j = -3; j <= 3; j++) p.dot(sw + j * wv * 0.25, y + 2.2 - Math.abs(j) * 0.2, B[6]!);
    }
    if (opts.caved) {
      stain(p, [[sw + 2, -84], [sw + 3, -72], [sw + 2, -60]], 1.4, KIND, 41);
      drip(p, sw + 2, -60, 3, f.frame, KIND, 43, 0.6, true, 0);
    }
    // arms: the baton arm (screen left) beating time, the other raised palm open
    const up = c.raise;
    const a = -2.2 + c.beat * 0.8 - up * 0.6;
    const sh: Pt = [sw - 16, shY + 4];
    const el: Pt = [sh[0] + Math.cos(a) * 22, sh[1] + Math.sin(a) * 22];
    const wr: Pt = [el[0] + Math.cos(a - 0.6) * 20, el[1] + Math.sin(a - 0.6) * 20];
    p.capsule(sh[0], sh[1], el[0], el[1], 2.6, 2.1, JAW);
    p.capsule(el[0], el[1], wr[0], wr[1], 2.1, 1.6, JAW);
    const ba = a - 0.9;
    p.capsule(wr[0], wr[1], wr[0] + Math.cos(ba) * 30, wr[1] + Math.sin(ba) * 30, 1.2, 0.9, { ramp: 'bone', base: 5, shadow: 2, light: 2, specular: true });
    p.sphere(wr[0] + Math.cos(ba) * 31, wr[1] + Math.sin(ba) * 31, 1.8, 1.6, { ramp: 'bone', base: 5, shadow: 2, light: 2, specular: true });
    const b2 = -0.9 - c.beat * 0.5 - up * 0.7;
    const sh2: Pt = [sw + 16, shY + 4];
    const el2: Pt = [sh2[0] + Math.cos(b2) * 22, sh2[1] + Math.sin(b2) * 22];
    const wr2: Pt = [el2[0] + Math.cos(b2 + 0.5) * 20, el2[1] + Math.sin(b2 + 0.5) * 20];
    p.capsule(sh2[0], sh2[1], el2[0], el2[1], 2.6, 2.1, shifted(JAW, -1));
    p.capsule(el2[0], el2[1], wr2[0], wr2[1], 2.1, 1.6, shifted(JAW, -1));
    for (let i = 0; i < 4; i++) p.capsule(wr2[0], wr2[1], wr2[0] + Math.cos(b2 + 0.2 + i * 0.25) * 7, wr2[1] + Math.sin(b2 + 0.2 + i * 0.25) * 7, 0.7, 0.4, JAW);
    // shoulders: a yoke of two great mandibles
    p.chain([[sw - 20, shY + 6], [sw - 10, shY], [sw, shY - 1], [sw + 10, shY], [sw + 20, shY + 6]], 3, 3, JAW);
    // the head: a knot of jaws, no eyes but two teal pricks deep inside, a mouth singing
    p.ellipse(sw, shY - 14, 10, 12, (x, y, nx, ny) => tone(OLD, -nx * 0.7 - ny * 0.6, x, y));
    mouth(p, f, sw, shY - 10, 12, Math.max(0.2, Math.sin(c.wave * 1.3)) * c.open, 77);
    p.glow(() => {
      p.dot(sw - 3, shY - 18, T[6]!);
      p.dot(sw + 3, shY - 18, T[6]!);
    });
    for (let i = 0; i < 5; i++) {
      const aa = -Math.PI / 2 + (i - 2) * 0.45;
      p.capsule(sw + Math.cos(aa) * 9, shY - 14 + Math.sin(aa) * 11, sw + Math.cos(aa) * 15, shY - 14 + Math.sin(aa) * 17, 1.6, 0.6, OLD);
    }
  };
  if (clip) p.clipTo((u) => clip(u), draw);
  else draw();
  if (half !== 0) {
    // the split face: raw, black ichor, splinters along the cut
    p.region(sw - 2, shY - 30, sw + 2, hipY + 4, (u) => Math.abs(u - sw) < 1.2, (x, y) => (hash3(x, y, 3) % 3 ? BL[1]! : B[5]!));
  }
}

// ---- figure -------------------------------------------------------------------------------------------------------------------

function paintChoir(p: Painter, f: FrameCtx): void {
  if (f.pose === 'dead' || (f.pose === 'dying' && f.frame >= DYING_LAND)) {
    p.with({ dy: -landBounce(f.frame) }, () => paintDead(p, f));
    return;
  }
  const c = poseOf(f);
  const { P, k } = projector(f);
  const body = f.body;
  const crescendo = f.form === 'crescendo';
  const items: DrawItem[] = [];
  const kw = k(-60);
  items.push({ z: -60, draw: () => p.with({ pivot: [0, 0], sx: kw, sy: kw, dy: (1 - kw) * -EYE + c.fall * 30 }, () => wall(p, f, { ...c, open: crescendo ? c.open + 0.5 : c.open }, {
    sopranoBroken: isMangled(body, 'head') || isSevered(body, 'head'),
    bassBroken: isMangled(body, 'extraHead') || isSevered(body, 'extraHead'),
    cracked: isMangled(body, 'mass'),
  })) });
  items.push({ z: -59, draw: () => p.with({ pivot: [0, 0], sx: kw, sy: kw, dy: (1 - kw) * -EYE }, () => hpWounds(p, f.frame, hpCuts(body), KIND, [-100, -150, 100, -30], 'bone', 23)) });
  items.push({ z: -5, draw: () => greatMaw(p, f, c, P, k, isMangled(body, 'maw') || isSevered(body, 'maw')) });
  items.push({ z: 0, shadow: true, draw: () => {
    const caved = isMangled(body, 'core');
    if (crescendo) {
      conductor(p, f, c, -1, { caved });
      conductor(p, f, { ...c, beat: -c.beat }, 1, { caved });
    } else conductor(p, f, c, 0, { caved });
  } });
  items.push({ z: 20, draw: () => tongue(p, f, c, P, k, isSevered(body, 'tentacle')) });
  drawOrdered(p, items);
  if (f.pose === 'dying') {
    // jaws raining down off the wall
    for (let i = 0; i < 12; i++) {
      const x = ((hash3(i, 1, 4) % 100) / 100 - 0.5) * 200;
      const y = -150 + ((f.frame * 18 + hash3(i, 2, 4) % 60) % 150);
      p.capsule(x - 4, y, x + 4, y + 1.5, 1.6, 1.4, OLD);
    }
  }
  paintBurn(p, f, CHOIR.box);
}

function paintDead(p: Painter, f: FrameCtx): void {
  // the wall come down: a landslide of jaws and teeth across the floor, the conductor's head on top
  pool(p, 0, -1.5, 90, 6, KIND, 5);
  p.with({ pivot: [0, 0], sy: 0.75 }, () => {
    for (let i = 0; i < 60; i++) {
      const x = ((hash3(i, 1, 7) % 1000) / 1000 - 0.5) * 210;
      const hgt = (1 - (x / 105) ** 2) * 34;
      const y = -((hash3(i, 2, 7) % 1000) / 1000) * hgt;
      const a = ((hash3(i, 3, 7) % 100) / 100) * Math.PI;
      p.with({ pivot: [x, y], angle: a }, () => p.chain([[x - 6, y - 2], [x - 3, y + 2], [x + 3, y + 2], [x + 6, y - 2]], 1.6, 1.6, i % 3 ? OLD : JAW));
    }
    mouth(p, f, -10, -30, 18, 1, 77, true);
    mouth(p, f, 30, -18, 26, 0.6, 31, true);
  });
  if (f.detail >= 1) spatter(p, 0, -10, 50, f.detail >= 2 ? 14 : 6, KIND, 3);
  paintBurn(p, f, CHOIR.box);
}

function paintGib(p: Painter, part: FpGibPart, f: FrameCtx): void {
  if (part === 'head') {
    mouth(p, f, 0, -2, 20, 0.8, 77, true);
    return;
  }
  // a length of the toothed tongue
  const pts: Pt[] = [[-18, -4], [-8, 4], [4, -2], [16, 5]];
  p.chain(pts, 4.5, 3, (s) => (s > 0.4 ? BL[5]! : s > -0.2 ? BL[4]! : BL[2]!));
  woundRing(p, -18, -4, 4.5, 3.4, 'fresh', 3);
  void lerp;
}

export const CHOIR: FpEnemyDef = {
  id: 'choir_of_teeth',
  height: 1.6,
  size: 2,
  blood: 'undead',
  box: [-150, -200, 150, 40],
  frames: (s) => CLIP_FRAMES[s],
  impact: (s) => (s === 'attack' ? 6 : undefined),
  release: (s) => (s === 'cast' ? 5 : undefined),
  paint: paintChoir,
  gibBox: 26,
  gibs: ['head', 'arm'],
  paintGib,
  contact: 120,
  rim: 0,
};

export type { FpActorPose };
