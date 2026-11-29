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
    expect(frame.data[10 * FP_W + 240]).toBe(PAL.night[1]!);
  });
});

describe('decals', () => {
  const map = buildFpMap({ rows: ['######', '#....#', '#....#', '#....#', '######'], legend: { '#': { wall: coded('w', 1) } }, floor: coded('f', 9), ceiling: coded('c', 8), wallHeight: 1.25 });
  const camera = { x: 1.6, y: 2.5, angle: FACING.e };
  const BLOOD = PAL.blood[5]!;

  it('soft decals (stains): seen close, exposed texel edges are worked — fewer pixels, never outside the texels, the inside whole', () => {
    // a ragged stain right in front of the camera: single texels, a diagonal stair, a solid block
    const floor = new PixelBuffer(map.w * TEX, map.h * TEX);
    const at = (tx: number, ty: number): void => void floor.set(3 * TEX + tx, 2 * TEX + ty, BLOOD);
    for (let k = 0; k < 10; k++) at(10 + k, 20 + k);
    for (const [tx, ty] of [[26, 14], [30, 40], [34, 22]] as const) at(tx, ty);
    floor.fillRect(3 * TEX + 14, 2 * TEX + 34, 8, 8, BLOOD);
    const count = (decals: FpDecals): { n: number; out: number; coreHoles: number } => {
      const g = draw(map, camera, decals);
      let n = 0;
      let out = 0;
      let coreHoles = 0;
      for (let y = HORIZON_Y; y < FP_H; y++) {
        for (let x = 0; x < FP_W; x++) {
          const i = y * FP_W + x;
          if (g.normal[i] !== NC_FLOOR) continue;
          const w = unproject(x + 0.5, y + 0.5, g.depth[i]!, camera);
          const tx = Math.floor(w.x * TEX);
          const ty = Math.floor(w.y * TEX);
          const set = floor.get(tx, ty) === BLOOD;
          const isBlood = g.albedo.data[i] === BLOOD;
          if (isBlood) n++;
          if (isBlood && !set) out++;
          // well inside the solid block (2 texels from its rim): always stained
          const fx = w.x * TEX - 3 * TEX;
          const fy = w.y * TEX - 2 * TEX;
          if (fx > 16 && fx < 20 && fy > 36 && fy < 40 && !isBlood) coreHoles++;
        }
      }
      return { n, out, coreHoles };
    };
    const hard = count({ floor });
    const soft = count({ floor, soft: true });
    expect(hard.n).toBeGreaterThan(200);
    expect(soft.n).toBeLessThan(hard.n * 0.95);
    expect(soft.n).toBeGreaterThan(hard.n * 0.4);
    expect(soft.out).toBeLessThanOrEqual(hard.out);
    expect(soft.coreHoles).toBe(0);
    // the same pixels every time (the bite is a hash of the texel)
    expect(count({ floor, soft: true })).toEqual(soft);
  });

  it('a decal set lies over the one `under` it: the live stain wins, the painted floor shows where there is none', () => {
    const UNDER = PAL.stone[1]!;
    const base = new PixelBuffer(map.w * TEX, map.h * TEX);
    base.fillRect(3 * TEX, 2 * TEX, TEX, TEX, UNDER); // all of cell (3, 2)
    const over = new PixelBuffer(map.w * TEX, map.h * TEX);
    over.fillRect(3 * TEX, 2 * TEX + 16, TEX, 32, BLOOD); // a band across it
    const g = draw(map, camera, { floor: over, under: { floor: base } });
    let blood = 0;
    let shadow = 0;
    for (let y = HORIZON_Y; y < FP_H; y++) {
      for (let x = 0; x < FP_W; x++) {
        const i = y * FP_W + x;
        if (g.normal[i] !== NC_FLOOR) continue;
        const w = unproject(x + 0.5, y + 0.5, g.depth[i]!, camera);
        if (w.x < 3.02 || w.x > 3.98 || w.y < 2.02 || w.y > 2.98) continue;
        const band = w.y > 2.26 && w.y < 2.74;
        const edge = Math.abs(w.y - 2.25) < 0.02 || Math.abs(w.y - 2.75) < 0.02;
        if (edge) continue;
        expect(g.albedo.data[i]).toBe(band ? BLOOD : UNDER);
        if (band) blood++;
        else shadow++;
      }
    }
    expect(blood).toBeGreaterThan(50);
    expect(shadow).toBeGreaterThan(50);
    // walls the same
    const face = new PixelBuffer(TEX, Math.round(1.25 * TEX));
    face.fillRect(0, 0, TEX, 40, UNDER);
    const live = new PixelBuffer(TEX, Math.round(1.25 * TEX));
    live.fillRect(0, 10, TEX, 10, BLOOD);
    const key = wallKey(5, 2, 'w');
    const gw = draw(map, camera, { wall: new Map([[key, live]]), under: { wall: new Map([[key, face]]) } });
    let wb = 0;
    let wu = 0;
    for (let i = 0; i < gw.albedo.data.length; i++) {
      if (gw.normal[i] !== NC_WALL_W) continue;
      if (gw.albedo.data[i] === BLOOD) wb++;
      else if (gw.albedo.data[i] === UNDER) wu++;
    }
    expect(wb).toBeGreaterThan(50);
    expect(wu).toBeGreaterThan(wb);
  });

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

describe('wall face convention (shared with the fx layer)', () => {
  // north = -y. wallKey(cx, cy, side), side = direction of the face normal. Texel u (0 = left as seen from outside):
  //   'n' u = (cx + 1 - x) * TEX    's' u = (x - cx) * TEX    'e' u = (cy + 1 - y) * TEX    'w' u = (y - cy) * TEX
  // v = (wallHeight - z) * TEX (0 = top of the wall). The wall TEXTURE uses the same u, v.
  const wallHeight = 1.25;
  const map = buildFpMap({ rows: ['#####', '#...#', '#...#', '#...#', '#####'], legend: { '#': { wall: coded('w', 1, TEX * 2) } }, floor: coded('f', 9), ceiling: coded('c', 8), wallHeight });
  const MARK = PAL.blood[5]!;
  const cases = [
    { side: 'n', nc: 1, angle: FACING.s, cell: [2, 4], u: (x: number, _y: number) => 2 + 1 - x },
    { side: 's', nc: 2, angle: FACING.n, cell: [2, 0], u: (x: number, _y: number) => x - 2 },
    { side: 'e', nc: 3, angle: FACING.w, cell: [0, 2], u: (_x: number, y: number) => 2 + 1 - y },
    { side: 'w', nc: 4, angle: FACING.e, cell: [4, 2], u: (_x: number, y: number) => y - 2 },
  ] as const;
  for (const c of cases) {
    it(`'${c.side}' face: texture and decal share u (left to right from outside) and v (top down)`, () => {
      const camera = { x: 2.5, y: 2.5, angle: c.angle };
      const face = new PixelBuffer(TEX, wallHeight * TEX);
      face.fillRect(0, 0, 16, 20, MARK); // the top-left block of the face
      const g = draw(map, camera, { wall: new Map([[wallKey(c.cell[0], c.cell[1], c.side), face]]) });
      let marked = 0;
      let textured = 0;
      for (let y = 0; y < FP_H; y++) {
        for (let x = 0; x < FP_W; x++) {
          const i = y * FP_W + x;
          if (g.normal[i] !== c.nc) continue;
          const w = unproject(x + 0.5, y + 0.5, g.depth[i]!, camera);
          // only the face of the decal's own cell
          if (Math.floor(c.side === 'n' || c.side === 's' ? w.x : w.y) !== 2) continue;
          const u = c.u(w.x, w.y) * TEX;
          const v = (wallHeight - w.z) * TEX;
          if (Math.abs(u - Math.round(u)) < 0.02 || Math.abs(v - Math.round(v)) < 0.02) continue; // texel edges
          const col = g.albedo.data[i]!;
          if (u < 16 && v < 20) {
            expect(col).toBe(MARK);
            marked++;
          } else {
            expect(col).not.toBe(MARK);
            // the texture below: stack row v from the top of an 80-row stack cut from a 128-row tile
            const t = px(col);
            expect(t.x).toBe(Math.floor(u));
            expect(t.y).toBe(Math.floor(v) + (128 - 80));
            textured++;
          }
        }
      }
      expect(marked).toBeGreaterThan(400);
      expect(textured).toBeGreaterThan(4000);
      // the marked block is on the LEFT of the face on screen (u = 0 at the left edge as seen from outside)
      const row = Math.round(HORIZON_Y - ((1.0 - EYE_HEIGHT) * FP_FOCAL) / 1.5); // z = 1.0: inside the block's rows
      let first = -1;
      let last = -1;
      let faceL = FP_W;
      let faceR = -1;
      for (let x = 0; x < FP_W; x++) {
        const i = row * FP_W + x;
        if (g.normal[i] !== c.nc) continue;
        const w = unproject(x + 0.5, row + 0.5, g.depth[i]!, camera);
        if (Math.floor(c.side === 'n' || c.side === 's' ? w.x : w.y) !== 2) continue;
        faceL = Math.min(faceL, x);
        faceR = Math.max(faceR, x);
        if (g.albedo.data[i] === MARK) {
          if (first < 0) first = x;
          last = x;
        }
      }
      expect(first).toBe(faceL);
      expect(last).toBeLessThan((faceL + faceR) / 2);
    });
  }

  it('thin walls use their own cell, the side they are seen from, and the same u; decals ride up with a raised door', () => {
    const door: FpTexture = { id: 'door', buf: new PixelBuffer(TEX, TEX).clear(PAL.rust[3]!) };
    const m = buildFpMap({ rows: ['#####', '#.D.#', '#####'], legend: { '#': { wall: coded('w', 1) }, D: { thin: { axis: 'y', wall: door } } }, floor: coded('f', 9), ceiling: coded('c', 8) });
    const face = new PixelBuffer(TEX, TEX);
    face.fillRect(0, 40, 16, 24, MARK); // bottom-left block: u < 0.25, z < 0.375
    for (const [side, camera] of [
      ['w', { x: 1.2, y: 1.5, angle: FACING.e }],
      ['e', { x: 3.8, y: 1.5, angle: FACING.w }],
    ] as const) {
      const g = draw(m, camera, { wall: new Map([[wallKey(2, 1, side), face]]) });
      let marked = 0;
      for (let y = 0; y < FP_H; y++) {
        for (let x = 0; x < FP_W; x++) {
          const i = y * FP_W + x;
          if (Math.abs(g.depth[i]! - 1.3) > 1e-4 || g.normal[i] !== (side === 'w' ? 4 : 3)) continue;
          const w = unproject(x + 0.5, y + 0.5, g.depth[i]!, camera);
          const u = (side === 'w' ? w.y - 1 : 2 - w.y) * TEX;
          const v = (1 - w.z) * TEX;
          if (Math.abs(u - 16) < 0.05 || Math.abs(v - 40) < 0.05) continue;
          expect(g.albedo.data[i] === MARK).toBe(u < 16 && v > 40);
          if (g.albedo.data[i] === MARK) marked++;
        }
      }
      expect(marked).toBeGreaterThan(300);
    }
    // raised by half: the decal's bottom block now starts at z = 0.5
    thinWallAt(m, 2, 1)!.open = 0.5;
    const camera = { x: 1.2, y: 1.5, angle: FACING.e };
    const g = draw(m, camera, { wall: new Map([[wallKey(2, 1, 'w'), face]]) });
    let lowest = Infinity;
    let highest = -Infinity;
    for (let i = 0; i < FP_W * FP_H; i++) {
      if (g.albedo.data[i] !== MARK) continue;
      const z = unproject((i % FP_W) + 0.5, Math.floor(i / FP_W) + 0.5, g.depth[i]!, camera).z;
      lowest = Math.min(lowest, z);
      highest = Math.max(highest, z);
    }
    expect(lowest).toBeGreaterThan(0.49);
    expect(highest).toBeLessThan(0.5 + 0.375 + 0.01);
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
