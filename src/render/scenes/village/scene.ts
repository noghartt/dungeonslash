/**
 * Canvas scene for Gravenhold (`village` and `dungeon_select` screens).
 *
 * Delegates all drawing and hit-testing to a `VillageArtAdapter` (default: `gravenholdArt()` from `render/env`).
 * Re-renders at ~10 fps (or immediately when the hovered building changes) to match the stepped pixel cadence.
 */
import { signal } from '@preact/signals';
import type { BuildingId } from '../../../data/ids';
import { VIEW_H, VIEW_W } from '../../../data/ids';
import { PixelBuffer, putBuffer } from '../../pixel';
import type { Scene, SceneContext } from '../../stage';
import type { VillageArtAdapter } from './types';

export interface VillageSceneOptions {
  /** Adapter providing the night village art. */
  getArt: () => VillageArtAdapter;
  /** Live hovered building reader (e.g. a Preact signal). */
  getHovered: () => BuildingId | null;
  /** Optional pinned highlight (used by the Gravedigger's Gate screen). */
  pinnedHighlight?: BuildingId | null;
}

/**
 * Counts the changes of the village art's LAYOUT while a village scene runs (assets v2, ADR 0036: the painted
 * street of the pack arrives after the screen is up, or the player switches the art set — the buildings then
 * stand elsewhere). `getVillageArt()` / `getVillageLayout()` read it, so the hub's hotspots follow the picture.
 */
export const villageArtVersion = signal(0);

const FRAME_STEP_MS = 100; // 10 fps stepped animation (docs/ART_DIRECTION.md §7, §9)

export class VillageScene implements Scene {
  private tMs = 0;
  private lastBucket = -1;
  private lastHovered: BuildingId | null | undefined = undefined;
  private frameBuf: PixelBuffer | null = null;
  private lastRects: unknown = null;

  constructor(private readonly opts: VillageSceneOptions) {}

  enter(ctx: SceneContext): void {
    this.tMs = 0;
    this.lastBucket = -1;
    this.lastHovered = undefined;
    this.frameBuf = new PixelBuffer(ctx.width || VIEW_W, ctx.height || VIEW_H);
  }

  update(dtMs: number): void {
    this.tMs += dtMs;
  }

  render(g: CanvasRenderingContext2D): void {
    if (!this.frameBuf) this.frameBuf = new PixelBuffer(VIEW_W, VIEW_H);
    const hovered = this.opts.pinnedHighlight !== undefined ? this.opts.pinnedHighlight : this.opts.getHovered();
    const art = this.opts.getArt();
    // the art under the adapter changed its layout: tell the components that laid their hotspots out from it
    const rects = art.rects;
    if (rects !== this.lastRects) {
      if (this.lastRects) villageArtVersion.value += 1;
      this.lastRects = rects;
      this.lastBucket = -1;
    }
    const bucket = Math.floor(this.tMs / FRAME_STEP_MS);
    if (bucket !== this.lastBucket || hovered !== this.lastHovered) {
      this.lastBucket = bucket;
      this.lastHovered = hovered;
      art.draw(this.frameBuf, bucket * FRAME_STEP_MS, hovered);
    }
    putBuffer(g, this.frameBuf, 0, 0);
  }

  exit(): void {
    this.frameBuf = null;
    this.lastBucket = -1;
    this.lastHovered = undefined;
  }
}
