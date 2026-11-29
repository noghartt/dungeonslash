// Falling-sand grid (Noita flavour) for blood and debris in TEXTURE SPACE (docs/explore/first-person/STYLE.md §8).
//
// A SandGrid is a cellular automaton over one decal surface, at TEX texels per world unit:
//   * mode 'wall'  - a wall face seen from outside: gravity pulls down the face. Blood clings and runs down as beads
//     that leave a wet film (a stain) behind, lose volume on dry stone, merge and speed up on wet tracks, follow the
//     micro channels of the stone and the mortar joints, and gather at the foot (or spill, see `openBottom`).
//   * mode 'floor' - top-down, no gravity: every liquid cell carries a volume (a height); it spreads to lower
//     neighbours with limited flow and surface tension (irregular rim), creeps along a slope or toward a drain,
//     runs into mortar grooves and soaks there, thins to a film and leaves a stain.
// Materials: empty, blood, ichor (liquids), bone_chip, dust (powders), wax (liquid until it cools), ember, stone,
// wall (static). Per cell: material + `aux` byte (liquid volume / ember life / wax heat / powder tint) + `age` byte
// (clotting: fresh -> tacky -> clotted -> dried, 0.1 s per unit) + a stain layer (film intensity + its own age).
//
// Deterministic: fixed steps (60 Hz, SAND_HZ), all randomness is hash3(cell, step, seed). Only awake 16 x 16 chunks
// are stepped and only dirty chunks are re-rendered, so a whole map's floor can be one grid.
//
//   const g = new SandGrid(64, 128, { mode: 'wall', seed: 7, mortar: (x, y) => isMortar(x, y) });
//   g.deposit(30, 20, 'blood', 8, { vx: 0.3, vy: 1 });      // a droplet hits the face
//   g.step(120);                                            // two seconds later
//   const decal = g.render();                               // PixelBuffer, alpha 0 where empty (an FpDecals buffer)

import { PixelBuffer } from '../../pixel/buffer';
import { PAL } from '../../pixel/palette';
import { fbm2, hash3, valueNoise2 } from '../../pixel/prng';

export type SandMaterial = 'empty' | 'blood' | 'ichor' | 'bone_chip' | 'dust' | 'wax' | 'ember' | 'stone' | 'wall';
export type SandMode = 'wall' | 'floor';

/** Material ids as stored in `SandGrid.mat`. */
export const SAND = { empty: 0, blood: 1, ichor: 2, bone_chip: 3, dust: 4, wax: 5, ember: 6, stone: 7, wall: 8 } as const;
const NAMES: readonly SandMaterial[] = ['empty', 'blood', 'ichor', 'bone_chip', 'dust', 'wax', 'ember', 'stone', 'wall'];

const EMPTY = 0;
const BLOOD = 1;
const ICHOR = 2;
const CHIP = 3;
const DUST = 4;
const WAX = 5;
const EMBER = 6;
const STONE = 7;

/** Sim steps per second. */
export const SAND_HZ = 60;
/** Steps per age unit (0.1 s). */
const AGE_TICK = 6;
/** Clotting stages of liquid cells, in age units (0.1 s; thick cells age at half speed). */
export const SAND_AGE = { tacky: 30, clotted: 70, dried: 150 } as const;
/** Stages of the film / stain layer (a thin film dries faster). */
export const STAIN_AGE = { clotted: 40, dried: 100 } as const;
const FREEZE = SAND_AGE.dried;
/** Most volume one wall cell holds (a heavy bead). */
const CAP_WALL = 4;
/** A bead running over dry stone loses one unit of volume per this many cells (on average). */
const FILM_LEN = 5;
/** wall: more than this in one deposit keeps welling out over time instead of landing at once */
const WALL_GUSH = 16;
const CH = 16;
/** floor: most volume one cell passes to one neighbour per step */
const FLOW = 6;
/** wall: chance per step that a bead of volume v starts / keeps running over DRY stone */
const DRY_RUN = [0, 0, 0.05, 0.3, 0.55];
/** wall: how strongly beads follow the stone's micro channels (higher = more wandering) */
const MEANDER = 3;
const STAIN_ICHOR = 0x80;

export type MaskFn = (x: number, y: number) => boolean | number;

export interface SandOptions {
  mode: SandMode;
  seed?: number;
  /** mortar joints / grooves of the texture under the decal (w·h bytes or a predicate): blood follows and soaks */
  mortar?: Uint8Array | MaskFn;
  /** cells that are solid from the start (floor: the footprint of the map's walls, so pools stop at them);
   * evaluated per 16 x 16 chunk the first time it wakes, like `mortar` */
  solid?: MaskFn;
  /** floor: downhill direction (liquid creeps this way); length ~1 = a gentle fall */
  slope?: readonly [number, number];
  /** floor: a drain that attracts and swallows liquid */
  drain?: { x: number; y: number; radius?: number };
  /** wall: liquid reaching the bottom row leaves the grid and is counted in `spill[x]` (the owner pours it on the
   * floor) instead of gathering at the foot */
  openBottom?: boolean;
}

export interface DepositOptions {
  /** impact direction in grid cells (any length): the splat stretches and throws satellites this way */
  vx?: number;
  vy?: number;
  /** no splat stain, just the material (emitters, pours) */
  plain?: boolean;
}

interface Emitter {
  x: number;
  y: number;
  mat: number;
  rate: number;
  left: number;
  acc: number;
  jitter: number;
  from: number;
}

const BL = PAL.blood;
// [stage] -> [rim, dark, mid, light, wet] ramp steps (ART_DIRECTION §8)
const LIQ_TONES: readonly (readonly (readonly number[])[])[] = [
  [
    [2, 4, 5, 6, 7],
    [2, 4, 5, 6, 6],
    [1, 3, 4, 5, 5],
    [1, 2, 3, 3, 3],
  ],
  [
    [1, 2, 3, 4, 6],
    [1, 2, 3, 4, 4],
    [0, 1, 2, 3, 3],
    [0, 1, 2, 2, 2],
  ],
];
// [kind][stage][intensity 1..3]
const STAIN_TONES: readonly (readonly (readonly number[])[])[] = [
  [
    [2, 3, 4],
    [2, 2, 3],
    [1, 2, 2],
  ],
  [
    [1, 2, 3],
    [1, 1, 2],
    [0, 1, 1],
  ],
];

// floor pools: [kind][stage] -> [rim, inner rim, body, deep, gloss, glint]
const FLOOR_TONES: readonly (readonly (readonly number[])[])[] = [
  [
    [2, 3, 4, 5, 6, 7],
    [2, 3, 4, 5, 6, 6],
    [1, 2, 3, 4, 5, 5],
    [1, 2, 2, 3, 3, 3],
  ],
  [
    [1, 2, 3, 3, 4, 6],
    [1, 2, 3, 3, 4, 4],
    [0, 1, 2, 2, 3, 3],
    [0, 1, 1, 2, 2, 2],
  ],
];

const isLiquid = (m: number): boolean => m === BLOOD || m === ICHOR;

export class SandGrid {
  readonly w: number;
  readonly h: number;
  readonly mode: SandMode;
  readonly seed: number;
  /** material id per cell (SAND.*) */
  readonly mat: Uint8Array;
  /** liquid volume / ember life / wax heat / powder tint */
  readonly aux: Uint8Array;
  /** clot age of the cell (0.1 s units) */
  readonly age: Uint8Array;
  /** film left by liquid: bits 0-1 intensity (1 speck, 2 film, 3 soaked), bit 7 = ichor */
  readonly stain: Uint8Array;
  readonly stainAge: Uint8Array;
  /** wall + openBottom: volume that ran off the bottom per column since the owner last cleared it */
  readonly spill: Uint16Array;
  /** per column: the last spill was ichor */
  readonly spillIchor: Uint8Array;
  /** set when `spill` got something (the owner clears it) */
  spilled = false;
  /** number of fixed steps simulated so far */
  steps = 0;

  private readonly stamp: Uint8Array;
  private readonly cw: number;
  private readonly chh: number;
  private awake: Uint8Array;
  private awakeNext: Uint8Array;
  private readonly content: Uint8Array;
  private readonly settled: Uint8Array;
  private readonly dirty: Uint8Array;
  private readonly ready: Uint8Array;
  /** wall: channel preference 0..255; floor: surface-tension threshold (min volume to wet this cell) */
  private readonly field: Uint8Array;
  private readonly groove: Uint8Array;
  /** wall: -1 / 0 / +1, which way this patch of the face leans the flow */
  private readonly lean: Int8Array;
  private readonly terr: Float32Array | undefined;
  private readonly opts: SandOptions;
  private readonly emitters: Emitter[] = [];
  private buf: PixelBuffer | undefined;

  constructor(w: number, h: number, opts: SandOptions) {
    if (!Number.isInteger(w) || !Number.isInteger(h) || w <= 0 || h <= 0) throw new Error(`bad sand grid ${w}x${h}`);
    this.w = w;
    this.h = h;
    this.mode = opts.mode;
    this.seed = (opts.seed ?? 1) >>> 0;
    this.opts = opts;
    const n = w * h;
    this.mat = new Uint8Array(n);
    this.aux = new Uint8Array(n);
    this.age = new Uint8Array(n);
    this.stain = new Uint8Array(n);
    this.stainAge = new Uint8Array(n);
    this.stamp = new Uint8Array(n);
    this.field = new Uint8Array(n);
    this.groove = new Uint8Array(n);
    this.lean = new Int8Array(opts.mode === 'wall' ? n : 0);
    this.terr = opts.mode === 'floor' ? new Float32Array(n) : undefined;
    this.spill = new Uint16Array(w);
    this.spillIchor = new Uint8Array(w);
    this.cw = Math.ceil(w / CH);
    this.chh = Math.ceil(h / CH);
    const nc = this.cw * this.chh;
    this.awake = new Uint8Array(nc);
    this.awakeNext = new Uint8Array(nc);
    this.content = new Uint8Array(nc);
    this.settled = new Uint8Array(nc);
    this.dirty = new Uint8Array(nc);
    this.ready = new Uint8Array(nc);
  }

  // ---- access -------------------------------------------------------------------------------------------------

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }

  get(x: number, y: number): SandMaterial {
    return this.inBounds(x, y) ? NAMES[this.mat[y * this.w + x]!]! : 'wall';
  }

  /** Volume of liquid at a cell (0 if none). */
  volume(x: number, y: number): number {
    if (!this.inBounds(x, y)) return 0;
    const i = y * this.w + x;
    return isLiquid(this.mat[i]!) ? this.aux[i]! : 0;
  }

  /** Stain intensity 0..3 at a cell. */
  stainAt(x: number, y: number): number {
    return this.inBounds(x, y) ? this.stain[y * this.w + x]! & 3 : 0;
  }

  /** Put a material into a cell (replaces what is there). `aux`: volume for liquids, life for embers, heat for wax. */
  set(x: number, y: number, m: SandMaterial, aux?: number): void {
    x |= 0;
    y |= 0;
    if (!this.inBounds(x, y)) return;
    const i = y * this.w + x;
    const id = SAND[m];
    this.mat[i] = id;
    this.aux[i] = aux ?? (isLiquid(id) ? 1 : id === EMBER ? 90 : id === WAX ? 160 : hash3(i, 5, this.seed) & 3);
    this.age[i] = 0;
    this.poke(x, y);
  }

  /** Fill a rectangle with a material (static ledges, floors of a side-view demo). */
  fillRect(x: number, y: number, w: number, h: number, m: SandMaterial): void {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.set(i, j, m);
  }

  /** Mark a film / stain (no liquid): mist, smears. */
  addStain(x: number, y: number, intensity: number, ichor = false): void {
    x |= 0;
    y |= 0;
    if (!this.inBounds(x, y)) return;
    const i = y * this.w + x;
    if (this.mat[i]! >= STONE) return;
    const old = this.stain[i]!;
    const v = Math.max(old & 3, Math.min(3, Math.max(1, intensity | 0)));
    this.stain[i] = v | (ichor || (old & STAIN_ICHOR && old & 3) ? STAIN_ICHOR : 0);
    this.stainAge[i] = 0;
    this.touch(x, y);
  }

  /** Total liquid volume on the grid (tests, pool growth). */
  totalVolume(): number {
    let s = 0;
    for (let i = 0; i < this.mat.length; i++) if (isLiquid(this.mat[i]!)) s += this.aux[i]!;
    return s;
  }

  count(m: SandMaterial): number {
    const id = SAND[m];
    let s = 0;
    for (let i = 0; i < this.mat.length; i++) if (this.mat[i] === id) s++;
    return s;
  }

  /** Cells carrying a stain. */
  stainCount(): number {
    let s = 0;
    for (let i = 0; i < this.stain.length; i++) if (this.stain[i]! & 3) s++;
    return s;
  }

  /** Order-independent digest of the whole state (determinism tests, caches). */
  digest(): number {
    let h = 0x811c9dc5 ^ this.steps;
    const mix = (a: Uint8Array) => {
      for (let i = 0; i < a.length; i++) {
        const v = a[i]!;
        if (v) h = Math.imul(h ^ (v + i * 31), 0x01000193);
      }
    };
    mix(this.mat);
    mix(this.aux);
    mix(this.age);
    mix(this.stain);
    return h >>> 0;
  }

  /** True while anything can still move (liquid not dried, falling powder, live embers, emitters). */
  get active(): boolean {
    if (this.emitters.length) return true;
    for (let c = 0; c < this.awakeNext.length; c++) if (this.awakeNext[c]) return true;
    return false;
  }

  // ---- adding matter ------------------------------------------------------------------------------------------

  /**
   * A blob of material lands at (x, y). Liquids: `amount` = volume units (a droplet is 3-8, a gush 20+); the impact
   * leaves an irregular splat stain with satellites thrown along (vx, vy), then the liquid runs (wall) or spreads
   * (floor). Powders, wax, embers: `amount` cells scattered around the point.
   */
  deposit(x: number, y: number, m: SandMaterial, amount: number, o: DepositOptions = {}): void {
    x = Math.round(x);
    y = Math.round(y);
    const id = SAND[m];
    if (id === EMPTY || amount <= 0) return;
    const key = hash3(x + y * this.w, this.steps + 0x5a17, this.seed);
    if (!isLiquid(id)) {
      const n = Math.max(1, Math.round(amount));
      for (let k = 0; k < n; k++) {
        const hk = hash3(key, k, 77);
        const r = k === 0 ? 0 : 1 + ((hk >>> 8) % Math.max(1, Math.ceil(Math.sqrt(n))));
        const a = ((hk & 255) / 255) * Math.PI * 2;
        const px = Math.round(x + Math.cos(a) * r);
        const py = Math.round(y + Math.sin(a) * r);
        if (!this.inBounds(px, py)) continue;
        const i = py * this.w + px;
        if (this.mat[i] !== EMPTY) continue;
        this.mat[i] = id;
        this.aux[i] = id === EMBER ? 50 + (hk >>> 16) % 70 : id === WAX ? 110 + (hk >>> 16) % 90 : (hk >>> 16) & 3;
        this.age[i] = 0;
        this.poke(px, py);
      }
      return;
    }
    const ichor = id === ICHOR;
    if (!o.plain) this.splat(x, y, amount, ichor, o.vx ?? 0, o.vy ?? 0, key);
    amount = Math.round(amount);
    if (this.mode === 'wall' && amount > WALL_GUSH) {
      // a gush does not sit on the wall as a slab: it keeps welling from the wound of the splat as one stream
      this.emitters.push({ x, y, mat: id, rate: 0.7, left: amount - WALL_GUSH, acc: 0, jitter: 0, from: this.steps });
      amount = WALL_GUSH;
    }
    this.pour(x, y, id, amount);
  }

  /** A source that keeps adding material: `rate` units per step until `total` is spent (a corpse bleeding out, a
   * dripping candle, a brazier shedding embers). */
  addEmitter(e: { x: number; y: number; mat: SandMaterial; rate: number; total: number; jitter?: number; delaySteps?: number }): void {
    this.emitters.push({ x: e.x, y: e.y, mat: SAND[e.mat], rate: e.rate, left: e.total, acc: 0, jitter: e.jitter ?? 0, from: this.steps + (e.delaySteps ?? 0) });
  }

  private splat(x: number, y: number, amount: number, ichor: boolean, vx: number, vy: number, key: number): void {
    const r = Math.min(3.6, 0.35 + Math.sqrt(amount) * 0.45);
    const sp = Math.hypot(vx, vy);
    const ux = sp > 1e-6 ? vx / sp : 0;
    const uy = sp > 1e-6 ? vy / sp : 0;
    const stretch = sp > 1e-6 ? 1 + Math.min(1.6, sp * 0.8) : 1;
    const R = Math.ceil(r * stretch) + 1;
    for (let dy = -R; dy <= R; dy++) {
      for (let dx = -R; dx <= R; dx++) {
        // along / across the impact direction
        const al = dx * ux + dy * uy;
        const ac = -dx * uy + dy * ux;
        const d = Math.hypot(al / (al > 0 ? stretch : 1), ac) / r + (valueNoise2((x + dx) / 1.7, (y + dy) / 1.7, key & 0xffff) - 0.5) * 0.7;
        if (d > 1) continue;
        this.addStain(x + dx, y + dy, d < 0.45 ? 3 : 2, ichor);
      }
    }
    // a glancing drop skids: a thin tail ahead of the blot
    if (sp > 0.5 && amount >= 3) {
      const tail = Math.round(Math.min(7, sp * 2.2 + (key & 1)));
      for (let k = 1; k <= tail; k++) this.addStain(Math.round(x + ux * (r * stretch * 0.8 + k)), Math.round(y + uy * (r * stretch * 0.8 + k)), k * 2 <= tail ? 2 : 1, ichor);
    }
    // satellites: specks thrown further along the direction (or all around for a straight-on hit)
    const sats = Math.min(12, Math.max(0, Math.round(amount * 0.7 - 1.2)));
    for (let k = 0; k < sats; k++) {
      const hk = hash3(key, k, 0x51);
      const f1 = (hk & 1023) / 1023;
      const f2 = ((hk >>> 10) & 1023) / 1023;
      const dist = r * (1.3 + f1 * 2.6) * (sp > 1e-6 ? stretch : 1);
      let ax: number;
      let ay: number;
      if (sp > 1e-6) {
        const a = (f2 - 0.5) * 1.5;
        ax = ux * Math.cos(a) - uy * Math.sin(a);
        ay = ux * Math.sin(a) + uy * Math.cos(a);
      } else {
        ax = Math.cos(f2 * Math.PI * 2);
        ay = Math.sin(f2 * Math.PI * 2);
      }
      const px = Math.round(x + ax * dist);
      const py = Math.round(y + ay * dist);
      this.addStain(px, py, f1 < 0.4 ? 2 : 1, ichor);
      if ((hk >>> 20) & 1 && f1 < 0.6) this.addStain(px + Math.round(ax), py + Math.round(ay), 1, ichor);
    }
  }

  /** Add liquid volume at / around a cell without a splat. */
  private pour(x: number, y: number, id: number, amount: number): void {
    if (amount <= 0) return;
    if (this.mode === 'floor') {
      // the nearest cell that can take it
      for (let r = 0; r <= 3 && amount > 0; r++) {
        for (let dy = -r; dy <= r && amount > 0; dy++) {
          for (let dx = -r; dx <= r && amount > 0; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
            const px = x + dx;
            const py = y + dy;
            if (!this.inBounds(px, py)) continue;
            const i = py * this.w + px;
            const m = this.mat[i]!;
            if (m !== EMPTY && m !== id) continue;
            const room = 255 - (m === id ? this.aux[i]! : 0);
            const t = Math.min(room, amount);
            if (t <= 0) continue;
            this.aux[i] = (m === id ? this.aux[i]! : 0) + t;
            this.mat[i] = id;
            this.age[i] = 0;
            amount -= t;
            this.poke(px, py);
          }
        }
      }
      return;
    }
    // wall: a drop is a bead: stack it up its own column first (one rivulet), then the columns beside it
    for (let k = 0; k < 9 && amount > 0; k++) {
      const dx = k === 0 ? 0 : (k & 1 ? 1 : -1) * ((k + 1) >> 1);
      for (let dy = 0; dy >= -2 && amount > 0; dy--) {
        const px = x + dx;
        const py = y + dy;
        if (!this.inBounds(px, py)) continue;
        const i = py * this.w + px;
        const m = this.mat[i]!;
        if (m !== EMPTY && m !== id) continue;
        const have = m === id ? this.aux[i]! : 0;
        const t = Math.min(CAP_WALL - have, amount);
        if (t <= 0) continue;
        this.aux[i] = have + t;
        this.mat[i] = id;
        this.age[i] = 0;
        amount -= t;
        this.poke(px, py);
      }
    }
  }

  // ---- chunks -------------------------------------------------------------------------------------------------

  private chunkOf(x: number, y: number): number {
    return (y >> 4) * this.cw + (x >> 4);
  }

  /** Something changed at (x, y): redraw its chunk and let it age. */
  private touch(x: number, y: number): void {
    const c = this.chunkOf(x, y);
    this.dirty[c] = 1;
    this.content[c] = 1;
    this.settled[c] = 0;
  }

  /** Something changed at (x, y) that may move: also wake the chunk and the neighbours it touches. */
  private poke(x: number, y: number): void {
    this.touch(x, y);
    const x0 = Math.max(0, x - 1) >> 4;
    const x1 = Math.min(this.w - 1, x + 1) >> 4;
    const y0 = Math.max(0, y - 1) >> 4;
    const y1 = Math.min(this.h - 1, y + 1) >> 4;
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) this.awakeNext[cy * this.cw + cx] = 1;
  }

  /** Static per-cell fields of a chunk (computed the first time the chunk wakes). */
  private prepare(c: number): void {
    if (this.ready[c]) return;
    this.ready[c] = 1;
    const cx = c % this.cw;
    const cy = (c / this.cw) | 0;
    const { mortar, slope, drain, solid } = this.opts;
    const x1 = Math.min(this.w, cx * CH + CH);
    const y1 = Math.min(this.h, cy * CH + CH);
    for (let y = cy * CH; y < y1; y++) {
      for (let x = cx * CH; x < x1; x++) {
        const i = y * this.w + x;
        const g = mortar ? (typeof mortar === 'function' ? (mortar(x, y) ? 1 : 0) : mortar[i]! ? 1 : 0) : 0;
        this.groove[i] = g;
        if (solid && solid(x, y)) {
          this.mat[i] = SAND.wall;
          this.aux[i] = 0;
          this.stain[i] = 0;
        }
        if (this.terr) {
          this.field[i] = g ? 2 : 2 + Math.floor(fbm2(x / 7, y / 7, this.seed + 7, 2) * 3.7);
          let t = (fbm2(x / 11, y / 11, this.seed + 3, 2) - 0.5) * 3.2 - g * 2.5;
          if (slope) t -= (x * slope[0] + y * slope[1]) * 0.05;
          if (drain) {
            const r = drain.radius ?? 24;
            const d = Math.hypot(x - drain.x, y - drain.y);
            if (d < r) t -= 3.5 * (1 - d / r);
          }
          this.terr[i] = t;
        } else {
          this.field[i] = Math.floor(valueNoise2(x / 2.6, y / 7, this.seed + 11) * 255);
          const ln = valueNoise2(x / 13, y / 8, this.seed + 17);
          this.lean[i] = ln < 0.3 ? -1 : ln > 0.7 ? 1 : 0;
        }
      }
    }
  }

  // ---- stepping -----------------------------------------------------------------------------------------------

  /** Advance `n` fixed steps (1/60 s each). */
  step(n = 1): this {
    for (let k = 0; k < n; k++) this.step1();
    return this;
  }

  /** Step until the grid has simulated `tMs` (never backwards). */
  stepTo(tMs: number): this {
    const target = Math.floor((tMs * SAND_HZ) / 1000);
    while (this.steps < target) this.step1();
    return this;
  }

  private step1(): void {
    const s = ++this.steps;
    if (this.emitters.length) this.runEmitters(s);
    const cur = this.awakeNext;
    this.awakeNext = this.awake.fill(0);
    this.awake = cur;
    const { w, cw, chh } = this;
    const stampV = s & 255;
    const wall = this.mode === 'wall';
    const flip = (s & 1) === 1;
    for (let cyi = 0; cyi < chh; cyi++) {
      // wall: bottom-up so a falling cell moves once per step; floor: alternate to avoid a directional bias
      const cy = wall || flip ? chh - 1 - cyi : cyi;
      let any = false;
      for (let cx = 0; cx < cw; cx++) {
        if (cur[cy * cw + cx]) {
          any = true;
          this.prepare(cy * cw + cx);
        }
      }
      if (!any) continue;
      const yTop = cy * CH;
      const yBot = Math.min(this.h, yTop + CH) - 1;
      for (let yi = 0; yi <= yBot - yTop; yi++) {
        const y = wall || flip ? yBot - yi : yTop + yi;
        const ltr = ((s + y) & 1) === 0;
        for (let cxi = 0; cxi < cw; cxi++) {
          const cx = ltr ? cxi : cw - 1 - cxi;
          if (!cur[cy * cw + cx]) continue;
          const xa = cx * CH;
          const xb = Math.min(w, xa + CH) - 1;
          for (let xi = 0; xi <= xb - xa; xi++) {
            const x = ltr ? xa + xi : xb - xi;
            const i = y * w + x;
            const m = this.mat[i]!;
            if (m === EMPTY || m >= STONE) continue;
            if (this.stamp[i] === stampV) continue;
            if (m === BLOOD || m === ICHOR) {
              if (wall) this.wallLiquid(x, y, i, m, s);
              else this.floorLiquid(x, y, i, m, s);
            } else if (m === EMBER) this.ember(x, y, i, s);
            else if (m === WAX) this.wax(x, y, i, s);
            else if (wall) this.powder(x, y, i, m, s);
          }
        }
      }
    }
    if (s % AGE_TICK === 0) this.ageTick(s);
  }

  private runEmitters(s: number): void {
    for (let k = this.emitters.length - 1; k >= 0; k--) {
      const e = this.emitters[k]!;
      if (s < e.from) continue;
      e.acc += Math.min(e.rate, e.left);
      const n = Math.floor(e.acc);
      if (n > 0) {
        e.acc -= n;
        e.left -= n;
        const hk = hash3(k + 1, s, this.seed ^ 0xe117);
        const jx = e.jitter ? Math.round((((hk & 1023) / 1023) * 2 - 1) * e.jitter) : 0;
        const jy = e.jitter ? Math.round(((((hk >>> 10) & 1023) / 1023) * 2 - 1) * e.jitter) : 0;
        if (isLiquid(e.mat)) this.pour(Math.round(e.x) + jx, Math.round(e.y) + jy, e.mat, n);
        else this.deposit(e.x + jx, e.y + jy, NAMES[e.mat]!, n, { plain: true });
      }
      if (e.left <= 0) this.emitters.splice(k, 1);
    }
  }

  /** Move the liquid cell i to the empty cell t, leaving a film; a dry destination costs volume now and then. */
  private run(i: number, t: number, x: number, y: number, tx: number, ty: number, m: number, s: number, r: number): void {
    let v = this.aux[i]!;
    const ich = m === ICHOR ? STAIN_ICHOR : 0;
    const dry = (this.stain[t]! & 3) === 0;
    this.mat[i] = EMPTY;
    this.aux[i] = 0;
    // first pass: a thin dark film; a track that is wetted again (or lies in a joint) soaks to a full stream
    const had = this.stain[i]! & 3;
    this.stain[i] = Math.max(had, had >= 2 || this.groove[i] ? 3 : 2) | ich;
    this.stainAge[i] = 0;
    if (dry && ((r >>> 8) & 1023) < 1024 / FILM_LEN) v--;
    if (v <= 0) {
      // the bead is spent: its tip stays as a film
      this.stain[t] = Math.max(this.stain[t]! & 3, 2) | ich;
      this.stainAge[t] = 0;
    } else {
      this.mat[t] = m;
      this.aux[t] = v;
      this.age[t] = this.age[i]!;
      this.stamp[t] = s & 255;
    }
    this.poke(x, y);
    this.poke(tx, ty);
  }

  private wallLiquid(x: number, y: number, i: number, m: number, s: number): void {
    const a = this.age[i]!;
    if (a >= FREEZE) return;
    this.awakeNext[this.chunkOf(x, y)] = 1;
    const { w, h } = this;
    let v = this.aux[i]!;
    const r = hash3(i, s, this.seed);
    const r1 = (r & 0xffff) / 65536;
    const clot = (a <= SAND_AGE.clotted ? 1 : 1 - (a - SAND_AGE.clotted) / (FREEZE - SAND_AGE.clotted)) * (m === ICHOR ? 0.6 : 1);
    if (y === h - 1) {
      if (this.opts.openBottom) {
        if (r1 < 0.5 * clot) {
          this.spill[x] = Math.min(65535, this.spill[x]! + v);
          this.spillIchor[x] = m === ICHOR ? 1 : 0;
          this.spilled = true;
          this.mat[i] = EMPTY;
          this.aux[i] = 0;
          this.stain[i] = 3 | (m === ICHOR ? STAIN_ICHOR : 0);
          this.stainAge[i] = 0;
          this.poke(x, y);
        }
      } else this.sideways(x, y, i, m, v, r, clot);
      return;
    }
    const b = i + w;
    const mb = this.mat[b]!;
    if (mb === EMPTY) {
      const wet = (this.stain[b]! & 3) >= 2;
      // surface tension: a small drop on dry stone just sits there; a heavy bead, or any bead on a wet track, runs
      const p = (wet ? 0.92 * (0.5 + 0.125 * v) : DRY_RUN[Math.min(4, v)]!) * clot;
      if (r1 >= p) return;
      const g = this.groove;
      // in a bed joint: run along the groove for a bit before dripping off its lip
      if (g[i] && !g[b] && v >= 2 && ((r >>> 18) & 7) < 2) {
        const dir = hash3(y, x >> 3, this.seed + 91) & 1 ? 1 : -1;
        for (const d of [dir, -dir]) {
          const nx = x + d;
          if (nx < 0 || nx >= w) continue;
          const j = i + d;
          if (this.mat[j] === EMPTY && g[j]) {
            this.run(i, j, x, y, nx, y, m, s, r);
            return;
          }
        }
      }
      let t = b;
      let tx = x;
      let best = 1 + (this.field[b]! / 255) * MEANDER + (wet ? 1.7 : 0) + (g[b] ? 0.6 : 0);
      // the face is not flat: patches of it lean the flow left or right for a while
      const lean = this.lean[b]!;
      for (let d = -1; d <= 1; d += 2) {
        const nx = x + d;
        if (nx < 0 || nx >= w) continue;
        const j = b + d;
        if (this.mat[j] !== EMPTY || this.mat[i + d]! >= CHIP) continue;
        const sc = (lean === d && ((r >>> 28) & 7) < 3 ? 1.25 : 0.25) + (this.field[j]! / 255) * MEANDER + ((this.stain[j]! & 3) >= 2 ? 0.7 : 0) + (g[j] ? 0.6 : 0) + ((r >>> (d < 0 ? 21 : 24)) & 7) * 0.02;
        if (sc > best) {
          best = sc;
          t = j;
          tx = nx;
        }
      }
      this.run(i, t, x, y, tx, y + 1, m, s, r);
      return;
    }
    if (mb === m) {
      const room = CAP_WALL - this.aux[b]!;
      if (room > 0 && this.age[b]! < FREEZE) {
        const tr = Math.min(room, v);
        this.aux[b] = this.aux[b]! + tr;
        if (a < this.age[b]!) this.age[b] = a;
        v -= tr;
        this.touch(x, y + 1);
        if (v <= 0) {
          this.mat[i] = EMPTY;
          this.aux[i] = 0;
          this.stain[i] = Math.max(this.stain[i]! & 3, 2) | (m === ICHOR ? STAIN_ICHOR : 0);
          this.stainAge[i] = 0;
          this.poke(x, y);
          return;
        }
        this.aux[i] = v;
        this.touch(x, y);
      }
    }
    this.sideways(x, y, i, m, v, r, clot);
  }

  /** A supported wall-mode liquid cell levels out sideways (limited flow; blood is thick: a shallow cell stays put). */
  private sideways(x: number, y: number, i: number, m: number, v: number, r: number, clot: number): void {
    if (v < 3) return;
    if (((r >>> 16) & 255) / 256 >= 0.55 * clot) return;
    const first = (r >>> 27) & 1 ? 1 : -1;
    for (const d of [first, -first]) {
      const nx = x + d;
      if (nx < 0 || nx >= this.w) continue;
      const j = i + d;
      const mj = this.mat[j]!;
      if (mj === EMPTY) {
        const half = v >> 1;
        this.mat[j] = m;
        this.aux[j] = half;
        this.age[j] = this.age[i]!;
        this.stamp[j] = this.steps & 255;
        this.aux[i] = v - half;
        this.poke(x, y);
        this.poke(nx, y);
        return;
      }
      if (mj === m && this.aux[j]! + 1 < v && this.age[j]! < FREEZE) {
        this.aux[j] = this.aux[j]! + 1;
        this.aux[i] = v - 1;
        this.touch(x, y);
        this.touch(nx, y);
        return;
      }
    }
  }

  private floorLiquid(x: number, y: number, i: number, m: number, s: number): void {
    const a = this.age[i]!;
    if (a >= FREEZE) return;
    this.awakeNext[this.chunkOf(x, y)] = 1;
    const terr = this.terr!;
    const { w, h } = this;
    let v = this.aux[i]!;
    const r = hash3(i, s, this.seed);
    const clot = (a <= SAND_AGE.clotted ? 1 : 1 - (a - SAND_AGE.clotted) / (FREEZE - SAND_AGE.clotted)) * (m === ICHOR ? 0.6 : 1);
    if ((r & 255) / 256 >= clot) return;
    const drain = this.opts.drain;
    if (drain && Math.abs(x - drain.x) < 2 && Math.abs(y - drain.y) < 2) {
      v--;
      this.stain[i] = 3 | (m === ICHOR ? STAIN_ICHOR : 0);
      this.stainAge[i] = 0;
      if (v <= 0) {
        this.mat[i] = EMPTY;
        this.aux[i] = 0;
        this.poke(x, y);
        return;
      }
      this.aux[i] = v;
      this.touch(x, y);
    }
    if (v < 2) {
      // a film: it soaks into mortar quickly, dries on the slab slowly, and leaves its stain
      const p = this.groove[i] ? 45 : 400;
      if (((r >>> 8) & 0xffff) % p === 0) {
        this.mat[i] = EMPTY;
        this.aux[i] = 0;
        this.stain[i] = (this.groove[i] ? 3 : 2) | (m === ICHOR ? STAIN_ICHOR : 0);
        this.stainAge[i] = 0;
        this.poke(x, y);
      }
      return;
    }
    // pour into every clearly lower neighbour (limited flow per step), starting at a random one
    const start = (r >>> 24) & 7;
    let moved = false;
    for (let k = 0; k < 8 && v >= 2; k++) {
      const q = (start + k) & 7;
      const nx = x + NX[q]!;
      const ny = y + NY[q]!;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const j = ny * w + nx;
      const cj = this.chunkOf(nx, ny);
      if (!this.ready[cj]) this.prepare(cj);
      const mj = this.mat[j]!;
      const L = v + terr[i]!;
      let Lj: number;
      if (mj === EMPTY) {
        // surface tension: dry stone only wets under enough head (less where it is already stained)
        // (less where it is already stained, and a concave gap in the rim closes easily)
        const wick = this.groove[i]! && this.groove[j]!; // a joint draws blood along itself
        let need = wick ? 1 : this.field[j]! - ((this.stain[j]! & 3) >= 2 ? 1 : 0);
        if (v < need) {
          let around = 0;
          for (let e = 0; e < 8; e++) {
            const ex = nx + NX[e]!;
            const ey = ny + NY[e]!;
            if (ex >= 0 && ey >= 0 && ex < w && ey < h && this.mat[ey * w + ex] === m) around++;
          }
          need -= Math.max(0, around - 2);
          if (v < need) continue;
        }
        Lj = terr[j]! + 0.8 + (q & 1 ? 0.6 : 0);
      } else if (mj === m) {
        if (this.age[j]! >= FREEZE) continue;
        Lj = this.aux[j]! + terr[j]! + (q & 1 ? 0.3 : 0);
      } else continue;
      const d = L - Lj;
      // a clear head pours; a slight one only seeps now and then (so the pool levels instead of standing as a cone)
      if (d < 0.9 || (d < 2 && !(this.groove[i]! && this.groove[j]!) && ((r >>> (8 + k * 2)) & 3) !== 0)) continue;
      const t = Math.max(1, Math.min(FLOW, v - 1, Math.floor(d / 2)));
      if (mj === EMPTY) {
        this.mat[j] = m;
        this.aux[j] = t;
        this.age[j] = a;
      } else {
        this.aux[j] = Math.min(255, this.aux[j]! + t);
        if (a < this.age[j]!) this.age[j] = a;
      }
      v -= t;
      moved = true;
      this.poke(nx, ny);
    }
    if (moved) {
      this.aux[i] = v;
      this.poke(x, y);
    }
  }

  private powder(x: number, y: number, i: number, m: number, s: number): void {
    const { w, h } = this;
    if (y === h - 1) return;
    const b = i + w;
    const mb = this.mat[b]!;
    const r = hash3(i, s, this.seed + 3);
    if (mb === EMPTY) {
      // dust flutters, chips drop
      let t = b;
      let tx = x;
      if (m === DUST) {
        if ((r & 7) === 0) {
          this.awakeNext[this.chunkOf(x, y)] = 1;
          return;
        }
        const d = (r >>> 3) % 5 === 0 ? ((r >>> 8) & 1 ? 1 : -1) : 0;
        if (d && x + d >= 0 && x + d < w && this.mat[b + d] === EMPTY && this.mat[i + d] === EMPTY) {
          t = b + d;
          tx = x + d;
        }
      }
      this.swap(i, t, s);
      this.poke(x, y);
      this.poke(tx, y + 1);
      return;
    }
    if (isLiquid(mb)) {
      // sinks through blood slowly
      this.awakeNext[this.chunkOf(x, y)] = 1;
      if ((r & 15) < 3) {
        this.swap(i, b, s);
        this.poke(x, y);
        this.poke(x, y + 1);
      }
      return;
    }
    // resting on something: slide off if steeper than the angle of repose (dust 45 deg, chips ~63 deg)
    const first = r & 1 ? 1 : -1;
    for (const d of [first, -first]) {
      const nx = x + d;
      if (nx < 0 || nx >= w) continue;
      if (this.mat[i + d] !== EMPTY || this.mat[b + d] !== EMPTY) continue;
      if (m === CHIP && (y + 2 >= h || this.mat[b + w + d] !== EMPTY)) continue;
      this.swap(i, b + d, s);
      this.poke(x, y);
      this.poke(nx, y + 1);
      return;
    }
  }

  private swap(i: number, t: number, s: number): void {
    const m = this.mat[t]!;
    const a = this.aux[t]!;
    const g = this.age[t]!;
    this.mat[t] = this.mat[i]!;
    this.aux[t] = this.aux[i]!;
    this.age[t] = this.age[i]!;
    this.mat[i] = m;
    this.aux[i] = a;
    this.age[i] = g;
    this.stamp[t] = s & 255;
    if (m !== EMPTY) this.stamp[i] = s & 255;
  }

  private ember(x: number, y: number, i: number, s: number): void {
    const c = this.chunkOf(x, y);
    this.awakeNext[c] = 1;
    this.dirty[c] = 1;
    const life = this.aux[i]! - 1;
    if (life <= 0) {
      this.mat[i] = EMPTY;
      this.aux[i] = 0;
      this.poke(x, y);
      return;
    }
    this.aux[i] = life;
    const r = hash3(i, s, this.seed + 5);
    if ((r & 3) === 0) return;
    const d = ((r >>> 2) % 3) - 1;
    let nx = x + d;
    let ny = y;
    if (this.mode === 'wall') ny = y - 1;
    else ny = y + (((r >>> 6) % 3) - 1);
    if (nx < 0 || nx >= this.w) nx = x;
    if (ny < 0 || ny >= this.h) {
      if (this.mode === 'wall') {
        this.mat[i] = EMPTY;
        this.aux[i] = 0;
        this.poke(x, y);
      }
      return;
    }
    const j = ny * this.w + nx;
    if (j === i || this.mat[j] !== EMPTY) return;
    this.swap(i, j, s);
    this.poke(x, y);
    this.poke(nx, ny);
  }

  private wax(x: number, y: number, i: number, s: number): void {
    const heat = this.aux[i]!;
    if (heat === 0) return; // solid
    const c = this.chunkOf(x, y);
    this.awakeNext[c] = 1;
    this.aux[i] = heat - 1;
    if (heat - 1 === 0 || heat % 40 === 0) this.dirty[c] = 1;
    const r = hash3(i, s, this.seed + 9);
    if ((r & 15) > 3) return; // viscous
    const { w, h } = this;
    if (this.mode === 'wall') {
      if (y === h - 1) return;
      const b = i + w;
      if (this.mat[b] === EMPTY) {
        this.swap(i, b, s);
        this.poke(x, y);
        this.poke(x, y + 1);
        return;
      }
      const d = (r >>> 4) & 1 ? 1 : -1;
      const nx = x + d;
      if (nx < 0 || nx >= w) return;
      // creep off a ledge or level out while still hot
      if (this.mat[i + d] === EMPTY && (this.mat[b + d] === EMPTY || heat > 60)) {
        this.swap(i, this.mat[b + d] === EMPTY ? b + d : i + d, s);
        this.poke(x, y);
        this.poke(nx, y + 1);
      }
      return;
    }
    // floor: hot wax under pressure (wax around it) creeps outward
    let around = 0;
    for (let q = 0; q < 8; q++) {
      const nx = x + NX[q]!;
      const ny = y + NY[q]!;
      if (nx >= 0 && ny >= 0 && nx < w && ny < h && this.mat[ny * w + nx] === WAX) around++;
    }
    if (around < 4) return;
    const q = ((r >>> 5) & 3) * 2;
    const nx = x + NX[q]!;
    const ny = y + NY[q]!;
    if (nx < 0 || ny < 0 || nx >= w || ny >= h) return;
    const j = ny * w + nx;
    if (this.mat[j] !== EMPTY) return;
    this.swap(i, j, s);
    this.poke(x, y);
    this.poke(nx, ny);
  }

  /** Every 0.1 s: liquids clot, films dry. Chunks whose colours can no longer change are skipped. */
  private ageTick(s: number): void {
    const even = ((s / AGE_TICK) & 1) === 0;
    const { w, cw } = this;
    for (let c = 0; c < this.content.length; c++) {
      if (!this.content[c] || this.settled[c]) continue;
      const cx = c % cw;
      const cy = (c / cw) | 0;
      const x1 = Math.min(w, cx * CH + CH);
      const y1 = Math.min(this.h, cy * CH + CH);
      let changing = false;
      let redraw = false;
      for (let y = cy * CH; y < y1; y++) {
        for (let x = cx * CH; x < x1; x++) {
          const i = y * w + x;
          const m = this.mat[i]!;
          if (isLiquid(m)) {
            const a = this.age[i]!;
            if (a < 255) {
              changing = true;
              if (even || this.aux[i]! < 3) {
                const n = a + 1;
                this.age[i] = n;
                if (n === SAND_AGE.tacky || n === SAND_AGE.clotted || n === SAND_AGE.dried) redraw = true;
              }
            }
          } else if (m === EMBER || (m === WAX && this.aux[i]! > 0)) changing = true;
          if (this.stain[i]! & 3) {
            const a = this.stainAge[i]!;
            if (a <= STAIN_AGE.dried) {
              changing = true;
              this.stainAge[i] = a + 1;
              if (a + 1 === STAIN_AGE.clotted || a + 1 === STAIN_AGE.dried) redraw = true;
            }
          }
        }
      }
      if (redraw) this.dirty[c] = 1;
      if (!changing) this.settled[c] = 1;
    }
  }

  // ---- rendering ----------------------------------------------------------------------------------------------

  /**
   * The decal image: one palette colour per cell, alpha 0 where there is nothing (static stone / wall cells are
   * transparent too: the texture under the decal shows). The buffer is owned by the grid and updated incrementally
   * (dirty chunks only); pass `full` to force a complete redraw.
   */
  render(full = false): PixelBuffer {
    const first = !this.buf;
    const buf = (this.buf ??= new PixelBuffer(this.w, this.h));
    const { cw } = this;
    for (let c = 0; c < this.dirty.length; c++) {
      if (!(this.dirty[c] || full || first)) continue;
      this.dirty[c] = 0;
      if (!this.content[c]) continue;
      const cx = c % cw;
      const cy = (c / cw) | 0;
      const x1 = Math.min(this.w, cx * CH + CH);
      const y1 = Math.min(this.h, cy * CH + CH);
      for (let y = cy * CH; y < y1; y++) for (let x = cx * CH; x < x1; x++) buf.data[y * this.w + x] = this.colorAt(x, y);
    }
    return buf;
  }

  /** Colour of one cell right now (0 = transparent). */
  colorAt(x: number, y: number): number {
    const { w, h } = this;
    const i = y * w + x;
    const m = this.mat[i]!;
    if (m === EMPTY) {
      const st = this.stain[i]!;
      if (!(st & 3)) return 0;
      const a = this.stainAge[i]!;
      const stage = a >= STAIN_AGE.dried ? 2 : a >= STAIN_AGE.clotted ? 1 : 0;
      return BL[STAIN_TONES[st & STAIN_ICHOR ? 1 : 0]![stage]![(st & 3) - 1]!]!;
    }
    if (m === BLOOD || m === ICHOR) {
      const a = this.age[i]!;
      const stage = a >= SAND_AGE.dried ? 3 : a >= SAND_AGE.clotted ? 2 : a >= SAND_AGE.tacky ? 1 : 0;
      const tn = LIQ_TONES[m === ICHOR ? 1 : 0]![stage]!;
      const v = this.aux[i]!;
      const liq = (j: number): boolean => this.mat[j] === m;
      if (this.mode === 'wall') {
        const mbelow = y + 1 < h ? this.mat[i + w]! : STONE;
        const supported = mbelow !== EMPTY;
        const up = y > 0 && liq(i - w);
        if (!supported) {
          // the wet head of a bead
          if (v >= 4) return BL[tn[4]!]!;
          return BL[tn[v >= 2 ? 3 : 2]!]!;
        }
        if (!up) {
          // surface of gathered blood: light, with a glint here and there
          if (v >= 3 && (x * 5 + y * 3 + (this.seed & 7)) % 7 === 0) return BL[tn[4]!]!;
          return BL[tn[v >= 2 ? 3 : 2]!]!;
        }
        const l = x > 0 && liq(i - 1);
        const r = x + 1 < w && liq(i + 1);
        return BL[tn[l && r ? 2 : 1]!]!;
      }
      // floor: dark rim, body, glossy streaks on the deep part
      const ft = FLOOR_TONES[m === ICHOR ? 1 : 0]![stage]!;
      let edge = 0;
      if (x === 0 || !liq(i - 1)) edge++;
      if (x + 1 >= w || !liq(i + 1)) edge++;
      if (y === 0 || !liq(i - w)) edge++;
      if (y + 1 >= h || !liq(i + w)) edge++;
      if (edge === 4) return BL[ft[v >= 3 ? 3 : 2]!]!; // a lone drop
      if (edge > 0) return BL[ft[v <= 3 ? 0 : 1]!]!;
      if (v <= 2) return BL[ft[1]!]!;
      const gl = valueNoise2(x / 9 + y / 13, (y - x * 0.45) / 2.6, this.seed + 21);
      if (v >= 3) {
        if (gl > 0.88 && v >= 4) return BL[ft[5]!]!;
        if (gl > 0.78) return BL[ft[4]!]!;
      }
      // the deep middle is a step lighter (it catches more light), dithered in
      return BL[ft[v >= 7 + ((x + y) & 1) * 3 ? 3 : 2]!]!;
    }
    const tint = this.aux[i]! & 3;
    switch (m) {
      case CHIP:
        return PAL.bone[3 + tint]!;
      case DUST:
        return PAL.stone[6 + (tint % 3)]!;
      case WAX: {
        const heat = this.aux[i]!;
        if (heat > 80) return PAL.bone[7]!;
        if (heat > 0) return PAL.bone[6]!;
        // solid: lit from the upper left, shadowed where more wax sits up-left of it
        const lit = (x === 0 || this.mat[i - 1] !== WAX) && (y === 0 || this.mat[i - w] !== WAX);
        const shade = (x + 1 >= w || this.mat[i + 1] !== WAX) && (y + 1 >= h || this.mat[i + w] !== WAX);
        return PAL.bone[lit ? 6 : shade ? 3 : 5 - (hash3(i, 1, this.seed) % 5 === 0 ? 1 : 0)]!;
      }
      case EMBER: {
        const life = this.aux[i]!;
        const fl = hash3(i, this.steps >> 2, this.seed) & 3;
        const lv = life > 70 ? 7 : life > 45 ? 6 : life > 25 ? 5 : life > 12 ? 4 : 3;
        return lv <= 3 ? (fl === 0 ? PAL.rust[4]! : PAL.gold[3]!) : PAL.gold[Math.max(3, lv - (fl === 0 ? 1 : 0))]!;
      }
      default:
        return 0;
    }
  }

  /** 1 byte per cell: cells that glow (embers, hot wax is not emissive). For FpTexture-style emissive masks. */
  emissiveMask(): Uint8Array {
    const out = new Uint8Array(this.w * this.h);
    for (let i = 0; i < out.length; i++) if (this.mat[i] === EMBER) out[i] = 1;
    return out;
  }
}

const NX = [1, 1, 0, -1, -1, -1, 0, 1];
const NY = [0, 1, 1, 1, 0, -1, -1, -1];
