/**
 * The v2 polish pass (ADR 0036): full effect coverage (variants by creature tag, carriers in flight, sheets that
 * stand on the floor), screen borders fitted to the view and creeping with their state, light shafts and glare,
 * limb loss by body-part masks, the light raised to look. Driven by a pack painted in code (Node decodes no PNG).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { getItemBase } from '../../../data/items';
import { newGame } from '../../../sim/run';
import type { Hero, ItemInstance } from '../../../sim/types';
import type { ViewModelFrame } from '../../fp/viewmodels';
import { heroAnimClip, heroLookOf, heroView } from './hero';
import { PixelBuffer } from '../../pixel/buffer';
import { PAL, isOnPalette } from '../../pixel/palette';
import { FpRenderer, buildFpMap, fpAnimatedTiles } from '../../fp/core';
import { FP_GLOW } from '../../fp/core/gbuffer';
import { Stage } from '../../fp/scenes/kit';
import { FP_FOCAL } from '../../fp/types';
import { v2ActorCel, v2CelParts, v2PartBits, v2PartCode, v2Texture } from '../../v2/cels';
import { glarePass, projectView, shaftPass, type V2Shaft } from '../../v2/lighting';
import { buildPack } from '../../v2/pack';
import { provideV2Images, setArtSet, setV2Pack, v2Status } from '../../v2/store';
import { V2_PART_COLORS } from '../../v2/types';
import { clearFixture } from '../../v2/__fixtures__/pack';
import { PRISTINE, enemyGib, enemySprite, type EnemyBody } from './actors';
import { RAISE_LIGHT, celDepth, drawV2Screen, drawV2Sheet, raiseLightAt, raisesLight, v2ScreenRole, v2ScreenStrength } from './common';
import { EffectLayer, SPELL_IMPACT_MS, SPELL_RELEASE_MS, V2_CARRIER_ZOOM, v2BodyScale, v2Carrier, v2EffectAt, v2EffectFor } from './effects';
import { placeAmbient, placeMap, stagePlace, type PlaceSpec } from './place';
import { V2_AMBIENT, mapOpenings, stageV2Ambient } from './v2-ambient';
import { hasPart, partGib, severParts } from './v2-wounds';

afterEach(() => {
  setArtSet('v2');
  clearFixture();
});

const hex = (h: string): number => {
  const v = parseInt(h.slice(1), 16);
  return (0xff000000 | ((v & 255) << 16) | (v & 0xff00) | (v >>> 16)) >>> 0;
};
const fx = (id: string, o: Record<string, unknown>): Record<string, unknown> => ({ id, file: 'sheet.png', frameW: 8, frameH: 8, frames: 4, fps: 10, space: 'world', pxPerUnit: 64, ...o });
const sheet = (w: number, h: number, c: number): PixelBuffer => new PixelBuffer(w, h).clear(c);
const spec: PlaceSpec = { dungeon: 'ossuary', roomType: 'combat', depth: 1, variant: 0, seed: 11, lane: true };

/** A pack of effect sheets only, every sheet one flat colour of its own. */
function installFx(extra: Record<string, { json: Record<string, unknown>; buf: PixelBuffer }> = {}): void {
  const sheets: Record<string, { json: Record<string, unknown>; buf: PixelBuffer }> = {
    death_dust: { json: fx('death_dust', { replaces: ['death'] }), buf: sheet(32, 8, PAL.stone[6]!) },
    death_bones: { json: fx('death_bones', { replaces: ['death:undead'] }), buf: sheet(32, 8, PAL.bone[5]!) },
    death_gore: { json: fx('death_gore', { replaces: ['death:beast'], gore: true }), buf: sheet(32, 8, PAL.blood[4]!) },
    fire_burst: { json: fx('fire_burst', { replaces: ['pyre'], blend: 'add', emissive: true }), buf: sheet(32, 8, PAL.ember[1]!) },
    bolt_fire: { json: fx('bolt_fire', { replaces: ['flight:pyre'], loop: true, blend: 'add', emissive: true, pxPerUnit: 160 }), buf: sheet(32, 8, PAL.ember[2]!) },
    holy_seal: { json: fx('holy_seal', { replaces: ['consecrate'], ground: true, anchorY: 8 }), buf: sheet(32, 8, PAL.gold[6]!) },
    ...extra,
  };
  const json: Record<string, unknown> = {};
  const images: Record<string, string> = {};
  for (const [id, s] of Object.entries(sheets)) {
    json[`/assets/v2/fx/${id}/fx.json`] = s.json;
    images[`/assets/v2/fx/${id}/sheet.png`] = `blob:${id}`;
  }
  setV2Pack(buildPack(json, images));
  provideV2Images(Object.entries(sheets).map(([id, s]) => [`fx/${id}/sheet.png`, s.buf] as const));
}

describe('full effect coverage: variants, carriers, sheets on the floor', () => {
  it('an effect that happens to a kind of creature plays the sheet of that kind; a bloody variant never with gore off', () => {
    installFx();
    expect(v2EffectFor('death', ['undead', 'human'], 'world', 'full')?.id).toBe('death_bones');
    expect(v2EffectFor('death', ['human'], 'world', 'full')?.id).toBe('death_dust');
    expect(v2EffectFor('death', undefined, 'world', 'full')?.id).toBe('death_dust');
    expect(v2EffectFor('death', ['beast'], 'world', 'reduced')?.id).toBe('death_gore');
    // gore off: the bloody variant is passed over for the next tag, then the plain sheet
    expect(v2EffectFor('death', ['beast', 'undead'], 'world', 'off')?.id).toBe('death_bones');
    expect(v2EffectFor('death', ['beast'], 'world', 'off')?.id).toBe('death_dust');
    setArtSet('legacy');
    expect(v2EffectFor('death', ['undead'], 'world', 'full')).toBeUndefined();
  });

  it('a carrier that shows blood never plays with gore off: the dry one, else the procedural carrier', () => {
    installFx({
      blood_sign: { json: fx('blood_sign', { replaces: ['cast:sanguine_lance'], gore: true }), buf: sheet(32, 8, PAL.blood[3]!) },
      blood_lance: { json: fx('blood_lance', { replaces: ['flight:sanguine_lance'], loop: true, gore: true, pxPerUnit: 160 }), buf: sheet(32, 8, PAL.blood[4]!) },
      hemo_cast: { json: fx('hemo_cast', { replaces: ['cast:hemorrhage'], gore: true }), buf: sheet(32, 8, PAL.blood[2]!) },
      hemo_flight: { json: fx('hemo_flight', { replaces: ['flight:hemorrhage'], loop: true, pxPerUnit: 160 }), buf: sheet(32, 8, PAL.crimson[0]!) },
    });
    expect(v2Carrier('sanguine_lance', 'cast', 'full')?.id).toBe('blood_sign');
    expect(v2Carrier('sanguine_lance', 'flight', 'reduced')?.id).toBe('blood_lance');
    expect(v2Carrier('sanguine_lance', 'cast', 'off')).toBeUndefined();
    expect(v2Carrier('sanguine_lance', 'flight', 'off')).toBeUndefined();
    // a bloody sign in the hand is passed over for the dry flight sheet
    expect(v2Carrier('hemorrhage', 'cast', 'off')?.id).toBe('hemo_flight');
    // the layer asks with its own setting: with gore off the bloody carrier is never staged
    const st0 = new Stage(placeMap(spec), { x: 1.35, y: 3.5, angle: 0 }, 80, 0);
    const layer = new EffectLayer();
    const flown = (gore: 'full' | 'off'): number => {
      const layer = new EffectLayer();
      layer.gore = gore;
      layer.add({ id: 'sanguine_lance', spell: 'sanguine_lance', at: { x: 5, y: 3.5, z: 0.5 }, from: { x: 1.6, y: 3.7, z: 0.4 }, t0: 0, seed: 3 });
      const clock = (SPELL_RELEASE_MS + SPELL_IMPACT_MS) / 2;
      layer.stage(new Stage(st0.map, st0.camera, 80, clock), clock);
      return layer.drawn.carriers;
    };
    expect(flown('full')).toBe(1);
    expect(flown('off')).toBe(0); // the procedural carrier flies instead
  });

  it('a spell is the pack\'s from the hand to the impact: its sign gathering, its carrier crossing the hall, then the impact sheet', () => {
    installFx();
    expect(v2Carrier('pyre', 'flight', 'full')?.id).toBe('bolt_fire');
    // no `cast:` sheet: the gathering sign is the flight sheet (growing)
    expect(v2Carrier('pyre', 'cast', 'full')?.id).toBe('bolt_fire');
    expect(v2Carrier('rime_shard', 'flight', 'full')).toBeUndefined();
    const st0 = new Stage(placeMap(spec), { x: 1.35, y: 3.5, angle: 0 }, 80, 0);
    const from = { x: 1.6, y: 3.7, z: 0.4 };
    const at = { x: 5, y: 3.5, z: 0.5 };
    const layer = new EffectLayer();
    layer.add({ id: 'pyre', spell: 'pyre', at, from, t0: 0, seed: 3 });
    const staged = (clock: number): { carrier: boolean; impact: boolean; scale: number | undefined; x: number } => {
      const st = new Stage(st0.map, st0.camera, 80, clock);
      layer.stage(st, clock);
      const c = st.sprites.find((b) => b.sprite.pxPerUnit === 160);
      return { carrier: !!c, impact: st.sprites.some((b) => b.sprite.pxPerUnit === 64), scale: c?.scale, x: c?.x ?? 0 };
    };
    // in the hand: the sign, small — never coarser than V2_CARRIER_ZOOM screen pixels per sheet pixel
    const hand = staged(SPELL_RELEASE_MS - 150);
    expect(hand).toMatchObject({ carrier: true, impact: false });
    expect(layer.drawn).toMatchObject({ carriers: 1, v2: 0, legacy: 0 });
    const zoom = FP_FOCAL / st0.depth(from.x, from.y) / 160;
    expect(zoom).toBeGreaterThan(V2_CARRIER_ZOOM);
    expect((hand.scale ?? 1) * zoom).toBeLessThanOrEqual(V2_CARRIER_ZOOM + 1e-6);
    // on its way: the carrier has left the hand toward the target
    const way = staged((SPELL_RELEASE_MS + SPELL_IMPACT_MS) / 2);
    expect(way.carrier).toBe(true);
    expect(way.x).toBeGreaterThan(from.x + 0.5);
    expect(way.x).toBeLessThan(at.x);
    // landed: the impact sheet, no carrier, nothing procedural
    const hit = staged(SPELL_IMPACT_MS + 60);
    expect(hit).toMatchObject({ carrier: false, impact: true });
    expect(layer.drawn).toMatchObject({ carriers: 0, v2: 1, legacy: 0 });
    // under the legacy set nothing of it is a sheet
    setArtSet('legacy');
    const l2 = new EffectLayer();
    l2.add({ id: 'pyre', spell: 'pyre', at, from, t0: 0, seed: 3 });
    l2.stage(new Stage(st0.map, st0.camera, 80, 700), 700);
    expect(l2.drawn).toMatchObject({ carriers: 0, v2: 0 });
  });

  it('a death keeps the figure\'s own dissolve and plays the sheet with it, sized for the body; a seal lies on the floor', () => {
    installFx();
    const subject = { buf: sheet(40, 120, PAL.bone[4]!), ox: 20, oy: 120, pxPerUnit: 100 };
    // a body 1.2 units tall: 1.2 / 0.85 of the size the sheet is authored for
    expect(v2BodyScale(subject)).toBeCloseTo(1.2 / 0.85, 5);
    expect(v2BodyScale(undefined)).toBe(1);
    const layer = new EffectLayer();
    layer.add({ id: 'death', at: { x: 4, y: 3.5, z: 0 }, t0: 0, seed: 2, subject, tags: ['undead'] });
    const st = new Stage(placeMap(spec), { x: 1.35, y: 3.5, angle: 0 }, 80, 100);
    layer.stage(st, 100);
    const own = st.sprites.filter((b) => b.actor);
    const drawn = st.sprites.filter((b) => !b.actor);
    expect(own.length).toBe(1);
    expect(drawn.length).toBe(1);
    expect(drawn[0]!.sprite.buf.data[0]).toBe(PAL.bone[5]);
    expect(drawn[0]!.scale).toBeCloseTo(1.2 / 0.85, 5);
    expect(st.points.length).toBe(0);
    // `"ground": true`: at the floor under the point, whatever part was struck
    const seal = v2EffectFor('consecrate', undefined, 'world', 'full')!;
    expect(seal.ground).toBe(true);
    expect(v2EffectAt(seal, 0, { x: 3, y: 3, z: 0.6 })!.billboard.z).toBe(0);
    expect(v2EffectAt(v2EffectFor('pyre', undefined, 'world', 'full')!, 0, { x: 3, y: 3, z: 0.6 })!.billboard.z).toBe(0.6);
  });
});

describe('screen borders: fitted to the view, creeping with their state, clear in the middle', () => {
  /** A 32 × 18 border sheet drawn 2× on a 64 × 36 frame: a ring 4 deep at the sides, 3 at top and bottom. */
  const border = (c: number): PixelBuffer => {
    const b = new PixelBuffer(32, 18);
    for (let y = 0; y < 18; y++) for (let x = 0; x < 32; x++) if (x < 4 || x >= 28 || y < 3 || y >= 15) b.set(x, y, c);
    return b;
  };
  const RED = PAL.blood[4]!;
  const install = (): void =>
    installFx({
      low_hp: { json: { id: 'low_hp', file: 'sheet.png', frameW: 32, frameH: 18, frames: 1, fps: 1, loop: true, space: 'screen', scale: 2, replaces: ['bleed'], gore: true }, buf: border(RED) },
      darkness: { json: { id: 'darkness', file: 'sheet.png', frameW: 32, frameH: 18, frames: 1, fps: 1, loop: true, space: 'screen', scale: 2 }, buf: border(PAL.night[1]!) },
      screen_burn: { json: { id: 'screen_burn', file: 'sheet.png', frameW: 32, frameH: 18, frames: 1, fps: 1, loop: true, space: 'screen', scale: 2, blend: 'add', replaces: ['burn'] }, buf: border(PAL.ember[1]!) },
      screen_hurt: { json: { id: 'screen_hurt', file: 'sheet.png', frameW: 32, frameH: 18, frames: 2, fps: 10, space: 'screen', scale: 2, replaces: ['screen:hurt'] }, buf: (() => { const b = new PixelBuffer(64, 18); b.blit(border(PAL.crimson[1]!), 0, 0); return b; })() },
    });
  const BG = PAL.stone[3]!;
  const frame = (): PixelBuffer => new PixelBuffer(64, 36).clear(BG);

  it('a sheet authored at half size covers the frame at `scale` 2, pixel for 2 × 2 pixels', () => {
    install();
    const f = frame();
    const def = { id: 'low_hp', file: 'fx/low_hp/sheet.png', frameW: 32, frameH: 18, frames: 1, fps: 1, anchorX: 16, anchorY: 9, blend: 'normal' as const, emissive: false, space: 'screen' as const, pxPerUnit: 128, loop: true, replaces: [], over: false, gore: true, scale: 2 };
    expect(drawV2Sheet(f, def, 0)).toBe(true);
    expect([f.get(0, 0), f.get(7, 20), f.get(8, 20), f.get(63, 35), f.get(32, 5), f.get(32, 6), f.get(32, 18)]).toEqual([RED, RED, BG, RED, RED, BG, BG]);
    // without the scale the same sheet is a small one, centred by its anchor
    const g = frame();
    drawV2Sheet(g, { ...def, scale: 1 }, 0);
    expect([g.get(0, 0), g.get(16, 9), g.get(47, 26), g.get(48, 27)]).toEqual([BG, RED, RED, BG]);
    // the placement of a cel is made once per geometry and kept: the same draws again, another view its own
    const again = frame();
    drawV2Sheet(again, def, 0);
    expect(again.data).toEqual(f.data);
    const fitted = frame();
    drawV2Sheet(fitted, def, 0, 1, { rect: { x: 0, y: 4, w: 64, h: 24 } });
    expect([fitted.get(0, 3), fitted.get(0, 4), fitted.get(0, 27), fitted.get(0, 28)]).toEqual([BG, RED, RED, BG]);
    const again2 = frame();
    drawV2Sheet(again2, def, 0);
    expect(again2.data).toEqual(f.data);
  });

  it('is fitted to the visible view: its top half hangs from the view\'s top, its bottom half stands on the view\'s bottom', () => {
    install();
    const f = frame();
    const view = { x: 0, y: 4, w: 64, h: 24 };
    drawV2Screen(f, { tMs: 0, hpPct: 0.01, view });
    // nothing outside the view (a top strip, the deck)
    for (let x = 0; x < 64; x += 7) {
      expect(f.get(x, 3)).toBe(BG);
      expect(f.get(x, 28)).toBe(BG);
    }
    // both rims are inside it, the middle is clear
    expect(f.get(32, 4)).toBe(RED);
    expect(f.get(32, 27)).toBe(RED);
    expect(f.get(1, 16)).toBe(RED);
    expect(f.get(62, 16)).toBe(RED);
    expect(f.get(32, 16)).toBe(BG);
  });

  it('creeps: a state that has just begun is a thin frame, the same state at its worst the whole border', () => {
    install();
    const depth = celDepth(border(RED));
    // deepest in the corners (city-block steps to the nearest clear pixel), shallowest where it reaches into the view
    expect(depth.max).toBe(7);
    expect([depth.depth[9 * 32 + 0], depth.depth[9 * 32 + 3], depth.depth[9 * 32 + 4]]).toEqual([4, 1, 0]);
    const covered = (hpPct: number, tMs = 450): number => {
      const f = frame();
      drawV2Screen(f, { tMs, hpPct });
      let n = 0;
      for (const c of f.data) if (c === RED) n++;
      return n;
    };
    const mild = covered(0.34);
    const bad = covered(0.01);
    expect(mild).toBeGreaterThan(0);
    expect(bad).toBeGreaterThan(mild);
    // the rim itself is there from the start: what goes first is what reaches into the view
    const f = frame();
    drawV2Screen(f, { tMs: 450, hpPct: 0.34 });
    expect(f.get(0, 18)).toBe(RED);
    // nothing when the state is not there, nothing bloody with gore off
    expect(covered(0.5)).toBe(0);
    const off = frame();
    expect(drawV2Screen(off, { tMs: 0, hpPct: 0.01, gore: 'off' })).toBe(0);
    // strengths: monotonic in the state, zero outside it
    expect(v2ScreenStrength('darkness', { tMs: 0, light: 60 })).toBe(0);
    expect(v2ScreenStrength('darkness', { tMs: 0, light: 0 })).toBe(1);
    expect(v2ScreenStrength('darkness', { tMs: 0, light: 20 })).toBeLessThan(v2ScreenStrength('darkness', { tMs: 0, light: 5 }));
    expect(v2ScreenStrength('madness', { tMs: 0, stress: 99 })).toBe(0);
    expect(v2ScreenStrength('madness', { tMs: 0, stress: 120 })).toBeLessThan(v2ScreenStrength('madness', { tMs: 0, stress: 190 }));
    expect(v2ScreenStrength('madness', { tMs: 0, stress: 0, afflicted: true })).toBe(1);
    expect(v2ScreenStrength('low_hp', { tMs: 0, hpPct: 0.2, deathsDoor: true })).toBe(0);
  });

  it('an `add` sheet is light: it shows over the dark and never darkens what is brighter', () => {
    install();
    const layer = new EffectLayer();
    const dark = new PixelBuffer(64, 36).clear(PAL.night[0]!);
    layer.drawScreen(dark, 0, ['burn']);
    expect(dark.get(0, 18)).toBe(PAL.ember[1]);
    expect(dark.get(32, 18)).toBe(PAL.night[0]);
    expect(layer.drawn).toMatchObject({ screenV2: 1, screenLegacy: 0 });
    const bright = new PixelBuffer(64, 36).clear(PAL.bone[7]!);
    new EffectLayer().drawScreen(bright, 0, ['burn']);
    expect(bright.get(0, 18)).toBe(PAL.bone[7]);
    for (const c of dark.data) expect(isOnPalette(c)).toBe(true);
  });

  it('a `hurt` sheet of the pack takes the place of the procedural edge pulse; a one-shot role plays as it fades', () => {
    install();
    expect(v2ScreenRole('hurt')).toBe(true);
    expect(v2ScreenRole('heal')).toBe(false);
    const f = frame();
    // just struck: its first frame; half faded: its second (empty here)
    expect(drawV2Screen(f, { tMs: 5000, hurt: 1 })).toBe(1);
    expect(f.get(0, 18)).toBe(PAL.crimson[1]);
    const g = frame();
    drawV2Screen(g, { tMs: 5000, hurt: 0.4 });
    expect(g.get(0, 18)).toBe(BG);
    setArtSet('legacy');
    expect(v2ScreenRole('hurt')).toBe(false);
  });
});

describe('light you can see: shafts and glare (v2/lighting)', () => {
  const R = new FpRenderer(160, 90);
  const map = placeMap(spec);
  const base = { map, camera: { x: 1.35, y: 3.5, angle: 0, horizon: 45, cx: 80 }, sprites: [], lights: [], ambient: [0.3, 0.3, 0.34] as [number, number, number], fog: { start: 1e8, end: 2e8, max: 0, floor: 0 }, tMs: 0 };
  const lum = (c: number): number => (c & 255) + ((c >>> 8) & 255) + ((c >>> 16) & 255);

  it('a shaft lights what is seen through it, stipples the lit air, and leaves what stands in front alone', () => {
    const plain = R.render(base).frame.clone();
    const shaft: V2Shaft = { x0: 4.5, y0: 3.9, z0: map.ceilingHeight, x1: 4.5, y1: 3.5, z1: 0, r0: 0.2, r1: 0.4, color: [0.55, 0.68, 0.9], strength: 0.9, haze: [PAL.night[4]!, PAL.night[6]!] };
    const lit = R.render({ ...base, passes: [shaftPass([shaft])] }).frame.clone();
    const foot = projectView(R.view, 4.5, 3.5, 0)!;
    const x = Math.round(foot.sx);
    const y = Math.round(foot.sy) - 6;
    // inside the shaft the frame is brighter and some of its pixels are the haze itself
    let brighter = 0;
    let haze = 0;
    let changedFar = 0;
    for (let yy = y - 12; yy <= y; yy++) {
      for (let xx = x - 6; xx <= x + 6; xx++) {
        const i = yy * R.w + xx;
        if (lum(lit.data[i]!) > lum(plain.data[i]!)) brighter++;
        if (lit.data[i] === PAL.night[4] || lit.data[i] === PAL.night[6]) haze++;
      }
    }
    expect(brighter).toBeGreaterThan(40);
    expect(haze).toBeGreaterThan(10);
    // far from it nothing changed
    for (let yy = 2; yy < 88; yy += 5) for (let xx = 2; xx < 40; xx += 3) if (lit.data[yy * R.w + xx] !== plain.data[yy * R.w + xx]) changedFar++;
    expect(changedFar).toBe(0);
    for (let k = 0; k < lit.data.length; k += 7) expect(isOnPalette(lit.data[k]!)).toBe(true);
    // a figure standing in front of the shaft is not drawn over
    const body = { sprite: { buf: new PixelBuffer(60, 90).clear(PAL.bone[4]!), ox: 30, oy: 90, pxPerUnit: 60 }, x: 2.6, y: 3.5, actor: true };
    const alone = R.render({ ...base, sprites: [body] }).frame.clone();
    const both = R.render({ ...base, sprites: [body], passes: [shaftPass([shaft])] }).frame;
    const p = projectView(R.view, 2.6, 3.5, 0.5)!;
    const pi = Math.round(p.sy) * R.w + Math.round(p.sx);
    expect(both.data[pi]).toBe(alone.data[pi]);
  });

  it('a flame that is seen glares; one behind a wall does not', () => {
    const plain = R.render(base).frame.clone();
    const seen = R.render({ ...base, passes: [glarePass([{ x: 5, y: 3.5, z: 0.6, radius: 0.5, color: [1.15, 0.98, 0.8], strength: 0.9 }])] }).frame.clone();
    let lifted = 0;
    for (let i = 0; i < seen.data.length; i++) if (lum(seen.data[i]!) > lum(plain.data[i]!)) lifted++;
    expect(lifted).toBeGreaterThan(30);
    // (30, 3.5) lies beyond the hall's end wall
    const hidden = R.render({ ...base, passes: [glarePass([{ x: 30, y: 3.5, z: 0.6, radius: 6, color: [1.15, 0.98, 0.8], strength: 0.9 }])] }).frame;
    expect([...hidden.data]).toEqual([...plain.data]);
  });

  it('a v2 place is staged with its air — and a legacy one with none of it', () => {
    installFx({ dust_motes: { json: fx('dust_motes', { loop: true, blend: 'add', emissive: true }), buf: sheet(32, 8, PAL.night[7]!) }, ember_drift: { json: fx('ember_drift', { loop: true, blend: 'add', emissive: true }), buf: sheet(32, 8, PAL.ember[1]!) } });
    const st = stagePlace(spec, 80, 0);
    const air = placeAmbient();
    // the ossuary's vault is cracked: shafts fall through it, with their motes; its fires glare
    expect(air.shafts).toBeGreaterThan(0);
    expect(air.glares).toBeGreaterThan(0);
    expect(air.sprites).toBeGreaterThan(0);
    expect(st.passes.length).toBeGreaterThan(0);
    expect(st.fires.length).toBeGreaterThan(0);
    // a procedural "shaft" billboard is not left on a v2 stage beside the real light
    for (const s of st.shafts) expect(st.sprites.includes(s.billboard)).toBe(false);
    // staging is deterministic
    expect(stageV2Ambient(new Stage(st.map, st.camera, 80, 0), { dungeon: 'ossuary', seed: 11, light: 80 }).shafts).toBe(stageV2Ambient(new Stage(st.map, st.camera, 80, 0), { dungeon: 'ossuary', seed: 11, light: 80 }).shafts);
    expect(V2_AMBIENT.maxShafts).toBeGreaterThan(0);
    setArtSet('legacy');
    const legacy = stagePlace(spec, 80, 0);
    expect(placeAmbient()).toEqual({ shafts: 0, glares: 0, sprites: 0 });
    expect(legacy.passes.length).toBe(0);
  });

  it('finds the openings of a map from its tiles: a grate in the vault, an open shaft, a glazed window', () => {
    // the cathedral's nave has glazed windows in its side walls
    const nave = placeMap({ ...spec, dungeon: 'crimson_cathedral' });
    const windows = mapOpenings(nave).filter((o) => o.kind === 'window');
    expect(windows.length).toBeGreaterThan(0);
    for (const w of windows) {
      expect(w.z0).toBeGreaterThan(0.5);
      // it lands inside the room, on an open cell
      expect(nave.walls[Math.floor(w.y1) * nave.w + Math.floor(w.x1)]).toBe(0);
    }
    // a fight's lane is kept clear: the light falls shorter
    const short = mapOpenings(nave, V2_AMBIENT.window.laneReach).filter((o) => o.kind === 'window');
    expect(Math.hypot(short[0]!.x1 - short[0]!.x0, short[0]!.y1 - short[0]!.y0)).toBeLessThan(Math.hypot(windows[0]!.x1 - windows[0]!.x0, windows[0]!.y1 - windows[0]!.y0));
  });
});

describe('limb loss on a painted actor (body-part masks)', () => {
  const HEAD = hex(V2_PART_COLORS.head!);
  const ARM_L = hex(V2_PART_COLORS.armL!);
  /** One 20 × 30 cell: a trunk, a head on it, an arm at the viewer's right — and the mask that says so. */
  function install(): void {
    const body = new PixelBuffer(20 * 2, 30);
    const mask = new PixelBuffer(20 * 2, 30);
    for (let f = 0; f < 2; f++) {
      body.fillRect(f * 20 + 6, 8, 8, 20, PAL.rust[4]!); // trunk
      body.fillRect(f * 20 + 7, 2, 6, 6, PAL.bone[5]!); // head
      body.fillRect(f * 20 + 14, 10, 4, 10, PAL.steel[5]!); // the creature's left arm
      mask.fillRect(f * 20 + 7, 2, 6, 6, HEAD);
      // frame 1 hides the arm from the mask (a pose the heuristic could not read)
      if (f === 0) mask.fillRect(f * 20 + 14, 10, 4, 10, ARM_L);
    }
    const actor = { id: 'skeleton_soldier', heightUnits: 0.12, ranks: { '1': { file: 'r1.png', cellW: 20, cellH: 30, anchorX: 10, anchorY: 28 } }, clips: { idle: { row: 0, frames: 2, fps: 2, loop: true }, attack: { row: 0, frames: 1, fps: 2 } } };
    const pack = buildPack({ '/assets/v2/actors/skeleton_soldier/actor.json': actor }, { '/assets/v2/actors/skeleton_soldier/r1.png': 'a', '/assets/v2/actors/skeleton_soldier/r1.parts.png': 'b' });
    // the mask is found beside the sheet, as an emissive mask is
    expect(pack.actors.get('skeleton_soldier')!.ranks[0]!.parts).toBe('actors/skeleton_soldier/r1.parts.png');
    setV2Pack(pack);
    provideV2Images([['actors/skeleton_soldier/r1.png', body], ['actors/skeleton_soldier/r1.parts.png', mask]]);
  }
  const count = (b: PixelBuffer, c?: number): number => b.data.reduce((n, v) => n + (c === undefined ? (v >>> 24 !== 0 ? 1 : 0) : v === c ? 1 : 0), 0);
  const sever = (part: string): EnemyBody => ({ parts: [{ id: part as never, condition: 'severed', hp: 0, maxHp: 8 }], hp: 20, maxHp: 22 });

  it('reads the mask per cel: which pixel is which part', () => {
    install();
    const cel = v2ActorCel('skeleton_soldier', 0, 'idle', 0)!;
    const parts = v2CelParts(cel)!;
    expect(parts.length).toBe(cel.buf.w * cel.buf.h);
    expect(hasPart(parts, v2PartCode('head'))).toBe(true);
    expect(hasPart(parts, v2PartCode('armL'))).toBe(true);
    expect(hasPart(parts, v2PartCode('armR'))).toBe(false);
    // a beast's fore leg is marked with the arm's colour; the trunk has no code
    expect(v2PartCode('foreL')).toBe(v2PartCode('armL'));
    expect(v2PartCode('torso')).toBe(0);
    expect(parts.filter((c) => c === v2PartCode('armL')).length).toBe(40);
  });

  it('cuts a severed part out of the cel and paints the stump — at every gore setting; how wet it looks follows the setting', () => {
    install();
    const whole = enemySprite('skeleton_soldier', { rank: 1, pose: 'idle', tMs: 0, body: PRISTINE });
    const arm = count(whole.buf, PAL.steel[5]!);
    expect(arm).toBe(40);
    for (const gore of ['full', 'reduced', 'off'] as const) {
      const cut = enemySprite('skeleton_soldier', { rank: 1, pose: 'idle', tMs: 0, body: sever('armL'), gore });
      expect(count(cut.buf, PAL.steel[5]!)).toBe(0);
      expect(count(cut.buf)).toBe(count(whole.buf) - arm);
      // the head is still on, the trunk still there, and the cut is marked on what is left
      expect(count(cut.buf, PAL.bone[5]!)).toBeGreaterThan(20);
      const marked = count(cut.buf) - count(cut.buf, PAL.rust[4]!) - count(cut.buf, PAL.bone[5]!);
      expect(marked).toBeGreaterThan(0);
      const red = cut.buf.data.some((c) => c === PAL.blood[3] || c === PAL.blood[4] || c === PAL.blood[5] || c === PAL.blood[2] || c === PAL.blood[1] || c === PAL.blood[0]);
      expect(red).toBe(gore !== 'off');
      for (const c of cut.buf.data) if (c >>> 24 !== 0) expect(isOnPalette(c)).toBe(true);
    }
    // the same body, the same cel: the same pixels (cached)
    expect(enemySprite('skeleton_soldier', { rank: 1, pose: 'idle', tMs: 0, body: sever('armL') })).toBe(enemySprite('skeleton_soldier', { rank: 1, pose: 'idle', tMs: 0, body: sever('armL') }));
    // a part the cel does not mark (frame 1 of the idle hides the arm) is left on, with the painted stump of before
    const unread = enemySprite('skeleton_soldier', { rank: 1, pose: 'idle', tMs: 600, body: sever('armL') });
    expect(count(unread.buf)).toBe(count(whole.buf));
    // a part the mask never names cannot be cut
    expect(count(enemySprite('skeleton_soldier', { rank: 1, pose: 'idle', tMs: 0, body: sever('legL') }).buf)).toBe(count(whole.buf));
  });

  it('a severed part stays severed while the body sinks in a death made up from the idle (no `dying` row)', () => {
    install();
    const whole = enemySprite('skeleton_soldier', { rank: 1, pose: 'idle', tMs: 0, body: PRISTINE });
    let sinking = 0;
    for (const tMs of [150, 300, 450, 600, 750]) {
      const pristine = enemySprite('skeleton_soldier', { rank: 1, pose: 'dying', tMs, body: PRISTINE });
      const cut = enemySprite('skeleton_soldier', { rank: 1, pose: 'dying', tMs, body: sever('armL') });
      if (pristine.buf.h >= whole.buf.h || count(pristine.buf, PAL.steel[5]!) === 0) continue;
      // sunk part of the way, the arm still standing above the floor line in the pristine body …
      sinking++;
      // … and cut out of the severed one (not just painted over: its pixels are gone)
      expect(count(cut.buf, PAL.steel[5]!), `${tMs} ms`).toBe(0);
      expect(count(cut.buf), `${tMs} ms`).toBe(count(pristine.buf) - count(pristine.buf, PAL.steel[5]!));
    }
    expect(sinking).toBeGreaterThan(0);
  });

  it('knows which parts a cel holds without scanning its map again (bits made with the map)', () => {
    install();
    const cel = v2ActorCel('skeleton_soldier', 0, 'idle', 0)!;
    const parts = v2CelParts(cel)!;
    expect(v2PartBits(parts)).toBe((1 << (v2PartCode('head') - 1)) | (1 << (v2PartCode('armL') - 1)));
    // the cel of frame 1 has no arm in its map
    const other = v2CelParts(v2ActorCel('skeleton_soldier', 0, 'idle', 1)!)!;
    expect(hasPart(other, v2PartCode('armL'))).toBe(false);
    expect(hasPart(other, v2PartCode('head'))).toBe(true);
    // a map made elsewhere (a cropped one) is read once and remembered
    const copy = parts.slice();
    expect(v2PartBits(copy)).toBe(v2PartBits(parts));
    copy.fill(0);
    expect(hasPart(copy, v2PartCode('head'))).toBe(true); // (remembered: maps are never written after they are made)
  });

  it('throws the part as a gib of the figure\'s own pixels, turned in eighths', () => {
    install();
    const gib = enemyGib('skeleton_soldier', 'armL', 1, 0)!;
    expect([gib.buf.w, gib.buf.h]).toEqual([4, 10]);
    expect(gib.pxPerUnit).toBeCloseTo(FP_FOCAL / 1.5, 6);
    expect([gib.ox, gib.oy]).toEqual([2, 5]);
    // its own steel, its cut end soaked where it touched the trunk
    expect(count(gib.buf, PAL.steel[5]!)).toBeGreaterThan(20);
    expect(count(gib.buf)).toBe(40);
    expect(count(gib.buf, PAL.steel[5]!)).toBeLessThan(40);
    const turned = enemyGib('skeleton_soldier', 'armL', 1, 2)!;
    expect([turned.buf.w, turned.buf.h]).toEqual([10, 4]);
    expect(count(turned.buf)).toBe(40);
    expect(count(enemyGib('skeleton_soldier', 'armL', 1, 1)!.buf)).toBeGreaterThan(25);
    // gore off: the part still flies, dry
    expect(count(enemyGib('skeleton_soldier', 'armL', 1, 0, undefined, 'off')!.buf, PAL.steel[5]!)).toBe(40);
    // no mask for the part: the legacy gib (another drawing)
    const legacy = enemyGib('skeleton_soldier', 'legL', 1, 0);
    expect(legacy === null || legacy.buf.w !== 4).toBe(true);
    // the pieces themselves
    const cel = v2ActorCel('skeleton_soldier', 0, 'idle', 0)!;
    const parts = v2CelParts(cel)!;
    expect(partGib(cel, parts, 0, 0, { gore: 'full', blood: 'undead' })).toBeNull();
    expect(severParts(cel, parts, [], { gore: 'full', blood: 'undead' })).toBe(cel);
    expect(severParts(cel, parts, [v2PartCode('armR')], { gore: 'full', blood: 'undead' })).toBe(cel);
  });
});

describe('animated textures of the pack (env.json `frames`)', () => {
  /** A dungeon pack with one animated floor (3 frames in a row), one animated wall with a flame mask, one still. */
  function install(waterW = 64 * 3): void {
    const water = new PixelBuffer(waterW, 64);
    for (let k = 0; k * 64 < waterW; k++) water.fillRect(k * 64, 0, 64, 64, PAL.teal[2 + k]!);
    const niche = new PixelBuffer(64 * 2, 64).clear(PAL.stone[5]!);
    const emit = new PixelBuffer(64 * 2, 64);
    // the flame: at (30, 10) on frame 0, one texel to the right on frame 1
    for (const [k, x] of [[0, 30], [1, 31]] as const) {
      niche.fillRect(k * 64 + x, 10, 2, 3, PAL.ember[2]!);
      emit.fillRect(k * 64 + x, 10, 2, 3, 0xffffffff);
    }
    const env = {
      dungeon: 'drowned_abbey',
      textures: {
        flooded_flags: { file: 'water/flooded_flags.png', frames: 3, fps: 6 },
        skull_niche: { file: 'tex/skull_niche.png', emit: 'tex/skull_niche.emit.png', frames: 2, fps: 4 },
        tidal_ashlar: { file: 'tex/tidal_ashlar.png' },
      },
      props: {},
    };
    const files = ['water/flooded_flags.png', 'tex/skull_niche.png', 'tex/skull_niche.emit.png', 'tex/tidal_ashlar.png'];
    setV2Pack(buildPack({ '/assets/v2/env/drowned_abbey/env.json': env }, Object.fromEntries(files.map((f) => [`/assets/v2/env/drowned_abbey/${f}`, 'u']))));
    provideV2Images([
      ['env/drowned_abbey/water/flooded_flags.png', water],
      ['env/drowned_abbey/tex/skull_niche.png', niche],
      ['env/drowned_abbey/tex/skull_niche.emit.png', emit],
      ['env/drowned_abbey/tex/tidal_ashlar.png', new PixelBuffer(64, 64).clear(PAL.stone[4]!)],
    ]);
  }

  it('every frame of the sheet is cut, with its own emissive mask; frame 0 is the still', () => {
    install();
    const water = v2Texture('drowned_abbey', 'flooded_flags', true)!;
    expect([water.buf.w, water.buf.h]).toEqual([64, 64]);
    expect(water.frames?.length).toBe(3);
    expect(water.fps).toBe(6);
    expect(water.frames![0]!.buf).toBe(water.buf);
    expect(water.frames!.map((f) => f.buf.get(5, 5))).toEqual([PAL.teal[2], PAL.teal[3], PAL.teal[4]]);
    expect(water.authored).toBe(true);
    // no emissive pixel: no halo asked for
    expect(water.glow).toBeUndefined();
    const niche = v2Texture('drowned_abbey', 'skull_niche')!;
    expect(niche.frames?.length).toBe(2);
    expect(niche.fps).toBe(4);
    expect(niche.glow).toBe(true);
    expect([niche.frames![0]!.emissive![10 * 64 + 30], niche.frames![0]!.emissive![10 * 64 + 32]]).toEqual([1, 0]);
    expect([niche.frames![1]!.emissive![10 * 64 + 30], niche.frames![1]!.emissive![10 * 64 + 32]]).toEqual([0, 1]);
    // a still stays a still
    expect(v2Texture('drowned_abbey', 'tidal_ashlar')!.frames).toBeUndefined();
    setArtSet('legacy');
    expect(v2Texture('drowned_abbey', 'flooded_flags', true)).toBeUndefined();
  });

  it('the map plays them by the scene\'s time, each at its own fps, and the frame is on the palette', () => {
    install();
    const water = v2Texture('drowned_abbey', 'flooded_flags', true)!;
    const niche = v2Texture('drowned_abbey', 'skull_niche')!;
    const wall = v2Texture('drowned_abbey', 'tidal_ashlar')!;
    const map = buildFpMap({ rows: ['#####', '#...N', '#####'], legend: { '#': { wall }, N: { wall: niche } }, floor: water, ceiling: wall, wallHeight: 1 });
    const R = new FpRenderer(160, 90);
    // (the gaze tipped down: at this frame size the floor before the end wall lies below a level horizon's last row)
    const shot = (tMs: number): PixelBuffer => R.render({ map, camera: { x: 1.5, y: 1.5, angle: 0, horizon: 0 }, sprites: [], lights: [], ambient: [1, 1, 1], fog: { start: 1e8, end: 2e8, max: 0, floor: 0 }, tMs, unlit: true }).frame.clone();
    const floor = 86 * 160 + 80;
    // 6 fps: a new frame of water every 167 ms, wrapping after three
    expect([0, 170, 340, 510].map((t) => shot(t).data[floor])).toEqual([PAL.teal[2], PAL.teal[3], PAL.teal[4], PAL.teal[2]]);
    expect(fpAnimatedTiles(map).map((t) => [t.id, t.frames])).toEqual([['v2_drowned_abbey_flooded_flags', 3], ['v2_drowned_abbey_skull_niche', 2]]);
    // the niche's flame moves at 4 fps: still on its first frame at 170 ms, on its second at 260 ms
    const frameOf = (tMs: number): number => (shot(tMs), fpAnimatedTiles(map).find((t) => t.id.endsWith('skull_niche'))!.frame);
    expect([0, 170, 260, 510].map(frameOf)).toEqual([0, 0, 1, 0]);
    const lit = R.render({ map, camera: { x: 1.5, y: 1.5, angle: 0, horizon: 45 }, sprites: [], lights: [], ambient: [0.3, 0.3, 0.34], fog: { start: 1e8, end: 2e8, max: 0, floor: 0 }, tMs: 260 }).frame;
    for (let k = 0; k < lit.data.length; k += 5) expect(isOnPalette(lit.data[k]!)).toBe(true);
    // the painted flame throws its halo (the renderer marked glowing texels this frame)
    expect(R.g.glowY1).toBeGreaterThanOrEqual(R.g.glowY0);
  });

  it('a sheet that is not `frames` tiles wide is no texture at all (legacy stone), and says why', () => {
    install(64 * 3 - 10);
    expect(v2Texture('drowned_abbey', 'flooded_flags', true)).toBeUndefined();
    expect(v2Status().problems.some((p) => p.includes('flooded_flags'))).toBe(true);
    // the other tiles of the dungeon are untouched by it
    expect(v2Texture('drowned_abbey', 'skull_niche')?.frames?.length).toBe(2);
  });
});

describe('raising the light', () => {
  it('goes up at the clip\'s pace, is held, and comes down the way it went up', () => {
    expect(raiseLightAt(600, -1)).toBeNull();
    expect(raiseLightAt(600, 0)).toBe(0);
    expect(raiseLightAt(600, 300)).toBe(300);
    expect(raiseLightAt(600, 600)).toBe(599);
    expect(raiseLightAt(600, 600 + RAISE_LIGHT.holdMs - 1)).toBe(599);
    const down = raiseLightAt(600, 600 + RAISE_LIGHT.holdMs + RAISE_LIGHT.lowerMs / 2)!;
    expect(down).toBeGreaterThan(200);
    expect(down).toBeLessThan(400);
    expect(raiseLightAt(600, 600 + RAISE_LIGHT.holdMs + RAISE_LIGHT.lowerMs)).toBeNull();
    expect(raiseLightAt(600, Number.POSITIVE_INFINITY)).toBeNull();
  });

  it('is for a burning light in a dark place', () => {
    const lantern = { lit: true, kind: 'lantern', hand: 'off' };
    expect(raisesLight(30, lantern)).toBe(true);
    expect(raisesLight(RAISE_LIGHT.darkAt, lantern)).toBe(true);
    expect(raisesLight(RAISE_LIGHT.darkAt + 1, lantern)).toBe(false);
    expect(raisesLight(0, lantern)).toBe(false);
    expect(raisesLight(30, { lit: false, kind: 'torch' })).toBe(false);
    expect(raisesLight(30, { lit: true, kind: 'weapon' })).toBe(false);
    expect(raisesLight(30, { lit: true, kind: 'none' })).toBe(false);
  });

  it('is for a light held in a hand, and that hand raises it (an off-hand lantern, a main-hand torch; a belt lantern is not raised), under both sets', () => {
    const item = (baseId: string): ItemInstance => ({ id: `t_${baseId}`, baseId: getItemBase(baseId as never).id, ilvl: 1, rarity: 'common', affixes: [], stack: 1, rotated: false });
    const hero = (main: string | null, off: string | null): Hero => {
      const h = newGame({ seed: 7, origin: 'templar', name: 'Test' }).hero!;
      h.inventory.equipment.mainHand = main ? item(main) : null;
      h.inventory.equipment.offHand = off ? item(off) : null;
      return h;
    };
    const lantern = heroLookOf(hero('longsword', 'lantern'));
    const torch = heroLookOf(hero('torch', 'wooden_buckler'));
    // a belt lantern: no hand holds the light
    const plain = heroLookOf(hero('longsword', 'wooden_buckler'));
    const belt = { ...plain, ap: { ...plain.ap, light: { ...lantern.ap.light, kind: 'belt_lantern' as const, hand: 'belt' as const } }, key: `${plain.key}|belt` };
    expect(lantern.ap.light.hand).toBe('off');
    expect(torch.ap.light.hand).toBe('main');
    expect(raisesLight(30, lantern.ap.light)).toBe(true);
    expect(raisesLight(30, torch.ap.light)).toBe(true);
    expect(raisesLight(30, belt.ap.light)).toBe(false);
    expect(raisesLight(30, { lit: true, kind: 'lantern', hand: null })).toBe(false);
    for (const art of ['legacy', 'v2'] as const) {
      setArtSet(art);
      expect(heroAnimClip(lantern, 'raise_light')!.hand, art).toBe('off');
      expect(heroAnimClip(torch, 'raise_light')!.hand, art).toBe('main');
      // the procedural hands: the arm that holds the light moves, the other keeps its idle pose
      for (const [look, moves, rests] of [[lantern, 'off', 'main'], [torch, 'main', 'off']] as const) {
        const clip = heroAnimClip(look, 'raise_light')!;
        const at = (tMs: number | null) => heroView(look, { tMs: 0, light: 30, clip: tMs === null ? null : { clip, tMs } }).layers;
        const idle = at(null);
        const up = at(clip.ms - 1);
        const layer = (ls: readonly ViewModelFrame[], hand: string) => ls.find((l) => l.hand === hand)!;
        /** how far a hand's layer moved: its top edge and height (a raised light lifts the arm tens of pixels) */
        const moved = (hand: string): number => {
          const a = layer(idle, hand);
          const b = layer(up, hand);
          return Math.abs(a.y - b.y) + Math.abs(a.x - b.x) + Math.abs(a.buf.h - b.buf.h) + Math.abs(a.buf.w - b.buf.w);
        };
        expect(moved(moves), `${art}: the ${moves} hand raises its light`).toBeGreaterThan(8);
        // (the other arm keeps its pose: at most the pixel of the body's breath)
        expect(moved(rests), `${art}: the ${rests} hand stays`).toBeLessThanOrEqual(2);
      }
    }
    setArtSet('v2');
  });
});

// (the G-buffer flag of a glowing emissive is the renderer's; that painted tiles set it is tested in fp/core)
void FP_GLOW;
