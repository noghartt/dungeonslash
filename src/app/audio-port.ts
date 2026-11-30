/**
 * The seam between the app and the audio engine (ADR 0003, engine owned by `audio` in src/audio).
 *
 * App and UI code call `audio.sfx('ui_click')`, `audio.playMusic('village')` on this module only, never on
 * src/audio directly. Until an engine is connected the calls are remembered (volumes, intensity, current track)
 * and otherwise do nothing; connecting replays them. The engine is plugged in by one line in
 * src/app/bootstrap.ts (`connectAudio(audioEngine)`); tests and the node environment run without one.
 * A failing engine never breaks the game: errors are logged as warnings and swallowed here.
 */
import { signal } from '@preact/signals';
import type { AudioBus, MusicTrackId, SfxId } from '../data/ids';

/** The stable public API of ADR 0003. */
export interface AudioPort {
  /** Create / resume the AudioContext. Must be called from a user gesture. */
  init(): Promise<void> | void;
  /** Optional: get the sounds ready before the first gesture (offline work, no AudioContext needed). */
  prepare?(): Promise<void> | void;
  playMusic(track: MusicTrackId, options?: { fadeMs?: number }): void;
  stopMusic(): void;
  sfx(id: SfxId, options?: { volume?: number; pitch?: number; pan?: number }): void;
  setVolume(bus: AudioBus, value: number): void;
  /** Battle layering, 0..1. */
  setIntensity(value: number): void;
  /** Optional (ADR 0037): which sounds play — the synth (`legacy`) or the generated files (`v2`, synth per missing id). */
  setSoundSet?(set: 'legacy' | 'v2'): void;
  /** Optional (ADR 0037): whether this browser decodes the v2 files (Ogg Opus); false = the v2 set plays the synth. */
  v2Supported?(): Promise<boolean>;
  /** Optional: what the engine did (debug hook `__ds.audio().engine`; the v2 pack, decoded files, last sources). */
  status?(): unknown;
  /** Optional: 'none' before `init()`, else the AudioContext's state ('running', 'suspended', 'interrupted'…). */
  state?(): string;
  /** Optional: the page is hidden — stop sounding (and scheduling) until `resume()`. */
  suspend?(): Promise<void> | void;
  /** Optional: the page is visible again — sound again if `suspend()` (or the system) had stopped it. */
  resume?(): Promise<void> | void;
}

interface Desired {
  volumes: Partial<Record<AudioBus, number>>;
  intensity: number | null;
  track: MusicTrackId | null;
  initialised: boolean;
  soundSet: 'legacy' | 'v2' | null;
}

const desired: Desired = { volumes: {}, intensity: null, track: null, initialised: false, soundSet: null };
let engine: AudioPort | null = null;

/** True once the engine found that this browser cannot decode the v2 files (Settings → Sound says so). */
export const soundV2Unsupported = signal(false);
function checkV2Support(e: AudioPort): void {
  const p = e.v2Supported?.();
  if (p)
    p.then(
      (ok) => {
        if (engine === e) soundV2Unsupported.value = !ok;
      },
      (error: unknown) => console.warn('[audio]', error),
    );
}

/** What the app last asked for, for the debug hook and tests. */
export function audioState(): Readonly<Desired> & { connected: boolean; context: string; engine?: unknown } {
  // `context`: 'none' until the first gesture, then the AudioContext's state ('running', 'suspended', 'interrupted')
  let status: unknown;
  try {
    status = engine?.status?.();
  } catch {
    status = undefined;
  }
  return { ...desired, volumes: { ...desired.volumes }, connected: engine !== null, context: audio.state?.() ?? 'none', ...(status === undefined ? {} : { engine: status }) };
}

const safely = (fn: () => void): void => {
  try {
    fn();
  } catch (error) {
    // sound must never break the game; surface it without throwing
    console.warn('[audio]', error);
  }
};

/** Plug the real engine in (or null to unplug). Replays volumes, intensity and the current track. */
export function connectAudio(next: AudioPort | null): void {
  engine = next;
  if (!next) return;
  safely(() => {
    const ready = next.prepare?.();
    if (ready) ready.catch((error: unknown) => console.warn('[audio]', error));
    for (const [bus, value] of Object.entries(desired.volumes)) next.setVolume(bus as AudioBus, value);
    if (desired.intensity !== null) next.setIntensity(desired.intensity);
    if (desired.soundSet !== null) next.setSoundSet?.(desired.soundSet);
    checkV2Support(next);
    if (desired.initialised) {
      const pending = next.init();
      if (pending) pending.catch((error: unknown) => console.warn('[audio]', error));
    }
    if (desired.track) next.playMusic(desired.track);
  });
}

export const audio: AudioPort = {
  init() {
    desired.initialised = true;
    const e = engine;
    if (!e) return;
    try {
      const pending = e.init();
      // (where the probe needed the live context, it can answer now)
      if (pending)
        return pending.then(
          () => safely(() => checkV2Support(e)),
          (error: unknown) => console.warn('[audio]', error),
        );
    } catch (error) {
      console.warn('[audio]', error);
    }
  },
  playMusic(track, options) {
    if (desired.track === track) return;
    desired.track = track;
    const e = engine;
    if (e) safely(() => e.playMusic(track, options));
  },
  stopMusic() {
    desired.track = null;
    const e = engine;
    if (e) safely(() => e.stopMusic());
  },
  sfx(id, options) {
    const e = engine;
    if (e) safely(() => e.sfx(id, options));
  },
  setVolume(bus, value) {
    desired.volumes[bus] = value;
    const e = engine;
    if (e) safely(() => e.setVolume(bus, value));
  },
  setIntensity(value) {
    desired.intensity = value;
    const e = engine;
    if (e) safely(() => e.setIntensity(value));
  },
  setSoundSet(set) {
    desired.soundSet = set;
    const e = engine;
    if (e?.setSoundSet) safely(() => e.setSoundSet!(set));
  },
  state() {
    try {
      return engine?.state?.() ?? 'none';
    } catch {
      return 'none';
    }
  },
  suspend() {
    const e = engine;
    if (e?.suspend) safely(() => void Promise.resolve(e.suspend!()).catch((error: unknown) => console.warn('[audio]', error)));
  },
  resume() {
    const e = engine;
    if (e?.resume) safely(() => void Promise.resolve(e.resume!()).catch((error: unknown) => console.warn('[audio]', error)));
  },
};
