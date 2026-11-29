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

/** A skull packed into the wall, facing out (design centre, radius r): cranium, sockets, nasal hole, upper teeth and
 * a hinged jaw dropped by `open` (a singer screams, the dead hang slack). Value falls with `dim` (deeper = darker). */
function wallSkull(p: Painter, f: FrameCtx, x: number, y: number, r: number, open: number, tilt: number, dim: number, seed: number, broken = false): void {
  p.with({ pivot: [x, y], angle: tilt }, () => {
    const m: Material = { ramp: 'bone', base: Math.max(1, 3 - dim), shadow: 1, light: dim > 1 ? 1 : 2 };
    // the jaw first: hanging open under the face, the throat dark between
    const jy = y + r * (0.75 + open * 0.75);
    if (open > 0.15) p.ellipse(x, y + r * 0.6 + open * r * 0.35, r * 0.55, r * 0.3 + open * r * 0.38, (_x, _y, _nx, ny) => (ny > 0.3 ? V[0]! : INK));
    if (!broken || hash3(seed, 1, 2) % 2) {
      p.poly([[x - r * 0.62, y + r * 0.35], [x - r * 0.58, jy + r * 0.2], [x - r * 0.3, jy + r * 0.48], [x + r * 0.3, jy + r * 0.48], [x + r * 0.58, jy + r * 0.2], [x + r * 0.62, y + r * 0.35], [x + r * 0.45, y + r * 0.5], [x + r * 0.4, jy], [x - r * 0.4, jy], [x - r * 0.45, y + r * 0.5]], (px, py) => {
        const [u, v] = p.U(px + 0.5, py + 0.5);
        return tone(m, -(u - x) / r * 0.6 - (v - jy) / r * 0.4 - 0.15, px, py);
      });
      if (p.s * r > 5) for (let i = -2; i <= 2; i++) p.dot(x + i * r * 0.17, jy - r * 0.02, dim > 1 ? B[2]! : B[4]!);
    }
    // the cranium and the face
    p.ellipse(x, y - r * 0.15, r, r * 0.92, (px, py, nx, ny) => tone(m, -nx * 0.7 - ny * 0.6 + 0.1, px, py));
    p.ellipse(x, y + r * 0.35, r * 0.62, r * 0.32, (px, py, nx, ny) => tone(m, -nx * 0.6 - ny * 0.2 - 0.1, px, py));
    for (const sd of [-1, 1]) p.ellipse(x + sd * r * 0.36, y + r * 0.02, r * 0.25, r * 0.22, (_x, _y, _nx, ny) => (ny > 0.4 ? S[1]! : INK));
    p.poly([[x, y + r * 0.18], [x - r * 0.1, y + r * 0.4], [x + r * 0.1, y + r * 0.4]], INK);
    if (p.s * r > 5) for (let i = -2; i <= 2; i++) p.dot(x + i * r * 0.17, y + r * 0.6, dim > 1 ? B[3]! : B[5]!);
    if (broken) {
      p.polyline([[x - r * 0.2, y - r * 0.9], [x + r * 0.05, y - r * 0.4], [x - r * 0.1, y]], INK);
      stain(p, [[x + r * 0.2, y + r * 0.5], [x + r * 0.25, y + r * 1.4]], Math.max(0.4, r * 0.08), KIND, seed);
    }
  });
}

/**
 * The wall of jaws: a ragged, lopsided arch of skulls and loose mandibles packed in tiers out of a black void,
 * darker as it climbs; the soprano mouths sing high up, the two great bass skulls low on either side.
 */
function wall(p: Painter, f: FrameCtx, c: CPose, opts: { sopranoBroken: boolean; bassBroken: boolean; cracked: boolean }): void {
  const W2 = 122;
  const top = -172;
  // the silhouette: an arch, higher over the conductor's right, its rim broken by jutting jaws
  const rim = (u: number) => top + (u / W2) ** 2 * 78 + Math.sin(u * 0.21 + 1.3) * 5 + (u < -30 && u > -70 ? -8 : 0);
  const inside = (u: number, v: number) => v < 0 && Math.abs(u) < W2 && v > rim(u);
  // the void behind: the deep dark between the bones
  p.region(-W2 - 2, top - 12, W2 + 2, 0, inside, (x, y, u, v) => (fbm2(u * 0.08, v * 0.08, 5) > 0.55 ? S[1]! : hash3(x, y, 2) % 9 === 0 ? V[0]! : INK));
  if (opts.cracked) {
    p.region(-W2, top, W2, 0, (u, v) => inside(u, v) && fbm2(u * 0.05, v * 0.05, 7) > 0.68, (x, y) => (hash3(x, y, 3) % 3 ? BL[1]! : S[0]!));
  }
  // tiers of skulls and jaws, back to front (top first, smaller and darker), jittered so no two rows line up
  // first a bed of small bones and broken jaws filling the gaps, in the dark
  for (let i = 0; i < 160; i++) {
    const u = ((hash3(i, 1, 91) % 1000) / 1000 - 0.5) * W2 * 2;
    const v = top + ((hash3(i, 2, 91) % 1000) / 1000) * -top;
    if (!inside(u, v)) continue;
    const a = ((hash3(i, 3, 91) % 100) / 100) * Math.PI;
    const l = 3 + (i % 4);
    p.capsule(u - Math.cos(a) * l, v - Math.sin(a) * l, u + Math.cos(a) * l, v + Math.sin(a) * l, 1.1, 0.9, v < top + 70 ? { ramp: 'bone', base: 1, shadow: 1, light: 1 } : OLD);
  }
  const rows = 11;
  for (let ri = 0; ri < rows; ri++) {
    const vy = top + 14 + ri * 15.5;
    const dim = ri < 4 ? 2 : ri < 7 ? 1 : 0;
    const n = 13 + (ri % 3);
    for (let i = 0; i < n; i++) {
      const h = hash3(ri, i, 77);
      const u = -W2 + ((i + 0.5 + ((h % 100) / 100 - 0.5) * 0.7) / n) * W2 * 2;
      const v = vy + ((h >> 8) % 9) - 4;
      if (!inside(u, v - 4) || !inside(u - 4, v) || !inside(u + 4, v)) continue;
      const kind = (h >> 4) % 7;
      const r = 4.4 + ((h >> 12) % 4) * 0.8 - dim * 0.5;
      const tilt = (((h >> 16) % 9) - 4) * 0.07;
      if (kind === 0) {
        // a loose mandible wedged sideways
        p.with({ pivot: [u, v], angle: tilt * 3 }, () => p.chain([[u - r, v - r * 0.3], [u - r * 0.6, v + r * 0.4], [u + r * 0.6, v + r * 0.4], [u + r, v - r * 0.3]], 1.4, 1.2, dim > 1 ? OLD : JAW));
        continue;
      }
      if (kind === 1) {
        // a long bone jammed between the skulls
        p.capsule(u - r * 1.4, v + r * 0.6, u + r * 1.4, v - r * 0.5, 1.4, 1.2, dim > 1 ? OLD : JAW);
        continue;
      }
      // a skull; the singers' jaws work in a wave across the wall
      const singer = kind >= 5;
      const open = singer ? Math.max(0, Math.sin(c.wave + i * 0.9 + ri * 1.3)) * c.open * (1 - c.clench) : 0.15 + ((h >> 20) % 3) * 0.1;
      const high = ri < 4;
      wallSkull(p, f, u, v, r, open, tilt, dim, ri * 31 + i, (high ? opts.sopranoBroken : opts.bassBroken) && (i + ri) % 3 === 0);
    }
  }
  // the two great bass skulls low on either side, jaws as wide as a man
  for (const sd of [-1, 1]) {
    const open = Math.max(0.1, Math.sin(c.wave * 0.5 + sd)) * c.open * (1 - c.clench);
    wallSkull(p, f, sd * 72, -66, 17, open * 1.1, sd * -0.08, 0, 31 + sd, opts.bassBroken);
  }
  // the rim: jaws jutting out of the top edge against the dark
  for (let i = 0; i < 12; i++) {
    const u = -W2 + 10 + i * ((W2 * 2 - 20) / 11);
    const v = rim(u) + 2;
    p.with({ pivot: [u, v], angle: (i % 2 ? 1 : -1) * 0.5 - 0.1 }, () => p.chain([[u - 4, v - 3], [u - 2.5, v + 1.5], [u + 2.5, v + 1.5], [u + 4, v - 3]], 1.1, 0.9, OLD));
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
  // the floor sinks into the pit: a wide shadow, then broken flagstone lips, then the black
  p.ellipse(cx, cy, rx * 1.5, ry * 1.6, (_x, _y, nx, ny) => (Math.hypot(nx, ny) > 0.8 ? PAL.night[1]! : PAL.night[0]!));
  p.ellipse(cx, cy, rx * 1.12, ry * 1.25, (x, y, nx, ny) => {
    const d = Math.hypot(nx, ny);
    return tone({ ramp: 'bone', base: 1, shadow: 1, light: 1 }, -nx * 0.4 - ny * 0.9 - 0.2, x, y);
  });
  const hole = Math.max(0.62, Math.min(1, open + 0.3));
  p.ellipse(cx, cy, rx * hole, ry * hole, (_x, _y, nx, ny) => (Math.hypot(nx, ny) > 0.78 ? (ny < 0 ? BL[1]! : BL[2]!) : ny > 0.2 ? V[0]! : INK));
  // the rings of teeth, pointing inward
  for (const ring of [1.0, 0.78]) {
    const n = Math.max(8, Math.floor(rx * ring * p.s * 0.5));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      if (broken && hash3(i, 3, 9) % 3 === 0) continue;
      const x0 = cx + Math.cos(a) * rx * ring * hole;
      const y0 = cy + Math.sin(a) * ry * ring * hole;
      const x1 = cx + Math.cos(a) * rx * (ring - 0.2) * hole;
      const y1 = cy + Math.sin(a) * ry * (ring - 0.25) * hole;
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
    const curl = t > 0.75 ? (t - 0.75) * 4 : 0;
    pts.push([16 * t + Math.sin(t * 2.2) * 26 + swing * t - curl * 10, -4 - Math.sin(Math.min(1, t * 1.1) * Math.PI) * (34 + c.lash * 30) - curl * 8 + t * 1.5, 10 + t * (30 + c.lash * 60)]);
  }
  const cut = severed ? 4 : n;
  const P2 = pts.slice(0, cut + 1).map(P);
  p.chain(P2, 6 * k(10), (severed ? 4.6 : 1.4) * k(pts[cut]![2]), (s, t, x, y) => {
    // wet grey-pink meat, a dark groove down its middle, blood pooled on the underside
    if (Math.abs(s) < 0.1) return BL[1]!;
    if (s > 0.65) return hash3(x, y, 3) % 6 ? PAL.flesh[3]! : BL[6]!;
    if (s > 0.1) return PAL.flesh[2]!;
    if (s > -0.45) return PAL.flesh[1]!;
    void t;
    return BL[1]!;
  });
  // hooked teeth along its upper edge, every other segment
  for (let i = 1; i < P2.length - 1; i += 2) {
    const [x0, y0] = P2[i]!;
    const [x1, y1] = P2[i + 1]!;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const L = Math.hypot(dx, dy) || 1;
    const kk = k(pts[i]![2]);
    const sd = (dx / L) * -0.7 + (dy / L) * 0 > 0 ? 1 : -1; // the side facing up
    const bx = x0 - (dy / L) * sd * 4.6 * kk;
    const by = y0 + (dx / L) * sd * 4.6 * kk;
    p.poly([[bx - (dx / L) * 1.1 * kk, by - (dy / L) * 1.1 * kk], [bx + (dx / L) * 1.1 * kk, by + (dy / L) * 1.1 * kk], [bx - (dy / L) * sd * 3.2 * kk + (dx / L) * 1.4 * kk, by + (dx / L) * sd * 3.2 * kk + (dy / L) * 1.4 * kk]], (px) => (px % 2 ? B[4]! : B[5]!));
  }
  if (severed) {
    const [ex, ey] = P2[P2.length - 1]!;
    woundRing(p, ex, ey, 5, 3.6, 'fresh', 7);
    spurt(p, ex, ey, 1, -1, f.frame, 'fresh', f.body.bleed ? 1.3 : 1, 3);
    const lost = pts.slice(cut + 2).map((v) => P([v[0] + 20, -2, v[2] - 6]));
    if (lost.length > 1) p.chain(lost, 4, 2.4, (s) => (s > 0.3 ? BL[4]! : BL[2]!));
  }
}

/** An articulated bony arm: shoulder ball, humerus, elbow knob, paired forearm bones, a long-fingered hand. */
function bonyArm(p: Painter, sh: Pt, el: Pt, wr: Pt, m: Material, fingers: number, spread: number): void {
  p.sphere(sh[0], sh[1], 2.8, 2.6, m);
  p.capsule(sh[0], sh[1], el[0], el[1], 1.8, 1.4, m);
  p.sphere(el[0], el[1], 2.0, 1.7, m);
  const dx = wr[0] - el[0];
  const dy = wr[1] - el[1];
  const L = Math.hypot(dx, dy) || 1;
  const nx = -dy / L;
  const ny = dx / L;
  p.capsule(el[0] + nx * 0.8, el[1] + ny * 0.8, wr[0] + nx * 0.5, wr[1] + ny * 0.5, 1.0, 0.8, m);
  p.capsule(el[0] - nx * 0.8, el[1] - ny * 0.8, wr[0] - nx * 0.5, wr[1] - ny * 0.5, 0.9, 0.7, shifted(m, -1));
  const a0 = Math.atan2(dy, dx);
  for (let i = 0; i < fingers; i++) {
    const a = a0 + (i - (fingers - 1) / 2) * spread;
    const k1: Pt = [wr[0] + Math.cos(a) * 4, wr[1] + Math.sin(a) * 4];
    const k2: Pt = [k1[0] + Math.cos(a + 0.35) * 3.4, k1[1] + Math.sin(a + 0.35) * 3.4];
    p.chain([[wr[0], wr[1]], k1, k2], 0.7, 0.4, m);
  }
}

/** The conductor: a gaunt shape under a tattered funerary shroud, a hood full of jaws, bony arms keeping time with
 * a femur baton, a violet void showing through a tear where its heart should be. */
function conductor(p: Painter, f: FrameCtx, c: CPose, half: 0 | -1 | 1, opts: { caved: boolean }): void {
  const sw = c.sway + half * 14;
  const shY = -112;
  const clip = half === 0 ? undefined : (u: number) => (half < 0 ? u < sw + 0.5 : u > sw - 0.5);
  const draw = () => {
    // the shroud: from the hood to the floor, hanging in ragged strips, stained bone-white linen gone grey
    const hem = (u: number) => -2 - ((hash3(Math.floor((u + 40) * 0.6), 3, 5) % 5) * 1.8) + Math.sin(u * 0.4 + f.frame * 0.3) * 1.2;
    p.region(sw - 26, shY - 34, sw + 26, 0, (u, v) => {
      // sloped shoulders, a waist cinched by a cord, the shroud flaring to the floor
      const waistY = -76;
      const hw2 = v < shY + 6 ? 9 + (v - (shY - 6)) * 0.6 : v < waistY ? lerp(16, 10.5, (v - (shY + 6)) / (waistY - shY - 6)) : lerp(10.5, 24, ((v - waistY) / -waistY) ** 0.8);
      return v > shY - 6 && Math.abs(u - sw) < hw2 + Math.sin(v * 0.3) * 0.8 && v < hem(u);
    }, (x, y, u, v) => {
      const nx = (u - sw) / 24;
      const fold = Math.sin((u - sw) * 0.55 + Math.max(0, v - shY) * 0.02);
      let sh = -nx * 0.8 + fold * 0.45 - 0.1;
      if (v > -14) sh -= 0.3;
      const stain2 = fbm2(u * 0.12, v * 0.12, 13);
      if (stain2 > 0.66) return sh > 0 ? B[2]! : PAL.rust[1]!;
      if (stain2 < 0.3 && v > -40) return sh > 0 ? BL[2]! : BL[1]!; // old blood soaked up from the floor
      return sh > 0.55 ? B[3]! : sh > 0.05 ? B[2]! : sh > -0.45 ? S[3]! : S[1]!;
    });
    // torn strips hanging below the hem, swaying
    if (p.detail >= 1) for (let i = 0; i < 6; i++) {
      const u = sw - 20 + i * 8 + ((hash3(i, 9, 2) % 3) - 1);
      p.chain([[u, hem(u) - 1], [u + Math.sin(f.frame * 0.4 + i) * 1.2, hem(u) + 3]], 1.2, 0.5, (s2) => (s2 > 0 ? B[2]! : S[2]!));
    }
    // the cord at the waist, knotted, its ends hanging
    p.chain([[sw - 11, -76], [sw, -75], [sw + 11, -76.5]], 0.9, 0.9, (s2, _t, x, y) => ((x + y) % 3 === 0 ? PAL.rust[1]! : s2 > 0.2 ? PAL.rust[3]! : PAL.rust[2]!));
    p.chain([[sw + 3, -75], [sw + 4, -66], [sw + 2.5, -60]], 0.5, 0.4, () => PAL.rust[2]!);
    // fold creases (darkest step) radiating from the shoulders, a lit ridge beside each
    if (p.detail >= 1) {
      for (let i = 0; i < 5; i++) {
        const x0 = sw - 8 + i * 4;
        const x1 = sw - 19 + i * 9.5;
        p.line(x0, -73, x1, -6, S[1]!);
        if (p.detail >= 2) p.line(x0 - 1, -72, x1 - 1, -8, B[3]!);
      }
    }
    // a tear over the chest: the violet void inside, emissive
    p.ellipse(sw + 1, -88, 7, 10, S[0]!);
    p.glow(() => {
      p.ellipse(sw + 1, -88, 5.5, 7, (x, y, nx, ny) => {
        const d = Math.hypot(nx, ny);
        return d > 0.8 ? ((x + y + f.frame) % 2 ? V[3]! : 0) : d > 0.45 ? V[5]! : V[6]!;
      });
      p.dot(sw + 1, -88, B[7]!);
    });
    p.polyline([[sw - 6, -98], [sw - 4, -92], [sw - 7, -86], [sw - 4, -80]], B[2]!);
    if (opts.caved) {
      stain(p, [[sw + 2, -80], [sw + 3, -66], [sw + 2, -52]], 1.4, KIND, 41);
      drip(p, sw + 2, -52, 3, f.frame, KIND, 43, 0.6, true, 0);
    }
    // arms out of the shroud's sleeves: the baton arm beating time, the other hand raised, fingers spread
    const up = c.raise;
    const a = -2.2 + c.beat * 0.8 - up * 0.6;
    const sh: Pt = [sw - 15, shY + 4];
    const el: Pt = [sh[0] + Math.cos(a) * 22, sh[1] + Math.sin(a) * 22];
    const wr: Pt = [el[0] + Math.cos(a - 0.6) * 20, el[1] + Math.sin(a - 0.6) * 20];
    // the sleeve hangs off the upper arm in a ragged bell
    p.chain([sh, [sh[0] + Math.cos(a) * 12, sh[1] + Math.sin(a) * 12 + 5], [sh[0] + Math.cos(a) * 15, sh[1] + Math.sin(a) * 15 + 12]], 4.5, 2.2, (s2) => (s2 > 0.3 ? B[3]! : s2 > -0.3 ? B[2]! : S[2]!));
    bonyArm(p, sh, el, wr, JAW, 4, 0.3);
    const ba = a - 0.9;
    p.capsule(wr[0], wr[1], wr[0] + Math.cos(ba) * 30, wr[1] + Math.sin(ba) * 30, 1.2, 0.9, { ramp: 'bone', base: 5, shadow: 2, light: 2, specular: true });
    p.sphere(wr[0] + Math.cos(ba) * 31, wr[1] + Math.sin(ba) * 31, 1.8, 1.6, { ramp: 'bone', base: 5, shadow: 2, light: 2, specular: true });
    const b2 = -0.9 - c.beat * 0.5 - up * 0.7;
    const sh2: Pt = [sw + 15, shY + 4];
    const el2: Pt = [sh2[0] + Math.cos(b2) * 22, sh2[1] + Math.sin(b2) * 22];
    const wr2: Pt = [el2[0] + Math.cos(b2 + 0.5) * 20, el2[1] + Math.sin(b2 + 0.5) * 20];
    p.chain([sh2, [sh2[0] + Math.cos(b2) * 12, sh2[1] + Math.sin(b2) * 12 + 5], [sh2[0] + Math.cos(b2) * 15, sh2[1] + Math.sin(b2) * 15 + 12]], 4.5, 2.2, (s2) => (s2 > 0.3 ? B[2]! : s2 > -0.3 ? S[3]! : S[2]!));
    bonyArm(p, sh2, el2, wr2, shifted(JAW, -1), 5, 0.32);
    // the hood: deep, pointed, full of jaws stacked one inside the next, two teal pricks far inside
    // the hood: leaning forward over sloped shoulders, a mouth of jaws stacked inside it
    const hy = shY - 4;
    p.poly([[sw - 10, hy + 7], [sw - 11, hy - 5], [sw - 8, hy - 14], [sw - 2, hy - 20], [sw + 4, hy - 21], [sw + 8, hy - 14], [sw + 11, hy - 5], [sw + 10, hy + 7]], (x, y) => {
      const [u, v] = p.U(x + 0.5, y + 0.5);
      const e = ((u - sw) / 6.2) ** 2 + ((v - hy + 3) / 9.5) ** 2;
      if (e < 1 && v < hy + 6) return e > 0.72 ? S[1]! : S[0]!;
      const sh = -(u - sw) / 11 * 0.8 - (v - hy + 12) / 20 * 0.3;
      return sh > 0.35 ? B[3]! : sh > -0.1 ? B[2]! : sh > -0.5 ? S[3]! : S[1]!;
    });
    for (let i = 0; i < 2; i++) {
      const open = Math.max(0.15, Math.sin(c.wave * 1.3 - i)) * c.open;
      mouth(p, f, sw, hy - 4 + i * 5.5, 8 - i * 1.5, open * 0.8, 77 + i);
    }
    p.glow(() => {
      p.dot(sw - 2.2, hy - 8, T[6]!);
      p.dot(sw + 2.2, hy - 8, T[6]!);
    });
  };
  if (clip) p.clipTo((u) => clip(u), draw);
  else draw();
  if (half !== 0) {
    // the split: raw, black ichor, bone splinters along the cut
    p.region(sw - 2, shY - 36, sw + 2, 0, (u) => Math.abs(u - sw) < 1.2, (x, y) => (hash3(x, y, 3) % 3 ? BL[1]! : B[5]!));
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
