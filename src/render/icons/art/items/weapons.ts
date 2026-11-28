// Main-hand weapons and off-hand items (GDD §7.5). Tip up, grip down; every family has its own silhouette:
// a zweihander is wide-guarded with parrying hooks and a long ricasso, not a longsword scaled up.

import {
  M, PixelBuffer, type Pt, bl, bn, cyl, cylH, finish, go, hpx, line, mat, orb, poly, polyD, polyX, pts, px, rect, rod, ru, sl, st,
  stain, stamp, te, vi,
} from '../kit';
import {
  axeBlade, band, bar, blotch, bladeV, bottle, chain, drip, edgeBlood, flame, gem, grime, grip, knob, leftEdge, rightEdge, rivet,
  shaft, skull5, topEdge,
} from '../parts';

export type Draw = (w: number, h: number, relic?: string, baseId?: string) => PixelBuffer;

const buf = (w: number, h: number): PixelBuffer => new PixelBuffer(w, h);

// ---- swords -----------------------------------------------------------------------------------------------------

export const rusted_shortsword: Draw = (w, h) => {
  const g = buf(w, h);
  const c = 11;
  bladeV(g, c, 4, 45, (t) => (t < 0.12 ? t * 26 : t > 0.9 ? 2.6 : 3.2), { rust: 0.32, nicks: [14, 27, 33], seed: 3, fuller: [10, 40], base: 4 });
  bar(g, c - 6, c + 6, 46, 3, M.rust);
  g.set(c - 6, 49, ru(3));
  grip(g, c, 49, 61, 1, 'cord');
  knob(g, c, 64, 3, M.rust);
  stain(g, { x: 0, y: 46, w, h: 4 }, 0.25, [ru(2), ru(5)], 9);
  return finish(g);
};

export const longsword: Draw = (w, h, relic) => {
  const g = buf(w, h);
  const c = 11;
  const holy = relic === 'aldrics_oath';
  bladeV(g, c, 3, 66, (t) => (t < 0.08 ? t * 40 : 3), { fuller: [12, 62], seed: 5, base: holy ? 6 : 5 });
  if (!holy) {
    edgeBlood(g, c - 4, c + 4, 9, 22, 2, 5);
  }
  // crossguard with down-turned quillons
  bar(g, c - 8, c + 8, 67, 3, holy ? M.gold : M.steel);
  pts(g, [[c - 9, 69], [c - 9, 70], [c + 9, 69], [c + 9, 70]], holy ? go(4) : sl(4));
  rect(g, c - 1, 70, 3, 2, holy ? go(3) : sl(3));
  grip(g, c, 72, 86, 1, holy ? 'wire' : 'leather');
  // wheel pommel
  orb(g, c, 90, 3, 3, holy ? M.gold : M.steel);
  px(g, c, 90, holy ? go(2) : sl(2));
  if (holy) {
    // a line of holy script down the fuller, emissive gold
    for (let y = 16; y < 58; y += 4) {
      px(g, c, y, go(7));
      px(g, c, y + 1, go(6));
    }
    gem(g, c, 68, 1, 1, 'gold', 5);
  }
  return finish(g);
};

export const bastard_sword: Draw = (w, h) => {
  const g = buf(w, h);
  const c = 11;
  bladeV(g, c, 3, 74, (t) => (t < 0.1 ? t * 34 : 3.4 - t * 0.6), { fuller: [14, 64], seed: 8 });
  // ricasso + small lugs
  bladeV(g, c, 75, 81, () => 2, { base: 4 });
  pts(g, [[c - 3, 76], [c - 4, 75], [c + 3, 76], [c + 4, 75]], sl(5));
  // guard curving up at the ends
  bar(g, c - 8, c + 8, 82, 3, M.darkSteel);
  pts(g, [[c - 9, 81], [c - 9, 80], [c + 9, 81], [c + 9, 80]], sl(5));
  // long two-hand grip with a middle ring
  grip(g, c, 85, 95, 1, 'leather');
  band(g, c, 96, 0, M.iron);
  grip(g, c, 98, 108, 1, 'leather');
  // pear pommel
  orb(g, c, 112, 3, 4, M.darkSteel);
  px(g, c, 117, sl(2));
  return finish(g);
};

export const zweihander: Draw = (w, h) => {
  const g = buf(w, h);
  const c = 23;
  // broad blade with a long fuller
  bladeV(g, c, 3, 72, (t) => (t < 0.1 ? t * 50 : 5), { fuller: [12, 68], seed: 11 });
  // ricasso wrapped in leather + parrying hooks (Parierhaken)
  grip(g, c, 73, 85, 2, 'leather');
  const hook = (dir: 1 | -1) => {
    const pts2: Pt[] = [[c + dir * 3, 74], [c + dir * 6, 73], [c + dir * 8, 70], [c + dir * 8, 68]];
    for (let i = 0; i + 1 < pts2.length; i++) rod(g, pts2[i]![0], pts2[i]![1], pts2[i + 1]![0], pts2[i + 1]![1], 1, 1, M.steel);
  };
  hook(-1);
  hook(1);
  // huge crossguard with S-curled quillons and a central escutcheon
  bar(g, c - 19, c + 19, 86, 3, M.steel);
  rod(g, c - 19, 87, c - 20, 83, 1.2, 1, M.steel);
  rod(g, c + 19, 87, c + 20, 91, 1.2, 1, M.darkSteel);
  orb(g, c, 87, 3, 3, M.steel);
  gem(g, c, 87, 1, 1, 'blood', 4);
  // long grip with two bands
  grip(g, c, 90, 108, 2, 'leather');
  band(g, c, 97, 1, M.iron);
  // pear pommel
  orb(g, c, 112, 4, 5, M.darkSteel);
  px(g, c - 1, 110, sl(7));
  return finish(g);
};

// ---- axes -------------------------------------------------------------------------------------------------------

export const hatchet: Draw = (w, h) => {
  const g = buf(w, h);
  const c = 14;
  rod(g, c, 8, c - 1, 44, 1.6, 1.3, M.wood);
  // wedge head to the left, poll to the right
  axeBlade(g, [[c - 1, 5], [7, 3], [2, 5], [2, 19], [6, 23], [c - 1, 15]], { base: 4 });
  cyl(g, c - 2, 4, 6, 12, M.darkSteel);
  rect(g, c + 3, 6, 2, 8, sl(2));
  rivet(g, c, 9);
  blotch(g, 6, 3, 8, 18, 0.25, 4, [ru(3), ru(4)]);
  grip(g, c - 1, 34, 42, 1, 'cord');
  return finish(g);
};

export const bearded_axe: Draw = (w, h) => {
  const g = buf(w, h);
  const c = 28;
  shaft(g, c, 6, 66, 2, M.wood);
  // bearded blade: long lower hook
  axeBlade(g, [[c - 1, 9], [16, 8], [7, 4], [4, 9], [4, 22], [6, 31], [10, 39], [14, 42], [16, 37], [19, 29], [c - 1, 22]]);
  // socket and langets
  rect(g, c - 3, 7, 7, 15, sl(3));
  cyl(g, c - 3, 7, 7, 15, M.darkSteel);
  rect(g, c - 1, 22, 3, 12, sl(4));
  rivet(g, c, 12);
  rivet(g, c, 18);
  // knotwork etch on the cheek
  pts(g, [[12, 14], [13, 15], [14, 16], [15, 15], [16, 14], [14, 18], [14, 19]], sl(3));
  grip(g, c, 50, 64, 2, 'leather');
  knob(g, c, 67, 2, M.iron);
  return finish(g);
};

export const executioner_axe: Draw = (w, h, relic) => {
  const g = buf(w, h);
  const c = 31;
  const verdict = relic === 'final_verdict';
  shaft(g, c, 4, 90, 2, M.darkWood);
  // great crescent blade
  const blade: Pt[] = [[c - 1, 8], [18, 5], [9, 3], [4, 7], [3, 18], [3, 30], [5, 40], [10, 45], [19, 44], [c - 1, 36]];
  axeBlade(g, blade, { base: verdict ? 4 : 5, bevel: 4 });
  // the hole of the headsman's axe
  g.fillEllipse(17, 18, 6, 6, 0);
  g.strokeEllipse(17, 18, 6, 6, sl(2));
  // back hammer
  polyX(g, [[c + 2, 12], [c + 9, 11], [c + 10, 14], [c + 10, 24], [c + 9, 27], [c + 2, 26]], M.darkSteel);
  cyl(g, c - 3, 6, 7, 32, M.iron);
  for (const y of [9, 17, 25, 33]) rivet(g, c - 1, y);
  edgeBlood(g, 2, c, 18, 44, 3, 13);
  grime(g, 8, 6, 18, 36, 0.12, 14);
  grip(g, c, 70, 88, 2, 'leather');
  knob(g, c, 91, 2, M.iron);
  if (verdict) {
    // a gold inscription band and a judge's seal
    for (let y = 8; y < 42; y += 3) px(g, 9 + Math.round(Math.sin(y) * 1), y, go(6));
    gem(g, c, 22, 2, 2, 'blood', 4);
  }
  return finish(g);
};

// ---- maces ------------------------------------------------------------------------------------------------------

export const mace: Draw = (w, h) => {
  const g = buf(w, h);
  const c = 11;
  shaft(g, c, 22, 60, 1, M.darkSteel, false);
  // gothic flanged head: seven flanges, the side ones in profile, front one edge-on (hand-placed)
  stamp(
    g,
    `
    ......8......
    .....878.....
    ..6..767..5..
    .676.767.565.
    .7765676565 4.
    67765676565 43
    67765676565 43
    67765676565 43
    .7765676565 4.
    .676.676.545.
    .676.676.545.
    .67654765443.
    ..665676544..
    ...6656654...
    ....65654....
    .....555.....
    .....444.....
    `.replace(/ /g, '5'),
    { 8: sl(8), 7: sl(7), 6: sl(6), 5: sl(5), 4: sl(4), 3: sl(3) },
    c - 6,
    3,
  );
  bar(g, c - 2, c + 2, 21, 2, M.iron);
  grip(g, c, 46, 62, 1, 'leather');
  bar(g, c - 2, c + 2, 44, 2, M.iron);
  knob(g, c, 65, 2, M.steel);
  return finish(g);
};

export const morning_star: Draw = (w, h) => {
  const g = buf(w, h);
  const c = 23;
  shaft(g, c, 24, 66, 2, M.wood);
  band(g, c, 26, 2, M.iron);
  band(g, c, 46, 2, M.iron);
  // spikes first (behind the ball)
  const cy = 14;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.26;
    const x0 = c + Math.cos(a) * 8;
    const y0 = cy + Math.sin(a) * 8;
    const x1 = c + Math.cos(a) * 13;
    const y1 = cy + Math.sin(a) * 12;
    rod(g, x0, y0, x1, y1, 1.4, 0.4, Math.cos(a) + Math.sin(a) < 0 ? M.steel : M.darkSteel);
  }
  orb(g, c, cy, 8, 8, M.iron);
  // front spikes on the ball
  for (const [x, y] of [[c - 3, cy - 3], [c + 3, cy - 1], [c - 1, cy + 3], [c + 4, cy + 4]] as const) {
    px(g, x, y, sl(8));
    px(g, x + 1, y + 1, sl(2));
  }
  grip(g, c, 54, 64, 2, 'leather');
  knob(g, c, 67, 2, M.iron);
  return finish(g);
};

export const warhammer: Draw = (w, h) => {
  const g = buf(w, h);
  const c = 24;
  shaft(g, c, 6, 114, 2, M.darkWood);
  // top spike
  bladeV(g, c, 2, 12, (t) => t * 2.2, { base: 5 });
  // hammer block (crowned face) to the left
  cyl(g, 8, 13, c - 9, 12, M.steel);
  polyX(g, [[c - 2, 12], [c + 3, 12], [c + 3, 26], [c - 2, 26]], M.darkSteel);
  for (let y = 13; y <= 24; y += 2) {
    px(g, 7, y, sl(7));
  }
  rect(g, 8, 13, 1, 12, sl(7));
  // back beak curving down to the right
  polyX(g, [[c + 3, 14], [c + 12, 16], [c + 18, 22], [c + 20, 30], [c + 14, 24], [c + 3, 22]], M.steel, -0.3);
  topEdge(g, c + 4, c + 20, 12, 30, sl(7));
  // langets and grips
  rect(g, c - 1, 26, 3, 16, sl(4));
  px(g, c, 30, sl(7));
  px(g, c, 38, sl(7));
  grip(g, c, 66, 76, 2, 'leather');
  grip(g, c, 96, 112, 2, 'leather');
  knob(g, c, 115, 2, M.iron);
  return finish(g);
};

// ---- polearms ---------------------------------------------------------------------------------------------------

export const spear: Draw = (w, h) => {
  const g = buf(w, h);
  const c = 11;
  shaft(g, c, 30, 114, 1, M.wood);
  // leaf blade with a midrib
  bladeV(g, c, 3, 26, (t) => (t < 0.7 ? 1 + t * 4.3 : 4 - (t - 0.7) * 10), { base: 5, fuller: [6, 24] });
  for (let y = 6; y <= 24; y++) px(g, c, y, sl(7));
  // socket + wings
  cyl(g, c - 2, 26, 5, 8, M.darkSteel);
  rod(g, c - 2, 31, c - 5, 29, 0.8, 0.6, M.steel);
  rod(g, c + 2, 31, c + 5, 29, 0.8, 0.6, M.darkSteel);
  band(g, c, 34, 1, M.iron);
  grip(g, c, 70, 84, 1, 'cord');
  // butt spike
  bladeV(g, c, 114, 118, (t) => 1 - t * 0.6, { base: 4 });
  return finish(g);
};

export const halberd: Draw = (w, h) => {
  const g = buf(w, h);
  const c = 27;
  shaft(g, c, 10, 136, 2, M.wood);
  // top spike
  bladeV(g, c, 2, 24, (t) => (t < 0.8 ? 0.5 + t * 2.2 : 2), { base: 5, fuller: [6, 22] });
  // axe blade on the left
  axeBlade(g, [[c - 2, 20], [16, 18], [8, 15], [5, 22], [5, 36], [8, 44], [16, 42], [c - 2, 36]]);
  // back hook on the right, curving down
  polyX(g, [[c + 2, 24], [c + 10, 25], [c + 16, 30], [c + 18, 36], [c + 12, 32], [c + 2, 31]], M.darkSteel, -0.2);
  topEdge(g, c + 3, c + 18, 22, 36, sl(6));
  cyl(g, c - 2, 18, 5, 22, M.darkSteel);
  rivet(g, c - 1, 24);
  rivet(g, c - 1, 33);
  // langets + tassel
  rect(g, c - 1, 40, 3, 18, sl(4));
  for (let y = 41; y < 56; y += 5) px(g, c, y, sl(7));
  pts(g, [[c + 3, 41], [c + 4, 42], [c + 4, 43], [c + 5, 44], [c + 4, 45], [c + 5, 46]], bl(4));
  grip(g, c, 86, 98, 2, 'leather');
  grip(g, c, 118, 130, 2, 'leather');
  bladeV(g, c, 136, 140, (t) => 1.5 - t, { base: 4 });
  return finish(g);
};

export const war_scythe: Draw = (w, h, relic) => {
  const g = buf(w, h);
  const c = 34;
  const maw = relic === 'ghoulmaw';
  shaft(g, c, 8, 116, 2, M.darkWood);
  // the great curved blade sweeping left from the top of the snath
  const outer: Pt[] = [];
  const inner: Pt[] = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const x = c - 2 - t * 30;
    const y = 7 + Math.sin(t * Math.PI * 0.9) * -3 + t * t * 26;
    outer.push([x, y]);
    const width = 7 * (1 - t) + 1;
    inner.push([x + t * 2, y + width]);
  }
  polyD(g, [...outer, ...inner.reverse()], maw ? M.oldBone : M.steel, 0.2);
  // cutting edge (inner curve) bright
  for (let i = 0; i <= 30; i++) {
    const t = i / 30;
    const x = Math.round(c - 2 - t * 30 + t * 2);
    const y = Math.round(7 + Math.sin(t * Math.PI * 0.9) * -3 + t * t * 26 + 7 * (1 - t) + 1);
    px(g, x, y - 1, maw ? bn(7) : sl(8));
  }
  // tang / collar on the shaft
  cyl(g, c - 3, 4, 7, 10, M.iron);
  rivet(g, c - 1, 7);
  // nibs (side handles)
  for (const y of [50, 82]) {
    band(g, c, y - 1, 2, M.iron);
    rod(g, c - 3, y, c - 10, y - 2, 1.5, 1.5, M.leather);
    knob(g, c - 11, y - 2, 1, M.darkWood);
  }
  grip(g, c, 96, 112, 2, 'leather');
  grime(g, c - 30, 10, 28, 26, 0.14, 21, true);
  if (maw) {
    // teeth along the edge and a jaw at the collar
    for (let x = c - 26; x < c - 4; x += 3) {
      const y = Math.round(16 - (x - c) * 0.1);
      px(g, x, y + 1, bn(7));
      px(g, x, y + 2, bn(5));
    }
    skull5(g, c - 3, 13, 6);
  }
  return finish(g);
};

// ---- daggers, cleaver, shovel -----------------------------------------------------------------------------------

export const stiletto: Draw = (w, h, relic) => {
  const g = buf(w, h);
  const c = 11;
  const widow = relic === 'widows_kiss';
  bladeV(g, c, 3, 29, (t) => (t < 0.25 ? 0 : 1), widow ? { ramp: 'violet', base: 4 } : { base: 5 });
  px(g, c, 3, widow ? vi(6) : sl(7));
  // ring guard + small cross
  bar(g, c - 5, c + 5, 30, 2, widow ? M.darkSteel : M.steel);
  g.strokeEllipse(c - 2, 28, 5, 5, widow ? sl(3) : sl(5));
  grip(g, c, 32, 40, 1, 'black');
  knob(g, c, 43, 2, widow ? M.darkSteel : M.steel);
  if (widow) {
    gem(g, c, 43, 1, 1, 'violet', 4);
    px(g, c - 1, 10, vi(6));
  }
  return finish(g);
};

export const ritual_dagger: Draw = (w, h) => {
  const g = buf(w, h);
  const c = 11;
  // wavy (kris) blade
  for (let y = 3; y <= 27; y++) {
    const t = (y - 3) / 24;
    const off = Math.round(Math.sin(t * Math.PI * 3) * 1.6);
    const k = t < 0.15 ? 0 : t < 0.3 ? 1 : 2;
    for (let x = c - k + off; x <= c + k + off; x++) {
      const u = x - (c + off);
      g.plot(x, y, u === -k ? sl(7) : u === k ? sl(3) : u < 0 ? sl(6) : sl(5));
    }
  }
  edgeBlood(g, 5, 18, 14, 27, 2, 31);
  // crescent guard (horns up)
  bar(g, c - 4, c + 4, 28, 2, M.brass);
  pts(g, [[c - 5, 27], [c - 6, 26], [c - 6, 25], [c + 5, 27], [c + 6, 26], [c + 6, 25]], go(4));
  // carved bone handle with a violet eye
  grip(g, c, 30, 41, 1, 'bone');
  px(g, c, 35, vi(6));
  px(g, c, 36, st(0));
  knob(g, c, 43, 2, M.bone);
  return finish(g);
};

export const serrated_cleaver: Draw = (w, h, relic) => {
  const g = buf(w, h);
  const gore = relic === 'gorefathers_saw';
  // folded saw-cleaver: wide blade, saw teeth on the spine (right), cutting edge on the left
  axeBlade(g, [[6, 6], [15, 4], [17, 6], [17, 44], [12, 47], [6, 46]], { bevel: 3 });
  // the folded saw section on the right with teeth
  for (let y = 6; y <= 44; y++) {
    const tooth = (y % 4) < 2;
    px(g, 18, y, sl(4));
    if (tooth) px(g, 19, y, y % 4 === 0 ? sl(6) : sl(3));
  }
  // hinge and a dark groove
  line(g, 12, 9, 12, 42, sl(3));
  rivet(g, 14, 44);
  edgeBlood(g, 4, 18, 6, gore ? 40 : 26, gore ? 3 : 2, 41);
  for (let y = 7; y < (gore ? 42 : 30); y += 4) drip(g, 19, y, 2);
  if (gore) {
    for (let y = 8; y < 44; y += 4) px(g, 19, y, bn(6)); // teeth filed from teeth
  }
  // grip
  cyl(g, 9, 47, 5, 3, M.iron);
  shaft(g, 11, 50, 66, 1, M.darkWood);
  grip(g, 11, 52, 64, 1, 'leather');
  knob(g, 11, 67, 2, M.iron);
  return finish(g);
};

export const gravedigger_shovel: Draw = (w, h, relic) => {
  const g = buf(w, h);
  const c = 11;
  const due = relic === 'the_gravediggers_due';
  // spade, point up: a flat iron blade with a rolled tread at the base and earth caked on the tip
  const blade: Pt[] = [[c + 0.5, 2], [c + 5, 5], [c + 8, 11], [c + 8, 28], [c + 6, 31], [c - 5, 31], [c - 7, 28], [c - 7, 11], [c - 4, 5]];
  polyX(g, blade, due ? M.darkSteel : M.iron, 0.15);
  for (let y = 6; y < 29; y++) px(g, c + 1, y, sl(3)); // the spine of the blade
  pts(g, [[c - 3, 6], [c - 5, 9], [c - 6, 12]], sl(7));
  bar(g, c - 7, c + 8, 29, 3, M.iron);
  blotch(g, c - 8, 2, 17, 12, 0.55, 51, [ru(1), ru(2), ru(3)], 2.4);
  blotch(g, c - 8, 14, 17, 15, 0.18, 52, [ru(3), ru(4)], 2);
  // socket and haft
  cyl(g, c - 2, 32, 5, 9, M.iron);
  rivet(g, c - 1, 35);
  shaft(g, c, 41, 104, 1, M.wood);
  grip(g, c, 88, 100, 1, 'leather');
  // D-grip
  rod(g, c, 103, c, 107, 1.2, 1.2, M.iron);
  g.strokeEllipse(c - 5, 106, 11, 11, ru(5));
  g.strokeEllipse(c - 4, 107, 9, 9, ru(3));
  rect(g, c - 3, 114, 7, 2, ru(4));
  if (due) {
    // bone tally marks and a skull on the blade
    skull5(g, c - 2, 15, 6);
    for (let x = c - 5; x <= c + 5; x += 2) px(g, x, 24, bn(6));
  }
  return finish(g);
};

// ---- off hands --------------------------------------------------------------------------------------------------

export const wooden_buckler: Draw = (w, h) => {
  const g = buf(w, h);
  const cx = 23;
  const cy = 23;
  g.fillEllipse(cx - 20, cy - 20, 41, 41, (x, y) => {
    const plank = Math.floor((x - 3) / 6);
    const seam = (x - 3) % 6 === 0;
    const nx = (x - cx) / 20;
    const ny = (y - cy) / 20;
    const s = -(nx + ny) * 0.8 + (hpx(plank, 0, 3) - 0.5) * 0.4;
    if (seam) return ru(2);
    return s > 0.5 ? ru(5) : s > -0.3 ? ru(4) : ru(3);
  });
  // iron rim
  g.strokeEllipse(cx - 20, cy - 20, 41, 41, sl(4));
  g.strokeEllipse(cx - 19, cy - 19, 39, 39, sl(2));
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    rivet(g, Math.round(cx + Math.cos(a) * 17), Math.round(cy + Math.sin(a) * 17), sl(7), sl(2));
  }
  // domed boss
  orb(g, cx, cy, 6, 6, M.iron);
  g.strokeEllipse(cx - 7, cy - 7, 15, 15, sl(2));
  stain(g, { x: 6, y: 6, w: 36, h: 36 }, 0.05, [bl(2), ru(2)], 61);
  return finish(g);
};

export const kite_shield: Draw = (w, h) => {
  const g = buf(w, h);
  const shape: Pt[] = [[4, 7], [14, 3], [24, 2], [34, 3], [44, 7], [44, 26], [39, 45], [24, 69], [9, 45], [4, 26]];
  polyD(g, shape, M.parchment, 0.2);
  // templar cross
  const cx = 24;
  poly(g, [[cx - 3, 6], [cx + 3, 6], [cx + 3, 60], [cx - 3, 60]], bl(4));
  poly(g, [[7, 20], [41, 20], [41, 26], [7, 26]], bl(4));
  for (let y = 6; y < 60; y++) px(g, cx - 3, y, bl(6));
  for (let x = 7; x < 41; x++) px(g, x, 20, bl(6));
  for (let y = 6; y < 60; y++) px(g, cx + 2, y, bl(3));
  // iron rim
  for (let i = 0; i < shape.length; i++) {
    const [x0, y0] = shape[i]!;
    const [x1, y1] = shape[(i + 1) % shape.length]!;
    line(g, x0, y0, x1, y1, i < 4 || i > 7 ? sl(6) : sl(3));
  }
  for (const [x, y] of [[8, 9], [40, 9], [6, 25], [42, 25], [12, 44], [36, 44], [24, 63]] as const) rivet(g, x, y);
  // battle scars
  line(g, 30, 34, 36, 40, bn(2));
  line(g, 12, 30, 16, 28, bn(3));
  stain(g, { x: 5, y: 30, w: 38, h: 34 }, 0.06, [bl(2), bn(3)], 71);
  return finish(g);
};

export const flintlock_pistol: Draw = (w, h, relic) => {
  const g = buf(w, h);
  const silver = relic === 'silver_psalm';
  // barrel
  cylH(g, 18, 6, 27, 4, silver ? M.silver : M.darkSteel);
  rect(g, 44, 5, 2, 6, silver ? sl(7) : sl(5));
  band(g, 30, 6, 0, M.brass);
  // stock + grip curving down-left
  polyD(g, [[14, 6], [26, 6], [26, 11], [17, 12], [12, 20], [6, 21], [4, 18], [9, 11]], M.darkWood, 0.2);
  // ramrod under the barrel
  line(g, 25, 11, 43, 11, ru(5));
  // lock plate + cock
  rect(g, 17, 7, 6, 4, silver ? sl(7) : sl(5));
  pts(g, [[18, 6], [18, 5], [19, 4], [20, 4], [21, 5]], sl(6));
  // trigger guard
  pts(g, [[18, 12], [18, 13], [19, 14], [20, 14], [21, 14], [22, 13], [22, 12]], go(4));
  px(g, 20, 12, sl(4));
  // butt cap
  rect(g, 4, 18, 4, 3, go(4));
  px(g, 4, 18, go(6));
  if (silver) {
    for (let x = 20; x < 43; x += 3) px(g, x, 7, sl(8));
    gem(g, 10, 15, 1, 1, 'teal', 5);
  }
  return finish(g);
};

export const blunderbuss: Draw = (w, h) => {
  const g = buf(w, h);
  // brass barrel with a flared bell
  for (let x = 24; x <= 68; x++) {
    const t = Math.max(0, (x - 56) / 12);
    const hw = 2 + Math.round(t * t * 5);
    for (let y = 9 - hw; y <= 9 + hw; y++) {
      const v = (y - (9 - hw)) / Math.max(1, hw * 2);
      g.plot(x, y, v < 0.25 ? go(6) : v < 0.6 ? go(4) : go(3));
    }
  }
  g.fillEllipse(66, 3, 3, 13, st(0));
  for (let y = 4; y <= 14; y++) px(g, 68, y, go(5));
  band(g, 40, 7, 0, M.iron);
  band(g, 54, 7, 0, M.iron);
  // stock
  polyD(g, [[16, 7], [28, 7], [28, 12], [20, 13], [12, 19], [3, 21], [2, 14], [9, 11]], M.wood, 0.2);
  line(g, 4, 15, 14, 12, ru(3));
  // lock and cock
  rect(g, 22, 8, 7, 4, sl(5));
  pts(g, [[23, 7], [23, 6], [24, 5], [25, 5], [26, 6]], sl(6));
  pts(g, [[23, 13], [23, 14], [24, 15], [25, 15], [26, 15], [27, 14]], go(4));
  return finish(g);
};

export const grimoire_catalyst: Draw = (w, h, relic) => {
  const g = buf(w, h);
  const glass = relic === 'glass_psalter';
  // page block (right/bottom edges visible)
  rect(g, 9, 6, 33, 37, bn(5));
  for (let y = 7; y < 43; y += 2) line(g, 39, y, 41, y, bn(3));
  for (let x = 10; x < 41; x += 2) px(g, x, 42, bn(3));
  // cover
  polyD(g, [[5, 4], [38, 4], [38, 40], [5, 40]], glass ? M.glass : M.violetCloth, 0.2);
  rect(g, 5, 4, 3, 37, glass ? te(2) : vi(1));
  // brass corners
  for (const [x, y, fx, fy] of [[8, 4, 1, 1], [38, 4, -1, 1], [8, 40, 1, -1], [38, 40, -1, -1]] as const) {
    pts(g, [[x, y], [x + fx, y], [x + 2 * fx, y], [x, y + fy], [x, y + 2 * fy], [x + fx, y + fy]], go(5));
  }
  // the eye sigil
  const cx = 22;
  const cy = 22;
  g.fillEllipse(cx - 8, cy - 4, 17, 9, bn(6));
  g.strokeEllipse(cx - 8, cy - 4, 17, 9, go(4));
  orb(g, cx, cy, 3, 3, glass ? M.teal : M.violet);
  px(g, cx, cy, st(0));
  px(g, cx - 1, cy - 1, glass ? te(7) : vi(6));
  for (const [x, y] of [[cx, cy - 8], [cx, cy + 8], [cx - 11, cy], [cx + 11, cy], [cx - 8, cy - 7], [cx + 8, cy - 7], [cx - 8, cy + 7], [cx + 8, cy + 7]] as const) px(g, x, y, go(5));
  // chain across + clasp
  chain(g, 4, 31, 39, 13, 'steel', 5);
  rect(g, 38, 20, 4, 6, go(4));
  px(g, 39, 21, go(6));
  return finish(g);
};

export const holy_censer: Draw = (w, h) => {
  const g = buf(w, h);
  const c = 11;
  // ring + chains
  g.strokeEllipse(c - 2, 2, 5, 4, go(5));
  chain(g, c, 6, c - 6, 19, 'gold', 4);
  chain(g, c, 6, c + 6, 19, 'gold', 3);
  chain(g, c, 6, c, 15, 'gold', 4);
  // lid (dome with a cross)
  orb(g, c, 20, 6, 4, M.brass);
  rect(g, c, 12, 1, 5, go(6));
  rect(g, c - 1, 13, 3, 1, go(6));
  // pierced globe, glowing inside
  orb(g, c, 28, 8, 7, M.brass);
  for (const [x, y] of [[c - 4, 26], [c - 1, 25], [c + 2, 26], [c + 5, 27], [c - 3, 30], [c + 1, 29], [c + 4, 31], [c - 5, 29], [c, 33]] as const) {
    px(g, x, y, go(7));
  }
  bar(g, c - 8, c + 8, 27, 1, M.gold);
  // foot
  cyl(g, c - 3, 35, 7, 3, M.brass);
  bar(g, c - 5, c + 5, 38, 2, M.brass);
  // smoke curls
  pts(g, [[c - 7, 24], [c - 8, 23], [c - 8, 22], [c - 7, 21], [c + 8, 22], [c + 9, 21], [c + 9, 20], [c + 8, 19], [c + 9, 18]], st(8));
  return finish(g);
};

export const torch: Draw = (w, h) => {
  const g = buf(w, h);
  const c = 11;
  rod(g, c, 18, c + 1, 44, 1.6, 1.1, M.wood);
  // pitch-soaked wrap
  for (let y = 12; y <= 20; y++) {
    for (let x = c - 3; x <= c + 3; x++) g.plot(x, y, (y + x) % 3 === 0 ? st(1) : x < c ? ru(3) : ru(2));
  }
  pts(g, [[c - 3, 13], [c - 3, 16], [c - 3, 19]], ru(4));
  flame(g, c, 13, 12, 4.2, 2);
  // embers
  pts(g, [[c - 5, 3], [c + 4, 1], [c + 6, 6]], go(6));
  return finish(g);
};

export const lantern: Draw = (w, h, relic) => {
  const g = buf(w, h);
  const c = 11;
  const drowned = relic === 'lantern_of_the_drowned_saint';
  // ring + roof
  g.strokeEllipse(c - 3, 2, 7, 6, sl(5));
  polyX(g, [[c, 6], [c + 7, 13], [c - 7, 13]], M.iron);
  bar(g, c - 7, c + 7, 13, 2, M.iron);
  // glass with the flame
  for (let y = 15; y <= 33; y++) {
    for (let x = c - 6; x <= c + 6; x++) {
      const d = Math.hypot(x - c, (y - 25) * 0.8);
      g.plot(x, y, drowned ? (d < 3 ? te(7) : d < 6 ? te(5) : te(3)) : d < 3 ? go(7) : d < 6 ? go(6) : go(4));
    }
  }
  if (!drowned) flame(g, c, 28, 7, 1.6, 3);
  else {
    px(g, c, 23, te(7));
    px(g, c, 24, bn(7));
  }
  // cage bars
  for (const x of [c - 6, c, c + 6]) for (let y = 15; y <= 33; y++) px(g, x, y, x === c - 6 ? sl(5) : sl(3));
  bar(g, c - 7, c + 7, 34, 2, M.iron);
  cyl(g, c - 5, 36, 11, 4, M.iron);
  bar(g, c - 6, c + 6, 40, 1, M.darkSteel);
  return finish(g);
};

export const WEAPON_ART: Record<string, Draw> = {
  rusted_shortsword,
  longsword,
  bastard_sword,
  zweihander,
  hatchet,
  bearded_axe,
  executioner_axe,
  mace,
  morning_star,
  warhammer,
  spear,
  halberd,
  stiletto,
  ritual_dagger,
  war_scythe,
  serrated_cleaver,
  gravedigger_shovel,
  wooden_buckler,
  kite_shield,
  flintlock_pistol,
  blunderbuss,
  grimoire_catalyst,
  holy_censer,
  torch,
  lantern,
};

// silence unused-import lint in case a helper is not used yet
void bottle;
void mat;
