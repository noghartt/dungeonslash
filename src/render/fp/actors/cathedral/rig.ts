// Front-view humanoid rig for the cathedral cast. A pose is a handful of parameters (lean, bow, twist, limb angles,
// foreshortening); `solve` turns it into joint positions in design units (origin between the feet, y down) and
// keeps the figure grounded: whatever supports it (feet, a kneeling knee, crawling hands) lands on the floor.
//
// Side index 0 = screen LEFT = the creature's RIGHT (it faces the camera); 1 = screen right = its LEFT. Light comes
// from the upper left, so side 0 is the lit side.

import { lerp, type Pt } from './paint';

/** Proportions (design units; a man of 85 u is 7.5 heads). */
export interface Build {
  H: number;
  head: number;
  headW: number;
  neck: number;
  /** shoulder joint half width */
  sh: number;
  /** chest / waist / hip half widths (silhouette) */
  chest: number;
  waist: number;
  hipW: number;
  /** hip joint half width */
  hip: number;
  upper: number;
  fore: number;
  hand: number;
  thigh: number;
  shin: number;
  foot: number;
  /** limb radii: upper arm, forearm, wrist, thigh, knee, ankle */
  rArm: readonly [number, number, number];
  rLeg: readonly [number, number, number];
}

/** A man (7.5 heads); `k` scales him, `bulk` widens him, `lank` thins limbs. */
export function humanBuild(H = 85, o: { bulk?: number; lank?: number; heads?: number } = {}): Build {
  const heads = o.heads ?? 7.5;
  const hd = H / heads;
  const bulk = o.bulk ?? 1;
  const lank = o.lank ?? 1;
  const leg = H * 0.47;
  return {
    H,
    head: hd,
    headW: hd * 0.4,
    neck: hd * 0.36,
    sh: hd * 0.98 * bulk,
    chest: hd * 0.86 * bulk,
    waist: hd * 0.62 * bulk,
    hipW: hd * 0.76 * bulk,
    hip: hd * 0.44 * bulk,
    upper: hd * 1.42,
    fore: hd * 1.24,
    hand: hd * 0.72,
    thigh: leg * 0.53,
    shin: leg * 0.47,
    foot: hd * 0.9,
    rArm: [hd * 0.2 * bulk * lank, hd * 0.16 * bulk * lank, hd * 0.11 * bulk * lank],
    rLeg: [hd * 0.3 * bulk * lank, hd * 0.19 * bulk * lank, hd * 0.12 * bulk * lank],
  };
}

export interface Limb {
  /** upper segment angle from straight down (rad); + swings it outward (away from the body) */
  a?: number;
  /** bend at the middle joint (rad); + folds the lower segment inward / up */
  b?: number;
  /** foreshortening of the upper / lower segment (1 = in the picture plane) */
  fu?: number;
  fl?: number;
  /** size of the end (hand / foot) — > 1 when it reaches toward the camera */
  s?: number;
  /** −1: drawn behind the torso */
  z?: number;
  /** extra wrist / ankle angle (rad, + outward) */
  w?: number;
}

export interface Pose {
  x?: number;
  y?: number;
  /** side lean of the upper body about the pelvis (rad, + = top moves screen right) */
  lean?: number;
  /** forward bow 0..1: the trunk foreshortens, shoulders and head drop toward the camera */
  bow?: number;
  /** shoulder twist −1..1 (+ = screen-right shoulder comes forward) */
  turn?: number;
  /** head roll (rad), nod down 0..1, jaw open 0..1, head offsets */
  tilt?: number;
  nod?: number;
  jaw?: number;
  hx?: number;
  hy?: number;
  /** chest rise 0..1 */
  breath?: number;
  /** weight shift: the pelvis slides over one foot (design units, + = screen right); shoulders counter-tilt */
  hip?: number;
  /** cloth sway −1..1 (secondary motion) */
  sway?: number;
  /** whole-figure rotation about the ground point (rad, + = falls to screen right); dying / dead */
  fall?: number;
  arm?: readonly [Limb, Limb];
  leg?: readonly [Limb, Limb];
  /** legs hidden behind a crawling torso */
  crawl?: boolean;
  /** two-handed grip: arm 1 reaches (IK) for the point this far along arm 0's hand (a haft) */
  twoHand?: number;
  /** don't ground the figure (hops, lunges in the air) */
  air?: boolean;
}

export interface Skel {
  b: Build;
  pelvis: Pt;
  /** base of the neck (between the shoulders) */
  chest: Pt;
  /** chin */
  chin: Pt;
  /** centre of the head */
  head: Pt;
  /** head scale (bigger when bowed toward the camera) */
  hs: number;
  tilt: number;
  nod: number;
  jaw: number;
  /** face offset across the head for a twist (−1..1 of headW) */
  face: number;
  sh: [Pt, Pt];
  el: [Pt, Pt];
  wr: [Pt, Pt];
  /** fingertips (hand direction) */
  hand: [Pt, Pt];
  handS: [number, number];
  armZ: [number, number];
  hip: [Pt, Pt];
  kn: [Pt, Pt];
  an: [Pt, Pt];
  toe: [Pt, Pt];
  footS: [number, number];
  /** trunk foreshortening (1 = upright) */
  trunk: number;
  lean: number;
  turn: number;
  breath: number;
  sway: number;
  fall: number;
  crawl: boolean;
  /** pivot of the fall rotation */
  ground: Pt;
}

const SIDE = [-1, 1] as const;
const pair = (a: [number, number][]): [Pt, Pt] => [a[0]!, a[1]!];

function rot(p: Pt, o: Pt, a: number): [number, number] {
  const cs = Math.cos(a);
  const sn = Math.sin(a);
  const dx = p[0] - o[0];
  const dy = p[1] - o[1];
  return [o[0] + dx * cs - dy * sn, o[1] + dx * sn + dy * cs];
}

/** Joint positions for a pose (grounded unless `air`). */
export function solve(b: Build, p: Pose): Skel {
  const bow = p.bow ?? 0;
  const lean = p.lean ?? 0;
  const turn = p.turn ?? 0;
  const breath = p.breath ?? 0;
  const ankleH = b.rLeg[2] * 1.4;
  const hipY = -(b.thigh + b.shin + ankleH);
  const hipX = p.hip ?? 0;
  const pelvis: [number, number] = [hipX, hipY + Math.abs(hipX) * 0.08];
  // legs (the hip line tilts down on the free side)
  const hip: [Pt, Pt] = [
    [hipX - b.hip, hipY + hipX * 0.12],
    [hipX + b.hip, hipY - hipX * 0.12],
  ];
  const kn: [number, number][] = [];
  const an: [number, number][] = [];
  const toe: [number, number][] = [];
  const footS: [number, number] = [1, 1];
  for (let i = 0; i < 2; i++) {
    const L = p.leg?.[i] ?? {};
    const sg = SIDE[i]!;
    const a = L.a ?? 0.05;
    const lo = a - (L.b ?? 0);
    const th = b.thigh * (L.fu ?? 1);
    const sn = b.shin * (L.fl ?? 1);
    const k: [number, number] = [hip[i]![0] + sg * Math.sin(a) * th, hip[i]![1] + Math.cos(a) * th];
    const f: [number, number] = [k[0] + sg * Math.sin(lo) * sn, k[1] + Math.cos(lo) * sn];
    kn.push(k);
    an.push(f);
    const w = L.w ?? 0.15;
    toe.push([f[0] + sg * Math.sin(w + 0.35) * b.foot * 0.55, f[1] + ankleH * 0.9]);
    footS[i] = L.s ?? 1;
  }
  // trunk
  const upright = b.H - b.head - b.neck * 0.6 + hipY; // pelvis → neck base, positive length
  const trunk = 1 - 0.62 * bow;
  let chest: [number, number] = [hipX * 0.55, hipY - upright * trunk + breath * 0.5];
  chest = rot(chest, pelvis, lean);
  const tw = Math.cos(turn * 0.7);
  const shY = b.head * 0.38 * (1 - 0.3 * bow);
  const sh: [number, number][] = SIDE.map((sg) => {
    const x = chest[0] + sg * b.sh * tw + turn * b.sh * 0.18;
    return rot([x, chest[1] + shY - breath * 0.3 + sg * hipX * 0.1], chest, lean * 0.4);
  });
  const hs = 1 + 0.12 * bow;
  const neckV = b.neck * (1 - 0.7 * bow);
  let chin: [number, number] = [chest[0] + (p.hx ?? 0) + turn * b.headW * 0.25, chest[1] - neckV + (p.hy ?? 0) + bow * b.head * 0.45];
  chin = rot(chin, chest, lean * 0.5);
  const tilt = (p.tilt ?? 0) + lean * 0.5;
  const head: [number, number] = [chin[0] + Math.sin(tilt) * b.head * 0.5 * hs, chin[1] - Math.cos(tilt) * b.head * 0.5 * hs];
  // arms
  const el: [number, number][] = [];
  const wr: [number, number][] = [];
  const hand: [number, number][] = [];
  const handS: [number, number] = [1, 1];
  const armZ: [number, number] = [1, 1];
  for (let i = 0; i < 2; i++) {
    const A = p.arm?.[i] ?? {};
    const sg = SIDE[i]!;
    const a = (A.a ?? 0.12) + lean * sg * 0.3;
    const lo = a - (A.b ?? 0.15);
    const up = b.upper * (A.fu ?? 1);
    const fo = b.fore * (A.fl ?? 1);
    const s = sh[i]!;
    const e: [number, number] = [s[0] + sg * Math.sin(a) * up, s[1] + Math.cos(a) * up];
    const w: [number, number] = [e[0] + sg * Math.sin(lo) * fo, e[1] + Math.cos(lo) * fo];
    const ha = lo + (A.w ?? 0);
    el.push(e);
    wr.push(w);
    hand.push([w[0] + sg * Math.sin(ha) * b.hand, w[1] + Math.cos(ha) * b.hand]);
    handS[i] = A.s ?? 1;
    armZ[i] = A.z ?? 1;
  }
  if (p.twoHand) {
    // 2-bone IK: hand 1 grips the haft held by hand 0
    const d0x = hand[0]![0] - wr[0]![0];
    const d0y = hand[0]![1] - wr[0]![1];
    const dl = Math.hypot(d0x, d0y) || 1;
    const T: [number, number] = [wr[0]![0] + (d0x / dl) * p.twoHand, wr[0]![1] + (d0y / dl) * p.twoHand];
    const S = sh[1]!;
    const u = b.upper * (p.arm?.[1]?.fu ?? 1);
    const f = b.fore * (p.arm?.[1]?.fl ?? 1);
    let dx = T[0] - S[0];
    let dy = T[1] - S[1];
    let d = Math.hypot(dx, dy);
    const maxD = (u + f) * 0.999;
    if (d > maxD) {
      dx *= maxD / d;
      dy *= maxD / d;
      d = maxD;
    }
    const a = Math.acos(Math.max(-1, Math.min(1, (u * u + d * d - f * f) / (2 * u * d))));
    const base = Math.atan2(dy, dx);
    // elbow bends down / outward (screen right for arm 1)
    const e1: [number, number] = [S[0] + Math.cos(base - a) * u, S[1] + Math.sin(base - a) * u];
    const e2: [number, number] = [S[0] + Math.cos(base + a) * u, S[1] + Math.sin(base + a) * u];
    const e = e1[0] + e1[1] * 0.3 > e2[0] + e2[1] * 0.3 ? e1 : e2;
    const w: [number, number] = [S[0] + dx, S[1] + dy];
    el[1] = e;
    wr[1] = w;
    hand[1] = [w[0] + (d0x / dl) * b.hand, w[1] + (d0y / dl) * b.hand];
  }
  const sk: Skel = {
    b,
    pelvis,
    chest,
    chin,
    head,
    hs,
    tilt,
    nod: p.nod ?? 0,
    jaw: p.jaw ?? 0,
    face: Math.sin(turn * 0.7) * 0.8,
    sh: pair(sh),
    el: pair(el),
    wr: pair(wr),
    hand: pair(hand),
    handS,
    armZ,
    hip,
    kn: pair(kn),
    an: pair(an),
    toe: pair(toe),
    footS,
    trunk,
    lean,
    turn,
    breath,
    sway: p.sway ?? 0,
    fall: p.fall ?? 0,
    crawl: p.crawl ?? false,
    ground: [0, 0],
  };
  // ground: the lowest support lands on the floor (a crawler drags its hips on it)
  let low = -Infinity;
  if (!p.crawl) {
    for (let i = 0; i < 2; i++) {
      low = Math.max(low, an[i]![1] + ankleH, kn[i]![1] + b.rLeg[1]);
    }
  } else low = pelvis[1] + b.hipW * 0.55;
  const dy = p.air ? 0 : -low;
  shift(sk, (p.x ?? 0), dy + (p.y ?? 0));
  sk.ground = [p.x ?? 0, 0];
  if (p.crawl && !p.air) {
    // the hands planted on the floor in front, elbows out (IK)
    for (let i = 0; i < 2; i++) {
      const sg = SIDE[i]!;
      const A = p.arm?.[i] ?? {};
      const T: Pt = [sk.sh[i]![0] + sg * b.sh * 0.6, -b.rArm[2] * 1.2];
      const [e, w] = ik(sk.sh[i]!, T, b.upper * (A.fu ?? 1), b.fore * (A.fl ?? 1), sg);
      sk.el[i] = e;
      sk.wr[i] = w;
      sk.hand[i] = [w[0] + sg * b.hand * 0.8, w[1] + b.hand * 0.15];
    }
  }
  return sk;
}

/** 2-bone IK from S toward T (segment lengths u, f); the elbow bends outward on side `sg` (−1 / +1). */
export function ik(S: Pt, T: Pt, u: number, f: number, sg: number): [[number, number], [number, number]] {
  let dx = T[0] - S[0];
  let dy = T[1] - S[1];
  let d = Math.hypot(dx, dy) || 1e-6;
  const maxD = (u + f) * 0.999;
  if (d > maxD) {
    dx *= maxD / d;
    dy *= maxD / d;
    d = maxD;
  }
  const a = Math.acos(Math.max(-1, Math.min(1, (u * u + d * d - f * f) / (2 * u * d))));
  const base = Math.atan2(dy, dx);
  const e1: [number, number] = [S[0] + Math.cos(base - a) * u, S[1] + Math.sin(base - a) * u];
  const e2: [number, number] = [S[0] + Math.cos(base + a) * u, S[1] + Math.sin(base + a) * u];
  const e = (e1[0] - e2[0]) * sg > 0 ? e1 : e2;
  return [e, [S[0] + dx, S[1] + dy]];
}

function shift(sk: Skel, dx: number, dy: number): void {
  const mv = (q: Pt): [number, number] => [q[0] + dx, q[1] + dy];
  sk.pelvis = mv(sk.pelvis);
  sk.chest = mv(sk.chest);
  sk.chin = mv(sk.chin);
  sk.head = mv(sk.head);
  for (const k of ['sh', 'el', 'wr', 'hand', 'hip', 'kn', 'an', 'toe'] as const) {
    sk[k] = [mv(sk[k][0]), mv(sk[k][1])];
  }
}

// ---- clips ------------------------------------------------------------------------------------------------------

export type Key = readonly [frame: number, pose: Pose];
export interface Clip {
  /** frames at FPS */
  n: number;
  keys: readonly Key[];
  loop?: boolean;
  /** frame on which the blow lands / the spell leaves the hand */
  impact?: number;
}

export const FPS = 10;
export const FRAME_MS = 1000 / FPS;

const lerpLimb = (a: Limb, b: Limb, t: number): Limb => ({
  a: lerp(a.a ?? 0.12, b.a ?? 0.12, t),
  b: lerp(a.b ?? 0.15, b.b ?? 0.15, t),
  fu: lerp(a.fu ?? 1, b.fu ?? 1, t),
  fl: lerp(a.fl ?? 1, b.fl ?? 1, t),
  s: lerp(a.s ?? 1, b.s ?? 1, t),
  w: lerp(a.w ?? 0, b.w ?? 0, t),
  z: t < 0.5 ? a.z ?? 1 : b.z ?? 1,
});
const lerpLeg = (a: Limb, b: Limb, t: number): Limb => ({
  a: lerp(a.a ?? 0.05, b.a ?? 0.05, t),
  b: lerp(a.b ?? 0, b.b ?? 0, t),
  fu: lerp(a.fu ?? 1, b.fu ?? 1, t),
  fl: lerp(a.fl ?? 1, b.fl ?? 1, t),
  s: lerp(a.s ?? 1, b.s ?? 1, t),
  w: lerp(a.w ?? 0.15, b.w ?? 0.15, t),
});

const NUM = ['x', 'y', 'lean', 'bow', 'turn', 'tilt', 'nod', 'jaw', 'hx', 'hy', 'breath', 'sway', 'fall', 'hip'] as const;

export function lerpPose(a: Pose, b: Pose, t: number): Pose {
  const out: Record<string, unknown> = {};
  for (const k of NUM) out[k] = lerp(a[k] ?? 0, b[k] ?? 0, t);
  out.arm = [0, 1].map((i) => lerpLimb(a.arm?.[i] ?? {}, b.arm?.[i] ?? {}, t));
  out.leg = [0, 1].map((i) => lerpLeg(a.leg?.[i] ?? {}, b.leg?.[i] ?? {}, t));
  out.crawl = t < 0.5 ? a.crawl : b.crawl;
  out.twoHand = (a.twoHand ?? 0) && (b.twoHand ?? 0) ? lerp(a.twoHand!, b.twoHand!, t) : t < 0.5 ? a.twoHand : b.twoHand;
  out.air = t < 0.5 ? a.air : b.air;
  return out as Pose;
}

/** Merge pose `o` over `p` (limbs field by field). */
export function over(p: Pose, o: Pose): Pose {
  const arm = [0, 1].map((i) => ({ ...(p.arm?.[i] ?? {}), ...(o.arm?.[i] ?? {}) })) as unknown as [Limb, Limb];
  const leg = [0, 1].map((i) => ({ ...(p.leg?.[i] ?? {}), ...(o.leg?.[i] ?? {}) })) as unknown as [Limb, Limb];
  return { ...p, ...o, arm, leg };
}

/** Add numeric offsets of `d` to `p` (layering a limp or a breath on a clip). */
export function addPose(p: Pose, d: Pose): Pose {
  const out: Record<string, unknown> = { ...p };
  for (const k of NUM) if (d[k] !== undefined) out[k] = (p[k] ?? 0) + d[k]!;
  return out as Pose;
}

/** Pose of a clip at a frame: eased interpolation between the surrounding keys (stepped at FPS by the caller). */
export function sample(clip: Clip, frame: number): Pose {
  const k = clip.keys;
  if (frame <= k[0]![0]) return k[0]![1];
  for (let i = 0; i + 1 < k.length; i++) {
    const [f0, p0] = k[i]!;
    const [f1, p1] = k[i + 1]!;
    if (frame >= f0 && frame <= f1) {
      const t = f1 === f0 ? 1 : (frame - f0) / (f1 - f0);
      // ease in-out between keys
      const e = t * t * (3 - 2 * t);
      return lerpPose(p0, p1, e);
    }
  }
  return k[k.length - 1]![1];
}

/** Frame index of a clip at time tMs (loops wrap, one-shots hold their last frame). */
export function frameAt(clip: Clip, tMs: number, seed = 0): number {
  const f = Math.floor(Math.max(0, tMs) / FRAME_MS);
  if (clip.loop) return (((f + seed) % clip.n) + clip.n) % clip.n;
  return Math.min(clip.n - 1, f);
}
