/**
 * Wires the audio director (src/audio/director.ts) to the app: from here on the DIRECTOR is the single owner of
 * music, battle intensity, exploration cues and the error sound. Nothing else in the shell starts music.
 *
 * The director listens on a PRIVATE bus fed from `appEvents`, so that it hears about the game's location rather
 * than about whichever panel is on top:
 *
 *  - location → `musicFor(flowScreen, where)`. Sent with the screen of the current FLOW PHASE (never a side
 *    screen) at attach time, whenever the phase changes (also underneath an open character sheet or settings),
 *    and after a game was created or loaded (same phase, other dungeon). Side screens therefore never change
 *    or lose the music.
 *  - `combat`  → battle intensity only. Combat SFX are NOT played here (`combatSfx: false`): the battle scene
 *                plays `playCues(combatCue(event, combatants))` at the moment it animates each event.
 *  - `run`     → exploration cues (doors, steps, chests, traps, coins…). The controller emits `run` AFTER the
 *                screen change the action caused, so the director's "new location: cancel pending cues" does not
 *                cut the tails of the very batch that caused the move.
 *  - `rejected` → the error sound
 * UI gestures (clicks, hovers, item handling) are played by the components through `uiSound` (ui-sound.ts).
 * All of it goes out through the audio port, so it is silent until the first user gesture and in tests.
 */
import { attachAudio } from '../audio/director';
import type { DirectorEvents } from '../audio/director';
import { createEventBus } from '../core/events';
import { audio } from './audio-port';
import { PHASE_SCREEN } from './flow';
import { appEvents, phase, reportError } from './game';
import { gameStore } from './store';

/** What the director needs to know about where the player is. Read-only view of the current state. */
export function soundSnapshot() {
  const run = gameStore.get().run;
  const room = run?.room ?? null;
  const fight = room?.combat ?? null;
  return {
    ...(run ? { dungeon: run.dungeon } : {}),
    ...(room ? { room: room.type, boss: room.type === 'boss' } : {}),
    ...(fight ? { combat: fight } : {}),
    ...(fight?.outcome ? { outcome: fight.outcome } : {}),
  };
}

/** Attach the director and start the music of the current location. Returns the detach function. */
export function attachSound(): () => void {
  const bus = createEventBus<DirectorEvents>({ onError: reportError });
  const detachDirector = attachAudio(bus, soundSnapshot, audio, { combatSfx: false });
  const locate = (): void => bus.emit('navigate', { screen: PHASE_SCREEN[phase.peek()] });
  const off = [
    appEvents.on('phase', locate),
    appEvents.on('loaded', locate),
    appEvents.on('combat', (events) => bus.emit('combat', events)),
    appEvents.on('run', (events) => bus.emit('run', events)),
    appEvents.on('rejected', (rejection) => bus.emit('rejected', rejection)),
  ];
  locate();
  return () => {
    for (const stop of off) stop();
    detachDirector();
  };
}
