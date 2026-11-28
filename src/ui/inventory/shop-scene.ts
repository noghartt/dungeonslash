/**
 * The canvas behind a village shop screen: art-env's interior vignette of the building (320×180, lit, flickering
 * candles) at 2× under the counter and the inventory panels. The building comes from the route (`?building=`).
 * The vignette is re-rendered a few times a second (flicker), not every frame.
 */
import { route } from '../../app/router';
import { isBuildingId } from '../../data/ids';
import type { BuildingId } from '../../data/ids';
import { INTERIOR_H, INTERIOR_W, renderInterior } from '../../render/env';
import { putBuffer } from '../../render/pixel/canvas';
import type { Scene, SceneContext } from '../../render/stage';

const FRAME_MS = 125;

export class ShopScene implements Scene {
  private t = 0;
  private drawnAt = -Infinity;
  private drawn: BuildingId | null = null;
  private buf: HTMLCanvasElement | null = null;
  private w = 640;
  private h = 360;

  enter(ctx: SceneContext): void {
    this.w = ctx.width;
    this.h = ctx.height;
    this.t = 0;
    this.drawnAt = -Infinity;
    this.drawn = null;
  }

  update(dtMs: number): void {
    this.t += dtMs;
  }

  private building(): BuildingId {
    const raw = route.peek().params['building'] ?? 'market';
    return isBuildingId(raw) ? raw : 'market';
  }

  render(g: CanvasRenderingContext2D): void {
    const id = this.building();
    if (!this.buf) {
      this.buf = document.createElement('canvas');
      this.buf.width = INTERIOR_W;
      this.buf.height = INTERIOR_H;
    }
    if (id !== this.drawn || this.t - this.drawnAt >= FRAME_MS) {
      const ctx = this.buf.getContext('2d');
      if (ctx) putBuffer(ctx, renderInterior(id, this.t));
      this.drawn = id;
      this.drawnAt = this.t;
    }
    g.imageSmoothingEnabled = false;
    g.drawImage(this.buf, 0, 0, INTERIOR_W, INTERIOR_H, 0, 0, this.w, this.h);
  }

  exit(): void {
    this.buf = null;
  }
}
