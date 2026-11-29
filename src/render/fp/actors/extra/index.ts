// First-person billboards of the creatures outside the biome tables (src/data/ids.ts EXTRA_CREATURES): the
// treasure `mimic` and the `summoned_bone_thrall` raised by the bone_thrall spell (it fights on the hero's side,
// standing in front of the hero, so it is drawn from BEHIND by default; `form: 'front'` faces the camera). Same
// contract as every shard (`../look`); rendered with the abbey shard's kit.

import type { FpSprite } from '../../types';
import { fpLegacyToActor, type FpActorClip, type FpActorOptions, type FpActorPose, type FpLegacyState, type FpRank } from '../look';
import { clipOf, renderCreature, renderGibOf, type CreatureDef } from '../abbey';
import { MIMIC_BOX, MIMIC_HEIGHT, paintMimic, paintMimicGib } from './mimic';
import { BONE_THRALL } from './bone-thrall';

export const EXTRA_FP_IDS = ['mimic', 'summoned_bone_thrall'] as const;
export type ExtraCreatureFpId = (typeof EXTRA_FP_IDS)[number];

const DEFS: Record<ExtraCreatureFpId, CreatureDef> = {
  mimic: { id: 'mimic', height: MIMIC_HEIGHT, box: MIMIC_BOX, blood: 'fresh', paint: (p, o) => paintMimic(p, o), gib: paintMimicGib, gibBox: 18, frames: { cast: 12 } },
  summoned_bone_thrall: { id: 'summoned_bone_thrall', height: BONE_THRALL.height, box: BONE_THRALL.box, blood: 'undead', humanoid: BONE_THRALL },
};

export const EXTRA_FP_HEIGHT: Readonly<Record<ExtraCreatureFpId, number>> = { mimic: MIMIC_HEIGHT, summoned_bone_thrall: BONE_THRALL.height };

/**
 * Where the summon stands in first person (it is not on the enemy fan): a little left of the view axis, close
 * in front of the hero (world units: distance, lateral). Suggested to the battle scene; the sprite is authored
 * at the rank distances like every billboard and scales by `pxPerUnit`.
 */
export const THRALL_STANCE = { dist: 1.15, lane: -0.38 } as const;

export function renderFpActor(id: ExtraCreatureFpId, o: FpActorOptions): FpSprite {
  return renderCreature(DEFS[id], o);
}

export function fpActorClip(id: ExtraCreatureFpId, pose: FpActorPose): FpActorClip {
  return clipOf(DEFS[id], pose);
}

export function renderFpEnemy(id: ExtraCreatureFpId, o: { rank: FpRank; state: FpLegacyState; tMs: number; seed?: number }): FpSprite {
  const { pose, body } = fpLegacyToActor(o.state);
  return renderFpActor(id, { rank: o.rank, pose, tMs: o.tMs, body, seed: o.seed });
}

export function renderFpGib(id: ExtraCreatureFpId, part: string, rank: FpRank, rot = 0): FpSprite {
  return renderGibOf(DEFS[id], part, rank, rot);
}

export function extraBlood(id: ExtraCreatureFpId): 'fresh' | 'undead' {
  return DEFS[id].blood === 'fresh' ? 'fresh' : 'undead';
}

export function extraDef(id: ExtraCreatureFpId): CreatureDef {
  return DEFS[id];
}
