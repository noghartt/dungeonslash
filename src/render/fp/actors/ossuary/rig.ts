// A 3D humanoid rig for the front-view enemy billboards: joints in design units (1 u = 1/100 world unit, origin on
// the floor between the feet, x right on screen = the creature's LEFT, y down, z toward the camera), posed by a
// few angles plus IK targets for the hands and feet, and projected with the real perspective of the rank distance
// (a fist thrust at the camera grows, a torso bending forward foreshortens). Parts are then painted as capsules
// between projected joints, or as flat "cards" (torso, head, pelvis) mapped by the affine that best fits the 3D
// frame at their centre.
//
// Sides: R = the creature's right = screen left (x < 0), L = its left = screen right (x > 0), as in the sim's
// armR / armL / legR / legL / eyeR / eyeL.

import type { Painter, Pt } from './paint';

export type V3 = [number, number, number];

/** Body proportions (design units). Humans are 7–7.5 heads, knights 8, hunched ghouls ~6 (STYLE RULES v2 §9). */
export interface HumanDims {
  /** top of the head above the floor */
  height: number;
  /** head height (crown to chin) */
  head: number;
  /** shoulder joints: height above the floor and half width */
  shoulderY: number;
  shoulderW: number;
  /** hip joints */
  hipY: number;
  hipW: number;
  /** base of the neck (between the clavicles) */
  neckY: number;
  upperArm: number;
  foreArm: number;
  hand: number;
  thigh: number;
  shin: number;
  /** ankle height above the floor and the stance half width */
  ankleH: number;
  stance: number;
}

/** Standard 7.5-head human at 0.85 world units. */
export function humanDims(height = 85, heads = 7.5, o: Partial<HumanDims> = {}): HumanDims {
  const H = height / heads;
  const d: HumanDims = {
    height,
    head: H,
    shoulderY: height - H * 1.42,
    shoulderW: H * 0.92,
    hipY: height * 0.515,
    hipW: H * 0.42,
    neckY: height - H * 1.22,
    upperArm: H * 1.36,
    foreArm: H * 1.18,
    hand: H * 0.68,
    thigh: height * 0.245,
    shin: height * 0.235,
    ankleH: H * 0.33,
    stance: H * 0.62,
  };
  return { ...d, ...o };
}

/** A pose: body angles (radians), offsets and IK targets. Every field is numeric so poses interpolate. */
export interface HPose {
  /** pelvis offset from rest (y + = down, z + = toward the camera) */
  pelvis: V3;
  /** side lean of the spine about the pelvis (+ = the top goes toward +x) */
  lean: number;
  /** forward bend (+ = the chest comes toward the camera) */
  pitch: number;
  /** turn of the upper body (+ = the +x shoulder, the creature's left, comes forward) */
  twist: number;
  /** sideways tilt of the pelvis (+ = clockwise on screen) */
  hipRoll: number;
  /** head: [tilt (+ = clockwise), nod (+ = chin down), turn (+ = the face turns toward +x)] relative to the chest */
  head: V3;
  /** 0 closed .. 1 wide open */
  jaw: number;
  /** 0..1 chest rise */
  breath: number;
  /** wrist targets relative to each shoulder, in the torso's frame */
  handR: V3;
  handL: V3;
  /** which way each elbow points (a pole direction in the torso's frame) */
  poleR: V3;
  poleL: V3;
  /** ankle positions in the world (y = -ankleH stands on the floor) */
  footR: V3;
  footL: V3;
  /** how far the knees splay outward (0 = straight ahead) */
  kneeOut: number;
  /** finger curl 0..1 */
  gripR: number;
  gripL: number;
  /** direction of what each hand holds (weapon, shield face normal…), in the torso's frame */
  toolR: V3;
  toolL: V3;
  /** creature-specific channels (weapon angle, cloth sway, glow…) */
  aux: number[];
}

export function restPose(d: HumanDims, aux: number[] = []): HPose {
  const hang = d.upperArm + d.foreArm * 0.96;
  return {
    pelvis: [0, 0, 0],
    lean: 0,
    pitch: 0,
    twist: 0,
    hipRoll: 0,
    head: [0, 0, 0],
    jaw: 0,
    breath: 0,
    handR: [-d.head * 0.25, hang, d.head * 0.35],
    handL: [d.head * 0.25, hang, d.head * 0.35],
    poleR: [-0.4, 0, -1],
    poleL: [0.4, 0, -1],
    footR: [-d.stance, -d.ankleH, 0],
    footL: [d.stance, -d.ankleH, 0],
    kneeOut: 0.3,
    gripR: 0.5,
    gripL: 0.5,
    toolR: [0, -1, 0.2],
    toolL: [0, -1, 0.2],
    aux: aux.slice(),
  };
}

// ---- small vector helpers ------------------------------------------------------------------------------------------

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mulv = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const len3 = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: V3): V3 => {
  const l = len3(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const dot3 = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const lerp3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Rotate by twist (about y), then pitch (about x, + brings −y toward +z), then lean (about z, + brings −y toward +x). */
export function rot(v: V3, twist: number, pitch: number, lean: number): V3 {
  let [x, y, z] = v;
  if (twist) {
    const c = Math.cos(twist);
    const s = Math.sin(twist);
    [x, z] = [x * c - z * s, x * s + z * c];
  }
  if (pitch) {
    const c = Math.cos(pitch);
    const s = Math.sin(pitch);
    [y, z] = [y * c + z * s, -y * s + z * c];
  }
  if (lean) {
    const c = Math.cos(lean);
    const s = Math.sin(lean);
    [x, y] = [x * c - y * s, x * s + y * c];
  }
  return [x, y, z];
}

/** Inverse of `rot` (world direction → the rotated frame). */
export function rotInv(v: V3, twist: number, pitch: number, lean: number): V3 {
  let [x, y, z] = v;
  if (lean) {
    const c = Math.cos(-lean);
    const s = Math.sin(-lean);
    [x, y] = [x * c - y * s, x * s + y * c];
  }
  if (pitch) {
    const c = Math.cos(-pitch);
    const s = Math.sin(-pitch);
    [y, z] = [y * c + z * s, -y * s + z * c];
  }
  if (twist) {
    const c = Math.cos(-twist);
    const s = Math.sin(-twist);
    [x, z] = [x * c - z * s, x * s + z * c];
  }
  return [x, y, z];
}

/** Torso-frame direction → world direction. */
export function torsoDir(r: Rig, v: V3): V3 {
  return add(add(mulv(r.tx, v[0]), mulv(r.ty, v[1])), mulv(r.tz, v[2]));
}

/** Two-bone IK: the middle joint for a chain a → target with lengths l1, l2, bending toward `pole`. */
export function ik2(a: V3, target: V3, l1: number, l2: number, pole: V3): { mid: V3; end: V3 } {
  let d = sub(target, a);
  let dist = len3(d);
  const maxD = (l1 + l2) * 0.999;
  const minD = Math.abs(l1 - l2) + 0.01;
  if (dist < 1e-6) {
    d = [0, 1, 0];
    dist = minD;
  }
  const dir = mulv(d, 1 / dist);
  const dd = Math.min(maxD, Math.max(minD, dist));
  const x = (l1 * l1 - l2 * l2 + dd * dd) / (2 * dd);
  const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  // pole orthogonal to the chain
  let pp = sub(pole, mulv(dir, dot3(pole, dir)));
  if (len3(pp) < 1e-4) pp = Math.abs(dir[2]) < 0.9 ? sub([0, 0, 1], mulv(dir, dir[2])) : [1, 0, 0];
  pp = norm(pp);
  const mid = add(add(a, mulv(dir, x)), mulv(pp, h));
  const end = add(a, mulv(dir, dd));
  return { mid, end };
}

// ---- the solved rig ------------------------------------------------------------------------------------------------

export interface Limb {
  /** shoulder / hip, elbow / knee, wrist / ankle (world, design units) */
  a: V3;
  b: V3;
  c: V3;
  /** direction past the wrist / ankle (hand / foot axis) */
  dir: V3;
}

export interface Rig {
  dims: HumanDims;
  pose: HPose;
  /** sprite distance (design units): the rank distance × 100 */
  D: number;
  /** torso frame (world unit vectors) and the pelvis centre (world) */
  pelvis: V3;
  tx: V3;
  ty: V3;
  tz: V3;
  /** head frame and the head's pivot at the top of the neck */
  neck: V3;
  hx: V3;
  hy: V3;
  hz: V3;
  armR: Limb;
  armL: Limb;
  legR: Limb;
  legL: Limb;
}

/** Torso-local (rest-absolute coordinates: x, y as in the rest pose, z) → world. */
export function torsoPt(r: Rig, v: V3): V3 {
  const loc: V3 = [v[0], v[1] + r.dims.hipY, v[2]];
  return add(r.pelvis, add(add(mulv(r.tx, loc[0]), mulv(r.ty, loc[1])), mulv(r.tz, loc[2])));
}

/** Head-local (rest-absolute coordinates) → world. */
export function headPt(r: Rig, v: V3): V3 {
  const loc: V3 = [v[0], v[1] + r.dims.neckY + r.dims.head * 0.25, v[2]];
  return add(r.neck, add(add(mulv(r.hx, loc[0]), mulv(r.hy, loc[1])), mulv(r.hz, loc[2])));
}

export function solveRig(d: HumanDims, pose: HPose, distance: number): Rig {
  const D = distance * 100;
  const tw = pose.twist;
  const pi = pose.pitch;
  const le = pose.lean;
  const tx = rot([1, 0, 0], tw, pi, le);
  const ty = rot([0, 1, 0], tw, pi, le);
  const tz = rot([0, 0, 1], tw, pi, le);
  const pelvis: V3 = [pose.pelvis[0], -d.hipY + pose.pelvis[1], pose.pelvis[2]];
  const r: Rig = {
    dims: d,
    pose,
    D,
    pelvis,
    tx,
    ty,
    tz,
    neck: [0, 0, 0],
    hx: tx,
    hy: ty,
    hz: tz,
    armR: undefined as unknown as Limb,
    armL: undefined as unknown as Limb,
    legR: undefined as unknown as Limb,
    legL: undefined as unknown as Limb,
  };
  // head: the neck pivot sits a quarter head above the neck base; the head frame is the chest frame turned further
  r.neck = torsoPt(r, [0, -d.neckY - d.head * 0.25 - pose.breath * 0.4, d.head * 0.05]);
  const [ht, hn, hu] = pose.head;
  const hrot = (v: V3): V3 => {
    const l = rot(v, hu, hn, ht);
    return add(add(mulv(tx, l[0]), mulv(ty, l[1])), mulv(tz, l[2]));
  };
  r.hx = hrot([1, 0, 0]);
  r.hy = hrot([0, 1, 0]);
  r.hz = hrot([0, 0, 1]);
  // arms: IK in the torso frame, so they ride the lean / bend / twist
  const lift = pose.breath * 0.6;
  for (const side of [-1, 1] as const) {
    const sh: V3 = [side * d.shoulderW, -d.shoulderY - lift, 0];
    const hand = side < 0 ? pose.handR : pose.handL;
    const pole = side < 0 ? pose.poleR : pose.poleL;
    const tgt: V3 = add(sh, hand);
    const { mid, end } = ik2(sh, tgt, d.upperArm, d.foreArm, pole);
    const a = torsoPt(r, sh);
    const b = torsoPt(r, mid);
    const c = torsoPt(r, end);
    const limb: Limb = { a, b, c, dir: norm(sub(c, b)) };
    if (side < 0) r.armR = limb;
    else r.armL = limb;
  }
  // legs: hips ride the pelvis (roll + a little of the twist), ankles are planted in the world, knees point forward
  for (const side of [-1, 1] as const) {
    const hip = add(pelvis, rot([side * d.hipW, 0, 0], tw * 0.35, 0, pose.hipRoll));
    const foot = side < 0 ? pose.footR : pose.footL;
    const { mid, end } = ik2(hip, foot, d.thigh, d.shin, [side * pose.kneeOut, 0, 1]);
    const limb: Limb = { a: hip, b: mid, c: end, dir: norm([side * 0.25, 0.2, 1]) };
    if (side < 0) r.legR = limb;
    else r.legL = limb;
  }
  return r;
}

// ---- projection and painting helpers ------------------------------------------------------------------------------

/** Eye height of the camera above the floor (design units). */
export const EYE = 50;

/** Perspective scale of a point (1 at the sprite plane, > 1 nearer the camera). */
export function kOf(r: Rig, v: V3): number {
  return r.D / Math.max(r.D * 0.25, r.D - v[2]);
}

/** World point → design-space point on the sprite plane (what the Painter draws in). */
export function pr(r: Rig, v: V3): [number, number] {
  const k = kOf(r, v);
  return [v[0] * k, -EYE + (v[1] + EYE) * k];
}

/** Affine (Painter matrix) that maps a flat card, authored in rest coordinates around (u0, v0), onto a 3D frame. */
export function cardMatrix(r: Rig, map: (v: V3) => V3, u0: number, v0: number, span = 8): [number, number, number, number, number, number] {
  const A = pr(r, map([u0, v0, 0]));
  const X = pr(r, map([u0 + span, v0, 0]));
  const Y = pr(r, map([u0, v0 + span, 0]));
  const a = (X[0] - A[0]) / span;
  const b = (X[1] - A[1]) / span;
  const c = (Y[0] - A[0]) / span;
  const d = (Y[1] - A[1]) / span;
  return [a, b, c, d, A[0] - a * u0 - c * v0, A[1] - b * u0 - d * v0];
}

/** Draw `fn` on the torso card (rest coordinates), centred at height v0. */
export function onTorso(p: Painter, r: Rig, fn: () => void, v0 = -(r.dims.hipY + r.dims.shoulderY) / 2): void {
  p.withMatrix(cardMatrix(r, (v) => torsoPt(r, v), 0, v0), fn);
}

/** Draw `fn` on the head card (rest coordinates). */
export function onHead(p: Painter, r: Rig, fn: () => void): void {
  p.withMatrix(cardMatrix(r, (v) => headPt(r, v), 0, -(r.dims.height - r.dims.head * 0.5), 4), fn);
}

/** Draw `fn` on a card whose rest-coordinate point `at` is pinned to a world point with given axes. */
export function onFrame(p: Painter, r: Rig, origin: V3, ax: V3, ay: V3, at: Pt, fn: () => void, span = 4): void {
  const map = (v: V3): V3 => add(origin, add(mulv(ax, v[0] - at[0]), mulv(ay, v[1] - at[1])));
  p.withMatrix(cardMatrix(r, map, at[0], at[1], span), fn);
}

/** Projected capsule between two world points (radii in design units at the sprite plane, scaled by depth). */
export function limbCapsule(p: Painter, r: Rig, a: V3, b: V3, ra: number, rb: number, fill: Parameters<Painter['capsule']>[6], minPx = 0.5): void {
  const [x0, y0] = pr(r, a);
  const [x1, y1] = pr(r, b);
  p.capsule(x0, y0, x1, y1, ra * kOf(r, a), rb * kOf(r, b), fill, minPx);
}

/** Depth (z) for painter's ordering. */
export const depth = (...pts: V3[]): number => pts.reduce((s, v) => s + v[2], 0) / pts.length;

// ---- clips ------------------------------------------------------------------------------------------------------------

export type Ease = 'lin' | 'in' | 'out' | 'io' | 'step';

/** A key: frame index, the fields it sets (merged over the base pose), the easing that leads INTO it. */
export type PoseKey = readonly [frame: number, pose: Partial<HPose>, ease?: Ease];

export interface Clip {
  frames: number;
  loop: boolean;
  keys: readonly PoseKey[];
  /** frame the blow lands / the projectile leaves */
  impact?: number;
  release?: number;
}

function ease(t: number, e: Ease): number {
  switch (e) {
    case 'in':
      return t * t;
    case 'out':
      return 1 - (1 - t) * (1 - t);
    case 'io':
      return t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t);
    case 'step':
      return t < 1 ? 0 : 1;
    default:
      return t;
  }
}

function mixVal(a: unknown, b: unknown, t: number): unknown {
  if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * t;
  if (Array.isArray(a) && Array.isArray(b)) return a.map((v, i) => mixVal(v, b[i] ?? v, t));
  return t < 0.5 ? a : b;
}

export function mixPose(a: HPose, b: HPose, t: number): HPose {
  const out = {} as Record<string, unknown>;
  for (const k of Object.keys(a)) out[k] = mixVal((a as unknown as Record<string, unknown>)[k], (b as unknown as Record<string, unknown>)[k], t);
  return out as unknown as HPose;
}

/** Pose of a clip at a frame, keys merged over `base` (which may itself be animated, e.g. the idle loop). */
export function clipPose(clip: Clip, frame: number, base: HPose): HPose {
  const keys = clip.keys;
  if (!keys.length) return base;
  const full = (k: PoseKey): HPose => ({ ...base, ...k[1] }) as HPose;
  if (frame <= keys[0]![0]) return full(keys[0]!);
  for (let i = 1; i < keys.length; i++) {
    const k = keys[i]!;
    if (frame <= k[0]) {
      const prev = keys[i - 1]!;
      const t = (frame - prev[0]) / Math.max(1, k[0] - prev[0]);
      return mixPose(full(prev), full(k), ease(t, k[2] ?? 'io'));
    }
  }
  if (clip.loop) {
    const last = keys[keys.length - 1]!;
    const first = keys[0]!;
    const t = (frame - last[0]) / Math.max(1, clip.frames - last[0] + first[0]);
    return mixPose(full(last), full(first), ease(t, first[2] ?? 'io'));
  }
  return full(keys[keys.length - 1]!);
}
