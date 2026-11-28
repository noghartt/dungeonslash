import { describe, expect, it } from 'vitest';
import { PixelBuffer } from '../../pixel/buffer';
import { PAL } from '../../pixel/palette';
import { FP_FOCAL, FP_W, TEX, type FpTexture } from '../types';
import { FACING, viewOf } from './camera';
import { buildFpMap, thinWallAt } from './map';
import { MAX_HITS, castColumn, castRayHits, columnDir } from './raycast';

const solid = (id: string, c = PAL.stone[6]!): FpTexture => ({ id, buf: new PixelBuffer(TEX, TEX).clear(c) });
/** Bars: opaque texel columns 0–7 of every 16, the rest see-through. */
const bars = (): FpTexture => {
  const buf = new PixelBuffer(TEX, TEX);
  for (let x = 0; x < TEX; x++) if (x % 16 < 8) buf.vline(x, 0, TEX - 1, PAL.steel[4]!);
  return { id: 'bars', buf };
};
const WALL = solid('wall');
const FLOOR = solid('floor', PAL.stone[4]!);

const room = (rows: string[], extra: Parameters<typeof buildFpMap>[0]['legend'] = {}) =>
  buildFpMap({ rows, legend: { '#': { wall: WALL }, ...extra }, floor: FLOOR, ceiling: FLOOR });

describe('castRay: distances, sides and u on a known map', () => {
  const map = room(['#######', '#.....#', '#.....#', '#.....#', '#######']);

  it('measures the distance to the wall along each axis', () => {
    const east = castRayHits(map, 2.5, 2.25, 1, 0);
    expect(east).toHaveLength(1);
    expect(east[0]!.dist).toBeCloseTo(3.5, 10);
    expect(east[0]).toMatchObject({ side: 'w', cx: 6, cy: 2, seeThrough: false });
    expect(castRayHits(map, 2.5, 2.25, -1, 0)[0]!.dist).toBeCloseTo(1.5, 10);
    expect(castRayHits(map, 2.5, 2.25, 0, 1)[0]!.dist).toBeCloseTo(1.75, 10);
    expect(castRayHits(map, 2.5, 2.25, 0, -1)[0]!.dist).toBeCloseTo(1.25, 10);
  });

  it('scales the distance by the direction length (unit forward component = perpendicular depth)', () => {
    // direction (1, 0.5): the x = 6 wall is 3.5 "forward units" away whatever the lateral slope
    const h = castRayHits(map, 2.5, 2.0, 1, 0.25)[0]!;
    expect(h.dist).toBeCloseTo(3.5, 10);
    expect(castRayHits(map, 2.5, 2.25, 2, 0)[0]!.dist).toBeCloseTo(1.75, 10);
  });

  it('names the face by its normal and runs u left to right as seen from outside', () => {
    // looking east at a 'w' face: left is north, so u = frac(y)
    expect(castRayHits(map, 2.5, 2.25, 1, 0)[0]).toMatchObject({ side: 'w' });
    expect(castRayHits(map, 2.5, 2.25, 1, 0)[0]!.u).toBeCloseTo(0.25, 10);
    // looking west at an 'e' face: left is south, u = 1 - frac(y)
    expect(castRayHits(map, 2.5, 2.25, -1, 0)[0]).toMatchObject({ side: 'e', cx: 0 });
    expect(castRayHits(map, 2.5, 2.25, -1, 0)[0]!.u).toBeCloseTo(0.75, 10);
    // looking south at an 'n' face: left is east, u = 1 - frac(x)
    expect(castRayHits(map, 2.3, 2.5, 0, 1)[0]).toMatchObject({ side: 'n', cy: 4 });
    expect(castRayHits(map, 2.3, 2.5, 0, 1)[0]!.u).toBeCloseTo(0.7, 10);
    // looking north at an 's' face: left is west, u = frac(x)
    expect(castRayHits(map, 2.3, 2.5, 0, -1)[0]).toMatchObject({ side: 's', cy: 0 });
    expect(castRayHits(map, 2.3, 2.5, 0, -1)[0]!.u).toBeCloseTo(0.3, 10);
  });

  it('hits the nearer of the two walls on a diagonal', () => {
    const h = castRayHits(map, 1.5, 1.7, 1, 1)[0]!; // reaches y = 4 (2.3 away) before x = 6 (4.5 away)
    expect(h.side).toBe('n');
    expect(h.dist).toBeCloseTo(2.3, 10);
    expect(h.cx).toBe(3);
    expect(h.u).toBeCloseTo(1 - 0.8, 10);
  });
});

describe('camera columns: fisheye-free depth', () => {
  const map = room(['#########', '#.......#', '#.......#', '#.......#', '#.......#', '#.......#', '#########']);
  const camera = { x: 1.5, y: 3.5, angle: FACING.e };

  it('gives a flat wall ahead the same depth in every column that sees it', () => {
    for (const sx of [130, 200, 239, 240, 300, 350]) {
      const h = castColumn(map, camera, sx)[0]!;
      expect(h.side).toBe('w');
      expect(h.dist).toBeCloseTo(8 - 1.5, 9);
    }
  });

  it('spreads the columns over the 70 degree field of view, symmetric about the centre', () => {
    const view = viewOf(camera);
    const l = columnDir(view, 0);
    const r = columnDir(view, FP_W - 1);
    expect(l.dx).toBeCloseTo(1, 12);
    expect(r.dx).toBeCloseTo(1, 12);
    expect(l.dy).toBeCloseTo(-r.dy, 12);
    expect(r.dy).toBeCloseTo((FP_W / 2 - 0.5) / FP_FOCAL, 12);
    expect(Math.atan((FP_W / 2) / FP_FOCAL) * 2).toBeCloseTo((70 * Math.PI) / 180, 10);
    // the left and right edge columns hit the side walls at mirrored depths and mirrored u
    const a = castColumn(map, camera, 0)[0]!;
    const b = castColumn(map, camera, FP_W - 1)[0]!;
    expect(a.side).toBe('s');
    expect(b.side).toBe('n');
    expect(a.dist).toBeCloseTo(b.dist, 9);
    expect(a.u).toBeCloseTo(1 - b.u, 9);
  });

  it('turns with the camera angle', () => {
    const h = castColumn(map, { x: 4.5, y: 3.5, angle: FACING.s }, FP_W / 2)[0]!;
    expect(h.side).toBe('n');
    expect(h.dist).toBeCloseTo(2.5, 2);
  });
});

describe('thin walls', () => {
  const DOOR = solid('door', PAL.rust[3]!);
  const mk = (open = 0) => room(['#######', '#..D..#', '#..d..#', '#######'], { D: { thin: { axis: 'y', wall: DOOR, open } }, d: { thin: { axis: 'x', wall: DOOR, open } } });

  it('hits a closed door on the middle line of its cell and stops', () => {
    const map = mk();
    const hits = castRayHits(map, 1.5, 1.25, 1, 0);
    expect(hits).toHaveLength(1);
    expect(hits[0]!.dist).toBeCloseTo(2.0, 10); // x = 3.5
    expect(hits[0]).toMatchObject({ side: 'w', cx: 3, cy: 1, seeThrough: false });
    expect(hits[0]!.thin).toBe(thinWallAt(map, 3, 1));
    expect(hits[0]!.u).toBeCloseTo(0.25, 10);
    // from the other side: the 'e' face, u mirrored
    const back = castRayHits(map, 5.5, 1.25, -1, 0)[0]!;
    expect(back).toMatchObject({ side: 'e', cx: 3 });
    expect(back.dist).toBeCloseTo(2.0, 10);
    expect(back.u).toBeCloseTo(0.75, 10);
  });

  it('an axis-x thin wall faces north / south and is missed by rays running along it', () => {
    const map = mk();
    const down = castRayHits(map, 3.25, 1.2, 0, 1); // crosses the 'D' cell sideways (parallel to that door: no hit there)
    expect(down[0]).toMatchObject({ side: 'n', cx: 3, cy: 2 });
    expect(down[0]!.dist).toBeCloseTo(1.3, 10); // y = 2.5
    expect(down[0]!.u).toBeCloseTo(0.75, 10);
    const along = castRayHits(map, 1.5, 2.2, 1, 0); // runs along the axis-x wall without touching its plane
    expect(along).toHaveLength(1);
    expect(along[0]!.thin).toBeUndefined();
    expect(along[0]!.cx).toBe(6);
  });

  it('a partly open door is see-through: the ray continues to the wall behind', () => {
    const map = mk(0.5);
    const hits = castRayHits(map, 1.5, 1.25, 1, 0);
    expect(hits.map((h) => h.cx)).toEqual([3, 6]);
    expect(hits[0]!.seeThrough).toBe(true);
    expect(hits[1]!.dist).toBeCloseTo(4.5, 10);
    // a fully open door is not a hit at all
    thinWallAt(map, 3, 1)!.open = 1;
    expect(castRayHits(map, 1.5, 1.25, 1, 0).map((h) => h.cx)).toEqual([6]);
  });

  it('is hit from inside its own cell only when ahead of the origin', () => {
    const map = mk();
    expect(castRayHits(map, 3.2, 1.5, 1, 0)[0]!.dist).toBeCloseTo(0.3, 10);
    const away = castRayHits(map, 3.2, 1.5, -1, 0)[0]!;
    expect(away.thin).toBeUndefined();
    expect(away.cx).toBe(0);
  });
});

describe('see-through continuation', () => {
  const GATE = bars();
  const map = room(['########', '#..G...#', '#..g...#', '########'], { G: { wall: GATE }, g: { thin: { axis: 'y', wall: GATE } } });

  it('continues past a texel column with alpha 0 and stops on an opaque one', () => {
    // 'w' face of the gate cell: u = frac(y). y = 1.6 -> texel column 38 (38 % 16 = 6 < 8: opaque bar)
    const bar = castRayHits(map, 1.5, 1.6, 1, 0);
    expect(bar).toHaveLength(1);
    expect(bar[0]).toMatchObject({ cx: 3, seeThrough: false });
    // y = 1.7 -> texel column 44 (44 % 16 = 12: gap) -> gate, then the far wall
    const gap = castRayHits(map, 1.5, 1.7, 1, 0);
    expect(gap.map((h) => [h.cx, h.seeThrough])).toEqual([
      [3, true],
      [7, false],
    ]);
    expect(gap[0]!.dist).toBeCloseTo(1.5, 10);
    expect(gap[1]!.dist).toBeCloseTo(5.5, 10);
  });

  it('works the same for a thin gate', () => {
    expect(castRayHits(map, 1.5, 2.6, 1, 0)).toHaveLength(1);
    const gap = castRayHits(map, 1.5, 2.7, 1, 0);
    expect(gap.map((h) => h.cx)).toEqual([3, 7]);
    expect(gap[0]!.thin).toBeDefined();
    expect(gap[0]!.dist).toBeCloseTo(2.0, 10);
  });

  it('keeps at most MAX_HITS layers', () => {
    const many = room(['#' + 'G'.repeat(12) + '#'], { G: { wall: GATE } });
    const hits = castRayHits(many, 0.5, 0.7, 1, 0); // from inside the west wall cell, through 12 gates
    expect(hits).toHaveLength(MAX_HITS);
    expect(hits.map((h) => h.cx)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
});

describe('out-of-bounds safety', () => {
  const open = buildFpMap({ rows: ['....', '.#..', '....'], legend: { '#': { wall: WALL } }, floor: FLOOR });

  it('returns no hit when the ray leaves an unwalled map', () => {
    expect(castRayHits(open, 0.5, 0.5, 1, 0)).toEqual([]);
    expect(castRayHits(open, 0.5, 0.5, -1, -1)).toEqual([]);
    expect(castRayHits(open, 2.5, 2.5, 0.3, 1)).toEqual([]);
  });

  it('enters the map from outside and ignores rays pointing away', () => {
    const h = castRayHits(open, -3.5, 1.5, 1, 0);
    expect(h).toHaveLength(1);
    expect(h[0]!.dist).toBeCloseTo(4.5, 10);
    expect(castRayHits(open, -3.5, 1.5, -1, 0)).toEqual([]);
    expect(castRayHits(open, 1.5, -40, 0, 1)[0]!.dist).toBeCloseTo(41, 10);
    expect(castRayHits(open, 100, 100, 1, 1)).toEqual([]);
  });

  it('never counts the origin cell, even when it is solid', () => {
    expect(castRayHits(open, 1.5, 1.5, 1, 0)).toEqual([]);
    const boxed = room(['###', '###', '###']);
    expect(castRayHits(boxed, 1.5, 1.5, 1, 0)[0]).toMatchObject({ cx: 2, side: 'w' });
  });

  it('survives degenerate input', () => {
    expect(castRayHits(open, 0.5, 0.5, 0, 0)).toEqual([]);
    expect(castRayHits(open, NaN, 0.5, 1, 0)).toEqual([]);
    expect(castRayHits(open, 0.5, 0.5, Infinity, 0)).toEqual([]);
    expect(castRayHits(open, 0.5, 0.5, 1, 0, 0.2)).toEqual([]); // maxDist
    expect(castRayHits(open, 0, 1.5, 1, 0)[0]!.dist).toBeCloseTo(1, 10); // origin exactly on a grid line
    expect(castRayHits(open, 2, 1.5, -1, 0)[0]!.dist).toBeCloseTo(0, 10); // origin on the face itself
  });
});
