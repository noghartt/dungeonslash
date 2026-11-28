// Tiny 3x5 bitmap font for labelling generated PNGs (spectrograms, waveforms). Uppercase, digits, a little punctuation.
// Each glyph is 5 rows of 3 bits (MSB = left).
const G = {
  A: [2, 5, 7, 5, 5], B: [6, 5, 6, 5, 6], C: [3, 4, 4, 4, 3], D: [6, 5, 5, 5, 6], E: [7, 4, 6, 4, 7], F: [7, 4, 6, 4, 4],
  G: [3, 4, 5, 5, 3], H: [5, 5, 7, 5, 5], I: [7, 2, 2, 2, 7], J: [1, 1, 1, 5, 2], K: [5, 5, 6, 5, 5], L: [4, 4, 4, 4, 7],
  M: [5, 7, 7, 5, 5], N: [6, 5, 5, 5, 5], O: [2, 5, 5, 5, 2], P: [6, 5, 6, 4, 4], Q: [2, 5, 5, 3, 1], R: [6, 5, 6, 5, 5],
  S: [3, 4, 2, 1, 6], T: [7, 2, 2, 2, 2], U: [5, 5, 5, 5, 7], V: [5, 5, 5, 5, 2], W: [5, 5, 7, 7, 5], X: [5, 5, 2, 5, 5],
  Y: [5, 5, 2, 2, 2], Z: [7, 1, 2, 4, 7],
  0: [7, 5, 5, 5, 7], 1: [2, 6, 2, 2, 7], 2: [6, 1, 2, 4, 7], 3: [6, 1, 2, 1, 6], 4: [5, 5, 7, 1, 1],
  5: [7, 4, 6, 1, 6], 6: [3, 4, 7, 5, 7], 7: [7, 1, 2, 2, 2], 8: [7, 5, 7, 5, 7], 9: [7, 5, 7, 1, 6],
  '.': [0, 0, 0, 0, 2], ',': [0, 0, 0, 2, 4], ':': [0, 2, 0, 2, 0], '-': [0, 0, 7, 0, 0], '+': [0, 2, 7, 2, 0],
  '/': [1, 1, 2, 4, 4], '_': [0, 0, 0, 0, 7], '(': [1, 2, 2, 2, 1], ')': [4, 2, 2, 2, 4], '%': [5, 1, 2, 4, 5],
  '=': [0, 7, 0, 7, 0], '<': [1, 2, 4, 2, 1], '>': [4, 2, 1, 2, 4], '#': [5, 7, 5, 7, 5], ' ': [0, 0, 0, 0, 0], '?': [6, 1, 2, 0, 2],
};

export const textWidth = (text, scale = 1) => text.length * 4 * scale - scale;

/** Draw `text` onto a Canvas (see image.mjs) at x,y with integer scale. Lower-case is drawn as upper-case. */
export function drawText(canvas, x, y, text, color = [255, 255, 255, 255], scale = 1) {
  let cx = x;
  for (const ch of String(text).toUpperCase()) {
    const glyph = G[ch] ?? G['?'];
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 3; c++) {
        if (glyph[r] & (4 >> c)) canvas.rect(cx + c * scale, y + r * scale, scale, scale, color);
      }
    }
    cx += 4 * scale;
  }
}
