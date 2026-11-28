/**
 * The title scene: art-env's title backdrop (src/render/env/title.ts — the Crimson Cathedral under the blood
 * moon, Gravenhold's lights, the hunter with his lantern) behind the title screen and its settings.
 *
 * `renderTitle(t)` repaints the whole 640×360 frame (fog, light map, crows, ash), which costs several
 * milliseconds, so the scene repaints at TITLE_FPS into an offscreen canvas and blits that every frame. The
 * art's own motion is stepped (crows flap at 8 fps), so nothing is lost.
 */
import { renderTitle } from '../../render/env';
import { toImageData } from '../../render/pixel/canvas';
import type { Scene, SceneContext } from '../../render/stage';

/** Repaints per second. */
export const TITLE_FPS = 12;

export class TitleScene implements Scene {
  private frame: HTMLCanvasElement | null = null;
  private frameCtx: CanvasRenderingContext2D | null = null;
  private timeMs = 0;
  private paintedAt = Number.NEGATIVE_INFINITY;
  /** Repaints so far (tests, profiling). */
  paints = 0;

  enter(ctx: SceneContext): void {
    const canvas = ctx.stage.canvas.ownerDocument.createElement('canvas');
    canvas.width = ctx.width;
    canvas.height = ctx.height;
    this.frame = canvas;
    this.frameCtx = canvas.getContext('2d');
    this.paintedAt = Number.NEGATIVE_INFINITY;
    this.paint();
  }

  update(dtMs: number): void {
    this.timeMs += dtMs;
    if (this.timeMs - this.paintedAt >= 1000 / TITLE_FPS) this.paint();
  }

  render(g: CanvasRenderingContext2D): void {
    if (this.frame) g.drawImage(this.frame, 0, 0);
  }

  exit(): void {
    // keep `timeMs`: coming back to the title continues the night instead of restarting it
    this.frame = null;
    this.frameCtx = null;
  }

  private paint(): void {
    if (!this.frameCtx) return;
    this.paintedAt = this.timeMs;
    this.frameCtx.putImageData(toImageData(renderTitle(this.timeMs)), 0, 0);
    this.paints++;
  }
}
