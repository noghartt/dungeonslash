// Crimson Cathedral texture set (src/render/fp/env/cathedral): builds every texture once.

import type { FpTexture } from '../../types';
import { bloodChannel, checkerMarble, ribVault } from './floors';
import { bannerWall, bloodStainedAshlar, columnCluster, flagellantHooks, lancetWindow, redMarbleAshlar, roseWindow, wainscot } from './walls';

/** Ids of the Crimson Cathedral textures, in catalog order (walls, floors, ceilings). `lancet_window` is 64 × 128. */
export const CATHEDRAL_TEXTURE_IDS = [
  'red_marble_ashlar',
  'blood_stained_ashlar',
  'wainscot',
  'lancet_window',
  'rose_window',
  'column_cluster',
  'banner_wall',
  'flagellant_hooks',
  'checker_marble',
  'blood_channel',
  'rib_vault',
] as const;
export type CathedralTextureId = (typeof CATHEDRAL_TEXTURE_IDS)[number];

export function buildCathedralTextures(): Record<CathedralTextureId, FpTexture> {
  const lancet = lancetWindow();
  const rose = roseWindow();
  return {
    red_marble_ashlar: { id: 'red_marble_ashlar', buf: redMarbleAshlar() },
    blood_stained_ashlar: { id: 'blood_stained_ashlar', buf: bloodStainedAshlar() },
    wainscot: { id: 'wainscot', buf: wainscot() },
    lancet_window: { id: 'lancet_window', buf: lancet.buf, emissive: lancet.emissive },
    rose_window: { id: 'rose_window', buf: rose.buf, emissive: rose.emissive },
    column_cluster: { id: 'column_cluster', buf: columnCluster() },
    banner_wall: { id: 'banner_wall', buf: bannerWall() },
    flagellant_hooks: { id: 'flagellant_hooks', buf: flagellantHooks() },
    checker_marble: { id: 'checker_marble', buf: checkerMarble() },
    blood_channel: { id: 'blood_channel', buf: bloodChannel() },
    rib_vault: { id: 'rib_vault', buf: ribVault() },
  };
}
