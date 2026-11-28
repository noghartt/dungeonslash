// Keyframe clips for the non-humanoid rigs (mimic excepted, which predates this): poses are given outright, keys
// and marks are snapped onto the 12 fps frame grid so that the frame shown at a mark's time IS its key pose, and
// the unstepped motion is kept for smear trails.

import { sampleClip, type Clip, type Ease, type Pose } from '../../../pixel/rig';
import type { Anim, AnimContext } from './model';

export interface PoseKey {
  at: number;
  pose: Pose;
  ease?: Ease;
}

export interface PoseClipOpts {
  loop?: boolean;
  fps?: number;
  /** named moments as fractions of the clip */
  marks?: Record<string, number>;
  flash?: Anim['flash'];
  state?: Anim['state'];
  hide?: Anim['hide'];
  smear?: { bone: string; from: number; to: number; start: number; end: number; colors?: readonly [number, number, number] };
  /** layered on the sampled pose (tremble, breathing that must not stop during the clip) */
  layer?: (p: Pose, t: number, s: AnimContext) => Pose;
}

export function poseClip(duration: number, keys: readonly PoseKey[], o: PoseClipOpts = {}): Anim {
  const fps = o.fps ?? 12;
  const frame = 1000 / fps;
  const snap = (at: number): number => (at <= 0 || at >= 1 ? at : Math.min(1, (Math.round((at * duration) / frame) * frame) / duration));
  const c: Clip = { duration, loop: o.loop ?? false, fps, keys: keys.map((k) => ({ at: snap(k.at), ease: k.ease, pose: k.pose })) };
  const smoothClip: Clip = { ...c, fps: 0 };
  const marks: Record<string, number> = {};
  for (const [k, v] of Object.entries(o.marks ?? {})) marks[k] = Math.ceil(snap(v) * duration);
  const layer = o.layer;
  return {
    duration,
    loop: o.loop,
    marks: o.marks ? marks : undefined,
    flash: o.flash,
    state: o.state,
    hide: o.hide,
    smear: o.smear ? { ...o.smear, start: snap(o.smear.start) * duration, end: snap(o.smear.end) * duration } : undefined,
    pose: (t, s) => (layer ? layer(sampleClip(c, t), t, s) : sampleClip(c, t)),
    smooth: (t, s) => (layer ? layer(sampleClip(smoothClip, t), t, s) : sampleClip(smoothClip, t)),
  };
}

/** Two frames of DITHERED bone-white (ART_DIRECTION §8): heavy, then light. */
export const hitFlash = (t: number): number => (t < 80 ? 0.8 : t < 165 ? 0.45 : 0);
