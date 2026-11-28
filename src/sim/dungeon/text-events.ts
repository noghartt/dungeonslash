/**
 * Bridge to the text-event registry of content-events (src/data/events). Until that registry lands this is empty
 * and event rooms use the fallback events of src/data/dungeons/rooms.ts.
 */
import type { EventDef } from '../types';

export const TEXT_EVENTS: readonly EventDef[] = [];
