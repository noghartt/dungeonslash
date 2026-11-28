import { describe, expect, it } from 'vitest';
import { PixelBuffer } from '../../pixel/buffer';
import { AMBIENT } from '../../pixel/light';
import { PAL, rgba } from '../../pixel/palette';
import { EYE_HEIGHT, FP_FOCAL, FP_H, FP_W, HORIZON_Y, TEX, wallKey, type FpDecals, type FpTexture } from '../types';
import { FACING, unproject, type FpCamera } from './camera';
import { FOG } from './fog';
import { FAR_DEPTH, NC_CEILING, NC_FLOOR, NC_VOID, NC_WALL_W } from './gbuffer';
import { FpRenderer, type FpScene } from './index';
import { buildFpMap, thinWallAt, type FpMap } from './map';

/** A texture whose texels encode their own coordinates: r = x, g = y (0..255), b = tag. Off-palette on purpose (G-buffer tests). */
const coded = (id: string, tag: number, h = TEX): FpTexture => {
  const buf = new PixelBuffer(TEX, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < TEX; x++) buf.data[y * TEX + x] = rgba(x, y, tag);
  return { id, buf };
};
const R = new FpRenderer();
const draw = (map: FpMap, camera: FpCamera, decals?: FpDecals) => {
  const scene: FpScene = { map, camera, sprites: [], lights: [], ambient: AMBIENT.lit, fog: FOG.none, tMs: 0, unlit: true, ...(decals ? { decals } : {}) };
  R.render(scene);
  return R.g;
};
const px = (c: number) => ({ x: c & 255, y: (c >>> 8) & 255, tag: (c >>> 16) & 255 });

describe('walls: vertical texture mapping', () => {
  const lower = coded('lower', 1);
  const upper = coded('upper', 2);
  for (const [wallHeight, horizon, eye] of [
    [1, HORIZON_Y, EYE_HEIGHT],
    [1.25, HORIZON_Y, EYE_HEIGHT],
    [2.5, 150, EYE_HEIGHT],
    [2.5, 100, 0.7],
  ] as const) {
    it(`maps every wall pixel to its texel (height ${wallHeight}, horizon ${horizon}, eye ${eye})`, () => {
      const map = buildFpMap({ rows: ['######', '#....#', '#....#', '#....#', '######'], legend: { '#': { wall: [lower, upper] } }, floor: coded('f', 9), ceiling: coded('c', 8), wallHeight });
      const camera = { x: 1.6, y: 2.5, angle: FACING.e, horizon, eye };
      const g = draw(map, camera);
      const d = 5 - 1.6;
      const x = 250;
      let wallRows = 0;
      for (let y = 0; y < FP_H; y++) {
        const i = y * FP_W + x;
        const z = eye + ((horizon - (y + 0.5)) * d) / FP_FOCAL;
        if (z <= 0.002 || z >= wallHeight - 0.002) {
          if (z < -0.002) expect(g.normal[i]).toBe(NC_FLOOR);
          if (z > wallHeight + 0.002) expect(g.normal[i]).toBe(NC_CEILING);
          continue;
        }
        wallRows++;
        expect(g.normal[i]).toBe(NC_WALL_W);
        expect(g.depth[i]).toBeCloseTo(d, 5);
        const t = px(g.albedo.data[i]!);
        // tile and row inside the tile, counted from the floor
        const rowUp = Math.floor(z * TEX);
        expect(t.tag).toBe(rowUp < TEX ? 1 : 2);
        expect(t.y).toBe(TEX - 1 - (rowUp % TEX));
        // u: the 'w' face runs north -> south, the ray through column x hits y = 2.5 + d * lateral
        const hitY = 2.5 + (d * (x + 0.5 - FP_W / 2)) / FP_FOCAL;
        expect(t.x).toBe(Math.floor((hitY - Math.floor(hitY)) * TEX));
      }
      // the whole on-screen part of the wall was checked
      const topRow = Math.max(0, horizon - ((wallHeight - eye) * FP_FOCAL) / d);
      const botRow = Math.min(FP_H, horizon + (eye * FP_FOCAL) / d);
      expect(wallRows).toBeGreaterThan(botRow - topRow - 4);
    });
  }
});

describe('floor and ceiling casting', () => {
  const floorA = coded('fa', 10);
  const floorB = coded('fb', 11);
  const ceil = coded('c', 12);
  const map = buildFpMap({
    rows: ['#######', '#.b.b.#', '#b.b.b#', '#.b.b.#', '#######'],
    legend: { '#': { wall: coded('w', 1) }, b: { floor: floorB } },
    floor: floorA,
    ceiling: ceil,
    wallHeight: 1.25,
  });

  for (const camera of [
    { x: 1.5, y: 2.5, angle: FACING.e },
    { x: 3.3, y: 1.4, angle: 1.1, horizon: 120 },
  ] as FpCamera[]) {
    it(`samples the texel under every floor / ceiling pixel (angle ${camera.angle})`, () => {
      const g = draw(map, camera);
      let floors = 0;
      let ceilings = 0;
      for (let y = 0; y < FP_H; y += 3) {
        for (let x = 0; x < FP_W; x += 7) {
          const i = y * FP_W + x;
          const nc = g.normal[i]!;
          if (nc !== NC_FLOOR && nc !== NC_CEILING) continue;
          const w = unproject(x + 0.5, y + 0.5, g.depth[i]!, camera);
          expect(w.z).toBeCloseTo(nc === NC_FLOOR ? 0 : 1.25, 4);
          const fx = w.x - Math.floor(w.x);
          const fy = w.y - Math.floor(w.y);
          // skip samples within a hair of a texel edge (float rounding may pick the neighbour)
          if (Math.abs(fx * TEX - Math.round(fx * TEX)) < 1e-3 || Math.abs(fy * TEX - Math.round(fy * TEX)) < 1e-3) continue;
          const t = px(g.albedo.data[i]!);
          expect(t.x).toBe(Math.floor(fx * TEX));
          expect(t.y).toBe(Math.floor(fy * TEX));
          if (nc === NC_FLOOR) {
            floors++;
            expect(t.tag).toBe(map.rows![Math.floor(w.y)]![Math.floor(w.x)] === 'b' ? 11 : 10);
          } else {
            ceilings++;
            expect(t.tag).toBe(12);
          }
        }
      }
      expect(floors).toBeGreaterThan(300);
      expect(ceilings).toBeGreaterThan(300);
    });
  }

  it('leaves the void where there is no ceiling / floor or the view leaves the map', () => {
    const open = buildFpMap({ rows: ['....', '....'], legend: {}, floor: floorA });
    const g = draw(open, { x: 0.5, y: 1, angle: FACING.e });
    expect(g.normal[10 * FP_W + 240]).toBe(NC_VOID); // sky
    expect(g.depth[10 * FP_W + 240]).toBe(FAR_DEPTH);
    expect(g.normal[250 * FP_W + 240]).toBe(NC_FLOOR);
    expect(g.normal[(HORIZON_Y + 3) * FP_W + 240]).toBe(NC_VOID); // far beyond the map edge
    const { frame } = R.render({ map: open, camera: { x: 0.5, y: 1, angle: FACING.e }, sprites: [], lights: [], ambient: AMBIENT.crypt, fog: FOG.ossuary, tMs: 0 });
    expect(frame.data[10 * FP_W + 240]).toBe(PAL.stone[1]!);
  });
});

describe('decals', () => {
  const map = buildFpMap({ rows: ['######', '#....#', '#....#', '#....#', '######'], legend: { '#': { wall: coded('w', 1) } }, floor: coded('f', 9), ceiling: coded('c', 8), wallHeight: 1.25 });
  const camera = { x: 1.6, y: 2.5, angle: FACING.e };
  const BLOOD = PAL.blood[5]!;

  it('floor decal: world texel (x·TEX, y·TEX) of the map-sized buffer covers the floor there', () => {
    const floor = new PixelBuffer(map.w * TEX, map.h * TEX);
    floor.fillRect(3 * TEX, 2 * TEX + 16, TEX, 32, BLOOD); // cell (3, 2), y 2.25 .. 2.75
    const g = draw(map, camera, { floor });
    let hit = 0;
    for (let y = HORIZON_Y; y < FP_H; y++) {
      for (let x = 0; x < FP_W; x++) {
        const i = y * FP_W + x;
        if (g.normal[i] !== NC_FLOOR) continue;
        const w = unproject(x + 0.5, y + 0.5, g.depth[i]!, camera);
        const inside = w.x > 3.01 && w.x < 3.99 && w.y > 2.26 && w.y < 2.74;
        const outside = w.x < 2.99 || w.x > 4.01 || w.y < 2.24 || w.y > 2.76;
        if (inside) {
          expect(g.albedo.data[i]).toBe(BLOOD);
          hit++;
        } else if (outside) expect(g.albedo.data[i]).not.toBe(BLOOD);
      }
    }
    expect(hit).toBeGreaterThan(200);
  });

  it('wall decal: texel (0, 0) is the top-left of the face as seen from outside', () => {
    const face = new PixelBuffer(TEX, 80);
    face.fillRect(0, 0, 16, 20, BLOOD); // top-left block: u < 0.25, the top 20 texel rows
    const g = draw(map, camera, { wall: new Map([[wallKey(5, 2, 'w'), face]]) });
    const d = 5 - 1.6;
    let hit = 0;
    for (let y = 0; y < FP_H; y++) {
      for (let x = 0; x < FP_W; x++) {
        const i = y * FP_W + x;
        if (g.normal[i] !== NC_WALL_W) continue;
        const w = unproject(x + 0.5, y + 0.5, d, camera);
        if (Math.floor(w.y) !== 2) {
          expect(g.albedo.data[i]).not.toBe(BLOOD); // other cells' faces have no decal
          continue;
        }
        const u = (w.y - 2) * TEX; // 'w' face: left = north
        const v = (1.25 - w.z) * TEX;
        const inside = u < 15.9 && v < 19.9 && v > 0.1;
        const outside = u > 16.1 || v > 20.1;
        if (inside) {
          expect(g.albedo.data[i]).toBe(BLOOD);
          hit++;
        } else if (outside) expect(g.albedo.data[i]).not.toBe(BLOOD);
      }
    }
    expect(hit).toBeGreaterThan(300);
    // seen from the left of the face, the block is on the left side of the cell's span on screen
    const left = unproject(0, 0, d, camera);
    expect(left.y).toBeLessThan(2.5);
  });
});

describe('see-through walls and doors', () => {
  const bars: FpTexture = (() => {
    const buf = new PixelBuffer(TEX, TEX);
    for (let x = 0; x < TEX; x++) if (x % 16 < 4) buf.vline(x, 0, TEX - 1, PAL.steel[4]!);
    return { id: 'bars', buf };
  })();
  const door: FpTexture = { id: 'door', buf: new PixelBuffer(TEX, TEX).clear(PAL.rust[3]!) };
  const map = buildFpMap({
    rows: ['#######', '#..G..#', '#..D..#', '#######'],
    legend: { '#': { wall: coded('w', 1) }, G: { thin: { axis: 'y', wall: bars } }, D: { thin: { axis: 'y', wall: door, open: 0.5 } } },
    floor: coded('f', 9),
    ceiling: coded('c', 8),
  });

  it('shows the far wall, floor and ceiling through the gaps of a gate', () => {
    const camera = { x: 1.5, y: 1.5, angle: FACING.e };
    const g = draw(map, camera);
    const y = HORIZON_Y - 10;
    let near = 0;
    let far = 0;
    for (let x = 206; x < 274; x++) {
      const dpt = g.depth[y * FP_W + x]!;
      if (Math.abs(dpt - 2.0) < 1e-4) {
        near++;
        expect(g.albedo.data[y * FP_W + x]).toBe(PAL.steel[4]!);
      } else {
        far++;
        expect(dpt).toBeCloseTo(4.5, 4);
      }
    }
    expect(near).toBeGreaterThan(10);
    expect(far).toBeGreaterThan(35);
    // through a gap, below the far wall's foot: floor BEHIND the gate
    let gapX = 240;
    while (Math.abs(g.depth[y * FP_W + gapX]! - 4.5) > 1e-3) gapX++;
    const fy = Math.round(HORIZON_Y + (EYE_HEIGHT * FP_FOCAL) / 3.2);
    expect(g.normal[fy * FP_W + gapX]).toBe(NC_FLOOR);
    expect(g.depth[fy * FP_W + gapX]).toBeGreaterThan(2.0);
    // per-column depth of the wall that closes the ray: the gate on a bar, the far wall in a gap
    expect(g.columnDepth[gapX]).toBeCloseTo(4.5, 4);
  });

  it('slides a door up by its open fraction', () => {
    const camera = { x: 1.5, y: 2.5, angle: FACING.e };
    const tw = thinWallAt(map, 3, 2)!;
    const x = 240;
    const rowOf = (z: number, d: number) => Math.round(HORIZON_Y + ((EYE_HEIGHT - z) * FP_FOCAL) / d - 0.5);
    for (const open of [0, 0.5, 0.8]) {
      tw.open = open;
      const g = draw(map, camera);
      const above = rowOf(open + (1 - open) / 2, 2.0); // middle of what is left of the door
      expect(g.depth[above * FP_W + x]).toBeCloseTo(2.0, 4);
      expect(g.albedo.data[above * FP_W + x]).toBe(PAL.rust[3]!);
      if (open > 0) {
        const below = rowOf(open / 2, 2.0); // middle of the opening: the far wall or the floor behind
        expect(g.depth[below * FP_W + x]).toBeGreaterThan(2.05);
      }
    }
    tw.open = 0.5;
  });
});
