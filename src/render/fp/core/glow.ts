// Emissive halos (assets v2, ADR 0036): a v2 sprite's emissive pixels (flames, eyes, glass) are left unlit like
// every emissive, and they also LIGHT what is right around them — a few pixels of their own colour added to the
// light buffer before the compose pass, so the halo is the ordinary relight of whatever lies there (the stone
// behind a flame warms a step, the brow over a lit eye lifts) and stays on the palette, stepped like every light.
//
// The pass costs nothing when no sprite with `glow` was drawn (the G-buffer's glow rows are empty), which is
// every frame of the procedural art.
//
// This is the smallest of the screen-space light effects; god rays, auras and border glows are a later pass, and
// they hook in at the same place (`FpRenderer.render`, between the world light and the compose: see `FpPass`).

import { FP_GLOW, type FpGBuffer } from './gbuffer';

/** Halo reach in screen pixels, and the light it adds per ring (× the emitter's colour). */
export const GLOW_RADIUS = 3;
export const GLOW_RINGS: readonly number[] = [0.5, 0.3, 0.14];

export interface FpGlowScratch {
  /** strongest halo weight that reached a pixel this frame (0 = none) */
  weight: Float32Array;
  /** the emitter colour that gave it */
  color: Uint32Array;
  touched: Int32Array;
  /** kernel: dx, dy, weight */
  kernel: Float32Array;
}

export function createGlowScratch(w: number, h: number): FpGlowScratch {
  const k: number[] = [];
  for (let dy = -GLOW_RADIUS; dy <= GLOW_RADIUS; dy++) {
    for (let dx = -GLOW_RADIUS; dx <= GLOW_RADIUS; dx++) {
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d === 0 || d > GLOW_RADIUS + 0.3) continue;
      k.push(dx, dy, GLOW_RINGS[Math.min(GLOW_RINGS.length - 1, Math.max(0, Math.round(d) - 1))]!);
    }
  }
  return { weight: new Float32Array(w * h), color: new Uint32Array(w * h), touched: new Int32Array(w * h), kernel: Float32Array.from(k) };
}

/**
 * Add the halos of this frame's glowing emissive pixels to the light buffer `rgb` (w·h·3 multipliers). Every lit
 * pixel takes the strongest ring that reaches it (halos do not pile up inside a flame's outline). Returns how
 * many pixels were lifted.
 */
export function glowPass(g: FpGBuffer, rgb: Float32Array, scratch: FpGlowScratch, gain = 1): number {
  if (g.glowY0 > g.glowY1) return 0;
  const W = g.w;
  const H = g.h;
  const act = g.actor;
  const emi = g.emissive;
  const nrm = g.normal;
  const alb = g.albedo.data;
  const { weight, color, touched, kernel } = scratch;
  const kn = kernel.length;
  const GLOW = FP_GLOW;
  let n = 0;
  const y1 = Math.min(H - 1, g.glowY1);
  for (let y = Math.max(0, g.glowY0); y <= y1; y++) {
    let i = y * W;
    for (let x = 0; x < W; x++, i++) {
      if ((act[i]! & GLOW) === 0) continue;
      const c = alb[i]!;
      for (let k = 0; k < kn; k += 3) {
        const nx = x + kernel[k]!;
        const ny = y + kernel[k + 1]!;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        // other emissives are unlit anyway; the void stays the void
        if (emi[j] !== 0 || nrm[j] === 0) continue;
        const wgt = kernel[k + 2]!;
        const had = weight[j]!;
        if (wgt <= had) continue;
        if (had === 0) touched[n++] = j;
        weight[j] = wgt;
        color[j] = c;
      }
    }
  }
  const k255 = gain / 255;
  for (let t = 0; t < n; t++) {
    const j = touched[t]!;
    const wgt = weight[j]! * k255;
    const c = color[j]!;
    weight[j] = 0;
    const o = j * 3;
    rgb[o] = rgb[o]! + (c & 255) * wgt;
    rgb[o + 1] = rgb[o + 1]! + ((c >>> 8) & 255) * wgt;
    rgb[o + 2] = rgb[o + 2]! + ((c >>> 16) & 255) * wgt;
  }
  return n;
}
