/**
 * The debug / test hook, always installed as `window.__ds` (also in production builds: the e2e runner, the smoke
 * test and agents doing playtests drive the game through it).
 *
 *   await page.waitForFunction(() => window.__ds?.ready);
 *   __ds.newGame({ name: 'Ysolde', origin: 'hunter', seed: 7 });   // → village
 *   __ds.navigate('shop', { building: 'market' });                  // returns the screen actually shown
 *   __ds.state().village.gold                                       // the live GameState (read-only!)
 *   __ds.loadState(fixture);                                        // replace the state, resume its screen
 *   __ds.errors                                                     // every error of the session
 *
 * URL parameters (read once at boot, see src/app/bootstrap.ts):
 *   ?seed=N     seed of new games (deterministic runs)
 *   ?fresh=1    ignore the saved game at boot (the save is still written afterwards)
 *   ?new=1      create a game at boot (&name=…&origin=templar|hunter|occultist|gravedigger), e.g. to deep-link:
 *               /?fresh=1&seed=1&new=1#/shop?building=market
 *   ?tutorial=off|on  tours and hints off / on for this session (automation browsers default to off)
 *   ?tour=<id>[&step=N]  start a tour at a step at boot (screenshots of its cards)
 *   ?safe=t,r,b,l  safe-area insets in CSS px instead of the device's `env(safe-area-inset-*)` (a notch on a desktop)
 */
import { isScreenId } from '../data/ids';
import type { ScreenId } from '../data/ids';
import type { StageLayout } from '../render/frame';
import type { Stage } from '../render/stage';
import type { GameState, NewGameOptions, Settings } from '../sim/types';
import { audioState } from './audio-port';
import type { FlowPhase } from './flow';
import { back, errors, game, navigate, phase, reportError, simReady } from './game';
import { loading } from './loading';
import type { LoadingState } from './loading';
import type { Game } from './game';
import { route } from './router';
import type { RouteParams } from './router';
import { artOverride, settings } from './settings';
import { activeHint, endAllTours, endTour, gotoStep, isTourId, replayTutorial, startTour, tourRun, tutorialEnabled, tutorialOverride } from './tutorial';
import type { HintId, TourRun } from './tutorial';
import type { TutorialProgress } from '../sim/types';
import { gameStore } from './store';
import { packCounts } from '../render/v2/pack';
import { loadV2Images } from '../render/v2/loader';
import { v2ResidentBytes, v2ResidentByKind } from '../render/v2/resident';
import { v2DecodedBytes, v2Pack, v2Status } from '../render/v2/store';
import type { V2Status } from '../render/v2/store';

export interface DebugHook {
  /** True once the app has booted, fonts are loaded and the first frame is drawn. */
  ready: boolean;
  /** Current screen id (GDD §11, `SCREENS` in src/data/ids.ts). */
  screen(): ScreenId;
  /** Params of the current screen. */
  params(): RouteParams;
  /** The live game state. Read it, never write it. */
  state(): GameState;
  /** Open a screen (guarded by the flow); returns the screen actually shown. Unknown ids are an error. */
  navigate(screen: string, params?: RouteParams): ScreenId;
  /** Create a game and go to the village. `seed` defaults to `?seed=N`. */
  newGame(opts?: NewGameOptions): GameState;
  /** Replace the whole game state and show the screen it resumes in (returned). */
  loadState(state: GameState): ScreenId;
  /** Every uncaught error, rejected promise, scene / render error of the session, oldest first. */
  errors: string[];

  // --- extras beyond the minimum contract ---
  /** Flow phase: title | village | gate | map | room | battle | aftermath | death | extraction. */
  phase(): FlowPhase;
  /** Close a side screen (character, stash, shop, tree, settings). */
  back(): ScreenId;
  settings(): Settings;
  /** False while sim stubs are in use (Phase 1 skeleton). */
  simReady(): boolean;
  /** Write the save now (autosave is debounced). False when storage refused or there is no hero. */
  save(): boolean;
  /** Delete the saved game from storage (the running state is kept). */
  clearSave(): void;
  /** What the app asked of the audio engine. */
  audio(): ReturnType<typeof audioState>;
  /**
   * Stage facts and manual stepping: `advance(ms)` runs fixed steps and renders once; `layout()` is where the game
   * sits in the window and which frame surrounds it (src/render/frame/layout.ts).
   */
  stage: { scale(): number; frame(): number; timeMs(): number; advance(ms: number): void; layout(): StageLayout; paused(): boolean };
  /** The shell's phone chrome (src/app/mobile.ts): is the rotate-your-device layer up, is the fullscreen toggle shown. */
  shell(): { rotating: boolean; fullscreenOffered: boolean };
  /** The whole game controller, for ad-hoc scripting (`__ds.game.enterDungeon('ossuary')`). */
  game: Game;
  /**
   * assets v2 (ADR 0036): the art set in use (`set`; the player's choice is `settings().artSet`, absent = v2), what
   * the pack holds, how much of it is decoded, and what was wrong with it. `epoch` changes when the art does.
   */
  art(): V2Status & { pack: ReturnType<typeof packCounts>; /** the session's `?art=` override, or null */ override: 'legacy' | 'v2' | null; /** decoded world art (bytes, resident.ts) and the store's peak */ resident: { bytes: number; peak: number; byKind: Record<string, number> } };
  /**
   * assets v2 (tools): decode every pack file under a prefix now (`fx/`: every effect sheet — the game decodes
   * them on first use) and resolve with how many arrived. Coverage scenarios call it before they play everything.
   */
  loadV2(prefix: string): Promise<number>;
  /** The loading screen's job in progress (title, step, done / total), or null when nothing is being warmed. */
  loading(): LoadingState | null;
  /**
   * post-MVP tutorial (ADR 0035): read and drive the tours. `set('off')` = `?tutorial=off` (null: the player's own
   * setting); `start(tour, step?)` opens a tour at a step without the offer; `step(n)` jumps; `end()` closes it as
   * seen, `end(true)` closes every tour; `replay()` forgets what was seen.
   */
  tutorial: {
    state(): { enabled: boolean; run: TourRun | null; hint: HintId | null; progress: TutorialProgress | undefined };
    set(mode: 'on' | 'off' | null): void;
    start(tour: string, step?: number): boolean;
    step(n: number): void;
    end(all?: boolean): void;
    replay(): void;
  };
}

declare global {
  interface Window {
    __ds?: DebugHook;
  }
}

export interface DebugDeps {
  stage: Stage;
  save: () => boolean;
  clearSave: () => void;
  mobile?: { readonly rotating: boolean; readonly fullscreenOffered: boolean };
}

export function installDebug(target: Window, deps: DebugDeps): DebugHook {
  const guarded = <T>(fallback: () => T, fn: () => T): T => {
    try {
      return fn();
    } catch (error) {
      reportError(error);
      return fallback();
    }
  };
  const hook: DebugHook = {
    ready: false,
    screen: () => route.peek().screen,
    params: () => ({ ...route.peek().params }),
    state: () => gameStore.get(),
    navigate(screen, params) {
      if (!isScreenId(screen)) {
        reportError(new Error(`__ds.navigate: unknown screen "${screen}"`));
        return route.peek().screen;
      }
      return guarded(
        () => route.peek().screen,
        () => navigate(screen, params ?? {}),
      );
    },
    newGame: (opts) =>
      guarded(
        () => gameStore.get(),
        () => game.newGame(opts ?? {}),
      ),
    loadState: (next) =>
      guarded(
        () => route.peek().screen,
        () => game.loadState(next),
      ),
    errors,
    phase: () => phase.peek(),
    back: () => back(),
    settings: () => settings.peek(),
    simReady: () => simReady.peek(),
    save: deps.save,
    clearSave: deps.clearSave,
    audio: audioState,
    loading: () => loading.peek(),
    art: () => ({ ...v2Status(), pack: packCounts(v2Pack()), override: artOverride.peek(), resident: { bytes: v2ResidentBytes(), peak: v2DecodedBytes().peak, byKind: v2ResidentByKind() } }),
    loadV2: (prefix) => loadV2Images([...v2Pack().images.keys()].filter((f) => f.startsWith(prefix))),
    stage: {
      scale: () => deps.stage.scale,
      frame: () => deps.stage.frame,
      timeMs: () => deps.stage.timeMs,
      advance: (ms) => deps.stage.advance(ms),
      layout: () => deps.stage.layout,
      paused: () => deps.stage.paused,
    },
    shell: () => ({ rotating: deps.mobile?.rotating ?? false, fullscreenOffered: deps.mobile?.fullscreenOffered ?? false }),
    game,
    tutorial: {
      state: () => ({ enabled: tutorialEnabled.peek(), run: tourRun.peek(), hint: activeHint.peek(), progress: settings.peek().tutorial }),
      set: (mode) => {
        tutorialOverride.value = mode;
      },
      start: (tour, step) => {
        if (!isTourId(tour)) return false;
        startTour(tour, { step: step ?? 0 });
        return true;
      },
      step: (n) => gotoStep(n),
      end: (all) => (all ? endAllTours() : endTour()),
      replay: () => replayTutorial(),
    },
  };
  target.__ds = hook;
  return hook;
}
