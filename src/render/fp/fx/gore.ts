// Gore events (STYLE.md §8, ART_DIRECTION §8): a hit becomes a `goreBurst` (ballistic particles + a decal plan),
// a `GoreWorld` owns the map's decal sand grids, flies the particles, lets them deposit where they land and runs
// the fluids. Everything is a pure function of (seed, events, t): `world.at(tMs)` simulates fixed 60 Hz steps from
// 0 (forward incrementally, from scratch when asked for an earlier time) and caches the last frame.

import type { PixelBuffer } from '../../pixel/buffer';
import { prng } from '../../pixel/prng';
import { TEX, wallKey, type FpDecals, type FpPoint, type FpSprite, type WallSide } from '../types';
import { gibSprite } from './gibs';
import { FX_HZ, ParticleSystem, wallFacePoint, type BloodKind, type FpBillboard, type ParticleSpawn } from './particles';
import { SandGrid, type MaskFn, type SandMaterial } from './sand';

/** GDD §12 / ART_DIRECTION §8: `reduced` = half the droplets, no mist, gibs fade, pools do not grow; `off` = no
 * blood at all (dust puffs and bone chips), severed parts still fly (it is game information). */
export type GoreSetting = 'off' | 'reduced' | 'full';

export interface GoreBurstOptions {
  seed: number;
  /** where the blow landed, world units (x, y on the grid, z above the floor) */
  origin: readonly [number, number, number];
  /** main direction of the spray (need not be normalised); away from the attacker, usually a little up */
  dir: readonly [number, number, number];
  kind: BloodKind;
  /** droplets at gore `full`: ~15 a light hit, ~40 a heavy one, ~90 a decapitation */
  amount: number;
  /** a part comes off: adds the gib, arterial pulses from the stump and a pool that keeps growing */
  severed?: 'head' | 'arm';
  /** the gib billboard from the actors area (default: the fx stand-in from gibs.ts at `gibPxPerUnit`) */
  gibSprite?: FpSprite;
  gibPxPerUnit?: number;
  /** half angle of the spray cone in radians (default 0.55) */
  spread?: number;
  /** launch speed in cells / s (default 2.3) */
  speed?: number;
  /** extra bone chips (default: by kind) */
  chips?: number;
  setting?: GoreSetting;
}

/** Something to put on a decal surface at a time relative to the event. */
export interface DecalPlanItem {
  /** 'floor' in world units (x, y); a wall face in decal texels (u, v) */
  surface: 'floor' | { cx: number; cy: number; side: WallSide };
  x: number;
  y: number;
  material: SandMaterial;
  /** volume units for liquids, cells for powders */
  amount: number;
  /** ms after the event */
  atMs: number;
  /** > 0: poured steadily over this time (a pool that grows); 0: at once */
  durationMs: number;
  /** scatter radius in texels */
  jitter?: number;
}

export interface GoreBurst {
  particles: ParticleSpawn[];
  decals: DecalPlanItem[];
}

const norm = (v: readonly [number, number, number]): [number, number, number] => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

/** The particles and decal plan of one blow. Pure function of its options. */
export function goreBurst(o: GoreBurstOptions): GoreBurst {
  const setting = o.setting ?? 'full';
  const rng = prng(o.seed);
  const [ox, oy, oz] = o.origin;
  const d = norm(o.dir);
  const spread = o.spread ?? 0.55;
  const speed = o.speed ?? 2.3;
  const cone = (axis: readonly [number, number, number], half: number): [number, number, number] => {
    const th = half * Math.sqrt(rng.next());
    const ph = rng.range(0, Math.PI * 2);
    const st = Math.sin(th);
    const ct = Math.cos(th);
    const ax = norm(axis);
    const u: [number, number, number] = Math.abs(ax[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
    const e1 = norm([ax[1] * u[2] - ax[2] * u[1], ax[2] * u[0] - ax[0] * u[2], ax[0] * u[1] - ax[1] * u[0]]);
    const e2: [number, number, number] = [ax[1] * e1[2] - ax[2] * e1[1], ax[2] * e1[0] - ax[0] * e1[2], ax[0] * e1[1] - ax[1] * e1[0]];
    return [
      ax[0] * ct + (e1[0] * Math.cos(ph) + e2[0] * Math.sin(ph)) * st,
      ax[1] * ct + (e1[1] * Math.cos(ph) + e2[1] * Math.sin(ph)) * st,
      ax[2] * ct + (e1[2] * Math.cos(ph) + e2[2] * Math.sin(ph)) * st,
    ];
  };
  const particles: ParticleSpawn[] = [];
  const decals: DecalPlanItem[] = [];
  const blood = o.kind;
  const liquid: SandMaterial = blood === 'undead' ? 'ichor' : 'blood';
  const bleeds = setting !== 'off';
  const nDrops = setting === 'full' ? Math.round(o.amount) : setting === 'reduced' ? Math.round(o.amount / 2) : 0;
  const undead = blood === 'undead';

  // the spray
  for (let i = 0; i < nDrops; i++) {
    const v = cone(d, spread);
    const sp = speed * rng.range(0.3, 1.05);
    const slow = 1 - sp / (speed * 1.05);
    particles.push({
      kind: 'droplet',
      x: ox + rng.jitter(0.02),
      y: oy + rng.jitter(0.02),
      z: oz + rng.jitter(0.02),
      vx: v[0] * sp,
      vy: v[1] * sp,
      vz: v[2] * sp + 0.5,
      blood,
      // most drops are small and stick where they land; a few slow heavy ones run
      amount: rng.chance(0.14 + slow * 0.2) ? rng.int(5, 9) : rng.int(1, 3),
      size: rng.chance(0.3 + slow * 0.3) ? 5.5 : 3.5,
      shade: rng.int(0, 3),
      delayMs: rng.chance(0.25) ? rng.range(0, 90) : 0,
    });
  }

  // arterial pulses from the stump (the living spurt in beats, the dead only dribble)
  if (o.severed && bleeds) {
    const beats = undead ? [0.22] : setting === 'full' ? [0.4, 0.3, 0.2, 0.12] : [0.3, 0.15];
    beats.forEach((share, k) => {
      const n = Math.round(o.amount * share * (setting === 'full' ? 1 : 0.5));
      const t0 = 60 + k * 270;
      const jet = (undead ? 1.2 : 2.9) * (1 - k * 0.17);
      for (let i = 0; i < n; i++) {
        const v = cone([d[0] * 0.35, d[1] * 0.35, 1], 0.2 + k * 0.05);
        const sp = jet * rng.range(0.55, 1);
        particles.push({
          kind: 'droplet',
          x: ox,
          y: oy,
          z: oz,
          vx: v[0] * sp,
          vy: v[1] * sp,
          vz: v[2] * sp,
          blood,
          amount: rng.chance(0.3) ? rng.int(5, 8) : rng.int(2, 3),
          size: rng.chance(0.4) ? 5.5 : 3.5,
          shade: rng.int(1, 3),
          delayMs: t0 + rng.range(0, 110),
        });
      }
    });
  }

  // mist: only at full
  if (setting === 'full') {
    const n = Math.min(12, Math.ceil(o.amount / 6));
    for (let i = 0; i < n; i++) {
      const v = cone(d, spread * 1.2);
      const sp = speed * rng.range(0.25, 0.7);
      particles.push({ kind: 'mist', x: ox, y: oy, z: oz, vx: v[0] * sp, vy: v[1] * sp, vz: v[2] * sp + 0.2, blood, lifeMs: rng.range(260, 420), shade: rng.int(0, 3), delayMs: rng.range(0, 60) });
    }
  }

  // bone chips (skeletons shed them on every hit, the living only when something is cut through)
  const chips = (o.chips ?? 0) + (undead ? Math.ceil(o.amount / 5) : o.severed ? Math.ceil(o.amount / 14) : 0) + (setting === 'off' ? Math.ceil(o.amount / 10) : 0);
  for (let i = 0; i < chips; i++) {
    const v = cone(d, spread * 1.3);
    const sp = speed * rng.range(0.35, 0.95);
    particles.push({ kind: 'chip', x: ox, y: oy, z: oz, vx: v[0] * sp, vy: v[1] * sp, vz: v[2] * sp + 0.9, size: rng.chance(0.4) ? 5 : 3 });
  }

  // dust: undead always puff grave dust; with gore off it replaces the blood
  const dust = (undead ? Math.ceil(o.amount / 6) : 0) + (setting === 'off' ? Math.ceil(o.amount / 3) : 0);
  for (let i = 0; i < dust; i++) {
    const v = cone(d, spread * 1.6);
    const sp = speed * rng.range(0.15, 0.6);
    particles.push({ kind: 'dust', x: ox + rng.jitter(0.03), y: oy + rng.jitter(0.03), z: oz + rng.jitter(0.03), vx: v[0] * sp, vy: v[1] * sp, vz: v[2] * sp + 0.3, lifeMs: rng.range(700, 1300), shade: rng.int(0, 2) });
  }

  // the severed part
  if (o.severed) {
    const sprite = o.gibSprite ?? gibSprite(o.severed, blood, o.gibPxPerUnit ?? 229, !bleeds);
    const sp = speed * (o.severed === 'head' ? 0.62 : 0.5);
    particles.push({
      kind: 'gib',
      x: ox,
      y: oy,
      z: oz + 0.04,
      vx: d[0] * sp + rng.jitter(0.15),
      vy: d[1] * sp + rng.jitter(0.15),
      vz: Math.max(0.2, d[2]) * sp + 2.1,
      sprite,
      spin: (rng.chance(0.5) ? 1 : -1) * rng.range(7, 11),
      blood,
      bleed: bleeds ? (undead ? 5 : 16) : 0,
      fade: setting !== 'full',
    });
  }

  // what stays on the floor under the victim
  if (bleeds) {
    if (setting === 'full') {
      const total = o.amount * (o.severed ? 7 : 2.2) * (undead ? 0.45 : 1);
      decals.push({ surface: 'floor', x: ox, y: oy, material: liquid, amount: Math.round(total), atMs: o.severed ? 500 : 250, durationMs: o.severed ? 6000 : 1500, jitter: 3 });
    } else {
      decals.push({ surface: 'floor', x: ox, y: oy, material: liquid, amount: Math.round(o.amount * 0.5), atMs: 250, durationMs: 0, jitter: 2 });
    }
  } else {
    decals.push({ surface: 'floor', x: ox, y: oy, material: 'dust', amount: Math.ceil(o.amount / 6), atMs: 300, durationMs: 0, jitter: 4 });
  }
  return { particles, decals };
}

// ---- world ----------------------------------------------------------------------------------------------------

export interface GoreWorldOptions {
  setting?: GoreSetting;
  /** mortar joints of the floor textures, in floor decal texels of the whole map (blood soaks in) */
  floorMortar?: MaskFn;
  /** mortar joints of a wall face in its decal texels (rivulets follow them) */
  wallMortar?: (u: number, v: number, cx: number, cy: number, side: WallSide) => boolean | number;
  /** downhill direction of the floor (world x, y) */
  floorSlope?: readonly [number, number];
  /** a floor drain in world units */
  drain?: { x: number; y: number; radius?: number };
}

export interface GoreFrame {
  points: FpPoint[];
  billboards: FpBillboard[];
  decals: FpDecals;
  /** the simulated time of this frame (tMs floored to a 60 Hz step) */
  tMs: number;
}

interface Scheduled {
  step: number;
  burst?: GoreBurst;
  decal?: DecalPlanItem;
}

/** Owns the decals of one map and every gore event on it. */
export class GoreWorld {
  readonly dims: { readonly w: number; readonly h: number };
  readonly isSolid: (cx: number, cy: number) => boolean;
  readonly wallHeight: number;
  readonly seed: number;
  readonly setting: GoreSetting;
  /** steps simulated so far (60 Hz) */
  steps = 0;
  /** the floor decal grid of the whole map (TEX texels per cell) */
  floor!: SandGrid;
  /** wall face grids, created when something first hits the face; key = wallKey(cx, cy, side) */
  walls!: Map<string, SandGrid>;
  particles!: ParticleSystem;

  private readonly opts: GoreWorldOptions;
  private readonly events: { atMs: number; burst?: GoreBurst; decal?: DecalPlanItem }[] = [];
  private queue: Scheduled[] = [];
  private wallFaces: { grid: SandGrid; cx: number; cy: number; side: WallSide; buf?: PixelBuffer }[] = [];
  private decalWalls = new Map<string, PixelBuffer>();
  private stale = false;
  private frame: GoreFrame | undefined;

  constructor(dims: { w: number; h: number }, isSolid: (cx: number, cy: number) => boolean, wallHeight: number, seed: number, opts: GoreWorldOptions = {}) {
    this.dims = { w: dims.w, h: dims.h };
    this.isSolid = (cx, cy) => cx < 0 || cy < 0 || cx >= dims.w || cy >= dims.h || isSolid(cx, cy);
    this.wallHeight = wallHeight;
    this.seed = seed >>> 0;
    this.setting = opts.setting ?? 'full';
    this.opts = opts;
    this.reset();
  }

  /** Schedule a blow at `atMs`. Options are expanded with the world's gore setting. */
  addEvent(atMs: number, burst: GoreBurst | GoreBurstOptions): this {
    const b = 'particles' in burst ? burst : goreBurst({ ...burst, setting: burst.setting ?? this.setting });
    this.events.push({ atMs, burst: b });
    this.invalidate(atMs);
    return this;
  }

  /** Schedule a plain decal (old stains of a room, a dripping candle, a pool under a corpse). */
  addDecal(atMs: number, decal: Omit<DecalPlanItem, 'atMs'> & { atMs?: number }): this {
    this.events.push({ atMs, decal: { ...decal, atMs: 0 } });
    this.invalidate(atMs);
    return this;
  }

  private invalidate(atMs: number): void {
    this.frame = undefined;
    const step = Math.round((atMs * FX_HZ) / 1000);
    if (step < this.steps) this.stale = true;
    else this.schedule(this.events[this.events.length - 1]!);
  }

  private schedule(e: { atMs: number; burst?: GoreBurst; decal?: DecalPlanItem }): void {
    const step = Math.max(0, Math.round((e.atMs * FX_HZ) / 1000));
    if (e.burst) {
      this.queue.push({ step, burst: e.burst });
      for (const d of e.burst.decals) this.queue.push({ step: step + Math.round((d.atMs * FX_HZ) / 1000), decal: d });
    }
    if (e.decal) this.queue.push({ step, decal: e.decal });
  }

  private reset(): void {
    const { w, h } = this.dims;
    const o = this.opts;
    this.steps = 0;
    this.floor = new SandGrid(w * TEX, h * TEX, {
      mode: 'floor',
      seed: this.seed,
      mortar: o.floorMortar,
      // pools stop at the foot of the walls instead of creeping under them into the next room
      solid: (tx, ty) => this.isSolid(Math.floor(tx / TEX), Math.floor(ty / TEX)),
      slope: o.floorSlope,
      drain: o.drain ? { x: o.drain.x * TEX, y: o.drain.y * TEX, radius: (o.drain.radius ?? 0.4) * TEX } : undefined,
    });
    this.walls = new Map();
    this.wallFaces = [];
    this.decalWalls = new Map();
    this.particles = new ParticleSystem(
      {
        isSolid: this.isSolid,
        wallHeight: this.wallHeight,
        depositFloor: (x, y, mat, amount, vx, vy) => this.floor.deposit(x * TEX, y * TEX, mat, amount, { vx: vx * 0.5, vy: vy * 0.5 }),
        depositWall: (cx, cy, side, u, v, mat, amount, vu, vv) => this.wallGrid(cx, cy, side).deposit(u, v, mat, amount, { vx: (vu / TEX) * 0.4, vy: (vv / TEX) * 0.4 }),
      },
      this.seed ^ 0x9041,
    );
    this.queue = [];
    for (const e of this.events) this.schedule(e);
    this.stale = false;
    this.frame = undefined;
  }

  /** The sand grid of a wall face (created on demand). */
  wallGrid(cx: number, cy: number, side: WallSide): SandGrid {
    const key = wallKey(cx, cy, side);
    let g = this.walls.get(key);
    if (!g) {
      const wm = this.opts.wallMortar;
      g = new SandGrid(TEX, Math.max(1, Math.round(this.wallHeight * TEX)), {
        mode: 'wall',
        seed: (this.seed ^ Math.imul(cx + 1, 73856093) ^ Math.imul(cy + 1, 19349663) ^ side.charCodeAt(0)) >>> 0,
        mortar: wm ? (u, v) => wm(u, v, cx, cy, side) : undefined,
        openBottom: true,
      });
      // fast-forward its clock so ages stay in step with the world
      g.steps = this.steps;
      this.walls.set(key, g);
      this.wallFaces.push({ grid: g, cx, cy, side });
    }
    return g;
  }

  private applyDecal(d: DecalPlanItem): void {
    const steps = Math.round((d.durationMs * FX_HZ) / 1000);
    const grid = d.surface === 'floor' ? this.floor : this.wallGrid(d.surface.cx, d.surface.cy, d.surface.side);
    const x = d.surface === 'floor' ? d.x * TEX : d.x;
    const y = d.surface === 'floor' ? d.y * TEX : d.y;
    if (steps > 0) grid.addEmitter({ x, y, mat: d.material, rate: d.amount / steps, total: d.amount, jitter: d.jitter ?? 0 });
    else grid.deposit(x, y, d.material, d.amount);
  }

  private fire(): void {
    if (!this.queue.length) return;
    const rest: Scheduled[] = [];
    for (const q of this.queue) {
      if (q.step > this.steps) {
        rest.push(q);
        continue;
      }
      if (q.burst) this.particles.spawn(q.burst.particles);
      if (q.decal) this.applyDecal(q.decal);
    }
    this.queue = rest;
  }

  private stepOnce(): void {
    this.steps++;
    this.particles.step();
    for (const f of this.wallFaces) {
      const g = f.grid;
      g.step();
      if (!g.spilled) continue;
      // what ran off the foot of the wall lands on the floor in front of it
      for (let u = 0; u < g.w; u++) {
        const v = g.spill[u]!;
        if (!v) continue;
        g.spill[u] = 0;
        const [px, py] = wallFacePoint(f.side, f.cx, f.cy, u + 0.5, g.h, this.wallHeight, 1.5 / TEX);
        this.floor.deposit(px * TEX, py * TEX, g.spillIchor[u] ? 'ichor' : 'blood', v, { plain: true });
      }
      g.spilled = false;
    }
    this.floor.step();
  }

  /** True while particles fly, liquids run or events are still to come. */
  get busy(): boolean {
    return this.queue.length > 0 || this.particles.busy || this.floor.active || this.wallFaces.some((f) => f.grid.active);
  }

  /**
   * The state at `tMs`: flying particles, billboards (gibs, mist) and the decal buffers. The returned decal
   * buffers are owned by the world and updated in place by later calls.
   */
  at(tMs: number): GoreFrame {
    const target = Math.max(0, Math.floor((tMs * FX_HZ) / 1000));
    if (this.frame && !this.stale && this.steps === target) return this.frame;
    if (this.stale || target < this.steps) this.reset();
    for (;;) {
      this.fire();
      if (this.steps >= target) break;
      this.stepOnce();
    }
    for (const f of this.wallFaces) this.decalWalls.set(wallKey(f.cx, f.cy, f.side), f.grid.render());
    this.frame = {
      points: this.particles.points(),
      billboards: this.particles.billboards(),
      decals: { floor: this.floor.render(), wall: this.decalWalls },
      tMs: (this.steps * 1000) / FX_HZ,
    };
    return this.frame;
  }
}
