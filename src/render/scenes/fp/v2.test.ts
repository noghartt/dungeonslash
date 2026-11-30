/**
 * The adapters over the v2 pack (ADR 0036): per-asset fallback to the legacy art, the engine's gore on v2
 * billboards, v2 hands, v2 effects, the art set switched back and forth. Driven by the synthetic pack of
 * src/render/v2/__fixtures__ (Node cannot decode the shipped PNGs — which is also why every OTHER test in the
 * repository sees the legacy art whatever lies in `assets/v2`).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { getItemBase } from '../../../data/items';
import { newGame } from '../../../sim/run';
import type { Hero, ItemInstance } from '../../../sim/types';
import { PixelBuffer } from '../../pixel/buffer';
import { PAL, isOnPalette } from '../../pixel/palette';
import { ossuaryTextures, renderProp } from '../../fp/env';
import { ossuaryTex, v2Fixture } from '../../fp/scenes/assets';
import { Stage } from '../../fp/scenes/kit';
import { FP_FOCAL, RANK_DIST } from '../../fp/types';
import { tileProblem } from '../../v2/cels';
import { V2_FLINCH_MS } from '../../v2/clips';
import { provideV2Images, setArtSet, setV2Pack, v2Status } from '../../v2/store';
import { clearFixture, fixturePack, installFixture, painted } from '../../v2/__fixtures__/pack';
import { PRISTINE, enemyClip, enemyFace, enemyHeight, enemySprite, partAnchor, v2ActorOf, type EnemyBody } from './actors';
import { artVersion, drawV2Screen, drawV2Sheet, v2ScreenSheet } from './common';
import { EffectLayer, SPELL_IMPACT_MS, spellEffect, v2Effect, v2EffectAt, v2EffectPhase, v2WetBurst } from './effects';
import { GAME_H, GAME_W, GameFrame } from './frame';
import { clipRuns, drawHeroView, heroAnimClip, heroClip, heroLookOf, heroView } from './hero';
import { placeFog, placeMap, stagePlace, type PlaceSpec } from './place';
import { standActor } from './staging';
import { isV2Layer, v2ActingHand, v2HandClip, v2HandLayer, v2HandModels, v2HeroLights } from './v2-hands';
import { paintWounds, woundKey } from './v2-wounds';
import { artWarmSteps, creatureWarmSteps } from './warmup';

afterEach(() => {
  setArtSet('v2');
  clearFixture();
});

const item = (baseId: string): ItemInstance => ({ id: `t_${baseId}`, baseId: getItemBase(baseId as never).id, ilvl: 1, rarity: 'common', affixes: [], stack: 1, rotated: false });
function heroWith(main: string | null, off: string | null): Hero {
  const hero = newGame({ seed: 7, origin: 'templar', name: 'Test' }).hero!;
  hero.inventory.equipment.mainHand = main ? item(main) : null;
  hero.inventory.equipment.offHand = off ? item(off) : null;
  return hero;
}
const spec: PlaceSpec = { dungeon: 'ossuary', roomType: 'combat', depth: 1, variant: 0, seed: 11, lane: true };
const hurt: EnemyBody = { parts: [{ id: 'armL', condition: 'severed', hp: 0, maxHp: 8 }, { id: 'torso', condition: 'mangled', hp: 0, maxHp: 12 }], hp: 6, maxHp: 22, statuses: [{ status: 'bleed' }] };
const same = (a: PixelBuffer, b: PixelBuffer): boolean => a.w === b.w && a.h === b.h && a.data.every((v, i) => v === b.data[i]);

describe('v2 actors behind the adapter', () => {
  it('draws the pack per rank and the legacy billboard where the pack has none — sprite, timing, height and anchors together', () => {
    const legacy = [1, 2, 3, 4].map((rank) => enemySprite('skeleton_soldier', { rank, pose: 'idle', tMs: 0, body: PRISTINE }));
    const legacyClip = enemyClip('skeleton_soldier', 'attack');
    const legacyHit = enemyClip('skeleton_soldier', 'hit');
    const legacyHeight = enemyHeight('skeleton_soldier');
    const legacyHead = partAnchor('skeleton_soldier', 3, 'head');
    installFixture();
    // the fixture has sheets for ranks 1 and 2 only
    expect([1, 2, 3, 4].map((rank) => v2ActorOf('skeleton_soldier', undefined, rank))).toEqual(['skeleton_soldier', 'skeleton_soldier', undefined, undefined]);
    // asked without a rank, a creature is v2 only when it is at every rank
    expect(v2ActorOf('skeleton_soldier')).toBeUndefined();
    expect(v2ActorOf('ghoul', undefined, 1)).toBeUndefined();
    const v2 = [1, 2, 3, 4].map((rank) => enemySprite('skeleton_soldier', { rank, pose: 'idle', tMs: 0, body: PRISTINE }));
    // ranks 1 and 2 are the pack's (pre-lit, authored for their distance); 3 and 4 fall back
    expect(v2[0]!.baked).toBeGreaterThan(0);
    expect(v2[1]!.baked).toBeGreaterThan(0);
    expect(v2[0]!.pxPerUnit).toBeCloseTo(FP_FOCAL / RANK_DIST[0], 6);
    expect(v2[2]).toBe(legacy[2]);
    expect(v2[3]).toBe(legacy[3]);
    // a creature the pack does not know is untouched
    expect(enemySprite('ghoul', { rank: 1, pose: 'idle', tMs: 0, body: PRISTINE }).baked).toBeUndefined();
    // timings, height and anchors follow the art OF THE RANK: the sheet's where the pack draws it …
    for (const rank of [1, 2]) {
      expect(enemyClip('skeleton_soldier', 'attack', undefined, rank)).toEqual({ ms: 500, impactMs: 250, frames: 6, loop: false });
      expect(enemyClip('skeleton_soldier', 'cast', undefined, rank)).toEqual(enemyClip('skeleton_soldier', 'attack', undefined, rank));
      expect(enemyClip('skeleton_soldier', 'hit', undefined, rank).ms).toBe(V2_FLINCH_MS);
      expect(enemyClip('skeleton_soldier', 'idle', undefined, rank).loop).toBe(true);
      expect(enemyHeight('skeleton_soldier', undefined, rank)).toBe(0.2);
      expect(partAnchor('skeleton_soldier', rank, 'head').up).toBeCloseTo((partAnchor('ghoul', rank, 'head').up / enemyHeight('ghoul')) * 0.2, 6);
    }
    // … and the legacy billboard's where it does not: a legacy figure never moves to v2 timings or anchors
    for (const rank of [3, 4]) {
      expect(enemyClip('skeleton_soldier', 'attack', undefined, rank)).toEqual(legacyClip);
      expect(enemyClip('skeleton_soldier', 'hit', undefined, rank)).toEqual(legacyHit);
      expect(enemyHeight('skeleton_soldier', undefined, rank)).toBe(legacyHeight);
    }
    expect(partAnchor('skeleton_soldier', 3, 'head')).toEqual(legacyHead);
    expect(enemyClip('skeleton_soldier', 'attack')).toEqual(legacyClip);
    expect(enemyHeight('skeleton_soldier')).toBe(legacyHeight);
    // the face chip is cut from the far rank's figure: legacy here
    expect(enemyFace('skeleton_soldier', 16).w).toBe(16);
    // the warm-up asks each rank for its own clip
    for (const step of creatureWarmSteps('skeleton_soldier')) step.run();
    // legacy again, bit for bit, the moment the player says so
    setArtSet('legacy');
    expect(enemySprite('skeleton_soldier', { rank: 1, pose: 'idle', tMs: 0, body: PRISTINE })).toBe(legacy[0]);
    expect(enemyClip('skeleton_soldier', 'attack', undefined, 1)).toEqual(legacyClip);
    expect(enemyHeight('skeleton_soldier', undefined, 1)).toBe(legacyHeight);
  });

  it('a rank whose sheet cannot hold the actor\'s clips is legacy as a whole, and says why', () => {
    const legacy = enemySprite('skeleton_soldier', { rank: 2, pose: 'idle', tMs: 0, body: PRISTINE });
    const legacyClip = enemyClip('skeleton_soldier', 'attack');
    installFixture();
    // rank 2's sheet loses its last row (the `dying` clip): 24 × 30 cells, three rows
    provideV2Images([['actors/skeleton_soldier/r2.png', painted('actors/skeleton_soldier/r2.png').crop(0, 0, 24 * 6, 30 * 2)]]);
    expect(v2ActorOf('skeleton_soldier', undefined, 2)).toBeUndefined();
    expect(enemySprite('skeleton_soldier', { rank: 2, pose: 'idle', tMs: 0, body: PRISTINE })).toBe(legacy);
    expect(enemyClip('skeleton_soldier', 'attack', undefined, 2)).toEqual(legacyClip);
    // rank 1 is untouched
    expect(v2ActorOf('skeleton_soldier', undefined, 1)).toBe('skeleton_soldier');
    expect(v2Status().problems.join('\n')).toMatch(/actors\/skeleton_soldier\/r2\.png: clip "dying".*runs off the 144×60 sheet/);
  });

  it('a boss form is never stood in for by its base creature\'s sheets', () => {
    installFixture();
    // vicar_sanguis_beast is a figure of its own in the legacy registry: the pack would need that folder
    expect(v2ActorOf('vicar_sanguis', 'beast', 1)).toBeUndefined();
    // a form without a figure of its own is the creature
    expect(v2ActorOf('skeleton_soldier', 'enraged', 1)).toBe('skeleton_soldier');
    expect(v2ActorOf('skeleton_soldier', 'enraged', 4)).toBeUndefined();
  });

  it('plays the rows by their own fps and makes up the poses the pack lacks', () => {
    installFixture();
    const at = (pose: 'idle' | 'attack' | 'hit' | 'dying' | 'dead', tMs: number) => enemySprite('skeleton_soldier', { rank: 1, pose, tMs, body: PRISTINE });
    expect(at('idle', 0)).toBe(at('idle', 124));
    expect(at('idle', 125)).not.toBe(at('idle', 0));
    expect(at('idle', 500)).toBe(at('idle', 0));
    expect(at('attack', 0)).not.toBe(at('idle', 0));
    // no `hit` row: the idle cel, thrown back, then home
    const flinch = at('hit', 0);
    expect(flinch.buf).toBe(at('idle', 0).buf);
    expect(flinch.ox).toBeLessThan(at('idle', 0).ox);
    expect(at('hit', V2_FLINCH_MS).ox).toBe(at('idle', 0).ox);
    // `dead` holds the last frame of `dying`
    expect(at('dead', 0).buf).toBe(at('dying', 9999).buf);
  });

  it('paints the fight\'s wounds on the v2 cel by the gore setting, never outside it', () => {
    installFixture();
    const clean = enemySprite('skeleton_soldier', { rank: 1, pose: 'idle', tMs: 0, body: PRISTINE });
    const full = enemySprite('skeleton_soldier', { rank: 1, pose: 'idle', tMs: 0, body: hurt, gore: 'full' });
    const reduced = enemySprite('skeleton_soldier', { rank: 1, pose: 'idle', tMs: 0, body: hurt, gore: 'reduced' });
    const off = enemySprite('skeleton_soldier', { rank: 1, pose: 'idle', tMs: 0, body: hurt, gore: 'off' });
    expect(off).toBe(clean);
    expect(full).not.toBe(clean);
    const changed = (s: typeof clean): number => s.buf.data.reduce((n, c, i) => n + (c !== clean.buf.data[i] ? 1 : 0), 0);
    expect(changed(full)).toBeGreaterThan(changed(reduced));
    expect(changed(reduced)).toBeGreaterThan(0);
    for (const s of [full, reduced]) {
      expect([s.ox, s.oy, s.pxPerUnit, s.baked]).toEqual([clean.ox, clean.oy, clean.pxPerUnit, clean.baked]);
      s.buf.data.forEach((c, i) => {
        // the silhouette is the cel's; emissive pixels are never painted over; blood is on the palette
        expect(c >>> 24 !== 0).toBe(clean.buf.data[i]! >>> 24 !== 0);
        if (clean.emissive?.[i]) expect(c).toBe(clean.buf.data[i]);
        expect(isOnPalette(c)).toBe(true);
      });
    }
    // the dead bleed the clotted end of the ramp, never fresh red
    const bloods = new Set<number>();
    full.buf.data.forEach((c, i) => void (c !== clean.buf.data[i] && bloods.add(c)));
    for (const c of bloods) expect(PAL.blood.slice(0, 4)).toContain(c);
    // cached: the same wounds on the same cel are the same sprite
    expect(enemySprite('skeleton_soldier', { rank: 1, pose: 'idle', tMs: 0, body: hurt, gore: 'full' })).toBe(full);
    // a fallen body is marked too
    expect(enemySprite('skeleton_soldier', { rank: 1, pose: 'dead', tMs: 0, body: hurt, gore: 'full' })).not.toBe(enemySprite('skeleton_soldier', { rank: 1, pose: 'dead', tMs: 0, body: PRISTINE }));
  });

  it('wound marks are deterministic and keyed by what they show', () => {
    const buf = new PixelBuffer(40, 60).clear(PAL.bone[4]!);
    const sprite = { buf, ox: 20, oy: 60, pxPerUnit: 60 };
    const marks = [{ right: 0, up: 0.5, kind: 'stump' as const }];
    const a = paintWounds(sprite, marks, { gore: 'full', blood: 'fresh', seed: 3 });
    const b = paintWounds({ ...sprite }, marks, { gore: 'full', blood: 'fresh', seed: 3 });
    expect(same(a.buf, b.buf)).toBe(true);
    expect(same(a.buf, paintWounds({ ...sprite }, marks, { gore: 'full', blood: 'fresh', seed: 4 }).buf)).toBe(false);
    expect(paintWounds(sprite, [], { gore: 'full', blood: 'fresh' })).toBe(sprite);
    expect(paintWounds(sprite, [{ right: 0, up: 0.5, kind: 'cut' }], { gore: 'reduced', blood: 'fresh' })).toBe(sprite);
    expect(woundKey(marks, { gore: 'full', blood: 'fresh' })).not.toBe(woundKey(marks, { gore: 'full', blood: 'undead' }));
    // fresh blood runs: more is painted while it bleeds
    const count = (s: typeof a): number => s.buf.data.reduce((n, c) => n + (c !== PAL.bone[4] ? 1 : 0), 0);
    expect(count(paintWounds({ ...sprite }, marks, { gore: 'full', blood: 'fresh', seed: 3, bleeding: true }))).toBeGreaterThanOrEqual(count(a));
  });

  it('the lights a v2 billboard carries are put on the stage where it stands', () => {
    installFixture();
    const st = stagePlace(spec, 80, 0);
    const before = st.lights.length;
    const sprite = enemySprite('skeleton_soldier', { rank: 1, pose: 'idle', tMs: 0, body: PRISTINE });
    standActor(st, sprite, 1.5, 0);
    expect(st.lights.length).toBe(before + 1);
    const l = st.lights[st.lights.length - 1]!;
    // at the glow the cel paints (its emissive mask), not at the JSON's spot for the standing figure
    expect(l.z).toBeCloseTo((48 - 5.5) / sprite.pxPerUnit, 6);
    expect(l.color).toEqual([1, 179 / 255, 92 / 255]);
    expect((l as { shadow?: boolean }).shadow).toBe(false);
    // a body fading out carries none
    standActor(st, sprite, 2.5, 0, { dither: 0.5 });
    expect(st.lights.length).toBe(before + 1);
  });

  it('warm-up asks for the pack only where it can be decoded, and warms whatever art is shown', () => {
    installFixture();
    // everything is "decoded" already
    expect(artWarmSteps('ossuary', 1)).toEqual([]);
    for (const step of creatureWarmSteps('skeleton_soldier')) step.run();
    clearFixture();
    // under Node the real pack cannot be decoded: nothing to wait for
    expect(artWarmSteps('ossuary', 1)).toEqual([]);
    setArtSet('legacy');
    expect(artWarmSteps('ossuary', 1)).toEqual([]);
  });
});

describe('v2 environment behind fp/env', () => {
  it('textures and props of the pack replace their namesakes; the stacks and maps follow the art set', () => {
    const legacyTex = ossuaryTextures();
    const legacyStack = ossuaryTex();
    const legacyMap = placeMap(spec);
    const legacyProp = renderProp('sconce_torch', 64, 0);
    const v0 = artVersion();
    installFixture();
    expect(artVersion()).not.toBe(v0);
    const tex = ossuaryTextures();
    expect(tex).not.toBe(legacyTex);
    expect(tex.bone_wall.authored).toBe(true);
    expect(tex.loculi).toBe(legacyTex.loculi);
    const stack = ossuaryTex();
    expect(stack).not.toBe(legacyStack);
    // a painted tile is raised like a procedural one, but only onto itself: no procedural base course under it
    const bones = stack.bones[0]!;
    expect(bones.authored).toBe(true);
    expect([bones.buf.w, bones.buf.h]).toEqual([64, 128]);
    expect(bones.buf.get(10, 127)).toBe(tex.bone_wall.buf.get(10, 63));
    expect(bones.buf.get(10, 127 - 16)).toBe(tex.bone_wall.buf.get(10, 63));
    // walls the pack does not have stay as they were, weathering and all
    expect(stack.loculi[0]!.authored).toBeUndefined();
    expect(same(stack.loculi[0]!.buf, legacyStack.loculi[0]!.buf)).toBe(true);
    // the niche burns where the painted mask says
    expect(stack.nicheFlame).not.toEqual(legacyStack.nicheFlame);
    expect(stack.floor).toBe(tex.flagstone);
    expect(placeMap(spec)).not.toBe(legacyMap);
    const prop = renderProp('sconce_torch', 64, 0);
    expect(prop).not.toBe(legacyProp);
    expect(prop.baked).toBeGreaterThan(0);
    // a staged frame of the place is still a frame of palette colours
    const frame = new GameFrame();
    const buf = frame.render(stagePlace(spec, 80, 0).scene(placeFog(spec)));
    for (let i = 0; i < buf.data.length; i += 97) expect(isOnPalette(buf.data[i]!)).toBe(true);
    expect(stagePlace(spec, 80, 0).backdrop).toBeDefined();
    // and back
    setArtSet('legacy');
    expect(ossuaryTextures()).toBe(legacyTex);
    expect(same(ossuaryTex().bones[0]!.buf, legacyStack.bones[0]!.buf)).toBe(true);
    expect(renderProp('sconce_torch', 64, 0)).toBe(legacyProp);
    expect(stagePlace(spec, 80, 0).backdrop).toBeUndefined();
  });

  it('a malformed texture sheet loses only itself: no map throws, the other textures stay painted', () => {
    const legacyTex = ossuaryTextures();
    installFixture();
    // a floor one texel too narrow, and a wall of a height the map builder refuses
    const narrow = painted('env/ossuary/tex/flagstone.png').crop(0, 0, 63, 64);
    const odd = painted('env/ossuary/tex/bone_wall.png').crop(0, 0, 64, 40);
    provideV2Images([
      ['env/ossuary/tex/flagstone.png', narrow],
      ['env/ossuary/tex/bone_wall.png', odd],
    ]);
    const tex = ossuaryTextures();
    expect(tex.flagstone).toBe(legacyTex.flagstone);
    expect(tex.bone_wall).toBe(legacyTex.bone_wall);
    expect(tex.skull_niche.authored).toBe(true);
    // every room of the dungeon still builds and renders (a 63 × 64 floor would throw in buildFpMap)
    const frame = new GameFrame();
    for (const roomType of ['combat', 'treasure', 'shrine', 'boss'] as const) {
      const p = { ...spec, roomType };
      expect(() => frame.render(stagePlace(p, 80, 0).scene(placeFog(p)))).not.toThrow();
    }
    const problems = v2Status().problems.join('\n');
    expect(problems).toMatch(/env\/ossuary\/tex\/flagstone\.png: texture is 63×64; a floor \/ ceiling must be 64×64/);
    expect(problems).toMatch(/env\/ossuary\/tex\/bone_wall\.png: texture is 64×40; a wall must be 64×n·64/);
    // a tall wall panel is fine as a wall and refused as a floor
    expect(tileProblem(64, 128, false)).toBeNull();
    expect(tileProblem(64, 128, true)).toMatch(/floor/);
    expect(tileProblem(64, 64, true)).toBeNull();
    expect(tileProblem(128, 64, false)).toMatch(/wall/);
    // the sheet arrives whole: the texture is painted again and the problem is gone
    provideV2Images([['env/ossuary/tex/flagstone.png', painted('env/ossuary/tex/flagstone.png')]]);
    expect(ossuaryTextures().flagstone.authored).toBe(true);
    expect(v2Status().problems.join('\n')).not.toMatch(/flagstone/);
  });

  it('a prop is painted for the dungeon it stands in, then by its own biome — never by whichever pack happens to be decoded', () => {
    // two dungeons paint `coffin`; the Abbey's is twice as wide. (`coffin` is an Ossuary prop in the legacy art.)
    const base = fixturePack();
    const env = new Map(base.env);
    env.set('drowned_abbey', { dungeon: 'drowned_abbey', textures: {}, props: { coffin: { ...base.env.get('ossuary')!.props['coffin']!, file: 'env/drowned_abbey/props/coffin.png', frameW: 128 } } });
    const images = new Map(base.images).set('env/drowned_abbey/props/coffin.png', 'blob:abbey');
    const wide = new PixelBuffer(128, 24).clear(PAL.teal[4]!);
    const install = (decoded: readonly string[]): void => {
      setV2Pack({ ...base, env, images });
      provideV2Images(decoded.map((p) => [p, p.includes('drowned_abbey') ? wide : painted(p)] as const));
    };
    const width = (dungeon?: string): number => renderProp('coffin', 64, 0, dungeon).buf.w;
    const legacyW = width();
    for (const order of [['env/ossuary/props/coffin.png', 'env/drowned_abbey/props/coffin.png'], ['env/drowned_abbey/props/coffin.png', 'env/ossuary/props/coffin.png']]) {
      install(order);
      expect(width('ossuary')).toBe(64);
      expect(width('drowned_abbey')).toBe(128);
      // staged nowhere in particular, or in a dungeon whose pack has no coffin: the prop's own biome
      expect(width()).toBe(64);
      expect(width('crimson_cathedral')).toBe(64);
    }
    // only the Abbey is decoded (the player went there first): the Ossuary's coffin is NOT borrowed from it
    install(['env/drowned_abbey/props/coffin.png']);
    expect(width('drowned_abbey')).toBe(128);
    expect(width('ossuary')).toBe(legacyW);
    expect(width()).toBe(legacyW);
    // only the Ossuary is decoded: the Abbey's own coffin is not there yet, and the Ossuary's is not shown for it
    install(['env/ossuary/props/coffin.png']);
    expect(width('ossuary')).toBe(64);
    expect(width('drowned_abbey')).toBe(legacyW);
    // the stage threads its dungeon to every prop it places
    install(['env/ossuary/props/coffin.png', 'env/drowned_abbey/props/coffin.png']);
    const map = placeMap(spec);
    const cam = { x: 1.5, y: 3.5, angle: 0 };
    const at = (dungeon?: string): number => new Stage(map, cam, 90, 0, dungeon ? { dungeon } : {}).prop('coffin_lying', 3.5, 3.5).sprite.buf.w;
    expect(at('drowned_abbey')).toBeGreaterThan(at('ossuary') * 1.5);
    expect(at()).toBe(at('ossuary'));
  });

  it('a burning v2 prop shows its painted flame, lights like the legacy fire of its kind, and goes out with the light band', () => {
    installFixture();
    const map = placeMap(spec);
    const cam = { x: 1.5, y: 3.5, angle: 0 };
    const lit = new Stage(map, cam, 90, 0);
    lit.sconce(4, 3.2, 0.6);
    const fx = v2Fixture('sconce', lit.ppu(4, 3.2), 0)!;
    expect(fx.lights).toEqual([{ x: 0, y: 0.3, kind: 'torch' }]);
    // one billboard (the sheet's own flame: no fx flame on wicks) and one light
    expect(lit.sprites.length).toBe(1);
    expect(lit.sprites[0]!.sprite.emissive).toBeDefined();
    expect(lit.lights.length).toBe(1);
    expect(lit.lights[0]!.z).toBeGreaterThan(0.6);
    // the legacy fixture at the same spot gives a light of the same colour and reach rules
    setArtSet('legacy');
    const old = new Stage(map, cam, 90, 0);
    old.sconce(4, 3.2, 0.6);
    expect(old.sprites.length).toBeGreaterThan(1);
    expect(old.lights[0]!.color).toEqual(lit.lights[0]!.color);
    expect(old.lights[0]!.radius).toBeCloseTo(lit.lights[0]!.radius, 6);
    setArtSet('v2');
    // (going legacy let go of the decoded world art: back on v2 it is decoded again)
    installFixture();
    // in the dark bands a sconce is out: the cold body, no emissive pixel, no light
    const dark = new Stage(map, cam, 10, 0);
    dark.sconce(4, 3.2, 0.6);
    expect(dark.lights.length).toBe(0);
    expect(dark.sprites.length).toBe(1);
    expect(dark.sprites[0]!.sprite.emissive).toBeUndefined();
    expect(dark.sprites[0]!.sprite.baked).toBeGreaterThan(0);
  });
});

describe('v2 hands behind the adapter', () => {
  it('a burning lantern in the off hand and a sword in the main hand are the pack\'s; anything else stays procedural', () => {
    const plain = heroView(heroLookOf(heroWith('longsword', 'lantern')), { tMs: 0, light: 100 });
    installFixture();
    const look = heroLookOf(heroWith('longsword', 'lantern'));
    expect(Object.keys(v2HandModels(look.ap)).sort()).toEqual(['main', 'off']);
    const view = heroView(look, { tMs: 0, light: 100 });
    expect(view).not.toBe(plain);
    const v2 = view.layers.filter(isV2Layer);
    expect(v2.map((l) => l.hand).sort()).toEqual(['main', 'off']);
    expect(view.layers.some((l) => !isV2Layer(l) && (l.hand === 'main' || l.hand === 'off'))).toBe(false);
    // hung from the frame's corners
    const off = v2.find((l) => l.hand === 'off')!;
    const main = v2.find((l) => l.hand === 'main')!;
    expect([off.x, off.y]).toEqual([4, GAME_H - 50]);
    expect([main.x, main.y]).toEqual([GAME_W - 70, GAME_H - 60]);
    // the flame of the light carried burns where the v2 lantern says, and is still the hero's light
    const flames = view.lights.filter((l) => l.hero);
    expect(flames).toEqual([{ sx: 34, sy: GAME_H - 30, color: [1, 179 / 255, 92 / 255], radius: 3, intensity: 1, flicker: 0.25, hero: true }]);
    // what the procedural view says besides its pixels is kept
    expect(view.camera).toEqual(plain.camera);
    expect(view.events).toEqual(plain.events);
    // in a fight the hands hang from the deck's top edge
    const fight = heroView(look, { tMs: 0, light: 100, deckTop: 290 });
    expect(fight.layers.find((l) => isV2Layer(l) && l.hand === 'off')!.y).toBe(290 - 50);
    // drawn over a frame: palette colours, the v2 pixels in their corner
    const frame = new PixelBuffer(GAME_W, GAME_H).clear(PAL.stone[2]!);
    drawHeroView(frame, view, 30);
    expect(frame.get(10, GAME_H - 10)).not.toBe(PAL.stone[2]);
    for (let i = 0; i < frame.data.length; i += 131) expect(isOnPalette(frame.data[i]!)).toBe(true);

    // no lantern, a mace: nothing of the pack
    const other = heroLookOf(heroWith('mace', null));
    expect(v2HandModels(other.ap)).toEqual({});
    const otherView = heroView(other, { tMs: 0, light: 100 });
    expect(otherView.layers.some(isV2Layer)).toBe(false);
    // at light 0 nothing burns: the lantern is the procedural, dead one
    expect(v2HandModels(heroLookOf(heroWith('longsword', 'lantern'), { light: 0 }).ap).off).toBeUndefined();
    // a ruined sword arm: the procedural hands show what is left
    const maimed = heroLookOf(heroWith('longsword', 'lantern'), { parts: [{ id: 'armR', condition: 'severed' }] });
    expect(v2HandModels(maimed.ap).main).toBeUndefined();
    setArtSet('legacy');
    expect(heroView(heroLookOf(heroWith('longsword', 'lantern')), { tMs: 0, light: 100 })).toBe(plain);
  });

  it('a strike takes the length and the impact of the v2 row; strikes stand in for each other', () => {
    const hero = heroWith('longsword', 'lantern');
    const legacy = heroClip(heroLookOf(hero), { kind: 'attack', anim: 'swing_light' });
    installFixture();
    const look = heroLookOf(hero);
    const clip = heroClip(look, { kind: 'attack', anim: 'swing_light' });
    expect(clip.anim).toBe(legacy.anim);
    expect([clip.ms, clip.impactMs]).toEqual([500, 250]);
    const def = v2HandModels(look.ap).main!;
    expect(v2HandClip(def, 'main', { anim: 'slash', hand: 'main' })?.name).toBe('slash');
    expect(v2HandClip(def, 'main', { anim: 'smash', hand: 'main' })?.name).toBe('slash');
    expect(v2HandClip(def, 'main', { anim: 'cast', hand: 'main' })).toBeNull();
    expect(v2HandClip(def, 'main', { anim: 'slash', hand: 'off' })).toBeNull();
    // mid-swing the main hand shows a cel of the slash row; the lantern keeps to its idle loop
    const idle = heroView(look, { tMs: 0, light: 100 });
    const swing = heroView(look, { tMs: 0, light: 100, clip: { clip, tMs: 260 } });
    const layer = (v: typeof idle, hand: string) => v.layers.find((l) => isV2Layer(l) && l.hand === hand)!;
    expect(layer(swing, 'main').buf).not.toBe(layer(idle, 'main').buf);
    expect(layer(swing, 'off').buf).toBe(layer(idle, 'off').buf);
    // a death lowers the v2 hands out of the frame
    const death = heroClip(look, { kind: 'death' });
    const dying = heroView(look, { tMs: 0, light: 100, clip: { clip: death, tMs: death.ms - 1 } });
    expect(layer(dying, 'off').y).toBeGreaterThanOrEqual(GAME_H);
  });

  it('a model composed with the deck over its sleeves keeps to the frame\'s bottom in a fight; its light follows the flame', () => {
    installFixture();
    const look = heroLookOf(heroWith('longsword', 'lantern'));
    const lifted = v2HandModels(look.ap).off!;
    const fight = { tMs: 0, clip: null, frameW: GAME_W, frameH: GAME_H, deckTop: 290 };
    expect(v2HandLayer(lifted, 'off', fight, 'lantern')!.layer.y).toBe(290 - 50);
    const decked = { ...lifted, deckLift: false, lights: [{ ...lifted.lights[0]!, track: { raise_light: [[30, 20], [31, 12], [33, 4]] as [number, number][] } }] };
    expect(v2HandLayer(decked, 'off', fight, 'lantern')!.layer.y).toBe(GAME_H - 50);
    // the light: the track's point on the frame playing, else the model's point
    const raise = { clip: { anim: 'raise_light' as const, hand: 'off' as const, ms: 300 }, tMs: 150 };
    const up = v2HandLayer(decked, 'off', { ...fight, clip: raise }, 'lantern')!;
    expect([up.lights[0]!.sx - up.layer.x, up.lights[0]!.sy - up.layer.y]).toEqual([31, 12]);
    const still = v2HandLayer(decked, 'off', fight, 'lantern')!;
    expect([still.lights[0]!.sx - still.layer.x, still.lights[0]!.sy - still.layer.y]).toEqual([30, 20]);
  });

  it('which light is the hero\'s own: the one that says so, of the kind carried', () => {
    installFixture();
    const def = v2HandModels(heroLookOf(heroWith('longsword', 'lantern')).ap).off!;
    const glint = { ...def.lights[0]!, x: 5, y: 5 };
    // nothing says `hero`: the first light of the hand that carries the light source
    expect(v2HeroLights({ ...def, lights: [def.lights[0]!, glint] }, 'lantern')).toEqual([true, false]);
    // one says so: that one, wherever it stands in the list
    expect(v2HeroLights({ ...def, lights: [glint, { ...def.lights[0]!, hero: true, kind: 'lantern' }] }, 'lantern')).toEqual([false, true]);
    // … while the hero carries that kind of light; a hand that carries none has no hero light
    expect(v2HeroLights({ ...def, lights: [{ ...def.lights[0]!, hero: true, kind: 'lantern' }] }, 'torch')).toEqual([false]);
    expect(v2HeroLights({ ...def, lights: [{ ...def.lights[0]!, hero: true }] }, null)).toEqual([false]);
    // through the adapter: a v2 lantern whose only light is a glint leaves the procedural flame where it was
    const look = heroLookOf(heroWith('longsword', 'lantern'));
    const procedural = heroView(look, { tMs: 0, light: 100 });
    expect(procedural.lights.filter((l) => l.hero)).toHaveLength(1);
    const pack = fixturePack();
    const vms = new Map(pack.viewmodels);
    vms.set('lantern', { ...pack.viewmodels.get('lantern')!, lights: [{ ...pack.viewmodels.get('lantern')!.lights[0]!, hero: true, kind: 'torch' }] });
    setV2Pack({ ...pack, viewmodels: vms });
    provideV2Images([['viewmodels/lantern/sheet.png', painted('viewmodels/lantern/sheet.png')]]);
    setArtSet('legacy');
    const legacyFlame = heroView(look, { tMs: 0, light: 100 }).lights.filter((l) => l.hero);
    setArtSet('v2');
    // (going legacy let go of the decoded world art: back on v2 it is decoded again)
    provideV2Images([['viewmodels/lantern/sheet.png', painted('viewmodels/lantern/sheet.png')]]);
    const view = heroView(look, { tMs: 0, light: 100 });
    expect(view.layers.some((l) => isV2Layer(l) && l.hand === 'off')).toBe(true);
    expect(view.lights.filter((l) => l.hero)).toEqual(legacyFlame);
  });

  it('a clip that says `hold` keeps its last frame until the next clip; clips by view animation id take the row\'s timing', () => {
    const hero = heroWith('longsword', 'lantern');
    const legacyRaise = heroAnimClip(heroLookOf(hero), 'raise_light')!;
    expect(legacyRaise).toMatchObject({ anim: 'raise_light', hand: 'off', loop: false });
    expect(legacyRaise.hold).toBeUndefined();
    expect(heroAnimClip(heroLookOf(hero), 'somersault')).toBeNull();
    // the fixture's lantern: `raise_light` is 3 frames at 10 fps, told to hold
    const pack = fixturePack();
    const vms = new Map(pack.viewmodels);
    const lantern = pack.viewmodels.get('lantern')!;
    vms.set('lantern', { ...lantern, clips: { ...lantern.clips, raise_light: { ...lantern.clips['raise_light']!, hold: true } } });
    setV2Pack({ ...pack, viewmodels: vms });
    provideV2Images([['viewmodels/lantern/sheet.png', painted('viewmodels/lantern/sheet.png')], ['viewmodels/longsword/sheet.png', painted('viewmodels/longsword/sheet.png')]]);
    const look = heroLookOf(hero);
    const raise = heroAnimClip(look, 'raise_light')!;
    expect(raise).toMatchObject({ anim: 'raise_light', hand: 'off', ms: 300, impactMs: 0, loop: false, hold: true });
    // long after its 300 ms it is still on screen, on its last cel
    expect(clipRuns({ clip: raise, tMs: 5000 })).toBe(true);
    expect(clipRuns({ clip: { ...raise, hold: false }, tMs: 5000 })).toBe(false);
    const layer = (tMs: number) => heroView(look, { tMs: 0, light: 100, clip: { clip: raise, tMs } }).layers.find((l) => isV2Layer(l) && l.hand === 'off')!;
    const idle = heroView(look, { tMs: 0, light: 100 }).layers.find((l) => isV2Layer(l) && l.hand === 'off')!;
    expect(layer(250).buf).not.toBe(idle.buf);
    expect(layer(5000).buf).toBe(layer(250).buf);
    expect(layer(50).buf).not.toBe(layer(250).buf);
    // a slash by id: the main hand, the row's length and impact (8 frames at 16 fps, impact frame 4)
    expect(heroAnimClip(look, 'slash')).toMatchObject({ anim: 'slash', hand: 'main', ms: 500, impactMs: 250 });
    expect(heroAnimClip(look, 'slash')!.hold).toBeUndefined();
  });

  it('a clip its own arm\'s model has no row for is played by the other hand\'s model when that has one (the sword blocks)', () => {
    const hero = heroWith('longsword', 'lantern');
    const legacyBlock = heroAnimClip(heroLookOf(hero), 'block')!;
    // the procedural block is the off arm's (a shield arm); here that arm holds the lantern
    expect(legacyBlock.hand).toBe('off');
    const pack = fixturePack();
    const vms = new Map(pack.viewmodels);
    const sword = pack.viewmodels.get('longsword')!;
    vms.set('longsword', { ...sword, clips: { ...sword.clips, block: { row: 1, frames: 4, fps: 10, loop: false, impactFrame: 2 } } });
    installFixture();
    // without a block row anywhere: nobody plays it, the procedural timing stands
    const plain = heroLookOf(hero);
    expect(v2ActingHand(v2HandModels(plain.ap), legacyBlock)).toBeNull();
    expect(heroAnimClip(plain, 'block')).toEqual(legacyBlock);
    setV2Pack({ ...pack, viewmodels: vms });
    provideV2Images([['viewmodels/lantern/sheet.png', painted('viewmodels/lantern/sheet.png')], ['viewmodels/longsword/sheet.png', painted('viewmodels/longsword/sheet.png')]]);
    const look = heroLookOf(hero);
    const models = v2HandModels(look.ap);
    expect(v2ActingHand(models, legacyBlock)).toBe('main');
    expect(v2ActingHand(models, { anim: 'slash', hand: 'main' })).toBe('main');
    // (a light held in the hand raises it for a spell, as the procedural lantern lifts and flares: its `raise_light`)
    expect(v2ActingHand(models, { anim: 'cast', hand: 'off' })).toBe('off');
    expect(v2HandClip(models.off!, 'off', { anim: 'cast', hand: 'off' })).toMatchObject({ name: 'raise_light', clip: { hold: false } });
    expect(v2ActingHand(models, { anim: 'drink', hand: 'off' })).toBeNull();
    // the clip takes the sword row's timing, and the sword's cel changes while the lantern keeps to its idle
    const block = heroAnimClip(look, 'block')!;
    expect([block.hand, block.ms, block.impactMs]).toEqual(['off', 400, 200]);
    const idle = heroView(look, { tMs: 0, light: 100 });
    const guard = heroView(look, { tMs: 0, light: 100, clip: { clip: block, tMs: 210 } });
    const layer = (v: typeof idle, hand: string) => v.layers.find((l) => isV2Layer(l) && l.hand === hand)!;
    expect(layer(guard, 'main').buf).not.toBe(layer(idle, 'main').buf);
    expect(layer(guard, 'off').buf).toBe(layer(idle, 'off').buf);
  });
});

describe('v2 effects behind the adapter', () => {
  it('a drawn sheet plays in place of the effect it replaces; a bloody one never with gore off', () => {
    installFixture();
    expect(v2Effect('slash', 'world', 'full')?.id).toBe('hit_slash');
    expect(v2Effect('slash', 'screen', 'full')).toBeUndefined();
    // one legacy id, two spaces: the world sheet on a creature, the screen sheet on the hero's own view
    expect(v2Effect('bite', 'screen', 'full')?.id).toBe('deaths_door');
    expect(v2Effect('bite', 'screen', 'reduced')?.id).toBe('deaths_door');
    expect(v2Effect('bite', 'world', 'full')?.id).toBe('blood_burst');
    expect(v2Effect('bite', 'world', 'reduced')?.id).toBe('blood_burst');
    expect(v2Effect('bite', 'world', 'off')).toBeUndefined();
    expect(v2Effect('pyre', 'world', 'full')).toBeUndefined();
    const def = v2Effect('slash', 'world', 'full')!;
    const at = { x: 3, y: 3.5, z: 0.5 };
    const m = v2EffectAt(def, 0, at)!;
    expect(m.billboard).toMatchObject({ x: 3, y: 3.5, z: 0.5 });
    // light itself: a small light of its own colour, washed, fading with the clip
    expect(m.light!.intensity).toBeGreaterThan(v2EffectAt(def, 400, at)!.light!.intensity!);
    expect(v2EffectAt(def, 500, at)).toBeNull();
    expect(v2EffectAt(def, -1, at)).toBeNull();
    expect([-1, 0, 499, 500].map((t) => v2EffectPhase(def, t))).toEqual(['before', 'playing', 'playing', 'over']);
    expect(v2EffectPhase({ ...def, loop: true }, 99999)).toBe('playing');
    expect(v2EffectAt(v2Effect('bite', 'world', 'full')!, 0, at)!.light).toBeNull();
  });

  it('the effect layer stages the sheet and keeps the procedural effect\'s lights', () => {
    const run = (gore: 'full' | 'reduced' = 'full'): { sprites: number; points: number; lights: number; v2: number } => {
      const layer = new EffectLayer();
      layer.gore = gore;
      layer.add({ id: 'slash', at: { x: 3, y: 3.5, z: 0.5 }, t0: 0, seed: 5 });
      const st = stagePlace(spec, 80, 0);
      const s0 = st.sprites.length;
      const p0 = st.points.length;
      const l0 = st.lights.length;
      layer.stage(st, 80);
      return { sprites: st.sprites.length - s0, points: st.points.length - p0, lights: st.lights.length - l0, v2: st.sprites.slice(s0).filter((b) => b.sprite.glow).length };
    };
    const legacy = run();
    expect(legacy.sprites + legacy.points).toBeGreaterThan(0);
    installFixture();
    // a slash is a wet blow: at full gore the pack's blood burst plays under the dry spark
    const v2 = run();
    expect(v2).toEqual({ sprites: 2, points: 0, lights: legacy.lights + 1, v2: 1 });
    expect(run('reduced')).toEqual({ sprites: 1, points: 0, lights: legacy.lights + 1, v2: 1 });
    setArtSet('legacy');
    expect(run()).toEqual(legacy);
  });

  it('gore off: a wet blow is its dry self, and the sheet of that dry effect is the one shown', () => {
    installFixture();
    // the fixture's spark replaces `slash`; nothing replaces `blunt` (what a slash is with gore off)
    expect(v2Effect('slash', 'world', 'off')).toBeUndefined();
    const pack = fixturePack();
    const fx = new Map(pack.fx);
    fx.set('hit_slash', { ...pack.fx.get('hit_slash')!, replaces: ['blunt'] });
    setV2Pack({ ...pack, fx });
    provideV2Images([['fx/hit_slash/sheet.png', painted('fx/hit_slash/sheet.png')], ['fx/blood_burst/sheet.png', painted('fx/blood_burst/sheet.png')]]);
    expect(v2Effect('slash', 'world', 'off')?.id).toBe('hit_slash');
    expect(v2Effect('bite', 'world', 'off')?.id).toBe('hit_slash');
    expect(v2Effect('bite', 'world', 'full')?.id).toBe('blood_burst');
    // the burst joins only a dry sheet of a wet blow, at full gore
    const spark = v2Effect('blunt', 'world', 'full')!;
    expect(v2WetBurst('slash', spark, 'full')?.id).toBe('blood_burst');
    expect(v2WetBurst('slash', spark, 'reduced')).toBeUndefined();
    expect(v2WetBurst('slash', spark, 'off')).toBeUndefined();
    expect(v2WetBurst('blunt', spark, 'full')).toBeUndefined();
    expect(v2WetBurst('bite', v2Effect('bite', 'world', 'full')!, 'full')).toBeUndefined();
    expect(v2WetBurst('slash', { ...spark, over: true }, 'full')).toBeUndefined();
  });

  it('a spell keeps its procedural gathering and flight; the sheet is its impact', () => {
    // the fixture's blood burst stands in for `bite`; here it is told to stand in for a spell's impact effect
    const impact = spellEffect('ember_volley').impact;
    const pack = fixturePack();
    const fx = new Map(pack.fx);
    fx.set('hit_slash', { ...pack.fx.get('hit_slash')!, replaces: [impact] });
    installFixture();
    setV2Pack({ ...pack, fx });
    provideV2Images([['fx/hit_slash/sheet.png', painted('fx/hit_slash/sheet.png')]]);
    const stageAt = (clock: number): { v2: number; legacy: number } => {
      const layer = new EffectLayer();
      layer.add({ id: impact, spell: 'ember_volley', at: { x: 4, y: 3.5, z: 0.5 }, from: { x: 1.7, y: 3.6, z: 0.4 }, t0: 0, seed: 5 });
      const st = stagePlace(spec, 80, 0);
      const s0 = st.sprites.length;
      const p0 = st.points.length;
      layer.stage(st, clock);
      const added = st.sprites.slice(s0);
      return { v2: added.filter((b) => b.sprite.pxPerUnit === 64 && b.sprite.glow).length, legacy: added.filter((b) => !(b.sprite.pxPerUnit === 64 && b.sprite.glow)).length + st.points.length - p0 };
    };
    // in flight: only the procedural sequence (the sign in the hand, the carrier crossing the hall)
    const flying = stageAt(SPELL_IMPACT_MS - 150);
    expect(flying.v2).toBe(0);
    expect(flying.legacy).toBeGreaterThan(0);
    // landed: the sheet IS the impact — the procedural billboards and points are not drawn under it
    const landed = stageAt(SPELL_IMPACT_MS + 40);
    expect(landed).toEqual({ v2: 1, legacy: 0 });
    // the sheet has played (6 frames at 12 fps): nothing of the impact is left, the procedural one does not come back
    expect(stageAt(SPELL_IMPACT_MS + 700)).toEqual({ v2: 0, legacy: 0 });
    // told to play OVER the procedural effect, both are there
    setV2Pack({ ...pack, fx: new Map(fx).set('hit_slash', { ...fx.get('hit_slash')!, over: true }) });
    provideV2Images([['fx/hit_slash/sheet.png', painted('fx/hit_slash/sheet.png')]]);
    const both = stageAt(SPELL_IMPACT_MS + 40);
    expect(both.v2).toBe(1);
    expect(both.legacy).toBeGreaterThan(0);
  });

  it('a sheet that cannot deliver its frames is not used at all: impacts, auras and screen effects stay procedural', () => {
    const stageHit = (): { v2: number; legacy: number } => {
      const layer = new EffectLayer();
      layer.add({ id: 'slash', at: { x: 3, y: 3.5, z: 0.5 }, t0: 0, seed: 5 });
      layer.beginAuras();
      layer.keepAura('a', 'slash', { x: 3, y: 3.5, z: 0.5 }, 1);
      layer.endAuras();
      const st = stagePlace(spec, 80, 0);
      const s0 = st.sprites.length;
      const p0 = st.points.length;
      layer.stage(st, 80);
      const added = st.sprites.slice(s0);
      return { v2: added.filter((b) => b.sprite.pxPerUnit === 64 && b.sprite.glow).length, legacy: added.filter((b) => !(b.sprite.pxPerUnit === 64 && b.sprite.glow)).length + st.points.length - p0 };
    };
    const legacy = stageHit();
    installFixture();
    // whole sheets: the hit and the aura are the pack's (the fixture's spark stands in for `slash` in both uses)
    expect(stageHit().v2).toBe(2);
    // the spark's sheet arrives two frames short of the six its JSON names
    provideV2Images([['fx/hit_slash/sheet.png', painted('fx/hit_slash/sheet.png').crop(0, 0, 16 * 4, 16)]]);
    expect(v2Effect('slash', 'world', 'full')).toBeUndefined();
    expect(stageHit()).toEqual(legacy);
    expect(v2Status().problems.join('\n')).toMatch(/fx\/hit_slash\/sheet\.png: 6 frames of 16×16 do not fit the 64×16 sheet/);
    // a screen sheet too small for its frames: the role is not filled, the procedural edge aura is drawn
    provideV2Images([['fx/deaths_door/sheet.png', painted('fx/deaths_door/sheet.png').crop(0, 0, 64, 36)]]);
    expect(v2ScreenSheet('deaths_door')).toBeUndefined();
    expect(v2Effect('bite', 'screen', 'full')).toBeUndefined();
    const frame = new PixelBuffer(GAME_W, GAME_H).clear(PAL.stone[3]!);
    expect(drawV2Screen(frame, { tMs: 0, deathsDoor: true })).toBe(0);
    // and `drawV2Sheet` says when it did not stand in: before it begins, or without its cel
    installFixture();
    const door = v2ScreenSheet('deaths_door')!;
    expect(drawV2Sheet(frame, door, -1)).toBe(false);
    expect(drawV2Sheet(frame, door, 0)).toBe(true);
    expect(drawV2Sheet(frame, { ...door, loop: false }, 5000)).toBe(true);
    expect(drawV2Sheet(frame, { ...door, id: 'nope' }, 0)).toBe(false);
  });

  it('screen sheets: the pack fills roles by id; drawn over the frame on the palette', () => {
    const frame = new PixelBuffer(GAME_W, GAME_H).clear(PAL.stone[3]!);
    expect(drawV2Screen(frame, { tMs: 0, deathsDoor: true, hpPct: 0.1, light: 5 })).toBe(0);
    installFixture();
    expect(v2ScreenSheet('deaths_door')?.id).toBe('deaths_door');
    expect(v2ScreenSheet('vignette')).toBeUndefined();
    expect(drawV2Screen(frame, { tMs: 0, deathsDoor: false, hpPct: 1, light: 90 })).toBe(0);
    expect(drawV2Screen(frame, { tMs: 0, deathsDoor: true, hpPct: 0.1, light: 5 })).toBe(1);
    // a 64 × 36 sheet is centred on the frame by its anchor
    expect(frame.get(GAME_W / 2, GAME_H / 2)).not.toBe(PAL.stone[3]);
    expect(frame.get(4, 4)).toBe(PAL.stone[3]);
    // an additive sheet lights what is under it, on its own ramp
    const lit = new PixelBuffer(GAME_W, GAME_H).clear(PAL.stone[3]!);
    drawV2Sheet(lit, { ...v2ScreenSheet('deaths_door')!, blend: 'add' }, 0, 1);
    const c = lit.get(GAME_W / 2, GAME_H / 2);
    expect(isOnPalette(c)).toBe(true);
    expect(c).not.toBe(PAL.stone[3]);
  });
});
