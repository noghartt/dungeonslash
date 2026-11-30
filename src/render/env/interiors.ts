// Shop interiors: one small lit vignette (320×180) per village building, for the shop screens' headers and
// backgrounds. Same pipeline as the rooms: albedo -> light map -> emissive -> palette clamp.
//
//   putBuffer(ctx, renderInterior('smithy', tMs));   // 320×180
//   INTERIOR_W, INTERIOR_H

import { PixelBuffer } from '../pixel/buffer';
import { putBuffer, type AnyCtx } from '../pixel/canvas';
import { bayer4, bayer8 } from '../pixel/dither';
import { LIGHT, LightMap, type Light, type RGB } from '../pixel/light';
import { ramp, type RampName } from '../pixel/palette';
import { quantize } from '../pixel/post';
import { noise3, prng, valueNoise2 } from '../pixel/prng';
import { osc, stepTime } from '../pixel/rig';
import type { BuildingId } from '../../data/ids';
import { B, BL, FL, G, R, S, SK, ST, T, V, SKULLS, SKULLS_M, dimBone, drawFlame, embers, halo, pointedArch, roundArch } from './draw';
import { interiorV2 } from './v2/scenes';

export const INTERIOR_W = 320;
export const INTERIOR_H = 180;
const W = INTERIOR_W;
const H = INTERIOR_H;
const FLOOR = 132;

interface Room {
  g: PixelBuffer;
  em: Uint8Array;
  lights: Light[];
  flames: { x: number; y: number; size: number; palette?: 'fire' | 'ghost' }[];
  ambient: RGB;
  glow: ((g: PixelBuffer, t: number) => void)[];
}

function room(ambient: RGB = [0.2, 0.18, 0.26]): Room {
  return { g: new PixelBuffer(W, H), em: new Uint8Array(W * H), lights: [], flames: [], ambient, glow: [] };
}

function wallBlocks(r: Room, base: number, rampName: RampName = 'stone', bw = 16, bh = 8, y1 = FLOOR): void {
  r.g.fillRect(0, 0, W, y1, (x, y) => {
    const row = Math.floor(y / bh);
    const off = (row % 2) * (bw / 2);
    const bx = (x + off) % bw;
    const by = y % bh;
    if (bx === 0 || by === 0) return ramp(rampName, base - 1.8);
    return ramp(rampName, base + (noise3(Math.floor((x + off) / bw), row, 5) - 0.5) * 0.9 + (by === 1 ? 0.6 : 0) + (bayer4(x, y) - 0.5) * 0.5 - (y < 30 ? (30 - y) / 20 : 0));
  });
}

function planksWall(r: Room, base: number, y1 = FLOOR): void {
  r.g.fillRect(0, 0, W, y1, (x, y) => (x % 12 === 0 ? R[0]! : ramp('rust', base + (valueNoise2(x / 1.4, y / 9, 3) - 0.5) * 0.9 + (bayer4(x, y) - 0.5) * 0.4 - (y < 30 ? (30 - y) / 24 : 0))));
}

/** Perspective floor boards / flags from FLOOR to the bottom edge. */
function floor(r: Room, kind: 'boards' | 'flags', base = 2.6): void {
  const g = r.g;
  for (let y = FLOOR; y < H; y++) {
    const z = (y - FLOOR + 6) / 6;
    for (let x = 0; x < W; x++) {
      const X = (x - W / 2) / z;
      let c: number;
      if (kind === 'boards') {
        const seam = Math.abs(((X / 14) % 1 + 1) % 1) < 0.08;
        c = seam ? R[0]! : ramp('rust', base + (valueNoise2(X / 3, y / 12, 9) - 0.5) * 0.8 + (bayer4(x, y) - 0.5) * 0.4);
      } else {
        const row = Math.floor(Math.log(z) / 0.25);
        const seam = Math.abs(((X / 30 + (row % 2) * 0.5) % 1 + 1) % 1) < 0.04 || Math.abs(((Math.log(z) / 0.25) % 1) - 0) < 0.06;
        c = seam ? S[1]! : ramp('stone', base + 1.2 + (valueNoise2(X / 6, y / 4, 8) - 0.5) * 0.7 + (bayer4(x, y) - 0.5) * 0.4);
      }
      g.set(x, y, c);
    }
  }
  for (let x = 0; x < W; x++) {
    g.set(x, FLOOR, S[1]!);
    if (bayer4(x, FLOOR + 1) < 0.6) g.set(x, FLOOR + 1, S[1]!);
  }
}

function beams(r: Room, y = 8): void {
  r.g.fillRect(0, y, W, 6, (x, yy) => (yy === y ? R[4]! : ramp('rust', 2 + (valueNoise2(x / 8, yy, 2) - 0.5) * 0.6 + (bayer4(x, yy) - 0.5) * 0.4)));
  for (let x = 20; x < W; x += 70) r.g.fillRect(x, 0, 6, y, (xx) => (xx === x ? R[3]! : R[1]!));
}

function candle(r: Room, x: number, y: number, h = 6, wax: 'bone' | 'blood' = 'bone'): void {
  const W2 = wax === 'blood' ? BL : B;
  const hi = wax === 'blood' ? 5 : 6;
  r.g.fillRect(x - 1, y - h, 3, h, (px) => (px === x - 1 ? W2[hi]! : W2[hi - 2]!));
  r.g.set(x, y - h - 1, S[1]!);
  r.flames.push({ x, y: y - h - 2, size: 1 });
  r.lights.push({ x, y: y - h - 3, radius: 46, color: LIGHT.candle, intensity: 0.55, flicker: 0.25, seed: x * 3 + y });
}

function lamp(r: Room, x: number, y: number, chain = 0, radius = 120, color: RGB = LIGHT.lantern): void {
  const g = r.g;
  if (chain > 0) g.vline(x, y - chain, y - 1, ST[2]!);
  g.fillRect(x - 3, y, 7, 9, (px, py) => (px === x - 3 || px === x + 3 || py === y ? ST[3]! : G[6]!));
  g.set(x, y + 4, G[7]!);
  for (let yy = y + 1; yy < y + 9; yy++) for (let xx = x - 2; xx < x + 3; xx++) r.em[yy * W + xx] = 1;
  r.lights.push({ x, y: y + 4, radius, color, intensity: 0.95, flicker: 0.08, seed: x });
  r.glow.push((gg) => halo(gg, x, y + 4, 7));
}

function shelfRow(r: Room, x0: number, x1: number, y: number): void {
  r.g.fillRect(x0, y, x1 - x0, 3, (x, yy) => (yy === y ? R[4]! : R[2]!));
  for (const bx of [x0 + 2, x1 - 4]) r.g.fillRect(bx, y + 3, 2, 4, R[1]!);
}

function bottles(r: Room, x0: number, x1: number, y: number, seed: number, glow = false): void {
  const rng = prng(seed);
  let x = x0;
  while (x < x1 - 4) {
    const rm = rng.pick(['teal', 'sick', 'violet', 'blood', 'bone'] as const);
    const h = rng.int(6, 12);
    const w = rng.int(3, 6);
    const lit = glow && rm !== 'bone' && rng.chance(0.5);
    for (let yy = y - h; yy < y; yy++) {
      for (let xx = x; xx < x + w; xx++) {
        const neck = yy < y - h + 3 && (xx === x || xx === x + w - 1);
        if (neck) continue;
        const c = ramp(rm, (xx === x + 1 ? 5.5 : 3.8) + (yy > y - 3 ? -0.8 : 0));
        r.g.set(xx, yy, c);
        if (lit) r.em[yy * W + xx] = 1;
      }
    }
    if (lit) r.lights.push({ x: x + w / 2, y: y - h / 2, radius: 22, color: rm === 'teal' ? LIGHT.ghost : rm === 'sick' ? LIGHT.blight : rm === 'violet' ? LIGHT.eldritch : LIGHT.blood, intensity: 0.4 });
    x += w + rng.int(1, 3);
  }
}

function counter(r: Room, x0: number, x1: number, top: number): void {
  r.g.fillRect(x0, top, x1 - x0, FLOOR + 14 - top, (x, y) => (y === top ? R[5]! : y < top + 3 ? R[4]! : (x - x0) % 18 === 0 ? R[1]! : ramp('rust', 2.6 - (x - x0) / (x1 - x0) + (valueNoise2(x / 1.3, y / 7, 4) - 0.5) * 0.7 + (bayer4(x, y) - 0.5) * 0.4)));
}

// ---- the eight shops -----------------------------------------------------------------------------------------------

function vaultRoom(r: Room): void {
  const g = r.g;
  wallBlocks(r, 3.6, 'stone', 20, 10);
  floor(r, 'flags', 2.4);
  // the great round vault door, ajar, gold light spilling from the crack
  const cx = 230;
  const cy = 76;
  for (let y = cy - 52; y <= cy + 52; y++) {
    for (let x = cx - 52; x <= cx + 52; x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (d > 52) continue;
      let c: number;
      if (d > 48) c = ST[2]!;
      else if (d > 44) c = ramp('steel', 4.6 - (x - cx + y - cy) / 70);
      else {
        const a = Math.atan2(y - cy, x - cx);
        const bolt = Math.abs(d - 38) < 3 && Math.abs(((a / (Math.PI / 6)) % 1 + 1) % 1 - 0.5) < 0.15;
        c = bolt ? ST[6]! : ramp('steel', 3 - (x - cx + y - cy) / 110 + (bayer4(x, y) - 0.5) * 0.5);
        if (d < 12) c = d < 9 ? ramp('steel', 5 - (x - cx) / 10) : ST[1]!;
      }
      g.set(x, y, c);
    }
  }
  for (let k = 0; k < 4; k++) g.line(cx - 7 + 0, cy, cx + Math.round(Math.cos(k * 1.57) * 10), cy + Math.round(Math.sin(k * 1.57) * 10), ST[6]!);
  for (let y = cy - 48; y < cy + 48; y++) for (let x = cx + 50; x < cx + 54; x++) {
    g.set(x, y, Math.abs(y - cy) < 46 ? G[6]! : S[1]!);
    r.em[y * W + x] = 1;
  }
  r.lights.push({ x: cx + 56, y: cy, radius: 80, color: [1.2, 1.0, 0.6], intensity: 0.7, squash: 1.6 });
  // shelves of iron-bound chests and coin sacks
  for (const y of [52, 90, 124]) {
    shelfRow(r, 8, 150, y);
    for (let x = 12; x < 144; x += 24) {
      g.fillRect(x, y - 14, 18, 14, (xx, yy) => (xx === x + 4 || xx === x + 13 ? ST[3]! : yy === y - 14 ? R[4]! : ramp('rust', 2.6 - (xx - x) / 30)));
      g.fillRect(x + 7, y - 9, 4, 4, G[3]!);
    }
  }
  for (const [x, y] of [
    [270, FLOOR + 6],
    [290, FLOOR + 10],
    [180, FLOOR + 4],
  ] as const) {
    g.fillEllipse(x - 8, y - 14, 16, 15, (xx) => ramp('bone', xx < x ? 3.6 : 2.4));
    g.fillRect(x - 3, y - 17, 6, 4, R[2]!);
    for (let i = 0; i < 4; i++) g.set(x - 6 + i * 4, y + 1, G[4]!);
  }
  lamp(r, 160, 16, 8, 140);
}

function marketRoom(r: Room): void {
  const g = r.g;
  planksWall(r, 2.2);
  beams(r);
  floor(r, 'boards', 2.4);
  // hanging goods from the beams
  const rng = prng(31);
  for (let x = 12; x < W - 10; x += 14) {
    const len = rng.int(10, 34);
    g.vline(x, 14, 14 + len, R[2]!);
    const kind = rng.int(0, 3);
    if (kind === 0) g.fillEllipse(x - 3, 14 + len, 7, 12, (xx) => ramp('blood', xx < x ? 3.6 : 2.4));
    else if (kind === 1) g.blit(SKULLS[x % 3]!, x - 3, 14 + len, { map: dimBone(0) });
    else if (kind === 2) for (let k = 0; k < 4; k++) g.fillRect(x - 2, 14 + len + k * 4, 4, 3, SK[3 + (k % 2)]!);
    else g.fillRect(x - 4, 14 + len, 8, 6, (xx) => ramp('rust', xx < x ? 4 : 2.6));
  }
  // the counter with scales, crates and sacks behind, a price slate
  for (let i = 0; i < 4; i++) {
    const x = 20 + i * 36;
    g.fillRect(x, FLOOR - 30 - (i % 2) * 6, 30, 30 + (i % 2) * 6, (xx, yy) => ((xx - x) % 10 === 0 || yy === FLOOR - 30 - (i % 2) * 6 ? R[1]! : ramp('rust', 3 - (xx - x) / 40 + (bayer4(xx, yy) - 0.5) * 0.4)));
  }
  counter(r, 150, 300, 106);
  // scales
  g.vline(230, 82, 106, G[3]!);
  g.line(214, 86, 246, 84, G[4]!);
  for (const [px, py] of [
    [214, 86],
    [246, 84],
  ] as const) {
    g.line(px, py, px - 4, py + 10, G[2]!);
    g.line(px, py, px + 4, py + 10, G[2]!);
    g.hline(px - 5, px + 5, py + 11, G[4]!);
  }
  for (let i = 0; i < 3; i++) g.set(244 + i, 94, G[5]!);
  bottles(r, 160, 204, 106, 3);
  g.fillRect(260, 96, 16, 10, (x, y) => (y === 96 ? B[5]! : B[3]!));
  g.fillRect(252, 40, 40, 26, (x, y) => (x === 252 || y === 40 || x === 291 || y === 65 ? R[3]! : S[1]!));
  for (let k = 0; k < 4; k++) g.hline(256, 256 + 10 + (k * 7) % 20, 46 + k * 5, B[5]!);
  lamp(r, 120, 20, 6, 130);
  lamp(r, 280, 20, 6, 110);
}

function smithyRoom(r: Room): void {
  const g = r.g;
  r.ambient = [0.17, 0.15, 0.22];
  wallBlocks(r, 3, 'stone', 18, 9);
  floor(r, 'flags', 2);
  // the forge: a brick hearth with a hood, coals white-hot
  g.fillRect(14, 50, 96, FLOOR - 50, (x, y) => ((x - 14) % 10 === 0 || (y - 50) % 6 === 0 ? R[1]! : ramp('rust', 3 + (bayer4(x, y) - 0.5) * 0.5)));
  g.fillPolygon(
    [
      [6, 52],
      [118, 52],
      [96, 0],
      [28, 0],
    ],
    (x, y) => ramp('stone', 3 - (x - 6) / 120 + (y % 8 === 0 ? -0.8 : 0) + (bayer4(x, y) - 0.5) * 0.4),
  );
  for (let y = 84; y < 114; y++) {
    for (let x = 28; x < 96; x++) {
      if (!roundArch(x, y, 28, 96, 100)) continue;
      const d = Math.hypot(x - 62, (y - 112) * 1.6) / 34;
      g.set(x, y, d < 0.25 ? G[7]! : d < 0.45 ? G[6]! : d < 0.7 ? G[5]! : ramp('gold', 4.4 - d * 1.6 + (bayer4(x, y) - 0.5)));
      r.em[y * W + x] = 1;
    }
  }
  r.lights.push({ x: 62, y: 104, radius: 230, color: [1.35, 0.78, 0.42], intensity: 1.1, flicker: 0.22, seed: 4, falloff: 1.5 });
  r.glow.push((gg, t) => {
    embers(gg, 62, 90, t, 1, 10, 60);
    drawFlame(gg, 52, 112, 3, t, 2);
    drawFlame(gg, 70, 112, 4, t, 3);
  });
  // the anvil on a stump, a glowing blade on it
  g.fillRect(150, FLOOR - 16, 18, 16, (x, y) => ramp('rust', 2.6 - (x - 150) / 20 + (bayer4(x, y) - 0.5) * 0.5));
  g.fillRect(140, FLOOR - 24, 38, 8, (x, y) => (y === FLOOR - 24 ? ST[6]! : ramp('steel', 3.6 - (x - 140) / 40)));
  g.fillPolygon(
    [
      [178, FLOOR - 24],
      [190, FLOOR - 22],
      [178, FLOOR - 19],
    ],
    () => ST[4]!,
  );
  g.hline(146, 176, FLOOR - 25, G[5]!);
  g.hline(146, 170, FLOOR - 26, G[6]!);
  for (let x = 146; x <= 176; x++) {
    r.em[(FLOOR - 25) * W + x] = 1;
    r.em[(FLOOR - 26) * W + x] = 1;
  }
  // weapons on the wall rack
  g.fillRect(200, 30, 110, 4, R[3]!);
  g.fillRect(200, 80, 110, 4, R[3]!);
  const shapes = ['sword', 'axe', 'sword', 'mace', 'sword', 'saw', 'spear'];
  shapes.forEach((k, i) => {
    const x = 208 + i * 15;
    g.vline(x, 34, 96, k === 'spear' ? R[3]! : ST[5]!);
    g.vline(x + 1, 34, 96, k === 'spear' ? R[2]! : ST[3]!);
    if (k === 'sword') g.hline(x - 3, x + 4, 84, G[3]!);
    if (k === 'axe') g.fillPolygon([[x + 1, 36], [x + 8, 32], [x + 8, 46], [x + 1, 42]], (xx) => (xx < x + 4 ? ST[6]! : ST[4]!));
    if (k === 'mace') g.fillEllipse(x - 3, 32, 8, 8, ST[4]!);
    if (k === 'saw') for (let y = 36; y < 70; y += 3) g.set(x + 2, y, ST[6]!);
    if (k === 'spear') g.fillPolygon([[x - 2, 38], [x + 1, 28], [x + 4, 38]], () => ST[6]!);
  });
  // quench barrel and bellows
  g.fillEllipse(270, FLOOR - 22, 26, 28, (x) => ramp('rust', x < 280 ? 3.4 : 2.2));
  g.fillEllipse(273, FLOOR - 24, 20, 5, T[2]!);
  g.fillPolygon(
    [
      [112, FLOOR - 4],
      [138, FLOOR - 12],
      [138, FLOOR - 2],
    ],
    (x) => ramp('rust', x < 124 ? 2.4 : 1.6),
  );
}

function apothecaryRoom(r: Room): void {
  const g = r.g;
  r.ambient = [0.18, 0.19, 0.22];
  planksWall(r, 2);
  beams(r, 10);
  floor(r, 'boards', 2.2);
  // tall shelves of jars, glowing tinctures
  for (const y of [40, 64, 88, 112]) {
    shelfRow(r, 6, 140, y);
    bottles(r, 10, 136, y, y, true);
    shelfRow(r, 200, 314, y);
    bottles(r, 204, 310, y, y + 7, true);
  }
  // herbs hanging from the beam
  for (let x = 16; x < W; x += 11) {
    g.vline(x, 16, 22 + (x % 3) * 4, R[2]!);
    g.fillEllipse(x - 3, 22 + (x % 3) * 4, 7, 9, (xx) => ramp('sick', xx < x ? 3.4 : 2.2));
  }
  // counter with mortar, an alembic bubbling green, a skull, a candle
  counter(r, 120, 236, 108);
  g.fillEllipse(130, 98, 16, 10, (x) => ramp('stone', x < 136 ? 5.4 : 4));
  g.line(140, 98, 148, 88, R[4]!);
  g.fillEllipse(170, 86, 18, 20, (x, y) => ((x + y) % 5 === 0 ? SK[6]! : SK[5]!));
  for (let y = 87; y < 105; y++) for (let x = 171; x < 187; x++) if (g.get(x, y) === SK[5] || g.get(x, y) === SK[6]) r.em[y * W + x] = 1;
  g.vline(178, 70, 86, T[5]!);
  g.line(178, 70, 200, 76, T[5]!);
  r.lights.push({ x: 178, y: 96, radius: 70, color: LIGHT.blight, intensity: 0.7, flicker: 0.15, seed: 9 });
  r.glow.push((gg, t) => {
    for (let i = 0; i < 5; i++) {
      const k = ((t / 600 + i * 0.2) % 1);
      gg.set(176 + (i % 3) * 3, Math.round(100 - k * 12), SK[7]!);
    }
  });
  g.blit(SKULLS_M[0]!, 206, 97, { map: dimBone(0) });
  candle(r, 226, 108, 7);
  candle(r, 120, 108, 5);
  lamp(r, 160, 22, 8, 110);
}

function scriptoriumRoom(r: Room): void {
  const g = r.g;
  wallBlocks(r, 3.2, 'stone', 16, 8);
  floor(r, 'boards', 2.2);
  // a round window with the moon
  const wx = 160;
  const wy = 42;
  for (let y = wy - 26; y <= wy + 26; y++) {
    for (let x = wx - 26; x <= wx + 26; x++) {
      const d = Math.hypot(x - wx, y - wy);
      if (d > 26) continue;
      const mull = d > 23 || Math.abs(x - wx) < 1 || Math.abs(y - wy) < 1;
      g.set(x, y, mull ? S[5]! : Math.hypot(x - wx - 8, y - wy + 8) < 6 ? BL[6]! : ramp('violet', 2.4 + (bayer4(x, y) - 0.5)));
      if (!mull) r.em[y * W + x] = 1;
    }
  }
  r.lights.push({ x: wx, y: wy, radius: 120, color: LIGHT.moon, intensity: 0.4, squash: 1.4 });
  // tall bookshelves both sides
  for (const [x0, x1] of [
    [4, 104],
    [216, 316],
  ] as const) {
    g.fillRect(x0, 8, x1 - x0, FLOOR - 8, R[0]!);
    for (let y = 30; y < FLOOR; y += 24) {
      shelfRow(r, x0, x1, y);
      const rng = prng(y + x0);
      let x = x0 + 3;
      while (x < x1 - 4) {
        const bw = rng.int(2, 4);
        const bh = rng.int(13, 19);
        const rm = rng.pick(['blood', 'rust', 'teal', 'violet', 'bone'] as const);
        g.fillRect(x, y - bh, bw, bh, (xx) => ramp(rm, xx === x ? 4 : 2.6));
        x += bw + (rng.chance(0.1) ? 3 : 0);
      }
    }
  }
  // the scribe's desk: a great open book, ink, a skull candle, scrolls
  counter(r, 110, 210, 106);
  g.fillPolygon(
    [
      [124, 104],
      [160, 98],
      [196, 104],
      [196, 107],
      [160, 101],
      [124, 107],
    ],
    (x) => (x < 160 ? B[6]! : B[5]!),
  );
  for (let k = 0; k < 4; k++) {
    g.hline(130, 152, 102 + k, k % 2 ? B[3]! : B[4]!);
    g.hline(166, 190, 102 + k, k % 2 ? B[3]! : B[4]!);
  }
  g.fillRect(200, 100, 5, 6, S[1]!);
  g.line(203, 100, 208, 90, B[6]!);
  g.blit(SKULLS[0]!, 112, 99, { map: dimBone(0) });
  candle(r, 115, 99, 6);
  for (let i = 0; i < 4; i++) g.fillRect(212 + i * 6, FLOOR - 4 - (i % 2) * 3, 5, 4, B[4]!);
  candle(r, 108, 30, 6);
  candle(r, 290, 54, 5);
}

function chapelRoom(r: Room): void {
  const g = r.g;
  r.ambient = [0.19, 0.17, 0.25];
  wallBlocks(r, 3.4, 'stone', 18, 9);
  floor(r, 'flags', 2.4);
  // a tall lancet behind the altar, ash-grey glass with a red heart
  const xa = 140;
  const xb = 180;
  for (let y = 10; y < 88; y++) {
    for (let x = xa - 3; x < xb + 3; x++) {
      if (pointedArch(x, y, xa, xb, 40, 0.68)) {
        const c = x === 160 || y % 14 === 0 ? S[1]! : Math.hypot(x - 160, y - 50) < 6 ? BL[6]! : ramp('stone', 6 + (y < 50 ? 1 : 0) + (bayer4(x, y) - 0.5));
        g.set(x, y, c);
        if (c !== S[1]) r.em[y * W + x] = 1;
      } else if (pointedArch(x, y, xa - 3, xb + 3, 40, 0.68)) g.set(x, y, S[6]!);
    }
  }
  r.lights.push({ x: 160, y: 50, radius: 110, color: [0.9, 0.85, 0.95], intensity: 0.45, squash: 1.5 });
  // the altar of ash: urns, a veiled statue, rows of candles
  g.fillRect(110, 92, 100, 32, (x, y) => (y === 92 ? S[7]! : ramp('stone', 4.6 - (x - 110) / 100 + (bayer4(x, y) - 0.5) * 0.5)));
  for (const x of [126, 146, 174, 194]) {
    g.fillEllipse(x - 5, 80, 10, 12, (xx) => ramp('stone', xx < x ? 6 : 4.4));
    g.fillRect(x - 3, 78, 6, 3, S[3]!);
  }
  for (const x of [30, 290]) {
    g.fillEllipse(x - 9, 30, 18, 20, (xx) => ramp('stone', xx < x ? 5.6 : 4));
    g.fillPolygon([[x - 10, 48], [x + 10, 48], [x + 16, FLOOR], [x - 16, FLOOR]], (xx, yy) => ramp('stone', 5 - (xx - x + 16) / 32 * 1.6 + ((xx - x) % 4 === 0 ? -0.7 : 0) + (bayer4(xx, yy) - 0.5) * 0.4));
    g.hline(x - 5, x + 4, 40, S[3]!);
  }
  for (let i = 0; i < 9; i++) candle(r, 114 + i * 11, 92, 4 + (i % 3) * 2);
  // pews in front
  for (const [x0, x1] of [
    [10, 120],
    [200, 310],
  ] as const) {
    g.fillRect(x0, FLOOR + 6, x1 - x0, 6, (x, y) => (y === FLOOR + 6 ? R[4]! : R[2]!));
    g.fillRect(x0, FLOOR + 12, x1 - x0, 10, R[1]!);
  }
  r.glow.push((gg, t) => {
    // incense smoke rising from the urns
    for (const x of [146, 174]) {
      for (let i = 0; i < 16; i++) {
        const sy = 76 - i * 3;
        const sx = x + Math.round(Math.sin(i * 0.6 + t / 500) * (i * 0.3));
        if (bayer4(sx, sy) < 0.6 - i / 30) gg.set(sx, sy, S[7]!);
      }
    }
  });
}

function surgeonRoom(r: Room): void {
  const g = r.g;
  r.ambient = [0.19, 0.19, 0.24];
  // white tiles gone grey, grime, blood
  g.fillRect(0, 0, W, FLOOR, (x, y) => (x % 10 === 0 || y % 10 === 0 ? S[4]! : ramp('stone', 6.2 - (y < 30 ? (30 - y) / 15 : 0) + (valueNoise2(x / 6, y / 6, 5) - 0.5) * 0.8 + (bayer4(x, y) - 0.5) * 0.4)));
  for (let i = 0; i < 6; i++) {
    const x = 20 + i * 52;
    for (let y = 60; y < 60 + 10 + (i * 7) % 30; y++) g.set(x + (y % 3 === 0 ? 1 : 0), y, BL[3]!);
  }
  floor(r, 'flags', 2.6);
  // the operating table with straps, a sheet-covered patient, blood dripping into a bucket
  g.fillRect(100, 98, 130, 8, (x, y) => (y === 98 ? ST[6]! : ramp('steel', 3.6 - (x - 100) / 130)));
  for (const x of [108, 220]) g.fillRect(x, 106, 4, FLOOR - 106, ST[3]!);
  g.fillEllipse(112, 84, 100, 18, (x, y) => ramp('bone', 4.6 - (y - 84) / 12 + (bayer4(x, y) - 0.5) * 0.5));
  g.fillEllipse(196, 82, 18, 16, (x) => ramp('flesh', x < 204 ? 3.4 : 2.4));
  for (const x of [130, 160, 186]) g.fillRect(x, 86, 3, 14, R[2]!);
  g.fillEllipse(140, 90, 26, 8, BL[4]!);
  for (let y = 106; y < 124; y += 2) g.set(150, y, BL[5]!);
  g.fillRect(142, 124, 16, 10, (x) => ramp('steel', x < 148 ? 4 : 2.6));
  g.hline(143, 156, 124, BL[4]!);
  // instrument tray, bone saws on the wall, jars with eyes
  g.fillRect(244, 92, 44, 4, ST[5]!);
  for (let i = 0; i < 6; i++) g.line(248 + i * 6, 91, 250 + i * 6, 86, i % 2 ? ST[7]! : ST[5]!);
  g.vline(266, 96, FLOOR, ST[3]!);
  for (let i = 0; i < 4; i++) {
    const x = 20 + i * 18;
    g.hline(x, x + 12, 40, ST[6]!);
    for (let k = 0; k < 12; k += 2) g.set(x + k, 41, ST[4]!);
    g.fillRect(x + 12, 37, 4, 7, R[4]!);
  }
  shelfRow(r, 10, 90, 74);
  for (let i = 0; i < 4; i++) {
    const x = 14 + i * 19;
    g.fillRect(x, 58, 14, 16, (xx) => ramp('teal', xx < x + 4 ? 4 : 2.6));
    g.fillEllipse(x + 4, 63, 6, 6, B[6]!);
    g.set(x + 6, 65, i % 2 ? BL[5]! : T[6]!);
  }
  // a prosthetic arm and leg hanging on hooks
  g.line(280, 20, 286, 60, R[4]!);
  g.fillRect(283, 58, 6, 6, ST[4]!);
  g.line(300, 22, 302, 74, ST[5]!);
  g.fillRect(298, 72, 8, 4, ST[3]!);
  // the surgeon's lamp overhead, pale
  lamp(r, 164, 40, 30, 150, [1.0, 1.0, 0.95]);
}

function gateRoom(r: Room): void {
  const g = r.g;
  planksWall(r, 1.8);
  beams(r, 6);
  floor(r, 'boards', 2);
  // the map of the depths pinned on the wall, red string between the two dungeons
  g.fillRect(110, 26, 110, 64, (x, y) => (x === 110 || y === 26 || x === 219 || y === 89 ? R[2]! : ramp('bone', 4.6 + (valueNoise2(x / 8, y / 8, 4) - 0.5) + (bayer4(x, y) - 0.5) * 0.5)));
  g.blit(SKULLS[0]!, 126, 44, { map: dimBone(1) });
  for (let k = 0; k < 4; k++) g.vline(186 + k * 4, 44 - k * 3, 58, BL[3]!);
  g.fillPolygon([[182, 44], [191, 30], [200, 44]], () => BL[3]!);
  g.line(132, 52, 160, 68, BL[5]!);
  g.line(160, 68, 192, 52, BL[5]!);
  for (const [x, y] of [
    [132, 52],
    [192, 52],
    [160, 68],
  ] as const) g.fillRect(x - 1, y - 1, 3, 3, ST[6]!);
  // shovels and picks, a lantern rack
  for (let i = 0; i < 4; i++) {
    const x = 18 + i * 16;
    g.line(x, 30, x + 4, 118, R[4]!);
    if (i % 2 === 0) g.fillPolygon([[x + 1, 112], [x + 9, 112], [x + 7, 128], [x + 3, 128]], (xx) => (xx < x + 5 ? ST[5]! : ST[3]!));
    else g.line(x - 6, 30, x + 10, 34, ST[5]!);
  }
  // a coffin on trestles, a stove with fire, a coat on a peg
  g.fillPolygon(
    [
      [232, 96],
      [312, 94],
      [312, 112],
      [232, 114],
    ],
    (x, y) => ramp('rust', 2.8 + (y < 100 ? 1 : 0) + (valueNoise2(x / 7, y / 1.5, 3) - 0.5) * 0.7),
  );
  for (const x of [240, 302]) g.line(x, 114, x - 6, FLOOR + 4, R[3]!);
  g.fillRect(40, 92, 30, 40, (x, y) => ramp('steel', 2.6 - (x - 40) / 40 + (bayer4(x, y) - 0.5) * 0.4));
  g.fillRect(46, 104, 18, 12, G[5]!);
  for (let y = 104; y < 116; y++) for (let x = 46; x < 64; x++) r.em[y * W + x] = 1;
  g.vline(54, 0, 92, ST[2]!);
  r.lights.push({ x: 55, y: 110, radius: 150, color: LIGHT.torch, intensity: 0.9, flicker: 0.2, seed: 2 });
  r.glow.push((gg, t) => drawFlame(gg, 55, 114, 3, t, 4));
  g.fillPolygon([[90, 40], [100, 40], [106, 96], [84, 96]], (x) => ramp('stone', x < 95 ? 3.4 : 2.4));
  lamp(r, 236, 30, 10, 110);
}

const BUILDERS: Record<BuildingId, (r: Room) => void> = {
  vault: vaultRoom,
  market: marketRoom,
  smithy: smithyRoom,
  apothecary: apothecaryRoom,
  scriptorium: scriptoriumRoom,
  chapel: chapelRoom,
  surgeon: surgeonRoom,
  gate: gateRoom,
};

const built = new Map<BuildingId, Room>();
const lms = new Map<BuildingId, LightMap>();

/**
 * A shop's interior vignette (320×180, on the palette): the painted room of the v2 pack with its keeper when the
 * player's art set is v2 and it is decoded (ADR 0036, v2/scenes.ts), else the procedural one.
 */
export function renderInterior(id: BuildingId, t = 0): PixelBuffer {
  return interiorV2(id, t, W, H)?.clone() ?? renderInteriorLegacy(id, t);
}

/** The procedural interior vignette (320×180), lit and palette-clamped. */
export function renderInteriorLegacy(id: BuildingId, t = 0): PixelBuffer {
  let r = built.get(id);
  if (!r) {
    r = room();
    BUILDERS[id](r);
    built.set(id, r);
  }
  let lm = lms.get(id);
  if (!lm) {
    lm = new LightMap(W, H, { ambient: r.ambient, steps: 6, edge: 0.35, vignette: 0.35 });
    // a broad warm fill over the room so the shop always reads (the shop screen sits on top of it)
    lm.setStatic([...r.lights.filter((l) => !l.flicker), { x: W / 2, y: FLOOR - 30, radius: 230, color: [0.72, 0.62, 0.55], intensity: 0.55, squash: 0.6, falloff: 1.1 }]);
    lms.set(id, lm);
  }
  const g = r.g.clone();
  lm.render(r.lights.filter((l) => !!l.flicker), t);
  lm.apply(g, r.em);
  for (const [i, f] of r.flames.entries()) drawFlame(g, f.x, f.y, f.size, t, i, f.palette);
  for (const gl of r.glow) gl(g, t);
  // a little dust in the light
  const rng = prng(id.length);
  for (let i = 0; i < 24; i++) {
    const x = Math.round((rng.range(0, W) + t * 0.004) % W);
    const y = Math.round(rng.range(20, FLOOR) - ((t * 0.003 + i * 7) % 20));
    const [lr, lg, lb] = lm.at(x, y);
    if ((lr + lg + lb) / 3 > 0.55) g.set(x, y, B[6]!);
  }
  void osc;
  void stepTime;
  void bayer8;
  void FL;
  void V;
  return quantize(g);
}

export function drawInterior(ctx: AnyCtx, id: BuildingId, t = 0): void {
  putBuffer(ctx, renderInterior(id, t));
}
