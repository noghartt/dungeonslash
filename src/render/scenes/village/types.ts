/**
 * Adapter contract between the village canvas scene / UI hotspots and the village environment art.
 *
 * `gravenholdArt()` from `src/render/env/` implements this interface structurally; `setVillageArt(...)`
 * allows swapping the active adapter (e.g. in tests).
 */
import type { BuildingId } from '../../../data/ids';
import type { PixelBuffer } from '../../pixel';

export interface BuildingRect {
  readonly id: BuildingId;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  /** Anchor in 640×360 virtual pixels where the floating nameplate sits above the building. */
  readonly labelX: number;
  readonly labelY: number;
}

export interface VillageArtAdapter {
  /** Hitbox rectangles for all 8 buildings in 640×360 virtual coordinates. */
  readonly rects: Readonly<Record<BuildingId, BuildingRect>>;
  /** Hit-test virtual 640×360 coordinates against the 8 buildings. */
  hit(x: number, y: number): BuildingId | null;
  /** Draw the Gravenhold frame at `tMs` with `hovered` highlighted into a PixelBuffer or Canvas2D context. */
  draw(target: PixelBuffer | CanvasRenderingContext2D, tMs: number, hovered: BuildingId | null): void;
}
