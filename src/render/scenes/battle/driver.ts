/**
 * How the battle asks the sim for the next action and hands it player commands.
 *
 * The real path is the controller: `game.advanceCombat()` / `game.commandCombat()` (sim/run applies the result of
 * a finished fight: XP, loot, death, retreat). While sim/run is still a stub in a checkout those throw "not
 * implemented"; the fallback then drives sim/combat directly on `run.room.combat` in one store transaction and
 * moves the room on by hand when the fight ends, so the scene, the HUD and the e2e scenarios work before the
 * expedition flow lands. The fallback never runs once sim/run is real.
 *
 * Either way the events reach the session through `appEvents 'combat'`, like every other listener's.
 */
import { appEvents, game } from '../../../app/game';
import { isNotImplemented } from '../../../core/errors';
import { seedRng } from '../../../core/rng';
import { command, isOver, next } from '../../../sim/combat';
import type { CombatCommand, CombatEvent, GameState } from '../../../sim/types';

let stubbed = false;

/** Leave the fight by hand (fallback only): what sim/run does, reduced to "the flow can move on". */
function leaveFight(s: GameState): void {
  const run = s.run;
  const room = run?.room;
  const combat = room?.combat;
  if (!run || !room || !combat) return;
  run.light = Math.max(0, Math.min(100, Math.round(combat.light)));
  const outcome = combat.outcome;
  if (outcome === 'fled') {
    run.room = null;
    run.status = 'map';
  } else if (outcome === 'defeat') {
    run.status = 'dead';
  } else {
    room.combat = null;
    room.phase = 'done';
  }
}

function advanceDirect(): void {
  let events: CombatEvent[] = [];
  game.act((s) => {
    const combat = s.run?.room?.combat;
    if (!combat || !s.hero) return;
    events = isOver(combat) ? [] : next(combat, s.hero, { rng: seedRng(combat.context.seed), ids: s.ids });
    if (isOver(combat)) leaveFight(s);
  }, 'advanceCombat');
  if (events.length) appEvents.emit('combat', events);
}

/** Resolve the next action of the room's fight. Its events arrive on `appEvents 'combat'`. */
export function advanceFight(): void {
  if (!stubbed) {
    try {
      game.advanceCombat();
      return;
    } catch (error) {
      if (!isNotImplemented(error)) throw error;
      stubbed = true;
    }
  }
  advanceDirect();
}

/** Queue a player command. Returns its `commandQueued` / `commandRejected` events (also emitted on the bus). */
export function commandFight(cmd: CombatCommand): CombatEvent[] {
  if (!stubbed) {
    try {
      return game.commandCombat(cmd);
    } catch (error) {
      if (!isNotImplemented(error)) throw error;
      stubbed = true;
    }
  }
  let events: CombatEvent[] = [];
  game.act((s) => {
    const combat = s.run?.room?.combat;
    if (combat && s.hero) events = command(combat, s.hero, cmd);
  }, 'commandCombat');
  if (events.length) appEvents.emit('combat', events);
  return events;
}
