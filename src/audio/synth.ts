import type { Note } from './score';
export function random(seed: number) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
}
export const clamp = (n: number, lo = 0, hi = 1) => (Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : lo);
export const gain = (c: BaseAudioContext, n: number, dest: AudioNode) => {
  const g = c.createGain();
  g.gain.value = n;
  g.connect(dest);
  return g;
};
export function filter(c: BaseAudioContext, d: AudioNode, type: BiquadFilterType, hz: number, q = 0.7) {
  const f = c.createBiquadFilter();
  f.type = type;
  f.frequency.value = hz;
  f.Q.value = q;
  f.connect(d);
  return f;
}
const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();
function noiseBuffer(c: BaseAudioContext) {
  let b = noiseCache.get(c);
  if (!b) {
    const rng = random(0xb0ae);
    b = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const a = b.getChannelData(0);
    for (let i = 0; i < a.length; i++) a[i] = rng() * 2 - 1;
    noiseCache.set(c, b);
  }
  return b;
}
export function graph(c: BaseAudioContext) {
  const analyser = c.createAnalyser();
  analyser.connect(c.destination);
  const limit = c.createDynamicsCompressor();
  limit.threshold.value = -10;
  limit.knee.value = 6;
  limit.ratio.value = 12;
  limit.attack.value = 0.004;
  limit.release.value = 0.18;
  limit.connect(analyser);
  const master = gain(c, 0.85, filter(c, limit, 'highpass', 24)),
    music = gain(c, 0.85, master),
    sfx = gain(c, 0.85, master);
  const room = c.createConvolver(),
    ir = c.createBuffer(2, c.sampleRate * 2.2, c.sampleRate),
    rng = random(0xabbe);
  for (let ch = 0; ch < 2; ch++) {
    const a = ir.getChannelData(ch);
    let last = 0;
    for (let i = Math.floor(0.028 * c.sampleRate); i < a.length; i++)
      a[i] = (last = 0.64 * last + 0.36 * (rng() * 2 - 1)) * Math.exp((-6 * i) / a.length);
  }
  room.buffer = ir;
  room.connect(gain(c, 0.22, master));
  music.connect(room);
  sfx.connect(room);
  return { master, music, sfx, analyser };
}
// Each source owns a zero-ended envelope; finished sources are not retained by the sequencer.
export function env(
  c: BaseAudioContext,
  d: AudioNode,
  t: number,
  duration: number,
  amp: number,
  attack: number,
  sustain: number,
  release: number,
) {
  const g = gain(c, 0, d),
    p = g.gain,
    a = Math.min(attack, duration * 0.6);
  p.setValueAtTime(0, t);
  p.linearRampToValueAtTime(amp, t + a);
  p.exponentialRampToValueAtTime(Math.max(0.00001, amp * sustain), t + duration);
  p.exponentialRampToValueAtTime(0.00001, t + duration + release);
  p.linearRampToValueAtTime(0, t + duration + release + 0.002);
  return g;
}
export function tone(
  c: BaseAudioContext,
  d: AudioNode,
  t: number,
  len: number,
  hz: number,
  end: number,
  type: OscillatorType = 'sine',
) {
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(hz, t);
  if (hz !== end) o.frequency.exponentialRampToValueAtTime(end, t + len);
  o.connect(d);
  o.start(t);
  o.stop(t + len + 0.003);
  return o;
}
export function hiss(c: BaseAudioContext, d: AudioNode, t: number, len: number, offset: number) {
  const o = c.createBufferSource();
  o.buffer = noiseBuffer(c);
  o.loop = true;
  o.connect(d);
  o.start(t, offset % 2);
  o.stop(t + len + 0.003);
}
export function grit(c: BaseAudioContext, d: AudioNode) {
  const w = c.createWaveShaper();
  w.curve = Float32Array.from({ length: 257 }, (_, i) => Math.tanh((i / 128 - 1) * 3));
  w.connect(d);
  return w;
}
export function voice(c: BaseAudioContext, d: AudioNode, t: number, len: number, n: Note) {
  const f = 440 * 2 ** ((n.key - 69) / 12),
    v = n.velocity,
    patch = n.patch;
  const partial = (
    ratio: number,
    amp: number,
    wave: OscillatorType,
    attack: number,
    sustain: number,
    release: number,
    out = d,
    end = ratio,
  ) =>
    tone(
      c,
      env(c, out, t, len, amp * v, attack, sustain, release),
      t,
      len + release,
      f * ratio,
      f * end,
      wave,
    );
  switch (patch) {
    case 'organ':
      partial(1, 0.105, 'sine', 0.043, 0.93, 0.16);
      partial(2, 0.05, 'sine', 0.023, 0.91, 0.13);
      partial(3, 0.033, 'sine', 0.066, 0.88, 0.15);
      partial(4.006, 0.023, 'triangle', 0.025, 0.7, 0.14);
      break;
    case 'choir': {
      const a = env(c, d, t, len, 0.095 * v, 0.28, 0.89, 0.36),
        o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      for (const [hz, q, mix] of [
        [680, 3, 1],
        [1120, 5, 0.7],
        [2450, 8, 0.33],
      ])
        o.connect(filter(c, gain(c, mix!, a), 'bandpass', hz!, q!));
      o.start(t);
      o.stop(t + len + 0.362);
      partial(0.997, 0.043, 'triangle', 0.2, 0.8, 0.3);
      break;
    }
    case 'quill':
      partial(1, 0.115, 'triangle', 0.002, 0.085, 0.065);
      partial(2.004, 0.055, 'sawtooth', 0.002, 0.015, 0.025, filter(c, d, 'lowpass', 2800));
      break;
    case 'bell':
    case 'chain':
      for (const [i, r] of [1, 2.41, 3.01, 4.17, 5.43].entries())
        partial(r, 0.12 / (i + 1), 'sine', 0.003, 0.12 / (i + 1), patch === 'bell' ? 0.75 : 0.17);
      break;
    case 'cello':
    case 'viol': {
      const bright = patch === 'viol';
      const o = partial(
        1,
        0.15,
        'sawtooth',
        bright ? 0.09 : 0.055,
        0.8,
        0.16,
        filter(c, d, 'lowpass', bright ? 1950 : 930),
      );
      const vibr = c.createOscillator();
      vibr.frequency.value = bright ? 5.3 : 4.6;
      const depth = c.createGain();
      depth.gain.value = bright ? 9 : 5;
      depth.connect(o.detune);
      vibr.connect(depth);
      vibr.start(t);
      vibr.stop(t + len + 0.163);
      break;
    }
    case 'sub':
      partial(1, 0.115, 'triangle', 0.11, 0.9, 0.14);
      break;
    case 'drum':
      partial(1.8, 0.34, 'sine', 0.004, 0.07, 0.09, d, 0.79);
      partial(2.7, 0.082, 'triangle', 0.002, 0.025, 0.06, d, 1.7);
      break;
    case 'drip':
      partial(1, 0.1, 'sine', 0.002, 0.016, 0.055, d, 1.77);
      break;
    default: {
      const a = env(c, d, t, len, 0.44 * v, 0.45, 0.34, 0.36),
        filt = filter(c, a, 'bandpass', patch === 'wind' ? 310 : 1550, 1.7);
      filt.frequency.exponentialRampToValueAtTime(patch === 'wind' ? 560 : 820, t + len);
      hiss(c, filt, t, len + 0.36, n.beat * 0.19);
    }
  }
}
