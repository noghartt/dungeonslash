/**
 * Event lookup over both registries: room events of sim-world (src/data/dungeons/rooms.ts: curios, traps,
 * shrines, rest, treasure, exit, fallback text events) and the text events of content-events (src/data/events).
 */
import type { DungeonId } from '../../data/ids';
import { FALLBACK_EVENTS, ROOM_EVENTS } from '../../data/dungeons';
import type { EventDef, EventId, GameState } from '../types';
import type { Rng } from '../../core/rng';
import { TEXT_EVENTS } from './text-events';

let cache: Map<EventId, EventDef> | null = null;

function index(): Map<EventId, EventDef> {
  if (!cache) {
    cache = new Map();
    for (const e of ROOM_EVENTS) cache.set(e.id, e);
    for (const e of TEXT_EVENTS) cache.set(e.id, e);
  }
  return cache;
}

export function findAnyEvent(id: EventId): EventDef | undefined {
  return index().get(id);
}

export function lookupEvent(id: EventId): EventDef {
  const def = findAnyEvent(id);
  if (!def) throw new Error(`unknown event: ${id}`);
  return def;
}

/** Every event of a kind that may appear here. */
export function eventCandidates(kind: EventDef['kind'], dungeon: DungeonId, depth: number, seen: readonly EventId[] = [], flags: GameState['flags'] = {}): EventDef[] {
  const fits = (e: EventDef): boolean =>
    e.kind === kind &&
    e.weight > 0 &&
    (!e.dungeons || e.dungeons.includes(dungeon)) &&
    (e.minDepth ?? 1) <= depth &&
    !(e.once && seen.includes(e.id)) &&
    (!e.requiresFlag || !!flags[e.requiresFlag]) &&
    (!e.excludesFlag || !flags[e.excludesFlag]);
  const pool = kind === 'event' ? TEXT_EVENTS.filter(fits) : ROOM_EVENTS.filter((e) => fits(e) && !FALLBACK_EVENTS.includes(e));
  if (pool.length > 0) return pool;
  return kind === 'event' ? FALLBACK_EVENTS.filter(fits).concat(FALLBACK_EVENTS.filter((e) => e.kind === 'event' && !fits(e))) : [];
}

/** Weighted pick; null when nothing fits. */
export function pickEvent(kind: EventDef['kind'], dungeon: DungeonId, depth: number, rng: Rng, seen: readonly EventId[] = [], flags: GameState['flags'] = {}): EventDef | null {
  const pool = eventCandidates(kind, dungeon, depth, seen, flags);
  return pool.length > 0 ? rng.weighted(pool, (e) => e.weight) : null;
}
