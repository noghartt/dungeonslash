/**
 * Engine gore on v2 billboards (ADR 0036): the generated sprites carry only "grim" (stains, rot, bone); what a
 * fight does to a body is painted on top by the engine, from the same body state the procedural actors read, so
 * it obeys the gore setting — `off` paints nothing, `reduced` marks only what is ruined, small and dry, `full`
 * opens, soaks and drips. A severed part is CUT OUT of the cel and thrown as a gib of the figure's own pixels when
 * the rank's sheet has a body-part mask (`severParts`, `partGib` below); without a mask it is a soaked stump on
 * the sheet and the part flies off as the legacy gib.
 *
 * Pure and deterministic: the marks are a function of the cel, the wounds and a seed, and are cached per cel.
 */
import type { GoreLevel } from '../../../data/ids';
import { PixelBuffer } from '../../pixel/buffer';
import { PAL } from '../../pixel/palette';
import type { FpSprite } from '../../fp/types';
import { v2HasPart } from '../../v2/cels';

export interface WoundMark {
  /** where on the standing figure, world units from the feet (+ right on screen, + up) */
  right: number;
  up: number;
  kind: 'cut' | 'mangled' | 'stump';
}

export interface WoundOptions {
  gore: GoreLevel;
  /** the long dead leak dark ichor, the living bleed red */
  blood: 'fresh' | 'undead';
  /** it is bleeding now: longer drips */
  bleeding?: boolean;
  /** the figure is not standing (dying, dead): the marks are spread over what is there instead of on the parts */
  loose?: boolean;
  seed?: number;
}

/** Radius of a mark in world units. */
const SIZE: Record<WoundMark['kind'], number> = { cut: 0.03, mangled: 0.052, stump: 0.07 };

const RED = [PAL.blood[2]!, PAL.blood[3]!, PAL.blood[4]!, PAL.blood[5]!];
// the long dead leak what the gore world pours for them: the clotted end of the blood ramp (ART_DIRECTION §8)
const ICHOR = [PAL.blood[0]!, PAL.blood[1]!, PAL.blood[2]!, PAL.blood[3]!];

const hash = (x: number, y: number, s: number): number => {
  let h = (Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** The key of a set of marks under options: two calls with the same key paint the same pixels on the same cel. */
export function woundKey(marks: readonly WoundMark[], o: WoundOptions): string {
  return `${o.gore}|${o.blood}|${o.bleeding ? 1 : 0}|${o.loose ? 1 : 0}|${o.seed ?? 0}|${marks.map((m) => `${m.kind}:${m.right.toFixed(3)}:${m.up.toFixed(3)}`).join(',')}`;
}

const painted = new WeakMap<FpSprite, Map<string, FpSprite>>();
/** Painted variants kept per cel (each is a copy of the cel's pixels). */
const WOUNDS_PER_CEL = 6;

/**
 * `sprite` with the marks painted on its own pixels (never outside its silhouette, never over its emissives).
 * Returns the sprite itself when there is nothing to paint. Cached per sprite object and `woundKey`.
 */
export function paintWounds(sprite: FpSprite, marks: readonly WoundMark[], o: WoundOptions): FpSprite {
  if (o.gore === 'off' || marks.length === 0 || sprite.buf.w < 3) return sprite;
  const shown = o.gore === 'reduced' ? marks.filter((m) => m.kind !== 'cut') : marks;
  if (shown.length === 0) return sprite;
  const key = woundKey(shown, o);
  let per = painted.get(sprite);
  if (!per) painted.set(sprite, (per = new Map()));
  let out = per.get(key);
  if (out) return out;
  const buf = sprite.buf.clone();
  const { w, h, data } = buf;
  const em = sprite.emissive;
  const ramp = o.blood === 'undead' ? ICHOR : RED;
  const seed = o.seed ?? 1;
  const k = sprite.pxPerUnit;
  const solid = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < w && y < h && sprite.buf.data[y * w + x]! >>> 24 !== 0 && !(em && em[y * w + x]);
  const scale = o.gore === 'reduced' ? 0.62 : 1;
  shown.forEach((m, n) => {
    let cx = Math.round(sprite.ox + m.right * k);
    let cy = Math.round(sprite.oy - m.up * k);
    if (o.loose) {
      // a fallen body: somewhere on what is left of it
      for (let tries = 0; tries < 24; tries++) {
        const x = Math.floor(hash(n, tries, seed) * w);
        const y = Math.floor(hash(tries, n + 7, seed) * h);
        if (solid(x, y)) {
          cx = x;
          cy = y;
          break;
        }
      }
    }
    const r = Math.max(1.2, SIZE[m.kind] * k * scale);
    const reach = Math.ceil(r * 1.5);
    let lowest = -1;
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (!solid(x, y)) continue;
        // an uneven blot: wider than tall, its edge bitten by noise
        const d = Math.sqrt(dx * dx * 0.8 + dy * dy * 1.25) / r + (hash(x, y, seed + n) - 0.5) * 0.7;
        if (d > 1) continue;
        data[y * w + x] = o.gore === 'reduced' ? ramp[d < 0.5 ? 1 : 0]! : ramp[d < 0.3 ? 3 : d < 0.62 ? 2 : d < 0.86 ? 1 : 0]!;
        if (y > lowest) lowest = y;
      }
    }
    if (o.gore !== 'full' || lowest < 0 || m.kind === 'cut') return;
    // it runs: a few threads down the body from the wound, each as far as the silhouette lets it
    const threads = m.kind === 'stump' ? 4 : 2;
    const thick = k > 150 ? 2 : 1;
    for (let t = 0; t < threads; t++) {
      const x0 = cx + Math.round((hash(t, n, seed + 3) - 0.5) * r * 1.6);
      const len = Math.round(r * (1.2 + hash(n, t, seed + 5) * (o.bleeding ? 3.4 : 2)));
      for (let i = 0; i < len; i++) {
        const y = cy + i;
        let any = false;
        for (let dx = 0; dx < thick; dx++) {
          if (!solid(x0 + dx, y)) continue;
          data[y * w + x0 + dx] = ramp[i > len * 0.7 ? 1 : 2]!;
          any = true;
        }
        if (!any && i > r) break;
      }
    }
  });
  out = { ...sprite, buf };
  per.set(key, out);
  // a body's wounds only grow: the few latest states of a cel are all a fight asks for again
  if (per.size > WOUNDS_PER_CEL) per.delete(per.keys().next().value!);
  return out;
}

// ---- limb loss (assets v2): a severed part is CUT OUT of the cel, its stump painted, the part thrown as a gib ---------
//
// A rank whose sheet has a body-part mask (`r1.parts.png`: v2/cels `v2CelParts`, one part code per pixel) can lose
// a limb on screen. Cutting is game information — a creature without its sword arm fights without it — so the part
// is removed at every gore setting; only what the cut LOOKS like follows the setting: `off` leaves a dry dark edge,
// `reduced` a small clotted one, `full` a soaked stump with a core of bone and threads running from it.

export interface SeverOptions {
  gore: GoreLevel;
  blood: 'fresh' | 'undead';
  seed?: number;
}

const severed = new WeakMap<FpSprite, Map<string, FpSprite>>();
/** Cut variants kept per cel. */
const CUTS_PER_CEL = 4;

/** The colour of a cut seen dry (gore off): the ink of the sheet's own outline. */
const DRY = PAL.stone[1]!;
const BONE = PAL.bone[5]!;

/** Does the cel have any pixel of one of these parts? (A pose that hides a limb has nothing to cut.) */
export function hasPart(parts: Uint8Array | undefined, code: number): boolean {
  if (!parts || code <= 0) return false;
  // (per-map bits made once, cels.ts: this is asked for every severed part on every composed frame)
  return v2HasPart(parts, code);
}

/**
 * `sprite` without the pixels of the severed parts (`codes`: part codes of `parts`, the cel's part map), the
 * stump painted on what is left along each cut. Returns the sprite itself when the cel has none of those parts.
 * Cached per sprite object, codes and options.
 */
export function severParts(sprite: FpSprite, parts: Uint8Array, codes: readonly number[], o: SeverOptions): FpSprite {
  const { w, h } = sprite.buf;
  if (codes.length === 0 || parts.length !== w * h) return sprite;
  const key = `${o.gore}|${o.blood}|${o.seed ?? 0}|${[...codes].sort((a, b) => a - b).join(',')}`;
  let per = severed.get(sprite);
  if (!per) severed.set(sprite, (per = new Map()));
  const hit = per.get(key);
  if (hit) return hit;
  const gone = new Uint8Array(32);
  for (const c of codes) if (c > 0 && c < 32) gone[c] = 1;
  const src = sprite.buf.data;
  let any = false;
  for (let i = 0; i < parts.length; i++) {
    if (gone[parts[i]!] && src[i]! >>> 24 !== 0) {
      any = true;
      break;
    }
  }
  if (!any) {
    per.set(key, sprite);
    return sprite;
  }
  const buf = sprite.buf.clone();
  const data = buf.data;
  const em = sprite.emissive ? sprite.emissive.slice() : undefined;
  for (let i = 0; i < parts.length; i++) {
    if (!gone[parts[i]!]) continue;
    data[i] = 0;
    if (em) em[i] = 0;
  }
  // the cut: kept pixels that touched a removed one
  const ramp = o.blood === 'undead' ? ICHOR : RED;
  const seed = o.seed ?? 1;
  const k = sprite.pxPerUnit;
  // how far the stump soaks into what is left (world units → pixels): a rim at `off`, more with the gore setting
  const reach = o.gore === 'off' ? 1 : Math.max(1, Math.round(k * (o.gore === 'reduced' ? 0.012 : 0.026)));
  const edge: number[] = [];
  const kept = (i: number): boolean => data[i]! >>> 24 !== 0 && !(em && em[i]);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!kept(i)) continue;
      if ((x > 0 && gone[parts[i - 1]!] && src[i - 1]! >>> 24 !== 0) || (x < w - 1 && gone[parts[i + 1]!] && src[i + 1]! >>> 24 !== 0) || (y > 0 && gone[parts[i - w]!] && src[i - w]! >>> 24 !== 0) || (y < h - 1 && gone[parts[i + w]!] && src[i + w]! >>> 24 !== 0)) edge.push(i);
    }
  }
  for (const e of edge) {
    const ex = e % w;
    const ey = (e / w) | 0;
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const x = ex + dx;
        const y = ey + dy;
        if (x < 0 || y < 0 || x >= w || y >= h) continue;
        const i = y * w + x;
        if (!kept(i)) continue;
        const d = Math.sqrt(dx * dx + dy * dy) / (reach + 0.5) + (hash(x, y, seed) - 0.5) * 0.5;
        if (d > 1) continue;
        if (o.gore === 'off') data[i] = DRY;
        else if (o.gore === 'reduced') data[i] = ramp[d < 0.5 ? 1 : 0]!;
        else data[i] = ramp[d < 0.3 ? 3 : d < 0.62 ? 2 : d < 0.86 ? 1 : 0]!;
      }
    }
  }
  if (o.gore === 'full') {
    // bone shows in the middle of each cut, and it runs: a few threads down the body from the stump
    edge.forEach((e, n) => {
      if (n % 5 === 2) data[e] = BONE;
      if (hash(e, n, seed + 9) > 0.22) return;
      const len = Math.round(reach * (1.5 + hash(n, e, seed + 5) * 3));
      for (let s = 1; s <= len; s++) {
        const i = e + s * w;
        if (i >= data.length || !kept(i)) break;
        data[i] = ramp[s > len * 0.7 ? 1 : 2]!;
      }
    });
  }
  const { emissive: _old, ...rest } = sprite;
  const out: FpSprite = em ? { ...rest, buf, emissive: em } : { ...rest, buf };
  per.set(key, out);
  if (per.size > CUTS_PER_CEL) per.delete(per.keys().next().value!);
  return out;
}

const gibs = new WeakMap<FpSprite, Map<string, FpSprite | null>>();

/**
 * The severed part itself, made of the cel's own pixels: the pixels of part `code` cropped to their box, turned
 * `rot` eighths of a turn (the fx layer throws gibs spinning in 45° steps), origin at the middle, its cut end
 * soaked as the gore setting says. Null when the cel has no such part.
 */
export function partGib(sprite: FpSprite, parts: Uint8Array, code: number, rot: number, o: SeverOptions): FpSprite | null {
  const { w, h } = sprite.buf;
  if (code <= 0 || parts.length !== w * h) return null;
  const key = `${code}|${((rot % 8) + 8) % 8}|${o.gore}|${o.blood}`;
  let per = gibs.get(sprite);
  if (!per) gibs.set(sprite, (per = new Map()));
  const hit = per.get(key);
  if (hit !== undefined) return hit;
  const src = sprite.buf.data;
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let i = 0; i < parts.length; i++) {
    if (parts[i] !== code || src[i]! >>> 24 === 0) continue;
    const x = i % w;
    const y = (i / w) | 0;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  if (x1 < 0) {
    per.set(key, null);
    return null;
  }
  const bw = x1 - x0 + 1;
  const bh = y1 - y0 + 1;
  const piece = new Uint32Array(bw * bh);
  const ramp = o.blood === 'undead' ? ICHOR : RED;
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const i = (y0 + y) * w + x0 + x;
      if (parts[i] !== code || src[i]! >>> 24 === 0) continue;
      let c = src[i]!;
      // its cut end: where it touched the body it came off
      const X = x0 + x;
      const Y = y0 + y;
      const body = (j: number): boolean => src[j]! >>> 24 !== 0 && parts[j] !== code;
      if (o.gore !== 'off' && ((X > 0 && body(i - 1)) || (X < w - 1 && body(i + 1)) || (Y > 0 && body(i - w)) || (Y < h - 1 && body(i + w)))) c = ramp[o.gore === 'full' ? 3 : 1]!;
      piece[y * bw + x] = c;
    }
  }
  // turned about its middle, nearest neighbour (pixels stay pixels)
  const a = ((((rot % 8) + 8) % 8) * Math.PI) / 4;
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const side = rot % 2 === 0 ? (rot % 4 === 0 ? [bw, bh] : [bh, bw]) : [Math.ceil(Math.abs(bw * ca) + Math.abs(bh * sa)), Math.ceil(Math.abs(bw * sa) + Math.abs(bh * ca))];
  const ow = Math.max(1, side[0]!);
  const oh = Math.max(1, side[1]!);
  const buf = new PixelBuffer(ow, oh);
  for (let y = 0; y < oh; y++) {
    for (let x = 0; x < ow; x++) {
      const dx = x + 0.5 - ow / 2;
      const dy = y + 0.5 - oh / 2;
      const sx = Math.floor(dx * ca + dy * sa + bw / 2);
      const sy = Math.floor(-dx * sa + dy * ca + bh / 2);
      if (sx < 0 || sy < 0 || sx >= bw || sy >= bh) continue;
      buf.data[y * ow + x] = piece[sy * bw + sx]!;
    }
  }
  const out: FpSprite = { buf, ox: Math.round(ow / 2), oy: Math.round(oh / 2), pxPerUnit: sprite.pxPerUnit, ...(sprite.baked !== undefined ? { baked: sprite.baked } : {}) };
  per.set(key, out);
  return out;
}
