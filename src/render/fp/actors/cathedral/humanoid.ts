// Builds a CreatureDef for a humanoid of the cathedral cast from its proportions, clip style and look.

import type { CreatureDef, Frame, GibPart } from './def';
import * as gore from './gore';
import { goreAdjust, overHumanoid, paintHumanoid, underHumanoid, type Look } from './human';
import { humanClips, type ClipStyle } from './clips';
import { K, M } from './mats';
import { add, along, type Painter, type Pt } from './paint';
import { sample, solve, type Build, type Clip, type Pose, type Skel } from './rig';
export type { Build };
import type { ActorPose } from './state';

export interface HumanoidSpec {
  id: string;
  height: number;
  build: Build;
  style: ClipStyle;
  caster: boolean;
  forms?: readonly string[];
  blood?: 'fresh' | 'undead';
  /** extra design-space margin (big weapons, trains, wings) */
  box?: readonly [number, number, number, number];
  look(f: Frame): Look;
  /** a different style per form (the Bride's feast) */
  styleFor?(form: string): ClipStyle;
  /** per-creature pose tweaks after sampling a clip (weapon angles, a limp…) */
  adjust?(pose: ActorPose, frame: number, p: Pose, form: string): Pose;
  /** unlit layer of the creature (glows, smears, censer smoke) drawn in the figure's transform; `at(frame)` is
   * the skeleton at a fractional frame of the current clip (for smears) */
  over?(p: Painter, sk: Skel, f: Frame, clip: Clip, at: (frame: number) => Skel): void;
  /** scenery that belongs to the creature, drawn before the figure and outside its fall (a reliquary) */
  stage?(p: Painter, f: Frame, sk: Skel): void;
  upright?: boolean;
  /** dark-furred / dark-clad: the cold rim also runs along the top edges */
  moonRim?: boolean;
  /** gib extras (a mitre on the head…) */
  gib?(p: Painter, part: GibPart, sk: Skel, f: Frame, look: Look): boolean;
}

/** The figure's transform for falls: rotate about the ground point and lie down centred on the origin. */
export function fallXf(sk: Skel): { pivot: Pt; angle: number; dx: number; dy: number } {
  const s = Math.sin(sk.fall);
  return { pivot: sk.ground, angle: sk.fall, dx: -s * sk.b.H * 0.48, dy: -s * sk.b.chest * 0.95 };
}

export function humanoid(spec: HumanoidSpec): CreatureDef {
  const sets = new Map<string, Record<ActorPose, Clip>>();
  const clipsFor = (form: string) => {
    let s = sets.get(form);
    if (!s) {
      s = humanClips(spec.styleFor ? spec.styleFor(form) : spec.style);
      sets.set(form, s);
    }
    return s;
  };
  const poseAt = (f: Frame, clip: Clip, frame: number): Pose => {
    let pose: Pose = sample(clip, frame);
    if (spec.adjust) pose = spec.adjust(f.pose, Math.round(frame), pose, f.form);
    return goreAdjust(pose, f.gore, f.n > 1 ? frame / f.n : 0);
  };
  const skelOf = (f: Frame): { sk: Skel; clip: Clip } => {
    const clip = clipsFor(f.form)[f.pose];
    return { sk: solve(spec.build, poseAt(f, clip, f.frame)), clip };
  };
  const H = spec.build.H;
  const box = spec.box ?? [-H * 0.6, -spec.height * 100 - 6, H * 0.6, 8];
  const def: CreatureDef = {
    id: spec.id,
    height: spec.height,
    box,
    caster: spec.caster,
    plan: 'humanoid',
    blood: spec.blood ?? 'fresh',
    ...(spec.upright ? { upright: true } : {}),
    ...(spec.moonRim ? { moonRim: true } : {}),
    forms: spec.forms ?? [''],
    clip: (pose, f) => clipsFor(f.form)[pose],
    paint(p, f) {
      const { sk } = skelOf(f);
      const look = spec.look(f);
      spec.stage?.(p, f, sk);
      p.with(fallXf(sk), () => paintHumanoid(p, sk, f, look));
    },
    over(p, f) {
      const { sk, clip } = skelOf(f);
      const look = spec.look(f);
      p.with(fallXf(sk), () => {
        overHumanoid(p, sk, f, look);
        spec.over?.(p, sk, f, clip, (fr) => solve(spec.build, poseAt(f, clip, fr)));
      });
    },
    under(p, f) {
      const { sk } = skelOf(f);
      underHumanoid(p, sk, f, spec.look(f));
    },
    gibBox: H * 0.42,
    gib(p, part, f) {
      const { sk } = skelOf({ ...f, pose: 'idle', frame: 0, gore: { ...f.gore } });
      const look = spec.look(f);
      if (spec.gib?.(p, part, sk, f, look)) return;
      if (part === 'head') {
        p.with({ dx: -sk.head[0], dy: -sk.head[1] }, () => {
          const top = add(sk.chin, 0, sk.b.neck * 0.3);
          gore.stump(p, add(sk.chin, 0, -sk.b.head * 0.1), top, sk.b.headW * 0.42, { skin: look.skin, seed: 3 });
          const m = look.head(p, sk, f);
          look.crown?.(p, sk, f, m);
        });
      } else if (part === 'arm') {
        const mid = along(sk.sh[1], sk.wr[1], 0.5);
        p.with({ dx: -mid[0], dy: -mid[1] }, () => {
          look.arm(p, sk, f, 1);
          const cut = along(sk.sh[1], sk.el[1], 0.15);
          gore.stump(p, along(sk.sh[1], sk.el[1], 0.4), cut, sk.b.rArm[0] * 1.05, { skin: look.skin, seed: 5 });
        });
      } else {
        const mid = along(sk.hip[1], sk.an[1], 0.5);
        p.with({ dx: -mid[0], dy: -mid[1] }, () => {
          look.leg(p, sk, f, 1);
          gore.stump(p, along(sk.hip[1], sk.kn[1], 0.5), along(sk.hip[1], sk.kn[1], 0.12), sk.b.rLeg[0], { skin: look.skin, ...(look.trouser ? { sleeve: look.trouser } : {}), seed: 6 });
        });
      }
    },
  };
  return def;
}

/** Point where a held weapon sits: the fist, a little along the hand. */
export function grip(sk: Skel, i: 0 | 1): Pt {
  return along(sk.wr[i], sk.hand[i], 0.4);
}

/** Weapon angle along the hand (radians, screen; 0 = pointing right, π/2 = down). */
export function handAngle(sk: Skel, i: 0 | 1): number {
  const w = sk.wr[i];
  const h = sk.hand[i];
  return Math.atan2(h[1] - w[1], h[0] - w[0]);
}

/**
 * Smear crescent of a strike (STYLE RULES v2 §16): an opaque crescent along the tip's path in the two brightest
 * steps with a bone-white leading edge. `tip(t)` gives the weapon tip at a fractional frame.
 */
export function smear(p: Painter, tip: (frame: number) => Pt, from: number, to: number, width: number, o: { hot?: number; body?: number } = {}): void {
  const n = 8;
  const pts: Pt[] = [];
  from = from + (to - from) * 0.35;
  for (let i = 0; i <= n; i++) {
    const q = tip(from + ((to - from) * i) / n);
    pts.push([q[0], Math.min(-1, q[1])]);
  }
  const body = o.body ?? M.steel[6]!;
  const hot = o.hot ?? M.bone[7]!;
  for (let i = 0; i < n; i++) {
    const t = (i + 1) / n;
    const r = width * Math.sin(t * Math.PI * 0.9 + 0.15) * 0.5;
    p.stroke(body, Math.max(p.px * 0.5, r), pts[i]!, pts[i + 1]!);
  }
  for (let i = Math.floor(n * 0.4); i < n; i++) p.stroke(hot, p.px * 0.5, pts[i]!, pts[i + 1]!);
  p.dot(K.boneTip, pts[n]![0], pts[n]![1]);
}

