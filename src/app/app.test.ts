import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryStorage } from '../core/save';
import { blankHero, defaultSettings, emptyGameState } from '../sim/defaults';
import { GAME_STATE_VERSION } from '../sim/types';
import type { Result } from '../sim/types';
import { audio, audioState, connectAudio } from './audio-port';
import type { AudioPort } from './audio-port';
import { appEvents, back, defaultSeed, errors, game, navigate, phase, probeSim, resetGameForTests, simReady, syncScreen } from './game';
import { formatRoute, parseRoute, route, setRoute } from './router';
import { SETTINGS_KEY, loadSettings, resetSettings, sanitizeSettings, settings, updateSettings } from './settings';
import { createGameSave, gameStore, hero, validateGameState } from './store';

beforeEach(() => {
  resetGameForTests();
  appEvents.clear();
});

describe('router', () => {
  it('formats and parses hashes', () => {
    expect(formatRoute({ screen: 'village', params: {} })).toBe('#/village');
    expect(formatRoute({ screen: 'shop', params: { building: 'market', b: 'x y', a: '1' } })).toBe('#/shop?a=1&b=x%20y&building=market');
    expect(parseRoute('#/shop?building=market&tab=sell')).toEqual({ screen: 'shop', params: { building: 'market', tab: 'sell' } });
    expect(parseRoute('#/character?tab=tactics')).toEqual({ screen: 'character', params: { tab: 'tactics' } });
    expect(parseRoute('#level_map')).toEqual({ screen: 'level_map', params: {} });
    expect(parseRoute('#/battle/')).toEqual({ screen: 'battle', params: {} });
    expect(parseRoute('#/shop?flag&x=%E0%A4%A')).toEqual({ screen: 'shop', params: { flag: '', x: '%E0%A4%A' } });
    for (const bad of ['', '#', '#/', '#/nowhere', '#/Village']) expect(parseRoute(bad), bad).toBeNull();
    const r = { screen: 'shop' as const, params: { building: 'chapel' } };
    expect(parseRoute(formatRoute(r))).toEqual(r);
  });

  it('setRoute only notifies on a real change', () => {
    const seen: string[] = [];
    const stop = route.subscribe((r) => void seen.push(formatRoute(r)));
    setRoute('village');
    setRoute('village');
    setRoute('shop', { building: 'market' });
    setRoute('shop', { building: 'market' });
    setRoute('shop', { building: 'smithy' });
    stop();
    expect(seen).toEqual(['#/title', '#/village', '#/shop?building=market', '#/shop?building=smithy']);
  });
});

describe('settings', () => {
  it('sanitises anything into valid settings', () => {
    const d = defaultSettings();
    expect(sanitizeSettings(null)).toEqual(d);
    expect(sanitizeSettings('junk')).toEqual(d);
    expect(sanitizeSettings({ volume: { master: 7, music: -1, sfx: 'loud' }, gore: 'extreme', screenShake: Number.NaN, combatSpeed: 3 })).toEqual({
      ...d,
      volume: { master: 1, music: 0, sfx: d.volume.sfx },
    });
    expect(sanitizeSettings({ gore: 'off', combatSpeed: 4, screenShake: 0.25 })).toMatchObject({ gore: 'off', combatSpeed: 4, screenShake: 0.25 });
  });

  it('persists, reloads and pushes volumes to the audio port', () => {
    const storage = createMemoryStorage();
    loadSettings(storage);
    expect(settings.value).toEqual(defaultSettings());
    updateSettings({ gore: 'reduced', volume: { music: 0.25 } });
    expect(settings.value.gore).toBe('reduced');
    expect(settings.value.volume).toEqual({ master: 0.8, music: 0.25, sfx: 0.9 });
    expect(audioState().volumes).toEqual({ master: 0.8, music: 0.25, sfx: 0.9 });
    expect(JSON.parse(storage.getItem(SETTINGS_KEY) ?? '{}').data.gore).toBe('reduced');
    settings.value = defaultSettings();
    expect(loadSettings(storage).volume.music).toBe(0.25);
    resetSettings();
    expect(loadSettings(storage)).toEqual(defaultSettings());
    storage.setItem(SETTINGS_KEY, '{broken');
    expect(loadSettings(storage)).toEqual(defaultSettings());
  });
});

describe('audio port', () => {
  it('remembers what was asked and replays it when an engine connects', () => {
    connectAudio(null);
    audio.setVolume('music', 0.4);
    audio.setIntensity(0.7);
    audio.playMusic('village');
    audio.sfx('ui_click'); // nothing to play it: dropped, no throw
    const engine: AudioPort = { init: vi.fn(), playMusic: vi.fn(), stopMusic: vi.fn(), sfx: vi.fn(), setVolume: vi.fn(), setIntensity: vi.fn() };
    connectAudio(engine);
    expect(engine.setVolume).toHaveBeenCalledWith('music', 0.4);
    expect(engine.setIntensity).toHaveBeenCalledWith(0.7);
    expect(engine.playMusic).toHaveBeenCalledWith('village');
    audio.playMusic('village'); // same track: not restarted
    audio.playMusic('battle', { fadeMs: 100 });
    expect(engine.playMusic).toHaveBeenCalledTimes(2);
    audio.sfx('coins', { volume: 0.5 });
    expect(engine.sfx).toHaveBeenCalledWith('coins', { volume: 0.5 });
    audio.stopMusic();
    expect(audioState().track).toBeNull();
    connectAudio(null);
  });

  it('never lets a failing engine break the caller', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const boom = (): never => {
      throw new Error('no audio device');
    };
    connectAudio({ init: () => Promise.reject(new Error('blocked')), playMusic: boom, stopMusic: boom, sfx: boom, setVolume: boom, setIntensity: boom });
    expect(() => {
      audio.sfx('ui_click');
      audio.playMusic('death');
      audio.setVolume('sfx', 1);
      audio.setIntensity(1);
      audio.stopMusic();
      void audio.init();
    }).not.toThrow();
    await new Promise((resolve) => setTimeout(resolve, 0)); // let the rejected init() settle
    expect(warn).toHaveBeenCalled();
    connectAudio(null);
    warn.mockRestore();
  });
});

describe('game controller (sim stubbed: skeleton mode)', () => {
  it('starts on the title with no hero and guards hero screens', () => {
    expect(route.value.screen).toBe('title');
    expect(navigate('village')).toBe('title');
    expect(navigate('battle')).toBe('title');
    expect(navigate('settings')).toBe('settings');
    expect(back()).toBe('title');
    expect(game.continueGame()).toBe('title');
  });

  it('newGame falls back to a skeleton hero while sim/run.newGame is a stub', () => {
    const loaded = vi.fn();
    appEvents.on('loaded', loaded);
    defaultSeed.value = 42;
    const state = game.newGame({ name: '  Ysolde ', origin: 'hunter' });
    expect(simReady.value).toBe(false);
    expect(state.seed).toBe(42);
    expect(state.version).toBe(GAME_STATE_VERSION);
    expect(hero.value).toMatchObject({ name: 'Ysolde', origin: 'hunter', level: 1 });
    expect(gameStore.get().village.gold).toBe(250);
    expect([route.value.screen, phase.value]).toEqual(['village', 'village']);
    expect(loaded).toHaveBeenCalledWith({ hero: 'Ysolde' });
    expect(game.newGame({ seed: 7 }).seed).toBe(7);
    expect(hero.value?.name).toBe('Nameless');
    expect(errors).toEqual([]);
  });

  it('walks the whole flow through the public actions', () => {
    const phases: string[] = [];
    appEvents.on('phase', (e) => void phases.push(e.to));
    game.newGame({ seed: 1 });
    expect(game.openGate()).toBe('dungeon_select');
    game.enterDungeon('ossuary');
    expect(route.value.screen).toBe('level_map');
    game.moveTo('n1');
    expect(route.value.screen).toBe('room');
    expect(game.skeletonStep('startBattle')).toBe('battle');
    expect(game.skeletonStep('openGate')).toBe('battle'); // not a legal move here: ignored
    expect(game.skeletonStep('bossDefeated')).toBe('aftermath');
    game.descend();
    expect(route.value.screen).toBe('level_map');
    game.skeletonStep('enterRoom');
    game.extract('exit');
    expect(route.value.screen).toBe('extraction');
    game.returnToVillage();
    expect([route.value.screen, phase.value]).toEqual(['village', 'village']);
    expect(phases).toEqual(['village', 'gate', 'map', 'room', 'battle', 'aftermath', 'map', 'room', 'extraction', 'village']);
    expect(game.quitToTitle()).toBe('title');
    expect(game.continueGame()).toBe('village');
    expect(errors).toEqual([]);
  });

  it('side screens keep the phase, close with back and respect the flow', () => {
    game.newGame({ seed: 1 });
    expect(navigate('shop', { building: 'market' })).toBe('shop');
    expect(route.value.params).toEqual({ building: 'market' });
    expect(phase.value).toBe('village');
    expect(navigate('character', { tab: 'tactics' })).toBe('character');
    expect(back()).toBe('village');
    expect(back()).toBe('village');
    game.openGate();
    expect(navigate('stash')).toBe('stash');
    expect(back()).toBe('dungeon_select');
    game.enterDungeon('ossuary');
    expect(navigate('stash')).toBe('level_map'); // no stash in a dungeon
    expect(navigate('tree')).toBe('tree');
    expect(back()).toBe('level_map');
  });

  it('loadState resumes the screen of the state; syncScreen follows state changes', () => {
    const saved = emptyGameState(9);
    saved.hero = blankHero({ name: 'Loaded' });
    expect(game.loadState(saved)).toBe('village');
    expect(gameStore.get()).toEqual(saved);
    expect(gameStore.get()).not.toBe(saved); // a copy: the caller's object is not adopted
    navigate('stash');
    expect(syncScreen()).toBe('stash'); // still allowed: stays
    game.act((s) => void (s.hero = null));
    expect(syncScreen()).toBe('title');
    expect(game.loadState(emptyGameState())).toBe('title');
  });

  it('act is atomic, reports rejections and unexpected errors', () => {
    game.newGame({ seed: 1 });
    const rejected = vi.fn();
    appEvents.on('rejected', rejected);
    const failed = game.act((s): Result => {
      s.village.gold = 0;
      return { ok: false, reason: 'not_enough_gold' };
    }, 'buy');
    expect(failed.ok).toBe(false);
    expect(gameStore.get().village.gold).toBe(250);
    expect(rejected).toHaveBeenCalledWith({ action: 'buy', reason: 'not_enough_gold' });
    expect(game.act((s) => (s.village.gold -= 50))).toBe(200);
    expect(gameStore.get().village.gold).toBe(200);
    expect(() =>
      game.act(() => {
        throw new Error('bug in a sim action');
      }),
    ).toThrow('bug in a sim action');
    expect(errors.at(-1)).toContain('bug in a sim action');
    expect(gameStore.get().village.gold).toBe(200);
    expect(() => game.advanceCombat()).toThrow(/not implemented/); // stubs surface as-is to callers of act
  });

  it('probeSim detects the stubbed sim', () => {
    expect(simReady.value).toBe(true);
    expect(probeSim()).toBe(false);
    expect(errors).toEqual([]);
  });
});

describe('game save', () => {
  it('round-trips a game and rejects malformed saves', () => {
    const storage = createMemoryStorage();
    const saves = createGameSave(storage);
    const state = emptyGameState(5);
    state.hero = blankHero({ name: 'Saved' });
    expect(saves.save(state)).toBe(true);
    expect(saves.load()).toMatchObject({ ok: true, data: state });
    expect(validateGameState(state)).toEqual([]);
    expect(validateGameState(null)).not.toEqual([]);
    expect(validateGameState({ ...state, version: 99 })[0]).toContain('version');
    expect(validateGameState({ ...state, village: { gold: 'lots' } }).length).toBeGreaterThan(0);
    expect(validateGameState({ ...state, hero: { name: 5 } })).toContain('hero malformed');
    storage.setItem(saves.key, JSON.stringify({ app: 'dungeonslash', version: GAME_STATE_VERSION, savedAt: 0, data: { version: GAME_STATE_VERSION } }));
    expect(saves.load()).toMatchObject({ ok: false, reason: 'invalid' });
    expect(storage.getItem(`${saves.key}.corrupt`)).not.toBeNull();
  });
});

describe('scene selection', () => {
  it('flow screens own a scene, side screens keep the running one', async () => {
    const { pickScene, registerScene, sceneForScreen } = await import('./scenes');
    // boot on the title
    const first = pickScene('title', 'title', null);
    expect(first?.key).toBe('title');
    // settings over the title: keep
    expect(pickScene('settings', 'title', 'title')).toBeNull();
    // back to the title, or only the params change: keep
    expect(pickScene('title', 'title', 'title')).toBeNull();
    // the flow moves on: new scene
    expect(pickScene('battle', 'battle', 'title')?.key).toBe('battle');
    // character sheet over the battle keeps the battle scene running
    expect(pickScene('character', 'battle', 'battle')).toBeNull();
    expect(pickScene('battle', 'battle', 'battle')).toBeNull();
    // deep link straight into a side screen: start the flow screen's scene
    expect(pickScene('stash', 'village', null)?.key).toBe('village');
    // a registered side scene takes over, and the flow scene restarts afterwards
    const custom = { enter() {}, update() {}, render() {}, exit() {} };
    registerScene('tree', () => custom);
    expect(pickScene('tree', 'village', 'village')).toEqual({ key: 'tree', scene: custom });
    expect(pickScene('village', 'village', 'tree')?.key).toBe('village');
    registerScene('tree', null);
    expect(pickScene('tree', 'village', 'village')).toBeNull();
    // placeholder backdrops are shared per mood
    expect(sceneForScreen('room')).toBe(sceneForScreen('level_map'));
    expect(sceneForScreen('battle')).not.toBe(sceneForScreen('room'));
  });
});
