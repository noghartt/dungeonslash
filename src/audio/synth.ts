import { cyclicHz, hz } from './loop';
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
  return { master, music, sfx, analyser };
}
const impulses = new WeakMap<BaseAudioContext, AudioBuffer>();
function nave(c: BaseAudioContext) {
  const cached = impulses.get(c);
  if (cached) return cached;
  const ir = c.createBuffer(2, c.sampleRate * 3.85, c.sampleRate),
    rng = random(0xabbe);
  for (let ch = 0; ch < 2; ch++) {
    const a = ir.getChannelData(ch);
    let last = 0;
    for (let i = Math.floor(0.028 * c.sampleRate); i < a.length; i++)
      a[i] = (last = 0.64 * last + 0.36 * (rng() * 2 - 1)) * Math.exp((-6 * i) / a.length);
    // Reflections from the choir stalls, transept and rear gallery precede the diffuse tail.
    for (const [j, ms] of [33, 57, 83, 119, 153].entries())
      a[Math.floor((c.sampleRate * (ms + ch * (2 + j))) / 1000)] = ((j % 2 ? -1 : 1) * 2.8) / (j + 1);
  }
  impulses.set(c, ir);
  return ir;
}
const rooms = new WeakMap<BaseAudioContext, { node: ConvolverNode; return: GainNode }>();
const sends = new WeakMap<AudioNode, { wet: GainNode; inputs: Map<string, GainNode> }>();
export function strip(c: BaseAudioContext, music: GainNode, level: number) {
  let room = rooms.get(c);
  if (!room) {
    const node = c.createConvolver(),
      ret = gain(c, 1, music);
    node.buffer = nave(c);
    node.connect(ret);
    room = { node, return: ret };
    rooms.set(c, room);
  }
  const dry = gain(c, level, music),
    wet = gain(c, level, room.node);
  sends.set(dry, { wet, inputs: new Map() });
  return { dry, wet, room: room.return };
}
export function desk(c: BaseAudioContext, destination: AudioNode, patch: Note['patch']) {
  const desk = sends.get(destination)!;
  let input = desk.inputs.get(patch);
  if (!input) {
    input = gain(c, 1, destination);
    const levels = {
      organ: 0.28,
      choir: 0.47,
      quill: 0.12,
      bell: 0.43,
      cello: 0.18,
      viol: 0.25,
      drum: 0.19,
      sub: 0.035,
      drip: 0.7,
      wind: 0.48,
      whisper: 0.58,
      chain: 0.51,
    };
    input.connect(gain(c, levels[patch], desk.wet));
    desk.inputs.set(patch, input);
  }
  return input;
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
export function patchVoice(
  c: BaseAudioContext,
  d: AudioNode,
  t: number,
  len: number,
  n: Note,
  cyclic = false,
) {
  const tune = cyclic ? cyclicHz : (h: number) => h;
  const f = tune(hz(n.key)),
    v = n.velocity,
    patch = n.patch;
  const breath = (hz: number, length: number, strength: number, q = 0.85) =>
    hiss(
      c,
      filter(c, env(c, d, t, length, v * strength, 0.003, 0.015, 0.014), 'bandpass', hz, q),
      t,
      length + 0.014,
      n.key * 0.03 + n.beat * 0.13,
    );
  const shake = (param: AudioParam, speed: number, depth: number, delay: number) => {
    const o = c.createOscillator(),
      g = c.createGain();
    o.frequency.value = tune(speed);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(depth, t + Math.min(len * 0.65, delay));
    o.connect(g);
    g.connect(param);
    o.start(t);
    o.stop(t + len + 0.4);
  };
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
      env(c, out, t, len, amp * v, attack, cyclic ? 1 : sustain, release),
      t,
      len + release,
      tune(f * ratio),
      tune(f * end),
      wave,
    );
  switch (patch) {
    case 'organ':
      shake(partial(1, 0.105, 'sine', 0.043, 0.93, 0.16).detune, 4.2, 3.2, 0.48);
      breath(f * 4 + 0.01, 0.046, 0.038);
      if (v > 0.87) {
        partial(6, 0.019, 'sine', 0.033, 0.81, 0.14);
        partial(8, 0.014, 'sine', 0.018, 0.75, 0.14);
      }
      partial(2, 0.05, 'sine', 0.023, 0.91, 0.13);
      partial(3, 0.033, 'sine', 0.066, 0.88, 0.15);
      partial(4.006, 0.023, 'triangle', 0.025, 0.7, 0.14);
      break;
    case 'choir': {
      const a = env(c, d, t, len, 0.095 * v, 0.28, cyclic ? 1 : 0.89, 0.36),
        o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      const twin = c.createOscillator();
      twin.type = 'sawtooth';
      twin.frequency.value = tune(f * 0.9965);
      const unison = c.createGain();
      unison.gain.value = 0.55;
      twin.connect(unison);
      twin.start(t);
      twin.stop(t + len + 0.362);
      shake(o.detune, 4.67, 8, 0.44);
      shake(twin.detune, 5.13, 7, 0.52);
      for (const [hz, to, q, mix] of [
        [420, 760, 3, 1],
        [910, 1280, 5, 0.77],
        [2260, 2700, 7, 0.38],
      ]) {
        const band = filter(c, gain(c, mix!, a), 'bandpass', hz!, q!);
        band.frequency.setValueAtTime(hz!, t);
        band.frequency.exponentialRampToValueAtTime(to!, t + (cyclic ? 0.73 : len * 0.68));
        o.connect(band);
        unison.connect(band);
      }
      o.start(t);
      o.stop(t + len + 0.362);
      partial(0.997, 0.043, 'triangle', 0.2, 0.8, 0.3);
      break;
    }
    case 'quill':
      breath(3150, 0.023, 0.18);
      partial(4.014, 0.021, 'sine', 0.001, 0.01, 0.019);
      partial(1, 0.115, 'triangle', 0.002, 0.085, 0.065);
      partial(2.004, 0.055, 'sawtooth', 0.002, 0.015, 0.025, filter(c, d, 'lowpass', 2800));
      break;
    case 'bell':
    case 'chain':
      for (const [i, r] of [1, 2.41, 3.01, 4.17, 5.43, 6.81].entries())
        partial(
          r,
          0.12 / (i + 1),
          'sine',
          0.003,
          0.12 / (i + 1),
          patch === 'bell' ? 2.1 / (1 + i * 0.18) : 0.17,
        );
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
      vibr.frequency.value = tune(bright ? 5.3 : 4.6);
      const depth = c.createGain();
      breath(bright ? 2300 : 1380, Math.min(len, 0.16), 0.072);
      depth.gain.setValueAtTime(0, t);
      depth.gain.linearRampToValueAtTime(bright ? 14 : 9, t + Math.min(len * 0.65, 0.34));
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
      breath(730, 0.083, 0.31);
      partial(3.63, 0.054, 'sine', 0.003, 0.028, 0.08, d, 2.37);
      partial(1.8, 0.34, 'sine', 0.004, 0.07, 0.09, d, 0.79);
      partial(2.7, 0.082, 'triangle', 0.002, 0.025, 0.06, d, 1.7);
      break;
    case 'drip':
      partial(1, 0.1, 'sine', 0.002, 0.016, 0.055, d, 1.77);
      break;
    default: {
      const a = env(c, d, t, len, 0.44 * v, 0.45, 0.34, 0.36),
        filt = filter(c, a, 'bandpass', patch === 'wind' ? 310 : 1550, 1.7);
      filt.frequency.setValueAtTime(patch === 'wind' ? 310 : 1550, t);
      filt.frequency.exponentialRampToValueAtTime(patch === 'wind' ? 560 : 820, t + len);
      hiss(c, filt, t, len + 0.36, n.beat * 0.19);
    }
  }
}
