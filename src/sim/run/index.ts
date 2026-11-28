/**
 * sim/run — the expedition flow: new game, enter, move, resolve rooms, fights, descend, extract, die
 * (GDD §2, §9, ADR 0007). Owner: sim-world. Rules: docs/systems/world.md.
 *
 * Every action takes the whole `GameState`, mutates it and returns `RunEvent`s for the presentation layer.
 * Flow: `enterDungeon` → [`moveTo` → (`resolveRoom`)* → (`advanceCombat`)* → loot → `leaveRoom`]* → boss →
 * `descend` | `extract` … or `die`; then `returnToVillage` clears the finished run.
 */
export { newGame, loadoutWarnings, type LoadoutWarning } from './new-game';
export {
  enterDungeon,
  moveTo,
  leaveRoom,
  canExtract,
  extractionMethods,
  descend,
  extract,
  die,
  returnToVillage,
  ROOM_XP_PER_DEPTH,
  BOSS_XP_PER_DEPTH,
  STARVATION_HP_PCT,
  STARVATION_STRESS,
  DEATH_PATCH_HP_PCT,
  DEATH_STRESS_CAP,
} from './flow';
export { resolveRoom } from './rooms';
export { advanceCombat, commandCombat } from './fight';
export { useItem } from './use-item';
export { depthDamageScale } from './effects';
export { createBot, botStep, playExpedition, DEFAULT_POLICY, type Bot, type BotPolicy, type BotStep, type ExpeditionResult } from './bot';
export { checkInvariants, jsonProblems } from './invariants';
