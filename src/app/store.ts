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
import { BODY_PARTS, HIRELINGS_MAX, HIRELING_MAX_LEVEL, HIRELING_STRESS_MAX, isDungeonId, isHirelingClassId, isOriginId } from '../data/ids';
import { emptyGameState } from '../sim/defaults';
import { GAME_STATE_VERSION, HERO_COMBATANT_ID } from '../sim/types';
import { hirelingPartMax } from '../sim/party';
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

  // post-MVP hirelings (ADR 0030): every company field is optional (a save from before them has none); what is
  // there must be whole — the sim does arithmetic on it (XP, part HP, stress) and the screens dereference it.
  const party = s['party'];
  // A dead hireling is in the company only as the fight being fought mirrors them (they leave it when it ends):
  // the fallen of the saved fight, by id. Never in the village, on the roster, or between rooms.
  const room = isObject(s['run']) ? s['run']['room'] : undefined;
  const fight = isObject(room) && room['phase'] === 'combat' && isObject(room['combat']) ? room['combat']['combatants'] : undefined;
  const fallen = new Set<string>();
  if (Array.isArray(fight)) for (const c of fight) if (isObject(c) && c['kind'] === 'hireling' && c['alive'] === false && typeof c['id'] === 'string') fallen.add(c['id']);
  if (party !== undefined) problems.push(...partyProblems(party, fallen));
  if (isObject(v) && v['roster'] !== undefined) {
    const roster = v['roster'];
    if (!isObject(roster) || !isWhole(roster['rolledAt']) || !Array.isArray(roster['offers'])) problems.push('village.roster malformed');
    else {
      const seen = new Set<string>(isObject(party) && Array.isArray(party['members']) ? party['members'].flatMap((m) => (isObject(m) && typeof m['id'] === 'string' ? [m['id']] : [])) : []);
      roster['offers'].forEach((o, i) => {
        const why = hirelingProblem(o);
        if (why) problems.push(`village.roster.offers[${i}]: ${why}`);
        else if (seen.has((o as { id: string }).id)) problems.push(`village.roster.offers[${i}]: id "${(o as { id: string }).id}" is taken`);
        else seen.add((o as { id: string }).id);
      });
    }
  }
  if (isObject(last) && last['company'] !== undefined) problems.push(...fateProblems(last['company'], 'lastRun.company'));
  if (isObject(s['run']) && s['run']['fallen'] !== undefined) problems.push(...fateProblems(s['run']['fallen'], 'run.fallen'));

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

// --- post-MVP hirelings (ADR 0030): the company in a save ----------------------------------------------------------

const isWhole = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;
const PART_CONDITIONS: readonly unknown[] = ['ok', 'mangled', 'severed'];
const COMPANY_FATES: readonly unknown[] = ['returned', 'dead', 'deserted', 'escaped', 'lost'];

/** Why a value is not a `Hireling` the sim and the screens can work with, or null. */
function hirelingProblem(x: unknown, fallen?: ReadonlySet<string>): string | null {
  if (!isObject(x)) return 'not a hireling';
  if (typeof x['id'] !== 'string' || x['id'] === '') return 'id missing';
  if (x['id'] === HERO_COMBATANT_ID) return 'id is the hero\'s';
  if (typeof x['classId'] !== 'string' || !isHirelingClassId(x['classId'])) return `class "${String(x['classId'])}" is not a hireling class`;
  if (typeof x['name'] !== 'string' || x['name'] === '') return 'name missing';
  if (!isWhole(x['level']) || x['level'] < 1 || x['level'] > HIRELING_MAX_LEVEL) return `level ${String(x['level'])}`;
  for (const key of ['xp', 'expeditions', 'kills']) if (!isWhole(x[key])) return `${key} ${String(x[key])}`;
  if (!isWhole(x['stress']) || x['stress'] > HIRELING_STRESS_MAX) return `stress ${String(x['stress'])}`;
  const parts = x['parts'];
  if (!isObject(parts)) return 'parts missing';
  // what the sim itself keeps true of a hireling (sim/run/invariants.ts): a part holds at most what the class and
  // level give it, a ruined part holds nothing, and nobody listed is a corpse — except `fallen`, the hirelings the
  // saved fight itself holds dead (members only; a roster offer is never one of them).
  const max = hirelingPartMax({ classId: x['classId'], level: x['level'] });
  for (const part of BODY_PARTS) {
    const p = parts[part];
    if (!isObject(p) || !isWhole(p['hp']) || !PART_CONDITIONS.includes(p['condition'])) return `part ${part} malformed`;
    if (p['hp'] > max[part]) return `part ${part} holds ${p['hp']} HP of ${max[part]}`;
    if (p['condition'] !== 'ok' && p['hp'] !== 0) return `part ${part} is ${String(p['condition'])} with ${p['hp']} HP`;
    if (!fallen?.has(x['id']) && (part === 'head' || part === 'torso') && (p['condition'] !== 'ok' || p['hp'] === 0)) return `${part} ${p['condition'] !== 'ok' ? String(p['condition']) : 'at 0 HP'} on the living`;
  }
  return null;
}

/** `GameState.party`: at most HIRELINGS_MAX sound hirelings with ids of their own, and a formation that is exactly them and the hero. */
function partyProblems(party: unknown, fallen: ReadonlySet<string>): string[] {
  if (!isObject(party) || !Array.isArray(party['members']) || !Array.isArray(party['order'])) return ['party malformed'];
  const out: string[] = [];
  const members = party['members'];
  if (members.length > HIRELINGS_MAX) out.push(`party of ${members.length} hirelings (at most ${HIRELINGS_MAX})`);
  const ids = new Set<string>();
  members.forEach((m, i) => {
    const why = hirelingProblem(m, fallen);
    if (why) out.push(`party.members[${i}]: ${why}`);
    else if (ids.has((m as { id: string }).id)) out.push(`party.members[${i}]: id "${(m as { id: string }).id}" twice`);
    else ids.add((m as { id: string }).id);
  });
  const seen = new Set<unknown>();
  for (const id of party['order']) {
    if (typeof id !== 'string' || (id !== HERO_COMBATANT_ID && !ids.has(id))) out.push(`party.order names "${String(id)}", who is not in the company`);
    else if (seen.has(id)) out.push(`party.order names "${id}" twice`);
    seen.add(id);
  }
  // exactly the hero and every member, once each: ranks are read off this list
  if (!seen.has(HERO_COMBATANT_ID)) out.push('party.order does not name the hero');
  for (const id of ids) if (!seen.has(id)) out.push(`party.order does not name "${id}"`);
  return out;
}

/** A list of `CompanyFate` records (the end screens print every field). */
function fateProblems(list: unknown, where: string): string[] {
  if (!Array.isArray(list)) return [`${where} malformed`];
  const out: string[] = [];
  list.forEach((f, i) => {
    if (!isObject(f) || typeof f['name'] !== 'string' || typeof f['classId'] !== 'string' || !isHirelingClassId(f['classId']) || !isWhole(f['level']) || !COMPANY_FATES.includes(f['fate'])) out.push(`${where}[${i}] malformed`);
  });
  return out;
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
