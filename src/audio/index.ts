import { MUSIC_TRACKS, SFX_IDS, type TrackId, type SfxId } from './ids';
import { events } from './score';
import { clamp, strip as channel, graph, random } from './synth';
import { prepareRanks, voice } from './rank-bank';
import { strike } from './effect-rack';
import { sample } from './foley';
import { SleepControl } from './sleep';
export { MUSIC_TRACKS, SFX_IDS, type TrackId, type SfxId };
type Bus = 'master' | 'music' | 'sfx';
let live: AudioContext | undefined,
  mix: ReturnType<typeof graph> | undefined,
  boot: Promise<void> | undefined,
  intensity = 0.5,
  initialized = false;
// asleep while the page is hidden, whatever the context's asynchronous state says at the moment (sleep.ts)
const sleeper = new SleepControl();
const levels: Record<Bus, number> = { master: 0.85, music: 0.85, sfx: 0.85 };
let pending: { id: TrackId; fadeMs: number } | undefined;
const buffers = new Map<SfxId, AudioBuffer>(),
  vary = random(0xc0ffee);
interface Transport {
  id: TrackId;
  strip: GainNode;
  wet: GainNode;
  room: GainNode;
  origin: number;
  cursor: number;
  ramp: { start: number; end: number; from: number; to: number };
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
    const { start, end, from, to } = tr.ramp;
    const value = from + (to - from) * clamp((t - start) / (end - start));
    tr.ramp = { start: t, end: tr.retireAt, from: value, to: 0 };
    for (const p of [tr.strip.gain, tr.wet.gain]) {
      if (typeof p.cancelAndHoldAtTime === 'function') p.cancelAndHoldAtTime(t);
      else {
        p.cancelScheduledValues(t);
        p.setValueAtTime(value, t);
      }
      p.linearRampToValueAtTime(0, tr.retireAt);
    }
  }
  active = undefined;
}
function retire(tr: Transport, early = false) {
  clearInterval(tr.timer);
  transports.delete(tr);
  const disconnect = () => {
    tr.strip.disconnect();
    tr.wet.disconnect();
  };
  if (!early) {
    disconnect();
    return;
  }
  // Stop feeding immediately; de-click the final 20 ms of an interrupted transition.
  const t = tr.strip.context.currentTime,
    { start, end, from, to } = tr.ramp;
  for (const p of [tr.strip.gain, tr.wet.gain]) {
    p.cancelScheduledValues(t);
    p.setValueAtTime(from + (to - from) * clamp((t - start) / (end - start)), t);
    p.linearRampToValueAtTime(0, t + 0.02);
  }
  setTimeout(disconnect, 26);
}
/**
 * Print the instrument ranks and every SFX. Offline rendering needs no user gesture, so this starts at boot
 * (`prepare`) and runs in parallel: each SFX is usable the moment it is ready, and music can start as soon as
 * the ranks are printed. (Done one after another, behind the first click, it took seconds on a busy main thread
 * and every sound asked for meanwhile was dropped.)
 */
let printing: Promise<void> | undefined;
function prepareAll(): Promise<void> {
  return (printing ??= Promise.all([
    prepareRanks(),
    ...SFX_IDS.map((id) => sample(id).then((b) => void buffers.set(id, b))),
  ]).then(
    () => undefined,
    (error: unknown) => {
      printing = undefined;
      throw error;
    },
  ));
}
export const audio = {
  /** Start printing the instruments and SFX ahead of the first gesture (safe to call any time, idempotent). */
  prepare(): Promise<void> {
    return prepareAll();
  },
  init(): Promise<void> {
    if (!boot) {
      boot = (async () => {
        live = new AudioContext();
        sleeper.attach(live);
        mix = graph(live);
        for (const bus of ['master', 'music', 'sfx'] as const) mix[bus].gain.value = levels[bus];
        const all = prepareAll();
        // (called synchronously in the gesture's handler: nothing above awaits)
        await live.resume();
        sleeper.check();
        await prepareRanks();
        initialized = true;
        if (pending) audio.playMusic(pending.id, { fadeMs: pending.fadeMs });
        // the jukebox and tests expect every SFX after init; a failed print only loses that sound
        await all.catch((error: unknown) => console.warn('[audio]', error));
      })().catch(async (error) => {
        const failed = live;
        sleeper.detach();
        live = undefined;
        mix = undefined;
        initialized = false;
        try {
          await failed?.close();
        } finally {
          boot = undefined;
        }
        throw error;
      });
    } else if (live && live.state !== 'running' && live.state !== 'closed') {
      // 'suspended' (created outside a gesture the browser accepts, or suspended while the page was hidden) or
      // 'interrupted' (iOS: a call, Siri, the app switched away): every further gesture tries again. (Should the
      // page be hidden by the time this resume lands, `sleeper` suspends the context again.)
      return live.resume().then(() => {
        sleeper.check();
        return boot!;
      });
    }
    return boot;
  },
  /** 'none' before `init()`, else the AudioContext's state: 'running', 'suspended', 'interrupted' (iOS), 'closed'. */
  state(): string {
    return live ? live.state : 'none';
  },
  /**
   * The page is hidden (another tab, the phone locked, the app switched away): stop the clock, so nothing sounds
   * and nothing is scheduled into the dark — now, or as soon as a resume that is still pending lands (sleep.ts).
   * Safe before `init()`: the wish is remembered for the context to come.
   */
  suspend(): Promise<void> {
    return sleeper.sleep();
  },
  /**
   * The page is visible again: a context that was stopped for the hidden page (or interrupted by iOS) is resumed;
   * one still waiting for its first gesture is left alone. Where the browser wants a gesture, the next `init()` does it.
   */
  resume(): Promise<void> {
    return sleeper.wake();
  },
  playMusic(id: TrackId, { fadeMs = 700 }: { fadeMs?: number } = {}) {
    if (!MUSIC_TRACKS.includes(id)) return;
    pending = { id, fadeMs };
    if (!initialized || !live || !mix || active?.id === id) return;
    const c = live,
      t = c.currentTime,
      fade = clamp(fadeMs, 5, 30000) / 1000;
    release(fade);
    if (transports.size >= 2) retire(transports.values().next().value!, true);
    const { dry: strip, wet, room } = channel(c, mix.music, 0);
    room.gain.cancelScheduledValues(t);
    room.gain.setTargetAtTime(1, t, 0.025);
    for (const g of [strip, wet]) {
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(1, t + fade);
    }
    const tr: Transport = {
      id,
      strip,
      wet,
      room,
      origin: t + 0.016,
      cursor: 0,
      ramp: { start: t, end: t + fade, from: 0, to: 1 },
      timer: setInterval(tick, 35),
    };
    transports.add(tr);
    active = tr;
    function tick() {
      const horizon = tr.retireAt ?? Infinity;
      if (c.currentTime >= horizon) {
        retire(tr);
        return;
      }
      const now = c.currentTime - tr.origin,
        end = Math.min(now + (document.hidden ? 1.35 : 0.42), horizon - tr.origin);
      schedule(c, strip, id, Math.max(tr.cursor, now), end, tr.origin, intensity);
      tr.cursor = end;
    }
    tick();
  },
  stopMusic() {
    pending = undefined;
    if (active && live) {
      const t = live.currentTime;
      active.room.gain.cancelScheduledValues(t);
      active.room.gain.setTargetAtTime(0, t, 0.022);
    }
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
    levels[bus] = clamp(value);
    if (live && mix) mix[bus].gain.setTargetAtTime(levels[bus], live.currentTime, 0.018);
  },
  setIntensity(value: number) {
    intensity = clamp(value);
  },
};
export const meter = () => mix?.analyser;
export async function renderTrack(id: string, seconds: number, level = 0.5) {
  if (!MUSIC_TRACKS.includes(id as TrackId) || !Number.isFinite(seconds) || seconds <= 0 || seconds > 300)
    throw new RangeError('Invalid track or duration');
  const c = new OfflineAudioContext(2, Math.ceil(seconds * 32000), 32000),
    m = graph(c);
  await prepareRanks();
  schedule(c, channel(c, m.music, 1).dry, id as TrackId, 0, seconds, 0, clamp(level));
  return c.startRendering();
}
export async function renderSfx(id: string) {
  if (!SFX_IDS.includes(id as SfxId)) throw new RangeError('Unknown effect');
  const b = await sample(id as SfxId),
    lead = 6400,
    length = b.length + 384,
    c = new OfflineAudioContext(2, lead + length, 32000),
    m = graph(c);
  // Like the live desk, let the compressor settle before the first transient.
  strike(c, m.sfx, b, 1, 1, 0, lead / c.sampleRate);
  const render = await c.startRendering(),
    out = c.createBuffer(2, length, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) out.copyToChannel(render.getChannelData(ch).subarray(lead), ch);
  return out;
}
