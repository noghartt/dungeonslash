// Frame composer: G-buffer albedo × light buffer → relit, fogged, palette-clamped frame, in ONE pass over the pixels.
//
// The relight is the master-palette material-preserving relight of src/render/pixel (relight.ts): this pass reads the
// very same table as `LightMap.apply(albedo, emissiveMask, { floorMask: actorMask })` and gives the same colours
// (tested against it; one documented exception, see relightIndexTable) — it is merged with the fog and the palette
// clamp here only because three separate passes over 130 k pixels do not fit the frame budget. Per pixel:
//
//   void                → fog.voidColor
//   emissive            → albedo, unlit
//   palette albedo      → relightTable[albedo][light level bin][light hue class]   (actors: light ≥ actor floor)
//   off-palette albedo  → RGB multiply, then nearest palette colour                  (blended fog wisps)
//   then fog            → fogTable[level][colour], level = stepped(distance fog + floor mist) with Bayer edges
//
// Every output pixel is an opaque master-palette colour.

import { BAYER4 } from '../../pixel/dither';
import { AMBIENT_ACTOR_FLOOR, type RGB } from '../../pixel/light';
import { PAL, PALETTE_U32, RAMP_NAMES, quantizeKey, quantizeLut } from '../../pixel/palette';
import { BLOOD_LIT_MAX, RELIGHT_BINS, RELIGHT_CHAIN, RELIGHT_CLASSES, RELIGHT_MAX, paletteIndexLut, relightTable } from '../../pixel/relight';
import type { FpView } from './camera';
import { FP_PALETTE_SIZE, buildFogTable, fogColorUnder, type FpFog, type FpFogTable } from './fog';
import type { FpGBuffer } from './gbuffer';
import type { PixelBuffer } from '../../pixel/buffer';

export interface FpComposeScratch {
  fog: FpFogTable | undefined;
  thresholds: Float32Array;
  colLen: Float32Array;
  /** relight table in palette-index form: [(p · BINS + bin) · CLASSES + class] → palette index */
  relight: Uint8Array | undefined;
  /** `bakedBins()` */
  baked: Uint8Array | undefined;
  /** `paintedRelightTable()` */
  painted: Uint8Array | undefined;
}

export function createComposeScratch(w: number): FpComposeScratch {
  return { fog: undefined, thresholds: new Float32Array(16), colLen: new Float32Array(w), relight: undefined, baked: undefined, painted: undefined };
}

const luma = (c: number): number => (c & 255) * 0.3 + ((c >>> 8) & 255) * 0.59 + ((c >>> 16) & 255) * 0.11;

/**
 * The relight table of src/render/pixel/relight.ts in palette-index form, with two first-person rules:
 *
 * COLD STONE IS NIGHT (style rules v2 #2: shadows take the other light's colour, never neutral grey). Stone under
 * cold light — the moon through a grate, and the crypt's own blue-violet ambient, which is all an unlit wall has —
 * resolves to the `night` ramp (cold indigo-slate) at the same value instead of to a darker grey of its own ramp.
 * So a torch pool is warm tan on indigo stone, which is the frame the art direction asks for.
 *
 * WARM POOLS HAVE NO COLD CORE:
 * in hot warm light (the "fire-lit limestone" hop) relight.ts falls back to pale grey stone whenever the nearest tan
 * is a hair darker than the lit stone step, which punches a cold grey core into the middle of a warm torch pool
 * (a pool seen close up reaches much higher light levels than in the side view). Here the hop then takes the next
 * tan up (bone[2..4], still never darker than the stone step it replaces), so pools grade tan → pale tan to the core.
 */
/** Light level from which warm light turns stone to fire-lit limestone (a fixture's hot core). */
export const HOT_STONE = 1.42;

export function relightIndexTable(): Uint8Array {
  const t = relightTable();
  const idx = paletteIndexLut();
  const out = new Uint8Array(t.length);
  for (let i = 0; i < t.length; i++) out[i] = idx[quantizeKey(t[i]!)]!;
  const stone = PAL.stone;
  const tans = [PAL.bone[2]!, PAL.bone[3]!, PAL.bone[4]!];
  const WARM = 1;
  for (let step = 3; step < stone.length; step++) {
    const p = idx[quantizeKey(stone[step]!)]!;
    for (let bin = 0; bin < RELIGHT_BINS; bin++) {
      const l = ((bin + 0.5) / RELIGHT_BINS) * RELIGHT_MAX;
      if (l <= 1.08) continue;
      const at = (p * RELIGHT_BINS + bin) * RELIGHT_CLASSES + WARM;
      const lit = t[at]!;
      if (!stone.includes(lit)) continue; // already tan
      const tan = tans.find((c) => luma(c) >= luma(lit)) ?? tans[2]!;
      out[at] = idx[quantizeKey(tan)]!;
    }
  }
  // ONLY A FIRE'S HOT CORE BLEACHES STONE. The side view's hop to limestone starts just above full light (1.08),
  // which in first person — where a wall is a cell from the light carried past it — turns whole walls flat tan.
  // Here stone keeps its warm, darker self (the step it shows just under the hop) until the light is truly hot
  // (HOT_STONE: the core of a sconce, a campfire, a spell), so a fire's pool is tan at its heart, warm stone
  // around it, and night beyond.
  const firstHop = Math.ceil((1.08 / RELIGHT_MAX) * RELIGHT_BINS - 0.5);
  for (let step = 1; step < stone.length; step++) {
    const p = idx[quantizeKey(stone[step]!)]!;
    const below = out[(p * RELIGHT_BINS + Math.max(0, firstHop - 1)) * RELIGHT_CLASSES + WARM]!;
    for (let bin = firstHop; bin < RELIGHT_BINS; bin++) {
      const l = ((bin + 0.5) / RELIGHT_BINS) * RELIGHT_MAX;
      if (l >= HOT_STONE) break;
      out[(p * RELIGHT_BINS + bin) * RELIGHT_CLASSES + WARM] = below;
    }
  }
  // cold stone → night, value for value
  const night = PAL.night;
  const COLD = 2;
  const nightOf = (c: number): number => {
    const l = luma(c);
    let best = night[0]!;
    let bestD = Infinity;
    for (const n of night) {
      const d = Math.abs(luma(n) - l);
      if (d < bestD) {
        bestD = d;
        best = n;
      }
    }
    return best;
  };
  for (let step = 1; step < stone.length; step++) {
    const p = idx[quantizeKey(stone[step]!)]!;
    for (let bin = 0; bin < RELIGHT_BINS; bin++) {
      const at = (p * RELIGHT_BINS + bin) * RELIGHT_CLASSES + COLD;
      const lit = t[at]!;
      // ink stays ink (outlines, voids)
      if (lit === stone[0] || !stone.includes(lit)) continue;
      out[at] = idx[quantizeKey(nightOf(lit))]!;
    }
  }
  // WARM LIGHT WARMS NIGHT STONE (style rules v2 #2): masonry painted on the night ramp answers a torch, a
  // campfire or a muzzle flash the way stone of the same value does (rust in the pool's skirt, tan in its core)
  // instead of staying cold blue beside the fire. Its shadows and its cold light stay night.
  for (let step = 1; step < night.length; step++) {
    const p = idx[quantizeKey(night[step]!)]!;
    const l0 = luma(night[step]!);
    let twin = 1;
    for (let k = 1; k < stone.length; k++) if (Math.abs(luma(stone[k]!) - l0) < Math.abs(luma(stone[twin]!) - l0)) twin = k;
    const q = idx[quantizeKey(stone[twin]!)]!;
    for (let bin = 0; bin < RELIGHT_BINS; bin++) {
      const l = ((bin + 0.5) / RELIGHT_BINS) * RELIGHT_MAX;
      if (l < 0.5) continue;
      out[(p * RELIGHT_BINS + bin) * RELIGHT_CLASSES + WARM] = out[(q * RELIGHT_BINS + bin) * RELIGHT_CLASSES + WARM]!;
    }
  }
  return out;
}

/**
 * PRE-LIT SPRITES KEEP THEIR OWN LIGHT (assets v2, ADR 0036). A v2 billboard is painted with a form light and a
 * rim; relit like flat albedo, a dark room would crush that painting into the bottom two steps of every ramp and
 * a torch pool would bleach it into the top one. For its pixels the light LEVEL is eased toward 1 before the
 * ramp lookup — the hue class of the light, the bands and their dither are untouched — by the sprite's `baked`
 * grade g = 1..3 (s = g / 3):
 *
 *     below full light   l' = l ^ (1 − BAKED_LIFT · s)          the dark dims it, the painted values stay apart
 *     above full light   l' = 1 + (l − 1) · (1 − BAKED_HOLD · s)   a pool is a highlight on it, never a flat top step
 *
 * Returned as [grade · BINS + bin] → bin (grade 0 = the identity), so the pass costs one more table read.
 */
export const BAKED_LIFT = 0.42;
export const BAKED_HOLD = 0.35;

export function bakedLevel(l: number, grade: number): number {
  const s = Math.max(0, Math.min(3, grade)) / 3;
  return l < 1 ? Math.pow(Math.max(0, l), 1 - BAKED_LIFT * s) : 1 + (l - 1) * (1 - BAKED_HOLD * s);
}

export function bakedBins(): Uint8Array {
  const out = new Uint8Array(4 * RELIGHT_BINS);
  for (let grade = 0; grade < 4; grade++) {
    for (let bin = 0; bin < RELIGHT_BINS; bin++) {
      const l = bakedLevel(((bin + 0.5) / RELIGHT_BINS) * RELIGHT_MAX, grade);
      out[grade * RELIGHT_BINS + bin] = grade === 0 ? bin : Math.max(0, Math.min(RELIGHT_BINS - 1, Math.floor((l / RELIGHT_MAX) * RELIGHT_BINS)));
    }
  }
  return out;
}

/**
 * PAINTED FIGURES KEEP THEIR VALUE PLAN (assets v2, ADR 0036: the actors, `baked` grade ≥ 2). The plain relight
 * multiplies a pixel's luminance by the light and takes the nearest step of its ramp: on a large painted figure
 * that merges neighbouring steps (bone 5 and 6 land on one step, the darks sink together) and the figure reads as
 * a flat sepia; and a strongly coloured light (the Cathedral's blood red) recolours every material onto its own
 * ramp, so a cultist's skin, rope and blade turn the robe's red. For these pixels instead:
 *
 *   value   every step of a ramp moves by the SAME number of steps — as many as the ramp's middle step moves under
 *           that light — so the painted folds stay apart until they reach the ramp's floor (and sink into the
 *           cold dark there, as always) or its top;
 *   hue     the light's class never recolours the figure (no tint, no moon-cooling, no fire-lit-stone hop): it
 *           stays the painter's materials, lit lighter or darker. Coloured light still colours the room and
 *           everything procedural; the figure's own glow and the engine's gore carry the colour on it.
 *
 * [p · BINS + bin] → palette index. Accents walk the ramp they continue (RELIGHT_CHAIN); lit blood stops at
 * BLOOD_LIT_MAX as everywhere.
 */
export function paintedRelightTable(): Uint8Array {
  const idx = paletteIndexLut();
  const out = new Uint8Array(PALETTE_U32.length * RELIGHT_BINS);
  const nearest = (ramp: readonly number[], target: number, from = 0, to = ramp.length - 1): number => {
    let best = from;
    let bestD = Infinity;
    for (let i = from; i <= to; i++) {
      const d = Math.abs(luma(ramp[i]!) - target);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    return best;
  };
  const stone = PAL.stone;
  for (const name of RAMP_NAMES) {
    const own = PAL[name];
    const chain = RELIGHT_CHAIN[name] ?? own;
    const top = name === 'blood' ? BLOOD_LIT_MAX : chain.length - 1;
    const mid = Math.floor(chain.length / 2);
    for (const c of own) {
      const p = idx[quantizeKey(c)]!;
      const step = chain.indexOf(c);
      for (let bin = 0; bin < RELIGHT_BINS; bin++) {
        const l = ((bin + 0.5) / RELIGHT_BINS) * RELIGHT_MAX;
        const shift = nearest(chain, luma(chain[mid]!) * l) - mid;
        const to = step + shift;
        let lit: number;
        if (to < 0) lit = name === 'stone' ? stone[0]! : stone[nearest(stone, luma(c) * l, 0, 5)]!;
        // (a step above BLOOD_LIT_MAX is only ever painted emissive; lit, nothing climbs past it)
        else lit = chain[Math.min(top, to)]!;
        out[p * RELIGHT_BINS + bin] = idx[quantizeKey(lit)]!;
      }
    }
  }
  return out;
}

export interface FpComposeOptions {
  /** light floor for actor pixels (default AMBIENT_ACTOR_FLOOR); null = none */
  actorFloor?: RGB | null;
  /** skip the relight: show the albedo as it is (debug) */
  unlit?: boolean;
  /**
   * assets v2 (ADR 0036): a painted vista shown where the frame looks at nothing (through an opening, past the
   * map's edge) instead of the void colour: palette colours, its middle on the view axis at the horizon row.
   * It is a matte with its own value plan — never relit, never fogged; outside the image the void colour stays.
   */
  backdrop?: PixelBuffer;
}

/**
 * Relight `g.albedo` with the light buffer `rgb` (w·h·3 multipliers), fog it by depth and write the palette-clamped
 * result into `out`.
 */
export function composeFrame(
  out: Uint32Array,
  g: FpGBuffer,
  view: FpView,
  rgb: Float32Array,
  fog: FpFog,
  ambient: RGB,
  rayDx: Float64Array,
  rayDy: Float64Array,
  scratch: FpComposeScratch,
  opts: FpComposeOptions = {},
): void {
  const W = g.w;
  const H = g.h;
  // fog parameters
  const max = Math.max(0, Math.min(1, fog.max ?? 0.85));
  const steps = Math.max(1, Math.min(16, Math.round(fog.steps ?? 5)));
  const edge = Math.max(0.0001, Math.min(1, fog.edge ?? 0.35));
  const keep = 1 - Math.max(0, Math.min(1, fog.emissiveKeep ?? 0.6));
  const floorAmt = Math.max(0, fog.floor ?? 0.25);
  const floorH = Math.max(1e-3, fog.floorHeight ?? 0.4);
  const fogColor = fogColorUnder(fog, ambient);
  const key = `${fogColor}|${max}|${steps}`;
  if (!scratch.fog || scratch.fog.key !== key) scratch.fog = buildFogTable(fogColor, max, steps);
  const fogTable = scratch.fog.table;
  const voidColor = ((fog.voidColor ?? PALETTE_U32[1]!) | 0xff000000) >>> 0;
  const th = scratch.thresholds;
  for (let i = 0; i < 16; i++) th[i] = ((BAYER4[i]! + 0.5) / 16 - 0.5) * edge + 0.5;
  const colLen = scratch.colLen;
  for (let x = 0; x < W; x++) colLen[x] = Math.sqrt(rayDx[x]! * rayDx[x]! + rayDy[x]! * rayDy[x]!);
  const start = fog.start;
  const invRange = 1 / Math.max(1e-6, fog.end - fog.start);
  const invEnd = 1 / Math.max(1e-6, fog.end);
  const invFloorH = 1 / floorH;
  const fogOn = max > 0;
  const mist = fogOn && floorAmt > 0;

  // relight tables (all read through locals: no module bindings inside the loop)
  const rel = (scratch.relight ??= relightIndexTable());
  const soft = (scratch.baked ??= bakedBins());
  const painted = (scratch.painted ??= paintedRelightTable());
  const idx = paletteIndexLut();
  const qlut = quantizeLut();
  const pal = PALETTE_U32;
  const NP = FP_PALETTE_SIZE;
  const BINS = RELIGHT_BINS;
  const CLS = RELIGHT_CLASSES;
  const binScale = BINS / RELIGHT_MAX;
  const unlit = opts.unlit === true;
  const floor = opts.actorFloor === undefined ? AMBIENT_ACTOR_FLOOR : opts.actorFloor;
  const hasFloor = floor !== null;
  const fr = floor ? floor[0] : 0;
  const fg = floor ? floor[1] : 0;
  const fb = floor ? floor[2] : 0;

  const alb = g.albedo.data;
  const depth = g.depth;
  const nrm = g.normal;
  const emi = g.emissive;
  const act = g.actor;
  const eye = view.eye;
  const hor = view.horizon;
  const invFocal = 1 / view.focal;
  const back = opts.backdrop;
  const backX = back ? Math.round(W / 2 - back.w / 2) : 0;
  const backY = back ? Math.round(hor - back.h / 2) : 0;
  // memo of the last light value → (bin, class): neighbouring pixels mostly share a band
  let mr = -1;
  let mg = -1;
  let mb = -1;
  let mbin = 0;
  let mcls = 0;
  for (let y = 0; y < H; y++) {
    const rk = (hor - (y + 0.5)) * invFocal;
    const brow = (y & 3) << 2;
    let i = y * W;
    for (let x = 0; x < W; x++, i++) {
      if (nrm[i] === 0) {
        if (back) {
          const bx = x - backX;
          const by = y - backY;
          const bc = bx >= 0 && by >= 0 && bx < back.w && by < back.h ? back.data[by * back.w + bx]! : 0;
          out[i] = bc >>> 24 !== 0 ? bc : voidColor;
        } else out[i] = voidColor;
        continue;
      }
      let c = alb[i]!;
      let p = idx[(((c & 255) >> 2) << 12) | ((((c >>> 8) & 255) >> 2) << 6) | (((c >>> 16) & 255) >> 2)]!;
      const exact = p >= 0 && pal[p] === c;
      const e = emi[i]!;
      if (e === 0 && !unlit) {
        const k = i * 3;
        let lr = rgb[k]!;
        let lg = rgb[k + 1]!;
        let lb = rgb[k + 2]!;
        const flags = act[i]!;
        if (hasFloor && (flags & 1) !== 0) {
          if (lr < fr) lr = fr;
          if (lg < fg) lg = fg;
          if (lb < fb) lb = fb;
        }
        if (exact) {
          if (lr !== mr || lg !== mg || lb !== mb) {
            mr = lr;
            mg = lg;
            mb = lb;
            let bin = ((0.3 * lr + 0.59 * lg + 0.11 * lb) * binScale) | 0;
            bin = bin < 0 ? 0 : bin >= BINS ? BINS - 1 : bin;
            // light hue class (same rules as lightClass in src/render/pixel/relight.ts)
            const mx = lr > lg ? (lr > lb ? lr : lb) : lg > lb ? lg : lb;
            let cls = 0;
            if (mx <= 0.0001) cls = 0;
            else if (lr > lg * 2 && lr > lb * 2) cls = 6;
            else if (lg > lr * 1.35 && lb > lr * 1.2) cls = 3;
            else if (lg > lr * 1.3 && lg > lb * 1.15 && lb < lr) cls = 5;
            else if (lb > lg * 1.2 && lr > lg * 1.05) cls = 4;
            else if (lr - lb > 0.2 * mx) cls = 1;
            else if (lb - lr > 0.15 * mx) cls = 2;
            mbin = bin;
            mcls = cls;
          }
          // a pre-lit (v2) pixel: the level eased toward 1 by its grade (see bakedBins); grade 0 is the identity.
          // A painted figure (grade ≥ 2: the v2 actors) keeps its value plan and its materials (paintedRelightTable)
          const grade = (flags >> 1) & 3;
          if (grade >= 2) p = painted[p * BINS + soft[grade * BINS + mbin]!]!;
          else p = rel[(p * BINS + (grade > 0 ? soft[grade * BINS + mbin]! : mbin)) * CLS + mcls]!;
        } else {
          let r = (c & 255) * lr;
          let gg = ((c >>> 8) & 255) * lg;
          let b = ((c >>> 16) & 255) * lb;
          r = r > 255 ? 255 : r;
          gg = gg > 255 ? 255 : gg;
          b = b > 255 ? 255 : b;
          c = qlut[((r >> 2) << 12) | ((gg >> 2) << 6) | (b >> 2)]!;
          p = idx[(((c & 255) >> 2) << 12) | ((((c >>> 8) & 255) >> 2) << 6) | (((c >>> 16) & 255) >> 2)]!;
        }
      } else if (!exact) {
        c = qlut[(((c & 255) >> 2) << 12) | ((((c >>> 8) & 255) >> 2) << 6) | (((c >>> 16) & 255) >> 2)]!;
        p = idx[(((c & 255) >> 2) << 12) | ((((c >>> 8) & 255) >> 2) << 6) | (((c >>> 16) & 255) >> 2)]!;
      }
      let level = 0;
      if (fogOn) {
        const dd = depth[i]!;
        const dist = dd * colLen[x]!;
        let f = (dist - start) * invRange;
        if (f < 0) f = 0;
        else if (f > 1) f = 1;
        if (mist) {
          const z = eye + rk * dd;
          if (z < floorH) {
            const near = dist * invEnd;
            f += floorAmt * (1 - (z < 0 ? 0 : z) * invFloorH) * (near > 1 ? 1 : near);
            if (f > 1) f = 1;
          }
        }
        if (e !== 0) f *= keep;
        const s = f * steps;
        level = s | 0;
        if (s - level > th[brow | (x & 3)]!) level++;
      }
      out[i] = fogTable[level * NP + p]!;
    }
  }
}
