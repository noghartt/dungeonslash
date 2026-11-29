import type { EventDef, EventId } from '../../sim/types';
import { ABBEY_EVENTS } from './abbey';
import { CATHEDRAL_EVENTS } from './cathedral';
import { COMMON_EVENTS } from './common';
import { OSSUARY_EVENTS } from './ossuary';

export { OSSUARY_EVENTS } from './ossuary';
export { CATHEDRAL_EVENTS } from './cathedral';
export { COMMON_EVENTS } from './common';
export { ABBEY_EVENTS } from './abbey';
export { FLAG_NEEDS } from './flags';

/** Full registry of text events across all dungeons. */
export const EVENTS: EventDef[] = [...OSSUARY_EVENTS, ...CATHEDRAL_EVENTS, ...COMMON_EVENTS, ...ABBEY_EVENTS];

const EVENT_BY_ID: ReadonlyMap<EventId, EventDef> = new Map(EVENTS.map((event) => [event.id, event]));

/** Look up an event by id; returns undefined if unknown. */
export function findEvent(id: EventId): EventDef | undefined {
  return EVENT_BY_ID.get(id);
}

/** Look up an event by id; throws on unknown ids. */
export function getEvent(id: EventId): EventDef {
  const event = EVENT_BY_ID.get(id);
  if (!event) throw new Error(`Unknown event id: ${id}`);
  return event;
}
