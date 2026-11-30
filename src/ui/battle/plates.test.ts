import { describe, expect, it } from 'vitest';
import { STAGE } from '../../render/scenes/battle';
import { bossPlateLow } from './plates';

describe('the boss plate', () => {
  it('stands on the deck under the v2 set when the boss\u2019s head reaches into its band; the legacy set keeps it on top', () => {
    const tall = STAGE.floorY - 18; // a head at y 18 (the Tidebound Abbess)
    const short = STAGE.floorY - 120;
    expect(bossPlateLow('v2', tall)).toBe(true);
    expect(bossPlateLow('v2', short)).toBe(false);
    expect(bossPlateLow('v2', undefined)).toBe(false);
    expect(bossPlateLow('legacy', tall)).toBe(false);
  });
});
