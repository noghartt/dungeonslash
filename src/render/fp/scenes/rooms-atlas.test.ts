import { describe, expect, it } from 'vitest';
import { ROOM_TYPES } from '../../../data/ids';
import { LIGHT } from '../../pixel/light';
import { ATLAS_SCENES, PLACE_BIOMES, stagePlace } from './rooms-atlas';
import { abbeyTextures } from '../env';
import { buildPack } from '../../v2/pack';
import { artSet, setArtSet, setV2Pack, provideV2Images } from '../../v2/store';
import { PixelBuffer } from '../../pixel/buffer';

describe('room atlas', () => {
  it('covers every room type in each of the three dungeon art sets', () => {
    expect(ATLAS_SCENES.map((s) => s.id)).toEqual(PLACE_BIOMES.flatMap((b) => ROOM_TYPES.map((r) => `${b}_${r}`)));
  });
  it('leaves the four-rank battle lane open even in short vaults and ambush rooms', () => {
    for (const room of ROOM_TYPES) {
      const st = stagePlace('ossuary', room, 60, 0, { heroLight: false, variant: 1 });
      const { x, y } = st.camera;
      for (const s of st.sprites) {
        if (s.alpha !== undefined || s.x > x + 5.2) continue;
        const half = s.sprite.buf.w / s.sprite.pxPerUnit / 2;
        expect(Math.abs(s.y - y) - half, room).toBeGreaterThan(0.95);
      }
      for (let cx = Math.floor(x); cx <= Math.floor(x + 5.2); cx++)
        for (let cy = Math.floor(y - 0.95); cy <= Math.floor(y + 0.95); cy++) expect(st.map.walls[cy * st.map.w + cx]).toBe(0);
      expect(st.lights.some((l) => l.x < x + 0.5)).toBe(false);
    }
  });
  it('reuses immutable tide textures and separates moon glass from the wet albedo', () => {
    const a = abbeyTextures();
    expect(abbeyTextures()).toBe(a);
    expect(a.choir_grille.emissive?.some(Boolean)).toBe(true);
    expect(a.flooded_flags.emissive).toBeUndefined();
  });
  it('stages the painted pavement and merchant booth only in their dungeon and set', () => {
    const dir = 'env/drowned_abbey/';
    const tex = `${dir}tex/aisle_walkboard.png`, prop = `${dir}props/mercers_booth.png`;
    const env = { dungeon: 'drowned_abbey', textures: { aisle_walkboard: { file: 'tex/aisle_walkboard.png' } }, props: { mercers_booth: { file: 'props/mercers_booth.png', frameW: 20, frameH: 20 } } };
    const pack = buildPack({ [`/assets/v2/${dir}env.json`]: env }, { [`/assets/v2/${tex}`]: 'mock:floor', [`/assets/v2/${prop}`]: 'mock:booth' });
    const prev = artSet();
    try {
      setV2Pack(pack);
      setArtSet('v2');
      provideV2Images([[tex, new PixelBuffer(64, 64).clear(0xff773322)], [prop, new PixelBuffer(20, 20).clear(0xff776655)]]);
      const painted = (b: 'crimson_cathedral' | 'drowned_abbey') => {
        const s = stagePlace(b, 'merchant', 60, 0);
        return [s.map.flatMaterials.some(t => t?.id.includes('aisle_walkboard')), s.sprites.some(b => b.sprite.buf.data.includes(0xff776655))];
      };
      expect(painted('drowned_abbey')).toEqual([true, true]);
      expect(painted('crimson_cathedral')).toEqual([false, false]);
      setArtSet('legacy');
      expect(painted('drowned_abbey')).toEqual([false, false]);
    } finally {
      setV2Pack(undefined);
      setArtSet(prev);
    }
  });
  it('puts painted Cathedral glass spill at its lancets, not on the treasure chest', () => {
    const dir = 'env/crimson_cathedral/';
    const file = `${dir}tex/lancet_window.png`, mask = `${dir}tex/lancet_window.emit.png`;
    const env = { dungeon: 'crimson_cathedral', textures: { lancet_window: { file: 'tex/lancet_window.png', emit: 'tex/lancet_window.emit.png' } } };
    const pack = buildPack({ [`/assets/v2/${dir}env.json`]: env }, { [`/assets/v2/${file}`]: 'mock:lancet', [`/assets/v2/${mask}`]: 'mock:emit' });
    const prev = artSet();
    try {
      setV2Pack(pack); setArtSet('v2');
      provideV2Images([[file, new PixelBuffer(64, 128).clear(0xff332277)], [mask, new PixelBuffer(64, 128).clear(0xffffffff)]]);
      const lights = () => stagePlace('crimson_cathedral', 'treasure', 60, 0, { heroLight: false }).lights;
      const v2 = lights();
      expect(v2.some(l => l.color === LIGHT.blood)).toBe(false);
      expect(v2.filter(l => l.radius === 1.08).map(l => l.y)).toEqual([1.5, 5.5]);
      setArtSet('legacy');
      expect(lights().some(l => l.color === LIGHT.blood)).toBe(true);
    } finally {
      setV2Pack(undefined); setArtSet(prev);
    }
  });
  it('uses the equipped light and retains static floor evidence across animation frames', () => {
    const s = stagePlace('drowned_abbey', 'combat', 76, 0, { heroColor: LIGHT.blood, gore: 1 });
    const later = stagePlace('drowned_abbey', 'combat', 76, 555, { heroColor: LIGHT.blood, gore: 1 });
    const dark = stagePlace('drowned_abbey', 'combat', 0, 555, { heroColor: LIGHT.blood });
    expect(s.map).toBe(later.map);
    expect(s.decals).toBe(later.decals);
    expect(s.decals?.floor).not.toBe(dark.decals?.floor);
    expect(s.lights.some((l) => l.color === LIGHT.blood)).toBe(true);
    expect(dark.lights.some((l) => l.color === LIGHT.blood)).toBe(false);
  });
});
