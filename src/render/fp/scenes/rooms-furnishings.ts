// Room-defining structures: different rooflines, profiles and functions even before their movable props are added.
import { ArtCache } from '../../pixel/cache';
import { PAL, ramp } from '../../pixel/palette';
import { hash3 } from '../../pixel/prng';
import type { FpSprite } from '../types';
import { drawSkull } from '../env/skull';
import { Draw } from './draw';
export const FITTINGS = [
  'mercers_booth',
  'sailcloth_shelter',
  'counterweight_blade',
  'reliquary_case',
  'funeral_baldachin',
  'vault_screen',
  'arena_standard',
] as const;
export type Fitting = (typeof FITTINGS)[number];
const cache = new ArtCache<FpSprite>(180);
export function fitting(id: Fitting, ppu: number): FpSprite {
  return cache.get(`${id}:${ppu}`, () => {
    const d = new Draw(ppu, -110, 110, 175),
      S = PAL.stone,
      G = PAL.gold,
      B = PAL.bone,
      R = PAL.rust;
    const metal = (x: number, z: number, w: number, h: number) => {
      d.cyl(x - w / 2, z, x + w / 2, z + h, 'steel', 4);
      d.box(x - w * 0.73, z, x + w * 0.73, z + 2, 'steel', 5);
    };
    const post = (x: number, z: number) => {
      d.box(x - 2, 0, x + 2, z, 'rust', 4);
      d.box(x - 4, z - 3, x + 4, z, 'rust', 5);
    };
    function veil(x: number, z: number, w: number, len: number, side: number, maroon: boolean) {
      d.poly(
        [
          [x, z],
          [x + w, z],
          [x + w * 0.71 + side * 3, z - len * 0.58],
          [x + w * 0.8 + side * 7, z - len + 5],
          [x + w * 0.48 + side * 6, z - len],
          [x + w * 0.26, z - len + 7],
          [x + w * 0.24, z - len * 0.54],
        ],
        (px, py) => {
          const fold = Math.sin((px / d.u + (0.045 * py) / d.u) * 0.55);
          return ramp(maroon ? 'blood' : 'teal', fold > 0.45 ? 4 : fold < -0.16 ? 2 : 3);
        },
      );
      d.line(x + w * 0.24, z - len * 0.54, x + w * 0.71 + side * 3, z - len * 0.58, G[4]!);
    }
    if (id === 'mercers_booth') {
      for (const x of [-77, 77]) post(x, 111);
      d.box(-82, 103, 82, 110, 'rust', 4);
      for (let i = 0; i < 13; i++) {
        const x = -84 + i * 13;
        d.poly(
          [
            [x, 110],
            [x + 13, 110],
            [x + 17, 97],
            [x + 15, 90],
            [x + 9, 86 - (i % 2) * 3],
            [x + 4, 90],
          ],
          (px, py) => {
            const z = (d.oy - py) / d.u,
              fold = (px - d.X(x)) / d.u - (110 - z) * 0.22;
            const edge = z < 90 + (i % 3) * 1.1,
              wear = hash3(px >> 2, py >> 1, i) % 23 === 0;
            return ramp(i % 2 ? 'teal' : 'rust', (fold < 3 ? 4 : fold > 10 ? 2 : 3) + (edge ? 1 : 0) - (wear ? 1 : 0));
          },
        );
        d.line(x, 110, x + 4, 95, i % 2 ? PAL.teal[5]! : R[6]!);
      }
      d.box(-75, 2, 75, 42, 'rust', 3);
      d.box(-82, 40, 82, 45, 'rust', 5);
      for (const x of [-57, -26, 6, 37]) {
        d.box(x, 4, x + 21, 36, 'rust', 4);
        d.box(x + 3, 7, x + 18, 32, 'rust', 3);
        d.line(x + 4, 8, x + 4, 23, R[1]!)
          .line(x + 4, 23, x + 10, 30, R[2]!)
          .line(x + 10, 30, x + 16, 23, R[5]!)
          .line(x + 16, 23, x + 16, 8, R[4]!);
        d.line(x + 9, 13, x + 10, 22, R[2]!).line(x + 10, 22, x + 13, 24, R[4]!);
        d.dot(x + 7, 27, G[4]!);
      }
      for (let i = 0; i < 10; i++) {
        const x = -57 + i * 12,
          z = 49 + (i % 3) * 2;
        if (i % 3 === 0) {
          d.ell(x, z, 5, 6, PAL.teal[3]!).cyl(x - 1.6, z + 4, x + 1.6, z + 10, 'teal', 4);
          d.rect(x - 3, z - 2, x + 3, z + 1, B[3]!)
            .dot(x - 1, z, R[1]!)
            .line(x - 2, z + 3, x - 2, z + 5, PAL.teal[6]!);
          d.rect(x - 2, z + 10, x + 2, z + 11, R[4]!);
        } else if (i % 3 === 1) {
          d.box(x - 6, 45, x + 6, 50, 'blood', 3);
          d.box(x - 4, 50, x + 5, 54, 'rust', 4);
        } else {
          d.ell(x, 47, 7, 2, G[4]!).ell(x + 2, 50, 4, 1.5, G[5]!);
        }
      }
      for (const x of [-64, 55]) {
        d.line(x, 101, x, 83, S[4]!);
        d.box(x - 5, 73, x + 5, 83, 'steel', 2);
        d.glow(() => d.rect(x - 2.5, 74, x + 2.5, 81, G[5]!));
      }
    } else if (id === 'sailcloth_shelter') {
      // Triangular traveller's flysheet: right flap thrown back to reveal a black cocoon.
      post(-5, 97);
      d.poly(
        [
          [-91, 4],
          [-5, 98],
          [89, 3],
        ],
        PAL.rust[1]!,
      );
      d.poly(
        [
          [-90, 3],
          [-5, 99],
          [-13, 38],
          [-49, 8],
        ],
        (x, y) => ramp('rust', Math.sin(((x + y * 0.7) * 0.16) / d.u) > 0.44 ? 5 : 4),
      );
      d.poly(
        [
          [-3, 97],
          [89, 3],
          [61, 10],
          [18, 56],
        ],
        (x, y) => ramp('rust', Math.sin(((x - y * 0.8) * 0.15) / d.u) > 0.2 ? 4 : 3),
      );
      for (const side of [-1, 1]) {
        d.line(-5, 98, side * 101, 2, B[3]!);
        d.bar(side * 98, 0, side * 102, 8, 3, 'rust', 4);
      }
      for (let i = 0; i < 10; i++) d.dot(-82 + i * 7, 10 + i * 7, B[3]!);
    } else if (id === 'counterweight_blade') {
      for (const x of [-57, 57]) {
        post(x, 144);
        d.bar(x, 120, x * 0.65, 141, 4, 'rust', 4);
      }
      d.box(-62, 139, 62, 146, 'rust', 5);
      metal(0, 135, 7, 14);
      for (let z = 82; z < 139; z += 4) d.bar(-23, z, -23, z + 3, 2, 'steel', 5);
      d.poly(
        [
          [-45, 88],
          [7, 88],
          [15, 81],
          [-45, 47],
        ],
        (x, y) => ramp('steel', x < d.X(-26) ? 4 : y > d.Y(69) ? 6 : 5),
      );
      for (let i = 0; i < 11; i++) {
        const x = -42 + i * 3,
          z = 72 + i * 0.54 + (i % 3) * 2;
        d.line(x, z, x + 3, z + 2, PAL.steel[i % 2 ? 4 : 6]!);
        if (i % 3 === 0) d.line(x, z + 4, x + 3, z + 5, R[3]!);
      }
      d.line(-45, 47, 15, 81, PAL.steel[8]!);
      for (const [x, z, l] of [
        [-43, 48, 8],
        [-40, 50, 5],
        [-34, 54, 4],
        [-33, 54, 3],
      ] as const)
        d.line(x, z, x - 1, z + l, PAL.blood[4]!);
      d.box(-47, 85, 9, 91, 'rust', 4);
      for (let i = 0; i < 5; i++) d.dot(-40 + i * 9, 88, G[4]!);
      d.line(31, 141, 31, 59, PAL.bone[2]!);
      d.box(25, 47, 37, 60, 'stone', 5);
    } else if (id === 'reliquary_case') {
      d.box(-58, 0, 58, 9, 'stone', 6);
      d.box(-52, 9, 52, 87, 'rust', 3);
      d.box(-56, 85, 56, 91, 'gold', 3);
      for (const x of [-48, 0, 48]) {
        metal(x, 10, 6, 77);
        d.poly(
          [
            [x - 5, 92],
            [x, 118],
            [x + 5, 92],
          ],
          G[4]!,
        );
      }
      for (const x of [-24, 24]) {
        d.poly(
          [
            [x - 17, 16],
            [x - 17, 64],
            [x, 82],
            [x + 17, 64],
            [x + 17, 16],
          ],
          S[1]!,
        );
        d.line(x - 17, 64, x, 82, G[4]!);
        d.line(x, 82, x + 17, 64, G[3]!);
        drawSkull(d.buf, d.X(x - 12), d.Y(53), Math.max(7, d.L(24)), {
          jaw: true,
          turn: x < 0 ? 0.55 : -0.7,
          shift: -1,
          seed: 37 + x,
        });
        d.line(x - 14, 55, x - 6, 64, PAL.teal[5]!).line(x + 5, 29, x + 10, 34, PAL.teal[4]!);
        for (const z of [19, 61]) d.line(x - 15, z, x + 15, z, PAL.steel[4]!);
        for (const u of [-8, 8]) d.line(x + u, 17, x + u, 68, PAL.steel[3]!);
      }
      d.poly(
        [
          [-56, 92],
          [0, 123],
          [56, 92],
        ],
        (px, py) => {
          const board = Math.floor((px - d.ox) / d.u) + 65;
          return R[board % 9 === 0 ? 1 : hash3(board >> 2, py >> 1, 3) % 11 === 0 ? 4 : 3]!;
        },
      );
      d.line(-56, 92, 0, 123, G[5]!);
      d.line(0, 123, 56, 92, G[3]!);
      metal(0, 122, 3, 13);
      d.line(-5, 130, 5, 130, G[5]!);
    } else if (id === 'funeral_baldachin') {
      for (const x of [-70, 70]) {
        metal(x, 0, 5, 127);
        d.ell(x, 129, 5, 7, G[4]!);
      }
      d.poly(
        [
          [-76, 124],
          [-49, 136],
          [-3, 151],
          [42, 138],
          [77, 124],
        ],
        (px, py) => {
          // Silk stretched over a square of spars. Tension folds fan out from the peak.
          const x = (px - d.ox) / d.u,
            z = (d.oy - py) / d.u,
            fan = x / Math.max(2, 151 - z);
          const fold = Math.sin(fan * 9 + z * 0.023),
            seam = Math.abs((fan + 0.9) % 1.8) < 0.04;
          return ramp(seam ? 'gold' : 'blood', seam ? 3 : fold > 0.67 ? 4 : fold < -0.24 ? 2 : 3);
        },
      );
      d.box(-76, 119, 76, 124, 'gold', 3);
      for (let i = 0; i < 15; i++) d.line(-68 + i * 10, 122, -68 + i * 10, 115 - (i % 3), G[4]!);
      veil(-70, 120, 23, 101, -1, true);
      veil(46, 120, 24, 93, 1, true);
    } else if (id === 'vault_screen') {
      for (let x = -79; x <= 79; x += 10) {
        if (Math.abs(x) < 29) continue;
        metal(x, 3, 3, 106);
        d.poly(
          [
            [x - 4, 105],
            [x, 117],
            [x + 4, 105],
          ],
          PAL.steel[5]!,
        );
      }
      for (const side of [-1, 1]) for (const z of [6, 68, 94]) d.box(side * 78, z, side * 32, z + 3, 'steel', 3);
    } else {
      post(0, 151);
      metal(0, 146, 4, 13);
      d.poly(
        [
          [-3, 154],
          [0, 171],
          [4, 154],
        ],
        PAL.steel[6]!,
      );
      d.box(-32, 129, 32, 133, 'steel', 4);
      d.poly(
        [
          [-28, 129],
          [27, 129],
          [22, 58],
          [7, 39],
          [-1, 56],
          [-16, 33],
          [-24, 62],
        ],
        (x, y) => ramp('blood', (x / d.u + Math.sin((y / d.u) * 0.05) * 2) % 12 < 4 ? 4 : 2),
      );
      d.ell(0, 95, 14, 8, G[4]!).ell(0, 95, 12, 6, PAL.blood[2]!).ell(0, 95, 4, 6, G[4]!);
    }
    return d.sprite();
  });
}
