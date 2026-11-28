import { Pen } from './paint';

/** Boss-scale embroidery is placed on the large planes, not a magnified humanoid sprite. */
export function bridalDamask(p: Pen) {
  const phase = p.s.phase;
  for (let i = -2; i <= 2; i++) {
    const a = i * 2,
      hem = i * 8 + p.s.wave * 0.85;
    p.poly('bone', i % 2 ? 4 : 5, a, 2, a + 1, 6, hem + 2, 27, hem + 2, 34, hem, 32, a + 1, 16);
    p.line('bone', 6, a, 4, a + 1, 11, hem, 25);
    p.line('bone', 3, hem - 1, 26, hem - 2, 31, hem - 4, 34);
    const h = 32 - phase * 5 - Math.abs(i) * 1.8;
    p.poly(
      'blood',
      phase ? 4 : 3,
      hem - 4,
      37,
      hem - 2,
      h + 1,
      hem - 2,
      h - 4,
      hem,
      h + 1,
      hem + 2,
      h - 1,
      hem + 3,
      36,
    );
    p.line('blood', phase ? 6 : 5, hem - 2, h + 3, hem - 1, h + 6, hem - 2, h + 9);
  }
  for (let i = 0; i < 10; i++) {
    const x = -21 + i * 4,
      y = 34 + (i % 3);
    p.line('bone', 5, x - 1, y, x + 1, y + 2, x + 3, y - 1);
    p.dot('bone', 6, x + 1, y + 2, 0.55);
  }
  for (let i = 0; i < 4; i++) {
    const x = -5 - i * 0.9,
      y = 9 + i * 4;
    p.line('bone', 4, x - 1, y, x + 1, y - 2, x + 2, y);
    p.dot('bone', 6, x, y, 0.52);
  }
}
export function stoneHabit(p: Pen) {
  // Stone tunic splits at a flexed knee, then separate carved feet appear below.
  p.poly(
    'stone',
    4,
    -8,
    0,
    6,
    -1,
    9,
    10,
    12,
    21,
    15,
    31,
    14,
    35,
    8,
    34,
    5,
    29,
    2,
    33,
    -4,
    32,
    -8,
    35,
    -17,
    34,
    -14,
    27,
    -10,
    13,
  );
  p.poly('stone', 6, -7, 0, -4, 1, -4, 8, -8, 17, -14, 31, -12, 23);
  p.poly('stone', 5, 0, 2, 3, 0, 4, 7, 3, 12, 7, 24, 8, 30, 5, 26, 0, 15, -4, 12);
  p.line('stone', 8, -9, 10, -8, 5, -6, 2);
  p.line('stone', 7, -15, 30, -12, 24, -8, 20);
  p.line('stone', 6, -11, 31, -8, 30, -5, 23, -1, 20);
  p.line('stone', 3, 3, 17, 1, 19, 4, 20, 3, 23, 6, 25);
  p.rod('stone', 4, -7, 32, -8 - p.s.phase * 2, 37, 2.2, 1.7);
  p.rod('stone', 5, -8 - p.s.phase * 2, 37, -12 - p.s.phase * 3, 38, 1.7, 1.1);
  p.rod('stone', 4, 9, 32, 11, 37, 2, 1.6);
  p.line('stone', 7, 9, 37, 7, 38);
  for (let i = 0; i < 2; i++)
    p.line('blood', p.s.phase ? 5 : 3, -5 + i * 5, 2, -5 + i * 5, 9, -7 + i * 7, 14, -8 + i * 7, 16 + p.s.phase * 8);
}
export function cope(p: Pen) {
  for (const x of [-7, 4]) {
    p.poly('rust', 3, x, -17, x + 2, -16, x + 1, 8, x + 4, 24, x + 3, 29, x, 28, x - 2, 15);
    p.line('bone', 4, x, -15, x - 1, 2, x + 1, 16, x + 1, 26);
    for (let i = 0; i < 6; i++) {
      const y = -12 + i * 7;
      p.dot('gold', 4, x + 1 + (i > 3 ? 1 : 0), y, 0.7);
    }
  }
  p.line('rust', 6, -10, -23, -6, -19, 0, -17, 5, -18, 10, -21);
  for (let i = 0; i < 5; i++) {
    const x = -8 + i * 4,
      y = -22 + Math.sin(i * 0.8) * 3;
    p.dot('bone', 4, x, y, 0.75);
  }
  p.poly('gold', 3, -2, -18, 0, -20, 2, -18, 0, -15);
  p.dot('blood', 6, 0, -18, 0.8);
  if (p.s.rupture > 0) {
    const n = p.s.rupture;
    p.poly('blood', 1, 7, -24, 9, -20, 8, -16, 15, -7 * n, 9, -10, 6, -14);
    for (let i = 0; i < 3; i++)
      p.rod('bone', 3, 9 + i * 2, -18 + i * 4, 10 + i * 2 + 5 * n, -22 + i * 4 - 5 * n, 1.5, 0.45);
  }
}
export function martyrFace(p: Pen) {
  p.poly('stone', 6, -7, -12, -3, -14, 2, -12, 3, -8, 1, -3, -2, 0, -6, -1, -8, -4);
  p.poly('stone', 8, -7, -11, -4, -12, -1, -12, 0, -10, -5, -9);
  p.line('stone', 2, -7, -8, -5, -8, -3, -9);
  p.line('stone', 3, -1, -9, 1, -10);
  p.dot('bone', 7, -6, -8, 0.65);
  p.line('stone', 8, -6, -7, -8, -5, -6, -5);
  p.line('stone', 4, -4, -6, -2, -7, 0, -6);
  p.line('stone', 2, -6, -2, -3, -3, -1, -2);
  p.line('stone', 8, -4, -1, -2, -1);
  for (let i = 0; i < (p.s.phase ? 2 : 1); i++) {
    const x = i === 0 ? -6 : 0;
    p.line('blood', 5, x, -7, x - 1, -5, x, -3, x - 1, 1, x + 1, 4 + i * 2);
    p.dot('blood', 7, x + 1, 4 + i * 2 + p.s.wave, 0.7);
  }
}
