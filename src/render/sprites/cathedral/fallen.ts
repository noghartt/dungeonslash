import { Pen } from './paint';
import { head, hand } from './vestments';
import type { RampName } from '../../pixel/palette';

/** Death's held cel is drawn along the floor, not a standing cut-out rotated about the feet.
 * Foreshortened crowns, jumbled limbs and pooled cloth read even with the gore option off. */
export function fallen(p: Pen, beast: boolean) {
  const s = p.s,
    k = s.kind,
    bride = k === 'red_bride',
    saint = k === 'bleeding_saint',
    vicar = k === 'vicar_sanguis',
    axe = k === 'executioner',
    zeal = k === 'flagellant_zealot',
    noble = k === 'vampire_thrall',
    priest = k === 'crimson_priest' || vicar;
  const m: RampName = bride ? 'bone' : saint || noble || axe ? 'steel' : zeal ? 'flesh' : 'blood';
  if (beast) {
    // On its flank, four hocks kicked out in opposite directions.
    for (let i = 0; i < 4; i++) {
      const fore = i % 2 === 0,
        far = i < 2,
        id = vicar
          ? fore
            ? far
              ? 'armL'
              : 'armR'
            : far
              ? 'legL'
              : 'legR'
          : fore
            ? far
              ? 'foreL'
              : 'foreR'
            : far
              ? 'hindL'
              : 'hindR';
      p.part(
        id,
        fore ? -13 : 15,
        far ? -8 : -3,
        0,
        (q) => {
          const e = fore ? -10 : 7,
            x = fore ? -16 : 19;
          q.rod('blood', 3, 0, 0, e, far ? -7 : -1, 3, 2.2);
          q.rod('flesh', 3, e, far ? -7 : -1, x, far ? -3 : 2, 2, 1);
          q.line('bone', 5, x, far ? -3 : 2, x - 4, far ? -4 : 2);
        },
        far ? -1 : 0,
      );
    }
    p.part('torso', 0, -5, 0, (q) => {
      s.joints.chest = q.at(-12, -1);
      q.poly('blood', 3, -23, 1, -21, -6, -16, -9, -6, -8, 1, -4, 11, -5, 19, -3, 23, 1, 20, 4, 5, 5, -8, 3, -16, 5);
      q.rod('flesh', 3, 19, -1, 30, -4, 2, 1);
      q.line('bone', 3, 30, -4, 37, -2, 42, -3);
      for (let i = 0; i < 6; i++) {
        const x = -16 + i * 3;
        q.line('flesh', 4, x, -6 + i * 0.4, x + 2, -3, x + 1, 0, x - 1, 1);
      }
      if (vicar) {
        q.poly('blood', 4, -17, -7, -4, -9, 4, -5, 16, -3, 21, 2, 12, 1, 6, 4, -5, -1, -11, 1);
        q.line('gold', 3, -14, -8, -3, -7, 1, -5, 10, -2);
      }
    });
    p.part('head', -21, -6, 0.06, (q) => {
      q.poly(
        'flesh',
        3,
        4,
        1,
        2,
        -7,
        -2,
        -13,
        -3,
        -7,
        -8,
        -6,
        -12,
        -3,
        -23,
        -3,
        -22,
        0,
        -13,
        2,
        -5,
        1,
        -10,
        5,
        -17,
        5,
        -18,
        3,
        -22,
        3,
        -21,
        6,
        -10,
        7,
        0,
        4,
      );
      q.line('bone', 5, -21, -2, -13, -2, -9, -5, -5, -5);
      q.line('blood', 1, -11, -3, -7, -4);
      for (let i = 0; i < 4; i++) q.line('bone', 5, -20 + i * 3, 1, -19 + i * 3, 3);
      if (vicar) {
        q.rod('bone', 3, -3, -5, -8, -12, 2.5, 1.4);
        q.rod('bone', 4, -8, -12, -19, -13, 1.6, 0.6);
        q.line('bone', 5, -14, -12, -17, -17);
      }
      s.joints.mouth = q.at(-22, 2);
      s.joints.eyeL = q.at(-9, -3);
    });
    return;
  }
  if (saint)
    p.part('mass', 0, -4, 0, (q) => {
      q.rod('rust', 3, -34, 1, 35, 1, 1.6);
      q.line('gold', 4, -34, 0, -25, -4, 26, -4, 35, 0);
      for (let i = 0; i < 10; i++) {
        const x = -29 + i * 6;
        q.line('rust', 5, x, 0, x + 3, -3, x + 6, 0);
      }
      const h = q.branch(26, -4);
      for (let i = 0; i < 20; i++) {
        const a = (i * Math.PI) / 10,
          b = ((i + 1) * Math.PI) / 10;
        h.line('gold', 4, Math.cos(a) * 14, Math.sin(a) * 3, Math.cos(b) * 14, Math.sin(b) * 3);
        if (i % 2 === 0)
          h.poly(
            'steel',
            6,
            Math.cos(a) * 14 - 1,
            Math.sin(a) * 3,
            Math.cos(a) * 20,
            Math.sin(a) * 5,
            Math.cos(a) * 14 + 2,
            Math.sin(a) * 3 + 1,
          );
      }
    });
  if (bride)
    p.part('wingL', -12, -2, 0, (q) => {
      q.poly('blood', 3, 2, -3, -9, -5, -18, -3, -32, -4, -44, -1, -39, 2, -30, 1, -26, 3, -8, 1);
      for (let i = 0; i < 4; i++) {
        const h = q.branch(-10 - i * 9, -2 - (i % 2), 1.45);
        hand(h, true);
      }
    });
  if (!saint)
    for (const far of [true, false])
      p.part(
        far ? 'legL' : 'legR',
        -3,
        far ? -7 : -3,
        0,
        (q) => {
          const y = far ? -2 : 1;
          q.rod('stone', 3, 0, 0, -13, y, 3.6, 2.8);
          q.rod('rust', 3, -13, y, -30, y + 2, 2.8, 2.1);
          q.poly('rust', 3, -28, y, -32, y - 1, -36, y - 4, -38, y - 3, -35, y + 3, -29, y + 4);
          q.line('rust', 6, -36, y - 3, -32, y);
        },
        far ? -1 : 0,
      );
  const limb = (far: boolean, extra = false) =>
    p.part(
      extra ? 'extraArmL' : far ? 'armL' : 'armR',
      16,
      far ? -6 : -4,
      0,
      (q) => {
        const dir = far ? 1 : -1;
        q.rod(m, 3, 0, 0, dir * 8, far ? -5 : 3, 3.5, 2.1);
        q.rod(saint ? 'stone' : 'flesh', saint ? 6 : 2, dir * 8, far ? -5 : 3, dir * 18, far ? -4 : 4, 2.2, 1.5);
        const wrist = q.branch(dir * 18, far ? -4 : 4, far ? -1.6 : 1.4);
        hand(wrist, noble || bride);
        if (!extra) s.joints[far ? 'offhand' : 'weapon'] = wrist.at(0, 1);
      },
      far ? -1 : 0,
    );
  limb(true);
  p.part('torso', 0, -4, 0, (q) => {
    s.joints.chest = q.at(12, -4);
    q.poly(
      m,
      3,
      -30,
      2,
      -21,
      -2,
      -16,
      -4,
      -8,
      -5,
      0,
      -10,
      7,
      -9,
      12,
      -11,
      19,
      -8,
      23,
      -5,
      20,
      0,
      12,
      2,
      -1,
      2,
      -7,
      4,
      -16,
      2,
      -25,
      4,
    );
    for (let i = 0; i < 4; i++)
      q.line(m, 4 + (i % 2), -24 + i * 5, 1 - (i % 2), -13 + i * 5, -2 - (i % 3), -7 + i * 6, -3 - (i % 2));
    if (bride) {
      q.poly(
        'bone',
        4,
        9,
        -7,
        4,
        -6,
        -6,
        -7,
        -14,
        -3,
        -25,
        -6,
        -32,
        -1,
        -43,
        0,
        -41,
        4,
        -32,
        3,
        -26,
        5,
        -19,
        3,
        -14,
        5,
        -3,
        2,
      );
      for (let i = 0; i < 5; i++) {
        const x = -34 + i * 8;
        q.line('bone', 6, x, -1, x + 3, -2, x + 8, -2);
        q.line('blood', 5, x, 3, x + 4, 1, x + 6, 2);
      }
    }
    if (bride || priest) {
      q.line('bone', 4, -26, 2, -19, 0, -12, 1, -7, -2, 0, -1, 9, -6);
      for (let i = 0; i < 5; i++) q.dot(bride ? 'blood' : 'gold', 4, -19 + i * 6, -2 - (i % 3), 1.1);
    }
    if (axe) {
      q.poly('bone', 3, -11, 1, -5, -5, 9, -8, 15, -7, 10, -3, 3, -1);
      q.line('blood', 5, 8, -6, 3, -4, -2, -3);
    }
    if (s.gore) q.line('blood', s.rot ? 3 : 5, 10, -6, 7, -3, 1, -3);
  });
  if (saint) limb(false, true);
  limb(false);
  p.part('head', 22, -6, saint || bride ? 0 : 1.4, (q) => {
    if (saint || bride) {
      const skin = saint ? 'stone' : 'bone';
      q.poly(skin, 5, -2, 1, -1, -3, 3, -5, 4, -7, 7, -5, 11, -5, 15, -3, 16, 0, 14, 3, 8, 4, 1, 2);
      q.line(skin, 2, 5, -4, 7, -2, 10, -3);
      q.line('blood', 4, 8, -1, 10, 1, 12, 2);
      q.poly('bone', 4, 10, -5, 14, -6, 18, -4, 22, -1, 30, 1, 34, 3, 27, 4, 17, 2, 12, 0);
      q.line('bone', 6, 13, -5, 18, -3, 21, 0, 29, 2);
      if (bride) for (let i = 0; i < 3; i++) q.dot('blood', 5, 13 + i * 3, -4 + i, 1);
      s.joints.eyeL = q.at(8, -3);
      s.joints.mouth = q.at(3, -4);
      return;
    }
    head(q);
    s.joints.eyeL = q.at(-6, -8);
    s.joints.mouth = q.at(-7, -2);
  });
  // Props no longer turn with the hand. Their flat faces catch a sliver of torchlight on the floor.
  if (!s.only && !s.missing.has('armR')) {
    const q = p.branch(-8, 1);
    if (axe) {
      q.rod('rust', 4, -30, -1, 14, 0, 1.6);
      q.poly('steel', 4, -26, -2, -30, -6, -39, -8, -47, -7, -52, -4, -47, -2, -41, -3, -33, 1);
      q.line('steel', 7, -52, -4, -47, -7, -39, -7);
      q.line('blood', 4, -50, -4, -46, -5);
    } else if (k === 'blood_cultist') {
      q.line('rust', 5, -23, 0, -30, -1);
      q.poly('steel', 5, -30, -2, -48, -2, -38, 1, -30, 1);
      q.line('steel', 7, -46, -2, -32, -2);
    } else if (priest) {
      q.rod('gold', 3, -21, -1, -27, -2, 1.4);
      q.poly('gold', 3, -27, -4, -32, -6, -34, 0, -27, -1);
      q.line('bone', 4, -32, -6, -34, 0);
    } else if (zeal) for (let i = 0; i < 3; i++) q.line('rust', 4, -10, -1, -20, -2, -29, 1, -36 + i * 3, i - 2);
  }
}
