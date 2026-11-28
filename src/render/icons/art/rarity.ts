// Rarity cue on item icons (docs/ART_DIRECTION.md §3): the rarity colour as a glow hugging the ink silhouette,
// plus a corner frame for the top tiers so rare (gold) and relic (copper) never rely on hue alone:
//   common  nothing
//   magic   teal glow
//   rare    gold glow + wrought-iron corner brackets
//   cursed  violet glow + thorn corners + a drip of ichor
//   relic   copper glow + bone corners with knuckles

import type { Rarity } from '../../../data/ids';
import { INK, PixelBuffer, bayer4, bn, go, ru, sl, te, vi } from './kit';

interface Cue {
  glow: number;
  halo: number;
  frame?: 'iron' | 'bone' | 'thorn';
  /** a solid second ring instead of the dithered halo (relics: a thicker glow than rares) */
  solidHalo?: boolean;
}

const CUES: Record<Rarity, Cue | null> = {
  common: null,
  magic: { glow: te(6), halo: te(3) },
  rare: { glow: go(6), halo: go(3), frame: 'iron' },
  cursed: { glow: vi(6), halo: vi(3), frame: 'thorn' },
  relic: { glow: ru(7), halo: ru(5), frame: 'bone', solidHalo: true },
};

/** Rarity colour of the cue (for UI text pairing). */
export function rarityGlow(r: Rarity): number {
  return CUES[r]?.glow ?? bn(5);
}

export function applyRarity(art: PixelBuffer, rarity: Rarity): PixelBuffer {
  const cue = CUES[rarity];
  if (!cue) return art;
  const { w, h } = art;
  const out = new PixelBuffer(w, h);
  if (cue.frame) drawCorners(out, cue.frame);
  const src = art.data;
  const opaque = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < w && y < h && src[y * w + x]! >>> 24 !== 0;
  // ring 1: 4-adjacent to the silhouette; ring 2: the next ring, Bayer-dithered (soft halo)
  const ring1 = new Uint8Array(w * h);
  // the glow lives inside the cell's clear margin: never on the outermost pixel ring
  const inner = (x: number, y: number) => x >= 1 && y >= 1 && x <= w - 2 && y <= h - 2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (opaque(x, y) || !inner(x, y)) continue;
      if (opaque(x - 1, y) || opaque(x + 1, y) || opaque(x, y - 1) || opaque(x, y + 1)) {
        ring1[y * w + x] = 1;
        out.set(x, y, cue.glow);
      }
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (opaque(x, y) || ring1[i] || !inner(x, y)) continue;
      const near = (xx: number, yy: number) => xx >= 0 && yy >= 0 && xx < w && yy < h && ring1[yy * w + xx] === 1;
      if ((near(x - 1, y) || near(x + 1, y) || near(x, y - 1) || near(x, y + 1)) && (cue.solidHalo || bayer4(x, y) < 0.5)) out.set(x, y, cue.halo);
    }
  }
  out.blit(art, 0, 0);
  if (rarity === 'cursed') cursedDrip(out, art);
  return out;
}

function drawCorners(g: PixelBuffer, kind: 'iron' | 'bone' | 'thorn'): void {
  const { w, h } = g;
  const corner = (cx: number, cy: number, fx: 1 | -1, fy: 1 | -1) => {
    const p = (dx: number, dy: number, c: number) => g.set(cx + dx * fx, cy + dy * fy, c);
    if (kind === 'iron') {
      for (let i = 0; i < 6; i++) {
        p(i, 0, i === 0 ? sl(7) : sl(5));
        p(0, i, sl(5));
        p(i, 1, INK);
        p(1, i, INK);
      }
      p(1, 1, sl(7));
      p(2, 2, sl(3));
    } else if (kind === 'bone') {
      for (let i = 0; i < 7; i++) {
        p(i, 0, bn(6));
        p(0, i, bn(5));
      }
      p(1, 1, bn(4));
      p(6, 1, bn(4));
      p(1, 6, bn(3));
      p(7, 0, bn(4));
      p(0, 7, bn(4));
    } else {
      p(0, 0, vi(5));
      p(1, 1, vi(4));
      p(2, 2, vi(3));
      p(1, 0, vi(3));
      p(0, 1, vi(3));
      p(3, 0, vi(4));
      p(0, 3, vi(4));
    }
  };
  corner(1, 1, 1, 1);
  corner(w - 2, 1, -1, 1);
  corner(1, h - 2, 1, -1);
  corner(w - 2, h - 2, -1, -1);
}

/** Cursed items weep: a short violet ichor drip below the lowest pixel of the silhouette. */
function cursedDrip(g: PixelBuffer, art: PixelBuffer): void {
  const { w, h } = art;
  for (let y = h - 1; y > 2; y--) {
    for (let x = Math.floor(w / 2) - 5; x < Math.floor(w / 2) + 5; x++) {
      if (art.get(x, y) >>> 24 === 0) continue;
      for (let j = 1; j <= 3 && y + j < h - 1; j++) g.set(x, y + j, j === 3 ? vi(6) : vi(4));
      return;
    }
  }
}
