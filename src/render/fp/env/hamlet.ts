// The candle gate's street, viewed from the cemetery. Mirroring repeated gables makes a suburb,
// not an old settlement: every lot has a different trade, footprint, eave line and condition.
import { PixelBuffer } from '../../pixel/buffer';
import { PAL } from '../../pixel/palette';
import { hash3 } from '../../pixel/prng';
type House = 'granary' | 'cottage' | 'chapel' | 'inn' | 'ruin' | 'smith' | 'watch';
export function drawHamlet(b: PixelBuffer) {
  const s = PAL.stone,
    n = PAL.night,
    r = PAL.rust,
    g = PAL.gold;
  const facade = (kind: House, x: number, y: number, w: number, h: number, seed: number) => {
    const left = x - w * 0.5,
      right = x + w * 0.5,
      top = y - h,
      mid = y - h * 0.47,
      sign = x < 237 ? 1 : -1;
    const front = kind === 'inn' || kind === 'granary',
      stone = kind === 'chapel' || kind === 'watch' || kind === 'ruin',
      grey = stone ? n : s;
    // Broad faces painted first, then the moon-side return, beams, doors and roof.
    b.fillRect(left, top, w, h, (px, py) => {
      const joint = Math.floor(py - top) % 5 === 0 || (Math.floor(px - left) + (Math.floor((py - top) / 5) % 2) * 5) % 12 === 0;
      return grey[stone ? (joint ? 2 : 3 + (hash3(px >> 3, py >> 2, seed) % 2)) : kind === 'smith' ? 2 : 3]!;
    });
    b.fillPolygon(
      [
        [right, top],
        [right + w * 0.22, top - h * 0.14],
        [right + w * 0.22, y - h * 0.14],
        [right, y],
      ],
      grey[2]!,
    );
    if (front) {
      b.fillRect(left - 2, top - 1, w + 4, h * 0.5, s[4]!);
      b.fillRect(left - 3, mid, w + 6, 3, r[1]!);
      for (let xx = left; xx <= right; xx += Math.max(5, w * 0.2)) b.fillRect(xx, top, 2, h * 0.51, r[1]!);
      for (let j = 0; j < 4; j++) b.line(left + (w * j) / 4, mid - 2, left + (w * (j + 0.6)) / 4, top + 2, r[2]!);
    }
    const doorX = x + sign * w * 0.13,
      dw = Math.max(4, w * 0.16),
      dh = h * (kind === 'chapel' ? 0.7 : 0.44);
    b.fillRect(doorX - dw * 0.5, y - dh, dw, dh, s[1]!);
    b.line(doorX - dw * 0.5, y - dh, doorX - dw * 0.5, y - 1, grey[4]!);
    const lit = kind === 'inn' || kind === 'smith' || kind === 'chapel';
    for (let i = 0; i < (w > 40 ? 4 : 2); i++) {
      const xx = left + w * 0.1 + i * ((w * 0.78) / (w > 40 ? 3 : 1)),
        yy = front ? top + 3 : top + h * 0.22,
        ww = Math.max(2, w * 0.1),
        hh = Math.max(3, h * 0.2);
      b.fillRect(xx - 1, yy - 1, ww + 2, hh + 2, s[1]!);
      b.fillRect(xx, yy, ww, hh, (px, py) => (lit && i !== 2 ? (py < yy + hh * 0.4 ? g[4]! : r[4]!) : n[2]!));
      b.line(xx + ww * 0.5, yy, xx + ww * 0.5, yy + hh, s[1]!);
      b.line(xx, yy + hh * 0.6, xx + ww, yy + hh * 0.6, s[1]!);
    }
    const rise = kind === 'chapel' ? h * 0.95 : kind === 'smith' ? h * 0.32 : kind === 'granary' ? h * 0.4 : h * 0.64,
      peak = x - w * 0.24;
    if (kind === 'ruin') {
      b.fillPolygon(
        [
          [left - 2, top],
          [peak, top - rise],
          [x, top - rise * 0.4],
          [x - 3, top - 1],
        ],
        n[3]!,
      );
      for (let i = 0; i < 4; i++) b.line(x + i * 4, top - rise * 0.66 + i * 2, right + i, top + 1, r[1]!);
      b.fillRect(right - 4, top - 7, 6, 13, grey[3]!);
      b.line(x + 2, top + 2, x, mid, grey[1]!);
    } else if (kind === 'watch') {
      b.fillRect(left - 3, top - 1, w + 6, 4, n[2]!);
      for (let xx = left - 3; xx <= right; xx += 5) b.fillRect(xx, top - 5, 3, 6, n[3]!);
      b.line(x, top, x, top - h * 0.75, s[1]!);
      b.fillPolygon(
        [
          [x, top - h * 0.72],
          [x + w * 0.6, top - h * 0.64],
          [x + 1, top - h * 0.5],
        ],
        PAL.blood[2]!,
      );
    } else {
      const roof = (px: number, py: number) => {
        const course = Math.floor(py + px * 0.16) % 4,
          shingle = hash3(px >> 2, py >> 1, seed) % 6;
        return course === 0 && shingle !== 0 ? n[4]! : course === 1 ? s[2]! : shingle === 0 ? s[4]! : s[3]!;
      };
      b.fillPolygon(
        [
          [left - 4, top + 1],
          [peak, top - rise],
          [right + w * 0.08, top - rise * 0.77],
          [right + w * 0.27, top - h * 0.13],
          [right + 4, top + 2],
        ],
        roof,
      );
      if (front || kind === 'chapel') {
        b.fillPolygon(
          [
            [left - 1, top],
            [peak, top - rise + 2],
            [x + 1, top],
          ],
          grey[4]!,
        );
        b.line(peak, top - rise + 1, peak, top, r[1]!);
        b.line(left - 2, top + 2, peak, top - rise, r[1]!);
        b.line(peak, top - rise, x + 2, top, r[1]!);
        if (kind === 'chapel') {
          b.fillRect(peak - 2, top - rise - 8, 4, 10, s[2]!);
          b.line(peak, top - rise - 15, peak, top - rise - 6, s[4]!);
          b.line(peak - 3, top - rise - 12, peak + 3, top - rise - 12, s[4]!);
        }
      }
      b.line(peak, top - rise, right + w * 0.08, top - rise * 0.77, PAL.blood[3]!);
      b.line(left - 3, top + 2, right + 3, top + 2, s[1]!);
      if (kind !== 'chapel') {
        const xx = right - w * 0.18,
          sz = Math.max(3, w * 0.115);
        b.fillRect(xx, top - rise * 0.91 - 5, sz, rise * 0.55 + 5, n[3]!);
        b.fillRect(xx - 1, top - rise * 0.91 - 6, sz + 2, 2, n[5]!);
      }
    }
    if (kind === 'inn') {
      const xx = right + w * 0.22;
      b.line(right, mid, xx + 9, mid, r[4]!);
      b.line(xx + 6, mid, xx + 6, mid + 5, s[4]!);
      b.fillRect(xx, mid + 5, 11, 7, r[4]!);
      b.fillRect(xx + 1, mid + 6, 9, 5, r[2]!);
      b.line(xx + 3, mid + 9, xx + 7, mid + 7, g[4]!);
    }
    if (kind === 'smith') {
      b.fillRect(left + 4, mid + 1, Math.max(6, w * 0.28), h * 0.41, r[1]!);
      b.fillEllipse(left + 5, y - 7, 9, 6, r[5]!);
      b.line(left + 3, y - 1, left + 13, y - 1, g[4]!);
    }
  };
  facade('granary', 208, 166, 19, 10, 2);
  facade('watch', 267, 165, 14, 24, 5);
  facade('chapel', 186, 171, 30, 24, 7);
  facade('cottage', 285, 172, 31, 18, 6);
  facade('smith', 149, 181, 44, 25, 3);
  facade('ruin', 321, 178, 41, 31, 2);
  facade('inn', 97, 188, 53, 38, 1);
  facade('granary', 376, 187, 51, 33, 9);
  facade('ruin', 37, 198, 58, 44, 7);
  facade('chapel', 438, 202, 60, 44, 2);
  // A shingled well-house in the gap between the farrier and inn.
  const x = 159,
    y = 190;
  b.fillEllipse(x - 10, y - 5, 20, 7, n[1]!);
  b.fillRect(x - 8, y - 9, 16, 7, n[3]!);
  b.fillEllipse(x - 9, y - 12, 18, 6, n[5]!);
  b.fillEllipse(x - 7, y - 11, 14, 3, n[1]!);
  for (const dx of [-7, 7]) b.fillRect(x + dx, y - 24, 2, 15, r[2]!);
  b.fillPolygon(
    [
      [x - 12, y - 22],
      [x - 3, y - 31],
      [x + 11, y - 24],
    ],
    n[3]!,
  );
  b.line(x - 12, y - 22, x - 3, y - 31, n[5]!);
  b.line(x + 1, y - 25, x + 1, y - 12, r[3]!);
  // Short, sagging cemetery fence and the toll gibbet outside the watch house.
  for (const [l, yy, size] of [
    [28, 207, 59],
    [339, 195, 53],
    [118, 184, 25],
  ] as const) {
    for (let a = 0; a < size; a += 7) {
      const z = yy + Math.sin(a * 0.08) * 1.4;
      b.line(l + a, z, l + a, z - 7, n[1]!);
      b.set(l + a, z - 8, n[4]!);
      if (a < size - 7) b.line(l + a, z - 4, l + a + 7, z - 3, n[2]!);
    }
  }
  b.fillRect(309, 155, 3, 36, r[2]!);
  b.fillRect(308, 155, 15, 3, r[3]!);
  b.line(312, 164, 319, 157, r[4]!);
  b.line(320, 158, 320, 171, n[5]!);
  b.fillEllipse(317, 170, 6, 7, n[1]!);
}
