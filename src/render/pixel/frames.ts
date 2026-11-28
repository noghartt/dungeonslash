// UI ornament language starter kit (docs/ART_DIRECTION.md "UI ornament"): wrought-iron and bone 9-slice
// frames, a burnt parchment panel, wax seals and tracery dividers. art-ui extends these; keep the metrics:
// corners 8 px, borders 5 px (iron) / 6 px (bone), inner padding >= 3 px.

import { PixelBuffer } from './buffer';
import { buildNineSlice, type NineSlice } from './nine-slice';
import { INK, PAL } from './palette';
import { cachedBuffer } from './cache';
import { bayer4 } from './dither';
import { noise3, valueNoise2 } from './prng';
import { parseSprite } from './sprite';
import { outline } from './post';

const S = PAL.steel;
const B = PAL.bone;
const R = PAL.rust;
const ST = PAL.stone;

/** Bevelled wrought-iron band (top edge orientation): ink, lit, mid, dark, ink. */
const IRON_BAND = [INK, S[5]!, S[3]!, S[2]!, INK];

function ironEdgeH(): PixelBuffer {
  const g = new PixelBuffer(10, 5);
  for (let x = 0; x < 10; x++) IRON_BAND.forEach((c, y) => g.set(x, y, c));
  // rivet
  g.set(5, 1, S[7]!);
  g.set(4, 2, S[5]!);
  g.set(5, 2, S[6]!);
  g.set(6, 2, S[2]!);
  g.set(5, 3, S[1]!);
  // a fleck of rust
  g.set(1, 3, R[3]!);
  g.set(8, 2, R[4]!);
  return g;
}

function ironEdgeV(): PixelBuffer {
  const g = new PixelBuffer(5, 10);
  const band = [INK, S[4]!, S[3]!, S[2]!, INK];
  for (let y = 0; y < 10; y++) band.forEach((c, x) => g.set(x, y, c));
  g.set(1, 5, S[7]!);
  g.set(2, 4, S[5]!);
  g.set(2, 5, S[6]!);
  g.set(2, 6, S[2]!);
  g.set(3, 5, S[1]!);
  g.set(3, 1, R[3]!);
  return g;
}

function ironCorner(): PixelBuffer {
  return parseSprite(
    `
    oooooooo.
    ohhhhhhoo
    ohgggggdoo
    ohgoeogdco
    ohgeheedco
    ohgoeogdco
    ohgggggdco
    oodddddddo
    .oooccccco
    `,
    { o: INK, h: S[6]!, g: S[5]!, e: S[3]!, d: S[2]!, c: S[3]! },
  );
}

/** Wrought-iron frame (dark stone fill). Use for panels, tooltips, item slots. */
export function ironFrame(): NineSlice {
  const fill = cachedBuffer('frame/iron/fill', () => {
    const g = new PixelBuffer(10, 10);
    g.fillRect(0, 0, 10, 10, (x, y) => (noise3(x, y, 7) < 0.12 ? ST[3]! : ST[2]!));
    return g;
  });
  const corner = cachedBuffer('frame/iron/corner', () => {
    const src = ironCorner();
    const g = new PixelBuffer(9, 9);
    g.blit(src, 0, 0);
    return g;
  });
  return buildNineSlice({ corner, edgeH: ironEdgeH(), edgeV: ironEdgeV(), fill });
}

function boneEdgeH(): PixelBuffer {
  // a femur shaft between knuckled ends; tiles join two ends into one 4 px joint. 12 x 7.
  const g = new PixelBuffer(12, 7);
  for (let x = 0; x < 12; x++) {
    const knob = x <= 1 || x >= 10;
    const top = knob ? 0 : 1;
    const bot = knob ? 6 : 5;
    for (let y = top; y <= bot; y++) {
      let c: number;
      if (y === top || y === bot) c = INK;
      else if (y === top + 1) c = knob && (x === 10 || x === 0) ? B[7]! : B[6]!;
      else if (y === bot - 1) c = B[3]!;
      else if (y === bot - 2 && knob) c = B[4]!;
      else c = B[5]!;
      g.set(x, y, c);
    }
  }
  return g;
}

function boneEdgeV(): PixelBuffer {
  const h = boneEdgeH();
  const g = new PixelBuffer(h.h, h.w);
  for (let y = 0; y < h.h; y++) for (let x = 0; x < h.w; x++) g.set(y, x, h.get(x, y));
  return g;
}

function skullCorner(): PixelBuffer {
  return parseSprite(
    `
    ..oooooo.
    .oBBBBbbo
    oBWBBBbmo
    oBxxBxxmo
    oBxxbxxdo
    obbbnbbdo
    .ommdmmo.
    .omomomo.
    ..ooooo..
    `,
    { o: INK, W: B[7]!, B: B[6]!, b: B[5]!, m: B[4]!, d: B[3]!, n: ST[1]!, x: ST[0]! },
  );
}

/** Bone frame: femur edges and skull corners. Ossuary UI, relic containers, death screens. */
export function boneFrame(): NineSlice {
  const corner = cachedBuffer('frame/bone/corner', () => skullCorner());
  const fill = cachedBuffer('frame/bone/fill', () => {
    const g = new PixelBuffer(12, 12);
    g.fillRect(0, 0, 12, 12, (x, y) => (noise3(x, y, 9) < 0.1 ? PAL.rust[1]! : ST[1]!));
    return g;
  });
  return buildNineSlice({ corner, edgeH: boneEdgeH(), edgeV: boneEdgeV(), fill });
}

/** Burnt parchment panel (scrolls, events, tooltips for lore). */
export function parchmentPanel(): NineSlice {
  const T = 16;
  const tile = cachedBuffer('frame/parch/fill', () => {
    const g = new PixelBuffer(T, T);
    g.fillRect(0, 0, T, T, (x, y) => {
      const n = valueNoise2(x / 5, y / 5, 3) * 0.7 + noise3(x, y, 4) * 0.3;
      return n < 0.28 ? B[4]! : n < 0.62 ? B[5]! : B[6]!;
    });
    return g;
  });
  const edge = (vertical: boolean) => {
    const g = new PixelBuffer(vertical ? 6 : T, vertical ? T : 6);
    for (let a = 0; a < T; a++) {
      const ragged = noise3(a, 1, vertical ? 21 : 11) < 0.35 ? 1 : 0;
      for (let d = 0; d < 6; d++) {
        const x = vertical ? d : a;
        const y = vertical ? a : d;
        const depth = d - ragged;
        let c: number;
        if (depth < 0) c = 0;
        else if (depth === 0) c = INK;
        else if (depth === 1) c = R[2]!;
        else if (depth === 2) c = bayer4(x, y) < 0.5 ? R[4]! : B[3]!;
        else if (depth === 3) c = B[4]!;
        else c = tile.get(x % T, y % T);
        if (c) g.set(x, y, c);
      }
    }
    return g;
  };
  const corner = cachedBuffer('frame/parch/corner', () => {
    const g = new PixelBuffer(6, 6);
    for (let y = 0; y < 6; y++) {
      for (let x = 0; x < 6; x++) {
        const d = Math.min(x, y, Math.floor((x + y) / 1.6) - 1);
        if (d < 0) continue;
        g.set(x, y, d === 0 ? INK : d === 1 ? R[2]! : d === 2 ? R[4]! : B[4]!);
      }
    }
    return g;
  });
  return buildNineSlice({ corner, edgeH: edge(false), edgeV: edge(true), fill: tile });
}

/** Blood-red wax seal with a stamped sigil (eye). 13x13. Rarity/faction variants: swapRamp(buf, 'blood', ...). */
export function waxSeal(): PixelBuffer {
  return cachedBuffer('ornament/wax-seal', () => {
    const g = parseSprite(
      `
      ...ooooo.....
      ..oHhhhhho...
      .ohHhhhhhhoo.
      ohhmmmmmmhhho
      ohmmdddddmmho
      ohmdmoooomdmo
      ohmdoHHHodmho
      ohmdmoooomdmo
      ohmmdddddmmdo
      .ohmmmmmmmddo
      .oddhhhhhddo.
      ..ooddddddoo.
      ....ooooo....
      `,
      { o: INK, H: PAL.blood[7]!, h: PAL.blood[6]!, m: PAL.blood[5]!, d: PAL.blood[3]! },
    );
    return g;
  });
}

/** Horizontal tracery divider of a given width: iron line, quatrefoil boss, dithered tapering ends. */
export function divider(width: number, mat: 'iron' | 'bone' = 'iron'): PixelBuffer {
  return cachedBuffer(`ornament/divider/${mat}/${width}`, () => {
    const ramp = mat === 'iron' ? S : B;
    const g = new PixelBuffer(width, 7);
    const cx = Math.floor(width / 2);
    for (let x = 0; x < width; x++) {
      const fade = Math.min(x, width - 1 - x) / Math.max(1, width * 0.25);
      if (fade < 1 && fade < bayer4(x, 3)) continue;
      g.set(x, 3, ramp[mat === 'iron' ? 5 : 5]!);
      g.set(x, 4, ramp[2]!);
    }
    // quatrefoil boss
    const boss = parseSprite(
      `
      ..o..
      .oLo.
      oLmdo
      .odo.
      ..o..
      `,
      { o: INK, L: ramp[7]!, m: ramp[5]!, d: ramp[3]! },
    );
    g.blit(boss, cx - 2, 1);
    g.blit(boss, cx - 9, 1);
    g.blit(boss, cx + 5, 1);
    return outline(g, { color: INK, where: (c) => c !== INK });
  });
}
