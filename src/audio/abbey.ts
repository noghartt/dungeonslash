import { die, scribe } from './notation';

// E Dorian. The raised sixth surfaces in the choir against the minor third of the pipes.
// One tide every two bars: pipes fill from the bottom up, then empty back to a single pedal.
export function abbey() {
  const w = scribe(52, 56, 3, ['The flooded stair', 'Bells below the sill', 'The nave at high water', 'Ebb'], 8);
  const rng = die(0xabb3);
  const beds = [[0, 3, 7], [-5, 0, 5], [-2, 2, 7], [-5, 2, 9]] as const;
  const response = ['_:1 7:2', '9:1 7:2', '5:2 3', '2:3', '3:2 5', '9:2 10', '7:2 5', '2:2 0'];
  for (let b = 0; b < 32; b++) {
    const section = b >> 3, i = b % 8;
    const [root, third, fifth] = beds[(i >> 1) ^ (section === 2 ? 2 : 0)]!;
    if (i % 2 === 0) {
      w.note('organ', b, 0, 6.15, root - 12, 0.78);
      w.note('organ', b, 1.5, 3.8, third, 0.65);
      w.note('organ', b, 2.75, 1.9, fifth, 0.5);
      if (section !== 3) w.note('wind', b, 1, 4.1, 0, 0.36);
    }
    if (section === 2 || section === 1 || i % 2 === 1)
      w.line('choir', b, response[i]!, -12, section === 2 ? 1.03 : 0.8);
    if (i === 0 || (section !== 3 && i === 5)) {
      // Low bells lose their bright upper partials first; the echo is quieter and a fifth lower.
      w.note('bell', b, 0.4, 1.8, fifth - 12, 0.66);
      w.note('bell', b, 1.9, 1.1, fifth - 19, 0.25);
    }
    w.note('drip', b, 1.5 + rng() * 0.25, 0.16, 14 + (i % 3) * 5, 0.58);
    if (i % 2 || section === 2) w.note('drip', b, 2.6 + rng() * 0.22, 0.1, 19, 0.42);
    if (section === 2) w.note('sub', b, 0.25, 2.4, root - 12, 0.58);
  }
  return w.finish();
}
