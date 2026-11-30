// assets v2 audio (ADR 0037): the sound set as a setting — sanitised, persisted only when it is not the default,
// a `?sound=` session override the player's click ends — and the audio port carrying it to the engine.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryStorage } from '../core/save';
import { defaultSettings } from '../sim/defaults';
import { audio, audioState, connectAudio, soundV2Unsupported } from './audio-port';
import {
  SETTINGS_KEY,
  chooseSoundSet,
  loadSettings,
  resetSettings,
  sanitizeSettings,
  settings,
  soundOverride,
  soundSetInUse,
  soundSetOf,
  updateSettings,
} from './settings';

const engine = () => ({
  init: vi.fn(),
  playMusic: vi.fn(),
  stopMusic: vi.fn(),
  sfx: vi.fn(),
  setVolume: vi.fn(),
  setIntensity: vi.fn(),
  setSoundSet: vi.fn<(set: 'legacy' | 'v2') => void>(),
});

afterEach(() => {
  connectAudio(null);
  soundOverride.value = null;
  settings.value = defaultSettings();
});

describe('the sound set setting', () => {
  it('a player who never chose gets v2; only a choice other than the default is stored', () => {
    expect(soundSetOf(defaultSettings())).toBe('v2');
    expect('soundSet' in defaultSettings()).toBe(false);
    expect(sanitizeSettings({ soundSet: 'legacy' }).soundSet).toBe('legacy');
    expect('soundSet' in sanitizeSettings({ soundSet: 'v2' })).toBe(false);
    expect('soundSet' in sanitizeSettings({ soundSet: 'v3' })).toBe(false);
    expect('soundSet' in sanitizeSettings({ soundSet: 7 })).toBe(false);
    expect(soundSetOf(sanitizeSettings({ soundSet: 'nonsense' }))).toBe('v2');
    // independent of the art set
    expect(sanitizeSettings({ soundSet: 'legacy', artSet: 'v2' })).toMatchObject({ soundSet: 'legacy' });
    expect(sanitizeSettings(defaultSettings())).toEqual(defaultSettings());
  });

  it('persists and reloads; Defaults puts it back', () => {
    const storage = createMemoryStorage();
    loadSettings(storage);
    expect(soundSetOf()).toBe('v2');
    updateSettings({ soundSet: 'legacy' });
    expect(JSON.parse(storage.getItem(SETTINGS_KEY) ?? '{}').data.soundSet).toBe('legacy');
    settings.value = defaultSettings();
    expect(soundSetOf(loadSettings(storage))).toBe('legacy');
    expect(updateSettings({ gore: 'off' }).soundSet).toBe('legacy');
    updateSettings({ soundSet: 'v2' });
    expect('soundSet' in JSON.parse(storage.getItem(SETTINGS_KEY) ?? '{}').data).toBe(false);
    updateSettings({ soundSet: 'legacy' });
    resetSettings({ keepControls: true });
    expect(soundSetOf()).toBe('v2');
    expect(loadSettings(storage)).toEqual(defaultSettings());
  });

  it('reaches the engine: on load, on change, and replayed to an engine connected later', () => {
    loadSettings(createMemoryStorage());
    const e = engine();
    connectAudio(e);
    expect(e.setSoundSet).toHaveBeenLastCalledWith('v2');
    updateSettings({ soundSet: 'legacy' });
    expect(e.setSoundSet).toHaveBeenLastCalledWith('legacy');
    expect(audioState().soundSet).toBe('legacy');
    connectAudio(null);
    const later = engine();
    connectAudio(later);
    expect(later.setSoundSet).toHaveBeenCalledWith('legacy');
    // an engine without the method (older ports, tests) is fine
    connectAudio({ init: vi.fn(), playMusic: vi.fn(), stopMusic: vi.fn(), sfx: vi.fn(), setVolume: vi.fn(), setIntensity: vi.fn() });
    expect(() => audio.setSoundSet?.('v2')).not.toThrow();
  });
});

describe('a browser that cannot decode the v2 files', () => {
  it('the engine\'s probe reaches Settings through the port (on connect, and after init)', async () => {
    let ok = true;
    const e = { ...engine(), init: vi.fn(async () => undefined), v2Supported: vi.fn(async () => ok) };
    connectAudio(e);
    await Promise.resolve();
    expect(soundV2Unsupported.value).toBe(false);
    ok = false;
    await audio.init();
    expect(soundV2Unsupported.value).toBe(true);
    // an engine without the probe says nothing
    connectAudio(engine());
    expect(soundV2Unsupported.value).toBe(true);
    soundV2Unsupported.value = false;
  });
});

describe('a `?sound=` link', () => {
  it('sets the sound for the session over the setting; the player\'s click ends it', () => {
    const storage = createMemoryStorage();
    const e = engine();
    connectAudio(e);
    soundOverride.value = 'legacy';
    loadSettings(storage);
    // the setting is untouched, the engine plays the link's set
    expect(soundSetOf()).toBe('v2');
    expect(soundSetInUse.value).toBe('legacy');
    expect(e.setSoundSet).toHaveBeenLastCalledWith('legacy');
    // other changes keep the override
    updateSettings({ gore: 'reduced' });
    expect(e.setSoundSet).toHaveBeenLastCalledWith('legacy');
    chooseSoundSet('legacy');
    expect(soundOverride.value).toBeNull();
    expect(soundSetOf()).toBe('legacy');
    expect(JSON.parse(storage.getItem(SETTINGS_KEY) ?? '{}').data.soundSet).toBe('legacy');
    soundOverride.value = 'legacy';
    chooseSoundSet('v2');
    expect(soundOverride.value).toBeNull();
    expect(soundSetInUse.value).toBe('v2');
    expect(e.setSoundSet).toHaveBeenLastCalledWith('v2');
  });
});
