// The five virtues (GDD §4.3): resolute golden calm. The dark of stress lifts, the edge of the view is gilded,
// motes of light rise, and each virtue cuts its own tracery into the corners.

import type { VirtueId } from '../../../../data/ids';
import { BAYER4 } from '../../../pixel/dither';
import { fbm2, noise3 } from '../../../pixel/prng';
import { rnd, type Fx } from './ctx';
import { COLD, CONTRAST, LUM, PAL_N, RAMP_ID, RAMP_OF, SAME, STEP_OF, UP1, pi, tint } from './pal';
import { drawSparse, tracery, type TraceryKind } from './rims';

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

const GOLD_D = pi('gold', 4);
const GOLD_M = pi('gold', 5);
const GOLD_L = pi('gold', 6);
const GOLD_H = pi('gold', 7);

/** Motes of light rising. `hue` 'gold', or 'sick' for the green-gold of health. */
function motes(fx: Fx, count: number, speed: number, hue: 'gold' | 'sick' = 'gold', sway = 6): void {
  const { f, w, h } = fx;
  const t = fx.still ? 0 : fx.tMs;
  for (let i = 0; i < count; i++) {
    const sp = speed * (0.5 + rnd(fx, i, 0, 141));
    const y = h - 1 - ((rnd(fx, i, 0, 142) * h + (t / 1000) * sp) % h);
    // they keep to the sides: the middle of the view stays clear
    const side = rnd(fx, i, 0, 143);
    const x0 = side < 0.5 ? side * 2 * w * 0.3 : w - (side - 0.5) * 2 * w * 0.3;
    const x = x0 + Math.sin(t / 1100 + i * 1.3) * sway;
    const px = Math.round(x);
    const py = Math.round(y);
    const tw = (Math.sin(t / 260 + i * 2.1) + 1) / 2;
    const big = i % 5 === 0;
    const top = hue === 'gold' ? GOLD_H : pi('sick', 7);
    const mid = hue === 'gold' ? GOLD_L : pi('sick', 6);
    const low = hue === 'gold' ? GOLD_D : pi('sick', 4);
    f.put(px, py, tw > 0.5 ? top : mid);
    if (big && tw > 0.35) {
      // a four-point glint
      f.put(px - 1, py, mid);
      f.put(px + 1, py, mid);
      f.put(px, py - 1, mid);
      f.put(px, py + 1, low);
      if (tw > 0.8) {
        f.put(px - 2, py, low);
        f.put(px + 2, py, low);
        f.put(px, py - 2, low);
      }
    } else if (i % 2 === 0) {
      f.put(px, py + 1, low);
    }
  }
}

/**
 * A shaft of light: a solid wedge one step brighter with a narrow dithered skirt (no stipple haze). `table` is how
 * the lit pixels change.
 */
export function shaft(fx: Fx, ox: number, oy: number, ang: number, half: number, len: number, table: Uint8Array, skirt = 0.35): void {
  const tri = (hw: number, amount: number): void => {
    const ax = ox + Math.cos(ang - hw) * len;
    const ay = oy + Math.sin(ang - hw) * len;
    const bx = ox + Math.cos(ang + hw) * len;
    const by = oy + Math.sin(ang + hw) * len;
    const { f, w, h } = fx;
    const y0 = Math.max(0, Math.floor(Math.min(oy, ay, by)));
    const y1 = Math.min(h - 1, Math.ceil(Math.max(oy, ay, by)));
    const edges: readonly (readonly [number, number, number, number])[] = [
      [ox, oy, ax, ay],
      [ax, ay, bx, by],
      [bx, by, ox, oy],
    ];
    const th = Math.round(amount * 16);
    for (let y = y0; y <= y1; y++) {
      let xl = Infinity;
      let xr = -Infinity;
      const yc = y + 0.5;
      for (const [x0, yy0, x1, yy1] of edges) {
        if (yy0 === yy1 || yc < Math.min(yy0, yy1) || yc >= Math.max(yy0, yy1)) continue;
        const x = x0 + ((yc - yy0) / (yy1 - yy0)) * (x1 - x0);
        if (x < xl) xl = x;
        if (x > xr) xr = x;
      }
      if (xl > xr) continue;
      const row = y * w;
      const byy = (y & 3) << 2;
      for (let x = Math.max(0, Math.ceil(xl)); x <= Math.min(w - 1, Math.floor(xr)); x++) {
        if (th < 16 && BAYER4[byy | (x & 3)]! >= th) continue;
        f.idx[row + x] = table[f.idx[row + x]!]!;
      }
    }
  };
  // skirt first (dithered, on the untouched frame), then the core over its middle
  tri(half * (1 + skirt), 0.5);
  tri(half, 1);
}

function table(fn: (i: number) => number): Uint8Array {
  const t = new Uint8Array(PAL_N);
  for (let i = 0; i < PAL_N; i++) t[i] = fn(i);
  return t;
}

/** Warm light on stone: grey stone turns to candle-lit limestone a step brighter, everything else goes up its own ramp. */
const WARM_LIFT = table((i) => (RAMP_OF[i] === RAMP_ID.stone && STEP_OF[i]! >= 3 ? tint('bone', 14, 5)[i]! : UP1[i]!));
/** Applied once more it must not climb again (the skirt and the core of a shaft overlap). */
export const WARM_ONCE = table((i) => (RAMP_OF[i] === RAMP_ID.bone && STEP_OF[i]! <= 5 ? i : WARM_LIFT[i]!));
/** The gilded dark at the rim of a calm view. */
const GILD = tint('gold', 4, 3);

/** The edge every virtue shares: where stress would close in black, the rim is warm and gilded instead. */
function gildedRim(fx: Fx, reach = 0, table_ = GILD): void {
  const { f, w, h } = fx;
  f.radial({ cx: w / 2, cy: h / 2, rx: w / 2, ry: (h / 2) * 1.15, ragged: 0.05 }, (d) => (d - 1.06 + reach) * 9, [SAME, table_]);
}

function frame(fx: Fx, kind: TraceryKind): void {
  drawSparse(fx, tracery(fx.w, fx.h, kind));
}

/** Stalwart — unmoved. A riveted gilt frame and a shield; the view is level, warm at the rim and perfectly still. */
function stalwart(fx: Fx): void {
  gildedRim(fx, 0.04);
  frame(fx, 'plate');
  motes(fx, 10, 6, 'gold', 1);
}

/** Courageous — the dark gives way. Shafts of warm light fall from above, the middle of the view stands a step brighter, a risen sun at the head of the frame. */
function courageous(fx: Fx): void {
  const { f, w, h } = fx;
  const t = fx.still ? 0 : fx.tMs;
  // the light in the middle: one clean step, with a narrow dithered edge
  f.radial({ cx: w / 2, cy: h * 0.42, rx: w * 0.46, ry: h * 0.56 }, (d) => (0.86 - d) * 7 * fx.k, [SAME, UP1]);
  const ox = w / 2;
  const oy = -120;
  for (let i = 0; i < 5; i++) {
    const a = Math.PI / 2 + (i - 2) * 0.36 + Math.sin(t / 2600 + i * 1.7) * 0.025;
    shaft(fx, ox, oy, a, 0.045 + 0.02 * (i % 2), 520, WARM_ONCE);
  }
  gildedRim(fx);
  frame(fx, 'arches');
  motes(fx, 24, 11);
}

/** Focused — nothing but the mark. The middle is crisp, the rest falls back cold and a step down; a ring of gilt ticks about the mark; an eye at the head of the frame. */
function focused(fx: Fx): void {
  const { f, w, h } = fx;
  const shape = { cx: w / 2, cy: fx.horizon + 4, rx: w / 2, ry: (h / 2) * 1.15 };
  f.radial(shape, (d) => (d - 0.66) * 8, [SAME, COLD]);
  f.radial(shape, (d) => (d - 0.7) * 6 > 1 ? 1 + (d - 1.0) * 3 : (d - 0.7) * 6);
  // crisp: the middle gains contrast
  const idx = f.idx;
  const rx = w * 0.27;
  const ry = h * 0.3;
  for (let y = Math.max(0, Math.floor(shape.cy - ry)); y < Math.min(h, shape.cy + ry); y++) {
    const dy = (y - shape.cy) / ry;
    const half = Math.sqrt(Math.max(0, 1 - dy * dy)) * rx;
    const row = y * w;
    for (let x = Math.floor(shape.cx - half); x < shape.cx + half; x++) idx[row + x] = CONTRAST[idx[row + x]!]!;
  }
  // a ring of gilt ticks about the mark, slowly turning, on a fine dotted circle
  for (let i = 0; i < 360; i++) {
    const a = (i / 360) * Math.PI * 2;
    if (i % 3) continue;
    f.put(Math.round(shape.cx + Math.cos(a) * rx * 1.14), Math.round(shape.cy + Math.sin(a) * ry * 1.14), pi('gold', 3));
  }
  const n = 60;
  const turn = fx.still ? 0 : fx.tMs / 9000;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + turn;
    const major = i % 15 === 0;
    const mid = i % 5 === 0;
    if (!major && !mid && i % 2) continue;
    const r0 = major ? 0.9 : mid ? 0.95 : 0.985;
    for (let k = r0; k <= 1.0; k += 0.012) {
      const x = Math.round(shape.cx + Math.cos(a) * rx * 1.14 * k);
      const y = Math.round(shape.cy + Math.sin(a) * ry * 1.14 * k);
      f.put(x, y, major ? GOLD_L : mid ? GOLD_M : GOLD_D);
    }
    if (major) {
      const x = Math.round(shape.cx + Math.cos(a) * rx * 1.14 * 0.88);
      const y = Math.round(shape.cy + Math.sin(a) * ry * 1.14 * 0.88);
      f.put(x, y, GOLD_H);
    }
  }
  frame(fx, 'eye');
  motes(fx, 6, 5, 'gold', 1);
}

/** Vigorous — the blood runs strong. A warm flush beats slow and deep at the rim; green-gold motes rise thick from below; the frame is in leaf, a heart at its head. */
function vigorous(fx: Fx): void {
  const beat = fx.still ? 0.3 : fx.beat;
  gildedRim(fx, 0.08 + 0.1 * beat, tint('rust', 14, 5));
  frame(fx, 'vine');
  motes(fx, 36, 22, 'sick', 5);
  motes(fx, 10, 12, 'gold', 4);
}

/** Powerful — a furnace behind the eyes. The shadows deepen, fire licks up from the lower corners and embers climb; the frame burns. */
function powerful(fx: Fx): void {
  const { f, w, h } = fx;
  f.remap(CONTRAST);
  gildedRim(fx, 0.06);
  // flames rising from the bottom edge, tallest in the corners
  const t = fx.still ? 0 : Math.floor(fx.tMs / 100);
  const ramp = [pi('gold', 1), pi('gold', 2), pi('gold', 3), pi('gold', 4), pi('gold', 5), pi('gold', 6)];
  for (let x = 0; x < w; x++) {
    const edge = Math.abs(x - w / 2) / (w / 2);
    const tall = (4 + 74 * Math.pow(edge, 3)) * (0.5 + 1.0 * fbm2(x / 11, t * 0.3, 5, 3)) * fx.u;
    const lick = tall * (0.75 + 0.5 * noise3(x >> 1, t, 151));
    for (let d = 0; d < lick; d++) {
      const y = h - 1 - d;
      const k = 1 - d / lick;
      const flick = fbm2(x / 5, (d + t * 4) / 7, 9, 2);
      const v = k * 0.8 + flick * 0.5 - 0.25;
      if (v <= 0.14) continue;
      if (LUM[f.idx[y * w + x]!]! > 190) continue;
      f.put(x, y, ramp[Math.min(5, Math.floor(v * 6.4))]!);
    }
  }
  // embers
  const te = fx.still ? 0 : fx.tMs;
  for (let i = 0; i < 46; i++) {
    const sp = 26 + rnd(fx, i, 0, 152) * 34;
    const life = (rnd(fx, i, 0, 153) * h + (te / 1000) * sp) % (h * 0.8);
    const side = i & 1 ? 1 : -1;
    const x = Math.round(w / 2 + side * (0.52 + rnd(fx, i, 0, 154) * 0.48) * (w / 2) + Math.sin(te / 500 + i) * 4 - side * life * 0.12);
    const y = Math.round(h - 4 - life);
    const k = life / (h * 0.8);
    f.put(x, y, k < 0.35 ? GOLD_H : k < 0.65 ? GOLD_M : pi('gold', 3));
    if (k < 0.5 && i % 3 === 0) f.put(x, y + 1, pi('gold', 3));
  }
  frame(fx, 'flame');
}

const VIRTUES: Record<VirtueId, (fx: Fx) => void> = { stalwart, courageous, focused, vigorous, powerful };

export function virtueFx(fx: Fx): void {
  const v = fx.mind.virtue;
  if (v && fx.on(v)) VIRTUES[v](fx);
}
