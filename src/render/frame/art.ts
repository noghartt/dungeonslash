// The window frame around the 640×360 game and the wall it hangs on (DOM-free, deterministic, master palette).
//
// A gothic picture frame on a night-stone wall: an iron rim with rivets, a carved stone frieze (quatrefoil
// roundels and nailhead studs), a gilt bead fillet against the game, skull bosses in iron-bound corner blocks, an
// eye-sigil keystone, a MEMENTO MORI plaque, rosette bosses on the sides and — where the window leaves room —
// candles on the top corners, iron sconces with candles on the sides, a crocketed crest on top and a skull pendant
// below. Style rules v2 (docs/ART_DIRECTION.md §0): near-frame darks (night/stone 0–4), lit top-left edges, warm
// stepped candle light with dithered band edges only, crimson only in the sacred eye, near-white only in flames.
//
// How it is drawn: every frame pixel is CARVED (a material + a height; shaded from its neighbours, so carving
// reads with the light from the upper left whatever the orientation), PAINTED (a ramp step, still lit by the
// candles) or EMISSIVE (flames, unlit). One pass then turns the grid into colours under the candle light.

import { PixelBuffer } from '../pixel/buffer';
import { bayer4 } from '../pixel/dither';
import { hash3, valueNoise2 } from '../pixel/prng';
import { PAL, RAMP_NAMES, type RampName } from '../pixel/palette';
import { FRAME_ORNAMENT, FULL_BAND, VIEW_H, VIEW_W, frameExtent, type FrameSpec } from './layout';

// ---- the grid -------------------------------------------------------------------------------------------------

const enum Kind {
  Empty = 0,
  Carved = 1,
  Paint = 2,
  Emit = 3,
}

/** Carved materials, each with its own tone table. */
const enum Mat {
  Stone = 1,
  Iron = 2,
  Gilt = 3,
  Bone = 4,
  Wax = 5,
}

const RAMP: Record<RampName, number> = Object.fromEntries(RAMP_NAMES.map((n, i) => [n, i])) as Record<RampName, number>;
const RAMPS_BY_INDEX: (readonly number[])[] = RAMP_NAMES.map((n) => PAL[n]);

/** A light in grid coordinates: a candle flame. */
export interface FrameLight {
  x: number;
  y: number;
  /** radius of the warm pool, px */
  r: number;
}

class Grid {
  readonly kind: Uint8Array;
  /** material (carved) or ramp index (paint / emit) */
  readonly a: Uint8Array;
  /** step (paint / emit) */
  readonly s: Uint8Array;
  /** height: carved surfaces 0..4, painted sprites their own; -1 = nothing (counts as lowest) */
  readonly h: Int8Array;
  /** carved tone offset (cylinder shading, grime): steps added to the material's base */
  readonly bias: Int8Array;
  constructor(
    readonly w: number,
    readonly hgt: number,
  ) {
    const n = w * hgt;
    this.kind = new Uint8Array(n);
    this.a = new Uint8Array(n);
    this.s = new Uint8Array(n);
    this.h = new Int8Array(n).fill(-1);
    this.bias = new Int8Array(n);
  }
  in(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.w && y < this.hgt;
  }
  carve(x: number, y: number, mat: Mat, h: number, bias = 0): void {
    if (!this.in(x, y)) return;
    const i = y * this.w + x;
    this.kind[i] = Kind.Carved;
    this.a[i] = mat;
    this.h[i] = h;
    this.bias[i] = bias;
  }
  paint(x: number, y: number, ramp: RampName, step: number, h = 3): void {
    if (!this.in(x, y)) return;
    const i = y * this.w + x;
    this.kind[i] = Kind.Paint;
    this.a[i] = RAMP[ramp];
    this.s[i] = step;
    this.h[i] = h;
  }
  emit(x: number, y: number, ramp: RampName, step: number): void {
    if (!this.in(x, y)) return;
    const i = y * this.w + x;
    this.kind[i] = Kind.Emit;
    this.a[i] = RAMP[ramp];
    this.s[i] = step;
    this.h[i] = 4;
  }
  ink(x: number, y: number): void {
    this.paint(x, y, 'stone', 0, -1);
  }
  heightAt(x: number, y: number): number {
    return this.in(x, y) ? this.h[y * this.w + x]! : -1;
  }
  kindAt(x: number, y: number): Kind {
    return this.in(x, y) ? (this.kind[y * this.w + x]! as Kind) : Kind.Empty;
  }
  matAt(x: number, y: number): number {
    return this.in(x, y) ? this.a[y * this.w + x]! : 0;
  }
  /** Raise or lower an existing carved pixel (engraving, chips). */
  setHeight(x: number, y: number, h: number): void {
    if (this.kindAt(x, y) === Kind.Carved) this.h[y * this.w + x] = h;
  }
}

/** Sprite rows → grid. Legend values: `[kind, rampOrMat, stepOrHeight, height?]`; '.' (or a missing key) skips. */
type Cell = readonly ['c', Mat, number] | readonly ['p', RampName, number, number?] | readonly ['e', RampName, number] | readonly ['i'];
function stamp(g: Grid, rows: readonly string[], x0: number, y0: number, legend: Readonly<Record<string, Cell>>, flipX = false): void {
  const w = Math.max(...rows.map((r) => r.length));
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const cell = legend[row[x]!];
      if (!cell) continue;
      const gx = x0 + (flipX ? w - 1 - x : x);
      const gy = y0 + y;
      if (cell[0] === 'c') g.carve(gx, gy, cell[1], cell[2]);
      else if (cell[0] === 'p') g.paint(gx, gy, cell[1], cell[2], cell[3] ?? 3);
      else if (cell[0] === 'e') g.emit(gx, gy, cell[1], cell[2]);
      else g.ink(gx, gy);
    }
  });
}
const rowsOf = (s: string): string[] =>
  s
    .split('\n')
    .map((r) => r.trim())
    .filter((r) => r.length > 0);

// ---- shading ----------------------------------------------------------------------------------------------------

/**
 * The frame's stone (cold): a hue-shifted virtual ramp, indigo darks rising into neutral grey-violet lights (v2 #10).
 * Index 0 ink · 1–2 night (recesses, shadow sides) · 3–7 stone (faces, lit edges).
 */
const FRAME_STONE: readonly (readonly [number, number])[] = [
  [RAMP.stone, 0],
  [RAMP.night, 1],
  [RAMP.night, 2],
  [RAMP.stone, 4],
  [RAMP.stone, 5],
  [RAMP.stone, 6],
  [RAMP.stone, 7],
  [RAMP.stone, 8],
];

/** [ramp, step] of a carved pixel from its material, height and the edge it sits on (light from the upper left). */
function carvedTone(mat: number, h: number, lit: boolean, shade: boolean, cast: boolean, bias: number): readonly [number, number] {
  const hh = Math.max(0, Math.min(3, h));
  switch (mat) {
    case Mat.Iron: {
      if (lit) return [RAMP.steel, hh >= 3 ? 5 : 4];
      if (shade || cast) return [RAMP.steel, hh >= 3 ? 2 : 1];
      return [RAMP.steel, hh >= 3 ? 3 : 2];
    }
    case Mat.Gilt: {
      const base = hh <= 1 ? 2 : hh + 1;
      if (lit) return [RAMP.rust, Math.min(6, base + 2)];
      if (shade) return [RAMP.rust, Math.max(1, base - 1)];
      if (cast) return [RAMP.rust, Math.max(0, base - 2)];
      return [RAMP.rust, base];
    }
    case Mat.Bone: {
      if (lit) return [RAMP.bone, 5];
      if (shade) return [RAMP.bone, 1];
      if (cast) return [RAMP.bone, 2];
      return [RAMP.bone, 3];
    }
    case Mat.Wax: {
      if (lit) return [RAMP.bone, 5];
      if (shade) return [RAMP.bone, 2];
      return [RAMP.bone, 4];
    }
    default: {
      // carved stone: recess 1, field 2, raised 3, boss 4; lit edges +2, shadow edges −1, cast shadows −1
      const base = Math.max(1, Math.min(5, 1 + hh + bias));
      if (lit) return FRAME_STONE[Math.min(7, base + 2)]!;
      if (shade) return FRAME_STONE[Math.max(1, base - 1)]!;
      if (cast) return FRAME_STONE[Math.max(0, base - 1)]!;
      return FRAME_STONE[base]!;
    }
  }
}

/**
 * Warm candle light on a ramp step, matched by value (relight rules: a warm pool turns cold stone neutral, then
 * rust; only the hottest band lifts lit stone onto tan bone; iron catches it as rust; gilt glows toward gold).
 */
function warmed(ramp: number, step: number, level: number): readonly [number, number] {
  if (level <= 0) return [ramp, step];
  const name = RAMP_NAMES[ramp]!;
  switch (name) {
    case 'night':
      if (level === 1) return [RAMP.stone, Math.min(8, step + 1)];
      if (level === 2) return [RAMP.rust, Math.min(6, step)];
      return [RAMP.rust, Math.min(7, step + 1)];
    case 'stone':
      if (step === 0) return [ramp, 0];
      if (level === 1) return [RAMP.stone, Math.min(9, step + 1)];
      if (level === 2) return [RAMP.rust, Math.max(1, Math.min(7, step - 1))];
      return step >= 5 ? [RAMP.bone, Math.min(4, step - 3)] : [RAMP.rust, Math.min(7, step)];
    case 'steel':
      if (level === 1) return [RAMP.steel, Math.min(7, step + 1)];
      return [RAMP.rust, Math.min(7, step + level - 2)];
    case 'rust':
      if (level < 3) return [RAMP.rust, Math.min(7, step + level)];
      return step >= 4 ? [RAMP.gold, 4] : [RAMP.rust, Math.min(7, step + 2)];
    case 'bone':
      return [RAMP.bone, Math.min(6, step + (level >= 2 ? 1 : 0))];
    case 'blood':
      return [RAMP.blood, Math.min(6, step + (level >= 2 ? 1 : 0))];
    case 'sick':
      return [RAMP.sick, Math.min(5, step + (level >= 2 ? 1 : 0))];
    default:
      return [ramp, step];
  }
}

/**
 * Stepped warm light level 0..3 at (x, y): three bands per light with ordered dither only across each band's outer
 * edge (v2 #13). `falloff` < 1 shortens the pools (the wall behind the frame catches less).
 */
export function lightLevel(lights: readonly FrameLight[], x: number, y: number, falloff = 1): number {
  let best = 0;
  for (const l of lights) {
    const r = l.r * falloff;
    const dx = x - l.x;
    const dy = (y - l.y) * 1.15;
    const d2 = dx * dx + dy * dy;
    if (d2 >= r * r) continue;
    const f = (1 - Math.sqrt(d2) / r) * 3;
    let level = Math.floor(f);
    const frac = f - level;
    // dither the last 35 % of each band into the next one up
    if (frac > 0.65 && (frac - 0.65) / 0.35 > bayer4(x, y)) level += 1;
    if (level > best) best = Math.min(3, level);
    if (best === 3) break;
  }
  return best;
}

function render(g: Grid, lights: readonly FrameLight[]): PixelBuffer {
  const out = new PixelBuffer(g.w, g.hgt);
  for (let y = 0; y < g.hgt; y++) {
    for (let x = 0; x < g.w; x++) {
      const i = y * g.w + x;
      const kind = g.kind[i]!;
      if (kind === Kind.Empty) continue;
      if (kind === Kind.Emit) {
        out.data[i] = RAMPS_BY_INDEX[g.a[i]!]![g.s[i]!]!;
        continue;
      }
      let tone: readonly [number, number];
      if (kind === Kind.Carved) {
        const h = g.h[i]!;
        const up = g.heightAt(x, y - 1);
        const left = g.heightAt(x - 1, y);
        const down = g.heightAt(x, y + 1);
        const right = g.heightAt(x + 1, y);
        const lit = up < h || left < h;
        const shade = !lit && (down < h || right < h);
        const cast = !lit && !shade && (up > h || left > h);
        tone = carvedTone(g.a[i]!, h, lit, shade, cast, g.bias[i]!);
      } else {
        tone = [g.a[i]!, g.s[i]!];
      }
      const [ramp, step] = warmed(tone[0], tone[1], lightLevel(lights, x, y));
      const r = RAMPS_BY_INDEX[ramp]!;
      out.data[i] = r[Math.max(0, Math.min(r.length - 1, step))]!;
    }
  }
  return out;
}

// ---- the band ---------------------------------------------------------------------------------------------------

/** A side of the band: `t` runs along it (0 at the game's left / top edge), `o` = depth from the outer edge. */
type Side = 'top' | 'bottom' | 'left' | 'right';

interface Geo {
  /** band thickness */
  F: number;
  /** game rect in the grid */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Grid position of (t along the side, o depth from the outer edge). */
function at(geo: Geo, side: Side, t: number, o: number): [number, number] {
  const d = geo.F - o; // 1 = next to the game
  switch (side) {
    case 'top':
      return [geo.x0 + t, geo.y0 - d];
    case 'bottom':
      return [geo.x0 + t, geo.y1 - 1 + d];
    case 'left':
      return [geo.x0 - d, geo.y0 + t];
    default:
      return [geo.x1 - 1 + d, geo.y0 + t];
  }
}

const sideLength = (geo: Geo, side: Side): number => (side === 'top' || side === 'bottom' ? geo.x1 - geo.x0 : geo.y1 - geo.y0);

/**
 * Top and bottom frieze: a blind arcade of trefoil-headed lancets, one per 8 px, its rows top to bottom on screen
 * (both bands keep the arches upright). '=' raised tracery (2), '-' sunk panel (0).
 */
const ARCADE = rowsOf(`
  ========
  ===--===
  ==----==
  =-=--=-=
  =------=
  =------=
  =------=
  =------=
  ========
`);
const ARCADE_PERIOD = ARCADE[0]!.length;

/**
 * Side frieze: a twisted colonette in a sunk channel — strands climbing at 45°, the grooves between them low, the
 * shaft shaded as a cylinder lit from the left. Returns [height, tone bias] at (u along the side, f across).
 */
function colonette(side: Side, u: number, f: number): [number, number] {
  if (f === 0 || f === 8) return [0, 0];
  const sx = side === 'left' ? f : 8 - f; // 1..7 from the screen's left
  const bias = sx <= 2 ? 1 : sx >= 6 ? -1 : 0;
  const groove = (((u + sx) % 4) + 4) % 4 === 0;
  return [groove ? 1 : 3, bias];
}

/** Frieze height at (u along the side, row r of the field top-to-bottom / outer-to-inner). */
function friezeHeight(u: number, r: number): number {
  const p = ((u % ARCADE_PERIOD) + ARCADE_PERIOD) % ARCADE_PERIOD;
  const ch = ARCADE[r]![p]!;
  return ch === '-' ? 0 : 2;
}

function fullBand(g: Grid, geo: Geo, seed: number): void {
  const { F } = geo;
  for (const side of ['top', 'bottom', 'left', 'right'] as const) {
    const len = sideLength(geo, side);
    // centre the pattern on the middle of each side (a quatrefoil on the sides, a pier on top and bottom)
    const centre = side === 'left' || side === 'right' ? Math.floor(len / 2) - 4 : Math.floor(len / 2) + 1;
    for (let t = 0; t < len; t++) {
      const u = t - centre;
      for (let o = 0; o < F; o++) {
        const [x, y] = at(geo, side, t, o);
        if (o === 0 || o === F - 1) g.ink(x, y);
        else if (o <= 2) g.carve(x, y, Mat.Iron, 2);
        else if (o === 3 || o === F - 3) g.carve(x, y, Mat.Stone, 0);
        else if (o === F - 2) g.carve(x, y, Mat.Gilt, 2);
        else if (side === 'left' || side === 'right') {
          const [h, bias] = colonette(side, u, o - 4);
          g.carve(x, y, Mat.Stone, h, bias);
        } else g.carve(x, y, Mat.Stone, friezeHeight(u, side === 'bottom' ? 12 - o : o - 4));
      }
      // iron rivets every 12 px on the rim; gilt beads every 3 px on the fillet
      if (((u % 12) + 12) % 12 === 6) {
        const [x, y] = at(geo, side, t, 1);
        const [x2, y2] = at(geo, side, t + 1, 2);
        g.carve(x, y, Mat.Iron, 3);
        g.carve(x2, y2, Mat.Iron, 3);
        const [x3, y3] = at(geo, side, t, 2);
        const [x4, y4] = at(geo, side, t + 1, 1);
        g.carve(x3, y3, Mat.Iron, 3);
        g.carve(x4, y4, Mat.Iron, 3);
      }
      if (((u % 3) + 3) % 3 === 1) {
        const [x, y] = at(geo, side, t, F - 2);
        g.carve(x, y, Mat.Gilt, 3);
      }
    }
  }
  wear(g, geo, seed);
}

/** Micro detail of v2 #19 on the full band: chips on the field edges, hairline cracks, rust under rivets, moss. */
function wear(g: Grid, geo: Geo, seed: number): void {
  const { F } = geo;
  for (const side of ['top', 'bottom', 'left', 'right'] as const) {
    const len = sideLength(geo, side);
    const sid = side.length * 7 + (side === 'left' ? 1 : side === 'right' ? 3 : side === 'top' ? 5 : 9);
    for (let t = 2; t < len - 2; t++) {
      const r = hash3(t, sid, seed);
      // chips: a 1–2 px notch out of the frieze's outer or inner edge
      if (r % 61 === 0) {
        const o = r & 64 ? 4 : F - 4;
        const [x, y] = at(geo, side, t, o);
        g.setHeight(x, y, 0);
        if (r & 128) {
          const [x2, y2] = at(geo, side, t + 1, o);
          g.setHeight(x2, y2, 0);
        }
      }
      // hairline cracks across the field, following the stress (a short stepped diagonal)
      if (r % 113 === 7) {
        let o = 4 + (r % 3);
        let tt = t;
        const dir = r & 1 ? 1 : -1;
        for (let k = 0; k < 4 + (r % 4) && o < F - 3; k++) {
          const [x, y] = at(geo, side, tt, o);
          g.setHeight(x, y, 0);
          if (k % 2 === 0) o++;
          else tt += dir;
        }
      }
      // rust weeping from a rivet (a 2–3 px streak below it on the sides, along the rim elsewhere)
      if (r % 89 === 3) {
        const [x, y] = at(geo, side, t, 2);
        if (g.kindAt(x, y) === Kind.Carved && g.matAt(x, y) === Mat.Iron) g.paint(x, y, 'rust', 2, 2);
      }
    }
  }
  // moss and grime in the damp along the bottom band's upper face, in clusters
  for (let t = 0; t < VIEW_W; t++) {
    const n = valueNoise2(t / 9, 0, seed + 11);
    if (n < 0.62) continue;
    const depth = n > 0.8 ? 2 : 1;
    for (let k = 0; k < depth; k++) {
      const [x, y] = at(geo, 'bottom', t, F - 4 - k);
      if (g.kindAt(x, y) === Kind.Carved && hash3(t, k, seed + 3) % 3 !== 0) g.paint(x, y, 'sick', n > 0.85 ? 2 : 1, 1);
    }
  }
}

// ---- corner blocks, mid pieces ------------------------------------------------------------------------------------

/** Ink around every drawn pixel of a box that touches empty space (ornaments get their 1 px outline, v2 #11). */
function outlineBox(g: Grid, x0: number, y0: number, x1: number, y1: number): void {
  const add: number[] = [];
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (g.kindAt(x, y) !== Kind.Empty || !g.in(x, y)) continue;
      const near = [g.kindAt(x - 1, y), g.kindAt(x + 1, y), g.kindAt(x, y - 1), g.kindAt(x, y + 1)];
      if (near.some((k) => k === Kind.Carved || k === Kind.Paint)) add.push(x, y);
    }
  }
  for (let i = 0; i < add.length; i += 2) g.ink(add[i]!, add[i + 1]!);
}

/** 9×9 skull, painted bone, lit from the upper left ('k' sockets, 'o' ink). */
const SKULL = rowsOf(`
  ..ooooo..
  .o66655o.
  o6665554o
  o6555443o
  o5kk4kk3o
  o5kk4kk2o
  .o44k32o.
  .o5o4o3o.
  ..ooooo..
`);
const SKULL_LEGEND: Record<string, Cell> = {
  o: ['i'],
  k: ['p', 'stone', 0, 1],
  '2': ['p', 'bone', 2],
  '3': ['p', 'bone', 3],
  '4': ['p', 'bone', 4],
  '5': ['p', 'bone', 5],
  '6': ['p', 'bone', 6],
};

/** Corner block of the full band: iron-bound, gilt studs, a sunk niche holding a skull. */
function fullCorner(g: Grid, geo: Geo, cx: number, cy: number): void {
  const { F } = geo;
  for (let y = 0; y < F; y++) {
    for (let x = 0; x < F; x++) {
      const e = Math.min(x, y, F - 1 - x, F - 1 - y);
      const px = cx + x;
      const py = cy + y;
      if (e === 0) g.ink(px, py);
      else if (e <= 2) g.carve(px, py, Mat.Iron, 2);
      else if (e === 3) g.carve(px, py, Mat.Stone, 3);
      else g.carve(px, py, Mat.Stone, 0);
    }
  }
  // iron rivets at the ring's corners, gilt studs at the niche's
  for (const [x, y] of [
    [1, 1],
    [F - 3, 1],
    [1, F - 3],
    [F - 3, F - 3],
  ] as const) {
    for (const [dx, dy] of [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ] as const)
      g.carve(cx + x + dx, cy + y + dy, Mat.Iron, 3);
  }
  for (const [x, y] of [
    [3, 3],
    [F - 4, 3],
    [3, F - 4],
    [F - 4, F - 4],
  ] as const)
    g.carve(cx + x, cy + y, Mat.Gilt, 3);
  stamp(g, SKULL, cx + Math.floor((F - 9) / 2), cy + Math.floor((F - 9) / 2) + 1, SKULL_LEGEND);
}

/** The all-seeing eye (sacred: the frame's only crimson), 13×7, painted into the keystone's sunk oval. */
const EYE = rowsOf(`
  ....ooooo....
  ..oo56665oo..
  .o5566b6554o.
  o5556bBb6543o
  .o4455b4433o.
  ..oo34443oo..
  ....ooooo....
`);
const EYE_LEGEND: Record<string, Cell> = {
  o: ['i'],
  '3': ['p', 'bone', 1],
  '4': ['p', 'bone', 2],
  '5': ['p', 'bone', 3],
  '6': ['p', 'bone', 4],
  b: ['p', 'blood', 4],
  B: ['p', 'stone', 0],
};

/** Keystone of the top band: a voussoir with bevelled sides, gilt rays and the eye. */
function keystone(g: Grid, geo: Geo, ornY: boolean): void {
  const { F } = geo;
  const w = 25;
  const x0 = geo.x0 + VIEW_W / 2 - Math.floor(w / 2);
  const yTop = geo.y0 - F;
  for (let y = 0; y < F; y++) {
    // a trapezoid, wider at the outer edge like the keystone of an arch
    const inset = Math.floor((y * 3) / F);
    for (let x = inset; x < w - inset; x++) {
      const edge = x === inset || x === w - 1 - inset || y === 0 || y === F - 1;
      if (edge) g.ink(x0 + x, yTop + y);
      else g.carve(x0 + x, yTop + y, Mat.Stone, 3);
    }
  }
  // sunk oval for the eye, gilt rays fanning above and below it
  const ex = x0 + Math.floor(w / 2);
  const ey = yTop + Math.floor(F / 2);
  for (let y = -4; y <= 4; y++) for (let x = -8; x <= 8; x++) if ((x * x) / 72 + (y * y) / 18 <= 1) g.setHeight(ex + x, ey + y, 1);
  for (const [dx, dy] of [
    [-3, -5],
    [0, -6],
    [3, -5],
    [-3, 5],
    [0, 6],
    [3, 5],
    [-9, -2],
    [9, -2],
    [-9, 2],
    [9, 2],
  ] as const) {
    if (g.kindAt(ex + dx, ey + dy) === Kind.Carved) g.carve(ex + dx, ey + dy, Mat.Gilt, 3);
  }
  stamp(g, EYE, ex - 6, ey - 3, EYE_LEGEND);
  if (ornY) crest(g, ex, yTop);
}

/** A gothic gable over the keystone: bevelled slopes, a sunk trefoil, a fleur finial. */
function crest(g: Grid, cx: number, baseY: number): void {
  const H = FRAME_ORNAMENT - 4; // gable height; the finial takes the rest
  const half = 10;
  for (let y = 1; y <= H; y++) {
    const hw = Math.round((half * (H - y)) / H) + 1;
    for (let x = -hw; x <= hw; x++) g.carve(cx + x, baseY - y, Mat.Stone, Math.abs(x) === hw ? 2 : 3);
  }
  // a fleur finial on the apex and a knob at each foot of the gable
  stamp(
    g,
    rowsOf(`
      .#.
      #+#
      .#.
      .+.
    `),
    cx - 1,
    baseY - H - 4,
    { '#': ['c', Mat.Stone, 3], '+': ['c', Mat.Stone, 2] },
  );
  for (const s of [-1, 1]) {
    g.carve(cx + s * (half + 2), baseY - 1, Mat.Stone, 3);
    g.carve(cx + s * (half + 2), baseY - 2, Mat.Stone, 3);
  }
  // sunk trefoil
  stamp(
    g,
    rowsOf(`
      .-.
      ---
      -.-
      ---
    `),
    cx - 1,
    baseY - 6,
    { '-': ['c', Mat.Stone, 0] },
  );
  outlineBox(g, cx - half - 4, baseY - H - 5, cx + half + 4, baseY - 1);
}

/** MEMENTO MORI, cut into a bronze tablet in the bottom band (3×5 capitals). */
const GLYPHS: Record<string, string> = {
  M: '#...#/##.##/#.#.#/#...#/#...#',
  E: '###/#../##./#../###',
  N: '#..#/##.#/#.##/#..#/#..#',
  T: '###/.#./.#./.#./.#.',
  O: '.#./#.#/#.#/#.#/.#.',
  R: '##./#.#/##./#.#/#.#',
  I: '###/.#./.#./.#./###',
  ' ': '../../../../..',
};
function plaque(g: Grid, geo: Geo, ornY: boolean): void {
  const { F } = geo;
  const text = 'MEMENTO MORI';
  const widths = [...text].map((c) => GLYPHS[c]!.split('/')[0]!.length);
  const textW = widths.reduce((a, b) => a + b, 0) + widths.length - 1;
  const w = textW + 12;
  const x0 = geo.x0 + VIEW_W / 2 - Math.floor(w / 2);
  const h = 11;
  const yTop = geo.y1 + (F - 14); // over the field and both grooves (o 3..13 from the outer edge)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // a tablet with cut corners and rounded ear-pieces
      const cx = Math.min(x, w - 1 - x);
      const cy = Math.min(y, h - 1 - y);
      if (cx + cy < 2) continue;
      const edge = cx + cy === 2 || x === 0 || y === 0 || x === w - 1 || y === h - 1;
      if (edge) g.ink(x0 + x, yTop + y);
      else g.carve(x0 + x, yTop + y, Mat.Gilt, cx === 1 || cy === 1 ? 2 : 1);
    }
  }
  // the letters: cast in relief, lit faces with a shadow down-right on the dark bronze
  let cx = x0 + 6;
  const cut: [number, number][] = [];
  for (const c of text) {
    const rows = GLYPHS[c]!.split('/');
    rows.forEach((row, ry) => {
      for (let rx = 0; rx < row.length; rx++) if (row[rx] === '#') cut.push([cx + rx, yTop + 3 + ry]);
    });
    cx += rows[0]!.length + 1;
  }
  const isCut = new Set(cut.map(([x, y]) => y * g.w + x));
  for (const [x, y] of cut) {
    if (!isCut.has((y + 1) * g.w + x + 1)) g.paint(x + 1, y + 1, 'rust', 0, 1);
  }
  for (const [x, y] of cut) g.paint(x, y, 'rust', isCut.has((y - 1) * g.w + x) ? 5 : 6, 3);
  if (ornY) pendant(g, geo.x0 + VIEW_W / 2, geo.y1 + F - 1);
}

/** A skull over crossed femurs, hung from an iron ring under the bottom band. */
function pendant(g: Grid, cx: number, bandBottom: number): void {
  // ring
  stamp(
    g,
    rowsOf(`
      .+.
      +.+
      .+.
    `),
    cx - 1,
    bandBottom,
    { '+': ['c', Mat.Iron, 2] },
  );
  const top = bandBottom + 3;
  // femurs: two diagonals with knuckled ends, behind the skull
  for (let k = 0; k <= 10; k++) {
    g.carve(cx - 5 + k, top + k - 1, Mat.Bone, 2);
    g.carve(cx + 5 - k, top + k - 1, Mat.Bone, 2);
  }
  for (const [x, y] of [
    [-6, -1],
    [-5, -2],
    [6, -1],
    [5, -2],
    [-6, 9],
    [-5, 10],
    [6, 9],
    [5, 10],
  ] as const)
    g.carve(cx + x, top + y, Mat.Bone, 2);
  stamp(g, SKULL, cx - 4, top, SKULL_LEGEND);
  outlineBox(g, cx - 8, bandBottom, cx + 8, top + 12);
}

/** Rosette boss at the middle of a side band: an iron ring, a quatrefoil, a gilt boss. */
function rosette(g: Grid, cx: number, cy: number): void {
  const r = 6.6;
  for (let y = -7; y <= 7; y++) {
    for (let x = -7; x <= 7; x++) {
      const d = Math.hypot(x, y);
      if (d > r) continue;
      if (d > r - 1) g.ink(cx + x, cy + y);
      else if (d > r - 3) g.carve(cx + x, cy + y, Mat.Iron, 2);
      else if (d > 1.9) g.carve(cx + x, cy + y, Mat.Stone, 0);
      else g.carve(cx + x, cy + y, Mat.Gilt, 3);
    }
  }
  for (const [dx, dy] of [
    [0, -3],
    [3, 0],
    [0, 3],
    [-3, 0],
  ] as const)
    g.carve(cx + dx, cy + dy, Mat.Stone, 3);
  // rivets on the ring
  for (const [dx, dy] of [
    [-3, -4],
    [4, -3],
    [3, 4],
    [-4, 3],
  ] as const)
    g.carve(cx + dx, cy + dy, Mat.Iron, 3);
}

/** Capital / base ring of a side colonette (a 3 px annulet across the field). */
function annulet(g: Grid, geo: Geo, side: Side, t: number): void {
  for (let k = 0; k < 3; k++) {
    for (let o = 3; o <= geo.F - 4; o++) {
      const [x, y] = at(geo, side, t + k, o);
      g.carve(x, y, Mat.Stone, k === 1 ? 3 : 2);
    }
  }
}

// ---- candles ------------------------------------------------------------------------------------------------------

const FLAME = rowsOf(`
  .4.
  .5.
  456
  567
  .6.
`);
const FLAME_SMALL = rowsOf(`
  .4
  45
  56
  .6
`);
const FLAME_LEGEND: Record<string, Cell> = { '4': ['e', 'gold', 4], '5': ['e', 'gold', 5], '6': ['e', 'gold', 6], '7': ['e', 'gold', 7] };

/** A wax pillar `w` (3 or 4) wide standing on `baseY` (its lowest row), with runs, a wick and a flame. */
function pillar(g: Grid, cx: number, baseY: number, wax: number, w: 3 | 4, seed: number): FrameLight {
  const top = baseY - wax + 1;
  const left = cx - (w === 4 ? 2 : 1);
  for (let y = top; y <= baseY; y++) {
    g.ink(left - 1, y);
    g.ink(left + w, y);
    for (let k = 0; k < w; k++) g.paint(left + k, y, 'bone', k === 0 ? 5 : k === w - 1 ? 2 : 4);
  }
  for (let k = 0; k < w; k++) g.paint(left + k, top, 'bone', k === w - 1 ? 3 : 6);
  // runs of wax down the lit side and over the lip
  const run = 1 + (hash3(cx, baseY, seed) % Math.max(1, wax - 2));
  for (let k = 0; k < run; k++) g.paint(left - 1, top + 1 + k, 'bone', 4);
  g.ink(left - 1, top + 1 + run);
  g.paint(left + w, top + 1, 'bone', 3);
  // wick and flame (emissive gold)
  const wickX = left + (w === 4 ? 1 : 1);
  g.ink(wickX, top - 1);
  if (w === 4) {
    stamp(g, FLAME, wickX - 1, top - 6, FLAME_LEGEND);
    return { x: wickX, y: top - 4, r: 34 };
  }
  stamp(g, FLAME_SMALL, wickX - 1, top - 5, FLAME_LEGEND);
  return { x: wickX, y: top - 3, r: 22 };
}

/** A pair of candles on a drip pan standing on (cx, baseY) (the pan's ink row); returns their light. */
function candles(g: Grid, cx: number, baseY: number, outward: 1 | -1, seed: number): FrameLight[] {
  for (let x = -6; x <= 6; x++) {
    g.ink(cx + x, baseY);
    g.carve(cx + x, baseY - 1, Mat.Iron, Math.abs(x) === 6 ? 2 : 3);
  }
  g.ink(cx - 7, baseY - 1);
  g.ink(cx + 7, baseY - 1);
  const tall = pillar(g, cx - outward * 2, baseY - 2, 7, 4, seed);
  const short = pillar(g, cx + outward * 3, baseY - 2, 4, 3, seed + 5);
  // a pool of wax on the pan
  g.paint(cx - 5, baseY - 1, 'bone', 4);
  g.paint(cx + 5, baseY - 1, 'bone', 3);
  return [tall, short];
}

/** An iron sconce from a side rosette outward (`dir` −1 = left): a scrolled arm, a cup and a candle. */
function sconce(g: Grid, cx: number, cy: number, dir: 1 | -1, seed: number): FrameLight {
  const len = 7;
  // a wall plate against the band, then the arm
  for (let y = -3; y <= 3; y++) g.carve(cx, cy + y, Mat.Iron, Math.abs(y) === 3 ? 2 : 3);
  for (let k = 1; k <= len; k++) {
    g.carve(cx + dir * k, cy - 1, Mat.Iron, 2);
    g.carve(cx + dir * k, cy, Mat.Iron, 2);
  }
  // the scroll under the arm, curling back toward the wall
  for (const [x, y] of [
    [2, 2],
    [3, 3],
    [4, 3],
    [5, 2],
    [5, 1],
    [1, 2],
    [1, 3],
  ] as const)
    g.carve(cx + dir * x, cy + y, Mat.Iron, 2);
  // the cup (a little bowl) at the end of the arm
  const tip = cx + dir * (len + 1);
  for (let x = -3; x <= 3; x++) g.carve(tip + x, cy - 2, Mat.Iron, 3);
  for (let x = -2; x <= 2; x++) g.carve(tip + x, cy - 1, Mat.Iron, 2);
  g.carve(tip, cy, Mat.Iron, 2);
  const light = pillar(g, tip, cy - 3, 6, 4, seed);
  outlineBox(g, Math.min(cx, tip) - 4, cy - 14, Math.max(cx, tip) + 4, cy + 5);
  return light;
}

/** Iron pendant finial under a bottom corner block: a collar, a ball and a spike. */
function cornerDrop(g: Grid, cx: number, topY: number): void {
  stamp(
    g,
    rowsOf(`
      ..+#+..
      .+###+.
      +##+##+
      +#+#+#+
      .+###+.
      ..+#+..
      ...#...
      ...+...
    `),
    cx - 3,
    topY,
    { '+': ['c', Mat.Iron, 2], '#': ['c', Mat.Iron, 3] },
  );
  outlineBox(g, cx - 5, topY, cx + 5, topY + 9);
}

// ---- slim band and hairline -----------------------------------------------------------------------------------

const FRAME_BANDS_SLIM = 8;

function slimBand(g: Grid, geo: Geo): void {
  const { F } = geo; // 8
  for (const side of ['top', 'bottom', 'left', 'right'] as const) {
    const len = sideLength(geo, side);
    const centre = Math.floor(len / 2);
    for (let t = 0; t < len; t++) {
      const u = t - centre;
      for (let o = 0; o < F; o++) {
        const [x, y] = at(geo, side, t, o);
        if (o === 0 || o === F - 1) g.ink(x, y);
        else if (o <= 2) g.carve(x, y, Mat.Iron, 2);
        else if (o === 3 || o === 5) g.carve(x, y, Mat.Stone, 0);
        else if (o === 4) g.carve(x, y, Mat.Stone, ((u % 4) + 4) % 4 === 0 ? 3 : 2);
        else g.carve(x, y, Mat.Gilt, ((u % 3) + 3) % 3 === 0 ? 3 : 2);
      }
      if (((u % 16) + 16) % 16 === 8) {
        const [x, y] = at(geo, side, t, 1);
        g.carve(x, y, Mat.Iron, 3);
      }
    }
  }
  // corner blocks: iron, a tiny skull in a dark niche
  const corner = rowsOf(`
    oooooooo
    o+----+o
    o-6654-o
    o-5k4k-o
    o-4443-o
    o-.o3.-o
    o+----+o
    oooooooo
  `);
  for (const [cx, cy] of [
    [geo.x0 - F, geo.y0 - F],
    [geo.x1, geo.y0 - F],
    [geo.x0 - F, geo.y1],
    [geo.x1, geo.y1],
  ] as const) {
    stamp(g, corner, cx, cy, {
      o: ['i'],
      '+': ['c', Mat.Iron, 3],
      '-': ['c', Mat.Iron, 2],
      '.': ['c', Mat.Stone, 0],
      k: ['p', 'stone', 0, 1],
      '3': ['p', 'bone', 3],
      '4': ['p', 'bone', 4],
      '5': ['p', 'bone', 5],
      '6': ['p', 'bone', 6],
    });
  }
}

function hairline(g: Grid, geo: Geo): void {
  for (let y = geo.y0 - 3; y < geo.y1 + 3; y++) {
    for (let x = geo.x0 - 3; x < geo.x1 + 3; x++) {
      const dx = x < geo.x0 ? geo.x0 - x : x >= geo.x1 ? x - geo.x1 + 1 : 0;
      const dy = y < geo.y0 ? geo.y0 - y : y >= geo.y1 ? y - geo.y1 + 1 : 0;
      const d = Math.max(dx, dy);
      if (d === 0) continue;
      if (d === 2) g.carve(x, y, Mat.Gilt, dx > 0 && dy > 0 ? 3 : 2);
      else g.ink(x, y);
    }
  }
}

// ---- the frame ----------------------------------------------------------------------------------------------------

export interface FrameArt {
  buf: PixelBuffer;
  /** the game's top-left in `buf` */
  gx: number;
  gy: number;
  lights: FrameLight[];
}

const frameCache = new Map<string, FrameArt>();

/** The frame for a spec (cached: there are at most a handful). Null for `band: 0`. */
export function frameArt(spec: FrameSpec, seed = 7): FrameArt | null {
  if (spec.band <= 0) return null;
  const key = `${spec.band}|${spec.ornX ? 1 : 0}|${spec.ornY ? 1 : 0}|${seed}`;
  const hit = frameCache.get(key);
  if (hit) return hit;
  const ext = frameExtent(spec);
  const g = new Grid(VIEW_W + 2 * ext.x, VIEW_H + 2 * ext.y);
  const geo: Geo = { F: spec.band, x0: ext.x, y0: ext.y, x1: ext.x + VIEW_W, y1: ext.y + VIEW_H };
  const lights: FrameLight[] = [];
  if (spec.band === FULL_BAND) {
    fullBand(g, geo, seed);
    const F = geo.F;
    const corners = [
      [geo.x0 - F, geo.y0 - F],
      [geo.x1, geo.y0 - F],
      [geo.x0 - F, geo.y1],
      [geo.x1, geo.y1],
    ] as const;
    for (const [cx, cy] of corners) fullCorner(g, geo, cx, cy);
    keystone(g, geo, spec.ornY);
    plaque(g, geo, spec.ornY);
    const midY = geo.y0 + VIEW_H / 2;
    for (const side of ['left', 'right'] as const) {
      annulet(g, geo, side, 0);
      annulet(g, geo, side, VIEW_H - 3);
    }
    rosette(g, geo.x0 - F / 2, midY);
    rosette(g, geo.x1 - 1 + F / 2, midY);
    if (spec.ornY) {
      lights.push(...candles(g, geo.x0 - F / 2, geo.y0 - F, -1, seed));
      lights.push(...candles(g, geo.x1 + F / 2 - 1, geo.y0 - F, 1, seed + 1));
      cornerDrop(g, geo.x0 - F / 2, geo.y1 + F);
      cornerDrop(g, geo.x1 + F / 2 - 1, geo.y1 + F);
    }
    if (spec.ornX) {
      lights.push(sconce(g, geo.x0 - F - 1, midY, -1, seed + 2));
      lights.push(sconce(g, geo.x1 + F, midY, 1, seed + 3));
    }
  } else if (spec.band >= 8) {
    slimBand(g, { ...geo, F: 8 });
  } else {
    hairline(g, geo);
  }
  const art: FrameArt = { buf: render(g, lights), gx: geo.x0, gy: geo.y0, lights };
  frameCache.set(key, art);
  return art;
}

/**
 * A plaque for the shell's own notices (the rotate-your-device layer, ADR 0027): the slim iron-and-gilt band with
 * its skull corner blocks around a `w × h` panel, and (with `candles`) a pair of candles standing on each top
 * corner. `gx`/`gy` = the panel's top-left in the buffer; the panel itself is left transparent.
 */
export function plaqueArt(w: number, h: number, withCandles = true, seed = 7): FrameArt {
  const key = `plaque|${w}|${h}|${withCandles ? 1 : 0}|${seed}`;
  const hit = frameCache.get(key);
  if (hit) return hit;
  const F = FRAME_BANDS_SLIM;
  const top = F + (withCandles ? FRAME_ORNAMENT : 0);
  const g = new Grid(w + 2 * F, h + top + F);
  const geo: Geo = { F, x0: F, y0: top, x1: F + w, y1: top + h };
  slimBand(g, geo);
  const lights: FrameLight[] = [];
  if (withCandles) {
    lights.push(...candles(g, geo.x0 + 6, geo.y0 - F, -1, seed));
    lights.push(...candles(g, geo.x1 - 7, geo.y0 - F, 1, seed + 1));
  }
  const art: FrameArt = { buf: render(g, lights), gx: geo.x0, gy: geo.y0, lights };
  frameCache.set(key, art);
  return art;
}
