/**
 * Enemy billboards for the game's first-person fight, by SIM creature.
 *
 * ADAPTER over the registry of fp/actors (`renderFpActor(id, { rank, pose, tMs, body, form })`, `fpActorClip`,
 * `fpBodyFromCombatant`, anchors, gibs): the battle scene asks for "this combatant, at this battle rank, in this
 * pose, as wounded as the fight presents it", in the sim's terms (rank 1..4, sim part ids, the combatant's own
 * parts / eyes / statuses). Which creature has art of its own and which borrows a billboard is the registry's
 * business.
 */
import type { CreaturePartId, EyeId, EyeState } from '../../../data/ids';
import type { PartCondition } from '../../../sim/types';
import { FP_FOCAL, RANK_DIST, type FpSprite } from '../../fp/types';
import {
  fpActorClip,
  fpBodyFromCombatant,
  fpEnemyAnchor,
  fpEnemyBlood,
  fpEnemyDistance,
  fpEnemyHeight,
  isFpEnemy,
  renderFpActor,
  renderFpGib,
  type FpActorPose,
  type FpBodyState,
  type FpEnemyId,
  type FpRank,
} from '../../fp/actors';
import { THRALL_STANCE } from '../../fp/actors/extra';

export type EnemyPose = FpActorPose;

/** What the scene knows about a body: the presented combatant's own fields. */
export interface EnemyBody {
  parts: readonly { id: CreaturePartId; condition: PartCondition; hp: number; maxHp: number }[];
  eyes?: Partial<Record<EyeId, EyeState>>;
  statuses?: readonly { status: string; severity?: string; stacks?: number }[];
  hp?: number;
  maxHp?: number;
}

const FALLBACK = 'skeleton_soldier';

/**
 * The registry id a creature is drawn by. A boss form with a billboard of its own (`vicar_sanguis` in its `beast`
 * form is `vicar_sanguis_beast`: another height, another distance) resolves to that id.
 */
export function billboardOf(defId: string | undefined, form?: string): FpEnemyId {
  if (defId && form && isFpEnemy(`${defId}_${form}`)) return `${defId}_${form}` as FpEnemyId;
  // a creature the registry does not know (a save from another build) is drawn, not thrown on
  return (defId && isFpEnemy(defId) ? defId : FALLBACK) as FpEnemyId;
}

const rankIndex = (rank: number): FpRank => Math.max(0, Math.min(3, Math.round(rank) - 1)) as FpRank;

/** The visible damage of a presented combatant (pure; the registry's own mapping from sim parts and statuses). */
export function enemyBody(body: EnemyBody | undefined): FpBodyState | undefined {
  return body ? fpBodyFromCombatant(body) : undefined;
}

/**
 * The paint seed of every billboard in the game. The registry's cel caches are keyed by it, so the warm-up and the
 * live scene must ask with the same one or nothing made ahead is ever used; actors differ by the phase of their
 * idle (the scene offsets their clocks), not by repainting each one.
 */
export const ENEMY_PAINT_SEED = 0;

/** A body without a scratch, as the fight presents a fresh creature (what the warm-up asks for: the same cache key). */
export const PRISTINE: EnemyBody = { parts: [], hp: 1, maxHp: 1 };

export interface EnemySpriteOptions {
  /** battle rank 1..4 */
  rank: number;
  pose: EnemyPose;
  /** ms since the pose began (idle / block: free-running loop time) */
  tMs: number;
  body?: EnemyBody;
  /** boss phase form (the combatant's `form`) */
  form?: string;
}

export function enemySprite(defId: string | undefined, o: EnemySpriteOptions): FpSprite {
  const body = enemyBody(o.body);
  return renderFpActor(billboardOf(defId, o.form), { rank: rankIndex(o.rank), pose: o.pose, tMs: o.tMs, ...(body ? { body } : {}), ...(o.form ? { form: o.form } : {}), seed: ENEMY_PAINT_SEED });
}

export interface EnemyClip {
  ms: number;
  /** ms to the blow / release (0: none) */
  impactMs: number;
  /** stepped frames (10 fps cels) */
  frames: number;
  loop: boolean;
}

export function enemyClip(defId: string | undefined, pose: EnemyPose, form?: string): EnemyClip {
  const c = fpActorClip(billboardOf(defId, form), pose, form);
  return { ms: c.ms, impactMs: c.impactMs ?? c.releaseMs ?? 0, frames: c.frames ?? Math.max(1, Math.round(c.ms / 100)), loop: c.loop ?? (pose === 'idle' || pose === 'block') };
}

/** Sim animation families → the enemy's pose. */
export function enemyPoseOf(anim: string): EnemyPose {
  switch (anim) {
    case 'cast':
    case 'buff':
    case 'breath':
    case 'shriek':
    case 'use_item':
      return 'cast';
    case 'guard':
      return 'block';
    case 'dodge':
      return 'dodge';
    case 'hit':
    case 'stagger':
      return 'hit';
    case 'death':
      return 'dying';
    case 'dead':
      return 'dead';
    case 'idle':
    case 'walk':
    case 'advance':
    case 'retreat':
    case 'transform':
      return 'idle';
    default:
      return 'attack';
  }
}

/** Standing height (world units). */
export function enemyHeight(defId: string | undefined, form?: string): number {
  return fpEnemyHeight(billboardOf(defId, form));
}

const distances = new Map<string, number>();

/**
 * Distance the billboard of a rank is authored for (size-2 bosses stand nearer than their rank says). Read off
 * the billboard itself — it draws 1:1 exactly where its `pxPerUnit` says — so the scene and the art cannot disagree.
 */
export function enemyDistance(defId: string | undefined, rank: number, form?: string): number {
  const id = billboardOf(defId, form);
  const r = rankIndex(rank);
  const key = `${id}|${form ?? ''}|${r}`;
  let d = distances.get(key);
  if (d === undefined) {
    let ppu = 0;
    try {
      ppu = renderFpActor(id, { rank: r, pose: 'idle', tMs: 0, body: enemyBody(PRISTINE)!, ...(form ? { form } : {}), seed: ENEMY_PAINT_SEED }).pxPerUnit;
    } catch {
      ppu = 0;
    }
    d = ppu > 0 ? Math.round((FP_FOCAL / ppu) * 1000) / 1000 : fpEnemyDistance(id, r);
    distances.set(key, d);
  }
  return d;
}

/** Does the creature stand on the hall's axis (a size-2 boss fills the frame) instead of its rank's lane? */
export function enemyCentred(defId: string | undefined, rank: number, form?: string): boolean {
  return enemyDistance(defId, rank, form) !== RANK_DIST[rankIndex(rank)];
}

export function enemyBlood(defId: string | undefined, _tags: readonly string[] = [], form?: string): 'fresh' | 'undead' {
  return fpEnemyBlood(billboardOf(defId, form));
}

/** Sprite pixels per world unit at a rank. */
export function enemyPxPerUnit(defId: string | undefined, rank: number, form?: string): number {
  return FP_FOCAL / enemyDistance(defId, rank, form);
}

/**
 * Where a body part is on the standing figure, in world units from the feet: `right` (+ = the viewer's right)
 * and `up`. Blood leaves from there, numbers pop there. No part: the chest.
 */
export function partAnchor(defId: string | undefined, rank: number, part: string | undefined, form?: string): { right: number; up: number } {
  return fpEnemyAnchor(billboardOf(defId, form), rankIndex(rank), (part ?? 'torso') as CreaturePartId);
}

/** A severed part to throw (origin at its centre), or null when the creature has no such gib. */
export function enemyGib(defId: string | undefined, part: string, rank: number, rot: number, form?: string): FpSprite | null {
  try {
    const s = renderFpGib(billboardOf(defId, form), part as CreaturePartId, rankIndex(rank), rot);
    return s.buf.w > 1 ? s : null;
  } catch {
    return null;
  }
}

/** A 16 × 16 or 24 × 24 crop around the head of the creature's standing figure (turn order, plates). */
export function enemyFace(defId: string | undefined, size: number, form?: string): FpSprite['buf'] {
  // the far rank's figure is ~65 px tall: its head fills a 16 px chip the way the side view's did
  const id = billboardOf(defId, form);
  const s = renderFpActor(id, { rank: 3, pose: 'idle', tMs: 0, body: enemyBody(PRISTINE)!, ...(form ? { form } : {}), seed: ENEMY_PAINT_SEED });
  const head = fpEnemyAnchor(id, 3, 'head');
  const cx = s.ox + head.right * s.pxPerUnit;
  const cy = s.oy - head.up * s.pxPerUnit + size * 0.08;
  return s.buf.crop(Math.round(cx - size / 2), Math.round(cy - size / 2), size, size);
}

/** Where an ally of the hero (the bone thrall, drawn from behind) stands: close in front, left of the view axis. */
export const ALLY_STANCE = THRALL_STANCE;
