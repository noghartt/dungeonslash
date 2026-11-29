// Shared types of the Ossuary first-person enemy billboards.

import type { Painter } from './paint';
import type { FpActorPose, FpBodyState } from './state';

/** Legacy enemy billboard states (STYLE.md §6), kept for `renderFpEnemy`; they map onto pose + body (state.ts). */
export type FpEnemyState = 'idle' | 'hit' | 'severed_arm' | 'decapitated' | 'eye_gouged' | 'dead';
export const FP_ENEMY_STATES: readonly FpEnemyState[] = ['idle', 'hit', 'severed_arm', 'decapitated', 'eye_gouged', 'dead'];

/** Battle rank index: 0 = rank 1 (nearest, RANK_DIST[0]) … 3 = rank 4. */
export type FpRank = 0 | 1 | 2 | 3;
export const FP_RANKS: readonly FpRank[] = [0, 1, 2, 3];

/** Gib parts thrown by the fx layer. */
export type FpGibPart = 'head' | 'arm' | 'leg' | 'jaw';
export const FP_GIB_PARTS: readonly FpGibPart[] = ['head', 'arm', 'leg', 'jaw'];

/** Pixel animation rate of the enemy billboards (ART_DIRECTION §9: 8–12 fps, stepped). */
export const FP_ENEMY_FPS = 10;

/** What a figure painter knows about the frame it draws. */
export interface FrameCtx {
  /** legacy state (still read by the swarm painter) */
  state: FpEnemyState;
  pose: FpActorPose;
  body: FpBodyState;
  form: string;
  rank: FpRank;
  /** distance the sprite is authored for (world units) */
  dist: number;
  /** detail level: 3 at rank 1 (nearest) … 0 at rank 4 */
  detail: number;
  /** stepped frame index (FP_ENEMY_FPS), already wrapped / clamped to the pose's clip */
  frame: number;
  /** frames in this pose's clip */
  frames: number;
  seed: number;
}

/** An enemy generator: paints the figure in design units (1 u = 1/100 world unit, origin between the feet). */
export interface FpEnemyDef {
  id: string;
  /** standing height in world units (helm / hump included) */
  height: number;
  /** ranks it fills (size-2 bosses stand centred at 2.0 at rank 1) */
  size?: 1 | 2;
  /** what it bleeds */
  blood: 'fresh' | 'undead';
  /** design-space box that holds every state (x0, y0, x1, y1), used to size the raster */
  box: readonly [number, number, number, number];
  /** frames per clip (1 = static) and whether it loops */
  frames(pose: FpActorPose): number;
  /** clip key moments (frame indices) */
  impact?(pose: FpActorPose): number | undefined;
  release?(pose: FpActorPose): number | undefined;
  paint(p: Painter, f: FrameCtx): void;
  /** design-space box of a gib and its painter (centred on its pivot, the throw origin) */
  gibBox: number;
  /** which gibs this creature throws (default head + arm) */
  gibs?: readonly FpGibPart[];
  paintGib(p: Painter, part: FpGibPart, f: FrameCtx): void;
  /** contact shadow half width (design units; default from the box) */
  contact?: number;
  /** finish: cold rim colour override (0 = none) */
  rim?: number;
  /** the seed changes the drawing (the swarm's rat count / layout); unseeded creatures ignore it so every caller
   * shares one cached cel */
  seeded?: boolean;
}
