/**
 * App-shell glue for the Gravenhold canvas scene: shared hover signal and scene registration.
 * Keeps `src/render/scenes/village/` free of `app/` and UI signal dependencies.
 */
import { signal } from '@preact/signals';
import { registerScene } from '../../app/scenes';
import type { BuildingId } from '../../data/ids';
import { VillageScene, getVillageArt } from '../../render/scenes/village';

/** Currently hovered building in Gravenhold (shared between canvas hotspots, dock buttons and the scene). */
export const villageHovered = signal<BuildingId | null>(null);

let registered = false;

/** Register the Gravenhold canvas scene for `village` and `dungeon_select`. Idempotent. */
export function registerVillageScene(): void {
  if (registered) return;
  registered = true;
  registerScene('village', () => new VillageScene({ getArt: getVillageArt, getHovered: () => villageHovered.peek() }));
  registerScene('dungeon_select', () => new VillageScene({ getArt: getVillageArt, getHovered: () => null, pinnedHighlight: 'gate' }));
}
