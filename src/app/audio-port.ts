/**
 * The seam between the app and the audio engine (ADR 0003, engine owned by `audio` in src/audio).
 *
 * App and UI code call `audio.sfx('ui_click')`, `audio.playMusic('village')` on this module only, never on
 * src/audio directly. Until an engine is connected the calls are remembered (volumes, intensity, current track)
 * and otherwise do nothing; connecting replays them. The engine is plugged in by one line in
 * src/app/bootstrap.ts (`connectAudio(audioEngine)`); tests and the node environment run without one.
 * A failing engine never breaks the game: errors are logged as warnings and swallowed here.
 */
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
}

interface Desired {
  volumes: Partial<Record<AudioBus, number>>;
  intensity: number | null;
  track: MusicTrackId | null;
  initialised: boolean;
}

const desired: Desired = { volumes: {}, intensity: null, track: null, initialised: false };
let engine: AudioPort | null = null;

/** What the app last asked for, for the debug hook and tests. */
export function audioState(): Readonly<Desired> & { connected: boolean } {
  return { ...desired, volumes: { ...desired.volumes }, connected: engine !== null };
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
      if (pending) return pending.catch((error: unknown) => console.warn('[audio]', error));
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
};
