// Cabinet plates. Native-resolution silhouettes instead of enlarging the inventory cell:
// a vaulted dome, refractive glass, a rose-cut ruby, a chased lock plate and a blind-tooled cover.
import { PixelBuffer } from '../../pixel/buffer';
import { INK, PAL, ramp } from '../../pixel/palette';
import { outline } from '../../pixel/post';
import { noise3 } from '../../pixel/prng';
import { M, orb, polyD, rod } from '../../icons/art/kit';
import type { ItemArtOptions } from './finish';
const { bone: b, steel: s, blood: d, rust: r, gold: a, teal: t } = PAL;
export function nativePortrait(id: string, opts: ItemArtOptions): PixelBuffer | undefined {
  // Strong geometric variants use the contour-subdivided version of their actual forged object.
  if (
    opts.affix ||
    (opts.condition === 'bloodied' && id !== 'iron_sallet') ||
    (opts.rarity &&
      opts.rarity !== 'common' &&
      opts.rarity !== 'relic' &&
      !(id === 'blood_ruby_ring' && opts.rarity === 'rare')) ||
    opts.condition === 'broken' ||
    (opts.relicId && !['glass_psalter', 'silver_psalm'].includes(opts.relicId))
  )
    return;
  if (id === 'blood_ruby_ring') {
    const g = new PixelBuffer(96, 96);
    for (let y = 14; y <= 83; y++)
      for (let x = 7; x <= 87; x++) {
        const dx = (x - 47) / 38,
          dy = (y - 53) / 28,
          rad = Math.hypot(dx, dy);
        if (rad > 1 || Math.hypot((x - 47) / 27, (y - 56) / 17) < 1) continue;
        const angle = Math.atan2(dy, dx),
          n = Math.max(-1, 1 - Math.abs(rad - 0.84) * 9),
          side = Math.cos(angle + 2.34);
        g.set(x, y, ramp('gold', 1.9 + side * 1.45 + n * 1.35 + (rad > 0.94 && dy < -0.2 ? 1 : 0)));
      }
    polyD(
      g,
      [
        [24, 31],
        [34, 21],
        [57, 20],
        [70, 31],
        [64, 47],
        [51, 50],
        [32, 46],
      ],
      M.brass,
    );
    const q = (p: [number, number][], i: number) => g.fillPolygon(p, d[i]!);
    q(
      [
        [30, 31],
        [38, 18],
        [56, 16],
        [65, 27],
        [58, 40],
        [39, 43],
      ],
      2,
    );
    q(
      [
        [30, 31],
        [38, 18],
        [42, 25],
        [38, 34],
      ],
      6,
    );
    q(
      [
        [38, 18],
        [56, 16],
        [52, 23],
        [42, 25],
      ],
      5,
    );
    q(
      [
        [42, 25],
        [52, 23],
        [58, 28],
        [52, 34],
        [40, 35],
      ],
      4,
    );
    q(
      [
        [38, 34],
        [52, 34],
        [39, 43],
      ],
      3,
    );
    q(
      [
        [52, 34],
        [58, 28],
        [65, 27],
        [58, 40],
      ],
      5,
    );
    for (const [x, y] of [
      [30, 30],
      [38, 17],
      [57, 16],
      [65, 27],
      [58, 41],
      [39, 43],
    ] as const) {
      orb(g, x, y, 2, 3, M.gold);
      g.set(x - 1, y - 1, b[6]!);
    }
    g.set(40, 22, b[7]!);
    if (opts.rarity === 'rare')
      for (const dir of [-1, 1])
        for (let j = 0; j < 4; j++) {
          const xx = 47 + dir * (20 + j * 3),
            yy = 33 + j * 3;
          orb(g, xx, yy, 2, 2, M.gold);
          g.set(xx - 1, yy - 1, a[6]!);
        }
    return outline(g);
  }
  if (id === 'holy_water') {
    const g = new PixelBuffer(96, 96);
    orb(g, 47, 59, 28, 30, M.silver);
    for (let y = 30; y < 87; y++)
      for (let x = 20; x < 76; x++) {
        const dx = (x - 47) / 27,
          dy = (y - 59) / 29,
          n = 1 - dx * dx - dy * dy;
        if (n < 0) continue;
        const side = Math.sqrt(n) * 0.46 - dx * 0.64 - dy * 0.55;
        g.set(x, y, y < 48 + 2 * dx ? ramp('steel', 2 + side * 2) : ramp('teal', 2 + side * 2 + (dy > 0.7 ? 0.8 : 0)));
      }
    g.strokeEllipse(21, 46, 52, 5, t[4]!);
    polyD(
      g,
      [
        [38, 18],
        [55, 18],
        [56, 32],
        [63, 38],
        [33, 36],
        [38, 31],
      ],
      M.silver,
    );
    for (let i = 0; i < 4; i++) {
      g.fillEllipse(34, 11 + i * 3, 25, 7, r[4 - (i % 2)]!);
      g.hline(37, 53, 12 + i * 3, r[5]!);
    }
    g.line(29, 49, 27, 58, b[6]!);
    g.line(31, 43, 30, 46, b[5]!);
    polyD(
      g,
      [
        [48, 52],
        [67, 49],
        [68, 64],
        [50, 68],
      ],
      M.parchment,
    );
    for (let y = 56; y < 65; y += 3) g.line(53, y, 63, y - 2, b[2]!);
    g.line(65, 50, 66, 63, b[6]!);
    return outline(g);
  }
  if (id === 'iron_sallet') {
    const g = new PixelBuffer(192, 192);
    // Raised dome in profile, swept tail; normals from the ellipsoid, distinct from the flat bevor.
    g.fillPolygon(
      [
        [26, 102],
        [30, 69],
        [43, 45],
        [68, 29],
        [91, 22],
        [113, 26],
        [136, 44],
        [145, 68],
        [153, 88],
        [174, 113],
        [160, 119],
        [101, 109],
        [64, 120],
        [33, 116],
      ],
      (x, y) => {
        const X = (x - 89) / 69,
          Y = (y - 90) / 75,
          Z = Math.sqrt(Math.max(0, 1 - X * X - Y * Y));
        return ramp(
          'steel',
          2.2 - 3.3 * X - 1.7 * Y + 2.5 * Z - 2.6 * Math.abs(Z - 0.8) + (noise3(x >> 2, y >> 1, 44) < 0.05 ? -0.28 : 0),
        );
      },
    );
    polyD(
      g,
      [
        [29, 89],
        [52, 77],
        [116, 74],
        [142, 80],
        [92, 84],
        [24, 97],
      ],
      M.steel,
    );
    g.fillPolygon(
      [
        [25, 98],
        [62, 87],
        [116, 82],
        [95, 88],
        [29, 105],
      ],
      INK,
    );
    g.line(29, 105, 92, 89, s[4]!);
    polyD(
      g,
      [
        [32, 122],
        [76, 116],
        [109, 110],
        [123, 120],
        [102, 149],
        [86, 159],
        [71, 163],
        [62, 162],
        [45, 154],
        [39, 147],
      ],
      M.darkSteel,
    );
    for (let j = 0; j < 2; j++) g.line(39, 128 + j * 11, 109, 115 + j * 11, s[4]!);
    g.line(45, 49, 68, 31, s[7]!);
    g.line(68, 31, 90, 24, s[7]!);
    g.line(126, 37, 138, 52, s[5]!);
    g.line(144, 68, 152, 88, s[5]!);
    g.line(152, 88, 166, 105, s[4]!);
    for (const [x, y] of [
      [39, 85],
      [53, 80],
      [72, 77],
      [92, 75],
      [117, 75],
      [129, 80],
      [86, 127],
    ] as const) {
      orb(g, x, y, 2, 2, M.steel);
      g.set(x - 1, y - 1, s[7]!);
    }
    if (opts.condition === 'bloodied') {
      for (let j = 0; j < 6; j++) {
        const x = 48 + j * 4,
          y = 45 - j + Math.abs(2 - j) * 3,
          len = [6, 16, 46, 30, 8, 4][j]!;
        g.fillPolygon(
          [
            [x - 3, y],
            [x + 4, y - 3],
            [x + 2, y + 8],
            [x + 1, y + len],
            [x - 1, y + len - 2],
            [x - 1, y + 9],
          ],
          d[3 + (j % 2)]!,
        );
        g.line(x - 1, y + 4, x, y + len - 4, d[5]!);
        g.set(x, y + len - 3, d[7]!);
      }
    }
    return outline(g);
  }
  if (id === 'flintlock_pistol') {
    const g = new PixelBuffer(192, 96);
    const silver = !!opts.relicId;
    polyD(
      g,
      [
        [16, 43],
        [116, 38],
        [134, 28],
        [149, 32],
        [176, 56],
        [183, 70],
        [169, 80],
        [154, 73],
        [133, 54],
        [106, 50],
        [23, 52],
      ],
      M.wood,
    );
    for (let x = 8; x < 138; x++)
      for (let y = 23; y < 41; y++)
        g.set(x, y, ramp('steel', (y === 25 ? 7 : y < 29 ? 5 : y < 32 ? 4 : y < 37 ? 3 : 1) - (x % 46 === 0 ? 1 : 0)));
    g.fillEllipse(6, 22, 8, 22, s[3]!);
    g.fillEllipse(6, 24, 4, 18, INK);
    g.strokeEllipse(6, 22, 8, 22, s[5]!);
    g.line(16, 43, 112, 43, r[6]!);
    for (let j = 0; j < 4; j++) {
      g.line(139 + j * 2, 43, 151 + j * 2, 55, r[3 + (j % 2)]!);
      g.line(151 + j * 2, 55, 168 + j * 2, 66, r[3 + (j % 2)]!);
    }
    for (const x of [20, 55, 98]) {
      g.fillRect(x, 23, 3, 18, silver ? s[5]! : a[4]!);
      g.vline(x, 23, 39, s[6]!);
    }
    polyD(
      g,
      [
        [109, 31],
        [123, 27],
        [141, 30],
        [144, 42],
        [130, 46],
        [111, 42],
      ],
      M.brass,
    );
    orb(g, 115, 29, 7, 3, M.brass);
    rod(g, 131, 37, 123, 19, 4, 3, M.brass);
    rod(g, 122, 19, 117, 17, 3, 2, M.steel);
    polyD(
      g,
      [
        [111, 25],
        [113, 14],
        [119, 15],
        [116, 26],
      ],
      M.steel,
    );
    for (const x of [116, 136]) {
      orb(g, x, 36, 2, 2, M.steel);
      g.line(x - 1, 37, x + 1, 35, s[2]!);
    }
    g.strokeEllipse(104, 43, 26, 18, a[2]!);
    g.strokeEllipse(105, 43, 24, 16, a[4]!);
    g.fillRect(103, 44, 4, 4, a[4]!);
    rod(g, 19, 50, 99, 51, 1.5, 1, M.wood);
    g.fillRect(16, 48, 5, 4, a[3]!);
    g.line(118, 47, 114, 54, s[4]!);
    g.line(162, 74, 178, 65, a[4]!);
    return outline(g);
  }
  if (id === 'grimoire_catalyst') {
    const g = new PixelBuffer(192, 192);
    polyD(
      g,
      [
        [27, 17],
        [161, 13],
        [174, 24],
        [172, 164],
        [37, 178],
        [22, 168],
      ],
      M.parchment,
    );
    for (let y = 28; y < 164; y += 3) g.line(159, y, 172, y + 2, b[y % 4 === 0 ? 2 : 3]!);
    g.fillPolygon(
      [
        [20, 19],
        [153, 10],
        [160, 18],
        [156, 158],
        [25, 171],
        [16, 166],
      ],
      (x, y) =>
        ramp(
          opts.relicId ? 'teal' : 'violet',
          2.3 + Math.max(-1, 1 - (x + y) / 150) + (noise3(x >> 2, y >> 1, 32) < 0.08 ? -0.35 : 0),
        ),
    );
    for (let y = 21; y < 165; y++) {
      const x = 22 + Math.floor((y - 20) / 37);
      g.hline(x, x + 3, y, t[2]!);
      g.set(x + 4, y, t[5]!);
    }
    for (const y of [32, 68, 120, 150]) g.line(16, y, 30, y - 1, a[3]!);
    for (const [x, y] of [
      [29, 25],
      [143, 18],
      [147, 145],
      [32, 154],
    ] as const) {
      polyD(
        g,
        [
          [x - 4, y],
          [x + 8, y - 1],
          [x + 3, y + 6],
          [x - 4, y + 9],
        ],
        M.brass,
      );
      g.set(x - 2, y + 2, b[6]!);
    }
    g.fillPolygon(
      [
        [47, 86],
        [63, 73],
        [88, 65],
        [109, 69],
        [132, 80],
        [110, 95],
        [89, 104],
        [68, 101],
      ],
      a[2]!,
    );
    g.fillPolygon(
      [
        [50, 86],
        [72, 75],
        [93, 70],
        [114, 73],
        [129, 80],
        [108, 91],
        [84, 98],
        [65, 95],
      ],
      b[5]!,
    );
    orb(g, 89, 84, 13, 14, M.steel);
    g.fillEllipse(86, 72, 6, 24, INK);
    g.set(85, 78, t[7]!);
    return outline(g);
  }
}
