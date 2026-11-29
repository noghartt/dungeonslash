/**
 * Battle staging in first person (ADR 0025, STYLE.md §6): the hero never moves, the four enemy ranks stand at four
 * distances in front of the camera, fanned sideways so all read at once. Pure numbers shared by the scene (where a
 * billboard stands) and the HUD (where its plate floats), so the two can never disagree.
 *
 * The exports keep the names and signatures the HUD was written against in the side view (`STAGE`, `slotX`,
 * `platePosition`): they now answer with the PROJECTED spots — `slotX` is the screen column of a rank's lane and
 * the `height` the HUD passes to `platePosition` is how far the head is above `STAGE.floorY` on screen (the scene
 * publishes it in `battle.heights`).
 */
import type { CombatSide } from '../../../sim/types';
import { FP_FOCAL, RANK_DIST, RANK_LANE } from '../../fp/types';
import { BATTLE_DECK_TOP, GAME_H, GAME_HORIZON, GAME_W } from '../fp/frame';

export const STAGE = {
  w: GAME_W,
  h: GAME_H,
  /** the screen row "heights" are measured from: where the rank-1 enemy's feet stand (horizon + ½ unit at 1.5) */
  floorY: Math.round(GAME_HORIZON + (0.5 * FP_FOCAL) / RANK_DIST[0]),
  /** HUD-safe strips: top 0..hudTop (turn order, light), bottom hudBottom..360 (deck) */
  hudTop: 16,
  hudBottom: BATTLE_DECK_TOP,
  horizon: GAME_HORIZON,
} as const;

/**
 * Where an ally of the hero (the bone thrall, drawn from behind) stands: close in front, left of the view axis
 * (fp/actors/extra `THRALL_STANCE`; the numbers are repeated here so the HUD's layout stays free of art imports,
 * and a test holds them equal).
 */
export const ALLY_SPOT = { dist: 1.15, lane: -0.38 } as const;
/** A melee attacker steps this near to the camera to strike (cells). */
export const STRIKE_DIST = 1.05;

export interface Standing {
  side: CombatSide;
  rank: number;
  size: 1 | 2;
}

const rankIndex = (rank: number): 0 | 1 | 2 | 3 => Math.max(0, Math.min(3, Math.round(rank) - 1)) as 0 | 1 | 2 | 3;

/** Distance and lane (world units ahead / to the right of the camera) of a combatant's slot. */
export function slotSpot(c: Standing, centred = false): { dist: number; lane: number } {
  if (c.side === 'hero') return { dist: ALLY_SPOT.dist + (c.rank >= 2 ? 0.35 : 0), lane: ALLY_SPOT.lane };
  const i = rankIndex(c.rank);
  // a creature that fills two ranks stands on the axis
  if (c.size === 2 || centred) return { dist: Math.max(2, RANK_DIST[i]), lane: 0 };
  return { dist: RANK_DIST[i], lane: RANK_LANE[i] };
}

/** Screen column of a combatant's slot (the middle of its billboard). */
export function slotX(c: Standing, _heroSideCount = 1): number {
  const s = slotSpot(c);
  return Math.round(GAME_W / 2 + (s.lane * FP_FOCAL) / s.dist);
}

/** Screen row of a point `z` world units above the floor at a slot. */
export function slotY(c: Standing, z: number): number {
  const s = slotSpot(c);
  return Math.round(GAME_HORIZON + ((0.5 - z) * FP_FOCAL) / s.dist);
}

/** What `battle.heights` carries for a head at screen row `headY`. */
export function heightOnScreen(headY: number): number {
  return Math.max(0, STAGE.floorY - Math.round(headY));
}

/**
 * How much higher than its own head a rank's plate floats: the far ranks stand close together on screen (rank 3
 * and 4 are ~60 px apart), so rank 4's plate rides a plate's height above rank 3's.
 */
const RANK_LIFT = [0, 0, 0, 38] as const;

/**
 * Where an enemy plate of width `w` floats above a head `height` px above `STAGE.floorY`: its left edge and its
 * BOTTOM edge (plates grow upwards with a second line of name). Kept on screen and clear of the top strip
 * (`minH`: the shortest a plate can be).
 */
export function platePosition(x: number, height: number, w: number, minH = 26, rank = 1): { left: number; bottom: number } {
  const headTop = STAGE.floorY - height;
  const lift = RANK_LIFT[rankIndex(rank)];
  const bottom = Math.max(STAGE.hudTop + 2 + minH, headTop - 7 - lift);
  const left = Math.max(1, Math.min(STAGE.w - w - 1, Math.round(x - w / 2)));
  return { left, bottom };
}

/** Kept for callers of the side-view staging: a melee attacker's screen column when it strikes (it steps in). */
export function strikeX(_attackerSide: CombatSide, targetX: number, _attackerSize: 1 | 2 = 1): number {
  return targetX;
}
