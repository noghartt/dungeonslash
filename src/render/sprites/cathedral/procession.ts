import { Pen } from './paint';
import { hand, head, torso } from './vestments';
import type { RampName } from '../../pixel/palette';

function implement(p: Pen, far: boolean) {
  const k = p.s.kind;
  // The wrist bends back around the haft. Keep the axe blade out of the hood's silhouette.
  if (k !== 'flagellant_zealot') p = p.branch(0, 0, -p.angle + p.s.thrust * 0.24);
  if (k === 'executioner' && !far) {
    const a = p.branch(0, 0, -0.69 - p.s.thrust * 0.94);
    p.s.joints.weaponTip = a.at(-27, -42);
    a.rod('rust', 4, 3, 15, -6, -39, 2, 1.5);
    for (let i = 0; i < 4; i++) a.line('steel', 5, -6, -33 + i * 2, -4, -34 + i * 2);
    a.poly(
      'steel',
      4,
      -9,
      -39,
      -1,
      -40,
      0,
      -35,
      7,
      -33,
      8,
      -28,
      -2,
      -31,
      -6,
      -27,
      -14,
      -24,
      -18,
      -17,
      -24,
      -23,
      -27,
      -31,
      -28,
      -43,
      -20,
      -39,
      -14,
      -37,
    );
    a.poly('steel', 6, -26, -42, -23, -33, -21, -27, -17, -23, -18, -18, -23, -23, -27, -32);
    a.line('steel', 8, -28, -42, -27, -33, -24, -25, -19, -19);
    a.poly('blood', 4, -26, -35, -23, -32, -23, -28, -20, -25, -19, -20, -24, -26);
  }
  if (k === 'blood_cultist' && !far) {
    p.rod('rust', 4, 2, 2, -5, -2, 1.7);
    p.line('gold', 4, -7, 1, -3, -5);
    p.poly('steel', 5, -6, -2, -9, -7, -15, -10, -18, -16, -11, -12, -6, -9, -4, -5);
    p.line('steel', 8, -17, -15, -12, -10, -6, -7);
    p.s.joints.weaponTip = p.at(-18, -16);
  }
  if (k === 'flagellant_zealot' && !far) {
    p.rod('rust', 4, 2, 3, -5, -8, 1.4);
    const s = p.s.self ? p.s.thrust * 1.8 : p.s.thrust;
    for (let i = 0; i < 3; i++) {
      const dx = -12 - i * 3 + 14 * s,
        dy = 18 + i * 4 - 35 * s;
      p.line('rust', 5, -5, -8, -10, -10, -14, -6, dx - 4, dy * 0.4, dx, dy);
      p.line('steel', 5, dx - 2, dy - 2, dx, dy, dx + 1, dy - 3);
    }
  }
  if ((k === 'crimson_priest' && !far) || (k === 'vicar_sanguis' && far)) {
    p.poly('gold', 3, -7, -11, 4, -11, 3, -7, 0, -4, -2, -4, -5, -7);
    p.line('bone', 5, -7, -11, 4, -11);
    p.line('blood', 5, -5, -10, 2, -10);
    p.rod('gold', 3, -2, -4, -2, 0, 0.8);
    p.line('gold', 4, -5, 1, 1, 1);
  }
  if (k === 'vicar_sanguis' && !far) {
    const z = p.branch(-2, 1, -p.angle + 0.12 * p.s.wave + 0.6 * p.s.thrust);
    z.line('steel', 5, 0, 0, -5, 15, -1, 19, 5, 15, 0, 0);
    z.rod('rust', 4, -4, 19, 4, 19, 1);
    z.poly('gold', 3, -4, 18, 3, 18, 6, 22, 3, 26, 0, 28, -3, 25, -6, 22);
    for (let i = -3; i < 4; i += 3) z.line('steel', 2, i, 20, i + 1, 22);
    z.dot('gold', 6, -1, 23, 0.7);
  }
}
function arm(p: Pen, far: boolean, extra = false) {
  const s = p.s,
    k = s.kind,
    saint = k === 'bleeding_saint',
    bare = k === 'flagellant_zealot' || k === 'executioner' || saint,
    claw = k === 'red_bride' || k === 'vampire_thrall';
  const id = extra ? 'extraArmL' : far ? 'armL' : 'armR',
    spread = saint
      ? extra
        ? 0.53
        : far
          ? -1.36 + s.phase * 0.59
          : 1.35 + s.phase * 0.52
      : far
        ? k === 'vicar_sanguis'
          ? -1
          : -0.45
        : k === 'vampire_thrall'
          ? 1.05
          : k === 'crimson_priest'
            ? 0.89
            : k === 'executioner'
              ? 0.52
              : k === 'red_bride'
                ? 0.44
                : k === 'flagellant_zealot'
                  ? -0.27
                  : 0.22;
  p.part(
    id,
    far ? 5 : -5,
    extra ? -13 : -23,
    spread + s.wave * 0.04 + (far ? 0.3 : 1) * (s.self ? -1.8 : s.cast ? 0.8 : 1.1) * s.lift,
    (q) => {
      const m: RampName = saint
        ? 'stone'
        : bare
          ? 'flesh'
          : k === 'red_bride'
            ? 'bone'
            : k === 'vampire_thrall'
              ? 'steel'
              : 'blood';
      const thick = k === 'executioner' ? 5 : bare ? 3.2 : 4;
      q.rod(m, saint ? 5 : 2, 0, 0, far ? 3 : 5, 13, thick, thick * 0.72);
      if (!bare) {
        q.poly(m, 4, -3, -2, 2, -3, 7, 5, 8, 12, 3, 14, -1, 11, -2, 4);
        q.line('rust', 7, 1, 11, 7, 9);
      }
      const e = q.branch(far ? 3 : 5, 13, (far ? 0.24 : 0.95) + (s.self ? 1.8 : s.cast ? 0.72 : 0.48) * s.thrust);
      e.rod(m, saint ? 5 : 3, 0, 0, 0, 13, thick * 0.83, 2);
      if (bare) {
        for (let i = 0; i < 2; i++) e.line(saint ? 'rust' : 'bone', saint ? 4 : 3, -2, 8 + i * 2, 2, 7 + i * 2);
      }
      const wrist = e.branch(0, 14);
      if (!extra) {
        s.joints[far ? 'offhand' : 'weapon'] = wrist.at(0, 0);
        if (!far) {
          s.joints.weaponTip = wrist.at(k === 'executioner' ? -34 : -10, k === 'executioner' ? -30 : -8);
          s.joints.muzzle = wrist.at(-3, 1);
        }
      }
      implement(wrist, far);
      hand(wrist, claw || extra);
      if (saint) {
        wrist.dot('blood', 5, -2, 2, 1.5);
        wrist.line('steel', 6, -4, 1, 2, 4);
      }
    },
    far ? -1 : 0,
  );
}
function leg(p: Pen, far: boolean) {
  const s = p.s,
    k = s.kind;
  const a = far ? -0.32 : 0.21;
  p.part(
    far ? 'legL' : 'legR',
    far ? 4 : -3,
    0,
    a + (far ? -1 : 1) * s.stride * 0.46,
    (q) => {
      const w = k === 'executioner' ? 5 : 3.6;
      q.rod('stone', 3, 0, 0, 1, 17, w + 1, w);
      const knee = q.branch(1, 17, -0.09 - s.stride * (far ? -0.22 : 0.22));
      knee.rod('rust', 3, 0, 0, 1, 18, w, w * 0.65);
      for (let i = 0; i < 3; i++) knee.line('rust', 5, -2, 4 + i * 4, 3, 2 + i * 4);
      knee.poly('rust', 3, -2, 15, 3, 15, 4, 21, -8, 21, -10, 20, -8, 18, -3, 18);
      knee.line('rust', 6, -8, 18, -4, 17, 1, 17);
    },
    far ? -1 : 0,
  );
}
function reliquary(p: Pen) {
  p.part('mass', 0, 0, 0, (q) => {
    const raised = q.s.phase ? 9 : 0;
    for (const sign of [-1, 1]) {
      const x = sign * 20;
      q.poly('rust', 2, x - 3, 34, x + 2, 34, x + 2, -36, x, -43, x - 3, -36);
      q.line('gold', 3, x - 2, 31, x - 2, -36);
      for (let i = -5; i < 5; i++) {
        q.poly('rust', 5, x - 2, i * 7, x, i * 7 - 3, x + 2, i * 7, x, i * 7 + 3);
        q.dot('bone', 4, x - 1, i * 7 - 1, 0.55);
      }
      q.line('rust', 5, x, 14, sign * 10, 3, 0, -1);
      q.poly('bone', 2, x - 5, 37, x - 3, 32, x + 2, 32, x + 5, 37);
    }
    const ring = q.branch(-2, -36 - raised);
    const rad = 15;
    let xx = rad,
      yy = 0;
    for (let i = 1; i <= 24; i++) {
      const a = (Math.PI * i) / 12,
        x = Math.cos(a) * rad,
        y = Math.sin(a) * rad;
      ring.line('gold', 4, xx, yy, x, y);
      if (i % 2 === 0) {
        const ray = ring.branch(x, y, a + Math.PI / 2 + (q.s.phase ? 0.08 * q.s.wave : 0));
        ray.poly('steel', 5, -2, 1, -2, -5, 0, -10 - (i % 3), 2, -5, 1, 0);
        ray.line('bone', 6, -2, -4, 0, -10 - (i % 3));
      }
      xx = x;
      yy = y;
    }
  });
}
function train(p: Pen) {
  p.part('wingL', 3, 0, 0, (q) => {
    const w = q.s.wave;
    q.poly('blood', 3, -2, -3, 5, -4, 14, 12, 21, 23, 34, 29, 48, 30 + w, 56, 35, 43, 36, 35, 34, 25, 36, 8, 34);
    q.poly('bone', 3, 2, -2, 12, 13, 21, 25, 41, 31, 29, 31, 15, 27, 5, 15);
    for (let i = 0; i < 4; i++) {
      const a = q.branch(12 + i * 9, 23 + i * 3, -1.95 + Math.sin(i + w) * 0.18 - (q.s.phase === 2 ? 0.7 : 0));
      a.rod('flesh', 2, 0, 0, 4, 5, 2.1, 1.8);
      a.rod('flesh', 3, 4, 4, 4, 8, 2, 2.8);
      for (let j = 0; j < 4; j++) {
        a.rod('flesh', 3, 2 + j * 1.5, 7, 1 + j * 2.2, 12 + (j % 2) * 2, 0.85, 0.56);
        a.line('bone', 5, 1 + j * 2.2, 12 + (j % 2) * 2, 1 + j * 2.2, 14 + (j % 2));
      }
      a.line('flesh', 4, 2, 6, -1, 8, -2, 7);
    }
  });
}
export function procession(root: Pen) {
  const s = root.s,
    k = s.kind,
    saint = k === 'bleeding_saint',
    bride = k === 'red_bride';
  const legLoss = Number(s.missing.has('legR')) + Number(s.missing.has('legL'));
  const hip = root.branch(s.thrust * -3, -39 + s.wave * 0.65 + legLoss * 6);
  if (!saint) {
    leg(hip, true);
    leg(hip, false);
  }
  const p = hip.branch(
    0,
    0,
    (k === 'blood_cultist' ? -0.19 : k === 'flagellant_zealot' ? -0.29 : k === 'vampire_thrall' ? -0.24 : -0.065) -
      0.18 * s.thrust +
      0.22 * s.flinch +
      (legLoss ? 0.13 : 0),
  );
  if (saint) reliquary(p);
  if (bride) train(p);
  arm(p, true);
  if (saint) arm(p, false, true);
  p.part('torso', 0, 0, 0, torso);
  arm(p, false);
  p.part('head', -3, -28, -0.07 * s.wave - 0.09 * s.thrust, (q) => {
    s.joints.eyeL = q.at(-6, -8);
    s.joints.eyeR = q.at(-4, -8);
    s.joints.mouth = q.at(-7, -2);
    head(q);
  });
}
