// assets v2 (ADR 0036): the art set as a setting — sanitised, persisted only when it is not the default — the
// loading runner's asynchronous steps, and the job that re-warms a dungeon level when the player switches sets.
import { afterEach, describe, expect, it } from 'vitest';
import { createMemoryStorage } from '../core/save';
import { artEpoch, artSet, setArtSet } from '../render/v2/store';
import { clearFixture, installFixture } from '../render/v2/__fixtures__/pack';
import { defaultSettings } from '../sim/defaults';
import { newGame, enterDungeon } from '../sim/run';
import { loading, onLoadingError, runLoading } from './loading';
import type { LoadingClock } from './loading';
import { SETTINGS_KEY, artSetOf, loadSettings, resetSettings, sanitizeSettings, settings, updateSettings } from './settings';
import { artSetJob, dungeonJob, resetWarm } from './warm';

afterEach(() => {
  setArtSet('v2');
  clearFixture();
  resetWarm();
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

describe('asynchronous loading steps', () => {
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

  it('under Node the pack cannot be decoded: no step waits for it, whatever the set', () => {
    installFixture();
    const state = inDungeon();
    resetWarm();
    const job = dungeonJob(state)!;
    expect(job.steps.every((s) => !('wait' in s) || s.wait === undefined)).toBe(true);
  });
});
