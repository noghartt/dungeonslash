// The first-person map model: a grid of cells (1 × 1 world units, TEX texels per unit) with solid walls, thin walls
// (doors / gates in the middle of a cell), per-cell floor and ceiling materials, and a material table.
//
// World axes: +x = east (ASCII columns), +y = south (ASCII rows, row 0 at the top), +z = up (floor at z 0).
// Cell (cx, cy) covers [cx, cx+1) × [cy, cy+1). Wall sides are named by where their normal points (types.ts
// `WallSide`): the 'n' face of a cell is the one seen from the north (looking south, +y).
//
// Materials
//   wall material    = { tiles: FpTexture[] } stacked bottom → up; each tile is TEX wide and TEX (or n·TEX) tall; the
//                      last tile repeats up to `wallHeight`. Alpha-0 texels are see-through (gates, tracery).
//   floor / ceiling  = one TEX × TEX FpTexture (texel (0,0) at the cell's north-west corner, u along +x, v along +y).
//
// Material ids are indices into `wallMaterials` / `flatMaterials`; id 0 means "none" (open cell / void).
// Maps are plain data: mutate `thinWalls[i].open` freely per frame (doors); after changing a texture's pixels or
// the material tables call `invalidateFpMap(map)` so the compiled tile stacks are rebuilt.

import type { PixelBuffer } from '../../pixel/buffer';
import { TEX, type FpTexture } from '../types';

export interface FpWallMaterial {
  /** bottom → up; the last one repeats up to the wall height */
  tiles: FpTexture[];
}

/** A wall in the middle of a cell. axis 'x': the wall runs along x (faces n / s); 'y': runs along y (faces e / w). */
export interface FpThinWall {
  cx: number;
  cy: number;
  axis: 'x' | 'y';
  /** wall material id (index into FpMap.wallMaterials) */
  material: number;
  /** 0 = closed … 1 = fully slid up into the ceiling (the opening below it is free) */
  open: number;
}

export interface FpMap {
  w: number;
  h: number;
  /** per cell (cy·w + cx): wall material id, 0 = open */
  walls: Uint16Array;
  /** per cell: floor material id, 0 = none (void) */
  floors: Uint16Array;
  /** per cell: ceiling material id, 0 = none (open sky / void) */
  ceilings: Uint16Array;
  /** per cell: index + 1 into `thinWalls`, 0 = none */
  thin: Uint16Array;
  thinWalls: FpThinWall[];
  /** height of every wall (world units; 1.0 / 1.25 low vaults, 2–3 naves) */
  wallHeight: number;
  /** height of the ceiling plane (≤ wallHeight; defaults to wallHeight) */
  ceilingHeight: number;
  /** index 0 is unused (id 0 = none) */
  wallMaterials: (FpWallMaterial | undefined)[];
  flatMaterials: (FpTexture | undefined)[];
  /** the ASCII rows the map was built from (if any), for `fpCells` */
  rows?: readonly string[];
}

// ---- builder --------------------------------------------------------------------------------------------------

export type FpWallSpec = FpWallMaterial | FpTexture | readonly FpTexture[];

export interface FpCellSpec {
  /** solid wall (omit for an open cell) */
  wall?: FpWallSpec;
  floor?: FpTexture | null;
  ceiling?: FpTexture | null;
  /** a thin wall (door, gate) in the middle of this open cell */
  thin?: { axis: 'x' | 'y'; wall: FpWallSpec; open?: number };
}

export interface FpMapSpec {
  /** ASCII rows, top row = north; every character must be in `legend` ('.' and ' ' default to an open cell) */
  rows: readonly string[];
  legend: Readonly<Record<string, FpCellSpec>>;
  wallHeight?: number;
  ceilingHeight?: number;
  /** floor / ceiling of every cell whose legend entry does not say otherwise (solid cells included) */
  floor?: FpTexture;
  ceiling?: FpTexture | null;
}

function isTexture(v: FpWallSpec): v is FpTexture {
  return (v as FpTexture).buf !== undefined;
}

function checkTile(t: FpTexture, tall: boolean): void {
  const { w, h } = t.buf;
  if (w !== TEX || h < TEX || h % TEX !== 0 || (!tall && h !== TEX)) {
    throw new Error(`fp texture "${t.id}" is ${w}x${h}; expected ${TEX}x${tall ? `n*${TEX}` : TEX}`);
  }
  if (t.emissive && t.emissive.length !== w * h) throw new Error(`fp texture "${t.id}": emissive mask size mismatch`);
}

/**
 * Build a map from ASCII rows and a legend:
 *
 *   const map = buildFpMap({
 *     rows: ['#####', '#..D#', '#####'],
 *     legend: { '#': { wall: [dado, brick] }, D: { thin: { axis: 'y', wall: door } } },
 *     floor: flagstones, ceiling: vault, wallHeight: 1.25,
 *   });
 */
export function buildFpMap(spec: FpMapSpec): FpMap {
  const h = spec.rows.length;
  const w = Math.max(0, ...spec.rows.map((r) => r.length));
  if (w === 0 || h === 0) throw new Error('fp map: empty rows');
  const wallHeight = spec.wallHeight ?? 1;
  const ceilingHeight = Math.min(spec.ceilingHeight ?? wallHeight, wallHeight);
  if (!(wallHeight > 0) || !(ceilingHeight > 0)) throw new Error('fp map: wall / ceiling height must be > 0');
  const map: FpMap = {
    w,
    h,
    walls: new Uint16Array(w * h),
    floors: new Uint16Array(w * h),
    ceilings: new Uint16Array(w * h),
    thin: new Uint16Array(w * h),
    thinWalls: [],
    wallHeight,
    ceilingHeight,
    wallMaterials: [undefined],
    flatMaterials: [undefined],
    rows: spec.rows,
  };
  const wallIds = new Map<object, number>();
  const flatIds = new Map<FpTexture, number>();
  const wallId = (s: FpWallSpec): number => {
    let id = wallIds.get(s);
    if (id === undefined) {
      const mat: FpWallMaterial = isTexture(s) ? { tiles: [s] } : Array.isArray(s) ? { tiles: [...(s as readonly FpTexture[])] } : (s as FpWallMaterial);
      id = addWallMaterial(map, mat);
      wallIds.set(s, id);
    }
    return id;
  };
  const flatId = (t: FpTexture | null | undefined): number => {
    if (!t) return 0;
    let id = flatIds.get(t);
    if (id === undefined) {
      id = addFlatMaterial(map, t);
      flatIds.set(t, id);
    }
    return id;
  };
  for (let cy = 0; cy < h; cy++) {
    const row = spec.rows[cy]!;
    for (let cx = 0; cx < w; cx++) {
      const ch = row[cx] ?? ' ';
      const cell = spec.legend[ch] ?? (ch === '.' || ch === ' ' ? {} : undefined);
      if (!cell) throw new Error(`fp map: character "${ch}" at (${cx}, ${cy}) is not in the legend`);
      const i = cy * w + cx;
      if (cell.wall) map.walls[i] = wallId(cell.wall);
      map.floors[i] = flatId(cell.floor === undefined ? spec.floor : cell.floor);
      map.ceilings[i] = flatId(cell.ceiling === undefined ? spec.ceiling : cell.ceiling);
      if (cell.thin && !cell.wall) {
        map.thinWalls.push({ cx, cy, axis: cell.thin.axis, material: wallId(cell.thin.wall), open: cell.thin.open ?? 0 });
        map.thin[i] = map.thinWalls.length;
      }
    }
  }
  return map;
}

/** Register a wall material; returns its id. */
export function addWallMaterial(map: FpMap, mat: FpWallMaterial): number {
  if (mat.tiles.length === 0) throw new Error('fp wall material without tiles');
  for (const t of mat.tiles) checkTile(t, true);
  map.wallMaterials.push(mat);
  invalidateFpMap(map);
  return map.wallMaterials.length - 1;
}

/** Register a floor / ceiling material; returns its id. */
export function addFlatMaterial(map: FpMap, tex: FpTexture): number {
  checkTile(tex, false);
  map.flatMaterials.push(tex);
  invalidateFpMap(map);
  return map.flatMaterials.length - 1;
}

/** Cells whose ASCII character is `ch`: cell coordinates and the cell centre in world units. */
export function fpCells(map: FpMap, ch: string): { cx: number; cy: number; x: number; y: number }[] {
  const out: { cx: number; cy: number; x: number; y: number }[] = [];
  const rows = map.rows ?? [];
  for (let cy = 0; cy < rows.length; cy++) {
    const row = rows[cy]!;
    for (let cx = 0; cx < row.length; cx++) if (row[cx] === ch) out.push({ cx, cy, x: cx + 0.5, y: cy + 0.5 });
  }
  return out;
}

/** The thin wall of a cell, if any. */
export function thinWallAt(map: FpMap, cx: number, cy: number): FpThinWall | undefined {
  if (cx < 0 || cy < 0 || cx >= map.w || cy >= map.h) return undefined;
  const t = map.thin[cy * map.w + cx]!;
  return t ? map.thinWalls[t - 1] : undefined;
}

/** Is the cell solid (a full wall)? Out-of-bounds cells count as solid. */
export function isSolid(map: FpMap, cx: number, cy: number): boolean {
  if (cx < 0 || cy < 0 || cx >= map.w || cy >= map.h) return true;
  return map.walls[cy * map.w + cx] !== 0;
}

// ---- compiled form (what the hot loops read) ----------------------------------------------------------------

/** A wall material flattened into one TEX-wide column strip of the full wall height (row 0 = top of the wall). */
export interface FpWallStack {
  data: Uint32Array;
  /** 1 byte per texel, or null when no tile has an emissive mask */
  emissive: Uint8Array | null;
  /** rows = ceil(wallHeight · TEX) */
  h: number;
  /** per texel column: 1 when any texel of the column is see-through (alpha 0) */
  see: Uint8Array;
}

export interface FpCompiledMap {
  wallHeight: number;
  stacks: (FpWallStack | null)[];
  flats: (Uint32Array | null)[];
  flatEmissive: (Uint8Array | null)[];
}

/** Flatten a tile stack to `wallHeight` (bottom tile first, the last tile repeating upward). */
export function buildWallStack(mat: FpWallMaterial, wallHeight: number): FpWallStack {
  const h = Math.max(1, Math.ceil(wallHeight * TEX - 1e-6));
  const data = new Uint32Array(TEX * h);
  const anyEmissive = mat.tiles.some((t) => t.emissive);
  const emissive = anyEmissive ? new Uint8Array(TEX * h) : null;
  const see = new Uint8Array(TEX);
  let tile = 0;
  let rowInTile = 0; // rows from the tile's bottom
  for (let r = 0; r < h; r++) {
    const t = mat.tiles[tile]!;
    const buf: PixelBuffer = t.buf;
    const sy = buf.h - 1 - rowInTile;
    const dy = h - 1 - r;
    for (let x = 0; x < TEX; x++) {
      const c = buf.data[sy * TEX + x]!;
      data[dy * TEX + x] = c;
      if (c >>> 24 === 0) see[x] = 1;
      else if (emissive && t.emissive && t.emissive[sy * TEX + x]) emissive[dy * TEX + x] = 1;
    }
    if (++rowInTile >= buf.h) {
      rowInTile = 0;
      if (tile < mat.tiles.length - 1) tile++;
    }
  }
  return { data, emissive, h, see };
}

const compiled = new WeakMap<FpMap, FpCompiledMap>();

/** Compiled tile stacks and flat textures of a map (cached; see `invalidateFpMap`). */
export function compileFpMap(map: FpMap): FpCompiledMap {
  let c = compiled.get(map);
  if (c && c.wallHeight === map.wallHeight && c.stacks.length === map.wallMaterials.length && c.flats.length === map.flatMaterials.length) return c;
  c = {
    wallHeight: map.wallHeight,
    stacks: map.wallMaterials.map((m) => (m ? buildWallStack(m, map.wallHeight) : null)),
    flats: map.flatMaterials.map((t) => (t ? t.buf.data : null)),
    flatEmissive: map.flatMaterials.map((t) => t?.emissive ?? null),
  };
  compiled.set(map, c);
  return c;
}

/** Drop the compiled form (call after editing texture pixels, material tables or `wallHeight`). */
export function invalidateFpMap(map: FpMap): void {
  compiled.delete(map);
}
