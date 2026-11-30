// The v2 asset pack as the runtime sees it (docs/ASSETS_V2.md §2 is the contract with the asset workers; ADR 0036).
// These are the PARSED shapes: every number checked, every optional field resolved, every file a pack path
// (`actors/skeleton_soldier/r1.png`). Parsing (parse.ts) and discovery (pack.ts) are pure; pixels come later
// (store.ts / loader.ts). DOM-free.

import type { RGB } from '../pixel/light';

export type ArtSet = 'legacy' | 'v2';
export const ART_SETS: readonly ArtSet[] = ['legacy', 'v2'];
/** The set a player who never chose gets. */
export const DEFAULT_ART_SET: ArtSet = 'v2';

/** One row of a sheet. */
export interface V2Clip {
  row: number;
  frames: number;
  fps: number;
  loop: boolean;
  /** frame on which the blow lands / the spell leaves (absent: none) */
  impactFrame?: number;
  /** a one-shot whose last frame stays until the next clip (a view model's `raise_light`) */
  hold?: boolean;
  /**
   * view models: the frames of the row painted for the OTHER hand and flipped (the right bare hand from the left
   * one; `"mirrored": true` = every frame, or a list of frame indices): their key light is on the wrong side, and
   * the runtime turns it (scenes/fp/v2-view-art `relightMirrored`)
   */
  mirrored?: readonly number[];
}

/** A glow carried by a sprite, in world units from its anchor (+ right on screen, + up). */
export interface V2Light {
  /** the clip frame it burns on, or all of them */
  frame: number | 'all';
  x: number;
  y: number;
  color: RGB;
  /** cells */
  radius: number;
  flicker: number;
}

export interface V2RankSheet {
  file: string;
  emit?: string;
  /**
   * The body-part mask of the sheet (`r1.parts.png`: same size, every opaque pixel says which part of the body the
   * sheet's pixel under it belongs to, by colour — `V2_PART_COLORS`). With it the engine can cut a severed part
   * out of every cel and throw it as a gib of the figure's own pixels (scenes/fp/v2-wounds.ts).
   */
  parts?: string;
  cellW: number;
  cellH: number;
  anchorX: number;
  anchorY: number;
  /**
   * Distance (world units) the sheet is authored for, when it is not the rank's `RANK_DIST`: a size-2 boss stands
   * at 2.0 at rank 1 (the registry's `fpEnemyDistance`), the hero's summoned ally close in front of the camera.
   * The cel's `pxPerUnit` is `FP_FOCAL / dist`, so it is drawn 1:1 where it stands.
   */
  dist?: number;
}

/**
 * The colours of a body-part mask (`<rank>.parts.png`), by the sim's part ids. They are palette colours (the pack
 * check insists) that no two parts share; a pixel the mask leaves clear belongs to the trunk, which is never cut.
 * LEFT AND RIGHT ARE THE CREATURE'S OWN: facing the viewer, its left arm is on the viewer's right.
 * Four-legged bodies use the arm colours for the fore legs and the leg colours for the hind legs.
 */
export const V2_PART_COLORS: Readonly<Record<string, string>> = {
  head: '#ff3a44',
  armL: '#5d8fc0',
  armR: '#9cc4e4',
  legL: '#52652c',
  legR: '#9da347',
  tail: '#874f96',
  wingL: '#eba52e',
  wingR: '#f8cf58',
  extraHead: '#e8462a',
  extraArmL: '#337066',
  extraArmR: '#7cbfa0',
  maw: '#ff7a36',
  tentacle: '#ab72b4',
};
/** Sim parts that share a mask colour with another (a beast's legs). */
export const V2_PART_ALIAS: Readonly<Record<string, string>> = { foreL: 'armL', foreR: 'armR', hindL: 'legL', hindR: 'legR' };

/** Battle ranks 1..4 as indices 0..3. */
export type V2Rank = 0 | 1 | 2 | 3;

export interface V2ActorDef {
  id: string;
  heightUnits: number;
  /** index = rank − 1; a rank the pack does not have is drawn by the legacy billboard */
  ranks: readonly (V2RankSheet | undefined)[];
  clips: Readonly<Record<string, V2Clip>>;
  lights: readonly V2Light[];
}

export interface V2TextureDef {
  id: string;
  file: string;
  emit?: string;
  /** frames laid out in a row (1: a still) */
  frames: number;
  fps: number;
}

/** A prop light: where (world units from the anchor) and which legacy fire it burns like. */
export interface V2PropLight {
  x: number;
  y: number;
  kind: 'candle' | 'torch' | 'ember';
}

export interface V2PropDef {
  id: string;
  file: string;
  emit?: string;
  frameW: number;
  frameH: number;
  frames: number;
  fps: number;
  /** pixels per world unit the sheet was authored at */
  pxPerUnit: number;
  anchorX: number;
  anchorY: number;
  /** undefined: the pack says nothing (the legacy prop's own lights apply); []: it says "none" */
  lights?: readonly V2PropLight[];
}

export interface V2EnvDef {
  dungeon: string;
  textures: Readonly<Record<string, V2TextureDef>>;
  props: Readonly<Record<string, V2PropDef>>;
  backdrop?: string;
}

/** A light of a view model: a point of its cel (pixels from the cel's left top). */
export interface V2ViewLight {
  x: number;
  y: number;
  color: RGB;
  radius: number;
  flicker: number;
  /** where it is on each frame of a clip (the flame moves with the lantern); `x`/`y` where a clip has no track */
  track?: Readonly<Record<string, readonly (readonly [number, number])[]>>;
  /**
   * `"hero": true`: this light IS the hero's own carried light (the flame of the lantern held): the scene scales
   * it by the light meter and puts the hero's flame where it burns. When no light of a model says so, the first
   * light of the model that carries the hero's light source is taken for it.
   */
  hero?: boolean;
  /** the legacy light source it is (`lantern`, `torch`…): it is the hero's light only while the hero carries that kind */
  kind?: string;
}

export type V2Corner = 'bottom-left' | 'bottom-right' | 'bottom-center' | 'top-left' | 'top-right' | 'top-center';

export interface V2ViewModelDef {
  id: string;
  hand: 'off' | 'main' | 'both';
  corner: V2Corner;
  file: string;
  emit?: string;
  frameW: number;
  frameH: number;
  offsetX: number;
  offsetY: number;
  /**
   * false: the frames are composed for the whole frame with the battle HUD deck over their bottom (the sleeves run
   * on under it), so a fight does not lift them onto the deck's top edge. Default: lifted.
   */
  deckLift?: boolean;
  clips: Readonly<Record<string, V2Clip>>;
  lights: readonly V2ViewLight[];
}

export interface V2FxDef {
  id: string;
  file: string;
  emit?: string;
  frameW: number;
  frameH: number;
  frames: number;
  fps: number;
  anchorX: number;
  anchorY: number;
  blend: 'normal' | 'add';
  /** the whole sheet is light (unlit, with a halo) */
  emissive: boolean;
  space: 'world' | 'screen';
  /** world space: pixels per world unit the sheet was authored at */
  pxPerUnit: number;
  loop: boolean;
  /** legacy effect ids (fp/fx/combat `FxId`) this sheet plays instead of … */
  replaces: readonly string[];
  /** … or over (`"over": true`: the legacy effect keeps playing under it) */
  over: boolean;
  /**
   * The sheet shows blood (`"gore": true`, or an id with `blood` / `gore` in it): it is not played with the gore
   * setting off — the legacy effect's dry variant plays instead.
   */
  gore: boolean;
  /**
   * World space: the sheet STANDS ON THE FLOOR under the point it plays at (a seal in the floor plane, bones
   * climbing out of it): its anchor is put at height 0 instead of at the struck part.
   */
  ground?: boolean;
  /**
   * Screen-space sheets only: the sheet is authored at 1/`scale` of the frame and drawn `scale`× nearest-neighbour
   * (a 320×180 border with `"scale": 2` covers the 640×360 frame at a quarter of the memory). Integer 1..4;
   * absent = 1.
   */
  scale?: number;
}

/** Everything found under `assets/v2`, parsed. */
export interface V2Pack {
  actors: ReadonlyMap<string, V2ActorDef>;
  env: ReadonlyMap<string, V2EnvDef>;
  viewmodels: ReadonlyMap<string, V2ViewModelDef>;
  fx: ReadonlyMap<string, V2FxDef>;
  /** backdrop id → pack path */
  backdrops: ReadonlyMap<string, string>;
  /** pack path → URL of every PNG found */
  images: ReadonlyMap<string, string>;
  /** what was wrong with files that were skipped or patched (`path: reason`) */
  problems: readonly string[];
}
