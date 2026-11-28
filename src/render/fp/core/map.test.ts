import { describe, expect, it } from 'vitest';
import { PixelBuffer } from '../../pixel/buffer';
import { PAL } from '../../pixel/palette';
import { TEX, type FpTexture } from '../types';
import { buildFpMap, buildWallStack, compileFpMap, fpCells, invalidateFpMap, isSolid, thinWallAt } from './map';

const flat = (id: string, c: number, h = TEX): FpTexture => ({ id, buf: new PixelBuffer(TEX, h).clear(c) });
const A = PAL.stone[4]!;
const B = PAL.stone[6]!;
const C = PAL.bone[4]!;

describe('buildWallStack', () => {
  it('stacks tiles bottom to top and repeats the last one up to the wall height', () => {
    const s = buildWallStack({ tiles: [flat('a', A), flat('b', B)] }, 2.5);
    expect(s.h).toBe(160);
    const at = (rowFromBottom: number) => s.data[(s.h - 1 - rowFromBottom) * TEX + 5]!;
    expect(at(0)).toBe(A);
    expect(at(63)).toBe(A);
    expect(at(64)).toBe(B);
    expect(at(127)).toBe(B);
    expect(at(128)).toBe(B); // the last tile again
    expect(at(159)).toBe(B);
  });

  it('cuts the top tile for fractional heights and keeps each tile upright', () => {
    const b = flat('b', B);
    b.buf.hline(0, TEX - 1, TEX - 1, C); // the tile's bottom row
    const s = buildWallStack({ tiles: [flat('a', A), b] }, 1.25);
    expect(s.h).toBe(80);
    expect(s.data[(80 - 1 - 64) * TEX]).toBe(C); // b's bottom row sits right on top of a
    expect(s.data[0]).toBe(B); // row 0 = 16 rows up into b
  });

  it('takes tall tiles (TEX x n*TEX) whole', () => {
    const tall = flat('tall', A, TEX * 2);
    tall.buf.fillRect(0, 0, TEX, TEX, B); // upper half
    const s = buildWallStack({ tiles: [tall] }, 2);
    expect(s.data[0]).toBe(B);
    expect(s.data[(128 - 1) * TEX]).toBe(A);
  });

  it('flags texel columns with see-through texels and carries emissive masks', () => {
    const t = flat('t', A);
    t.buf.set(10, 20, 0);
    t.emissive = new Uint8Array(TEX * TEX);
    t.emissive[30 * TEX + 3] = 1;
    const s = buildWallStack({ tiles: [t] }, 1);
    expect(Array.from(s.see).map((v, i) => (v ? i : -1)).filter((i) => i >= 0)).toEqual([10]);
    expect(s.emissive![30 * TEX + 3]).toBe(1);
    expect(s.emissive!.reduce((n, v) => n + v, 0)).toBe(1);
  });
});

describe('buildFpMap', () => {
  const wall = flat('w', A);
  const floor = flat('f', B);
  const map = buildFpMap({
    rows: ['####', '#.D#', '#x.#', '####'],
    legend: { '#': { wall }, D: { thin: { axis: 'y', wall: [wall, wall], open: 0.25 } }, x: { floor: null, ceiling: null } },
    floor,
    ceiling: floor,
    wallHeight: 1.25,
  });

  it('fills the grids from the legend', () => {
    expect([map.w, map.h, map.wallHeight, map.ceilingHeight]).toEqual([4, 4, 1.25, 1.25]);
    expect(isSolid(map, 0, 0)).toBe(true);
    expect(isSolid(map, 1, 1)).toBe(false);
    expect(isSolid(map, -1, 2)).toBe(true);
    expect(map.floors[1 * 4 + 1]).toBeGreaterThan(0);
    expect(map.floors[2 * 4 + 1]).toBe(0); // 'x': no floor, no ceiling
    expect(map.ceilings[2 * 4 + 1]).toBe(0);
    expect(map.floors[0]).toBeGreaterThan(0); // solid cells get the default floor too (no holes at wall feet)
  });

  it('registers thin walls and shares materials by identity', () => {
    expect(thinWallAt(map, 2, 1)).toMatchObject({ cx: 2, cy: 1, axis: 'y', open: 0.25 });
    expect(thinWallAt(map, 1, 1)).toBeUndefined();
    expect(map.wallMaterials).toHaveLength(3); // [none, wall, door stack]
    expect(map.flatMaterials).toHaveLength(2);
    expect(fpCells(map, 'D')).toEqual([{ cx: 2, cy: 1, x: 2.5, y: 1.5 }]);
  });

  it('compiles once and recompiles after invalidation', () => {
    const a = compileFpMap(map);
    expect(compileFpMap(map)).toBe(a);
    expect(a.stacks[1]!.h).toBe(80);
    invalidateFpMap(map);
    expect(compileFpMap(map)).not.toBe(a);
  });

  it('rejects unknown characters and wrong texture sizes', () => {
    expect(() => buildFpMap({ rows: ['#?'], legend: { '#': { wall } } })).toThrow(/not in the legend/);
    expect(() => buildFpMap({ rows: ['#'], legend: { '#': { wall: { id: 'bad', buf: new PixelBuffer(32, 64) } } } })).toThrow(/expected/);
    expect(() => buildFpMap({ rows: ['.'], legend: {}, floor: flat('tall', A, 128) })).toThrow(/expected/);
  });
});
