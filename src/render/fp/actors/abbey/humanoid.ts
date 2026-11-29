// Composes a front-view humanoid billboard from a creature's part painters, the 3-D rig and the body state:
// depth-sorted parts (far arm behind the torso, a thrust weapon in front), perspective per rank distance, gore
// overlays for every part the sim can destroy (stumps, neck, sockets, jaw, belly, slashes, burns, bleeding), the
// fall of dying / dead about a floor pivot, the pool, and the smear crescent of a strike.

import { partOf, type FpActorPose, type FpBodyState } from '../look';
import { add3, B, clamp, lerp3, norm3, Proj, scl3, ST, type Painter, type Pt, type V3 } from './kit';
import { solveRig, SX, type AttackStyle, type Build, type Joints, type Side } from './rig';
import { char, cuts, gut, neckStump, pool, socket, stump, tornJaw, type BloodKind } from './gore';

export interface Ctx {
  pose: FpActorPose;
  frame: number;
  /** idle loop phase 0..1 */
  phase: number;
  body: FpBodyState | undefined;
  rank: number;
  seed: number;
  detail: number;
  proj: Proj;
  /** project a figure-space point to design 2-D */
  P: (v: V3) => [number, number];
  /** projected radius at a point */
  R: (r: number, v: V3) => number;
  /** is the arm on this side present (not severed)? */
  hasArm: (s: Side) => boolean;
  /** can it grip (not mangled / severed)? */
  armOk: (s: Side) => boolean;
  armMangled: (s: Side) => boolean;
  hasLeg: (s: Side) => boolean;
  legMangled: (s: Side) => boolean;
  headGone: boolean;
  /** eye states on screen sides [screen-left eye = creature's right, screen-right eye = creature's left] */
  eye: ['ok' | 'injured' | 'lost', 'ok' | 'injured' | 'lost'];
  jaw: boolean;
  gutted: boolean;
  bleeding: boolean;
  /** seen from behind (a summon standing between the hero and the enemies): x and z are mirrored */
  rear: boolean;
}

export interface HumanoidDef {
  id: string;
  build: Build;
  blood: BloodKind;
  style: AttackStyle;
  weaponSide: Side;
  twoHanded?: boolean;
  caster?: boolean;
  flail?: boolean;
  idleOut?: boolean;
  /** dying sinks down into itself (tentacle mass) instead of toppling over */
  sink?: boolean;
  /** drawn from behind (summons on the hero's side) */
  rear?: boolean;
  weaponLen: number;
  /** behind everything (hood back, cape, tail) */
  back?(p: Painter, J: Joints, c: Ctx): void;
  /** a leg; `cut` = the thigh ends there (severed: paint only hip → cut) */
  leg(p: Painter, J: Joints, s: Side, c: Ctx, cut?: V3): void;
  /** robe / skirt over the legs */
  skirt?(p: Painter, J: Joints, c: Ctx): void;
  torso(p: Painter, J: Joints, c: Ctx): void;
  /** an arm; `cut` = it ends there (severed: paint only the shoulder → cut, sleeve included) */
  arm(p: Painter, J: Joints, s: Side, c: Ctx, cut?: V3): void;
  head(p: Painter, J: Joints, c: Ctx): void;
  weapon?(p: Painter, J: Joints, c: Ctx): void;
  /** the weapon lying on the floor (dead / fallen), in unrotated floor space */
  dropped?(p: Painter, J: Joints, c: Ctx): void;
  /** over everything (beads, drips, glow) */
  front?(p: Painter, J: Joints, c: Ctx): void;
  /** where the gore goes (design 2-D, already projected) */
  anchors(J: Joints, c: Ctx): {
    /** eye centres [screen left, screen right] and radius */
    eyes: [Pt, Pt];
    eyeR: number;
    /** jaw: centre of the lower face and half width */
    jaw: Pt;
    jawW: number;
    /** neck stump centre and radius */
    neck: Pt;
    neckR: number;
    /** belly centre and half width */
    belly: Pt;
    bellyW: number;
    /** slash spots x, y, length */
    cuts: readonly (readonly [number, number, number])[];
    /** box that burns can scorch */
    box: readonly [number, number, number, number];
  };
  /** radius of the upper arm / thigh at the cut (design units) */
  armR: number;
  legR: number;
}

/** Build the context for a frame. */
export function makeCtx(pose: FpActorPose, frame: number, phase: number, body: FpBodyState | undefined, rank: number, seed: number, detail: number, D: number, rear = false): Ctx {
  const proj = new Proj(D);
  const eyeOf = (e: string | undefined): 'ok' | 'injured' | 'lost' => (e === 'lost' ? 'lost' : e === 'injured' ? 'injured' : 'ok');
  const arm = (s: Side) => partOf(body, s === 0 ? 'armR' : 'armL');
  const leg = (s: Side) => partOf(body, s === 0 ? 'legR' : 'legL');
  return {
    pose,
    frame,
    phase,
    body,
    rank,
    seed,
    detail,
    proj,
    P: (v) => proj.p(rear ? [-v[0], v[1], -v[2]] : v),
    R: (r, v) => proj.r(r, rear ? -v[2] : v[2]),
    hasArm: (s) => arm(s) !== 'severed',
    armOk: (s) => arm(s) === 'ok',
    armMangled: (s) => arm(s) === 'mangled',
    hasLeg: (s) => leg(s) !== 'severed',
    legMangled: (s) => leg(s) === 'mangled',
    headGone: partOf(body, 'head') === 'severed',
    // screen-left is the creature's right eye
    eye: [eyeOf(body?.eyes?.eyeR), eyeOf(body?.eyes?.eyeL)],
    jaw: !!body?.jaw,
    gutted: partOf(body, 'torso') === 'mangled',
    bleeding: !!body?.bleed,
    rear,
  };
}

/** Paint a humanoid creature for a context. */
export function paintHumanoid(p: Painter, def: HumanoidDef, c: Ctx): Joints {
  const J = solveRig(def.build, { pose: c.pose, frame: c.frame, phase: c.phase, body: c.body, style: def.style, weaponSide: def.weaponSide, twoHanded: def.twoHanded, caster: def.caster, flail: def.flail, idleOut: def.idleOut }, def.weaponLen);
  const H = def.build.H;
  const falling = c.pose === 'dying' || c.pose === 'dead';
  const lying = J.fall > 1.2 && !def.sink;

  // pool under the dead / dying, and under a bleeding stump
  if (lying) {
    const grow = c.pose === 'dead' ? 1 : clamp((c.frame - 6) / 3, 0.2, 1);
    pool(p, H * 0.05, -1.5, H * 0.42 * grow, 5.5 * grow, def.blood, 3 + c.seed);
  } else if (c.bleeding && (!c.hasArm(0) || !c.hasArm(1) || !c.hasLeg(0) || !c.hasLeg(1) || c.headGone || c.gutted)) {
    pool(p, (!c.hasArm(0) ? -8 : !c.hasArm(1) ? 8 : 0), -1, 12, 2.6, def.blood, 9 + c.seed);
  }

  const draw = () => {
    type Op = { z: number; fn: () => void };
    const ops: Op[] = [];
    const zMean = (...v: V3[]) => (c.rear ? -1 : 1) * (v.reduce((a, b) => a + b[2], 0) / v.length);
    const zOf = (v: V3) => (c.rear ? -v[2] : v[2]);
    if (def.back) ops.push({ z: -40, fn: () => def.back!(p, J, c) });
    for (const s of [0, 1] as const) {
      if (c.hasLeg(s)) ops.push({ z: zMean(J.hip[s], J.knee[s], J.ankle[s]) - 6, fn: () => def.leg(p, J, s, c) });
      else ops.push({ z: zOf(J.hip[s]) - 6, fn: () => legStump(p, def, J, s, c) });
    }
    if (def.skirt) ops.push({ z: zMean(J.hip[0], J.hip[1]) - 1, fn: () => def.skirt!(p, J, c) });
    ops.push({ z: zMean(J.pelvis, J.neck), fn: () => def.torso(p, J, c) });
    for (const s of [0, 1] as const) {
      const z = c.hasArm(s) ? zMean(J.shoulder[s], J.elbow[s], J.wrist[s]) : zOf(J.shoulder[s]);
      ops.push({ z: z + 0.5, fn: () => (c.hasArm(s) ? def.arm(p, J, s, c) : armStump(p, def, J, s, c)) });
    }
    if (def.weapon && c.armOk(def.weaponSide) && !lying) {
      const ws = def.weaponSide;
      ops.push({ z: Math.max(zOf(J.wrist[ws]), zOf(J.weaponTip)) + 1, fn: () => def.weapon!(p, J, c) });
    }
    if (!c.headGone) ops.push({ z: zOf(J.head) + (c.rear ? -2 : 2), fn: () => head(p, def, J, c) });
    else ops.push({ z: zOf(J.neck) + 2, fn: () => {
      const a = def.anchors(J, c);
      neckStump(p, a.neck[0], a.neck[1], a.neckR, c.frame, def.blood, c.bleeding || c.pose !== 'dead', !!c.body?.pulped);
    } });
    ops.sort((a, b) => a.z - b.z);
    for (const o of ops) o.fn();

    // belly, slashes, burns
    const a = def.anchors(J, c);
    if (c.gutted && !c.rear) gut(p, a.belly[0], a.belly[1], a.bellyW, lying ? 6 : H * 0.2, c.frame, def.blood, c.seed);
    cuts(p, a.cuts, c.body?.hpFrac, def.blood, 13 + c.seed);
    if (def.front) def.front(p, J, c);
    if (c.body?.burn) char(p, a.box[0], a.box[1], a.box[2], a.box[3], c.body.burn, c.seed);
    if (J.smear > 0 && def.weapon && c.armOk(def.weaponSide) && def.style !== 'thrust') smearArc(p, J, c, def.weaponSide);
  };

  if (falling && J.fall > 0 && def.sink) {
    const t = Math.min(1, J.fall / (Math.PI / 2));
    p.clipTo((_u, v) => v <= 0.5, () => p.with({ dy: t * H * 0.42 }, draw));
  } else if (falling && J.fall > 0) {
    const t = J.fall / (Math.PI / 2);
    p.with({ pivot: J.fallPivot, angle: J.fall, dx: -t * H * 0.45 }, draw);
    // the weapon slips from the hand and lies on the floor beside the body
    if (lying && def.dropped) def.dropped(p, J, c);
  } else {
    const knock = J.knock * 2.5;
    p.with({ dx: knock }, draw);
  }
  return J;
}

/** The head plus its eye / jaw gore. */
function head(p: Painter, def: HumanoidDef, J: Joints, c: Ctx): void {
  def.head(p, J, c);
  const a = def.anchors(J, c);
  for (const s of [0, 1] as const) {
    if (c.eye[s] !== 'ok' && !c.rear) socket(p, a.eyes[s][0], a.eyes[s][1], a.eyeR, def.blood, c.eye[s] === 'lost', c.frame, a.eyeR * 6, 21 + s);
  }
  if (c.jaw && !c.rear) tornJaw(p, a.jaw[0], a.jaw[1], a.jawW, c.frame, def.blood, B[5]!, 4);
}

/** A severed arm: the sleeve / upper arm cut short below the shoulder, the stump bleeding. */
function armStump(p: Painter, def: HumanoidDef, J: Joints, s: Side, c: Ctx): void {
  const sh = J.shoulder[s];
  const end = add3(sh, scl3(norm3([SX[s] * 0.3, 1, 0.15]), def.build.upper * 0.4));
  def.arm(p, J, s, c, end);
  const e = c.P(end);
  const s2 = c.P(sh);
  stump(p, e, [e[0] - s2[0], e[1] - s2[1]], c.R(def.armR, end), def.blood, c.frame, c.bleeding || c.pose !== 'dead', 5 + s);
}

/** A severed leg: a thigh stump; robed figures show it below a torn hem. */
function legStump(p: Painter, def: HumanoidDef, J: Joints, s: Side, c: Ctx): void {
  const end = lerp3(J.hip[s], J.knee[s], 0.42);
  def.leg(p, J, s, c, end);
  const e = c.P(end);
  const h = c.P(J.hip[s]);
  stump(p, e, [e[0] - h[0], e[1] - h[1]], c.R(def.legR, end), def.blood, c.frame, c.bleeding, 17 + s);
}

/**
 * Smear crescent of a strike (v2 #16): the weapon head's arc about the shoulder from the last frame to this one,
 * an opaque band in the two brightest steel / bone steps, a bone-white leading edge, thinning to a dithered tail.
 */
function smearArc(p: Painter, J: Joints, c: Ctx, ws: Side): void {
  const piv = c.P(J.shoulder[ws]);
  const a = c.P(J.weaponPrev);
  const b = c.P(J.weaponTip);
  const ra = Math.hypot(a[0] - piv[0], a[1] - piv[1]);
  const rb = Math.hypot(b[0] - piv[0], b[1] - piv[1]);
  const aa = Math.atan2(a[1] - piv[1], a[0] - piv[0]);
  let ab = Math.atan2(b[1] - piv[1], b[0] - piv[0]);
  // sweep the short way round
  while (ab - aa > Math.PI) ab -= Math.PI * 2;
  while (aa - ab > Math.PI) ab += Math.PI * 2;
  const n = 18;
  const thick = Math.max(2.2, Math.min(ra, rb) * 0.18);
  const outer: Pt[] = [];
  const inner: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const ang = aa + (ab - aa) * t;
    const r = ra + (rb - ra) * t;
    const w = thick * (0.15 + 0.85 * t);
    outer.push([piv[0] + Math.cos(ang) * (r + w * 0.35), piv[1] + Math.sin(ang) * (r + w * 0.35)]);
    inner.push([piv[0] + Math.cos(ang) * (r - w), piv[1] + Math.sin(ang) * (r - w)]);
  }
  const span = Math.abs(ab - aa);
  if (span < 0.15) return;
  p.polyU([...outer, ...inner.reverse()], (x, y, u, v) => {
    const ang = Math.atan2(v - piv[1], u - piv[0]);
    let t = (ang - aa) / (ab - aa);
    t = Math.max(0, Math.min(1, t));
    const r = Math.hypot(u - piv[0], v - piv[1]);
    const rr = ra + (rb - ra) * t;
    if (t < 0.35 && bayer4x(x, y) > t / 0.35) return 0;
    if (r > rr - thick * 0.1) return B[7]!;
    return t > 0.6 ? ST[8]! : ST[7]!;
  });
}

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const bayer4x = (x: number, y: number): number => (BAYER[(y & 3) * 4 + (x & 3)]! + 0.5) / 16;

/**
 * A gib of a humanoid (head, arm, leg; anything else throws the arm), painted by the creature's own part
 * painters from the rest pose, centred on the part and rotated natively by `angle`, with the torn end.
 */
export function paintHumanoidGib(p: Painter, def: HumanoidDef, part: string, angle: number, D: number): void {
  const c = makeCtx('idle', 0, 0, undefined, 0, 0, p.detail, D);
  const J = solveRig(def.build, { pose: 'idle', frame: 0, phase: 0, body: undefined, style: def.style, weaponSide: def.weaponSide, twoHanded: def.twoHanded, caster: def.caster }, def.weaponLen);
  const s: Side = 0;
  if (part === 'head' || part === 'extraHead' || part === 'maw') {
    const hc = c.P(J.head);
    p.with({ angle }, () => p.with({ dx: -hc[0], dy: -hc[1] }, () => {
      def.head(p, J, c);
      const a = def.anchors(J, c);
      stump(p, [a.neck[0], a.neck[1] + 1.5], [0, 1], a.neckR * 0.9, def.blood, 0, false, 3);
    }));
    return;
  }
  if (part === 'legL' || part === 'legR' || part === 'hindL' || part === 'hindR') {
    const mid = c.P(lerp3(J.hip[s], J.ankle[s], 0.5));
    p.with({ angle }, () => p.with({ dx: -mid[0], dy: -mid[1] }, () => {
      def.leg(p, J, s, c);
      const h = c.P(J.hip[s]);
      const k = c.P(J.knee[s]);
      stump(p, h, [h[0] - k[0], h[1] - k[1]], c.R(def.legR, J.hip[s]), def.blood, 0, false, 9);
    }));
    return;
  }
  const mid = c.P(lerp3(J.shoulder[s], J.wrist[s], 0.5));
  p.with({ angle }, () => p.with({ dx: -mid[0], dy: -mid[1] }, () => {
    def.arm(p, J, s, { ...c, armOk: () => false });
    const sh = c.P(J.shoulder[s]);
    const el = c.P(J.elbow[s]);
    stump(p, sh, [sh[0] - el[0], sh[1] - el[1]], c.R(def.armR, J.shoulder[s]), def.blood, 0, false, 7);
  }));
}
