/**
 * How the battle asks the sim for the next action and hands it the player's orders: through the game controller
 * (`game.advanceCombat()` / `game.commandCombat()`), which runs sim/run in one store transaction — sim/run steps
 * sim/combat and, with the fight's last action, applies its result to the expedition (XP, loot, death, retreat).
 * The events reach the session through `appEvents 'combat'`, like every other listener's.
 */
import { game } from '../../../app/game';
import type { CombatCommand, CombatEvent } from '../../../sim/types';

/** Resolve the next action of the room's fight. Its events arrive on `appEvents 'combat'`. */
export function advanceFight(): void {
  game.advanceCombat();
}

/** Queue a player command. Returns its `commandQueued` / `commandRejected` events (also emitted on the bus). */
export function commandFight(cmd: CombatCommand): CombatEvent[] {
  return game.commandCombat(cmd);
}
