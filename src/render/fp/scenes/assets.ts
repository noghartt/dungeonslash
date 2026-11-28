// The one place the scenes get their art from (textures, props, enemies), so swapping an area in is a few lines.
//
//   textures   env (`ossuaryTextures()` / `cathedralTextures()`) when merged; until then core's debug textures.
//   props      env `renderProp(id, pxPerUnit, tMs)` when merged; scenes/dressing.ts otherwise (and for the props
//              only the scenes need).
//   enemies    `../actors` (cathedral + ossuary); ids not painted yet fall back to a stand-in of the other biome.
//
// Everything a scene asks for is named by ROLE (what the scene needs), not by an env id.

import type { FpSprite, FpTexture } from '../types';
import { debugBrick, debugCeiling, debugCornice, debugDoor, debugFloor, debugFloorDark, debugGate, debugGateTop, debugPillar, debugWindow } from '../core/debug-textures';
import { fpEnemyBlood, fpEnemyDistance, fpEnemyHeight, isFpEnemy, renderFpEnemy, renderFpGib, type FpEnemyId, type FpEnemyState, type FpGibPart, type FpRank } from '../actors';
import { candelabra, candleCluster, dressing, type DressingId, type WickProp } from './dressing';

// ---- textures ---------------------------------------------------------------------------------------------------

/** A wall as the map builder takes it: tiles bottom → up, the last one repeats. */
export type WallStack = readonly FpTexture[];

export interface OssuaryTextures {
  /** plain catacomb wall */
  wall: WallStack;
  /** stacked bones / skull courses */
  bones: WallStack;
  /** skull niche with a candle stub */
  niche: WallStack;
  /** burial shelves with shrouded bodies */
  loculi: WallStack;
  /** free-standing pier */
  pillar: WallStack;
  /** iron gate (see-through) and what caps it */
  gate: WallStack;
  /** crypt door (thin wall) */
  door: WallStack;
  /** pointed arch opening (see-through); falls back to the gate lintel */
  arch: WallStack;
  floor: FpTexture;
  floorAlt: FpTexture;
  ceiling: FpTexture;
  wallHeight: number;
}

export interface CathedralTextures {
  /** ashlar / red marble wall, full height */
  wall: WallStack;
  /** a wall bay with a stained-glass lancet (emissive) */
  window: WallStack;
  /** clustered column */
  column: WallStack;
  /** the east wall behind the altar (rose window if there is one) */
  apse: WallStack;
  door: WallStack;
  floor: FpTexture;
  floorAlt: FpTexture;
  ceiling: FpTexture;
  wallHeight: number;
}

let ossuary: OssuaryTextures | undefined;
let cathedral: CathedralTextures | undefined;

/** Ossuary texture set. TODO(env): map `ossuaryTextures()` onto the roles here. */
export function ossuaryTex(): OssuaryTextures {
  if (ossuary) return ossuary;
  const wall = [debugBrick(), debugCornice()];
  ossuary = {
    wall,
    bones: wall,
    niche: wall,
    loculi: wall,
    pillar: [debugPillar()],
    gate: [debugGate(), debugGateTop()],
    door: [debugDoor(), debugCornice()],
    arch: [debugGate(), debugGateTop()],
    floor: debugFloor(),
    floorAlt: debugFloorDark(),
    ceiling: debugCeiling(),
    wallHeight: 1.25,
  };
  return ossuary;
}

/** Crimson Cathedral texture set. TODO(env): map `cathedralTextures()` onto the roles here. */
export function cathedralTex(): CathedralTextures {
  if (cathedral) return cathedral;
  const wall = [debugBrick(), debugBrick(), debugCornice()];
  cathedral = {
    wall,
    window: [debugBrick(), debugWindow(), debugCornice()],
    column: [debugPillar()],
    apse: [debugBrick(), debugWindow(), debugCornice()],
    door: [debugDoor(), debugBrick(), debugCornice()],
    floor: debugFloor(),
    floorAlt: debugFloorDark(),
    ceiling: debugCeiling(),
    wallHeight: 2.5,
  };
  return cathedral;
}

// ---- props ------------------------------------------------------------------------------------------------------

export type ScenePropId = DressingId;

/** A prop billboard authored for `pxPerUnit` (origin on the floor unless the prop says otherwise). */
export function sceneProp(id: ScenePropId, pxPerUnit: number, tMs = 0, seed = 1): FpSprite {
  // TODO(env): route the ids env paints to `renderProp(envId, pxPerUnit, tMs)`.
  return dressing(id, pxPerUnit, tMs, seed);
}

/** Candle props whose flames the fx layer adds (`wicks` in world units from the origin: [right, up]). */
export function sceneCandles(kind: 'cluster' | 'candelabra', pxPerUnit: number, seed = 1, count = 5): WickProp {
  return kind === 'candelabra' ? candelabra(pxPerUnit) : candleCluster(pxPerUnit, seed, count);
}

// ---- enemies ----------------------------------------------------------------------------------------------------

/** Stand-ins until the ossuary enemies are merged (same silhouette class: armed soldier, stooped ghoul, low swarm). */
const STAND_IN: Readonly<Record<string, FpEnemyId>> = {
  skeleton_soldier: 'blood_cultist',
  ghoul: 'executioner',
  bone_rat_swarm: 'blood_cultist',
};

export type SceneEnemyId = FpEnemyId | 'skeleton_soldier' | 'ghoul' | 'bone_rat_swarm';

export function resolveEnemy(id: SceneEnemyId): FpEnemyId {
  if (isFpEnemy(id)) return id;
  const s = STAND_IN[id];
  if (!s) throw new Error(`scenes: no billboard for enemy "${id}"`);
  return s;
}

export interface SceneEnemy {
  id: FpEnemyId;
  sprite: FpSprite;
  /** standing height (world units) */
  height: number;
  /** distance the sprite is authored for */
  dist: number;
  blood: 'fresh' | 'undead';
}

export function sceneEnemy(id: SceneEnemyId, rank: FpRank, state: FpEnemyState, tMs: number, seed = 0): SceneEnemy {
  const real = resolveEnemy(id);
  return { id: real, sprite: renderFpEnemy(real, { rank, state, tMs, seed }), height: fpEnemyHeight(real), dist: fpEnemyDistance(real, rank), blood: fpEnemyBlood(real) };
}

export function sceneGib(id: SceneEnemyId, part: FpGibPart, rank: FpRank, rot = 0): FpSprite {
  return renderFpGib(resolveEnemy(id), part, rank, rot);
}
