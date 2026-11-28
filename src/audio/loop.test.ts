import { it, expect } from 'vitest';
import { hz, cyclicHz, loopEnd, loopStart, loopPeriod, splice } from './loop';
it('prints every sustained rank and modulator on whole cycles and frame-aligned loop points', () => {
  expect(loopStart * 32000).toBe(Math.round(loopStart * 32000));
  expect(loopEnd * 32000).toBe(Math.round(loopEnd * 32000));
  for (let key = 24; key <= 84; key += 6)
    for (const f of [hz(key), 4.006 * cyclicHz(hz(key)), 4.2, 4.67, 5.13, 5.3, 4.6]) {
      const cycles = cyclicHz(f) * loopPeriod;
      expect(cycles).toBeCloseTo(Math.round(cycles), 10);
    }
});
it('does not introduce a level bump on a phase-coherent splice', () => {
  for (let i = 0; i < 100; i++) expect(splice(0.42, 0.42, i / 100)).toBeCloseTo(0.42, 12);
});
