import { gain } from './synth';
interface Slot {
  amp: GainNode;
  pan: StereoPannerNode;
  source?: AudioBufferSourceNode;
  end: number;
  start: number;
  priority: number;
}
// One-time nodes for a bounded output rack; a burst of 36 simultaneous hits doesn't
// allocate 36 panners, gains or voices. Steal quieter/older tails only.
const racks = new WeakMap<AudioNode, Slot[]>();
export function strike(
  c: BaseAudioContext,
  bus: AudioNode,
  b: AudioBuffer,
  volume: number,
  pitch: number,
  pan: number,
  at = c.currentTime,
) {
  let slots = racks.get(bus);
  if (!slots) {
    slots = [];
    racks.set(bus, slots);
  }
  let slot = slots.find((s) => s.end <= at);
  if (!slot && slots.length < 16) {
    const p = c.createStereoPanner();
    p.connect(bus);
    slot = { amp: gain(c, 1, p), pan: p, end: 0, start: 0, priority: 0 };
    slots.push(slot);
  }
  let start = at;
  if (!slot) {
    slot = slots.reduce((best, s) => (score(s, at) < score(best, at) ? s : best));
    if (score(slot, at) >= volume * 0.93) return;
    start += 0.004;
    slot.amp.gain.cancelScheduledValues(at);
    slot.amp.gain.setTargetAtTime(0.00001, at, 0.0007);
    slot.source?.stop(start);
  }
  slot.start = start;
  slot.end = start + b.duration / pitch;
  slot.priority = volume;
  slot.pan.pan.setValueAtTime(pan, start);
  slot.amp.gain.setValueAtTime(volume, start);
  const s = c.createBufferSource();
  s.playbackRate.value = pitch;
  s.buffer = b;
  s.connect(slot.amp);
  s.start(start);
  slot.source = s;
}
function score(s: Slot, t: number) {
  return s.priority * Math.max(0, Math.min(1, (s.end - t) / Math.max(0.001, s.end - s.start)));
}
