// The renderer's part of the v2 lighting model (ADR 0036): pre-lit sprites keep part of their own light under the
// relight, glowing emissives lift what is around them, screen-space passes and backdrops hook in — and none of it
// touches a frame that has no v2 sprite in it.
import { describe, expect, it } from 'vitest';
import { PixelBuffer } from '../../pixel/buffer';
import { PAL, isOnPalette, rampOf } from '../../pixel/palette';
import { RELIGHT_BINS, RELIGHT_CLASSES, RELIGHT_MAX, paletteIndexLut } from '../../pixel/relight';
import { PALETTE_U32, quantizeKey } from '../../pixel/palette';
import { RANK_DIST, RANK_PX_PER_UNIT, TEX, type FpSprite, type FpTexture } from '../types';
import { FACING, ahead, project } from './camera';
import { BAKED_HOLD, BAKED_LIFT, bakedBins, bakedLevel, paintedRelightTable, relightIndexTable } from './compose';
import { FOG } from './fog';
import { FP_ACTOR, FP_BAKED_MASK, FP_BAKED_SHIFT, FP_GLOW } from './gbuffer';
import { GLOW_RADIUS } from './glow';
import { FpRenderer, type FpBillboard, type FpPass, type FpScene } from './index';
import { buildFpMap, compileFpMap, textureFrame } from './map';
import { aisle, laidOver } from '../env/pavements';

const flat = (id: string, c: number): FpTexture => ({ id, buf: new PixelBuffer(TEX, TEX).clear(c) });
const map = buildFpMap({ rows: ['##########', '#........#', '#........#', '#........#', '##########'], legend: { '#': { wall: flat('w', PAL.stone[6]!) } }, floor: flat('f', PAL.stone[4]!), ceiling: flat('c', PAL.stone[3]!) });
const camera = { x: 1.5, y: 2.5, angle: FACING.e };
const R = new FpRenderer();
const scene = (sprites: FpBillboard[], ambient: readonly [number, number, number], extra: Partial<FpScene> = {}): FpScene => ({ map, camera, sprites, lights: [], ambient, fog: FOG.none, tMs: 0, actorLightFloor: false, ...extra });
const lum = (c: number) => (c & 255) * 0.3 + ((c >>> 8) & 255) * 0.59 + ((c >>> 16) & 255) * 0.11;

/** A 20 × 20 block of one colour standing at rank 1, with an emissive 2 × 2 heart. */
const block = (c: number, extra: Partial<FpSprite> = {}): FpSprite => {
  const buf = new PixelBuffer(20, 20).clear(c);
  const emissive = new Uint8Array(400);
  for (const [x, y] of [[9, 9], [10, 9], [9, 10], [10, 10]] as const) {
    buf.set(x, y, PAL.ember[2]!);
    emissive[y * 20 + x] = 1;
  }
  return { buf, ox: 10, oy: 20, pxPerUnit: RANK_PX_PER_UNIT[0], emissive, ...extra };
};
const at = (lane = 0): { x: number; y: number } => ahead(camera, RANK_DIST[0], lane);
const on = (lane: number, dx: number, dy: number): number => {
  const p = at(lane);
  const s = project(p.x, p.y, 0, camera)!;
  return (Math.round(s.sy) - 20 + dy) * R.w + Math.round(s.sx) - 10 + dx;
};

describe('pre-lit sprites (FpSprite.baked)', () => {
  it('eases the light level toward 1 by the grade; grade 0 is the identity', () => {
    const bins = bakedBins();
    for (let b = 0; b < RELIGHT_BINS; b++) expect(bins[b]).toBe(b);
    for (const g of [1, 2, 3]) {
      expect(bakedLevel(1, g)).toBe(1);
      expect(bakedLevel(0.2, g)).toBeGreaterThan(bakedLevel(0.2, g - 1));
      expect(bakedLevel(0.2, g)).toBeLessThan(1);
      expect(bakedLevel(1.5, g)).toBeLessThan(bakedLevel(1.5, g - 1));
      expect(bakedLevel(1.5, g)).toBeGreaterThan(1);
      // monotonic: more light is never darker
      for (let b = 1; b < RELIGHT_BINS; b++) expect(bins[g * RELIGHT_BINS + b]!).toBeGreaterThanOrEqual(bins[g * RELIGHT_BINS + b - 1]!);
    }
    expect(bakedLevel(0.25, 3)).toBeCloseTo(0.25 ** (1 - BAKED_LIFT), 6);
    expect(bakedLevel(1.6, 3)).toBeCloseTo(1 + 0.6 * (1 - BAKED_HOLD), 6);
    expect(bakedLevel(RELIGHT_MAX, 3)).toBeLessThan(RELIGHT_MAX);
  });

  it('a dark room dims a pre-lit sprite less than plain albedo, a hot light lifts it less, on its own ramp', () => {
    const c = PAL.bone[5]!;
    const plain = block(c);
    const baked = block(c, { baked: 0.67 });
    for (const [ambient, brighter] of [[[0.22, 0.22, 0.26], true], [[1.5, 1.5, 1.5], false]] as const) {
      const { frame } = R.render(scene([{ sprite: plain, ...at(-0.4) }, { sprite: baked, ...at(0.4) }], ambient));
      const a = frame.data[on(-0.4, 3, 3)]!;
      const b = frame.data[on(0.4, 3, 3)]!;
      expect(rampOf(b)?.ramp === 'bone' || rampOf(b)?.ramp === 'stone').toBe(true);
      if (brighter) expect(lum(b)).toBeGreaterThan(lum(a));
      else expect(lum(b)).toBeLessThanOrEqual(lum(a));
      expect(isOnPalette(b)).toBe(true);
    }
    // at full light both are the albedo
    const { frame } = R.render(scene([{ sprite: plain, ...at(-0.4) }, { sprite: baked, ...at(0.4) }], [1, 1, 1]));
    expect(frame.data[on(-0.4, 3, 3)]).toBe(c);
    expect(frame.data[on(0.4, 3, 3)]).toBe(c);
  });

  it('a painted figure keeps its value plan: its steps stay apart where the plain relight merges them', () => {
    const t = paintedRelightTable();
    const plain = relightIndexTable();
    const idx = paletteIndexLut();
    const ix = (c: number): number => idx[quantizeKey(c)]!;
    const bin = (l: number): number => Math.min(RELIGHT_BINS - 1, Math.floor((l / RELIGHT_MAX) * RELIGHT_BINS));
    // at full light every colour is itself (but the one lit blood step above BLOOD_LIT_MAX, as everywhere)
    for (let p = 0; p < PALETTE_U32.length; p++) if (PALETTE_U32[p] !== PAL.blood[7]) expect(PALETTE_U32[t[p * RELIGHT_BINS + bin(1)]!]).toBe(PALETTE_U32[p]);
    for (const l of [0.35, 0.55, 0.7, 1.3]) {
      const distinct = (lit: (p: number) => number): number => new Set(PAL.bone.map((c) => lit(ix(c)))).size;
      const painted = distinct((p) => t[p * RELIGHT_BINS + bin(l)]!);
      const flat = distinct((p) => plain[(p * RELIGHT_BINS + bin(l)) * RELIGHT_CLASSES + 1]!);
      expect(painted, `bone at ${l}`).toBeGreaterThanOrEqual(flat);
      if (l === 0.55 || l === 0.7) expect(painted).toBeGreaterThan(flat);
      // and they stay in their order
      const lums = PAL.bone.map((c) => lum(PALETTE_U32[t[ix(c) * RELIGHT_BINS + bin(l)]!]!));
      for (let k = 1; k < lums.length; k++) expect(lums[k]!).toBeGreaterThanOrEqual(lums[k - 1]!);
    }
    // nothing climbs onto an accent, lit blood stops at its usual top
    for (let p = 0; p < PALETTE_U32.length; p++) {
      for (let b = 0; b < RELIGHT_BINS; b++) {
        const c = PALETTE_U32[t[p * RELIGHT_BINS + b]!]!;
        if (rampOf(c)?.ramp === 'blood') expect(rampOf(c)!.index).toBeLessThanOrEqual(6);
        if (['frost', 'ember', 'crimson'].includes(rampOf(c)?.ramp ?? '')) expect(['frost', 'ember', 'crimson']).toContain(rampOf(PALETTE_U32[p]!)?.ramp);
      }
    }
  });

  it('a strongly coloured light never recolours a painted actor (a cultist under the Cathedral\'s red stays his colours)', () => {
    const red: readonly [number, number, number] = [1.1, 0.25, 0.22];
    const skin = PAL.flesh[4]!;
    const plain = block(skin);
    const painted = block(skin, { baked: 0.67 });
    const { frame } = R.render(scene([{ sprite: plain, ...at(-0.4), actor: true }, { sprite: painted, ...at(0.4), actor: true }], red));
    expect(rampOf(frame.data[on(-0.4, 3, 3)]!)?.ramp).toBe('blood');
    expect(rampOf(frame.data[on(0.4, 3, 3)]!)?.ramp).toBe('flesh');
    // a prop (grade 1) is still tinted like the room
    const prop = block(skin, { baked: 0.34 });
    const again = R.render(scene([{ sprite: prop, ...at(0) }], red)).frame;
    expect(rampOf(again.data[on(0, 3, 3)]!)?.ramp).toBe('blood');
  });

  it('marks the G-buffer: actor floor, baked grade and glowing emissives are separate flags', () => {
    R.render(scene([{ sprite: block(PAL.bone[5]!, { baked: 0.67, glow: true }), ...at(-0.4), actor: true }, { sprite: block(PAL.bone[5]!), ...at(0.4), actor: true }], [1, 1, 1]));
    const v2 = R.g.actor[on(-0.4, 3, 3)]!;
    expect(v2 & FP_ACTOR).toBe(1);
    expect((v2 >> FP_BAKED_SHIFT) & FP_BAKED_MASK).toBe(2);
    expect(v2 & FP_GLOW).toBe(0);
    expect(R.g.actor[on(-0.4, 9, 9)]! & FP_GLOW).toBe(FP_GLOW);
    // a procedural sprite: the actor bit and nothing else, its emissive pixel included
    expect(R.g.actor[on(0.4, 3, 3)]).toBe(1);
    expect(R.g.actor[on(0.4, 9, 9)]).toBe(1);
    expect(R.g.glowY0).toBeLessThanOrEqual(R.g.glowY1);
    R.render(scene([{ sprite: block(PAL.bone[5]!), ...at(0.4) }], [1, 1, 1]));
    expect(R.g.glowY0).toBeGreaterThan(R.g.glowY1);
  });
});

describe('emissive halos (FpSprite.glow)', () => {
  it('lifts what lies around a glowing emissive and leaves the emissive and everything else alone', () => {
    const dark: readonly [number, number, number] = [0.3, 0.3, 0.34];
    const without = R.render(scene([{ sprite: block(PAL.bone[4]!), ...at(0) }], dark)).frame.clone();
    const withGlow = R.render(scene([{ sprite: block(PAL.bone[4]!, { glow: true }), ...at(0) }], dark)).frame;
    // the emissive heart is its own colour either way
    expect(withGlow.data[on(0, 9, 9)]).toBe(PAL.ember[2]);
    expect(without.data[on(0, 9, 9)]).toBe(PAL.ember[2]);
    // right beside it: brighter; beyond the halo's reach: unchanged
    expect(lum(withGlow.data[on(0, 8, 9)]!)).toBeGreaterThan(lum(without.data[on(0, 8, 9)]!));
    expect(lum(withGlow.data[on(0, 9, 8 - 1)]!)).toBeGreaterThan(lum(without.data[on(0, 9, 8 - 1)]!));
    expect(withGlow.data[on(0, 9 - GLOW_RADIUS - 3, 9)]).toBe(without.data[on(0, 9 - GLOW_RADIUS - 3, 9)]);
    expect(withGlow.data[on(0, 0, 0)]).toBe(without.data[on(0, 0, 0)]);
    let changed = 0;
    for (let i = 0; i < withGlow.data.length; i++) {
      if (withGlow.data[i] !== without.data[i]) changed++;
      expect(isOnPalette(withGlow.data[i]!)).toBe(true);
    }
    // a ring of a few pixels around a 2 × 2 heart, nothing more
    expect(changed).toBeGreaterThan(8);
    expect(changed).toBeLessThan((2 * GLOW_RADIUS + 3) ** 2);
  });

  it('is deterministic and leaves no trace in the next frame', () => {
    const dark: readonly [number, number, number] = [0.3, 0.3, 0.34];
    const s = scene([{ sprite: block(PAL.bone[4]!, { glow: true }), ...at(0) }], dark);
    const a = R.render(s).frame.clone();
    const plain = R.render(scene([{ sprite: block(PAL.bone[4]!), ...at(0) }], dark)).frame.clone();
    const b = R.render(s).frame;
    expect(a.data.every((v, i) => v === b.data[i])).toBe(true);
    const again = R.render(scene([{ sprite: block(PAL.bone[4]!), ...at(0) }], dark)).frame;
    expect(plain.data.every((v, i) => v === again.data[i])).toBe(true);
  });
});

describe('hooks for the later lighting pass', () => {
  it('scene passes add to the light buffer before the relight; the result stays on the palette', () => {
    const base = R.render(scene([], [0.3, 0.3, 0.34])).frame.clone();
    let seen = 0;
    const shaft: FpPass = (g, rgb, _view, tMs) => {
      seen = tMs + 1;
      for (let y = 0; y < g.h; y++) for (let x = 100; x < 140; x++) rgb[(y * g.w + x) * 3] = rgb[(y * g.w + x) * 3]! + 0.6;
    };
    const lit = R.render(scene([], [0.3, 0.3, 0.34], { passes: [shaft], tMs: 41 })).frame;
    expect(seen).toBe(42);
    const i = 60 * R.w + 120;
    expect(lum(lit.data[i]!)).toBeGreaterThan(lum(base.data[i]!));
    expect(lit.data[60 * R.w + 300]).toBe(base.data[60 * R.w + 300]);
    for (let k = 0; k < lit.data.length; k += 53) expect(isOnPalette(lit.data[k]!)).toBe(true);
    // unlit debug frames run no pass
    seen = 0;
    R.render(scene([], [1, 1, 1], { passes: [shaft], unlit: true }));
    expect(seen).toBe(0);
  });

  it('a backdrop shows where the frame looks at nothing, unlit, centred on the view axis at the horizon', () => {
    const open = buildFpMap({ rows: ['#####', '#....', '#....', '#....', '#####'], legend: { '#': { wall: flat('w', PAL.stone[6]!) } }, floor: flat('f', PAL.stone[4]!), ceiling: flat('c', PAL.stone[3]!) });
    const s: FpScene = { map: open, camera, sprites: [], lights: [], ambient: [0.2, 0.2, 0.2], fog: FOG.none, tMs: 0 };
    const bare = R.render(s).frame.clone();
    const view = R.view;
    const mid = Math.round(view.horizon) * R.w + R.w / 2;
    const backdrop = new PixelBuffer(40, 20).clear(PAL.frost[1]!);
    const shown = R.render({ ...s, backdrop }).frame;
    expect(bare.data[mid - 4 * R.w]).not.toBe(PAL.frost[1]);
    expect(shown.data[mid - 4 * R.w]).toBe(PAL.frost[1]);
    // only void pixels take it; walls, floor and ceiling are as they were
    let voids = 0;
    for (let i = 0; i < shown.data.length; i++) {
      if (shown.data[i] === bare.data[i]) continue;
      expect(R.g.normal[i]).toBe(0);
      expect(shown.data[i]).toBe(PAL.frost[1]);
      voids++;
    }
    expect(voids).toBeGreaterThan(0);
  });
});

// ---- painted tiles (assets v2): animated by the scene's time, and their emissives throw the halo -------------------

describe('animated tiles (FpTexture.frames)', () => {
  const still = (c: number): PixelBuffer => new PixelBuffer(TEX, TEX).clear(c);
  const water: FpTexture = { id: 'water', buf: still(PAL.night[3]!), frames: [{ buf: still(PAL.night[3]!) }, { buf: still(PAL.night[5]!) }, { buf: still(PAL.night[6]!) }], fps: 10 };
  const flame: FpTexture = { id: 'niche', buf: still(PAL.stone[5]!), frames: [{ buf: still(PAL.stone[5]!) }, { buf: still(PAL.stone[7]!) }], fps: 5 };
  const m = buildFpMap({ rows: ['#####', '#...N', '#...N', '#####'], legend: { '#': { wall: flat('w2', PAL.stone[6]!) }, N: { wall: flame } }, floor: water, ceiling: flat('c2', PAL.stone[3]!) });
  const cam = { x: 1.5, y: 2, angle: FACING.e };
  const view = (tMs: number): PixelBuffer => R.render({ map: m, camera: cam, sprites: [], lights: [], ambient: [1, 1, 1], fog: FOG.none, tMs, unlit: true }).frame.clone();

  it('the frame of a tile follows its own fps and wraps', () => {
    expect([0, 99, 100, 250, 300, 1000].map((t) => textureFrame(water, t))).toEqual([0, 0, 1, 2, 0, 1]);
    expect(textureFrame(flat('x', 0), 500)).toBe(0);
    expect(textureFrame(water, -5)).toBe(0);
  });

  it('the compiled map points at the frames of the time asked for, floors and walls each at their own pace', () => {
    const c0 = compileFpMap(m, 0);
    expect(c0.anim?.flats.length).toBe(1);
    expect(c0.anim?.walls.length).toBe(1);
    const floorId = m.floors[1 * m.w + 1]!;
    const wallId = m.walls[1 * m.w + 4]!;
    expect(c0.flats[floorId]![0]).toBe(PAL.night[3]);
    expect(c0.stacks[wallId]!.data[0]).toBe(PAL.stone[5]);
    const c1 = compileFpMap(m, 100);
    expect(c1.flats[floorId]![0]).toBe(PAL.night[5]);
    expect(c1.stacks[wallId]!.data[0]).toBe(PAL.stone[5]);
    compileFpMap(m, 200);
    expect(compileFpMap(m).flats[floorId]![0]).toBe(PAL.night[6]);
    expect(compileFpMap(m).stacks[wallId]!.data[0]).toBe(PAL.stone[7]);
    // asked without a time, the map stays as it stands; a still map has nothing to animate
    expect(compileFpMap(m)).toBe(c0);
    expect(compileFpMap(map, 300).anim).toBeUndefined();
  });

  it('the renderer shows the tile of the scene\'s time; the same time is the same picture', () => {
    const a = view(0);
    const b = view(100);
    const again = view(0);
    expect([...again.data]).toEqual([...a.data]);
    const floor = (R.h - 4) * R.w + R.w / 2;
    expect(a.data[floor]).toBe(PAL.night[3]);
    expect(b.data[floor]).toBe(PAL.night[5]);
    // the niche wall at the end of the hall changes at its own pace (5 fps: not yet at 100 ms)
    const wall = Math.round(R.view.horizon) * R.w + R.w / 2;
    expect(b.data[wall]).toBe(a.data[wall]);
    expect(view(200).data[wall]).not.toBe(a.data[wall]);
  });
});

describe('texture emissives throw the halo (FpTexture.glow)', () => {
  const niche = (glow: boolean): FpTexture => {
    const buf = new PixelBuffer(TEX, TEX).clear(PAL.stone[5]!);
    const emissive = new Uint8Array(TEX * TEX);
    for (let y = 30; y < 34; y++) {
      for (let x = 30; x < 34; x++) {
        buf.set(x, y, PAL.ember[2]!);
        emissive[y * TEX + x] = 1;
      }
    }
    return { id: `niche_${glow}`, buf, emissive, ...(glow ? { glow: true } : {}) };
  };
  const hall = (t: FpTexture): ReturnType<typeof buildFpMap> => buildFpMap({ rows: ['#####', '#...N', '#####'], legend: { '#': { wall: flat('w3', PAL.stone[6]!) }, N: { wall: t } }, floor: flat('f3', PAL.stone[4]!), ceiling: flat('c3', PAL.stone[3]!), wallHeight: 1 });
  const shot = (t: FpTexture): { frame: PixelBuffer; glow: number } => {
    const frame = R.render({ map: hall(t), camera: { x: 1.5, y: 1.5, angle: FACING.e }, sprites: [], lights: [], ambient: [0.3, 0.3, 0.34], fog: FOG.none, tMs: 0 }).frame.clone();
    let glow = 0;
    for (const a of R.g.actor) if (a & FP_GLOW) glow++;
    return { frame, glow };
  };

  it('a painted tile that says `glow` marks its emissive texels and lifts the stone around them; a procedural tile is as it was', () => {
    const plain = shot(niche(false));
    const lit = shot(niche(true));
    expect(plain.glow).toBe(0);
    expect(lit.glow).toBeGreaterThan(0);
    let lifted = 0;
    let darker = 0;
    for (let i = 0; i < lit.frame.data.length; i++) {
      const d = lum(lit.frame.data[i]!) - lum(plain.frame.data[i]!);
      if (d > 0) lifted++;
      else if (d < 0) darker++;
    }
    expect(lifted).toBeGreaterThan(0);
    expect(darker).toBe(0);
    // the flame itself is unlit either way, and everything stays on the palette
    for (let k = 0; k < lit.frame.data.length; k += 11) expect(isOnPalette(lit.frame.data[k]!)).toBe(true);
    // a floor tile likewise
    const floorGlow: FpTexture = { ...niche(true), id: 'ember_floor' };
    const m2 = buildFpMap({ rows: ['#####', '#...#', '#####'], legend: { '#': { wall: flat('w4', PAL.stone[6]!) } }, floor: floorGlow, ceiling: flat('c4', PAL.stone[3]!) });
    R.render({ map: m2, camera: { x: 1.5, y: 1.5, angle: FACING.e }, sprites: [], lights: [], ambient: [0.3, 0.3, 0.34], fog: FOG.none, tMs: 0 });
    expect(R.g.actor.some((a) => (a & FP_GLOW) !== 0)).toBe(true);
    expect(R.g.glowY1).toBeGreaterThanOrEqual(R.g.glowY0);
  });
});

// ---- an animated floor under what a room lays on it (water under planks, an inlay on wet flags) ------------------------

describe('an animated floor keeps moving under an aisle', () => {
  const water = (c: number): PixelBuffer => new PixelBuffer(TEX, TEX).clear(c);
  const flood: FpTexture = { id: 'flood', buf: water(PAL.teal[2]!), authored: true, frames: [{ buf: water(PAL.teal[2]!) }, { buf: water(PAL.teal[3]!) }, { buf: water(PAL.teal[4]!) }], fps: 6 };

  it('the procedural pavement is drawn on every frame of the floor', () => {
    const a = aisle(flood, 'rest');
    expect(a.frames?.length).toBe(3);
    expect(a.fps).toBe(6);
    expect(a.frames![0]!.buf).toBe(a.buf);
    // the boards are the same on every frame, the water beside them is each frame's own
    expect(a.frames![1]!.buf.get(20, 30)).toBe(a.buf.get(20, 30));
    expect([a.buf.get(20, 2), a.frames![1]!.buf.get(20, 2), a.frames![2]!.buf.get(20, 2)]).toEqual([PAL.teal[2], PAL.teal[3], PAL.teal[4]]);
    // a still floor gives a still pavement, as before
    expect(aisle({ id: 'dry', buf: water(PAL.stone[4]!) }, 'rest').frames).toBeUndefined();
  });

  it('a painted tile with clear texels is laid over the floor: the floor shows, and moves, in its gaps', () => {
    const planks = new PixelBuffer(TEX, TEX);
    planks.fillRect(0, 16, TEX, 32, PAL.rust[3]!);
    const top: FpTexture = { id: 'boards', buf: planks, authored: true };
    const laid = laidOver(top, flood)!;
    expect(laidOver(undefined, flood)).toBeUndefined();
    expect(laid).not.toBe(top);
    expect(laid.frames?.length).toBe(3);
    expect(laid.fps).toBe(6);
    expect(laid.authored).toBe(true);
    for (const [k, f] of laid.frames!.entries()) {
      expect(f.buf.get(10, 30)).toBe(PAL.rust[3]);
      expect(f.buf.get(10, 4)).toBe(flood.frames![k]!.buf.get(10, 4));
      // no hole is left in a floor
      expect(f.buf.data.every((c) => c >>> 24 !== 0)).toBe(true);
    }
    // a tile that covers the floor is itself; so is one of another size
    const solid: FpTexture = { id: 'slab', buf: water(PAL.stone[5]!), authored: true };
    expect(laidOver(solid, flood)).toBe(solid);
    // an animated tile over a still floor plays its own frames over it
    const drip: FpTexture = { ...top, frames: [{ buf: planks }, { buf: planks.clone().fillRect(0, 0, 4, 4, PAL.frost[1]!) }], fps: 4 };
    const over = laidOver(drip, solid)!;
    expect(over.frames?.length).toBe(2);
    expect(over.frames![1]!.buf.get(1, 1)).toBe(PAL.frost[1]);
    expect(over.frames![0]!.buf.get(1, 1)).toBe(PAL.stone[5]);
  });
});
