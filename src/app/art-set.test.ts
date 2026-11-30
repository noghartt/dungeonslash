// assets v2 (ADR 0036): the art set as a setting — sanitised, persisted only when it is not the default — the
// loading runner's asynchronous steps, and the job that re-warms a dungeon level when the player switches sets.
import { stageV2Encounter } from '../render/scenes/fp/warmup';
import { settleV2Resident } from '../render/v2/resident';
import { afterEach, describe, expect, it } from 'vitest';
import { createMemoryStorage } from '../core/save';
import { poseFrame } from '../render/v2/clips';
import { setV2Decoder } from '../render/v2/loader';
import { setV2Scenes, v2ScenesLoading } from '../render/v2/scenes';
import { PixelBuffer } from '../render/pixel/buffer';
import { artEpoch, artSet, provideV2Images, setArtSet, setV2Pack, v2Status } from '../render/v2/store';
import { clearFixture, fixturePack, installFixture, painted } from '../render/v2/__fixtures__/pack';
import { enemyClip } from '../render/scenes/fp/actors';
import { celTime, creatureWarmSteps, WARM_CELS } from '../render/scenes/fp/warmup';
import { defaultSettings } from '../sim/defaults';
import { newGame, enterDungeon } from '../sim/run';
import { loading, onLoadingError, runLoading } from './loading';
import type { LoadingClock } from './loading';
import { SETTINGS_KEY, artOverride, artSetInUse, artSetOf, chooseArtSet, loadSettings, resetSettings, sanitizeSettings, settings, updateSettings } from './settings';
import { artSetJob, dungeonJob, resetWarm } from './warm';

afterEach(() => {
  setV2Decoder(null);
  setArtSet('v2');
  clearFixture();
  resetWarm();
  artOverride.value = null;
  settings.value = defaultSettings();
});

const clock = (): LoadingClock & { t: number } => {
  const c = { t: 0, budgetMs: 10, now: () => c.t, pause: async () => void (c.t += 1) };
  return c;
};

describe('the art set setting', () => {
  it('a player who never chose gets v2; only a choice other than the default is stored', () => {
    expect(artSetOf(defaultSettings())).toBe('v2');
    expect('artSet' in defaultSettings()).toBe(false);
    expect(sanitizeSettings({ artSet: 'legacy' }).artSet).toBe('legacy');
    expect('artSet' in sanitizeSettings({ artSet: 'v2' })).toBe(false);
    expect('artSet' in sanitizeSettings({ artSet: 'v3' })).toBe(false);
    expect('artSet' in sanitizeSettings({ artSet: 7 })).toBe(false);
    expect(artSetOf(sanitizeSettings({ artSet: 'nonsense' }))).toBe('v2');
    // settings written before the field existed load as they were
    expect(sanitizeSettings(defaultSettings())).toEqual(defaultSettings());
  });

  it('persists and reloads; Defaults puts it back', () => {
    const storage = createMemoryStorage();
    loadSettings(storage);
    expect(artSetOf()).toBe('v2');
    updateSettings({ artSet: 'legacy' });
    expect(artSetOf()).toBe('legacy');
    expect(JSON.parse(storage.getItem(SETTINGS_KEY) ?? '{}').data.artSet).toBe('legacy');
    settings.value = defaultSettings();
    expect(artSetOf(loadSettings(storage))).toBe('legacy');
    // other changes keep it
    expect(updateSettings({ gore: 'off' }).artSet).toBe('legacy');
    updateSettings({ artSet: 'v2' });
    expect('artSet' in JSON.parse(storage.getItem(SETTINGS_KEY) ?? '{}').data).toBe(false);
    updateSettings({ artSet: 'legacy' });
    resetSettings({ keepControls: true });
    expect(artSetOf()).toBe('v2');
    expect(loadSettings(storage)).toEqual(defaultSettings());
  });
});

describe('a `?art=` link', () => {
  it('sets the art for the session over the setting; the control shows the set in use; the player\'s click ends it', () => {
    const storage = createMemoryStorage();
    loadSettings(storage);
    expect(artSetInUse.value).toBe('v2');
    artOverride.value = 'legacy';
    // the setting is untouched, the game (and the control) are on the link's set
    expect(artSetOf()).toBe('v2');
    expect(artSetInUse.value).toBe('legacy');
    // a click on the set the link already shows: it becomes the player's own, the override is over
    chooseArtSet('legacy');
    expect(artOverride.value).toBeNull();
    expect(artSetOf()).toBe('legacy');
    expect(artSetInUse.value).toBe('legacy');
    expect(JSON.parse(storage.getItem(SETTINGS_KEY) ?? '{}').data.artSet).toBe('legacy');
    // a click on the other set under an override: the override is over, the choice is saved and in use
    artOverride.value = 'legacy';
    chooseArtSet('v2');
    expect(artOverride.value).toBeNull();
    expect(artSetInUse.value).toBe('v2');
    expect('artSet' in JSON.parse(storage.getItem(SETTINGS_KEY) ?? '{}').data).toBe(false);
  });
});

describe('asynchronous loading steps', () => {
  it('a job plans its `next` part only when its steps are done, behind the same screen', async () => {
    const log: string[] = [];
    let published = false;
    const seen: number[] = [];
    await runLoading(
      {
        title: 't',
        minMs: 0,
        steps: [{ label: 'fetch', run: () => log.push('fetch'), wait: async () => void (published = true) }],
        background: [{ label: 'bg0', run: () => log.push('bg0') }],
        next: () => {
          // planned after the wait: it sees what the first part made
          log.push(`plan:${published}`);
          seen.push(loading.peek()?.total ?? -1);
          return {
            title: 'ignored',
            steps: [{ label: 'a', run: () => log.push(`a:${loading.peek()?.total}`) }, { label: 'b', run: () => log.push('b') }],
            background: [{ label: 'bg1', run: () => log.push('bg1') }],
            next: () => ({ title: 'x', steps: [{ label: 'c', run: () => log.push('c') }] }),
          };
        },
      },
      clock(),
    );
    for (let i = 0; i < 50; i++) await Promise.resolve();
    expect(log).toEqual(['fetch', 'plan:true', 'a:3', 'b', 'c', 'bg0', 'bg1']);
    expect(seen).toEqual([1]);
    expect(loading.peek()).toBeNull();
    // a planner that has nothing more, and one that throws: the job ends
    const errors: unknown[] = [];
    onLoadingError((e) => errors.push(e));
    await runLoading({ title: 't', minMs: 0, steps: [], next: () => null }, clock());
    await runLoading({ title: 't', minMs: 0, steps: [], next: () => { throw new Error('no plan'); } }, clock());
    onLoadingError(() => undefined);
    expect(errors).toHaveLength(1);
    expect(loading.peek()).toBeNull();
  });

  it('the runner waits for a step\'s `wait` before the next step, in the screen and in the background', async () => {
    const log: string[] = [];
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const job = runLoading(
      {
        title: 't',
        minMs: 0,
        steps: [
          { label: 'fetch', run: () => log.push('fetch'), wait: () => gate.then(() => void log.push('decoded')) },
          { label: 'use', run: () => log.push('use') },
        ],
        background: [
          { label: 'later', run: () => log.push('later'), wait: async () => void log.push('later done') },
          { label: 'last', run: () => log.push('last') },
        ],
      },
      clock(),
    );
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(log).toEqual(['fetch']);
    expect(loading.peek()?.label).toBe('fetch');
    release();
    await job;
    expect(log.slice(0, 3)).toEqual(['fetch', 'decoded', 'use']);
    for (let i = 0; i < 50; i++) await Promise.resolve();
    expect(log).toEqual(['fetch', 'decoded', 'use', 'later', 'later done', 'last']);
  });

  it('a `wait` that rejects is reported and skipped like a throw', async () => {
    const errors: unknown[] = [];
    onLoadingError((e) => errors.push(e));
    const ran: string[] = [];
    await runLoading({ title: 't', minMs: 0, steps: [{ label: 'a', run: () => undefined, wait: () => Promise.reject(new Error('offline')) }, { label: 'b', run: () => ran.push('b') }] }, clock());
    onLoadingError(() => undefined);
    expect(ran).toEqual(['b']);
    expect(errors).toHaveLength(1);
    expect(loading.peek()).toBeNull();
  });
});

describe('switching the art set', () => {
  const inDungeon = () => {
    const state = newGame({ seed: 5, origin: 'templar', name: 'Test' });
    const entered = enterDungeon(state, 'ossuary');
    if (!entered.ok) throw new Error('no dungeon');
    return state;
  };

  it('re-warms the level the hero stands in, once; in the village there is nothing to warm', () => {
    const state = inDungeon();
    const first = dungeonJob(state);
    expect(first).not.toBeNull();
    // everything of the level is warmed: asking again gives nothing
    expect(dungeonJob(state)).toBeNull();
    const e0 = artEpoch();
    const job = artSetJob('legacy', state);
    expect(artSet()).toBe('legacy');
    expect(artEpoch()).toBeGreaterThan(e0);
    expect(job).not.toBeNull();
    expect(job!.steps.length).toBe(first!.steps.length);
    expect(job!.title).toMatch(/pigments/);
    // the same set again: nothing changes, nothing is warmed
    expect(artSetJob('legacy', state)).toBeNull();
    expect(artSetJob('v2', newGame({ seed: 5, origin: 'templar', name: 'Test' }))).toBeNull();
    expect(artSet()).toBe('v2');
  });

  it('a switch to v2 asks for the loading screen\'s niche first: the decode is not covered by a blank wall', async () => {
    const pack = fixturePack();
    setV2Pack({ ...pack, images: new Map([...pack.images, ['scenes/loading/niche.png', 'u-niche']]) });
    setV2Scenes({ scenes: new Map([['loading', { id: 'loading', images: { niche: 'scenes/loading/niche.png' }, marks: {}, colors: {} }]]), problems: [] });
    const asked: string[] = [];
    setV2Decoder(async (url) => (asked.push(url), new PixelBuffer(240, 204)));
    setArtSet('legacy');
    expect(v2ScenesLoading(['loading'])).toBe(0);
    artSetJob('v2', inDungeon());
    expect(v2ScenesLoading(['loading'])).toBe(1);
    await new Promise((r) => setTimeout(r, 0));
    expect(asked[0]).toBe('u-niche');
    setV2Scenes(undefined);
  });

  it('the level is planned AFTER the pack is published: the cels warmed are those of the art that will be shown', async () => {
    const pack = fixturePack();
    setV2Pack(pack);
    // nothing decoded yet; a decoder that hands out the fixture's sheets
    setV2Decoder((url) => Promise.resolve(painted(url.replace(/^blob:/, ''))));
    const state = inDungeon();
    const legacyAttack = enemyClip('skeleton_soldier', 'attack', undefined, 1);
    const job = dungeonJob(state)!;
    // one step — the images — and a plan to make afterwards; nothing of the level is listed (or marked) yet
    expect(job.steps).toHaveLength(1);
    expect(job.steps[0]!.wait).toBeDefined();
    expect(job.background).toBeUndefined();
    expect(job.next).toBeDefined();
    expect(v2Status().decoded).toBe(0);
    const planned: number[] = [];
    await runLoading({ ...job, minMs: 0, next: () => {
      const more = job.next!();
      planned.push(v2Status().decoded, more?.steps.length ?? 0);
      return more ? { ...more, background: [] } : null;
    } }, clock());
    // planned with the level's images decoded (its stones, the hands at rest, the common effects) — not its
    // creatures: a roster at four ranks is hundreds of megabytes; they are staged room by room
    expect(planned[0]).toBeGreaterThan(3);
    expect(planned[1]).toBeGreaterThan(5);
    expect(enemyClip('skeleton_soldier', 'attack', undefined, 1)).toEqual(legacyAttack);
    // everything of the level is made for this art: asking again gives nothing
    expect(dungeonJob(state)).toBeNull();
    // the room's encounter staged: the timing of the sheet (6 frames at 12 fps), not the legacy billboard's
    stageV2Encounter([{ id: 'skeleton_soldier', rank: 1 }]);
    await settleV2Resident();
    expect(enemyClip('skeleton_soldier', 'attack', undefined, 1)).toEqual({ ms: 500, impactMs: 250, frames: 6, loop: false });
    expect(enemyClip('skeleton_soldier', 'attack', undefined, 1)).not.toEqual(legacyAttack);
  });

  it('what was warmed holds for the art set and the level art it was warmed with', () => {
    installFixture();
    const state = inDungeon();
    resetWarm();
    expect(dungeonJob(state)).not.toBeNull();
    expect(dungeonJob(state)).toBeNull();
    // a sheet arriving on demand (an effect on first use, a room's creatures) does not void it: it is cut when
    // first shown — re-warming the whole level behind a loading screen is what lazy decoding avoids
    provideV2Images([['fx/hit_slash/sheet.png', painted('fx/hit_slash/sheet.png')]]);
    expect(dungeonJob(state)).toBeNull();
    // another art set does
    setArtSet('legacy');
    const again = dungeonJob(state);
    expect(again).not.toBeNull();
    expect(again!.steps.length).toBeGreaterThan(5);
    expect(dungeonJob(state)).toBeNull();
  });

  it('warm-up samples a clip at its own frame times and never plans more than WARM_CELS of it', () => {
    // every cel of a sheet at 6, 7, 8 or 12 fps is reached (the old f × 100 ms reached 5 of an 8-frame idle at 6 fps)
    for (const fps of [6, 7, 8, 10, 12, 24]) {
      const def = { id: 'x', heightUnits: 1, ranks: [], lights: [], clips: { idle: { row: 0, frames: 8, fps, loop: true }, attack: { row: 1, frames: 8, fps, loop: false } } };
      const clip = { ms: Math.round(8000 / fps), frames: 8 };
      expect([0, 1, 2, 3, 4, 5, 6, 7].map((f) => poseFrame(def, 'idle', celTime(clip, f)).frame), `${fps} fps`).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    }
    // the procedural billboards: 100 ms cels, as before
    expect([0, 1, 5].map((f) => celTime({ ms: 1600, frames: 16 }, f))).toEqual([0, 100, 500]);
    installFixture();
    // the fixture's skeleton is v2 at ranks 1 and 2 (idle: 4 cels), legacy at 3 and 4: steps follow each rank's art
    const steps = creatureWarmSteps('skeleton_soldier');
    expect(steps.length).toBeGreaterThan(10);
    expect(steps.length).toBeLessThan(4 * 5 * WARM_CELS);
    for (const step of steps) step.run();
  });

  it('under Node the pack cannot be decoded: no step waits for it, whatever the set', () => {
    installFixture();
    const state = inDungeon();
    resetWarm();
    const job = dungeonJob(state)!;
    expect(job.steps.every((s) => !('wait' in s) || s.wait === undefined)).toBe(true);
  });
});
