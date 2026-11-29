import { describe, expect, it } from 'vitest';
import { PixelBuffer } from '../../pixel/buffer';
import { AMBIENT, AMBIENT_ACTOR_FLOOR, LightMap } from '../../pixel/light';
import { PAL, PALETTE_U32, isOnPalette, quantizeKey, rampOf } from '../../pixel/palette';
import { RELIGHT_BINS, RELIGHT_CLASSES, RELIGHT_MAX, paletteIndexLut, relightTable } from '../../pixel/relight';
import { HOT_STONE, relightIndexTable } from './compose';
import { quantize } from '../../pixel/post';
import { FP_H, FP_W, TEX, type FpTexture } from '../types';
import { FACING } from './camera';
import { FOG, buildFogTable, fogColorUnder } from './fog';
import { NC_VOID } from './gbuffer';
import { FpRenderer, type FpScene } from './index';
import { buildFpMap } from './map';
import { coreNaveScene, coreTestScene } from './test-scene';

const lum = (c: number) => (c & 255) * 0.3 + ((c >>> 8) & 255) * 0.59 + ((c >>> 16) & 255) * 0.11;

describe('composeFrame', () => {
  it('relights like LightMap.apply + quantize (material-preserving relight, actor light floor, emissives), except hot stone cores stay tan', () => {
    const R = new FpRenderer();
    for (const scene of [coreTestScene(100, 0), coreTestScene(40, 700), coreTestScene(0, 0), coreNaveScene(100, 0)]) {
      const { frame } = R.render({ ...scene, fog: FOG.none });
      const ref = R.g.albedo.clone();
      const lm = new LightMap(FP_W, FP_H);
      lm.rgb.set(R.lightMap.rgb);
      lm.apply(ref, R.g.emissive, { floorMask: R.g.actor });
      quantize(ref);
      let same = 0;
      let hot = 0;
      for (let i = 0; i < ref.data.length; i++) {
        if (R.g.normal[i] === NC_VOID) continue;
        if (frame.data[i] === ref.data[i]) {
          same++;
          continue;
        }
        // The first-person rules for masonry (relightIndexTable), and nothing else, may differ from LightMap.apply:
        //   stone in cold light is night · stone bleaches to tan only in a fire's hot core (and then never to
        //   pale grey) · below that core it keeps the warm step it had just under the side view's hop
        const mat = rampOf(R.g.albedo.data[i]!)?.ramp;
        const now = rampOf(frame.data[i]!)!;
        const l = 0.3 * lm.rgb[i * 3]! + 0.59 * lm.rgb[i * 3 + 1]! + 0.11 * lm.rgb[i * 3 + 2]!;
        const masonry = mat === 'stone' || mat === 'night';
        const cold = now.ramp === 'night';
        const tan = now.ramp === 'bone' && now.index >= 2 && now.index <= 4 && l > 1.08;
        const held = l > 1.0 && l < HOT_STONE + 0.05 && (now.ramp === 'stone' || now.ramp === 'rust' || now.ramp === 'bone');
        if (!(masonry && (cold || tan || held))) {
          throw new Error(`pixel ${i % FP_W},${Math.floor(i / FP_W)} differs from LightMap.apply (${mat} → ${now.ramp}[${now.index}] at light ${l.toFixed(2)})`);
        }
        hot++;
      }
      expect(same + hot).toBeGreaterThan(FP_W * FP_H * 0.9);
      expect(hot).toBeLessThan(FP_W * FP_H * 0.6);
    }
  });

  it('actorLightFloor: false lets actors sink into the dark', () => {
    const R = new FpRenderer();
    const scene = coreTestScene(0, 0);
    const a = R.render(scene).frame.clone();
    const b = R.render({ ...scene, actorLightFloor: false }).frame;
    let actors = 0;
    let darker = 0;
    for (let i = 0; i < a.data.length; i++) {
      if (!R.g.actor[i] || R.g.emissive[i]) continue;
      actors++;
      if (lum(b.data[i]!) < lum(a.data[i]!)) darker++;
      expect(R.lightMap.rgb[i * 3]!).toBeLessThan(AMBIENT_ACTOR_FLOOR[0]);
    }
    expect(actors).toBeGreaterThan(3000);
    expect(darker).toBeGreaterThan(actors * 0.8); // all but the ink outlines
  });
});

describe('fog', () => {
  const flat = (id: string, c: number): FpTexture => ({ id, buf: new PixelBuffer(TEX, TEX).clear(c) });
  const glow = flat('glow', PAL.gold[6]!);
  glow.emissive = new Uint8Array(TEX * TEX).fill(1);
  // a long corridor: plain bone walls, an emissive end wall
  const map = buildFpMap({
    rows: ['################', '#..............E', '################'],
    legend: { '#': { wall: flat('w', PAL.bone[5]!) }, E: { wall: glow } },
    floor: flat('f', PAL.bone[4]!),
    ceiling: flat('c', PAL.bone[4]!),
  });
  const scene: FpScene = { map, camera: { x: 1.5, y: 1.5, angle: FACING.e }, sprites: [], lights: [], ambient: AMBIENT.lit, fog: FOG.ossuary, tMs: 0 };

  it('darkens with distance in discrete levels toward the fog colour, on-palette', () => {
    const R = new FpRenderer();
    const { frame } = R.render(scene);
    const y = 128; // the horizon row: side wall from 0.7 cells away (x = 0) to the far end (centre)
    const colours = new Set<number>();
    let prev = Infinity;
    for (let x = 0; x < FP_W / 2 - 14; x++) {
      const i = y * FP_W + x;
      const c = frame.data[i]!;
      expect(isOnPalette(c)).toBe(true);
      colours.add(c);
      // nearer the centre = farther away = never brighter (allowing the dithered zone to alternate)
      const l = lum(c);
      expect(l).toBeLessThanOrEqual(prev + 60);
      prev = Math.min(prev, l);
    }
    expect(frame.data[y * FP_W + 2]).toBe(PAL.bone[5]!); // near: untouched
    expect(colours.size).toBeGreaterThanOrEqual(4);
    expect(colours.size).toBeLessThanOrEqual(7); // levels, not a gradient
    // bone fades along its own ramp, then into stone - never onto another hue
    for (const c of colours) expect(['bone', 'stone']).toContain(rampOf(c)!.ramp);
  });

  it('lets emissive pixels keep most of their brightness', () => {
    const R = new FpRenderer();
    const { frame } = R.render(scene);
    const end = frame.data[128 * FP_W + FP_W / 2]!; // the emissive end wall, 13.5 cells away (beyond fog.end)
    expect(rampOf(end)!.ramp).toBe('gold');
    expect(rampOf(end)!.index).toBeGreaterThanOrEqual(3);
    const lit = R.render({ ...scene, fog: { ...FOG.ossuary, emissiveKeep: 0 } }).frame.data[128 * FP_W + FP_W / 2]!;
    expect(lum(lit)).toBeLessThan(lum(end));
  });

  it('is thicker near the floor', () => {
    const R = new FpRenderer();
    const noMist = R.render({ ...scene, fog: { ...FOG.ossuary, floor: 0 } }).frame.clone();
    const mist = R.render({ ...scene, fog: { ...FOG.ossuary, floor: 0.6 } }).frame;
    let floorDarker = 0;
    let ceilingSame = 0;
    for (let x = 0; x < FP_W; x++) {
      for (let y = 180; y < 230; y++) if (lum(mist.data[y * FP_W + x]!) < lum(noMist.data[y * FP_W + x]!)) floorDarker++;
      for (let y = 30; y < 80; y++) if (mist.data[y * FP_W + x] === noMist.data[y * FP_W + x]) ceilingSame++;
    }
    expect(floorDarker).toBeGreaterThan(2000);
    expect(ceilingSame).toBe(FP_W * 50);
  });

  it('cold stone is night: stone in cold light resolves to the night ramp at its value; warm and neutral light do not', () => {
    const t = relightIndexTable();
    const idx = paletteIndexLut();
    const at = (c: number, level: number, cls: number): number => PALETTE_U32[t[(idx[quantizeKey(c)]! * RELIGHT_BINS + Math.min(RELIGHT_BINS - 1, Math.floor((level / RELIGHT_MAX) * RELIGHT_BINS))) * RELIGHT_CLASSES + cls]!]!;
    const COLD = 2;
    for (const step of [3, 5, 7]) {
      for (const level of [0.5, 0.9, 1.2]) {
        const cold = at(PAL.stone[step]!, level, COLD);
        expect(rampOf(cold)!.ramp, `stone[${step}] at ${level}`).toBe('night');
        // the same value plane: within one ramp step of what the plain relight gives
        const plain = relightTable()[(idx[quantizeKey(PAL.stone[step]!)]! * RELIGHT_BINS + Math.min(RELIGHT_BINS - 1, Math.floor((level / RELIGHT_MAX) * RELIGHT_BINS))) * RELIGHT_CLASSES + COLD]!;
        expect(Math.abs(lum(cold) - lum(plain))).toBeLessThan(26);
        expect(rampOf(at(PAL.stone[step]!, level, 0))!.ramp).toBe('stone');
        expect(rampOf(at(PAL.stone[step]!, level, 1))!.ramp).not.toBe('night');
      }
    }
    // ink stays ink, bone stays bone
    expect(at(PAL.stone[0]!, 0.5, COLD)).toBe(PAL.stone[0]!);
    expect(rampOf(at(PAL.bone[5]!, 0.4, COLD))!.ramp).not.toBe('night');
  });

  it('only a hot core bleaches stone: warm stone holds its step up to HOT_STONE, then turns limestone tan', () => {
    const t = relightIndexTable();
    const idx = paletteIndexLut();
    const WARM = 1;
    const at = (c: number, level: number): number => PALETTE_U32[t[(idx[quantizeKey(c)]! * RELIGHT_BINS + Math.min(RELIGHT_BINS - 1, Math.floor((level / RELIGHT_MAX) * RELIGHT_BINS))) * RELIGHT_CLASSES + WARM]!]!;
    for (const step of [4, 6, 8]) {
      const justUnder = at(PAL.stone[step]!, 1.04);
      // the wide skirt of a pool: the same warm stone, not tan
      expect(at(PAL.stone[step]!, 1.2)).toBe(justUnder);
      expect(at(PAL.stone[step]!, HOT_STONE - 0.06)).toBe(justUnder);
      expect(rampOf(justUnder)!.ramp).not.toBe('bone');
      // the core
      expect(rampOf(at(PAL.stone[step]!, HOT_STONE + 0.08))!.ramp).toBe('bone');
    }
    // night masonry answers a fire the way stone of its value does
    expect(rampOf(at(PAL.night[5]!, HOT_STONE + 0.08))!.ramp).toBe('bone');
    expect(rampOf(at(PAL.night[5]!, 0.9))!.ramp).not.toBe('night');
    expect(rampOf(at(PAL.night[5]!, 0.2))!.ramp).toBe('night');
  });

  it('fog tables: level 0 is the palette, the last level sits near the fog colour, and pitch-black ambient dims it', () => {
    const t = buildFogTable(PAL.stone[2]!, 0.9, 5);
    expect(t.table[rampIndex('bone', 5)]).toBe(PAL.bone[5]!);
    const far = t.table[5 * (t.table.length / 6) + rampIndex('bone', 5)]!;
    expect(rampOf(far)!.ramp).toBe('stone');
    expect(lum(far)).toBeLessThan(lum(PAL.stone[5]!));
    // the dungeon's fog is night (style rules v2 #5: distance moves to the fog colour, night[1–2])
    expect(fogColorUnder(FOG.ossuary, AMBIENT.crypt)).toBe(PAL.night[2]!);
    expect(lum(fogColorUnder(FOG.ossuary, AMBIENT.pitch))).toBeLessThan(lum(PAL.night[2]!) * 0.6);
    expect(fogColorUnder(FOG.ossuary, AMBIENT.lit)).toBe(PAL.night[2]!);
  });
});

function rampIndex(ramp: 'bone', i: number): number {
  // palette order: stone (11), bone (8), ...
  return ramp === 'bone' ? 11 + i : i;
}
