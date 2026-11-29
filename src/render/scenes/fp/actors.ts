/**
 * Enemy billboards for the game's first-person fight, by SIM creature.
 *
 * ADAPTER. The battle scene asks for "this combatant, at this rank, in this pose, with these wounds"; behind it
 * sits the registry of fp/actors. Today that is the legacy `renderFpEnemy(id, { rank, state })` (six states, seven
 * creatures): poses and wounds are folded onto those states and creatures without a billboard borrow the nearest
 * one. When the registry's `renderFpActor(id, { rank, pose, tMs, body })` lands (board #24 / #32) only the bodies
 * of `enemySprite`, `enemyClip` and `billboardOf` change.
 */
import type { CreaturePartId, PartRole } from '../../../data/ids';
import type { PartCondition } from '../../../sim/types';
import { FP_FOCAL, RANK_DIST, type FpSprite } from '../../fp/types';
import { fpEnemyBlood, fpEnemyDistance, fpEnemyHeight, isFpEnemy, renderFpEnemy, renderFpGib, type FpEnemyId, type FpEnemyState, type FpRank } from '../../fp/actors';

export type EnemyPose = 'idle' | 'attack' | 'cast' | 'hit' | 'block' | 'dodge' | 'dying' | 'dead';

/** What the scene knows about a body, straight from the presented combatant. */
export interface EnemyBody {
  parts: readonly { id: CreaturePartId; role: PartRole; condition: PartCondition; hp: number; maxHp: number }[];
  eyes?: Partial<Record<string, string>>;
  statuses?: readonly string[];
  hpFrac: number;
  /** boss form index (combatant.phase + 1; 0 = first form) */
  form?: number;
  elite?: boolean;
}

/** Creatures that have no first-person billboard yet stand in as the nearest one that has. */
const STAND_IN: Record<string, FpEnemyId> = {
  skeleton_archer: 'skeleton_soldier',
  crypt_acolyte: 'blood_cultist',
  grave_knight: 'executioner',
  bone_warden: 'executioner',
  rat_mother: 'bone_rat_swarm',
  choir_of_teeth: 'ghoul',
  flagellant_zealot: 'blood_cultist',
  beast_hound: 'ghoul',
  crimson_priest: 'blood_cultist',
  vampire_thrall: 'ghoul',
  bleeding_saint: 'vicar_sanguis',
  red_bride: 'vicar_sanguis',
  drowned_monk: 'blood_cultist',
  fishman: 'ghoul',
  eel_horror: 'bone_rat_swarm',
  abyssal_priest: 'blood_cultist',
  tidebound_abbess: 'vicar_sanguis',
  mimic: 'ghoul',
  summoned_bone_thrall: 'skeleton_soldier',
};

/** The billboard a creature is drawn with. */
export function billboardOf(defId: string | undefined, form = 0): FpEnemyId {
  if (defId === 'vicar_sanguis' && form >= 1) return 'vicar_sanguis_beast';
  if (defId && isFpEnemy(defId)) return defId;
  return (defId && STAND_IN[defId]) || 'skeleton_soldier';
}

const rankIndex = (rank: number): FpRank => Math.max(0, Math.min(3, Math.round(rank) - 1)) as FpRank;

function legacyState(pose: EnemyPose, body: EnemyBody | undefined): FpEnemyState {
  if (pose === 'dead') return 'dead';
  if (pose === 'hit') return 'hit';
  if (body) {
    if (body.parts.some((p) => p.role === 'head' && p.condition === 'severed')) return 'decapitated';
    if (body.parts.some((p) => p.role === 'arm' && p.condition === 'severed')) return 'severed_arm';
    if (body.eyes && Object.values(body.eyes).some((e) => e === 'lost')) return 'eye_gouged';
  }
  return 'idle';
}

export interface EnemySpriteOptions {
  /** battle rank 1..4 */
  rank: number;
  pose: EnemyPose;
  /** ms since the pose began (idle: ambient time) */
  tMs: number;
  body?: EnemyBody;
  seed?: number;
}

export function enemySprite(defId: string | undefined, o: EnemySpriteOptions): FpSprite {
  const id = billboardOf(defId, o.body?.form);
  const state = o.pose === 'dying' ? (o.tMs < 260 ? 'hit' : 'dead') : legacyState(o.pose, o.body);
  return renderFpEnemy(id, { rank: rankIndex(o.rank), state, tMs: o.tMs, seed: o.seed ?? 0 });
}

export interface EnemyClip {
  ms: number;
  /** ms to the blow / release (0: none) */
  impactMs: number;
}

const CLIPS: Record<EnemyPose, EnemyClip> = {
  idle: { ms: 1200, impactMs: 0 },
  attack: { ms: 760, impactMs: 380 },
  cast: { ms: 900, impactMs: 540 },
  hit: { ms: 420, impactMs: 0 },
  block: { ms: 480, impactMs: 160 },
  dodge: { ms: 420, impactMs: 0 },
  dying: { ms: 800, impactMs: 260 },
  dead: { ms: 0, impactMs: 0 },
};

export function enemyClip(_defId: string | undefined, pose: EnemyPose): EnemyClip {
  return CLIPS[pose];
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
export function enemyHeight(defId: string | undefined, form = 0): number {
  return fpEnemyHeight(billboardOf(defId, form));
}

/** Distance the billboard of a rank is authored for (size-2 bosses stand nearer than their rank says). */
export function enemyDistance(defId: string | undefined, rank: number, form = 0): number {
  return fpEnemyDistance(billboardOf(defId, form), rankIndex(rank));
}

/** Does the creature stand on the hall's axis (a size-2 boss fills the frame) instead of its rank's lane? */
export function enemyCentred(defId: string | undefined, rank: number, form = 0): boolean {
  return enemyDistance(defId, rank, form) !== RANK_DIST[rankIndex(rank)];
}

export function enemyBlood(defId: string | undefined, tags: readonly string[] = []): 'fresh' | 'undead' {
  if (defId && isFpEnemy(defId)) return fpEnemyBlood(defId);
  if (defId === 'ghoul' || defId === 'vampire_thrall') return 'fresh';
  return tags.includes('undead') || tags.includes('construct') ? 'undead' : 'fresh';
}

/** Sprite pixels per world unit at a rank. */
export function enemyPxPerUnit(defId: string | undefined, rank: number, form = 0): number {
  return FP_FOCAL / enemyDistance(defId, rank, form);
}

/**
 * Where a body part is on the standing figure, from the feet: `right` in world units (+ = the viewer's right) and
 * `up` as a fraction of the standing height. Blood leaves from there, numbers pop there.
 */
export function partAnchor(part: { id: string; role: PartRole } | undefined, height: number): { right: number; up: number } {
  if (!part) return { right: 0, up: 0.62 };
  const left = /L$|Left|_l$/.test(part.id);
  const side = left ? 1 : /R$|Right|_r$/.test(part.id) ? -1 : 0; // the creature faces us: its left is our right
  switch (part.role) {
    case 'head':
      return { right: 0, up: 0.9 };
    case 'torso':
    case 'mass':
      return { right: 0, up: 0.6 };
    case 'arm':
      return { right: side * 0.24 * height, up: 0.66 };
    case 'leg':
      return { right: side * 0.1 * height, up: 0.24 };
    case 'tail':
      return { right: 0.2 * height, up: 0.2 };
    case 'wing':
      return { right: side * 0.34 * height, up: 0.8 };
    default:
      return { right: 0, up: 0.5 };
  }
}

/** A severed part to throw (origin at its centre), or null when the creature has no such gib. */
export function enemyGib(defId: string | undefined, part: { role: PartRole } | undefined, rank: number, rot: number, form = 0): FpSprite | null {
  const role = part?.role;
  if (role !== 'head' && role !== 'arm') return null;
  try {
    return renderFpGib(billboardOf(defId, form), role, rankIndex(rank), rot);
  } catch {
    return null;
  }
}

/** A 16 × 16 or 24 × 24 crop around the head of the creature's standing figure (turn order, plates). */
export function enemyFace(defId: string | undefined, size: number, form = 0): FpSprite['buf'] {
  // the far rank's figure is ~65 px tall: its head fills a 16 px chip the way the side view's did
  const id = billboardOf(defId, form);
  const s = renderFpEnemy(id, { rank: 3, state: 'idle', tMs: 0, seed: 0 });
  const h = fpEnemyHeight(id) * s.pxPerUnit;
  const cx = s.ox;
  const cy = Math.round(s.oy - h * 0.88);
  return s.buf.crop(Math.round(cx - size / 2), Math.round(cy - size / 2), size, size);
}
