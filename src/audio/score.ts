import type { TrackId } from './ids';
import { abbey } from './abbey';
import { battle, boss } from './combat';
import { ossuary, cathedral } from './crypts';
import { title, village, victory, death } from './hymns';
import type { Note, Part } from './notation';
export type { Note, Patch } from './notation';
export const scores: Record<TrackId, Part> = {
  title: title(),
  village: village(),
  victory: victory(),
  death: death(),
  dungeon_abbey: abbey(),
  dungeon_ossuary: ossuary(),
  dungeon_cathedral: cathedral(),
  battle: battle(),
  boss: boss(),
};
/** Half-open time window; carries ringing voices across the barline, never resets the clock or FX. */
export function events(id: TrackId, from: number, to: number, intensity: number) {
  const s = scores[id],
    spb = 60 / s.bpm,
    period = s.end - s.loop,
    result: { time: number; duration: number; note: Note }[] = [];
  for (
    let pass = Math.max(0, Math.floor((from / spb - s.end) / period) + 1);
    pass * period * spb < to;
    pass++
  )
    for (const note of s.notes) {
      if ((pass && note.beat < s.loop) || note.layer > intensity) continue;
      const time = (pass * period + note.beat + (note.beat % 1 === 0.5 ? s.swing : 0)) * spb;
      if (time >= from && time < to) result.push({ time, duration: note.length * spb, note });
    }
  return result;
}
