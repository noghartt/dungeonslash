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

/** Box radius (px) of the blurred silhouette whose gradient is a pixel's facing. */
const FACING_RADIUS = 3;

/**
 * A cel painted for the other hand and flipped, lit from the side its own light comes from. Each pixel's FACING is
 * read from the silhouette (the gradient of its blurred alpha: a knuckle's left flank faces left, a finger's top
 * faces up), then:
 *
 *  - the LIGHT across the form: how the painting's values follow the facing (a least-squares line of luminance
 *    over the horizontal facing, fitted to its warm, lit pixels — painted lit from the right, it rises to the
 *    right) is turned round: each pixel moves along its OWN ramp by twice that trend at its facing, so the flanks
 *    that face the light are lit and the detail (folds, stitches, knuckles) stays where it is painted;
 *  - the RIMS: cold rim light (night / steel / violet / frost, pale stone) on an edge facing left sinks into the
 *    dark outline of the material inside it; the outer edges facing right take the rim colour instead. Rims along
 *    the top (light from above and behind) stay.
 *
 * Emissive pixels are untouched; everything stays on the palette.
 */
export function relightMirrored(cel: ViewCelArt): ViewCelArt {
  return memo(cel, 'mirrored', () => {
    const { w, h } = cel.buf;
    const src = cel.buf.data;
    const em = cel.emissive;
    const on = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < w && y < h && src[y * w + x]! >>> 24 !== 0;
    // the facing: gradient of the alpha blurred by a box (two separable passes over prefix sums)
    const R = FACING_RADIUS;
    const tmp = new Float32Array(w * h);
    const blur = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      let acc = 0;
      for (let x = -R; x < w + R; x++) {
        if (x + R < w && on(x + R, y)) acc++;
        if (x - R - 1 >= 0 && on(x - R - 1, y)) acc--;
        if (x >= 0 && x < w) tmp[y * w + x] = acc;
      }
    }
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let y = -R; y < h + R; y++) {
        if (y + R < h) acc += tmp[(y + R) * w + x]!;
        if (y - R - 1 >= 0) acc -= tmp[(y - R - 1) * w + x]!;
        if (y >= 0 && y < h) blur[y * w + x] = acc / ((2 * R + 1) * (2 * R + 1));
      }
    }
    const at = (x: number, y: number): number => blur[Math.max(0, Math.min(h - 1, y)) * w + Math.max(0, Math.min(w - 1, x))]!;
    const nxOf = (x: number, y: number): number => -(at(x + 1, y) - at(x - 1, y)) / 2;
    const nyOf = (x: number, y: number): number => -(at(x, y + 1) - at(x, y - 1)) / 2;
    const coldish = (c: number): boolean => {
      const r = rampOf(c);
      return !!r && (COLD.has(r.ramp) || (r.ramp === 'stone' && r.index >= 3));
    };
    const edge = (x: number, y: number): boolean => !on(x - 1, y) || !on(x + 1, y) || !on(x, y - 1) || !on(x, y + 1);
    // the trend of the painted light over the facing, and the rim colour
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
        if (c >>> 24 === 0 || em?.[i] || !rampOf(c)) continue;
        if (coldish(c)) {
          if (edge(x, y)) rims.set(c, (rims.get(c) ?? 0) + 1);
          continue;
        }
        const f = nxOf(x, y);
        if (Math.abs(f) < 0.02 && Math.abs(nyOf(x, y)) < 0.02) continue;
        const l = luma(c);
        n++;
        sx += f;
        sl += l;
        sxx += f * f;
        sxl += f * l;
      }
    }
    if (n < 16) return cel;
    const mf = sx / n;
    const vf = sxx / n - mf * mf;
    const slope = vf > 1e-6 ? (sxl / n - mf * (sl / n)) / vf : 0;
    let rim = PAL.night[7]!;
    let most = 0;
    for (const [c, k] of rims) if (k > most) [most, rim] = [k, c];
    const buf = cel.buf.clone();
    const d = buf.data;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const c = src[i]!;
        if (c >>> 24 === 0 || em?.[i]) continue;
        const ref = rampOf(c);
        if (!ref) continue;
        if (coldish(c)) {
          // a rim on a flank facing left (the light's side now): the dark outline of the material inside it
          const facesLeft = !on(x - 1, y) || !on(x - 2, y) || !on(x - 3, y);
          const top = !on(x, y - 1) && on(x - 1, y);
          if (facesLeft && on(x + 1, y) && !top) {
            for (let k = 1; k <= 4 && on(x + k, y); k++) {
              const inner = rampOf(src[i + k]!);
              if (inner && !COLD.has(inner.ramp) && inner.ramp !== 'stone') {
                d[i] = PAL[inner.ramp][Math.max(0, inner.index - 2)]!;
                break;
              }
            }
          }
          continue;
        }
        const fx = nxOf(x, y);
        const fy = nyOf(x, y);
        // an outer edge facing right (not down): the rim light comes round there now
        if (rims.size > 0 && edge(x, y) && fx > 0.08 && fy < 0.6 * Math.abs(fx) && !on(x + 1, y) && !on(x + 2, y) && !on(x + 3, y)) {
          d[i] = rim;
          continue;
        }
        d[i] = nearestStep(PAL[ref.ramp], luma(c) - 2 * slope * fx);
      }
    }
    return em ? { buf, emissive: em } : { buf };
  });
}
