import { MUSIC_TRACKS, SFX_IDS, type TrackId, type SfxId } from './ids';
import { events } from './score';
import { clamp, strip as channel, graph, random, gain } from './synth';
import { prepareRanks, voice } from './rank-bank';
import { strike } from './effect-rack';
import { sample } from './foley';
import { SleepControl } from './sleep';
import { SampleBank } from './bank';
import { NEXT_TRACK, discoverAudioPack, pickTake, type AudioPack, type V2Track } from './pack';
export { MUSIC_TRACKS, SFX_IDS, type TrackId, type SfxId };
type Bus = 'master' | 'music' | 'sfx';
/** Which sounds play (ADR 0037): `legacy` = the synth of ADR 0003/0017, `v2` = the generated files, synth per missing id. */
export type SoundSet = 'legacy' | 'v2';
let live: AudioContext | undefined,
  mix: ReturnType<typeof graph> | undefined,
  boot: Promise<void> | undefined,
  intensity = 0.5,
  initialized = false,
  soundSet: SoundSet = 'v2';
// asleep while the page is hidden, whatever the context's asynchronous state says at the moment (sleep.ts)
const sleeper = new SleepControl();
const levels: Record<Bus, number> = { master: 0.85, music: 0.85, sfx: 0.85 };
let pending: { id: TrackId; fadeMs: number } | undefined;
const buffers = new Map<SfxId, AudioBuffer>(),
  vary = random(0xc0ffee);
// --- audio v2: the generated files (pack.ts, bank.ts) ---
let bank = new SampleBank(discoverAudioPack());
const lastTake = new Map<SfxId, number>();
/**
 * 50 ms of mono silence as Ogg Opus (170 bytes, ffmpeg anullsrc → libopus): decoded once to learn whether this
 * browser decodes the pack's format at all (some Safari / iOS versions do not). A rejection sets `v2Unsupported`:
 * the v2 set then plays the synth everywhere and downloads nothing.
 */
const PROBE_OGG = 'T2dnUwACAAAAAAAAAAAAAAAAAAAAAAIotXIBE09wdXNIZWFkAQE4AYC7AAAAAABPZ2dTAAAAAAAAAAAAAAAAAAABAAAASZW+VAEuT3B1c1RhZ3MGAAAAZmZtcGVnAQAAABQAAABlbmNvZGVyPUxhdmMgbGlib3B1c09nZ1MABJgKAAAAAAAAAAAAAAIAAADFcl+NAwcGBggL5jsjq2AICKyzDsYICKyzDsY=';
/** How long the probe may take before the format counts as unsupported. */
const PROBE_MS = 3000;
let v2Probe: Promise<boolean> | undefined,
  /** null = not probed yet; false = this browser cannot decode Ogg Opus (ADR 0037) */
  v2Supported: boolean | null = null;
/**
 * Probe once (an OfflineAudioContext needs no gesture; else the live context). Resolves true when the format
 * decodes; undefined when there is no context to probe with yet (node, before `init()` without OfflineAudioContext).
 */
function probeV2(): Promise<boolean> | undefined {
  if (v2Probe) return v2Probe;
  let c: BaseAudioContext | undefined = live;
  if (!c && typeof OfflineAudioContext === 'function') {
    try {
      c = new OfflineAudioContext(1, 128, 48000);
    } catch {
      c = undefined;
    }
  }
  if (!c) return undefined;
  const ctx = c;
  v2Probe = new Promise<boolean>((resolve) => {
    const bytes = Uint8Array.from(atob(PROBE_OGG), (ch) => ch.charCodeAt(0));
    const done = (ok: boolean) => {
      clearTimeout(timer);
      if (v2Supported === null) {
        v2Supported = ok;
        if (!ok) console.warn('[audio] this browser cannot decode Ogg Opus: the v2 sound set plays the synth');
      }
      resolve(v2Supported);
    };
    const timer = setTimeout(() => done(false), PROBE_MS);
    try {
      // the callback form too: older Safari returns nothing from decodeAudioData
      const p = ctx.decodeAudioData(bytes.buffer, (b) => done(b.length > 0), () => done(false));
      if (p && typeof p.then === 'function') p.then((b) => done(b.length > 0), () => done(false));
    } catch {
      done(false);
    }
  });
  return v2Probe;
}
/** The v2 set is in force and the browser can (or may yet) decode its files. */
const v2On = () => soundSet === 'v2' && v2Supported !== false;
/** How long a v2 track may take to fetch and decode before that play falls back to the synth. */
export const DECODE_GRACE_MS = 1500;
/** Tracks whose arrangement follows `setIntensity` (the synth's layered scores; a v2 file gets a filter instead). */
const LAYERED: readonly TrackId[] = ['battle', 'boss'];
const played: {
  sfx?: { id: SfxId; source: 'v2' | 'synth'; take?: number };
  music?: { id: TrackId; source: 'v2' | 'synth'; fallback?: 'timeout' | 'failed' };
  v2Sfx: number;
  v2Music: number;
} = { v2Sfx: 0, v2Music: 0 };
interface Transport {
  id: TrackId;
  source: 'synth' | 'v2';
  /** faded together on a crossfade (synth: dry and reverb send; v2: the strip) */
  gains: GainNode[];
  room?: GainNode;
  ramp: { start: number; end: number; from: number; to: number };
  retireAt?: number;
  timer: ReturnType<typeof setInterval>;
  dispose(): void;
  /** v2 only: where the file loops back to (seconds) */
  loopStart?: number;
  /** v2 only: the intensity colour (a lowpass that opens and a small lift) and the track's index gain */
  tone?: { filter: BiquadFilterNode; lift: GainNode; gain: number };
}
let active: Transport | undefined;
/** a v2 track being fetched / decoded for the current request; the previous track plays on meanwhile */
let waiting: { id: TrackId; token: number } | undefined,
  waitTokens = 0;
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
    for (const { gain: p } of tr.gains) {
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
  if (!early) {
    tr.dispose();
    return;
  }
  // Stop feeding immediately; de-click the final 20 ms of an interrupted transition.
  const t = tr.gains[0]!.context.currentTime,
    { start, end, from, to } = tr.ramp;
  for (const { gain: p } of tr.gains) {
    p.cancelScheduledValues(t);
    p.setValueAtTime(from + (to - from) * clamp((t - start) / (end - start)), t);
    p.linearRampToValueAtTime(0, t + 0.02);
  }
  setTimeout(() => tr.dispose(), 26);
}
/** Fade the outgoing transports and make room for one more (at most two are fed at a time). */
function handOver(fade: number) {
  release(fade);
  if (transports.size >= 2) retire(transports.values().next().value!, true);
}
function startSynth(id: TrackId, fade: number, fallback?: 'timeout' | 'failed') {
  const c = live!,
    t = c.currentTime;
  handOver(fade);
  const { dry: strip, wet, room } = channel(c, mix!.music, 0);
  room.gain.cancelScheduledValues(t);
  room.gain.setTargetAtTime(1, t, 0.025);
  for (const g of [strip, wet]) {
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(1, t + fade);
  }
  const tr: Transport = {
    id,
    source: 'synth',
    gains: [strip, wet],
    room,
    ramp: { start: t, end: t + fade, from: 0, to: 1 },
    timer: setInterval(tick, 35),
    dispose() {
      strip.disconnect();
      wet.disconnect();
    },
  };
  const origin = t + 0.016;
  let cursor = 0;
  transports.add(tr);
  active = tr;
  played.music = { id, source: 'synth', ...(fallback ? { fallback } : {}) };
  function tick() {
    const horizon = tr.retireAt ?? Infinity;
    if (c.currentTime >= horizon) {
      retire(tr);
      return;
    }
    const now = c.currentTime - origin,
      end = Math.min(now + (document.hidden ? 1.35 : 0.42), horizon - origin);
    schedule(c, strip, id, Math.max(cursor, now), end, origin, intensity);
    cursor = end;
  }
  tick();
}
/** Where the intensity lowpass of a v2 battle / boss track starts (intensity 0) and where it counts as open. */
const TONE_CLOSED_HZ = 6000,
  TONE_OPEN_HZ = 20000;
/**
 * The cutoff of the intensity lowpass: ≈6 kHz at intensity 0 sweeping up (exponentially, as the ear hears it) to
 * fully open (20 kHz, effectively bypassed) at 0.5 and above — the default intensity 0.5 is the file as mixed.
 */
export const toneCutoff = (i: number) => TONE_CLOSED_HZ * (TONE_OPEN_HZ / TONE_CLOSED_HZ) ** clamp(i / 0.5);
/**
 * The filter's Q. In WebAudio a lowpass Q is a resonance in dB (the biquad uses 10^(Q/20)), not the usual linear Q:
 * −3.01 dB is linear 1/√2, the Butterworth response — maximally flat, no bump at the cutoff.
 */
const FLAT_Q_DB = -3.0103;
/** The v2 colour of `intensity`: battle and boss open a lowpass (≈6 kHz → fully open from 0.5) and lift ≈1 dB. */
function tone(tr: Transport, glide = 0.35) {
  if (!tr.tone) return;
  const c = tr.tone.filter.context,
    t = c.currentTime,
    layered = LAYERED.includes(tr.id),
    i = layered ? intensity : 1;
  tr.tone.filter.frequency.setTargetAtTime(toneCutoff(i), t, glide);
  tr.tone.lift.gain.setTargetAtTime(tr.tone.gain * (layered ? 0.88 + 0.12 * i : 1), t, glide);
}
function startV2(id: TrackId, track: V2Track, b: AudioBuffer, fade: number, offset = 0): Transport {
  const c = live!,
    t = c.currentTime;
  handOver(fade);
  const strip = gain(c, 0, mix!.music),
    lift = gain(c, track.gain, strip),
    filter = c.createBiquadFilter(),
    source = c.createBufferSource();
  filter.type = 'lowpass';
  filter.Q.value = FLAT_Q_DB;
  filter.frequency.value = TONE_OPEN_HZ;
  filter.connect(lift);
  source.buffer = b;
  source.loop = true;
  // the file plays from 0, then loops [loopStart, end] (contract: docs/ASSETS_V2.md § Audio)
  const loopStart = track.loopStart < b.duration - 0.05 ? track.loopStart : 0;
  source.loopStart = loopStart;
  source.loopEnd = b.duration;
  source.connect(filter);
  source.start(t + 0.016, Math.min(offset, b.duration - 0.01));
  strip.gain.setValueAtTime(0, t);
  strip.gain.linearRampToValueAtTime(1, t + fade);
  const tr: Transport = {
    id,
    source: 'v2',
    gains: [strip],
    loopStart,
    ramp: { start: t, end: t + fade, from: 0, to: 1 },
    timer: setInterval(() => {
      if (c.currentTime >= (tr.retireAt ?? Infinity)) retire(tr);
    }, 100),
    dispose() {
      try {
        source.stop();
      } catch {
        // never started (a closed context)
      }
      source.disconnect();
      filter.disconnect();
      lift.disconnect();
      strip.disconnect();
    },
    tone: { filter, lift, gain: track.gain },
  };
  tone(tr, 0.001);
  transports.add(tr);
  active = tr;
  played.music = { id, source: 'v2' };
  played.v2Music++;
  return tr;
}
const v2Track = (id: TrackId) => (v2On() ? bank.pack.music.get(id) : undefined);
/** Where `id` plays from under the current set: the file, unless the set is legacy or the file was given up. */
const sourceFor = (id: TrackId): 'v2' | 'synth' => {
  const t = v2Track(id);
  return t && !bank.failed.has(t.url) ? 'v2' : 'synth';
};
function prefetchNext(id: TrackId) {
  if (v2Supported !== true) return;
  for (const next of NEXT_TRACK[id] ?? []) {
    const t = v2Track(next);
    if (t) bank.prefetch(t.url).catch(() => undefined);
  }
}
/**
 * Start `id` now (synth, or a decoded v2 file) or once its file is decoded. A file not decoded within
 * DECODE_GRACE_MS plays the synth for this play (the previous track plays on while waiting); the decode goes on,
 * so the next play of that track is the file. `force`: start again even if `id` is already playing (a set switch).
 */
function want(id: TrackId, fadeMs: number, force = false) {
  if (!force && waiting?.id === id) return;
  if (!force && active?.id === id) {
    waiting = undefined;
    return;
  }
  const fade = clamp(fadeMs, 5, 30000) / 1000,
    token = ++waitTokens;
  waiting = undefined;
  const track = sourceFor(id) === 'v2' ? v2Track(id) : undefined;
  if (!track) {
    startSynth(id, fade);
    return;
  }
  const ready = bank.ready(track.url);
  if (ready) {
    bank.touch(track.url);
    startV2(id, track, ready, fade);
    prefetchNext(id);
    return;
  }
  waiting = { id, token };
  const still = () => waiting?.token === token && live !== undefined && mix !== undefined;
  // already hearing the synth's version of this very track (a set switch): let it play on instead of restarting it
  const onSynth = () => active?.id === id && active.source === 'synth';
  const late = setTimeout(() => {
    if (!still()) return;
    waiting = undefined;
    if (onSynth()) return;
    startSynth(id, fade, 'timeout');
  }, DECODE_GRACE_MS);
  bank.decode(live!, track.url, true).then(
    (b) => {
      clearTimeout(late);
      if (!still()) return;
      waiting = undefined;
      startV2(id, track, b, fade);
      prefetchNext(id);
    },
    (error: unknown) => {
      clearTimeout(late);
      console.warn('[audio] v2 track', id, error);
      if (!still()) return;
      waiting = undefined;
      if (onSynth()) return;
      startSynth(id, fade, 'failed');
    },
  );
}
/**
 * With a context under the v2 set: once the probe says the browser decodes Ogg Opus, decode every effect's takes
 * (in the background) and the waiting track first. Idempotent (the bank shares and keeps its work).
 */
function warmV2() {
  if (!live || soundSet !== 'v2') return;
  const c = live,
    b = bank;
  void probeV2()?.then((ok) => {
    if (!ok || live !== c || bank !== b || soundSet !== 'v2') return;
    const first = pending && v2Track(pending.id);
    if (first) b.decode(c, first.url, true).catch(() => undefined);
    void b.decodeAllSfx(c);
  });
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
        const resumed = live.resume();
        warmV2();
        await resumed;
        sleeper.check();
        // the probe (a few ms) settles before the first track is asked for: an unsupported browser fetches nothing
        await Promise.all([prepareRanks(), probeV2()]);
        initialized = true;
        if (pending) want(pending.id, pending.fadeMs);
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
    if (!initialized || !live || !mix) {
      // before the first gesture: fetch the file's bytes now (no decode, no context needed)
      const t = v2Track(id);
      // (only once the probe says the files decode here: an unsupported browser downloads nothing)
      if (t)
        void probeV2()?.then((ok) => {
          if (ok && v2Track(id) === t) bank.prefetch(t.url).catch(() => undefined);
        });
      return;
    }
    want(id, fadeMs);
  },
  stopMusic() {
    pending = undefined;
    waiting = undefined;
    if (active?.room && live) {
      const t = live.currentTime;
      active.room.gain.cancelScheduledValues(t);
      active.room.gain.setTargetAtTime(0, t, 0.022);
    }
    release(0.12);
  },
  sfx(id: SfxId, { volume = 1, pitch = 1, pan = 0 }: { volume?: number; pitch?: number; pan?: number } = {}) {
    if (!live || !mix) return;
    const v = v2On() ? bank.pack.sfx.get(id) : undefined;
    let b = buffers.get(id),
      level = 1,
      take: number | undefined;
    if (v) {
      const ready = v.urls.flatMap((u, i) => (bank.ready(u) ? [i] : []));
      take = pickTake(ready, lastTake.get(id), vary());
      if (take !== undefined) {
        lastTake.set(id, take);
        b = bank.ready(v.urls[take]!);
        level = v.gain;
      }
    }
    if (!b) return;
    strike(
      live,
      mix.sfx,
      b,
      clamp(volume) * level * (0.93 + 0.07 * vary()),
      clamp(pitch, 0.25, 4) * (0.965 + 0.07 * vary()),
      clamp(pan, -1, 1),
    );
    played.sfx = take === undefined ? { id, source: 'synth' } : { id, source: 'v2', take: take + 1 };
    if (take !== undefined) played.v2Sfx++;
  },
  setVolume(bus: Bus, value: number) {
    levels[bus] = clamp(value);
    if (live && mix) mix[bus].gain.setTargetAtTime(levels[bus], live.currentTime, 0.018);
  },
  setIntensity(value: number) {
    intensity = clamp(value);
    for (const tr of transports) tone(tr);
  },
  /**
   * Whether this browser decodes the v2 files (Ogg Opus): probed once, without a gesture where an
   * OfflineAudioContext exists. True while it cannot be known yet (no context at all).
   */
  v2Supported(): Promise<boolean> {
    return probeV2() ?? Promise.resolve(true);
  },
  /** What the v2 path did (debug hook `__ds.audio().engine`): see `audioV2Status`. */
  status() {
    return audioV2Status();
  },
  /**
   * The sound set (Settings → Sound, ADR 0037). Effects switch on their next play; the track playing now
   * crossfades to the other set's version of it (when that differs: a track without a file is the synth in both).
   */
  setSoundSet(set: SoundSet) {
    if ((set !== 'legacy' && set !== 'v2') || set === soundSet) return;
    soundSet = set;
    if (!live || !mix) return;
    // the context exists (maybe still booting): the files are needed now, whether or not a track crossfades
    warmV2();
    if (!initialized) return;
    const id = waiting?.id ?? active?.id;
    const now = waiting ? 'v2' : active?.source;
    if (id && sourceFor(id) !== now) want(id, 1200, true);
  },
};
export const meter = () => mix?.analyser;

// --- audio v2: status and auditioning (debug hook, jukebox) ---

export function soundSetInUse(): SoundSet {
  return soundSet;
}
/** Replace the pack (the jukebox's fixture, tests). Effects are decoded again if the engine runs under v2. */
export function setAudioPack(pack: AudioPack) {
  bank.close();
  bank = new SampleBank(pack);
  lastTake.clear();
  // a track waiting on the old bank's decode: forget that decode, ask the new bank
  const w = waiting;
  waiting = undefined;
  if (initialized) {
    warmV2();
    if (w) want(w.id, pending?.id === w.id ? pending.fadeMs : 700);
  }
}
export function audioPack(): AudioPack {
  return bank.pack;
}
/** What the v2 path did: the pack, what is decoded, the last effect and track and where they came from. */
export function audioV2Status() {
  return {
    set: soundSet,
    /** null = not probed yet; false = the browser cannot decode Ogg Opus: the v2 set plays the synth, fetches nothing */
    v2Supported,
    v2Unsupported: v2Supported === false,
    pack: { music: bank.pack.music.size, sfx: bank.pack.sfx.size, problems: [...bank.pack.problems] },
    ...bank.status(),
    waiting: waiting?.id ?? null,
    playing: active ? { id: active.id, source: active.source } : null,
    /** music transports being fed (a crossfade: 2; never more) */
    transports: transports.size,
    last: { sfx: played.sfx ?? null, music: played.music ?? null },
    played: { v2Sfx: played.v2Sfx, v2Music: played.v2Music },
  };
}
/** Play take `n` (1-based) of an effect's files, decoding it first if needed; false when there is no such take. */
export async function playTake(id: SfxId, n: number, volume = 1): Promise<boolean> {
  const v = bank.pack.sfx.get(id),
    url = v?.urls[n - 1];
  if (!v || !url || !live || !mix || v2Supported === false) return false;
  const b = await bank.decode(live, url);
  strike(live, mix.sfx, b, clamp(volume) * v.gain, 1, 0);
  played.sfx = { id, source: 'v2', take: n };
  played.v2Sfx++;
  return true;
}
/**
 * Audition a v2 track's loop seam: the last `seconds` before the end of the file flowing into the first
 * `seconds` after `loopStart`, through the music bus (Stop ends it). Resolves with the loop's geometry.
 */
export async function auditionSeam(id: TrackId, seconds = 4) {
  const track = bank.pack.music.get(id);
  if (!track || !live || !mix || v2Supported === false) return null;
  // the audition waits like a track does: Stop (or another track, or a new pack) during the decode cancels it
  const token = ++waitTokens;
  waiting = { id, token };
  const b = await bank.decode(live, track.url, true);
  if (waiting?.token !== token || !live || !mix) return null;
  pending = undefined;
  waiting = undefined;
  const tr = startV2(id, track, b, 0.05, Math.max(0, b.duration - seconds));
  setTimeout(() => {
    if (active === tr) release(0.15);
  }, seconds * 2000);
  return { loopStart: tr.loopStart, duration: b.duration };
}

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
