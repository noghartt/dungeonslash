import { MUSIC_TRACKS, type TrackId } from './ids';
export type Patch =
  | 'organ'
  | 'choir'
  | 'quill'
  | 'bell'
  | 'cello'
  | 'viol'
  | 'drum'
  | 'sub'
  | 'drip'
  | 'wind'
  | 'whisper'
  | 'chain';
export interface Note {
  beat: number;
  length: number;
  key: number;
  patch: Patch;
  velocity: number;
  layer: number;
}
interface Part {
  bpm: number;
  swing: number;
  loop: number;
  end: number;
  notes: Note[];
}
// Each row is one four-beat measure: harmonic bass, third, then a cantus in semitones above the tonic.
// Negative space is encoded in the separate rhythms (onset / gate in beats).
interface Manuscript {
  tonic: number;
  tempo: number;
  lead: Patch;
  rows: number[][];
  rhythm: number[][];
}
const pages: Record<TrackId, Manuscript> = {
  title: {
    tonic: 50,
    tempo: 64,
    lead: 'organ',
    rhythm: [
      [0, 1.45],
      [1.5, 0.48],
      [2, 1.9],
    ],
    rows: [
      [0, 3, 12, 13, 7],
      [1, 4, 8, 10, 13],
      [-5, 3, 15, 13, 12],
      [-7, 4, 11, 8, 7],
      [0, 3, 19, 17, 15],
      [-4, 4, 13, 12, 8],
      [-5, 3, 10, 13, 17],
      [-5, 4, 16, 13, 11],
    ],
  },
  village: {
    tonic: 55,
    tempo: 86,
    lead: 'viol',
    rhythm: [
      [0, 0.9],
      [1, 1.4],
      [2.5, 0.48],
      [3, 0.85],
    ],
    rows: [
      [0, 3, 7, 10, 9, 7],
      [-4, 4, 8, 7, 3, 5],
      [-7, 4, 7, 5, 2, 0],
      [-5, 4, 2, 6, 9, 12],
      [0, 3, 15, 14, 10, 7],
      [-2, 4, 5, 10, 9, 5],
      [-4, 4, 3, 8, 7, 3],
      [-5, 4, 2, 6, 2, -1],
    ],
  },
  dungeon_ossuary: {
    tonic: 42,
    tempo: 54,
    lead: 'cello',
    rhythm: [
      [0.5, 1.7],
      [3, 0.65],
    ],
    rows: [
      [0, 3, 7, 8],
      [1, 4, 8, 5],
      [0, 3, 3, 1],
      [-2, 3, 5, 1],
      [0, 3, 0, 7],
      [-5, 3, 8, 12],
      [1, 4, 13, 8],
      [0, 3, 7, 1],
    ],
  },
  dungeon_cathedral: {
    tonic: 48,
    tempo: 69,
    lead: 'choir',
    rhythm: [
      [0, 1.9],
      [2, 0.72],
      [2.75, 1.15],
    ],
    rows: [
      [0, 3, 7, 8, 7],
      [1, 4, 5, 8, 13],
      [-2, 3, 12, 10, 5],
      [0, 3, 7, 3, 0],
      [-5, 3, 10, 12, 15],
      [1, 4, 17, 13, 8],
      [-4, 4, 12, 8, 3],
      [-5, 4, 7, 8, 11],
    ],
  },
  battle: {
    tonic: 50,
    tempo: 146,
    lead: 'cello',
    rhythm: [
      [0, 0.7],
      [0.75, 0.24],
      [1, 0.42],
      [1.5, 0.4],
      [2, 0.9],
      [3, 0.42],
      [3.5, 0.42],
    ],
    rows: [
      [0, 3, 12, 7, 12, 15, 14, 12, 7],
      [-4, 4, 8, 3, 8, 12, 10, 8, 3],
      [-2, 4, 10, 5, 10, 14, 12, 10, 5],
      [-5, 4, 11, 7, 8, 11, 14, 11, 7],
      [0, 3, 19, 12, 15, 19, 17, 15, 12],
      [-5, 3, 17, 10, 14, 17, 15, 14, 10],
      [1, 4, 13, 8, 13, 17, 15, 13, 8],
      [-5, 4, 14, 11, 7, 8, 11, 14, 11],
    ],
  },
  boss: {
    tonic: 43,
    tempo: 116,
    lead: 'organ',
    rhythm: [
      [0, 0.9],
      [1, 0.44],
      [1.5, 0.44],
      [2, 1.42],
      [3.5, 0.44],
    ],
    rows: [
      [0, 3, 12, 7, 8, 15, 13],
      [1, 4, 13, 8, 10, 17, 15],
      [-5, 3, 15, 12, 10, 8, 7],
      [-5, 4, 11, 8, 7, 14, 11],
      [0, 3, 19, 20, 19, 15, 12],
      [-2, 3, 17, 15, 13, 10, 8],
      [1, 4, 17, 13, 8, 13, 12],
      [-5, 4, 14, 11, 8, 7, 11],
    ],
  },
  victory: {
    tonic: 53,
    tempo: 94,
    lead: 'bell',
    rhythm: [
      [0, 0.9],
      [1, 0.44],
      [1.5, 0.44],
      [2, 1.9],
    ],
    rows: [
      [0, 3, 0, 7, 12, 15],
      [-5, 4, 14, 11, 7, 19],
      [0, 4, 16, 14, 12, 7],
      [-5, 3, 10, 12, 15, 17],
      [-4, 4, 15, 12, 8, 7],
      [-5, 4, 14, 11, 8, 7],
    ],
  },
  death: {
    tonic: 46,
    tempo: 49,
    lead: 'viol',
    rhythm: [
      [0, 1.9],
      [2, 1.45],
    ],
    rows: [
      [0, 3, 19, 17],
      [-2, 4, 17, 15],
      [-4, 4, 15, 12],
      [-5, 4, 14, 11],
      [0, 3, 12, 10],
      [-5, 3, 8, 5],
      [1, 4, 5, 1],
      [0, 3, 3, 0],
    ],
  },
};
function arrange(id: TrackId): Part {
  const p = pages[id],
    notes: Note[] = [];
  p.rows.forEach(([root, third, ...melody], bar) => {
    const put = (patch: Patch, beat: number, length: number, interval: number, velocity: number, layer = 0) =>
      notes.push({ patch, beat: bar * 4 + beat, length, key: p.tonic + interval, velocity, layer });
    melody.forEach((key, i) =>
      put(p.lead, p.rhythm[i]![0]!, p.rhythm[i]![1]!, key, (i === 0 ? 0.91 : 0.76) * (bar === 4 ? 1.13 : 1)),
    );
    const r = root!,
      th = third!,
      fight = id === 'battle' || id === 'boss';
    put(id === 'village' ? 'cello' : 'sub', 0, 3.85, r - 12, 0.75);
    if (fight) {
      [0, 0.5, 1.5, 2, 2.5, 3.5].forEach((t, i) =>
        put('quill', t, 0.46, r + [0, 7, 12, 0, 7, th + 12][i]!, 1),
      );
      [0, 1.5, 2, 3, 3.5].forEach((t, i) =>
        put('drum', t, 0.5, r - 12 + (i % 2) * 7, 1 - (i % 2) * 0.2, 0.28),
      );
      put('choir', 0, 2.85, r + th + 12, 0.9, id === 'boss' ? 0 : 0.68);
      put('viol', 3, 0.9, r + 19, 1, 0.68);
    } else if (id === 'village')
      [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5].forEach((t, i) =>
        put('quill', t, 0.65, r + [0, 7, 12, th, 7, th + 12, 12, 7][i]!, i % 2 ? 0.67 : 0.88),
      );
    else if (id === 'dungeon_ossuary') {
      put(bar % 2 ? 'wind' : 'whisper', 0, 3.8, r, 0.55);
      put('drip', 1.65, 0.27, r + 24, 0.7);
      if (bar % 3 === 1) put('chain', 3.44, 0.4, r + 16, 0.8);
    } else {
      put(id === 'death' ? 'cello' : id === 'dungeon_cathedral' ? 'organ' : 'choir', 0.08, 3.6, r + th, 0.82);
      put(id === 'title' ? 'cello' : 'choir', 2, 1.8, r + 7, 0.6);
      if ((id === 'death' || id === 'dungeon_cathedral' || id === 'victory') && bar % 2 === 0)
        put('bell', 0, 2.5, r, 0.94);
    }
  });
  return {
    notes: notes.sort((a, b) => a.beat - b.beat),
    end: p.rows.length * 4,
    loop: id === 'victory' ? 8 : 0,
    bpm: p.tempo,
    swing: id === 'village' ? 0.075 : 0,
  };
}
export const scores = Object.fromEntries(MUSIC_TRACKS.map((id) => [id, arrange(id)])) as Record<
  TrackId,
  Part
>;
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
