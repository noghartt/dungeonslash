import { Pen } from './paint';

/** Digitigrade hocks, arched loin, hollow belly and a jaw hung on sinew: no humanoid bones. */
export function kennel(root: Pen) {
  const s = root.s,
    v = s.kind === 'vicar_sanguis';
  const damaged = [...s.missing].filter((x) =>
    ['foreL', 'foreR', 'hindL', 'hindR', 'armR', 'legL', 'legR', 'armL'].includes(x),
  ).length;
  const lostFront = Number(s.missing.has(v ? 'armL' : 'foreL')) + Number(s.missing.has(v ? 'armR' : 'foreR'));
  const slump = lostFront === 2 ? 1 : lostFront * 0.18;
  const p = root.branch(
    -2 * s.thrust,
    -26 + (v ? -10 : 0) + s.wave + s.flinch * 2 + damaged * 3 + slump * 12 + (s.anim === 'stagger' ? 5 * s.flinch : 0),
    (v ? 0.36 : 0) -
      0.07 * s.thrust -
      slump * 0.43 +
      (s.anim === 'dodge' ? 0.38 : s.anim === 'stagger' ? -0.49 : 0.18) * s.flinch,
  );
  function limb(front: boolean, far: boolean) {
    const id = v
      ? front
        ? far
          ? 'armL'
          : 'armR'
        : far
          ? 'legL'
          : 'legR'
      : front
        ? far
          ? 'foreL'
          : 'foreR'
        : far
          ? 'hindL'
          : 'hindR';
    p.part(
      id,
      (front ? -16 : 16) + (far ? 3 : 0),
      front ? (v ? -12 : -4) : 0,
      (far ? -1 : 1) * (0.19 + s.stride * 0.4) + (front ? s.thrust * 0.6 : 0) + s.death * (front ? 1.42 : -1.12),
      (q) => {
        const knee = front ? (v ? 8 : 2) : -7,
          len = v ? (front ? 21 : 17) : 11;
        const wrist = knee + (front ? (v ? -14 : -1) : 7),
          restFore = len + (v && front ? 20 : 8);
        const contact = q.at(wrist - 6, restFore + (front && v ? 17 : 10));
        // Plant the digitigrade feet on the same plane while the back rises; the foreleg lifts during a pounce.
        const air =
          Math.max(0, s.stride * (far ? 1 : -1)) * 3 + (s.anim === 'slam' && front ? Math.max(0, -s.lift) * 9 : 0);
        const correction =
          (root.y - (2 + air) * root.scale - contact[1]) / (q.scale * Math.max(0.5, Math.cos(q.angle)));
        const fore = restFore + Math.max(-12, Math.min(12, correction)) * (1 - s.death);
        if (v && front) {
          q.poly('blood', 3, -4, -9, 2, -12, 6, -5, 3, 8, 4, 13, 0, 12, -1, 18, -4, 8);
          q.rod('flesh', 2, -4, -1, -6, 14, 3.8, 2.8);
          q.line('bone', 4, -4, 1, -4, 6, -5, 10);
        }
        q.rod('blood', 3, 0, 0, knee, len, front ? 4 : 5, 2.8);
        q.rod('flesh', 2, 1, 0, knee + 1, len - 1, 2, 1);
        q.rod('blood', 3, knee, len, wrist, fore, v && front ? 3.6 : 2.5, 1.7);
        q.line('bone', 4, knee - 1, len, wrist - 1, fore - 1);
        if (v && front) {
          q.poly('flesh', 3, knee - 3, len - 2, knee + 2, len - 3, knee + 3, len, knee - 1, len + 4, knee - 4, len + 3);
          q.line('blood', 5, knee - 1, len + 4, wrist + 2, fore - 3);
        }
        const paw = q.branch(wrist, fore);
        paw.rod('flesh', 2, 0, 0, -4, front && v ? 15 : 8, 1.6, 2.3);
        const y = front && v ? 15 : 8;
        for (let i = 0; i < 3; i++) paw.line('bone', 5, -4 + i, y, -7 + i, y + 2, -9 + i, y + 1);
        if (v) {
          paw.rod('gold', 4, -4, y - 3, -2, y - 3, 1, 1);
          if (front)
            for (let j = 0; j < 3; j++) {
              paw.rod('flesh', 3, -3 + j * 2, y, -7 + j * 3, y + 3 - j, 1, 0.7);
              paw.line('bone', 5, -7 + j * 3, y + 3 - j, -11 + j * 3, y + 4 - j, -11 + j * 3, y + 1 - j);
            }
        }
      },
      far ? -1 : 0,
    );
  }
  limb(false, true);
  limb(true, true);
  p.part('torso', 0, 0, 0, (q) => {
    s.joints.chest = q.at(-11, -4);
    if (v) {
      for (let i = 0; i < 6; i++) {
        const x = -19 + i * 4,
          y = -14 - (i % 2) * 2;
        q.poly('flesh', 2, x - 2, y, x - 1, y - 6, x - 4, y - 12 + (i % 3), x + 1, y - 8, x + 4, y - 3);
        q.line('bone', 4, x - 3, y - 11 + (i % 3), x, y - 7, x + 1, y - 4);
      }
    }
    const tail = q.branch(18, -7, s.wave * 0.09 + s.death * 0.68);
    tail.rod('blood', 3, 0, 0, 12, -5, 3, 2);
    tail.rod('flesh', 2, 12, -5, 21, -14, 2, 0.8);
    tail.line('bone', 4, 20, -13, 22, -18, 21, -21);
    q.poly(
      'blood',
      3,
      -28,
      -7,
      -23,
      -15,
      -15,
      -20,
      -7,
      -16,
      2,
      -13,
      13,
      -13,
      20,
      -10,
      24,
      -4,
      20,
      5,
      15,
      6,
      9,
      1,
      3,
      0,
      -5,
      7,
      -13,
      9,
      -20,
      5,
      -21,
      0,
    );
    q.poly('flesh', 3, -23, -12, -17, -18, -9, -16, -2, -13, 6, -11, 14, -12, 19, -9, 7, -8, -2, -7, -12, -10, -18, -6);
    q.poly('blood', 5, -20, -9, -15, -14, -8, -13, -13, -8, -18, -4, -22, 1);
    if (!v) {
      q.poly(
        'blood',
        1,
        -20,
        0,
        -14,
        6,
        -8,
        5,
        1,
        -1,
        8,
        -1,
        15,
        2,
        20,
        2,
        18,
        5,
        13,
        5,
        7,
        1,
        1,
        1,
        -7,
        7,
        -13,
        9,
        -18,
        6,
      );
    }
    for (let i = 0; i < 6; i++) {
      const x = -13 + i * 3;
      q.rod('flesh', 2, x, -10 + i * 0.4, x + 1, -5 + i * 0.15, 1.3, 1);
      q.line('bone', 4, x + 1, -6 + i * 0.2, x, -2, -2 + x, 1 - i * 0.45);
    }
    for (let i = 0; i < 7; i++) {
      const x = -17 + i * 4,
        y = -16 + Math.sin(i * 0.5) * 3;
      q.rod('bone', 3, x, y, x + 2, y, 1.5, 0.8);
    }
    if (v) {
      q.poly(
        'blood',
        4,
        -20,
        -15,
        -16,
        -20,
        -10,
        -20,
        -3,
        -13,
        8,
        -10,
        17,
        -11,
        18,
        -8,
        7,
        -6,
        13,
        7,
        8,
        5,
        10,
        16,
        2,
        6,
        -3,
        1,
        -2,
        10,
        -10,
        3,
        -13,
        -5,
      );
      q.line('rust', 7, -18, -17, -9, -13, -5, -5, 1, 1, 8, 12);
      for (let i = 0; i < 5; i++) q.line('bone', 5, -14 + i * 5, -15 + (i % 2) * 3, -11 + i * 5, -22 + (i % 2) * 4);
    }
  });
  limb(false, false);
  limb(true, false);
  // A howl inhales before the release but never dips the muzzle into the floor.
  const howl =
    s.anim === 'shriek' || s.anim === 'breath'
      ? Math.min(1, s.progress / 0.24) * Math.min(1, (1 - s.progress) / 0.28)
      : 0;
  p.part(
    'head',
    -23,
    -9,
    -0.12 + s.wave * 0.025 + (howl > 0 ? 1.23 * howl : (s.anim === 'bite' ? -0.42 : -0.22) * s.lift),
    (q) => {
      s.joints.eyeL = q.at(-7, -8);
      s.joints.eyeR = q.at(-6, -8);
      s.joints.mouth = q.at(-21, 1);
      const jaw = q.branch(-3, 0, -0.09 - 0.45 * Math.max(0, s.thrust, howl));
      jaw.poly('blood', 3, 2, -1, -4, 6, -15, 9, -21, 8, -18, 5, -10, 3, -7, 0);
      jaw.line('bone', 4, -19, 7, -12, 6, -7, 3);
      for (let i = 0; i < 4; i++) jaw.line('bone', 6, -16 + i * 3, 6 - i * 0.5, -15 + i * 3, 3 - i * 0.5);
      q.poly(
        'flesh',
        3,
        4,
        -5,
        6,
        -14,
        2,
        -20,
        -1,
        -12,
        -7,
        -14,
        -10,
        -9,
        -13,
        -6,
        -22,
        -5,
        -24,
        -2,
        -20,
        2,
        -10,
        1,
        -6,
        -1,
        -4,
        2,
      );
      q.poly('bone', 4, -3, -12, -7, -11, -11, -5, -22, -3, -21, -1, -10, -3, -7, -6, -2, -8);
      q.rod('stone', 1, -23, -3, -21, -3, 1.5);
      q.line('blood', 2, -9, -8, -4, -9, -6, -6);
      q.dot('gold', 5, -7, -8, 0.6);
      for (let i = 0; i < 4; i++)
        q.poly('bone', 6, -20 + i * 3, 0, -18 + i * 3, -1, -19 + i * 3, 2 + (i === 2 ? 2 : 0));
      if (v) {
        for (let i = 0; i < 2; i++) {
          const horn = q.branch(i * 7, -12, -0.25 + i * 0.5);
          horn.rod('bone', 2, 0, 0, 5, -10, 3, 2);
          horn.rod('bone', 3, 5, -10, 2, -21, 2, 0.6);
          horn.line('bone', 5, 4, -12, 10, -17, 11, -23);
        }
        q.poly('blood', 4, -5, -12, -7, -21, -5, -28, 0, -24, 2, -16);
        q.line('gold', 4, -7, -21, -2, -19);
      }
    },
  );
}
