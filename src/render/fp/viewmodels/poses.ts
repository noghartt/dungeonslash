// Poses and animation clips of the hero's arms (10 fps, STYLE RULES v2 §16).
//
// A pose places one arm: where the fist closes (`at`, view-space cm: x right, y up, z into the screen), where the
// held thing points (`thing` = the thing's +y: up a blade, up a haft), where the knuckles point (`knuckles` = the
// thing's +x: a blade's edge, a barrel) and where the elbow is. Everything is authored for the right arm; the left
// arm is the mirror image (x negated when drawn).
//
// Player clips keep the wind-up to one frame: the first frame after the input is already the strike or its smear,
// the impact is held, the recovery is longer than the strike and overshoots by a pixel.

import type { SkillAnim } from '../../../sim/types';
import type { FpElement, HeroAppearance, ImprovisedAttack } from './appearance';
import { POSE, blendPose, type HandPose } from './hand';
import type { Carry } from './models';
import { FP_FOCAL, FP_W, HORIZON_Y } from '../types';
import { type V3, lerp, lerp3, norm } from './solid';

export interface ArmPose {
  at: V3;
  thing: V3;
  knuckles: V3;
  elbow: V3;
  /** fingers (default: the grip of the held thing, or a loose fist) */
  hand?: HandPose;
  /** twist of the held thing in the fist, radians */
  roll?: number;
}

const P = (at: V3, thing: V3, knuckles: V3, elbow: V3, hand?: HandPose): ArmPose => ({ at, thing: norm(thing), knuckles: norm(knuckles), elbow, hand });

export function mixPose(a: ArmPose, b: ArmPose, t: number): ArmPose {
  if (t <= 0) return a;
  if (t >= 1) return b;
  return {
    at: lerp3(a.at, b.at, t),
    thing: norm(lerp3(a.thing, b.thing, t)),
    knuckles: norm(lerp3(a.knuckles, b.knuckles, t)),
    elbow: lerp3(a.elbow, b.elbow, t),
    hand: a.hand && b.hand ? blendPose(a.hand, b.hand, t) : t < 0.5 ? a.hand : b.hand,
    roll: lerp(a.roll ?? 0, b.roll ?? 0, t),
  };
}

/** Shift a pose (cm) without turning it. */
export const nudge = (p: ArmPose, d: V3, e: V3 = d): ArmPose => ({ ...p, at: [p.at[0] + d[0], p.at[1] + d[1], p.at[2] + d[2]], elbow: [p.elbow[0] + e[0], p.elbow[1] + e[1], p.elbow[2] + e[2]] });

/** How each kind of thing is carried at rest (right arm). */
export const IDLE: Record<Carry | 'empty' | 'stump', ArmPose> = {
  blade: P([13, -10.5, 50], [-0.22, 0.55, 0.8], [-0.9, 0, 0.3], [34, -34, 26]),
  dagger: P([13.5, -11.5, 44], [-0.28, 0.66, 0.7], [-0.9, 0, 0.3], [32, -34, 22]),
  haft: P([14, -11.5, 50], [-0.2, 0.72, 0.66], [-0.9, 0, 0.3], [35, -34, 28]),
  two_hand: P([10, -6.5, 50], [-0.26, 0.6, 0.76], [-0.88, 0.02, 0.36], [33, -34, 28]),
  pole: P([13, -9.5, 48], [-0.32, 0.42, 0.85], [-0.85, -0.2, 0.3], [34, -34, 26]),
  pistol: P([15.5, -15, 48], [0.12, 0.95, -0.28], [-0.3, 0.3, 0.9], [34, -36, 28]),
  shield: P([20, -14, 62], [0.1, 0.95, 0.3], [-0.5, 0.12, 0.86], [38, -36, 32]),
  // carried at the hip, low in the corner (it comes up and falls open for a cast)
  book: P([28.5, -21.5, 55], [0.98, 0.12, 0.1], [-0.15, 0.78, 0.6], [41, -41, 29], POSE.open),
  hang: P([24, 0.5, 70], [-0.9, 0.1, 0.42], [0.05, 0.42, 0.9], [40, -30, 34]),
  torch: P([17, -13, 50], [0.05, 0.72, 0.69], [-0.8, 0, 0.6], [36, -36, 28]),
  small: P([11, -12, 36], [-0.1, 0.9, 0.42], [-0.8, 0, 0.6], [30, -34, 20]),
  empty: P([16, -23, 38], [-0.45, 0.62, 0.64], [-0.62, -0.1, 0.78], [32, -40, 22], blendPose(POSE.fist, POSE.open, 0.35)),
  stump: P([5, -1, 50], [-0.45, 0.62, 0.64], [-0.62, -0.1, 0.78], [25, -25, 30]),
};

/** View-space point (cm) that lands on pixel (x, y) of the 480 × 270 layout at depth z. */
const S = (x: number, y: number, z: number): V3 => [((x - FP_W / 2) * z) / FP_FOCAL, (-(y - HORIZON_Y) * z) / FP_FOCAL, z];
/** A pose whose grip is at `hand` and whose thing points at `tip` (both from `S`). */
const toward = (hand: V3, tip: V3, knuckles: V3, elbow: V3, pose?: HandPose): ArmPose => P(hand, [tip[0] - hand[0], tip[1] - hand[1], tip[2] - hand[2]], knuckles, elbow, pose);

/**
 * The fighting stance: a low guard. The hands hang in the bottom corners, just above where a HUD deck would be,
 * and what they hold points down the hall, strongly foreshortened, so the enemy lanes stay clear (view models
 * ≤ ¼ of the frame, STYLE RULES v2 §18). They come up into the view only for a clip.
 */
export const FIGHT: Record<Carry | 'empty' | 'stump', ArmPose> = {
  blade: toward(S(425, 252, 58), S(342, 184, 144), [-0.97, -0.2, 0.1], [46, -44, 30]),
  dagger: toward(S(420, 251, 52), S(352, 196, 88), [-0.97, -0.2, 0.1], [44, -44, 26]),
  haft: toward(S(425, 253, 58), S(348, 160, 104), [-0.97, -0.2, 0.1], [46, -44, 30]),
  two_hand: toward(S(402, 247, 56), S(318, 170, 170), [-0.96, -0.2, 0.2], [44, -44, 30]),
  pole: toward(S(416, 251, 54), S(322, 172, 170), [-0.9, -0.4, 0.2], [44, -44, 28]),
  pistol: P(S(436, 262, 56), [0.1, 0.97, -0.2], [-0.2, 0.2, 0.96], [46, -46, 28]),
  shield: P(S(452, 247, 60), [0.02, 0.93, 0.36], [0.97, 0, 0.24], [50, -42, 32]),
  book: P(S(428, 265, 56), [0.98, 0.12, 0.1], [-0.15, 0.78, 0.6], [46, -46, 30], POSE.open),
  hang: P(S(446, 204, 66), [-0.9, 0.1, 0.42], [0.05, 0.42, 0.9], [52, -34, 36]),
  torch: P(S(436, 251, 58), [0.16, 0.8, 0.58], [-0.8, 0, 0.6], [48, -44, 30]),
  small: P(S(424, 255, 50), [-0.1, 0.9, 0.42], [-0.8, 0, 0.6], [44, -46, 26]),
  empty: P(S(436, 292, 50), [-0.45, 0.62, 0.64], [-0.62, -0.1, 0.78], [46, -52, 28], blendPose(POSE.fist, POSE.open, 0.35)),
  stump: P([12, -8, 62], [-0.45, 0.62, 0.64], [-0.62, -0.1, 0.78], [40, -36, 34]),
};

/** Fully below the frame (the arm is away: stowed, or the clip took it off screen). */
const below = (p: ArmPose, drop = 30): ArmPose => nudge(p, [3, -drop, -6], [3, -drop, -6]);

// ---- clips --------------------------------------------------------------------------------------------------------

export const VIEW_ANIM_IDS = [
  'idle',
  'walk',
  'slash',
  'thrust',
  'smash',
  'shoot',
  'reload',
  'cast',
  'drink',
  'bandage',
  'pray',
  'block',
  'parry',
  'dodge',
  'use_item',
  'throw',
  'flinch',
  'punch',
  'stump_bash',
  'kick',
  'headbutt',
  'bite',
  'shoulder_charge',
  'raise_light',
  'death',
] as const;
export type ViewAnimId = (typeof VIEW_ANIM_IDS)[number];

export type AnimHand = 'main' | 'off' | 'both' | 'body';

export interface ViewAnimInfo {
  frames: number;
  durationMs: number;
  /** when the blow lands / the shot leaves / the spell is released (ms), null for clips without one */
  impactMs: number | null;
  hand: AnimHand;
  loop: boolean;
}

export const VIEW_FPS = 10;
const info = (frames: number, impactFrame: number | null, hand: AnimHand, loop = false): ViewAnimInfo => ({ frames, durationMs: (frames * 1000) / VIEW_FPS, impactMs: impactFrame === null ? null : (impactFrame * 1000) / VIEW_FPS, hand, loop });

export const VIEW_ANIMS: Record<ViewAnimId, ViewAnimInfo> = {
  idle: info(40, null, 'both', true),
  walk: info(8, null, 'both', true),
  slash: info(8, 1, 'main'),
  thrust: info(8, 1, 'main'),
  smash: info(10, 2, 'main'),
  shoot: info(7, 0, 'off'),
  reload: info(14, 10, 'off'),
  cast: info(11, 6, 'off'),
  drink: info(13, 7, 'off'),
  bandage: info(14, 10, 'both'),
  pray: info(13, 7, 'both'),
  block: info(8, 2, 'off'),
  parry: info(7, 1, 'main'),
  dodge: info(8, 2, 'both'),
  use_item: info(9, 5, 'off'),
  throw: info(8, 2, 'main'),
  flinch: info(6, 0, 'both'),
  punch: info(7, 1, 'off'),
  stump_bash: info(8, 1, 'main'),
  kick: info(8, 2, 'body'),
  headbutt: info(8, 2, 'body'),
  bite: info(9, 3, 'body'),
  shoulder_charge: info(8, 2, 'body'),
  raise_light: info(6, null, 'off'),
  death: info(12, null, 'both'),
};

/** What a frame of a clip asks the renderer for. */
export interface FramePlan {
  main: ArmPose | null;
  off: ArmPose | null;
  /** draw the swept smear of this side's striking line from the previous frame's pose */
  smear?: 'main' | 'off' | 'both';
  /** the pose the smear starts from (default: the plan of frame − 1) */
  camera: { dx: number; dy: number; shake: number };
  /** this frame lands the blow / releases */
  impact: boolean;
  /** 0..1 gathering power (pages, orb, censer) */
  charge: number;
  /** element of the power being gathered */
  element?: FpElement;
  /** which side holds the orb / glows */
  chargeSide?: 'main' | 'off';
  /** firearm: 0..1 flash strength, lock position */
  muzzle: number;
  fired: number;
  /** parry / clash spark at the striking line's middle */
  spark: number;
  /** a thing held instead of the equipped item on that side (vial, bandage, bomb, knife, scroll) */
  prop?: { side: 'main' | 'off'; kind: PropKind; level?: number };
  /** body overlays */
  boot?: { k: number; side: 1 | -1 };
  brow?: number;
  teeth?: number;
  /** the shoulder driven in from the main-hand corner, 0..1 */
  shoulder?: number;
  /** a strip of linen being wound round the other forearm, 0..1 */
  wrap?: number;
  /** the frame after a smear: a short dithered remnant of that arc still hangs behind the blade */
  smearFade?: 'main' | 'off';
  /** a shower of blood drops from this side (stump bash) */
  spray?: 'main' | 'off';
}

export type PropKind = 'vial' | 'bandage' | 'bomb' | 'knife' | 'scroll' | 'flask';

export interface ClipCtx {
  /** idle pose of each side for what it carries (already picked for two-handers) */
  main: ArmPose;
  off: ArmPose;
  mainCarry: Carry | 'empty' | 'stump';
  offCarry: Carry | 'empty' | 'stump';
  twoHanded: boolean;
  /** which side acts in one-sided clips whose default side cannot (resolved by the renderer) */
  side: 'main' | 'off';
  element: FpElement;
  prop: PropKind;
}

const base = (c: ClipCtx): FramePlan => ({ main: c.main, off: c.off, camera: { dx: 0, dy: 0, shake: 0 }, impact: false, charge: 0, muzzle: 0, fired: 0, spark: 0 });

/** Sample a keyed track at frame f (keys: [frame, pose]); holds before the first and after the last key. */
function track(keys: readonly (readonly [number, ArmPose])[], f: number): ArmPose {
  if (f <= keys[0]![0]) return keys[0]![1];
  for (let i = 0; i + 1 < keys.length; i++) {
    const [f0, p0] = keys[i]!;
    const [f1, p1] = keys[i + 1]!;
    if (f <= f1) return mixPose(p0, p1, (f - f0) / (f1 - f0));
  }
  return keys[keys.length - 1]![1];
}

const set = (plan: FramePlan, side: 'main' | 'off', p: ArmPose | null): void => {
  if (side === 'main') plan.main = p;
  else plan.off = p;
};
const idleOf = (c: ClipCtx, side: 'main' | 'off'): ArmPose => (side === 'main' ? c.main : c.off);
const other = (side: 'main' | 'off'): 'main' | 'off' => (side === 'main' ? 'off' : 'main');

type Clip = (c: ClipCtx, f: number) => FramePlan;

/** A diagonal cut from high outside to low inside, across the frame. */
const slash: Clip = (c, f) => {
  const plan = base(c);
  const s = c.side;
  const idle = idleOf(c, s);
  const wide = c.twoHanded;
  const x = wide ? -4 : 0;
  // 0: the top of the cut (blade up over the shoulder) · 1: the cut has crossed the frame · 2: held · 3: through
  const up = P([16 + x, -2, 40], [0.5, 0.72, 0.48], [-0.6, 0.66, 0.45], [34, -28, 20]);
  const hit = P([7 + x, -9.5, 43], [-0.76, -0.04, 0.65], [-0.12, -0.78, 0.61], [30, -34, 24]);
  const held = nudge(hit, [-0.5, -0.4, 0.4], [0, 0, 0]);
  const through = P([3 + x, -13.5, 41], [-0.8, -0.34, 0.5], [0.05, -0.72, 0.69], [28, -36, 24]);
  const back = P([8 + x, -12, 41], [-0.55, 0.25, 0.8], [-0.6, -0.5, 0.62], [31, -35, 23]);
  set(plan, s, track([[0, up], [1, hit], [2, held], [3, through], [5, back], [6, nudge(idle, [0.25, 0.3, 0])], [7, idle]], f));
  if (f === 1) {
    plan.smear = s;
    plan.impact = true;
  }
  if (f === 1 || f === 2) plan.camera = { dx: s === 'main' ? -2 : 2, dy: 1, shake: f === 1 ? 2 : 1 };
  return plan;
};

/** A lunge along the weapon's axis: pull back, drive to the centre, hold, withdraw. */
const thrust: Clip = (c, f) => {
  const plan = base(c);
  const s = c.side;
  const idle = idleOf(c, s);
  const back = P([13, -11, 26], [-0.2, 0.2, 0.96], [-0.85, -0.3, 0.2], [34, -30, 8]);
  const out = P([4.5, -8, 60], [-0.07, 0.1, 0.99], [-0.9, -0.3, 0.1], [22, -30, 34]);
  set(plan, s, track([[0, back], [1, out], [2, nudge(out, [0, 0, 1.2])], [3, mixPose(out, back, 0.5)], [5, mixPose(back, idle, 0.6)], [6, nudge(idle, [0.2, 0.3, 0])], [7, idle]], f));
  if (f === 1) {
    plan.smear = s;
    plan.impact = true;
  }
  if (f === 1 || f === 2) plan.camera = { dx: 0, dy: 0, shake: f === 1 ? 2 : 1 };
  return plan;
};

/** Overhead: the weapon goes up out of the frame and comes straight down. */
const smash: Clip = (c, f) => {
  const plan = base(c);
  const s = c.side;
  const idle = idleOf(c, s);
  const cx = c.twoHanded ? 5 : 9;
  // 0: hauled back over the head · 1: at the top · 2: driven down in front (the head lands low in the middle)
  const high = P([cx + 3, 6, 36], [0.15, 0.86, -0.48], [-0.55, 0.35, 0.76], [31, -26, 16]);
  const top = P([cx + 1.5, 8, 39], [0.02, 0.99, 0.12], [-0.5, -0.1, 0.86], [30, -24, 18]);
  const hit = P([cx, -12.5, 50], [-0.16, -0.1, 0.98], [-0.25, -0.95, 0.15], [29, -37, 26]);
  const sunk = nudge(hit, [0, -1.6, -1.2], [0, -0.6, 0]);
  set(plan, s, track([[0, high], [1, top], [2, hit], [3, sunk], [4, sunk], [6, mixPose(sunk, idle, 0.5)], [8, nudge(idle, [0.2, 0.4, 0])], [9, idle]], f));
  if (f === 2) {
    plan.smear = s;
    plan.impact = true;
  }
  if (f >= 2 && f <= 4) plan.camera = { dx: 0, dy: f === 2 ? 4 : f === 3 ? 2 : 1, shake: f === 2 ? 4 : f === 3 ? 2 : 0 };
  return plan;
};

const shoot: Clip = (c, f) => {
  const plan = base(c);
  const s = c.side;
  const idle = idleOf(c, s);
  const aim = P([9.5, -11.5, 44], [0.06, 0.98, -0.2], [-0.2, 0.2, 0.96], [28, -34, 24]);
  const kick = P([10.5, -8.5, 39], [0.1, 0.72, -0.68], [-0.22, 0.66, 0.72], [28, -33, 20]);
  set(plan, s, track([[0, aim], [1, kick], [2, mixPose(kick, aim, 0.5)], [4, aim], [6, idle]], f));
  plan.muzzle = f === 0 ? 1 : f === 1 ? 0.45 : 0;
  plan.fired = f <= 4 ? 1 : 0;
  if (f === 0) plan.impact = true;
  if (f <= 1) plan.camera = { dx: 0, dy: f === 0 ? -2 : -1, shake: f === 0 ? 3 : 1 };
  return plan;
};

/** Muzzle up, powder and ball down the barrel, cock back, level again. */
const reload: Clip = (c, f) => {
  const plan = base(c);
  const s = c.side;
  const idle = idleOf(c, s);
  const up = P([7, -7, 36], [0.5, 0.5, 0.7], [-0.25, 0.9, 0.36], [26, -34, 20]);
  const tap = nudge(up, [0, -1.2, 0]);
  set(plan, s, track([[0, idle], [2, up], [4, tap], [5, up], [7, tap], [8, up], [10, nudge(up, [0.4, 0.6, 0])], [13, idle]], f));
  plan.fired = f < 10 ? 1 : 0;
  if (f === 10) plan.impact = true;
  return plan;
};

/** Gather (4 frames of rising glow), release at frame 6, settle. */
const cast: Clip = (c, f) => {
  const plan = base(c);
  const s = c.side;
  const idle = idleOf(c, s);
  const carry = s === 'main' ? c.mainCarry : c.offCarry;
  plan.element = c.element;
  plan.chargeSide = s;
  if (carry === 'book' || carry === 'hang') {
    // the catalyst itself lifts and flares
    const lift = nudge(idle, [-2.5, 5, 2], [-1, 2, 0]);
    const push = nudge(idle, [-3.5, 6.5, 8], [-2, 3, 3]);
    set(plan, s, track([[0, idle], [3, lift], [5, lift], [6, push], [7, push], [10, idle]], f));
  } else {
    // a bare hand: talons curl round a forming orb, then the palm is thrown open at the target
    const gather = P([7.5, -8.5, 36], [0.9, 0.36, 0.2], [-0.2, 0.75, 0.62], [28, -34, 18], POSE.claw);
    const tight = P([7, -7.5, 35], [0.9, 0.36, 0.2], [-0.2, 0.75, 0.62], [28, -34, 18], blendPose(POSE.claw, POSE.fist, 0.3));
    const release = P([4, -5, 50], [0.96, 0.2, 0.15], [-0.15, 0.3, 0.94], [22, -30, 28], POSE.open);
    set(plan, s, track([[0, mixPose(idle, gather, 0.6)], [1, gather], [5, tight], [6, release], [7, nudge(release, [0, 0, 1.5])], [10, idle]], f));
  }
  plan.charge = f < 6 ? Math.min(1, (f + 1) / 6) : f === 6 ? 1 : Math.max(0, 1 - (f - 6) / 3);
  if (f === 6) plan.impact = true;
  if (f === 6 || f === 7) plan.camera = { dx: 0, dy: 0, shake: f === 6 ? 2 : 1 };
  return plan;
};

/** Raise a vial to the mouth (bottom centre of the frame), tip it, drain it, lower. */
const drink: Clip = (c, f) => {
  const plan = base(c);
  const s = c.side;
  // shown upright first (the label side), then the cork end swings down toward the mouth and the base tips up
  const hold = P([8.5, -11, 30], [-0.1, 0.92, 0.38], [-0.82, 0.05, 0.57], [27, -36, 14]);
  const lips = P([3.5, -9.5, 25], [-0.3, -0.42, -0.86], [-0.85, 0.4, 0.1], [22, -34, 8]);
  const tipped = P([3, -8, 24], [-0.2, -0.1, -0.97], [-0.8, 0.56, 0.1], [22, -33, 8]);
  set(plan, s, track([[0, below(hold, 16)], [2, hold], [4, lips], [6, tipped], [9, tipped], [10, lips], [12, below(hold, 18)]], f));
  plan.prop = { side: s, kind: c.prop === 'flask' ? 'flask' : 'vial', level: f < 5 ? 1 : Math.max(0, 1 - (f - 4) / 5) };
  if (f === 7) plan.impact = true;
  if (f >= 5 && f <= 9) plan.camera = { dx: 0, dy: -1 - Math.min(2, f - 5), shake: 0 };
  return plan;
};

/** The off forearm is held across the frame; the main hand winds linen round it. */
const bandage: Clip = (c, f) => {
  const plan = base(c);
  // the wounded forearm lies level across the lower middle of the frame (mirror space: its elbow is out at the side)
  const arm = P([1, -13, 36], [-0.2, 0.8, 0.56], [-0.97, 0.05, 0.22], [31, -19, 33], blendPose(POSE.fist, POSE.open, 0.45));
  const over = P([9, -6.5, 33], [-0.75, 0.3, 0.6], [-0.4, -0.75, 0.52], [30, -34, 16], POSE.pinch);
  const under = P([11, -15.5, 31], [-0.8, 0.1, 0.6], [-0.3, -0.8, 0.52], [30, -36, 15], POSE.pinch);
  plan.off = track([[0, below(arm, 16)], [2, arm], [11, arm], [13, below(arm, 18)]], f);
  // three turns: over the arm, down behind it, back up
  const turn = (f - 2) / 3;
  const ph = turn - Math.floor(turn);
  plan.main = f < 2 ? below(over, 16 - f * 7) : f > 11 ? below(over, (f - 11) * 9) : mixPose(over, under, 0.5 - 0.5 * Math.cos(ph * Math.PI * 2));
  plan.wrap = Math.max(0, Math.min(1, (f - 2) / 9));
  plan.prop = { side: 'main', kind: 'bandage' };
  if (f === 10) plan.impact = true;
  return plan;
};

/** Palms together, a bowed head, light between the hands. */
const pray: Clip = (c, f) => {
  const plan = base(c);
  const together = P([1.6, -9.5, 32], [0.2, 0.3, -0.93], [-0.1, 0.92, 0.38], [24, -36, 14], POSE.flat);
  const bowed = nudge(together, [0, -2.5, -2], [0, -1, 0]);
  const keys: (readonly [number, ArmPose])[] = [[0, below(together, 14)], [3, together], [5, bowed], [9, bowed], [10, together], [12, below(together, 16)]];
  plan.main = track(keys, f);
  plan.off = track(keys, f);
  plan.charge = f >= 4 && f <= 10 ? Math.sin(((f - 4) / 6) * Math.PI) : 0;
  plan.element = 'holy';
  plan.chargeSide = 'main';
  if (f === 7) plan.impact = true;
  if (f >= 4 && f <= 10) plan.camera = { dx: 0, dy: Math.round(3 * Math.sin(((f - 4) / 6) * Math.PI)), shake: 0 };
  return plan;
};

/** Raise the shield (or lay the weapon across) and take the blow on frame 2. */
const block: Clip = (c, f) => {
  const plan = base(c);
  const s = c.side;
  const idle = idleOf(c, s);
  const carry = s === 'main' ? c.mainCarry : c.offCarry;
  let guard: ArmPose;
  if (carry === 'shield') guard = P([7, -5, 34], [0.25, 0.94, 0.22], [-0.3, 0.1, 0.95], [28, -30, 18]);
  else if (c.twoHanded || carry === 'pole') guard = P([9, -3, 38], [-0.94, 0.3, 0.16], [0.1, 0.6, 0.79], [30, -30, 20]);
  else guard = P([10, -2, 36], [-0.9, 0.38, 0.22], [0.15, 0.6, 0.78], [30, -30, 18]);
  const jolt = nudge(guard, [0.8, -1.8, -3]);
  set(plan, s, track([[0, mixPose(idle, guard, 0.7)], [1, guard], [2, jolt], [3, guard], [5, guard], [7, idle]], f));
  if (f === 2) {
    plan.impact = true;
    plan.spark = 1;
  } else if (f === 3) plan.spark = 0.5;
  if (f === 2 || f === 3) plan.camera = { dx: s === 'main' ? 2 : -2, dy: 2, shake: f === 2 ? 3 : 1 };
  return plan;
};

/** A beat with the blade: flick out, steel rings, back. */
const parry: Clip = (c, f) => {
  const plan = base(c);
  const s = c.side;
  const idle = idleOf(c, s);
  const cocked = P([13, -6, 38], [0.3, 0.86, 0.4], [-0.8, 0.1, 0.6], [34, -32, 22]);
  const beat = P([3, -4, 40], [-0.7, 0.66, 0.26], [-0.5, -0.6, 0.62], [28, -32, 22]);
  set(plan, s, track([[0, cocked], [1, beat], [2, nudge(beat, [0.6, -0.6, -1])], [3, beat], [5, mixPose(beat, idle, 0.6)], [6, idle]], f));
  if (f === 1) {
    plan.smear = s;
    plan.impact = true;
    plan.spark = 1;
  } else if (f === 2) plan.spark = 0.5;
  if (f === 1 || f === 2) plan.camera = { dx: 0, dy: 0, shake: f === 1 ? 2 : 1 };
  return plan;
};

/** Everything sweeps aside as the body throws itself out of the way. */
const dodge: Clip = (c, f) => {
  const plan = base(c);
  const shift = [0, 9, 17, 19, 16, 10, 4, 0][f] ?? 0;
  const drop = [0, 3, 7, 8, 6, 3, 1, 0][f] ?? 0;
  plan.main = nudge(c.main, [shift, -drop, 0]);
  plan.off = nudge(c.off, [-shift * 0.45, -drop * 1.6, 0]);
  plan.camera = { dx: Math.round(shift * 1.6), dy: Math.round(drop * 0.8), shake: 0 };
  if (f === 2) plan.impact = true;
  return plan;
};

/** A small thing is brought up, used (crushed, read, shaken out) and put away. */
const useItem: Clip = (c, f) => {
  const plan = base(c);
  const s = c.side;
  const hold = P([8, -9, 32], [-0.1, 0.9, 0.42], [-0.8, 0, 0.6], [28, -36, 16]);
  const shown = P([5.5, -6.5, 34], [-0.3, 0.86, 0.4], [-0.86, -0.1, 0.5], [26, -34, 18]);
  const used = P([5, -7.5, 36], [-0.62, 0.6, 0.5], [-0.6, -0.5, 0.62], [26, -34, 18]);
  set(plan, s, track([[0, below(hold, 15)], [2, hold], [4, shown], [5, used], [6, shown], [8, below(hold, 16)]], f));
  plan.prop = { side: s, kind: c.prop };
  if (f === 5) plan.impact = true;
  plan.charge = c.prop === 'scroll' ? Math.max(0, 1 - Math.abs(f - 5) / 3) : 0;
  plan.element = c.element;
  plan.chargeSide = s;
  return plan;
};

/** Overarm: back past the ear, whip forward, release on frame 2. */
const throwClip: Clip = (c, f) => {
  const plan = base(c);
  const s = c.side;
  const idle = idleOf(c, s);
  const back = P([19, 3, 22], [0.4, 0.5, -0.77], [-0.3, 0.86, 0.4], [34, -26, 6]);
  const out = P([4, -5, 52], [-0.1, -0.2, 0.97], [-0.4, -0.88, 0.24], [22, -30, 30], POSE.open);
  set(plan, s, track([[0, below(back, 10)], [1, back], [2, out], [3, nudge(out, [0, -1, 1])], [5, below(out, 14)], [7, c.prop === 'knife' || c.prop === 'bomb' ? idle : idle]], f));
  if (f <= 1) plan.prop = { side: s, kind: c.prop };
  if (f === 2) {
    plan.impact = true;
    plan.smear = s;
  }
  return plan;
};

/** Hit taken: both arms snatched in, the view kicked. */
const flinch: Clip = (c, f) => {
  const plan = base(c);
  const k = [1, 0.8, 0.45, 0.2, 0.06, 0][f] ?? 0;
  plan.main = nudge(c.main, [2.5 * k, -5 * k, -7 * k], [1 * k, -2 * k, -3 * k]);
  plan.off = nudge(c.off, [3.5 * k, -3.5 * k, -8 * k], [1 * k, -2 * k, -3 * k]);
  plan.camera = { dx: Math.round(-4 * k), dy: Math.round(5 * k), shake: f === 0 ? 5 : f === 1 ? 3 : f === 2 ? 1 : 0 };
  if (f === 0) plan.impact = true;
  return plan;
};

/** A straight jab with whichever fist is free. */
const punch: Clip = (c, f) => {
  const plan = base(c);
  const s = c.side;
  const idle = idleOf(c, s);
  const cocked = P([13, -11, 24], [-0.2, 0.9, 0.38], [-0.3, 0.1, 0.95], [30, -30, 6], POSE.fist);
  const out = P([2.5, -4, 62], [-0.5, 0.86, 0.1], [-0.05, 0.05, 1], [20, -28, 34], POSE.fist);
  set(plan, s, track([[0, cocked], [1, out], [2, nudge(out, [0, 0, 1.4])], [3, mixPose(out, cocked, 0.6)], [5, mixPose(cocked, idle, 0.7)], [6, idle]], f));
  if (f === 1) {
    plan.impact = true;
    plan.smear = s;
  }
  if (f === 1 || f === 2) plan.camera = { dx: s === 'main' ? -1 : 1, dy: 0, shake: f === 1 ? 2 : 1 };
  return plan;
};

/** The stump is swung like a club: a wet, backhand arc that sprays. */
const stumpBash: Clip = (c, f) => {
  const plan = base(c);
  const s = c.side;
  const idle = idleOf(c, s);
  // the stump ends at 60 % of the forearm: the elbow comes up into frame so the wet end crosses the middle
  const cocked = P([22, 4, 40], [0.2, 0.9, 0.38], [0.5, 0.2, 0.84], [32, -22, 22]);
  const hit = P([-9, 3, 60], [-0.2, 0.9, 0.38], [-0.85, 0.1, 0.5], [15, -19, 34]);
  set(plan, s, track([[0, cocked], [1, hit], [2, nudge(hit, [-0.8, -0.6, 1])], [3, hit], [5, mixPose(hit, idle, 0.6)], [7, idle]], f));
  if (f === 1) {
    plan.impact = true;
    plan.smear = s;
  }
  if (f >= 1 && f <= 3) plan.spray = s;
  if (f === 1 || f === 2) plan.camera = { dx: s === 'main' ? -2 : 2, dy: 1, shake: f === 1 ? 3 : 1 };
  return plan;
};

/** A boot comes up from under the frame and drives forward. */
const kick: Clip = (c, f) => {
  const plan = base(c);
  const k = [0.25, 0.7, 1, 1, 0.7, 0.4, 0.15, 0][f] ?? 0;
  plan.boot = { k, side: 1 };
  // the arms fly out for balance
  const spread = [0.3, 0.7, 1, 0.9, 0.6, 0.3, 0.1, 0][f] ?? 0;
  plan.main = nudge(c.main, [5 * spread, -3 * spread, -3 * spread]);
  plan.off = nudge(c.off, [6 * spread, -4 * spread, -3 * spread]);
  if (f === 2) plan.impact = true;
  plan.camera = { dx: 0, dy: Math.round(-3 * k + (f === 2 ? 2 : 0)), shake: f === 2 ? 3 : f === 3 ? 1 : 0 };
  return plan;
};

/** The whole view lunges: the brow comes down into frame and cracks into the target. */
const headbutt: Clip = (c, f) => {
  const plan = base(c);
  const k = [0.2, 0.65, 1, 0.9, 0.55, 0.3, 0.1, 0][f] ?? 0;
  plan.brow = k;
  plan.main = nudge(c.main, [6 * k, -6 * k, -4 * k]);
  plan.off = nudge(c.off, [6 * k, -6 * k, -4 * k]);
  if (f === 2) plan.impact = true;
  plan.camera = { dx: 0, dy: Math.round(9 * k), shake: f === 2 ? 5 : f === 3 ? 2 : 0 };
  return plan;
};

/** Jaws: teeth close from the top and bottom of the frame, hold, tear away. */
const bite: Clip = (c, f) => {
  const plan = base(c);
  const k = [0.15, 0.4, 0.75, 1, 1, 0.9, 0.5, 0.2, 0][f] ?? 0;
  plan.teeth = k;
  plan.main = nudge(c.main, [8 * k, -5 * k, -3 * k]);
  plan.off = nudge(c.off, [8 * k, -5 * k, -3 * k]);
  if (f === 3) plan.impact = true;
  plan.camera = { dx: f === 5 ? 3 : f === 6 ? -2 : 0, dy: Math.round(4 * k), shake: f === 3 ? 3 : f === 5 ? 3 : 0 };
  return plan;
};

/** Head down, shoulder first: the whole view drives forward and the shoulder fills the corner. */
const shoulderCharge: Clip = (c, f) => {
  const plan = base(c);
  const k = [0.3, 0.75, 1, 0.95, 0.6, 0.3, 0.1, 0][f] ?? 0;
  plan.shoulder = k;
  plan.main = nudge(c.main, [10 * k, -14 * k, -6 * k]);
  plan.off = nudge(c.off, [4 * k, -5 * k, -5 * k]);
  if (f === 2) plan.impact = true;
  plan.camera = { dx: Math.round(-7 * k), dy: Math.round(6 * k), shake: f === 2 ? 5 : f === 3 ? 2 : 0 };
  return plan;
};

const raiseLight: Clip = (c, f) => {
  const plan = base(c);
  const s = c.side;
  const idle = idleOf(c, s);
  const raised = nudge(idle, [-5, 7, 3], [-2, 3, 1]);
  set(plan, s, mixPose(idle, raised, Math.min(1, (f + 1) / 3)));
  return plan;
};

const death: Clip = (c, f) => {
  const plan = base(c);
  const k = Math.min(1, f / 9);
  const sag = k * k;
  plan.main = { ...nudge(c.main, [4 * sag, -30 * sag, -4 * sag], [2 * sag, -22 * sag, 0]), hand: POSE.open, thing: norm(lerp3(c.main.thing, [0.6, -0.2, 0.77], sag)) };
  plan.off = { ...nudge(c.off, [6 * sag, -34 * sag, -4 * sag], [2 * sag, -24 * sag, 0]), hand: POSE.limp, thing: norm(lerp3(c.off.thing, [0.7, -0.3, 0.64], sag)) };
  plan.camera = { dx: Math.round(-6 * sag), dy: Math.round(26 * sag), shake: f === 5 ? 3 : 0 };
  return plan;
};

const walk: Clip = (c, f) => {
  const plan = base(c);
  const a = (f / 8) * Math.PI * 2;
  const bob = Math.abs(Math.sin(a)) * 0.9;
  plan.main = nudge(c.main, [Math.sin(a) * 0.5, -bob, 0], [Math.sin(a) * 0.3, -bob * 0.6, 0]);
  plan.off = nudge(c.off, [-Math.sin(a) * 0.5, -0.9 + bob, 0], [-Math.sin(a) * 0.3, (-0.9 + bob) * 0.6, 0]);
  plan.camera = { dx: 0, dy: Math.round(bob * 2), shake: 0 };
  return plan;
};

const idle: Clip = (c) => base(c);

export const CLIPS: Record<ViewAnimId, Clip> = {
  idle,
  walk,
  slash,
  thrust,
  smash,
  shoot,
  reload,
  cast,
  drink,
  bandage,
  pray,
  block,
  parry,
  dodge,
  use_item: useItem,
  throw: throwClip,
  flinch,
  punch,
  stump_bash: stumpBash,
  kick,
  headbutt,
  bite,
  shoulder_charge: shoulderCharge,
  raise_light: raiseLight,
  death,
};

// ---- which clip for which action ------------------------------------------------------------------------------------

const SWING_BY_CARRY: Partial<Record<Carry, ViewAnimId>> = { pole: 'thrust', dagger: 'thrust', haft: 'slash', blade: 'slash', two_hand: 'slash' };

/**
 * The view clip for a sim skill animation with what the hero holds: a `swing_heavy` with a mace is an overhead
 * smash, a `thrust` with nothing in the hand is a punch, an attack by a hero who can hold nothing is one of the
 * improvised blows.
 */
export function attackAnimFor(ap: HeroAppearance, anim: SkillAnim, carry: Carry | 'empty' | 'stump'): ViewAnimId {
  switch (anim) {
    case 'shoot':
      return 'shoot';
    case 'cast':
    case 'breath':
    case 'shriek':
      return 'cast';
    case 'buff':
      return 'pray';
    case 'guard':
      return 'block';
    case 'use_item':
      return 'use_item';
    case 'throw':
      return 'throw';
    case 'flee':
      return 'dodge';
    case 'bite':
      return 'bite';
    default:
      break;
  }
  if (carry === 'empty' || carry === 'stump') return improvisedAnim(ap.improvised[0] ?? 'headbutt');
  if (anim === 'swing_heavy' || anim === 'slam') return carry === 'pole' && ap.main?.weaponType === 'spear' ? 'thrust' : 'smash';
  if (anim === 'thrust' || anim === 'stab') return 'thrust';
  if (anim === 'claw') return 'slash';
  return SWING_BY_CARRY[carry as Carry] ?? 'slash';
}

export const improvisedAnim = (a: ImprovisedAttack): ViewAnimId => a;

// ---- integration seam: an action of the hero → the clip to play -------------------------------------------------------

/** What the hero does, as the game scenes know it (combat events, item use). */
export type HeroAction =
  | { kind: 'attack'; skillId?: string; /** sim SkillAnim, or a body anim: punch | kick | headbutt | bite | stump_bash | shoulder_charge | off_hand */ anim?: string; limb?: string }
  | { kind: 'cast'; spellId?: string }
  | { kind: 'use_item'; itemBase?: string }
  | { kind: 'heal' | 'defend' | 'dodge' | 'hit' | 'death' | 'reload' | 'idle' | 'walk' };

export interface HeroClip {
  anim: ViewAnimId;
  /** which arm acts ('body' = boot / brow / jaws / shoulder; 'both' = both arms move) */
  hand: 'main' | 'off' | 'body' | 'both';
  ms: number;
  /** when the blow lands / the projectile leaves, ms from the start (0 when the clip has no such moment) */
  impactMs: number;
  loop: boolean;
  /** the thing held for the clip, if any (pass it on as `prop`) */
  prop?: PropKind;
}

const BODY_ANIMS: readonly string[] = ['punch', 'kick', 'headbutt', 'bite', 'stump_bash', 'shoulder_charge'];
const SKILL_ANIMS: readonly string[] = ['swing_light', 'swing_heavy', 'thrust', 'stab', 'shoot', 'throw', 'cast', 'guard', 'bite', 'claw', 'slam', 'breath', 'shriek', 'buff', 'use_item', 'flee'];
/** weapon skills whose motion is not what their SkillAnim family says */
const SKILL_CLIP: Record<string, ViewAnimId> = {
  overhead_smash: 'smash',
  skull_bash: 'smash',
  crush: 'smash',
  bury: 'smash',
  dig_in: 'smash',
  lunge: 'thrust',
  thrust: 'thrust',
  impale: 'thrust',
  stab: 'thrust',
  gouge_eye: 'thrust',
  burn: 'thrust',
  shield_bash: 'punch',
  riposte_stance: 'parry',
  brace: 'block',
  point_blank: 'shoot',
  shoot: 'shoot',
};
const PROP_OF_ITEM: Record<string, PropKind> = {
  bandage: 'bandage',
  tourniquet: 'bandage',
  splint: 'bandage',
  field_surgery_kit: 'bandage',
  fire_bomb: 'bomb',
  throwing_knives: 'knife',
  antiseptic: 'flask',
  holy_water: 'flask',
  fire_oil: 'flask',
  frost_resin: 'flask',
};

/**
 * The clip for an action with what this hero holds and has left of their body.
 * `carry` = how the acting arm's thing is carried (from `idlePoses`); pass the main-hand carry for attacks.
 */
export function heroClip(ap: HeroAppearance, action: HeroAction, carry?: Carry | 'empty' | 'stump'): HeroClip {
  let anim: ViewAnimId = 'idle';
  let hand: HeroClip['hand'] | undefined;
  let prop: PropKind | undefined;
  const c = carry ?? (ap.main ? 'blade' : ap.arms.main.state === 'stump' || ap.arms.main.state === 'stump_bandaged' ? 'stump' : 'empty');
  switch (action.kind) {
    case 'attack': {
      const a = action.anim;
      if (a && BODY_ANIMS.includes(a)) anim = a as ViewAnimId;
      else if (action.skillId && BODY_ANIMS.includes(action.skillId)) anim = action.skillId as ViewAnimId;
      else if (action.skillId && SKILL_CLIP[action.skillId]) anim = SKILL_CLIP[action.skillId]!;
      else if (a && SKILL_ANIMS.includes(a)) anim = attackAnimFor(ap, a as SkillAnim, a === 'shoot' ? 'pistol' : c);
      else anim = attackAnimFor(ap, 'swing_light', c);
      if (a === 'off_hand' || ap.offHandWield) hand = 'off';
      if (action.limb === 'armL' && VIEW_ANIMS[anim].hand !== 'body') hand = 'off';
      if (action.limb === 'armR' && VIEW_ANIMS[anim].hand !== 'body') hand = 'main';
      break;
    }
    case 'cast':
      anim = 'cast';
      break;
    case 'use_item': {
      const b = action.itemBase ?? '';
      prop = PROP_OF_ITEM[b] ?? (b.startsWith('scroll_') || b.startsWith('tome_') || b === 'madmans_notes' ? 'scroll' : 'vial');
      anim = prop === 'bandage' ? 'bandage' : prop === 'bomb' || prop === 'knife' ? 'throw' : prop === 'scroll' ? 'use_item' : 'drink';
      break;
    }
    case 'heal':
      anim = 'pray';
      break;
    case 'defend':
      anim = 'block';
      break;
    case 'dodge':
      anim = 'dodge';
      break;
    case 'hit':
      anim = 'flinch';
      break;
    case 'death':
      anim = 'death';
      break;
    case 'reload':
      anim = 'reload';
      break;
    case 'walk':
      anim = 'walk';
      break;
    default:
      anim = 'idle';
  }
  const info = VIEW_ANIMS[anim];
  return { anim, hand: hand ?? info.hand, ms: info.durationMs, impactMs: info.impactMs ?? 0, loop: info.loop, prop };
}
