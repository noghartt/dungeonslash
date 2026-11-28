import type { Note, Patch } from './score';
import { hz, cyclicHz, loopStart, loopEnd, splice } from './loop';
import { desk, gain, patchVoice } from './synth';
// Print the expensive ranks once, not their performance: timing, registration, dynamics,
// note-off and sends remain live. Nearest multisample is never more than a minor third away.
const ranks = ['organ', 'organ:T', 'choir', 'viol', 'cello', 'quill', 'drum', 'bell', 'chain'] as const;
type Rank = (typeof ranks)[number];
const bank = new Map<string, AudioBuffer>();
let pending: Promise<void> | undefined;
const rate = 32000,
  stride = 2.5,
  low = 24,
  high = 84;
const sustained = (p: string) => ['organ', 'organ:T', 'choir', 'viol', 'cello'].includes(p);
async function print(rank: Rank) {
  const patch = (rank === 'organ:T' ? 'organ' : rank) as Patch,
    sus = sustained(rank),
    gate = sus ? 1.92 : rank === 'bell' ? 1.25 : rank === 'chain' ? 0.29 : rank === 'drum' ? 0.29 : 0.53;
  const dur = rank === 'bell' ? 3.5 : stride,
    count = (high - low) / 6 + 1,
    c = new OfflineAudioContext(1, Math.ceil(count * dur * rate), rate);
  for (let i = 0; i < count; i++)
    patchVoice(
      c,
      c.destination,
      i * dur,
      gate,
      {
        beat: i,
        patch,
        key: low + 6 * i,
        velocity: rank === 'organ' ? 0.8 : 1,
        layer: 0,
        length: 1,
      },
      sus,
    );
  const data = (await c.startRendering()).getChannelData(0);
  for (let i = 0; i < count; i++) {
    const size = Math.floor(rate * (sus ? 1.8 : rank === 'bell' ? 3.4 : rank === 'quill' ? 0.65 : 0.57));
    const b = c.createBuffer(1, size, rate),
      a = b.getChannelData(0);
    a.set(data.subarray(i * dur * rate, i * dur * rate + size));
    // End of loop crosses to the same phase of the beginning with an 80 ms splice.
    if (sus) {
      const last = Math.round(loopEnd * rate),
        first = Math.round(loopStart * rate),
        fade = 0.08 * rate;
      for (let j = 0; j < fade; j++) {
        const k = j / fade;
        a[last - fade + j] = splice(a[last - fade + j]!, a[first - fade + j]!, k);
      }
    }
    bank.set(`${rank}/${low + 6 * i}`, b);
  }
}
export function prepareRanks() {
  return (pending ??= (async () => {
    for (const rank of ranks) await print(rank);
  })().catch((e) => {
    pending = undefined;
    throw e;
  }));
}
// Bound each transport independently, including releases. With at most two transports this
// admits at most 48 voices through a crossfade; weak keys discard a finished offline desk.
const reservations = new WeakMap<AudioNode, number[]>();
export function voice(c: BaseAudioContext, strip: AudioNode, t: number, len: number, n: Note) {
  const rank = n.patch === 'organ' && n.velocity > 0.87 ? 'organ:T' : n.patch,
    key = Math.max(low, Math.min(high, low + 6 * Math.round((n.key - low) / 6))),
    b = bank.get(`${rank}/${key}`),
    sus = sustained(rank);
  const release =
    n.patch === 'choir'
      ? 0.36
      : n.patch === 'bell'
        ? 1.1
        : n.patch === 'drip'
          ? 0.055
          : n.patch === 'wind' || n.patch === 'whisper'
            ? 0.36
            : 0.15;
  const free = reservations.get(strip) ?? [];
  let slot = free.findIndex((end) => end <= t);
  if (slot < 0) {
    if (free.length >= 24) return;
    slot = free.length;
  }
  free[slot] = t + len + release;
  reservations.set(strip, free);
  const d = desk(c, strip, n.patch);
  if (!b) {
    patchVoice(c, d, t, len, n);
    return;
  }
  const s = c.createBufferSource(),
    v = n.velocity / (rank === 'organ' ? 0.8 : 1),
    g = gain(c, v, d);
  s.buffer = b;
  s.playbackRate.value = hz(n.key) / (sus ? cyclicHz(hz(key)) : hz(key));
  s.connect(g);
  if (sus) {
    s.loop = true;
    s.loopStart = loopStart;
    s.loopEnd = loopEnd;
    g.gain.setValueAtTime(v, t);
    g.gain.exponentialRampToValueAtTime(
      v * (n.patch === 'organ' ? 0.91 : n.patch === 'choir' ? 0.89 : 0.8),
      t + len,
    );
  } else g.gain.setValueAtTime(v, t + len);
  g.gain.exponentialRampToValueAtTime(0.00001, t + len + release);
  s.start(t);
  s.stop(t + len + release + 0.003);
}
