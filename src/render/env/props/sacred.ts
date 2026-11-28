// Sacred props: shrines (bone saint / red font / hooded idol × idle, pray, blood, desecrated), the bone altar curio,
// and the event illustration pieces carved in stone, wood and glass: statue, altar, font, lectern, organ, window,
// mirror, pillar.

import { bayer4 } from '../../pixel/dither';
import { LIGHT } from '../../pixel/light';
import { ramp } from '../../pixel/palette';
import { noise3, prng } from '../../pixel/prng';
import { drawFlame, SKULLS, SKULLS_M, SKULL_BIG, dimBone, pointedArch } from '../draw';
import { B, BL, FLAME_EMISSIVE, FL, G, PropCanvas, R, S, ST, T, V, face, stone, wood, type PropSprite } from './kit';

export type ShrineKind = 'bone' | 'blood' | 'idol';
export type ShrineState = 'idle' | 'pray' | 'blood' | 'desecrated';

/** Candles (lit or toppled) with their flames and lights, base at (x, y) in buffer coords. */
function candles(p: PropCanvas, x: number, y: number, n: number, t: number, lit: boolean, seed: number, wax: 'bone' | 'blood' = 'bone', light = 0.5): void {
  const g = p.g;
  const rng = prng(seed);
  const W = wax === 'blood' ? BL : B;
  const hi = wax === 'blood' ? 5 : 6;
  g.fillEllipse(x - n * 3 - 2, y - 2, n * 6 + 5, 4, W[hi - 3]!);
  for (let i = 0; i < n; i++) {
    const cx = x - n * 3 + i * 6 + rng.int(0, 1);
    const h = rng.int(5, 13);
    if (!lit && rng.chance(0.6)) {
      // knocked over
      g.fillRect(cx - 2, y - 3, h, 3, (px) => (px === cx - 2 ? W[hi]! : W[hi - 2]!));
      continue;
    }
    g.fillRect(cx, y - h, 3, h, (px, py) => (px === cx ? W[hi]! : px === cx + 2 ? W[hi - 3]! : py > y - 3 ? W[hi - 3]! : W[hi - 2]!));
    if (rng.chance(0.6)) g.vline(cx - 1, y - h + 2, y - h + 3 + rng.int(1, 3), W[hi - 1]!);
    g.set(cx + 1, y - h - 1, S[1]!);
    if (lit) {
      drawFlame(g, cx + 1, y - h - 2, 1, t, seed + i);
      p.light(cx + 1 - p.ox, y - h - 3 - p.oy, { radius: 40, color: LIGHT.candle, intensity: light, flicker: 0.25, seed: seed + i });
    }
  }
  if (lit) p.emissive.push(...FLAME_EMISSIVE);
}

/** A shrine at the prop anchor (~60×110). */
export function shrine(kind: ShrineKind, state: ShrineState, t = 0): PropSprite {
  const p = new PropCanvas(110, 130, 55, 126);
  const g = p.g;
  const cx = p.X(0);
  const yB = p.Y(-1);
  const lit = state !== 'desecrated';
  const rng = prng(kind.length * 31 + state.length);
  // plinth (all kinds): two stepped blocks
  g.fillRect(cx - 24, yB - 8, 48, 8, (x, y) => (y === yB - 8 ? S[7]! : stone(x, y, face(4.4, (x - cx + 24) / 48, 1.8))));
  g.fillRect(cx - 17, yB - 22, 34, 14, (x, y) => (y === yB - 22 ? S[7]! : stone(x, y, face(4.8, (x - cx + 17) / 34, 1.8))));
  // carved sigil on the plinth
  g.strokeEllipse(cx - 5, yB - 19, 10, 9, S[3]!);
  g.set(cx, yB - 15, S[2]!);
  const top = yB - 22;
  if (kind === 'bone') {
    // a robed skeleton saint, holding a skull to its breast, a halo of finger bones
    const headY = top - 66;
    const halo = (r: number) => {
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2;
        g.line(Math.round(cx + Math.cos(a) * (r - 5)), Math.round(headY + 5 + Math.sin(a) * (r - 5)), Math.round(cx + Math.cos(a) * r), Math.round(headY + 5 + Math.sin(a) * r), i % 2 ? B[4]! : B[3]!);
      }
    };
    if (state !== 'desecrated') halo(15);
    // robe
    g.fillPolygon(
      [
        [cx - 8, top - 52],
        [cx + 8, top - 52],
        [cx + 15, top],
        [cx - 15, top],
      ],
      (x, y) => ramp('stone', face(3.6, (x - cx + 15) / 30, 2) + ((x - cx) % 5 === 0 ? -0.8 : 0) + (bayer4(x, y) - 0.5) * 0.4),
    );
    // hood
    g.fillEllipse(cx - 10, headY - 3, 21, 22, (x) => ramp('stone', x < cx ? 4.2 : 3));
    if (state === 'desecrated') {
      // the skull struck off, lying at the foot; a jagged neck stump
      g.fillEllipse(cx - 6, headY + 3, 13, 10, S[0]!);
      g.hline(cx - 3, cx + 3, top - 53, B[3]!);
      g.blit(SKULLS_M[0]!, cx + 18, yB - 10, { map: dimBone(0) });
      for (let k = 0; k < 3; k++) g.line(cx - 8 + k * 5, top - 40 + k * 9, cx - 2 + k * 5, top - 30 + k * 9, S[1]!);
    } else {
      g.blit(SKULLS_M[0]!, cx - 5, headY + 2, { map: dimBone(0) });
    }
    // hands holding a skull
    g.blit(SKULLS[0]!, cx - 3, top - 38, { map: dimBone(-1) });
    g.line(cx - 9, top - 44, cx - 4, top - 34, B[4]!);
    g.line(cx + 9, top - 44, cx + 4, top - 34, B[3]!);
    candles(p, cx - 30, yB, 3, t, lit, 11);
    candles(p, cx + 30, yB, 4, t, lit, 12);
  } else if (kind === 'blood') {
    // a stele with a carved weeping mask spouting blood into a basin
    g.fillRect(cx - 12, top - 74, 24, 44, (x, y) => stone(x, y, face(4.6, (x - cx + 12) / 24, 1.8)));
    g.fillPolygon(
      [
        [cx - 14, top - 74],
        [cx, top - 86],
        [cx + 14, top - 74],
      ],
      (x) => stone(x, top - 80, x < cx ? 5.6 : 3.8),
    );
    // mask
    g.fillEllipse(cx - 8, top - 70, 17, 22, (x, y) => stone(x, y, x < cx ? 6 : 4.6));
    g.hline(cx - 5, cx - 2, top - 62, S[1]!);
    g.hline(cx + 2, cx + 5, top - 62, S[1]!);
    g.fillEllipse(cx - 3, top - 56, 7, 5, S[0]!);
    if (state !== 'desecrated') {
      // blood pouring from the mouth
      for (let y = top - 53; y < top - 24; y++) g.set(cx + Math.round(Math.sin(y / 3 + t / 120) * 0.6), y, y % 4 ? BL[5]! : BL[6]!);
      p.emit('drip', 0, top - 53 - p.oy);
    } else {
      g.line(cx - 6, top - 74, cx + 4, top - 46, S[1]!);
      g.line(cx + 4, top - 46, cx + 1, top - 34, S[1]!);
    }
    // basin
    for (let j = 0; j < 10; j++) {
      const hw = 22 - j;
      g.hline(cx - hw, cx + hw, top - 24 + j, ramp('stone', 5.4 - j * 0.15));
      g.set(cx - hw, top - 24 + j, S[7]!);
      g.set(cx + hw, top - 24 + j, S[3]!);
    }
    g.fillRect(cx - 4, top - 14, 8, 14, (x, y) => stone(x, y, x < cx ? 5 : 3.6));
    const full = state === 'blood' || state === 'pray';
    g.fillEllipse(cx - 19, top - 27, 38, 5, full ? BL[5]! : BL[2]!);
    if (full) g.hline(cx - 10, cx - 5, top - 26, BL[7]!);
    candles(p, cx - 32, yB, 3, t, lit, 21, 'blood');
    candles(p, cx + 32, yB, 2, t, lit, 22, 'blood');
  } else {
    // the hooded idol: squat, faceless, black stone, a ring of tiny candles
    const iy = top;
    g.fillPolygon(
      [
        [cx - 10, iy - 70],
        [cx + 10, iy - 70],
        [cx + 20, iy - 48],
        [cx + 22, iy],
        [cx - 22, iy],
        [cx - 20, iy - 48],
      ],
      (x, y) => ramp('stone', face(2.6, (x - cx + 22) / 44, 1.8) + ((x - cx) % 6 === 0 && y > iy - 46 ? -0.7 : 0) + (bayer4(x, y) - 0.5) * 0.4),
    );
    g.fillEllipse(cx - 13, iy - 84, 27, 30, (x) => ramp('stone', x < cx - 2 ? 3.2 : 2));
    // the face: a void with two pin-points of light
    g.fillEllipse(cx - 7, iy - 76, 14, 16, S[0]!);
    if (state !== 'desecrated') {
      g.set(cx - 3, iy - 70, state === 'pray' ? T[7]! : V[5]!);
      g.set(cx + 2, iy - 70, state === 'pray' ? T[7]! : V[5]!);
      p.emissive.push(T[7]!, V[5]!);
    } else {
      g.line(cx - 12, iy - 80, cx + 6, iy - 40, S[4]!);
      g.fillPolygon(
        [
          [cx - 12, iy - 90],
          [cx + 6, iy - 84],
          [cx, iy - 72],
        ],
        () => 0,
      );
    }
    // arms folded
    g.line(cx - 16, iy - 44, cx + 10, iy - 38, S[1]!);
    g.line(cx + 16, iy - 44, cx - 10, iy - 38, S[1]!);
    candles(p, cx - 26, yB, 2, t, lit, 31);
    candles(p, cx + 26, yB, 2, t, lit, 32);
    candles(p, cx, yB + 0, 1, t, lit, 33);
  }
  if (state === 'pray') {
    // a nimbus of light around the statue (emissive gold dots) and more light
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2;
      const r = 26 + (i % 3) * 3;
      const x = Math.round(cx + Math.cos(a) * r * 0.8);
      const y = Math.round(top - 60 + Math.sin(a) * r);
      if (g.get(x, y) >>> 24 === 0 && (i + Math.floor(t / 120)) % 3 !== 0) g.set(x, y, i % 2 ? G[5]! : G[6]!);
    }
    p.emissive.push(G[5]!, G[6]!);
    p.light(0, -80, { radius: 90, color: [1.1, 0.95, 0.7], intensity: 0.55, flicker: 0.1, seed: 3 });
    p.emit('sparkle', 0, -70);
  }
  if (state === 'blood') {
    // blood poured over the statue and plinth, a pool at the foot
    for (const dx of [-8, -2, 5, 11]) {
      let x = cx + dx;
      for (let y = top - 60 + rng.int(0, 20); y < yB; y++) {
        if (g.get(Math.round(x), y) >>> 24 === 0) continue;
        g.set(Math.round(x), y, y % 5 ? BL[4]! : BL[5]!);
        x += (noise3(dx, y, 3) - 0.5) * 0.5;
      }
    }
    g.fillEllipse(cx - 26, yB - 2, 52, 5, BL[3]!);
    g.hline(cx - 14, cx - 6, yB - 1, BL[6]!);
  }
  if (state === 'desecrated') {
    // ash smeared, a crack through the plinth
    g.line(cx + 6, yB - 22, cx + 2, yB - 9, S[1]!);
    g.line(cx + 2, yB - 9, cx + 7, yB - 1, S[1]!);
    for (let i = 0; i < 20; i++) g.set(cx - 20 + rng.int(0, 40), yB - rng.int(1, 20), S[3]!);
  }
  return p.done();
}

/** The bone altar curio: an altar of stacked skulls under a slab, offerings and candles. */
export function boneAltar(state: 'untouched' | 'searched', t = 0): PropSprite {
  const p = new PropCanvas(96, 70, 48, 66);
  const g = p.g;
  const cx = p.X(0);
  const yB = p.Y(-1);
  // base: courses of skulls
  g.fillRect(cx - 30, yB - 28, 60, 28, S[1]!);
  for (let r = 0; r < 3; r++) {
    for (let x = cx - 30 + (r % 2) * 5; x < cx + 22; x += 10) g.blit(SKULLS_M[(x + r) % 3]!, x, yB - 10 - r * 9, { map: dimBone(1 + (r === 2 ? 1 : 0)) });
  }
  // slab
  g.fillRect(cx - 36, yB - 34, 72, 7, (x, y) => (y === yB - 34 ? S[8]! : stone(x, y, face(5.4, (x - cx + 36) / 72, 1.6))));
  g.hline(cx - 36, cx + 35, yB - 28, S[3]!);
  if (state === 'untouched') {
    // a big skull centrepiece, an offering bowl with coins, candles
    g.blit(SKULL_BIG, cx - 6, yB - 45, { map: dimBone(0) });
    g.fillEllipse(cx + 12, yB - 39, 14, 6, ST[3]!);
    for (let i = 0; i < 5; i++) g.set(cx + 14 + i * 2, yB - 39, G[4]!);
    candles(p, cx - 24, yB - 34, 3, t, true, 41);
    candles(p, cx + 30, yB - 34, 1, t, true, 42);
  } else {
    // ransacked: the skull rolled to the floor, bowl overturned, coins scattered, candles knocked over
    g.blit(SKULL_BIG, cx + 32, yB - 10, { map: dimBone(0) });
    g.fillEllipse(cx + 10, yB - 37, 12, 4, ST[2]!);
    for (let i = 0; i < 8; i++) g.set(cx - 30 + i * 9, yB - (i % 2), G[4]!);
    candles(p, cx - 24, yB - 34, 3, t, false, 43);
    g.fillRect(cx - 34, yB - 34, 18, 2, B[4]!);
  }
  return p.done();
}

/** Weeping statue (event): a mourning angel on a plinth, wings folded, face buried in its hands, weeping blood. */
export function statue(t = 0): PropSprite {
  const p = new PropCanvas(80, 126, 40, 122);
  const g = p.g;
  const cx = p.X(0);
  const yB = p.Y(-1);
  g.fillRect(cx - 20, yB - 16, 40, 16, (x, y) => (y === yB - 16 ? S[7]! : stone(x, y, face(4.6, (x - cx + 20) / 40, 1.8))));
  g.hline(cx - 20, cx + 19, yB - 11, S[3]!);
  const top = yB - 16;
  // folded wings behind: tall, feathered, the far one darker
  for (const [side, base] of [
    [1, 3.4],
    [-1, 4.6],
  ] as const) {
    g.fillPolygon(
      [
        [cx + side * 4, top - 86],
        [cx + side * 22, top - 98],
        [cx + side * 26, top - 60],
        [cx + side * 18, top - 14],
        [cx + side * 6, top - 30],
      ],
      (x, y) => stone(x, y, base + (((y - top) >> 2) % 3 === 0 ? -0.8 : 0) - (side > 0 ? (x - cx) / 40 : 0)),
    );
  }
  // gown, flaring to the plinth
  g.fillPolygon(
    [
      [cx - 9, top - 70],
      [cx + 9, top - 70],
      [cx + 17, top],
      [cx - 17, top],
    ],
    (x, y) => stone(x, y, face(5, (x - cx + 17) / 34, 2.2) + (Math.abs((x - cx) % 6) === 0 ? -0.9 : 0)),
  );
  // bowed head, arms raised, hands covering the face
  g.fillEllipse(cx - 8, top - 86, 15, 16, (x, y) => stone(x, y, x < cx - 1 ? 6 : 4.6));
  g.line(cx - 9, top - 66, cx - 6, top - 78, S[6]!);
  g.line(cx - 10, top - 66, cx - 7, top - 78, S[5]!);
  g.line(cx + 9, top - 66, cx + 5, top - 78, S[4]!);
  g.line(cx + 10, top - 66, cx + 6, top - 78, S[3]!);
  g.fillRect(cx - 7, top - 80, 13, 6, (x, y) => stone(x, y, x < cx ? 6.6 : 5.2));
  g.hline(cx - 6, cx + 5, top - 77, S[4]!);
  // tears of blood running from under the hands, down the gown
  for (const dx of [-4, 3]) for (let y = top - 74; y < top - 10 + dx * 2; y++) g.set(cx + dx + Math.round(Math.sin(y / 9) * 0.6), y, y % 6 ? BL[4]! : BL[5]!);
  g.fillEllipse(cx - 14, yB - 17, 28, 3, BL[3]!);
  p.emit('drip', 0, top - 74 - p.oy);
  void t;
  return p.done();
}

/** Altar (event): a draped stone altar bearing tithe-scales and a chalice, ash smears, offerings. */
export function eventAltar(t = 0): PropSprite {
  const p = new PropCanvas(100, 84, 50, 80);
  const g = p.g;
  const cx = p.X(0);
  const yB = p.Y(-1);
  g.fillRect(cx - 32, yB - 34, 64, 34, (x, y) => stone(x, y, face(4.8, (x - cx + 32) / 64, 1.8)));
  g.hline(cx - 34, cx + 33, yB - 35, S[7]!);
  // runner cloth
  g.fillRect(cx - 14, yB - 35, 28, 30, (x, y) => ramp('blood', 2.4 + Math.sin((x - cx) / 3) * 0.5 + (bayer4(x, y) - 0.5) * 0.5 - (y > yB - 8 ? 0.6 : 0)));
  g.hline(cx - 14, cx + 13, yB - 7, G[3]!);
  // ash handprints
  for (const [hx, hy] of [
    [cx - 26, yB - 26],
    [cx + 20, yB - 20],
  ] as const) {
    g.fillRect(hx, hy, 4, 4, S[2]!);
    for (let k = 0; k < 4; k++) g.vline(hx + k, hy - 3, hy - 1, S[2]!);
  }
  // scales: a beam on a post, two pans, one weighed down with a heart
  const sy = yB - 70;
  g.vline(cx, sy, yB - 36, G[3]!);
  g.vline(cx + 1, sy + 2, yB - 36, G[1]!);
  g.line(cx - 22, sy + 5, cx + 22, sy - 1, G[4]!);
  g.fillRect(cx - 2, sy - 2, 5, 3, G[5]!);
  for (const [px, py] of [
    [cx - 22, sy + 5],
    [cx + 22, sy - 1],
  ] as const) {
    g.line(px, py, px - 6, py + 14, G[2]!);
    g.line(px, py, px + 6, py + 14, G[2]!);
    g.hline(px - 7, px + 7, py + 15, G[4]!);
    g.hline(px - 5, px + 5, py + 16, G[2]!);
  }
  g.fillEllipse(cx - 27, sy + 15, 10, 6, BL[4]!);
  g.set(cx - 25, sy + 16, BL[6]!);
  for (let i = 0; i < 4; i++) g.set(cx + 18 + i * 2, sy + 13, G[5]!);
  candles(p, cx - 24, yB - 35, 1, t, true, 51);
  candles(p, cx + 26, yB - 35, 2, t, true, 52);
  return p.done();
}

/** Blood font (event / room): a stone basin on a carved pedestal, brimming. */
export function font(t = 0): PropSprite {
  const p = new PropCanvas(80, 70, 40, 66);
  const g = p.g;
  const cx = p.X(0);
  const yB = p.Y(-1);
  const top = yB - 44;
  g.fillRect(cx - 7, top + 12, 14, yB - top - 16, (x, y) => stone(x, y, face(4.6, (x - cx + 7) / 14, 2.2) - ((y - top) % 9 === 0 ? 1 : 0)));
  g.fillRect(cx - 14, yB - 6, 28, 6, (x, y) => (y === yB - 6 ? S[7]! : stone(x, y, face(4, (x - cx + 14) / 28, 1.6))));
  for (let j = 0; j < 14; j++) {
    const hw = Math.round(26 - j * 0.9);
    for (let i = -hw; i <= hw; i++) g.set(cx + i, top + j, ramp('stone', (i < -hw + 4 ? 6.4 : i > hw - 5 ? 3.4 : 5) - j * 0.08 + (bayer4(cx + i, top + j) - 0.5) * 0.5));
  }
  g.hline(cx - 26, cx + 26, top, S[7]!);
  g.fillEllipse(cx - 22, top - 2, 44, 5, (x) => (x < cx - 8 ? BL[5]! : BL[4]!));
  g.hline(cx - 8, cx - 3, top - 1, BL[7]!);
  for (const dx of [-24, 20]) for (let y = top + 1; y < top + 18; y++) g.set(cx + dx, y, y > top + 14 ? BL[3]! : BL[4]!);
  g.fillEllipse(cx - 30, yB - 3, 60, 5, BL[3]!);
  // a ladle hanging on the rim
  g.line(cx + 16, top - 6, cx + 22, top + 6, ST[4]!);
  g.fillEllipse(cx + 20, top + 5, 6, 5, ST[3]!);
  p.emit('drip', -24, top + 18 - p.oy);
  void t;
  return p.done();
}

/** Lectern (event): a carved stand, a chained book bleeding from its pages, a candle and a skull. */
export function lecternProp(t = 0): PropSprite {
  const p = new PropCanvas(64, 84, 30, 80);
  const g = p.g;
  const cx = p.X(0);
  const yB = p.Y(-1);
  g.fillRect(cx - 10, yB - 4, 21, 4, (x, y) => wood(x, y, y === yB - 4 ? 4 : 2.4, false));
  g.fillRect(cx - 2, yB - 48, 5, 44, (x, y) => wood(x, y, x === cx - 2 ? 3.6 : 2.2, true));
  g.fillRect(cx - 4, yB - 30, 9, 4, (x, y) => wood(x, y, 3, false));
  g.fillPolygon(
    [
      [cx - 16, yB - 52],
      [cx + 16, yB - 60],
      [cx + 17, yB - 54],
      [cx - 15, yB - 46],
    ],
    (x, y) => wood(x, y, x < cx ? 3.8 : 2.8, false),
  );
  // the book
  g.fillPolygon(
    [
      [cx - 14, yB - 55],
      [cx, yB - 60],
      [cx + 15, yB - 62],
      [cx + 15, yB - 59],
      [cx, yB - 57],
      [cx - 14, yB - 52],
    ],
    (x) => (x < cx ? B[6]! : B[5]!),
  );
  for (let k = 0; k < 4; k++) g.line(cx - 12 + k, yB - 55 + k * 0, cx - 3, yB - 58 + k, B[3]!);
  g.vline(cx + 5, yB - 59, yB - 40, BL[4]!);
  g.vline(cx + 6, yB - 58, yB - 44, BL[3]!);
  // chain to the stand
  for (let y = yB - 50; y < yB - 30; y += 2) g.set(cx - 13 + ((y >> 1) % 2), y, ST[4]!);
  g.blit(SKULLS[0]!, cx + 6, yB - 11, { map: dimBone(0) });
  candles(p, cx - 18, yB, 1, t, true, 61);
  return p.done();
}

/** Organ (event): a chamber organ of wood and tarnished pipes, bone keys, a stool. */
export function organ(t = 0): PropSprite {
  const p = new PropCanvas(96, 110, 48, 106);
  const g = p.g;
  const cx = p.X(0);
  const yB = p.Y(-1);
  // case
  g.fillRect(cx - 30, yB - 46, 60, 46, (x, y) => wood(x, y, face(2.6, (x - cx + 30) / 60, 1.4), true));
  g.hline(cx - 32, cx + 31, yB - 47, R[5]!);
  // pipes rising behind
  for (let i = 0; i < 11; i++) {
    const x = cx - 26 + i * 5;
    const h = 30 + Math.round(Math.cos(((i - 5) / 5) * 1.2) * 26);
    for (let y = yB - 47 - h; y < yB - 47; y++) {
      g.set(x, y, ST[2]!);
      g.set(x + 1, y, ST[5]!);
      g.set(x + 2, y, ST[4]!);
      g.set(x + 3, y, ST[2]!);
    }
    g.fillRect(x + 1, yB - 47 - Math.round(h * 0.25), 2, 2, S[0]!);
  }
  // keyboard of bone keys
  g.fillRect(cx - 26, yB - 30, 52, 5, (x, y) => (y === yB - 30 ? B[6]! : (x - cx) % 3 === 0 ? B[2]! : B[5]!));
  for (let x = cx - 25; x < cx + 25; x += 6) g.fillRect(x, yB - 30, 2, 3, S[0]!);
  g.fillRect(cx - 28, yB - 25, 56, 3, R[1]!);
  // carved panel, a skull boss
  g.blit(SKULLS_M[2]!, cx - 5, yB - 20, { map: dimBone(1) });
  // a sheet of music, blotted
  g.fillRect(cx - 8, yB - 42, 14, 10, B[5]!);
  for (let k = 0; k < 4; k++) g.hline(cx - 7, cx + 5, yB - 40 + k * 2, B[3]!);
  g.fillRect(cx + 1, yB - 38, 3, 3, BL[3]!);
  candles(p, cx + 26, yB - 47, 1, t, true, 71);
  return p.done();
}

/** Window (event): a fragment of wall still holding a stained-glass lancet of the Bleeding Saint. Emissive glass. */
export function windowProp(t = 0): PropSprite {
  const p = new PropCanvas(84, 132, 40, 128);
  const g = p.g;
  const cx = p.X(0);
  const yB = p.Y(-1);
  // ragged wall chunk
  for (let y = yB - 118; y <= yB; y++) {
    for (let x = cx - 34; x <= cx + 34; x++) {
      const edge = 30 + Math.round(noise3(x >> 2, y >> 3, 3) * 6) - (y < yB - 100 ? (yB - 100 - y) * 0.8 : 0);
      if (Math.abs(x - cx) > edge) continue;
      g.set(x, y, stone(x, y, face(4.2, (x - cx + 34) / 68, 1.4) - (((y - yB) % 12 === 0) || ((x + (Math.floor((y - yB) / 12) % 2) * 9) % 18 === 0) ? 1.6 : 0)));
    }
  }
  // the lancet
  const xa = cx - 13;
  const xb = cx + 13;
  const spring = yB - 82;
  for (let y = yB - 112; y < yB - 18; y++) {
    for (let x = xa - 3; x < xb + 3; x++) {
      const inside = pointedArch(x, y, xa, xb, spring, 0.7);
      const frame = pointedArch(x, y, xa - 3, xb + 3, spring, 0.7);
      if (inside) {
        const u = (x - cx) / 13;
        const v = (y - (yB - 112)) / 94;
        let c: number;
        if (x === cx || (y - yB) % 15 === 0) c = S[1]!;
        else if (Math.hypot(u * 13, (v - 0.2) * 94) < 5) c = FL[4]!;
        else if (Math.abs(Math.hypot(u * 13, (v - 0.2) * 94) - 8) < 1.3) c = G[6]!;
        else if (v > 0.3 && Math.abs(u) < 0.2 + (v - 0.3) * 0.8) c = v > 0.42 && v < 0.5 && Math.abs(u) < 0.3 ? BL[7]! : u < 0 ? BL[5]! : BL[4]!;
        else c = (Math.floor((x + 20) / 4) + Math.floor(y / 5)) % 2 ? ramp('violet', 3 + (1 - v)) : ramp('blood', 2.6 + (1 - v));
        g.set(x, y, c);
      } else if (frame) g.set(x, y, x < cx ? S[6]! : S[4]!);
    }
  }
  p.emissive.push(FL[4]!, G[6]!, BL[7]!, BL[5]!, BL[4]!, V[3]!, V[4]!, ramp('blood', 3), ramp('blood', 2), ramp('violet', 3));
  p.light(0, -60, { radius: 110, color: [1.0, 0.42, 0.4], intensity: 0.45, squash: 1.2 });
  // rubble at its foot
  for (let i = 0; i < 8; i++) g.fillRect(cx - 34 + i * 9, yB - 3 - (i % 3), 6, 4, (x, y) => stone(x, y, 4.4 + (i % 2)));
  void t;
  return p.done();
}

/** Mirror (event): a tall quicksilver glass in a tarnished gilt frame on clawed feet, cracked, something in it. */
export function mirror(t = 0): PropSprite {
  const p = new PropCanvas(64, 120, 32, 116);
  const g = p.g;
  const cx = p.X(0);
  const yB = p.Y(-1);
  const ty = yB - 104;
  const h = 92;
  // frame
  g.fillEllipse(cx - 22, ty, 45, h, (x, y) => ramp('gold', face(3, (x - cx + 22) / 45, 2) + (noise3(x >> 1, y >> 1, 5) < 0.2 ? -1 : 0)));
  // quicksilver
  g.fillEllipse(cx - 17, ty + 5, 35, h - 10, (x, y) => {
    const v = (y - ty) / h;
    const sheen = Math.abs(x - cx + 10 - v * 14) < 2;
    return sheen ? ST[8]! : ramp('steel', 4.6 + (1 - v) * 1.6 - (x - cx) / 30 + (bayer4(x, y) - 0.5) * 0.5);
  });
  // a figure that is not you, faint in the glass
  const fx = cx + 3 + Math.round(Math.sin(t / 900));
  g.fillEllipse(fx - 4, ty + 26, 9, 11, ST[2]!);
  g.fillPolygon(
    [
      [fx - 7, ty + 38],
      [fx + 7, ty + 38],
      [fx + 10, ty + 70],
      [fx - 10, ty + 70],
    ],
    () => ST[2]!,
  );
  g.set(fx - 2, ty + 30, T[6]!);
  g.set(fx + 1, ty + 30, T[6]!);
  p.emissive.push(T[6]!);
  // crack
  g.line(cx - 10, ty + 20, cx + 2, ty + 46, ST[1]!);
  g.line(cx + 2, ty + 46, cx - 4, ty + 60, ST[1]!);
  g.line(cx + 2, ty + 46, cx + 12, ty + 52, ST[1]!);
  // stand and clawed feet
  g.fillRect(cx - 2, ty + h - 2, 5, yB - ty - h, (x) => (x === cx - 2 ? G[4]! : G[2]!));
  g.line(cx - 12, yB, cx, yB - 8, G[3]!);
  g.line(cx + 12, yB, cx, yB - 8, G[2]!);
  g.fillRect(cx - 14, yB - 1, 4, 2, G[3]!);
  g.fillRect(cx + 10, yB - 1, 4, 2, G[2]!);
  p.emit('sparkle', -6, -80);
  return p.done();
}

/** Pillar (event): a carved standing column, faces worn smooth, an iron collar and chain, ash runes. */
export function pillarProp(t = 0): PropSprite {
  const p = new PropCanvas(56, 132, 26, 128);
  const g = p.g;
  const cx = p.X(0);
  const yB = p.Y(-1);
  const top = yB - 112;
  g.fillRect(cx - 13, top, 26, yB - top - 10, (x, y) => stone(x, y, face(4.8, (x - cx + 13) / 26, 2.6) - ((y - top) % 22 === 0 ? 1.4 : 0)));
  // broken top
  for (let x = cx - 13; x < cx + 13; x++) {
    const d = Math.round(noise3(x >> 1, 0, 7) * 8);
    for (let y = top; y < top + d; y++) g.set(x, y, 0);
  }
  g.fillRect(cx - 18, yB - 10, 36, 10, (x, y) => (y === yB - 10 ? S[7]! : stone(x, y, face(4.2, (x - cx + 18) / 36, 1.6))));
  // carved faces in bands
  for (const fy of [top + 26, top + 60]) {
    g.fillEllipse(cx - 6, fy, 12, 14, (x, y) => stone(x, y, x < cx ? 5.8 : 4.2));
    g.set(cx - 3, fy + 5, S[1]!);
    g.set(cx + 2, fy + 5, S[1]!);
    g.hline(cx - 2, cx + 1, fy + 10, S[2]!);
  }
  // iron collar and a chain trailing to the floor
  g.fillRect(cx - 14, top + 84, 28, 4, (x) => (x < cx - 6 ? ST[5]! : ST[3]!));
  for (let i = 0; i < 26; i++) {
    const x = cx + 14 + Math.round(i * 0.7);
    const y = top + 86 + Math.round(Math.min(i, 18) * 0.9);
    g.set(x, y, i % 2 ? ST[5]! : ST[3]!);
  }
  g.fillRect(cx + 30, yB - 4, 6, 4, ST[3]!);
  // ash-drawn runes
  for (let k = 0; k < 5; k++) g.line(cx - 9 + k * 4, top + 44 - (k % 2) * 2, cx - 7 + k * 4, top + 52, S[1]!);
  void t;
  return p.done();
}


