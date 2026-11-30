// Environment art for the first-person view (docs/explore/first-person/STYLE.md §4): wall / floor / ceiling
// textures for the Ossuary and the Crimson Cathedral, and prop billboards. DOM-free, deterministic, master palette.
//
//   ossuaryTextures()   / cathedralTextures()      Record<id, FpTexture>, built once and cached
//   TEXTURE_INFO[id]                                role (wall / base / door / gate / opening / floor / ceiling),
//                                                   size, tiling, see-through, emissive
//   TEXTURE_FLAMES[id]                              candle flames baked into a texture (texel coords) for lights
//   renderProp(id, pxPerUnit, tMs)                  FpSprite generated natively at that scale (RANK_PX_PER_UNIT[r])
//   PROP_IDS, PROP_INFO[id]                         world size, anchor (floor / wall / ceiling), light anchors
//   drawFlame(buf, x, y, size, tMs, seed)           flickering emissive flame (returns its pixel indices)
//
// Textures are albedo drawn fully lit (relit later by the renderer's material-preserving relight); alpha 0 texels
// are see-through (iron_gate, arch_opening); glass and candle flames are flagged in FpTexture.emissive.

import type { FpTexture } from '../types';
import type { AbbeyTextureId } from './abbey';
import { buildCathedralTextures, CATHEDRAL_TEXTURE_IDS, type CathedralTextureId } from './cathedral/index';
import { buildOssuaryTextures, OSSUARY_TEX_FLAMES, OSSUARY_TEXTURE_IDS, type OssuaryTextureId } from './ossuary/index';
import { v2Textures } from '../../v2/cels';

export { ABBEY_TEXTURE_IDS, abbeyTextures, type AbbeyTextureId } from './abbey';
export { CATHEDRAL_TEXTURE_IDS, OSSUARY_TEXTURE_IDS };
export type { CathedralTextureId, OssuaryTextureId };
export { PROP_IDS, PROP_INFO, renderProp } from './props';
export type { PropAnchor, PropId, PropInfo, PropLight } from './props';
export { drawFlame, FLAME_COLORS, FLAME_FPS } from './flame';
export { drawSkull } from './skull';

let ossuary: Record<OssuaryTextureId, FpTexture> | undefined;
let cathedral: Record<CathedralTextureId, FpTexture> | undefined;

/**
 * The Ossuary texture set (64 × 64 each), built on first call and cached. Do not mutate the buffers.
 *
 * assets v2 (ADR 0036): while the player's art set is v2, every texture the pack has for the dungeon lies over its
 * procedural namesake (`v2Textures`: the same record when nothing is replaced, a merged one made once per art
 * change). The procedural set itself is built once and kept, so switching back costs nothing. Anything that
 * caches what it derives from these must drop it on `onArtChange` (src/render/v2/store.ts).
 */
export function ossuaryTextures(): Record<OssuaryTextureId, FpTexture> {
  return v2Textures('ossuary', (ossuary ??= buildOssuaryTextures()), isFlat);
}

/** Floors and ceilings: a painted one must be exactly one tile, or the map builder refuses it (`v2Textures`). */
const isFlat = (id: string): boolean => {
  const role = (TEXTURE_INFO as Record<string, TextureInfo | undefined>)[id]?.role;
  return role === 'floor' || role === 'ceiling';
};

/** The Crimson Cathedral texture set (64 × 64; lancet_window 64 × 128), built on first call and cached. */
export function cathedralTextures(): Record<CathedralTextureId, FpTexture> {
  return v2Textures('crimson_cathedral', (cathedral ??= buildCathedralTextures()), isFlat);
}

export type TextureRole = 'wall' | 'wall_base' | 'wall_high' | 'door' | 'gate' | 'opening' | 'pillar' | 'floor' | 'ceiling';

export interface TextureInfo {
  biome: 'ossuary' | 'crimson_cathedral' | 'drowned_abbey';
  role: TextureRole;
  w: number;
  h: number;
  /** tiles seamlessly vertically (stack it); horizontal tiling holds for every texture */
  tilesV: boolean;
  /** has alpha-0 texels (draw what lies behind through them) */
  seeThrough: boolean;
  /** has an emissive mask (glass, candle flames) */
  emissive: boolean;
}

const T = (biome: TextureInfo['biome'], role: TextureRole, tilesV: boolean, extra: Partial<TextureInfo> = {}): TextureInfo => ({
  biome,
  role,
  w: 64,
  h: 64,
  tilesV,
  seeThrough: false,
  emissive: false,
  ...extra,
});

/**
 * Per texture: how to use it. Stacking convention for walls (bottom tile first): a `wall_base` tile carries its base
 * course in its bottom rows (catacomb_brick_base: plinth rows 40..63 under brick that joins catacomb_brick;
 * wainscot: dado rows 17..63 under a red-marble course), `wall` tiles repeat upward, `wall_high` tiles (lancet,
 * rose) sit at the top of tall cathedral walls. A 1.25-high Ossuary wall reads best as the base's bottom 16 rows
 * under one full bone_wall tile (see the catalog's ossuary_sample_wall).
 */
export const TEXTURE_INFO: Record<OssuaryTextureId | CathedralTextureId | AbbeyTextureId, TextureInfo> = {
  tidal_ashlar: T('drowned_abbey','wall',true),
  limpet_course: T('drowned_abbey','wall_base',false),
  choir_grille: T('drowned_abbey','wall_high',false,{emissive:true}),
  flooded_flags: T('drowned_abbey','floor',true),
  cistern_vault: T('drowned_abbey','ceiling',true),
  bone_wall: T('ossuary', 'wall', true),
  skull_niche: T('ossuary', 'wall', false, { emissive: true }),
  catacomb_brick: T('ossuary', 'wall', true),
  catacomb_brick_base: T('ossuary', 'wall_base', false),
  loculi: T('ossuary', 'wall', true),
  crypt_door: T('ossuary', 'door', false),
  iron_gate: T('ossuary', 'gate', false, { seeThrough: true }),
  arch_opening: T('ossuary', 'opening', false, { seeThrough: true }),
  pillar: T('ossuary', 'pillar', false),
  flagstone: T('ossuary', 'floor', true),
  flagstone_drain: T('ossuary', 'floor', true),
  barrel_vault: T('ossuary', 'ceiling', true),
  ceiling_bones: T('ossuary', 'ceiling', true),
  red_marble_ashlar: T('crimson_cathedral', 'wall', true),
  blood_stained_ashlar: T('crimson_cathedral', 'wall', true),
  wainscot: T('crimson_cathedral', 'wall_base', false),
  lancet_window: T('crimson_cathedral', 'wall_high', false, { h: 128, emissive: true }),
  rose_window: T('crimson_cathedral', 'wall_high', false, { emissive: true }),
  column_cluster: T('crimson_cathedral', 'pillar', true),
  banner_wall: T('crimson_cathedral', 'wall', false),
  flagellant_hooks: T('crimson_cathedral', 'wall', false),
  checker_marble: T('crimson_cathedral', 'floor', true),
  blood_channel: T('crimson_cathedral', 'floor', true),
  rib_vault: T('crimson_cathedral', 'ceiling', true),
};

/** Candle flames baked into textures (texel coordinates of the flame base, flame size in texels). */
export const TEXTURE_FLAMES: Partial<Record<OssuaryTextureId | CathedralTextureId, readonly { u: number; v: number; size: number }[]>> = {
  ...OSSUARY_TEX_FLAMES,
};
