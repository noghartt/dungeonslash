// Lit frame compositor: the ADR 0009 pipeline in one place.
//
//   albedo (fully lit scene) -> x light map -> + emissive (unlit) -> + overlays -> palette clamp -> canvas
//
//   const frame = new LitFrame(640, 360, { ambient: AMBIENT.crypt });
//   frame.albedo.copyFrom(staticBackground);      // draw everything lit by "daylight"
//   frame.albedo.blit(heroBuf, x, y);
//   frame.light(lights, tMs);                     // multiply
//   frame.out.blit(flamesBuf, fx, fy);            // emissive art, unlit
//   frame.present(ctx);                           // quantize + putImageData

import { PixelBuffer } from './buffer';
import { LightMap, type Light, type LightMapOptions } from './light';
import { quantize } from './post';
import { putBuffer, type AnyCtx } from './canvas';

export class LitFrame {
  readonly w: number;
  readonly h: number;
  /** Draw the fully lit scene here each frame. */
  readonly albedo: PixelBuffer;
  readonly lightMap: LightMap;

  constructor(w: number, h: number, opts: LightMapOptions = {}) {
    this.w = w;
    this.h = h;
    this.albedo = new PixelBuffer(w, h);
    this.lightMap = new LightMap(w, h, opts);
  }

  /** Multiply the albedo by the light map for these lights (in place); returns the lit buffer. */
  light(lights: readonly Light[], tMs: number): PixelBuffer {
    this.lightMap.render(lights, tMs).apply(this.albedo);
    return this.albedo;
  }

  /** The lit buffer (same memory as albedo after light()); draw emissives/overlays into it. */
  get out(): PixelBuffer {
    return this.albedo;
  }

  /** Clamp to the master palette and write to a canvas context. */
  present(ctx: AnyCtx, opts: { quantize?: boolean; x?: number; y?: number } = {}): void {
    if (opts.quantize !== false) quantize(this.albedo);
    putBuffer(ctx, this.albedo, opts.x ?? 0, opts.y ?? 0);
  }
}
