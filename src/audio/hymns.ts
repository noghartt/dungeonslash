import { scribe, SEAL, roots, third } from './notation';
// Antiphonal service in D. The pedal walks into each new harmony by a semitone;
// the Great only enters after the quieter Swell has asked its question.
export function title() {
  const w = scribe(50, 68, 4, ['Introit · Swell', 'Answer · Great', 'Night office', 'Recessional'], 8);
  const ground = roots('0 1 -5 0 -4 -7 1 -5 0 1 -5 0 -4 -7 1 -5 5 3 1 0 -2 -7 -4 -5 0 1 -5 0 -4 -7 1 -5');
  const hymn = [
    SEAL,
    '5:2 8:1 7',
    '8 7:.5 5:.5 2:2',
    '3:3 _:1',
    '8 12:2 10',
    '8:1.5 5:.5 3:2',
    '1 5 8:1.5 7:.5',
    '11:3.5 _:.5',
  ];
  const descant = [
    '19:2 17 15',
    '17:3 13',
    '14 11 8 7',
    '12:4',
    '15:1.5 17:.5 20:2',
    '17 15:2 12',
    '13:2 8 5',
    '7:2 11:2',
  ];
  const vigil = ['17:3 15', '15:2 10:2', '13:3 _:1', '12:4', '10:2 8:2', '5:3 3', '8:2 5 3', '2:2 -1:2'];
  ground.forEach((r, b) => {
    const s = b >> 3,
      i = b % 8,
      n = ground[(b + 1) % 32]!;
    const v = [0.7, 0.93, 0.58, 1][s]!;
    w.line(s === 2 ? 'choir' : 'organ', b, (s === 2 ? vigil : hymn)[i]!, 0, v);
    if (s === 1 || s === 3) w.line('viol', b, descant[i]!, s === 3 ? 0 : -12, v * 0.76);
    w.note('sub', b, 0, i % 2 === 0 ? 2.8 : 3.45, r - 12, v);
    if (i % 2 === 0) w.note('cello', b, 3, 0.92, n - 13, v * 0.9);
    if (s !== 2) {
      w.chord(s === 0 ? 'choir' : 'organ', b, 0.13, 2.7, [r + third(r), r + 7], v * 0.62);
      if (i % 2 === 1) w.line('cello', b, `7 5 ${third(r)}:2`, r - 12, v * 0.8);
    } else w.note('bell', b, 2, 1.1, r + 7, 0.46);
    if (s === 3 && i % 2 === 0) w.note('bell', b, 0, 3, r + 12, 0.83);
  });
  return w.finish();
}
// A broken-chord courante in triple time, dies away to a solo viol at the well.
export function village() {
  const w = scribe(
    55,
    92,
    3,
    ['Under the eaves', 'Market dance', 'The dry well', 'Home by moonlight'],
    8,
    0,
    0.055,
  );
  const ground = roots('0 -5 -4 -2 0 -7 -5 0 -4 -2 0 3 -7 -4 -5 -5 0 1 0 -5 -4 -7 1 -5 0 -5 -4 -2 -7 1 -5 0');
  const tune = [
    '7:1.5 10:.5 9',
    '7:2 2',
    '3:.75 5:.25 8 7',
    '5:2 2',
    '3 7:.5 10:.5 12',
    '10 8 5',
    '7:1.5 6:.5 2',
    '3:2 _',
  ];
  const dance = [
    '12:.5 15:.5 17:.75 15:.25 12',
    '14 17:.5 14:.5 10',
    '15:1.5 12:.5 10',
    '10 7 5',
    '8 10:.5 12:.5 17',
    '15:.5 12:.5 8:2',
    '7 11 14',
    '11:2 7',
  ];
  ground.forEach((r, b) => {
    const s = b >> 3,
      i = b % 8;
    w.line(
      'viol',
      b,
      s === 2
        ? ['12:1.125 13:.375 7:.75 3:.75', '13:2 7', '3:3', '2:3', '_:1 3:2', '5:3', '1:2 5', '2:2 -1'][i]!
        : (s === 1 ? dance : tune)[i]!,
      s === 3 && i === 4 ? 12 : 0,
      s === 2 ? 0.65 : 0.91,
    );
    if (s !== 2 || i > 3) {
      w.note('cello', b, 0, 1.7, r - 12, 0.83);
      w.note('cello', b, 2, 0.78, (i % 2 === 0 ? r + 7 : ground[(b + 1) % 32]! + 1) - 12, 0.67);
    }
    if (s !== 2) {
      const ar = s === 1 ? [0, third(r), 7, 12, third(r) + 12, 7] : [0, 7, third(r) + 12, 7, 12, third(r)];
      ar.forEach((k, j) => w.note('quill', b, j * 0.5, 0.46, k + r, 0.73 + (j === 0 ? 0.21 : 0)));
      if (s === 3 && i % 2 === 1) w.line('choir', b, '7:2 5', r, 0.57);
    } else if (i % 2 === 0) w.note('quill', b, 2, 0.9, r + 19, 0.54);
  });
  return w.finish();
}
export function victory() {
  const w = scribe(
    53,
    102,
    4,
    ['Acclamation', 'The gates open', 'Pilgrims return', 'Silver afterglow'],
    4,
    16,
  );
  const g = roots('0 -5 -4 0 0 5 -2 -5 -4 3 5 -5 0 -4 -5 0');
  const tune = [
    '0:.5 7:.5 12 15:2',
    '14:.5 11:.5 7 19:2',
    '20 19 15 12',
    '16:3 _',
    '16:2 14 12',
    '17:1.5 15:.5 12:2',
    '14:2 10 7',
    '11:3 7',
  ];
  g.forEach((r, b) => {
    const i = b % 8;
    w.line(
      b < 4 ? 'organ' : 'viol',
      b,
      b >= 12 ? ['16:3 12', '15:2 8:2', '14 11 7:2', '12:4'][b - 12]! : tune[i]!,
      0,
      b < 4 ? 1 : 0.79,
    );
    w.line('cello', b, b % 2 ? '7:2 5 2' : '0:2 7 12', r - 12, 0.76);
    if (b < 4) {
      w.note('drum', b, 0, 0.65, r - 12, 1);
      w.note('bell', b, 2, 2, r + 12, 1);
    } else w.chord('choir', b, 0.1, 3.65, [r + third(r), r + 7], 0.63);
    if (b >= 8 && b < 12) w.line('quill', b, '0:.5 7:.5 12 7:.5 12:.5 15', r, 0.73);
  });
  return w.finish();
}
export function death() {
  const w = scribe(46, 54, 4, ['Passing bell', 'Last breath', 'The gravedigger', 'Earth'], 4);
  const g = roots('0 1 -5 0 -2 -4 -7 -5 0 1 -5 -4 -7 1 -5 0');
  const lament = [
    '19:3 17',
    '17:2 13:2',
    '14 11 8:2',
    '7:4',
    '10:2 8:2',
    '8:3 3',
    '5:2 3 1',
    '2:3 _',
    SEAL,
    '8:2 5:2',
    '7:3 2',
    '3:4',
    '5:2 3:2',
    '1:4',
    '2:2 -1:2',
    '0:3 _',
  ];
  g.forEach((r, b) => {
    if ([0, 4, 8, 14].includes(b)) w.note('bell', b, 0, 3.8, r - 5, 1);
    w.line(b < 8 ? 'viol' : 'cello', b, lament[b]!, 0, b >= 12 ? 0.68 : 0.84);
    if (b < 12) w.note('sub', b, 0, 3.7, r - 12, 0.77);
    if (b >= 4 && b < 12) w.line('choir', b, b % 2 ? '7:3 5' : '3:2 5 7', r, 0.62);
    if (b >= 12) w.note('organ', b, 1, b === 15 ? 3.3 : 2.8, r - 12, 0.52);
    if (b === 15) w.note('cello', b, 3, 1.18, 7, 0.74); // the bell answers over a held fifth
  });
  return w.finish();
}
