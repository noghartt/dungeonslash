// DOM-free frame builders for the fx catalog (fx/catalog.ts only puts these buffers on canvases), also used by
// the tests. Every demo is a pure function of tMs; sims are replayed from 0 and cached while time moves forward.

import { PixelBuffer } from '../../pixel/buffer';
import { LightMap } from '../../pixel/light';
import { PAL } from '../../pixel/palette';
import { quantize } from '../../pixel/post';
import { bayer4 } from '../../pixel/dither';
import { outline, swapRamp } from '../../pixel/post';
import { hash3, prng } from '../../pixel/prng';
import { RANK_PX_PER_UNIT, TEX, wallKey } from '../types';
import { dustMotes, fogWisps } from './fog';
import { GoreWorld, type GoreFrame, type GoreSetting } from './gore';
import { ParticleSystem } from './particles';
import { drawPointsSide, drawSpriteSide, sideXY, type SideView } from './preview';
import { brickWall, flagstones, type Backdrop } from './backdrops';
import { fireFlameOffset, fireLight, fireSpec, fireSprite, type FireKind, type FireOptions } from './fire';
import type { Light } from '../../pixel/light';
import { SAND_HZ, SandGrid } from './sand';

/** A sim that can only step forward: replay from scratch when asked for an earlier time. */
export class Replay<T extends { steps: number }> {
  private cur: T | undefined;
  constructor(
    private readonly build: () => T,
    private readonly advance: (sim: T) => void,
  ) {}
  at(tMs: number): T {
    const target = Math.max(0, Math.floor((tMs * SAND_HZ) / 1000));
    if (!this.cur || this.cur.steps > target) this.cur = this.build();
    while (this.cur.steps < target) this.advance(this.cur);
    return this.cur;
  }
}

/** Put a decal over a backdrop (new buffer). */
export function composeDecal(backdrop: PixelBuffer, decal: PixelBuffer): PixelBuffer {
  return backdrop.clone().blit(decal, 0, 0);
}

// ---- blood_wall_drip_sim ---------------------------------------------------------------------------------------

export const WALL_DEMO = { w: 64, h: 128, floorY: 120, loopMs: 16000, t0Ms: 2600 } as const;
let wallBackdrop: Backdrop | undefined;

/** The demo wall: brick face with a stone ledge at its foot (where the blood gathers). */
export function wallDemoBackdrop(): Backdrop {
  if (wallBackdrop) return wallBackdrop;
  const { w, h, floorY } = WALL_DEMO;
  const b = brickWall(w, h, 11);
  const S = PAL.stone;
  for (let y = floorY; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      b.mortar[i] = 0;
      const d = y - floorY;
      b.buf.data[i] = d === 0 ? S[7]! : d === 1 ? S[6]! : d < 4 ? S[5]! : (x * 7 + 3) % 23 === 0 ? S[2]! : S[4]!;
    }
  }
  wallBackdrop = b;
  return b;
}

/** The wall sim right after the spray (step 0): an arc of droplets from a slash, heavy in the middle. */
export function wallDemoSim(seed = 7): SandGrid {
  const { w, h, floorY } = WALL_DEMO;
  const bd = wallDemoBackdrop();
  const g = new SandGrid(w, h, { mode: 'wall', seed, mortar: bd.mortar });
  g.fillRect(0, floorY, w, h - floorY, 'stone');
  const rng = prng(seed * 31 + 5);
  // the cast-off arc of a blade: from lower left up to the right; most drops are small and stick, a few are
  // heavy and run
  for (let i = 0; i < 30; i++) {
    const t = rng.next();
    const along = t * t * (3 - 2 * t);
    const x = 6 + along * 52 + rng.jitter(3);
    const y = 44 - Math.sin(along * Math.PI * 0.85) * 28 + rng.jitter(4) + (rng.chance(0.2) ? rng.range(4, 14) : 0);
    g.deposit(x, y, 'blood', rng.int(1, 5), { vx: rng.range(0.4, 1.4), vy: rng.range(-0.5, 0.6) });
  }
  for (let i = 0; i < 7; i++) {
    const along = (i + rng.range(0.1, 0.9)) / 7;
    const x = 8 + along * 48;
    const y = 43 - Math.sin(along * Math.PI * 0.85) * 28 + rng.jitter(2);
    g.deposit(x, y, 'blood', i === 1 || i === 4 ? rng.int(150, 190) : rng.int(12, 26), { vx: rng.range(0.4, 1.2), vy: rng.range(-0.3, 0.5) });
  }
  // fine mist around it
  for (let i = 0; i < 70; i++) g.addStain(Math.round(rng.range(2, 62)), Math.round(8 + rng.range(0, 1) ** 1.5 * 60), 1);
  return g;
}

const wallReplay = new Replay<SandGrid>(
  () => wallDemoSim(),
  (g) => g.step(),
);

/** Frame of the wall drip demo at sim time tMs (0 = the moment of the spray). */
export function wallDripAt(simMs: number): PixelBuffer {
  return composeDecal(wallDemoBackdrop().buf, wallReplay.at(simMs).render());
}

/** Catalog frame: t = 0 shows the rivulets under way; loops. */
export function wallDripFrame(tMs: number): PixelBuffer {
  return wallDripAt((tMs + WALL_DEMO.t0Ms) % WALL_DEMO.loopMs);
}

/** Lay frames side by side with a 2 px ink gutter. */
export function filmstrip(frames: readonly PixelBuffer[], gap = 2): PixelBuffer {
  const w = frames.reduce((s, f) => s + f.w, 0) + gap * (frames.length - 1);
  const h = Math.max(...frames.map((f) => f.h));
  const out = new PixelBuffer(w, h).clear(PAL.stone[0]!);
  let x = 0;
  for (const f of frames) {
    out.blit(f, x, 0);
    x += f.w + gap;
  }
  return out;
}

export const WALL_STRIP_MS = [120, 700, 1800, 3600, 7500, 15500] as const;
export function wallDripFilmstrip(): PixelBuffer {
  return filmstrip(WALL_STRIP_MS.map((t) => wallDripAt(t).clone()));
}

// ---- blood_floor_pool_sim --------------------------------------------------------------------------------------

export const FLOOR_DEMO = { w: 128, h: 128, loopMs: 18000, t0Ms: 6500 } as const;
let floorBackdrop: Backdrop | undefined;
export function floorDemoBackdrop(): Backdrop {
  return (floorBackdrop ??= flagstones(FLOOR_DEMO.w, FLOOR_DEMO.h, 23));
}

/** The floor sim at step 0: a directional spray splat, then the wound keeps pouring into a pool. */
export function floorDemoSim(seed = 5): SandGrid {
  const { w, h } = FLOOR_DEMO;
  const bd = floorDemoBackdrop();
  const g = new SandGrid(w, h, { mode: 'floor', seed, mortar: bd.mortar, slope: [0.35, 0.2] });
  const rng = prng(seed * 17 + 3);
  // spray thrown toward the lower right
  for (let i = 0; i < 46; i++) {
    const d = rng.range(0, 1) ** 1.6 * 62;
    const a = 0.5 + rng.jitter(0.55);
    const x = 44 + Math.cos(a) * d + rng.jitter(2);
    const y = 46 + Math.sin(a) * d + rng.jitter(2);
    g.deposit(x, y, 'blood', d < 14 ? rng.int(6, 14) : rng.int(2, 6), { vx: Math.cos(a) * (0.6 + d / 40), vy: Math.sin(a) * (0.6 + d / 40) });
  }
  g.addEmitter({ x: 46, y: 48, mat: 'blood', rate: 12, total: 8500, jitter: 3, delaySteps: 20 });
  return g;
}

const floorReplay = new Replay<SandGrid>(
  () => floorDemoSim(),
  (g) => g.step(),
);

export function floorPoolAt(simMs: number): PixelBuffer {
  return composeDecal(floorDemoBackdrop().buf, floorReplay.at(simMs).render());
}

export function floorPoolFrame(tMs: number): PixelBuffer {
  return floorPoolAt((tMs + FLOOR_DEMO.t0Ms) % FLOOR_DEMO.loopMs);
}

export const FLOOR_STRIP_MS = [100, 1200, 3000, 6500, 11000, 17500] as const;
export function floorPoolFilmstrip(): PixelBuffer {
  return filmstrip(FLOOR_STRIP_MS.map((t) => floorPoolAt(t).clone()));
}

// ---- fire ------------------------------------------------------------------------------------------------------

export const FIRE_DEMO: Record<FireKind, { w: number; h: number; footX: number; footY: number; floorY: number; pot?: boolean }> = {
  torch: { w: 80, h: 152, footX: 40, footY: 132, floorY: 152 },
  candle: { w: 56, h: 72, footX: 28, footY: 58, floorY: 58 },
  brazier: { w: 136, h: 196, footX: 68, footY: 182, floorY: 170 },
  campfire: { w: 208, h: 224, footX: 104, footY: 206, floorY: 176, pot: true },
};
const PPU1 = RANK_PX_PER_UNIT[0];
const fireBackdrops = new Map<FireKind, PixelBuffer>();

function fireBackdrop(kind: FireKind): PixelBuffer {
  let b = fireBackdrops.get(kind);
  if (b) return b;
  const d = FIRE_DEMO[kind];
  b = brickWall(d.w, d.h, 31 + kind.length, 6).buf;
  if (d.floorY < d.h) {
    const fl = flagstones(d.w, 64, 5).buf;
    // a floor band in crude perspective: rows of the flagstone patch, compressed toward the wall foot
    for (let y = d.floorY; y < d.h; y++) {
      const k = (y - d.floorY) / Math.max(1, d.h - d.floorY);
      const sy = Math.floor(k * k * 40);
      for (let x = 0; x < d.w; x++) b.data[y * d.w + x] = y === d.floorY ? PAL.stone[2]! : fl.data[sy * fl.w + ((x + 9) % fl.w)]!;
    }
  }
  fireBackdrops.set(kind, b);
  return b;
}

const fireMaps = new Map<FireKind, LightMap>();

/** A fire at rank-1 scale on a lit wall: the sprite (emissive, unlit) + its light flickering with the flame. */
export function fireDemoFrame(kind: FireKind, tMs: number, o: FireOptions = {}): PixelBuffer {
  const d = FIRE_DEMO[kind];
  const scene = fireBackdrop(kind).clone();
  const sprite = fireSprite(kind, tMs, PPU1, { seed: 3, pot: d.pot, ...o });
  const mask = new Uint8Array(d.w * d.h);
  const x0 = d.footX - sprite.ox;
  const y0 = d.footY - sprite.oy;
  for (let y = 0; y < sprite.buf.h; y++) {
    for (let x = 0; x < sprite.buf.w; x++) {
      const c = sprite.buf.data[y * sprite.buf.w + x]!;
      const X = x0 + x;
      const Y = y0 + y;
      if (c >>> 24 === 0 || X < 0 || Y < 0 || X >= d.w || Y >= d.h) continue;
      scene.data[Y * d.w + X] = c;
      // the prop next to its own fire reads fully lit; flames and coals are emissive
      mask[Y * d.w + X] = 1;
    }
  }
  const light = fireLight(kind, 0, 0, 0, { tMs, seed: 3, level: o.level });
  const [, up] = fireFlameOffset(kind, PPU1, { pot: d.pot });
  let lm = fireMaps.get(kind);
  if (!lm) {
    lm = new LightMap(d.w, d.h, { ambient: [0.2, 0.18, 0.28], steps: 6, edge: 0.4 });
    fireMaps.set(kind, lm);
  }
  const sp = fireSpec(kind);
  lm.render([{ x: d.footX, y: d.footY - (up + sp.h * 0.4) * PPU1, radius: Math.min(d.h * 1.25, light.radius * PPU1 * 0.42), color: light.color, intensity: (light.intensity ?? 1) * 1.3, falloff: 1.5 }], tMs);
  lm.apply(scene, mask);
  return quantize(scene);
}

const RANK_FIRES = ['torch', 'candle', 'brazier', 'campfire'] as const;
let fireRanks: { w: number; h: number; at: { kind: FireKind; ppu: number; x: number }[] } | undefined;

/** Layout of fire_rank_scales (sprite sizes do not change over time, so it is computed once). */
export function fireRanksLayout(): { w: number; h: number; at: { kind: FireKind; ppu: number; x: number }[] } {
  if (fireRanks) return fireRanks;
  const at: { kind: FireKind; ppu: number; x: number }[] = [];
  let x = 4;
  let h = 0;
  for (let r = 0; r < 4; r++) {
    const ppu = RANK_PX_PER_UNIT[r as 0 | 1 | 2 | 3];
    for (const kind of RANK_FIRES) {
      const s = fireSprite(kind, 0, ppu, { seed: 3 });
      at.push({ kind, ppu, x });
      x += s.buf.w + 3;
      h = Math.max(h, s.buf.h);
    }
    x += 8;
  }
  fireRanks = { w: x, h: h + 8, at };
  return fireRanks;
}

/** The four fires at the four rank scales (native generation at each pxPerUnit, no resampling). */
export function fireRanksFrame(tMs: number): PixelBuffer {
  const L = fireRanksLayout();
  const out = new PixelBuffer(L.w, L.h).clear(PAL.stone[1]!);
  out.hline(0, L.w - 1, L.h - 4, PAL.stone[3]!);
  for (const f of L.at) {
    const s = fireSprite(f.kind, tMs, f.ppu, { seed: 3 });
    out.blit(s.buf, f.x, L.h - 3 - s.buf.h);
  }
  return out;
}

// ---- gore_spray_side -------------------------------------------------------------------------------------------

/** Side view of a decapitation in front of a brick wall: 2 px per decal texel, particles at screen resolution. */
export const GORE_DEMO = { w: 288, h: 200, ppu: 128, x0: 0.45, wallH: 1.25, floorDepth: 40, loopMs: 7000, t0Ms: 430, victimX: 1.05, victimY: 1.5 } as const;
const GORE_MAP = { w: 3, h: 2 } as const;
let goreWall: Backdrop | undefined;
let goreFloor: Backdrop | undefined;
let goreWorld: GoreWorld | undefined;

function goreBackdrops(): { wall: Backdrop; floor: Backdrop } {
  goreWall ??= brickWall(GORE_MAP.w * TEX, Math.round(GORE_DEMO.wallH * TEX), 41, 5);
  goreFloor ??= flagstones(GORE_MAP.w * TEX, GORE_MAP.h * TEX, 43);
  return { wall: goreWall, floor: goreFloor };
}

/** The demo's GoreWorld: a corridor cell row in front of a wall; the victim loses its head at t = 0. */
export function goreDemoWorld(setting: GoreSetting = 'full', kind: 'fresh' | 'undead' = 'fresh'): GoreWorld {
  const { wall, floor } = goreBackdrops();
  const world = new GoreWorld(GORE_MAP, (_cx, cy) => cy === 0, GORE_DEMO.wallH, 97, {
    setting,
    floorMortar: (x, y) => floor.mortar[y * floor.buf.w + x]!,
    wallMortar: (u, v, cx) => wall.mortar[v * wall.buf.w + cx * TEX + u]!,
  });
  world.addEvent(0, {
    seed: 12,
    origin: [GORE_DEMO.victimX, GORE_DEMO.victimY, 0.74],
    dir: [0.86, -0.42, 0.3],
    kind,
    amount: 90,
    severed: 'head',
    gibPxPerUnit: GORE_DEMO.ppu,
    speed: 2.5,
    spread: 0.6,
  });
  return world;
}

/** The headless body left standing (a robed figure, 1 px ink outline, the collar soaked). */
function victim(): PixelBuffer {
  const g = new PixelBuffer(64, 104);
  const S = PAL.stone;
  const BLD = PAL.blood;
  const cx = 32;
  const top = 8; // shoulders
  // robe: narrow shoulders flaring to the hem, folds lit from the upper left
  for (let y = top; y < 102; y++) {
    const k = (y - top) / (102 - top);
    const hw = Math.round(11 + k * 9 + Math.sin(k * 9) * 1.2 - (k < 0.08 ? (0.08 - k) * 50 : 0));
    for (let x = -hw; x <= hw; x++) {
      const t = (x + hw) / (2 * hw);
      const fold = Math.sin(x * 0.9 + k * 6) > 0.72 && k > 0.25;
      let lv = t < 0.14 ? 5 : t < 0.42 ? 4 : t < 0.78 ? 3 : 2;
      if (fold) lv -= 1;
      if (y > 98) lv -= 1;
      g.set(cx + x, y, S[Math.max(1, lv)]!);
    }
  }
  // arms hanging in the sleeves
  for (const side of [-1, 1] as const) {
    g.capsule(cx + side * 12, top + 3, cx + side * 16, top + 44, 4.2, 3.4, (s) => S[s > 0.3 ? 4 : s > -0.3 ? 3 : 2]!);
    g.fillRect(cx + side * 16 - 2, top + 45, 4, 5, PAL.flesh[side < 0 ? 3 : 2]!);
  }
  // rope belt
  g.hline(cx - 14, cx + 14, top + 40, PAL.rust[3]!);
  g.hline(cx - 14, cx + 14, top + 41, PAL.rust[1]!);
  // the neck stump: a wet ring, bone, blood running into the collar
  g.fillRect(cx - 4, top - 4, 8, 5, PAL.flesh[2]!);
  g.fillRect(cx - 4, top - 5, 8, 2, BLD[4]!);
  g.hline(cx - 3, cx + 2, top - 5, BLD[6]!);
  g.set(cx - 1, top - 5, PAL.bone[6]!);
  g.set(cx, top - 5, PAL.bone[5]!);
  for (let x = -9; x <= 9; x++) {
    const len = 3 + (hash3(x, 3, 5) % 9) - Math.abs(x) / 2;
    for (let y = 0; y < len; y++) g.set(cx + x, top + y, y > len - 2 ? BLD[3]! : (x + y) % 4 === 0 ? BLD[5]! : BLD[4]!);
  }
  return outline(g);
}

let victimBuf: PixelBuffer | undefined;
let victimDry: PixelBuffer | undefined;

/** Draw a GoreFrame of the demo world. */
export function drawGoreSide(world: GoreWorld, frame: GoreFrame, withVictim = true): PixelBuffer {
  const D = GORE_DEMO;
  const { wall, floor } = goreBackdrops();
  const out = new PixelBuffer(D.w, D.h).clear(PAL.stone[1]!);
  const wallPx = Math.round(D.wallH * D.ppu);
  const k = D.ppu / TEX;
  const ox = -Math.round(D.x0 * D.ppu);
  // back wall (the 's' faces of the cells in row 0) with its decals
  for (let y = 0; y < wallPx; y++) {
    const v = Math.floor(y / k);
    for (let x = 0; x < D.w; x++) {
      const wx = Math.floor((x - ox) / k);
      const cx = Math.floor(wx / TEX);
      if (cx < 0 || cx >= GORE_MAP.w) continue;
      let c = wall.buf.data[v * wall.buf.w + wx]!;
      const dec = frame.decals.wall?.get(wallKey(cx, 0, 's'));
      if (dec) {
        const dc = dec.data[v * dec.w + (wx - cx * TEX)]!;
        if (dc >>> 24) c = dc;
      }
      out.data[y * D.w + x] = c;
    }
  }
  // floor: the cell row y = 1..2 seen obliquely (squashed), with the floor decal
  const fdec = frame.decals.floor;
  for (let y = 0; y < D.floorDepth; y++) {
    const fy = TEX + Math.floor((y / D.floorDepth) * TEX);
    for (let x = 0; x < D.w; x++) {
      const fx = Math.floor((x - ox) / k);
      if (fx < 0 || fx >= floor.buf.w) continue;
      let c = y === 0 ? PAL.stone[2]! : floor.buf.data[fy * floor.buf.w + fx]!;
      const dc = fdec ? fdec.data[fy * fdec.w + fx]! : 0;
      if (dc >>> 24) c = dc;
      out.data[(wallPx + y) * D.w + x] = c;
    }
  }
  const view: SideView = { ox, oy: wallPx, ppu: D.ppu, ky: D.floorDepth, y0: 1 };
  if (withVictim) {
    victimBuf ??= victim();
    victimDry ??= swapRamp(victim(), 'blood', 'stone', -1);
    const [vx, vy] = sideXY(view, D.victimX, D.victimY, 0);
    out.blit(world.setting === 'off' ? victimDry : victimBuf, vx - 32, vy - 102);
  }
  // back to front: mist behind droplets, gibs on top
  for (const b of frame.billboards) if (b.kind === 'mist') drawSpriteSide(out, b.sprite, b.x, b.y, b.z, view);
  drawPointsSide(out, frame.points, view);
  for (const b of frame.billboards) if (b.kind === 'gib') drawSpriteSide(out, b.sprite, b.x, b.y, b.z, view, b.opacity ?? 1);
  return out;
}

export function goreSideAt(simMs: number): PixelBuffer {
  goreWorld ??= goreDemoWorld();
  return drawGoreSide(goreWorld, goreWorld.at(simMs));
}

/** Catalog frame: t = 0 is the spray in mid air with the head arcing away; loops. */
export function goreSideFrame(tMs: number): PixelBuffer {
  return goreSideAt((tMs + GORE_DEMO.t0Ms) % GORE_DEMO.loopMs);
}

export const GORE_STRIP_MS = [120, 430, 900, 1700, 3200, 6800] as const;
/** 3 × 2 contact sheet of the spray over time. */
export function goreSideFilmstrip(): PixelBuffer {
  const D = GORE_DEMO;
  const out = new PixelBuffer(D.w * 3 + 4, D.h * 2 + 2).clear(PAL.stone[0]!);
  GORE_STRIP_MS.forEach((t, i) => out.blit(goreSideAt(t), (i % 3) * (D.w + 2), Math.floor(i / 3) * (D.h + 2)));
  return out;
}

// ---- embers_and_sparks -----------------------------------------------------------------------------------------

export const EMBER_DEMO = { w: 200, h: 144, ppu: 137, loopMs: 4800, floorY: 130, brazierX: 0.42, grateX: 1.06 } as const;
const EMBER_LOOP_STEPS = (EMBER_DEMO.loopMs * SAND_HZ) / 1000;

function emberSim(): ParticleSystem {
  return new ParticleSystem({ isSolid: () => false, wallHeight: 3 }, 21);
}

function emberAdvance(ps: ParticleSystem): void {
  const s = ps.steps;
  const D = EMBER_DEMO;
  const [, flameUp] = fireFlameOffset('brazier', D.ppu);
  // the brazier sheds embers all the time
  if (s % 2 === 0) {
    const r = hash3(s, 1, 77);
    ps.spawn({
      kind: 'ember',
      x: D.brazierX + ((r & 255) / 255 - 0.5) * 0.2,
      y: 0.5,
      z: flameUp + 0.06 + (((r >>> 4) & 15) / 15) * 0.1,
      vx: (((r >>> 8) & 255) / 255 - 0.5) * 0.3,
      vy: 0,
      vz: 0.3 + (((r >>> 16) & 255) / 255) * 0.5,
      lifeMs: 700 + ((r >>> 24) & 255) * 5,
      size: (r & 3) === 0 ? 5 : 3,
    });
  }
  // steel on iron: a burst of sparks off the grate, three times per loop
  for (const [at, power] of [
    [6, 1],
    [96, 0.7],
    [190, 1.15],
  ] as const) {
    if (s % EMBER_LOOP_STEPS !== at) continue;
    for (let k = 0; k < Math.round(30 * power); k++) {
      const r = hash3(s, k, 91);
      const a = -0.35 + ((r & 1023) / 1023) * 2.5;
      const sp = (0.5 + (((r >>> 10) & 1023) / 1023) ** 1.6 * 2.6) * power;
      ps.spawn({ kind: 'spark', x: D.grateX, y: 0.5, z: 0.46, vx: -Math.cos(a) * sp * 0.9, vy: 0, vz: Math.sin(a) * sp * 0.8 + 0.5, lifeMs: 240 + ((r >>> 20) & 255) * 1.6, size: (r & 7) < 2 ? 5 : 3 });
    }
  }
  ps.step();
}

const emberReplay = new Replay<ParticleSystem>(emberSim, emberAdvance);
let emberBack: PixelBuffer | undefined;
let emberMap: LightMap | undefined;

/** Embers rising from a brazier (left) and sparks struck from an iron grate (right): emissive FpPoints, side view. */
export function embersFrame(tMs: number): PixelBuffer {
  const D = EMBER_DEMO;
  if (!emberBack) {
    emberBack = brickWall(D.w, D.h, 51, 6).buf;
    const S = PAL.stone;
    for (let y = D.floorY; y < D.h; y++) for (let x = 0; x < D.w; x++) emberBack.data[y * D.w + x] = y === D.floorY ? S[8]! : y === D.floorY + 1 ? S[7]! : S[5 + ((x >> 4) & 1)]!;
    // the iron grate the blade strikes
    const ST = PAL.steel;
    const gx0 = Math.round(D.grateX * D.ppu) + 2;
    for (let k = 0; k < 4; k++) {
      const gx = gx0 + k * 9;
      emberBack.fillRect(gx, D.floorY - 86, 3, 86, (x) => (x === gx ? ST[5]! : x === gx + 1 ? ST[3]! : ST[1]!));
    }
    for (const gy of [D.floorY - 76, D.floorY - 34]) emberBack.fillRect(gx0 - 4, gy, 38, 3, (_x, y) => (y === gy ? ST[6]! : y === gy + 1 ? ST[4]! : ST[1]!));
  }
  const scene = emberBack.clone();
  // t = 0: the strongest burst, 0.15 s old
  const simMs = D.loopMs + ((tMs + 3320) % D.loopMs);
  const ps = emberReplay.at(simMs);
  const mask = new Uint8Array(D.w * D.h);
  const view: SideView = { ox: 0, oy: D.floorY, ppu: D.ppu };
  const sprite = fireSprite('brazier', tMs, D.ppu, { seed: 4 });
  drawSpriteSide(scene, sprite, D.brazierX, 0, 0, view, 1, mask);
  // the prop itself reads lit by its own fire
  const x0 = Math.round(D.brazierX * D.ppu) - sprite.ox;
  const y0 = D.floorY - sprite.oy;
  for (let y = 0; y < sprite.buf.h; y++) for (let x = 0; x < sprite.buf.w; x++) if (sprite.buf.data[y * sprite.buf.w + x]! >>> 24 && scene.inBounds(x0 + x, y0 + y)) mask[(y0 + y) * D.w + x0 + x] = 1;
  drawPointsSide(scene, ps.points(), view, mask);
  emberMap ??= new LightMap(D.w, D.h, { ambient: [0.2, 0.18, 0.28], steps: 6, edge: 0.4 });
  const light = fireLight('brazier', D.brazierX, 0.5, 0, { tMs, seed: 4 });
  // a spark burst throws its own short flash
  const burstAge = [6, 96, 190].map((b) => ((ps.steps % EMBER_LOOP_STEPS) - b) / SAND_HZ).filter((a) => a >= 0 && a < 0.16);
  const lights: Light[] = [{ x: D.brazierX * D.ppu, y: D.floorY - light.z * D.ppu - 20, radius: 120, color: light.color, intensity: (light.intensity ?? 1) * 1.25, falloff: 1.5 }];
  if (burstAge.length) lights.push({ x: D.grateX * D.ppu, y: D.floorY - 0.46 * D.ppu, radius: 70, color: [1.6, 1.4, 1.0], intensity: 1 - burstAge[0]! / 0.16, falloff: 1.4 });
  emberMap.render(lights, tMs);
  emberMap.apply(scene, mask);
  return quantize(scene);
}

// ---- fog_wisps, dust_motes -------------------------------------------------------------------------------------

export const FOG_DEMO = { w: 320, h: 120, ppu: 76 } as const;
let fogBack: PixelBuffer | undefined;

/** Fog wisps drifting over a dark corridor wall: left half blended then palette-clamped, right half dithered. */
export function fogFrame(tMs: number): PixelBuffer {
  const D = FOG_DEMO;
  if (!fogBack) {
    fogBack = brickWall(D.w, D.h, 61, 4).buf;
    const fl = flagstones(D.w, 64, 63).buf;
    for (let y = 84; y < D.h; y++) for (let x = 0; x < D.w; x++) fogBack.data[y * D.w + x] = y === 84 ? PAL.stone[2]! : fl.data[Math.floor(((y - 84) / 36) ** 1.5 * 60) * D.w + x]!;
    // darken with distance from a faint light on the left (so the fog has something to catch)
    const lm = new LightMap(D.w, D.h, { ambient: [0.42, 0.4, 0.52], steps: 6 });
    lm.render([{ x: 60, y: 40, radius: 150, color: [1.0, 0.9, 0.8], intensity: 0.7 }]);
    lm.apply(fogBack);
  }
  const out = fogBack.clone();
  const half = D.w / 2;
  for (const mode of ['alpha', 'dither'] as const) {
    const x0 = mode === 'alpha' ? 0 : half;
    const layer = mode === 'alpha' ? out : new PixelBuffer(D.w, D.h);
    const wisps = fogWisps({ seed: 5, tMs: tMs + 4000, area: { x0: -0.3, y0: 0, x1: half / D.ppu + 0.3, y1: 1 }, count: 4, pxPerUnit: D.ppu, mode, z: 0.34, zSpread: 0.62, density: mode === 'alpha' ? 0.7 : 0.55 });
    for (const w of wisps) {
      const sx = x0 + w.x * D.ppu;
      const sy = 86 - w.z * D.ppu + (w.y - 0.5) * 18;
      if (mode === 'alpha') {
        // clip to the left half
        const tmp = w.sprite;
        const src = tmp.buf;
        for (let y = 0; y < src.h; y++) {
          for (let x = 0; x < src.w; x++) {
            const X = Math.round(sx) - tmp.ox + x;
            if (X >= half) break;
            const c = src.data[y * src.w + x]!;
            if (c >>> 24) out.blend(X, Math.round(sy) - tmp.oy + y, c, 1);
          }
        }
      } else layer.blit(w.sprite.buf, Math.round(sx) - w.sprite.ox, Math.round(sy) - w.sprite.oy);
    }
    if (mode === 'dither') for (let y = 0; y < D.h; y++) for (let x = half; x < D.w; x++) if (layer.data[y * D.w + x]! >>> 24) out.data[y * D.w + x] = layer.data[y * D.w + x]!;
  }
  out.vline(half, 0, D.h - 1, PAL.stone[0]!);
  return quantize(out);
}

export const DUST_DEMO = { w: 176, h: 136, ppu: 100 } as const;
let dustBack: PixelBuffer | undefined;

/** Dust motes turning in a shaft of moonlight (side view): FpPoints from `dustMotes`. */
export function dustFrame(tMs: number): PixelBuffer {
  const D = DUST_DEMO;
  const from: [number, number, number] = [0.42, 0.5, 1.06];
  const to: [number, number, number] = [1.3, 0.5, 0.06];
  if (!dustBack) {
    const b = brickWall(D.w, D.h, 71, 5).buf;
    const floorY = D.h - 12;
    for (let y = floorY; y < D.h; y++) for (let x = 0; x < D.w; x++) b.data[y * D.w + x] = y === floorY ? PAL.stone[6]! : PAL.stone[3 + (((x + y * 3) >> 4) & 1)]!;
    // a barred window slit high on the left, the cold shaft falling from it (blended, clamped later)
    const view: SideView = { ox: 0, oy: floorY, ppu: D.ppu };
    const [fx, fy] = sideXY(view, from[0], 0, from[2]);
    const [tx, ty] = sideXY(view, to[0], 0, to[2]);
    b.fillRect(fx - 9, fy - 14, 18, 26, PAL.stone[0]!);
    b.fillRect(fx - 7, fy - 12, 14, 22, PAL.teal[3]!);
    b.fillRect(fx - 7, fy - 12, 14, 6, PAL.teal[5]!);
    for (const bx of [-3, 2]) b.fillRect(fx + bx, fy - 12, 2, 22, PAL.stone[0]!);
    const lm = new LightMap(D.w, D.h, { ambient: [0.44, 0.43, 0.58], steps: 6 });
    lm.render([
      { x: tx, y: ty, radius: 60, color: [0.55, 0.68, 0.9], intensity: 1.2, squash: 0.4 },
      { x: fx, y: fy, radius: 46, color: [0.55, 0.68, 0.9], intensity: 0.7 },
    ]);
    lm.apply(b);
    for (let y = 0; y < floorY; y++) {
      for (let x = 0; x < D.w; x++) {
        // distance from the shaft axis in screen space
        const ux = tx - fx;
        const uy = ty - fy;
        const L = Math.hypot(ux, uy);
        const s = ((x - fx) * ux + (y - fy) * uy) / (L * L);
        if (s < 0 || s > 1) continue;
        const dd = Math.abs((x - fx) * uy - (y - fy) * ux) / L;
        const r = 7 + s * 17;
        if (dd > r) continue;
        if (x >= fx - 9 && x <= fx + 9 && y >= fy - 14 && y <= fy + 12) continue;
        b.blend(x, y, PAL.teal[6]!, (1 - dd / r) * 0.26 * (1 - s * 0.45) + (bayer4(x, y) < 0.3 ? 0.03 : 0));
      }
    }
    dustBack = quantize(b);
  }
  const out = dustBack.clone();
  const view: SideView = { ox: 0, oy: D.h - 12, ppu: D.ppu };
  drawPointsSide(out, dustMotes({ seed: 9, tMs: tMs + 3000, from, to, r0: 0.07, r1: 0.24, count: 70 }), view);
  return out;
}

// ---- gore_settings_and_kinds -----------------------------------------------------------------------------------

const VAR_CROP = { x: 44, w: 208 } as const;
export const GORE_VARIANTS = { w: VAR_CROP.w * 4 + 6, h: GORE_DEMO.h * 2 + 2 } as const;
let goreVariants: PixelBuffer | undefined;

/** One blow, four ways: fresh / undead / gore reduced / gore off; top row 0.45 s in, bottom row 5 s in. */
export function goreVariantsFrame(): PixelBuffer {
  if (goreVariants) return goreVariants;
  const out = new PixelBuffer(GORE_VARIANTS.w, GORE_VARIANTS.h).clear(PAL.stone[0]!);
  const variants: readonly (readonly [GoreSetting, 'fresh' | 'undead'])[] = [
    ['full', 'fresh'],
    ['full', 'undead'],
    ['reduced', 'fresh'],
    ['off', 'fresh'],
  ];
  variants.forEach(([setting, kind], i) => {
    const world = goreDemoWorld(setting, kind);
    [450, 5000].forEach((t, row) => {
      const f = drawGoreSide(world, world.at(t)).crop(VAR_CROP.x, 0, VAR_CROP.w, GORE_DEMO.h);
      out.blit(f, i * (VAR_CROP.w + 2), row * (GORE_DEMO.h + 2));
    });
  });
  goreVariants = out;
  return out;
}

// ---- gore_world_decals -----------------------------------------------------------------------------------------

const WORLD_WALL_H = Math.round(GORE_DEMO.wallH * TEX);
export const WORLD_DEMO = { w: GORE_MAP.w * TEX, h: WORLD_WALL_H + 2 + TEX, t0Ms: 3600 } as const;
let decalWorld: GoreWorld | undefined;

/** The decal buffers of the gore demo world, unfolded: the back wall faces on top, the floor row below. */
export function goreWorldDecalsFrame(tMs: number): PixelBuffer {
  // its own world (same seed and events as the side view) so the two entries can show different moments
  decalWorld ??= goreDemoWorld();
  const frame = decalWorld.at((tMs + WORLD_DEMO.t0Ms) % GORE_DEMO.loopMs);
  const { wall, floor } = goreBackdrops();
  const out = new PixelBuffer(WORLD_DEMO.w, WORLD_DEMO.h).clear(PAL.stone[0]!);
  out.blit(wall.buf, 0, 0);
  for (let cx = 0; cx < GORE_MAP.w; cx++) {
    const dec = frame.decals.wall?.get(wallKey(cx, 0, 's'));
    if (dec) out.blit(dec, cx * TEX, 0);
  }
  const y0 = WORLD_WALL_H + 2;
  for (let y = 0; y < TEX; y++) {
    for (let x = 0; x < WORLD_DEMO.w; x++) {
      const dc = frame.decals.floor ? frame.decals.floor.data[(TEX + y) * frame.decals.floor.w + x]! : 0;
      out.data[(y0 + y) * WORLD_DEMO.w + x] = dc >>> 24 ? dc : floor.buf.data[(TEX + y) * floor.buf.w + x]!;
    }
  }
  return out;
}

// ---- sand_materials --------------------------------------------------------------------------------------------

export const SAND_MATERIALS_DEMO = { w: 136, h: 80, loopMs: 12000, t0Ms: 7000 } as const;

function sandMaterialsSim(): SandGrid {
  const { w, h } = SAND_MATERIALS_DEMO;
  const g = new SandGrid(w, h, { mode: 'wall', seed: 3 });
  g.fillRect(0, h - 6, w, 6, 'stone');
  // a ledge for the chips, a lower one for the dust, a stepped plinth for the wax
  g.fillRect(4, 46, 24, 3, 'stone');
  g.fillRect(30, 60, 26, 3, 'stone');
  g.fillRect(60, 40, 10, 34, 'stone');
  g.fillRect(70, 52, 8, 22, 'stone');
  g.addEmitter({ x: 15, y: 6, mat: 'bone_chip', rate: 0.28, total: 150, jitter: 1 });
  g.addEmitter({ x: 43, y: 8, mat: 'dust', rate: 0.5, total: 330, jitter: 1 });
  g.addEmitter({ x: 67, y: 37, mat: 'wax', rate: 0.25, total: 220, jitter: 2 });
  g.addEmitter({ x: 123, y: h - 8, mat: 'ember', rate: 0.22, total: 1e6, jitter: 8 });
  // blood and ichor side by side on the right
  for (let k = 0; k < 5; k++) {
    g.deposit(84 + k * 2, 8 + ((k * 5) % 7), 'blood', 6 + k * 3, { vx: 0.2, vy: 0.4 });
    g.deposit(99 + k * 2, 10 + ((k * 3) % 6), 'ichor', 6 + k * 3, { vx: -0.2, vy: 0.4 });
  }
  return g;
}

const sandMatReplay = new Replay<SandGrid>(sandMaterialsSim, (g) => g.step());

export function sandMaterialsFrame(tMs: number): PixelBuffer {
  const { w, h, loopMs, t0Ms } = SAND_MATERIALS_DEMO;
  const g = sandMatReplay.at((tMs + t0Ms) % loopMs);
  const S = PAL.stone;
  const out = new PixelBuffer(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const m = g.get(x, y);
      if (m === 'stone') {
        const top = g.get(x, y - 1) !== 'stone';
        const left = g.get(x - 1, y) !== 'stone' && x > 0;
        out.data[y * w + x] = top ? S[7]! : left ? S[6]! : (x * 3 + y * 5) % 11 === 0 ? S[4]! : S[5]!;
      } else out.data[y * w + x] = (x + y * 2) % 17 === 0 ? S[3]! : S[2]!;
    }
  }
  return out.blit(g.render(), 0, 0);
}
