/**
 * Canvas scene for Gravenhold (`village` and `dungeon_select` screens).
 *
 * Delegates all drawing and hit-testing to a `VillageArtAdapter` (default: `gravenholdArt()` from `render/env`).
 * Re-renders at ~10 fps (or immediately when the hovered building changes) to match the stepped pixel cadence.
 */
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

const FRAME_STEP_MS = 100; // 10 fps stepped animation (docs/ART_DIRECTION.md §7, §9)

export class VillageScene implements Scene {
  private tMs = 0;
  private lastBucket = -1;
  private lastHovered: BuildingId | null | undefined = undefined;
  private frameBuf: PixelBuffer | null = null;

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
    const bucket = Math.floor(this.tMs / FRAME_STEP_MS);
    if (bucket !== this.lastBucket || hovered !== this.lastHovered) {
      this.lastBucket = bucket;
      this.lastHovered = hovered;
      this.opts.getArt().draw(this.frameBuf, bucket * FRAME_STEP_MS, hovered);
    }
    putBuffer(g, this.frameBuf, 0, 0);
  }

  exit(): void {
    this.frameBuf = null;
    this.lastBucket = -1;
    this.lastHovered = undefined;
  }
}
