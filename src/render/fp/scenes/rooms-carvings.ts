// A transverse choir screen: cut all the way through so the next bay, not a painted black panel,
// occupies the opening. Three receding orders of moulding run into bundled shafts at impost level.
import { ArtCache } from '../../pixel/cache';
import { PAL, ramp, type RampName } from '../../pixel/palette';
import { hash3 } from '../../pixel/prng';
import { archDist } from '../env/tex';
import type { FpSprite } from '../types';
import { Draw } from './draw';

const cache = new ArtCache<FpSprite>(128);
export function choirScreen(ppu: number, material: RampName, height: number): FpSprite {
  return cache.get(`arch:${ppu}:${material}:${height}`, () => {
    const d = new Draw(ppu, -166, 166, height),
      spring = height - 104;
    for (let py = 0; py < d.buf.h; py++)
      for (let px = 0; px < d.buf.w; px++) {
        const x = (px - d.ox) / d.u,
          z = (d.oy - py) / d.u;
        if (z < 0 || z > height) continue;
        // The two-centred arc is compressed vertically to fit its bay under the vault.
        const a = archDist(x, (spring - z) * 1.84, -119, 119, 0, 0.66);
        if (a < 0 || a > 29 || Math.abs(x) > 150) continue;
        const radius = z > spring ? Math.atan2(z - spring, Math.abs(x) + 39) : 0;
        const joint = z > spring ? (radius * 15) % 1 < 0.045 : z % 27 < 1;
        let v = a < 2 ? 2 : a < 5 ? 7 : a < 8 ? 5 : a < 11 ? 3 : a < 15 ? 6 : a < 19 ? 4 : a < 22 ? 3 : a < 25 ? 6 : 4;
        if (z <= spring && (Math.abs(z - spring) < 5 || z < 10)) v += 1;
        if (joint) v -= 2;
        if ((hash3(px >> 2, py >> 2, 4) & 31) === 0) v--;
        d.buf.set(px, py, ramp(material, v - (x > 0 ? 1 : 0)));
      }
    for (const side of [-1, 1]) {
      const c = side * 134;
      for (const [z, w] of [
        [3, 16],
        [8, 15],
        [spring - 4, 15],
        [spring, 17],
      ] as const)
        d.box(c - w, z, c + w, z + 3, material, 5);
    }
    return d.sprite();
  });
}
export type Carving = 'tide_bell' | 'scriptorium' | 'stake_bed' | 'pilgrim_ladder' | 'fallen_masonry';
export function carving(id: Carving, ppu: number, ladderHeight = 275): FpSprite {
  return cache.get(`${id}:${ppu}:${ladderHeight}`, () => {
    const d = new Draw(ppu, -67, 67, id === 'pilgrim_ladder' ? ladderHeight + 2 : 136),
      g = PAL.gold,
      s = PAL.stone;
    if (id === 'tide_bell') {
      // Mortised gallows, braced feet and iron headstock. Bell flares from crown to sound bow.
      for (const x of [-42, 42]) {
        d.box(x - 5, 0, x + 5, 112, 'rust', 3);
        d.bar(x, 86, Math.sign(x) * 20, 108, 5, 'rust', 5);
        d.box(x - 8, 2, x + 8, 7, 'stone', 5);
      }
      d.box(-51, 108, 51, 119, 'rust', 4);
      d.cyl(-7, 84, 7, 110, 'steel', 4);
      d.ell(1, 22, 5, 8, g[4]!);
      for (let z = 28; z < 93; z++) {
        const t = (92 - z) / 64,
          r = 7 + 10 * Math.sqrt(t) + 17 * t ** 3 + (z < 36 ? 2 : 0);
        d.rect(-r, z, r, z + 1.4, (x, y) => {
          const u = (x - d.ox) / (r * d.u),
            edge = z < 33 || z === 79 || z === 76 || z === 40;
          const salt = hash3(x >> 2, y >> 2, 2) % 17 === 0;
          return ramp(
            salt ? 'teal' : 'gold',
            (u < -0.76 ? 3 : u < -0.47 ? 6 : u < -0.16 ? 5 : u < 0.47 ? 4 : 2) + (edge ? 1 : 0),
          );
        });
      }
      for (let x = -14; x < 15; x += 5) d.line(x, 62, x + 2, 68, g[3]!).dot(x + 2, 68, g[6]!);
      d.ell(0, 28, 36, 5, g[4]!).ell(0, 26, 30, 2, s[1]!);
      for (let i = 0; i < 12; i++) {
        const x = (hash3(i, 3, 1) % 29) - 14;
        d.dot(x, 42 + (i % 4), PAL.bone[5]!);
      }
    } else if (id === 'fallen_masonry') {
      // Fractured voussoirs. Each wedge has a clean bedding face, one rough fractured face,
      // and a short cold arris; larger stones occlude the chip bed instead of forming a noise field.
      for (let i = 0; i < 29; i++) {
        const n = hash3(i, 3, 6),
          x = (n % 85) - 42,
          z = hash3(i, 6, 8) % 6,
          w = 3 + (n % 8);
        d.poly(
          [
            [x - w, z],
            [x - 2, z + 3 + w * 0.4],
            [x + w * 0.52, z + w * 0.45],
            [x + w, z + 1],
          ],
          s[3]!,
        );
        d.line(x - w, z + 1, x - 2, z + 3 + w * 0.4, s[5]!);
      }
      for (const [x, z, w, h] of [
        [-13, 4, 18, 9],
        [15, 3, 12, 9],
        [3, 9, 14, 11],
        [-19, 12, 12, 14],
      ] as const) {
        d.poly(
          [
            [x - w, z],
            [x - w * 0.8, z + h],
            [x + 1, z + h * 1.3],
            [x + w, z + h * 0.72],
            [x + w * 0.67, z + 2],
          ],
          (px, py) => ramp('stone', 3 + (hash3(px >> 2, py >> 1, x) % 3)),
        );
        d.poly(
          [
            [x - w * 0.8, z + h],
            [x - w * 0.42, z + h * 1.04],
            [x - w * 0.36, z + h * 0.88],
            [x - w * 0.18, z + h * 1.13],
            [x + 1, z + h * 1.3],
            [x + w, z + h * 0.72],
            [x + w * 0.27, z + h * 0.55],
          ],
          (px, py) => ramp('stone', 6 + (hash3(px >> 2, py >> 1, x) % 3)),
        );
        d.poly(
          [
            [x + w * 0.27, z + h * 0.55],
            [x + w, z + h * 0.72],
            [x + w * 0.67, z + 2],
            [x + w * 0.16, z],
          ],
          s[2]!,
        );
        d.line(x - w * 0.78, z + h, x - w * 0.47, z + h * 1.09, s[8]!).line(
          x - w * 0.46,
          z + h * 1.04,
          x - w * 0.3,
          z + h * 0.86,
          s[3]!,
        );
        d.line(x - 1, z + h * 0.56, x - 3, z + h * 0.22, s[2]!).line(x - 3, z + h * 0.22, x - 6, z + h * 0.24, s[3]!);
        for (let j = 0; j < 4; j++)
          d.line(x - w * 0.67 + j * 3, z + h * 0.67 - j * 0.3, x - w * 0.55 + j * 3, z + h * 0.34, s[3]!);
        d.dot(x + w * 0.39, z + h * 0.68, s[7]!);
      }
      // Jagged perimeter of the collapse: slate spalls and lichen-crusted tracery chips, not a solid plinth.
      for (let i = 0; i < 12; i++) {
        const xx = (i % 2 ? 1 : -1) * (28 + (hash3(i, 3, 6) % 27)),
          zz = hash3(i, 5, 1) % 4;
        d.poly(
          [
            [xx - 3, zz],
            [xx - 1, zz + 3],
            [xx + 3, zz + 2],
            [xx + 4, zz],
          ],
          s[4]!,
        );
        d.line(xx - 2, zz + 2, xx, zz + 3, s[6]!);
      }
    } else if (id === 'pilgrim_ladder') {
      const rail = (side: number, z: number) => side * 17 + Math.sin(z * 0.033) * 1.6;
      for (const side of [-1, 1]) {
        for (let z = 0; z < ladderHeight - 3; z += 4) {
          const x = rail(side, z);
          d.bar(x, z, rail(side, z + 4), z + 4, 2.8, 'rust', 4);
          if (z % 8 === 0) d.line(x - 1, z + 2, x + 1, z + 4, PAL.bone[3]!);
        }
      }
      for (let z = 12; z < ladderHeight - 5; z += 18) {
        const a = rail(-1, z),
          b = rail(1, z);
        d.bar(a - 1, z, b + 2, z + 2, 3.6, 'rust', 5);
        d.dot(a, z + 1, PAL.bone[4]!).dot(b, z + 3, PAL.bone[4]!);
      }
    } else if (id === 'scriptorium') {
      d.box(-51, 0, 51, 108, 'rust', 2);
      for (const x of [-51, 45]) d.box(x, 1, x + 6, 111, 'rust', 5);
      for (const z of [7, 40, 74]) {
        let x = -43;
        for (let i = 0; i < 14 && x < 37; i++) {
          const n = hash3(z, i, 6),
            w = 3 + (n % 6),
            h = 14 + (n % 15),
            r = (['blood', 'teal', 'rust', 'violet'] as const)[n % 4]!;
          d.box(x, z, x + w, z + h, r, 3 + (n % 2));
          d.line(x, z + 4, x + w - 1, z + 4, g[4]!).line(x, z + h - 4, x + w - 1, z + h - 4, g[3]!);
          x += w + 1;
        }
        d.box(-48, z - 3, 48, z, 'rust', 5);
      }
      d.box(-54, 106, 54, 111, 'rust', 5);
    } else {
      d.box(-57, 1, 57, 9, 'steel', 3);
      for (let i = 0; i < 12; i++) {
        const x = -52 + i * 9,
          z = 20 + (hash3(i, 2, 7) % 27),
          tip = x - 4 + (hash3(i, 7, 3) % 9);
        d.poly(
          [
            [x - 4, 9],
            [tip, z],
            [x + 4, 9],
          ],
          PAL.steel[3]!,
        );
        d.line(x - 3, 10, tip, z, PAL.steel[6]!);
        d.line(x - 2, 11, x + 3, 12, PAL.rust[4]!);
        if (i % 3 === 2) d.line(tip, z, tip + 1, z - 8, PAL.blood[5]!);
        if (i === 6) {
          d.bar(x - 7, z - 11, x + 6, z - 14, 3, 'bone', 4);
          d.ell(x - 7, z - 10, 2.4, 2.7, PAL.bone[4]!);
        }
      }
    }
    return d.sprite();
  });
}
