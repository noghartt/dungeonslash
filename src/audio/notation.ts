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
export interface Section {
  name: string;
  bar: number;
}
export interface Part {
  bpm: number;
  swing: number;
  loop: number;
  end: number;
  notes: Note[];
  sections: Section[];
}
// The Gravedigger's seal: a rising semitone, a falling tritone, a dying minor third.
export const SEAL = '12:1.5 13:.5 7:1 3:1';
/** Intervals in semitones above the local tonic, durations in quarter beats; '_' breathes. */
export function scribe(
  tonic: number,
  bpm: number,
  beats: number,
  sections: string[],
  barsPerSection: number,
  loop = 0,
  swing = 0,
) {
  const part: Part = {
    bpm,
    swing,
    loop,
    end: sections.length * barsPerSection * beats,
    notes: [],
    sections: sections.map((name, i) => ({ name, bar: i * barsPerSection })),
  };
  function note(
    patch: Patch,
    bar: number,
    offset: number,
    length: number,
    key: number,
    velocity: number,
    layer = 0,
  ) {
    part.notes.push({ patch, beat: bar * beats + offset, length, key: tonic + key, velocity, layer });
  }
  function line(
    patch: Patch,
    bar: number,
    pattern: string,
    transpose = 0,
    velocity = 0.82,
    layer = 0,
    offset = 0,
  ) {
    let time = offset;
    for (const token of pattern.split(' ')) {
      const [pitch, l] = token.split(':'),
        length = Number(l ?? 1);
      if (pitch !== '_')
        note(
          patch,
          bar,
          time,
          length * 0.93,
          Number(pitch) + transpose,
          velocity * (time % beats === 0 ? 1 : 0.89),
          layer,
        );
      time += length;
    }
  }
  function chord(
    patch: Patch,
    bar: number,
    offset: number,
    gate: number,
    keys: number[],
    v: number,
    layer = 0,
  ) {
    keys.forEach((k, i) => note(patch, bar, offset + i * 0.017, gate, k, v * (1 - i * 0.07), layer));
  }
  function finish() {
    part.notes.sort((a, b) => a.beat - b.beat);
    return part;
  }
  return { part, note, line, chord, finish };
}
export const roots = (s: string) => s.split(' ').map(Number);
export function third(r: number) {
  return [0, 5, -7].includes(r) ? 3 : 4;
}
export function die(seed: number) {
  return () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
}
