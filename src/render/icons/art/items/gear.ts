// Jewellery, belts, backpacks, the secure pouch and containers (GDD §7.1, §7.5).

import {
  M, PixelBuffer, type Pt, bl, bn, cyl, cylH, finish, fl, go, line, orb, poly, polyD, polyX, pts, px, rect, rod, ru, sk, sl, st, stamp,
  te, vi,
} from '../kit';
import { bead, blotch, bottle, buckle, chain, coin, cork, flame, folds, gem, rivet, skull5, strap } from '../parts';
import type { Draw } from './weapons';

const buf = (w: number, h: number): PixelBuffer => new PixelBuffer(w, h);

// ---- necklaces and medallions (1×1) -----------------------------------------------------------------------------

export const rosary: Draw = (w, h, relic) => {
  const g = buf(w, h);
  const martyr = relic === 'martyrs_rosary';
  // loop of beads
  for (let i = 0; i < 14; i++) {
    const a = Math.PI * 0.62 + (i / 13) * Math.PI * 1.76;
    const x = Math.round(12 + Math.cos(a) * 7.5);
    const y = Math.round(9 + Math.sin(a) * 6);
    bead(g, x - 1, y - 1, martyr ? 'blood' : 'rust', martyr ? 5 : 4);
  }
  // tail beads + crucifix
  for (const y of [15, 17]) bead(g, 11, y, martyr ? 'blood' : 'rust', 4);
  rect(g, 11, 19, 2, 4, martyr ? go(5) : sl(6));
  rect(g, 9, 20, 6, 1, martyr ? go(5) : sl(6));
  px(g, 12, 22, martyr ? go(3) : sl(3));
  return finish(g);
};

export const bone_charm_necklace: Draw = (w, h) => {
  const g = buf(w, h);
  // cord
  for (let x = 3; x <= 20; x++) px(g, x, 5 + Math.round(((x - 11.5) ** 2) / -18 + 4), ru(3));
  // hanging teeth and finger bones
  const charms: [number, number, number][] = [[5, 7, 4], [8, 9, 6], [12, 10, 8], [16, 9, 6], [19, 7, 4]];
  for (const [x, y, len] of charms) rod(g, x, y, x + (x < 12 ? -0.5 : 0.5), y + len, 1.1, 0.7, M.bone);
  skull5(g, 10, 15, 6);
  return finish(g);
};

export const silver_chain: Draw = (w, h) => {
  const g = buf(w, h);
  for (let i = 0; i <= 20; i++) {
    const a = Math.PI + (i / 20) * Math.PI;
    const x = Math.round(12 + Math.cos(a) * 8);
    const y = Math.round(6 - Math.sin(a) * 9);
    px(g, x, y, i % 2 ? sl(8) : sl(5));
  }
  // pendant: a silver crescent with a pale stone
  orb(g, 12, 17, 3, 3, M.silver);
  gem(g, 12, 17, 1, 1, 'teal', 5);
  rect(g, 12, 13, 1, 2, sl(6));
  return finish(g);
};

function medallionBase(g: PixelBuffer, m: typeof M.gold, ring: number): void {
  for (let i = 0; i <= 12; i++) {
    const a = Math.PI + (i / 12) * Math.PI;
    px(g, Math.round(12 + Math.cos(a) * 6), Math.round(5 - Math.sin(a) * 4), i % 2 ? sl(6) : sl(4));
  }
  rect(g, 11, 6, 2, 2, ring);
  orb(g, 12, 14, 7, 7, m);
  g.strokeEllipse(7, 9, 11, 11, ring);
}

export const medallion_of_saints: Draw = (w, h) => {
  const g = buf(w, h);
  medallionBase(g, M.gold, go(3));
  // haloed saint's head in relief
  g.strokeEllipse(9, 9, 7, 7, go(7));
  orb(g, 12, 13, 2, 2, M.brass);
  pts(g, [[11, 16], [12, 16], [13, 16], [10, 17], [14, 17]], go(3));
  return finish(g);
};

export const blood_medallion: Draw = (w, h, relic) => {
  const g = buf(w, h);
  const beast = relic === 'heart_of_the_beast';
  medallionBase(g, M.darkSteel, sl(5));
  if (beast) {
    stamp(g, `
      .rr.rr.
      rRRrrrr
      rRrrrrr
      .rrrrr.
      ..rrr..
      ...r...
    `, { r: bl(4), R: bl(6) }, 9, 11);
    pts(g, [[8, 10], [16, 10], [8, 18], [16, 18]], bn(6)); // claws
  } else {
    gem(g, 12, 14, 4, 4, 'blood', 4);
    px(g, 12, 19, bl(5));
    px(g, 12, 20, bl(4));
  }
  return finish(g);
};

export const eye_medallion: Draw = (w, h, relic) => {
  const g = buf(w, h);
  const abyss = relic === 'eye_of_the_abyss';
  medallionBase(g, abyss ? M.darkSteel : M.brass, abyss ? vi(4) : go(3));
  g.fillEllipse(7, 11, 11, 7, bn(6));
  orb(g, 12, 14, 2, 2, abyss ? M.violet : M.teal);
  px(g, 12, 14, st(0));
  px(g, 11, 13, abyss ? vi(6) : te(7));
  line(g, 7, 14, 8, 12, abyss ? vi(3) : go(2));
  if (abyss) pts(g, [[6, 18], [5, 20], [18, 18], [19, 20], [12, 21]], vi(5));
  return finish(g);
};

// ---- rings (1×1, seen at an angle) ------------------------------------------------------------------------------

function ring(g: PixelBuffer, m: typeof M.silver, band = 2): void {
  // ellipse band seen from above-front
  for (let y = 9; y <= 20; y++) {
    for (let x = 4; x <= 19; x++) {
      const nx = (x + 0.5 - 12) / 7.5;
      const ny = (y + 0.5 - 15) / 5.5;
      const d = nx * nx + ny * ny;
      const inner = ((x + 0.5 - 12) / (7.5 - band)) ** 2 + ((y + 0.5 - 15) / (5.5 - band)) ** 2;
      if (d > 1 || inner < 1) continue;
      const s = -nx * 0.9 - ny * 0.4 + (ny > 0 ? 0.3 : -0.4);
      g.plot(x, y, tone2(m, s));
    }
  }
}

function tone2(m: typeof M.silver, s: number): number {
  const b = m.base;
  const r = m.ramp;
  const step = s > 0.6 ? 2 : s > 0.15 ? 1 : s > -0.4 ? 0 : -1;
  return rampC(r, b + step);
}

function rampC(r: string, i: number): number {
  switch (r) {
    case 'steel':
      return sl(i);
    case 'gold':
      return go(i);
    case 'bone':
      return bn(i);
    case 'rust':
      return ru(i);
    default:
      return sl(i);
  }
}

export const iron_band: Draw = (w, h) => {
  const g = buf(w, h);
  ring(g, M.iron, 3);
  px(g, 15, 11, ru(4));
  px(g, 8, 18, ru(3));
  return finish(g);
};

export const silver_ring: Draw = (w, h) => {
  const g = buf(w, h);
  ring(g, M.silver, 2);
  // small set stone
  gem(g, 12, 8, 2, 2, 'teal', 5);
  return finish(g);
};

export const blood_ruby_ring: Draw = (w, h, relic) => {
  const g = buf(w, h);
  ring(g, relic === 'vicars_covenant' ? M.darkSteel : M.gold, 2);
  // claw setting + big ruby
  pts(g, [[8, 7], [16, 7], [8, 11], [16, 11]], go(5));
  gem(g, 12, 9, 4, 3, 'blood', 5);
  if (relic === 'vicars_covenant') {
    px(g, 12, 13, bl(6));
    px(g, 12, 14, bl(4));
  }
  return finish(g);
};

export const bone_ring: Draw = (w, h) => {
  const g = buf(w, h);
  ring(g, M.bone, 3);
  // carved notches
  for (const [x, y] of [[6, 13], [9, 18], [14, 19], [18, 15]] as const) px(g, x, y, bn(2));
  return finish(g);
};

export const signet_ring: Draw = (w, h) => {
  const g = buf(w, h);
  ring(g, M.gold, 2);
  // flat bezel with a stamped crest
  polyD(g, [[7, 5], [17, 5], [18, 10], [6, 10]], M.gold, 0.2);
  rect(g, 10, 6, 4, 3, go(2));
  px(g, 11, 7, go(6));
  px(g, 12, 7, go(5));
  return finish(g);
};

// ---- belts --------------------------------------------------------------------------------------------------

export const rope_belt: Draw = (w, h) => {
  const g = buf(w, h);
  // coiled rope: twisted pattern, knot at the end
  for (let x = 3; x < 42; x++) {
    for (let y = 9; y < 14; y++) {
      const twist = (x + y * 2) % 4;
      px(g, x, y + Math.round(Math.sin(x / 7) * 1.5), twist === 0 ? bn(2) : y === 9 ? bn(5) : twist === 1 ? bn(4) : bn(3));
    }
  }
  orb(g, 42, 12, 3, 3, M.oldBone);
  rod(g, 42, 14, 40, 20, 1, 0.8, M.oldBone);
  rod(g, 43, 14, 45, 19, 1, 0.8, M.oldBone);
  return finish(g);
};

export const leather_belt: Draw = (w, h) => {
  const g = buf(w, h);
  cylH(g, 3, 9, 38, 6, M.leather);
  for (let x = 5; x < 40; x += 3) px(g, x, 10, ru(5));
  for (let x = 6; x < 30; x += 6) px(g, x, 12, ru(1));
  buckle(g, 39, 7, 6, 10, M.brass);
  rect(g, 41, 11, 3, 2, ru(3));
  // quick-slot loops
  for (const x of [12, 22, 32]) {
    rect(g, x, 8, 3, 8, ru(2));
    px(g, x, 8, ru(4));
  }
  return finish(g);
};

export const bandolier: Draw = (w, h) => {
  const g = buf(w, h);
  cylH(g, 3, 10, 66, 6, M.darkLeather);
  buckle(g, 64, 8, 6, 10, M.iron);
  // five pouches / cartridge loops
  for (let i = 0; i < 5; i++) {
    const x = 6 + i * 11;
    polyD(g, [[x, 7], [x + 8, 7], [x + 8, 18], [x, 18]], M.leather, 0.2);
    rect(g, x, 7, 9, 3, ru(5));
    px(g, x + 4, 9, sl(6));
    line(g, x, 18, x + 8, 18, ru(1));
  }
  return finish(g);
};

// ---- backpacks ----------------------------------------------------------------------------------------------

/**
 * A leather bag: soft folds, dark gussets, a stitched flap with a lit edge and a shadow under it, a buckled strap
 * and worn corners. (x, y) top-left of the body, `flap` = share of the height the flap covers.
 */
function pack(g: PixelBuffer, x: number, y: number, w2: number, h2: number, m: typeof M.leather, flap = 0.4): void {
  const body: Pt[] = [[x + 2, y], [x + w2 - 2, y], [x + w2, y + 3], [x + w2 + 1, y + h2 - 4], [x + w2 - 3, y + h2], [x + 3, y + h2], [x - 1, y + h2 - 4], [x, y + 3]];
  polyD(g, body, m, 0.25);
  // creases where the full bag bulges: a dark fold with a lit lip above it
  const crease = (cx: number, cy: number, len: number) => {
    for (let i = 0; i < len; i++) {
      px(g, cx + i, cy + Math.round(Math.sin((i / len) * Math.PI) * -1.5), ru(Math.max(0, m.base - 1)));
      px(g, cx + i, cy - 1 + Math.round(Math.sin((i / len) * Math.PI) * -1.5), ru(m.base + 1));
    }
  };
  crease(x + 4, y + Math.round(h2 * 0.78), Math.round(w2 * 0.35));
  crease(x + Math.round(w2 * 0.55), y + Math.round(h2 * 0.86), Math.round(w2 * 0.3));
  // gussets (the bag's sides), darker
  for (let yy = y + 3; yy < y + h2 - 2; yy++) {
    for (const xx of [x, x + 1]) if (g.get(xx, yy) >>> 24) g.set(xx, yy, ru(Math.max(1, m.base - 1)));
    for (const xx of [x + w2 - 1, x + w2]) if (g.get(xx, yy) >>> 24) g.set(xx, yy, ru(Math.max(0, m.base - 2)));
  }
  // bottom seam
  for (let xx = x + 3; xx < x + w2 - 2; xx += 2) px(g, xx, y + h2 - 3, bn(3));
  // the flap: lighter, rounded bottom, stitched border, lit top edge, shadow below
  const fy = y + Math.round(h2 * flap);
  const flapPoly: Pt[] = [[x - 1, y - 1], [x + w2 + 1, y - 1], [x + w2 + 1, fy - 3], [x + w2 - 3, fy], [x + 3, fy], [x - 1, fy - 3]];
  polyD(g, flapPoly, { ...m, base: m.base + 1 }, 0.3);
  for (let xx = x + 3; xx <= x + w2 - 3; xx++) g.set(xx, fy + 1, ru(1));
  for (let xx = x; xx <= x + w2; xx++) g.plot(xx, y - 1, ru(m.base + 2));
  for (let xx = x + 3; xx <= x + w2 - 3; xx += 2) px(g, xx, fy - 2, bn(3));
  for (let yy = y + 1; yy < fy - 3; yy += 2) {
    px(g, x + 1, yy, bn(3));
    px(g, x + w2 - 1, yy, bn(2));
  }
  // buckled strap from the flap down the body
  const sx = x + Math.floor(w2 / 2) - 1;
  for (let yy = fy - 5; yy < Math.min(y + h2 - 4, fy + 8); yy++) {
    g.set(sx, yy, ru(2));
    g.set(sx + 1, yy, ru(3));
    g.set(sx + 2, yy, ru(2));
  }
  buckle(g, sx - 1, fy - 2, 5, 5, M.brass);
  // worn corners
  blotch(g, x - 1, y + h2 - 8, 6, 8, 0.4, 17, [ru(m.base + 1)], 2);
  blotch(g, x + w2 - 5, y - 1, 6, 6, 0.4, 18, [ru(m.base + 2)], 2);
}

export const satchel: Draw = (w, h) => {
  const g = buf(w, h);
  // shoulder strap
  g.strokeEllipse(8, 2, 32, 40, ru(2));
  g.strokeEllipse(9, 3, 30, 38, ru(4));
  rect(g, 8, 20, 3, 6, sl(5));
  rect(g, 37, 20, 3, 6, sl(4));
  pack(g, 6, 24, 36, 42, M.leather, 0.5);
  return finish(g);
};

export const rucksack: Draw = (w, h) => {
  const g = buf(w, h);
  // bedroll on top, tied
  cylH(g, 9, 3, 54, 10, M.redCloth);
  g.fillEllipse(6, 3, 7, 10, bl(4));
  g.strokeEllipse(7, 5, 4, 6, bl(2));
  px(g, 9, 8, bl(5));
  for (const x of [20, 52]) {
    rect(g, x, 2, 2, 12, ru(2));
    px(g, x, 2, ru(4));
  }
  // side pockets (behind the body)
  folds(g, [[2, 34], [10, 32], [10, 62], [4, 63], [2, 58]], M.darkLeather, 4, 3);
  folds(g, [[62, 32], [70, 34], [70, 58], [68, 63], [62, 62]], M.darkLeather, 4, 4);
  pack(g, 9, 14, 54, 54, M.leather, 0.42);
  // a tin cup on a hook and a coil of rope
  cyl(g, 4, 44, 6, 6, M.iron);
  px(g, 5, 45, sl(7));
  g.strokeEllipse(62, 44, 9, 9, bn(4));
  g.strokeEllipse(63, 45, 7, 7, bn(3));
  return finish(g);
};

export const gravedigger_pack: Draw = (w, h) => {
  const g = buf(w, h);
  // a wooden frame pack: two uprights and crossbars, a burlap sack lashed on, a red blanket roll on top,
  // a shovel blade strapped to the right, a lantern hanging on the left
  for (const x of [9, 61]) cyl(g, x - 1, 6, 4, 88, M.darkWood);
  cylH(g, 7, 8, 59, 3, M.darkWood);
  cylH(g, 7, 86, 59, 3, M.darkWood);
  // the sack (burlap: bone ramp, coarse weave)
  const sack: Pt[] = [[14, 20], [58, 18], [62, 30], [62, 80], [56, 86], [16, 86], [10, 80], [10, 30]];
  folds(g, sack, { ramp: 'bone', base: 3, shadow: 1, light: 1 }, 6, 7);
  g.map((c, x, y) => (y > 18 && y < 86 && x > 10 && x < 62 && (x + y * 3) % 7 === 0 && c === bn(3) ? bn(2) : c));
  // cinched neck of the sack + blanket roll
  cylH(g, 14, 12, 44, 9, M.redCloth);
  g.fillEllipse(10, 12, 7, 9, bl(4));
  g.strokeEllipse(11, 14, 4, 5, bl(2));
  // rope lashings across the sack
  for (const y of [36, 62]) {
    for (let x = 9; x <= 63; x++) {
      px(g, x, y + (x % 4 < 2 ? 0 : 1), (x + y) % 3 === 0 ? bn(2) : bn(4));
    }
  }
  // the shovel lashed on the right
  polyX(g, [[66, 26], [71, 30], [71, 48], [68, 51], [64, 51], [62, 48], [62, 30]], M.iron, 0.2);
  blotch(g, 62, 40, 10, 12, 0.5, 33, [ru(2), ru(3)], 2);
  cyl(g, 65, 51, 3, 30, M.wood);
  // the lantern on the left
  g.strokeEllipse(1, 50, 6, 5, sl(5));
  cyl(g, 0, 55, 8, 2, M.iron);
  rect(g, 1, 57, 6, 9, go(5));
  rect(g, 2, 59, 4, 5, go(6));
  px(g, 3, 61, go(7));
  for (const x of [1, 6]) for (let y = 57; y < 66; y++) px(g, x, y, sl(3));
  cyl(g, 0, 66, 8, 2, M.iron);
  // a skull tied to the top bar
  skull5(g, 34, 2, 6);
  line(g, 36, 7, 36, 9, bn(3));
  return finish(g);
};

export const pilgrim_reliquary: Draw = (w, h) => {
  const g = buf(w, h);
  // a wooden shrine cabinet carried on the back: gabled roof, open doors, a saint's icon, candles
  polyD(g, [[48, 2], [88, 22], [84, 24], [48, 8], [12, 24], [8, 22]], M.darkWood);
  for (let i = 0; i < 40; i += 4) px(g, 48 - i, 4 + Math.round(i / 2), go(4));
  polyX(g, [[14, 22], [82, 22], [82, 90], [14, 90]], M.wood, 0.1);
  // the niche
  rect(g, 24, 30, 48, 48, st(1));
  g.fillEllipse(24, 22, 48, 20, st(1));
  // the icon: a gilt panel, a saint with a halo, a red mantle, praying hands
  rect(g, 33, 35, 30, 40, go(3));
  rect(g, 34, 36, 28, 38, go(5));
  rect(g, 36, 38, 24, 34, bl(1));
  g.fillEllipse(39, 39, 18, 16, go(6));
  g.fillEllipse(41, 41, 14, 12, go(4));
  orb(g, 48, 47, 4, 5, { ramp: 'flesh', base: 4, shadow: 2, light: 1 });
  pts(g, [[46, 47], [50, 47]], st(1));
  px(g, 48, 50, fl(2));
  polyX(g, [[39, 54], [57, 54], [60, 72], [36, 72]], M.redCloth, 0.2);
  line(g, 48, 55, 48, 71, bl(1));
  orb(g, 48, 58, 2, 2, { ramp: 'flesh', base: 4, shadow: 2, light: 1 });
  // open doors with iron hinges and painted crosses
  polyX(g, [[4, 28], [14, 26], [14, 86], [4, 84]], M.darkWood);
  polyX(g, [[82, 26], [92, 28], [92, 84], [82, 86]], M.darkWood, -0.3);
  for (const [x0, top] of [[8, 40], [86, 40]] as const) {
    rect(g, x0, top, 2, 14, go(4));
    rect(g, x0 - 2, top + 4, 6, 2, go(4));
  }
  for (const y of [34, 76]) {
    rect(g, 12, y, 4, 2, sl(4));
    rect(g, 81, y, 4, 2, sl(3));
  }
  // candles on the sill, wax dripping
  for (const x of [27, 66]) {
    rect(g, x, 68, 3, 10, bn(6));
    px(g, x, 72, bn(7));
    px(g, x - 1, 76, bn(5));
    flame(g, x + 1, 67, 4, 1, x);
  }
  // base drawer, carrying straps
  cylH(g, 12, 82, 72, 8, M.darkWood);
  rect(g, 44, 84, 8, 3, go(4));
  px(g, 47, 85, go(6));
  for (const x of [20, 74]) strap(g, x, 24, x, 88, 2, M.darkLeather);
  return finish(g);
};

export const reliquary_pouch: Draw = (w, h) => {
  const g = buf(w, h);
  // drawstring top
  rod(g, 8, 6, 16, 6, 1, 1, M.oldBone);
  polyX(g, [[7, 9], [17, 9], [19, 14], [20, 34], [17, 42], [7, 42], [4, 34], [5, 14]], M.redCloth, 0.15);
  polyX(g, [[8, 5], [16, 5], [17, 10], [7, 10]], M.redCloth, 0.3);
  line(g, 6, 11, 18, 11, bn(3));
  // a gilt cross clasp
  rect(g, 11, 18, 3, 13, go(5));
  rect(g, 8, 21, 9, 3, go(5));
  px(g, 11, 18, go(7));
  px(g, 12, 22, gem2());
  for (let y = 32; y < 41; y += 2) px(g, 12, y, go(3));
  return finish(g);
};

function gem2(): number {
  return bl(6);
}

export const scroll_case: Draw = (w, h) => {
  const g = buf(w, h);
  // leather tube with brass caps and a strap
  cyl(g, 7, 7, 10, 34, M.leather);
  cyl(g, 6, 3, 12, 6, M.brass);
  cyl(g, 6, 39, 12, 5, M.brass);
  px(g, 11, 2, go(6));
  strap(g, 7, 14, 17, 34, 2, M.darkLeather);
  for (let y = 12; y < 38; y += 4) px(g, 9, y, ru(5));
  return finish(g);
};

export const apothecary_box: Draw = (w, h) => {
  const g = buf(w, h);
  // open wooden box with bottles inside
  polyX(g, [[4, 18], [44, 18], [44, 44], [4, 44]], M.wood, 0.1);
  rect(g, 6, 20, 36, 8, st(1));
  // lid tilted back
  polyD(g, [[6, 4], [42, 4], [44, 17], [4, 17]], M.darkWood, 0.2);
  rect(g, 14, 8, 20, 6, bn(5));
  rect(g, 22, 9, 4, 4, bl(4));
  rect(g, 23, 8, 2, 6, bl(4));
  rect(g, 20, 10, 8, 2, bl(4));
  // bottles peeking out
  const bottles: [number, 'blood' | 'sick' | 'teal' | 'gold'][] = [[8, 'blood'], [16, 'sick'], [24, 'teal'], [32, 'gold']];
  for (const [x, r] of bottles) {
    bottle(g, x, 20, 7, 10, r, 0.7, false);
    cork(g, x + 3.5, 17, 3, 3);
  }
  // brass corners, latch
  for (const [x, y] of [[4, 18], [42, 18], [4, 42], [42, 42]] as const) rect(g, x, y, 3, 3, go(4));
  rect(g, 22, 32, 4, 5, go(4));
  px(g, 23, 33, go(6));
  return finish(g);
};

export const coin_purse: Draw = (w, h) => {
  const g = buf(w, h);
  orb(g, 12, 15, 8, 7, M.leather);
  polyX(g, [[9, 4], [15, 4], [16, 9], [8, 9]], M.leather, 0.3);
  line(g, 7, 9, 17, 9, bn(3));
  pts(g, [[17, 10], [18, 11], [19, 13]], bn(3));
  coin(g, 17, 19, 3, M.gold, false);
  coin(g, 13, 20, 2, M.gold, false);
  px(g, 9, 13, ru(5));
  return finish(g);
};

export const relic_case: Draw = (w, h) => {
  const g = buf(w, h);
  // dark ebony casket with a domed lid, bone corners and a lock
  polyX(g, [[4, 18], [44, 18], [44, 42], [4, 42]], M.darkWood, 0.1);
  for (let x = 4; x <= 44; x++) {
    const top = 18 - Math.round(Math.sin(((x - 4) / 40) * Math.PI) * 8);
    for (let y = top; y < 18; y++) px(g, x, y, y === top ? ru(4) : x < 24 ? ru(3) : ru(2));
  }
  line(g, 4, 18, 44, 18, go(3));
  for (const [x, y] of [[4, 16], [41, 16], [4, 39], [41, 39]] as const) skull5(g, x, y, 6);
  // lock plate with keyhole
  rect(g, 20, 20, 8, 9, go(4));
  px(g, 20, 20, go(6));
  px(g, 23, 23, st(0));
  px(g, 24, 23, st(0));
  rect(g, 23, 24, 2, 3, st(0));
  // bone bands
  for (const x of [14, 34]) for (let y = 12; y < 42; y++) px(g, x, y, y % 3 === 0 ? bn(3) : bn(5));
  return finish(g);
};

export const GEAR_ART: Record<string, Draw> = {
  rosary,
  bone_charm_necklace,
  silver_chain,
  medallion_of_saints,
  blood_medallion,
  eye_medallion,
  iron_band,
  silver_ring,
  blood_ruby_ring,
  bone_ring,
  signet_ring,
  rope_belt,
  leather_belt,
  bandolier,
  satchel,
  rucksack,
  gravedigger_pack,
  pilgrim_reliquary,
  reliquary_pouch,
  scroll_case,
  apothecary_box,
  coin_purse,
  relic_case,
};

void [bl, blotch, chain, poly, rivet, sk, vi];
