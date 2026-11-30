/**
 * assets v2 (ADR 0036): what code does to a view-model cel of the pack before it is shown.
 *
 *  - The STRIKE of each class of weapon (`v2StrikeStyle`). The packer draws every swing's smear in one steel ramp
 *    (`pack_viewmodel.py` SMEAR_COLORS, emissive, behind the blade), so a sword, an axe and a mace swept the same
 *    white crescent. Here the smear pixels of a strike row (`slash`, `smash`, `thrust`) are found by what they are
 *    — emissive, on a transparent cel pixel's place, in the five smear steps — and redrawn per class: a blade's
 *    cold steel-frost arc, an axe's heavy warm crescent (its dithered trail filled solid), a blunt weapon's dull
 *    grey whoosh with no edge gleam (thinned), a pole's narrow pale streak, a dagger's quick thin flick. A firearm's
 *    `shoot` row gets a drawn muzzle flash around the painted one (a star of ember rays, white at the core).
 *  - A row painted for the OTHER hand and mirrored (`"mirrored": true` in viewmodel.json: the right bare hand is
 *    the left one flipped) carries its key light on the wrong side — warm light from the right, the cold rim on the
 *    left. `relightMirrored` turns it: rims are swapped with their mirror partner in the same row, and the soft
 *    shading of the interior is taken from the partner while each pixel keeps its own detail and its own ramp.
 *
 * Everything stays on the palette (every colour written is a palette step), pure and cached per decoded cel.
 */
import { PixelBuffer } from '../../pixel/buffer';
import { PAL, rampOf, type RampName } from '../../pixel/palette';
import { findItemBase } from '../../../data/items';

export type V2StrikeStyle = 'blade' | 'axe' | 'blunt' | 'pole' | 'dagger' | 'firearm';

/** Weapon class (`ItemBaseDef.weapon.type`) → how its strike is drawn. Classes not here keep the packed smear. */
const CLASS_STYLE: Readonly<Record<string, V2StrikeStyle>> = {
  sword: 'blade',
  greatsword: 'blade',
  scythe: 'blade',
  axe: 'axe',
  cleaver: 'axe',
  mace: 'blunt',
  shovel: 'blunt',
  spear: 'pole',
  dagger: 'dagger',
  firearm: 'firearm',
};

/** The rows a strike style applies to. */
export const V2_STRIKE_ROWS: ReadonlySet<string> = new Set(['slash', 'smash', 'thrust', 'shoot']);

/**
 * How a model's strikes are drawn: by the weapon class of the item it is named after, else of the class it stands
 * for in `classModels` (v2-hands `V2_CLASS_MODELS`); null: as packed.
 */
export function v2StrikeStyle(modelId: string, classModels: Readonly<Record<string, readonly string[]>> = {}): V2StrikeStyle | null {
  const type = findItemBase(modelId)?.weapon?.type;
  if (type && CLASS_STYLE[type]) return CLASS_STYLE[type];
  for (const [cls, models] of Object.entries(classModels)) if (models.includes(modelId) && CLASS_STYLE[cls]) return CLASS_STYLE[cls];
  return null;
}

const S = PAL.steel;
/** The packer's smear steps, rim → oldest: steel 8, 7, 6, 5, 4. */
const SMEAR_BAND = new Map<number, number>([
  [S[8]!, 0],
  [S[7]!, 1],
  [S[6]!, 2],
  [S[5]!, 3],
  [S[4]!, 4],
]);

interface StrikeLook {
  colors: readonly [number, number, number, number, number];
  /** keep a smear pixel of band `b` at (x, y) */
  keep(b: number, x: number, y: number): boolean;
  /** fill the dither holes of the trail (a heavy, solid crescent) */
  fill?: boolean;
}

const LOOKS: Readonly<Record<Exclude<V2StrikeStyle, 'firearm'>, StrikeLook>> = {
  // cold steel: the edge gleams frost-white, the trail sinks into night blue
  blade: { colors: [PAL.frost[2]!, PAL.frost[1]!, PAL.frost[0]!, PAL.night[6]!, PAL.night[4]!], keep: () => true },
  // a heavy chop: warm worn iron, bone-pale at the bit, rust behind it, the trail closed into a solid crescent
  axe: { colors: [PAL.bone[7]!, PAL.bone[5]!, PAL.rust[7]!, PAL.rust[5]!, PAL.rust[3]!], keep: () => true, fill: true },
  // a mass swung, no edge: a dull grey whoosh without a gleam, broken up toward its tail
  blunt: { colors: [PAL.stone[9]!, PAL.stone[9]!, PAL.stone[8]!, PAL.stone[7]!, PAL.stone[6]!], keep: (b, x, y) => b <= 1 || ((x >> 1) + (y >> 1)) % 2 === 0 },
  // a thrust of a long haft: a narrow pale streak (only the leading steps of the smear)
  pole: { colors: [PAL.bone[7]!, PAL.bone[6]!, PAL.bone[4]!, PAL.bone[3]!, PAL.bone[2]!], keep: (b) => b <= 2 },
  // a quick flick: a hair-thin bright line with a violet afterglow
  dagger: { colors: [PAL.frost[2]!, PAL.violet[6]!, PAL.violet[5]!, PAL.violet[4]!, PAL.violet[3]!], keep: (b) => b <= 1 },
};

export interface ViewCelArt {
  buf: PixelBuffer;
  emissive?: Uint8Array;
}

const styled = new WeakMap<PixelBuffer, Map<string, ViewCelArt>>();

function memo(cel: ViewCelArt, key: string, make: () => ViewCelArt): ViewCelArt {
  let m = styled.get(cel.buf);
  if (!m) styled.set(cel.buf, (m = new Map()));
  let out = m.get(key);
  if (!out) m.set(key, (out = make()));
  return out;
}

/** The cel of a strike row drawn in the look of its class (the cel itself when it has nothing to restyle). */
export function styleStrikeCel(cel: ViewCelArt, style: V2StrikeStyle): ViewCelArt {
  if (!cel.emissive) return cel;
  return memo(cel, `strike:${style}`, () => (style === 'firearm' ? muzzleFlash(cel) : restyleSmear(cel, LOOKS[style])));
}

function restyleSmear(cel: ViewCelArt, look: StrikeLook): ViewCelArt {
  const { w, h } = cel.buf;
  const src = cel.buf.data;
  const em = cel.emissive!;
  const band = new Int8Array(w * h).fill(-1);
  let any = false;
  for (let i = 0; i < src.length; i++) {
    if (!em[i]) continue;
    const b = SMEAR_BAND.get(src[i]!);
    if (b !== undefined) {
      band[i] = b;
      any = true;
    }
  }
  if (!any) return cel;
  const buf = cel.buf.clone();
  const emissive = em.slice();
  const d = buf.data;
  for (let i = 0; i < d.length; i++) {
    const b = band[i]!;
    if (b < 0) continue;
    const x = i % w;
    const y = (i / w) | 0;
    if (look.keep(b, x, y)) d[i] = look.colors[b]!;
    else {
      // (smear pixels are drawn only where the cel is empty: taking one away shows nothing but the room)
      d[i] = 0;
      emissive[i] = 0;
    }
  }
  if (look.fill) {
    // close the checkered trail: an empty pixel with smear on three or four sides takes its darkest neighbour
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (src[i]! >>> 24 !== 0) continue;
        let n = 0;
        let dark = -1;
        for (const j of [i - 1, i + 1, i - w, i + w]) {
          const b = band[j]!;
          if (b < 0) continue;
          n++;
          if (b > dark) dark = b;
        }
        if (n >= 3) {
          d[i] = look.colors[dark]!;
          emissive[i] = 1;
        }
      }
    }
  }
  return { buf, emissive };
}

const isFlash = (c: number): boolean => {
  const r = rampOf(c)?.ramp;
  return r === 'ember' || r === 'gold';
};

/** A star of ember rays around the painted flash of a shot (only on the empty pixels around it: never over the gun). */
function muzzleFlash(cel: ViewCelArt): ViewCelArt {
  const { w, h } = cel.buf;
  const src = cel.buf.data;
  const em = cel.emissive!;
  let n = 0;
  let sx = 0;
  let sy = 0;
  for (let i = 0; i < src.length; i++) {
    if (!em[i] || !isFlash(src[i]!)) continue;
    n++;
    sx += i % w;
    sy += (i / w) | 0;
  }
  if (n < 3) return cel;
  const cx = sx / n;
  const cy = sy / n;
  const R = Math.max(8, Math.min(22, 5 + Math.sqrt(n) * 1.4));
  const buf = cel.buf.clone();
  const emissive = em.slice();
  const d = buf.data;
  const RAYS = 12;
  const put = (x: number, y: number, c: number): void => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const i = y * w + x;
    if (src[i]! >>> 24 !== 0) return;
    d[i] = c;
    emissive[i] = 1;
  };
  for (let k = 0; k < RAYS; k++) {
    const a = (k / RAYS) * Math.PI * 2 + 0.13;
    // long and short rays in turn, a little uneven: a bloom, not a wheel
    const len = R * (k % 2 === 0 ? 1 : 0.55) * (0.85 + 0.15 * ((k * 7) % 3));
    for (let t = 0; t <= len; t += 0.5) {
      const f = t / len;
      const c = f < 0.18 ? PAL.gold[7]! : f < 0.45 ? PAL.ember[2]! : f < 0.75 ? PAL.ember[1]! : PAL.ember[0]!;
      put(Math.round(cx + Math.cos(a) * t), Math.round(cy + Math.sin(a) * t), c);
    }
  }
  // a hot core
  for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) if (x * x + y * y <= 5) put(Math.round(cx) + x, Math.round(cy) + y, x * x + y * y <= 1 ? PAL.gold[7]! : PAL.ember[2]!);
  return { buf, emissive };
}

// ---- a mirrored row's light -----------------------------------------------------------------------------------------

const COLD: ReadonlySet<RampName> = new Set<RampName>(['night', 'steel', 'violet', 'frost']);
const luma = (c: number): number => (c & 255) * 0.3 + ((c >>> 8) & 255) * 0.59 + ((c >>> 16) & 255) * 0.11;

function nearestStep(ramp: readonly number[], target: number): number {
  let best = ramp[0]!;
  let bestD = Infinity;
  for (const c of ramp) {
    const dd = Math.abs(luma(c) - target);
    if (dd < bestD) {
      bestD = dd;
      best = c;
    }
  }
  return best;
}

/**
 * A cel painted for the other hand and flipped, lit from the side its own light comes from. Two parts:
 *
 *  - the LIGHT across it: the left-to-right trend of its values (a least-squares line of luminance over x, fitted
 *    to all its lit pixels) is turned round — each pixel is lit by the trend at its mirrored place instead of its
 *    own (the ratio of the two), on its OWN ramp,
 *    so the detail (folds, stitches, knuckles) stays where it is painted and only the side the light comes from
 *    changes;
 *  - the RIMS: the cold rim light that ran down the edges facing the wrong way sinks into the outline of the
 *    material beside it, and the edges facing the other way take that rim colour.
 *
 * Top edges (light from above) and emissive pixels are untouched; everything stays on the palette.
 */
export function relightMirrored(cel: ViewCelArt): ViewCelArt {
  return memo(cel, 'mirrored', () => {
    const { w, h } = cel.buf;
    const src = cel.buf.data;
    const em = cel.emissive;
    const opaque = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < w && y < h && src[y * w + x]! >>> 24 !== 0;
    const cold = (c: number): boolean => COLD.has(rampOf(c)?.ramp as RampName);
    // the trend of light across the figure (its lit, warm-or-neutral pixels)
    let n = 0;
    let sx = 0;
    let sl = 0;
    let sxx = 0;
    let sxl = 0;
    const rims = new Map<number, number>();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const c = src[i]!;
        if (c >>> 24 === 0 || em?.[i]) continue;
        if (cold(c)) {
          // the rim: cold edge pixels facing the wrong way (left)
          if (!opaque(x - 1, y) && opaque(x + 1, y)) rims.set(c, (rims.get(c) ?? 0) + 1);
          continue;
        }
        const l = luma(c);
        n++;
        sx += x;
        sl += l;
        sxx += x * x;
        sxl += x * l;
      }
    }
    if (n < 16) return cel;
    const mx = sx / n;
    const vx = sxx / n - mx * mx;
    const mean = sl / n;
    const slope = vx > 1e-6 ? (sxl / n - mx * mean) / vx : 0;
    let rim = PAL.night[7]!;
    let best = 0;
    for (const [c, k] of rims) if (k > best) [best, rim] = [k, c];
    const buf = cel.buf.clone();
    const d = buf.data;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const c = src[i]!;
        if (c >>> 24 === 0 || em?.[i]) continue;
        const leftEdge = !opaque(x - 1, y) && opaque(x + 1, y);
        const rightEdge = !opaque(x + 1, y) && opaque(x - 1, y);
        if (cold(c)) {
          // a rim on the edge the light now comes from: the outline of the material beside it
          if (leftEdge) {
            const inner = src[i + 1]!;
            const ref = rampOf(inner);
            d[i] = ref && !cold(inner) ? PAL[ref.ramp][Math.max(0, ref.index - 2)]! : c;
          }
          continue;
        }
        if (rightEdge && rims.size > 0) {
          d[i] = rim;
          continue;
        }
        const ref = rampOf(c);
        if (!ref) continue;
        // the light here becomes the light at the mirrored place of the trend
        const dx = x - mx;
        const k = Math.max(0.4, Math.min(2.5, Math.max(1, mean - slope * dx) / Math.max(1, mean + slope * dx)));
        d[i] = nearestStep(PAL[ref.ramp], luma(c) * k);
      }
    }
    return em ? { buf, emissive: em } : { buf };
  });
}
