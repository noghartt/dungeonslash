// Environment props as billboards (FpSprite), generated natively for the requested pixels-per-unit (pass
// RANK_PX_PER_UNIT[r] to get a sprite that draws 1:1 at rank r's distance): never a resampled bitmap. 1 px ink
// outline around each prop, flames emissive and flickering at 10 fps, chains / banners / cages sway at 8 fps.
//
// Origin (FpSprite.ox, oy): `floor` props = bottom centre on the floor; `wall` props (the sconce) = the wall mount;
// `ceiling` props (cage, chain, banner, censer, hook) = the hanging point. PROP_INFO gives each prop's world size,
// anchor and where its lights sit (units from the origin, y up) so the renderer can place matching FpLights.

import type { FpSprite } from '../types';
import { v2PropSprite } from '../../v2/cels';
import { altar, banner, candelabra, censer, flagellantHook, pew } from './props/cathedral';
import { bonePile, candleCluster, coffin, coffinBroken, gibbetCage, hangingChain, sconceTorch, shrine, skullPyramid, treasureChest, treasureChestOpen } from './props/ossuary';

export { drawFlame, FLAME_COLORS, FLAME_FPS } from './flame';

export const PROP_IDS = [
  // Ossuary
  'coffin',
  'coffin_broken',
  'candle_cluster',
  'bone_pile',
  'skull_pyramid',
  'sconce_torch',
  'gibbet_cage',
  'treasure_chest',
  'treasure_chest_open',
  'shrine',
  'hanging_chain',
  // Crimson Cathedral
  'pew',
  'altar',
  'candelabra',
  'banner',
  'censer',
  'flagellant_hook',
] as const;
export type PropId = (typeof PROP_IDS)[number];

export type PropAnchor = 'floor' | 'wall' | 'ceiling';

export interface PropLight {
  /** units from the origin (+ right, + up) */
  x: number;
  y: number;
  kind: 'candle' | 'torch' | 'ember';
}

export interface PropInfo {
  biome: 'ossuary' | 'crimson_cathedral';
  /** world size (units): width and height of the prop's body (flames and finials may add a little) */
  w: number;
  h: number;
  anchor: PropAnchor;
  /** has flames, glints or sway: re-render per frame time */
  animated: boolean;
  lights: readonly PropLight[];
}

export const PROP_INFO: Record<PropId, PropInfo> = {
  coffin: { biome: 'ossuary', w: 1.0, h: 0.35, anchor: 'floor', animated: false, lights: [] },
  coffin_broken: { biome: 'ossuary', w: 1.1, h: 0.37, anchor: 'floor', animated: false, lights: [] },
  candle_cluster: { biome: 'ossuary', w: 0.26, h: 0.2, anchor: 'floor', animated: true, lights: [{ x: 0, y: 0.22, kind: 'candle' }] },
  bone_pile: { biome: 'ossuary', w: 0.62, h: 0.3, anchor: 'floor', animated: false, lights: [] },
  skull_pyramid: { biome: 'ossuary', w: 0.52, h: 0.55, anchor: 'floor', animated: true, lights: [{ x: 0, y: 0.58, kind: 'candle' }] },
  sconce_torch: { biome: 'ossuary', w: 0.2, h: 0.34, anchor: 'wall', animated: true, lights: [{ x: 0, y: 0.42, kind: 'torch' }] },
  gibbet_cage: { biome: 'ossuary', w: 0.4, h: 1.0, anchor: 'ceiling', animated: true, lights: [] },
  treasure_chest: { biome: 'ossuary', w: 0.5, h: 0.35, anchor: 'floor', animated: false, lights: [] },
  treasure_chest_open: { biome: 'ossuary', w: 0.5, h: 0.56, anchor: 'floor', animated: true, lights: [] },
  shrine: { biome: 'ossuary', w: 0.5, h: 0.92, anchor: 'floor', animated: true, lights: [{ x: 0, y: 0.38, kind: 'candle' }] },
  hanging_chain: { biome: 'ossuary', w: 0.1, h: 0.72, anchor: 'ceiling', animated: true, lights: [] },
  pew: { biome: 'crimson_cathedral', w: 1.1, h: 0.45, anchor: 'floor', animated: false, lights: [] },
  altar: { biome: 'crimson_cathedral', w: 1.2, h: 0.6, anchor: 'floor', animated: true, lights: [{ x: -0.42, y: 0.95, kind: 'candle' }, { x: 0.42, y: 0.95, kind: 'candle' }] },
  candelabra: { biome: 'crimson_cathedral', w: 0.4, h: 0.9, anchor: 'floor', animated: true, lights: [{ x: 0, y: 0.92, kind: 'candle' }] },
  banner: { biome: 'crimson_cathedral', w: 0.42, h: 0.85, anchor: 'ceiling', animated: true, lights: [] },
  censer: { biome: 'crimson_cathedral', w: 0.24, h: 0.64, anchor: 'ceiling', animated: true, lights: [{ x: 0, y: -0.56, kind: 'ember' }] },
  flagellant_hook: { biome: 'crimson_cathedral', w: 0.2, h: 0.8, anchor: 'ceiling', animated: true, lights: [] },
};

const DRAW: Record<PropId, (k: number, t: number) => FpSprite> = {
  coffin,
  coffin_broken: coffinBroken,
  candle_cluster: candleCluster,
  bone_pile: bonePile,
  skull_pyramid: skullPyramid,
  sconce_torch: sconceTorch,
  gibbet_cage: gibbetCage,
  treasure_chest: treasureChest,
  treasure_chest_open: treasureChestOpen,
  shrine,
  hanging_chain: hangingChain,
  pew,
  altar,
  candelabra,
  banner,
  censer,
  flagellant_hook: flagellantHook,
};

const cache = new Map<string, FpSprite>();
const CACHE_MAX = 384;

/**
 * Render prop `id` natively at `pxPerUnit` (e.g. RANK_PX_PER_UNIT[r]) for time `tMs`. Deterministic; cached per
 * (id, scale, animation frame): static props render once per scale, animated ones once per 10 / 8 fps frame.
 * The returned sprite is shared: do not mutate it.
 */
export function renderProp(id: PropId, pxPerUnit: number, tMs = 0, dungeon?: string): FpSprite {
  const draw = DRAW[id];
  if (!draw) throw new Error(`unknown prop: ${id}`);
  if (!(pxPerUnit > 4)) throw new Error(`prop scale too small: ${pxPerUnit}`);
  // assets v2 (ADR 0036): the pack's sheet of this prop, resampled for the scale and stepped by its own fps,
  // while the art set is v2 and it is decoded (its own cache); else the procedural prop below
  // `dungeon`: where the prop is staged. The pack of that dungeon is asked first, then the pack of the prop's own
  // biome — never whichever dungeon happens to be decoded, so a shared prop looks the same whatever was visited.
  const v2 = v2PropSprite(id, pxPerUnit, tMs, [dungeon, PROP_INFO[id].biome]);
  if (v2) return v2;
  const k = Math.round(pxPerUnit * 100) / 100;
  const t = Math.max(0, tMs);
  const frame = PROP_INFO[id].animated ? `${Math.floor(t / 100)}:${Math.floor(t / 125)}` : '0';
  const key = `${id}|${k}|${frame}`;
  let s = cache.get(key);
  if (!s) {
    s = draw(k, PROP_INFO[id].animated ? t : 0);
    cache.set(key, s);
    if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  }
  return s;
}
