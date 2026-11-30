// The renderer's part of the v2 lighting model (ADR 0036): pre-lit sprites keep part of their own light under the
// relight, glowing emissives lift what is around them, screen-space passes and backdrops hook in — and none of it
// touches a frame that has no v2 sprite in it.
import { describe, expect, it } from 'vitest';
import { PixelBuffer } from '../../pixel/buffer';
import { PAL, isOnPalette, rampOf } from '../../pixel/palette';
import { RELIGHT_BINS, RELIGHT_MAX } from '../../pixel/relight';
import { RANK_DIST, RANK_PX_PER_UNIT, TEX, type FpSprite, type FpTexture } from '../types';
import { FACING, ahead, project } from './camera';
import { BAKED_HOLD, BAKED_LIFT, bakedBins, bakedLevel } from './compose';
import { FOG } from './fog';
import { FP_ACTOR, FP_BAKED_MASK, FP_BAKED_SHIFT, FP_GLOW } from './gbuffer';
import { GLOW_RADIUS } from './glow';
import { FpRenderer, type FpBillboard, type FpPass, type FpScene } from './index';
import { buildFpMap } from './map';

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
