// Consumables, oils, ammo and runes (GDD §4.2, §5.1, §7.5). Medicine reads by shape first (roll, strap, slats,
// bottle), colour second; vials share one glass language with the toolkit reference vial.

import {
  M, PixelBuffer, type Pt, bl, bn, cyl, cylH, finish, fl, go, line, orb, poly, polyD, polyX, pts, px, rect, rod, ru, sk, sl, st,
  stamp, te, vi, type RampName,
} from '../kit';
import { bar, bladeV, blotch, bottle, buckle, coin, cork, flame, gem, grime, grip, knob, neck, strap } from '../parts';
import type { Draw } from './weapons';

const buf = (w: number, h: number): PixelBuffer => new PixelBuffer(w, h);

// ---- field medicine ---------------------------------------------------------------------------------------------

export const bandage: Draw = (w, h) => {
  const g = buf(w, h);
  // a rolled bandage (cylinder seen at an angle) with a loose, blood-spotted tail
  cyl(g, 5, 7, 12, 11, M.parchment);
  g.fillEllipse(13, 6, 7, 13, bn(6));
  g.strokeEllipse(13, 6, 7, 13, bn(4));
  g.strokeEllipse(15, 9, 3, 7, bn(3));
  for (let y = 8; y < 18; y += 2) line(g, 6, y, 13, y, bn(4));
  g.fillEllipse(3, 6, 5, 13, bn(5));
  // tail across the bottom
  polyX(g, [[5, 17], [12, 17], [20, 20], [21, 22], [14, 22], [4, 20]], M.parchment, 0.3);
  pts(g, [[15, 20], [16, 21], [17, 20], [9, 19]], bl(4));
  return finish(g);
};

export const tourniquet: Draw = (w, h) => {
  const g = buf(w, h);
  // a strap loop with a windlass stick and a buckle
  g.strokeEllipse(3, 4, 18, 13, ru(4));
  g.strokeEllipse(4, 5, 16, 11, ru(2));
  g.strokeEllipse(5, 6, 14, 9, ru(4));
  rod(g, 3, 19, 20, 9, 1.4, 1.4, M.wood);
  knob(g, 3, 19, 1, M.darkWood);
  buckle(g, 9, 14, 5, 5, M.iron);
  strap(g, 14, 17, 20, 21, 2, M.leather);
  pts(g, [[7, 9], [8, 10]], bl(4));
  return finish(g);
};

export const splint: Draw = (w, h) => {
  const g = buf(w, h);
  // two wooden slats bound with linen
  cyl(g, 6, 3, 5, 42, M.wood);
  cyl(g, 13, 4, 5, 42, M.darkWood);
  for (const y of [9, 22, 35]) {
    cylH(g, 4, y, 16, 4, M.parchment);
    line(g, 4, y + 3, 19, y + 3, bn(3));
  }
  pts(g, [[20, 11], [21, 12], [21, 13], [20, 24], [21, 25]], bn(5));
  return finish(g);
};

export const antiseptic: Draw = (w, h) => {
  const g = buf(w, h);
  // small square bottle, amber, with a white label and a cross
  neck(g, 12, 4, 6, 4);
  cork(g, 12, 2, 4, 3);
  bottle(g, 5, 6, 14, 15, 'gold', 0.8, false, 3);
  rect(g, 7, 11, 10, 7, bn(6));
  rect(g, 11, 12, 2, 5, bl(5));
  rect(g, 9, 14, 6, 1, bl(5));
  return finish(g);
};

export const field_surgery_kit: Draw = (w, h) => {
  const g = buf(w, h);
  // an unrolled leather instrument roll: saw, scalpel, forceps, needle and thread
  polyD(g, [[3, 10], [45, 10], [45, 42], [3, 42]], M.leather, 0.2);
  rect(g, 5, 12, 39, 28, ru(2));
  for (let x = 8; x < 42; x += 6) for (let y = 14; y < 38; y += 2) px(g, x, y, ru(1));
  // rolled flap at the top
  cylH(g, 2, 3, 44, 8, M.darkLeather);
  // instruments in their loops
  rect(g, 8, 14, 5, 22, sl(5)); // bone saw blade
  for (let y = 14; y < 36; y += 2) px(g, 13, y, sl(3));
  rect(g, 8, 34, 5, 4, ru(4));
  bladeV(g, 20, 14, 26, (t) => (t < 0.3 ? 0 : 1), { base: 6 }); // scalpel
  cyl(g, 19, 27, 3, 10, M.bone);
  line(g, 26, 14, 28, 34, sl(6)); // forceps
  line(g, 29, 14, 28, 34, sl(4));
  line(g, 34, 15, 34, 30, sl(7)); // needle
  line(g, 35, 15, 40, 36, bn(5)); // thread
  pts(g, [[36, 22], [37, 26], [39, 31]], bl(4));
  buckle(g, 40, 22, 5, 7, M.brass);
  return finish(g);
};

export const smelling_salts: Draw = (w, h) => {
  const g = buf(w, h);
  // a squat vial of crystals with a silver cap and pungent fumes
  cyl(g, 8, 4, 8, 4, M.silver);
  px(g, 12, 3, sl(7));
  bottle(g, 6, 8, 12, 13, 'teal', 0.7, true, 5);
  for (const [x, y] of [[9, 15], [11, 17], [13, 14], [14, 17], [10, 18]] as const) px(g, x, y, bn(7));
  // fumes
  pts(g, [[17, 4], [18, 3], [19, 4], [20, 2], [5, 3], [4, 2]], sk(6));
  return finish(g);
};

// post-MVP item durability (ADR 0031): the field repair kit
export const repair_kit: Draw = (w, h) => {
  const g = buf(w, h);
  // an oilcloth roll opened under a whetstone and a little hammer, rivets spilled beside it
  polyD(g, [[2, 12], [20, 10], [21, 19], [3, 21]], M.darkCloth, 0.2);
  cylH(g, 2, 9, 18, 4, M.cloth);
  // whetstone, long and grey, worn hollow in the middle
  polyD(g, [[4, 14], [14, 12], [15, 16], [5, 18]], M.stone, 0.3);
  line(g, 7, 15, 12, 14, st(4));
  // hammer: iron head, wooden haft
  rod(g, 11, 9, 18, 4, 1, 1, M.wood);
  rect(g, 16, 2, 5, 4, sl(4));
  rect(g, 16, 2, 5, 1, sl(6));
  px(g, 20, 4, sl(2));
  // rivets
  pts(g, [[16, 16], [18, 17], [17, 19], [19, 15]], sl(6));
  pts(g, [[17, 17], [19, 18]], sl(3));
  return finish(g);
};

/** The blood vial family: reference vial (toolkit), sized and coloured per item. */
function vial(g: PixelBuffer, cx: number, top: number, r: number, liquid: RampName, lbase = 4, capRamp: 'rust' | 'gold' | 'steel' = 'rust'): void {
  const capM = capRamp === 'gold' ? M.brass : capRamp === 'steel' ? M.silver : M.rust;
  cyl(g, cx - 2, top, 4, 3, capM);
  neck(g, cx, top + 3, top + 6, 4);
  bottle(g, cx - r, top + 6, r * 2, r * 2, liquid, 0.72, true, lbase);
}

export const blood_vial: Draw = (w, h) => {
  const g = buf(w, h);
  vial(g, 12, 2, 7, 'blood', 4);
  return finish(g);
};

export const greater_blood_vial: Draw = (w, h) => {
  const g = buf(w, h);
  vial(g, 12, 2, 7, 'blood', 5, 'gold');
  // gilt filigree: a band round the belly and claws gripping it
  line(g, 4, 15, 20, 15, go(5));
  line(g, 5, 16, 19, 16, go(3));
  for (const x of [6, 12, 18]) {
    px(g, x, 14, go(6));
    px(g, x, 17, go(3));
  }
  px(g, 8, 12, bl(7));
  px(g, 9, 11, bl(7));
  return finish(g);
};

export const laudanum: Draw = (w, h) => {
  const g = buf(w, h);
  // tall dark-brown bottle, poppy label
  cork(g, 12, 2, 4, 3);
  neck(g, 12, 5, 7, 4);
  bottle(g, 7, 7, 10, 15, 'rust', 0.9, false, 2);
  rect(g, 8, 12, 8, 6, bn(5));
  orb(g, 12, 14, 2, 2, M.redCloth);
  px(g, 12, 14, st(0));
  line(g, 12, 16, 12, 17, sk(4));
  return finish(g);
};

export const antidote: Draw = (w, h) => {
  const g = buf(w, h);
  cork(g, 12, 2, 4, 3, 'sick');
  neck(g, 12, 5, 7, 4);
  bottle(g, 5, 7, 14, 15, 'sick', 0.75, true, 5);
  // a snake-and-bowl mark
  pts(g, [[10, 15], [11, 14], [12, 15], [13, 16], [14, 15]], bn(6));
  return finish(g);
};

export const ration: Draw = (w, h) => {
  const g = buf(w, h);
  // a loaf and a strip of jerky on cloth
  polyX(g, [[2, 15], [22, 14], [21, 22], [3, 22]], M.cloth, 0.3);
  orb(g, 10, 12, 7, 5, M.wood);
  for (const x of [7, 10, 13]) line(g, x, 9, x + 1, 11, ru(6));
  rod(g, 14, 18, 21, 9, 1.6, 1.3, { ramp: 'blood', base: 2, shadow: 1, light: 1 });
  pts(g, [[17, 13], [19, 11]], bl(4));
  return finish(g);
};

export const torch_bundle: Draw = (w, h) => {
  const g = buf(w, h);
  // three unlit torches tied together
  for (const [x, d] of [[7, -1], [12, 0], [17, 1]] as const) {
    rod(g, x, 12, x + d * 2, 44, 1.5, 1.2, d > 0 ? M.darkWood : M.wood);
    for (let y = 4; y < 13; y++) for (let xx = x - 2; xx <= x + 2; xx++) px(g, xx, y, (xx + y) % 3 === 0 ? st(1) : xx < x ? ru(3) : ru(2));
  }
  for (const y of [22, 34]) cylH(g, 5, y, 15, 3, M.oldBone);
  return finish(g);
};

export const lethe_water: Draw = (w, h) => {
  const g = buf(w, h);
  // a pale flask of forgetting: clear teal water, drowned sigil
  cork(g, 12, 2, 4, 3, 'teal');
  neck(g, 12, 5, 7, 4);
  bottle(g, 4, 7, 16, 15, 'teal', 0.68, true, 5);
  g.strokeEllipse(9, 14, 7, 5, te(7));
  px(g, 12, 16, te(7));
  return finish(g);
};

export const return_bell: Draw = (w, h) => {
  const g = buf(w, h);
  // a bronze hand bell with a wooden grip
  rod(g, 12, 3, 12, 7, 1.5, 1.5, M.wood);
  knob(g, 12, 3, 1, M.darkWood);
  polyX(g, [[9, 8], [15, 8], [17, 12], [18, 17], [20, 19], [4, 19], [6, 17], [7, 12]], M.brass, 0.2);
  line(g, 5, 18, 19, 18, go(6));
  line(g, 5, 19, 19, 19, go(2));
  orb(g, 12, 20, 1, 1, M.iron);
  // sound lines
  pts(g, [[3, 9], [2, 11], [21, 9], [21, 11]], bn(5));
  return finish(g);
};

// ---- oils -------------------------------------------------------------------------------------------------------

function flask(g: PixelBuffer, liquid: RampName, lbase: number, wax: RampName): void {
  cork(g, 12, 2, 4, 3, wax);
  neck(g, 12, 5, 8, 4);
  bottle(g, 5, 8, 14, 14, liquid, 0.7, true, lbase);
}

export const fire_oil: Draw = (w, h) => {
  const g = buf(w, h);
  flask(g, 'gold', 4, 'rust');
  // an oily rag tied at the neck
  polyX(g, [[14, 5], [19, 4], [21, 9], [17, 8]], M.redCloth, 0.2);
  flame(g, 20, 5, 4, 1.2, 3);
  return finish(g);
};

export const holy_water: Draw = (w, h) => {
  const g = buf(w, h);
  cork(g, 12, 2, 4, 3, 'gold');
  neck(g, 12, 5, 8, 4);
  bottle(g, 5, 8, 14, 14, 'teal', 0.72, true, 6);
  rect(g, 11, 11, 2, 9, go(6));
  rect(g, 8, 13, 8, 2, go(6));
  px(g, 11, 11, go(7));
  return finish(g);
};

export const frost_resin: Draw = (w, h) => {
  const g = buf(w, h);
  // a squat jar of pale-blue resin, frost crystals on the glass
  cyl(g, 5, 3, 14, 4, M.darkWood);
  bottle(g, 4, 7, 16, 15, 'teal', 0.85, false, 4);
  for (const [x, y] of [[6, 9], [7, 8], [8, 9], [7, 10], [16, 18], [17, 17], [18, 18], [17, 19]] as const) px(g, x, y, te(7));
  return finish(g);
};

// ---- ammo, bombs, knives ----------------------------------------------------------------------------------------

export const quicksilver_bullets: Draw = (w, h) => {
  const g = buf(w, h);
  // a small pile of silver balls, one paper cartridge
  for (const [x, y] of [[6, 16], [11, 17], [16, 16], [8, 12], [14, 12], [11, 8]] as const) {
    orb(g, x, y, 3, 3, M.silver);
    px(g, x - 1, y - 1, sl(8));
  }
  rod(g, 15, 20, 20, 7, 1.5, 1.5, M.parchment);
  px(g, 20, 7, sl(6));
  return finish(g);
};

export const fire_bomb: Draw = (w, h) => {
  const g = buf(w, h);
  orb(g, 11, 14, 7, 7, M.darkSteel);
  cyl(g, 9, 6, 5, 2, M.brass);
  // fuse + spark
  pts(g, [[12, 5], [13, 4], [14, 4], [15, 3]], bn(3));
  px(g, 16, 3, go(7));
  pts(g, [[17, 4], [17, 2], [15, 2]], go(5));
  // a band and a warning mark
  line(g, 5, 14, 17, 14, ru(4));
  px(g, 8, 10, sl(6));
  px(g, 7, 11, sl(5));
  return finish(g);
};

export const throwing_knives: Draw = (w, h) => {
  const g = buf(w, h);
  // three knives fanned
  for (const [x0, y0, x1, y1] of [[5, 21, 9, 3], [10, 21, 12, 2], [15, 21, 18, 4]] as const) {
    rod(g, x0, y0, (x0 + x1) / 2, (y0 + y1) / 2 + 3, 1, 1, M.darkLeather);
    rod(g, (x0 + x1) / 2, (y0 + y1) / 2 + 3, x1, y1, 1.3, 0.3, M.steel);
  }
  bar(g, 4, 19, 14, 2, M.iron);
  return finish(g);
};

// ---- runes ------------------------------------------------------------------------------------------------------

const RUNE_LOOK: Record<string, { r: RampName; base: number; glyph: string[] }> = {
  rune_flame: { r: 'gold', base: 5, glyph: ['....#....', '...##....', '...###.#.', '..####.#.', '.#######.', '.##.#.##.', '.#..#..#.', '.#.....#.', '..#####..'] },
  rune_frost: { r: 'teal', base: 6, glyph: ['....#....', '.#..#..#.', '..#.#.#..', '...###...', '#########', '...###...', '..#.#.#..', '.#..#..#.', '....#....'] },
  rune_storm: { r: 'steel', base: 7, glyph: ['.....###.', '....###..', '...###...', '..#######', '.....###.', '....###..', '...###...', '..##.....', '.#.......'] },
  rune_blood: { r: 'blood', base: 6, glyph: ['....#....', '...###...', '...###...', '..#####..', '.###.###.', '.##...##.', '.###.###.', '..#####..', '...###...'] },
  rune_holy: { r: 'gold', base: 7, glyph: ['...###...', '..#.#.#..', '.#..#..#.', '.#######.', '....#....', '....#....', '....#....', '....#....', '...###...'] },
  rune_void: { r: 'violet', base: 6, glyph: ['..#####..', '.#.....#.', '#..###..#', '#.#...#.#', '#.#.#.#.#', '#.#..##.#', '#..#....#', '.#..###..', '..#......'] },
};

export const runeArt: Draw = (w, h, _relic, baseId) => {
  const g = buf(w, h);
  const look = RUNE_LOOK[baseId ?? ''] ?? RUNE_LOOK['rune_void']!;
  // a cut standing stone; the carved panel is rimmed in the element's colour and the glyph glows in it
  polyD(g, [[7, 2], [16, 2], [21, 6], [21, 19], [17, 22], [5, 22], [2, 18], [3, 6]], M.stone, 0.1);
  line(g, 3, 18, 17, 21, st(4));
  for (let y = 5; y <= 19; y++) {
    for (let x = 5; x <= 18; x++) {
      const edge = x === 5 || y === 5 || x === 18 || y === 19;
      g.set(x, y, edge ? rampC(look.r, Math.max(1, look.base - 3)) : st(3));
    }
  }
  for (let i = 0; i < look.glyph.length; i++) {
    const row = look.glyph[i]!;
    for (let j = 0; j < row.length; j++) {
      if (row[j] !== '#') continue;
      px(g, 7 + j + 1, 7 + i + 1, st(1)); // carved shadow
    }
  }
  for (let i = 0; i < look.glyph.length; i++) {
    const row = look.glyph[i]!;
    for (let j = 0; j < row.length; j++) {
      if (row[j] !== '#') continue;
      px(g, 7 + j, 7 + i, j + i < 7 ? rampC(look.r, look.base + 1) : rampC(look.r, look.base));
    }
  }
  // chips on the corners
  g.set(16, 2, 0);
  g.set(5, 22, 0);
  return finish(g);
};

function rampC(r: RampName, i: number): number {
  switch (r) {
    case 'gold':
      return go(i);
    case 'teal':
      return te(i);
    case 'steel':
      return sl(i);
    case 'blood':
      return bl(i);
    case 'violet':
      return vi(i);
    default:
      return bn(i);
  }
}

export const CONSUMABLE_ART: Record<string, Draw> = {
  bandage,
  tourniquet,
  splint,
  antiseptic,
  field_surgery_kit,
  smelling_salts,
  blood_vial,
  greater_blood_vial,
  laudanum,
  antidote,
  ration,
  torch_bundle,
  lethe_water,
  return_bell,
  fire_oil,
  holy_water,
  frost_resin,
  quicksilver_bullets,
  fire_bomb,
  throwing_knives,
  repair_kit, // post-MVP item durability
  rune_flame: runeArt,
  rune_frost: runeArt,
  rune_storm: runeArt,
  rune_blood: runeArt,
  rune_holy: runeArt,
  rune_void: runeArt,
};

