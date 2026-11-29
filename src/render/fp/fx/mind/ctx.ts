// What every mind effect is handed: the working frame, the state, the clock and the body's rhythm.

import type { LightBand } from '../../../../data/ids';
import { RAMP_NAMES, type RampName } from '../../../pixel/palette';
import { hash3 } from '../../../pixel/prng';
import type { MindFrame } from './frame';
import { RAMP_OF, STEP_OF } from './pal';
import type { MindFxId, MindFxState, MindMotion } from './types';

export interface Fx {
  f: MindFrame;
  w: number;
  h: number;
  /** pixel sizes are authored for a 270-row frame: multiply them by `u` (1 at 480 × 270, 1.33 at 640 × 360) */
  u: number;
  mind: MindFxState;
  /** light meter 0..100 and its band */
  level: number;
  band: LightBand;
  /** middle of the hero's light pool on screen */
  lx: number;
  ly: number;
  /** screen row of the horizon */
  horizon: number;
  tMs: number;
  /** animation frame number at 12 fps */
  step: number;
  /** stress 0..2, after what dulls it (hardened, virtue) */
  s: number;
  /** lub-dub 0..1 and breath −1..1 */
  beat: number;
  breath: number;
  motion: MindMotion;
  seed: number;
  /** overall strength 0..1 */
  k: number;
  /** reduced motion: no shake, warp or flashes */
  still: boolean;
  depth?: Float32Array;
  on(id: MindFxId): boolean;
  trauma(id: string): boolean;
}

/** Deterministic 0..1 from the run seed and a few integers. */
export function rnd(fx: Fx, a: number, b = 0, c = 0): number {
  return hash3(a + fx.seed * 7919, b, c + 101) / 4294967296;
}

const CELL = 16;

/** Pixels of a ramp (from `minStep` up) per 16 × 16 cell, their total, and the cell grid size. */
export interface RampCells {
  cols: number;
  rows: number;
  count: Uint16Array;
  total: number;
}

export function rampCells(f: MindFrame, ramp: RampName, minStep: number): RampCells {
  const cols = Math.ceil(f.w / CELL);
  const rows = Math.ceil(f.h / CELL);
  const count = new Uint16Array(cols * rows);
  const rid = RAMP_NAMES.indexOf(ramp);
  let total = 0;
  for (let y = 0; y < f.h; y++) {
    const row = y * f.w;
    const cr = (y >> 4) * cols;
    for (let x = 0; x < f.w; x++) {
      const p = f.idx[row + x]!;
      if (RAMP_OF[p] === rid && STEP_OF[p]! >= minStep) {
        count[cr + (x >> 4)]!++;
        total++;
      }
    }
  }
  return { cols, rows, count, total };
}

export const CELL_PX = CELL;
