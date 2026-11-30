import { afterEach, describe, expect, it, vi } from 'vitest';
import { BUILDINGS } from '../../data/ids';
import { PixelBuffer } from '../pixel/buffer';
import { PAL, hexToU32 } from '../pixel/palette';
import { V2_IMAGE_TIMEOUT_MS, setV2Decoder } from './loader';
import {
  V2_LOOP_MAX_BYTES,
  V2_SCENE_LIMITS,
  buildScenes,
  cutLoopSheet,
  drawV2LoopFrame,
  loadV2SceneLoop,
  loadV2Scenes,
  parseScene,
  prefetchV2Scenes,
  provideV2Loop,
  requestV2Scenes,
  setV2SceneIdle,
  setV2Scenes,
  v2Scene,
  v2SceneFiles,
  v2SceneImage,
  v2SceneLoop,
  v2SceneMarks,
  v2SceneSet,
  v2SceneStatus,
  v2ScenesPending,
  type V2SceneDef as V2SceneDefLike,
  type V2SceneLoop,
} from './scenes';
import { provideV2Images, setArtSet, setV2Pack, v2Pack, v2Status } from './store';
import { EMPTY_PACK } from './pack';

afterEach(() => {
  setArtSet('v2');
  setV2SceneIdle(undefined);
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

  it('a mark is whole pixels within the largest scene, sizes never negative: a wrong point is dropped with a reason', () => {
    const side = V2_SCENE_LIMITS.side;
    const p = parseScene(
      { images: { base: 'b.png' }, marks: { torch: [[14, 227, 11, 18], [0, 0, 8, 1e20], [1.5, 2], [3, 4, -1, 2], [-side, side, side, 0], [side + 1, 0]], wick: [[119, 139]] } },
      'scenes/x',
      all,
    );
    expect(p.ok).toBe(true);
    if (!p.ok) return;
    expect(p.value.marks['torch']).toEqual([[14, 227, 11, 18], [-side, side, side, 0]]);
    expect(p.value.marks['wick']).toEqual([[119, 139]]);
    expect(p.warnings).toEqual([`mark "torch": 4 point(s) dropped (each is 1..8 whole numbers within ±${side}, sizes ≥ 0)`]);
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

  it('a load left behind by an art switch never writes over the newer load of the same scene (deferred race)', async () => {
    const def = { id: 't', images: {}, loop: LOOP, marks: {}, colors: {} };
    setV2Pack({ ...EMPTY_PACK, images: new Map([['scenes/t/loop-0.png', 'u0'], ['scenes/t/loop-1.png', 'u1']]) });
    setV2Scenes({ scenes: new Map([['t', def]]), problems: [] });
    // every decode waits until the test lets it go: A's first sheet hangs while the player switches away and back
    const waiting: { url: string; go: (ok: boolean) => void }[] = [];
    setV2Decoder(
      (url) =>
        new Promise<PixelBuffer>((resolve, reject) =>
          waiting.push({ url, go: (ok) => (ok ? resolve(url === 'u0' ? sheet(0, 2) : sheet(2, 1)) : reject(new Error('A broke'))) }),
        ),
    );
    const flush = async (): Promise<void> => {
      for (let i = 0; i < 5; i++) await Promise.resolve();
    };
    expect(v2SceneLoop('t')).toBeUndefined(); // load A starts
    await flush();
    expect(waiting.map((w) => w.url)).toEqual(['u0']);
    const a = waiting.shift()!;
    setArtSet('legacy'); // A is forgotten …
    setArtSet('v2');
    expect(v2SceneLoop('t')).toBeUndefined(); // … and load B of the same scene starts
    await flush();
    const b0 = waiting.shift()!;
    expect(b0.url).toBe('u0');
    // A's sheet fails late: it must not mark B's scene failed, nor go on to fetch its second sheet
    a.go(false);
    await flush();
    expect(v2SceneStatus().loops['t']).toBe('loading');
    expect(waiting).toHaveLength(0);
    b0.go(true);
    await flush();
    waiting.shift()!.go(true);
    await flush();
    expect(v2SceneStatus().loops['t']).toBe('3 frames, 6 px');
    // and a stale success is as harmless: a load C superseded mid-way does not replace what is there
    setArtSet('legacy');
    setArtSet('v2');
    v2SceneLoop('t'); // C
    await flush();
    const c = waiting.shift()!;
    setV2Scenes({ scenes: new Map([['t', def]]), problems: [] }); // forgotten; D starts
    v2SceneLoop('t');
    await flush();
    const d = waiting.shift()!;
    c.go(true);
    await flush();
    expect(waiting.map((w) => w.url)).toEqual([]); // C stopped between its sheets
    d.go(true);
    await flush();
    waiting.shift()!.go(true);
    await flush();
    expect(v2SceneLoop('t')!.frames).toHaveLength(3);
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

  it('a loop too dense to keep is refused while counting, before its frames are allocated, and the still shows', async () => {
    // within a sheet: the budget is checked frame by frame as the changed pixels are counted
    const dense = new PixelBuffer(8, 2).fillRect(0, 0, 8, 2, PAL.stone[3]!);
    expect(cutLoopSheet(dense, LOOP, 2, 8 * 16)).not.toBeTypeOf('string');
    expect(cutLoopSheet(dense, LOOP, 2, 8 * 16 - 1)).toMatch(/more than 32 MiB: the still is shown/);
    // across the sheets of a loop: 12 opaque frames of 640 × 640 (~4.9 M changed pixels, ~38 MiB) is over the limit
    const big: V2SceneLoop = { files: ['scenes/d/l0.png', 'scenes/d/l1.png', 'scenes/d/l2.png'], frames: 12, perFile: 4, fps: 6, frameW: 640, frameH: 640, x: 0, y: 0 };
    expect(12 * 640 * 640 * 8).toBeGreaterThan(V2_LOOP_MAX_BYTES);
    setV2Pack({ ...EMPTY_PACK, images: new Map(big.files.map((f, i) => [f, `u${i}`])) });
    setV2Scenes({ scenes: new Map([['d', { id: 'd', images: {}, loop: big, marks: {}, colors: {} }]]), problems: [] });
    setV2Decoder(async () => new PixelBuffer(640 * 4, 640).fillRect(0, 0, 640 * 4, 640, PAL.stone[3]!));
    expect(await loadV2SceneLoop('d')).toBe(false);
    expect(v2SceneLoop('d')).toBeUndefined();
    expect(v2SceneStatus().loops['d']).toMatch(/^failed: scenes\/d\/l2\.png: the loop's changed pixels take more than 32 MiB/);
  });

  it('a decoder that hangs and ignores the abort fails the loop at the deadline: the still shows, nothing stays loading', async () => {
    vi.useFakeTimers();
    try {
      const def = { id: 't', images: {}, loop: LOOP, marks: {}, colors: {} };
      setV2Pack({ ...EMPTY_PACK, images: new Map([['scenes/t/loop-0.png', 'u0'], ['scenes/t/loop-1.png', 'u1']]) });
      setV2Scenes({ scenes: new Map([['t', def]]), problems: [] });
      setV2Decoder(() => new Promise<PixelBuffer>(() => undefined)); // never settles, never looks at the signal
      const done = loadV2SceneLoop('t');
      await vi.advanceTimersByTimeAsync(V2_IMAGE_TIMEOUT_MS * 2 - 10);
      expect(v2SceneStatus().loops['t']).toBe('loading');
      await vi.advanceTimersByTimeAsync(20);
      expect(await done).toBe(false);
      expect(v2SceneStatus().loops['t']).toMatch(/^failed: timed out after/);
      expect(v2SceneLoop('t')).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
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

describe('v2 scenes: what is decoded when', () => {
  it('a screen asks for its own scene only; the others follow one scene at a time when the page is idle', async () => {
    const still = (id: string, n = 1): [string, V2SceneDefLike] => [id, { id, images: Object.fromEntries(Array.from({ length: n }, (_, i) => [`s${i}`, `scenes/${id}/s${i}.png`])), marks: {}, colors: {} }];
    const defs = new Map([still('title', 2), still('village', 2), still('map'), still('interiors', 8)]);
    setV2Pack({ ...EMPTY_PACK, images: new Map([...defs.values()].flatMap((d) => Object.values(d.images).map((p) => [p, `u:${p}`] as [string, string]))) });
    setV2Scenes({ scenes: defs, problems: [] });
    const decoded: string[] = [];
    setV2Decoder(async (url) => {
      decoded.push(url.slice(2));
      return new PixelBuffer(2, 2);
    });
    const idle: (() => void)[] = [];
    setV2SceneIdle((fn) => idle.push(fn));
    const settle = async (): Promise<void> => {
      for (let i = 0; i < 20; i++) await Promise.resolve();
    };
    requestV2Scenes(['village']);
    await settle();
    expect(decoded.sort()).toEqual(['scenes/village/s0.png', 'scenes/village/s1.png']);
    requestV2Scenes(['village']); // asked again in the same epoch: free
    // nothing else until the page is idle; then one scene per idle slot
    expect(idle).toHaveLength(1);
    const scenesDecoded = (): string[] => [...new Set(decoded.map((p) => p.split('/')[1]!))].sort();
    idle.shift()!();
    await settle();
    expect(scenesDecoded()).toHaveLength(2);
    idle.shift()!();
    await settle();
    expect(scenesDecoded()).toHaveLength(3);
    idle.shift()!();
    await settle();
    expect(scenesDecoded()).toEqual(['interiors', 'map', 'title', 'village']);
    idle.shift()!(); // nothing left: it stops
    expect(idle).toHaveLength(0);
    expect(v2ScenesPending()).toBe(0);
    setV2SceneIdle(undefined);
  });

  it('under the legacy set nothing is prefetched', () => {
    setArtSet('legacy');
    const idle: (() => void)[] = [];
    setV2SceneIdle((fn) => idle.push(fn));
    prefetchV2Scenes();
    requestV2Scenes(['title']);
    expect(idle).toHaveLength(0);
    setV2SceneIdle(undefined);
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
