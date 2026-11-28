/**
 * Wires the audio director (src/audio/director.ts) to the app: from here on the DIRECTOR is the single owner of
 * music, battle intensity, exploration cues and the error sound. Nothing else in the shell starts music.
 *
 *  - `navigate`  → `musicFor(screen, where)` picks the track (null on overlays keeps the current one)
 *  - `combat`    → battle intensity only. Combat SFX are NOT played here (`combatSfx: false`): the battle scene
 *                  plays `playCues(combatCue(event, combatants))` at the moment it animates each event.
 *  - `run`       → exploration cues (doors, steps, chests, traps, coins…)
 *  - `rejected`  → the error sound
 * UI gestures (clicks, hovers, item handling) are played by the components through `uiSound` (ui-sound.ts).
 * All of it goes out through the audio port, so it is silent until the first user gesture and in tests.
 */
import { attachAudio } from '../audio/director';
import { audio } from './audio-port';
import { appEvents } from './game';
import { route } from './router';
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

/** Attach the director to `appEvents` and start the music of the current screen. Returns the detach function. */
export function attachSound(): () => void {
  const detach = attachAudio(appEvents, soundSnapshot, audio, { combatSfx: false });
  // the director listens to navigation; the screen we are already on never "navigated"
  appEvents.emit('navigate', route.peek());
  return detach;
}
