// Ossuary texture set (src/render/fp/env/ossuary): builds every texture once.

import type { FpTexture } from '../../types';
import { barrelVault, ceilingBones, flagstone, flagstoneDrain } from './floors';
import { archOpening, boneWall, catacombBrick, catacombBrickBase, cryptDoor, ironGate, loculi, pillar, skullNiche } from './walls';

export { OSSUARY_TEX_FLAMES } from './walls';

/** Ids of the Ossuary textures, in catalog order (walls, floors, ceilings). */
export const OSSUARY_TEXTURE_IDS = [
  'bone_wall',
  'skull_niche',
  'catacomb_brick',
  'catacomb_brick_base',
  'loculi',
  'crypt_door',
  'iron_gate',
  'arch_opening',
  'pillar',
  'flagstone',
  'flagstone_drain',
  'barrel_vault',
  'ceiling_bones',
] as const;
export type OssuaryTextureId = (typeof OSSUARY_TEXTURE_IDS)[number];

export function buildOssuaryTextures(): Record<OssuaryTextureId, FpTexture> {
  const niche = skullNiche();
  return {
    bone_wall: { id: 'bone_wall', buf: boneWall() },
    skull_niche: { id: 'skull_niche', buf: niche.buf, emissive: niche.emissive },
    catacomb_brick: { id: 'catacomb_brick', buf: catacombBrick() },
    catacomb_brick_base: { id: 'catacomb_brick_base', buf: catacombBrickBase() },
    loculi: { id: 'loculi', buf: loculi() },
    crypt_door: { id: 'crypt_door', buf: cryptDoor() },
    iron_gate: { id: 'iron_gate', buf: ironGate() },
    arch_opening: { id: 'arch_opening', buf: archOpening() },
    pillar: { id: 'pillar', buf: pillar() },
    flagstone: { id: 'flagstone', buf: flagstone() },
    flagstone_drain: { id: 'flagstone_drain', buf: flagstoneDrain() },
    barrel_vault: { id: 'barrel_vault', buf: barrelVault() },
    ceiling_bones: { id: 'ceiling_bones', buf: ceilingBones() },
  };
}
