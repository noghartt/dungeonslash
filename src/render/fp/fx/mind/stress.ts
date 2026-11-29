// Stress (0..200) and the dark (the light meter's five bands): the two things that are always there.

import { LightClass, lightClass } from '../../../pixel/relight';
import type { RGB } from '../../../pixel/light';
import { smoothNoise } from '../../../pixel/prng';
import { edgeThings, eyesInTheDark, teethRing } from './apparitions';
import type { Fx } from './ctx';
import { DOWN1, DRAIN, LUM, SAME, SHADE, SHADE_KEEP, UP1, UP2, pi, tint } from './pal';

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * The stress tunnel: three steps into a solid dark mass (dim → bruise-violet dark → ink), each with a narrow
 * dithered edge. Stress is darkness, never red: red on screen always means blood.
 */
const TUNNEL: readonly Uint8Array[] = (() => {
  const bruise = tint('violet', 0, 1);
  const t2 = new Uint8Array(SAME.length);
  const t3 = new Uint8Array(SAME.length);
  for (let i = 0; i < t2.length; i++) {
    t2[i] = bruise[SHADE[6]![i]!]!;
    t3[i] = pi('stone', 0);
  }
  return [SAME, SHADE[3]!, t2, t3];
})();
/** On the beat the bruise-dark ring shows a step lighter (blood behind the eyes, seen as violet, not red). */
const THROB = (() => {
  const v = tint('violet', 10, 2);
  const t = new Uint8Array(v.length);
  for (let i = 0; i < t.length; i++) t[i] = LUM[i]! < 40 ? v[i]! : i;
  return t;
})();

/** Felt stress (0..2) from which bright edges start to split (stress 160). */
export const JITTER_FROM = 1.6;

/**
 * Stress: the view closes in. A dark tunnel with an organic, lobed edge tightens as stress climbs and squeezes
 * on every heartbeat; colour drains from the outer ring inward (weak hues first); from stress 160 bright edges at
 * the sides of the view split into a violet and a teal fringe (a palette-safe chromatic jitter), wider on the beat.
 */
export function stressFx(fx: Fx): void {
  const { f, w, h } = fx;
  const s = fx.s * fx.k;
  if (s < 0.18) return;
  const beat = fx.still ? 0 : fx.beat;
  const shape = { cx: w / 2, cy: h / 2, rx: w / 2, ry: (h / 2) * 1.15, ragged: 0.2 + 0.05 * s };
  const squeeze = fx.on('stress_heartbeat') ? beat * 0.06 * Math.min(1.5, s) : 0;
  // where the dark begins: only the far corners at stress 40, most of the view at 200
  const r0 = 1.3 - 0.42 * s - squeeze;
  if (fx.on('stress_desaturate') && s > 0.3) {
    // weak colours go first, blood and flame last: three steps, each with a narrow dithered edge
    const top = Math.min(3, 0.75 + (s - 0.3) * 2.6);
    f.radial({ ...shape, ragged: 0.08 }, (d) => clamp01((d - r0 + 0.42) * 2.6) * top, DRAIN);
  }
  if (fx.on('stress_jitter') && s >= JITTER_FROM) {
    // only near the heart attack, and only at the sides of the view: the middle stays crisp
    f.fringe(tint('violet', 6, 5), tint('teal', 0, 5), 0.65 - 0.12 * beat - 0.2 * (s - JITTER_FROM), 58);
  }
  if (fx.on('stress_vignette')) {
    // dim → bruise → ink within about 30 px, then a solid mass
    f.radial(shape, (d) => (d - r0) * (9 - 1.5 * Math.min(2, s)), TUNNEL);
  }
  if (fx.on('stress_heartbeat') && beat > 0.3 && s >= 0.6) {
    f.radial(shape, (d) => (d < r0 + 0.34 ? (d - r0 - 0.1) * 12 : 0), [SAME, THROB]);
  }
}

/** Middle and half-axes of the hero's light pool on screen at a light level (dark and shadowy bands). */
export function lightRing(fx: Fx): { cx: number; cy: number; rx: number; ry: number } {
  const lv = fx.level;
  const gutter = fx.still ? 0 : (smoothNoise(fx.step / 2.5, fx.seed + 3) - 0.5) * 0.09;
  const rx = (lv <= 25 ? 118 + lv * 3.6 : 208 + (lv - 25) * 4.4) * (1 + gutter) * (fx.w / 480);
  return { cx: fx.lx, cy: fx.ly, rx, ry: rx * 0.6 };
}

function rampOfLight(color: RGB | undefined): 'teal' | 'violet' | 'sick' | 'blood' | null {
  if (!color) return null;
  const c = lightClass(color[0], color[1], color[2]);
  return c === LightClass.Teal ? 'teal' : c === LightClass.Violet ? 'violet' : c === LightClass.Sick ? 'sick' : c === LightClass.Blood ? 'blood' : null;
}

/**
 * The dark. radiant: nothing. dim: the corners soften. shadowy: the edges fall away, a little grain. dark: only
 * the pool of the hero's light is left; grain boils outside it and things keep to its rim. pitch black: no pool at
 * all, only what glows by itself, heavy grain, and eyes.
 */
export function darknessFx(fx: Fx, color?: RGB): void {
  const { f, band } = fx;
  if (band === 'radiant' || !fx.on(`dark_${band}`)) return;
  const k = fx.k;
  const owl = fx.trauma('night_owl');
  const phobia = fx.trauma('nyctophobia');
  const ring = lightRing(fx);
  const shape = { ...ring, ragged: band === 'dark' ? 0.13 : 0.08 };
  if (band === 'dim') {
    f.radial(shape, (d) => (d - 0.92) * 3.2 * k, SHADE_KEEP);
    return;
  }
  if (band === 'shadowy') {
    f.radial(shape, (d) => (d - 0.78) * 5.5 * k * (owl ? 0.6 : 1), SHADE_KEEP);
    if (!fx.still) f.grain(110, fx.step >> 1, DOWN1, UP1, fx.seed);
    if (phobia) {
      teethRing(fx, { cx: ring.cx, cy: ring.cy, rx: ring.rx * 1.06, ry: ring.ry * 1.06 }, fx.beat, 54);
      eyesInTheDark(fx, { count: 4, maxLum: 20, minDist: 0.75, maxSize: 2, salt: 7 });
    }
    return;
  }
  if (band === 'dark') {
    // the light's own colour stains the penumbra
    const lr = rampOfLight(color);
    if (lr) f.radial(shape, (d) => clamp01(1.4 - Math.abs(d - 0.84) / 0.12), [SAME, tint(lr)]);
    const maxL = (owl ? 4.4 : 6.6) * k;
    f.radial(shape, (d) => ((d - 0.74) / 0.34) * maxL, SHADE_KEEP);
    if (owl) nightSight(fx);
    if (!fx.still) f.grain(owl ? 70 : 30, fx.step >> 1, DOWN1, UP2, fx.seed);
    edgeThings(fx, ring, { crawlers: 2, arms: phobia ? 3 : 1 });
    if (phobia) teethRing(fx, { cx: ring.cx, cy: ring.cy, rx: ring.rx * 1.02, ry: ring.ry * 1.02 }, fx.beat, 50);
    eyesInTheDark(fx, { count: phobia ? 10 : 5, maxLum: 16, minDist: 0.5, maxSize: phobia ? 3 : 2, salt: 7, cx: ring.cx, cy: ring.cy });
    return;
  }
  // pitch black: what glows keeps glowing; everything else is a guess
  f.radial({ cx: fx.w / 2, cy: fx.h / 2, rx: fx.w / 2, ry: fx.h / 2, ragged: 0.1 }, (d) => (owl ? 0.6 : 1.6) * k + d * (owl ? 1.2 : 2.6) * k, SHADE_KEEP);
  if (owl) nightSight(fx);
  if (!fx.still) {
    // the eye invents shapes: slow blooms of not-quite-black, then grain over all of it
    phosphenes(fx);
    f.grain(owl ? 40 : 13, fx.step >> 1, DOWN1, UP2, fx.seed);
  }
  if (phobia) teethRing(fx, { cx: fx.w / 2, cy: fx.h / 2, rx: fx.w * 0.47, ry: fx.h * 0.52 }, fx.beat, 58);
  eyesInTheDark(fx, { count: phobia ? 16 : 9, maxLum: 14, minDist: 0.22, maxSize: phobia ? 4 : 3, life: 4.4, salt: 7 });
}

const DARKEST = pi('stone', 5);

/** Night owl: the dark is lifted a step and turns to cold moon-teal, as an owl sees it. */
function nightSight(fx: Fx): void {
  const { f } = fx;
  const t = tint('teal', 14, 4);
  const idx = f.idx;
  for (let i = 0; i < idx.length; i++) {
    const p = idx[i]!;
    // only what the dark has already taken
    if (p <= DARKEST) idx[i] = t[p]!;
  }
}

/** Phosphenes: drifting patches a step lighter than black, the colour of a closed eye. */
function phosphenes(fx: Fx): void {
  const { f, w, h } = fx;
  const idx = f.idx;
  const noise = f.noise;
  const drift = Math.floor(fx.tMs / 90);
  const lift = tint('violet', 8, 1);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    const srow = ((y + (drift >> 2)) % h) * w;
    for (let x = 0; x < w; x++) {
      const p = idx[row + x]!;
      if (p > 2) continue;
      const n = noise[srow + ((x + drift) % w)]!;
      if (n > 150 && ((n - 150) >> 2) > ((x * 7 + y * 13) & 15)) idx[row + x] = lift[p]!;
    }
  }
}

export { SHADE };
