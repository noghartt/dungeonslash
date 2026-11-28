// DOM side of the toolkit: PixelBuffer -> canvas, and a keyed offscreen-canvas cache.
// Everything else in src/render/pixel is DOM-free.

import type { PixelBuffer } from './buffer';
import type { Sprite } from './sprite';
import { ArtCache } from './cache';

export type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;
export type AnyCtx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export function createCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** 2D context with smoothing off (nearest-neighbour everything). */
export function ctx2d(c: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = c.getContext('2d', { willReadFrequently: false });
  if (!ctx) throw new Error('2d context unavailable');
  ctx.imageSmoothingEnabled = false;
  return ctx;
}

/** ImageData view over a PixelBuffer's memory (no copy). */
export function toImageData(buf: PixelBuffer): ImageData {
  return new ImageData(new Uint8ClampedArray(buf.data.buffer as ArrayBuffer, buf.data.byteOffset, buf.w * buf.h * 4), buf.w, buf.h);
}

/** Write a PixelBuffer into a context at (x, y) (replaces pixels, including transparent ones). */
export function putBuffer(ctx: AnyCtx, buf: PixelBuffer, x = 0, y = 0): void {
  ctx.putImageData(toImageData(buf), x, y);
}

/** New canvas holding the buffer. */
export function bufferToCanvas(buf: PixelBuffer): HTMLCanvasElement {
  const c = createCanvas(buf.w, buf.h);
  putBuffer(ctx2d(c), buf);
  return c;
}

/** Draw a PixelBuffer with alpha compositing (drawImage of a cached canvas; for static art). */
export function drawBuffer(ctx: AnyCtx, buf: PixelBuffer, x: number, y: number, opts: { flipX?: boolean } = {}): void {
  const c = canvasFor(buf);
  if (opts.flipX) {
    ctx.save();
    ctx.translate(Math.round(x) + buf.w, Math.round(y));
    ctx.scale(-1, 1);
    ctx.drawImage(c, 0, 0);
    ctx.restore();
  } else {
    ctx.drawImage(c, Math.round(x), Math.round(y));
  }
}

const bufferCanvases = new WeakMap<PixelBuffer, HTMLCanvasElement>();

/** Canvas for a buffer, cached per buffer instance (rebuild by passing a new buffer). */
export function canvasFor(buf: PixelBuffer): HTMLCanvasElement {
  let c = bufferCanvases.get(buf);
  if (!c) {
    c = bufferToCanvas(buf);
    bufferCanvases.set(buf, c);
  }
  return c;
}

export function spriteCanvas(s: Sprite): HTMLCanvasElement {
  return canvasFor(s.buf);
}

/** Shared cache of generated canvases. */
const sharedCanvases = new ArtCache<HTMLCanvasElement>();
export function cachedCanvas(key: string, build: () => HTMLCanvasElement | PixelBuffer): HTMLCanvasElement {
  return sharedCanvases.get(key, () => {
    const made = build();
    return made instanceof HTMLCanvasElement ? made : bufferToCanvas(made);
  });
}
