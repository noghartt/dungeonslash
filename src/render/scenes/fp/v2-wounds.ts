/**
 * Engine gore on v2 billboards (ADR 0036): the generated sprites carry only "grim" (stains, rot, bone); what a
 * fight does to a body is painted on top by the engine, from the same body state the procedural actors read, so
 * it obeys the gore setting — `off` paints nothing, `reduced` marks only what is ruined, small and dry, `full`
 * opens, soaks and drips. A severed part is a soaked stump here (the sheet cannot lose a limb); the part itself
 * flies off as the legacy gib.
 *
 * Pure and deterministic: the marks are a function of the cel, the wounds and a seed, and are cached per cel.
 */
import type { GoreLevel } from '../../../data/ids';
import { PAL } from '../../pixel/palette';
import type { FpSprite } from '../../fp/types';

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
