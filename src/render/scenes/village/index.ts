/**
 * Village canvas scene and art adapter (pure render module — no app/ or ui/ imports).
 *
 * Swapping in the environment artist's `src/render/env/` village art is a one-line change here:
 * pass the real `VillageArtAdapter` to `setVillageArt(...)` (or replace `createPlaceholderVillageArt()`).
 */
import { createPlaceholderVillageArt } from './placeholder';
import type { VillageArtAdapter } from './types';

export type { BuildingRect, VillageArtAdapter } from './types';
export { PLACEHOLDER_BUILDING_RECTS, createPlaceholderVillageArt } from './placeholder';
export { VillageScene } from './scene';
export type { VillageSceneOptions } from './scene';

let activeArt: VillageArtAdapter | null = null;

/** Active village art adapter (lazy-created on first use so node tests pay nothing at import time). */
export function getVillageArt(): VillageArtAdapter {
  if (!activeArt) activeArt = createPlaceholderVillageArt();
  return activeArt;
}

/** Swap the village art implementation (e.g. when `src/render/env/village` lands). */
export function setVillageArt(adapter: VillageArtAdapter | null): void {
  activeArt = adapter;
}
