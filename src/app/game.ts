/**
 * The game controller: the ONE place where UI intent becomes sim actions, state commits and screen changes.
 *
 *   import { game, navigate, back } from '../../app/game';
 *   game.enterDungeon('ossuary');                 // flow actions: run the sim action, then show the right screen
 *   game.act((s) => moveItem(s, id, target));     // anything else: one atomic store transaction
 *   navigate('shop', { building: 'market' });     // open a screen (guarded by the flow)
 *
 * Phase 1 note: the sim areas are stubs that throw NotImplementedError. A flow action that hits one falls back to
 * moving the flow machine alone, so the screen skeleton can be walked end to end; `simReady` turns false and the
 * dungeon screens stop requiring a real run. As areas are implemented the same calls start doing the real thing.
 */
import { signal } from '@preact/signals';
import { errorMessage, isNotImplemented } from '../core/errors';
import { createEventBus } from '../core/events';
import { hashSeed } from '../core/rng';
import type { DungeonId, ScreenId } from '../data/ids';
import { blankHero, emptyGameState } from '../sim/defaults';
import * as simRun from '../sim/run';
import { isFallen } from '../sim/run/permadeath';
import { newHuntId } from './graveyard';
import type {
  CombatCommand,
  CombatEvent,
  ExtractionMethod,
  GameState,
  NewGameOptions,
  Result,
  RoomId,
  RunEvent,
} from '../sim/types';
import { PHASE_SCREEN, isSideScreen, phaseOfScreen, phaseOfState, routeParams, screenAllowed, transition } from './flow';
import type { FlowEvent, FlowPhase } from './flow';
import { formatRoute, parseRoute, route, setRoute } from './router';
import type { Route, RouteParams } from './router';
import { gameStore, validateGameState } from './store';

/** App-level notifications for presentation code (audio cues, toasts, scenes). */
export interface AppEvents extends Record<string, unknown> {
  /** A screen was shown. */
  navigate: Route;
  /** The flow moved to another phase. */
  phase: { from: FlowPhase; to: FlowPhase };
  /** Exploration events returned by a flow action. Emitted after the screen followed the new state. */
  run: RunEvent[];
  /** Combat events returned by `advanceCombat` / `commandCombat`. */
  combat: CombatEvent[];
  /** An action failed (`Result.ok === false`): show the reason. The audio director plays the error sound. */
  rejected: { action: string; reason: string; message?: string };
  /** An unexpected error was caught. */
  error: string;
  /** A new game was created or a state was loaded. Emitted after the phase and the screen were set. */
  loaded: { hero: string | null };
}

export const appEvents = createEventBus<AppEvents>({
  onError: (error) => reportError(error),
});

/** The flow phase the app is in (side screens do not change it). */
export const phase = signal<FlowPhase>('title');

/** False once a sim stub was hit: the skeleton fallback is active (see the file comment). */
export const simReady = signal(true);

/** Seed used by `newGame` when none is given (`?seed=N`); null = derive one from the clock. */
export const defaultSeed = signal<number | null>(null);

/** Everything that went wrong this session, newest last (also `window.__ds.errors`). */
export const errors: string[] = [];

export function reportError(error: unknown): void {
  const text = errorMessage(error);
  errors.push(text);
  if (errors.length > 200) errors.splice(0, errors.length - 200);
  appEvents.emit('error', text);
}

function setPhase(next: FlowPhase): void {
  const from = phase.peek();
  if (from === next) return;
  phase.value = next;
  appEvents.emit('phase', { from, to: next });
}

function show(screen: ScreenId, params: RouteParams = {}): ScreenId {
  const before = route.peek();
  const after = setRoute(screen, params);
  if (after !== before) appEvents.emit('navigate', after);
  return after.screen;
}

/**
 * Open a screen. Flow screens also move the flow phase. A screen the current state does not allow is REFUSED:
 * the screen on show stays (or, if that one is no longer legal either, the screen of the current phase / the
 * one the state resumes in is shown). Params the state does not allow are corrected (`routeParams` in flow.ts).
 * Returns the screen actually shown.
 */
export function navigate(screen: ScreenId, params: RouteParams = {}): ScreenId {
  const current = gameStore.get();
  if (!screenAllowed(screen, current, phase.peek(), simReady.peek())) {
    // refused: nothing moves while the screen we are on is still legal; otherwise fall back to the flow screen
    const shown = route.peek().screen;
    if (screenAllowed(shown, current, phase.peek(), simReady.peek())) return shown;
    const here = PHASE_SCREEN[phase.peek()];
    const fallback = screenAllowed(here, current, phase.peek(), simReady.peek()) ? phase.peek() : phaseOfState(current);
    setPhase(fallback);
    return show(PHASE_SCREEN[fallback]);
  }
  const target = phaseOfScreen(screen);
  if (target) setPhase(target);
  return show(screen, routeParams(screen, params, current));
}

/**
 * Follow a URL hash typed or linked by the user (`#/shop?building=market`): navigate when it names a screen
 * (guarded like any navigation) and return the hash of the screen ACTUALLY shown, which the caller writes back to
 * the address bar. A refused, corrected or unknown hash therefore never stays in the URL.
 */
export function applyHash(hash: string): string {
  const asked = parseRoute(hash);
  if (asked && formatRoute(asked) !== formatRoute(route.peek())) navigate(asked.screen, asked.params);
  return formatRoute(route.peek());
}

/** Close a side screen: back to the screen of the current phase. On a flow screen it does nothing. */
export function back(): ScreenId {
  return isSideScreen(route.peek().screen) ? show(PHASE_SCREEN[phase.peek()]) : route.peek().screen;
}

/**
 * Show the screen the STATE says we are in (after a sim action, a load, or when a battle's animations are done).
 * Stays on `title` / `dungeon_select` when the state agrees with the village, and keeps side screens open while
 * they are still allowed.
 */
export function syncScreen(): ScreenId {
  const current = gameStore.get();
  const target = phaseOfState(current);
  const now = phase.peek();
  const here = route.peek().screen;
  // a screen that stays keeps its params only as far as the new state allows them
  const stay = (): ScreenId => show(here, routeParams(here, route.peek().params, current));
  if (target === 'village' && (now === 'gate' || now === 'village')) {
    return screenAllowed(here, current, now, simReady.peek()) ? stay() : show(PHASE_SCREEN[now]);
  }
  setPhase(target);
  if (isSideScreen(here) && screenAllowed(here, current, target, simReady.peek())) return stay();
  return show(PHASE_SCREEN[target]);
}

function isResult(value: unknown): value is Result<unknown> {
  return typeof value === 'object' && value !== null && typeof (value as { ok?: unknown }).ok === 'boolean';
}

function seedFromClock(): number {
  return hashSeed(Date.now(), Math.floor(Math.random() * 0xffffffff));
}

/** A placeholder save while `sim/run.newGame` is a stub: naked hero, untouched village. */
function skeletonGame(opts: NewGameOptions): GameState {
  const next = emptyGameState(opts.seed ?? 1);
  next.hero = blankHero({
    name: opts.name?.trim() || 'Nameless',
    ...(opts.origin ? { origin: opts.origin } : {}),
  });
  return next;
}

/**
 * Run a flow action: `fn` mutates the draft state (a sim action), then the screen follows the state. When the
 * sim is not implemented yet, the flow machine moves by `event` alone. Failed Results change nothing.
 */
function flow<T>(action: string, event: FlowEvent, fn: (draft: GameState) => T): T | { ok: true; value: undefined; skeleton: true } {
  let result: T;
  try {
    result = gameStore.update(fn);
  } catch (error) {
    if (!isNotImplemented(error)) {
      reportError(error);
      throw error;
    }
    simReady.value = false;
    const next = transition(phase.peek(), event);
    if (next) {
      setPhase(next);
      show(PHASE_SCREEN[next]);
    }
    return { ok: true, value: undefined, skeleton: true };
  }
  const outcome: unknown = result;
  if (isResult(outcome) && !outcome.ok) {
    appEvents.emit('rejected', { action, reason: outcome.reason, ...(outcome.message ? { message: outcome.message } : {}) });
    return result;
  }
  // screen first, events second: listeners (audio cues, toasts) then act in the place the action led to, and a
  // "location changed" reset on their side cannot swallow what this very action produced
  syncScreen();
  const runEvents: unknown = isResult(outcome) && outcome.ok ? outcome.value : outcome;
  if (Array.isArray(runEvents) && runEvents.length) appEvents.emit('run', runEvents as RunEvent[]);
  return result;
}

export const game = {
  /**
   * Run any sim action as one atomic transaction on the game state and return its result:
   * `game.act((s) => equip(s, itemId))`. A failed Result (or a throw) leaves the state unchanged; a failed
   * Result also emits `rejected` (the error sound comes from the audio director).
   * Does not change the screen; call `syncScreen()` if the action can move the flow.
   */
  act<T>(fn: (draft: GameState) => T, action = 'act'): T {
    let result: T;
    try {
      result = gameStore.update(fn);
    } catch (error) {
      if (!isNotImplemented(error)) reportError(error);
      else simReady.value = false;
      throw error;
    }
    const outcome: unknown = result;
    if (isResult(outcome) && !outcome.ok) {
      appEvents.emit('rejected', { action, reason: outcome.reason, ...(outcome.message ? { message: outcome.message } : {}) });
    }
    return result;
  },

  /** Create a game (title screen) and go to the village. Options default to `?seed=N` / a clock seed, templar. */
  newGame(opts: NewGameOptions = {}): GameState {
    const options: NewGameOptions = { ...opts, seed: opts.seed ?? defaultSeed.peek() ?? seedFromClock() };
    // permadeath (ADR 0028): a unique hunt id, made here so the sim stays deterministic
    if (options.mode === 'permadeath' && !options.huntId) options.huntId = newHuntId();
    let next: GameState;
    try {
      next = simRun.newGame(options);
    } catch (error) {
      if (!isNotImplemented(error)) {
        reportError(error);
        throw error;
      }
      simReady.value = false;
      next = skeletonGame(options);
    }
    gameStore.set(next);
    setPhase('village');
    show('village');
    appEvents.emit('loaded', { hero: next.hero?.name ?? null });
    return next;
  },

  /**
   * Replace the whole state (debug hook, import) and show the screen it resumes in. The state is validated first
   * (`validateGameState`): a malformed one is refused with an error and nothing changes.
   */
  loadState(next: GameState): ScreenId {
    const problems = validateGameState(next);
    if (problems.length) throw new Error(`loadState: invalid game state: ${problems.join('; ')}`);
    const copy = structuredClone(next);
    // permadeath (ADR 0028): a hunt loaded without an id gets one, so burials and tombstones can tell hunts apart
    if (copy.mode === 'permadeath' && !copy.huntId) copy.huntId = newHuntId();
    gameStore.set(copy);
    const target = phaseOfState(gameStore.get());
    setPhase(target);
    const shown = show(PHASE_SCREEN[target]);
    appEvents.emit('loaded', { hero: next.hero?.name ?? null });
    return shown;
  },

  /** Title → wherever the current state resumes. */
  continueGame(): ScreenId {
    if (!gameStore.get().hero) return navigate('title');
    const target = phaseOfState(gameStore.get());
    setPhase(target);
    return show(PHASE_SCREEN[target]);
  },

  /**
   * Permadeath (ADR 0028): leave a fallen hunt for the title. Its Graveyard entry was written and its save erased
   * the moment the death was committed (bootstrap.ts, graveyard.ts); here the session forgets it too.
   */
  buryHero(): ScreenId {
    if (!isFallen(gameStore.get())) return route.peek().screen;
    return game.forgetHunt();
  },

  /**
   * Drop the session's game and show the title (a fallen hunt being buried; a permadeath hunt another tab buried).
   * Writes no save: with no hero there is nothing to save.
   */
  forgetHunt(): ScreenId {
    gameStore.set(emptyGameState());
    setPhase('title');
    return show('title');
  },

  quitToTitle(): ScreenId {
    setPhase('title');
    return show('title');
  },

  openGate: (): ScreenId => navigate('dungeon_select'),
  closeGate: (): ScreenId => navigate('village'),

  enterDungeon: (dungeon: DungeonId) => flow('enterDungeon', 'enterDungeon', (s) => simRun.enterDungeon(s, dungeon)),
  moveTo: (roomId: RoomId) => flow('moveTo', 'enterRoom', (s) => simRun.moveTo(s, roomId)),
  resolveRoom: (choiceId: string) => flow('resolveRoom', 'roomDone', (s) => simRun.resolveRoom(s, choiceId)),
  leaveRoom: () => flow('leaveRoom', 'roomDone', (s) => simRun.leaveRoom(s)),
  descend: () => flow('descend', 'descend', (s) => simRun.descend(s)),
  extract: (method: ExtractionMethod) => flow('extract', 'extract', (s) => simRun.extract(s, method)),
  returnToVillage: () => flow('returnToVillage', 'returnToVillage', (s) => simRun.returnToVillage(s)),

  /**
   * Resolve the next action of the fight. The screen does NOT follow automatically, so the battle scene can
   * finish animating the last blow: call `game.finishBattle()` when it is done with a `combatEnd`.
   */
  advanceCombat(): { events: CombatEvent[]; runEvents: RunEvent[] } {
    const out = game.act((s) => simRun.advanceCombat(s), 'advanceCombat');
    if (out.events.length) appEvents.emit('combat', out.events);
    if (out.runEvents.length) appEvents.emit('run', out.runEvents);
    return out;
  },

  commandCombat(cmd: CombatCommand): CombatEvent[] {
    const events = game.act((s) => simRun.commandCombat(s, cmd), 'commandCombat');
    if (events.length) appEvents.emit('combat', events);
    return events;
  },

  /** After the battle scene has played `combatEnd`: go where the state now is (room loot, aftermath, death, map). */
  finishBattle: (): ScreenId => syncScreen(),

  /** Skeleton only (no sim yet): move the flow by an event. With the real sim use the actions above. */
  skeletonStep(event: FlowEvent): ScreenId {
    const next = transition(phase.peek(), event);
    if (!next) return route.peek().screen;
    setPhase(next);
    return show(PHASE_SCREEN[next]);
  },
};

export type Game = typeof game;

/** Is the sim implemented far enough to create a game? Called once at boot. */
export function probeSim(): boolean {
  try {
    simRun.newGame({ seed: 1 });
  } catch (error) {
    if (isNotImplemented(error)) simReady.value = false;
    else reportError(error);
  }
  return simReady.peek();
}

/** Test helper: back to a pristine session. */
export function resetGameForTests(): void {
  gameStore.set(emptyGameState());
  phase.value = 'title';
  simReady.value = true;
  defaultSeed.value = null;
  errors.length = 0;
  setRoute('title');
}
