// Painted distant vista for the gate at Gravenhold. Four overlapping depth planes plus a
// perspective-set cobbled causeway; the moon is the only near-white shape in the sky.
import { PixelBuffer } from '../../pixel/buffer';
import { ramp, PAL } from '../../pixel/palette';
import { hash3, valueNoise2 } from '../../pixel/prng';
import { bayer4 } from '../../pixel/dither';
let vista: PixelBuffer | undefined;
export function gravenholdCauseway() {
  if (vista) return vista;
  const w = 480,
    h = 270,
    b = new PixelBuffer(w, h),
    c = PAL.stone,
    v = PAL.violet;
  for (let y = 0; y < 168; y++)
    for (let x = 0; x < w; x++) {
      const cloud = valueNoise2(x / 52, y / 9, 4) * 0.7 + valueNoise2(x / 20, y / 4, 5) * 0.3;
      const halo = Math.max(0, 1 - Math.hypot(x - 302, y - 52) / 115);
      b.set(
        x,
        y,
        ramp(
          cloud > 0.58 ? 'night' : 'violet',
          Math.floor(1.25 + y / 83 + halo * 1.8 + (cloud > 0.57 ? -0.25 : 0) + bayer4(x, y) * 0.62),
        ),
      );
    }
  for (let i = 0; i < 56; i++) b.set(hash3(i, 3, 2) % 480, hash3(i, 5, 1) % 81, c[7]!);
  for (let y = 24; y < 80; y++)
    for (let x = 274; x < 330; x++) {
      const r = Math.hypot(x - 302, y - 52);
      if (r < 26 && bayer4(x, y) < (r < 23 ? 0.49 : 0.19)) b.set(x, y, PAL.rust[r < 23 ? 4 : 3]!);
    }
  b.fillEllipse(282, 32, 40, 40, (x, y) => {
    const n = valueNoise2(x / 7, y / 7, 3);
    return n > 0.71 ? PAL.blood[5]! : n > 0.47 ? PAL.rust[6]! : PAL.rust[7]!;
  });
  for (let i = 2; i >= 0; i--)
    for (let x = 0; x < w; x++) {
      const r = 158 - i * 11 - (18 + i * 8) * valueNoise2(x / (20 + i * 5), 1, 4 + i) - 21 * valueNoise2(x / 85, 2, 1 + i);
      b.line(x, Math.floor(r), x, 175, i === 2 ? v[3]! : PAL.night[2 + i]!);
    }
  // Stepped turrets, slate cones, embrasures, flying bridges and a lit gatehouse.
  const tower = (x: number, base: number, width: number, height: number, spire: number) => {
    const y = base - height,
      l = x - width / 2,
      r = x + width / 2;
    b.fillRect(l, y, width, height, (px, py) =>
      px < l + width * 0.22 ? c[4]! : px > r - width * 0.26 ? c[1]! : py % 7 === 0 ? c[2]! : c[3]!,
    );
    b.fillRect(l - 2, y - 3, width + 4, 5, c[2]!);
    b.line(l - 2, y - 3, r + 1, y - 3, c[4]!);
    b.fillPolygon(
      [
        [l - 3, y - 4],
        [x, y - spire],
        [r + 3, y - 4],
      ],
      c[1]!,
    );
    b.fillPolygon(
      [
        [l - 3, y - 4],
        [x, y - spire],
        [x - 1, y - 4],
      ],
      c[3]!,
    );
    // Corbelled gallery and crockets interrupt the roof profile. Their lit flanks face the moon.
    for (let xx = l - 2; xx < r + 2; xx += 4) b.fillRect(xx, y - 6, 2, 4, c[3]!);
    for (let j = 1; j < 4; j++) {
      const u = j / 4,
        xx = x + (width / 2 + 3) * u,
        yy = y - spire + (spire - 4) * u;
      b.line(xx, yy, xx + 1, yy - 2, c[4]!);
    }
    b.line(r - 1, y + 3, r - 1, y + height * 0.48, PAL.night[5]!);
    b.line(x, y - spire, x, y - spire - 6, c[2]!);
    b.line(x - 2, y - spire - 4, x + 2, y - spire - 4, c[2]!);
    for (let yy = y + 6; yy < base - 3; yy += 13)
      for (const off of [-0.23, 0.16]) {
        const xx = Math.round(x + off * width);
        b.fillRect(xx, yy, 2, 5, c[0]!);
        if (hash3(xx, yy, 4) % 3 === 0) b.line(xx, yy + 1, xx, yy + 3, PAL.gold[3]!);
      }
  };
  for (let i = 0; i < 12; i++) {
    const x = 140 + i * 13;
    tower(x, 158, 10 + (hash3(i, 3, 2) % 12), 21 + (hash3(i, 5, 3) % 40), 13 + (hash3(i, 4, 5) % 24));
  }
  tower(222, 162, 28, 66, 49);
  tower(249, 164, 21, 49, 28);
  b.fillRect(204, 134, 70, 31, c[2]!);
  for (let x = 203; x < 275; x += 6) b.fillRect(x, 130, 3, 6, c[2]!);
  for (let y = 136; y < 165; y++)
    for (let x = 224; x < 251; x++)
      if (y > 145 + Math.abs(x - 237) * 0.85) {
        const u = Math.abs(x - 237),
          edge = y - 145 - u * 0.85;
        b.set(
          x,
          y,
          edge < 2
            ? c[5]!
            : edge < 4 || u > 10
              ? c[1]!
              : x % 4 === 0 && y < 156 + (x % 3)
                ? PAL.steel[2]!
                : PAL.rust[u < 4 ? 6 : u < 8 ? 5 : 3]!,
        );
      }
  // Crooked tiled roofs on either side of the throat of the road.
  b.fillRect(0, 164, 480, 106, (x, y) => {
    const n = valueNoise2(x / 17, y / 6, 3) + 0.38 * valueNoise2(x / 5, y / 3, 4);
    return n > 0.81 ? PAL.night[2]! : n < 0.44 ? c[1]! : c[2]!;
  });
  for (let i = 0; i < 18; i++) {
    const side = i % 2 === 0 ? -1 : 1,
      n = i >> 1,
      x = 239 + side * (20 + n * n * 2.65 + (hash3(i, 3, 9) % 11)),
      y = 162 + n * 2.6 - (hash3(i, 2, 7) % 8),
      width = 7 + n * 2.45 + (hash3(i, 4, 9) % 8);
    if (i === 11 || i === 14) {
      tower(x + width * 0.69, y + 8, width * 0.58, width * 1.6, width * 0.74);
    }
    b.fillRect(x - width, y - width * 0.45, width * 2, width * 0.8, PAL.rust[1]!);
    b.fillPolygon(
      [
        [x - width - 4, y - width * 0.45],
        [x - 2, y - width * 1.3],
        [x + width * 0.8, y - width * 0.82],
        [x + width + 4, y - width * 0.43],
      ],
      c[2]!,
    );
    // Shingle courses, timber braces, a limewash gable facing the road.
    const pts = [
      [x - width, y - width * 0.45],
      [x - 2, y - width * 1.23],
      [x + 2, y - width * 0.47],
    ] as const;
    b.fillPolygon(pts, c[4]!);
    b.line(x - width + 2, y - width * 0.46, x - 2, y - width * 1.12, PAL.rust[1]!);
    b.line(x - width + 1, y - width * 0.38, x - 2, y + width * 0.25, PAL.rust[3]!);
    b.line(x, y + width * 0.25, x + width - 2, y - width * 0.38, PAL.rust[3]!);
    for (let j = 1; j < 4; j++)
      b.line(x + 2 + j, y - width * (0.52 + j * 0.075), x + width * 0.68 + j, y - width * (0.53 + j * 0.036), c[3]!);
    b.line(x - width - 4, y - width * 0.45, x - 2, y - width * 1.3, c[5]!);
    b.fillRect(x + width * 0.37, y - width * 1.34, Math.max(2, width * 0.14), width * 0.6, c[2]!);
    for (const dx of [-0.5, 0.48]) {
      const xx = x + width * dx;
      b.fillRect(xx, y - width * 0.3, Math.max(1, width * 0.18), width * 0.27, PAL.gold[3]!);
      b.line(xx + 1, y - width * 0.13, xx + width * 0.18, y - width * 0.13, c[2]!);
    }
  }
  const hy = 149;
  for (let y = 163; y < h; y++) {
    const d = y - hy,
      half = d * 0.86 + valueNoise2(1, y / 7, 8) * 3;
    for (let x = Math.floor(237 - half); x < 237 + half; x++) {
      const z = 1200 / d,
        lane = ((x - 237) / d) * 12,
        stone = hash3(Math.floor(lane + Math.floor(z) * 0.5), Math.floor(z), 7) % 3;
      const seam = z % 1 < 0.11 || (lane + Math.floor(z) * 0.5 + 200) % 1 < 0.09;
      const wet = Math.abs(x - 237) < d * 0.12 && (y % 4 === 0 || y % 7 === 0) && Math.abs(Math.sin(lane * 3 + z)) < 0.54;
      b.set(x, y, seam ? c[1]! : wet ? PAL.rust[y < 188 ? 5 : 3]! : c[2 + stone]!);
    }
  }
  // Collapsed wayside graves, frost grass, broken walls. Sort by projected height so the
  // distant marks cluster into turf, the nearest have stems, feet and sharp cut edges.
  for (let y = 181; y < h; y++) {
    const d = (y - 153) / 90;
    for (let j = 0; j < 35; j++) {
      const n = hash3(y, j, 31),
        x = n % 480;
      if (Math.abs(x - 237) < (y - hy) * 0.9 + 1 || valueNoise2(x / 23, y / 9, 5) < 0.56 || n % 3 === 0) continue;
      const top = y - 2 - (n % 8) * d,
        side = n % 2 ? 1 : -1;
      b.line(x, y, x + side * d * 2, top, c[n % 3 === 0 ? 4 : 1]!);
      b.line(x, y - 1, x + side * d * 5, y - 3 * d, PAL.night[n % 7 === 0 ? 4 : 2]!);
      if (n % 11 === 0) {
        b.line(x - 1, y, x + d * 5, y - 1, c[4]!);
        b.line(x, y + 1, x + d * 6, y, c[1]!);
      }
    }
  }
  for (let i = 0; i < 22; i++) {
    const s = i % 2 ? -1 : 1,
      y = 170 + Math.floor((i >> 1) ** 1.82),
      x = 237 + s * (y - 146) * 1.34,
      d = (y - 145) / 75;
    b.fillRect(x - 2 * d, y - 18 * d, 5 * d, 19 * d, c[2]!);
    b.line(x - 2 * d, y - 18 * d, x - 2 * d, y - 2 * d, c[5]!);
    b.fillRect(x - 5 * d, y - 14 * d, 11 * d, 3 * d, c[3]!);
    b.line(x - 5 * d, y - 14 * d, x + 5 * d, y - 14 * d, c[5]!);
  }
  // Twisted yews frame the lit gate, their branch hierarchy vanishing into the sky.
  function limb(x: number, y: number, len: number, angle: number, r: number, n: number, seed: number) {
    const xx = x + Math.sin(angle) * len,
      yy = y - Math.cos(angle) * len;
    b.fillPolygon(
      [
        [x - r, y],
        [x + r, y],
        [xx + r * 0.58, yy],
        [xx - r * 0.58, yy],
      ],
      c[1]!,
    );
    if (r > 2) {
      const side = x > 302 ? -1 : 1;
      b.line(x + side * r, y, xx + side * r * 0.58, yy, c[4]!);
      b.line(xx + side * r * 0.58, yy, xx + side * r * 0.58 + (x - xx) * 0.17, yy + (y - yy) * 0.17, PAL.night[6]!);
    }
    if (r > 1.2)
      for (let k = 0; k < Math.floor(len * 0.55); k++) {
        const rnd = hash3(k, seed, 7),
          t = (rnd % 1000) / 1000,
          midX = x + (xx - x) * t,
          midY = y + (yy - y) * t;
        const off = (((rnd >> 12) % 100) / 100) * r * 0.65;
        b.line(midX + off, midY, midX + off + Math.sin(angle) * r, midY - r, c[rnd % 4 === 0 ? 3 : 2]!);
      }
    if (n === 0) {
      for (let j = 0; j < 12; j++) {
        const a = hash3(j, seed + Math.floor(x), 7),
          dx = ((a % 19) - 9) * 0.6,
          dy = ((a >> 6) % 7) * 0.6;
        b.line(xx, yy, xx + dx, yy - 2 - dy, c[1]!);
      }
    }
    if (n) {
      limb(xx, yy, len * 0.72, angle + ((hash3(n, seed, 3) % 99) / 100 - 0.5) * 0.7, r * 0.69, n - 1, seed + 2);
      limb(xx, yy, len * 0.62, angle + (seed % 2 ? 1 : -1) * 0.73, r * 0.55, n - 1, seed + 1);
    }
  }
  for (const [x, y, l, a, r] of [
    [53, 246, 78, -0.17, 13],
    [427, 247, 90, 0.12, 17],
    [118, 196, 39, 0.21, 6],
    [389, 199, 48, -0.14, 7],
  ] as const)
    limb(x, y, l, a, r, 5, Math.round(x));
  return (vista = b);
}
