import { bridalDamask, cope, martyrFace, stoneHabit } from './needlework';
import { type Pen } from './paint';
import type { RampName } from '../../pixel/palette';

/** Bells, seed pearls and quatrefoil embroidery are intentionally spaced; negative space survives a dark room. */
function orphrey(p: Pen, x: number, y: number, h: number) {
  p.poly('rust', 4, x - 2, y, x + 2, y, x + 2, y + h, x - 2, y + h);
  p.line('bone', 4, x - 2, y, x - 2, y + h);
  for (let j = 2; j < h - 1; j += 6) {
    p.poly('gold', 4, x, y + j - 1, x + 2, y + j + 1, x, y + j + 4, x - 1, y + j + 1);
  }
}
export function hand(p: Pen, claws = false) {
  p.rod('flesh', 2, 0, 0, -2, 3, 2.5, 2);
  for (let i = 0; i < 3; i++)
    p.line(claws ? 'bone' : 'flesh', 4, -2 + i, 2, -5 + i, 4 + i, -(claws ? 9 : 5) + i, 4 + i);
}
export function gown(p: Pen, bride: boolean) {
  const m = bride ? 'bone' : 'blood',
    w = bride ? 24 : 15,
    h = bride ? 40 : 34,
    k = p.s.wave * 1.4;
  p.poly(
    m,
    2,
    -8,
    0,
    6,
    -2,
    w + k,
    h - 5,
    w - 1,
    h - 3,
    w + 2,
    h - 1,
    8,
    h,
    6,
    h - 3,
    1,
    h - 1,
    -5,
    h - 3,
    -w,
    h - 1,
    -w + 3,
    h - 10,
  );
  for (let i = -2; i <= 2; i++) {
    const end = i * w * 0.37 + k;
    p.poly(m, i < 1 ? 4 : 3, i * 2, -1, end + 3, h - 3, end - 2, h - (i % 2 ? 5 : 2), end, h - 10);
  }
  // The hems wick blood upwards in tapered tongues, not a uniform red stripe.
  for (let i = -3; i <= 3; i++) {
    const x = i * w * 0.24;
    p.poly(
      'blood',
      bride ? 4 : 3,
      x - 2,
      h - 4,
      x - 1,
      h - 10 - ((i * i + 3) % 9),
      x + 1,
      h - 7,
      x + 4,
      h - 4,
      x + 3,
      h - 2,
    );
  }
  if (p.s.kind === 'red_bride') bridalDamask(p);
  if (!bride) orphrey(p, -4, 0, h - 6);
  if (p.s.kind === 'red_bride') {
    // Openwork scallops and a climbing spray of dried red roses.
    for (let i = -3; i <= 3; i++) {
      const x = i * 5;
      p.line('bone', 5, x - 3, h - 6, x, h - 4, x + 2, h - 7);
      p.dot('bone', 6, x, h - 4, 0.55);
    }
    p.line('rust', 3, 5, 0, 8, 6, 6, 13, 9, 19, 7, 24, 12, 31);
    for (let i = 0; i < 5; i++) {
      const x = 7 + (i % 2) * 3,
        y = 4 + i * 6;
      p.dot('blood', 2, x, y, 2.8);
      p.line('blood', 5, x - 2, y, x - 1, y - 2, x + 1, y - 1);
      p.dot('blood', 6, x, y, 0.6);
      p.line('rust', 4, x + 2, y + 2, x + 5, y);
    }
  }
}
export function torso(p: Pen) {
  p.s.joints.chest = p.at(-2, -16);
  const k = p.s.kind,
    bride = k === 'red_bride',
    saint = k === 'bleeding_saint',
    priest = k === 'crimson_priest' || k === 'vicar_sanguis',
    mask = k === 'executioner',
    zeal = k === 'flagellant_zealot',
    thrall = k === 'vampire_thrall';
  const m: RampName = bride
    ? 'bone'
    : saint
      ? 'stone'
      : mask || zeal
        ? 'flesh'
        : thrall
          ? 'steel'
          : priest
            ? 'blood'
            : (['blood', 'stone', 'violet'] as const)[p.s.seed % 3]!;
  const w = mask ? 15 : saint ? 7 : 10;
  if (saint) stoneHabit(p);
  else if (bride || priest || k === 'blood_cultist') gown(p.branch(0, -1), bride);
  p.poly(m, 3, -8, -25, 1, -29, w, -23, w - 1, -16, 5, -7, 7, 2, -7, 3, -8, -7, -12, -15);
  p.poly(m, zeal || mask ? 4 : 5, -9, -24, -1, -26, 3, -23, 1, -18, -5, -17, -8, -18, -11, -16);
  p.poly(m, zeal || mask ? 3 : 4, -9, -16, -2, -17, 1, -12, -3, -8, -5, 0, -7, -1, -7, -8);
  if (zeal || saint || mask) {
    for (let i = 0; i < 3; i++)
      p.line(saint ? 'bone' : 'flesh', saint ? 3 : 1, -8, -15 + i * 3, -5, -13 + i * 3, -1, -15 + i * 3);
    for (let i = 0; i < 4; i++) {
      const x = i * 4 - 9,
        y = -22 + (i % 2) * 6;
      p.line('blood', 4, x, y, x + 5, y - 4);
      p.line('flesh', 4, x + 2, y, x + 5, y - 3);
    }
  }
  if (k === 'vicar_sanguis') {
    // A cope lined with cloth-of-gold; little saints under pointed arches.
    const b = p.branch(6, -25, 0.08 * p.s.wave);
    b.poly('rust', 3, -4, 0, 5, 0, 9, 4, 10, 14, 21, 43, 20, 47, 23, 54, 12, 52, 9, 55, 4, 44, 0, 23);
    b.poly('blood', 4, 1, 2, 6, 4, 8, 13, 17, 41, 14, 44, 9, 30, 4, 23);
    b.line('bone', 4, 5, 1, 9, 7, 9, 14, 20, 45);
    for (let i = 0; i < 3; i++) {
      const x = 5 + i * 4,
        y = 11 + i * 13;
      b.line('gold', 3, x - 2, y + 5, x - 2, y - 1, x, y - 4, x + 2, y - 1, x + 3, y + 5);
      b.dot('bone', 4, x, y, 0.8);
      b.line('bone', 3, x, y + 2, x + 1, y + 4);
    }
  }
  if (mask) {
    p.poly('rust', 4, -9, -20, 6, -22, 9, -3, 15, 21, 8, 24, -3, 22, -14, 23, -9, 4);
    p.poly('bone', 3, -9, -17, 3, -18, 6, 3, 12, 18, 7, 20, -10, 18);
    p.poly('blood', 4, -9, -13, -5, -14, -3, -7, -2, -10, 0, -5, -1, 7, -4, 1, -6, 5);
    p.line('steel', 5, -8, -20, -4, -27, 4, -27, 6, -21);
    p.rod('rust', 2, -8, -1, 7, -3, 1.7);
    p.poly('steel', 5, -3, -3, 2, -4, 3, 0, -2, 1);
    p.line('rust', 2, -1, -2, 1, -2);
    p.line('rust', 4, 3, 2, 6, 14, 8, 17);
    p.line('bone', 4, -9, 17, -3, 18, 1, 16);
    for (let i = 0; i < 3; i++) p.line('blood', 3, 3 + i * 2, 5 + i * 3, 4 + i * 2, 8 + i * 3);
  }
  if (zeal || thrall) {
    p.poly(
      thrall ? 'steel' : 'stone',
      3,
      -7,
      -1,
      6,
      -3,
      12,
      15,
      thrall ? 18 : 8,
      thrall ? 33 : 15,
      3,
      12,
      -2,
      17,
      -5,
      12,
      -10,
      17,
    );
    p.poly('blood', 4, -8, -2, 7, -4, 7, 0, -8, 4);
    p.line('bone', 3, -7, 1, 6, -2);
  }
  if (priest || k === 'blood_cultist') {
    p.poly(m, 4, -9, -24, 1, -29, 10, -23, 14, -14, 5, -17, 0, -14, -10, -18, -14, -15);
    p.line('rust', 7, -12, -17, -4, -19, 0, -17, 9, -20);
    orphrey(p, -4, -17, 19);
    if (k === 'vicar_sanguis') cope(p);
  }
  if (zeal) {
    p.poly('bone', 3, -4, -1, 3, -2, 3, 8, 6, 20, 2, 19, 0, 22, -3, 14);
    p.line('blood', 5, -2, 3, 1, 7, 1, 14);
    p.line('rust', 4, 5, -24, 2, -14, -3, -9, -7, -7);
    for (let i = 0; i < 4; i++) {
      const x = -7 + i * 3,
        y = -8 + (i % 2) * 4;
      p.line('blood', 5, x, y, x + 4, y - 5);
      p.dot('flesh', 5, x + 2, y - 3, 0.5);
    }
  }
  if (thrall) {
    if (p.s.missing.has('head')) {
      p.poly('blood', 3, 9, -18, 14, -22, 6, -24, -1, -21, -9, -24, -9, -20, 0, -17);
      p.line('steel', 5, 14, -22, 6, -24, 2, -23);
    } else {
      p.poly('blood', 3, 9, -18, 17, -38, 3, -31, -8, -30, -14, -33, -9, -22, 0, -17);
      p.line('steel', 5, 17, -38, 9, -33, 3, -31);
    }
    p.poly('bone', 5, -9, -24, -2, -22, -4, -18, -2, -16, -6, -12, -8, -15, -10, -16);
    for (let i = 0; i < 4; i++) p.dot('gold', 3, 1, -14 + i * 4, 0.6);
  }
  if (bride) {
    p.poly('blood', 3, -9, -22, -4, -19, 4, -23, 7, -18, 3, 0, -3, 4, -7, -1);
    for (let i = 0; i < 4; i++) p.line('bone', 4, -6, -18 + i * 4, 2, -14 + i * 4, 1, -18 + i * 4, -5, -14 + i * 4);
  }
  if (saint) {
    p.poly('stone', 7, -8, -24, -3, -25, 2, -23, 1, -20, -4, -18, -9, -19);
    p.line('stone', 9, -8, -24, -5, -23, -3, -23);
    p.poly('stone', 5, -8, -17, -2, -16, 1, -19, 3, -15, 1, -11, -3, -9, -6, -3, -7, -8);
    p.line('stone', 7, -7, -15, -4, -13, -1, -15);
    p.line('stone', 6, -6, -11, -3, -9, 0, -11);
    p.line('stone', 2, 5, -19, 2, -15, 4, -12, 2, -7, 5, -5);
    p.poly('blood', 4, -4, -21, 0, -19, 3, -22, 5, -19, 3, -14, -1, -10, -5, -16);
    p.line('blood', 6, -2, -18, 0, -17, 0, -12);
    p.line('steel', 6, -8, -12, 7, -23, 9, -23);
  }
}
export function head(p: Pen) {
  const k = p.s.kind,
    hood = k === 'blood_cultist' || k === 'executioner',
    saint = k === 'bleeding_saint',
    bride = k === 'red_bride',
    noble = k === 'vampire_thrall',
    bishop = k === 'vicar_sanguis' || k === 'crimson_priest';
  const m: RampName = saint ? 'stone' : noble || bride ? 'bone' : 'flesh';
  p.rod(m, 2, -1, 1, 1, 5, 3, 3);
  p.poly(m, 3, -6, -14, 1, -16, 6, -12, 6, -6, 3, -1, 0, 1, -5, 1, -7, -2, -6, -4, -10, -5, -7, -8);
  p.poly(m, saint ? 8 : 5, -6, -12, -2, -13, 1, -11, -1, -9, -6, -9, -7, -6, -9, -5, -7, -8);
  p.poly(m, saint ? 6 : 4, -5, -6, 1, -8, -2, -4, -4, -3);
  p.line('stone', 1, -7, -9, -4, -8, -2, -9);
  p.dot(noble ? 'teal' : 'bone', noble ? 7 : 6, -6, -8, 0.51);
  p.line('blood', 2, -7, -2, -4, -3, -2, -3);
  if (hood) {
    const m: RampName = k === 'executioner' ? 'steel' : (['blood', 'stone', 'violet'] as const)[p.s.seed % 3]!;
    p.poly(m, 3, -9, -10, -6, -17, 2, -20, 6, -17, 9, -8, 11, 0, 5, -2, 0, 5, -4, 1, 0, -7, -4, -12);
    p.poly(m, 5, -9, -11, -6, -16, 2, -19, 5, -16, -2, -17, -5, -12);
    p.poly(m, 2, -9, -5, -5, -5, 1, -7, -1, 0, -4, 2, -8, -1);
    p.line('rust', 6, -7, -4, -3, -2, -1, -5);
  }
  if (bishop) {
    if (!(k === 'vicar_sanguis' && p.s.anim === 'transform' && p.s.progress > 0.37)) {
      p.poly('blood', 3, -7, -13, -10, -23, -7, -34, 0, -30, 5, -22, 4, -13);
      p.poly('bone', 5, -7, -14, -9, -23, -7, -32, -1, -26, 1, -15);
      p.line('gold', 4, -7, -31, -6, -24, -4, -14);
      p.line('gold', 4, -8, -20, 0, -22);
      p.dot('blood', 3, -5, -22, 1.7);
      p.dot('blood', 6, -5.5, -22.5, 0.55);
    }
    p.poly('bone', 3, -7, -2, -4, -1, 1, -4, 3, -7, 2, -1, -1, 6, -3, 9, -4, 5, -6, 6);
    p.line('bone', 5, -6, 0, -5, 3, -4, 4);
    p.line('bone', 4, 0, -1, -2, 5);
    p.line('flesh', 1, -6, -7, -4, -6, -1, -9);
    p.dot('stone', 0, -5, -8, 0.7);
    if (p.s.rupture > 0) {
      const n = p.s.rupture;
      p.rod('flesh', 2, -4, -3, -7 - 12 * n, -4 + n * 4, 3, 2 * n);
      p.line('blood', 5, -5, -2, -8 - 11 * n, -1 + n * 4);
      for (let i = 0; i < 3; i++) p.line('bone', 6, -6 - i * 4 * n, -1, -7 - i * 4 * n, 3 + n * 3);
      p.rod('bone', 3, 3, -16, 6, -17 - 14 * n, 2, 0.5);
      p.line('blood', 6, 2, -12, 4, -10, 3, -7, 6, -3);
    }
    p.rod('rust', 5, -7, -13, 5, -15, 1.2, 1);
    p.poly('blood', 4, 4, -15, 7, -12, 9, 3, 6, 1);
  }
  if (noble) {
    p.poly('stone', 4, -9, -14, -4, -19, 2, -17, 7, -18, 6, -12, 9, -9, 6, -6, 11, -3, 3, -4, 1, -11, -3, -13, -6, -11);
    p.line('steel', 6, -8, -15, -4, -16, 1, -14);
    p.line('bone', 6, -6, -2, -5, 1);
    if (p.s.anim === 'bite' && p.s.thrust > 0) {
      p.poly('blood', 1, -9, -3, -1, -5, 0, -1, -4, 4, -9, 6, -7, 2);
      p.line('bone', 6, -8, -3, -7, 1);
      p.line('bone', 5, -7, 4, -4, 3);
    }
  }
  if (saint || bride) {
    p.poly(
      'bone',
      saint ? 3 : 4,
      -8,
      -12,
      -7,
      -18,
      -2,
      -21,
      5,
      -19,
      8,
      -14,
      11,
      0,
      17,
      11,
      8,
      6,
      3,
      -1,
      1,
      -11,
      -4,
      -15,
    );
    p.line('bone', 6, -8, -14, -5, -18, 0, -19, 5, -16);
    for (let i = 0; i < 3; i++) {
      p.line('bone', saint ? 4 : 5, 1 + i * 2, -16 + i, 4 + i * 2, -8, 5 + i * 2, -2, 10 + i * 2, 5);
    }
    if (bride) {
      // Wilted orange-blossom crown; lower veil falls through a knotted lace net.
      for (let i = 0; i < 5; i++) {
        const x = -7 + i * 3,
          y = -17 - Math.sin(i * 0.8) * 3;
        p.dot('blood', 3, x, y, 2);
        p.dot('blood', 5, x - 0.5, y - 1, 1);
        p.dot('bone', 5, x + 1, y, 0.5);
      }
    }
    if (bride && !p.s.phase) {
      p.poly('bone', 4, -8, -14, -6, -16, 0, -11, 3, 3, -7, 6, -10, 3);
      p.poly('flesh', 4, -7, -11, -3, -12, 0, -9, 0, -4, -4, 0, -7, -2, -8, -5);
      p.line('flesh', 1, -7, -8, -4, -8, -2, -9);
      p.line('flesh', 2, -6, -2, -4, -3, -2, -2);
      p.dot('bone', 6, -6, -8, 0.6);
      for (let i = 0; i < 3; i++) p.line('bone', 5, -7 + i * 2, -12, -8 + i * 3, 3);
      for (let i = 0; i < 3; i++) p.line('bone', 3, -8, -9 + i * 5, -5, -6 + i * 5, -2, -9 + i * 5, 0, -7 + i * 5);
      p.line('flesh', 2, -8, -7, -5, -8, -3, -7);
    } else {
      p.line('blood', 6, -6, -7, -5, -4, -6, 0, -4, 4);
      if (bride) {
        p.poly('blood', 2, -9, -3, -3, -4, 1, -7, -1, 0, -5, 4, -8, 3);
        if (p.s.phase > 1) {
          p.poly('blood', 2, -8, -3, 0, -7, 3, -3, 0, 5, -5, 12, -9, 12, -10, 9, -7, 5, -6, 1);
          p.line('flesh', 4, -9, 11, -5, 10, -1, 4);
          for (let i = 0; i < 4; i++) p.line('bone', 5, -9 + i * 2, 9 - i, -8 + i * 2, 6 - i);
        }
        for (let i = 0; i < 3; i++) p.line('bone', 6, -7 + i * 2, -3, -6 + i * 2, -1);
      }
    }
  }
  if (saint) {
    p.poly('stone', 8, -6, -11, -2, -13, -1, -11, -3, -10);
    p.line('stone', 1, -7, -9, -5, -8, -2, -9);
    p.dot('bone', 6, -6, -8, 0.55);
    p.line('stone', 6, -8, -6, -7, -5, -5, -5);
    p.line('blood', 6, -5, -7, -5, -4, -6, -1, -4, 3);
    p.dot('blood', 7, -4, 3 + (p.s.wave + 1), 0.7);
    martyrFace(p);
  }
  if (p.s.anim === 'shriek' && p.s.thrust > 0) {
    p.poly('blood', 1, -8, -3, -4, -4, -2, -3, -3, 1, -7, 3, -9, 2);
    p.line('bone', 5, -8, -2, -6, -2);
  }
  if (k === 'flagellant_zealot') {
    p.line('rust', 3, -7, -13, 4, -15, 6, -12);
    for (let i = 0; i < 4; i++) p.line('bone', 4, -5 + i * 3, -13, -7 + i * 3, -18 + (i % 2));
    p.poly('rust', 2, -6, -2, 0, -3, -1, 3, -4, 5);
  }
}
