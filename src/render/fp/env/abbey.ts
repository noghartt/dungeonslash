// Tidal masonry. Wet arrises pick up cold light; shell colonies follow mortar joints, not white noise.
import { hash3 } from '../../pixel/prng';
import type { FpTexture } from '../types';
import { v2Textures } from '../../v2/cels';
import { archDist, drawBlock, mod, rd, S, B, T, SK, texBuf, tfbm, wline, wset } from './tex';

export const ABBEY_TEXTURE_IDS = ['tidal_ashlar', 'limpet_course', 'choir_grille', 'flooded_flags', 'cistern_vault'] as const;
export type AbbeyTextureId = (typeof ABBEY_TEXTURE_IDS)[number];
let cache: Record<AbbeyTextureId, FpTexture> | undefined;
/** The Drowned Abbey texture set; the v2 pack's textures lie over their namesakes while the art set is v2 (ADR 0036). */
export function abbeyTextures(): Record<AbbeyTextureId, FpTexture> {
  return v2Textures('drowned_abbey', abbeyLegacy(), (id) => id === 'flooded_flags' || id === 'cistern_vault');
}
function abbeyLegacy(): Record<AbbeyTextureId, FpTexture> {
  if (cache) return cache;
  const wall = texBuf().clear(S[2]!);
  for (let row = 0; row < 5; row++) {
    const y = Math.floor((row * 64) / 5),
      h = Math.floor(((row + 1) * 64) / 5) - y;
    let x = (row % 2) * 9;
    for (const [n, w] of [21, 25, 18].entries()) {
      drawBlock(wall, x, y, w - 1, h - 1, {
        ramp: 'teal',
        base: 3 + (hash3(n, row, 5) % 3) * 0.5,
        seed: 11 * row + n,
        chipSize: 3,
        joint: S[3]!,
        wear: 1.4,
        grain: 11,
      });
      // one chipped, silver-wet edge; black seepage on the following course
      wline(wall, x + 3, y, x + 6 + n, y, T[6]!);
      x += w;
    }
  }
  const base = wall.clone();
  for (let x = 0; x < 64; x++) {
    const mark = 43 + Math.round(Math.sin((x * Math.PI) / 16) * 1.3);
    for (let y = mark; y < mark + 3; y++) wset(base, x, y, y === mark ? B[3]! : SK[2]!);
    if (hash3(x, 1, 6) % 13 === 0) wline(base, x, 27, x, mark - 2, T[3]!);
  }
  for (let i = 0; i < 25; i++) {
    const x = hash3(i, 2, 9) % 64,
      y = 46 + (hash3(i, 3, 1) % 18);
    for (let j = 0; j < 3; j++) {
      const xx = x + j * 2,
        yy = y + (j % 2) * 2;
      wline(base, xx - 1, yy + 1, xx + 2, yy + 1, S[2]!);
      wline(base, xx, yy - 1, xx + 1, yy - 1, B[5]!);
      wset(base, xx - 1, yy, B[4]!);
      wset(base, xx + 1, yy, B[3]!);
    }
  }
  for (let i = 0; i < 9; i++) {
    const x = hash3(i, 3, 8) % 64,
      l = 8 + (hash3(i, 2, 5) % 24);
    for (let y = 0; y < l; y++) {
      const xx = x + Math.round(2 * Math.sin(i + y * 0.23));
      wset(base, xx, 63 - y, SK[2]!);
      if (y % 6 < 3) wset(base, xx + 1, 63 - y, SK[4]!);
    }
  }
  const glass = wall.clone(),
    em = new Uint8Array(4096);
  for (let y = 0; y < 61; y++)
    for (let x = 0; x < 64; x++) {
      const a = archDist(x, y, 7, 57, 40, 0.76);
      if (a > 4) continue;
      const lancet = archDist(mod(x - 11, 14), y, 1, 13, 35, 0.9);
      const eye = Math.abs(Math.hypot(x - 31.5, y - 23) - 6);
      const pane = a < -3 && ((lancet < 0 && y > 26) || (eye < 5 && y < 30));
      const lead = (x + 2 * y) % 17 < 2 || (x - 2 * y + 150) % 17 < 2;
      if (pane) {
        glass.set(x, y, lead ? S[3]! : T[4 + (((x >> 3) + (y >> 4)) % 3)]!);
        if (!lead && y < 55) em[y * 64 + x] = 1;
      } else glass.set(x, y, rd('stone', a > 2 ? 5 : a > 0 ? 7 : a > -2 ? 3 : 2, x, y, 0.15));
    }
  const water = texBuf(),
    roof = texBuf();
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 64; x++) {
      const n = tfbm(x, y, 17, 51),
        ripple = Math.sin(((x + 1.3 * Math.sin((y * Math.PI) / 32) + 2 * n) * Math.PI) / 6.4);
      const joint = mod(x + (y >> 4) * 9, 32) < 2 || y % 16 < 2;
      // Broken horizontal reflections over visible submerged flagstones.
      water.set(x, y, rd('teal', 2.8 + n * 1.4 - (joint ? 0.9 : 0) + (ripple > 0.84 && n > 0.44 ? 1.8 : 0), x, y, 0.24));
      const rib = Math.min(Math.abs(x - y), Math.abs(63 - x - y));
      roof.set(
        x,
        y,
        rd('stone', rib < 2 ? 6 : rib < 4 ? 2 : 3.2 + n * 2 - (Math.min(x, 63 - x, y, 63 - y) % 14 === 0 ? 0.9 : 0), x, y, 0.25),
      );
    }
  return (cache = {
    tidal_ashlar: { id: 'tidal_ashlar', buf: wall },
    limpet_course: { id: 'limpet_course', buf: base },
    choir_grille: { id: 'choir_grille', buf: glass, emissive: em },
    flooded_flags: { id: 'flooded_flags', buf: water },
    cistern_vault: { id: 'cistern_vault', buf: roof },
  });
}
