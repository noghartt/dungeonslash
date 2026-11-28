/**
 * The expedition feed: every RunEvent batch the app emits (`appEvents 'run'`) becomes readable lines, filed
 * under the room the hero is in afterwards. The room screen shows the lines of its room; the map shows the last
 * lines of the walk. Falls back to `room.log` (the sim's narrative) after a reload, when no events were seen.
 */
import { signal } from '@preact/signals';
import { appEvents } from '../../app/game';
import { gameStore } from '../../app/store';
import type { GameState, RunEvent } from '../../sim/types';
import { describeRunEvents } from './feed';
import type { FeedLine } from './feed';

export interface FeedEntry extends FeedLine {
  id: number;
  /** room key (`run|depth|node`) or `map|run|depth` */
  where: string;
}

const MAX = 80;
let next = 1;

export const feed = signal<FeedEntry[]>([]);

export function placeKey(s: GameState): string {
  const r = s.run;
  if (!r) return 'village';
  return r.room ? `${r.id}|${r.depth}|${r.room.nodeId}` : `map|${r.id}|${r.depth}`;
}

export function pushRunEvents(events: readonly RunEvent[], where = placeKey(gameStore.get())): void {
  const lines = describeRunEvents(events);
  if (!lines.length) return;
  const added = lines.map((l) => ({ ...l, id: next++, where }));
  const all = [...feed.peek(), ...added];
  feed.value = all.length > MAX ? all.slice(all.length - MAX) : all;
}

let attached = false;
/** Start listening (idempotent; called by the screens that show the feed). */
export function attachFeed(): void {
  if (attached) return;
  attached = true;
  appEvents.on('run', (events) => pushRunEvents(events));
  // a loaded state or a new game is another story: start the feed afresh
  appEvents.on('loaded', () => {
    feed.value = [];
  });
}

/** Lines for a place, newest last; `room.log` stands in when nothing was recorded there. */
export function linesFor(s: GameState, limit = 12): FeedLine[] {
  const where = placeKey(s);
  const mine = feed.value.filter((e) => e.where === where);
  if (mine.length) return mine.slice(-limit);
  const log = s.run?.room?.log ?? [];
  return describeRunEvents(log.map((l) => ({ type: 'log', text: l.text, tone: l.tone }) as RunEvent)).slice(-limit);
}
