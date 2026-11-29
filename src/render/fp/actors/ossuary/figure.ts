// Humanoid figure kit on top of the rig: clip timing, the generic clips every humanoid shares (hit recoil, dodge,
// dying fall), the body-state overrides (a lost leg kneels, two lost legs crawl, a mangled arm hangs, a mangled leg
// limps), and a painter's-order display list with cast shadows. The creature modules (skeleton, ghoul, acolyte,
// knight, warden) supply the part painters and their own attack / cast / block clips.

import type { Painter } from './paint';
import { burnOver } from './gore';
import {
  add,
  clipPose,
  restPose,
  rot,
  rotInv,
  solveRig,
  sub,
  type Clip,
  type HPose,
  type HumanDims,
  type Rig,
  type V3,
} from './rig';
import { isMangled, isSevered, stanceOf, type FpActorPose, type FpBodyState } from './state';
import type { FrameCtx } from './types';

/** Frames of the generic clips (10 fps). */
export const CLIP_FRAMES: Record<FpActorPose, number> = {
  idle: 16,
  attack: 14,
  cast: 14,
  hit: 8,
  block: 12,
  dodge: 8,
  dying: 14,
  dead: 1,
};

/** First frame of `dying` drawn as the dead heap (landing), then a bounce. */
export const DYING_LAND = 8;

/** Hit recoil (generic): knocked back and to the side, head snapped, jaw thrown open, then recovering. */
export function hitClip(d: HumanDims): Clip {
  const H = d.head;
  return {
    frames: 8,
    loop: false,
    impact: 0,
    keys: [
      [0, { pelvis: [-H * 0.22, H * 0.1, -H * 0.25], lean: -0.13, pitch: -0.12, head: [-0.14, -0.22, -0.1], jaw: 1 }],
      [1, { pelvis: [-H * 0.26, H * 0.12, -H * 0.3], lean: -0.15, pitch: -0.14, head: [-0.16, -0.26, -0.12], jaw: 1 }, 'out'],
      [3, { pelvis: [-H * 0.12, H * 0.06, -H * 0.12], lean: -0.06, pitch: -0.05, head: [-0.06, -0.08, -0.04], jaw: 0.5 }, 'out'],
      [6, {}, 'io'],
    ],
  };
}

/** Dodge (generic): a crouch, a lunge aside with the body leaning away, a held beat, back to guard. */
export function dodgeClip(d: HumanDims, dir: -1 | 1 = -1): Clip {
  const H = d.head;
  const st = d.stance;
  const out = (k: number): Partial<HPose> => ({
    pelvis: [dir * H * 0.95 * k, H * 0.25 * k, -H * 0.3 * k],
    lean: dir * 0.24 * k,
    pitch: 0.06 * k,
    twist: -dir * 0.25 * k,
    head: [-dir * 0.12 * k, 0, -dir * 0.2 * k],
    footR: [-st + dir * H * (dir < 0 ? 1.5 : 0.4) * k, -d.ankleH, -H * 0.2 * k],
    footL: [st + dir * H * (dir > 0 ? 1.5 : 0.4) * k, -d.ankleH, -H * 0.2 * k],
  });
  return {
    frames: 8,
    loop: false,
    keys: [
      [0, { pelvis: [0, H * 0.22, 0], pitch: 0.1 }],
      [2, out(1), 'out'],
      [4, out(1.05), 'lin'],
      [7, {}, 'io'],
    ],
  };
}

/** Dying (generic, up to the landing): recoil, knees buckle, kneel, topple toward the camera. */
export function dyingClip(d: HumanDims): Clip {
  const H = d.head;
  const kneelDrop = d.hipY - d.thigh * 0.9 - d.ankleH * 0.5;
  return {
    frames: CLIP_FRAMES.dying,
    loop: false,
    impact: 0,
    keys: [
      [0, { pelvis: [-H * 0.25, H * 0.1, -H * 0.3], lean: -0.14, pitch: -0.15, head: [-0.15, -0.3, 0], jaw: 1, gripR: 0, gripL: 0 }],
      [2, { pelvis: [-H * 0.1, H * 0.6, -H * 0.1], lean: 0.05, pitch: 0.12, head: [0.1, 0.45, 0], jaw: 0.7, gripR: 0, gripL: 0 }, 'out'],
      [
        4,
        {
          pelvis: [H * 0.1, kneelDrop, -H * 0.6],
          lean: 0.1,
          pitch: 0.28,
          head: [0.15, 0.6, 0.1],
          jaw: 0.9,
          footR: [-d.stance, -d.ankleH, -d.shin * 0.9],
          footL: [d.stance, -d.ankleH, -d.shin * 0.9],
          gripR: 0,
          gripL: 0,
        },
        'in',
      ],
      [
        7,
        {
          pelvis: [H * 0.2, kneelDrop + H * 0.6, -H * 0.4],
          lean: 0.16,
          pitch: 0.95,
          head: [0.25, 0.2, 0.2],
          jaw: 1,
          footR: [-d.stance, -d.ankleH, -d.shin * 0.95],
          footL: [d.stance, -d.ankleH, -d.shin * 0.95],
          handR: [-H * 0.6, d.upperArm * 0.6, d.foreArm],
          handL: [H * 0.6, d.upperArm * 0.6, d.foreArm],
          gripR: 0,
          gripL: 0,
        },
        'in',
      ],
    ],
  };
}

/** Frames of the guard (block) clip that raise it once; the rest loops while the guard is held. */
export const GUARD_INTRO = 2;

/**
 * Stepped frame of a pose at time tMs: idle loops, block raises its guard once then loops the held guard, one-shot
 * clips clamp on their last frame.
 */
export function frameAt(frames: number, loop: boolean | 'guard', tMs: number): number {
  if (frames <= 1) return 0;
  const f = Math.floor(Math.max(0, tMs) / 100);
  if (loop === 'guard') return f < GUARD_INTRO ? f : GUARD_INTRO + ((f - GUARD_INTRO) % Math.max(1, frames - GUARD_INTRO));
  return loop ? f % frames : Math.min(frames - 1, f);
}

/**
 * Guard (block / defend, held while the status lasts): raised over two frames, then held with a slow breath that
 * loops seamlessly (frames 2..11).
 */
export function guardClip(guard: Partial<HPose>): Clip {
  const g = guard as HPose;
  const breath: Partial<HPose> = { ...guard, pelvis: g.pelvis ? [g.pelvis[0], g.pelvis[1] + 0.9, g.pelvis[2] - 0.4] : [0, 0.9, -0.4], breath: 0.9 };
  return {
    frames: CLIP_FRAMES.block,
    loop: true,
    keys: [
      [0, {}],
      [GUARD_INTRO, guard, 'out'],
      [6, breath, 'io'],
      [CLIP_FRAMES.block - 1, guard, 'io'],
    ],
  };
}

/** Bounce of the dead heap while landing (design units, + = up), frames from DYING_LAND. */
export function landBounce(frame: number): number {
  return frame === DYING_LAND + 1 ? 2.2 : frame === DYING_LAND + 2 ? 0.8 : 0;
}

/**
 * The full pose for a frame: the clip over the idle loop, then the body overrides (a lost leg kneels, both crawl,
 * a mangled leg limps, a mangled or lost arm hangs out of the action).
 */
export function poseFor(
  d: HumanDims,
  f: FrameCtx,
  idle: (frame: number, frames: number) => HPose,
  clips: Partial<Record<FpActorPose, Clip>>,
): HPose {
  const idleN = CLIP_FRAMES.idle;
  const base = idle(f.pose === 'idle' ? f.frame : f.frame % idleN, idleN);
  let pose = base;
  if (f.pose !== 'idle' && f.pose !== 'dead') {
    const clip = clips[f.pose] ?? (f.pose === 'hit' ? hitClip(d) : f.pose === 'dodge' ? dodgeClip(d) : f.pose === 'dying' ? dyingClip(d) : undefined);
    if (clip) pose = clipPose(clip, f.frame, base);
  }
  return bodyOverrides(d, pose, f.body, f.pose);
}

export function bodyOverrides(d: HumanDims, pose: HPose, body: FpBodyState, action: FpActorPose): HPose {
  const H = d.head;
  const out: HPose = { ...pose };
  // arms: a lost or mangled arm drops out of the action and hangs
  for (const side of ['R', 'L'] as const) {
    const id = side === 'R' ? 'armR' : 'armL';
    const k = side === 'R' ? -1 : 1;
    if (isMangled(body, id)) {
      out[`hand${side}`] = [k * H * 0.4, d.upperArm + d.foreArm * 0.9, -H * 0.1];
      out[`pole${side}`] = [k * 0.2, 0, 1];
      out[`grip${side}`] = 0.1;
      out[`tool${side}`] = [k * 0.3, 1, 0.1];
    }
  }
  const stance = stanceOf(body);
  if (stance === 'limp') {
    const bad = isMangled(body, 'legR') ? -1 : 1;
    out.pelvis = add(out.pelvis, [-bad * H * 0.25, H * 0.15, 0]);
    out.hipRoll += bad * 0.06;
    out.lean += -bad * 0.05;
    const foot: V3 = [bad * (d.stance - H * 0.2), -d.ankleH - H * 0.18, H * 0.35];
    if (bad < 0) out.footR = foot;
    else out.footL = foot;
  } else if (stance === 'kneel') {
    const lost = isSevered(body, 'legR') ? -1 : 1;
    const good = -lost as -1 | 1;
    const drop = d.hipY - d.thigh * 0.92 - H * 0.12;
    out.pelvis = add(out.pelvis, [lost * H * 0.15, drop, -H * 0.3]);
    out.lean += lost * 0.1;
    out.pitch += 0.1;
    out.hipRoll += lost * 0.12;
    const kneelFoot: V3 = [good * d.stance * 1.1, -d.ankleH * 0.8, -d.shin * 0.9];
    // the stump side keeps a "foot" target ahead so its thigh reaches forward-down toward the floor
    const stumpFoot: V3 = [lost * d.stance, -d.ankleH, d.thigh * 0.4];
    if (good < 0) {
      out.footR = kneelFoot;
      out.footL = stumpFoot;
    } else {
      out.footL = kneelFoot;
      out.footR = stumpFoot;
    }
  } else if (stance === 'crawl') {
    // belly to the floor, dragging itself toward the camera on its hands, the head craned up
    out.pelvis = [out.pelvis[0] * 0.3, d.hipY - H * 0.65, -d.thigh * 0.9];
    out.pitch = 1.22 + (pose.pitch - 0) * 0.3;
    out.lean = pose.lean * 0.5;
    out.twist = pose.twist * 0.5;
    out.head = [pose.head[0], pose.head[1] - 1.05, pose.head[2]];
    out.footR = [-d.stance, -d.ankleH, -d.thigh * 1.6];
    out.footL = [d.stance, -d.ankleH, -d.thigh * 1.6];
    // reach: the hands plant on the floor in front of the shoulders (world targets → torso frame)
    if (action !== 'attack' && action !== 'cast') {
      const reach = pose.breath * 0.15;
      for (const side of [-1, 1] as const) {
        const sh: V3 = [side * d.shoulderW, -d.shoulderY, 0];
        const shW = add([0, -d.hipY, 0], add(out.pelvis, rot([sh[0], sh[1] + d.hipY, sh[2]], out.twist, out.pitch, out.lean)));
        const target: V3 = [shW[0] * 1.05, -H * 0.12, shW[2] + H * (1.2 + reach)];
        const local = rotInv(sub(target, shW), out.twist, out.pitch, out.lean);
        const pole = rotInv([side * 0.45, -1, 0.5], out.twist, out.pitch, out.lean);
        if (side < 0) {
          out.handR = local;
          out.poleR = pole;
        } else {
          out.handL = local;
          out.poleL = pole;
        }
      }
    }
  }
  return out;
}

/** Solve the rig for this frame (rank distance from the frame context). */
export function rigFor(d: HumanDims, pose: HPose, f: FrameCtx): Rig {
  return solveRig(d, pose, f.dist);
}

/** An item of the painter's display list: drawn back to front by z (design units toward the camera). */
export interface DrawItem {
  z: number;
  draw: () => void;
  /** cast a shadow onto what is behind it */
  shadow?: boolean;
}

/** Charring over the whole figure (body.burn), drawn after the parts. */
export function paintBurn(p: Painter, f: FrameCtx, box: readonly [number, number, number, number]): void {
  const b = f.body.burn ?? 0;
  if (b > 0) burnOver(p, box[0], box[1], box[2], box[3], b, f.frame, 5);
}

export function drawOrdered(p: Painter, items: DrawItem[]): void {
  const sorted = items.map((it, i) => ({ it, i })).sort((a, b) => a.it.z - b.it.z || a.i - b.i);
  for (const { it } of sorted) {
    if (it.shadow && p.detail >= 1) p.shadowed(it.draw);
    else it.draw();
  }
}

export { restPose };
