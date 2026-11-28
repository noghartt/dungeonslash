// Ordered (Bayer) dithering. The only dithering allowed in DungeonSlash art: it is stable frame to frame
// (no crawling noise) and reads as hand-placed pixel texture. See docs/ART_DIRECTION.md "Dithering".

/** 4x4 Bayer matrix, values 0..15. */
export const BAYER4: readonly number[] = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** 8x8 Bayer matrix, values 0..63. */
export const BAYER8: readonly number[] = (() => {
  const m: number[] = new Array(64);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      // M(2n) = [[4M, 4M+2], [4M+3, 4M+1]] with the 2x2 block chosen by the coarse cell.
      const b4 = BAYER4[(y & 3) * 4 + (x & 3)]!;
      m[y * 8 + x] = b4 * 4 + [0, 2, 3, 1][((y >> 2) << 1) | (x >> 2)]!;
    }
  }
  return m;
})();

/** Threshold in [0, 1) for pixel (x, y) from the 4x4 matrix (centred: (v + 0.5) / 16). */
export function bayer4(x: number, y: number): number {
  return (BAYER4[((y & 3) << 2) | (x & 3)]! + 0.5) / 16;
}

/** Threshold in [0, 1) for pixel (x, y) from the 8x8 matrix. */
export function bayer8(x: number, y: number): number {
  return (BAYER8[((y & 7) << 3) | (x & 7)]! + 0.5) / 64;
}

/**
 * Dithered step: map a continuous value v (0..1) to one of `steps` levels (0..steps-1) so that band edges
 * break up in a Bayer pattern instead of a hard contour.
 */
export function ditherStep(v: number, steps: number, x: number, y: number, matrix: 4 | 8 = 4): number {
  const t = matrix === 4 ? bayer4(x, y) : bayer8(x, y);
  const s = Math.floor(v * (steps - 1) + t);
  return s < 0 ? 0 : s > steps - 1 ? steps - 1 : s;
}

/** Pick between two colours with ordered dithering: returns `b` with probability ~t. */
export function ditherPick(a: number, b: number, t: number, x: number, y: number): number {
  return t > bayer4(x, y) ? b : a;
}

/** Pick from a list of colours (a ramp) by continuous position t in [0,1] with dithered transitions. */
export function ditherRamp(colors: readonly number[], t: number, x: number, y: number, matrix: 4 | 8 = 4): number {
  return colors[ditherStep(t, colors.length, x, y, matrix)]!;
}
