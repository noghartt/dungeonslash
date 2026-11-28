// Keys, valuables and prosthetics (GDD §7.5).

import {
  M, PixelBuffer, type Pt, bl, bn, cyl, cylH, finish, fl, go, hpx, line, orb, poly, polyD, polyX, pts, px, rect, rod, ru, sk, sl, st,
  stamp, te, vi,
} from '../kit';
import { bar, blotch, bottle, coin, coinEdge, cork, flame, gem, grip, knob, neck, rivet, shaft, skull5 } from '../parts';
import type { Draw } from './weapons';

const buf = (w: number, h: number): PixelBuffer => new PixelBuffer(w, h);

export const crypt_key: Draw = (w, h) => {
  const g = buf(w, h);
  // a skull bow, a long shank, a toothed bit (diagonal, bow top-left)
  rod(g, 10, 11, 18, 19, 1.3, 1.3, M.iron);
  polyX(g, [[14, 18], [17, 15], [20, 18], [18, 19], [20, 21], [18, 21.5], [16, 20]], M.iron);
  stamp(g, `
    .oBBBBo.
    oBWBBBbo
    oBBBBBbo
    oBkkBkko
    oBkkBkko
    .oBbkbo.
    .oBbBbo.
    ..obobo.
  `, { o: sl(3), W: bn(7), B: bn(6), b: bn(4), k: st(0) }, 2, 2);
  px(g, 10, 10, sl(6));
  return finish(g);
};

// ---- valuables --------------------------------------------------------------------------------------------------

export const gold_coins: Draw = (w, h) => {
  const g = buf(w, h);
  // a stack plus a few loose coins
  for (let i = 0; i < 5; i++) coinEdge(g, 4, 18 - i * 2, 10);
  for (let i = 0; i < 3; i++) coinEdge(g, 12, 19 - i * 2, 9);
  g.fillEllipse(4, 7, 10, 4, go(6));
  px(g, 6, 8, go(7));
  coin(g, 17, 10, 4, M.gold);
  coin(g, 18, 19, 2, M.gold, false);
  return finish(g);
};

export const silver_chalice: Draw = (w, h) => {
  const g = buf(w, h);
  // cup, stem with a knop, foot; a glint of wine
  for (let y = 6; y <= 20; y++) {
    const t = (y - 6) / 14;
    const hw = Math.round(9 - t * t * 7);
    for (let x = 12 - hw; x <= 12 + hw; x++) {
      const u = (x - (12 - hw)) / Math.max(1, hw * 2);
      g.plot(x, y, u < 0.2 ? sl(8) : u < 0.5 ? sl(6) : u < 0.8 ? sl(5) : sl(3));
    }
  }
  g.fillEllipse(3, 4, 19, 5, bl(3));
  g.fillEllipse(5, 5, 15, 3, bl(5));
  line(g, 3, 6, 21, 6, sl(7));
  cyl(g, 11, 21, 3, 15, M.silver);
  orb(g, 12, 28, 3, 2, M.silver);
  gem(g, 12, 28, 1, 1, 'blood', 5);
  polyX(g, [[10, 36], [14, 36], [19, 41], [19, 43], [5, 43], [5, 41]], M.silver);
  line(g, 5, 43, 19, 43, sl(3));
  return finish(g);
};

export const candelabra: Draw = (w, h) => {
  const g = buf(w, h);
  const c = 23;
  // three arms of tarnished brass with candles
  shaft(g, c, 30, 62, 1, M.brass, false);
  for (const y of [40, 50]) orb(g, c, y, 3, 2, M.brass);
  polyX(g, [[c - 3, 62], [c + 3, 62], [c + 10, 68], [c - 10, 68]], M.brass);
  for (const dir of [-1, 1] as const) {
    for (let i = 0; i <= 12; i++) {
      const x = c + dir * i;
      const y = Math.round(34 - Math.sin((i / 12) * Math.PI * 0.5) * 4 + (i > 9 ? -(i - 9) * 2 : 0));
      px(g, x, y, dir < 0 ? go(5) : go(3));
      px(g, x, y + 1, go(2));
    }
  }
  for (const x of [c - 13, c, c + 13]) {
    cylH(g, x - 3, x === c ? 22 : 25, 7, 2, M.brass);
    cyl(g, x - 1, x === c ? 10 : 13, 3, 12, M.parchment);
    flame(g, x, x === c ? 9 : 12, 6, 1.3, x);
    // wax drips
    px(g, x - 2, x === c ? 14 : 17, bn(6));
    px(g, x - 2, x === c ? 15 : 18, bn(5));
  }
  blotch(g, 10, 30, 28, 40, 0.18, 7, [sk(3), sk(4)]);
  return finish(g);
};

export const ancient_coin: Draw = (w, h) => {
  const g = buf(w, h);
  coin(g, 12, 12, 9, M.brass, false);
  g.strokeEllipse(5, 5, 15, 15, go(2));
  // profile of a dead king
  stamp(g, `
    ..ooo.
    .ooooo
    oooo..
    .oooo.
    ..ooo.
    ..oo..
  `, { o: go(2) }, 9, 8);
  pts(g, [[10, 7], [12, 6], [14, 7]], go(6));
  // worn edge, a chip
  g.set(19, 7, 0);
  g.set(20, 8, 0);
  px(g, 7, 7, go(6));
  return finish(g);
};

function gemIcon(g: PixelBuffer, r: 'blood' | 'teal' | 'stone', base: number): void {
  // brilliant cut seen from the side: crown, girdle, pavilion
  const top: Pt[] = [[7, 6], [17, 6], [21, 11], [3, 11]];
  const pav: Pt[] = [[3, 11], [21, 11], [12, 21]];
  const rc = (i: number) => (r === 'blood' ? bl(i) : r === 'teal' ? te(i) : st(i));
  g.fillPolygon(top, (x) => (x < 9 ? rc(base + 2) : x < 15 ? rc(base + 1) : rc(base)));
  g.fillPolygon(pav, (x, y) => (x < 12 - (y - 11) * 0.3 ? rc(base) : x < 15 ? rc(base - 1) : rc(base - 2)));
  line(g, 3, 11, 21, 11, rc(base + 2));
  line(g, 9, 6, 7, 11, rc(base + 3));
  line(g, 15, 6, 17, 11, rc(base - 1));
  line(g, 12, 11, 12, 20, rc(base - 2));
  px(g, 9, 7, r === 'stone' ? sl(8) : rc(7));
  px(g, 8, 8, r === 'stone' ? sl(7) : rc(7));
}

export const ruby: Draw = (w, h) => {
  const g = buf(w, h);
  gemIcon(g, 'blood', 4);
  return finish(g);
};

export const sapphire: Draw = (w, h) => {
  const g = buf(w, h);
  gemIcon(g, 'teal', 3);
  return finish(g);
};

export const onyx: Draw = (w, h) => {
  const g = buf(w, h);
  gemIcon(g, 'stone', 3);
  return finish(g);
};

export const bone_reliquary: Draw = (w, h) => {
  const g = buf(w, h);
  // a gilt house-shaped reliquary with a crystal window showing a bone
  polyD(g, [[24, 2], [42, 14], [38, 16], [24, 7], [10, 16], [6, 14]], M.gold);
  polyX(g, [[9, 14], [39, 14], [39, 40], [9, 40]], M.brass, 0.1);
  rect(g, 14, 18, 20, 16, te(1));
  rod(g, 18, 22, 30, 30, 1.3, 1.3, M.bone);
  orb(g, 17, 21, 2, 2, M.bone);
  orb(g, 31, 31, 2, 2, M.bone);
  line(g, 15, 19, 19, 19, te(5));
  for (const [x, y] of [[11, 16], [36, 16], [11, 37], [36, 37]] as const) gem(g, x, y, 1, 1, 'blood', 4);
  cylH(g, 7, 40, 34, 4, M.gold);
  rect(g, 23, 1, 2, 4, go(6));
  rect(g, 21, 2, 6, 2, go(6));
  return finish(g);
};

export const saint_finger_bone: Draw = (w, h) => {
  const g = buf(w, h);
  // a finger bone on a red cushion, gilt ring on it
  polyD(g, [[3, 14], [20, 14], [21, 20], [2, 20]], M.redCloth, 0.2);
  for (const [x, y] of [[3, 14], [19, 14], [2, 19], [20, 19]] as const) px(g, x, y, go(5));
  rod(g, 5, 11, 10, 9, 1.6, 1.4, M.bone);
  rod(g, 10, 9, 15, 8, 1.4, 1.2, M.bone);
  rod(g, 15, 8, 19, 9, 1.2, 1, M.bone);
  orb(g, 10, 9, 1, 1, M.oldBone);
  rect(g, 12, 7, 2, 4, go(5));
  // halo glints
  pts(g, [[8, 3], [12, 2], [16, 3]], go(6));
  return finish(g);
};

export const vial_of_ichor: Draw = (w, h) => {
  const g = buf(w, h);
  cork(g, 12, 2, 4, 3, 'violet');
  neck(g, 12, 5, 8, 4);
  bottle(g, 6, 8, 12, 14, 'violet', 0.8, false, 4);
  // something moves inside
  pts(g, [[9, 14], [10, 13], [11, 14], [13, 16], [14, 15]], te(6));
  px(g, 12, 18, vi(6));
  return finish(g);
};

export const cursed_idol: Draw = (w, h) => {
  const g = buf(w, h);
  // a squat black-stone figure with too many arms and violet eyes
  const idol = { ramp: 'stone', base: 4, shadow: 2, light: 2, specular: true } as const;
  for (const [x0, y0, x1, y1] of [[6, 18, 3, 26], [18, 18, 21, 26], [6, 24, 3, 32], [18, 24, 21, 32]] as const) rod(g, x0, y0, x1, y1, 1, 0.7, idol);
  polyX(g, [[6, 14], [18, 14], [20, 30], [19, 38], [5, 38], [4, 30]], idol, 0.2);
  orb(g, 12, 10, 6, 6, idol);
  // a gaping mouth and carved ribs
  g.fillEllipse(10, 12, 5, 3, st(0));
  for (const y of [20, 23, 26]) line(g, 8, y, 16, y, st(2));
  pts(g, [[10, 8], [14, 8], [12, 5]], vi(6));
  pts(g, [[9, 8], [13, 8]], vi(5));
  line(g, 9, 31, 15, 31, st(2));
  // plinth
  cylH(g, 3, 38, 18, 5, M.stone);
  px(g, 12, 21, vi(6));
  return finish(g);
};

export const oil_painting: Draw = (w, h) => {
  const g = buf(w, h);
  // a gilt frame around the portrait of a pale noble whose eyes follow you
  polyD(g, [[2, 2], [69, 2], [69, 45], [2, 45]], M.gold);
  rect(g, 6, 6, 60, 36, st(0));
  // canvas: dark varnished background
  g.fillRect(7, 7, 58, 34, (x, y) => (hpx(x >> 1, y >> 1, 4) < 0.15 ? ru(2) : y < 20 ? ru(1) : st(2)));
  // the sitter: dark coat, white collar, pale face, black hair
  polyX(g, [[22, 41], [26, 30], [36, 26], [46, 30], [50, 41]], M.darkCloth);
  polyX(g, [[30, 28], [36, 32], [42, 28], [40, 34], [32, 34]], M.parchment, 0.4);
  orb(g, 36, 19, 6, 8, M.flesh);
  polyX(g, [[29, 16], [33, 10], [40, 10], [44, 16], [43, 22], [41, 14], [31, 14], [29, 22]], M.darkCloth, 0.3);
  pts(g, [[34, 19], [38, 19]], st(0));
  pts(g, [[34, 18], [38, 18]], bl(5));
  line(g, 35, 24, 37, 24, fl(1));
  // frame ornament: corner rosettes and inner bead line
  for (const [x, y] of [[3, 3], [66, 3], [3, 42], [66, 42]] as const) {
    rect(g, x, y, 3, 3, go(6));
    px(g, x + 1, y + 1, go(3));
  }
  for (let x = 6; x <= 65; x += 2) {
    px(g, x, 5, go(6));
    px(g, x, 42, go(2));
  }
  for (let y = 6; y <= 41; y += 2) {
    px(g, 5, y, go(6));
    px(g, 66, y, go(2));
  }
  // a slash through the canvas
  line(g, 12, 34, 20, 26, bn(5));
  line(g, 13, 34, 21, 26, st(0));
  return finish(g);
};

// ---- prosthetics ------------------------------------------------------------------------------------------------

export const hook_hand: Draw = (w, h) => {
  const g = buf(w, h);
  // leather cuff with straps, iron shaft, hook
  polyX(g, [[6, 26], [18, 26], [19, 44], [5, 44]], M.leather, 0.2);
  for (const y of [30, 38]) {
    line(g, 5, y, 19, y, ru(1));
    rect(g, 14, y - 1, 3, 3, sl(5));
  }
  cylH(g, 5, 24, 15, 3, M.iron);
  shaft(g, 12, 13, 23, 1, M.iron, false);
  for (let i = 0; i <= 14; i++) {
    const a = Math.PI * (1.0 + (i / 14) * 1.1);
    const x = Math.round(9 + Math.cos(a) * -5);
    const y = Math.round(9 + Math.sin(a) * 6);
    px(g, x, y, i < 7 ? sl(7) : sl(5));
    px(g, x + 1, y, sl(4));
  }
  px(g, 4, 11, sl(8));
  return finish(g);
};

export const clockwork_arm: Draw = (w, h) => {
  const g = buf(w, h);
  // brass upper arm with a gear at the elbow, steel forearm, articulated fingers
  rod(g, 34, 6, 28, 30, 4.5, 4, M.brass);
  orb(g, 27, 33, 6, 6, M.darkSteel);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    px(g, Math.round(27 + Math.cos(a) * 7), Math.round(33 + Math.sin(a) * 7), go(5));
  }
  orb(g, 27, 33, 2, 2, M.brass);
  rod(g, 25, 37, 16, 56, 3.5, 3, M.steel);
  for (const [y, x] of [[42, 23], [48, 20], [53, 18]] as const) rivet(g, x, y);
  // the hand: palm + three fingers + thumb
  orb(g, 14, 60, 4, 3, M.steel);
  for (const [dx, len] of [[-3, 6], [0, 7], [3, 6]] as const) rod(g, 14 + dx, 62, 13 + dx * 1.3, 62 + len, 1, 0.8, M.darkSteel);
  rod(g, 18, 59, 21, 64, 1, 0.8, M.darkSteel);
  // shoulder cup and straps
  polyX(g, [[30, 2], [42, 4], [43, 12], [30, 12]], M.leather, 0.2);
  line(g, 30, 8, 43, 8, ru(1));
  // exposed gears in the forearm
  pts(g, [[21, 44], [22, 45], [20, 46], [18, 50], [19, 49]], go(6));
  return finish(g);
};

export const peg_leg: Draw = (w, h) => {
  const g = buf(w, h);
  // padded cup, straps, a tapering wooden peg with an iron ferrule
  polyX(g, [[4, 4], [20, 4], [18, 20], [6, 20]], M.leather, 0.2);
  g.fillEllipse(5, 2, 14, 5, ru(2));
  g.fillEllipse(7, 3, 10, 3, bn(4));
  for (const y of [9, 15]) {
    line(g, 5, y, 19, y, ru(1));
    rect(g, 15, y - 1, 3, 3, sl(5));
  }
  rod(g, 12, 20, 12, 62, 3.2, 1.8, M.wood);
  for (let y = 26; y < 60; y += 7) px(g, 11, y, ru(3));
  cyl(g, 10, 62, 5, 5, M.iron);
  return finish(g);
};

export const iron_leg: Draw = (w, h) => {
  const g = buf(w, h);
  // an articulated iron leg: thigh cup, knee joint, shin, foot
  polyX(g, [[5, 3], [19, 3], [17, 22], [7, 22]], M.darkSteel, 0.2);
  g.fillEllipse(6, 1, 12, 5, st(1));
  orb(g, 12, 26, 5, 5, M.steel);
  px(g, 12, 26, sl(2));
  rod(g, 12, 30, 12, 56, 3, 2.4, M.steel);
  for (const y of [36, 44, 52]) line(g, 9, y, 15, y, sl(2));
  polyX(g, [[9, 56], [15, 56], [16, 62], [21, 63], [21, 67], [4, 67], [6, 62]], M.darkSteel, 0.2);
  for (const [x, y] of [[8, 8], [16, 8], [8, 18], [16, 18]] as const) rivet(g, x, y);
  return finish(g);
};

export const glass_eye: Draw = (w, h) => {
  const g = buf(w, h);
  orb(g, 12, 12, 8, 8, M.parchment);
  g.fillEllipse(8, 8, 9, 9, te(4));
  g.fillEllipse(9, 9, 7, 7, te(5));
  g.fillEllipse(10, 10, 4, 4, st(0));
  px(g, 10, 9, sl(8));
  px(g, 9, 10, sl(7));
  // red veins on the white
  pts(g, [[18, 12], [19, 13], [17, 16], [16, 17], [6, 15]], bl(5));
  return finish(g);
};

export const eldritch_eye: Draw = (w, h) => {
  const g = buf(w, h);
  // a wet violet orb with a vertical slit pupil, a ring of tiny eyes and trailing nerves
  for (const [x0, y0, x1, y1] of [[6, 17, 3, 20], [12, 19, 12, 21], [18, 17, 20, 20]] as const) rod(g, x0, y0, x1, y1, 1, 0.6, M.violet);
  orb(g, 12, 11, 8, 8, M.violet);
  g.fillEllipse(8, 6, 9, 11, sk(5));
  g.fillEllipse(9, 7, 7, 9, sk(6));
  rect(g, 12, 7, 1, 8, st(0));
  rect(g, 11, 9, 3, 4, st(0));
  px(g, 10, 8, sk(7));
  for (const [x, y] of [[5, 8], [18, 7], [6, 15], [17, 15]] as const) {
    px(g, x, y, bn(6));
    px(g, x + 1, y, st(0));
  }
  return finish(g);
};

export const MISC_ART: Record<string, Draw> = {
  crypt_key,
  gold_coins,
  silver_chalice,
  candelabra,
  ancient_coin,
  ruby,
  sapphire,
  onyx,
  bone_reliquary,
  saint_finger_bone,
  vial_of_ichor,
  cursed_idol,
  oil_painting,
  hook_hand,
  clockwork_arm,
  peg_leg,
  iron_leg,
  glass_eye,
  eldritch_eye,
};

void [bar, grip, knob, poly, polyD, skull5, vi, bl];
