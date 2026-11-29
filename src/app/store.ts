/**
 * The game store: the single `GameState` of the session (ARCHITECTURE "Rules between layers") plus its save.
 *
 * UI reads: `state.value` (or the narrower `hero`, `run`, `village` signals) inside components.
 * UI writes: never directly — call a sim action through `game.act(...)` / the flow actions in src/app/game.ts.
 * Every commit produces a new object graph (see src/core/store.ts): keep ids, not object references.
 */
import { createSaveManager } from '../core/save';
import type { KeyValueStorage, SaveManager } from '../core/save';
import { createStore } from '../core/store';
import { BODY_PARTS, isDungeonId, isHirelingClassId, isOriginId } from '../data/ids';
import { emptyGameState } from '../sim/defaults';
import { GAME_STATE_VERSION } from '../sim/types';
import { marketProblems } from '../sim/village/market';
import type { GameState, RoomPhase, RunState } from '../sim/types';

export const gameStore = createStore<GameState>(emptyGameState());

/** The whole state. */
export const state = gameStore.signal;
/** Null until a game exists. */
export const hero = gameStore.select((s) => s.hero);
/** Null in the village. */
export const run = gameStore.select((s) => s.run);
export const village = gameStore.select((s) => s.village);
/** The fight in progress, if any. */
export const combat = gameStore.select((s) => s.run?.room?.combat ?? null);

export const GAME_SAVE_KEY = 'ds.save';

const RUN_STATUSES = ['map', 'room', 'aftermath', 'dead', 'extracted'] as const satisfies readonly RunState['status'][];
const ROOM_PHASES = ['prompt', 'combat', 'loot', 'done'] as const satisfies readonly RoomPhase[];

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isGrid = (value: unknown): boolean => isObject(value) && isCount(value['w']) && isCount(value['h']) && Array.isArray(value['items']);

/**
 * Structural check of a state coming from outside (a save, `__ds.loadState`, an import): everything the SHELL
 * dereferences to pick and draw a screen must be there and canonical (ids from src/data/ids.ts), so a damaged
 * save is refused and quarantined instead of crashing a screen on every render. Rule-level validation (grids
 * without overlap, body invariants…) is the sim's business.
 */
export function validateGameState(data: unknown): string[] {
  if (!isObject(data)) return ['save is not an object'];
  const problems: string[] = [];
  const s = data;
  if (s['version'] !== GAME_STATE_VERSION) problems.push(`version is ${String(s['version'])}, expected ${GAME_STATE_VERSION}`);
  if (!isCount(s['seed'])) problems.push('seed missing');
  if (!isObject(s['ids']) || !isCount(s['ids']['next'])) problems.push('ids missing');
  if (!isObject(s['meta'])) problems.push('meta missing');
  if (!isObject(s['flags'])) problems.push('flags missing');
  // post-MVP permadeath (ADR 0028): optional, missing = standard
  if (s['mode'] !== undefined && s['mode'] !== 'standard' && s['mode'] !== 'permadeath') problems.push(`mode "${String(s['mode'])}" is not a game mode`);
  if (s['huntId'] !== undefined && typeof s['huntId'] !== 'string') problems.push('huntId malformed');
  const last = s['lastRun'];
  if (last !== null) {
    if (!isObject(last)) problems.push('lastRun malformed');
    else {
      if (last['outcome'] !== 'extracted' && last['outcome'] !== 'dead') problems.push(`lastRun.outcome "${String(last['outcome'])}" is not an outcome`);
      if (typeof last['dungeon'] !== 'string' || !isDungeonId(last['dungeon'])) problems.push('lastRun.dungeon is not a dungeon');
      for (const key of ['depth', 'gold', 'itemsValue', 'levelsGained']) if (!isCount(last[key])) problems.push(`lastRun.${key} missing`);
      if (!isObject(last['counters'])) problems.push('lastRun.counters missing');
      for (const key of ['traumasGained', 'wounds']) if (!Array.isArray(last[key])) problems.push(`lastRun.${key} missing`);
      if (last['conditions'] !== undefined && !Array.isArray(last['conditions'])) problems.push('lastRun.conditions malformed');
      const items = last['items'];
      if (!Array.isArray(items) || !items.every((i) => isObject(i) && typeof i['baseId'] === 'string' && isCount(i['count']))) problems.push('lastRun.items malformed');
    }
  }

  const v = s['village'];
  if (!isObject(v)) problems.push('village missing');
  else {
    if (!isCount(v['gold'])) problems.push('village.gold missing');
    if (!isGrid(v['stash'])) problems.push('village.stash missing');
    if (!isObject(v['shops'])) problems.push('village.shops missing');
    // no upper check against DEBT_CAP: a save from before the cap may owe more; the sim clamps when it next settles
    if (v['debt'] !== undefined && (!isCount(v['debt']) || v['debt'] < 0)) problems.push('village.debt malformed');
    // --- post-MVP flea market (ADR 0032): optional; every shape the sim and UI read (sim/village marketProblems) ---
    problems.push(...marketProblems(v['market']));
  }

  // post-MVP hirelings (ADR 0030): optional; when present, what the screens dereference must be there
  const isHireling = (x: unknown): boolean => isObject(x) && typeof x['id'] === 'string' && typeof x['classId'] === 'string' && isHirelingClassId(x['classId']) && typeof x['name'] === 'string' && isCount(x['level']) && isCount(x['stress']) && isObject(x['parts']) && BODY_PARTS.every((p) => isObject((x['parts'] as Record<string, unknown>)[p]));
  const party = s['party'];
  if (party !== undefined && (!isObject(party) || !Array.isArray(party['members']) || !Array.isArray(party['order']) || !party['members'].every(isHireling))) problems.push('party malformed');
  if (isObject(v) && v['roster'] !== undefined) {
    const roster = v['roster'];
    if (!isObject(roster) || !isCount(roster['rolledAt']) || !Array.isArray(roster['offers']) || !roster['offers'].every(isHireling)) problems.push('village.roster malformed');
  }

  const h = s['hero'];
  if (h !== null) {
    if (!isObject(h)) problems.push('hero malformed');
    else {
      if (typeof h['name'] !== 'string') problems.push('hero.name missing');
      if (typeof h['origin'] !== 'string' || !isOriginId(h['origin'])) problems.push(`hero.origin "${String(h['origin'])}" is not an origin`);
      if (!isCount(h['level']) || !isCount(h['xp']) || !isCount(h['skillPoints'])) problems.push('hero level / xp / skillPoints missing');
      if (!isObject(h['tree']) || !Array.isArray(h['tree']['allocated'])) problems.push('hero.tree missing');
      const body = h['body'];
      if (!isObject(body) || !isObject(body['parts']) || !isObject(body['eyes']) || !Array.isArray(body['wounds'])) problems.push('hero.body malformed');
      else {
        for (const part of BODY_PARTS) {
          const p = body['parts'][part];
          if (!isObject(p) || !isCount(p['hp'])) problems.push(`hero.body.parts.${part} missing`);
        }
      }
      const mind = h['mind'];
      if (!isObject(mind) || !isCount(mind['stress']) || !Array.isArray(mind['traumas'])) problems.push('hero.mind malformed');
      const inv = h['inventory'];
      if (!isObject(inv) || !isObject(inv['equipment']) || !isGrid(inv['pockets']) || !Array.isArray(inv['scrolls'])) problems.push('hero.inventory malformed');
      if (!Array.isArray(h['tactics']) || !Array.isArray(h['statuses'])) problems.push('hero.tactics / statuses missing');
    }
  }

  const r = s['run'];
  if (r !== null) {
    if (!isObject(r)) problems.push('run malformed');
    else {
      if (h === null) problems.push('run without a hero');
      if (!(RUN_STATUSES as readonly unknown[]).includes(r['status'])) problems.push(`run.status "${String(r['status'])}" is not a run status`);
      if (typeof r['dungeon'] !== 'string' || !isDungeonId(r['dungeon'])) problems.push(`run.dungeon "${String(r['dungeon'])}" is not a dungeon`);
      if (!isCount(r['depth']) || !isCount(r['light'])) problems.push('run.depth / light missing');
      if (!isObject(r['map']) || !Array.isArray(r['map']['nodes'])) problems.push('run.map malformed');
      const room = r['room'];
      if (room !== null) {
        if (!isObject(room) || !(ROOM_PHASES as readonly unknown[]).includes(room['phase']) || typeof room['type'] !== 'string') problems.push('run.room malformed');
        else {
          if (room['phase'] === 'combat' && !isObject(room['combat'])) problems.push('run.room is in combat without a fight');
          const prompt = room['prompt'];
          if (prompt !== null && (!isObject(prompt) || typeof prompt['text'] !== 'string' || !Array.isArray(prompt['choices']))) problems.push('run.room.prompt malformed');
          else if (isObject(prompt) && prompt['notes'] !== undefined && !Array.isArray(prompt['notes'])) problems.push('run.room.prompt.notes malformed');
          if (room['loot'] !== null && !isGrid(room['loot'])) problems.push('run.room.loot malformed');
        }
      }
      if (r['status'] === 'room' && room === null) problems.push('run.status is "room" without a room');
    }
  }
  return problems;
}

/**
 * Save migrations: entry N upgrades a save of version N to N + 1. Add one whenever GAME_STATE_VERSION is bumped.
 * The envelope carries the version; migrations set `data.version` themselves.
 */
export const GAME_MIGRATIONS: Record<number, (data: unknown) => unknown> = {};

export function createGameSave(storage?: KeyValueStorage): SaveManager<GameState> {
  return createSaveManager<GameState>({
    key: GAME_SAVE_KEY,
    version: GAME_STATE_VERSION,
    migrations: GAME_MIGRATIONS,
    validate: validateGameState,
    ...(storage ? { storage } : {}),
  });
}
