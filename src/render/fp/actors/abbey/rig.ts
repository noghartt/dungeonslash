// Front-view 3-D humanoid rig for the abbey / extra billboards: joints posed in figure space (design units, y
// down, z toward the camera), arms and legs solved by two-bone IK toward hand / foot targets, the torso and head
// turned by pitch / roll / yaw. Pose clips (idle, attack, cast, hit, block, dodge, dying, dead) are pure
// functions of the clip time; the body state bends them: a lost or mangled leg drops the figure to a kneel, both
// legs lost make it crawl at the camera, a ruined weapon arm swaps the attack for an off-hand swipe or a lunge.

import { partOf, type FpActorPose, type FpBodyState } from '../look';
import { add3, ik2, lerp, lerp3, rot3, smooth, type V3 } from './kit';

/** Proportions of a standing figure (design units). */
export interface Build {
  /** crown height */
  H: number;
  /** head height (crown → chin) */
  head: number;
  /** shoulder half-width */
  sw: number;
  /** hip half-width */
  hw: number;
  upper: number;
  fore: number;
  thigh: number;
  shin: number;
  /** permanent forward lean (radians, + toward the camera) */
  stoop?: number;
  /** head forward offset (design units, + toward the camera): a hunched neck */
  neckFwd?: number;
  /** a predatory crouch: the pelvis sits this much lower and the knees bend forward */
  crouch?: number;
}

/** How a creature attacks: an overhead smash (flail, anchor), a thrust (trident), a two-hand swipe (claws). */
export type AttackStyle = 'overhead' | 'thrust' | 'claw';

/** Posture forced by the legs. */
export type Posture = 'stand' | 'limpL' | 'limpR' | 'kneelL' | 'kneelR' | 'crawl';

/** Which arm holds the weapon: the creature's right (screen left) by default. */
export interface Joints {
  pelvis: V3;
  neck: V3;
  /** head centre (and its pitch / roll / yaw for drawing) */
  head: V3;
  headRot: readonly [number, number, number];
  /** torso rotation */
  torsoRot: readonly [number, number, number];
  /** [creature right = screen left, creature left = screen right] */
  shoulder: [V3, V3];
  elbow: [V3, V3];
  wrist: [V3, V3];
  hip: [V3, V3];
  knee: [V3, V3];
  ankle: [V3, V3];
  toe: [V3, V3];
  /** where the weapon head is (the hand of the weapon arm extended along the swing) */
  weaponTip: V3;
  posture: Posture;
  /** 0..1 how far the jaw drops (roar, bite, pain) */
  jawOpen: number;
  /** 0..1 glow charge of a cast (hands / focus) */
  charge: number;
  /** 0..1 smear strength this frame (strike frame) */
  smear: number;
  /** previous weapon tip (for the smear crescent) */
  weaponPrev: V3;
  /** whole-figure in-plane roll about a floor pivot (dying / dead) and the pivot */
  fall: number;
  fallPivot: readonly [number, number];
  /** knockback (design units, + = away from the camera) */
  knock: number;
}

/** Index of a side: 0 = creature right (screen left), 1 = creature left (screen right). */
export type Side = 0 | 1;
/** screen sign of a side: right arm is on the screen's left (−1) */
export const SX = [-1, 1] as const;

export function postureOf(body: FpBodyState | undefined): Posture {
  const L = partOf(body, 'legL');
  const R = partOf(body, 'legR');
  if (L === 'severed' && R === 'severed') return 'crawl';
  if (L === 'severed') return 'kneelL';
  if (R === 'severed') return 'kneelR';
  if (L === 'mangled' && R === 'mangled') return 'crawl';
  if (L === 'mangled') return 'limpL';
  if (R === 'mangled') return 'limpR';
  return 'stand';
}

/** An arm that can still swing (not severed, not mangled). */
export function armWorks(body: FpBodyState | undefined, side: Side): boolean {
  return partOf(body, side === 0 ? 'armR' : 'armL') === 'ok';
}

interface Key {
  root: V3;
  pitch: number;
  roll: number;
  yaw: number;
  hp: number;
  hr: number;
  hy: number;
  /** hand targets relative to the shoulder [right, left] */
  hand: [V3, V3];
  jaw: number;
  charge: number;
  /** weapon swing angle (radians, 0 = pointing down along the forearm) */
  knock: number;
  /** contrapposto: pelvis tilt (+ = the screen-right hip drops) and the weight shift onto one leg (0..1) */
  hip: number;
  weight: number;
}

const K0 = (): Key => ({ root: [0, 0, 0], pitch: 0, roll: 0, yaw: 0, hp: 0, hr: 0, hy: 0, hand: [[2, 27, 4], [-2, 27, 4]], jaw: 0, charge: 0, knock: 0, hip: 0, weight: 0 });

function mix(a: Key, b: Key, t: number): Key {
  return {
    root: lerp3(a.root, b.root, t),
    pitch: lerp(a.pitch, b.pitch, t),
    roll: lerp(a.roll, b.roll, t),
    yaw: lerp(a.yaw, b.yaw, t),
    hp: lerp(a.hp, b.hp, t),
    hr: lerp(a.hr, b.hr, t),
    hy: lerp(a.hy, b.hy, t),
    hand: [lerp3(a.hand[0], b.hand[0], t), lerp3(a.hand[1], b.hand[1], t)],
    jaw: lerp(a.jaw, b.jaw, t),
    charge: lerp(a.charge, b.charge, t),
    knock: lerp(a.knock, b.knock, t),
    hip: lerp(a.hip, b.hip, t),
    weight: lerp(a.weight, b.weight, t),
  };
}

/** Sample stepped keyframes: [frame, key] pairs, linear (eased) between them. */
function track(keys: readonly (readonly [number, Key])[], f: number): Key {
  if (f <= keys[0]![0]) return keys[0]![1];
  for (let i = 0; i + 1 < keys.length; i++) {
    const [fa, a] = keys[i]!;
    const [fb, b] = keys[i + 1]!;
    if (f <= fb) return mix(a, b, smooth((f - fa) / Math.max(1e-6, fb - fa)));
  }
  return keys[keys.length - 1]![1];
}

const with_ = (k: Key, o: Partial<Key>): Key => ({ ...k, ...o });

/** Frames per second of every clip (v2 #16: 10 fps). */
export const RIG_FPS = 10;

export interface RigCtx {
  pose: FpActorPose;
  /** stepped frame of the clip */
  frame: number;
  /** idle loop phase 0..1 (breathing) */
  phase: number;
  body: FpBodyState | undefined;
  style: AttackStyle;
  /** which arm holds the weapon (0 = right) */
  weaponSide: Side;
  /** two-handed weapon (both hands on the haft) */
  twoHanded?: boolean;
  /** casters raise both hands */
  caster?: boolean;
  /** the weapon head hangs from the fist on a chain (flail): gravity at rest, flung out along the swing */
  flail?: boolean;
  /** at rest the weapon hand stands out at the side (a pole weapon held upright beside the body) */
  idleOut?: boolean;
}

/** Idle key with breathing. */
function idleKey(b: Build, phase: number, ctx: RigCtx): Key {
  const br = Math.sin(phase * Math.PI * 2);
  const k = K0();
  // contrapposto: the weight sits on one leg, the pelvis tilts, the shoulders counter-tilt, the head leans
  k.weight = 1;
  k.hip = -0.075;
  k.root = [-1.8, br > 0.35 ? -0.6 : 0, 0];
  k.pitch = (b.stoop ?? 0) + br * 0.012;
  k.roll = 0.05 + Math.sin(phase * Math.PI * 2 + 0.6) * 0.012;
  k.hp = 0.06 + (b.stoop ?? 0) * 1.5 + Math.sin(phase * Math.PI * 2 + 1.2) * 0.025;
  k.hr = -0.09 + Math.sin(phase * Math.PI * 2 + 2.1) * 0.03;
  k.hy = 0.08;
  const ws = ctx.weaponSide;
  // weapon hand a little forward, the other hangs
  const hang: V3 = [SX[0] * -1.5, b.upper + b.fore - 2.5, 5];
  const hangL: V3 = [SX[1] * 1.5, b.upper + b.fore - 5.5, 7 + Math.sin(phase * Math.PI * 2) * 0.8];
  k.hand = [hang, hangL];
  const wf: V3 = ctx.twoHanded ? [SX[ws] * -7, b.upper + b.fore - 9, 12] : [SX[ws] * -2, b.upper + b.fore - 8, 11];
  k.hand[ws] = wf;
  if (ctx.twoHanded && !ctx.idleOut) k.hand[(1 - ws) as Side] = [SX[1 - ws]! * -9, b.upper + b.fore - 7, 13];
  if (ctx.idleOut) k.hand[ws] = [SX[ws] * 5, b.upper + b.fore - 9, 7];
  if (ctx.caster) k.hand[(1 - ws) as Side] = [SX[1 - ws]! * -3, b.upper + b.fore - 12, 12 + br];
  k.jaw = 0.12 + Math.max(0, br) * 0.1;
  return k;
}

/** Key of each pose at a stepped frame. */
function poseKey(b: Build, ctx: RigCtx): Key {
  const rest = idleKey(b, ctx.phase, ctx);
  const f = ctx.frame;
  const ws = ctx.weaponSide;
  const os = (1 - ws) as Side;
  const sxw = SX[ws];
  const reach = b.upper + b.fore;
  switch (ctx.pose) {
    case 'idle':
      return rest;
    case 'block': {
      const shake = (f % 4 < 2 ? 0.4 : -0.4) * 0.5;
      const k = with_(rest, { weight: 0.3, hip: 0, pitch: (b.stoop ?? 0) + 0.12, hp: 0.18, root: [shake, 2, -2], jaw: 0.05 });
      // forearms / haft raised across the face-chest, toward the camera
      k.hand = [[SX[0] * -9, 4, reach * 0.62], [SX[1] * -9, 2, reach * 0.62]];
      if (ctx.twoHanded) k.hand = [[SX[0] * -2, 1, reach * 0.66], [SX[1] * -4, 3, reach * 0.66]];
      return k;
    }
    case 'dodge': {
      const t = [0.55, 1, 1, 0.7, 0.3, 0][Math.min(5, f)]!;
      return with_(rest, { root: [-18 * t, 3 * t, -4 * t], roll: -0.26 * t, hr: 0.18 * t, yaw: -0.25 * t, hp: 0.05 * t });
    }
    case 'hit': {
      const t = [1, 0.85, 0.55, 0.3, 0.12, 0][Math.min(5, f)]!;
      const k = with_(rest, { weight: 1 - t, root: [2 * t, 2 * t, -9 * t], pitch: rest.pitch - 0.3 * t, hp: -0.38 * t, hr: 0.12 * t, jaw: 0.2 + 0.8 * t, knock: t });
      k.hand = [lerp3(rest.hand[0], [SX[0] * 12, 12, -6], t * 0.8), lerp3(rest.hand[1], [SX[1] * 14, 8, -4], t * 0.8)];
      return k;
    }
    case 'cast': {
      // the staff / weapon hand rises high beside the head; the free hand opens beside the face, then is thrust
      // splayed at the camera on the release (it grows with the perspective); the face stays clear
      const up: Key = with_(rest, { weight: 0.4, hip: -0.03, pitch: -0.12, hp: -0.18, jaw: 0.5, charge: 0.4 });
      up.hand = [...rest.hand] as [V3, V3];
      up.hand[ws] = [SX[ws] * 5, -reach * 0.72, 4];
      up.hand[os] = [SX[os] * 9, -reach * 0.2, 9];
      const hold: Key = with_(up, { charge: 1, jaw: 0.8, root: [-1, -1, -2] });
      hold.hand = [...up.hand] as [V3, V3];
      hold.hand[ws] = [SX[ws] * 6, -reach * 0.8, 3];
      hold.hand[os] = [SX[os] * 10, -reach * 0.3, 6];
      const rel: Key = with_(rest, { weight: 0.2, hip: 0, pitch: 0.2, hp: 0.06, jaw: 1, charge: 1, root: [0, 1, 6] });
      rel.hand = [...rest.hand] as [V3, V3];
      rel.hand[ws] = [SX[ws] * 6, -reach * 0.7, 6];
      rel.hand[os] = [SX[os] * -4, -reach * 0.05, reach * 0.98];
      const after = with_(rest, { pitch: rest.pitch + 0.06, charge: 0.2 });
      if (ctx.flail) {
        // a chained weapon stays low at the side: only the free hand is raised (never dangling over the face)
        for (const k of [up, hold, rel]) k.hand[ws] = [SX[ws] * 6, reach * 0.85, 4];
      }
      if (!ctx.caster && !ctx.flail) {
        // a creature without a focus raises both hands to the sides (a howl / a hymn)
        up.hand[ws] = [SX[ws] * 9, -reach * 0.2, 9];
        hold.hand[ws] = [SX[ws] * 10, -reach * 0.3, 6];
        rel.hand[ws] = [SX[ws] * 12, -reach * 0.1, 12];
      }
      return track([[0, rest], [2, up], [4, hold], [6, hold], [7, rel], [8, rel], [11, after]], f);
    }
    case 'attack': {
      const canWeapon = armWorks(ctx.body, ws);
      const canOther = armWorks(ctx.body, os);
      if (!canWeapon && !canOther) return lungeKey(rest, f, reach);
      const side = canWeapon ? ws : os;
      const style: AttackStyle = canWeapon ? ctx.style : 'claw';
      return attackKey(rest, b, style, side, f, ctx.twoHanded && canWeapon && canOther);
    }
    case 'dying': {
      const hit = with_(rest, { root: [0, 2, -8], pitch: rest.pitch - 0.3, hp: -0.4, jaw: 1 });
      hit.hand = [[SX[0] * 12, 12, -6], [SX[1] * 14, 8, -4]];
      const sag = with_(rest, { root: [0, 9, -2], pitch: 0.35, hp: 0.5, jaw: 0.8 });
      sag.hand = [[SX[0] * -4, reach * 0.95, 6], [SX[1] * -4, reach * 0.95, 6]];
      const down = deadKey(rest, reach);
      return track([[0, hit], [2, sag], [4, sag], [7, down]], f);
    }
    case 'dead':
      return deadKey(rest, reach);
  }
}

/** Lying on its side, one arm flung past the head, the other across the body. */
function deadKey(rest: Key, reach: number): Key {
  const k = with_(rest, { root: [0, 0, 0], pitch: 0.08, roll: 0, hp: 0.35, hr: 0.25, jaw: 0.75, charge: 0 });
  k.hand = [[SX[0] * 12, -reach * 0.6, 4], [SX[1] * -4, reach * 0.75, 8]];
  return k;
}

/** Headbutt / bite lunge when no arm can swing. */
function lungeKey(rest: Key, f: number, reach: number): Key {
  const back = with_(rest, { pitch: -0.15, root: [0, 1, -4], hp: -0.2, jaw: 0.3 });
  const hit = with_(rest, { pitch: 0.55, root: [0, 3, 18], hp: 0.35, jaw: 1 });
  back.hand = [[SX[0] * -10, reach * 0.6, -2], [SX[1] * -10, reach * 0.6, -2]];
  hit.hand = back.hand;
  return track([[0, rest], [1, back], [3, back], [4, hit], [6, hit], [9, rest]], f);
}

function attackKey(rest: Key, b: Build, style: AttackStyle, side: Side, f: number, twoHanded = false): Key {
  const reach = b.upper + b.fore;
  const s = SX[side];
  const o = (1 - side) as Side;
  if (style === 'thrust') {
    // the weapon hand is the rear (driving) hand; the off hand guides the haft in front; the tip leads at the camera
    const wind = with_(rest, { yaw: s * 0.22, pitch: -0.1, root: [0, 0, -6], jaw: 0.4, hp: -0.08 });
    wind.hand = [...rest.hand] as [V3, V3];
    // the weapon raised and cocked back at the side, clear of the body; the off hand stays low until the thrust
    wind.hand[side] = [s * 2, -reach * 0.15, -8];
    wind.hand[o] = rest.hand[o];
    const strike = with_(rest, { yaw: -s * 0.1, pitch: 0.32, root: [0, 2, 12], jaw: 1, hp: 0.12 });
    strike.hand = [...rest.hand] as [V3, V3];
    strike.hand[side] = twoHanded ? [s * -6.5, reach * 0.42, reach * 0.5] : [s * -6, reach * 0.3, reach];
    strike.hand[o] = twoHanded ? [s * 11, reach * 0.4, reach * 1.0] : rest.hand[o];
    const over = with_(strike, { root: [0, 2.6, 13], pitch: 0.36 });
    return track([[0, rest], [1, wind], [3, wind], [4, strike], [6, over], [7, strike], [9, rest]], f);
  }
  if (style === 'claw') {
    const wind = with_(rest, { roll: -s * 0.12, yaw: s * 0.2, pitch: -0.05, jaw: 0.6 });
    wind.hand = [...rest.hand] as [V3, V3];
    wind.hand[side] = [-s * -14, -reach * 0.55, -6];
    const strike = with_(rest, { roll: s * 0.14, yaw: -s * 0.2, pitch: 0.28, root: [0, 2, 8], jaw: 1 });
    strike.hand = [...rest.hand] as [V3, V3];
    strike.hand[side] = [-s * 18, reach * 0.35, reach * 0.8];
    const over = with_(strike, { roll: s * 0.17, root: [0, 2.6, 9] });
    return track([[0, rest], [1, wind], [3, wind], [4, strike], [6, over], [7, strike], [9, rest]], f);
  }
  // overhead smash: weapon raised behind the head (never across the face), then brought down at the camera
  const wind = with_(rest, { pitch: -0.16, roll: s * 0.08, hp: -0.12, jaw: 0.5, root: [0, -1, -3] });
  wind.hand = [...rest.hand] as [V3, V3];
  wind.hand[side] = [s * 5, -reach * 0.85, -10];
  wind.hand[o] = twoHanded ? [s * -1, -reach * 0.85, -8] : [-s * -6, reach * 0.35, 12];
  const smear = with_(rest, { pitch: 0.12, jaw: 0.9 });
  smear.hand = [...rest.hand] as [V3, V3];
  smear.hand[side] = [s * -2, -reach * 0.35, reach * 0.65];
  smear.hand[o] = twoHanded ? [-s * -1, -reach * 0.3, reach * 0.6] : wind.hand[o];
  const strike = with_(rest, { pitch: 0.42, roll: -s * 0.05, hp: 0.22, jaw: 1, root: [0, 3, 10] });
  strike.hand = [...rest.hand] as [V3, V3];
  strike.hand[side] = [s * -8, reach * 0.62, reach * 1.0];
  strike.hand[o] = twoHanded ? [-s * -2, reach * 0.42, reach * 0.9] : [-s * -10, reach * 0.4, 8];
  const over = with_(strike, { pitch: 0.46, root: [0, 3.6, 11] });
  return track([[0, rest], [1, wind], [3, wind], [4, smear], [5, strike], [6, over], [7, strike], [9, rest]], f);
}

/** Weapon tip offset along the swing for a pose (design units from the wrist). */
function tipFor(k: Key, wrist: V3, shoulder: V3, len: number): V3 {
  // the weapon extends along shoulder → wrist, bent a little forward
  const d = [wrist[0] - shoulder[0], wrist[1] - shoulder[1], wrist[2] - shoulder[2]] as const;
  const l = Math.hypot(d[0], d[1], d[2]) || 1;
  return [wrist[0] + (d[0] / l) * len, wrist[1] + (d[1] / l) * len, wrist[2] + (d[2] / l) * len + k.pitch * 4];
}

/** Clip frames of each pose. */
export const RIG_FRAMES: Readonly<Record<FpActorPose, number>> = { idle: 16, block: 12, attack: 10, cast: 12, hit: 6, dodge: 6, dying: 10, dead: 1 };

/**
 * Solve the posed joints for a pose clip frame and a body state. `weaponLen` (design units) places the weapon tip.
 */
export function solveRig(b: Build, ctx: RigCtx, weaponLen = 20): Joints {
  const posture = postureOf(ctx.body);
  let k = poseKey(b, ctx);
  let prev = ctx.pose === 'attack' && ctx.frame > 0 ? poseKey(b, { ...ctx, frame: ctx.frame - 1 }) : k;

  // ---- postures from the legs ----
  const hipY = -(b.thigh + b.shin + 3) + (b.crouch ?? 0);
  const apply = (kk: Key): { key: Key; drop: number; tilt: number; fwd: number } => {
    let drop = 0;
    let tilt = 0;
    let fwd = 0;
    let key = kk;
    if (posture === 'limpL' || posture === 'limpR') {
      drop = 3.5;
      tilt = (posture === 'limpL' ? 1 : -1) * 0.07;
    } else if (posture === 'kneelL' || posture === 'kneelR') {
      drop = b.shin * 0.92;
      tilt = (posture === 'kneelL' ? 1 : -1) * 0.1;
      fwd = 4;
      key = with_(key, { pitch: key.pitch + 0.1 });
    } else if (posture === 'crawl') {
      drop = -hipY - 7;
      fwd = 6;
      key = with_(key, { pitch: key.pitch + 1.05, hp: key.hp - 0.85 });
      // hands claw at the floor in front
      const reachF = b.upper + b.fore;
      const paw = ctx.frame % 8 < 4 ? 0 : 1;
      key.hand = [
        [SX[0] * -2, reachF * 0.45 + paw * 2, reachF * 0.4],
        [SX[1] * -2, reachF * 0.45 + (1 - paw) * 2, reachF * 0.4],
      ];
    }
    return { key, drop, tilt, fwd };
  };
  const A = apply(k);
  k = A.key;
  prev = apply(prev).key;

  const solveOne = (kk: Key) => {
    const pelvis: V3 = add3([0, hipY + A.drop, A.fwd], kk.root);
    const pitch = kk.pitch;
    const roll = kk.roll + A.tilt;
    const yaw = kk.yaw;
    const spineLen = b.H - b.head - 3 + hipY;
    const neck = add3(pelvis, rot3([0, -spineLen, 0], pitch, roll, yaw));
    const hpitch = pitch * 0.35 + kk.hp;
    const hroll = roll * 0.6 + kk.hr;
    const hyaw = yaw * 0.5 + kk.hy;
    const head = add3(add3(neck, rot3([0, -b.head * 0.62, b.neckFwd ?? 0], pitch * 0.5 + kk.hp * 0.5, roll * 0.5, yaw * 0.5)), [0, 0, 0]);
    const shY = -spineLen + 2.5;
    const shoulder: [V3, V3] = [
      add3(pelvis, rot3([SX[0] * b.sw, shY, 0], pitch, roll, yaw)),
      add3(pelvis, rot3([SX[1] * b.sw, shY, 0], pitch, roll, yaw)),
    ];
    const elbow: [V3, V3] = [[0, 0, 0], [0, 0, 0]];
    const wrist: [V3, V3] = [[0, 0, 0], [0, 0, 0]];
    for (const s of [0, 1] as const) {
      // hand targets live in the torso frame (they lean with it); a mangled arm dangles, bent the wrong way
      const limp = partOf(ctx.body, s === 0 ? 'armR' : 'armL') === 'mangled';
      const sway = Math.sin(ctx.phase * Math.PI * 2 + s) * 1.5;
      const hand: V3 = limp ? [SX[s] * 3 + sway, (b.upper + b.fore) * 0.93, 3] : kk.hand[s];
      const tgt = add3(shoulder[s], limp ? hand : rot3(hand, pitch * 0.7, roll * 0.7, yaw));
      const [e, w] = ik2(shoulder[s], tgt, b.upper, b.fore, limp ? [-SX[s] * 1, 0.1, 0.9] : [SX[s] * 1, 0.3, -0.7]);
      elbow[s] = e;
      wrist[s] = w;
    }
    return { pelvis, neck, head, shoulder, elbow, wrist, rot: [pitch, roll, yaw] as const, hrot: [hpitch, hroll, hyaw] as const };
  };
  const J = solveOne(k);
  const Jp = solveOne(prev);

  // ---- legs ----
  const hip: [V3, V3] = [[0, 0, 0], [0, 0, 0]];
  const knee: [V3, V3] = [[0, 0, 0], [0, 0, 0]];
  const ankle: [V3, V3] = [[0, 0, 0], [0, 0, 0]];
  const toe: [V3, V3] = [[0, 0, 0], [0, 0, 0]];
  for (const s of [0, 1] as const) {
    hip[s] = add3(J.pelvis, rot3([SX[s] * b.hw, 0, 0], 0, J.rot[1] * 0.3 + k.hip, J.rot[2] * 0.4));
    let foot: V3 = [SX[s] * (b.hw + 2.5), -3, 1];
    if (posture === 'stand' && k.weight > 0) {
      // weight leg under the body, the free leg out, a little forward, its knee bent
      foot = s === 0 ? [SX[s] * (b.hw + 0.8) - 1.2 * k.weight, -3, 0] : [SX[s] * (b.hw + 4.5 * k.weight), -3 + 0.6 * k.weight, 1 + 6 * k.weight];
    }
    const lunge = k.root[2];
    if (ctx.pose === 'attack' && lunge > 2) foot = s === ctx.weaponSide ? [foot[0], foot[1], lunge * 0.9] : [foot[0], foot[1], -3];
    if (ctx.pose === 'dodge') foot = [foot[0] + k.root[0] * (s === 0 ? 0.95 : 0.4), foot[1], foot[2]];
    let pole: V3 = [SX[s] * 0.2, 0, 1];
    if (posture === 'crawl') {
      // the hips lie on the floor; legs trail behind (away from the camera)
      foot = [SX[s] * (b.hw + 3), -3, -b.thigh - b.shin + 8];
      pole = [SX[s] * 0.3, -1, 0];
    } else if ((posture === 'kneelL' && s === 0) || (posture === 'kneelR' && s === 1)) {
      // the remaining leg kneels: knee on the floor in front, foot behind
      foot = [SX[s] * (b.hw + 1.5), -2.5, -b.shin * 0.75];
      pole = [0, 0.2, 1];
    }
    if ((ctx.pose === 'dead' || (ctx.pose === 'dying' && ctx.frame >= 6)) && s === 1 && posture !== 'crawl') {
      foot = [SX[s] * (b.hw + 6), -14, 8];
      pole = [SX[s] * 1, -0.2, 0.6];
    }
    const [kn, an] = ik2(hip[s], foot, b.thigh, b.shin, pole);
    knee[s] = kn;
    ankle[s] = an;
    toe[s] = add3(an, [SX[s] * 1.2, 2, 6]);
  }

  // ---- weapon tip and smear ----
  const ws = ctx.weaponSide;
  const flung = (fr: number) => ctx.pose === 'attack' && fr >= 4 && fr <= 6;
  const flailTip = (w: V3, sh: V3, fr: number): V3 =>
    flung(fr) ? tipFor(k, w, sh, weaponLen * 1.15) : fr >= 1 && fr <= 3 && ctx.pose === 'attack' ? add3(w, [SX[ctx.weaponSide] * weaponLen * 0.55, weaponLen * 0.7, -6]) : add3(w, [Math.sin(ctx.phase * Math.PI * 2) * 1.2, weaponLen * 0.95, 2]);
  const tip = ctx.flail ? flailTip(J.wrist[ws], J.shoulder[ws], ctx.frame) : tipFor(k, J.wrist[ws], J.shoulder[ws], weaponLen);
  const tipPrev = ctx.flail ? flailTip(Jp.wrist[ws], Jp.shoulder[ws], ctx.frame - 1) : tipFor(prev, Jp.wrist[ws], Jp.shoulder[ws], weaponLen);
  const smear = ctx.pose === 'attack' && (ctx.frame === 4 || ctx.frame === 5) ? 1 : 0;

  // ---- falling (dying / dead) ----
  let fall = 0;
  if (ctx.pose === 'dying') {
    const t = ctx.frame;
    fall = [0, 0.05, 0.12, 0.3, 0.62, 1.05, 1.42, 1.57, 1.5, 1.57][Math.min(9, t)]!;
  } else if (ctx.pose === 'dead') fall = Math.PI / 2;
  const pivotX = posture === 'crawl' ? 6 : b.hw + 4;

  return {
    pelvis: J.pelvis,
    neck: J.neck,
    head: J.head,
    headRot: J.hrot,
    torsoRot: J.rot,
    shoulder: J.shoulder,
    elbow: J.elbow,
    wrist: J.wrist,
    hip,
    knee,
    ankle,
    toe,
    weaponTip: tip,
    weaponPrev: tipPrev,
    posture,
    jawOpen: k.jaw,
    charge: k.charge,
    smear,
    fall,
    fallPivot: [pivotX, 0],
    knock: k.knock,
  };
}

/** Stepped frame of a pose at time tMs (one-shots clamp on their last frame; loops wrap). */
export function rigFrame(pose: FpActorPose, tMs: number, frames = RIG_FRAMES[pose]): number {
  const f = Math.floor(Math.max(0, tMs) / (1000 / RIG_FPS));
  if (pose === 'idle' || pose === 'block') return f % frames;
  return Math.min(frames - 1, f);
}
