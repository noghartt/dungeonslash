import { beforeEach, describe, expect, it, vi } from 'vitest';
import { seedRng } from '../core/rng';
import { createMemoryStorage } from '../core/save';
import { blankHero, defaultSettings, emptyGameState, emptyGrid, emptyRunCounters, freshHunger } from '../sim/defaults';
import { GAME_STATE_VERSION } from '../sim/types';
import type { CombatEvent, GameState, NewGameOptions, Result, RunEvent, RunState } from '../sim/types';
import { audio, audioState, connectAudio } from './audio-port';
import type { AudioPort } from './audio-port';
import { appEvents, applyHash, back, defaultSeed, errors, game, navigate, phase, probeSim, resetGameForTests, simReady, syncScreen } from './game';
import { formatRoute, parseRoute, route, setRoute } from './router';
import { SETTINGS_KEY, loadSettings, resetSettings, sanitizeSettings, settings, updateSettings } from './settings';
import { rebind } from './input/actions';
import { actionsOf, beltSlotOf, bindings, isAction, resetBindings, saveBindings } from './input/bindings';
import { createGameSave, gameStore, hero, validateGameState } from './store';

/**
 * sim/run is replaced by a switchboard: a function listed in `sim.impl` is "implemented", every other one throws
 * NotImplementedError like the Phase 1 stubs. So these tests do not depend on how far the real sim has come.
 */
const sim = vi.hoisted(() => ({ impl: {} as Record<string, (...args: never[]) => unknown> }));
vi.mock('../sim/run', async () => {
  const { NotImplementedError } = await import('../core/errors');
  const names = ['newGame', 'loadoutWarnings', 'enterDungeon', 'moveTo', 'resolveRoom', 'advanceCombat', 'commandCombat', 'useItem', 'leaveRoom', 'canExtract', 'descend', 'extract', 'die', 'returnToVillage'];
  return Object.fromEntries(
    names.map((name) => [
      name,
      (...args: unknown[]) => {
        const fn = sim.impl[name] as ((...a: unknown[]) => unknown) | undefined;
        if (!fn) throw new NotImplementedError(`sim/run.${name}`);
        return fn(...args);
      },
    ]),
  );
});

function fakeRun(status: RunState['status']): RunState {
  return {
    id: 'r1', seed: 1, rng: seedRng(1), dungeon: 'ossuary', depth: 1, status,
    map: { dungeon: 'ossuary', depth: 1, seed: 1, rows: 1, nodes: [], bossId: 'b' },
    position: null, room: null, light: 100, hunger: freshHunger(), buffs: [], counters: emptyRunCounters(), seenEvents: [],
  };
}

/** A tiny but contract-conforming sim/run, enough to drive the controller down the real path. */
function implementSim(): void {
  const ok = (events: RunEvent[]): Result<RunEvent[]> => ({ ok: true, value: events });
  sim.impl = {
    newGame: (opts: NewGameOptions = {}) => {
      const state = emptyGameState(opts.seed ?? 1);
      state.hero = blankHero({ name: opts.name ?? 'Nameless', ...(opts.origin ? { origin: opts.origin } : {}) });
      return state;
    },
    enterDungeon: (s: GameState) => {
      if (s.run) return { ok: false, reason: 'not_in_village' } satisfies Result;
      s.run = fakeRun('map');
      return ok([{ type: 'runStarted', dungeon: 'ossuary', depth: 1 }]);
    },
    moveTo: (s: GameState, roomId: string) => {
      const run = s.run as RunState;
      run.status = 'room';
      run.position = roomId;
      run.room = {
        nodeId: roomId, type: 'combat', seed: 1, variant: 0, phase: 'combat',
        detail: { type: 'combat', encounter: { enemies: [] }, ambush: 'none' },
        prompt: null, combat: { combatants: [], outcome: null } as never, loot: null, log: [],
      };
      return ok([{ type: 'roomEntered', nodeId: roomId, roomType: 'combat' }]);
    },
    advanceCombat: (s: GameState) => {
      const room = (s.run as RunState).room;
      if (!room) throw new Error('no room');
      room.phase = 'loot';
      room.combat = null;
      room.loot = emptyGrid('loot', 4, 4);
      const events: CombatEvent[] = [{ type: 'log', text: 'It dies.', tone: 'death' }];
      return { events, runEvents: [{ type: 'combatEnded', outcome: 'victory' }] satisfies RunEvent[] };
    },
    leaveRoom: (s: GameState) => {
      const run = s.run as RunState;
      run.status = 'map';
      run.room = null;
      return ok([{ type: 'roomCleared', nodeId: 'n1' }]);
    },
    extract: (s: GameState) => {
      (s.run as RunState).status = 'extracted';
      return ok([]);
    },
    returnToVillage: (s: GameState) => {
      s.run = null;
      return { ok: true, value: undefined } satisfies Result;
    },
  };
}

beforeEach(() => {
  sim.impl = {};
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

  // --- post-MVP controller support and input rebinding (ADR 0033) ---
  it('keeps rebound controls (only the differences), loads old settings unchanged, resets them', () => {
    const storage = createMemoryStorage();
    // a settings blob from before controls existed loads as it was: no controls field at all
    storage.setItem(SETTINGS_KEY, JSON.stringify({ app: 'dungeonslash', version: 1, savedAt: 0, data: { ...defaultSettings(), gore: 'off' } }));
    const old = loadSettings(storage);
    expect(old.gore).toBe('off');
    expect('controls' in old).toBe(false);
    expect(bindings.value.keyboard.rotate).toEqual(['r']);
    saveBindings(rebind(bindings.peek(), 'keyboard', 'rotate', 0, 'g').bindings);
    expect(settings.value.controls).toEqual({ keyboard: { rotate: ['g'] } });
    expect(JSON.parse(storage.getItem(SETTINGS_KEY) ?? '{}').data.controls).toEqual({ keyboard: { rotate: ['g'] } });
    settings.value = defaultSettings();
    expect(loadSettings(storage).controls).toEqual({ keyboard: { rotate: ['g'] } });
    expect(bindings.value.keyboard.rotate).toEqual(['g']);
    // the general Defaults button keeps them; the Controls reset drops them
    resetSettings({ keepControls: true });
    expect(settings.value.controls).toEqual({ keyboard: { rotate: ['g'] } });
    expect(settings.value.gore).toBe('full');
    resetBindings();
    expect(settings.value.controls).toBeUndefined();
    expect(loadSettings(storage)).toEqual(defaultSettings());
    // broken controls fall back to the defaults without touching the rest
    expect(sanitizeSettings({ ...defaultSettings(), controls: { keyboard: { rotate: 'r', nope: ['x'] } } })).toEqual(defaultSettings());
  });

  it('answers key events by action through the bindings, and pad events by their own actions', () => {
    settings.value = defaultSettings();
    setRoute('battle', {});
    const key = (k: string): KeyboardEvent => ({ key: k }) as KeyboardEvent;
    expect(isAction(key('R'), 'rotate')).toBe(true);
    expect(isAction(key('Escape'), 'back')).toBe(true);
    expect(isAction(key(' '), 'pause')).toBe(true);
    expect(isAction(key(' '), 'openContainer')).toBe(true);
    expect(isAction(key('r'), 'back')).toBe(false);
    const pad = { key: '', dsActions: ['back'] } as unknown as KeyboardEvent;
    expect(isAction(pad, 'back')).toBe(true);
    expect(isAction(pad, 'rotate')).toBe(false);
    expect(beltSlotOf(key('3'))).toBe(2);
    settings.value = { ...defaultSettings(), controls: { keyboard: { rotate: ['g'] } } };
    expect(isAction(key('r'), 'rotate')).toBe(false);
    expect(isAction(key('G'), 'rotate')).toBe(true);
    settings.value = defaultSettings();
    setRoute('title', {});
  });

  it('never takes a composing key, a typed key in a field, or an action off its screens', () => {
    settings.value = { ...defaultSettings(), controls: { keyboard: { back: ['r'] } } };
    setRoute('title', {});
    const field = { tagName: 'INPUT', type: 'text', isContentEditable: false };
    const ev = (k: string, extra: Record<string, unknown> = {}): KeyboardEvent => ({ key: k, ...extra }) as unknown as KeyboardEvent;
    // Back on r: typing a name with r in the New Hunt field is typing
    expect(isAction(ev('r'), 'back')).toBe(true);
    expect(isAction(ev('r', { target: field }), 'back')).toBe(false);
    // the native Escape still closes from a field ...
    expect(isAction(ev('Escape', { target: field }), 'back')).toBe(true);
    // ... unless it cancels an IME composition
    expect(isAction(ev('Escape', { target: field, isComposing: true }), 'back')).toBe(false);
    expect(isAction(ev('Escape', { target: field, keyCode: 229 }), 'back')).toBe(false);
    expect(isAction(ev('r', { isComposing: true }), 'back')).toBe(false);
    // a range slider is not a text field
    expect(isAction(ev('r', { target: { tagName: 'INPUT', type: 'range', isContentEditable: false } }), 'back')).toBe(true);
    expect(actionsOf(ev('r', { target: field }))).toEqual([]);
    // Menu on + : the tree's zoom key never opens the settings there
    settings.value = { ...defaultSettings(), controls: { keyboard: { menu: ['+'] } } };
    setRoute('tree', {});
    expect(isAction(ev('+'), 'menu')).toBe(false);
    expect(isAction(ev('+'), 'zoomIn')).toBe(true);
    expect(isAction({ key: '', dsActions: ['menu'] } as unknown as KeyboardEvent, 'menu')).toBe(false);
    setRoute('village', {});
    expect(isAction(ev('+'), 'menu')).toBe(true);
    settings.value = defaultSettings();
    setRoute('title', {});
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

describe('game controller, sim not implemented (skeleton mode)', () => {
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

  it('buryHero (permadeath, ADR 0028): a fallen hunt leaves for the title and the session forgets it', () => {
    const fallen = emptyGameState(3);
    fallen.hero = blankHero();
    fallen.run = fakeRun('dead');
    game.loadState(fallen);
    expect(route.value.screen).toBe('death');
    // a standard death is not buried
    expect(game.buryHero()).toBe('death');
    expect(gameStore.get().hero).not.toBeNull();
    game.loadState({ ...fallen, mode: 'permadeath' });
    expect(game.buryHero()).toBe('title');
    expect(phase.value).toBe('title');
    expect(gameStore.get().hero).toBeNull();
    expect(gameStore.get().run).toBeNull();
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

  it('an extracted save with a damaged summary never reaches the extraction screen', () => {
    game.newGame({ seed: 1, name: 'Kept' });
    const before = gameStore.get();
    const bad = structuredClone(before) as unknown as Record<string, any>;
    bad.run = fakeRun('extracted');
    bad.lastRun = {};
    expect(() => game.loadState(bad as unknown as GameState)).toThrow(/lastRun/);
    expect(gameStore.get()).toBe(before);
    expect(route.value.screen).toBe('village');
    // with a proper summary the same state resumes on the extraction screen
    bad.lastRun = {
      outcome: 'extracted', dungeon: 'ossuary', depth: 1, counters: emptyRunCounters(), gold: 0,
      items: [], itemsValue: 0, levelsGained: 0, traumasGained: [], wounds: [],
    };
    expect(game.loadState(bad as unknown as GameState)).toBe('extraction');
  });

  it('loadState refuses a malformed state and changes nothing', () => {
    game.newGame({ seed: 1, name: 'Kept' });
    const before = gameStore.get();
    const bad = structuredClone(before) as unknown as { hero: { origin: string } };
    bad.hero.origin = 'paladin';
    expect(() => game.loadState(bad as unknown as GameState)).toThrow(/hero\.origin/);
    expect(() => game.loadState({} as GameState)).toThrow(/invalid game state/);
    expect(gameStore.get()).toBe(before);
    expect(route.value.screen).toBe('village');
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

describe('game controller, sim implemented (the real path)', () => {
  beforeEach(implementSim);

  it('uses the sim and lets the screen follow the state', () => {
    const runEvents: string[] = [];
    appEvents.on('run', (events) => void runEvents.push(...events.map((e) => e.type)));
    expect(probeSim()).toBe(true);
    game.newGame({ name: 'Real', origin: 'occultist', seed: 3 });
    expect(hero.value).toMatchObject({ name: 'Real', origin: 'occultist' });
    expect(simReady.value).toBe(true);

    // guards are strict now: no dungeon screens without a run, no skeleton stepping needed
    expect(navigate('battle')).toBe('village');
    expect(navigate('level_map')).toBe('village');
    game.openGate();
    expect(game.enterDungeon('ossuary')).toMatchObject({ ok: true });
    expect([route.value.screen, phase.value]).toEqual(['level_map', 'map']);
    expect(navigate('village')).toBe('level_map'); // the state says we are in a dungeon
    expect(navigate('stash')).toBe('level_map');

    game.moveTo('n1');
    expect([route.value.screen, phase.value]).toEqual(['battle', 'battle']); // the room started a fight

    // the fight ends in the state, but the screen waits for the scene to finish its animation
    const combatEvents = vi.fn();
    appEvents.on('combat', combatEvents);
    const out = game.advanceCombat();
    expect(out.events).toHaveLength(1);
    expect(combatEvents).toHaveBeenCalledTimes(1);
    expect(gameStore.get().run?.room?.phase).toBe('loot');
    expect(route.value.screen).toBe('battle');
    expect(game.finishBattle()).toBe('room');

    game.leaveRoom();
    expect(route.value.screen).toBe('level_map');
    game.extract('exit');
    expect([route.value.screen, phase.value]).toEqual(['extraction', 'extraction']);
    game.returnToVillage();
    expect([route.value.screen, phase.value]).toEqual(['village', 'village']);
    expect(gameStore.get().run).toBeNull();
    expect(runEvents).toEqual(['runStarted', 'roomEntered', 'combatEnded', 'roomCleared']);
    expect(simReady.value).toBe(true);
    expect(errors).toEqual([]);
  });

  it('a rejected action changes neither the state nor the screen', () => {
    const rejected = vi.fn();
    appEvents.on('rejected', rejected);
    game.newGame({ seed: 1 });
    game.openGate();
    game.enterDungeon('ossuary');
    const before = gameStore.get();
    expect(game.enterDungeon('ossuary')).toMatchObject({ ok: false, reason: 'not_in_village' });
    expect(gameStore.get()).toBe(before);
    expect(route.value.screen).toBe('level_map');
    expect(rejected).toHaveBeenCalledWith({ action: 'enterDungeon', reason: 'not_in_village' });
  });

  it('a side screen stays open across an action when the new phase still allows it', () => {
    game.newGame({ seed: 1 });
    game.openGate();
    game.enterDungeon('ossuary');
    navigate('character', { tab: 'tactics' });
    game.moveTo('n1'); // ambushed while the sheet is open
    expect([route.value.screen, phase.value]).toEqual(['character', 'battle']);
    expect(back()).toBe('battle');
  });

  it('a hash is followed when allowed and always answered with the hash of the screen shown (play-astra bug 8)', () => {
    // nothing to show yet: every game screen is refused and the URL goes back to the title
    expect(applyHash('#/village')).toBe('#/title');
    expect(applyHash('#/battle')).toBe('#/title');
    expect(applyHash('#/nowhere')).toBe('#/title');
    expect(applyHash('')).toBe('#/title');
    expect(applyHash('#/settings')).toBe('#/settings');
    back();
    game.newGame({ seed: 1 });
    expect(applyHash('#/stash')).toBe('#/stash');
    expect(applyHash('#/battle')).toBe('#/stash'); // refused: stays where it was, and says so
    expect(applyHash('#/character?tab=tactics')).toBe('#/character?tab=tactics');
    expect(applyHash('#/shop?building=peddler')).toBe('#/shop?building=market'); // no peddler in the village
    game.openGate();
    game.enterDungeon('ossuary');
    expect(applyHash('#/village')).toBe('#/level_map'); // the state says dungeon
    expect(applyHash('#/stash')).toBe('#/level_map');
    expect(applyHash('#/shop?building=market')).toBe('#/level_map'); // no shop on the map
    expect(route.value.screen).toBe('level_map');
    expect(errors).toEqual([]);
  });

  it('in a merchant room the shop is the peddler, whatever building the link names (play-astra bug 5)', () => {
    const moveTo = sim.impl['moveTo'] as (s: GameState, id: string) => unknown;
    sim.impl['moveTo'] = ((s: GameState, id: string) => {
      const out = moveTo(s, id);
      const room = (s.run as RunState).room!;
      room.type = 'merchant';
      room.phase = 'prompt';
      room.combat = null;
      return out;
    }) as never;
    game.newGame({ seed: 1 });
    game.openGate();
    game.enterDungeon('ossuary');
    game.moveTo('n1');
    expect(route.value.screen).toBe('room');
    for (const hash of ['#/shop?building=peddler', '#/shop?building=market', '#/shop?building=chapel', '#/shop']) {
      back();
      expect(applyHash(hash), hash).toBe('#/shop?building=peddler');
      expect(route.value).toEqual({ screen: 'shop', params: { building: 'peddler' } });
    }
    expect(navigate('shop', { building: 'smithy' })).toBe('shop');
    expect(route.value.params).toEqual({ building: 'peddler' });
    // leaving the room closes the shop (no merchant any more)
    game.leaveRoom();
    expect(route.value.screen).toBe('level_map');
    // and back in the village the same link means the market again
    game.extract('exit');
    game.returnToVillage();
    expect(applyHash('#/shop?building=peddler')).toBe('#/shop?building=market');
  });

  it('falls back per action when only part of the sim exists', () => {
    game.newGame({ seed: 1 });
    expect(simReady.value).toBe(true);
    game.openGate();
    game.enterDungeon('ossuary');
    delete sim.impl['moveTo'];
    game.moveTo('n1'); // stub: the flow machine moves alone
    expect(simReady.value).toBe(false);
    expect([route.value.screen, phase.value]).toEqual(['room', 'room']);
    expect(gameStore.get().run?.status).toBe('map'); // the state was not touched
    expect(errors).toEqual([]);
  });

  it('an unexpected error in a sim action is reported and rethrown, state intact', () => {
    game.newGame({ seed: 1 });
    sim.impl['enterDungeon'] = () => {
      throw new TypeError('bug');
    };
    expect(() => game.enterDungeon('ossuary')).toThrow('bug');
    expect(errors.at(-1)).toContain('bug');
    expect(simReady.value).toBe(true);
    expect(route.value.screen).toBe('village');
    expect(gameStore.get().run).toBeNull();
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
    expect(validateGameState({ ...state, hero: { name: 5 } }).join()).toContain('hero.name missing');
    // post-MVP flea market (ADR 0032): an old save without a market loads; a malformed one is refused, not crashed on
    expect(state.village.market).toBeUndefined();
    const withMarket = (market: unknown) => validateGameState({ ...state, village: { ...state.village, market } });
    expect(withMarket({ pressure: { silver_ring: -8 }, history: { silver_ring: [0, -8] }, report: { expedition: 1, sold: [], unsold: 0 } })).toEqual([]);
    expect(withMarket({ report: {} }).join()).toContain('village.market.report malformed');
    expect(withMarket({ history: { silver_ring: 'up' } }).join()).toContain('village.market.history malformed');
    expect(withMarket({ listings: [{ id: 'x', ask: 3 }] }).join()).toContain('village.market.listings malformed');
    storage.setItem(saves.key, JSON.stringify({ app: 'dungeonslash', version: GAME_STATE_VERSION, savedAt: 0, data: { version: GAME_STATE_VERSION } }));
    expect(saves.load()).toMatchObject({ ok: false, reason: 'invalid' });
    expect(storage.getItem(`${saves.key}.corrupt`)).not.toBeNull();
  });

  it('refuses saves the shell could not draw: unknown ids, missing structures', () => {
    const good = emptyGameState(5);
    good.hero = blankHero();
    good.run = fakeRun('map');
    expect(validateGameState(good)).toEqual([]);
    const broken = (mutate: (s: Record<string, any>) => void): string => {
      const copy = structuredClone(good) as Record<string, any>;
      mutate(copy);
      return validateGameState(copy).join('; ');
    };
    expect(broken((s) => (s.hero.origin = 'paladin'))).toContain('hero.origin');
    expect(broken((s) => delete s.hero.origin)).toContain('hero.origin');
    expect(broken((s) => delete s.hero.body.parts.legL)).toContain('parts.legL');
    expect(broken((s) => delete s.hero.inventory.pockets)).toContain('hero.inventory');
    expect(broken((s) => (s.hero.mind = null))).toContain('hero.mind');
    expect(broken((s) => (s.run.status = 'lost'))).toContain('run.status');
    expect(broken((s) => (s.run.dungeon = 'sewers'))).toContain('run.dungeon');
    expect(broken((s) => (s.run.status = 'room'))).toContain('without a room');
    expect(broken((s) => (s.run.room = { phase: 'combat', type: 'combat', combat: null }))).toContain('without a fight');
    expect(broken((s) => (s.run.room = { phase: 'dancing', type: 'combat' }))).toContain('run.room malformed');
    expect(broken((s) => (s.hero = null))).toContain('run without a hero');
    expect(broken((s) => (s.village.stash = { w: 10 }))).toContain('village.stash');
    expect(broken((s) => (s.lastRun = 7))).toContain('lastRun');
    expect(broken((s) => (s.village.debt = -5))).toContain('village.debt');
    expect(broken((s) => (s.village.debt = 'lots'))).toContain('village.debt');
    expect(broken((s) => delete s.village.debt)).toBe(''); // saves from before the death debt: no debt
    expect(broken((s) => (s.run.room = { phase: 'prompt', type: 'event', prompt: { title: 'x' }, loot: null }))).toContain('prompt malformed');
    expect(broken((s) => (s.run.room = { phase: 'loot', type: 'treasure', prompt: null, loot: { w: 4 } }))).toContain('loot malformed');

    // an extracted run with its summary: valid as written by the sim, refused when the summary is damaged
    const extracted = structuredClone(good);
    (extracted.run as RunState).status = 'extracted';
    extracted.lastRun = {
      outcome: 'extracted', method: 'exit', dungeon: 'ossuary', depth: 2, counters: emptyRunCounters(), gold: 120,
      items: [{ baseId: 'ruby', rarity: 'common', count: 2 }], itemsValue: 300, levelsGained: 1, traumasGained: [], wounds: ['fracture'],
    };
    expect(validateGameState(extracted)).toEqual([]);
    const brokenSummary = (mutate: (summary: Record<string, any>) => void): string => {
      const copy = structuredClone(extracted) as Record<string, any>;
      mutate(copy.lastRun);
      return validateGameState(copy).join('; ');
    };
    expect(validateGameState({ ...extracted, lastRun: {} }).join('; ')).toContain('lastRun.items malformed');
    expect(brokenSummary((l) => delete l.items)).toContain('lastRun.items');
    expect(brokenSummary((l) => (l.items = [{ baseId: 'ruby' }]))).toContain('lastRun.items');
    expect(brokenSummary((l) => (l.itemsValue = 'much'))).toContain('lastRun.itemsValue');
    expect(brokenSummary((l) => delete l.gold)).toContain('lastRun.gold');
    expect(brokenSummary((l) => (l.outcome = 'won'))).toContain('lastRun.outcome');
    expect(brokenSummary((l) => (l.dungeon = 'sewers'))).toContain('lastRun.dungeon');
    expect(brokenSummary((l) => (l.wounds = null))).toContain('lastRun.wounds');

    // a damaged save is quarantined at load, so the title screen never sees it
    const storage = createMemoryStorage();
    const saves = createGameSave(storage);
    const bad = structuredClone(good) as Record<string, any>;
    bad.hero.origin = 'paladin';
    storage.setItem(saves.key, JSON.stringify({ app: 'dungeonslash', version: GAME_STATE_VERSION, savedAt: 0, data: bad }));
    expect(saves.load()).toMatchObject({ ok: false, reason: 'invalid', message: expect.stringContaining('hero.origin') });
    expect(storage.getItem(saves.key)).toBeNull();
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
    // the battle ends while the settings are open: the scene follows the flow underneath
    expect(pickScene('settings', 'room', 'battle')?.key).toBe('room');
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

describe('sound: the audio director is the single owner', () => {
  function engine() {
    const calls = { music: [] as string[], sfx: [] as string[], intensity: [] as number[] };
    const port: AudioPort = {
      init: () => {},
      playMusic: (track) => void calls.music.push(track),
      stopMusic: () => {},
      sfx: (id) => void calls.sfx.push(id),
      setVolume: () => {},
      setIntensity: (v) => void calls.intensity.push(v),
    };
    return { port, calls };
  }

  it('music follows the screens; overlays keep the track; nothing plays twice', async () => {
    const { attachSound, soundSnapshot } = await import('./sound');
    const { uiSound } = await import('./ui-sound');
    implementSim();
    audio.stopMusic();
    const { port, calls } = engine();
    connectAudio(port);
    vi.useFakeTimers();
    const detach = attachSound();
    try {
      expect(calls.music).toEqual(['title']); // the screen we booted on
      game.newGame({ seed: 1 });
      navigate('settings'); // overlay: keeps the village track
      back();
      navigate('shop', { building: 'market' });
      back();
      game.openGate();
      expect(calls.music).toEqual(['title', 'village']);
      expect(audioState().track).toBe('village');

      game.enterDungeon('ossuary');
      expect(soundSnapshot()).toEqual({ dungeon: 'ossuary' });
      game.moveTo('n1'); // straight into a fight
      expect(calls.music).toEqual(['title', 'village', 'dungeon_ossuary', 'battle']);
      navigate('character'); // overlay during the fight: the battle track stays
      back();
      expect(calls.music.at(-1)).toBe('battle');

      // combat batches set the intensity; their SFX are left to the battle scene (combatSfx: false)
      const sfxBefore = calls.sfx.length;
      const intensityBefore = calls.intensity.length; // connecting replays the remembered intensity
      appEvents.emit('combat', [{ type: 'hit', actor: 'hero', target: 'e1', part: 'head', crit: true }]);
      vi.runAllTimers();
      expect(calls.sfx.length).toBe(sfxBefore);
      expect(calls.intensity.length).toBe(intensityBefore + 1);
      expect(errors).toEqual([]);

      // a rejected action: exactly one error sound, from the director
      const before = calls.sfx.filter((id) => id === 'ui_error').length;
      game.enterDungeon('ossuary'); // already in a run → not_in_village
      vi.runAllTimers();
      expect(calls.sfx.filter((id) => id === 'ui_error').length).toBe(before + 1);

      game.advanceCombat();
      game.finishBattle();
      game.leaveRoom();
      game.extract('exit');
      game.returnToVillage();
      expect(calls.music.slice(4)).toEqual(['dungeon_ossuary', 'victory', 'village']);
      game.quitToTitle();
      expect(audioState().track).toBe('title');

      // UI gestures use the director's table
      calls.sfx.length = 0;
      uiSound('click');
      uiSound('equip');
      expect(calls.sfx).toEqual(['ui_click', 'item_equip']);
    } finally {
      detach();
      vi.useRealTimers();
      connectAudio(null);
    }
    // detached: navigation no longer touches the engine
    const count = calls.music.length;
    game.newGame({ seed: 2 });
    expect(calls.music.length).toBe(count);
  });

  it('follows the flow phase, not the panel on top', async () => {
    const { attachSound } = await import('./sound');
    implementSim();
    const { port, calls } = engine();

    // boot on a side screen over the title: the title track still starts
    audio.stopMusic();
    navigate('settings');
    connectAudio(port);
    let detach = attachSound();
    expect(audioState().track).toBe('title');
    detach();

    // boot deep-linked onto the character sheet of a saved game (`?new=1#/character`)
    audio.stopMusic();
    game.newGame({ seed: 1 });
    navigate('character');
    detach = attachSound();
    expect([route.value.screen, audioState().track]).toEqual(['character', 'village']);

    // the phase changes underneath an open side screen: the music follows, the panel stays
    back();
    game.openGate();
    game.enterDungeon('ossuary');
    navigate('character');
    game.moveTo('n1'); // ambushed with the sheet open
    expect([route.value.screen, phase.value, audioState().track]).toEqual(['character', 'battle', 'battle']);
    game.advanceCombat();
    expect(game.finishBattle()).toBe('character'); // fight over, sheet still open
    expect([phase.value, audioState().track]).toEqual(['room', 'dungeon_ossuary']);

    // a state loaded into the same phase but another dungeon: same screen, other track
    const elsewhere = structuredClone(gameStore.get());
    (elsewhere.run as RunState).dungeon = 'crimson_cathedral';
    game.loadState(elsewhere);
    expect([phase.value, audioState().track]).toEqual(['room', 'dungeon_cathedral']);
    expect(calls.music.at(-1)).toBe('dungeon_cathedral');
    detach();
    connectAudio(null);
    expect(errors).toEqual([]);
  });

  it('delayed cues of the action that changed the screen survive the change', async () => {
    const { attachSound } = await import('./sound');
    implementSim();
    const moveTo = sim.impl['moveTo'] as (s: GameState, id: string) => unknown;
    sim.impl['moveTo'] = ((s: GameState, id: string) => {
      moveTo(s, id);
      const room = (s.run as RunState).room!;
      room.type = 'exit';
      room.phase = 'prompt';
      room.combat = null;
      room.detail = { type: 'exit', eventId: 'exit' };
      return { ok: true, value: [{ type: 'roomEntered', nodeId: id, roomType: 'exit' }] };
    }) as never;
    const { port, calls } = engine();
    connectAudio(port);
    vi.useFakeTimers();
    const detach = attachSound();
    try {
      game.newGame({ seed: 1 });
      game.openGate();
      game.enterDungeon('ossuary');
      calls.sfx.length = 0;
      game.moveTo('n9'); // map → room: the director is told the new location, then gets the run batch
      expect(route.value.screen).toBe('room');
      expect(calls.sfx).toEqual(['footsteps_stone']);
      vi.advanceTimersByTime(300);
      expect(calls.sfx).toEqual(['footsteps_stone', 'door_creak']); // the 240 ms tail was not cancelled
    } finally {
      detach();
      vi.useRealTimers();
      connectAudio(null);
    }
  });

  it('a boss room plays the boss track', async () => {
    const { attachSound } = await import('./sound');
    implementSim();
    const moveTo = sim.impl['moveTo'] as (s: GameState, id: string) => unknown;
    sim.impl['moveTo'] = ((s: GameState, id: string) => {
      const out = moveTo(s, id);
      (s.run as RunState).room!.type = 'boss';
      return out;
    }) as never;
    audio.stopMusic();
    const { port, calls } = engine();
    connectAudio(port);
    const detach = attachSound();
    game.newGame({ seed: 1 });
    game.openGate();
    game.enterDungeon('ossuary');
    game.moveTo('boss');
    expect(calls.music.at(-1)).toBe('boss');
    detach();
    connectAudio(null);
  });
});

describe('title scene', () => {
  it('is the built-in scene of the title, shared across visits, and survives registerScene(null)', async () => {
    const { registerScene, sceneForScreen } = await import('./scenes');
    const { TitleScene } = await import('./scenes/title');
    const title = sceneForScreen('title');
    expect(title).toBeInstanceOf(TitleScene);
    expect(sceneForScreen('title')).toBe(title);
    const custom = { enter() {}, update() {}, render() {}, exit() {} };
    registerScene('title', () => custom);
    expect(sceneForScreen('title')).toBe(custom);
    registerScene('title', null);
    expect(sceneForScreen('title')).toBe(title);
  });

  it('repaints the art at TITLE_FPS, not every frame, and blits the cached frame', async () => {
    const { TITLE_FPS, TitleScene } = await import('./scenes/title');
    const hadImageData = 'ImageData' in globalThis;
    if (!hadImageData) {
      (globalThis as { ImageData?: unknown }).ImageData = class {
        constructor(
          readonly data: Uint8ClampedArray,
          readonly width: number,
          readonly height: number,
        ) {}
      };
    }
    const put: { width: number; height: number }[] = [];
    const frame = { width: 0, height: 0, getContext: () => ({ putImageData: (image: { width: number; height: number }) => void put.push(image) }) };
    const stage = { canvas: { ownerDocument: { createElement: () => frame } } };
    const scene = new TitleScene();
    try {
      scene.enter({ stage: stage as never, width: 640, height: 360 });
      expect(scene.paints).toBe(1);
      expect([frame.width, frame.height, put[0]?.width, put[0]?.height]).toEqual([640, 360, 640, 360]);
      const step = 1000 / 60;
      const perPaint = Math.ceil(1000 / TITLE_FPS / step); // 5 fixed steps per repaint at 12 fps
      for (let i = 0; i < perPaint - 1; i++) scene.update(step);
      expect(scene.paints).toBe(1);
      scene.update(step);
      expect(scene.paints).toBe(2);
      const drawn: unknown[] = [];
      scene.render({ drawImage: (source: unknown) => void drawn.push(source) } as never);
      scene.render({ drawImage: (source: unknown) => void drawn.push(source) } as never);
      expect(drawn).toEqual([frame, frame]);
      expect(scene.paints).toBe(2); // rendering never repaints
      scene.exit();
      scene.render({ drawImage: () => void drawn.push('after exit') } as never);
      expect(drawn).toHaveLength(2);
      scene.enter({ stage: stage as never, width: 640, height: 360 });
      expect(scene.paints).toBe(3); // a fresh frame at once when the title is shown again
    } finally {
      if (!hadImageData) delete (globalThis as { ImageData?: unknown }).ImageData;
    }
  });
});
