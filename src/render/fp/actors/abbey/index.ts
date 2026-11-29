// Drowned Abbey enemy billboards (first person, STYLE RULES v2): drowned_monk, fishman, eel_horror,
// abyssal_priest and the boss tidebound_abbess. Every frame is generated natively at each rank's pixels per unit
// from a posed 3-D rig (no resampling), in any pose of the shared contract (`../look`: idle, attack, cast, hit,
// block, dodge, dying, dead) and any body state (severed / mangled limbs → stumps, kneeling, crawling;
// decapitated, pulped, gouged eyes, torn jaw, disembowelled, slashes by hp, burns, bleeding).
//
//   renderFpActor('fishman', { rank: 1, pose: 'attack', tMs: 400, body: { parts: { armL: 'severed' }, bleed: true } })
//
// The drowned_abbey creatures have no sim defs yet (post-MVP); their body plans are the humanoid one (monk,
// fishman, priest), head/torso/tail/maw/tentacle (eel) and head/torso/arms/tentacle/core (abbess).

import { ArtCache } from '../../../pixel/cache';
import { RANK_DIST, RANK_PX_PER_UNIT, type FpSprite } from '../../types';
import { FP_DEFAULT_CLIPS, fpBodyKey, fpLegacyToActor, type FpActorClip, type FpActorOptions, type FpActorPose, type FpLegacyState, type FpRank } from '../look';
import { finish, GlowBuffer, Painter } from './kit';
import { makeCtx, paintHumanoid, paintHumanoidGib, type HumanoidDef } from './humanoid';
import { RIG_FPS, RIG_FRAMES, rigFrame } from './rig';
import { DROWNED_MONK } from './drowned-monk';
import { FISHMAN } from './fishman';
import { ABYSSAL_PRIEST } from './abyssal-priest';
import { EEL_BOX, EEL_HEIGHT, paintEel, paintEelGib } from './eel-horror';
import { TIDEBOUND_ABBESS } from './abbess';
import type { BloodKind } from './gore';

export const ABBEY_ENEMY_IDS = ['drowned_monk', 'fishman', 'eel_horror', 'abyssal_priest', 'tidebound_abbess'] as const;
export type AbbeyEnemyId = (typeof ABBEY_ENEMY_IDS)[number];

/** What a creature module provides to the abbey renderer. */
export interface CreatureDef {
  id: string;
  /** standing height, world units */
  height: number;
  /** design box (x0, y0, x1, y1) that holds every pose at distance; the raster is sized from it */
  box: readonly [number, number, number, number];
  blood: BloodKind;
  /** size-2 bosses stand at 2.0 at rank 0 */
  size?: 1 | 2;
  /** humanoids: the rig does the rest */
  humanoid?: HumanoidDef;
  /** anything else paints itself */
  paint?(p: Painter, o: { pose: FpActorPose; frame: number; phase: number; body: FpActorOptions['body']; rank: number; seed: number; D: number; form?: string }): void;
  /** frames per pose (defaults: the rig's) */
  frames?: Partial<Record<FpActorPose, number>>;
  /** gib painter (head, arm, leg, …), centred on the origin */
  gib?(p: Painter, part: string, D: number): void;
  gibBox?: number;
}

const DEFS: Record<AbbeyEnemyId, CreatureDef> = {
  drowned_monk: { id: 'drowned_monk', height: DROWNED_MONK.height, box: DROWNED_MONK.box, blood: 'brine', humanoid: DROWNED_MONK },
  fishman: { id: 'fishman', height: FISHMAN.height, box: FISHMAN.box, blood: 'fresh', humanoid: FISHMAN },
  eel_horror: { id: 'eel_horror', height: EEL_HEIGHT, box: EEL_BOX, blood: 'fresh', paint: (p, o) => paintEel(p, o), gib: paintEelGib, gibBox: 26 },
  abyssal_priest: { id: 'abyssal_priest', height: ABYSSAL_PRIEST.height, box: ABYSSAL_PRIEST.box, blood: 'fresh', humanoid: ABYSSAL_PRIEST },
  tidebound_abbess: { id: 'tidebound_abbess', height: TIDEBOUND_ABBESS.height, box: TIDEBOUND_ABBESS.box, blood: 'brine', size: 2, humanoid: TIDEBOUND_ABBESS, gibBox: 40 },
};

export function isAbbeyEnemy(id: string): id is AbbeyEnemyId {
  return (ABBEY_ENEMY_IDS as readonly string[]).includes(id);
}

export const ABBEY_ENEMY_HEIGHT: Readonly<Record<AbbeyEnemyId, number>> = Object.fromEntries(ABBEY_ENEMY_IDS.map((id) => [id, DEFS[id].height])) as never;

/** Detail per rank (v2 #6): rank 1 gets barnacle mouths, nails and engravings; rank 4 only what reads. */
const DETAIL = [3, 2, 1, 0] as const;

const cache = new ArtCache<FpSprite>(2048);

/** Distance of a creature's billboard at a rank (size-2 bosses stand at 2.0 at rank 0). */
export function abbeyDistance(def: { size?: 1 | 2 }, rank: FpRank): number {
  return def.size === 2 && rank === 0 ? 2 : RANK_DIST[rank];
}

export function framesOf(def: CreatureDef, pose: FpActorPose): number {
  return def.frames?.[pose] ?? RIG_FRAMES[pose];
}

/** Clip timing of a pose (10 fps). */
export function clipOf(def: CreatureDef, pose: FpActorPose): FpActorClip {
  const frames = framesOf(def, pose);
  const base = FP_DEFAULT_CLIPS[pose];
  const ms = pose === 'dead' ? 0 : (frames * 1000) / RIG_FPS;
  const clip: FpActorClip = { ms, frames, loop: pose === 'idle' || pose === 'block' };
  if (pose === 'attack') clip.impactMs = 500;
  if (pose === 'cast') {
    clip.impactMs = base.impactMs ?? 700;
    clip.releaseMs = base.releaseMs ?? 700;
  }
  return clip;
}

/**
 * Render a creature def (shared by the abbey and extra modules): native raster at the rank's px per unit,
 * cached per (id, rank, pose, frame, body, seed, form).
 */
export function renderCreature(def: CreatureDef, o: FpActorOptions): FpSprite {
  const frames = framesOf(def, o.pose);
  const frame = rigFrame(o.pose, o.tMs, frames);
  const seed = o.seed ?? 0;
  const key = `${def.id}/${o.rank}/${o.pose}/${frame}/${fpBodyKey(o.body)}/${seed}/${o.form ?? ''}`;
  return cache.get(key, () => {
    const dist = abbeyDistance(def, o.rank);
    const ppu = def.size === 2 && o.rank === 0 ? RANK_PX_PER_UNIT[0] * (RANK_DIST[0] / 2) : RANK_PX_PER_UNIT[o.rank];
    const s = ppu / 100;
    const [x0, y0, x1, y1] = def.box;
    const ox = Math.ceil(-x0 * s) + 4;
    const oy = Math.ceil(-y0 * s) + 4;
    const g = new GlowBuffer(Math.ceil((x1 - x0) * s) + 8, Math.ceil((y1 - y0) * s) + 8);
    const detail = def.size === 2 ? Math.min(3, DETAIL[o.rank] + 1) : DETAIL[o.rank];
    const p = new Painter(g, ppu, ox, oy, detail);
    const phase = (frame % frames) / frames + (seed % 7) / 7;
    const D = dist * 100;
    if (def.humanoid) paintHumanoid(p, def.humanoid, makeCtx(o.pose, frame, phase, o.body, o.rank, seed, detail, D, def.humanoid.rear && o.form !== 'front'));
    else def.paint?.(p, { pose: o.pose, frame, phase, body: o.body, rank: o.rank, seed, D, form: o.form });
    const flash = o.pose === 'hit' ? ([0.6, 0.3, 0, 0, 0, 0][frame] ?? 0) : 0;
    const lying = o.pose === 'dead' || (o.pose === 'dying' && frame >= 6);
    const rx = (lying ? def.height * 55 : def.height * 26) * s;
    const out = finish(g, ox, oy, { rank: o.rank, flash, contact: { x: ox + (lying ? 0 : 0), y: oy + 0.5, rx, ry: Math.max(1.5, rx * 0.16) } });
    return { buf: out.buf, ox: out.ox, oy: out.oy, pxPerUnit: ppu, emissive: out.emissive };
  });
}

/** The billboard of an abbey creature in a pose and body state (origin on the floor between the feet). */
export function renderFpActor(id: AbbeyEnemyId, o: FpActorOptions): FpSprite {
  const def = DEFS[id];
  if (!def) throw new Error(`renderFpActor: unknown abbey creature ${id}`);
  return renderCreature(def, o);
}

export function fpActorClip(id: AbbeyEnemyId, pose: FpActorPose): FpActorClip {
  return clipOf(DEFS[id], pose);
}

/** Legacy states (STYLE.md §6) for the old door. */
export function renderFpEnemy(id: AbbeyEnemyId, o: { rank: FpRank; state: FpLegacyState; tMs: number; seed?: number }): FpSprite {
  const { pose, body } = fpLegacyToActor(o.state);
  return renderFpActor(id, { rank: o.rank, pose, tMs: o.tMs, body, seed: o.seed });
}

/** Blood the fx layer sprays for an abbey creature (fx knows fresh / undead: brine reads as undead). */
export function abbeyBlood(id: AbbeyEnemyId): 'fresh' | 'undead' {
  return DEFS[id].blood === 'fresh' ? 'fresh' : 'undead';
}

export function abbeyDef(id: AbbeyEnemyId): CreatureDef {
  return DEFS[id];
}

/** Gib sizes and painters for the fx layer: head / arm / leg (or the creature's own parts), 45° native steps. */
export function renderGibOf(def: CreatureDef, part: string, rank: FpRank, rot: number): FpSprite {
  const r = ((Math.round(rot) % 8) + 8) % 8;
  const key = `gib/${def.id}/${part}/${rank}/${r}`;
  return cache.get(key, () => {
    const D = abbeyDistance(def, rank) * 100;
    const ppu = def.size === 2 && rank === 0 ? RANK_PX_PER_UNIT[0] * (RANK_DIST[0] / 2) : RANK_PX_PER_UNIT[rank];
    const s = ppu / 100;
    const half = Math.ceil((def.gibBox ?? 30) * s) + 4;
    const g = new GlowBuffer(half * 2, half * 2);
    const p = new Painter(g, ppu, half, half, DETAIL[rank]);
    const angle = (r * Math.PI) / 4;
    if (def.gib) p.with({ angle }, () => def.gib!(p, part, D));
    else if (def.humanoid) paintHumanoidGib(p, def.humanoid, part, angle, D);
    const out = finish(g, half, half, { rank });
    return { buf: out.buf, ox: out.ox, oy: out.oy, pxPerUnit: ppu, emissive: out.emissive };
  });
}

export function renderFpGib(id: AbbeyEnemyId, part: string, rank: FpRank, rot = 0): FpSprite {
  return renderGibOf(DEFS[id], part, rank, rot);
}
