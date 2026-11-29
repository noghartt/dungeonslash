import { describe, expect, it } from 'vitest';
import { ROOM_TYPES } from '../../../data/ids';
import { LIGHT } from '../../pixel/light';
import { ATLAS_SCENES, PLACE_BIOMES, stagePlace } from './rooms-atlas';
import { abbeyTextures } from '../env';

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
