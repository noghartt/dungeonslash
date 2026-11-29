// The six afflictions (GDD §4.3), each with its own signature on the view.

import type { AfflictionId } from '../../../../data/ids';
import { BAYER4 } from '../../../pixel/dither';
import { noise3, smoothNoise } from '../../../pixel/prng';
import { eyesInTheDark, watchers, whispers } from './apparitions';
import { rnd, type Fx } from './ctx';
import { COLD, CONTRAST, DOWN1, DOWN2, GREY, LUM, PAL_N, RAMP_OF, RAMP_ID, SAME, SHADE, UP1, UP2, pi, tint } from './pal';
import { veins } from './rims';

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const TAU = Math.PI * 2;

function table(fn: (i: number) => number): Uint8Array {
  const t = new Uint8Array(PAL_N);
  for (let i = 0; i < PAL_N; i++) t[i] = fn(i);
  return t;
}

// ---- geometry (runs before any colour pass) ---------------------------------------------------------------------

/** Warps of the frame itself: the irrational's breathing walls, the shiver of the fearful. */
export function afflictionWarp(fx: Fx): void {
  if (fx.still) return;
  const { f, w, h } = fx;
  const a = fx.mind.affliction;
  if (a === 'irrational' && fx.on('irrational')) {
    // walls breathing: every row swells and narrows on its own slow phase, every column rises and sinks
    const t = fx.tMs;
    const k = fx.k;
    f.breathe(
      w / 2,
      fx.horizon,
      (y) => 1 + k * (0.05 * Math.sin(y / 34 + t / 760) + 0.028 * Math.sin(t / 1300 + 1)),
      (x) => 1 + k * (0.045 * Math.sin(x / 58 - t / 940) + 0.02 * Math.sin(t / 1700)),
    );
  }
  if (a === 'fearful' && fx.on('fearful')) {
    // a shiver: now and then a band of rows slips a pixel or two sideways
    const g = Math.floor(fx.step / 2);
    if (noise3(g, fx.seed, 81) < 0.55) {
      const y0 = Math.floor(noise3(g, fx.seed, 82) * h);
      const hh = 6 + Math.floor(noise3(g, fx.seed, 83) * 40);
      const d = noise3(g, fx.seed, 84) < 0.5 ? -2 : 2;
      f.shiftRows((y) => (y >= y0 && y < y0 + hh ? (y - y0 < 2 || y0 + hh - y < 3 ? d / 2 : d) : 0));
    }
  }
}

// ---- paranoid ---------------------------------------------------------------------------------------------------

/**
 * Paranoid — "They are watching from the walls." Eyes open in every dark corner and follow the middle of the
 * view; runes whisper along the edges and a word surfaces now and then; a figure stands where the light ends and
 * is not there when looked at.
 */
function paranoid(fx: Fx): void {
  const { f, w, h } = fx;
  // the edges go cold and thick: somewhere for them to hide
  const shape = { cx: w / 2, cy: h / 2, rx: w / 2, ry: (h / 2) * 1.15, ragged: 0.1 };
  f.radial(shape, (d) => (d - 0.62) * 8, [SAME, COLD]);
  f.radial(shape, (d) => (d - 0.5) * 9 * fx.k);
  watchers(fx, { slots: 3, period: 4.6, near: 2.4, far: 6.2, duty: 0.55 });
  whispers(fx, { lines: 4, table: tint('violet', 52, 5), legible: 0.34 });
  // a few pairs, only in the deepest dark, amber or bone, each on its own clock
  eyesInTheDark(fx, { count: 9, maxLum: 16, minDist: 0.55, hues: ['gold', 'gold', 'bone'], maxSize: 4, life: 4.2, big: true, duty: 0.6 });
}

// ---- hopeless ---------------------------------------------------------------------------------------------------

const ASH = [pi('stone', 6), pi('stone', 7), pi('stone', 8), pi('bone', 3)];
/** Fire with the heart gone out of it. */
const GUTTER = table((i) => (RAMP_OF[i] === RAMP_ID.gold ? tint('rust', -18)[i]! : RAMP_OF[i] === RAMP_ID.blood ? tint('stone', -4)[i]! : GREY[i]!));

/**
 * Hopeless — "The candle is out. It was always out." The colour is gone from the world and its fires burn low
 * and brown; the lids are heavy (the top and bottom of the view sag shut and open slowly); ash falls.
 */
function hopeless(fx: Fx): void {
  const { f, w, h } = fx;
  f.mix(GUTTER, 0.9 * fx.k);
  f.remap(SHADE[1]!);
  // heavy lids: a wide, flat ellipse of sight that sags
  const droop = fx.still ? 0.5 : 0.5 + 0.5 * Math.sin(fx.tMs / 2300);
  const blink = fx.still ? 0 : Math.pow(clamp01(Math.sin(fx.tMs / 5200 + 1) * 4 - 3), 2);
  f.radial({ cx: w / 2, cy: h / 2 - 6, rx: w * 0.95, ry: h * (0.68 - 0.1 * droop - 0.34 * blink), ragged: 0.04 }, (d) => (d - 0.62) * 13 * fx.k);
  // ash, slow and without end
  const n = 90;
  for (let i = 0; i < n; i++) {
    const sp = 9 + rnd(fx, i, 0, 91) * 14;
    const x0 = rnd(fx, i, 0, 92) * w;
    const y = (rnd(fx, i, 0, 93) * h + (fx.tMs / 1000) * sp) % h;
    const x = (x0 + Math.sin(fx.tMs / 1400 + i) * 5 + w) % w;
    const px = Math.floor(x);
    const py = Math.floor(y);
    const c = ASH[i & 3]!;
    if (LUM[f.get(px, py)]! > 3) {
      f.put(px, py, c);
      if (i % 3 === 0) f.put(px + 1, py, ASH[0]!);
      if (i % 7 === 0) f.put(px, py + 1, ASH[0]!);
    }
  }
}

// ---- masochistic ------------------------------------------------------------------------------------------------

/**
 * Red bloom: light bleeds red. Every bright pixel throws a blood-coloured halo `radius` pixels into its darker
 * neighbours (the halo takes the bright pixel's place on the blood ramp, a little lower).
 */
export function redBloom(fx: Fx, radius: number, threshold: number, fromY = 0): void {
  const { f, w, h } = fx;
  const idx = f.idx;
  const y0 = Math.max(0, Math.min(h - 1, Math.floor(fromY)));
  // distance (in city blocks, capped) of every pixel to the nearest bright one: two sweeps along rows, two along columns
  const dist = f.tmp;
  const cap = radius + 1;
  for (let y = y0; y < h; y++) {
    const row = y * w;
    let d = cap;
    const soft = threshold - 36;
    for (let x = 0; x < w; x++) {
      // a light, not a speck: a bright pixel only counts with a bright neighbour beside it
      const lit = LUM[idx[row + x]!]! >= threshold && ((x > 0 && LUM[idx[row + x - 1]!]! >= soft) || (x + 1 < w && LUM[idx[row + x + 1]!]! >= soft));
      d = lit ? 0 : d < cap ? d + 1 : cap;
      dist[row + x] = d;
    }
    d = cap;
    for (let x = w - 1; x >= 0; x--) {
      const here = dist[row + x]!;
      d = here < d + 1 ? here : d + 1;
      if (d > cap) d = cap;
      dist[row + x] = d;
    }
  }
  for (let x = 0; x < w; x++) {
    let d = cap;
    for (let y = y0; y < h; y++) {
      const here = dist[y * w + x]!;
      d = here < d + 1 ? here : d + 1;
      if (d > cap) d = cap;
      dist[y * w + x] = d;
    }
    d = cap;
    for (let y = h - 1; y >= y0; y--) {
      const here = dist[y * w + x]!;
      d = here < d + 1 ? here : d + 1;
      if (d > cap) d = cap;
      dist[y * w + x] = d;
    }
  }
  // nearest the light the halo is hot, further out it cools and darkens
  const halo = [tint('blood', 70, 7), tint('blood', 44, 6), tint('blood', 26, 5), tint('blood', 14, 4), tint('blood', 6, 4)];
  const dim = threshold - 44;
  // the bloom thins out toward the top of its band
  const fadeRows = Math.max(1, Math.round((h - y0) * 0.3));
  for (let y = y0; y < h; y++) {
    const row = y * w;
    const by = (y & 3) << 2;
    const rowTh = y - y0 < fadeRows && y0 > 0 ? Math.round(((y - y0) / fadeRows) * 16) : 16;
    for (let x = 0; x < w; x++) {
      const near = dist[row + x]!;
      if (near === 0 || near > radius) continue;
      const p = idx[row + x]!;
      if (LUM[p]! >= dim) continue;
      const bay = BAYER4[by | (x & 3)]!;
      if (bay >= rowTh) continue;
      // the outermost ring of the halo is dithered
      if (near === radius && radius > 1 && bay > 7) continue;
      idx[row + x] = halo[near > 5 ? 4 : near - 1]![p]!;
    }
  }
}

/** A lash across the view: a long, slightly curved cut that opens bright and clots as it ages. */
function lash(fx: Fx, i: number, age: number): void {
  const { f, w, h } = fx;
  const side = rnd(fx, i, 0, 111) < 0.5 ? -1 : 1;
  const cx = w / 2 + side * (0.2 + rnd(fx, i, 0, 112) * 0.26) * w;
  const cy = h * (0.5 + rnd(fx, i, 0, 113) * 0.3);
  const ang = (rnd(fx, i, 0, 114) - 0.5) * 1.3 + (side > 0 ? 0.5 : -0.5) + Math.PI / 2;
  const len = (70 + rnd(fx, i, 0, 115) * 90) * fx.u;
  const bow = (rnd(fx, i, 0, 116) - 0.5) * 34 * fx.u;
  // age 0..1: it is laid on in a few frames, then dries
  const drawn = clamp01(age / 0.06);
  const fresh = age < 0.2 ? 2 : age < 0.5 ? 1 : 0;
  const n = Math.ceil(len * drawn);
  const edgeC = pi('blood', 1 + (fresh > 0 ? 1 : 0));
  const coreC = pi('blood', 3 + fresh);
  const wetC = pi('blood', 5 + (fresh > 1 ? 1 : 0));
  const fade = age > 0.78 ? 16 - Math.round(((age - 0.78) / 0.22) * 16) : 16;
  for (let k = 0; k < n; k++) {
    const t = k / len - 0.5;
    const px = cx + Math.cos(ang) * t * len + Math.cos(ang + Math.PI / 2) * bow * (0.25 - t * t) * 4 * 0.25;
    const py = cy + Math.sin(ang) * t * len + Math.sin(ang + Math.PI / 2) * bow * (0.25 - t * t) * 4 * 0.25;
    // tapered: thick in the middle of the stroke
    const half = 0.4 + 1.9 * (1 - Math.abs(t) * 2) * (0.75 + 0.25 * Math.sin(k * 0.7 + i));
    for (let s = -Math.ceil(half) - 1; s <= Math.ceil(half) + 1; s++) {
      const x = Math.round(px + Math.cos(ang + Math.PI / 2) * s);
      const y = Math.round(py + Math.sin(ang + Math.PI / 2) * s);
      if (!f.inside(x, y)) continue;
      if (fade < 16 && BAYER4[((y & 3) << 2) | (x & 3)]! >= fade) continue;
      const a = Math.abs(s);
      if (a > half + 1) continue;
      f.put(x, y, a > half ? edgeC : a < 0.6 && half > 1.2 && fresh > 0 ? wetC : coreC);
    }
    // beads run down from the cut
    if (k % 13 === 5 && age > 0.1) {
      const run = Math.min(26, (age - 0.1) * 70 * (0.4 + rnd(fx, i, k, 117)));
      const x = Math.round(px);
      for (let d = 0; d < run; d++) {
        const y = Math.round(py + half + d);
        if (fade < 16 && BAYER4[((y & 3) << 2) | (x & 3)]! >= fade) continue;
        f.put(x, y, d > run - 2 ? wetC : coreC);
      }
    }
  }
}

/**
 * Masochistic — "Let it bleed, it feels like prayer." The red is the hero's own: the lights nearest the hands
 * bloom red and swell with the pulse, a red tide rises from the lower edge of the view on every beat, drops of
 * blood drift up from it, and now and then a fresh lash opens low across the view, runs, and clots. The room
 * itself keeps its colours.
 */
function masochistic(fx: Fx): void {
  const { f, w, h } = fx;
  const beat = fx.still ? 0.3 : fx.beat;
  // bloom: only in the lower part of the view (the hands, what they hold, the floor before them)
  redBloom(fx, 3 + Math.round(beat * 2), 128, h * 0.52);
  // the tide: a solid dark-red band at the bottom with a narrow dithered lip, higher in the corners
  const idx = f.idx;
  const red = tint('blood', 8, 5);
  const deep = tint('blood', 0, 3);
  for (let x = 0; x < w; x++) {
    const edge = Math.abs(x - w / 2) / (w / 2);
    const top = (10 + 30 * edge * edge + beat * 9 + (f.noise[((h - 1) * w + x) % f.noise.length]! - 128) * 0.09) * fx.u * fx.k;
    for (let d = 0; d < top + 6; d++) {
      const y = h - 1 - d;
      if (y < 0) break;
      const k = y * w + x;
      if (d > top) {
        if (BAYER4[((y & 3) << 2) | (x & 3)]! > (d - top) * 2.7) idx[k] = red[idx[k]!]!;
      } else {
        idx[k] = d < top * 0.45 ? deep[idx[k]!]! : red[idx[k]!]!;
      }
    }
  }
  // drops let go of the tide and drift up, slowing as they rise
  const t = fx.still ? 0 : fx.tMs;
  for (let i = 0; i < 16; i++) {
    const period = 2600 + rnd(fx, i, 0, 101) * 2200;
    const p = ((t + rnd(fx, i, 0, 102) * period) % period) / period;
    const side = i & 1 ? 1 : -1;
    const x = Math.round(w / 2 + side * (0.18 + rnd(fx, i, 0, 103) * 0.78) * (w / 2) + Math.sin(t / 600 + i) * 3);
    const y = Math.round(h - 8 * fx.u - (1 - (1 - p) * (1 - p)) * h * (0.22 + rnd(fx, i, 0, 104) * 0.25));
    if (p > 0.85 && BAYER4[((y & 3) << 2) | (x & 3)]! > (1 - p) * 100) continue;
    f.put(x, y, pi('blood', p < 0.4 ? 6 : 5));
    f.put(x, y + 1, pi('blood', 4));
    if (i % 3 === 0) f.put(x, y + 2, pi('blood', 2));
  }
  f.radial({ cx: w / 2, cy: h / 2, rx: w / 2, ry: (h / 2) * 1.15, ragged: 0.2 }, (d) => (d - 1.02 + beat * 0.05) * 8 * fx.k, SHADE);
  // lashes: a new one every 2.6 s, each lives 5.2 s (two at most), low on the view
  const every = 2600;
  const life = 5200;
  const now = fx.tMs + 40000;
  const newest = Math.floor(now / every);
  for (let j = Math.ceil(life / every); j >= 0; j--) {
    const id = newest - j;
    const age = (now - id * every) / life;
    if (age >= 0 && age < 1) lash(fx, id, age);
  }
}

// ---- frenzied ---------------------------------------------------------------------------------------------------

/** Seeing red: the darks and mid-tones go to blood, only the hottest lights stay themselves (and harder). */
const SEE_RED = table((i) => (LUM[i]! < 104 ? tint('blood', 6, 6)[i]! : CONTRAST[i]!));
const SEE_RED_SOFT = table((i) => (LUM[i]! < 60 ? tint('blood', 4, 5)[i]! : CONTRAST[i]!));

/**
 * Frenzied — blood in the eyes. The world is red and hard-edged, veins crawl in from the rim and surge with a
 * racing pulse, the edges streak toward the middle, and the view jolts on every beat.
 */
function frenzied(fx: Fx): void {
  const { f, w, h } = fx;
  const beat = fx.still ? 0.4 : fx.beat;
  const shape = { cx: w / 2, cy: h / 2, rx: w / 2, ry: (h / 2) * 1.15, ragged: 0.07 };
  // the middle keeps its lights, the rest is all red; the red closes in on the beat
  f.radial(shape, (d) => 1 + (d - 0.62 + beat * 0.14) * 9 * fx.k, [SAME, SEE_RED_SOFT, SEE_RED]);
  // rush: short radial streaks at the edges, re-struck every other frame
  if (!fx.still) {
    const g = fx.step >> 1;
    const hot = tint('blood', 46, 7);
    for (let i = 0; i < 70; i++) {
      const a = noise3(i, g, fx.seed + 121) * TAU;
      const r0 = 0.72 + noise3(i, g, fx.seed + 122) * 0.5;
      const len = 0.06 + noise3(i, g, fx.seed + 123) * 0.12;
      const x0 = w / 2 + Math.cos(a) * r0 * (w / 2);
      const y0 = h / 2 + Math.sin(a) * r0 * (h / 2) * 1.15;
      const x1 = w / 2 + Math.cos(a) * (r0 + len) * (w / 2);
      const y1 = h / 2 + Math.sin(a) * (r0 + len) * (h / 2) * 1.15;
      f.line(x0, y0, x1, y1, i % 3 ? UP1 : hot);
    }
  }
  f.radial(shape, (d) => (d - 0.7 + beat * 0.1) * 6.5 * fx.k);
  veins(fx, (0.55 + 0.45 * beat) * fx.k, beat, 'blood', 30);
  // the hottest thing on screen is the pulse itself: a wet red arc at the very rim on the beat
  if (beat > 0.25) f.radial(shape, (d) => (d - 1.2 + beat * 0.2) * 8, [SAME, tint('blood', 40, 6)]);
}

// ---- fearful ----------------------------------------------------------------------------------------------------

/**
 * Fearful — tunnel vision and tremor. Sight shrinks to a small, shaking, cold hole that darts about and pants;
 * rows of the picture slip sideways; pale things flick at the tunnel's edge.
 */
function fearful(fx: Fx): void {
  const { f, w, h } = fx;
  const t = fx.tMs;
  const dart = fx.still ? 0 : 1;
  // the gaze darts: the tunnel's middle jumps every few frames
  const g = Math.floor(fx.step / 4);
  const cx = w / 2 + dart * Math.round((noise3(g, fx.seed, 131) - 0.5) * 44 + (smoothNoise(t / 600, 3) - 0.5) * 16);
  const cy = h / 2 - 4 + dart * Math.round((noise3(g, fx.seed, 132) - 0.5) * 22);
  const pant = fx.still ? 0 : fx.breath * 0.035 - fx.beat * 0.04;
  const shape = { cx, cy, rx: w / 2, ry: (h / 2) * 1.2, ragged: 0.12 };
  f.radial(shape, (d) => (d - 0.32) * 7 * fx.k, [SAME, COLD]);
  f.radial(shape, (d) => ((d - (0.47 + pant)) / 0.3) * 9 * fx.k);
  // what the tunnel hides: pale, quick, at its very edge
  eyesInTheDark(fx, { count: 7, maxLum: 12, minDist: 0.5, maxDist: 0.95, hues: ['bone', 'teal'], maxSize: 2, life: 1.3, salt: 3, cx, cy });
}

// ---- irrational -------------------------------------------------------------------------------------------------

const VIOLET_T = tint('violet', 10);
const TEAL_T = tint('teal', 6);
const SICK_T = tint('sick', 6);

/**
 * Irrational — hallucination. The walls breathe (see `afflictionWarp`), their texture crawls (contours of light
 * and shade creep across every surface), patches of the world take the wrong colour, eyes open in lit stone,
 * and large runes write themselves across the middle of the view.
 */
function irrational(fx: Fx): void {
  const { f, w, h } = fx;
  const idx = f.idx;
  const noise = f.noise;
  const t = fx.still ? 0 : fx.tMs;
  const phase = Math.floor(t / 26) & 255;
  const phase2 = Math.floor(t / 61) & 255;
  const shiftX = Math.floor(t / 130) % w;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    const row2 = ((y + 97) % h) * w;
    const by = (y & 3) << 2;
    for (let x = 0; x < w; x++) {
      let p = idx[row + x]!;
      const n = noise[row + x]!;
      // texture crawl: thin contour bands of the noise field travel through the stone
      const q = (n * 5 + phase) & 255;
      if (q < 34) p = UP1[p]!;
      else if (q > 226) p = DOWN1[p]!;
      else if (q > 120 && q < 132) p = UP2[p]!;
      // wrong colours: slow blotches, dithered at their edges
      const m = (noise[row2 + ((x + shiftX) % w)]! + phase2) & 255;
      const bay = BAYER4[by | (x & 3)]!;
      if (m > 196 + bay) p = VIOLET_T[p]!;
      else if (m < 44 - bay) p = TEAL_T[p]!;
      else if (m > 118 && m < 132 && bay > 6) p = SICK_T[p]!;
      idx[row + x] = p;
    }
  }
  const shape = { cx: w / 2, cy: h / 2, rx: w / 2, ry: (h / 2) * 1.15, ragged: 0.12 };
  f.radial(shape, (d) => (d - 0.8) * 5 * fx.k);
  veins(fx, 0.5 + 0.2 * Math.sin(t / 900), 0.3, 'violet', 18);
  // runes write themselves on the walls: dim, large on the side walls, never across the middle of the view
  whispers(fx, { lines: 2, table: tint('violet', 26, 4), legible: 0.12, scale: 2, salt: 5 });
  whispers(fx, { lines: 3, table: tint('violet', 20, 3), legible: 0.2, salt: 9 });
  eyesInTheDark(fx, { count: 6, maxLum: 22, minDist: 0.6, hues: ['violet', 'violet', 'teal'], maxSize: 4, life: 2.6, salt: 11, big: true, duty: 0.7 });
}

const AFFLICTIONS: Record<AfflictionId, (fx: Fx) => void> = { paranoid, hopeless, masochistic, frenzied, fearful, irrational };

export function afflictionFx(fx: Fx): void {
  const a = fx.mind.affliction;
  if (a && fx.on(a)) AFFLICTIONS[a](fx);
}

export { DOWN2 };
