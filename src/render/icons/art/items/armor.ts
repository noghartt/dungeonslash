// Armour icons (GDD §7.5): helmets, chest pieces, hands, legs, feet. Front views lit from the upper left; pairs
// (gloves, boots) overlap so the silhouette reads as a pair; mail has a ring texture, plate a ridge and lames.

import {
  M, PixelBuffer, type Pt, bl, bn, cyl, cylH, finish, go, hpx, line, mirrorX, orb, poly, polyD, polyS, polyX, pts, px, rect, rod,
  ru, sl, st, stamp, te, tone, vi,
} from '../kit';
import { bar, blotch, buckle, folds, gem, grime, rivet, skull5, strap, topEdge } from '../parts';
import type { Draw } from './weapons';

const buf = (w: number, h: number): PixelBuffer => new PixelBuffer(w, h);

/** Mail texture over a polygon (rings: alternating lit/dark pixels), lit from the left. */
function mail(g: PixelBuffer, p: readonly Pt[], x0: number, x1: number, base = 4): void {
  g.fillPolygon(p, (x, y) => {
    const u = (x + 0.5 - x0) / Math.max(1, x1 - x0);
    const lift = u < 0.35 ? 1 : u > 0.75 ? -1 : 0;
    const ring = (x + (y % 2)) % 2 === 0;
    return sl(base + lift + (ring ? 1 : -1));
  });
}

// ---- head -------------------------------------------------------------------------------------------------------

export const leather_hood: Draw = (w, h) => {
  const g = buf(w, h);
  // cowl with a peaked top, mantle on the shoulders
  const outer: Pt[] = [[24, 3], [33, 8], [37, 18], [37, 28], [44, 34], [45, 44], [3, 44], [4, 34], [11, 28], [11, 18], [15, 8]];
  folds(g, outer, M.leather, 6, 2);
  // face opening, deep shadow
  g.fillEllipse(16, 13, 16, 21, st(0));
  g.fillEllipse(17, 14, 14, 19, st(1));
  g.fillEllipse(19, 17, 10, 14, st(0));
  // rim of the opening lit on the left
  g.strokeEllipse(16, 13, 16, 21, ru(4));
  for (let y = 18; y < 30; y++) px(g, 16, y, ru(5));
  // seam over the crown, stitches on the mantle
  for (let y = 5; y < 13; y += 2) px(g, 24, y, ru(1));
  for (let x = 6; x < 43; x += 3) px(g, x, 40, ru(5));
  return finish(g);
};

export const iron_sallet: Draw = (w, h) => {
  const g = buf(w, h);
  // gothic sallet in profile (facing left): dome, vision slit, long tail sweeping back
  const shell: Pt[] = [[8, 26], [8, 16], [13, 8], [22, 4], [31, 5], [38, 11], [41, 20], [44, 32], [46, 38], [38, 35], [30, 32], [12, 31]];
  polyD(g, shell, M.steel, 0.15);
  // ridge (comb) over the dome
  for (let x = 12; x < 40; x++) {
    const y = Math.round(4 + ((x - 24) * (x - 24)) / 40);
    px(g, x, y, sl(8));
  }
  // vision slit (the visor line)
  line(g, 9, 19, 27, 19, st(0));
  line(g, 9, 20, 27, 20, st(1));
  line(g, 9, 18, 27, 18, sl(7));
  // visor pivot and rivets
  orb(g, 28, 20, 2, 2, M.darkSteel);
  for (const x of [14, 20, 34, 40]) rivet(g, x, x > 30 ? 30 : 28, sl(8), sl(3));
  // padded lining under the rim
  line(g, 10, 32, 30, 33, ru(3));
  return finish(g);
};

export const plague_doctor_mask: Draw = (w, h, relic) => {
  const g = buf(w, h);
  const saint = relic === 'beak_of_the_plague_saint';
  const lm = saint ? M.oldBone : M.darkLeather;
  // head of the mask (right) and the long beak curving down-left
  orb(g, 30, 20, 13, 14, lm);
  polyD(g, [[22, 18], [12, 24], [4, 33], [3, 37], [8, 36], [18, 32], [26, 30]], saint ? M.bone : M.leather, 0.1);
  // beak seam and stitching
  line(g, 6, 34, 22, 25, saint ? bn(2) : ru(1));
  for (let x = 8; x < 22; x += 3) px(g, x, 30 - Math.round((x - 8) * 0.45), saint ? bn(6) : ru(5));
  // round glass eye with a brass rim
  g.fillEllipse(21, 12, 9, 9, go(3));
  g.fillEllipse(22, 13, 7, 7, saint ? go(6) : te(2));
  px(g, 23, 14, saint ? go(7) : te(6));
  px(g, 24, 14, saint ? go(6) : te(5));
  px(g, 26, 17, saint ? go(4) : te(1));
  // strap round the head and buckle
  for (let x = 31; x < 44; x++) px(g, x, 13 + Math.round((x - 31) * 0.15), ru(2));
  rect(g, 37, 13, 3, 3, go(4));
  // hood drape at the back
  polyX(g, [[38, 24], [44, 30], [45, 42], [34, 42], [33, 33]], M.darkCloth);
  if (saint) for (const [x, y] of [[28, 6], [33, 8], [36, 12]] as const) px(g, x, y, go(6));
  return finish(g);
};

export const templar_greathelm: Draw = (w, h) => {
  const g = buf(w, h);
  // flat-topped bucket helm, front view
  const shell: Pt[] = [[10, 8], [24, 4], [38, 8], [40, 14], [40, 40], [35, 44], [13, 44], [8, 40], [8, 14]];
  polyX(g, shell, M.steel, 0.2);
  // top plate
  for (let x = 11; x < 38; x++) px(g, x, 8 + Math.round(Math.abs(x - 24) / 6), sl(8));
  // cross-shaped sight: eye slit + vertical reinforcement
  rect(g, 11, 19, 27, 3, st(0));
  line(g, 11, 18, 37, 18, sl(7));
  rect(g, 22, 10, 5, 32, go(4));
  for (let y = 10; y < 42; y++) {
    px(g, 22, y, go(6));
    px(g, 26, y, go(2));
  }
  rect(g, 22, 19, 5, 3, st(0));
  // breaths (holes) on the right cheek
  for (let y = 26; y < 38; y += 3) for (let x = 29; x < 37; x += 3) px(g, x, y, st(0));
  for (const [x, y] of [[11, 12], [36, 12], [11, 38], [36, 38]] as const) rivet(g, x, y);
  return finish(g);
};

export const bone_crown: Draw = (w, h, relic) => {
  const g = buf(w, h);
  const eyes = relic === 'crown_of_ten_thousand_eyes';
  // band of vertebrae
  for (let x = 4; x < 44; x += 4) {
    orb(g, x + 1.5, 17, 2, 2, M.bone);
    px(g, x + 3, 17, bn(2));
  }
  // finger-bone spikes, tallest in the middle
  for (let i = 0; i < 9; i++) {
    const x = 6 + i * 4.5;
    const tall = 9 - Math.abs(i - 4) * 1.6;
    rod(g, x, 15, x + (i - 4) * 0.4, 15 - tall, 1.2, 0.8, M.bone);
    px(g, Math.round(x + (i - 4) * 0.4), Math.round(15 - tall), bn(7));
  }
  skull5(g, 22, 13, 7);
  if (eyes) {
    for (let i = 0; i < 9; i++) {
      const x = Math.round(6 + i * 4.5 + (i - 4) * 0.2);
      px(g, x, 12 - Math.round((9 - Math.abs(i - 4) * 1.6) / 2), vi(6));
    }
    px(g, 23, 15, vi(6));
    px(g, 25, 15, vi(6));
  }
  return finish(g);
};

// ---- chest ------------------------------------------------------------------------------------------------------

export const tattered_robe: Draw = (w, h) => {
  const g = buf(w, h);
  const hem: Pt[] = [];
  for (let x = 41; x >= 7; x -= 2) hem.push([x, 66 - (hpx(x, 0, 5) < 0.5 ? 4 : 0) - (x % 6 === 1 ? 2 : 0)]);
  const robe: Pt[] = [[17, 5], [31, 5], [38, 10], [46, 32], [42, 34], [39, 22], [41, 66], ...hem, [7, 66], [9, 22], [6, 34], [2, 32], [10, 10]];
  folds(g, robe, M.cloth, 5, 3);
  // hood folded back and the neck opening
  g.fillEllipse(18, 2, 12, 8, st(0));
  polyX(g, [[14, 6], [24, 12], [34, 6], [30, 14], [18, 14]], M.darkCloth);
  // rope belt with a knot
  for (let x = 10; x < 39; x++) px(g, x, 31 + ((x >> 1) % 2), (x + 1) % 2 ? bn(4) : bn(2));
  rod(g, 18, 32, 16, 44, 0.8, 0.8, M.oldBone);
  rod(g, 20, 32, 21, 42, 0.8, 0.8, M.oldBone);
  // patches and holes
  rect(g, 27, 44, 5, 5, ru(3));
  px(g, 28, 45, ru(5));
  g.set(14, 52, st(0));
  g.set(15, 53, st(0));
  return finish(g);
};

export const leather_jerkin: Draw = (w, h) => {
  const g = buf(w, h);
  const body: Pt[] = [[13, 4], [19, 7], [29, 7], [35, 4], [41, 9], [40, 26], [41, 62], [7, 62], [8, 26], [7, 9]];
  polyX(g, body, M.leather, 0.15);
  // arm holes (sleeveless)
  g.fillEllipse(3, 12, 8, 14, 0);
  g.fillEllipse(37, 12, 8, 14, 0);
  // V neck and laced front
  poly(g, [[19, 7], [29, 7], [24, 20]], st(0));
  for (let y = 20; y < 58; y++) px(g, 24, y, ru(1));
  for (let y = 22; y < 56; y += 4) {
    line(g, 22, y, 26, y + 2, bn(4));
    line(g, 26, y, 22, y + 2, bn(3));
  }
  // stitched seams and studs
  for (let y = 12; y < 60; y += 3) {
    px(g, 14, y, ru(5));
    px(g, 34, y, ru(4));
  }
  for (const [x, y] of [[12, 14], [36, 14], [12, 40], [36, 40], [12, 54], [36, 54]] as const) rivet(g, x, y, sl(7), sl(2));
  // belt
  cylH(g, 8, 46, 33, 4, M.darkLeather);
  buckle(g, 21, 45, 6, 6);
  return finish(g);
};

export const chainmail: Draw = (w, h) => {
  const g = buf(w, h);
  const hauberk: Pt[] = [[14, 5], [34, 5], [43, 12], [45, 28], [39, 30], [37, 20], [38, 64], [10, 64], [11, 20], [9, 30], [3, 28], [5, 12]];
  mail(g, hauberk, 3, 45, 4);
  // collar (coif opening) and the lower edge in brass rings
  g.fillEllipse(17, 1, 14, 9, 0);
  for (let x = 17; x < 31; x++) px(g, x, 9 - Math.round(Math.sqrt(Math.max(0, 49 - (x - 24) ** 2)) * 0.6), go(4));
  for (let x = 10; x <= 38; x++) px(g, x, 64, (x % 2) ? go(4) : go(2));
  for (let x = 3; x <= 9; x++) px(g, x, 28 + Math.round((x - 3) * 0.25), go(4));
  for (let x = 39; x <= 45; x++) px(g, x, 30 - Math.round((x - 39) * 0.25), go(3));
  // leather belt
  cylH(g, 11, 40, 27, 3, M.leather);
  buckle(g, 22, 39, 5, 5, M.iron);
  return finish(g);
};

export const hunter_coat: Draw = (w, h) => {
  const g = buf(w, h);
  // long coat, split tails, capelet over the shoulders, high collar
  const coat: Pt[] = [[13, 8], [35, 8], [40, 14], [44, 40], [40, 41], [38, 24], [38, 68], [26, 68], [24, 52], [22, 68], [10, 68], [10, 24], [8, 41], [4, 40], [8, 14]];
  folds(g, coat, mat2(M.leather, -1), 7, 4);
  // capelet
  const cape: Pt[] = [[12, 9], [36, 9], [42, 18], [40, 26], [34, 24], [24, 27], [14, 24], [8, 26], [6, 18]];
  folds(g, cape, M.darkCloth, 4, 5);
  for (let x = 8; x < 41; x += 2) px(g, x, 24 + Math.round(Math.sin(x / 3) * 1.4), st(5));
  // high collar
  polyX(g, [[16, 3], [21, 8], [24, 12], [27, 8], [32, 3], [34, 10], [24, 15], [14, 10]], M.darkCloth, 0.3);
  // front edge, buttons and belts
  for (let y = 26; y < 52; y++) px(g, 24, y, ru(1));
  for (const y of [30, 36, 42]) {
    px(g, 22, y, go(5));
    px(g, 26, y, go(3));
  }
  strap(g, 10, 47, 38, 45, 3, M.darkLeather);
  buckle(g, 22, 44, 5, 4, M.iron);
  strap(g, 12, 28, 36, 46, 2, M.darkLeather);
  // a red scarf at the neck
  pts(g, [[20, 13], [21, 14], [22, 15], [23, 16], [21, 16], [22, 17], [20, 18]], bl(5));
  grime(g, 12, 52, 26, 16, 0.12, 9);
  return finish(g);
};

export const plate_cuirass: Draw = (w, h, relic) => {
  const g = buf(w, h);
  const heart = relic === 'ironheart_cuirass';
  const c = 35;
  // breastplate with a gothic ridge and fluting
  const body: Pt[] = [[22, 12], [30, 10], [c, 13], [40, 10], [48, 12], [52, 22], [50, 42], [46, 52], [24, 52], [20, 42], [18, 22]];
  g.fillPolygon(body, (x, y) => {
    const u = (x - c) / 17;
    const fl = Math.abs(x - c) % 6 === 3 && y > 20 ? -1 : 0;
    const v = 6 - Math.abs(u + 0.3) * 3 - (y - 12) / 26 + fl;
    return sl(Math.max(2, Math.min(8, Math.round(v))));
  });
  for (let y = 14; y < 52; y++) {
    px(g, c, y, sl(7));
    px(g, c + 1, y, sl(3));
  }
  // gorget
  g.fillEllipse(27, 6, 17, 9, 0);
  cylH(g, 27, 8, 17, 3, M.darkSteel);
  // pauldrons (layered lames), both sides
  for (let i = 0; i < 3; i++) {
    polyD(g, [[18 - i * 2, 12 + i * 6], [8 - i, 14 + i * 6], [4 - i, 22 + i * 6], [8 - i, 26 + i * 6], [18 - i * 2, 22 + i * 6]], M.steel, 0.3 - i * 0.25);
    polyX(g, [[52 + i * 2, 12 + i * 6], [62 + i, 14 + i * 6], [67 + i, 22 + i * 6], [62 + i, 26 + i * 6], [52 + i * 2, 22 + i * 6]], M.darkSteel, -0.2 - i * 0.2);
  }
  // faulds (skirt lames)
  for (let i = 0; i < 3; i++) {
    const y = 52 + i * 5;
    polyX(g, [[23 - i, y], [47 + i, y], [48 + i, y + 5], [22 - i, y + 5]], M.steel, 0.1);
    line(g, 22 - i, y + 5, 48 + i, y + 5, sl(2));
  }
  for (const [x, y] of [[23, 16], [47, 16], [25, 50], [45, 50], [26, 55], [44, 55], [7, 17], [63, 17]] as const) rivet(g, x, y);
  // straps and rust bloom
  rect(g, 23, 9, 3, 5, ru(3));
  rect(g, 45, 9, 3, 5, ru(2));
  blotch(g, 38, 26, 12, 18, 0.18, 3, [ru(3), ru(4)]);
  if (heart) {
    // an iron heart riveted over the sternum, glowing seams
    stamp(g, `
      .oo.oo.
      orrorro
      orRrrro
      orrrrro
      .orrro.
      ..oro..
      ...o...
    `, { o: sl(2), r: bl(4), R: bl(6) }, c - 3, 22);
    px(g, c - 1, 24, bl(7));
  }
  return finish(g);
};

export const occult_vestments: Draw = (w, h) => {
  const g = buf(w, h);
  const robe: Pt[] = [[16, 5], [32, 5], [40, 11], [46, 34], [41, 35], [38, 22], [42, 66], [6, 66], [10, 22], [7, 35], [2, 34], [8, 11]];
  folds(g, robe, M.violetCloth, 6, 6);
  // collar
  polyX(g, [[16, 5], [24, 14], [32, 5], [29, 3], [24, 8], [19, 3]], M.darkCloth);
  // stole with gold embroidery down the front
  for (const sx of [20, 26]) {
    rect(g, sx, 12, 3, 54, sx === 20 ? bl(3) : bl(2));
    for (let y = 14; y < 64; y += 5) {
      px(g, sx + 1, y, go(5));
      px(g, sx, y + 1, go(3));
      px(g, sx + 2, y + 1, go(3));
    }
  }
  // embroidered eye on the chest
  g.fillEllipse(17, 22, 15, 7, go(4));
  g.fillEllipse(18, 23, 13, 5, bn(6));
  orb(g, 24, 25, 2, 2, M.violet);
  px(g, 24, 25, st(0));
  // gold hem
  for (let x = 6; x <= 42; x++) px(g, x, 65, x % 3 === 0 ? go(6) : go(3));
  return finish(g);
};

// ---- hands, legs, feet ------------------------------------------------------------------------------------------

/** One glove (fingers up), drawn at (x, y): 13 wide, ~22 tall. */
function glove(g: PixelBuffer, x: number, y: number, m: { ramp: 'rust' | 'steel'; base: number }, plate: boolean, chainTex: boolean): void {
  const fingers: Pt[] = [[x + 2, y + 2], [x + 5, y], [x + 8, y + 1], [x + 11, y + 3]];
  fingers.forEach(([fx, fy], i) => {
    for (let yy = fy; yy < y + 10; yy++) {
      for (let xx = fx; xx < fx + 3; xx++) {
        const s = xx === fx ? 1 : xx === fx + 2 ? -1 : 0;
        let c = tone({ ramp: m.ramp, base: m.base, shadow: 1, light: 1 }, s - i * 0.15);
        if (plate && (yy - fy) % 3 === 2) c = sl(m.base - 2);
        if (chainTex && (xx + yy) % 2 === 0) c = sl(m.base - 1);
        g.plot(xx, yy, c);
      }
    }
  });
  // palm / back of the hand
  for (let yy = y + 9; yy < y + 17; yy++) {
    for (let xx = x + 1; xx < x + 14; xx++) {
      const u = (xx - x) / 13;
      let c = tone({ ramp: m.ramp, base: m.base, shadow: 1, light: 1 }, 0.8 - u * 1.8);
      if (plate && (yy - y) % 4 === 0) c = sl(m.base - 2);
      if (chainTex && (xx + yy) % 2 === 0) c = sl(m.base - 1);
      g.plot(xx, yy, c);
    }
  }
  // thumb to the left
  rod(g, x + 1, y + 14, x - 2, y + 7, 1.6, 1.3, { ramp: m.ramp, base: m.base, shadow: 1, light: 1 });
  // flared cuff
  polyX(g, [[x + 1, y + 17], [x + 14, y + 17], [x + 15, y + 24], [x, y + 24]], plate ? M.steel : M.darkLeather, 0.2);
  line(g, x, y + 24, x + 15, y + 24, plate ? sl(2) : ru(1));
}

export const leather_gloves: Draw = (w, h) => {
  const g = buf(w, h);
  glove(g, 5, 21, { ramp: 'rust', base: 3 }, false, false);
  glove(g, 5, 2, { ramp: 'rust', base: 4 }, false, false);
  for (let yy = 31; yy < 37; yy += 2) px(g, 11, yy, ru(1));
  return finish(g);
};

/** A pair: the right glove drawn as a mirrored left one (thumbs facing each other), one step darker. */
function pair(g: PixelBuffer, ramp2: 'rust' | 'steel', base: number, plate: boolean, chainTex: boolean): void {
  const right = new PixelBuffer(g.w, g.h);
  glove(right, 7, 12, { ramp: ramp2, base: base - 1 }, plate, chainTex);
  g.blit(right, 0, 0, { flipX: true });
  glove(g, 7, 8, { ramp: ramp2, base }, plate, chainTex);
}

export const chain_gauntlets: Draw = (w, h) => {
  const g = buf(w, h);
  pair(g, 'steel', 5, false, true);
  return finish(g);
};

export const plate_gauntlets: Draw = (w, h) => {
  const g = buf(w, h);
  pair(g, 'steel', 5, true, false);
  for (const [x, y] of [[12, 22], [35, 26]] as const) {
    orb(g, x, y, 2, 2, M.steel);
    px(g, x - 1, y - 1, sl(8));
  }
  return finish(g);
};

/** A pair of legs (trousers/greaves outline): returns the polygon of one leg at x. */
function legPoly(x: number, y0: number, y1: number, wTop: number, wBot: number, flare = 0): Pt[] {
  return [[x, y0], [x + wTop, y0], [x + wTop - (wTop - wBot) / 2 + flare, y1], [x + (wTop - wBot) / 2 - flare, y1]];
}

export const cloth_trousers: Draw = (w, h) => {
  const g = buf(w, h);
  folds(g, [[9, 4], [39, 4], [41, 44], [27, 44], [24, 16], [21, 44], [7, 44]], M.cloth, 4, 7);
  cylH(g, 9, 4, 31, 4, M.darkCloth);
  for (let x = 12; x < 38; x += 5) px(g, x, 5, bn(3));
  rect(g, 30, 30, 6, 6, ru(3));
  pts(g, [[30, 30], [35, 30], [30, 35], [35, 35]], ru(5));
  // drawstring
  pts(g, [[22, 8], [22, 9], [21, 10], [26, 8], [26, 9], [27, 10]], bn(4));
  return finish(g);
};

export const leather_greaves: Draw = (w, h) => {
  const g = buf(w, h);
  for (const [x, dark] of [[7, 0], [26, 1]] as const) {
    const p = legPoly(x, 5, 43, 15, 11);
    polyX(g, p, dark ? M.darkLeather : M.leather, 0.1);
    // knee cop
    orb(g, x + 7, 12, 5, 4, dark ? M.darkLeather : M.leather);
    // straps
    for (const y of [22, 34]) {
      line(g, x + 1, y, x + 14, y, ru(1));
      line(g, x + 1, y + 1, x + 14, y + 1, ru(4));
      rect(g, x + 10, y - 1, 3, 3, sl(5));
    }
    for (let y = 18; y < 42; y += 3) px(g, x + 3, y, ru(5));
  }
  return finish(g);
};

export const plate_greaves: Draw = (w, h) => {
  const g = buf(w, h);
  for (const [x, dark] of [[6, 0], [26, 1]] as const) {
    const m = dark ? M.darkSteel : M.steel;
    // cuisse (thigh), poleyn (knee with a side wing), greave (shin)
    polyX(g, legPoly(x, 4, 28, 16, 13), m, 0.1);
    orb(g, x + 8, 30, 6, 5, m);
    polyX(g, [[x + 1, 30], [x - 2, 27], [x - 1, 34]], m, 0.4);
    polyX(g, legPoly(x + 1, 34, 66, 14, 11), m, 0.1);
    for (const y of [10, 16, 22]) line(g, x + 1, y, x + 15, y, sl(dark ? 1 : 2));
    for (let y = 36; y < 64; y++) px(g, x + 8, y, sl(dark ? 5 : 7));
    rivet(g, x + 3, 6);
    rivet(g, x + 12, 6);
    px(g, x + 7, 29, sl(8));
  }
  return finish(g);
};

/** One boot in profile facing left, at (x, y) top-left of the shaft; `tall` shaft height. */
function boot(g: PixelBuffer, x: number, y: number, tall: number, m: typeof M.leather, sole: number, toe = 0): void {
  polyX(g, [[x, y], [x + 11, y], [x + 12, y + tall], [x + 13, y + tall + 7], [x - 9 - toe, y + tall + 8], [x - 9 - toe, y + tall + 4], [x - 2, y + tall + 1], [x, y + tall - 3]], m, 0.2);
  // sole and heel
  line(g, x - 9 - toe, y + tall + 8, x + 13, y + tall + 8, sole);
  rect(g, x + 8, y + tall + 7, 5, 2, sole);
  // cuff
  cylH(g, x - 1, y, 14, 3, { ...m, base: m.base + 1 });
}

export const worn_boots: Draw = (w, h) => {
  const g = buf(w, h);
  boot(g, 26, 6, 22, M.darkLeather, ru(1));
  boot(g, 16, 10, 22, M.leather, ru(1));
  // a hole and scuffs
  px(g, 13, 35, st(0));
  px(g, 14, 36, st(0));
  blotch(g, 4, 30, 30, 12, 0.2, 5, [ru(2), ru(5)]);
  for (let y = 15; y < 30; y += 3) px(g, 25, y, ru(5));
  return finish(g);
};

export const hunter_boots: Draw = (w, h) => {
  const g = buf(w, h);
  boot(g, 27, 2, 28, mat2(M.darkLeather, 0), st(1));
  boot(g, 17, 6, 28, M.darkLeather, st(1));
  // buckled straps
  for (const [bx, by] of [[17, 14], [17, 22], [27, 10]] as const) {
    line(g, bx, by, bx + 11, by, st(2));
    rect(g, bx + 6, by - 1, 3, 3, sl(6));
    px(g, bx + 7, by, sl(3));
  }
  return finish(g);
};

export const iron_sabatons: Draw = (w, h) => {
  const g = buf(w, h);
  boot(g, 27, 6, 22, M.darkSteel, sl(1), 3);
  boot(g, 17, 10, 22, M.steel, sl(1), 3);
  // lames over the foot
  for (let i = 0; i < 4; i++) line(g, 6 - i, 34 + i * 0 + i, 18 - i, 32 + i, sl(2));
  for (let y = 12; y < 30; y += 4) line(g, 16, y, 28, y, sl(3));
  px(g, 4, 39, sl(8));
  return finish(g);
};

function mat2(m: typeof M.leather, delta: number): typeof M.leather {
  return { ...m, base: m.base + delta } as typeof M.leather;
}

export const ARMOR_ART: Record<string, Draw> = {
  leather_hood,
  iron_sallet,
  plague_doctor_mask,
  templar_greathelm,
  bone_crown,
  tattered_robe,
  leather_jerkin,
  chainmail,
  hunter_coat,
  plate_cuirass,
  occult_vestments,
  leather_gloves,
  chain_gauntlets,
  plate_gauntlets,
  cloth_trousers,
  leather_greaves,
  plate_greaves,
  worn_boots,
  hunter_boots,
  iron_sabatons,
};

void [bl, cyl, gem, mirrorX, polyS, skull5, te, topEdge, vi, bar, grime];
