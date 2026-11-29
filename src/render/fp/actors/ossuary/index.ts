// Ossuary enemy billboards for the first-person view (docs/explore/first-person/STYLE.md §6, STYLE RULES v2):
// every frame is generated natively for its rank distance (pxPerUnit = FP_FOCAL / distance): the figures are 3D rigs
// projected with the real perspective of that distance (rig.ts) and painted with vector-ish part painters in design
// units, never resampled bitmaps. Full albedo, key light from the upper left, cast shadows between parts, a cold rim
// on the back-lit edge, 1 px outline (ink near, fogged dark far), a contact shadow at the feet, emissive eyes.
//
//   renderFpActor(id, { rank, pose, tMs, body, form, seed })   pose clips + body damage (state.ts, board #24)
//   fpActorClip(id, pose)                                       clip length and its impact / release moments
//   renderFpEnemy(id, { rank, state, tMs, seed })               legacy states (idle, hit, severed_arm, …)
//   renderFpGib(id, part, rank, rot)                            severed parts for the fx layer, 8 native rotations

import { ArtCache } from '../../../pixel/cache';
import { PAL } from '../../../pixel/palette';
import { EYE_HEIGHT, FP_FOCAL, RANK_DIST, type FpSprite } from '../../types';
import { finish, GlowBuffer, Painter } from './paint';
import { SKELETON_SOLDIER } from './skeleton';
import { ARCHER } from './archer';
import { ACOLYTE } from './acolyte';
import { KNIGHT } from './knight';
import { WARDEN } from './warden';
import { MOTHER } from './ratmother';
import { CHOIR } from './choir';
import { GHOUL } from './ghoul';
import { BONE_RAT_SWARM } from './rats';
import { frameAt } from './figure';
import { bodyKey, eyeOf, isSevered, legacyToActor, type FpActorClip, type FpActorOptions, type FpActorPose, type FpBodyState, type FpLegacyState } from './state';
import { FP_ENEMY_FPS, type FpEnemyDef, type FpEnemyState, type FpGibPart, type FpRank, type FrameCtx } from './types';

export { FP_ENEMY_FPS, FP_ENEMY_STATES, FP_GIB_PARTS, FP_RANKS, type FpEnemyState, type FpGibPart, type FpRank } from './types';
export { FP_ACTOR_POSES, fpBodyFromCombatant, stanceOf, bodyKey, type FpActorClip, type FpActorOptions, type FpActorPose, type FpBodyState, type FpStance } from './state';

/** Enemy ids implemented here (src/data ids). */
export const OSSUARY_ENEMY_IDS = ['skeleton_soldier', 'skeleton_archer', 'ghoul', 'bone_rat_swarm', 'crypt_acolyte', 'grave_knight', 'bone_warden', 'rat_mother', 'choir_of_teeth'] as const;
export type OssuaryEnemyId = (typeof OSSUARY_ENEMY_IDS)[number];

const DEFS: Record<OssuaryEnemyId, FpEnemyDef> = {
  skeleton_soldier: SKELETON_SOLDIER,
  skeleton_archer: ARCHER,
  crypt_acolyte: ACOLYTE,
  grave_knight: KNIGHT,
  bone_warden: WARDEN,
  rat_mother: MOTHER,
  choir_of_teeth: CHOIR,
  ghoul: GHOUL,
  bone_rat_swarm: BONE_RAT_SWARM,
};

/** Standing height of each enemy in world units (helm / hump included; the swarm is its tallest rat). */
export const OSSUARY_ENEMY_HEIGHT = Object.fromEntries(OSSUARY_ENEMY_IDS.map((id) => [id, DEFS[id].height])) as Readonly<Record<OssuaryEnemyId, number>>;

/** What each enemy bleeds (fx BloodKind): the long dead leak black ichor, the living spray red. */
export const OSSUARY_ENEMY_BLOOD = Object.fromEntries(OSSUARY_ENEMY_IDS.map((id) => [id, DEFS[id].blood])) as Readonly<Record<OssuaryEnemyId, 'fresh' | 'undead'>>;

/** Ranks each enemy fills (size-2 bosses stand centred at 2.0 at rank 1). */
export const OSSUARY_ENEMY_SIZE = Object.fromEntries(OSSUARY_ENEMY_IDS.map((id) => [id, DEFS[id].size ?? 1])) as Readonly<Record<OssuaryEnemyId, 1 | 2>>;

export function isOssuaryEnemy(id: string): id is OssuaryEnemyId {
  return (OSSUARY_ENEMY_IDS as readonly string[]).includes(id);
}

/** Distance (world units) a sprite of this enemy at this rank is authored for: size-2 bosses stand at 2.0 at rank 1. */
export function ossuaryEnemyDistance(id: OssuaryEnemyId, rank: FpRank): number {
  return OSSUARY_ENEMY_SIZE[id] === 2 && rank === 0 ? 2 : RANK_DIST[rank];
}

export interface FpEnemyOptions {
  rank: FpRank;
  state: FpEnemyState;
  /** animation time (ms); for `hit`, time since the blow (the clip runs 800 ms and holds) */
  tMs: number;
  /** variation seed (the swarm's rat count and layout); default 0 */
  seed?: number;
}

/** Detail level per rank: rank 1 (nearest) gets teeth, rivets, stitches and sinew; rank 4 only what reads. */
const DETAIL = [3, 2, 1, 0] as const;

/** Frames of a pose's clip for an enemy (1 = static). */
export function fpActorFrames(id: OssuaryEnemyId, pose: FpActorPose): number {
  return DEFS[id].frames(pose);
}

/** Clip timing of a pose: length, whether it loops, the frame the blow lands and the projectile / spell leaves. */
export function fpActorClip(id: OssuaryEnemyId, pose: FpActorPose): FpActorClip {
  const def = DEFS[id];
  const frames = def.frames(pose);
  const ms = (frames * 1000) / FP_ENEMY_FPS;
  const out: FpActorClip = { ms, frames, loop: pose === 'idle' || pose === 'block' };
  const imp = def.impact?.(pose);
  const rel = def.release?.(pose);
  if (imp !== undefined) out.impactMs = (imp * 1000) / FP_ENEMY_FPS;
  if (rel !== undefined) out.releaseMs = (rel * 1000) / FP_ENEMY_FPS;
  return out;
}

/** Legacy: frames per state loop (1 = static). */
export function fpEnemyFrames(id: OssuaryEnemyId, state: FpEnemyState): number {
  return DEFS[id].frames(legacyToActor(state as FpLegacyState).pose);
}

/** Legacy: stepped frame index of a state at time tMs (idle loops, the hit clip holds its last frame). */
export function fpEnemyFrame(id: OssuaryEnemyId, state: FpEnemyState, tMs: number): number {
  const { pose } = legacyToActor(state as FpLegacyState);
  return frameAt(DEFS[id].frames(pose), pose === 'idle', tMs);
}

/** Hit flash per frame (dithered bone white eating in from the rim): 1–2 frames (STYLE RULES v2 §16). */
const HIT_FLASH = [0.6, 0.3, 0, 0, 0, 0, 0, 0];

const cache = new ArtCache<FpSprite>(2048);

/** The legacy state a pose + body reads as (the swarm painter still branches on it). */
function legacyOf(pose: FpActorPose, body: FpBodyState): FpEnemyState {
  if (pose === 'dead' || pose === 'dying') return 'dead';
  if (pose === 'hit') return 'hit';
  if (isSevered(body, 'head')) return 'decapitated';
  if (isSevered(body, 'armL') || isSevered(body, 'armR')) return 'severed_arm';
  if (eyeOf(body, 'eyeL') === 'lost' || eyeOf(body, 'eyeR') === 'lost') return 'eye_gouged';
  return 'idle';
}

function frameCtx(def: FpEnemyDef, rank: FpRank, dist: number, pose: FpActorPose, frame: number, body: FpBodyState, form: string, seed: number): FrameCtx {
  return { state: legacyOf(pose, body), pose, body, form, rank, dist, detail: DETAIL[rank], frame, frames: def.frames(pose), seed };
}

/**
 * The billboard of an Ossuary enemy at a rank distance, in a pose (clip at tMs), with its body damage. Origin
 * (ox, oy) on the floor between the feet; pxPerUnit = FP_FOCAL / ossuaryEnemyDistance(id, rank). Cached per
 * (id, rank, pose, stepped frame, body, form, seed).
 */
export function renderFpActor(id: OssuaryEnemyId, o: FpActorOptions): FpSprite {
  const def = DEFS[id];
  if (!def) throw new Error(`renderFpActor: unknown ossuary enemy ${id}`);
  const frames = def.frames(o.pose);
  // idle loops; block raises the guard once and loops the held guard (registry: free-running time); the rest hold
  const frame = frameAt(frames, o.pose === 'idle' ? true : o.pose === 'block' ? 'guard' : false, o.tMs);
  // only the swarm draws differently per seed: everyone else shares one cel whatever seed the caller passes
  const seed = def.seeded ? o.seed ?? 0 : 0;
  const body = o.body ?? {};
  const form = o.form ?? '';
  const key = `${id}/${o.rank}/${o.pose}/${frame}/${bodyKey(body)}/${form}/${seed}`;
  return cache.get(key, () => {
    const dist = ossuaryEnemyDistance(id, o.rank);
    const ppu = FP_FOCAL / dist;
    const s = ppu / 100;
    const [x0, y0, x1, y1] = def.box;
    const ox = Math.ceil(-x0 * s) + 3;
    const oy = Math.ceil(-y0 * s) + 3;
    const g = new GlowBuffer(Math.ceil((x1 - x0) * s) + 6, Math.ceil((y1 - y0) * s) + 6);
    const p = new Painter(g, ppu, ox, oy, DETAIL[o.rank]);
    def.paint(p, frameCtx(def, o.rank, dist, o.pose, frame, body, form, seed));
    const flash = o.pose === 'hit' || (o.pose === 'dying' && frame < 2) ? HIT_FLASH[frame] ?? 0 : 0;
    const cw = (def.contact ?? (x1 - x0) * 0.3) * s;
    // the shadow lies on the floor: its depth (z radius) seen from the eye height foreshortens to a sliver
    const cd = Math.max(1, (EYE_HEIGHT * FP_FOCAL * (def.size === 2 ? 0.15 : 0.075)) / (dist * dist));
    const out = finish(g, ox, oy, {
      flash,
      // ranks 3–4 outline in the fogged indigo dark (STYLE RULES v2 §11); the cold back-light rim (§12) is night[7]
      // near, a step down at rank 3, gone at rank 4 where it would be a single noisy pixel
      outlineColor: o.rank >= 2 ? PAL.night[1]! : undefined,
      coldRim: def.rim === 0 || o.rank === 3 ? undefined : (def.rim ?? (o.rank === 2 ? PAL.night[6]! : PAL.night[7]!)),
      contact: o.pose === 'dead' || (o.pose === 'dying' && frame >= 8) ? undefined : { cx: 0, rx: cw, ry: Math.min(cd, cw * 0.3) },
    });
    return { buf: out.buf, ox: out.ox, oy: out.oy, pxPerUnit: ppu, emissive: out.emissive };
  });
}

/** Legacy states (idle, hit, severed_arm, decapitated, eye_gouged, dead) on the pose + body API. */
export function renderFpEnemy(id: OssuaryEnemyId, o: FpEnemyOptions): FpSprite {
  const { pose, body } = legacyToActor(o.state as FpLegacyState);
  return renderFpActor(id, { rank: o.rank, pose, tMs: o.tMs, body, seed: o.seed });
}

/**
 * A gib (severed head, arm, leg or jaw) for the fx layer to throw, rotated natively in 45° steps (`rot` 0..7,
 * clockwise), origin at its centre of mass, pxPerUnit = FP_FOCAL / RANK_DIST[rank].
 */
export function renderFpGib(id: OssuaryEnemyId, part: FpGibPart, rank: FpRank, rot: number): FpSprite {
  const def = DEFS[id];
  if (!def) throw new Error(`renderFpGib: unknown ossuary enemy ${id}`);
  const r = ((Math.round(rot) % 8) + 8) % 8;
  const key = `gib/${id}/${part}/${rank}/${r}`;
  return cache.get(key, () => {
    const dist = RANK_DIST[rank];
    const ppu = FP_FOCAL / dist;
    const s = ppu / 100;
    const half = Math.ceil(def.gibBox * s) + 3;
    const g = new GlowBuffer(half * 2, half * 2);
    const p = new Painter(g, ppu, half, half, DETAIL[rank]);
    p.push({ angle: (r * Math.PI) / 4 });
    def.paintGib(p, part, frameCtx(def, rank, dist, 'dead', 0, {}, '', 0));
    p.pop();
    const out = finish(g, half, half, { outlineColor: rank >= 2 ? PAL.night[1]! : undefined });
    return { buf: out.buf, ox: out.ox, oy: out.oy, pxPerUnit: ppu, emissive: out.emissive };
  });
}

/** Design-space box (x0, y0, x1, y1; 1/100 world unit, origin at the feet) that holds every pose of an enemy. */
export function ossuaryEnemyBox(id: OssuaryEnemyId): readonly [number, number, number, number] {
  return DEFS[id].box;
}

/** Half size (design units) of an enemy's gib box. */
export function ossuaryGibBox(id: OssuaryEnemyId): number {
  return DEFS[id].gibBox;
}

/** Gib parts an enemy can throw. */
export function fpGibParts(id: OssuaryEnemyId): readonly FpGibPart[] {
  return DEFS[id].gibs ?? ['head', 'arm'];
}

/**
 * Palette colours the emissive masks use (informational; the per-pixel truth is `FpSprite.emissive`): the
 * skeletons' ghost-teal eyes, the ghoul's cold milky glint, the rats' ember-red eyes, marrow-light and embers.
 */
export const OSSUARY_EMISSIVE: readonly number[] = [PAL.teal[7]!, PAL.teal[6]!, PAL.teal[5]!, PAL.teal[4]!, PAL.teal[3]!, PAL.steel[8]!, PAL.blood[7]!, PAL.blood[5]!];
