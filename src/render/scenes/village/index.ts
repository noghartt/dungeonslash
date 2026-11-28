/**
 * Village canvas scene registration and shared hover state.
 *
 * Swapping in the environment artist's `src/render/env/` village art is a one-line change here:
 * pass the real `VillageArtAdapter` to `setVillageArt(...)` (or replace `createPlaceholderVillageArt()`).
 */
import { signal } from '@preact/signals';
import { registerScene } from '../../../app/scenes';
import type { BuildingId } from '../../../data/ids';
import { createPlaceholderVillageArt } from './placeholder';
import { VillageScene } from './scene';
import type { VillageArtAdapter } from './types';

export type { BuildingRect, VillageArtAdapter } from './types';
export { PLACEHOLDER_BUILDING_RECTS, createPlaceholderVillageArt } from './placeholder';
export { VillageScene } from './scene';

/** Currently hovered building in Gravenhold (shared between canvas hotspots, dock buttons and the scene). */
export const villageHovered = signal<BuildingId | null>(null);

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

/** Register the Gravenhold canvas scene for `village` and `dungeon_select`. Idempotent. */
let registered = false;
export function registerVillageScene(): void {
  if (registered) return;
  registered = true;
  registerScene('village', () => new VillageScene({ getArt: getVillageArt, getHovered: () => villageHovered.peek() }));
  registerScene('dungeon_select', () => new VillageScene({ getArt: getVillageArt, getHovered: () => null, pinnedHighlight: 'gate' }));
}
