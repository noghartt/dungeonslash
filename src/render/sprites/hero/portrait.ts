// The hero's portrait for the HUD, the village summary and the character sheet: a head-and-shoulders bust drawn
// for its size (32, 48 or 64 px), not a scaled-up body. It follows the same look as the paper doll: origin face and
// hair, the headwear actually worn (or the origin's hat/hood), the chest's material and collar, the eye states,
// blood by `condition.bloodied` (never with gore off), Death's Door pallor and the mind's tint. Facing right,
// lit from the upper left like everything else. Pure and deterministic; cached per drawn look + size.
//
// All shapes are authored in a 64-unit square and multiplied by `size / 64`, so every size is rasterised from the
// geometry itself (polygons and ellipses at the target resolution), then outlined in ink like any sprite.

import { PixelBuffer } from '../../pixel/buffer';
import { cachedCanvas } from '../../pixel/canvas';
import { bayer4 } from '../../pixel/dither';
import { tone, type Material } from '../../pixel/materials';
import { INK, PAL, shiftColor } from '../../pixel/palette';
import { outline } from '../../pixel/post';
import { hash3 } from '../../pixel/prng';
import type { ItemBaseId, OriginId } from '../../../data/ids';
import type { EyeVisual, HeroLook } from '../types';
import { chestLook, textured, type ChestLook } from './armor';
import { HAIR } from './heads';
import { v2SkinImage } from '../../v2/icons';

const S = PAL.stone;
const R = PAL.rust;
const B = PAL.bone;
const BL = PAL.blood;
const ST = PAL.steel;
const G = PAL.gold;
const V = PAL.violet;
const T = PAL.teal;
const F = PAL.flesh;

export type PortraitSize = 32 | 48 | 64;

export interface PortraitOptions {
  size?: PortraitSize;
  /**
   * a 2 px iron frame with gold rivets (default false: the UI frames it). Assets v2 (ADR 0036): while the v2 set
   * is chosen and the pack has `portrait-frame-<size>` (assets/v2/ui), that frame is laid over the bust instead —
   * the bust itself stays the hero's own (origin, headwear, eyes, blood: what the frame must not hide).
   */
  frame?: boolean;
}

/** The pack's portrait frame for a size, when it is in effect right now. */
function v2Frame(size: number): PixelBuffer | undefined {
  return v2SkinImage(`portrait-frame-${size}`, size, size);
}

type Wear = 'tricorn' | 'mask' | 'slouch' | 'hoodViolet' | 'hoodLeather' | 'sallet' | 'greathelm' | 'plague' | 'crown';

const ORIGIN_WEAR: Record<OriginId, Wear[]> = {
  templar: [],
  hunter: ['tricorn', 'mask'],
  occultist: ['hoodViolet'],
  gravedigger: ['slouch'],
};

/** Headwear drawn per head base (a test keeps it in step with the item registry). */
export const ITEM_WEAR: Partial<Record<ItemBaseId, Wear[]>> = {
  leather_hood: ['hoodLeather'],
  iron_sallet: ['sallet'],
  plague_doctor_mask: ['plague'],
  templar_greathelm: ['greathelm'],
  bone_crown: ['crown'],
};

/** Blood shown, after the gore setting, in tenths: the key and the drawing both use exactly this value. */
function bloodOf(c: HeroLook['condition']): number {
  const raw = c.gore === 'off' ? 0 : (c.bloodied ?? 0) * (c.gore === 'reduced' ? 0.5 : 1);
  return Math.round(Math.max(0, Math.min(1, raw)) * 10) / 10;
}

/** What the portrait is drawn from (copied: callers may keep mutating their look). */
function portraitKey(look: HeroLook, size: number, frame: boolean): string {
  const c = look.condition;
  return JSON.stringify([
    look.origin,
    look.equipment.head?.baseId,
    look.equipment.chest?.baseId,
    look.eyes.eyeL,
    look.eyes.eyeR,
    bloodOf(c),
    !!c.deathsDoor,
    c.mind ?? 'steady',
    c.gore ?? 'full',
    size,
    // the frame's art: a portrait framed by the pack is another picture than one framed in iron
    frame ? (v2Frame(size) ? 'v2' : true) : false,
  ]);
}

const cache = new Map<string, PixelBuffer>();
const CACHE = 64;

/**
 * The hero's bust at 32, 48 or 64 px (default 48), cached per look and size. Returns a shared buffer: copy it
 * before drawing on it.
 */
export function heroPortrait(look: HeroLook, opts: PortraitOptions = {}): PixelBuffer {
  const size = opts.size ?? 48;
  const frame = !!opts.frame;
  const key = portraitKey(look, size, frame);
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const buf = drawPortrait(look, size, frame);
  cache.set(key, buf);
  if (cache.size > CACHE) cache.delete(cache.keys().next().value!);
  return buf;
}

/** Drop every cached portrait buffer (tests; or to free memory when leaving a run). */
export function clearHeroPortraits(): void {
  cache.clear();
}

/** The portrait as a cached canvas for the DOM UI (`<Icon source={…} />` or drawImage). Never draw on it. */
export function heroPortraitCanvas(look: HeroLook, opts: PortraitOptions = {}): HTMLCanvasElement {
  const size = opts.size ?? 48;
  return cachedCanvas(`hero-portrait:${portraitKey(look, size, !!opts.frame)}`, () => heroPortrait(look, opts));
}

// ---- drawing -----------------------------------------------------------------------------------------------------

type Pt = readonly [number, number];

/** The bust is drawn ZOOM times larger than the frame and cropped around the face: a big, readable head. */
const ZOOM = 1.3;

function drawPortrait(look: HeroLook, size: number, frame: boolean): PixelBuffer {
  const big = Math.round(size * ZOOM);
  const u = big / 64;
  const P = (pts: readonly Pt[]): [number, number][] => pts.map(([x, y]) => [x * u, y * u]);
  const fig = new PixelBuffer(big, big);
  /** fill shaded by a material, lit from the upper left around (cx, cy) with radius r (units) */
  const lit = (m: Material, cx: number, cy: number, r: number, bias = 0) => (x: number, y: number) =>
    tone(m, ((cx * u - x) * 0.75 + (cy * u - y) * 0.65) / (r * u) + bias, x, y);
  const poly = (pts: readonly Pt[], f: number | ((x: number, y: number) => number)) => fig.fillPolygon(P(pts), f);
  const ell = (cx: number, cy: number, rx: number, ry: number, f: number | ((x: number, y: number) => number)) =>
    fig.fillEllipse(Math.round((cx - rx) * u), Math.round((cy - ry) * u), Math.max(1, Math.round(rx * 2 * u)), Math.max(1, Math.round(ry * 2 * u)), f);
  const line = (a: Pt, b: Pt, c: number) => fig.line(Math.round(a[0] * u), Math.round(a[1] * u), Math.round(b[0] * u), Math.round(b[1] * u), c);
  const dot = (x: number, y: number, c: number) => fig.set(Math.floor(x * u), Math.floor(y * u), c);

  const origin = look.origin;
  const wear = (look.equipment.head ? ITEM_WEAR[look.equipment.head.baseId] : undefined) ?? ORIGIN_WEAR[origin];
  const has = (w: Wear) => wear.includes(w);
  const closed = has('greathelm');
  const hooded = has('hoodViolet') || has('hoodLeather') || has('plague');
  const chest = chestLook(look.equipment.chest?.baseId);
  const c = look.condition;
  const gore = c.gore ?? 'full';
  const blood = bloodOf(c);
  const pale = !!c.deathsDoor;
  const skin: Material = pale ? { ramp: 'bone', base: 3, shadow: 2, light: 1, soft: true } : { ramp: 'flesh', base: hooded ? 2 : 3, shadow: 1, light: 1, soft: true };

  // ---- hood / drape behind the head
  const hoodMat: Material | undefined = has('hoodViolet') ? { ramp: 'violet', base: 1, shadow: 1, light: 1 } : has('hoodLeather') || has('plague') ? { ramp: 'rust', base: 2, shadow: 1, light: 1 } : undefined;
  if (hoodMat) {
    poly([[6, 64], [8, 50], [14, 40], [15, 26], [19, 15], [27, 8], [37, 6], [46, 10], [51, 18], [51, 30], [48, 40], [52, 48], [60, 54], [62, 64]], lit(hoodMat, 26, 18, 26));
  }

  // ---- bust: shoulders in the chest's material, the collar, the cape and straps
  bust(fig, chest, u, P, lit, line);

  // ---- neck and head
  poly([[28.5, 34], [38.5, 37.5], [39.5, 47], [28, 47]], (x, y) => tone(skin, y < 41 * u ? -1.1 : -0.6, x, y));
  if (!closed) {
    const head: Pt[] = [[21, 22], [25, 13], [33, 9], [42, 12], [46, 19], [47.5, 23], [46.8, 25.5], [50, 30.5], [47.4, 31.8], [47.8, 33.2], [46.6, 34.6], [47.2, 35.8], [45.2, 39.6], [41, 41.6], [31, 38.5], [25, 36], [21.5, 31]];
    // modelled from the upper left: temple, brow and upper cheek lit; the face front mid; jaw, chin and the
    // underside in shadow (soft material: dithered where the planes meet)
    poly(head, (x, y) => {
      const X = x / u;
      const Y = y / u;
      let t = 0.15;
      if (Y < 31 && X < 38.5 - (Y - 16) * 0.25) t = 0.75;
      if (Y > 36.5 || (X < 33 && Y > 32) || X < 24.5) t = -0.35;
      if (Y > 39.5 || (X < 30 && Y > 35)) t = -0.75;
      return tone(skin, t, x, y);
    });
    // ear, eye sockets under the brow, cheekbone, jaw shadow
    if (!hooded) {
      ell(28.5, 27.5, 2.6, 4, lit(skin, 27, 25, 4, -0.3));
      ell(28.8, 27.8, 1, 2, tone(skin, -0.9));
    }
    ell(39.8, 25, 3.6, 2.2, tone(skin, -0.5));
    ell(45.4, 24.8, 1.6, 1.8, tone(skin, -0.5));
    line([35.5, 31.5], [41.5, 32.6], tone(skin, -0.5));
    dot(38, 28.8, tone(skin, 0.9));
    dot(39, 28.8, tone(skin, 0.9));
    line([31, 38.3], [41, 41.2], tone(skin, -0.9));
    dot(43, 39, tone(skin, 0.6));
    // brows, nose, mouth
    const hair = HAIR[origin];
    line([36.5, 22.2], [41.8, 21.6], pale ? S[2]! : hair[0]);
    line([44.4, 21.8], [46.6, 22.4], pale ? S[2]! : hair[0]);
    // the nose: lit ridge, shadowed underside and nostril
    line([46.6, 25.6], [49.2, 30.2], tone(skin, 0.7));
    dot(49.2, 29.6, tone(skin, 1.2));
    line([45.2, 27], [46.6, 31.2], tone(skin, -0.6));
    dot(46.4, 31, tone(skin, -1.2));
    // mouth: a dark parting line, the lower lip catching light
    line([42.2, 34.6], [46.2, 34.4], pale ? S[1]! : F[0]!);
    line([43, 35.6], [45.8, 35.5], tone(skin, 0.4));
    if (pale) {
      // hollow eyes
      ell(39.6, 26.4, 3.4, 2.1, S[2]!);
      ell(45.4, 25.8, 1.4, 1.5, S[2]!);
    }
    // hair: a cap over the crown and down the nape (not under a hood or closed helm)
    if (!hooded) {
      // a ragged fringe over the brow, a sideburn by the ear
      poly([[20.5, 31], [20, 21], [23.5, 13.5], [30, 8.8], [38, 8.6], [43.5, 11.5], [45.5, 16], [43.2, 14.8], [42, 17.6], [39.6, 15.4], [37.2, 17.8], [35, 15.6], [32.2, 18.6], [30.6, 23.2], [31.2, 27.5], [29.6, 26.6], [27.4, 27], [26.4, 30.5], [25.2, 33]], (x, y) => {
        const s = ((26 * u - x) * 0.7 + (10 * u - y) * 0.7) / (12 * u);
        return s > 0.55 ? hair[2] : s > -0.35 ? hair[1] : hair[0];
      });
      // a few strands catching the light
      line([27, 11.5], [24, 17], hair[2]);
      line([33, 10], [31, 14], hair[2]);
    }
    // haggard: an ordered-dither third tone across the cheek, shadow under the eyes, the fold from nose to mouth
    for (let y = Math.floor(31 * u); y <= Math.floor(34 * u); y++) {
      for (let x = Math.floor(35.5 * u); x <= Math.floor(41.5 * u); x++) {
        const c0 = fig.get(x, y);
        const k = (y - 31 * u) / (3 * u); // denser toward the jaw
        if (c0 >>> 24 && c0 === tone(skin, 0.15, x, y) && bayer4(x, y) < 0.1 + k * 0.35) fig.set(x, y, tone(skin, -0.35, x, y));
      }
    }
    line([37, 27.4], [41.6, 27.2], tone(skin, -0.6));
    dot(44.8, 27, tone(skin, -0.6));
    line([46.6, 32], [44.2, 35.4], tone(skin, -0.55));
    // one mark per origin: the templar's sword scar, the hunter's weathered eye, the occultist's ink, the
    // gravedigger's stubble
    if (origin === 'templar') {
      line([35.6, 19.5], [39.8, 30.5], tone(skin, 1.1));
      line([35, 20], [39.2, 31], tone(skin, -1));
    } else if (origin === 'hunter') {
      line([35.2, 24.4], [36.6, 25.6], tone(skin, -0.8));
      line([35.4, 26.6], [36.8, 26.4], tone(skin, -0.8));
    } else if (origin === 'occultist') {
      // a sigil inked under the near eye and a line down the chin
      line([38, 30.2], [41, 30.2], V[3]!);
      dot(39.5, 31.2, V[3]!);
      line([44.6, 36], [44, 40.4], V[2]!);
    } else {
      for (let y = Math.floor(36 * u); y <= Math.floor(41.5 * u); y++) {
        for (let x = Math.floor(35 * u); x <= Math.floor(47 * u); x++) {
          const c0 = fig.get(x, y);
          const skinPx = c0 === tone(skin, 0.15, x, y) || c0 === tone(skin, -0.35, x, y) || c0 === tone(skin, -0.75, x, y);
          if (c0 >>> 24 && skinPx && bayer4(x + 1, y + 2) < 0.22) fig.set(x, y, pale ? S[3]! : F[1]!);
        }
      }
    }
    // eyes (the visor and the plague lenses decide what shows)
    const mode = has('sallet') ? 'visor' : has('plague') ? 'lenses' : 'open';
    if (mode !== 'lenses') {
      eye(fig, u, NEAR_EYE[0], NEAR_EYE[1], look.eyes.eyeR, true, gore);
      eye(fig, u, FAR_EYE[0], FAR_EYE[1], look.eyes.eyeL, false, gore);
    }
    if (look.eyes.eyeR === 'lost' || look.eyes.eyeL === 'lost') bandage(fig, u, mode === 'open' && !hooded, look.eyes.eyeR === 'lost', look.eyes.eyeL === 'lost', gore);
  }

  // ---- headwear over the head
  for (const w of wear) headwear(fig, w, u, P, lit, line, dot, look);

  // ---- blood and the Door
  if (blood > 0) splatter(fig, u, blood, look);
  if (pale && gore !== 'off' && !closed) {
    line([45.4, 35], [44.6, 40.5], BL[5]!);
    line([44.6, 40.5], [44.2, 43], BL[3]!);
  }

  // ---- ink outline, rim light from the upper left (gold for a virtuous mind)
  outline(fig);
  rimLight(fig, c.mind === 'virtuous' ? G[5]! : undefined);

  // ---- crop around the face: unit (34, 26) lands at 53% / 47% of the frame (hats keep their crown)
  const ox = Math.round(34 * u - size * 0.53);
  const oy = Math.round(26 * u - size * 0.47);
  const framed = fig.crop(ox, oy, size, size);

  // ---- composite over the niche
  const out = background(size, c.mind);
  if (c.mind === 'afflicted') afflictedGlow(out, framed);
  out.blit(framed, 0, 0);
  const painted = frame ? v2Frame(size) : undefined;
  if (painted) out.blit(painted, 0, 0);
  else if (frame) ironFrame(out);
  return out;
}

function bust(
  g: PixelBuffer,
  chest: ChestLook,
  u: number,
  P: (pts: readonly Pt[]) => [number, number][],
  lit: (m: Material, cx: number, cy: number, r: number, bias?: number) => (x: number, y: number) => number,
  line: (a: Pt, b: Pt, c: number) => void,
): void {
  const shoulders: Pt[] = [[0, 64], [0, 56], [6, 50], [17, 45.5], [27, 43.5], [40, 43.5], [51, 46], [59, 51], [64, 56], [64, 64]];
  g.fillPolygon(P(shoulders), (x, y) => textured(chest.torso, chest.texture, ((24 * u - x) * 0.6 + (44 * u - y) * 0.6) / (20 * u), x, y));
  // the far shoulder seam and the near arm's edge
  line([12, 48], [10, 64], tone(chest.torso, -1));
  line([52, 47.5], [55, 64], tone(chest.torso, -1));
  if (chest.plate) {
    line([33, 47], [35, 64], ST[7]!);
    line([32, 47], [34, 64], ST[6]!);
  }
  if (chest.trim !== undefined) {
    line([40, 44], [44, 64], chest.trim);
    line([27, 44], [24, 64], chest.trim);
  }
  if (chest.lacing) for (let y = 49; y < 63; y += 3) line([36, y], [38, y + 1.5], R[5]!);
  if (chest.bandolier) {
    line([14, 47], [46, 64], R[4]!);
    line([14, 48.5], [44, 64], R[2]!);
    for (let i = 1; i < 5; i++) g.set(Math.round((14 + i * 7) * u), Math.round((47.5 + i * 3.6) * u), ST[7]!);
  }
  if (chest.cape) {
    g.fillPolygon(P([[0, 58], [4, 50], [14, 45], [26, 43], [24, 50], [14, 56], [4, 62]]), lit(chest.cape, 10, 46, 10));
    g.fillPolygon(P([[42, 43.5], [54, 46], [62, 52], [58, 56], [48, 52], [42, 50]]), lit(chest.cape, 50, 46, 10, -0.2));
  }
  if (chest.emblem === 'occult') {
    line([32, 54], [38, 54], G[4]!);
    line([32, 56], [38, 56], G[4]!);
    g.set(Math.round(35 * u), Math.round(55 * u), BL[5]!);
  }
  // collar closing the neck
  const col = chest.collar;
  const mat = col === 'shirt' && chest.texture === 'leather' ? ({ ramp: 'bone', base: 3, shadow: 1, light: 1 } as Material) : chest.torso;
  if (col === 'high') g.fillPolygon(P([[24, 47], [26, 37], [31, 40], [38, 41], [43, 37], [44, 47]]), lit(mat, 28, 40, 8));
  else if (col === 'cowl') g.fillPolygon(P([[20, 48], [24, 41], [33, 43.5], [43, 41], [48, 48], [34, 50]]), lit(mat, 28, 42, 10));
  else if (col === 'coif') g.fillPolygon(P([[22, 48], [25, 39], [30, 36], [40, 39], [44, 48]]), (x, y) => textured(mat, 'mail', ((28 * u - x) + (38 * u - y)) / (10 * u), x, y));
  else if (col === 'gorget') {
    g.fillPolygon(P([[23, 48], [25, 40], [41, 41], [44, 48]]), lit(mat, 28, 41, 9));
    line([24.5, 43.5], [43, 44], ST[7]!);
    line([24, 46.5], [43.5, 47], ST[2]!);
  } else if (col === 'band') {
    g.fillPolygon(P([[25, 47], [26, 40], [41, 41.5], [42, 47]]), lit(mat, 28, 41, 8));
    line([26, 40], [41, 41.5], chest.trim ?? G[3]!);
  } else g.fillPolygon(P([[26, 47], [28, 41], [34, 45], [40, 41], [42, 47], [34, 49]]), lit(mat, 30, 42, 8));
}

/** The eyes in 64-unit space: the near (right) eye and the far (left) one, as on the doll. */
const NEAR_EYE: Pt = [39.6, 25.4];
const FAR_EYE: Pt = [45.3, 24.9];

/** Where a 64-unit point of the bust lands in a portrait of this size (pixel coordinates; tests and overlays). */
export function portraitPixel(size: number, x: number, y: number): [number, number] {
  const u = Math.round(size * ZOOM) / 64;
  return [Math.floor(x * u) - Math.round(34 * u - size * 0.53), Math.floor(y * u) - Math.round(26 * u - size * 0.47)];
}

/** The portrait pixel at the centre of an eye (`near` = the hero's right eye). */
export function portraitEyePixel(size: number, near: boolean): [number, number] {
  const [x, y] = near ? NEAR_EYE : FAR_EYE;
  return portraitPixel(size, x, y);
}

/**
 * One eye at (x, y) units; the near eye is larger. Each state keeps the cue it has on the doll; with gore off an
 * injured eye is a bruised, swollen slit instead of a bleeding one.
 */
function eye(g: PixelBuffer, u: number, x: number, y: number, state: EyeVisual, near: boolean, gore: string): void {
  const w = near ? 3 : 1.6;
  const h = near ? 1.6 : 1.3;
  // the upper lid's shadow line above every eye state
  g.fillRect(Math.floor((x - w / 2) * u), Math.floor((y - h / 2) * u) - 1, Math.max(1, Math.round(w * u)), 1, F[0]!);
  const px = (xx: number, yy: number, c: number) => g.set(Math.floor(xx * u), Math.floor(yy * u), c);
  const box = (cx: number, cy: number, ww: number, hh: number, c: number) => {
    const x0 = Math.floor((cx - ww / 2) * u);
    const y0 = Math.floor((cy - hh / 2) * u);
    g.fillRect(x0, y0, Math.max(1, Math.round(ww * u)), Math.max(1, Math.round(hh * u)), c);
  };
  switch (state) {
    case 'intact':
      box(x, y, w, h, B[6]!);
      box(x + w * 0.25, y, w * 0.45, h, S[0]!);
      break;
    case 'injured':
      if (gore === 'off') {
        box(x, y, w + 1.6, h + 1.6, V[2]!);
        box(x, y + h * 0.2, w, h * 0.5, S[1]!);
        break;
      }
      box(x, y, w, h, BL[4]!);
      box(x + w * 0.25, y, w * 0.45, h, BL[2]!);
      // blood running down the cheek
      for (let k = 1; k <= (near ? 6 : 3); k++) px(x - 0.3, y + h / 2 + k * 0.9, k < 3 ? BL[5]! : BL[4]!);
      break;
    case 'lost':
      box(x, y, w + 0.6, h + 0.6, INK);
      break;
    case 'glass':
      box(x, y, w, h, T[6]!);
      px(x - w / 2 + 0.3, y - h / 2 + 0.2, T[7]!);
      break;
    case 'eldritch':
      box(x, y, w + 1.4, h + 1.4, V[4]!);
      box(x, y, w, h, V[6]!);
      px(x, y, T[7]!);
      break;
  }
}

/**
 * A lost eye's bandage: a pad over each lost socket and a strap to a knot at the back of the head (under the hat
 * brim, over the hair). With only the far eye lost the strap runs above the near eye, which stays uncovered.
 */
function bandage(g: PixelBuffer, u: number, full: boolean, nearLost: boolean, farLost: boolean, gore: string): void {
  const t = Math.max(1, Math.round(1.8 * u));
  const end: Pt = full ? [22, 18] : [30, 21];
  const path: Pt[] = nearLost ? [[44, 25], end] : [[46.5, 24.2], [41.5, 21.6], end];
  for (let s = 0; s + 1 < path.length; s++) {
    const a = path[s]!;
    const b = path[s + 1]!;
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * u) + 1;
    for (let i = 0; i <= n; i++) {
      const k = i / n;
      const x = Math.round((a[0] + (b[0] - a[0]) * k) * u);
      const y = Math.round((a[1] + (b[1] - a[1]) * k) * u);
      for (let d = 0; d < t; d++) if (g.get(x, y + d) >>> 24) g.set(x, y + d, d === 0 ? B[6]! : B[4]!);
    }
  }
  const pad = (cx: number, cy: number, w: number, h: number) => {
    g.fillRect(Math.round((cx - w / 2) * u), Math.round((cy - h / 2) * u), Math.max(2, Math.round(w * u)), Math.max(2, Math.round(h * u)), B[5]!);
    // a seep of blood through the pad (not with gore off)
    if (gore !== 'off') g.set(Math.round(cx * u), Math.round((cy + 0.3) * u), BL[4]!);
  };
  if (nearLost) pad(NEAR_EYE[0], NEAR_EYE[1], 4.4, 3.2);
  if (farLost) pad(FAR_EYE[0] + 0.2, FAR_EYE[1], 2.4, 2.8);
  if (full) g.fillRect(Math.round(20.5 * u), Math.round(17 * u), Math.max(1, Math.round(2 * u)), Math.max(2, Math.round(3 * u)), B[5]!);
}

function headwear(
  g: PixelBuffer,
  w: Wear,
  u: number,
  P: (pts: readonly Pt[]) => [number, number][],
  lit: (m: Material, cx: number, cy: number, r: number, bias?: number) => (x: number, y: number) => number,
  line: (a: Pt, b: Pt, c: number) => void,
  dot: (x: number, y: number, c: number) => void,
  look: HeroLook,
): void {
  const poly = (pts: readonly Pt[], f: number | ((x: number, y: number) => number)) => g.fillPolygon(P(pts), f);
  const HAT: Material = { ramp: 'stone', base: 3, shadow: 2, light: 2 };
  const STEEL: Material = { ramp: 'steel', base: 5, shadow: 2, light: 2, specular: true };
  switch (w) {
    case 'tricorn':
      poly([[22, 14.5], [23, 6], [30, 2.5], [40, 2.5], [45.5, 6], [46.5, 14.5]], lit(HAT, 28, 4, 12));
      poly([[11, 15.5], [20, 12.5], [34, 11.8], [49, 12.6], [57, 15], [53, 18.5], [44, 17.6], [34, 17.2], [23, 17.8], [14, 19.5]], lit(HAT, 22, 13, 18, -0.2));
      line([11, 15.5], [20, 12.5], S[6]!);
      line([49, 12.6], [57, 15], S[5]!);
      line([23, 13.2], [46, 13.2], G[4]!);
      dot(40, 13, G[6]!);
      break;
    case 'mask':
      poly([[36.5, 28.5], [48.5, 29], [50.8, 31.2], [48, 36.5], [44.6, 41.2], [38, 41.8], [33, 36.6]], lit({ ramp: 'blood', base: 3, shadow: 1, light: 1 }, 40, 30, 7));
      line([37, 29.4], [48.2, 29.8], BL[5]!);
      break;
    case 'slouch':
      poly([[22, 15.5], [24, 6], [32, 2.8], [41, 4.6], [45.5, 9.5], [46.5, 15.5]], lit({ ramp: 'rust', base: 2, shadow: 1, light: 1 }, 28, 5, 12));
      poly([[9, 17], [22, 14.5], [36, 14.2], [52, 14.8], [58, 17.6], [48, 20.2], [34, 19.6], [20, 20.4], [10, 20]], lit({ ramp: 'rust', base: 2, shadow: 1, light: 1 }, 20, 15, 18, -0.3));
      line([23, 14.2], [46, 14.4], S[1]!);
      break;
    case 'hoodViolet':
    case 'hoodLeather': {
      const m: Material = w === 'hoodViolet' ? { ramp: 'violet', base: 1, shadow: 1, light: 1 } : { ramp: 'rust', base: 2, shadow: 1, light: 1 };
      // the hood's front rim over the brow and down the side of the face, the face in its shadow
      poly([[19, 34], [18, 20], [24, 10], [34, 6.5], [44, 9], [50, 17], [48.5, 21], [44, 15.5], [35, 13.2], [29, 16], [26, 23], [25.5, 33]], lit(m, 26, 10, 16));
      line([48.5, 21], [44, 15.5], tone(m, 1));
      break;
    }
    case 'sallet':
      poly([[19, 31], [19.5, 18], [25, 10], [34, 6.8], [43, 8.8], [48, 14], [49.6, 21.5], [49.6, 27], [46, 28.2], [37, 28], [30, 27.4], [25.5, 32.5], [27, 38.5], [20.5, 40.5]], lit(STEEL, 28, 10, 16));
      // a rolled rim at the brow, rivets along it
      line([30, 27.6], [49.6, 27.4], ST[2]!);
      for (const x of [24, 31, 44]) dot(x, x < 30 ? 30 : 26.4, ST[7]!);
      line([35.5, 24.6], [49.8, 24.2], INK);
      line([35.5, 25.4], [49.8, 25], S[0]!);
      line([27, 10.5], [40, 8], ST[8]!);
      // eyes glint through the slit only when they are special
      if (look.eyes.eyeR === 'eldritch') dot(40, 24.8, V[6]!);
      if (look.eyes.eyeR === 'glass') dot(40, 24.8, T[6]!);
      break;
    case 'greathelm':
      poly([[19.5, 10], [46.5, 10], [48.8, 14], [48.8, 41], [19.5, 41]], lit(STEEL, 27, 12, 18));
      line([19.5, 10], [46.5, 10], ST[8]!);
      line([30, 24], [49, 24], INK);
      line([30, 25], [49, 25], INK);
      line([41, 24], [41, 35], INK);
      line([42, 24], [42, 35], S[0]!);
      line([38, 14], [38, 22], G[4]!);
      line([35, 18], [41, 18], G[4]!);
      for (const [x, y] of [[44, 30], [46, 30], [44, 33], [46, 33]] as const) dot(x, y, INK);
      for (const [x, y] of [[21.5, 12.5], [21.5, 38.5], [46.5, 38.5]] as const) dot(x, y, ST[7]!);
      if (look.eyes.eyeR === 'eldritch' || look.eyes.eyeL === 'eldritch') dot(44, 24.4, V[6]!);
      else if (look.eyes.eyeR === 'glass' || look.eyes.eyeL === 'glass') dot(44, 24.4, T[6]!);
      break;
    case 'plague': {
      const LEATHER: Material = { ramp: 'rust', base: 1, shadow: 1, light: 1 };
      // the beak, the brass-rimmed lenses, a brimmed hat
      poly([[44, 24.5], [52, 28], [61, 40.5], [57, 41.5], [47, 37], [41.5, 33]], lit(LEATHER, 46, 26, 10));
      line([44, 24.5], [61, 40.5], R[3]!);
      for (const [cx, cy, r] of [[39.6, 25.4, 3], [45.6, 24.8, 1.9]] as const) {
        g.fillEllipse(Math.round((cx - r) * u), Math.round((cy - r) * u), Math.max(2, Math.round(r * 2 * u)), Math.max(2, Math.round(r * 2 * u)), G[4]!);
        const ir = r * 0.62;
        const eld = look.eyes.eyeR === 'eldritch' || look.eyes.eyeL === 'eldritch';
        g.fillEllipse(Math.round((cx - ir) * u), Math.round((cy - ir) * u), Math.max(1, Math.round(ir * 2 * u)), Math.max(1, Math.round(ir * 2 * u)), eld ? V[6]! : T[4]!);
        dot(cx - ir * 0.5, cy - ir * 0.5, T[7]!);
      }
      poly([[22, 14.5], [24, 7], [32, 4.5], [41, 6], [45, 14.5]], lit(HAT, 28, 6, 12));
      poly([[12, 16], [34, 13.5], [56, 15.5], [50, 18.5], [34, 17.5], [16, 19]], lit(HAT, 24, 14, 18, -0.3));
      break;
    }
    case 'crown': {
      poly([[24, 13.5], [25, 10], [43, 10], [44, 13.5]], lit({ ramp: 'bone', base: 5, shadow: 2, light: 1 }, 30, 10, 10));
      for (const [x, h] of [[26, 5.5], [30.5, 4], [35, 3], [39.5, 4], [43, 5.5]] as const) {
        g.fillPolygon(P([[x - 1.6, 10.2], [x, h], [x + 1.6, 10.2]]), B[6]!);
        dot(x, h + 0.5, B[7]!);
      }
      for (const x of [28, 33, 38]) dot(x, 11.5, B[2]!);
      break;
    }
  }
}

/** Blood on the face and the shoulders, more as the fight goes on; placed by hash so it is the same every frame. */
function splatter(g: PixelBuffer, u: number, amount: number, look: HeroLook): void {
  const seed = look.origin.length * 31 + 7;
  const n = Math.round(amount * 16);
  for (let i = 0; i < n; i++) {
    const x = 22 + (hash3(i, 1, seed) % 30);
    const y = 18 + (hash3(i, 2, seed) % 44);
    const r = 0.6 + (hash3(i, 3, seed) % 10) / 10;
    const c = i % 3 === 0 ? BL[5]! : i % 3 === 1 ? BL[4]! : BL[3]!;
    const cx = Math.round(x * u);
    const cy = Math.round(y * u);
    const rr = Math.max(0, Math.round(r * u));
    for (let dy = -rr; dy <= rr; dy++) for (let dx = -rr; dx <= rr; dx++) if (dx * dx + dy * dy <= rr * rr && g.get(cx + dx, cy + dy) >>> 24) g.set(cx + dx, cy + dy, c);
  }
  if (amount > 0.5) {
    // a run from the scalp down the cheek
    for (let y = 16; y < 31; y += 1 / u) if (g.get(Math.round(41.5 * u), Math.round(y * u)) >>> 24) g.set(Math.round(41.5 * u), Math.round(y * u), y < 24 ? BL[5]! : BL[4]!);
  }
}

/** Pixels on the upper-left edge of the silhouette step up their ramp (or turn gold: a virtuous mind). */
function rimLight(g: PixelBuffer, gold?: number): void {
  const src = g.data.slice();
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      const c = src[y * g.w + x]!;
      if (!(c >>> 24) || c === INK) continue;
      const left = x > 0 ? src[y * g.w + x - 1]! : 0;
      const up = y > 0 ? src[(y - 1) * g.w + x]! : 0;
      const edge = left === INK || up === INK || !(left >>> 24) || !(up >>> 24);
      if (edge) g.data[y * g.w + x] = gold ?? shiftColor(c, 1);
    }
  }
}

/** The niche behind the bust: dark stone, lighter behind the head, a violet or warm cast for the mind. */
function background(size: number, mind: HeroLook['condition']['mind']): PixelBuffer {
  const g = new PixelBuffer(size, size);
  const ramp = mind === 'afflicted' ? V : mind === 'virtuous' ? R : S;
  const cx = size * 0.5;
  const cy = size * 0.38;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - cx, y - cy) / (size * 0.62);
      const v = 1.6 - d * 1.8 + (bayer4(x, y) - 0.5) * 0.8;
      g.data[y * size + x] = v > 1 ? ramp[2]! : v > 0.2 ? ramp[1]! : ramp[0]!;
    }
  }
  return g;
}

/** An afflicted mind: a ragged violet glow around the silhouette. */
function afflictedGlow(bg: PixelBuffer, fig: PixelBuffer): void {
  for (let y = 0; y < fig.h; y++) {
    for (let x = 0; x < fig.w; x++) {
      if (fig.get(x, y) >>> 24) continue;
      let near = false;
      for (let dy = -2; dy <= 2 && !near; dy++) for (let dx = -2; dx <= 2 && !near; dx++) if (fig.get(x + dx, y + dy) >>> 24) near = true;
      if (near && (x + y) % 2 === 0) bg.set(x, y, V[3]!);
    }
  }
}

function ironFrame(g: PixelBuffer): void {
  const { w, h } = g;
  g.strokeRect(0, 0, w, h, INK);
  g.strokeRect(1, 1, w - 2, h - 2, ST[3]!);
  g.hline(1, w - 2, 1, ST[5]!);
  g.vline(1, 1, h - 2, ST[5]!);
  for (const [x, y] of [[1, 1], [w - 2, 1], [1, h - 2], [w - 2, h - 2]] as const) g.set(x, y, G[4]!);
}
