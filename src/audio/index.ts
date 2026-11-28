import { MUSIC_TRACKS, SFX_IDS, type TrackId, type SfxId } from './ids';
import { events } from './score';
import { clamp, gain, graph, random, voice } from './synth';
import { sample } from './foley';
export { MUSIC_TRACKS, SFX_IDS, type TrackId, type SfxId };
type Bus = 'master' | 'music' | 'sfx';
let live: AudioContext | undefined,
  mix: ReturnType<typeof graph> | undefined,
  boot: Promise<void> | undefined,
  intensity = 0.5;
const buffers = new Map<SfxId, AudioBuffer>(),
  vary = random(0xc0ffee);
interface Transport {
  id: TrackId;
  strip: GainNode;
  origin: number;
  cursor: number;
  retireAt?: number;
  timer: ReturnType<typeof setInterval>;
}
let active: Transport | undefined;
const transports = new Set<Transport>();
function schedule(
  c: BaseAudioContext,
  strip: GainNode,
  id: TrackId,
  from: number,
  to: number,
  origin: number,
  level: number,
) {
  for (const e of events(id, from, to, level)) voice(c, strip, origin + e.time, e.duration, e.note);
}
function release(seconds: number) {
  if (!live) return;
  const t = live.currentTime;
  // Keep outgoing scores running throughout a crossfade; a Stop also shortens older fades.
  for (const tr of transports) {
    if ((tr.retireAt ?? Infinity) <= t + seconds) continue;
    tr.retireAt = t + seconds;
    tr.strip.gain.cancelAndHoldAtTime(t);
    tr.strip.gain.linearRampToValueAtTime(0, tr.retireAt);
  }
  active = undefined;
}
function strike(
  c: BaseAudioContext,
  d: AudioNode,
  b: AudioBuffer,
  volume: number,
  pitch: number,
  pan: number,
) {
  const p = c.createStereoPanner();
  p.pan.value = pan;
  p.connect(d);
  const s = c.createBufferSource();
  s.buffer = b;
  s.playbackRate.value = pitch;
  s.connect(gain(c, volume, p));
  s.start();
}
export const audio = {
  init(): Promise<void> {
    if (!boot) {
      live = new AudioContext();
      mix = graph(live);
      boot = (async () => {
        await live!.resume();
        for (const id of SFX_IDS) buffers.set(id, await sample(id));
      })();
    } else if (live?.state === 'suspended') {
      return live.resume().then(() => boot!);
    }
    return boot;
  },
  playMusic(id: TrackId, { fadeMs = 700 }: { fadeMs?: number } = {}) {
    if (!live || !mix || !MUSIC_TRACKS.includes(id) || active?.id === id) return;
    const c = live,
      t = c.currentTime,
      fade = clamp(fadeMs, 5, 30000) / 1000;
    release(fade);
    const strip = gain(c, 0, mix.music);
    strip.gain.setValueAtTime(0, t);
    strip.gain.linearRampToValueAtTime(1, t + fade);
    const tr: Transport = { id, strip, origin: t + 0.016, cursor: 0, timer: setInterval(tick, 35) };
    transports.add(tr);
    active = tr;
    function tick() {
      const horizon = tr.retireAt ?? Infinity;
      if (c.currentTime >= horizon) {
        clearInterval(tr.timer);
        strip.disconnect();
        transports.delete(tr);
        return;
      }
      const now = c.currentTime - tr.origin,
        end = Math.min(now + 0.15, horizon - tr.origin);
      schedule(c, strip, id, Math.max(tr.cursor, now), end, tr.origin, intensity);
      tr.cursor = end;
    }
    tick();
  },
  stopMusic() {
    release(0.12);
  },
  sfx(id: SfxId, { volume = 1, pitch = 1, pan = 0 }: { volume?: number; pitch?: number; pan?: number } = {}) {
    const b = buffers.get(id);
    if (live && mix && b)
      strike(
        live,
        mix.sfx,
        b,
        clamp(volume) * (0.93 + 0.07 * vary()),
        clamp(pitch, 0.25, 4) * (0.965 + 0.07 * vary()),
        clamp(pan, -1, 1),
      );
  },
  setVolume(bus: Bus, value: number) {
    if (live && mix) mix[bus].gain.setTargetAtTime(clamp(value), live.currentTime, 0.018);
  },
  setIntensity(value: number) {
    if (live) intensity = clamp(value);
  },
};
export const meter = () => mix?.analyser;
export async function renderTrack(id: string, seconds: number, level = 0.5) {
  if (!MUSIC_TRACKS.includes(id as TrackId) || !Number.isFinite(seconds) || seconds <= 0 || seconds > 300)
    throw new RangeError('Invalid track or duration');
  const c = new OfflineAudioContext(2, Math.ceil(seconds * 32000), 32000),
    m = graph(c);
  schedule(c, m.music, id as TrackId, 0, seconds, 0, clamp(level));
  return c.startRendering();
}
export async function renderSfx(id: string) {
  if (!SFX_IDS.includes(id as SfxId)) throw new RangeError('Unknown effect');
  const b = await sample(id as SfxId),
    c = new OfflineAudioContext(2, b.length + 32000, 32000),
    m = graph(c);
  strike(c, m.sfx, b, 1, 1, 0);
  return c.startRendering();
}
