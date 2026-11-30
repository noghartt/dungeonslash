import { describe, expect, it } from 'vitest';
import { titleCredit } from './title';

describe('the title footer', () => {
  it('says how the art on screen is made: code for the classic set, generated paintings for the painted one', () => {
    expect(titleCredit('legacy')).toBe(' · every pixel and every note is generated in code');
    expect(titleCredit('v2')).not.toMatch(/every pixel/);
    expect(titleCredit('v2')).toMatch(/every note is generated in code/);
  });
});
