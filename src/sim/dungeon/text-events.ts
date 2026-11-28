/** Bridge to the text-event registry of content-events (src/data/events). */
import { EVENTS } from '../../data/events';
import type { EventDef } from '../types';

export const TEXT_EVENTS: readonly EventDef[] = EVENTS;
