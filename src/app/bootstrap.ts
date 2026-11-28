/**
 * Boot sequence of the game page: settings → stage → saved game → URL parameters → first screen → UI → loop.
 * Everything that touches `window` / `document` / storage for the app lives here.
 */
import { effect } from '@preact/signals';
import { h, render } from 'preact';
import { isOriginId } from '../data/ids';
import type { MusicTrackId, ScreenId } from '../data/ids';
import { createStage } from '../render/stage';
import type { Stage } from '../render/stage';
import { loadFonts } from '../ui/fonts';
import { hideTooltip } from '../ui/base';
import { audio as audioEngine } from '../audio';
import { App } from './app';
import { audio, connectAudio } from './audio-port';
import { installDebug } from './debug';
import type { DebugHook } from './debug';
import { PHASE_MUSIC, PHASE_SCREEN } from './flow';
import type { FlowPhase } from './flow';
import { back, defaultSeed, game, navigate, phase, probeSim, reportError } from './game';
import { formatRoute, parseRoute, route } from './router';
import { pickScene } from './scenes';
import { loadSettings, settings } from './settings';
import { createGameSave, gameStore } from './store';
import type { GameState } from '../sim/types';

const AUTOSAVE_DELAY_MS = 250;

/** The track for a flow phase and state (ADR 0003 track ids). */
export function musicFor(current: FlowPhase, state: GameState): MusicTrackId {
  const kind = PHASE_MUSIC[current];
  if (kind === 'dungeon') return state.run?.dungeon === 'crimson_cathedral' ? 'dungeon_cathedral' : 'dungeon_ossuary';
  if (kind === 'battle') return state.run?.room?.type === 'boss' ? 'boss' : 'battle';
  return kind;
}

export interface BootResult {
  stage: Stage;
  debug: DebugHook;
}

export async function boot(parent: HTMLElement): Promise<BootResult> {
  const win = parent.ownerDocument.defaultView ?? window;
  const doc = parent.ownerDocument;

  win.addEventListener('error', (event) => reportError(event.error ?? event.message));
  win.addEventListener('unhandledrejection', (event) => reportError(event.reason));

  const query = new URLSearchParams(win.location.search);
  const seedParam = query.get('seed');
  if (seedParam !== null && seedParam !== '' && Number.isFinite(Number(seedParam))) defaultSeed.value = Math.floor(Number(seedParam)) >>> 0;
  const fresh = query.get('fresh') === '1';

  // the engine stays silent until `audio.init()` runs on the first user gesture (see `unlock` below)
  connectAudio(audioEngine);
  loadSettings();

  const stage = createStage({ parent, onError: (error) => reportError(error) });

  // --- saved game ---------------------------------------------------------------------------------------------
  const saves = createGameSave();
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  const saveNow = (): boolean => {
    if (saveTimer !== null) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    const current = gameStore.get();
    return current.hero ? saves.save(current) : false;
  };

  const debug = installDebug(win, { stage, save: saveNow, clearSave: () => saves.clear() });

  if (!fresh) {
    const loaded = saves.load();
    if (loaded.ok) gameStore.set(loaded.data);
    else if (loaded.reason !== 'empty') console.warn(`[save] not loaded (${loaded.reason}): ${loaded.message}`);
  }
  gameStore.subscribe(() => {
    if (saveTimer !== null) clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, AUTOSAVE_DELAY_MS);
  });
  win.addEventListener('pagehide', () => void saveNow());

  // --- first screen -------------------------------------------------------------------------------------------
  probeSim();
  if (query.get('new') === '1') {
    const origin = query.get('origin') ?? '';
    const name = query.get('name');
    game.newGame({ ...(name ? { name } : {}), ...(isOriginId(origin) ? { origin } : {}) });
  }
  const linked = parseRoute(win.location.hash);
  if (linked) {
    // a deep link into the game resumes the saved flow first, then opens the screen if the flow allows it
    if (linked.screen !== 'title' && gameStore.get().hero && phase.peek() === 'title') game.continueGame();
    navigate(linked.screen, linked.params);
  }

  // --- reactions ----------------------------------------------------------------------------------------------
  let sceneKey: ScreenId | null = null;
  effect(() => {
    const current = route.value;
    hideTooltip();
    // reads `phase.value` too: the scene under a side screen follows the flow when it moves on
    const next = pickScene(current.screen, PHASE_SCREEN[phase.value], sceneKey);
    if (next) {
      sceneKey = next.key;
      stage.setScene(next.scene);
    }
    const hash = formatRoute(current);
    if (win.location.hash !== hash) win.history.replaceState(null, '', hash);
    stage.overlay.dataset.screen = current.screen;
  });
  win.addEventListener('hashchange', () => {
    const next = parseRoute(win.location.hash);
    if (next && formatRoute(next) !== formatRoute(route.peek())) navigate(next.screen, next.params);
  });
  // Music by flow phase. When the audio director lands (src/audio/director.ts: `attachAudio(appEvents, …)` owns
  // music, intensity and event cues), attach it here and DELETE this effect, so music has exactly one owner.
  effect(() => {
    audio.playMusic(musicFor(phase.value, gameStore.signal.value), { fadeMs: 1200 });
  });
  effect(() => {
    doc.documentElement.dataset.gore = settings.value.gore;
  });

  // browsers only allow audio after a gesture
  const unlock = (): void => {
    void audio.init();
    win.removeEventListener('pointerdown', unlock, true);
    win.removeEventListener('keydown', unlock, true);
  };
  win.addEventListener('pointerdown', unlock, true);
  win.addEventListener('keydown', unlock, true);

  win.addEventListener('keydown', (event) => {
    // Escape closes a side screen, unless a modal is open (it handles Escape itself)
    if (event.key === 'Escape' && !doc.querySelector('.ds-modal')) back();
  });

  // --- go -----------------------------------------------------------------------------------------------------
  render(h(App, null), stage.overlay);
  stage.start();
  await loadFonts(doc).catch((error: unknown) => reportError(error));
  await new Promise<void>((resolve) => win.requestAnimationFrame(() => resolve()));
  debug.ready = true;
  doc.documentElement.dataset.ready = 'true';
  return { stage, debug };
}
