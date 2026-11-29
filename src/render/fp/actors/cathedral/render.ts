// Rasterises a cathedral creature for a rank, pose, time and body: paints the figure natively at the rank's
// density, then the finishing passes (hit flash, burn, rim light, outline), the un-outlined overlay (spurts,
// glows) and the floor underlay (pools, contact shadow, a dodge's after-image), crops and builds the emissive mask.

import { ArtCache } from '../../../pixel/cache';
import { bayer4 } from '../../../pixel/dither';
import { fbm2, noise3 } from '../../../pixel/prng';
import { PAL, rampOf, shiftColor } from '../../../pixel/palette';
import { FP_FOCAL, RANK_DIST, type FpSprite } from '../../types';
import type { CreatureDef, Frame, GibPart } from './def';
import { M } from './mats';
import { Canvas, Painter } from './paint';
import { frameAt, FRAME_MS } from './rig';
import { goreKey, goreOf, type ActorPose, type BodyState } from './state';

export type Rank = 0 | 1 | 2 | 3;
const DETAIL = [3, 2, 1, 0] as const;
const HIT_FLASH = [0.5, 0.22, 0, 0, 0, 0, 0];

export interface RenderOpts {
  rank: Rank;
  pose: ActorPose;
  tMs: number;
  body?: BodyState;
  form?: string;
  seed?: number;
}

/** Size-2 bosses stand centred at 2.0 and their rank-1 sprite is authored for that distance. */
export function distanceOf(size2: boolean, rank: Rank): number {
  return size2 && rank === 0 ? 2 : RANK_DIST[rank];
}

const cache = new ArtCache<FpSprite>(2400);

function canvasFor(def: CreatureDef, s: number, lying: boolean): { c: Canvas; ox: number; oy: number } {
  const [x0, y0, x1, y1] = def.box;
  const H = -y0;
  const wide = lying ? Math.max(x1 - x0, H * 2.3) : x1 - x0 + 40;
  const left = lying ? wide / 2 : -x0 + 20;
  const top = lying && !def.upright ? Math.max(H * 0.6, 40) : H + 16;
  const bottom = y1 + 12;
  const w = Math.ceil(wide * s) + 8;
  const h = Math.ceil((top + bottom) * s) + 8;
  return { c: new Canvas(w, h), ox: Math.round(left * s) + 4, oy: Math.round(top * s) + 4 };
}

function frameOf(def: CreatureDef, o: RenderOpts): Frame {
  const gore = goreOf(o.body);
  const form = o.form ?? '';
  const clip = def.clip(o.pose, { gore, form });
  const frame = frameAt(clip, o.tMs, o.pose === 'idle' ? o.seed ?? 0 : 0);
  return {
    pose: o.pose,
    frame,
    n: clip.n,
    impact: clip.impact,
    tMs: o.tMs,
    gore,
    detail: DETAIL[o.rank],
    rank: o.rank,
    form,
    seed: o.seed ?? 0,
    flash: o.pose === 'hit' ? HIT_FLASH[frame] ?? 0 : 0,
  };
}

/** Cache key: a looping clip keys on its frame, effects that run on absolute time (spurts) on a 100 ms step. */
function keyOf(def: CreatureDef, o: RenderOpts, f: Frame, size2: boolean): string {
  const live = f.gore.bleed || f.gore.burn > 0 || def.over !== undefined;
  const t = live ? Math.floor(o.tMs / FRAME_MS) % 36 : 0;
  return `${def.id}/${o.rank}/${size2 ? 2 : 1}/${o.pose}/${f.frame}/${goreKey(f.gore)}/${f.form}/${t}/${f.seed}`;
}

/** Light-facing rim (+1 step), a cold rim on the right edge (ranks 1–2), hit flash, burn. */
function finishBody(c: Canvas, f: Frame, ox: number, oy: number, s: number, moon = false): void {
  const { w, h, data, glow } = c;
  const cx = ox - 4 * s;
  const src = data.slice();
  const op = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && src[y * w + x]! >>> 24 !== 0;
  const burn = f.gore.burn;
  const tick = Math.floor(f.tMs / 200);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let col = src[i]!;
      if (col >>> 24 === 0 || glow[i]) continue;
      const ref = rampOf(col);
      if (!ref) continue;
      if (burn > 0 && ref.ramp !== 'steel' && ref.ramp !== 'gold') {
        // charred crust over the burnt patches (design-space noise, so it stays on the body) keeping the form's
        // light and shadow; ember fissures cracking the crust, glowing while it burns, dull once burnt out;
        // a scorched seam where the char meets the cloth or skin
        const dx = (x - ox) / s;
        const dy = (y - oy) / s;
        const n = fbm2(dx / 14, dy / 14, 77, 3);
        const th = 0.18 + burn * 0.72;
        if (n < th - 0.035 || burn >= 0.99) {
          const lum = ref.index / Math.max(1, PAL[ref.ramp].length - 1);
          col = M.char[Math.min(M.char.length - 1, 1 + Math.round(lum * 5))]!;
          const crack = Math.abs(fbm2(dx / 4.5, dy / 4.5, 91, 2) - 0.5);
          if (crack < 0.022) {
            const hot = burn < 0.99;
            const e = noise3(x, y, tick);
            col = hot ? (e > 0.7 ? PAL.gold[5]! : e > 0.3 ? PAL.gold[4]! : PAL.gold[3]!) : e > 0.6 ? PAL.gold[2]! : PAL.rust[3]!;
            glow[i] = hot || e > 0.6 ? 1 : 0;
          } else if (crack < 0.045) col = PAL.stone[1]!;
        } else if (n < th) {
          const e = noise3(x, y, tick);
          col = e > 0.86 ? PAL.gold[5]! : e > 0.6 ? PAL.gold[3]! : PAL.rust[2]!;
          if (e > 0.6) glow[i] = 1;
        } else if (n < th + 0.06) col = shiftColor(col, -1);
      }
      // warm key rim on the upper-left edges, a continuous cold night rim on the right (moon / fog side)
      const moonTop = moon && !op(x, y - 1) && op(x - 1, y) && x > cx - 6 * s;
      const lit = !moonTop && (!op(x - 1, y) || !op(x, y - 1));
      const cold = (moonTop || (!op(x + 1, y) && !lit && op(x - 1, y))) && f.rank <= 1;
      if (lit) col = shiftColor(col, 1);
      else if (cold) {
        const r2 = rampOf(col);
        const k = r2 ? r2.index / Math.max(1, PAL[r2.ramp].length - 1) : 0.3;
        col = PAL.night[k < 0.25 ? 5 : k < 0.55 ? 6 : 7]!;
      }
      if (f.flash > 0 && (lit || bayer4(x, y) < f.flash)) col = PAL.bone[f.flash > 0.3 ? 7 : 6]!;
      data[i] = col;
    }
  }
}

/** Smoke curling up off a burning (or burnt) body: opaque grey puffs that rise, drift and shrink (overlay). */
function smokeWisps(c: Canvas, f: Frame, ox: number, oy: number, s: number): void {
  const b = c.bounds();
  if (!b) return;
  const n = 3 + Math.round(f.gore.burn * 3);
  for (let k = 0; k < n; k++) {
    const x0 = b.x + b.w * (0.25 + noise3(k, 3, 5) * 0.5);
    const y0 = b.y + b.h * (0.2 + noise3(k, 4, 5) * 0.35);
    // a wisp: a column of thinning puffs, each further up its life
    for (let j = 0; j < 4; j++) {
      const life = (((f.tMs / 1800 + k / n + j * 0.12) % 1) + 1) % 1;
      const x = x0 + Math.sin(life * 5 + k) * 2.2 * s + life * 5 * s;
      const y = y0 - life * 30 * s;
      const r = Math.max(0.8, (0.7 + life * 1.3) * s);
      const col = life < 0.4 ? PAL.stone[4]! : life < 0.75 ? PAL.stone[3]! : PAL.stone[2]!;
      c.fillEllipse(x - r * 0.7, y - r * 1.2, r * 1.4, r * 2.4, col);
    }
  }
  void ox;
  void oy;
}

/** 1 px outline around the silhouette: ink at ranks 1–2, a fogged dark at ranks 3–4 (STYLE RULES v2 §11). */
function outline(c: Canvas, rank: number): void {
  const ink = rank <= 1 ? PAL.stone[0]! : PAL.night[1]!;
  const { w, h, data } = c;
  const src = data.slice();
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (src[y * w + x]! >>> 24 !== 0) continue;
      if ((x > 0 && src[y * w + x - 1]! >>> 24) || (x < w - 1 && src[y * w + x + 1]! >>> 24) || (y > 0 && src[(y - 1) * w + x]! >>> 24) || (y < h - 1 && src[(y + 1) * w + x]! >>> 24)) {
        data[y * w + x] = ink;
      }
    }
  }
}

function crop(c: Canvas, ox: number, oy: number, ppu: number): FpSprite {
  const r = c.bounds();
  if (!r) return { buf: c.crop(0, 0, 1, 1), ox: 0, oy: 0, pxPerUnit: ppu, emissive: new Uint8Array(1) };
  const buf = c.crop(r.x, r.y, r.w, r.h);
  const emissive = new Uint8Array(r.w * r.h);
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) emissive[y * r.w + x] = c.glow[(y + r.y) * c.w + x + r.x]!;
  return { buf, ox: ox - r.x, oy: oy - r.y, pxPerUnit: ppu, emissive };
}

/** The billboard of a creature (origin on the floor between the feet; dead bodies centred on their pool). */
export function renderActor(def: CreatureDef, o: RenderOpts, size2 = false): FpSprite {
  const f = frameOf(def, o);
  const key = keyOf(def, o, f, size2);
  return cache.get(key, () => {
    const ppu = FP_FOCAL / distanceOf(size2, o.rank);
    const s = ppu / 100;
    const lying = o.pose === 'dead' || o.pose === 'dying';
    const { c, ox, oy } = canvasFor(def, s, lying);
    const p = new Painter(c, ppu, ox, oy, f.detail);
    def.paint(p, f);
    if (lying) for (let i = (oy + 1) * c.w; i < c.data.length; i++) c.data[i] = 0;
    finishBody(c, f, ox, oy, s, def.moonRim);
    outline(c, o.rank);
    if (def.over) def.over(p, f);
    if (f.gore.burn > 0) smokeWisps(c, f, ox, oy, s);
    // floor layer + dodge after-image only where the figure isn't
    const u = new Canvas(c.w, c.h);
    const pu = new Painter(u, ppu, ox, oy, f.detail);
    if (def.under) def.under(pu, f);
    if (o.pose === 'dodge' && (f.frame === 1 || f.frame === 2)) {
      const g = new Canvas(c.w, c.h);
      def.paint(new Painter(g, ppu, ox, oy, 0), { ...f, frame: f.frame - 1, pose: 'idle' as const, flash: 0 });
      const ghost = PAL.stone[3]!;
      for (let i = 0; i < g.data.length; i++) if (g.data[i]! >>> 24 && bayer4(i % g.w, Math.floor(i / g.w)) < 0.45) u.data[i] = ghost;
    }
    for (let i = 0; i < u.data.length; i++) {
      if (u.data[i]! >>> 24 && !(c.data[i]! >>> 24)) {
        c.data[i] = u.data[i]!;
        c.glow[i] = u.glow[i]!;
      }
    }
    return crop(c, ox, oy, ppu);
  });
}

/** A severed part for the fx layer (origin at its centre), rotated natively in 45° steps. */
export function renderGib(def: CreatureDef, part: GibPart, rank: Rank, rot: number, size2 = false): FpSprite {
  const r = ((Math.round(rot) % 8) + 8) % 8;
  const key = `gib/${def.id}/${part}/${rank}/${r}/${size2 ? 2 : 1}`;
  return cache.get(key, () => {
    const ppu = FP_FOCAL / distanceOf(size2, rank);
    const s = ppu / 100;
    const half = Math.ceil(def.gibBox * s) + 4;
    const c = new Canvas(half * 2, half * 2);
    const p = new Painter(c, ppu, half, half, DETAIL[rank]);
    const f: Frame = { pose: 'dead', frame: 0, n: 1, impact: undefined, tMs: 0, gore: goreOf({}), detail: DETAIL[rank], rank, form: '', seed: 0, flash: 0 };
    p.with({ angle: (r * Math.PI) / 4 }, () => def.gib(p, part, f));
    finishBody(c, f, half, half, s);
    outline(c, rank);
    return crop(c, half, half, ppu);
  });
}
