// Jewellery, belts, backpacks, the secure pouch and containers (GDD §7.1, §7.5).

import {
  M, PixelBuffer, type Pt, bl, bn, cyl, cylH, finish, go, line, orb, poly, polyD, polyX, pts, px, rect, rod, ru, sk, sl, st, stamp,
  te, vi,
} from '../kit';
import { bead, blotch, bottle, buckle, chain, coin, cork, folds, gem, rivet, skull5, strap } from '../parts';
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

function pack(g: PixelBuffer, x: number, y: number, w2: number, h2: number, m: typeof M.leather, flap = 0.4): void {
  // body with rounded bottom, a flap over the top part
  polyX(g, [[x + 2, y], [x + w2 - 2, y], [x + w2, y + 3], [x + w2, y + h2 - 3], [x + w2 - 3, y + h2], [x + 3, y + h2], [x, y + h2 - 3], [x, y + 3]], m, 0.1);
  const fy = y + Math.round(h2 * flap);
  polyX(g, [[x - 1, y + 1], [x + w2 + 1, y + 1], [x + w2 + 1, fy], [x + w2 / 2, fy + 3], [x - 1, fy]], { ...m, base: m.base + 1 }, 0.2);
  line(g, x - 1, fy, x + w2 / 2, fy + 3, ru(1));
  line(g, x + w2 / 2, fy + 3, x + w2 + 1, fy, ru(1));
}

export const satchel: Draw = (w, h) => {
  const g = buf(w, h);
  // shoulder strap
  g.strokeEllipse(8, 2, 32, 40, ru(2));
  g.strokeEllipse(9, 3, 30, 38, ru(4));
  pack(g, 6, 24, 36, 40, M.leather, 0.45);
  buckle(g, 21, 43, 6, 6);
  for (let x = 8; x < 41; x += 3) px(g, x, 62, ru(5));
  return finish(g);
};

export const rucksack: Draw = (w, h) => {
  const g = buf(w, h);
  // bedroll on top
  cylH(g, 10, 4, 52, 9, M.redCloth);
  for (const x of [20, 50]) rect(g, x, 3, 2, 11, ru(2));
  g.fillEllipse(8, 4, 6, 9, bl(4));
  g.fillEllipse(9, 6, 3, 5, bl(2));
  pack(g, 9, 13, 54, 54, M.leather, 0.38);
  // side pockets
  polyX(g, [[4, 38], [10, 36], [10, 60], [5, 60]], M.darkLeather, 0.2);
  polyX(g, [[62, 36], [68, 38], [67, 60], [62, 60]], M.darkLeather, -0.2);
  buckle(g, 33, 33, 6, 7);
  strap(g, 36, 40, 36, 62, 2, M.darkLeather);
  // tin cup hanging
  cyl(g, 14, 48, 6, 6, M.iron);
  return finish(g);
};

export const gravedigger_pack: Draw = (w, h) => {
  const g = buf(w, h);
  // a frame pack: wooden frame, sacks, a shovel blade and a lantern hook
  for (const x of [8, 62]) cyl(g, x - 1, 4, 3, 88, M.darkWood);
  for (const y of [8, 46, 86]) cylH(g, 7, y, 57, 3, M.darkWood);
  folds(g, [[12, 12], [60, 12], [62, 44], [10, 44]], M.cloth, 5, 2);
  folds(g, [[11, 48], [61, 48], [63, 84], [9, 84]], M.leather, 6, 3);
  // rope lashings
  for (const y of [22, 34, 60, 74]) {
    line(g, 9, y, 63, y + 1, bn(3));
    line(g, 9, y + 1, 63, y + 2, bn(2));
  }
  // shovel blade lashed to the side + lantern
  polyX(g, [[66, 30], [71, 34], [71, 50], [66, 52], [62, 48], [62, 34]], M.iron);
  rect(g, 63, 52, 3, 16, ru(4));
  g.strokeEllipse(1, 54, 6, 5, sl(5));
  rect(g, 1, 58, 6, 9, go(5));
  px(g, 3, 61, go(7));
  for (const x of [1, 6]) for (let y = 58; y < 67; y++) px(g, x, y, sl(3));
  // a skull tied on top
  skull5(g, 33, 2, 6);
  return finish(g);
};

export const pilgrim_reliquary: Draw = (w, h) => {
  const g = buf(w, h);
  // a wooden shrine cabinet carried on the back: gabled roof, open doors, a saint's icon, candles
  polyD(g, [[48, 2], [88, 22], [84, 24], [48, 8], [12, 24], [8, 22]], M.darkWood);
  polyX(g, [[14, 22], [82, 22], [82, 90], [14, 90]], M.wood, 0.1);
  // the niche
  rect(g, 24, 30, 48, 48, st(1));
  g.fillEllipse(24, 22, 48, 20, st(1));
  // the icon: a gilt saint with a halo
  rect(g, 34, 36, 28, 38, go(3));
  rect(g, 36, 38, 24, 34, bl(2));
  g.strokeEllipse(40, 40, 16, 14, go(6));
  orb(g, 48, 47, 4, 5, M.flesh);
  polyX(g, [[40, 54], [56, 54], [58, 72], [38, 72]], M.redCloth, 0.2);
  pts(g, [[46, 47], [50, 47]], st(0));
  // open doors with iron hinges
  polyX(g, [[4, 28], [14, 26], [14, 86], [4, 84]], M.darkWood);
  polyX(g, [[82, 26], [92, 28], [92, 84], [82, 86]], M.darkWood, -0.3);
  for (const y of [34, 76]) {
    rect(g, 12, y, 4, 2, sl(4));
    rect(g, 81, y, 4, 2, sl(3));
  }
  // candles on the sill
  for (const x of [28, 66]) {
    rect(g, x, 70, 3, 8, bn(6));
    px(g, x + 1, 68, go(6));
    px(g, x + 1, 67, go(7));
  }
  // base drawer, straps
  cylH(g, 12, 82, 72, 8, M.darkWood);
  rect(g, 44, 84, 8, 3, go(4));
  for (const x of [20, 74]) strap(g, x, 24, x, 88, 2, M.darkLeather);
  return finish(g);
};

// ---- pouch and containers -----------------------------------------------------------------------------------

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
