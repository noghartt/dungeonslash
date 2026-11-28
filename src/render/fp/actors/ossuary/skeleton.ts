// skeleton_soldier, first-person front view: rusted kettle helm with a mail aventail, ghost-teal eyes in deep
// sockets, a rusted pauldron on the sword shoulder with a strap across the ribs, a notched gladius raised in the
// right hand, a rotten red tabard on a rope belt, sinew at the joints (the side-view identity:
// src/render/pixel/styleframe/skeleton-soldier.ts). Undead: wounds ooze clotted ichor, bone splinters.
// Design units: 1 u = 1/100 world unit, origin between the feet, y up is negative. Height 0.86 with the helm.

import { fbm2, hash3 } from '../../../pixel/prng';
import { PAL } from '../../../pixel/palette';
import { tone, type Material } from '../../../pixel/materials';
import { bayer4 } from '../../../pixel/dither';
import { clamp, lerp, lerpPt, shifted, type Painter, type Pt } from './paint';
import { bloodTones, drip, neckNub, pool, splinteredBone, stain, woundRing } from './gore';
import type { FpEnemyDef, FpEnemyState, FpGibPart, FrameCtx } from './types';

const B = PAL.bone;
const BL = PAL.blood;
const R = PAL.rust;
const ST = PAL.steel;
const T = PAL.teal;
const INK = PAL.stone[0]!;

const BONE: Material = { ramp: 'bone', base: 4, shadow: 2, light: 2, specular: true };
const BONE_D = shifted(BONE, -1);
const STEEL: Material = { ramp: 'steel', base: 4, shadow: 2, light: 2, specular: true };
const RUST_IRON: Material = { ramp: 'rust', base: 3, shadow: 2, light: 2, specular: true };
const LEATHER: Material = { ramp: 'rust', base: 2, shadow: 1, light: 1 };
const KIND = 'undead' as const;

/** Pose parameters of one frame. */
interface SkPose {
  /** upper body sink (design units) */
  bob: number;
  /** lateral lean of the upper body about the pelvis (radians, + = clockwise) */
  lean: number;
  /** extra head tilt about the neck */
  head: number;
  /** jaw drop (design units) */
  jaw: number;
  /** sword arm raise (radians about the shoulder) */
  sword: number;
  /** off-hand claw curl 0..1 */
  claw: number;
  /** tabard hem sway (design units) */
  sway: number;
  /** horizontal shift of the whole figure */
  dx: number;
  /** ghost eye brightness 0..2 (0 = out) */
  eye: number;
}

function poseFor(f: FrameCtx): SkPose {
  const ph = (f.frame / f.frames) * Math.PI * 2;
  const breath = Math.sin(ph);
  const chatter = f.frame % 16 >= 10 && f.frame % 16 < 14 ? (f.frame % 2 ? 0.9 : 0.2) : 0;
  const base: SkPose = {
    bob: breath > 0.35 ? 0.9 : breath < -0.35 ? 0 : 0.45,
    lean: Math.sin(ph) * 0.012,
    head: Math.sin(ph + 1) * 0.03,
    jaw: chatter,
    sword: Math.sin(ph + 0.4) * 0.03,
    claw: f.frame % 16 < 8 ? 0 : 1,
    sway: Math.round(Math.sin(ph + 0.8) * 1.2),
    dx: 0,
    eye: f.frame % 16 === 6 ? 1 : 2,
  };
  if (f.state === 'hit') {
    // recoil: knocked to one side, head snapped back, jaw thrown open, then recovering
    const k = [1, 0.85, 0.6, 0.35, 0.15, 0.05, 0, 0][f.frame] ?? 0;
    return { ...base, bob: 1.2 * k, lean: -0.11 * k, head: -0.07 * k, jaw: 1.4 * k + base.jaw * (1 - k), sword: 0.28 * k, dx: -2.2 * k, claw: 1, eye: 2 };
  }
  if (f.state === 'decapitated') {
    // headless stagger
    return { ...base, lean: Math.sin(ph) * 0.05 + 0.03, sword: -0.35 + Math.sin(ph + 1) * 0.06, dx: Math.sin(ph) * 0.8, claw: 1 };
  }
  if (f.state === 'severed_arm') return { ...base, lean: 0.05 + base.lean, sway: base.sway };
  return base;
}

// ---- legs, pelvis, tabard ------------------------------------------------------------------------------------

interface Leg {
  hip: Pt;
  knee: Pt;
  ankle: Pt;
  side: -1 | 1;
}

function legs(): [Leg, Leg] {
  return [
    { hip: [-6.4, -39], knee: [-10.2, -21.6], ankle: [-11.2, -3.6], side: -1 },
    { hip: [6.4, -39], knee: [10.2, -21.6], ankle: [11.2, -3.6], side: 1 },
  ];
}

function sinewLine(p: Painter, pts: readonly Pt[]): void {
  if (p.detail < 1) return;
  p.polyline(pts, (x, y) => ((x + y) % 3 === 0 ? PAL.flesh[1]! : BL[2]!));
}

function leg(p: Painter, l: Leg): void {
  const k = l.side;
  const sh = k > 0 ? -1 : 0;
  const bone = shifted(BONE, sh);
  const [hx, hy] = l.hip;
  const [kx, ky] = l.knee;
  const [ax, ay] = l.ankle;
  // femur (slightly bowed outward)
  p.chain([[hx, hy], [lerp(hx, kx, 0.5) + k * 0.5, lerp(hy, ky, 0.5)], [kx, ky - 1]], 1.7, 1.35, bone);
  // tibia (inner) and fibula (outer) with a gap between
  p.capsule(kx - k * 0.6, ky + 1.2, ax - k * 0.7, ay - 0.8, 1.3, 0.95, bone);
  p.capsule(kx + k * 2.1, ky + 1.4, ax + k * 1.5, ay - 0.4, 0.6, 0.5, shifted(BONE, sh - 1));
  // tibial plateau and condyles, kneecap
  p.sphere(kx - k * 0.2, ky + 1.0, 2.2, 0.9, bone);
  p.sphere(kx, ky - 0.4, 2.3, 1.35, bone);
  p.sphere(kx - k * 0.15, ky - 0.9, 1.2, 1.45, bone, 0.2);
  if (p.detail >= 2) p.dot(kx - k * 0.15 - 0.4, ky - 1.6, B[7]!);
  // ankle knobs (malleoli), tarsals, metatarsals fanned toward the camera, toes
  p.sphere(ax - k * 1.4, ay - 0.4, 0.9, 0.9, bone);
  p.sphere(ax + k * 1.5, ay - 0.1, 0.8, 0.8, shifted(bone, -1));
  p.sphere(ax, ay + 1.0, 2.0, 1.1, bone);
  const toes = p.detail >= 2 ? [-1.7, -0.6, 0.5, 1.6] : p.detail === 1 ? [-1.4, 0, 1.4] : [-1, 1];
  for (const o of toes) {
    const tx = ax + o * 1.2 + k * 0.35;
    p.capsule(ax + o * 0.55, ay + 1.4, tx, -0.7, 0.42, 0.38, bone);
    if (p.detail >= 1) p.dot(tx, -0.25, B[5]!);
  }
  // sinew strands across the knee and ankle
  sinewLine(p, [[kx - k * 2.2, ky - 2.2], [kx - k * 1.4, ky + 0.6], [kx - k * 1.8, ky + 3.4]]);
  if (p.detail >= 2) sinewLine(p, [[ax + k * 0.6, ay - 2.6], [ax + k * 0.9, ay - 0.6]]);
}

function tabardHem(u: number, seed: number, sway: number, base: number): number {
  // ragged hem: strips of different length, a few long tatters
  const col = Math.floor((u + 40) * 0.95);
  const h = hash3(col, 5, seed) % 100;
  const long = h < 14 ? 4.2 : h < 40 ? 2.0 : 0;
  const fray = ((hash3(Math.floor((u + 40) * 2.6), 9, seed) % 100) / 100) * 1.1;
  return base + long + fray + sway * 0.35 * (long > 0 ? 1.5 : 1);
}

/** Band index of a light value with a narrow dithered edge at each threshold (cloth is soft, not noisy). */
function bandOf(l: number, edges: readonly number[], x: number, y: number, soft = 0.16): number {
  const d = (bayer4(x, y) - 0.5) * soft;
  let i = 0;
  for (const e of edges) if (l + d > e) i++;
  return i;
}

/** Light of hanging cloth: folds fanning from the belt, lit from the left. */
function foldLight(u: number, v: number, top: number, period: number, phase: number, sway: number): number {
  const dv = v - top;
  const fan = u / (1 + dv * 0.018);
  const ph = (fan + sway * 0.12 * (dv / 20)) / period + phase + Math.sin(dv * 0.22 + u) * 0.05;
  return Math.sin(ph * Math.PI * 2) * 0.85 + Math.sin(ph * Math.PI * 6 + 1) * 0.15 - u * 0.04;
}

function tabard(p: Painter, f: FrameCtx, pose: SkPose, back: boolean): void {
  const sway = pose.sway;
  if (back) {
    // side / back flaps behind the legs, darker
    for (const k of [-1, 1] as const) {
      const top = -44.4;
      p.region(k < 0 ? -13 : 4.5, top, k < 0 ? -4.5 : 13, -22, (u, v) => {
        const au = u * k;
        if (v < top) return false;
        const t = (v - top) / 15;
        return au > lerp(4.8, 5.4, t) && au < lerp(10.2, 12.2, t) && v < tabardHem(u, 23, sway, -30.2);
      }, (x, y, u, v) => {
        let l = foldLight(u, v, top, 2.9, 0.3, sway) - (k > 0 ? 0.45 : 0);
        if (v - top < 1.2) l -= 0.6;
        return BL[bandOf(l, [-0.5, 0.45], x, y)]!;
      });
    }
    return;
  }
  // front panel hanging from the belt between the legs
  const top = -44.6;
  const half = (v: number) => lerp(5.3, 6.1, (v - top) / 20);
  const hemBase = -24.6;
  p.region(-8, top, 8, -18, (u, v) => v >= top && Math.abs(u) < half(v) && v < tabardHem(u, 17, sway, hemBase), (x, y, u, v) => {
    const dv = v - top;
    let l = foldLight(u, v, top, 3.6, 0.1, sway);
    if (dv < 1.1) l -= 0.75; // shadow under the belt
    if (dv > 15) l -= 0.25;
    const st = fbm2(u * 0.3, v * 0.3, 41);
    if (st > 0.64) l -= 0.6; // grime
    let ci = 1 + bandOf(l, [-0.55, 0.05, 0.62], x, y);
    // faded ochre trim along the edges and above the hem (the old heraldry)
    if (p.detail >= 1) {
      const edge = half(v) - Math.abs(u);
      const trim = edge > 0.45 && edge < (p.detail >= 2 ? 1.05 : 1.25);
      const hemTrim = v > hemBase - 2.6 && v < hemBase - 1.7;
      if ((trim || hemTrim) && hash3(Math.floor(u * 2), Math.floor(v * 2), 6) % 5 !== 0) {
        return l > 0 ? R[4]! : l > -0.6 ? R[3]! : R[2]!;
      }
    }
    if (p.detail >= 2 && hash3(x, y, 13) % 37 === 0) ci = Math.max(1, ci - 1);
    return BL[Math.min(4, ci)]!;
  });
  // moth holes and a tear (show the dark behind; the outline inks their rims)
  if (p.detail >= 1) {
    const holes: [number, number, number][] = [[-2.4, -33.4, 0.7], [2.9, -29.4, 0.55], [0.8, -38.2, 0.45]];
    for (const [hx, hy, hr] of holes.slice(0, p.detail >= 2 ? 3 : 1)) {
      p.erase(hx - hr * 1.3, hy - hr, hx + hr * 1.3, hy + hr, (u, v) => (u - hx) ** 2 / (hr * 1.2) ** 2 + (v - hy) ** 2 / hr ** 2 <= 1);
    }
    // a frayed tear running up from the hem
    p.erase(0.6, -31, 2.6, -22, (u, v) => v > -30.2 + Math.abs(u - 1.5) * 3.0 && Math.abs(u - 1.5) < 0.4 + (v + 30) * 0.05);
  }
}

function belt(p: Painter): void {
  // rope belt with a knot, ends hanging
  p.chain([[-9.8, -44.6], [-4, -45.1], [3, -45.0], [9.8, -44.4]], 0.75, 0.75, (s, _t, x, y) => {
    const twist = (x + y * 2) % 4;
    if (s > 0.3) return twist === 0 ? R[3]! : R[5]!;
    if (s < -0.4) return R[1]!;
    return twist === 0 ? R[2]! : R[4]!;
  });
  p.sphere(2.6, -44.5, 1.3, 1.1, { ramp: 'rust', base: 4, shadow: 2, light: 1 });
  p.chain([[2.2, -43.6], [2.0, -41.5], [2.4, -39.6]], 0.42, 0.36, { ramp: 'rust', base: 3, shadow: 1, light: 1 });
  p.chain([[3.2, -43.6], [3.7, -41.2], [3.4, -40.2]], 0.42, 0.36, { ramp: 'rust', base: 3, shadow: 1, light: 1 });
}

function pelvisWings(p: Painter): void {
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
}

function lumbar(p: Painter): void {
  for (const y of [-46.4, -48.6, -50.8]) {
    p.capsule(-1.5, y + 0.1, -3.6, y - 0.3, 0.45, 0.35, BONE_D);
    p.capsule(1.5, y + 0.1, 3.6, y - 0.3, 0.45, 0.35, BONE_D);
    p.sphere(0, y, 1.85, 0.85, BONE);
  }
}

// ---- ribcage -------------------------------------------------------------------------------------------------

function ribcage(p: Painter, f: FrameCtx): void {
  const n = [4, 5, 6, 7][f.detail]!;
  const top = -64.2;
  const bot = -54.0;
  const pitchPx = ((bot - top) / (n - 1)) * p.s;
  const thickPx = Math.max(1, Math.round(pitchPx * 0.5));
  const r = (thickPx * 0.5) / p.s;
  // barrel: narrow under the collarbones, widest two thirds down
  const width = (v: number) => 6.6 + 4.6 * Math.sin(Math.min(1, v * 1.2) * Math.PI * 0.58);
  const ribPts = (i: number, k: number): Pt[] => {
    const v = i / (n - 1);
    const ys = lerp(top, bot, v);
    const w = width(v);
    // true ribs meet the sternum; false ribs climb the costal arch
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
  // back ribs and the dark of the chest, glimpsed through the gaps
  if (f.detail >= 2) {
    for (let i = 0; i < n - 1; i++) {
      for (const k of [-1, 1] as const) {
        const a = ribPts(i, k);
        const b = ribPts(i + 1, k);
        const m = a.map((pa, j) => lerpPt(pa, b[j]!, 0.5));
        p.line(m[1]![0], m[1]![1] + 0.6, m[3]![0], m[3]![1] + 1.4, k < 0 ? B[2]! : B[1]!);
      }
    }
  }
  for (let i = 0; i < n; i++) {
    for (const k of [-1, 1] as const) {
      const pts = ribPts(i, k);
      const sh = k > 0 ? -1 : 0;
      // costal cartilage (yellowed, darker) then the rib
      p.capsule(pts[0]![0], pts[0]![1], pts[1]![0], pts[1]![1], r * 0.9, r, shifted(BONE, sh - 1), 0.5);
      p.chain(pts.slice(1), r, r * 0.85, shifted(BONE, sh), 0.5);
      if (f.detail >= 3) p.dot(pts[2]![0] - 0.3 * k, pts[2]![1] - r * 0.6, B[6 + sh]!);
    }
  }
  // sternum: manubrium, body with joint ridges, xiphoid
  p.poly([[-2.0, -65.3], [2.0, -65.3], [1.6, -62.6], [1.3, -55], [0.55, -53.2], [0, -52.2], [-0.55, -53.2], [-1.3, -55], [-1.6, -62.6]], (x, y) => {
    const [u] = p.U(x + 0.5, y + 0.5);
    return tone(BONE, u < -0.5 ? 0.62 : u < 0.5 ? 0.2 : -0.3, x, y);
  });
  if (f.detail >= 2) for (const y of [-62.6, -59.6, -56.8]) p.line(-1.1, y, 1.1, y, B[3]!);
  // clavicles, rising to the hunched shoulders
  for (const k of [-1, 1] as const) {
    p.chain([[k * 1.8, -65.0], [k * 5.6, -66.1], [k * 9.6, -66.3], [k * 12.0, -67.4]], 0.9, 0.8, shifted(BONE, k > 0 ? -1 : 0));
  }
  // dried flesh and sinew clinging to the lower ribs
  if (f.detail >= 1) {
    p.chain([[5.0, -57.6], [5.7, -55.2], [5.2, -53.0], [5.9, -50.2]], 0.55, 0.3, (s, _t, x, y) => (s > 0.3 ? PAL.flesh[2]! : hash3(x, y, 3) % 3 ? PAL.flesh[1]! : BL[2]!));
    stain(p, [[-6.2, -58.8], [-6.8, -56.6]], 0.45, KIND, 5);
  }
  if (f.detail >= 2) {
    sinewLine(p, [[-8.8, -60.4], [-8.2, -57.4], [-8.9, -54.8]]);
    p.dot(6.2, -49.4, BL[2]!);
  }
}

function neck(p: Painter): void {
  for (const y of [-65.6, -67.1]) {
    p.sphere(0, y, 1.35, 0.62, BONE_D);
  }
}

// ---- arms ------------------------------------------------------------------------------------------------------

const SH_L: Pt = [-12.8, -65.4];
const SH_R: Pt = [12.8, -65.4];

function humerus(p: Painter, a: Pt, b: Pt, sh: number): void {
  p.sphere(a[0], a[1], 2.0, 1.9, shifted(BONE, sh));
  p.capsule(a[0], a[1], b[0], b[1], 1.55, 1.25, shifted(BONE, sh));
  p.sphere(b[0], b[1], 1.75, 1.3, shifted(BONE, sh));
}

function forearm(p: Painter, a: Pt, b: Pt, sh: number): void {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  const nx = (-dy / len) * 0.85;
  const ny = (dx / len) * 0.85;
  p.capsule(a[0] + nx, a[1] + ny, b[0] + nx * 0.7, b[1] + ny * 0.7, 0.85, 0.65, shifted(BONE, sh));
  p.capsule(a[0] - nx, a[1] - ny, b[0] - nx * 0.7, b[1] - ny * 0.7, 0.75, 0.6, shifted(BONE, sh - 1));
}

/** The off hand: a bony claw, fingers curled (curl 0..1). */
function claw(p: Painter, w: Pt, curl: number, sh: number): void {
  const m = shifted(BONE, sh);
  p.sphere(w[0], w[1] + 0.6, 1.25, 1.0, m);
  const fingers = p.detail >= 1 ? [-1.5, -0.5, 0.5, 1.5] : [-1, 1];
  for (const o of fingers) {
    const kx = w[0] + o * 0.75;
    const ky = w[1] + 3.2;
    p.capsule(w[0] + o * 0.45, w[1] + 1.2, kx, ky, 0.45, 0.4, m);
    const mx = kx + o * 0.25 + (curl ? -0.3 : 0);
    const my = ky + 1.7 - curl * 0.3;
    p.capsule(kx, ky, mx, my, 0.4, 0.36, m);
    const tx = mx - 0.5 - curl * 0.5;
    const ty = my + 1.2 - curl * 0.6;
    p.capsule(mx, my, tx, ty, 0.34, 0.25, shifted(m, -1));
    if (p.detail >= 2) p.dot(kx - 0.3, ky - 0.2, B[6]!);
  }
  // thumb
  p.chain([[w[0] - 1.0, w[1] + 1.0], [w[0] - 2.2, w[1] + 2.6], [w[0] - 2.4, w[1] + 4.0]], 0.45, 0.32, m);
}

function pauldron(p: Painter, f: FrameCtx): void {
  p.with({ pivot: SH_L, angle: -0.42 }, () => pauldronLames(p, f));
}

function pauldronLames(p: Painter, f: FrameCtx): void {
  const [cx, cy] = SH_L;
  // three overlapping lames of rusted steel cupping the shoulder, the lowest drawn first; the cop is a dome
  const lames: [number, number, number, number][] = [
    [cx - 0.6, cy + 4.4, 4.3, 2.4],
    [cx - 0.3, cy + 2.2, 4.9, 2.8],
    [cx, cy - 0.7, 5.4, 3.7],
  ];
  lames.forEach(([ex, ey, rx, ry], li) => {
    const k = 2 - li; // 0 = cop
    const lip = (nx: number) => ey + ry * 0.38 - nx * nx * ry * 0.38;
    p.region(ex - rx - 0.5, ey - ry - 0.5, ex + rx + 0.5, ey + ry, (u, v) => {
      const nx = (u - ex) / rx;
      const ny = (v - ey) / ry;
      return nx * nx + ny * ny <= 1 && v < lip(nx);
    }, (x, y, u, v) => {
      const nx = (u - ex) / rx;
      const ny = (v - ey) / ry;
      const edge = lip(nx) - v;
      const rust = fbm2(u * 0.6, v * 0.6, 7 + k);
      // rolled lower lip catches the light; a dark seam above it
      if (edge < 0.45) return rust > 0.62 ? R[5]! : nx < -0.1 ? ST[7]! : nx < 0.5 ? ST[6]! : ST[5]!;
      if (edge < 0.9) return ST[1]!;
      let s = -nx * 0.85 - ny * 0.55 + (k === 0 ? 0.2 : 0);
      if (nx * nx + ny * ny > 0.78 && s < 0.2) s -= 0.3;
      if (rust > 0.6) return s > 0.45 ? R[5]! : s > -0.2 ? R[4]! : R[2]!;
      if (rust > 0.55) return s > 0 ? R[3]! : ST[2]!;
      return tone(STEEL, s, x, y);
    });
    // rivets along the lip
    if (f.detail >= 2) {
      for (const rx0 of k === 0 ? [-3.2, 0, 3.0] : [-2.6, 2.4]) {
        const ry0 = lip(rx0 / rx) - 1.45;
        p.dot(ex + rx0, ry0, ST[8]!);
        p.dot(ex + rx0 + 0.45, ry0 + 0.45, ST[1]!);
      }
    } else if (f.detail === 1 && k === 0) {
      p.dot(ex - 2.0, lip(-0.4) - 1.4, ST[7]!);
      p.dot(ex + 1.6, lip(0.3) - 1.4, ST[7]!);
    }
  });
  // a dent in the cop
  if (f.detail >= 2) p.ellipse(cx - 1.8, cy - 2.4, 1.0, 0.65, (_x, _y, nx, ny) => (nx + ny < -0.3 ? ST[2]! : nx + ny > 0.5 ? ST[7]! : ST[3]!));
}

function strap(p: Painter, f: FrameCtx): void {
  const pts: Pt[] = [[-9.6, -61.6], [-4, -59.9], [1.5, -58.3], [6.5, -56.8], [10.8, -55.6]];
  p.chain(pts, 0.85, 0.85, LEATHER);
  if (f.detail >= 2) {
    // stitches along the strap
    for (let i = 0; i < 9; i++) {
      const t = (i + 0.5) / 9;
      const seg = Math.min(pts.length - 2, Math.floor(t * (pts.length - 1)));
      const lt = t * (pts.length - 1) - seg;
      const a = pts[seg]!;
      const b = pts[seg + 1]!;
      p.dot(lerp(a[0], b[0], lt), lerp(a[1], b[1], lt) - 0.35, R[4]!);
    }
  }
  // buckle
  if (f.detail >= 1) {
    const [bx, by] = [0.2, -58.6];
    p.poly([[bx - 1.0, by - 1.1], [bx + 1.1, by - 0.8], [bx + 1.0, by + 1.1], [bx - 1.1, by + 0.8]], (x, y) => {
      const [u, v] = p.U(x + 0.5, y + 0.5);
      const inner = Math.abs(u - bx) < 0.45 && Math.abs(v - by) < 0.45;
      if (inner && f.detail >= 2) return R[1]!;
      return u < bx ? R[6]! : R[4]!;
    });
  }
}

function gladius(p: Painter, f: FrameCtx, hand: Pt, angle: number): void {
  // blade direction: up and outward
  const dir: Pt = [Math.sin(angle), -Math.cos(angle)];
  const nrm: Pt = [-dir[1], dir[0]];
  const at = (d: number, s = 0): [number, number] => [hand[0] + dir[0] * d + nrm[0] * s, hand[1] + dir[1] * d + nrm[1] * s];
  const L0 = 2.2;
  const L = 26;
  const hw = 1.6;
  // light comes from the upper left: which side of the blade faces it
  const litSide = nrm[0] * -0.7 + nrm[1] * -0.7 > 0 ? 1 : -1;
  const [x0, y0] = at(L0 - 1, -hw - 1);
  const [x1, y1] = at(L + 1, hw + 1);
  const bx0 = Math.min(x0, x1, at(L0, hw + 1)[0], at(L, -hw - 1)[0]);
  const bx1 = Math.max(x0, x1, at(L0, hw + 1)[0], at(L, -hw - 1)[0]);
  const by0 = Math.min(y0, y1, at(L0, hw + 1)[1], at(L, -hw - 1)[1]);
  const by1 = Math.max(y0, y1, at(L0, hw + 1)[1], at(L, -hw - 1)[1]);
  const notches = f.detail >= 1 ? [0.42, 0.64] : [];
  p.region(bx0, by0, bx1, by1, (u, v) => {
    const du = u - hand[0];
    const dv = v - hand[1];
    const d = du * dir[0] + dv * dir[1];
    const s = du * nrm[0] + dv * nrm[1];
    if (d < L0 || d > L) return false;
    const t = (d - L0) / (L - L0);
    // gladius: straight, a hair waisted, then a long point
    const w = t > 0.76 ? hw * (1 - (t - 0.76) / 0.24) + 0.15 : hw * (1 - Math.sin(t * Math.PI * 1.3) * 0.06);
    if (Math.abs(s) > w) return false;
    for (const nt of notches) if (Math.abs(t - nt) < 0.022 && s * -litSide > w - 0.75) return false;
    return true;
  }, (x, y, u, v) => {
    const du = u - hand[0];
    const dv = v - hand[1];
    const d = du * dir[0] + dv * dir[1];
    const s = (du * nrm[0] + dv * nrm[1]) * litSide;
    const t = (d - L0) / (L - L0);
    const w = t > 0.76 ? hw * (1 - (t - 0.76) / 0.24) + 0.15 : hw;
    const e = s / Math.max(w, 0.4);
    let col: number;
    if (e > 0.62) col = ST[7]!;
    else if (e > 0.12) col = ST[5]!;
    else if (e > -0.12 && f.detail >= 1 && t < 0.72) col = ST[3]!; // fuller
    else if (e > -0.6) col = ST[4]!;
    else col = ST[2]!;
    if (e > 0.12 && e < 0.4 && f.detail >= 2 && t < 0.72 && hash3(x, y, 5) % 6 === 0) col = ST[6]!;
    // rust bloom and old blood near the hilt / edge
    const rust = fbm2(u * 0.8, v * 0.8, 19);
    if (rust > 0.66) col = e > 0 ? R[4]! : R[3]!;
    if (t < 0.25 && rust < 0.3 && e < 0) col = BL[2]!;
    return col;
  });
  // crossguard (bronze), grip, pommel
  const g0 = at(L0, -2.8);
  const g1 = at(L0, 2.8);
  p.capsule(g0[0], g0[1], g1[0], g1[1], 0.65, 0.65, { ramp: 'rust', base: 5, shadow: 2, light: 2, specular: true });
  const gp = at(-2.2);
  p.capsule(at(1.2)[0], at(1.2)[1], gp[0], gp[1], 0.7, 0.7, (s, t, x, y) => ((Math.floor(t * 6) % 2) ? R[2]! : s > 0.2 ? R[3]! : R[1]!));
  const pm = at(-3.2);
  p.sphere(pm[0], pm[1], 1.15, 1.0, { ramp: 'rust', base: 5, shadow: 2, light: 2, specular: true });
}

/** Bony fist closed round the grip. */
function fist(p: Painter, hand: Pt, angle: number, sh: number): void {
  const dir: Pt = [Math.sin(angle), -Math.cos(angle)];
  const nrm: Pt = [-dir[1], dir[0]];
  const m = shifted(BONE, sh);
  const n = p.detail >= 2 ? 4 : p.detail === 1 ? 3 : 2;
  for (let i = 0; i < n; i++) {
    const d = -1.2 + (i / Math.max(1, n - 1)) * 2.4;
    const a: Pt = [hand[0] + dir[0] * d - nrm[0] * 1.4, hand[1] + dir[1] * d - nrm[1] * 1.4];
    const b: Pt = [hand[0] + dir[0] * d + nrm[0] * 1.1, hand[1] + dir[1] * d + nrm[1] * 1.1];
    p.capsule(a[0], a[1], b[0], b[1], 0.55, 0.5, m);
    if (p.detail >= 2) p.dot(b[0] - 0.3, b[1] - 0.3, B[6]!);
  }
}

// ---- head ------------------------------------------------------------------------------------------------------

const EYE_L: Pt = [-2.6, -74.2];
const EYE_R: Pt = [2.6, -74.2];

/** Eye socket: a rounded, scowling shape (the brow slopes down toward the nose). */
function socketInside(c: Pt, u: number, v: number, grow = 0): boolean {
  const k = c[0] < 0 ? 1 : -1; // toward the nose
  const du = u - c[0];
  const dv = v - c[1];
  const nx = Math.abs(du / (2.0 + grow));
  const ny = Math.abs((dv - 0.1) / (1.75 + grow));
  if (nx ** 2.6 + ny ** 2.6 > 1) return false;
  // the brow cuts the top: lower at the inner corner (a scowl)
  return dv > -1.1 - grow + du * k * 0.55;
}

function aventail(p: Painter, f: FrameCtx): void {
  for (const k of [-1, 1] as const) {
    p.poly([[k * 5.2, -77.6], [k * 8.9, -76.4], [k * 8.8, -70.2], [k * 7.8, -67.9], [k * 5.4, -68.6]], (x, y) => {
      const [u, v] = p.U(x + 0.5, y + 0.5);
      if (v > -69.2 + (hash3(x, 3, 9) % 3) * 0.45) return hash3(x, y, 1) % 2 ? ST[1]! : 0;
      const dark = k > 0 ? 1 : 0;
      if (f.detail >= 2) {
        const ring = (x + (y & 1) * 2) % 3;
        return ring === 0 ? ST[1]! : y & 1 ? ST[3 - dark]! : ST[4 - dark]!;
      }
      if (f.detail === 1) return (x + y) % 2 ? ST[2]! : ST[3 - dark]!;
      return ST[2 + (u * k < 7 ? 1 : 0) - dark]!;
    });
  }
}

function skull(p: Painter, f: FrameCtx, pose: SkPose, gouged: boolean): void {
  // mandible (hinged, drops with the jaw): narrow and angular
  const j = pose.jaw + 0.6;
  p.with({ dy: j }, () => {
    p.poly([[-5.2, -72.6], [-4.8, -69.6], [-3.8, -67.5], [-1.8, -66.1], [0, -65.8], [1.8, -66.1], [3.8, -67.5], [4.8, -69.6], [5.2, -72.6], [4.2, -72.6], [3.2, -69.0], [-3.2, -69.0], [-4.2, -72.6]], (x, y) => {
      const [u, v] = p.U(x + 0.5, y + 0.5);
      let s = 0.25 - u * 0.11;
      if (v > -67.0) s -= 0.6;
      if (Math.abs(u) > 4.0) s -= 0.5;
      if (v < -68.2 && Math.abs(u) < 3.0) s += 0.15;
      return tone(BONE, s, x, y);
    });
    // lower teeth
    teethRow(p, f, -2.8, 2.8, -69.1, -67.7, 3, false);
  });
  // face block: brow, temples, cheekbones, gaunt maxilla
  const face: Pt[] = [[-6.2, -78.0], [-6.8, -75.8], [-7.1, -73.6], [-6.4, -72.0], [-4.6, -71.0], [-3.4, -70.4], [-3.1, -69.8], [3.1, -69.8], [3.4, -70.4], [4.6, -71.0], [6.4, -72.0], [7.1, -73.6], [6.8, -75.8], [6.2, -78.0]];
  p.poly(face, (x, y) => {
    const [u, v] = p.U(x + 0.5, y + 0.5);
    let s = 0.18 - u * 0.1;
    if (v < -75.9 && v > -77.3) s += 0.45; // brow ridge
    if (Math.abs(u) > 5.5 && v < -74.4) s -= 0.55; // temples
    if (v > -74.0 && v < -72.6 && Math.abs(u) > 3.9) s += u < 0 ? 0.5 : 0.2; // cheekbone crest
    if (v > -72.6 && Math.abs(u) > 2.6) s -= 0.95; // hollow under the cheekbone
    if (v > -71.2 && Math.abs(u) < 3.2) s -= 0.15;
    if (Math.abs(u) < 0.9 && v > -75.8 && v < -73.4) s += 0.25; // nasal bridge
    const n = fbm2(u * 0.5, v * 0.5, 12);
    if (n > 0.64) s -= 0.5;
    return tone(BONE, s, x, y);
  });
  // sunken cheeks: deep hollows between the cheekbones and the jaw
  for (const k of [-1, 1] as const) {
    p.poly([[k * 6.3, -72.1], [k * 3.5, -71.0], [k * 4.3, -69.6], [k * 5.3, -70.4]], (x, y) => (k < 0 ? (bayer4(x, y) < 0.3 ? B[3]! : B[2]!) : B[1]!));
  }
  // upper teeth
  teethRow(p, f, -3.0, 3.0, -70.6, -68.9, 7, true);
  // nasal aperture: an inverted heart
  p.poly([[0, -73.6], [-1.2, -71.5], [-0.8, -70.7], [0, -71.0], [0.8, -70.7], [1.2, -71.5]], INK);
  if (f.detail >= 2) p.line(0, -73.0, 0, -71.4, B[2]!);
  // eye sockets (ink) with a lit lower rim
  for (const e of [EYE_L, EYE_R]) {
    p.region(e[0] - 2.4, e[1] - 2.2, e[0] + 2.4, e[1] + 2.2, (u, v) => socketInside(e, u, v), () => INK);
    if (f.detail >= 1) {
      p.region(e[0] - 2.6, e[1] - 2.2, e[0] + 2.6, e[1] + 2.6, (u, v) => socketInside(e, u, v, 0.42) && !socketInside(e, u, v) && v > e[1] + 0.7, (x) => (x % 4 === 0 ? B[4]! : B[6]!));
    }
  }
  // cracks
  if (f.detail >= 1) p.polyline([[-1.3, -77.7], [-0.8, -76.9], [-1.4, -76.2], [-1.1, -75.6]], B[2]!);
  if (f.detail >= 2) {
    p.polyline([[4.6, -72.7], [5.4, -71.9], [5.0, -71.2]], B[2]!);
    p.polyline([[-6.0, -75.2], [-5.3, -74.4]], B[3]!);
  }
  // the ghost light, deep in the sockets
  for (const e of [EYE_L, EYE_R]) {
    if (gouged && e === EYE_L) continue;
    eyeLight(p, f, e, pose.eye);
  }
  if (gouged) gougedSocket(p, f);
}

function teethRow(p: Painter, f: FrameCtx, x0: number, x1: number, y0: number, y1: number, seed: number, upper: boolean): void {
  // tooth count follows the pixel budget: a tooth needs ~3 px (2 of enamel, 1 of gap)
  const n = Math.max(3, Math.min(8, Math.floor(((x1 - x0) * p.s) / 3.1)));
  const tw = (x1 - x0) / n;
  const sep = Math.max(0.24, 1.02 / (tw * p.s));
  // gum line (the bone the teeth sit in)
  p.region(x0 - 0.3, upper ? y0 - 0.5 : y1, x1 + 0.3, upper ? y0 : y1 + 0.5, () => true, () => B[2]!);
  p.region(x0, y0, x1, y1, (u, v) => {
    if (u < x0 || u > x1 || v < y0 || v > y1) return false;
    const i = Math.floor((u - x0) / tw);
    if (hash3(i, seed, 2) % 6 === 0 && f.detail >= 1 && i > 0 && i < n - 1) return false; // a missing tooth
    const fx = (u - x0) / tw - i;
    // rounded crown tips at the biting edge, uneven lengths
    const tip = Math.abs(fx - 0.6) * 0.5 * (y1 - y0);
    const len = (hash3(i, seed, 4) % 3) * 0.12 * (y1 - y0);
    return upper ? v < y1 - len - tip * 0.5 : v > y0 + len + tip * 0.5;
  }, (_x, _y, u, v) => {
    const i = Math.floor((u - x0) / tw);
    const fx = (u - x0) / tw - i;
    const root = upper ? v < y0 + (y1 - y0) * 0.3 : v > y1 - (y1 - y0) * 0.3;
    if (fx < sep) return root ? B[2]! : INK;
    if (root) return B[3]!;
    if (hash3(i, seed, 8) % 4 === 0) return fx < 0.62 ? B[4]! : B[3]!; // a rotten tooth
    return fx < 0.62 ? B[u < 0 ? 7 : 6]! : B[4]!;
  });
}

function eyeLight(p: Painter, f: FrameCtx, e: Pt, level: number): void {
  if (level <= 0) return;
  const k = e[0] < 0 ? 1 : -1;
  const [cx, cy] = p.ip(e[0] + k * 0.4, e[1] + 0.55);
  const core = level >= 2 ? T[7]! : T[6]!;
  p.glow(() => {
    const g = p.g;
    if (f.detail >= 3) {
      g.fillRect(cx - 1, cy - 1, 2, 2, core);
      g.plot(cx - 1, cy - 1, T[6]!);
      g.plot(cx + (k > 0 ? -2 : 1), cy, T[4]!);
      // the cold light spills on the floor of the socket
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

function gougedSocket(p: Painter, f: FrameCtx): void {
  const e = EYE_L;
  const t = bloodTones(KIND);
  // the socket rim is smashed open toward the cheek: a bigger, ragged hole
  p.region(e[0] - 3.2, e[1] - 2.6, e[0] + 2.6, e[1] + 3.4, (u, v) => {
    const du = u - e[0];
    const dv = v - e[1];
    return (du + 0.5) ** 2 / 2.5 ** 2 + (dv - 0.6) ** 2 / 2.4 ** 2 <= 1 && hash3(Math.floor(u * 3), Math.floor(v * 3), 8) % 5 !== 0;
  }, () => INK);
  // ichor pooled in the bottom of the socket, welling over the broken rim
  p.region(e[0] - 2.6, e[1] - 0.2, e[0] + 2.0, e[1] + 3.0, (u, v) => {
    const du = u - e[0] + 0.5;
    const dv = v - e[1] - 0.6;
    return du * du / 2.1 ** 2 + dv * dv / 2.0 ** 2 <= 1 && dv > 0.2 - Math.abs(du) * 0.15;
  }, (x, y, u) => (hash3(x, y, 3) % 4 === 0 ? t.light : u < e[0] - 0.8 ? t.mid : t.dark));
  p.dot(e[0] - 1.0, e[1] + 1.0, t.wet);
  // splinters and cracks around it
  p.polyline([[e[0] - 2.8, e[1] + 1.9], [e[0] - 3.9, e[1] + 2.7], [e[0] - 4.3, e[1] + 3.7]], B[2]!);
  p.polyline([[e[0] + 1.5, e[1] - 1.7], [e[0] + 2.5, e[1] - 2.7]], B[2]!);
  p.polyline([[e[0] + 0.4, e[1] + 2.6], [e[0] + 0.9, e[1] + 3.6]], B[2]!);
  if (f.detail >= 2) {
    p.dot(e[0] - 2.6, e[1] + 2.1, B[7]!);
    p.dot(e[0] + 1.8, e[1] - 1.3, B[6]!);
  }
  // running down the cheek, over the teeth, off the jaw
  stain(p, [[e[0] - 0.6, e[1] + 2.4], [e[0] - 1.0, e[1] + 4.0], [e[0] - 0.7, e[1] + 5.6], [e[0] - 1.1, e[1] + 7.8]], 0.5, KIND, 9);
  drip(p, e[0] - 1.1, e[1] + 7.8, 2.2, f.frame, KIND, 4);
  if (f.detail >= 1) stain(p, [[e[0] + 0.7, e[1] + 2.4], [e[0] + 0.9, e[1] + 4.0]], 0.32, KIND, 2);
}

function helm(p: Painter, f: FrameCtx): void {
  const cx = 0;
  const cy = -78.6;
  const rx = 6.9;
  const ry = 6.5;
  p.region(cx - rx - 1, cy - ry - 1, cx + rx + 1, -77.2, (u, v) => ((u - cx) / rx) ** 2 + ((v - cy) / ry) ** 2 <= 1 && v < -77.3, (x, y, u, v) => {
    const nx = (u - cx) / rx;
    const ny = (v - cy) / ry;
    let s = -nx * 0.78 - ny * 0.55 + 0.05;
    if (nx * nx + ny * ny > 0.8 && s < 0.2) s -= 0.3;
    // riveted band at the base of the dome
    const band = v > -79.4;
    if (band) s -= 0.35;
    // rust
    const r = fbm2(u * 0.55, v * 0.55, 3);
    if (r > 0.6) return s > 0.3 ? R[5]! : s > -0.3 ? R[4]! : R[2]!;
    if (r > 0.55) return s > 0 ? R[3]! : ST[2]!;
    return tone(STEEL, s, x, y);
  });
  // comb ridge
  p.capsule(0.2, -84.8, 0.2, -79.8, 0.55, 0.5, (s) => (s > 0.1 ? ST[6]! : s < -0.4 ? ST[2]! : ST[4]!));
  // rivets on the band
  if (f.detail >= 1) {
    const xs = f.detail >= 2 ? [-5.4, -2.7, 0, 2.7, 5.4] : [-3.6, 0, 3.6];
    for (const x of xs) {
      p.dot(x, -78.6, ST[6]!);
      if (f.detail >= 2) p.dot(x + 0.45, -78.2, ST[1]!);
    }
  }
  // dent and a rust hole
  if (f.detail >= 2) {
    p.ellipse(-3.3, -81.8, 1.25, 0.8, (_x, _y, nx, ny) => (nx + ny < -0.4 ? ST[2]! : nx + ny > 0.6 ? ST[6]! : ST[3]!));
    p.ellipse(3.4, -81.0, 0.55, 0.5, INK);
    p.dot(3.4, -80.2, R[3]!);
  }
  // drooping brim: lit front lip, dark underside
  const brimTop = (u: number) => -77.9 + (Math.abs(u) / 9.8) ** 2 * 1.9;
  const brimBot = (u: number) => -76.9 + (Math.abs(u) / 9.8) ** 2 * 1.5 - (Math.abs(u) < 6 ? 0.2 : 0);
  p.region(-10, -78.6, 10, -74.6, (u, v) => Math.abs(u) <= 9.8 && v >= brimTop(u) && v <= brimBot(u), (x, y, u, v) => {
    const t = (v - brimTop(u)) / Math.max(0.2, brimBot(u) - brimTop(u));
    const r = fbm2(u * 0.6, v * 0.6, 4);
    if (t < 0.38) {
      if (r > 0.62) return R[4]!;
      return u < -2 ? ST[6]! : u < 4 ? ST[5]! : ST[4]!;
    }
    if (r > 0.6) return R[2]!;
    return t < 0.75 ? ST[3]! : ST[2]!;
  });
  // the brim casts its shadow over the brow and the top of the sockets
  p.tint(-8.5, -77.6, 8.5, -73.0, (u, v) => v > brimBot(u) && v < brimBot(u) + 2.4, (c, x, y) => {
    if (c === INK) return c;
    const [, v] = p.U(x + 0.5, y + 0.5);
    const [u] = p.U(x + 0.5, y + 0.5);
    const d = v - brimBot(u);
    const k = d < 0.9 ? 2 : d < 1.7 ? 1 : bayer4(x, y) < 0.5 ? 1 : 0;
    const ref = PAL.bone.indexOf(c);
    if (ref >= 0) return B[Math.max(1, ref - k)]!;
    const sr = PAL.steel.indexOf(c);
    if (sr >= 0) return ST[Math.max(1, sr - k)]!;
    return c;
  });
}

// ---- figure ----------------------------------------------------------------------------------------------------

/** Age stains and grime on old bone (design coordinates, so they move with the part). */
function boneWear(u: number, v: number): number {
  const n = fbm2(u * 0.4, v * 0.4, 11);
  // grave dirt climbing the shins and feet
  const dirt = v > -16 ? ((v + 16) / 16) * 0.45 : 0;
  return (n > 0.64 ? -0.6 : n > 0.6 ? -0.25 : 0) - dirt;
}

function paintSkeleton(p: Painter, f: FrameCtx): void {
  if (f.state === 'dead') return paintDead(p, f);
  const pose = poseFor(f);
  const severed = f.state === 'severed_arm';
  const headless = f.state === 'decapitated';
  const gouged = f.state === 'eye_gouged';
  const [lL, lR] = legs();
  p.wear = boneWear;
  p.with({ dx: pose.dx }, () => {
    tabard(p, f, pose, true);
    leg(p, lL);
    leg(p, lR);
    p.with({ pivot: [0, -42], angle: pose.lean * 0.4 }, () => {
      pelvisWings(p);
      tabard(p, f, pose, false);
      belt(p);
    });
    p.with({ pivot: [0, -42], angle: pose.lean, dy: pose.bob }, () => {
      lumbar(p);
      ribcage(p, f);
      strap(p, f);
      neck(p);
      // off arm (screen right) - or its stump
      const elbowR: Pt = [17.8, -53.4];
      const wristR: Pt = [17.4, -44.0];
      if (!severed) {
        humerus(p, SH_R, elbowR, -1);
        forearm(p, elbowR, wristR, -1);
        claw(p, wristR, pose.claw, -1);
        sinewLine(p, [[elbowR[0] - 1.6, elbowR[1] - 2], [elbowR[0] - 0.4, elbowR[1] + 0.8], [elbowR[0] - 1.2, elbowR[1] + 3.2]]);
      } else {
        armStump(p, f);
      }
      // sword arm (screen left): raised gladius
      p.with({ pivot: SH_L, angle: pose.sword }, () => {
        const elbowL: Pt = [-18.2, -54.0];
        const handL: Pt = [-17.4, -47.2];
        humerus(p, SH_L, elbowL, 0);
        forearm(p, elbowL, handL, 0);
        sinewLine(p, [[elbowL[0] + 1.2, elbowL[1] - 2.2], [elbowL[0] + 0.2, elbowL[1] + 1.0]]);
        const ang = -0.42 + pose.sword * 0.5;
        gladius(p, f, handL, ang);
        fist(p, handL, ang, 0);
      });
      pauldron(p, f);
      if (headless) {
        neckNub(p, 0, -67.6, 1.5, f.frame, KIND);
        stain(p, [[-0.6, -66.6], [-1.0, -64.6], [-0.7, -62.0]], 0.5, KIND, 3);
        drip(p, -0.7, -62.0, 2.6, f.frame, KIND, 6);
      } else {
        p.with({ pivot: [0, -67.2], angle: pose.head, dy: 0.6 }, () => {
          aventail(p, f);
          skull(p, f, pose, gouged);
          helm(p, f);
        });
      }
    });
  });
}

function armStump(p: Painter, f: FrameCtx): void {
  // splintered humerus nub at the shoulder, clotted ichor, a rivulet down the ribs
  const [sx, sy] = SH_R;
  p.sphere(sx, sy, 2.0, 1.9, BONE_D);
  splinteredBone(p, sx + 0.4, sy + 0.6, 1.6, 3.6, 1.3, KIND, 3);
  woundRing(p, sx + 0.2, sy + 0.4, 2.1, 1.5, KIND, 4);
  stain(p, [[sx - 0.6, sy + 1.6], [sx - 1.6, sy + 4.4], [sx - 2.0, sy + 7.8]], 0.5, KIND, 11);
  drip(p, sx - 2.0, sy + 7.8, 2.4, f.frame, KIND, 2);
  if (f.detail >= 2) drip(p, sx + 1.8, sy + 4.6, 1.4, f.frame + 3, KIND, 5);
}

// ---- dead: a low heap of bones on the floor --------------------------------------------------------------------

function paintDead(p: Painter, f: FrameCtx): void {
  const df: FrameCtx = { ...f, state: 'dead' };
  p.wear = boneWear;
  pool(p, 0, -1.4, 27, 3.0, KIND, 5);
  // the rotten tabard crumpled under the bones
  p.region(-18, -9, 20, 0, (u, v) => {
    const top = -6.0 + Math.sin(u * 0.45) * 1.3 + (hash3(Math.floor(u * 1.2), 0, 3) % 3) * 0.35;
    return v > top && v < -0.6 && u > -14 + Math.sin(v) && u < 17 - Math.cos(v * 1.3);
  }, (x, y, u, v) => {
    const l = Math.sin(u * 1.1 + v * 0.6) * 0.8 - (v > -2.4 ? 0.5 : 0);
    return BL[1 + bandOf(l, [-0.35, 0.45], x, y)]!;
  });
  p.with({ pivot: [0, 0], sy: 0.82 }, () => {
    // long bones fallen crosswise, the knobs of their joints
    const bones: [number, number, number, number, number][] = [
      [-27, -2.4, -9, -5.6, 1.55],
      [-6, -3.0, 13, -1.4, 1.4],
      [17, -6.4, 31, -2.2, 1.3],
      [10, -11.0, 25, -13.6, 1.1],
    ];
    for (const [x0, y0, x1, y1, r] of bones) {
      p.capsule(x0, y0, x1, y1, r, r * 0.85, BONE);
      p.sphere(x0, y0, r * 1.45, r * 1.25, BONE);
      p.sphere(x1, y1, r * 1.4, r * 1.15, BONE);
    }
    // the ribcage fallen on its side, the spine still threaded through it
    p.with({ pivot: [0, -58], angle: -Math.PI / 2 + 0.22, dx: 1, dy: 46 }, () => {
      lumbar(p);
      ribcage(p, df);
    });
    // the pelvis, tipped up
    p.with({ pivot: [0, -44], angle: 0.55, dx: 17, dy: 35.5 }, () => pelvisWings(p));
    // the off arm in a tangle, claw open
    forearm(p, [22, -15], [30, -9.4], 0);
    claw(p, [30.4, -9.0], 1, 0);
    // the gladius dropped in front of the heap
    const dir: Pt = [0.99, 0.12];
    const nrm: Pt = [-0.12, 0.99];
    const base: Pt = [-21, -2.6];
    p.poly([
      [base[0] + nrm[0] * 1.5, base[1] + nrm[1] * 1.5],
      [base[0] + dir[0] * 20 + nrm[0] * 1.5, base[1] + dir[1] * 20 + nrm[1] * 1.5],
      [base[0] + dir[0] * 26, base[1] + dir[1] * 26],
      [base[0] + dir[0] * 20 - nrm[0] * 1.5, base[1] + dir[1] * 20 - nrm[1] * 1.5],
      [base[0] - nrm[0] * 1.5, base[1] - nrm[1] * 1.5],
    ], (x, y) => {
      const [u, v] = p.U(x + 0.5, y + 0.5);
      const sv = (u - base[0]) * nrm[0] + (v - base[1]) * nrm[1];
      if (fbm2(u * 0.8, v * 0.8, 19) > 0.66) return R[4]!;
      return sv < -0.6 ? ST[7]! : sv < 0.5 ? ST[5]! : ST[3]!;
    });
    p.capsule(base[0] - nrm[0] * 2.8, base[1] - nrm[1] * 2.8, base[0] + nrm[0] * 2.8, base[1] + nrm[1] * 2.8, 0.65, 0.65, { ramp: 'rust', base: 5, shadow: 2, light: 2, specular: true });
    p.capsule(base[0], base[1], base[0] - dir[0] * 4, base[1] - dir[1] * 4, 0.7, 0.7, LEATHER);
    p.sphere(base[0] - dir[0] * 4.9, base[1] - dir[1] * 4.9, 1.1, 1.0, { ramp: 'rust', base: 5, shadow: 2, light: 2, specular: true });
  });
  // the helmeted skull rolled off to the front, tipped, the ghost light gone out, the jaw knocked loose
  p.with({ pivot: [0, -72], angle: -0.42, dx: -15.5, dy: 64.5 }, () => {
    aventail(p, df);
    skull(p, df, { bob: 0, lean: 0, head: 0, jaw: 1.6, sword: 0, claw: 0, sway: 0, dx: 0, eye: 0 }, false);
    helm(p, df);
  });
  stain(p, [[1, -4.0], [2.5, -1.2]], 0.6, KIND, 8);
  p.wear = undefined;
}

// ---- gibs ----------------------------------------------------------------------------------------------------------

function paintGib(p: Painter, part: FpGibPart, f: FrameCtx): void {
  if (part === 'head') {
    // skull + helm, centred on the skull; eyes out, a neck splinter under it
    p.with({ dx: 0, dy: 74 }, () => {
      splinteredBone(p, 0.2, -67.2, 0, 2.4, 0.9, KIND, 2);
      aventail(p, f);
      skull(p, f, { bob: 0, lean: 0, head: 0, jaw: 0.6, sword: 0, claw: 0, sway: 0, dx: 0, eye: 0 }, false);
      helm(p, f);
    });
    return;
  }
  // the off arm: humerus, forearm, claw; ichor at the torn shoulder
  p.with({ dx: -16, dy: 52 }, () => {
    const elbow: Pt = [16.6, -51.4];
    const wrist: Pt = [18.4, -41.2];
    humerus(p, SH_R, elbow, 0);
    forearm(p, elbow, wrist, 0);
    claw(p, wrist, 1, 0);
    woundRing(p, SH_R[0], SH_R[1] - 0.6, 1.6, 1.0, KIND, 2);
  });
}

export const SKELETON_SOLDIER: FpEnemyDef = {
  id: 'skeleton_soldier',
  height: 0.86,
  box: [-42, -92, 42, 6],
  frames: (s: FpEnemyState) => (s === 'dead' ? 1 : s === 'hit' ? 8 : 16),
  paint: paintSkeleton,
  gibBox: 22,
  paintGib,
};

export { clamp };
