/**
 * The game's first-person frame (ADR 0025): the fp renderer (src/render/fp) at the STAGE's 640 × 360 with the
 * catalog's focal length. Not a rescale of the 480 × 270 catalog frames: the same pixels per world unit, a wider
 * field of view (≈ 86° instead of 70°). So every billboard authored for a rank distance still blits 1:1, one
 * renderer pixel is one UI pixel, and the Preact overlay (640 × 360 virtual pixels) lies over it unchanged.
 *
 * One `GameFrame` is shared by every first-person scene (room, battle): the renderer's G-buffer, light buffer and
 * frame are a few megabytes, and only one scene runs at a time.
 */
import { VIEW_H, VIEW_W } from '../../../data/ids';
import { PixelBuffer } from '../../pixel/buffer';
import { createCanvas, ctx2d, putBuffer } from '../../pixel/canvas';
import { FpRenderer, type FpFrameStats, type FpScene } from '../../fp/core';
import type { ViewModelFrame } from '../../fp/viewmodels';

export const GAME_W = VIEW_W;
export const GAME_H = VIEW_H;
/**
 * Screen row of the horizon in game: a hair below the middle, so the vault reads above the top HUD strip and the
 * rank-1 enemy's feet (horizon + 114) stand just above the battle deck (y 290).
 */
export const GAME_HORIZON = 172;
/** Lit frames per second (ART_DIRECTION §7: a scene re-lights at most ~12–15 times a second). */
export const COMPOSE_FPS = 15;
export const COMPOSE_MS = 1000 / COMPOSE_FPS;

/** The catalog's frame (view models are authored in it). */
const BOX_W = 480;
const BOX_H = 270;

/**
 * Where a view-model frame authored in the 480 × 270 box goes in the game frame: hands hang from the bottom
 * corners, so the right hand moves with the right edge, the left hand stays on the left one, both drop to the
 * bottom edge.
 */
export function handOffset(frame: ViewModelFrame & { anchor?: 'bl' | 'br' | 'bc' }): readonly [number, number] {
  const anchor = frame.anchor ?? (frame.x + frame.buf.w / 2 >= BOX_W / 2 ? 'br' : 'bl');
  const dx = anchor === 'br' ? GAME_W - BOX_W : anchor === 'bc' ? Math.round((GAME_W - BOX_W) / 2) : 0;
  return [dx, GAME_H - BOX_H];
}

export class GameFrame {
  readonly renderer = new FpRenderer(GAME_W, GAME_H);
  /** the composed picture (palette colours) */
  readonly buf = new PixelBuffer(GAME_W, GAME_H);
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  /** core stats of the last `render` */
  stats: FpFrameStats | null = null;

  /** Render the world into `buf`. Draw the screen-space layers into `buf` afterwards, then `commit()`. */
  render(scene: FpScene): PixelBuffer {
    this.stats = this.renderer.render(scene, this.buf).stats;
    return this.buf;
  }

  /** Copy `buf` to the presentation canvas (once per composed frame). */
  commit(): void {
    if (!this.canvas) {
      this.canvas = createCanvas(GAME_W, GAME_H);
      this.ctx = ctx2d(this.canvas);
    }
    putBuffer(this.ctx!, this.buf);
  }

  /** Present the last committed frame (every animation frame), offset by a shake. */
  present(g: CanvasRenderingContext2D, dx = 0, dy = 0): void {
    if (dx !== 0 || dy !== 0 || !this.canvas) {
      g.fillStyle = '#050408';
      g.fillRect(0, 0, GAME_W, GAME_H);
    }
    if (this.canvas) g.drawImage(this.canvas, dx, dy);
  }
}

let shared: GameFrame | undefined;

export function gameFrame(): GameFrame {
  return (shared ??= new GameFrame());
}
