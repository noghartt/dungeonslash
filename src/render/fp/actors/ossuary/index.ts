// Ossuary enemy billboards for the first-person view (docs/explore/first-person/STYLE.md §6): skeleton_soldier,
// ghoul, bone_rat_swarm. Every frame is generated natively for each rank distance (pxPerUnit =
// RANK_PX_PER_UNIT[rank]): the figures are vector-ish part painters in design units, never resampled bitmaps.
// Full albedo, light from the upper left, 1 px ink outline, emissive eyes in `FpSprite.emissive`.

import { ArtCache } from '../../../pixel/cache';
import { PAL } from '../../../pixel/palette';
import { RANK_PX_PER_UNIT, type FpSprite } from '../../types';
import { finish, GlowBuffer, Painter } from './paint';
import { SKELETON_SOLDIER } from './skeleton';
import { GHOUL } from './ghoul';
import { BONE_RAT_SWARM } from './rats';
import { FP_ENEMY_FPS, type FpEnemyDef, type FpEnemyState, type FpGibPart, type FpRank, type FrameCtx } from './types';

export { FP_ENEMY_FPS, FP_ENEMY_STATES, FP_RANKS, type FpEnemyState, type FpGibPart, type FpRank } from './types';

/** Enemy ids implemented here (src/data ids). */
export const OSSUARY_ENEMY_IDS = ['skeleton_soldier', 'ghoul', 'bone_rat_swarm'] as const;
export type OssuaryEnemyId = (typeof OSSUARY_ENEMY_IDS)[number];

const DEFS: Record<OssuaryEnemyId, FpEnemyDef> = {
  skeleton_soldier: SKELETON_SOLDIER,
  ghoul: GHOUL,
  bone_rat_swarm: BONE_RAT_SWARM,
};

/** Standing height of each enemy in world units (helm / hump included; the swarm is its tallest rat). */
export const OSSUARY_ENEMY_HEIGHT: Readonly<Record<OssuaryEnemyId, number>> = {
  skeleton_soldier: SKELETON_SOLDIER.height,
  ghoul: GHOUL.height,
  bone_rat_swarm: BONE_RAT_SWARM.height,
};

export function isOssuaryEnemy(id: string): id is OssuaryEnemyId {
  return (OSSUARY_ENEMY_IDS as readonly string[]).includes(id);
}

export interface FpEnemyOptions {
  rank: FpRank;
  state: FpEnemyState;
  /** animation time (ms); for `hit`, time since the blow (the clip loops every 800 ms) */
  tMs: number;
  /** variation seed (the swarm's rat count and layout); default 0 */
  seed?: number;
}

/** Detail level per rank: rank 1 (nearest) gets teeth, rivets, stitches and sinew; rank 4 only what reads. */
const DETAIL = [3, 2, 1, 0] as const;

/** Frames per state loop for an enemy (1 = static). */
export function fpEnemyFrames(id: OssuaryEnemyId, state: FpEnemyState): number {
  return DEFS[id].frames(state);
}

/** Stepped frame index of a state at time tMs. */
export function fpEnemyFrame(id: OssuaryEnemyId, state: FpEnemyState, tMs: number): number {
  const n = DEFS[id].frames(state);
  if (n <= 1) return 0;
  const f = Math.floor(Math.max(0, tMs) / (1000 / FP_ENEMY_FPS));
  return f % n;
}

/** Hit flash amount per frame of the hit clip (dithered bone white). */
const HIT_FLASH = [0.55, 0.3, 0.12, 0, 0, 0, 0, 0];

const cache = new ArtCache<FpSprite>(1536);

function frameCtx(def: FpEnemyDef, rank: FpRank, state: FpEnemyState, frame: number, seed: number): FrameCtx {
  return { state, rank, detail: DETAIL[rank], frame, frames: def.frames(state), seed };
}

/**
 * The billboard of an Ossuary enemy at a rank distance, in a state, at a time. Origin (ox, oy) is on the floor
 * between the feet; pxPerUnit = RANK_PX_PER_UNIT[rank] so it draws 1:1 at RANK_DIST[rank]. Cached per
 * (id, rank, state, stepped frame, seed).
 */
export function renderFpEnemy(id: OssuaryEnemyId, o: FpEnemyOptions): FpSprite {
  const def = DEFS[id];
  if (!def) throw new Error(`renderFpEnemy: unknown ossuary enemy ${id}`);
  const frame = fpEnemyFrame(id, o.state, o.tMs);
  const seed = o.seed ?? 0;
  const key = `${id}/${o.rank}/${o.state}/${frame}/${seed}`;
  return cache.get(key, () => {
    const ppu = RANK_PX_PER_UNIT[o.rank];
    const s = ppu / 100;
    const [x0, y0, x1, y1] = def.box;
    const ox = Math.ceil(-x0 * s) + 3;
    const oy = Math.ceil(-y0 * s) + 3;
    const g = new GlowBuffer(Math.ceil((x1 - x0) * s) + 6, Math.ceil((y1 - y0) * s) + 6);
    const p = new Painter(g, ppu, ox, oy, DETAIL[o.rank]);
    def.paint(p, frameCtx(def, o.rank, o.state, frame, seed));
    const out = finish(g, ox, oy, { flash: o.state === 'hit' ? HIT_FLASH[frame] ?? 0 : 0 });
    return { buf: out.buf, ox: out.ox, oy: out.oy, pxPerUnit: ppu, emissive: out.emissive };
  });
}

/**
 * A gib (severed head or arm) for the fx layer to throw, rotated natively in 45° steps (`rot` 0..7, clockwise),
 * origin at its centre of mass, pxPerUnit = RANK_PX_PER_UNIT[rank].
 */
export function renderFpGib(id: OssuaryEnemyId, part: FpGibPart, rank: FpRank, rot: number): FpSprite {
  const def = DEFS[id];
  if (!def) throw new Error(`renderFpGib: unknown ossuary enemy ${id}`);
  const r = ((Math.round(rot) % 8) + 8) % 8;
  const key = `gib/${id}/${part}/${rank}/${r}`;
  return cache.get(key, () => {
    const ppu = RANK_PX_PER_UNIT[rank];
    const s = ppu / 100;
    const half = Math.ceil(def.gibBox * s) + 3;
    const g = new GlowBuffer(half * 2, half * 2);
    const p = new Painter(g, ppu, half, half, DETAIL[rank]);
    p.push({ angle: (r * Math.PI) / 4 });
    def.paintGib(p, part, frameCtx(def, rank, 'dead', 0, 0));
    p.pop();
    const out = finish(g, half, half);
    return { buf: out.buf, ox: out.ox, oy: out.oy, pxPerUnit: ppu, emissive: out.emissive };
  });
}

/**
 * Palette colours the emissive masks use (informational; the per-pixel truth is `FpSprite.emissive`): the
 * skeleton's ghost-teal eyes and their spill, the ghoul's cold milky glint, the rats' ember-red eyes.
 */
export const OSSUARY_EMISSIVE: readonly number[] = [PAL.teal[7]!, PAL.teal[6]!, PAL.teal[5]!, PAL.teal[4]!, PAL.teal[3]!, PAL.steel[8]!, PAL.blood[7]!, PAL.blood[5]!];
