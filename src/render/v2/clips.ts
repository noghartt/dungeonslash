// Which cel of a v2 actor a pose shows at a time, and how long the pose takes (docs/ASSETS_V2.md §2.1). Pure.
//
// `idle` and `attack` are always there. The other poses fall back INSIDE v2, so a creature never mixes the two
// art sets in one fight:
//
//   cast   → attack                         block  → idle
//   dodge  → idle, stepping aside           hit    → idle frame 0, thrown back a few pixels
//   dying  → idle frame 0 sinking into the floor (a creature without a death row goes down, it does not pop)
//   dead   → the last frame of `dying` (or nothing, after the sinking)
//
// Optional rows the pack may add later: `idle_wounded` (shown at rest once the body is badly hurt) and
// `dying_headless` (the death of a creature that lost its head).

import type { V2ActorDef, V2Clip } from './types';

export type V2Pose = 'idle' | 'attack' | 'cast' | 'block' | 'dodge' | 'hit' | 'dying' | 'dead';

export interface V2PoseTiming {
  ms: number;
  /** ms to the blow / release (0: none) */
  impactMs: number;
  frames: number;
  loop: boolean;
}

export interface V2PoseState {
  /** the body is badly hurt: `idle_wounded` if the pack has it */
  wounded?: boolean;
  /** the head is gone: `dying_headless` if the pack has it */
  headless?: boolean;
}

export interface V2PoseFrame {
  /** the clip (row) the cel comes from */
  clip: string;
  frame: number;
  /** move the figure sideways by this many world units (+ = screen right): a flinch, a sidestep */
  shift: number;
  /** 0..1 of the figure sunk under the floor line */
  sink: number;
}

/** Lengths of the poses the pack has no row for. */
export const V2_FLINCH_MS = 300;
export const V2_DODGE_MS = 420;
export const V2_SINK_MS = 700;

const clipMs = (c: V2Clip): number => Math.round((c.frames * 1000) / c.fps);

/** The row a pose plays, or null when the pose is one of the made-up fallbacks. */
export function poseClip(def: V2ActorDef, pose: V2Pose, state: V2PoseState = {}): { name: string; clip: V2Clip } | null {
  const pick = (...names: string[]): { name: string; clip: V2Clip } | null => {
    for (const name of names) {
      const clip = def.clips[name];
      if (clip) return { name, clip };
    }
    return null;
  };
  switch (pose) {
    case 'idle':
      return (state.wounded ? pick('idle_wounded') : null) ?? pick('idle');
    case 'attack':
      return pick('attack');
    case 'cast':
      return pick('cast', 'attack');
    case 'block':
      return pick('block', 'idle');
    case 'dodge':
      return pick('dodge');
    case 'hit':
      return pick('hit');
    case 'dying':
    case 'dead':
      return (state.headless ? pick('dying_headless') : null) ?? pick('dying');
  }
}

/** How long a pose takes and when its blow lands (what the battle timeline is told). */
export function poseTiming(def: V2ActorDef, pose: V2Pose, state: V2PoseState = {}): V2PoseTiming {
  const found = poseClip(def, pose, state);
  if (pose === 'dead') return { ms: 1000, impactMs: 0, frames: 1, loop: true };
  if (!found) {
    if (pose === 'hit') return { ms: V2_FLINCH_MS, impactMs: 0, frames: 3, loop: false };
    if (pose === 'dodge') return { ms: V2_DODGE_MS, impactMs: 0, frames: 4, loop: false };
    return { ms: V2_SINK_MS, impactMs: 0, frames: 7, loop: false };
  }
  const { clip } = found;
  const ms = clipMs(clip);
  const strikes = pose === 'attack' || pose === 'cast';
  // a strike without a marked frame lands in the middle of its row
  const impactFrame = clip.impactFrame ?? (strikes ? Math.floor(clip.frames / 2) : undefined);
  return { ms, impactMs: impactFrame === undefined ? 0 : Math.round((impactFrame * 1000) / clip.fps), frames: clip.frames, loop: pose === 'idle' || pose === 'block' ? true : clip.loop };
}

/** The cel of a pose `tMs` after it began. */
export function poseFrame(def: V2ActorDef, pose: V2Pose, tMs: number, state: V2PoseState = {}): V2PoseFrame {
  const t = Math.max(0, tMs);
  const found = poseClip(def, pose, state);
  if (found) {
    const { name, clip } = found;
    if (pose === 'dead') return { clip: name, frame: clip.frames - 1, shift: 0, sink: 0 };
    const k = Math.floor((t * clip.fps) / 1000);
    const loop = pose === 'idle' || pose === 'block' || clip.loop;
    return { clip: name, frame: loop ? k % clip.frames : Math.min(clip.frames - 1, k), shift: 0, sink: 0 };
  }
  // the fallbacks stand on the first idle cel
  if (pose === 'hit') {
    // thrown back at once, home again in three steps
    const step = Math.min(3, Math.floor(t / (V2_FLINCH_MS / 3)));
    return { clip: 'idle', frame: 0, shift: [0.06, -0.03, 0.015, 0][step]! * def.heightUnits, sink: 0 };
  }
  if (pose === 'dodge') {
    const step = Math.min(4, Math.floor(t / (V2_DODGE_MS / 4)));
    return { clip: 'idle', frame: 0, shift: [0.1, 0.2, 0.16, 0.07, 0][step]! * def.heightUnits, sink: 0 };
  }
  if (pose === 'dying') return { clip: 'idle', frame: 0, shift: 0, sink: Math.min(1, (Math.floor(t / 100) * 100 + 100) / V2_SINK_MS) };
  return { clip: 'idle', frame: 0, shift: 0, sink: 1 };
}

/** Is this light of the actor burning on a cel? */
export function lightOn(frame: number | 'all', cel: number): boolean {
  return frame === 'all' || frame === cel;
}
