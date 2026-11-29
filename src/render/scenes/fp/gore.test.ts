import { describe, expect, it } from 'vitest';
import { PAL } from '../../pixel/palette';
import { isSolid } from '../../fp/core';
import { GoreWorld } from '../../fp/fx';
import { REDUCED_POOL, poolDecal, poolPlan } from './gore';
import { placeMap } from './place';

const place = { dungeon: 'ossuary', roomType: 'combat', depth: 1, variant: 0, seed: 3, lane: true } as const;
const pool = { x: 3.5, y: 3.5, material: 'blood', amount: 600, durationMs: 1400 } as const;

function world(level: 'off' | 'reduced' | 'full'): GoreWorld {
  const map = placeMap(place);
  return new GoreWorld({ w: map.w, h: map.h }, (cx, cy) => isSolid(map, cx, cy), map.wallHeight, 5, { setting: level });
}

const blood = (g: GoreWorld, tMs: number): number => {
  const floor = g.at(tMs).decals.floor;
  return floor ? floor.data.reduce((k, c) => k + (PAL.blood.includes(c) ? 1 : 0), 0) : 0;
};

describe('the scenes\' one pool policy (gore setting)', () => {
  it('off: nothing is scheduled; reduced: a small stain at once; full: the pool poured over its time', () => {
    expect(poolPlan('off', pool)).toBeNull();
    expect(poolPlan('reduced', pool)).toEqual({ amount: Math.round(600 * REDUCED_POOL), durationMs: 0 });
    expect(poolPlan('full', pool)).toEqual({ amount: 600, durationMs: 1400 });
  });

  it('a `pool` event at off leaves the floor clean', () => {
    const g = world('off');
    expect(poolDecal(g, 'off', 0, pool)).toBe(false);
    expect(blood(g, 3000)).toBe(0);
  });

  it('reduced: the stain is there at once and does not grow; full: it grows, and ends larger', () => {
    const reduced = world('reduced');
    expect(poolDecal(reduced, 'reduced', 0, pool)).toBe(true);
    const full = world('full');
    expect(poolDecal(full, 'full', 0, pool)).toBe(true);
    const fullEarly = blood(full, 300);
    const fullLate = blood(full, 4000);
    expect(fullLate).toBeGreaterThan(fullEarly);
    // all of the reduced stain is down within the first steps; after that it only settles, it is not fed
    const reducedEarly = blood(reduced, 300);
    const reducedLate = blood(reduced, 4000);
    expect(reducedEarly).toBeGreaterThan(0);
    expect(reducedLate).toBeLessThan(fullLate * 0.7);
    expect(reducedLate).toBeLessThanOrEqual(reducedEarly * 1.6);
  });
});
