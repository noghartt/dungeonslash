/**
 * Village canvas scene and art adapter (pure render module — no app/ or ui/ imports).
 *
 * Backed by `src/render/env/` Gravenhold art (`gravenholdArt()` + `villageLayout()`).
 */
import { gravenholdArt, villageLayout, type VillageBuilding } from '../../env';
import { villageArtVersion } from './scene';
import type { VillageArtAdapter } from './types';

export type { BuildingRect, VillageArtAdapter } from './types';
export type { VillageBuilding };
export { VillageScene, villageArtVersion } from './scene';
export type { VillageSceneOptions } from './scene';

let activeArt: VillageArtAdapter | null = null;

/** Active village art adapter (lazy-created from `gravenholdArt()` so node tests pay nothing at import time). */
export function getVillageArt(): VillageArtAdapter {
  // (read, so a component that lays its hotspots out from the adapter is redrawn when the art's layout changes)
  void villageArtVersion.value;
  if (!activeArt) activeArt = gravenholdArt();
  return activeArt;
}

/** Swap the village art implementation (passing `null` restores `gravenholdArt()`). */
export function setVillageArt(adapter: VillageArtAdapter | null): void {
  activeArt = adapter;
}

/** Gravenhold building silhouettes (rects, polygons, doors, label anchors) in back-to-front paint order. */
export function getVillageLayout(): readonly VillageBuilding[] {
  void villageArtVersion.value;
  return villageLayout().buildings;
}
