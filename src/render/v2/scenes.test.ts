import { afterEach, describe, expect, it } from 'vitest';
import { BUILDINGS } from '../../data/ids';
import { PixelBuffer } from '../pixel/buffer';
import { PAL, hexToU32 } from '../pixel/palette';
import { setV2Decoder } from './loader';
import {
  V2_SCENE_LIMITS,
  buildScenes,
  cutLoopSheet,
  drawV2LoopFrame,
  loadV2SceneLoop,
  loadV2Scenes,
  parseScene,
  provideV2Loop,
  setV2Scenes,
  v2Scene,
  v2SceneFiles,
  v2SceneImage,
  v2SceneLoop,
  v2SceneMarks,
  v2SceneSet,
  v2SceneStatus,
  v2ScenesPending,
  type V2SceneLoop,
} from './scenes';
import { provideV2Images, setArtSet, setV2Pack, v2Pack, v2Status } from './store';
import { EMPTY_PACK } from './pack';

afterEach(() => {
  setArtSet('v2');
  setV2Decoder(null);
  setV2Scenes(undefined);
  setV2Pack(undefined);
});

const all = (): boolean => true;
const TITLE = {
  id: 'title',
  images: { base: 'base.png', zones: 'zones.png' },
  loop: { files: ['loop-0.png', 'loop-1.png'], frames: 3, perFile: 2, fps: 6, frameW: 4, frameH: 2 },
  marks: { rose: [[1, 1, 2, 2]], lights: [[0, 0], [3, 1, 1, 1]] },
  colors: { sky: '#7e121a', mist: '506682' },
};

describe('v2 scenes: scene.json', () => {
  it('reads stills, a loop, marks and colours; the folder names the scene', () => {
    const p = parseScene(TITLE, 'scenes/title', all);
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(p.warnings).toEqual([]);
    expect(p.value.id).toBe('title');
    expect(p.value.images).toEqual({ base: 'scenes/title/base.png', zones: 'scenes/title/zones.png' });
    expect(p.value.loop).toEqual({ files: ['scenes/title/loop-0.png', 'scenes/title/loop-1.png'], frames: 3, perFile: 2, fps: 6, frameW: 4, frameH: 2, x: 0, y: 0 });
    expect(v2SceneMarks(p.value, 'rose')).toEqual([[1, 1, 2, 2]]);
    expect(v2SceneMarks(p.value, 'nothing')).toEqual([]);
    expect(p.value.colors['sky']).toBe(hexToU32('#7e121a'));
    expect(p.value.colors['mist']).toBe(hexToU32('#506682'));
  });

  it('a scene without any image is rejected; a still that is missing is dropped with a reason', () => {
    expect(parseScene({ images: { base: 'base.png' } }, 'scenes/x', () => false)).toEqual({ ok: false, reason: 'no image of the scene was found' });
    expect(parseScene(7, 'scenes/x', all).ok).toBe(false);
    expect(parseScene({ images: [] }, 'scenes/x', all).ok).toBe(false);
    const p = parseScene({ images: { base: 'base.png', ids: 'ids.png', out: '../../../etc/passwd' } }, 'scenes/x', (f) => f === 'scenes/x/base.png');
    expect(p.ok && Object.keys(p.value.images)).toEqual(['base']);
    expect(p.ok && p.warnings).toEqual(['image "ids": file not found', 'image "out": file not found']);
  });

  it('what plays is bounded: a loop outside the limits is dropped (the still stays), never clamped', () => {
    const loop = (over: Record<string, unknown>): string[] => {
      const p = parseScene({ ...TITLE, loop: { ...TITLE.loop, ...over } }, 'scenes/title', all);
      expect(p.ok && p.value.loop).toBeUndefined();
      expect(p.ok && Object.keys(p.value.images)).toEqual(['base', 'zones']);
      return p.ok ? p.warnings : [];
    };
    expect(loop({ frames: 65 })[0]).toMatch(/^loop: bad frames/);
    expect(loop({ frames: 1e9 })[0]).toMatch(/^loop: bad frames/);
    expect(loop({ fps: 0 })[0]).toMatch(/^loop: bad fps/);
    expect(loop({ fps: 1e-300 })[0]).toMatch(/^loop: bad fps/);
    expect(loop({ frames: 64, fps: 1, files: Array.from({ length: 32 }, () => 'loop-0.png') })[0]).toMatch(/longer than 20 s/);
    expect(loop({ frameW: 0 })[0]).toMatch(/bad frame size/);
    expect(loop({ frameW: V2_SCENE_LIMITS.side + 1 })[0]).toMatch(/bad frame size/);
    // a sheet is at most 4096 px wide (phones): 3 frames of 2000 in one file is not
    expect(loop({ frameW: 1280, perFile: 4, frames: 4, files: ['loop-0.png'] })[0]).toMatch(/bad perFile/);
    expect(loop({ files: ['loop-0.png'] })[0]).toMatch(/1 sheets for 3 frames of 2/);
    const p = parseScene({ ...TITLE, loop: { ...TITLE.loop, files: ['loop-0.png', 'nope.png'] } }, 'scenes/title', (f) => !f.endsWith('nope.png'));
    expect(p.ok && p.warnings).toEqual(['loop: sheet "nope.png" not found']);
  });

  it('marks are bounded lists of short number tuples; a wrong one is reported, the others are kept', () => {
    const many = Array.from({ length: V2_SCENE_LIMITS.points + 1 }, () => [0, 0]);
    const p = parseScene({ images: { base: 'b.png' }, marks: { ok: [[1, 2]], many, text: [['a']], long: [[1, 2, 3, 4, 5, 6, 7, 8, 9]], notList: 4 }, colors: { bad: 'red' } }, 'scenes/x', all);
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(p.value.marks['ok']).toEqual([[1, 2]]);
    expect(p.value.marks['many']).toBeUndefined();
    expect(p.value.marks['text']).toEqual([]);
    expect(p.value.marks['long']).toEqual([]);
    expect(p.warnings.join('\n')).toMatch(/mark "many": not a list of at most 512 points/);
    expect(p.warnings.join('\n')).toMatch(/color "bad": not #rrggbb/);
  });

  it('builds the set from the files as text: not JSON, a wrong id and a broken scene are reported per file', () => {
    const s = buildScenes(
      {
        '/assets/v2/scenes/title/scene.json': JSON.stringify(TITLE),
        '/assets/v2/scenes/village/scene.json': '{ "images": ',
        '/assets/v2/scenes/map/scene.json': JSON.stringify({ id: 'desk', images: { desk: 'desk.png' } }),
        '/assets/v2/scenes/empty/scene.json': JSON.stringify({ images: {} }),
        '/assets/v2/fx/slash/fx.json': '{}',
      },
      all,
    );
    expect([...s.scenes.keys()]).toEqual(['map', 'title']);
    expect(s.scenes.get('map')!.id).toBe('map');
    expect(s.problems.join('\n')).toMatch(/scenes\/village\/scene\.json: not JSON/);
    expect(s.problems.join('\n')).toMatch(/scenes\/map\/scene\.json: id "desk" is not its folder "map"/);
    expect(s.problems.join('\n')).toMatch(/scenes\/empty\/scene\.json: no image of the scene was found/);
  });
});

describe('v2 scenes: the shipped pack', () => {
  it('parses without a problem, every file it names is in the pack, and the screens find what they ask for', () => {
    const set = v2SceneSet();
    expect(set.problems).toEqual([]);
    const pack = v2Pack();
    for (const file of v2SceneFiles()) expect(pack.images.has(file), file).toBe(true);
    if (set.scenes.size === 0) return; // a build without the pack: nothing to hold to
    const title = set.scenes.get('title');
    if (title) {
      expect(Object.keys(title.images)).toContain('base');
      // the loop is what makes the title move: it is a few seconds, and no longer than the runtime plays
      if (title.loop) {
        expect(title.loop.frames / title.loop.fps).toBeGreaterThanOrEqual(3);
        expect(title.loop.frameW).toBe(640);
        expect(title.loop.frameH).toBe(360);
        for (const f of title.loop.files) expect(pack.images.has(f), f).toBe(true);
        // the title scene repaints at 12 fps: a loop rate that divides it plays evenly
        expect(12 % title.loop.fps).toBe(0);
      }
    }
    const village = set.scenes.get('village');
    if (village) {
      expect(Object.keys(village.images).sort()).toEqual(['base', 'ids']);
      // every building of the sim has its own mask colour
      const colors = BUILDINGS.map((b) => village.colors[`ids.${b}`]);
      expect(colors.every((c) => c !== undefined)).toBe(true);
      expect(new Set(colors).size).toBe(BUILDINGS.length);
    }
    const interiors = set.scenes.get('interiors');
    if (interiors) expect(Object.keys(interiors.images).sort()).toEqual([...BUILDINGS].sort());
  });
});

const LOOP: V2SceneLoop = { files: ['scenes/t/loop-0.png', 'scenes/t/loop-1.png'], frames: 3, perFile: 2, fps: 6, frameW: 4, frameH: 2, x: 0, y: 0 };
/** A sheet of `n` frames of 4 × 2: frame f has one pixel of gold[f] at (f, 0) and one at (3, 1). */
function sheet(first: number, n: number): PixelBuffer {
  const s = new PixelBuffer(4 * n, 2);
  for (let k = 0; k < n; k++) {
    s.set(k * 4 + ((first + k) % 4), 0, PAL.gold[first + k]!);
    s.set(k * 4 + 3, 1, PAL.blood[first + k]!);
  }
  return s;
}

describe('v2 scenes: loops', () => {
  it('cuts a sheet into sparse frames and lays a frame over the still', () => {
    const cut = cutLoopSheet(sheet(0, 2), LOOP, 2);
    expect(typeof cut).not.toBe('string');
    if (typeof cut === 'string') return;
    expect(cut.map((f) => [...f.at])).toEqual([[0, 7], [1, 7]]);
    expect(cut[1]!.color[0]).toBe(PAL.gold[1]);
    expect(cutLoopSheet(new PixelBuffer(7, 2), LOOP, 2)).toMatch(/7×2, needs 8×2/);
    const target = new PixelBuffer(4, 2).fillRect(0, 0, 4, 2, PAL.stone[2]!);
    drawV2LoopFrame(target, { def: LOOP, frames: cut, pixels: 4 }, 3); // wraps: frame 1
    expect(target.get(1, 0)).toBe(PAL.gold[1]);
    expect(target.get(0, 0)).toBe(PAL.stone[2]);
    expect(target.get(3, 1)).toBe(PAL.blood[1]);
    // a loop that is not the whole frame lands at its offset and is clipped
    const big = new PixelBuffer(6, 4).fillRect(0, 0, 6, 4, PAL.stone[2]!);
    drawV2LoopFrame(big, { def: { ...LOOP, x: 3, y: 2 }, frames: cut, pixels: 4 }, 0);
    expect(big.get(3, 2)).toBe(PAL.gold[0]);
    expect(big.get(5, 3)).toBe(PAL.stone[2]); // (3 + 3, 2 + 1) is outside: nothing wrapped onto the row
  });

  it('is fetched sheet by sheet on first ask, kept apart from the store, dropped under the legacy set', async () => {
    const def = { id: 't', images: {}, loop: LOOP, marks: {}, colors: {} };
    setV2Pack({ ...EMPTY_PACK, images: new Map([['scenes/t/loop-0.png', 'u0'], ['scenes/t/loop-1.png', 'u1']]) });
    setV2Scenes({ scenes: new Map([['t', def]]), problems: [] });
    const asked: string[] = [];
    setV2Decoder(async (url) => {
      asked.push(url);
      return url === 'u0' ? sheet(0, 2) : sheet(2, 1);
    });
    expect(v2SceneLoop('t')).toBeUndefined(); // on its way
    expect(await loadV2SceneLoop('t')).toBe(true);
    expect(asked).toEqual(['u0', 'u1']);
    const loop = v2SceneLoop('t')!;
    expect(loop.frames).toHaveLength(3);
    expect(loop.pixels).toBe(6);
    expect(v2Status().decoded).toBe(0); // the sheets never entered the store
    expect(v2SceneStatus().loops['t']).toBe('3 frames, 6 px');
    // the legacy set shows nothing of it and frees it; back on v2 it is fetched again
    setArtSet('legacy');
    expect(v2SceneLoop('t')).toBeUndefined();
    setArtSet('v2');
    expect(v2SceneLoop('t')).toBeUndefined();
    expect(await loadV2SceneLoop('t')).toBe(true);
    expect(asked).toHaveLength(4);
  });

  it('a sheet that is not what the JSON says loses the loop, says why, and the still stays', async () => {
    const def = { id: 't', images: {}, loop: LOOP, marks: {}, colors: {} };
    setV2Pack({ ...EMPTY_PACK, images: new Map([['scenes/t/loop-0.png', 'u0'], ['scenes/t/loop-1.png', 'u1']]) });
    setV2Scenes({ scenes: new Map([['t', def]]), problems: [] });
    setV2Decoder(async () => new PixelBuffer(3, 2));
    expect(await loadV2SceneLoop('t')).toBe(false);
    expect(v2SceneLoop('t')).toBeUndefined();
    expect(v2SceneStatus().loops['t']).toMatch(/^failed: scenes\/t\/loop-0\.png: 3×2, needs 8×2/);
    expect(v2Status().problems.join('\n')).toMatch(/scenes\/t\/loop-0\.png: 3×2, needs 8×2/);
  });

  it('without a decoder nothing is asked for (Node: every screen is the legacy art)', async () => {
    setV2Scenes({ scenes: new Map([['t', { id: 't', images: { base: 'scenes/t/base.png' }, loop: LOOP, marks: {}, colors: {} }]]), problems: [] });
    expect(v2SceneLoop('t')).toBeUndefined();
    expect(await loadV2SceneLoop('t')).toBe(false);
    expect(v2SceneStatus().loops['t']).toBe('not asked');
    expect(await loadV2Scenes()).toBe(0);
    expect(v2ScenesPending()).toBe(0);
  });
});

describe('v2 scenes: stills', () => {
  it('are shown only under the v2 set, decoded, and of the size the screen was built for', () => {
    setV2Scenes({ scenes: new Map([['t', { id: 't', images: { base: 'scenes/t/base.png' }, marks: {}, colors: {} }]]), problems: [] });
    expect(v2Scene('t')!.images['base']).toBe('scenes/t/base.png');
    expect(v2SceneImage('t', 'base')).toBeUndefined();
    const img = new PixelBuffer(8, 4).fillRect(0, 0, 8, 4, PAL.stone[3]!);
    provideV2Images([['scenes/t/base.png', img]]);
    expect(v2SceneImage('t', 'base')).toBe(img);
    expect(v2SceneImage('t', 'base', 8, 4)).toBe(img);
    expect(v2SceneImage('t', 'other')).toBeUndefined();
    expect(v2SceneImage('nope', 'base')).toBeUndefined();
    setArtSet('legacy');
    expect(v2SceneImage('t', 'base')).toBeUndefined();
    setArtSet('v2');
    // the wrong size: legacy for that screen, and the debug hook says why (once)
    expect(v2SceneImage('t', 'base', 640, 360)).toBeUndefined();
    expect(v2SceneImage('t', 'base', 640, 360)).toBeUndefined();
    expect(v2Status().problems.filter((p) => p.startsWith('scenes/t/base.png'))).toEqual(['scenes/t/base.png: 8×4, the scene needs 640×360']);
  });

  it('a loop handed in by a tool is the loop', () => {
    setV2Scenes({ scenes: new Map([['t', { id: 't', images: {}, loop: LOOP, marks: {}, colors: {} }]]), problems: [] });
    const cut = cutLoopSheet(sheet(0, 2), LOOP, 2);
    if (typeof cut === 'string') throw new Error(cut);
    provideV2Loop('t', cut);
    expect(v2SceneLoop('t')!.frames).toHaveLength(2);
  });
});
