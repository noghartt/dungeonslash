/**
 * The game-flow state machine (GDD §2):
 *
 *   title → village → gate → map → room ⇄ battle → aftermath → (descend: map | return: extraction)
 *                                   │         └→ death                          └→ village
 *                                   └→ extraction (exit room, return bell)
 *
 * Pure functions, no DOM: which phase follows which event, which screen shows a phase, which phase a saved
 * `GameState` resumes in, and which screens may be opened on top of a phase. src/app/game.ts drives it.
 */
import type { ScreenId } from '../data/ids';
import type { GameState } from '../sim/types';

export const FLOW_PHASES = ['title', 'village', 'gate', 'map', 'room', 'battle', 'aftermath', 'death', 'extraction'] as const;
export type FlowPhase = (typeof FLOW_PHASES)[number];

export const FLOW_EVENTS = [
  'newGame',
  'continue',
  'openGate',
  'closeGate',
  'enterDungeon',
  'enterRoom',
  'startBattle',
  'battleWon',
  'battleFled',
  'roomDone',
  'bossDefeated',
  'descend',
  'extract',
  'die',
  'returnToVillage',
  'quitToTitle',
] as const;
export type FlowEvent = (typeof FLOW_EVENTS)[number];

/** Allowed transitions. Anything not listed is not a legal move. */
export const FLOW: Record<FlowPhase, Partial<Record<FlowEvent, FlowPhase>>> = {
  title: { newGame: 'village', continue: 'village' },
  village: { openGate: 'gate', quitToTitle: 'title' },
  gate: { closeGate: 'village', enterDungeon: 'map', quitToTitle: 'title' },
  map: { enterRoom: 'room', startBattle: 'battle', extract: 'extraction', quitToTitle: 'title' },
  room: {
    startBattle: 'battle',
    roomDone: 'map',
    bossDefeated: 'aftermath',
    extract: 'extraction',
    die: 'death',
    quitToTitle: 'title',
  },
  battle: { battleWon: 'room', battleFled: 'map', bossDefeated: 'aftermath', die: 'death', quitToTitle: 'title' },
  aftermath: { descend: 'map', extract: 'extraction', quitToTitle: 'title' },
  death: { returnToVillage: 'village', quitToTitle: 'title' },
  extraction: { returnToVillage: 'village', quitToTitle: 'title' },
};

/** The phase after `event`, or null when the event is not legal in `phase`. */
export function transition(phase: FlowPhase, event: FlowEvent): FlowPhase | null {
  return FLOW[phase][event] ?? null;
}

/** The screen that shows each phase. */
export const PHASE_SCREEN = {
  title: 'title',
  village: 'village',
  gate: 'dungeon_select',
  map: 'level_map',
  room: 'room',
  battle: 'battle',
  aftermath: 'aftermath',
  death: 'death',
  extraction: 'extraction',
} as const satisfies Record<FlowPhase, ScreenId>;

/** Screens opened on top of a phase and closed with "back": they do not move the flow. */
export const SIDE_SCREENS = ['character', 'stash', 'shop', 'tree', 'settings'] as const satisfies readonly ScreenId[];
export type SideScreen = (typeof SIDE_SCREENS)[number];

export function isSideScreen(screen: ScreenId): screen is SideScreen {
  return (SIDE_SCREENS as readonly ScreenId[]).includes(screen);
}

/** The phase a flow screen shows, or null for side screens. */
export function phaseOfScreen(screen: ScreenId): FlowPhase | null {
  for (const phase of FLOW_PHASES) if (PHASE_SCREEN[phase] === screen) return phase;
  return null;
}

/**
 * Where a state resumes (Continue, after loading a state, after every sim action). Never `title` or `gate`:
 * those are places the player chooses to be, they are not in the save.
 */
export function phaseOfState(state: GameState): FlowPhase {
  if (!state.hero) return 'title';
  const run = state.run;
  if (!run) return 'village';
  switch (run.status) {
    case 'map':
      return 'map';
    case 'room':
      return run.room?.phase === 'combat' ? 'battle' : 'room';
    case 'aftermath':
      return 'aftermath';
    case 'dead':
      return 'death';
    case 'extracted':
      return 'extraction';
  }
}

/** May a side screen be opened while the flow is in `phase`? (GDD §10, §11.) */
export function canOpenSide(screen: SideScreen, phase: FlowPhase): boolean {
  switch (screen) {
    case 'settings':
      return true;
    case 'character':
    case 'tree':
      // the build can be inspected anywhere a hero exists, not on the end screens
      return phase !== 'title' && phase !== 'death' && phase !== 'extraction';
    case 'stash':
      return phase === 'village' || phase === 'gate';
    case 'shop':
      // village buildings, and the peddler of a merchant room
      return phase === 'village' || phase === 'room';
  }
}

/**
 * May `screen` be shown for this state? `phase` is the flow phase the app is in (only relevant for side screens
 * and for `title` / `dungeon_select`, which no state forbids). With `simReady` false (Phase 1: the sim is
 * stubbed, no run can exist) dungeon screens only need a hero, so the skeleton can be walked end to end.
 */
export function screenAllowed(screen: ScreenId, state: GameState, phase: FlowPhase, simReady: boolean): boolean {
  if (screen === 'title' || screen === 'settings') return true;
  if (!state.hero) return false;
  if (isSideScreen(screen)) return canOpenSide(screen, phase);
  if (!simReady) return true;
  const resume = phaseOfState(state);
  switch (screen) {
    case 'village':
    case 'dungeon_select':
      return resume === 'village';
    default:
      return phaseOfScreen(screen) === resume;
  }
}

/** Music for a phase; dungeon phases use the dungeon's own track (resolved by the caller). */
export const PHASE_MUSIC = {
  title: 'title',
  village: 'village',
  gate: 'village',
  map: 'dungeon',
  room: 'dungeon',
  battle: 'battle',
  aftermath: 'victory',
  death: 'death',
  extraction: 'victory',
} as const satisfies Record<FlowPhase, string>;
