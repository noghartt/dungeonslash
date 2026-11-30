/**
 * Enemy billboards for the game's first-person fight, by SIM creature.
 *
 * ADAPTER over the registry of fp/actors (`renderFpActor(id, { rank, pose, tMs, body, form })`, `fpActorClip`,
 * `fpBodyFromCombatant`, anchors, gibs): the battle scene asks for "this combatant, at this battle rank, in this
 * pose, as wounded as the fight presents it", in the sim's terms (rank 1..4, sim part ids, the combatant's own
 * parts / eyes / statuses). Which creature has art of its own and which borrows a billboard is the registry's
 * business.
 */
import type { CreaturePartId, EyeId, EyeState, GoreLevel } from '../../../data/ids';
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
import { poseFrame, poseTiming, type V2PoseState } from '../../v2/clips';
import { v2ActorCel, v2ActorDef, v2ActorReady, v2ActorSprite, v2ActorWhole, v2CelParts, v2PartCode } from '../../v2/cels';
import { v2Active } from '../../v2/store';
import type { V2ActorDef, V2Rank } from '../../v2/types';
import { hasPart, paintWounds, partGib, severParts, type WoundMark } from './v2-wounds';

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

// ---- assets v2 (ADR 0036): the pack's actor of a creature, when the player chose v2 and it is decoded -------------

/**
 * The pack folder a creature AT A RANK is drawn from now, or undefined (the legacy billboard draws it). The answer
 * is per rank because the sprite is: a rank the pack has no (whole) sheet for is legacy in everything — sprite,
 * clip timings, height and anchors together, never a legacy figure moving to v2 timings. Without `rank` (1..4)
 * the creature must be v2 at every rank, so the answer holds wherever it stands.
 *
 * A boss form looks for a folder of its own (`<creature>_<form>`); a form the legacy art draws as another figure
 * is never stood in for by the base creature's sheets.
 */
export function v2ActorOf(defId: string | undefined, form?: string, rank?: number): string | undefined {
  if (!defId || !v2Active()) return undefined;
  let id = defId;
  if (form) {
    const own = `${defId}_${form}`;
    if (v2ActorDef(own)) id = own;
    else if (isFpEnemy(own)) return undefined;
  }
  return (rank === undefined ? v2ActorWhole(id) : v2ActorReady(id, rankIndex(rank) as V2Rank)) ? id : undefined;
}

/** HP share under which a body shows its wounded idle (`idle_wounded`, if the pack has the row). */
const V2_WOUNDED_AT = 0.4;

function v2PoseState(body: FpBodyState | undefined): V2PoseState {
  return { wounded: (body?.hpFrac ?? 1) < V2_WOUNDED_AT, headless: body?.parts?.head === 'severed' };
}

/** What the fight did to a body, as marks for the engine to paint on a v2 cel (the gore setting decides how). */
function v2Marks(def: V2ActorDef, legacyId: FpEnemyId, rank: FpRank, body: FpBodyState, cut: ReadonlySet<string> = NONE): WoundMark[] {
  const marks: WoundMark[] = [];
  const k = def.heightUnits / Math.max(0.1, fpEnemyHeight(legacyId));
  const at = (part: CreaturePartId): { right: number; up: number } => {
    const a = fpEnemyAnchor(legacyId, rank, part);
    return { right: a.right * k, up: a.up * k };
  };
  for (const [part, cond] of Object.entries(body.parts ?? {}) as [CreaturePartId, PartCondition][]) {
    // (a part that was cut out of the cel has its stump painted along the cut)
    if (cond === 'ok' || cut.has(part)) continue;
    marks.push({ ...at(part), kind: cond === 'severed' ? 'stump' : 'mangled' });
  }
  // cuts gather on the trunk as the whole body's hit points go
  const cuts = Math.min(4, Math.floor((1 - (body.hpFrac ?? 1)) * 5));
  const torso = at('torso');
  const SPOTS: readonly (readonly [number, number])[] = [[-0.06, 0.03], [0.07, -0.05], [0.01, -0.12], [-0.04, 0.1]];
  for (let i = 0; i < cuts; i++) marks.push({ right: torso.right + SPOTS[i]![0] * def.heightUnits, up: torso.up + SPOTS[i]![1] * def.heightUnits, kind: 'cut' });
  return marks;
}

const NONE: ReadonlySet<string> = new Set();

function v2Sprite(vid: string, legacyId: FpEnemyId, rank: FpRank, o: EnemySpriteOptions, body: FpBodyState | undefined): FpSprite | null {
  const def = v2ActorDef(vid);
  if (!def) return null;
  let sprite = v2ActorSprite(vid, rank as V2Rank, poseFrame(def, o.pose, o.tMs, v2PoseState(body)));
  if (!sprite || !body) return sprite;
  const gore = o.gore ?? 'full';
  const blood = fpEnemyBlood(legacyId);
  // limb loss: a rank with a body-part mask loses the severed parts for real — cut out of this cel, the stump
  // painted along the cut (at every gore setting: a missing sword arm is information, how wet it looks is not)
  let cut = NONE;
  const parts = v2CelParts(sprite);
  if (parts) {
    const codes: number[] = [];
    for (const [part, cond] of Object.entries(body.parts ?? {}) as [CreaturePartId, PartCondition][]) {
      const code = cond === 'severed' ? v2PartCode(part) : 0;
      if (code > 0 && hasPart(parts, code)) {
        codes.push(code);
        if (cut === NONE) cut = new Set();
        (cut as Set<string>).add(part);
      }
    }
    if (codes.length > 0) sprite = severParts(sprite, parts, codes, { gore, blood, seed: ENEMY_PAINT_SEED + 1 });
  }
  const marks = v2Marks(def, legacyId, rank, body, cut);
  if (marks.length === 0) return sprite;
  return paintWounds(sprite, marks, { gore, blood, bleeding: body.bleed === true, loose: o.pose === 'dying' || o.pose === 'dead', seed: ENEMY_PAINT_SEED + 1 });
}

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
  /**
   * The player's gore setting (default full). The procedural actors draw their wounds as part of the figure; on
   * a v2 billboard the engine paints them on top, and this decides how much (ADR 0036).
   */
  gore?: GoreLevel;
}

export function enemySprite(defId: string | undefined, o: EnemySpriteOptions): FpSprite {
  const body = enemyBody(o.body);
  // assets v2: the pack's sheet of this creature at this rank, with the engine's gore on top; else the legacy art
  const vid = v2ActorOf(defId, o.form, o.rank);
  if (vid) {
    const v = v2Sprite(vid, billboardOf(defId, o.form), rankIndex(o.rank), o, body);
    if (v) return v;
  }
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

/**
 * Clip timing of a pose. `rank` (1..4): where the creature stands — the art of THAT rank times the clip (a v2
 * sheet's own fps and impact frame, or the legacy billboard's when the pack has no sheet for the rank). Without
 * it the answer is v2 only when every rank is.
 */
export function enemyClip(defId: string | undefined, pose: EnemyPose, form?: string, rank?: number): EnemyClip {
  // assets v2: the timeline follows the sheet that will be shown (frames at its own fps, its impact frame)
  const vid = v2ActorOf(defId, form, rank);
  const def = vid ? v2ActorDef(vid) : undefined;
  if (def) return poseTiming(def, pose);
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
export function enemyHeight(defId: string | undefined, form?: string, rank?: number): number {
  const vid = v2ActorOf(defId, form, rank);
  const def = vid ? v2ActorDef(vid) : undefined;
  if (def) return def.heightUnits;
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
  const id = billboardOf(defId, form);
  const a = fpEnemyAnchor(id, rankIndex(rank), (part ?? 'torso') as CreaturePartId);
  // a v2 figure (at this rank) has the registry's proportions at its own height
  const vid = v2ActorOf(defId, form, rank);
  const def = vid ? v2ActorDef(vid) : undefined;
  if (!def) return a;
  const k = def.heightUnits / Math.max(0.1, fpEnemyHeight(id));
  return { right: a.right * k, up: a.up * k };
}

/**
 * A severed part to throw (origin at its centre), or null when the creature has no such gib. assets v2: a rank
 * with a body-part mask throws the part as it is painted on its own sheet (the pixels the engine cuts out of the
 * standing figure, `partGib`); else the legacy gib of the creature.
 */
export function enemyGib(defId: string | undefined, part: string, rank: number, rot: number, form?: string, gore: GoreLevel = 'full'): FpSprite | null {
  const vid = v2ActorOf(defId, form, rank);
  if (vid) {
    const cel = v2ActorCel(vid, rankIndex(rank) as V2Rank, 'idle', 0);
    const parts = cel ? v2CelParts(cel) : undefined;
    const piece = cel && parts ? partGib(cel, parts, v2PartCode(part), rot, { gore, blood: fpEnemyBlood(billboardOf(defId, form)) }) : null;
    if (piece) return piece;
  }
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
  const s = enemySprite(defId, { rank: 4, pose: 'idle', tMs: 0, body: PRISTINE, ...(form ? { form } : {}) });
  const head = partAnchor(defId, 4, 'head', form);
  const cx = s.ox + head.right * s.pxPerUnit;
  const cy = s.oy - head.up * s.pxPerUnit + size * 0.08;
  return s.buf.crop(Math.round(cx - size / 2), Math.round(cy - size / 2), size, size);
}

/** Where an ally of the hero (the bone thrall, drawn from behind) stands: close in front, left of the view axis. */
export const ALLY_STANCE = THRALL_STANCE;
