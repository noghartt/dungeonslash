import { describe, expect, it } from 'vitest';
import { PAL } from '../../pixel/palette';
import { placeCamera, placeMap } from '../fp/place';
import { deathPool } from './death';

const place = { dungeon: 'ossuary', roomType: 'combat', depth: 1, variant: 0, seed: 3, lane: true } as const;

describe('death scene blood follows the gore setting', () => {
  const blood = (level: 'off' | 'reduced' | 'full'): number => {
    const gore = deathPool(placeMap(place), placeCamera(place), level);
    if (!gore) return 0;
    const floor = gore.at(7000).decals.floor;
    return floor ? floor.data.reduce((k, c) => k + (PAL.blood.includes(c) ? 1 : 0), 0) : 0;
  };

  it('off: no pool at all', () => {
    expect(deathPool(placeMap(place), placeCamera(place), 'off')).toBeNull();
    expect(blood('off')).toBe(0);
  });

  it('reduced: a smaller pool than full', () => {
    const full = blood('full');
    const reduced = blood('reduced');
    expect(full).toBeGreaterThan(200);
    expect(reduced).toBeGreaterThan(0);
    expect(reduced).toBeLessThan(full * 0.7);
  });
});
