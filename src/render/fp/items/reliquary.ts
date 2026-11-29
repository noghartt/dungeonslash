import { PixelBuffer } from '../../pixel/buffer';
import { INK, ramp, rampOf, type RampName } from '../../pixel/palette';
import { noise3 } from '../../pixel/prng';
import { skull5, chain, gem } from '../../icons/art/parts';

// Object-space modifications to the base smith's work. Do not tint the entire rectangle:
// an iron head still has a leather grip, an enchanted band still casts a dark inner shadow.
export function dressRelic(g: PixelBuffer, id: string): void {
  const c = g.w >> 1;
  const b = (i: number) => ramp('bone', i),
    s = (i: number) => ramp('steel', i),
    o = (i: number) => ramp('gold', i),
    r = (i: number) => ramp('rust', i),
    v = (i: number) => ramp('violet', i),
    t = (i: number) => ramp('teal', i),
    red = (i: number) => ramp('blood', i);
  const line = (x: number, y: number, X: number, Y: number, k: number) => g.line(x, y, X, Y, k);
  const poly = (pts: [number, number][], k: number) => g.fillPolygon(pts, k);
  const change = (from: RampName, to: RampName, dy = 0, max = g.h) => {
    for (let y = 1; y < max; y++)
      for (let x = 1; x < g.w - 1; x++) {
        const m = rampOf(g.get(x, y));
        if (m?.ramp === from) g.set(x, y, ramp(to, m.index + dy));
      }
  };
  const jewel = (x: number, y: number, col: RampName) => gem(g, x, y, 2, 2, col, 5);
  const tooth = (x: number, y: number, h: number) => {
    poly(
      [
        [x - 1, y],
        [x + 2, y],
        [x, y + h],
      ],
      b(3),
    );
    line(x - 1, y, x, y + h - 1, b(6));
  };
  const bell = (x: number, y: number, w: number, h: number) => {
    g.fillPolygon(
      [
        [x - 2, y],
        [x + 2, y],
        [x + w - 4, y + 3],
        [x + w - 3, y + h - 6],
        [x + w - 1, y + h - 3],
        [x + w, y + h],
        [x - w, y + h],
        [x - w + 1, y + h - 3],
        [x - w + 3, y + h - 6],
        [x - w + 4, y + 3],
      ],
      (xx, yy) =>
        xx < x - 3 && yy < y + h - 2 ? o(4) : xx === x - 3 ? o(5) : xx < x + 1 ? o(3) : xx > x + w - 3 ? o(3) : o(2),
    );
    g.strokeEllipse(x - 3, y - 1, 6, 4, s(3));
    g.set(x - 2, y - 1, s(6));
    g.fillEllipse(x - w, y + h - 2, 2 * w + 1, 5, o(4));
    g.fillEllipse(x - w + 1, y + h, 2 * w - 2, 3, o(1));
    for (let j = -1; j <= 1; j++) {
      g.set(x + j * 3, y + h - 5, o(4));
      g.set(x + j * 3 + 1, y + h - 4, o(2));
    }
    g.hline(x - w + 1, x - 2, y + h - 1, o(5));
    g.fillCircle(x, y + h + 2, 2, s(3));
    g.set(x - 1, y + h + 1, s(6));
  };
  switch (id) {
    case 'widows_kiss':
      for (let y = 5; y < 31; y++) {
        const x = 11;
        if (g.get(x, y)) {
          g.set(x, y, v(2));
          g.set(x - 1, y, y % 7 < 4 ? s(7) : v(6));
        }
      }
      break;
    case 'ironheart_cuirass':
      g.fillPolygon(
        [
          [31, 20],
          [36, 18],
          [40, 21],
          [41, 26],
          [37, 33],
          [33, 31],
          [29, 25],
        ],
        (x, y) => (x + y < 55 ? s(5) : s(2)),
      );
      poly(
        [
          [32, 22],
          [36, 21],
          [39, 24],
          [38, 29],
          [35, 31],
          [32, 28],
        ],
        red(3),
      );
      line(33, 23, 35, 27, red(5));
      line(35, 27, 36, 29, red(4));
      line(33, 22, 31, 17, r(4));
      line(35, 22, 36, 17, s(5));
      line(38, 22, 41, 18, s(3));
      for (const [x, y] of [
        [31, 21],
        [40, 24],
        [35, 32],
      ] as const)
        g.set(x, y, o(5));
      break;
    case 'crown_of_ten_thousand_eyes':
      for (let i = 0; i < 9; i++) {
        const x = Math.round(6 + i * 4.5 + (i - 4) * 0.2),
          y = 12 - Math.round((9 - Math.abs(i - 4) * 1.6) / 2);
        g.fillEllipse(x - 1, y - 1, 3, 4, s(1));
        g.set(x, y, v(6));
        g.set(x, y + 1, t(4));
      }
      break;
    case 'requiem_of_ash':
      change('steel', 'stone', -2, 65);
      for (let y = 15; y < 60; y += 7) {
        line(11, y, 12, y + 3, red(5));
        line(12, y + 3, 10, y + 4, o(6));
      }
      break;
    case 'the_penitent_blade':
      for (let y = 11; y < 79; y += 9) {
        line(8, y, 15, y + 5, r(1));
        line(8, y - 1, 14, y + 3, red(3));
        line(15, y + 4, 17, y + 1, s(5));
      }
      break;
    case 'the_tollkeeper':
      for (let y = 59; y < 76; y += 5) {
        g.strokeEllipse(c - 3, y, 5, 4, o(4));
        line(c - 1, y + 1, c, y + 1, INK);
      }
      skull5(g, c - 2, g.h - 10, 6);
      break;
    case 'pale_moonlight':
      // Cold glass, brightest at the silvered left edge. Scatter the aureole away from the hilt.
      change('steel', 'teal', -2, 83);
      for (let y = 4; y < 71; y++) {
        let left = 0;
        while (left < g.w && !g.get(left, y)) left++;
        if (left >= g.w) continue;
        let right = g.w - 1;
        while (right > left && !g.get(right, y)) right--;
        for (let x = left; x <= right; x++) {
          const u = (x - left) / Math.max(1, right - left),
            shine = (y + 2 * x) % 34;
          g.set(x, y, t(u < 0.13 ? 7 : u < 0.47 ? (shine < 9 ? 6 : 5) : u < 0.58 ? 2 : u > 0.87 ? 5 : shine < 9 ? 4 : 3));
        }
        for (const [edge, dir] of [
          [left, -1],
          [right, 1],
        ] as const) {
          g.set(edge + dir, y, t(3));
          if (y % 2 === 0) g.set(edge + dir * 2, y, t(2));
          if (y % 4 === 1) g.set(edge + dir * 3, y, t(1));
        }
      }
      for (const [x, y] of [
        [14, 22],
        [33, 37],
        [15, 54],
      ] as const) {
        g.set(x, y, t(7));
        g.set(x, y + 1, t(4));
      }
      for (let y = 10; y < 77; y += 13) {
        const x = c + (y % 3) - 2;
        g.set(x, y, t(7));
        g.set(x, y + 1, t(5));
      }
      g.strokeEllipse(c - 4, 83, 8, 7, t(6));
      break;
    case 'thornwife':
      for (let y = 16; y < 43; y += 6) {
        poly(
          [
            [11, y],
            [6, y - 3],
            [10, y + 3],
          ],
          r(1),
        );
        line(12, y + 2, 17, y - 1, r(3));
      }
      change('steel', 'blood', -1, 16);
      break;
    case 'the_hungry_beard':
      for (let i = 0; i < 5; i++) tooth(15 + i * 2, 39 - i * 4, 4 + (i % 2));
      g.strokeEllipse(9, 11, 6, 5, red(2));
      g.set(11, 12, red(6));
      break;
    case 'bellringer':
      g.data.fill(0, 0, 21 * g.w);
      bell(c, 3, 9, 15);
      break;
    case 'the_vael_scourge':
      g.data.fill(0, 27 * g.w);
      for (let j = 0; j < 8; j++) {
        const x = 22 - Math.round(Math.sin((j * Math.PI) / 7) * 7),
          y = 24 + j * 4;
        g.strokeEllipse(x, y, 4, 6, s(3));
        g.line(x, y + 1, x, y + 3, s(6));
      }
      g.fillRect(21, 52, 5, 14, s(3));
      g.vline(22, 53, 65, s(6));
      line(16, 52, 30, 52, s(6));
      line(23, 50, 23, 64, s(5));
      break;
    case 'the_carillon':
      g.data.fill(0, 0, 31 * g.w);
      g.fillRect(22, 10, 5, 24, s(3));
      g.vline(22, 11, 32, o(4));
      bell(15, 10, 10, 17);
      bell(33, 9, 9, 16);
      line(14, 12, 34, 12, o(3));
      break;
    case 'take_this':
      poly(
        [
          [11, 47],
          [17, 45],
          [21, 55],
          [17, 52],
          [19, 61],
          [15, 56],
        ],
        red(4),
      );
      line(14, 47, 18, 53, red(6));
      break;
    case 'tidecaller':
      change('steel', 'teal', 0, 35);
      for (const [x, y, sz] of [
        [11, 26, 2],
        [14, 28, 2],
        [10, 30, 2],
        [13, 32, 1],
        [16, 26, 1],
        [9, 24, 1],
        [12, 48, 2],
        [10, 50, 1],
      ] as const) {
        g.fillCircle(x, y, sz, b(3));
        g.set(x, y, b(1));
        g.set(x - 1, y - 1, b(6));
      }
      break;
    case 'the_gibbet_hook':
      chain(g, 32, 19, 37, 40, 'steel', 4);
      g.strokeEllipse(33, 40, 8, 13, r(4));
      g.strokeEllipse(34, 41, 6, 11, r(2));
      break;
    case 'sister_marrows_letter_opener':
      change('rust', 'bone', 1);
      for (let y = 10; y < 28; y += 5) line(c - 1, y, c + 1, y + 2, v(5));
      break;
    case 'the_unbroken_vow':
      change('blood', 'bone', 0);
      line(12, 9, 26, 29, s(1));
      line(26, 29, 18, 37, s(1));
      line(18, 37, 27, 53, s(1));
      for (const [x, y] of [
        [17, 18],
        [23, 30],
        [21, 42],
      ] as const) {
        poly(
          [
            [x - 5, y],
            [x - 3, y - 2],
            [x + 4, y - 2],
            [x + 5, y],
            [x + 3, y + 1],
            [x - 3, y + 1],
          ],
          o(2),
        );
        g.hline(x - 3, x + 3, y - 1, o(4));
        g.set(x - 4, y, b(6));
        g.set(x + 4, y, s(5));
      }
      break;
    case 'the_millers_lid':
      change('steel', 'rust', -1);
      g.strokeRect(18, 15, 10, 17, r(1));
      line(23, 5, 18, 18, s(1));
      line(18, 18, 21, 26, s(1));
      for (let i = 0; i < 27; i++) {
        const x = 11 + Math.floor(noise3(i, 2, 3) * 14),
          y = 13 + Math.floor(noise3(i, 4, 3) * 14);
        g.set(x, y, b(3));
      }
      break;
    case 'big_fearsome_gun':
      g.fillEllipse(60, 2, 10, 18, o(4));
      g.fillEllipse(65, 3, 4, 15, s(1));
      g.vline(61, 4, 15, o(6));
      skull5(g, 40, 2, 5);
      break;
    case 'the_hymnal_of_teeth':
      g.fillRect(5, 4, 33, 37, (x, y) => (x < 9 ? red(1) : x + y < 42 ? red(3) : red(2)));
      g.set(4, 31, INK);
      g.strokeRect(9, 7, 26, 31, o(2));
      // A long hinged jaw is set into the leather. Upper and lower arcade of distinct teeth.
      poly(
        [
          [11, 16],
          [18, 13],
          [31, 15],
          [34, 20],
          [30, 27],
          [22, 30],
          [13, 26],
        ],
        r(0),
      );
      line(12, 16, 19, 13, b(4));
      line(19, 13, 30, 15, b(3));
      line(13, 26, 22, 29, b(4));
      line(22, 29, 30, 26, b(3));
      for (let j = 0; j < 5; j++) tooth(14 + j * 4, 16 - Math.min(j, 1), j === 0 || j === 4 ? 6 : 3);
      for (let j = 0; j < 4; j++)
        poly(
          [
            [16 + j * 4, 26],
            [18 + j * 4, 25],
            [17 + j * 4, 23 - (j % 2)],
          ],
          b(5),
        );
      for (let y = 8; y < 38; y += 6) tooth(7, y, 4);
      break;
    case 'the_weeping_censer':
      for (let x = 7; x < 18; x += 4) {
        line(x, 33, x + 1, 39 + (x % 3), red(4));
        g.set(x + 1, 39 + (x % 3), red(6));
      }
      break;
    case 'the_everburning_brand':
      change('gold', 'teal', 1);
      // The eternal brazier is hot and pale, reflected in the copper guard's arcs.
      g.fillPolygon(
        [
          [7, 27],
          [8, 20],
          [10, 22],
          [12, 15],
          [13, 20],
          [15, 18],
          [16, 25],
          [14, 30],
          [9, 31],
        ],
        t(6),
      );
      g.fillPolygon(
        [
          [10, 28],
          [11, 21],
          [12, 23],
          [13, 20],
          [14, 26],
          [12, 29],
        ],
        b(7),
      );
      g.strokeEllipse(5, 10, 14, 6, o(4));
      g.strokeEllipse(5, 31, 14, 6, o(3));
      g.line(11, 27, 12, 20, t(7));
      g.line(12, 27, 14, 23, t(6));
      change('rust', 'steel', -1);
      break;
    case 'the_anglers_lure':
      change('gold', 'teal', 0);
      // Tarnished fishhook bobs over a dim sea-green bladder, with a dangling hooked lure.
      for (let y = 16; y <= 32; y++)
        for (let x = 6; x < 17; x++) {
          const m = rampOf(g.get(x, y));
          if (m?.ramp === 'teal') g.set(x, y, t(Math.max(2, m.index - 2)));
        }
      g.data.fill(0, 0, 6 * g.w);
      g.strokeEllipse(7, 2, 8, 7, r(4));
      line(14, 4, 18, 2, s(5));
      line(7, 13, 3, 22, s(4));
      line(3, 22, 4, 31, s(4));
      g.strokeEllipse(3, 29, 5, 5, s(5));
      poly(
        [
          [10, 26],
          [12, 22],
          [15, 24],
          [13, 28],
        ],
        t(6),
      );
      g.set(12, 24, t(7));
      g.line(14, 41, 15, 45, o(3));
      g.line(15, 45, 18, 42, s(5));
      break;
    case 'the_hollow_helm':
      g.fillRect(10, 19, 28, 4, INK);
      g.strokeEllipse(17, 5, 15, 7, o(3));
      line(23, 6, 25, 12, s(1));
      line(25, 12, 22, 17, s(2));
      break;
    case 'pyramid_of_penance':
      g.clear(0);
      g.fillPolygon(
        [
          [26, 3],
          [44, 36],
          [25, 44],
          [3, 35],
        ],
        (x, y) => (x < 26 - y / 12 ? r((x + y) % 13 === 1 ? 3 : 4) : r(2)),
      );
      line(26, 3, 24, 42, s(5));
      line(26, 5, 39, 33, r(3));
      line(27, 40, 41, 35, s(2));
      for (let k = 0; k < 4; k++) {
        g.set(27 + k * 3, 38 - k, s(5));
        g.set(28 + k * 3, 38 - k, r(1));
      }
      line(3, 35, 24, 41, s(3));
      for (let x = 9; x <= 21; x += 3) line(x, 34, x + 2, 27, s(1));
      break;
    case 'the_red_brides_veil':
      change('rust', 'blood', -1);
      for (let y = 12; y < 40; y += 4)
        for (let x = 6; x < 40; x++) if (g.get(x, y) && (x + (y >> 2)) % 5 === 0) g.set(x, y, b(3));
      break;
    case 'rat_kings_mantle':
      for (let x = 8; x < 42; x += 8) {
        line(x, 59, x + 2, 65, r(3));
        line(x + 2, 65, x - 2, 68, r(4));
      }
      for (let j = 0; j < 5; j++) {
        const x = 12 + j * 6,
          y = 12 + (j % 2) * 3;
        poly(
          [
            [x - 3, y],
            [x + 3, y],
            [x + 1, y + 8],
          ],
          r(4),
        );
        g.set(x + 1, y + 3, ramp('sick', 6));
      }
      break;
    case 'the_stitched_saint':
      poly(
        [
          [10, 15],
          [22, 18],
          [19, 35],
          [7, 31],
        ],
        ramp('flesh', 2),
      );
      for (let y = 18; y < 32; y += 3) {
        line(10, y, 12, y + 1, b(3));
        line(18, y + 1, 20, y - 1, r(1));
      }
      line(12, 19, 14, 24, red(2));
      line(14, 24, 13, 28, red(3));
      for (let j = 0; j < 3; j++) {
        const xx = 24 + j * 5,
          yy = 22 + (j % 2) * 3;
        g.fillCircle(xx, yy, 2, o(2));
        g.set(xx, yy - 1, b(5));
        g.set(xx, yy + 1, o(4));
      }
      break;
    case 'robes_of_the_unwritten':
      for (let j = 0; j < 6; j++) {
        const x = 10 + (j % 2) * 15,
          y = 19 + (j >> 1) * 13;
        poly(
          [
            [x, y],
            [x + 9, y + 2],
            [x + 8, y + 11],
            [x - 1, y + 8],
          ],
          b(4),
        );
        line(x + 1, y + 1, x + 7, y + 2, b(2));
      }
      break;
    case 'the_wardens_ribs':
      line(24, 17, 24, 43, b(5));
      for (let y = 18; y < 41; y += 5)
        for (const d of [-1, 1]) {
          line(24, y, 24 + 9 * d, y + 3, b(4));
          line(24 + 9 * d, y + 3, 24 + 13 * d, y - 1, b(5));
        }
      break;
    case 'the_surgeons_last_gloves':
      change('rust', 'blood', -1);
      poly(
        [
          [5, 22],
          [8, 4],
          [10, 5],
          [8, 22],
        ],
        s(5),
      );
      line(8, 5, 6, 18, s(7));
      break;
    case 'fist_of_the_penitent':
      for (const x of [8, 13, 18, 28, 33, 38]) tooth(x, 25, 5);
      for (let i = 0; i < 7; i++) g.fillCircle(5 + i * 2, 13 + (i % 3), 1, b(4));
      break;
    case 'kneel_never':
      for (const x of [14, 33]) {
        g.fillRect(x - 2, 22, 5, 28, s(4));
        for (let y = 24; y < 49; y += 6) g.set(x - 1, y, o(6));
      }
      break;
    case 'boots_of_the_long_walk':
      for (const x of [8, 31])
        for (let i = 0; i < 4; i++) {
          line(x + i * 3, 38, x + i * 3, 41, s(2));
          g.set(x + i * 3, 38, s(6));
        }
      break;
    case 'the_hangmans_knot':
      g.clear(0);
      g.strokeEllipse(5, 6, 13, 15, b(4));
      for (let y = 3; y <= 10; y += 2) line(9, y, 15, y - 1, b(5));
      break;
    case 'the_silver_tongue':
      poly(
        [
          [9, 14],
          [15, 14],
          [14, 20],
          [10, 22],
          [9, 19],
        ],
        s(6),
      );
      line(12, 15, 11, 20, s(3));
      break;
    case 'the_oathbreakers_band':
      line(8, 6, 11, 9, INK);
      line(11, 9, 9, 12, INK);
      line(7, 8, 11, 7, r(4));
      g.set(7, 8, s(7));
      break;
    case 'the_magpies_hoard':
      poly(
        [
          [5, 9],
          [7, 5],
          [11, 6],
          [13, 3],
          [16, 6],
          [19, 6],
          [20, 11],
          [15, 13],
          [8, 12],
        ],
        o(2),
      );
      jewel(8, 8, 'teal');
      jewel(12, 6, 'blood');
      jewel(16, 9, 'violet');
      for (const [x, y] of [
        [7, 6],
        [10, 7],
        [14, 5],
        [18, 8],
      ] as const)
        g.set(x, y, o(5));
      break;
    case 'the_marrow_ring':
      g.strokeEllipse(5, 6, 15, 12, b(4));
      for (let x = 6; x < 16; x += 3) g.set(x, 8, b(1));
      break;
    case 'the_tear_of_saint_ines':
      poly(
        [
          [12, 8],
          [15, 15],
          [13, 18],
          [10, 17],
          [9, 15],
        ],
        t(4),
      );
      line(12, 11, 10, 15, t(7));
      break;
    case 'the_jolly_sun':
      g.fillCircle(12, 13, 5, o(5));
      for (let j = 0; j < 10; j++) {
        const a = j * 0.628;
        line(12 + 6 * Math.cos(a), 13 + 6 * Math.sin(a), 12 + 9 * Math.cos(a), 13 + 9 * Math.sin(a), o(4));
      }
      g.set(10, 12, r(1));
      g.set(14, 12, r(1));
      line(10, 15, 12, 16, r(2));
      line(12, 16, 14, 15, r(2));
      break;
    case 'the_third_lid':
      for (let y = 7; y <= 15; y += 4) {
        g.fillEllipse(6, y, 12, 5, v(5));
        g.set(12, y + 2, INK);
        g.set(11, y + 1, b(6));
      }
      break;
    case 'the_stolen_halo':
      change('steel', 'violet', 1);
      line(4, 12, 7, 6, o(4));
      line(7, 6, 15, 4, o(5));
      break;
    // --- post-MVP: the Drowned Abbey (ADR 0029) ---
    case 'the_ringers_cowl':
      // sodden black wool, a tide line of salt above the hem, barnacles on the shoulder, water still running off it
      change('rust', 'stone', -1);
      for (let x = 4; x < 44; x++) if (g.get(x, 39) && g.get(x, 39) !== INK && (x * 7) % 5 !== 0) g.set(x, 39 + (x % 6 === 0 ? 1 : 0), b(x % 3 ? 5 : 3));
      for (const [x, y, sz] of [
        [9, 34, 2],
        [13, 36, 1],
        [37, 33, 2],
        [34, 36, 1],
        [40, 36, 1],
      ] as const) {
        g.fillCircle(x, y, sz, b(3));
        g.set(x, y, b(1));
        g.set(x - 1, y - 1, b(6));
      }
      for (const [x, y, len] of [
        [16, 9, 5],
        [30, 11, 6],
        [24, 5, 4],
        [34, 22, 5],
        [13, 24, 4],
      ] as const) {
        line(x, y, x, y + len, t(3));
        g.set(x, y + len, t(6));
      }
      break;
    case 'the_lampreys_tooth':
      // the blade is a hooked tooth: bone instead of steel, the point curling over, a sick glint down the edge
      change('steel', 'bone', 0, 27);
      g.set(12, 2, 0);
      g.set(11, 2, INK);
      g.set(10, 3, INK);
      g.set(11, 3, b(6));
      g.set(10, 4, b(5));
      g.set(9, 4, INK);
      g.set(9, 5, INK);
      for (let y = 8; y < 26; y += 2) g.set(13, y, ramp('sick', y % 4 ? 4 : 6));
      line(11, 22, 11, 26, r(2));
      // grip of tarred cord
      for (let y = 33; y < 40; y++) for (let x = 10; x < 15; x++) g.set(x, y, (x + y) % 2 ? ramp('stone', 1) : ramp('stone', 3));
      break;
    case 'pearl_of_the_tide':
      // the lens is a pearl, the setting a cage of ribs closing over it
      g.fillCircle(12, 14, 4, (x, y) => (x < 11 && y < 13 ? b(7) : x + y > 28 ? t(3) : y > 15 ? b(4) : b(6)));
      g.set(10, 12, b(7));
      g.set(11, 12, b(7));
      g.set(14, 16, t(2));
      for (const x of [8, 12, 16]) {
        line(x, 9, x + (x < 12 ? -1 : x > 12 ? 1 : 0), 12, b(3));
        line(x + (x < 12 ? -1 : x > 12 ? 1 : 0), 16, x, 19, b(3));
      }
      g.set(12, 10, b(5));
      break;
    case 'the_smugglers_cinch':
      for (let x = 17; x < 40; x += 8) {
        g.fillEllipse(x, 13, 7, 5, o(4));
        line(x + 1, 14, x + 4, 14, o(6));
      }
      break;
  }
}
