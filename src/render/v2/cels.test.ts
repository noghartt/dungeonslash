import { afterEach, describe, expect, it } from 'vitest';
import { PixelBuffer } from '../pixel/buffer';
import { PAL, isOnPalette } from '../pixel/palette';
import { FP_FOCAL, RANK_DIST, type FpTexture } from '../fp/types';
import { clipsFit, cutCel, emissiveCentre, fxSheetProblem, opaqueBox, resampleCel, v2ActorActive, v2ActorCel, v2ActorReady, v2ActorSprite, v2Backdrop, v2FxCel, v2FxDef, v2FxReplacing, v2PropSprite, v2Texture, v2Textures, v2ViewCel, v2ViewModelDef } from './cels';
import { V2_BAKED, easeLight, lightColorOf } from './lighting';
import { canDecodeV2, cleanV2Pixels, loadV2Images, setV2Decoder, v2Pending } from './loader';
import { buildPack, packFiles } from './pack';
import { artEpoch, artSet, onArtChange, provideV2Images, setArtSet, setV2Pack, toV2Mask, v2Pack, v2Status, isV2MaskPath, v2ImageAny, v2Mask, v2Decoded, v2DecodedFiles, evictV2Images } from './store';
import { ACTOR_JSON, FIXTURE_IMAGES, FIXTURE_JSON, clearFixture, fixturePack, installFixture, painted } from './__fixtures__/pack';

afterEach(() => {
  setArtSet('v2');
  clearFixture();
});

describe('v2 store and loader', () => {
  it('defaults to the v2 set; under Node nothing decodes, so nothing is v2', async () => {
    expect(artSet()).toBe('v2');
    expect(canDecodeV2()).toBe(false);
    const all = packFiles(v2Pack());
    expect(v2Pending(all)).toBe(0);
    expect(await loadV2Images(all)).toBe(0);
    expect(v2Status().decoded).toBe(0);
    // whatever lies in assets/v2, every question is answered "draw the legacy art"
    for (const id of v2Pack().actors.keys()) expect(v2ActorActive(id)).toBe(false);
    for (const [dungeon, env] of v2Pack().env) for (const id of Object.keys(env.textures)) expect(v2Texture(dungeon, id)).toBeUndefined();
    for (const id of v2Pack().fx.keys()) expect(v2FxDef(id)).toBeUndefined();
  });

  it('tells its listeners when the art changes: the set, the pack, images arriving', () => {
    let n = 0;
    const off = onArtChange(() => n++);
    const e0 = artEpoch();
    expect(setArtSet('v2')).toBe(false);
    expect(n).toBe(0);
    expect(setArtSet('legacy')).toBe(true);
    expect(n).toBe(1);
    installFixture(); // the pack, then one batch of images
    expect(n).toBe(3);
    expect(artEpoch()).toBe(e0 + 3);
    off();
    setArtSet('v2');
    expect(n).toBe(3);
  });

  it('makes decoded pixels safe: binary alpha, palette colours (the v2 accents are its own)', () => {
    const data = new Uint32Array([0x80112233, 0x7f112233, PAL.frost[1]!, 0xff000000 | 0x2f47e9, 0x00ffffff, (PAL.bone[4]! & 0x00ffffff) | 0xc8000000]);
    const moved = cleanV2Pixels(data);
    expect(moved).toBe(2);
    expect(data[1]).toBe(0);
    expect(data[4]).toBe(0);
    expect(data[2]).toBe(PAL.frost[1]);
    expect(data[5]).toBe(PAL.bone[4]);
    for (const c of data) expect(c === 0 || (c >>> 24 === 255 && isOnPalette(c))).toBe(true);
    // #e9472f is a hair off ember[0] #e8462a: it lands on the accent, not on a master colour
    expect(data[3]).toBe(PAL.ember[0]);
  });
});

describe('v2 loader deadlines', () => {
  it('one image that never arrives does not hold the others: they are published, it is given up', async () => {
    const pack = fixturePack();
    setV2Pack(pack);
    const paths = ['fx/hit_slash/sheet.png', 'fx/blood_burst/sheet.png', 'fx/deaths_door/sheet.png', 'env/ossuary/props/coffin.png'];
    const aborted: string[] = [];
    const decode = (url: string, signal: AbortSignal): Promise<PixelBuffer> => {
      const path = url.replace(/^blob:/, '');
      // the blood burst stalls for ever; the coffin is refused; the rest arrive
      if (path === 'fx/blood_burst/sheet.png') return new Promise<PixelBuffer>(() => void signal.addEventListener?.('abort', () => aborted.push(path)));
      if (path === 'env/ossuary/props/coffin.png') return Promise.reject(new Error('HTTP 404'));
      return Promise.resolve(painted(path));
    };
    const e0 = artEpoch();
    const t0 = Date.now();
    const n = await loadV2Images(paths, { decode, timeoutMs: 40 });
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(n).toBe(2);
    // one batch: the art changed once
    expect(artEpoch()).toBe(e0 + 1);
    expect(v2FxDef('hit_slash')).toBeDefined();
    expect(v2FxDef('deaths_door')).toBeDefined();
    expect(v2FxDef('blood_burst')).toBeUndefined();
    const status = v2Status();
    expect(status.decoded).toBe(2);
    expect(status.failed.sort()).toEqual(['env/ossuary/props/coffin.png: HTTP 404', 'fx/blood_burst/sheet.png: timed out after 40 ms']);
    expect(aborted).toEqual(['fx/blood_burst/sheet.png']);
    // given up for the session: asking again waits for nothing
    expect(await loadV2Images(paths, { decode, timeoutMs: 40 })).toBe(0);
  });

  it('an installed decoder stands in for the browser\'s', async () => {
    setV2Pack(fixturePack());
    expect(canDecodeV2()).toBe(false);
    setV2Decoder((url) => Promise.resolve(painted(url.replace(/^blob:/, ''))));
    try {
      expect(canDecodeV2()).toBe(true);
      expect(v2Pending(['fx/hit_slash/sheet.png', 'nope.png'])).toBe(1);
      expect(await loadV2Images(['fx/hit_slash/sheet.png'])).toBe(1);
      expect(v2Pending(['fx/hit_slash/sheet.png'])).toBe(0);
    } finally {
      setV2Decoder(null);
    }
  });
});

describe('v2 emissive masks', () => {
  it('are kept as one byte per pixel (a quarter of their RGBA), read as they were, evicted like any file', () => {
    installFixture();
    const path = 'actors/skeleton_soldier/r1.emit.png';
    expect(isV2MaskPath(path)).toBe(true);
    expect(isV2MaskPath('actors/skeleton_soldier/r1.png')).toBe(false);
    // the fixture hands it in as RGBA: the store keeps the byte mask, never the RGBA
    expect(v2ImageAny(path)).toBeUndefined();
    const mask = v2Mask(path)!;
    expect(mask.data).toBeInstanceOf(Uint8Array);
    expect(mask.data.length).toBe(mask.w * mask.h);
    expect(v2Decoded(path)).toBe(true);
    const files = new Map(v2DecodedFiles());
    expect(files.get(path)).toBe(mask.w * mask.h);
    // the cels read it as before: the eyes glow
    const cel = v2ActorCel('skeleton_soldier', 0, 'idle', 0)!;
    expect(cel.emissive?.some((v) => v === 1)).toBe(true);
    // under the legacy set it is not given out; evicted, it is gone
    setArtSet('legacy');
    expect(v2Mask(path)).toBeUndefined();
    setArtSet('v2');
    installFixture();
    expect(evictV2Images([path])).toBe(1);
    expect(v2Mask(path)).toBeUndefined();
    expect(v2Decoded(path)).toBe(false);
  });
});

describe('v2 cels', () => {
  it('cuts, boxes and resamples (nearest neighbour, masks follow)', () => {
    const sheet = new PixelBuffer(8, 4);
    sheet.fillRect(5, 1, 2, 2, PAL.bone[5]!);
    const emit = new PixelBuffer(8, 4);
    emit.set(6, 2, 0xffffffff);
    expect(cutCel(sheet, toV2Mask(emit), 6, 0, 4, 4)).toBeNull();
    const cel = cutCel(sheet, toV2Mask(emit), 4, 0, 4, 4)!;
    expect(opaqueBox(cel.buf)).toEqual({ x: 1, y: 1, w: 2, h: 2 });
    expect([...cel.emissive!].indexOf(1)).toBe(2 * 4 + 2);
    expect(opaqueBox(new PixelBuffer(3, 3))).toBeNull();
    const twice = resampleCel(cel.buf, cel.emissive, 2);
    expect([twice.buf.w, twice.buf.h]).toEqual([8, 8]);
    expect(opaqueBox(twice.buf)).toEqual({ x: 2, y: 2, w: 4, h: 4 });
    expect(twice.emissive!.reduce((a, b) => a + b, 0)).toBe(4);
    expect(resampleCel(cel.buf, cel.emissive, 1).buf).toBe(cel.buf);
    const half = resampleCel(cel.buf, undefined, 0.5);
    expect([half.buf.w, half.buf.h]).toEqual([2, 2]);
    expect(half.emissive).toBeUndefined();
  });

  it('actor cels: trimmed, on their anchor, authored for their rank, pre-lit, emissive with a halo', () => {
    installFixture();
    expect(v2ActorActive('skeleton_soldier')).toBe(true);
    expect([0, 1, 2, 3].map((r) => v2ActorReady('skeleton_soldier', r as 0))).toEqual([true, true, false, false]);
    const cel = v2ActorCel('skeleton_soldier', 0, 'idle', 0)!;
    // the fixture leaves a 2 px margin inside its 40 × 50 cell: trimmed away, the origin moves with it
    expect([cel.buf.w, cel.buf.h]).toEqual([36, 46]);
    expect([cel.ox, cel.oy]).toEqual([18, 46]);
    expect(cel.pxPerUnit).toBeCloseTo(FP_FOCAL / RANK_DIST[0], 6);
    expect(cel.baked).toBe(V2_BAKED.actor);
    expect(cel.glow).toBe(true);
    expect(cel.emissive!.reduce((a, b) => a + b, 0)).toBe(9);
    // the same object every time: a composed frame pays a map read
    expect(v2ActorCel('skeleton_soldier', 0, 'idle', 0)).toBe(cel);
    // rank 2 has no mask: no emissive, no halo
    const far = v2ActorCel('skeleton_soldier', 1, 'attack', 5)!;
    expect(far.emissive).toBeUndefined();
    expect(far.glow).toBeUndefined();
    expect(far.pxPerUnit).toBeCloseTo(FP_FOCAL / RANK_DIST[1], 6);
    // outside the sheet, an unknown clip, a rank without a sheet: nothing (the adapter draws legacy)
    expect(v2ActorCel('skeleton_soldier', 0, 'idle', 99)).toBeNull();
    expect(v2ActorCel('skeleton_soldier', 0, 'cast', 0)).toBeNull();
    expect(v2ActorCel('skeleton_soldier', 2, 'idle', 0)).toBeNull();
    expect(v2ActorCel('ghoul', 0, 'idle', 0)).toBeNull();
  });

  it('an actor rank authored for its own distance (a size-2 boss at 2.0) draws 1:1 there', () => {
    const json = { ...FIXTURE_JSON, '/assets/v2/actors/skeleton_soldier/actor.json': { ...ACTOR_JSON, ranks: { ...ACTOR_JSON.ranks, '1': { ...ACTOR_JSON.ranks['1'], dist: 2 } } } };
    setV2Pack(buildPack(json, FIXTURE_IMAGES));
    provideV2Images(['actors/skeleton_soldier/r1.png', 'actors/skeleton_soldier/r2.png'].map((p) => [p, painted(p)] as const));
    expect(v2ActorCel('skeleton_soldier', 0, 'idle', 0)!.pxPerUnit).toBeCloseTo(FP_FOCAL / 2, 6);
    expect(v2ActorCel('skeleton_soldier', 1, 'idle', 0)!.pxPerUnit).toBeCloseTo(FP_FOCAL / RANK_DIST[1], 6);
  });

  it('pose sprites: a flinch moves the origin, a sinking body is cut at the floor', () => {
    installFixture();
    const cel = v2ActorCel('skeleton_soldier', 0, 'idle', 0)!;
    const still = v2ActorSprite('skeleton_soldier', 0, { clip: 'idle', frame: 0, shift: 0, sink: 0 })!;
    expect(still.buf).toBe(cel.buf);
    const flinch = v2ActorSprite('skeleton_soldier', 0, { clip: 'idle', frame: 0, shift: 0.05, sink: 0 })!;
    expect(flinch.ox).toBe(cel.ox - Math.round(0.05 * cel.pxPerUnit));
    const half = v2ActorSprite('skeleton_soldier', 0, { clip: 'idle', frame: 0, shift: 0, sink: 0.5 })!;
    expect(half.buf.h).toBe(23);
    expect(half.oy).toBe(23);
    expect(half.emissive!.length).toBe(36 * 23);
    // a sinking body's glow goes out with it
    expect(half.lights).toBeUndefined();
    const gone = v2ActorSprite('skeleton_soldier', 0, { clip: 'idle', frame: 0, shift: 0, sink: 1 })!;
    expect(gone.buf.w * gone.buf.h).toBe(1);
  });

  it('an actor\'s light follows its emissive mask: where the glow is painted, out where it is not', () => {
    installFixture();
    const cel = v2ActorCel('skeleton_soldier', 0, 'idle', 0)!;
    // the fixture's mask is a 3 × 3 block at the top middle of every cel: the light sits THERE, not at the
    // (0.05, 0.15) its JSON gives for the standing figure
    const centre = emissiveCentre(cel)!;
    expect(centre.right).toBeCloseTo(0.5 / cel.pxPerUnit, 6);
    expect(centre.up).toBeCloseTo((48 - 5.5) / cel.pxPerUnit, 6);
    const still = v2ActorSprite('skeleton_soldier', 0, { clip: 'idle', frame: 0, shift: 0, sink: 0 })!;
    expect(still.lights).toEqual([{ right: centre.right, up: centre.up, color: [1, 179 / 255, 92 / 255], radius: 1.2, intensity: 0.8, flicker: 0.3 }]);
    expect(v2ActorSprite('skeleton_soldier', 0, { clip: 'idle', frame: 0, shift: 0.05, sink: 0 })!.lights![0]!.right).toBeCloseTo(centre.right + 0.05, 6);
    // a cel whose mask is empty: the eyes are shut, the light is out (and the plain cel is returned)
    const pack = fixturePack();
    const dark = painted('actors/skeleton_soldier/r1.emit.png');
    for (let y = 100; y < 150; y++) for (let x = 0; x < dark.w; x++) dark.set(x, y, 0);
    provideV2Images([['actors/skeleton_soldier/r1.emit.png', dark]]);
    expect(pack.actors.get('skeleton_soldier')!.clips['dying']!.row).toBe(2);
    const dying = v2ActorSprite('skeleton_soldier', 0, { clip: 'dying', frame: 1, shift: 0, sink: 0 })!;
    expect(dying.lights).toBeUndefined();
    expect(dying).toBe(v2ActorCel('skeleton_soldier', 0, 'dying', 1));
    expect(v2ActorSprite('skeleton_soldier', 0, { clip: 'attack', frame: 1, shift: 0, sink: 0 })!.lights).toHaveLength(1);
    // rank 2 has no mask: the light burns where it was authored — and never on a death row
    const far = v2ActorSprite('skeleton_soldier', 1, { clip: 'idle', frame: 0, shift: 0, sink: 0 })!;
    expect(far.lights).toEqual([{ right: 0.05, up: 0.15, color: [1, 179 / 255, 92 / 255], radius: 1.2, intensity: 0.8, flicker: 0.3 }]);
    expect(v2ActorSprite('skeleton_soldier', 1, { clip: 'dying', frame: 0, shift: 0, sink: 0 })!.lights).toBeUndefined();
  });

  it('props: resampled from their authored scale, stepped by their own fps', () => {
    installFixture();
    const native = v2PropSprite('sconce_torch', 64, 0)!;
    expect([native.buf.w, native.buf.h, native.ox, native.oy, native.pxPerUnit]).toEqual([12, 24, 6, 20, 64]);
    expect(native.baked).toBe(V2_BAKED.prop);
    expect(native.glow).toBe(true);
    const big = v2PropSprite('sconce_torch', 128, 0)!;
    expect([big.buf.w, big.buf.h, big.ox, big.oy, big.pxPerUnit]).toEqual([24, 48, 12, 40, 128]);
    const small = v2PropSprite('sconce_torch', 32, 0)!;
    expect([small.buf.w, small.buf.h, small.ox, small.oy]).toEqual([6, 12, 3, 10]);
    // 4 frames at 10 fps
    expect(v2PropSprite('sconce_torch', 64, 99)).toBe(native);
    expect(v2PropSprite('sconce_torch', 64, 100)).not.toBe(native);
    expect(v2PropSprite('sconce_torch', 64, 400)).toBe(native);
    expect(v2PropSprite('altar', 64, 0)).toBeUndefined();
  });

  it('textures lie over their legacy namesakes, once per art change', () => {
    installFixture();
    const stub = (id: string): FpTexture => ({ id, buf: new PixelBuffer(64, 64) });
    const legacy = { bone_wall: stub('bone_wall'), loculi: stub('loculi'), skull_niche: stub('skull_niche') };
    const merged = v2Textures('ossuary', legacy);
    expect(merged).not.toBe(legacy);
    expect(merged.loculi).toBe(legacy.loculi);
    expect(merged.bone_wall).toMatchObject({ id: 'v2_ossuary_bone_wall', authored: true });
    expect(merged.skull_niche.emissive!.reduce((a, b) => a + b, 0)).toBe(9);
    expect(v2Textures('ossuary', legacy)).toBe(merged);
    // a dungeon the pack knows nothing of, and a set with nothing to replace: the legacy record itself
    expect(v2Textures('crimson_cathedral', legacy)).toBe(legacy);
    const other = { loculi: stub('loculi') };
    expect(v2Textures('ossuary', other)).toBe(other);
    expect(v2Backdrop('ossuary')!.w).toBe(64);
    expect(v2Backdrop('ossuary_vista')).toBe(v2Backdrop('ossuary'));
  });

  it('view models hang from their corner; effects know what they replace', () => {
    installFixture();
    const cel = v2ViewCel('lantern', 'idle', 1, 640, 360)!;
    expect([cel.x, cel.y, cel.buf.w, cel.buf.h]).toEqual([4, 310, 60, 50]);
    expect(v2ViewCel('lantern', 'raise_light', 2, 640, 360)).not.toBeNull();
    expect(v2ViewCel('lantern', 'raise_light', 3, 640, 360)).not.toBeNull(); // inside the sheet's width: the row is not checked against its clip
    expect(v2ViewCel('lantern', 'slash', 0, 640, 360)).toBeNull();
    const sword = v2ViewCel('longsword', 'slash', 0, 640, 360)!;
    expect([sword.x, sword.y]).toEqual([570, 300]);
    expect(v2ViewModelDef('grimoire')).toBeUndefined();
    expect(v2FxReplacing('slash')?.id).toBe('hit_slash');
    expect(v2FxReplacing('bite')?.id).toBe('blood_burst');
    expect(v2FxReplacing('bite', 'world')?.id).toBe('blood_burst');
    expect(v2FxReplacing('bite', 'screen')?.id).toBe('deaths_door');
    expect(v2FxReplacing('slash', 'screen')).toBeUndefined();
    expect(v2FxReplacing('pyre')).toBeUndefined();
    const spark = v2FxCel('hit_slash', 2)!;
    // light itself: every pixel unlit, with a halo
    expect(spark.emissive!.reduce((a, b) => a + b, 0)).toBe(12 * 12);
    expect(spark.glow).toBe(true);
    expect([spark.ox, spark.oy, spark.pxPerUnit]).toEqual([8, 8, 64]);
    expect(v2FxCel('blood_burst', 0)!.emissive).toBeUndefined();
    expect(v2FxCel('hit_slash', 6)).toBeNull();
  });

  it('every answer is "legacy" under the legacy set, for images that are not decoded, and after the pack is gone', () => {
    installFixture((p) => !p.startsWith('actors/') && !p.includes('bone_wall'));
    expect(v2ActorActive('skeleton_soldier')).toBe(false);
    expect(v2ActorCel('skeleton_soldier', 0, 'idle', 0)).toBeNull();
    expect(v2Texture('ossuary', 'bone_wall')).toBeUndefined();
    expect(v2Texture('ossuary', 'flagstone')).toBeDefined();
    installFixture();
    expect(v2ActorCel('skeleton_soldier', 0, 'idle', 0)).not.toBeNull();
    setArtSet('legacy');
    expect(v2ActorActive('skeleton_soldier')).toBe(false);
    expect(v2ActorCel('skeleton_soldier', 0, 'idle', 0)).toBeNull();
    expect(v2PropSprite('sconce_torch', 64, 0)).toBeUndefined();
    expect(v2Texture('ossuary', 'flagstone')).toBeUndefined();
    expect(v2ViewModelDef('lantern')).toBeUndefined();
    expect(v2FxReplacing('slash')).toBeUndefined();
    expect(v2Backdrop('ossuary')).toBeUndefined();
    // (going legacy let go of the decoded world art, resident.ts: back on v2 it is decoded again before it shows)
    setArtSet('v2');
    expect(v2ActorCel('skeleton_soldier', 0, 'idle', 0)).toBeNull();
    installFixture();
    expect(v2ActorCel('skeleton_soldier', 0, 'idle', 0)).not.toBeNull();
    clearFixture();
    expect(v2FxReplacing('slash')?.id === 'hit_slash' && v2FxCel('hit_slash', 0) !== null).toBe(false);
  });

  it('checks every sheet against its JSON: one that cannot deliver loses its asset as a whole, and says why', () => {
    expect(clipsFit({ w: 240, h: 150 }, 40, 50, { idle: { row: 0, frames: 6, fps: 8, loop: true }, dying: { row: 2, frames: 5, fps: 10, loop: false } })).toBeNull();
    expect(clipsFit({ w: 240, h: 149 }, 40, 50, { dying: { row: 2, frames: 5, fps: 10, loop: false } })).toMatch(/clip "dying"/);
    expect(clipsFit({ w: 239, h: 150 }, 40, 50, { idle: { row: 0, frames: 6, fps: 8, loop: true } })).toMatch(/runs off the 239×150 sheet/);
    installFixture();
    const fx = v2FxDef('hit_slash')!;
    expect(fxSheetProblem(fx, { w: 96, h: 16 })).toBeNull();
    // frames may wrap onto further rows
    expect(fxSheetProblem(fx, { w: 48, h: 32 })).toBeNull();
    expect(fxSheetProblem(fx, { w: 48, h: 16 })).toMatch(/6 frames of 16×16 do not fit the 48×16 sheet/);
    expect(fxSheetProblem(fx, { w: 8, h: 160 })).not.toBeNull();
    // a view model whose sheet is short of a clip row: the whole model is refused (the hand stays procedural)
    expect(v2ViewModelDef('lantern')).toBeDefined();
    provideV2Images([['viewmodels/lantern/sheet.png', painted('viewmodels/lantern/sheet.png').crop(0, 0, 240, 50)]]);
    expect(v2ViewModelDef('lantern')).toBeUndefined();
    expect(v2ViewCel('lantern', 'idle', 0, 640, 360)).toBeNull();
    expect(v2ViewModelDef('longsword')).toBeDefined();
    // a prop sheet narrower than its frames
    provideV2Images([['env/ossuary/props/sconce_torch.png', painted('env/ossuary/props/sconce_torch.png').crop(0, 0, 30, 24)]]);
    expect(v2PropSprite('sconce_torch', 64, 0)).toBeUndefined();
    expect(v2PropSprite('coffin', 64, 0)).toBeDefined();
    const problems = v2Status().problems.join('\n');
    expect(problems).toMatch(/viewmodels\/lantern\/sheet\.png: clip "raise_light"/);
    expect(problems).toMatch(/env\/ossuary\/props\/sconce_torch\.png: prop sconce_torch: 4 × 12×24 runs off the 30×24 sheet/);
    // whole sheets again: the assets are back and the problems are gone
    installFixture();
    expect(v2ViewModelDef('lantern')).toBeDefined();
    expect(v2Status().problems.some((x) => x.includes('sheet.png: clip'))).toBe(false);
  });

  it('light helpers: a sheet\'s colour washed toward white, a tint eased toward full light', () => {
    const red = new Uint32Array([PAL.crimson[2]!, PAL.crimson[2]!, 0]);
    const raw = lightColorOf(red, undefined, 0);
    expect(raw[0]).toBe(1);
    expect(raw[1]).toBeLessThan(0.3);
    const washed = lightColorOf(red);
    // washed: it warms what it lights instead of recolouring it (pixel/relight: blood tint needs r > 2g and r > 2b)
    expect(washed[0]).toBeLessThan(washed[1] * 2);
    expect(lightColorOf(new Uint32Array([0, 0]))).toEqual([1, 0.8, 0.55]);
    expect(easeLight([0.4, 0.4, 0.5], 0.5)).toEqual([0.7, 0.7, 0.75]);
    expect(easeLight([0.4, 0.4, 0.5], 0)).toEqual([0.4, 0.4, 0.5]);
  });
});
