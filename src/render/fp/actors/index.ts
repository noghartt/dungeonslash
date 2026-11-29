// First-person enemy billboards of every biome behind one door (STYLE.md §6, STYLE RULES v2). Owner: actors-3
// (registry); the biome modules (./ossuary, ./cathedral, ./abbey, ./extra) own their creatures.
//
//   import { renderFpActor, fpActorClip, fpBodyFromCombatant, fpBodyReduce } from '../actors';
//   let body = fpBodyFromCombatant(combatant);                           // pure, from sim parts / statuses
//   body = fpBodyReduce(body, ev);                                       // per CombatEvent of that target
//   const sprite = renderFpActor('fishman', { rank: 1, pose: 'attack', tMs, body });   // origin at the feet
//   const { impactMs } = fpActorClip('fishman', 'attack');
//
// Legacy door (kept): renderFpEnemy(id, { rank, state, tMs }) with the six old states, and the integration
// adapter renderFpEnemy(id, { rank, anim, tMs, look }). Rank 0..3 = battle rank 1..4 (RANK_DIST). A size-2 boss
// at rank 0 is authored for distance 2.0 (`fpEnemyDistance`). Every CreatureId of src/data/ids.ts resolves: ids no
// shard has drawn yet borrow the nearest billboard (FP_ENEMY_STAND_IN) until they land.

import type { CreatureId, CreaturePartId, EyeId, EyeState, StatusId } from '../../../data/ids';
import { CREATURES } from '../../../data/ids';
import type { PartCondition } from '../../../sim/types';
import { FP_FOCAL, RANK_DIST, type FpSprite } from '../types';
import { fpActorToLegacy, fpLegacyToActor, type FpActorClip, type FpActorOptions, type FpActorPose, type FpBodyState, type FpLegacyState, type FpRank } from './look';
import * as cathedral from './cathedral';
import * as ossuary from './ossuary';
import * as abbey from './abbey';
import * as extra from './extra';

export * from './look';

// ---- legacy types (kept for existing callers) -------------------------------------------------------------------

export type FpEnemyState = FpLegacyState;
export const FP_ENEMY_STATES: readonly FpEnemyState[] = ['idle', 'hit', 'severed_arm', 'decapitated', 'eye_gouged', 'dead'];
export type FpGibPart = 'head' | 'arm';

type OssuaryId = ossuary.OssuaryEnemyId;
type CathedralId = cathedral.EnemyId;
type AbbeyId = abbey.AbbeyEnemyId;
type ExtraId = extra.ExtraCreatureFpId;

/** Every id with a billboard of its own (bosses' extra forms included, e.g. vicar_sanguis_beast). */
export type FpEnemyId = OssuaryId | CathedralId | AbbeyId | ExtraId;

const OSSUARY_IDS: readonly string[] = ossuary.OSSUARY_ENEMY_IDS;
const CATHEDRAL_IDS: readonly string[] = cathedral.enemyIds;
const ABBEY_IDS: readonly string[] = abbey.ABBEY_ENEMY_IDS;
const EXTRA_IDS: readonly string[] = extra.EXTRA_FP_IDS;

/** Every enemy id with a first-person billboard drawn by its shard. */
export const FP_ENEMY_IDS: readonly FpEnemyId[] = [...OSSUARY_IDS, ...CATHEDRAL_IDS, ...ABBEY_IDS, ...EXTRA_IDS] as FpEnemyId[];

/**
 * Stand-ins for sim creatures no shard has drawn yet: the nearest billboard by body plan and tag. Shrinks as
 * the shards land their creatures (a drawn id always wins over its stand-in).
 */
export const FP_ENEMY_STAND_IN: Readonly<Partial<Record<CreatureId, FpEnemyId>>> = {
  // every creature of the three biomes and the extras is drawn by its shard now; the table stays as the fallback
  // mechanism for ids added to src/data/ids.ts before their art lands
};

const has = (list: readonly string[], id: string) => list.includes(id);

/** The billboard id that draws a creature id (itself, or its stand-in). */
export function fpBillboardOf(id: string): FpEnemyId {
  if (has(FP_ENEMY_IDS as readonly string[], id)) return id as FpEnemyId;
  const s = FP_ENEMY_STAND_IN[id as CreatureId];
  if (s && has(FP_ENEMY_IDS as readonly string[], s)) return s;
  throw new Error(`fp actors: unknown creature "${id}"`);
}

/** Any sim creature id (or a drawn billboard id such as vicar_sanguis_beast) has a billboard. */
export function isFpEnemy(id: string): id is FpEnemyId {
  return has(FP_ENEMY_IDS as readonly string[], id) || (has(CREATURES, id) && !!FP_ENEMY_STAND_IN[id as CreatureId]);
}

/** Every sim creature that resolves (drawn or stand-in). */
export const FP_CREATURE_IDS: readonly CreatureId[] = CREATURES.filter((id) => isFpEnemy(id));

// ---- modules -----------------------------------------------------------------------------------------------------

function legacyRender(id: FpEnemyId, rank: FpRank, state: FpLegacyState, tMs: number, seed?: number): FpSprite {
  if (has(OSSUARY_IDS, id)) return ossuary.renderFpEnemy(id as OssuaryId, { rank, state, tMs, seed });
  if (has(CATHEDRAL_IDS, id)) return cathedral.renderFpEnemy(id as CathedralId, { rank, state, tMs, seed });
  if (has(ABBEY_IDS, id)) return abbey.renderFpEnemy(id as AbbeyId, { rank, state, tMs, seed });
  if (has(EXTRA_IDS, id)) return extra.renderFpEnemy(id as ExtraId, { rank, state, tMs, seed });
  throw new Error(`renderFpEnemy: unknown enemy "${String(id)}"`);
}

/**
 * The billboard of a creature in a pose and body state, at a rank distance (origin on the floor between the
 * feet, pxPerUnit = FP_FOCAL / fpEnemyDistance). `form` picks a boss phase (vicar_sanguis 'beast', bleeding_saint
 * 'unbound', red_bride 'unveiled' | 'feast', bone_warden 'unbound', rat_mother 'ravenous', choir 'chorus' |
 * 'crescendo').
 */
export function renderFpActor(id: FpEnemyId | CreatureId, o: FpActorOptions): FpSprite {
  const bid = fpBillboardOf(id);
  if (has(ABBEY_IDS, bid)) return abbey.renderFpActor(bid as AbbeyId, o);
  if (has(EXTRA_IDS, bid)) return extra.renderFpActor(bid as ExtraId, o);
  if (has(OSSUARY_IDS, bid)) return ossuary.renderFpActor(bid as OssuaryId, o);
  return cathedral.renderFpActor(bid as CathedralId, o as cathedral.ActorOptions);
}

/** Clip timing of a pose for a creature (length, impact, release, frames). */
export function fpActorClip(id: FpEnemyId | CreatureId, pose: FpActorPose, form?: string): FpActorClip {
  const bid = fpBillboardOf(id);
  if (has(ABBEY_IDS, bid)) return abbey.fpActorClip(bid as AbbeyId, pose);
  if (has(EXTRA_IDS, bid)) return extra.fpActorClip(bid as ExtraId, pose);
  if (has(OSSUARY_IDS, bid)) return ossuary.fpActorClip(bid as OssuaryId, pose);
  const c = cathedral.fpActorClip(bid as CathedralId, pose, form ?? '');
  const out: FpActorClip = { ms: c.ms, frames: c.n, loop: c.loop };
  if (c.impactMs !== undefined) {
    out.impactMs = c.impactMs;
    if (pose === 'cast') out.releaseMs = c.impactMs;
  }
  return out;
}

// ---- integration adapter (board #27) --------------------------------------------------------------------------

/** What the battle scene knows of a presented combatant (board #27). */
export interface FpEnemyLook {
  parts: Partial<Record<CreaturePartId, 'ok' | 'hurt' | 'mangled' | 'severed'>>;
  eyes?: Partial<Record<EyeId, EyeState>>;
  statuses?: StatusId[];
  hpFrac?: number;
  elite?: boolean;
  phase?: number;
  /** boss phase form */
  form?: string;
  jaw?: boolean;
  pulped?: boolean;
}

export type FpEnemyAnim = FpActorPose | 'defend';

/** Legacy options (`state`) or the adapter (`anim` + `look`). */
export type FpEnemyOptions =
  | { rank: FpRank; state: FpEnemyState; tMs: number; seed?: number }
  | { rank: FpRank; anim: FpEnemyAnim; tMs: number; look?: FpEnemyLook; seed?: number };

/** FpEnemyLook → FpBodyState ('hurt' parts become hp cuts; statuses bleed / burn). */
export function fpBodyFromLook(look: FpEnemyLook | undefined): FpBodyState | undefined {
  if (!look) return undefined;
  const parts: Partial<Record<CreaturePartId, PartCondition>> = {};
  let hurt = 0;
  for (const [k, v] of Object.entries(look.parts)) {
    if (v === 'mangled' || v === 'severed') parts[k as CreaturePartId] = v;
    if (v === 'hurt') hurt++;
  }
  const body: FpBodyState = { parts };
  if (look.eyes) body.eyes = { ...look.eyes };
  if (look.statuses?.includes('bleed')) body.bleed = true;
  if (look.statuses?.includes('burn')) body.burn = 0.5;
  const hp = look.hpFrac ?? (hurt ? Math.max(0.2, 1 - hurt * 0.2) : undefined);
  if (hp !== undefined) body.hpFrac = hp;
  if (look.jaw) body.jaw = true;
  if (look.pulped) body.pulped = true;
  return body;
}

/** The billboard of an enemy (legacy `state`, or `anim` + `look` from the battle scene). */
export function renderFpEnemy(id: FpEnemyId | CreatureId, o: FpEnemyOptions): FpSprite {
  if ('state' in o) {
    const bid = fpBillboardOf(id);
    if (has(OSSUARY_IDS, bid) || has(CATHEDRAL_IDS, bid)) return legacyRender(bid, o.rank, o.state, o.tMs, o.seed);
    const { pose, body } = fpLegacyToActor(o.state);
    return renderFpActor(bid, { rank: o.rank, pose, tMs: o.tMs, body, seed: o.seed });
  }
  const pose: FpActorPose = o.anim === 'defend' ? 'block' : o.anim;
  return renderFpActor(id, { rank: o.rank, pose, tMs: o.tMs, body: fpBodyFromLook(o.look), seed: o.seed, form: o.look?.form });
}


/** Clip of an anim for the battle timeline (board #27). */
export function fpEnemyClip(id: FpEnemyId | CreatureId, anim: FpEnemyAnim, form?: string): { ms: number; impactMs: number; loop: boolean } {
  const pose: FpActorPose = anim === 'defend' ? 'block' : anim;
  const c = fpActorClip(id, pose, form);
  return { ms: c.ms, impactMs: c.impactMs ?? c.releaseMs ?? Math.round(c.ms / 2), loop: c.loop ?? (pose === 'idle' || pose === 'block') };
}

// ---- gibs ---------------------------------------------------------------------------------------------------------

/** A severed part for the fx layer to throw (origin at its centre), rotated in 45° steps (`rot` 0..7). */
export function renderFpGib(id: FpEnemyId | CreatureId, part: FpGibPart | CreaturePartId | 'leg' | 'jaw', rank: FpRank, rot = 0): FpSprite {
  const bid = fpBillboardOf(id);
  if (has(ABBEY_IDS, bid)) return abbey.renderFpGib(bid as AbbeyId, part, rank, rot);
  if (has(EXTRA_IDS, bid)) return extra.renderFpGib(bid as ExtraId, part, rank, rot);
  const kind = part === 'head' || part === 'extraHead' ? 'head' : part === 'maw' || part === 'jaw' ? 'jaw' : /^(leg|hind)/.test(part) || part === 'leg' ? 'leg' : 'arm';
  if (has(OSSUARY_IDS, bid)) {
    const parts = ossuary.fpGibParts(bid as OssuaryId);
    const k = (parts as readonly string[]).includes(kind) ? kind : kind === 'jaw' ? 'head' : parts.includes('arm') ? 'arm' : parts[0]!;
    return ossuary.renderFpGib(bid as OssuaryId, k as ossuary.FpGibPart, rank, rot);
  }
  return cathedral.renderFpGibPart(bid as CathedralId, kind === 'jaw' ? 'head' : kind, rank, rot);
}

// ---- sizes, anchors, blood ------------------------------------------------------------------------------------------

/** Standing height in world units (plates and damage numbers anchor on it). */
export function fpEnemyHeight(id: FpEnemyId | CreatureId): number {
  const bid = fpBillboardOf(id);
  if (has(OSSUARY_IDS, bid)) return ossuary.OSSUARY_ENEMY_HEIGHT[bid as OssuaryId];
  if (has(CATHEDRAL_IDS, bid)) return cathedral.enemyHeights[bid as CathedralId];
  if (has(ABBEY_IDS, bid)) return abbey.ABBEY_ENEMY_HEIGHT[bid as AbbeyId];
  return extra.EXTRA_FP_HEIGHT[bid as ExtraId];
}

/** What the enemy bleeds (fx `BloodKind`): the long dead and the drowned leak dark ichor, the living spray red. */
export function fpEnemyBlood(id: FpEnemyId | CreatureId): 'fresh' | 'undead' {
  const bid = fpBillboardOf(id);
  if (has(ABBEY_IDS, bid)) return abbey.abbeyBlood(bid as AbbeyId);
  if (has(EXTRA_IDS, bid)) return extra.extraBlood(bid as ExtraId);
  if (has(OSSUARY_IDS, bid)) return ossuary.OSSUARY_ENEMY_BLOOD[bid as OssuaryId];
  return cathedral.fpActorBlood(bid as CathedralId);
}

/**
 * Size-2 bosses stand centred at 2.0 and their rank-0 sprite is authored for that distance (bone_warden,
 * rat_mother, choir_of_teeth, vicar_sanguis_beast, bleeding_saint, tidebound_abbess). `form: 'beast'` makes the
 * vicar size 2.
 */
export function fpEnemyDistance(id: FpEnemyId | CreatureId, rank: FpRank, form?: string): number {
  const bid = fpBillboardOf(id);
  if (has(ABBEY_IDS, bid)) return abbey.abbeyDistance(abbey.abbeyDef(bid as AbbeyId), rank);
  if (has(EXTRA_IDS, bid)) return RANK_DIST[rank];
  if (has(OSSUARY_IDS, bid)) return ossuary.ossuaryEnemyDistance(bid as OssuaryId, rank);
  return cathedral.fpActorDistance(bid === 'vicar_sanguis' && form === 'beast' ? 'vicar_sanguis_beast' : (bid as CathedralId), rank);
}

/** Sprite pixels per world unit of `renderFpEnemy(id, { rank })`. */
export function fpEnemyPxPerUnit(id: FpEnemyId | CreatureId, rank: FpRank, form?: string): number {
  return FP_FOCAL / fpEnemyDistance(id, rank, form);
}

/**
 * Where a part is on the standing figure (world units from the feet: `right` + = screen right, `up`), for blood
 * spawns and damage numbers. Humanoid proportions scaled by the creature's height; non-humanoid parts map to the
 * nearest humanoid one (tail low behind, wings at the shoulders, maw / core at the chest).
 */
export function fpEnemyAnchor(id: FpEnemyId | CreatureId, _rank: FpRank, part: CreaturePartId): { right: number; up: number } {
  const h = fpEnemyHeight(id);
  const A: Partial<Record<CreaturePartId, readonly [number, number]>> = {
    head: [0, 0.92],
    extraHead: [0.12, 0.9],
    maw: [0, 0.8],
    torso: [0, 0.66],
    core: [0, 0.6],
    mass: [0, 0.45],
    armR: [-0.16, 0.6],
    armL: [0.16, 0.6],
    extraArmR: [-0.2, 0.5],
    extraArmL: [0.2, 0.5],
    foreR: [-0.14, 0.3],
    foreL: [0.14, 0.3],
    legR: [-0.07, 0.25],
    legL: [0.07, 0.25],
    hindR: [-0.12, 0.25],
    hindL: [0.12, 0.25],
    wingR: [-0.3, 0.75],
    wingL: [0.3, 0.75],
    tail: [0.2, 0.15],
    tentacle: [0.15, 0.3],
  };
  const [r, u] = A[part] ?? [0, 0.6];
  // the creature's right is the screen's left
  return { right: r * h * 1.1, up: u * h };
}

/** Legacy re-export of the pose → state mapping for callers that only know the six states. */
export { fpActorToLegacy, fpLegacyToActor };
