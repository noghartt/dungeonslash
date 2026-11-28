// Shared types of the Ossuary first-person enemy billboards.

import type { Painter } from './paint';

/** Enemy billboard states (STYLE.md §6). */
export type FpEnemyState = 'idle' | 'hit' | 'severed_arm' | 'decapitated' | 'eye_gouged' | 'dead';
export const FP_ENEMY_STATES: readonly FpEnemyState[] = ['idle', 'hit', 'severed_arm', 'decapitated', 'eye_gouged', 'dead'];

/** Battle rank index: 0 = rank 1 (nearest, RANK_DIST[0]) … 3 = rank 4. */
export type FpRank = 0 | 1 | 2 | 3;
export const FP_RANKS: readonly FpRank[] = [0, 1, 2, 3];

/** Gib parts thrown by the fx layer. */
export type FpGibPart = 'head' | 'arm';

/** Pixel animation rate of the enemy billboards (ART_DIRECTION §9: 8–12 fps, stepped). */
export const FP_ENEMY_FPS = 10;

/** What a figure painter knows about the frame it draws. */
export interface FrameCtx {
  state: FpEnemyState;
  rank: FpRank;
  /** detail level: 3 at rank 1 (nearest) … 0 at rank 4 */
  detail: number;
  /** stepped frame index (FP_ENEMY_FPS), already wrapped to the state's loop */
  frame: number;
  /** frames in this state's loop */
  frames: number;
  seed: number;
}

/** An enemy generator: paints the figure in design units (1 u = 1/100 world unit, origin between the feet). */
export interface FpEnemyDef {
  id: string;
  /** standing height in world units (helm / hump included) */
  height: number;
  /** design-space box that holds every state (x0, y0, x1, y1), used to size the raster */
  box: readonly [number, number, number, number];
  /** frames per loop for a state (1 = static) */
  frames(state: FpEnemyState): number;
  paint(p: Painter, f: FrameCtx): void;
  /** design-space box of a gib and its painter (centred on its pivot, the throw origin) */
  gibBox: number;
  paintGib(p: Painter, part: FpGibPart, f: FrameCtx): void;
}
