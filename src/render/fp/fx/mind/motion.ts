// Heart, breath and nerves: pure functions of the mind state and time. `applyMindFx` uses them for the pulse and
// the shake; the view models use `mindMotion` so the hands breathe and tremble with the same body.

import { noise3 } from '../../../pixel/prng';
import { MIND_STINGER_MS, type MindFxLight, type MindFxState, type MindMotion, type MindStinger } from './types';

/** Pixel animation steps at 12 fps (ART_DIRECTION §9). */
export const MIND_FPS = 12;
export const stepOf = (tMs: number, fps = MIND_FPS): number => Math.floor((tMs * fps) / 1000);

export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lightLevelOf = (light: MindFxLight | number): number => Math.max(0, Math.min(100, typeof light === 'number' ? light : light.level));

/** Stress as 0..2 (1 = the resolve test at 100). */
export const stressOf = (mind: MindFxState): number => Math.max(0, Math.min(200, mind.stress)) / 100;

export const hasTrauma = (mind: MindFxState, id: string): boolean => mind.traumas?.includes(id as never) === true;

/** Beats per minute: stress and wounds quicken it, virtue steadies it, Death's Door slows it to a toll. */
export function heartRate(mind: MindFxState): number {
  if (mind.deathsDoor) return 46;
  const s = stressOf(mind);
  let bpm = 62 + 44 * s + 22 * (1 - clamp01(mind.hpPct ?? 1));
  if (mind.affliction === 'frenzied') bpm += 34;
  else if (mind.affliction === 'fearful') bpm += 40;
  else if (mind.affliction === 'hopeless') bpm -= 26;
  else if (mind.affliction === 'masochistic') bpm += 10;
  if (mind.virtue) bpm = mind.virtue === 'vigorous' ? 72 : 58;
  return Math.max(40, Math.min(190, bpm));
}

/** Lub-dub envelope 0..1 at tMs (stepped at 24 fps: the lub is only two frames long). */
export function heartbeatAt(tMs: number, bpm: number): number {
  const t = (Math.floor((tMs * 24) / 1000) * 1000) / 24;
  const p = (((t * bpm) / 60000) % 1 + 1) % 1;
  const pulse = (c: number, w: number): number => {
    const d = Math.abs(p - c);
    return d >= w ? 0 : (1 - d / w) * (1 - d / w);
  };
  return Math.max(pulse(0.05, 0.11), 0.6 * pulse(0.32, 0.12));
}

/** Breaths per second. */
export function breathRate(mind: MindFxState): number {
  if (mind.virtue) return 0.17;
  if (mind.deathsDoor) return 0.55;
  const s = stressOf(mind);
  if (mind.affliction === 'fearful') return 0.95;
  if (mind.affliction === 'hopeless') return 0.14;
  if (mind.affliction === 'frenzied') return 0.7;
  return 0.2 + 0.22 * s;
}

/** Tremor amplitude in pixels. */
export function tremorOf(mind: MindFxState): number {
  if (hasTrauma(mind, 'steady_hands') || mind.virtue === 'stalwart' || mind.virtue === 'focused') return 0;
  let a = 0;
  const s = stressOf(mind);
  if (s >= 1.5) a = 2;
  else if (s >= 0.9) a = 1;
  if (hasTrauma(mind, 'tremors')) a = Math.max(a, 2) + (s >= 1 ? 1 : 0);
  if (mind.affliction === 'fearful') a = Math.max(a, 2);
  if (mind.deathsDoor) a = Math.max(a, 1);
  if (mind.virtue) a = 0;
  return a;
}

/** Progress 0..1 of a stinger at tMs, or −1 when it is not playing. */
export function stingerPhase(st: MindStinger, tMs: number): number {
  const d = MIND_STINGER_MS[st.id];
  const p = (tMs - st.t0) / d;
  return p < 0 || p >= 1 ? -1 : p;
}

function shakeOf(mind: MindFxState, tMs: number, beat: number): readonly [number, number] {
  const step = stepOf(tMs);
  const seed = (mind.seed ?? 0) + 17;
  const jit = (amp: number, salt: number): number => Math.round((noise3(step, seed, salt) * 2 - 1) * amp);
  let x = 0;
  let y = 0;
  if (mind.affliction === 'fearful') {
    // shivers: most frames a pixel, now and then a jolt
    const jolt = noise3(Math.floor(step / 5), seed, 5) < 0.3 ? 2 : 1;
    x += jit(jolt, 1);
    y += noise3(step, seed, 2) < 0.4 ? jit(1, 3) : 0;
  } else if (mind.affliction === 'frenzied') {
    x += Math.round(beat * 2.4) * (step & 1 ? 1 : -1);
    y += jit(beat > 0.3 ? 1 : 0, 4);
  }
  if (mind.deathsDoor && beat > 0.5) y += 1;
  for (const st of mind.stingers ?? []) {
    const p = stingerPhase(st, tMs);
    if (p < 0) continue;
    const k = 1 - p;
    if (st.id === 'affliction_onset') {
      x += jit(5 * k * k, 11);
      y += jit(3 * k * k, 12);
    } else if (st.id === 'heart_attack') {
      const thump = heartbeatAt(tMs - st.t0, 100);
      y += Math.round(thump * 4 * (0.4 + k));
    } else if (st.id === 'horror') {
      x += jit(4 * k, 13);
      y += jit(2 * k, 14);
    } else if (st.id === 'deaths_door') {
      y += Math.round(3 * k * k) * (step & 1 ? 1 : -1);
    } else if (st.id === 'flashback') {
      x += p < 0.12 ? jit(3, 15) : 0;
    }
  }
  return [x, y];
}

/**
 * Breath, pulse and tremor at tMs. Add `swayX` / `swayY` to the view models' own idle sway: calm hands bob a
 * pixel, a stressed hero pants and shakes, a virtuous one is still.
 */
export function mindMotion(mind: MindFxState, light: MindFxLight | number, tMs: number): MindMotion {
  const s = stressOf(mind);
  const bpm = heartRate(mind);
  const heartbeat = heartbeatAt(tMs, bpm);
  const breathHz = breathRate(mind);
  const tq = (stepOf(tMs) * 1000) / MIND_FPS;
  // a held breath in the dark: breathing shallows when the light is gone
  const dark = lightLevelOf(light) <= 0 ? 0.6 : 1;
  const ph = (tq / 1000) * breathHz * Math.PI * 2;
  // anxious breath is uneven: a hitch on the way in
  const hitch = s > 0.75 && !mind.virtue ? 0.25 * Math.sin(ph * 3.1 + 1.3) * Math.min(1, s - 0.5) : 0;
  const breath = Math.max(-1, Math.min(1, Math.sin(ph) + hitch));
  const steady = hasTrauma(mind, 'steady_hands') || hasTrauma(mind, 'quick_reflexes') ? 0.5 : 1;
  const amp = (mind.virtue ? 1 : 1 + Math.min(2, s * 1.5) + (mind.affliction === 'fearful' ? 1 : 0)) * dark * steady;
  const tremor = tremorOf(mind);
  const step = stepOf(tMs);
  const seed = (mind.seed ?? 0) + 91;
  const tx = tremor ? Math.round((noise3(step, seed, 1) * 2 - 1) * tremor) : 0;
  const ty = tremor ? Math.round((noise3(step, seed, 2) * 2 - 1) * tremor * 0.6) : 0;
  const [shakeX, shakeY] = shakeOf(mind, tMs, heartbeat);
  return {
    swayX: Math.round(Math.sin(ph * 0.5) * amp * 0.6) + tx,
    swayY: Math.round(breath * amp) + ty + (heartbeat > 0.6 && s >= 1 && !mind.virtue ? 1 : 0),
    breath,
    breathHz,
    heartbeat,
    bpm,
    tremor,
    shakeX,
    shakeY,
  };
}
