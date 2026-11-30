import { describe, expect, it } from 'vitest';
import { V2_LIMITS, hexLight, joinPath, parseActor, parseClip, parseEnv, parseFx, parseViewModel, playProblem } from './parse';
import { ACTOR_JSON, ENV_JSON, FX_JSON, VIEW_JSON } from './__fixtures__/pack';

const files = (...list: string[]) => {
  const set = new Set(list);
  return (p: string) => set.has(p);
};

describe('v2 pack JSON (docs/ASSETS_V2.md §2)', () => {
  it('joins pack paths and never leaves the pack', () => {
    expect(joinPath('actors/ghoul', 'r1.png')).toBe('actors/ghoul/r1.png');
    expect(joinPath('env/ossuary', './tex/../props/coffin.png')).toBe('env/ossuary/props/coffin.png');
    expect(joinPath('env/ossuary', '../../backdrops/x.png')).toBe('backdrops/x.png');
    expect(joinPath('fx/a', '../../../etc/passwd')).toBeNull();
  });

  it('reads light colours', () => {
    expect(hexLight('#ffb35c')).toEqual([1, 179 / 255, 92 / 255]);
    expect(hexLight('ff0000')).toEqual([1, 0, 0]);
    expect(hexLight('orange')).toBeUndefined();
    expect(hexLight(7)).toBeUndefined();
  });

  it('parses a clip, with defaults, and says what is wrong with a bad one', () => {
    expect(parseClip({ row: 1, frames: 8, fps: 10, impactFrame: 4 }, 'attack')).toEqual({ row: 1, frames: 8, fps: 10, loop: false, impactFrame: 4 });
    expect(parseClip({ row: 0, frames: 6, loop: true }, 'idle')).toEqual({ row: 0, frames: 6, fps: 10, loop: true });
    // an impact frame past the end is the last frame
    expect(parseClip({ row: 0, frames: 3, impactFrame: 9 }, 'x')).toMatchObject({ impactFrame: 2 });
    // a held one-shot; a loop has no last frame to hold
    expect(parseClip({ row: 1, frames: 6, fps: 10, hold: true }, 'raise_light')).toEqual({ row: 1, frames: 6, fps: 10, loop: false, hold: true });
    expect(parseClip({ row: 0, frames: 6, loop: true, hold: true }, 'idle')).toEqual({ row: 0, frames: 6, fps: 10, loop: true });
    expect(parseClip({ row: 0, frames: 0 }, 'x')).toMatch(/frames/);
    expect(parseClip({ row: -1, frames: 2 }, 'x')).toMatch(/row/);
    expect(parseClip({ row: 0, frames: 2, fps: 0 }, 'x')).toMatch(/fps/);
    expect(parseClip('idle', 'x')).toMatch(/not an object/);
  });

  it('bounds what plays: a file cannot ask for a billion frames, a frame every 1e300 s, or a clip of minutes', () => {
    expect(playProblem(8, 10)).toBeNull();
    expect(playProblem(V2_LIMITS.frames, V2_LIMITS.maxFps)).toBeNull();
    expect(playProblem(1e9, 10)).toMatch(/frames/);
    expect(playProblem(0, 10)).toMatch(/frames/);
    expect(playProblem(2.5, 10)).toMatch(/frames/);
    expect(playProblem(8, 1e-300)).toMatch(/fps/);
    expect(playProblem(8, 0)).toMatch(/fps/);
    expect(playProblem(8, 61)).toMatch(/fps/);
    expect(playProblem(8, Number.NaN)).toMatch(/fps/);
    // 64 frames at 1 fps would be a minute of one clip
    expect(playProblem(64, 1)).toMatch(/longer than 20 s/);
    expect(parseClip({ row: 0, frames: 1e9, fps: 10 }, 'idle')).toMatch(/clip "idle": bad frames/);
    expect(parseClip({ row: 0, frames: 8, fps: 1e-300 }, 'idle')).toMatch(/clip "idle": bad fps/);
    expect(parseClip({ row: 1e9, frames: 8 }, 'idle')).toMatch(/bad row/);
    // an actor whose idle is out of bounds has no idle: rejected as a whole
    const dir = 'actors/skeleton_soldier';
    expect(parseActor({ ...ACTOR_JSON, clips: { ...ACTOR_JSON.clips, idle: { row: 0, frames: 1e9, fps: 8, loop: true } } }, dir, files(`${dir}/r1.png`))).toMatchObject({ ok: false });
    // a view model keeps its other clips; a prop, a texture, an effect out of bounds loses itself
    const vm = parseViewModel({ ...VIEW_JSON, clips: { ...VIEW_JSON.clips, raise_light: { row: 1, frames: 3, fps: 1e-300 } } }, 'viewmodels/lantern', files('viewmodels/lantern/sheet.png'));
    expect(vm.ok && Object.keys(vm.value.clips)).toEqual(['idle']);
    const env = parseEnv({ textures: { water: { file: 'tex/bone_wall.png', frames: 1e9 } }, props: { fan: { file: 'props/coffin.png', frameW: 4, frameH: 4, frames: 1e9, fps: 10 }, slow: { file: 'props/coffin.png', frameW: 4, frameH: 4, frames: 4, fps: 1e-300 }, still: { file: 'props/coffin.png', frameW: 4, frameH: 4, fps: 0 } } }, 'env/ossuary', files('env/ossuary/tex/bone_wall.png', 'env/ossuary/props/coffin.png'));
    expect(env.ok && [Object.keys(env.value.textures), Object.keys(env.value.props)]).toEqual([[], ['still']]);
    expect(env.ok && env.warnings.join('\n')).toMatch(/texture water: bad frames[\s\S]*prop fan: bad frames[\s\S]*prop slow: bad fps/);
    expect(parseFx({ ...FX_JSON, frames: 1e9 }, 'fx/hit_slash', files('fx/hit_slash/sheet.png'))).toMatchObject({ ok: false, reason: expect.stringMatching(/frames/) });
    expect(parseFx({ ...FX_JSON, fps: 1e-300 }, 'fx/hit_slash', files('fx/hit_slash/sheet.png'))).toMatchObject({ ok: false, reason: expect.stringMatching(/fps/) });
  });

  describe('actor.json', () => {
    const dir = 'actors/skeleton_soldier';
    it('keeps the ranks whose sheet exists; a missing sheet only loses its rank', () => {
      const r = parseActor(ACTOR_JSON, dir, files(`${dir}/r1.png`, `${dir}/r1.emit.png`, `${dir}/r2.png`));
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.value.id).toBe('skeleton_soldier');
      expect(r.value.ranks[0]).toEqual({ file: `${dir}/r1.png`, emit: `${dir}/r1.emit.png`, cellW: 40, cellH: 50, anchorX: 20, anchorY: 48 });
      expect(r.value.ranks[1]).toMatchObject({ file: `${dir}/r2.png` });
      expect(r.value.ranks[1]!.emit).toBeUndefined();
      expect(r.value.ranks[2]).toBeUndefined();
      expect(r.value.ranks[3]).toBeUndefined();
      expect(r.warnings.join('\n')).toMatch(/rank 3: sheet "r3.png" not found/);
      expect(r.value.lights).toEqual([{ frame: 'all', x: 0.05, y: 0.15, color: [1, 179 / 255, 92 / 255], radius: 1.2, flicker: 0.3 }]);
    });

    it('reads the distance a rank is authored for (a boss nearer than its rank); a bad one is ignored', () => {
      const has = files(`${dir}/r1.png`, `${dir}/r2.png`);
      const r = parseActor({ ...ACTOR_JSON, ranks: { '1': { ...ACTOR_JSON.ranks['1'], dist: 2 }, '2': { ...ACTOR_JSON.ranks['2'], dist: 'far' } } }, dir, has);
      expect(r.ok && r.value.ranks[0]!.dist).toBe(2);
      expect(r.ok && r.value.ranks[1]!.dist).toBeUndefined();
      expect(r.ok && r.warnings.join('\n')).toMatch(/rank 2: bad dist/);
      const plain = parseActor(ACTOR_JSON, dir, has);
      expect(plain.ok && plain.value.ranks[0]!.dist).toBeUndefined();
    });

    it('picks up a sibling .emit.png the JSON did not name', () => {
      const json = { ...ACTOR_JSON, ranks: { '2': ACTOR_JSON.ranks['2'] } };
      const r = parseActor(json, dir, files(`${dir}/r2.png`, `${dir}/r2.emit.png`));
      expect(r.ok && r.value.ranks[1]!.emit).toBe(`${dir}/r2.emit.png`);
    });

    it('rejects what cannot be drawn', () => {
      const has = files(`${dir}/r1.png`);
      expect(parseActor(null, dir, has)).toEqual({ ok: false, reason: 'not an object' });
      expect(parseActor({ ...ACTOR_JSON, heightUnits: 0 }, dir, has)).toMatchObject({ ok: false, reason: 'bad heightUnits' });
      expect(parseActor({ ...ACTOR_JSON, clips: { idle: ACTOR_JSON.clips.idle } }, dir, has)).toMatchObject({ ok: false });
      expect(parseActor(ACTOR_JSON, dir, files())).toEqual({ ok: false, reason: 'no rank sheet found' });
      // an anchor outside its cell would draw the figure off its spot
      const off = parseActor({ ...ACTOR_JSON, ranks: { '1': { ...ACTOR_JSON.ranks['1'], anchorY: 99 } } }, dir, has);
      expect(off).toEqual({ ok: false, reason: 'no rank sheet found' });
    });

    it('skips a broken clip and keeps the others', () => {
      const r = parseActor({ ...ACTOR_JSON, clips: { ...ACTOR_JSON.clips, hit: { row: 3, frames: 'three' } } }, dir, files(`${dir}/r1.png`));
      expect(r.ok && Object.keys(r.value.clips)).toEqual(['idle', 'attack', 'dying']);
      expect(r.ok && r.warnings.some((w) => /clip "hit"/.test(w))).toBe(true);
    });
  });

  describe('env.json', () => {
    const dir = 'env/ossuary';
    const has = files(`${dir}/tex/bone_wall.png`, `${dir}/tex/skull_niche.png`, `${dir}/tex/skull_niche.emit.png`, `${dir}/tex/flagstone.png`, `${dir}/props/sconce_torch.png`, `${dir}/props/sconce_torch.emit.png`, `${dir}/props/coffin.png`, 'backdrops/ossuary_vista.png');
    it('each texture and prop stands alone', () => {
      const r = parseEnv(ENV_JSON, dir, has);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(Object.keys(r.value.textures)).toEqual(['bone_wall', 'skull_niche', 'flagstone']);
      expect(r.value.textures['skull_niche']).toEqual({ id: 'skull_niche', file: `${dir}/tex/skull_niche.png`, emit: `${dir}/tex/skull_niche.emit.png`, frames: 1, fps: 8 });
      expect(r.warnings).toContain('texture missing: file not found');
      expect(r.value.props['sconce_torch']).toEqual({ id: 'sconce_torch', file: `${dir}/props/sconce_torch.png`, emit: `${dir}/props/sconce_torch.emit.png`, frameW: 12, frameH: 24, frames: 4, fps: 10, pxPerUnit: 64, anchorX: 6, anchorY: 20, lights: [{ x: 0, y: 0.3, kind: 'torch' }] });
      // defaults: one frame, standing on the floor at its bottom centre, and NO word about lights (the legacy prop's apply)
      expect(r.value.props['coffin']).toEqual({ id: 'coffin', file: `${dir}/props/coffin.png`, frameW: 64, frameH: 24, frames: 1, fps: 10, pxPerUnit: 64, anchorX: 32, anchorY: 24 });
      expect(r.value.backdrop).toBe('backdrops/ossuary_vista.png');
    });

    it('an unknown light kind burns like a candle; `"lights": []` means none', () => {
      const r = parseEnv({ props: { a: { file: 'props/coffin.png', frameW: 4, frameH: 4, lights: [{ x: 0, y: 1, kind: 'bonfire' }] }, b: { file: 'props/coffin.png', frameW: 4, frameH: 4, lights: [] } } }, dir, has);
      expect(r.ok && r.value.props['a']!.lights).toEqual([{ x: 0, y: 1, kind: 'candle' }]);
      expect(r.ok && r.value.props['b']!.lights).toEqual([]);
      expect(r.ok && r.value.dungeon).toBe('ossuary');
    });
  });

  it('viewmodel.json: corner by hand, lights in cel pixels, needs idle', () => {
    const dir = 'viewmodels/lantern';
    const has = files(`${dir}/sheet.png`, `${dir}/sheet.emit.png`);
    const r = parseViewModel(VIEW_JSON, dir, has);
    expect(r.ok && r.value).toMatchObject({ id: 'lantern', hand: 'off', corner: 'bottom-left', file: `${dir}/sheet.png`, emit: `${dir}/sheet.emit.png`, frameW: 60, frameH: 50, offsetX: 4, offsetY: 0 });
    expect(r.ok && r.value.lights).toEqual([{ x: 30, y: 20, color: [1, 179 / 255, 92 / 255], radius: 3, flicker: 0.25 }]);
    // the hero's own carried light and its kind
    const own = parseViewModel({ ...VIEW_JSON, lights: [{ ...VIEW_JSON.lights[0], hero: true, kind: 'lantern' }, { x: 1, y: 2, color: '#ffffff', hero: 'yes', kind: 7 }] }, dir, has);
    expect(own.ok && own.value.lights.map((l) => [l.hero, l.kind])).toEqual([[true, 'lantern'], [undefined, undefined]]);
    const main = parseViewModel({ file: 'sheet.png', hand: 'main', frameW: 8, frameH: 8, clips: { idle: { row: 0, frames: 1 } } }, dir, has);
    expect(main.ok && main.value.corner).toBe('bottom-right');
    expect(parseViewModel({ ...VIEW_JSON, clips: { slash: { row: 0, frames: 2 } } }, dir, has)).toMatchObject({ ok: false, reason: 'needs the clip "idle"' });
    expect(parseViewModel(VIEW_JSON, dir, files())).toMatchObject({ ok: false });
    // a model composed with the deck over its sleeves is not lifted in a fight; a light may follow the flame
    expect(r.ok && 'deckLift' in r.value).toBe(false);
    const decked = parseViewModel({ ...VIEW_JSON, deckLift: false, lights: [{ x: 30, y: 20, color: '#ffb35c', track: { raise_light: [[30, 20], [31, 12], 'x', [33]], idle: 'no' } }] }, dir, has);
    expect(decked.ok && decked.value.deckLift).toBe(false);
    expect(decked.ok && decked.value.lights[0]!.track).toEqual({ raise_light: [[30, 20], [31, 12]] });
  });

  it('fx.json: replaces, blend, space, and blood that the gore setting can switch off', () => {
    const has = files('fx/hit_slash/sheet.png', 'fx/blood_burst/sheet.png');
    const r = parseFx(FX_JSON, 'fx/hit_slash', has);
    expect(r.ok && r.value).toEqual({ id: 'hit_slash', file: 'fx/hit_slash/sheet.png', frameW: 16, frameH: 16, frames: 6, fps: 12, anchorX: 8, anchorY: 8, blend: 'add', emissive: true, space: 'world', pxPerUnit: 64, loop: false, replaces: ['slash'], over: false, gore: false });
    // an id that says blood is gore unless the file says otherwise
    const blood = parseFx({ file: 'sheet.png', frameW: 16, frameH: 16 }, 'fx/blood_burst', has);
    expect(blood.ok && blood.value).toMatchObject({ id: 'blood_burst', gore: true, blend: 'normal', space: 'world', frames: 1, anchorX: 8, anchorY: 8, replaces: [] });
    const dry = parseFx({ file: 'sheet.png', frameW: 16, frameH: 16, gore: false }, 'fx/blood_burst', has);
    expect(dry.ok && dry.value.gore).toBe(false);
    expect(parseFx({ file: 'sheet.png', frameW: 16 }, 'fx/hit_slash', has)).toMatchObject({ ok: false, reason: 'bad frame size' });
  });
});
