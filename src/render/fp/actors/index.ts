// First-person enemy billboards of every biome behind one door (STYLE.md §6): `renderFpEnemy` / `renderFpGib`
// dispatch by enemy id to the biome modules (./cathedral, ./ossuary), which share the same option shape.
//
//   import { renderFpEnemy, renderFpGib, fpEnemyHeight, fpEnemyBlood } from '../actors';
//   const sprite = renderFpEnemy('blood_cultist', { rank: 1, state: 'idle', tMs });   // FpSprite, origin at the feet,
//                                                                                     // pxPerUnit = RANK_PX_PER_UNIT[1]
//   const head = renderFpGib('blood_cultist', 'head', 1, 0);                          // origin at its centre
//
// Rank 0..3 = battle rank 1..4 (RANK_DIST). A size-2 boss at rank 0 is authored for distance 2.0
// (`fpEnemyDistance`). Sprites are cached by the biome modules.

import { FP_FOCAL, RANK_DIST, type FpSprite } from '../types';
import {
  enemyHeights as CATHEDRAL_HEIGHTS,
  enemyIds as CATHEDRAL_IDS,
  renderFpEnemy as renderCathedralEnemy,
  renderFpGib as renderCathedralGib,
  type EnemyId as CathedralEnemyId,
} from './cathedral';

import { OSSUARY_ENEMY_HEIGHT, OSSUARY_ENEMY_IDS, isOssuaryEnemy, renderFpEnemy as renderOssuaryEnemy, renderFpGib as renderOssuaryGib, type OssuaryEnemyId } from './ossuary';

export type FpEnemyId = OssuaryEnemyId | CathedralEnemyId;
export type FpEnemyState = 'idle' | 'hit' | 'severed_arm' | 'decapitated' | 'eye_gouged' | 'dead';
export const FP_ENEMY_STATES: readonly FpEnemyState[] = ['idle', 'hit', 'severed_arm', 'decapitated', 'eye_gouged', 'dead'];
/** Battle rank index: 0 = rank 1 (nearest) … 3 = rank 4. */
export type FpRank = 0 | 1 | 2 | 3;
export type FpGibPart = 'head' | 'arm';

export interface FpEnemyOptions {
  rank: FpRank;
  state: FpEnemyState;
  /** animation time (ms); for `hit`, time since the blow */
  tMs: number;
  /** variation / phase seed (default 0) */
  seed?: number;
}

/** Every enemy id with a first-person billboard. */
export const FP_ENEMY_IDS: readonly FpEnemyId[] = [...OSSUARY_ENEMY_IDS, ...CATHEDRAL_IDS];

const isCathedral = (id: string): id is CathedralEnemyId => (CATHEDRAL_IDS as readonly string[]).includes(id);

export function isFpEnemy(id: string): id is FpEnemyId {
  return (FP_ENEMY_IDS as readonly string[]).includes(id);
}

/** The billboard of an enemy at a rank distance, in a state, at a time (origin on the floor between the feet). */
export function renderFpEnemy(id: FpEnemyId, o: FpEnemyOptions): FpSprite {
  if (isOssuaryEnemy(id)) return renderOssuaryEnemy(id, o);
  if (isCathedral(id)) return renderCathedralEnemy(id, o);
  throw new Error(`renderFpEnemy: unknown enemy "${String(id)}"`);
}

/** A severed part for the fx layer to throw (origin at its centre), rotated in 45° steps (`rot` 0..7). */
export function renderFpGib(id: FpEnemyId, part: FpGibPart, rank: FpRank, rot = 0): FpSprite {
  if (isOssuaryEnemy(id)) return renderOssuaryGib(id, part, rank, rot);
  if (isCathedral(id)) return renderCathedralGib(id, part, rank, rot);
  throw new Error(`renderFpGib: unknown enemy "${String(id)}"`);
}

/** Standing height in world units (plates and damage numbers anchor on it). */
export function fpEnemyHeight(id: FpEnemyId): number {
  if (isOssuaryEnemy(id)) return OSSUARY_ENEMY_HEIGHT[id];
  return CATHEDRAL_HEIGHTS[id];
}

/** What the enemy bleeds (fx `BloodKind`): the long dead leak black ichor and marrow dust, the living (and the
 * freshly fed: ghouls, rats) spray red. */
export function fpEnemyBlood(id: FpEnemyId): 'fresh' | 'undead' {
  return id === 'skeleton_soldier' ? 'undead' : 'fresh';
}

/** Size-2 bosses stand centred at 2.0 and their rank-0 sprite is authored for that distance. */
export function fpEnemyDistance(id: FpEnemyId, rank: FpRank): number {
  return id === 'vicar_sanguis_beast' && rank === 0 ? 2 : RANK_DIST[rank];
}

/** Sprite pixels per world unit of `renderFpEnemy(id, { rank })`. */
export function fpEnemyPxPerUnit(id: FpEnemyId, rank: FpRank): number {
  return FP_FOCAL / fpEnemyDistance(id, rank);
}
