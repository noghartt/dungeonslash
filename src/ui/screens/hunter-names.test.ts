import { describe, expect, it } from 'vitest';
import { HUNTER_NAMES, randomName } from './hunter-names';

describe('random hunter names', () => {
  it('picks from the list, never the name already there, and fits the name field', () => {
    expect(randomName('', () => 0)).toBe(HUNTER_NAMES[0]);
    expect(randomName('Aldric', () => 0)).toBe(HUNTER_NAMES[1]);
    expect(randomName('', () => 0.9999)).toBe(HUNTER_NAMES[HUNTER_NAMES.length - 1]);
    for (const n of HUNTER_NAMES) expect(n.length).toBeLessThanOrEqual(16);
  });
});
