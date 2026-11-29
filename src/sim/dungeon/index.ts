/**
 * sim/dungeon — level map generation (layered DAG), rooms, encounters, light bands (GDD §9).
 * Owner: sim-world. Rules and tables: docs/systems/world.md.
 *
 * Content: src/data/dungeons (getDungeon, room events), src/data/events (text events), src/data/enemies (encounters).
 * Everything here is seeded: the same (dungeon, depth, seed) gives the same map and the same rooms.
 */
export { generateLevel, validateLevel, getNode, findNode, availableMoves, revealAhead, nodeId, rowsForDepth, floodChance } from './level';
export { lightBand, lightEffects, LIGHT_BAND_EFFECTS, type LightBandEffects } from './light';
export { rollEncounter, ambushChance, surpriseChance, groupSize, type EncounterKind } from './encounter';
export {
  generateRoom,
  roomPrompt,
  roomSeed,
  choiceFromDef,
  requirementProblem,
  isInternalChoice,
  trapDetectCheck,
  mimicChance,
  lockedChance,
} from './rooms';
export { checkChance, checkScore, heroStats, effectiveLight, CHECK_MIN, CHECK_MAX } from './checks';
export { lookupEvent, findAnyEvent, pickEvent, eventCandidates } from './events';
export { creatureName, encounterTable, findEncounterDef } from './enemy-data';
