import { scribe, die, roots, third } from './notation';
// Ossuary: 5/4, with calls passing across the chamber. A deliberately empty
// fourth beat lets individual droplets read as a counter-rhythm rather than a hi-hat.
export function ossuary() {
  const w = scribe(43, 72, 5, ['Bone stair', 'The marrow clock', 'Blind corridor', 'A borrowed voice'], 8),
    rng = die(993);
  const g = roots('0 0 1 0 -5 -4 1 -5 0 1 3 1 0 -5 -4 -5 1 1 0 -2 -5 -5 1 -5 0 -4 1 0 -5 -4 -5 0');
  const call = [
    '_:1 7:2 8:.5 7:1.5',
    '3:3 _:2',
    '1:2 5:1 8:2',
    '7:4 _',
    '_:2 2:2 1',
    '3:2 0:3',
    '5 1:2 _:2',
    '2:4 -1',
  ];
  g.forEach((r, b) => {
    const s = b >> 3,
      i = b % 8;
    if (s !== 2 || i % 2 === 0) w.note('sub', b, 0, s === 0 ? 2.2 : 4.5, r - 12, s === 1 ? 0.96 : 0.73);
    if (s === 0 || s === 3)
      w.line(s === 3 ? 'viol' : 'cello', b, call[i]!, s === 3 ? 12 : 0, s === 3 ? 0.7 : 0.78);
    if (s === 1) {
      w.line('cello', b, i % 2 ? '0:.5 1:.5 3:1 1:.5 0:.5 -5:2' : '0:1.5 7:.5 8 7 3', r, 0.9);
      w.note('chain', b, 2, 0.5, r + 19, 0.75);
      if (i % 2 === 0) w.note('bell', b, 4, 0.95, r + 12, 0.68);
    }
    if (s === 2) {
      w.note('choir', b, rng() * 0.45, 3 + rng(), r + 7, 0.53);
      if (i % 3 === 0) w.note('bell', b, 3.3, 0.9, r + 19, 0.49);
    }
    if (s === 3) w.line('cello', b, i % 2 ? `_:2 ${third(r)}:2 1` : '0:3 -2:2', r, 0.67);
    if (b % 2 === 0) w.note('wind', b, rng() * 0.9, 6 + rng(), r, s === 2 ? 1 : 0.58);
    if (rng() < 0.59) w.note('whisper', b, 1 + rng() * 2, 1.4 + rng(), r, 0.59);
    for (let j = 0; j < 1 + Number(s === 2); j++)
      w.note('drip', b, rng() * 4.7, 0.11 + rng() * 0.16, 17 + Math.floor(rng() * 13), 0.52 + rng() * 0.32);
  });
  return w.finish();
}
// Responsorial liturgy: alternating cantor, lower choir and a later four-part congregation.
export function cathedral() {
  const w = scribe(
      48,
      78,
      4,
      ['Cantor at the grille', 'Response from below', 'The red procession', 'Dismissal'],
      8,
    ),
    rng = die(548);
  const g = roots('0 1 0 -5 -4 1 -5 0 -5 -4 -2 0 1 -7 -5 -5 0 1 0 -5 -4 1 -5 0 0 1 0 -5 -4 1 -5 0');
  const chant = [
    '7:2 8 7',
    '5:1.5 8:.5 13:2',
    '12:3 7',
    '8 7 2:2',
    '3:2 7 8',
    '13:1.5 12:.5 8:2',
    '7 8 11:2',
    '12:3.5 _:.5',
  ];
  const answer = ['2:2 5 7', '8:2 3:2', '5:3 2', '3:2 0:2', '1 5 8:2', '5:2 3:2', '2 7 8:2', '7:4'];
  g.forEach((r, b) => {
    const s = b >> 3,
      i = b % 8;
    w.line('choir', b, (s === 1 ? answer : chant)[i]!, s === 1 ? -12 : 0, s === 3 ? 0.68 : 1.05);
    if (s !== 0 || i % 2 === 1) w.note('organ', b, 0.12, 3.68, r - 12, 0.78);
    if (s === 1 || s === 2) {
      w.note('cello', b, 0, 2.75, r - 12, 0.89);
      w.note('cello', b, 3, 0.8, g[(b + 1) % 32]! - 13, 0.72);
      // Alto response moves in contrary motion to the chant, landing on the local third or fifth.
      w.line(
        'choir',
        b,
        (s === 1
          ? ['7:3 11', '12:2 8:2', '10:2 5:2', '7:2 3:2', '8:2 5:2', '8:3 12', '11:2 2:2', '11:2 7:2']
          : ['3:3 0', '8:2 5:2', '7 10 7:2', '2:2 -1:2', '3:2 0:2', '5:3 1', '2:2 -1:2', '3:2 0:2'])[i]!,
        0,
        0.68,
      );
    }
    if (s === 2) {
      w.chord('organ', b, 0.2, 1.7, [r + third(r), r + 7], 0.8);
      w.line('viol', b, '_:2 12 14:.5 15:.5', r, 0.78);
      w.note('drum', b, 0, 0.7, r - 12, 0.64);
      w.note('drum', b, 2.5, 0.45, r - 5, 0.55);
    }
    if (i === 0 || i === 4 || (s === 2 && i % 2 === 0)) w.note('bell', b, 0, 2.9, r + (i === 4 ? 7 : 0), 1);
    if (b === 31) w.note('choir', b, 2.75, 1.55, 7, 0.8); // cantor's inhalation under the returning toll
    if (s === 3 && i % 2 === 1) w.note('bell', b, 3, 0.9, r + 19, 0.48);
    if (b % 4 === 1) w.note('wind', b, rng(), 6 + rng(), r, 0.39);
    if (b % 3 === 2) w.note('whisper', b, rng() * 2, 1 + rng(), r, 0.42);
    if (s !== 2 && rng() < 0.4) w.note('chain', b, 1 + rng() * 2, 0.24, r + 17, 0.26);
  });
  return w.finish();
}
