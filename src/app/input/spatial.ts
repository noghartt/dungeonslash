/**
 * Spatial navigation geometry (ADR 0033), pure: from a focused rectangle, which candidate lies "next" in a
 * direction. Used for the whole Preact UI (buttons, cells, map rooms) and for tree nodes.
 *
 * A candidate counts when it lies beyond the focused rectangle in the direction (its near edge past the focused
 * centre, and its centre past the focused near edge). The score is the distance along the direction plus twice the
 * sideways distance between the rectangles (0 when they overlap sideways), so a neighbour in the same row or
 * column beats a closer one diagonally off it; ties go to the one with the nearer centre sideways, then the first.
 */
export type Direction = 'up' | 'down' | 'left' | 'right';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const SIDEWAYS_WEIGHT = 2;

/** Gap between two intervals (0 when they overlap). */
function gap(a0: number, a1: number, b0: number, b1: number): number {
  if (b1 < a0) return a0 - b1;
  if (b0 > a1) return b0 - a1;
  return 0;
}

/** Score of `to` seen from `from` in `dir` (lower is better), or null when it is not in that direction. */
export function navScore(from: Rect, to: Rect, dir: Direction): number | null {
  const fcx = from.x + from.w / 2;
  const fcy = from.y + from.h / 2;
  const tcx = to.x + to.w / 2;
  const tcy = to.y + to.h / 2;
  let along: number;
  let side: number;
  let centreSide: number;
  switch (dir) {
    case 'right':
      if (to.x + 0.5 < fcx || tcx <= from.x + from.w - 0.5) return null;
      along = Math.max(0, to.x - (from.x + from.w));
      side = gap(from.y, from.y + from.h, to.y, to.y + to.h);
      centreSide = Math.abs(tcy - fcy);
      break;
    case 'left':
      if (to.x + to.w - 0.5 > fcx || tcx >= from.x + 0.5) return null;
      along = Math.max(0, from.x - (to.x + to.w));
      side = gap(from.y, from.y + from.h, to.y, to.y + to.h);
      centreSide = Math.abs(tcy - fcy);
      break;
    case 'down':
      if (to.y + 0.5 < fcy || tcy <= from.y + from.h - 0.5) return null;
      along = Math.max(0, to.y - (from.y + from.h));
      side = gap(from.x, from.x + from.w, to.x, to.x + to.w);
      centreSide = Math.abs(tcx - fcx);
      break;
    case 'up':
      if (to.y + to.h - 0.5 > fcy || tcy >= from.y + 0.5) return null;
      along = Math.max(0, from.y - (to.y + to.h));
      side = gap(from.x, from.x + from.w, to.x, to.x + to.w);
      centreSide = Math.abs(tcx - fcx);
      break;
  }
  // the centre offset breaks ties between candidates that all overlap sideways (a row of cells under a wide item)
  return along + SIDEWAYS_WEIGHT * side + centreSide / 1000;
}

/** Index of the best candidate in `dir`, or -1. */
export function nearestInDirection(from: Rect, candidates: readonly Rect[], dir: Direction): number {
  let best = -1;
  let bestScore = Infinity;
  for (let i = 0; i < candidates.length; i++) {
    const s = navScore(from, candidates[i] as Rect, dir);
    if (s !== null && s < bestScore) {
      best = i;
      bestScore = s;
    }
  }
  return best;
}

/** Where focus should land first on a layer: the preferred index if any, else the top-left-most candidate. */
export function firstCandidate(candidates: readonly Rect[], preferred = -1): number {
  if (preferred >= 0 && preferred < candidates.length) return preferred;
  let best = -1;
  let bestScore = Infinity;
  for (let i = 0; i < candidates.length; i++) {
    const r = candidates[i] as Rect;
    const s = r.y * 4 + r.x;
    if (s < bestScore) {
      best = i;
      bestScore = s;
    }
  }
  return best;
}

export const DIRECTION_OF_ACTION = { navUp: 'up', navDown: 'down', navLeft: 'left', navRight: 'right' } as const satisfies Record<string, Direction>;
