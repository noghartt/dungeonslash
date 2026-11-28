import { scribe, roots, third, SEAL } from './notation';
// Inverted pedal: even with the upper manuals silent the bass has its own 3+3+2 hook.
export function battle() {
  const w = scribe(50, 127, 4, ['The pursuit', 'Knives out', 'Under the shield', 'Countercharge'], 8);
  const g = roots('0 0 -4 -5 0 -7 1 -5 -4 -2 0 3 5 1 -5 -5 -7 -4 -2 0 1 1 -5 -5 0 -4 -2 -5 0 1 -5 0');
  const chase = [
    '12:.75 7:.25 12:.5 15:.5 14 12',
    '7:.5 8:.5 7:.5 5:.5 3:2',
    '8 12:.5 15:.5 17 15',
    '14:1.5 11:.5 8 7',
    '15:.5 14:.5 12 7 3',
    '5 8 10:.5 8:.5 5',
    '13:.75 8:.25 13 17 15',
    '14 11:.5 8:.5 7 11',
  ];
  const knives = [
    '15:1.5 17:.5 20 19',
    '17 14:.5 12:.5 10:2',
    '19:.5 15:.5 12 15 19',
    '22:1.5 19:.5 15 10',
    '17:.5 20:.5 22 20 17',
    '17 13:.5 8:.5 5 8',
    '14:.5 11:.5 8 7 11',
    '14:1.5 17:.5 14 11',
  ];
  g.forEach((r, b) => {
    const s = b >> 3,
      i = b % 8;
    w.line(
      'cello',
      b,
      s === 2
        ? '0:2 _:1 7'
        : i % 2
          ? `0:.5 0:.5 7 5:.5 ${third(r)}:.5 2`
          : `0:.75 7:.75 0:.5 12:.75 7:.75 ${third(r)}:.5`,
      r - 12,
      0.94,
    );
    w.line('quill', b, s === 2 ? '_:1 7:.5 12:.5 _:1 7' : '_:1 7:.5 12:.5 _:1 7:.5 12:.5', r, 0.84);
    w.line(
      s === 1 ? 'viol' : 'organ',
      b,
      s === 2
        ? ['0:2 3:2', '8:3 7', '5:2 10:2', '7:3 3', '1:2 8:2', '5:3 8', '7:3 8', '11:4'][i]!
        : (s === 1 ? knives : chase)[i]!,
      0,
      0.99,
      0.3,
    );
    for (const t of s === 2 ? [0, 3] : i % 2 ? [0, 1, 2.5, 3] : [0, 1.5, 2])
      w.note('drum', b, t, 0.45, r - 12 + (t % 1 ? 7 : 0), t === 0 ? 1 : 0.7, 0.3);
    if (s !== 2) w.chord('choir', b, 0.06, 2.63, [r + third(r), r + 7], 0.8, 0.72);
    w.line(
      'organ',
      b,
      i % 2 ? `12 7 5 ${third(r)}` : `${third(r)}:2 7 12`,
      r + (s === 3 ? 12 : 0),
      0.69,
      0.72,
    );
    if (i % 4 === 3)
      for (const t of [2.25, 2.75, 3, 3.25, 3.5, 3.75])
        w.note('drum', b, t, 0.21, r - 12 + Math.floor((t - 2) * 6), 0.55 + 0.24 * (t - 2), 0.72);
    if (s === 3) w.line('viol', b, knives[i]!, 0, 0.81, 0.72);
  });
  return w.finish();
}
// The seal returns as a dotted French overture, then a triple-time interruption
// (six half-beats and a rest over a suspended pedal) before the final full organ.
export function boss() {
  const w = scribe(
    43,
    114,
    4,
    ['Procession of the vicar', 'Teeth in the crown', 'Kneel', 'Dies sanguinis'],
    8,
  );
  const g = roots('0 1 -5 0 -2 -4 1 -5 0 3 5 1 -4 -7 1 -5 0 0 1 1 -5 -5 1 -5 0 1 -5 -4 -7 1 -5 0');
  const rex = [
    SEAL,
    '13:.75 8:.25 5 8:2',
    '11:1.5 8:.5 7 2',
    '3:3 7',
    '10:.75 5:.25 2 5 10',
    '12 8:.5 7:.5 3:2',
    '13:2 17 13',
    '14 11 8 7',
  ];
  const crown = [
    '19 20:.5 19:.5 15 12',
    '22:.75 19:.25 15 10:2',
    '20 17:.5 15:.5 12 8',
    '17:1.5 13:.5 8 5',
    '15 12 8:.5 7:.5 3',
    '17 15 12 8',
    '13:.5 17:.5 20 17 13',
    '14:.75 11:.25 8 7:2',
  ];
  g.forEach((r, b) => {
    const s = b >> 3,
      i = b % 8;
    w.note('sub', b, 0, s === 2 ? 3.8 : 2.75, r - 12, 0.96);
    w.line(
      s === 2 ? 'quill' : 'cello',
      b,
      s === 2
        ? `0:.5 7:.5 12:.5 ${third(r)}:.5 7:.5 12:.5 _:1`
        : i % 2
          ? `0:1.5 7:.5 ${third(r)} 7`
          : '0:.75 0:.25 7 12 7',
      r,
      0.82,
    );
    w.line(
      s === 2 ? 'choir' : 'organ',
      b,
      s === 2
        ? ['12:4', '7:2 3:2', '13:4', '8:2 5:2', '7:3 8', '11:2 14:2', '13:2 17:2', '14:3 11'][i]!
        : (s === 1 ? crown : rex)[i]!,
      0,
      1.06,
      0.3,
    );
    for (const t of s === 2 ? [0] : i % 2 ? [0, 0.75, 2, 3.5] : [0, 1.5, 2, 3])
      w.note('drum', b, t, 0.57, r - 12 + (t % 1 ? 12 : 0), t === 0 ? 1.12 : 0.8, 0.3);
    if (s !== 2) w.chord('choir', b, 0.18, 3.55, [r + third(r), r + 7, r + 12], 0.79, 0.7);
    w.line('organ', b, s === 2 ? '0:3 7' : '7 12:2 7', r + 12, 0.83, 0.7);
    if (i % 4 === 0) w.note('bell', b, 0, 3, r, 0.85, 0.7);
    if (s === 3 || i === 7) {
      for (const t of [2.5, 3, 3.33, 3.66]) w.note('drum', b, t, 0.27, r - 5, 0.82, 0.7);
      w.line('viol', b, crown[i]!, 0, 0.9, 0.7);
    }
  });
  return w.finish();
}
