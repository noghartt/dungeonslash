// The things a broken mind sees: eyes, watchers, crawlers, reaching arms, the hanged, the executioner of a past
// death, a skull visage, rune glyphs. All are drawn once per size as small palette sprites whose colours are
// *roles* (body, fold, rim, eye …): the effect decides how each role lands on the frame (a shadow that darkens
// what is under it, a ghost that lightens it, an emissive eye that is simply put).

import { PixelBuffer } from '../../../pixel/buffer';
import { drawText } from '../../../pixel/font';
import { PAL, type RampName } from '../../../pixel/palette';
import { outline, rim } from '../../../pixel/post';
import { hash3, prng } from '../../../pixel/prng';
import { toIndexSprite, type IndexSprite } from './frame';
import { pi } from './pal';

// ---- roles ------------------------------------------------------------------------------------------------------

const C_BODY = PAL.stone[1]!;
const C_FOLD = PAL.stone[3]!;
const C_RIM = PAL.steel[4]!;
const C_VOID = PAL.stone[0]!;
const C_EYE = PAL.gold[6]!;
const C_CORE = PAL.bone[7]!;
const C_WET = PAL.blood[5]!;
const C_PALE = PAL.bone[4]!;

/** Palette indices the figure sprites use as roles. */
export const ROLE = {
  body: pi('stone', 1),
  fold: pi('stone', 3),
  rim: pi('steel', 4),
  void: pi('stone', 0),
  eye: pi('gold', 6),
  core: pi('bone', 7),
  wet: pi('blood', 5),
  pale: pi('bone', 4),
} as const;

const cache = new Map<string, IndexSprite>();
function cached(key: string, build: () => PixelBuffer): IndexSprite {
  let s = cache.get(key);
  if (!s) cache.set(key, (s = toIndexSprite(build())));
  return s;
}

type Pt = readonly [number, number];
const isBody = (c: number): boolean => c === C_BODY || c === C_FOLD;

const BAY4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/**
 * A broken cold rim on the side that faces the light (`dir` −1 = lit from the left): runs of a few pixels with
 * gaps between, never a continuous wire (style rules v2 #12).
 */
function rimLit(b: PixelBuffer, dir: -1 | 1, share = 0.62): void {
  const src = b.data.slice();
  const { w, h } = b;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!isBody(src[y * w + x]!)) continue;
      const nx = x + dir;
      if (nx >= 0 && nx < w && src[y * w + nx]! >>> 24 !== 0) continue;
      // runs: the hash changes every 3 rows
      if (hash3(Math.floor(y / 3), x >> 4, w) / 4294967296 < share) b.data[y * w + x] = C_RIM;
    }
  }
}

/** Dissolve the lowest `rows` of a figure into hanging tatters and a dithered fade (wispy hems that never quite touch the floor). */
function wispyHem(b: PixelBuffer, rows: number, seed: number): void {
  const { w, h } = b;
  for (let x = 0; x < w; x++) {
    // each column of cloth ends at its own length
    const cut = rows * (0.25 + 0.75 * (hash3(x >> 1, seed, 7) / 4294967296));
    for (let y = h - rows; y < h; y++) {
      const t = (y - (h - rows)) / rows;
      const k = y * w + x;
      if (b.data[k]! >>> 24 === 0) continue;
      if (y > h - cut * 0.5 || BAY4[((y & 3) << 2) | (x & 3)]! < t * 17) b.data[k] = 0;
    }
  }
}

/** A limb as a chain of tapered segments. */
function limb(b: PixelBuffer, pts: readonly Pt[], r0: number, r1: number, color = C_BODY): void {
  const n = pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i]!;
    const c = pts[i + 1]!;
    const ra = r0 + ((r1 - r0) * i) / n;
    const rb = r0 + ((r1 - r0) * (i + 1)) / n;
    b.capsule(a[0], a[1], c[0], c[1], ra, rb, () => color);
  }
}

/** Long fingers fanned from a palm. */
function claws(b: PixelBuffer, x: number, y: number, len: number, dir: number, spread: number, count = 4, color = C_BODY): void {
  for (let i = 0; i < count; i++) {
    const a = dir + (i / (count - 1) - 0.5) * spread;
    const kx = x + Math.cos(a) * len * 0.55;
    const ky = y + Math.sin(a) * len * 0.55;
    const curl = a + (dir > Math.PI / 4 ? -0.5 : 0.5) * (i % 2 ? 1 : 0.4);
    b.line(Math.round(x), Math.round(y), Math.round(kx), Math.round(ky), color);
    b.line(Math.round(kx), Math.round(ky), Math.round(kx + Math.cos(curl) * len * 0.5), Math.round(ky + Math.sin(curl) * len * 0.5), color);
  }
}

// ---- eyes -------------------------------------------------------------------------------------------------------

export type EyeHue = 'gold' | 'teal' | 'blood' | 'bone' | 'violet';
export const EYE_SIZES = 5;

/** The four tones of an eye-shine: the dim edge of the iris, its body, its bright middle, the wet glint. */
function eyeTones(hue: EyeHue): readonly [number, number, number, number] {
  const r = PAL[hue as RampName];
  const top = hue === 'blood' ? 6 : r.length - 1;
  return [r[top - 4]!, r[top - 2]!, r[top - 1]!, r[top]!];
}

/**
 * One eye as it shows in the dark: no white, no outline, only the shine of the iris: a narrow almond, dim at its
 * corners, bright in the middle, split by a slit (or round) pupil, with one wet glint.
 */
function drawEye(b: PixelBuffer, x0: number, y0: number, W: number, H: number, hue: EyeHue, look: number, open: number, slit: boolean): void {
  const [dim, mid, hot, glint] = eyeTones(hue);
  const lookPx = Math.round(look * W * 0.18);
  for (let py = 0; py < H; py++) {
    for (let px = 0; px < W; px++) {
      const nx = (px + 0.5 - W / 2) / (W / 2);
      const ny = (py + 0.5 - H / 2) / (H / 2);
      if (Math.abs(ny) > Math.pow(Math.max(0, 1 - nx * nx), 0.8) + 0.02) continue;
      // half-lidded: the upper half is simply not there
      if (open === 1 && ny < -0.05) continue;
      const ix = px + 0.5 - W / 2 - lookPx;
      const iy = py + 0.5 - H / 2;
      const pupil = slit ? Math.abs(ix) < 0.6 && Math.abs(iy) < H / 2 - 0.4 : Math.hypot(ix, iy) < Math.min(W, H) * 0.24;
      let c: number;
      if (pupil && W >= 6) c = C_VOID;
      else if (Math.abs(nx) > 0.7) c = dim;
      else if (Math.abs(ix) < W * 0.2) c = hot;
      else c = mid;
      b.set(x0 + px, y0 + py, c);
    }
  }
  if (W >= 6 && open === 2) b.set(x0 + Math.round(W / 2 - lookPx - 2), y0 + Math.max(0, Math.round(H / 2 - 1.5)), glint);
}

const EYE_DIM: readonly (readonly [number, number, number])[] = [
  [2, 1, 2],
  [3, 1, 2],
  [4, 2, 3],
  [6, 3, 4],
  [9, 4, 6],
];

/**
 * A pair of eyes in the dark. size 0 (two pin-points) .. 4 (9 × 4 each: iris, slit pupil, wet glint); `look` −1..1
 * turns the gaze; `open` 0 closed, 1 half-lidded, 2 open. One eye of a pair may be gone (`single`). Never a white
 * of the eye, never an outline: they are only what the dark gives back.
 */
export function eyePair(size: number, hue: EyeHue, look: number, open: number, slit = true, single = false): IndexSprite {
  size = Math.max(0, Math.min(EYE_SIZES - 1, size | 0));
  const lk = look < -0.33 ? -1 : look > 0.33 ? 1 : 0;
  return cached(`eye:${size}:${hue}:${lk}:${open}:${slit ? 1 : 0}:${single ? 1 : 0}`, () => {
    const [W, H, gap] = EYE_DIM[size]!;
    const b = new PixelBuffer(W * 2 + gap + 2, H + 2);
    const [dim, mid, hot] = eyeTones(hue);
    if (open <= 0) {
      // closed: nothing but the last of the shine along the lid
      if (size >= 2) {
        b.set(1 + (W >> 1), 1 + (H >> 1), dim);
        if (!single) b.set(1 + W + gap + (W >> 1), 1 + (H >> 1), dim);
      }
      return b;
    }
    const xs = single ? [1] : [1, 1 + W + gap];
    if (size === 0) {
      for (const ox of xs) {
        b.set(ox + (lk > 0 ? 1 : 0), 1, open === 1 ? mid : hot);
        b.set(ox + (lk > 0 ? 0 : 1), 1, dim);
      }
      return b;
    }
    if (size === 1) {
      for (const ox of xs) {
        b.set(ox, 1, dim);
        b.set(ox + 1 + (lk < 0 ? -1 : lk > 0 ? 1 : 0), 1, open === 1 ? mid : hot);
        b.set(ox + (lk < 0 ? 1 : lk > 0 ? 0 : 2), 1, dim);
        b.set(ox + 2, 1, lk > 0 ? (open === 1 ? mid : hot) : dim);
      }
      return b;
    }
    for (const ox of xs) drawEye(b, ox, 1, W, H, hue, lk, open, slit);
    return b;
  });
}

// ---- figures ----------------------------------------------------------------------------------------------------

/**
 * The watcher: a tall shape in a cowl and a ragged mantle, standing where the light ends. Built in three darks
 * (deep folds, cloth, the ridges of the folds) with a broken cold rim on its lit side; its hem never quite
 * reaches the floor; two pin-point eyes far back in the hood. `h` is its height in pixels (drawn natively for
 * that size). pose 0 stands, 1 leans its head, 2 raises a hand.
 */
export function watcher(h: number, pose = 0, seed = 0): IndexSprite {
  h = Math.max(14, Math.round(h));
  return cached(`watcher:${h}:${pose}:${seed}`, () => {
    const w = Math.round(h * 0.66) | 1;
    const b = new PixelBuffer(w, h);
    const cx = w / 2;
    const u = h;
    const r = prng(seed * 31 + h);
    const lean = pose === 1 ? 0.04 * u : 0;
    const big = h >= 40;
    // the robe: narrow at the shoulders, falling wide
    const hw = 0.21 * u;
    b.fillPolygon(
      [
        [cx - 0.06 * u, 0.14 * u],
        [cx - 0.15 * u, 0.2 * u],
        [cx - 0.16 * u, 0.5 * u],
        [cx - hw, h],
        [cx + hw, h],
        [cx + 0.16 * u, 0.5 * u],
        [cx + 0.15 * u, 0.2 * u],
        [cx + 0.06 * u, 0.14 * u],
      ],
      C_BODY,
    );
    // drapery: folds fan from the chest to the hem, each a deep channel with a paler ridge beside it
    const folds = big ? [-0.15, -0.1, -0.05, 0.0, 0.045, 0.09, 0.14] : [-0.1, 0.0, 0.09];
    for (const fx of folds) {
      const top = (0.3 + r.range(0, 0.16)) * u;
      const x0 = cx + fx * 0.55 * u;
      const x1 = cx + fx * 1.25 * u + r.range(-0.01, 0.01) * u;
      b.line(Math.round(x0), Math.round(top), Math.round(x1), h - 1, C_VOID);
      if (big) b.line(Math.round(x0) - 1, Math.round(top + 0.04 * u), Math.round(x1) - 1, h - 1, C_FOLD);
    }
    // sleeves: long bells of cloth; hands with too many joints hang below the cuffs (or one is raised, beckoning)
    const sleeve = (side: -1 | 1, raised: boolean): void => {
      const sx = cx + side * 0.14 * u;
      const elbow: Pt = raised ? [cx + side * 0.25 * u, 0.32 * u] : [cx + side * 0.2 * u, 0.4 * u];
      const cuff: Pt = raised ? [cx + side * 0.27 * u, 0.16 * u] : [cx + side * 0.2 * u, 0.58 * u];
      limb(b, [[sx, 0.22 * u], elbow, cuff], Math.max(1.2, 0.04 * u), Math.max(1.4, 0.05 * u));
      if (big) {
        // the cuff hangs open: a dark mouth, a ragged lip
        b.fillEllipse(Math.round(cuff[0] - 0.04 * u), Math.round(cuff[1] - 0.012 * u), Math.max(3, Math.round(0.08 * u)), Math.max(2, Math.round(0.035 * u)), C_VOID);
        b.line(Math.round(elbow[0] - side), Math.round(elbow[1]), Math.round(cuff[0] - side * 0.035 * u), Math.round(cuff[1] - 0.01 * u), C_FOLD);
        const dir = raised ? -Math.PI / 2 : Math.PI / 2;
        const handY = cuff[1] + (raised ? -0.02 : 0.02) * u;
        for (let i = 0; i < 4; i++) {
          const a = dir + (i - 1.5) * 0.24;
          const k: Pt = [cuff[0] + Math.cos(a) * 0.045 * u, handY + Math.sin(a) * 0.045 * u];
          const tip: Pt = [k[0] + Math.cos(a + (i - 1.5) * 0.2) * 0.04 * u, k[1] + Math.sin(a + (i - 1.5) * 0.2) * 0.04 * u];
          b.line(Math.round(cuff[0] + (i - 1.5) * 0.012 * u), Math.round(handY), Math.round(k[0]), Math.round(k[1]), C_PALE);
          b.line(Math.round(k[0]), Math.round(k[1]), Math.round(tip[0]), Math.round(tip[1]), C_PALE);
        }
      }
    };
    sleeve(-1, false);
    sleeve(1, pose === 2);
    // the mantle over the shoulders: a second, shorter layer with a torn edge that shadows the robe under it
    if (big) {
      const edge: Pt[] = [];
      for (let i = 0; i <= 10; i++) {
        const t = i / 10;
        edge.push([cx - 0.17 * u + t * 0.34 * u, (0.3 + Math.sin(t * Math.PI) * 0.035 + (i % 2 ? 0.03 : 0) + r.range(0, 0.015)) * u]);
      }
      b.fillPolygon([[cx - 0.07 * u, 0.13 * u], [cx - 0.17 * u, 0.2 * u], ...edge, [cx + 0.17 * u, 0.2 * u], [cx + 0.07 * u, 0.13 * u]], C_BODY);
      for (let i = 0; i + 1 < edge.length; i++) b.line(Math.round(edge[i]![0]), Math.round(edge[i]![1]) + 1, Math.round(edge[i + 1]![0]), Math.round(edge[i + 1]![1]) + 1, C_VOID);
      b.line(Math.round(cx - 0.1 * u), Math.round(0.17 * u), Math.round(cx - 0.13 * u), Math.round(0.29 * u), C_FOLD);
      b.line(Math.round(cx + 0.06 * u), Math.round(0.18 * u), Math.round(cx + 0.09 * u), Math.round(0.3 * u), C_VOID);
    }
    // the cowl: a peaked hood over a hollow, its near edge catching what light there is
    const hx = cx + lean;
    b.fillEllipse(Math.round(hx - 0.09 * u), Math.round(0.02 * u), Math.round(0.18 * u), Math.round(0.21 * u), C_BODY);
    b.fillPolygon(
      [
        [hx - 0.07 * u, 0.07 * u],
        [hx + 0.02 * u, -0.01 * u],
        [hx + 0.07 * u, 0.075 * u],
      ],
      C_BODY,
    );
    const ow = Math.max(2, Math.round(0.105 * u));
    const oh = Math.max(2, Math.round(0.135 * u));
    b.fillEllipse(Math.round(hx - 0.05 * u), Math.round(0.062 * u), ow, oh, C_VOID);
    if (big) {
      // the lip of the hood, lit on the left; a fold running back from the peak
      for (let i = 0; i < oh; i++) {
        const t = i / oh;
        const ex = Math.round(hx - 0.05 * u - 1 + (1 - Math.sin(t * Math.PI)) * ow * 0.42);
        if (t > 0.08 && t < 0.8) b.set(ex, Math.round(0.062 * u + i), C_FOLD);
      }
      b.line(Math.round(hx + 0.02 * u), Math.round(0.01 * u), Math.round(hx + 0.065 * u), Math.round(0.14 * u), C_VOID);
    }
    rimLit(b, -1);
    wispyHem(b, Math.max(2, Math.round(h * 0.13)), seed + h);
    // eyes, far back
    const ey = Math.round(0.118 * u);
    const ex = Math.max(1, Math.round(0.022 * u));
    b.set(Math.round(hx - ex - 0.5), ey, C_EYE);
    b.set(Math.round(hx + ex - 0.5), ey, C_EYE);
    if (h >= 90) {
      b.set(Math.round(hx - ex - 0.5), ey, C_CORE);
      b.set(Math.round(hx + ex - 0.5), ey, C_CORE);
      b.set(Math.round(hx - ex - 1.5), ey, C_EYE);
      b.set(Math.round(hx + ex + 0.5), ey, C_EYE);
    }
    return b;
  });
}

/**
 * Something that was a person, on hands and knees with its elbows above its back, hair hanging to the floor,
 * coming along the edge of the light. Faces left. `h` is its height at the shoulder blades.
 */
export function crawler(h: number, frame = 0): IndexSprite {
  h = Math.max(10, Math.round(h));
  frame &= 3;
  return cached(`crawler:${h}:${frame}`, () => {
    const w = Math.round(h * 2.0);
    const b = new PixelBuffer(w, h);
    const X = (v: number): number => v * w;
    const Y = (v: number): number => v * h;
    const reach = [0, 0.05, 0, -0.04][frame]!;
    const liftA = [0, -0.12, 0, 0][frame]!;
    const liftB = [0, 0, 0, -0.1][frame]!;
    const arm = Math.max(1, h * 0.06);
    const leg = Math.max(1.2, h * 0.085);
    // far limbs first, a tone down
    limb(b, [[X(0.4), Y(0.4)], [X(0.47 + reach), Y(0.1)], [X(0.43 + reach * 2), Y(0.97 + liftB)]], arm * 0.9, arm * 0.5, C_VOID);
    limb(b, [[X(0.78), Y(0.46)], [X(0.7 - reach), Y(0.93)], [X(0.99 - reach), Y(0.9 + liftA * 0.5)]], leg * 0.9, leg * 0.5, C_VOID);
    // trunk: starved, the spine arched high between the shoulder blades and the pelvis
    b.capsule(X(0.36), Y(0.4), X(0.58), Y(0.34), h * 0.17, h * 0.12, () => C_BODY);
    b.capsule(X(0.56), Y(0.36), X(0.78), Y(0.46), h * 0.11, h * 0.15, () => C_BODY);
    // the knobs of the spine
    for (let i = 0; i < 9; i++) {
      const t = i / 8;
      const sx = X(0.34 + t * 0.44);
      const sy = Y(0.24 - Math.sin(t * Math.PI) * 0.07 + t * 0.08);
      b.fillRect(Math.round(sx), Math.round(sy), Math.max(1, Math.round(h * 0.035)), Math.max(1, Math.round(h * 0.05)), C_BODY);
      b.set(Math.round(sx), Math.round(sy), C_FOLD);
    }
    // ribs showing through
    // the ribs stand out of a sunken flank: a pale ridge, a black gap
    for (let i = 0; i < 5; i++) {
      b.line(Math.round(X(0.37 + i * 0.045)), Math.round(Y(0.34)), Math.round(X(0.355 + i * 0.045)), Math.round(Y(0.58)), C_FOLD);
      b.line(Math.round(X(0.37 + i * 0.045)) + 1, Math.round(Y(0.36)), Math.round(X(0.355 + i * 0.045)) + 1, Math.round(Y(0.58)), C_VOID);
    }
    // the belly is hollow
    b.fillEllipse(Math.round(X(0.56)), Math.round(Y(0.44)), Math.round(w * 0.14), Math.round(h * 0.16), C_VOID);
    // near leg: kneeling, the shin and foot dragging behind
    limb(b, [[X(0.76), Y(0.46)], [X(0.64 + reach), Y(0.93)], [X(0.94 + reach), Y(0.94 + liftB * 0.5)]], leg, leg * 0.55);
    b.fillCircle(Math.round(X(0.64 + reach)), Math.round(Y(0.92)), leg * 0.9, C_BODY);
    b.fillCircle(Math.round(X(0.76)), Math.round(Y(0.45)), leg * 1.1, C_BODY);
    // near arm: elbow cocked above the back, hand flat on the floor
    const hand: Pt = [X(0.2 - reach * 2), Y(0.97 + liftA)];
    limb(b, [[X(0.36), Y(0.38)], [X(0.3 - reach), Y(0.04)], hand], arm, arm * 0.55);
    // the elbow: a knob of bone above the back; the shoulder blade under it
    b.fillCircle(Math.round(X(0.3 - reach)), Math.round(Y(0.05)), arm * 1.05, C_BODY);
    b.fillEllipse(Math.round(X(0.33)), Math.round(Y(0.24)), Math.max(3, Math.round(w * 0.07)), Math.max(2, Math.round(h * 0.16)), C_BODY);
    b.line(Math.round(X(0.34)), Math.round(Y(0.27)), Math.round(X(0.38)), Math.round(Y(0.38)), C_FOLD);
    if (h >= 18) claws(b, hand[0], hand[1] - 1, h * 0.14, Math.PI * 0.9, 0.9, 4);
    // head: hung low on a long neck, jaw open, hair to the floor
    limb(b, [[X(0.33), Y(0.36)], [X(0.22), Y(0.5)]], h * 0.07, h * 0.06);
    const hx = X(0.17);
    const hy = Y(0.56);
    b.fillEllipse(Math.round(hx - h * 0.13), Math.round(hy - h * 0.13), Math.max(3, Math.round(h * 0.25)), Math.max(3, Math.round(h * 0.27)), C_BODY);
    b.fillPolygon(
      [
        [hx - h * 0.11, hy + h * 0.06],
        [hx + h * 0.04, hy + h * 0.1],
        [hx - h * 0.03, hy + h * 0.26],
        [hx - h * 0.1, hy + h * 0.2],
      ],
      C_BODY,
    );
    const strands = Math.max(3, Math.round(h * 0.16));
    for (let i = 0; i < strands; i++) {
      const sx = Math.round(hx - h * 0.1 + (i / (strands - 1)) * h * 0.24);
      const len = h * (0.24 + ((i * 5) % 3) * 0.07);
      b.line(sx, Math.round(hy - h * 0.06), sx + (i % 2 ? 1 : 0), Math.round(Math.min(h - 1, hy + len)), i % 3 === 0 ? C_FOLD : C_BODY);
    }
    rimLit(b, 1, 0.4);
    // light falls from above on the spine, the elbows, the crown of the head: broken, never a wire
    {
      const src = b.data.slice();
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (src[y * w + x] === C_BODY && (y === 0 || src[(y - 1) * w + x]! >>> 24 === 0) && hash3(x >> 2, y >> 3, h) / 4294967296 < 0.7) b.data[y * w + x] = C_RIM;
    }
    // the mouth and what looks out from under the hair
    b.set(Math.round(hx - h * 0.05), Math.round(hy + h * 0.14), C_VOID);
    b.set(Math.round(hx - h * 0.02), Math.round(hy + h * 0.15), C_VOID);
    b.set(Math.round(hx - h * 0.07), Math.round(hy + h * 0.0), C_EYE);
    if (h >= 20) b.set(Math.round(hx - h * 0.01), Math.round(hy + h * 0.01), C_EYE);
    return b;
  });
}

/** An arm that is too long, reaching in with splayed fingers: bone under skin, knuckles, nails. Reaches right from x = 0. */
export function reacher(len: number, frame = 0): IndexSprite {
  len = Math.max(16, Math.round(len));
  frame %= 3;
  return cached(`reacher:${len}:${frame}`, () => {
    const h = Math.round(len * 0.8);
    const b = new PixelBuffer(len + 2, h);
    const my = h * 0.52;
    const bend = [0, -0.05, 0.04][frame]! * len;
    const elbow: Pt = [len * 0.42, my - len * 0.09 + bend];
    const wrist: Pt = [len * 0.7, my + len * 0.02 + bend * 0.5];
    // upper arm, a knob of an elbow, a forearm of two bones
    limb(b, [[-2, my + len * 0.06], elbow], Math.max(1.8, len * 0.062), Math.max(1.3, len * 0.04));
    b.fillCircle(Math.round(elbow[0]), Math.round(elbow[1]), Math.max(1, len * 0.042), C_BODY);
    limb(b, [elbow, wrist], Math.max(1.2, len * 0.034), Math.max(1, len * 0.024));
    b.line(Math.round(elbow[0] + len * 0.05), Math.round(elbow[1] + len * 0.02), Math.round(wrist[0] - len * 0.04), Math.round(wrist[1] - 1), C_FOLD);
    // the back of the hand
    const palm: Pt = [wrist[0] + len * 0.06, wrist[1]];
    b.fillEllipse(Math.round(wrist[0] - len * 0.01), Math.round(wrist[1] - len * 0.045), Math.max(3, Math.round(len * 0.11)), Math.max(3, Math.round(len * 0.09)), C_BODY);
    const fl = len * 0.24;
    const fan = [-1.05, -0.5, -0.1, 0.32, 0.95];
    fan.forEach((a, i) => {
      const curl = [0.35, 0.12, 0, -0.12, -0.4][i]! + [0, 0.3, -0.22][frame]! * (i % 2 ? 1 : 0.6);
      const l = fl * [0.7, 0.95, 1, 0.92, 0.72][i]!;
      const k1: Pt = [palm[0] + Math.cos(a) * l * 0.42, palm[1] + Math.sin(a) * l * 0.42];
      const k2: Pt = [k1[0] + Math.cos(a + curl * 0.6) * l * 0.34, k1[1] + Math.sin(a + curl * 0.6) * l * 0.34];
      const tip: Pt = [k2[0] + Math.cos(a + curl * 1.3) * l * 0.36, k2[1] + Math.sin(a + curl * 1.3) * l * 0.36];
      limb(b, [palm, k1, k2, tip], Math.max(0.9, len * 0.016), 0.5);
      // a long nail
      b.set(Math.round(tip[0] + Math.cos(a + curl * 1.3)), Math.round(tip[1] + Math.sin(a + curl * 1.3)), C_PALE);
      if (len >= 50) {
        // knuckles
        b.set(Math.round(k1[0]), Math.round(k1[1]) - 1, C_BODY);
        b.set(Math.round(k2[0]), Math.round(k2[1]) - 1, C_BODY);
      }
    });
    // sinew along the forearm, the hollow under it
    b.line(Math.round(elbow[0] + len * 0.03), Math.round(elbow[1] - 1), Math.round(wrist[0]), Math.round(wrist[1] - len * 0.012), C_FOLD);
    b.line(Math.round(len * 0.06), Math.round(my + len * 0.03), Math.round(elbow[0] - len * 0.04), Math.round(elbow[1] - len * 0.01), C_FOLD);
    b.line(Math.round(len * 0.08), Math.round(my + len * 0.09), Math.round(elbow[0] - len * 0.02), Math.round(elbow[1] + len * 0.035), C_VOID);
    {
      const src = b.data.slice();
      const bw = b.w;
      for (let y = 0; y < h; y++) for (let x = 0; x < bw; x++) if (src[y * bw + x] === C_BODY && (y === 0 || src[(y - 1) * bw + x]! >>> 24 === 0) && hash3(x >> 2, y >> 2, len) / 4294967296 < 0.55) b.data[y * bw + x] = C_RIM;
    }
    return b;
  });
}

/** The hanged: a rope from above, a head on a broken neck, feet pointing at the floor. `h` includes the rope. */
export function hanged(h: number, sway = 0): IndexSprite {
  h = Math.max(24, Math.round(h));
  return cached(`hanged:${h}:${sway}`, () => {
    const w = Math.round(h * 0.4) | 1;
    const b = new PixelBuffer(w, h);
    const cx = w / 2 + sway;
    const top = h * 0.38;
    const u = h - top;
    b.line(Math.round(w / 2), 0, Math.round(cx), Math.round(top), C_FOLD);
    // head tilted on the knot
    b.fillEllipse(Math.round(cx - 0.02 * u), Math.round(top - 0.02 * u), Math.max(3, Math.round(0.15 * u)), Math.max(3, Math.round(0.17 * u)), C_PALE);
    // shroud of a body
    b.fillPolygon(
      [
        [cx - 0.03 * u, top + 0.14 * u],
        [cx - 0.14 * u, top + 0.2 * u],
        [cx - 0.12 * u, top + 0.62 * u],
        [cx - 0.07 * u, top + 0.86 * u],
        [cx + 0.07 * u, top + 0.86 * u],
        [cx + 0.12 * u, top + 0.62 * u],
        [cx + 0.14 * u, top + 0.2 * u],
        [cx + 0.03 * u, top + 0.14 * u],
      ],
      C_BODY,
    );
    limb(b, [[cx - 0.13 * u, top + 0.22 * u], [cx - 0.16 * u, top + 0.45 * u], [cx - 0.15 * u, top + 0.6 * u]], Math.max(1, 0.03 * u), 0.7);
    limb(b, [[cx + 0.13 * u, top + 0.22 * u], [cx + 0.16 * u, top + 0.45 * u], [cx + 0.15 * u, top + 0.6 * u]], Math.max(1, 0.03 * u), 0.7);
    // feet, toes down
    limb(b, [[cx - 0.04 * u, top + 0.84 * u], [cx - 0.045 * u, top + 0.99 * u]], Math.max(1, 0.03 * u), 0.6, C_PALE);
    limb(b, [[cx + 0.04 * u, top + 0.84 * u], [cx + 0.035 * u, top + 0.97 * u]], Math.max(1, 0.03 * u), 0.6, C_PALE);
    b.line(Math.round(cx - 0.02 * u), Math.round(top + 0.3 * u), Math.round(cx - 0.04 * u), Math.round(top + 0.8 * u), C_FOLD);
    b.line(Math.round(cx + 0.05 * u), Math.round(top + 0.34 * u), Math.round(cx + 0.05 * u), Math.round(top + 0.8 * u), C_FOLD);
    rimLit(b, -1);
    return b;
  });
}

/** The mourning dead: a thin standing figure with a bowed (or missing) head. variant 0–3. */
export function mourner(h: number, variant = 0): IndexSprite {
  h = Math.max(14, Math.round(h));
  variant &= 3;
  return cached(`mourner:${h}:${variant}`, () => {
    const w = Math.round(h * 0.42) | 1;
    const b = new PixelBuffer(w, h);
    const cx = w / 2;
    const u = h;
    const small = variant === 3 ? 0.72 : 1;
    const y0 = h - h * small;
    const U = u * small;
    b.fillPolygon(
      [
        [cx - 0.04 * U, y0 + 0.15 * U],
        [cx - 0.13 * U, y0 + 0.2 * U],
        [cx - 0.11 * U, y0 + 0.55 * U],
        [cx - 0.14 * U, h],
        [cx + 0.14 * U, h],
        [cx + 0.11 * U, y0 + 0.55 * U],
        [cx + 0.13 * U, y0 + 0.2 * U],
        [cx + 0.04 * U, y0 + 0.15 * U],
      ],
      C_BODY,
    );
    limb(b, [[cx - 0.12 * U, y0 + 0.22 * U], [cx - 0.15 * U, y0 + 0.42 * U], [cx - 0.13 * U, y0 + 0.58 * U]], Math.max(1, 0.028 * U), 0.6);
    if (variant !== 2) limb(b, [[cx + 0.12 * U, y0 + 0.22 * U], [cx + 0.15 * U, y0 + 0.42 * U], [cx + 0.13 * U, y0 + 0.58 * U]], Math.max(1, 0.028 * U), 0.6);
    b.line(Math.round(cx - 0.03 * U), Math.round(y0 + 0.3 * U), Math.round(cx - 0.06 * U), h - 2, C_FOLD);
    b.line(Math.round(cx + 0.05 * U), Math.round(y0 + 0.35 * U), Math.round(cx + 0.07 * U), h - 2, C_FOLD);
    if (variant !== 1) {
      // bowed head
      b.fillEllipse(Math.round(cx - 0.075 * U), Math.round(y0 + 0.03 * U), Math.max(3, Math.round(0.14 * U)), Math.max(3, Math.round(0.15 * U)), C_PALE);
      b.fillEllipse(Math.round(cx - 0.075 * U), Math.round(y0 + 0.02 * U), Math.max(3, Math.round(0.14 * U)), Math.max(2, Math.round(0.08 * U)), C_BODY);
    } else {
      // headless: a stump and what ran from it
      b.fillRect(Math.round(cx - 0.02 * U), Math.round(y0 + 0.11 * U), Math.max(1, Math.round(0.04 * U)), Math.max(1, Math.round(0.05 * U)), C_WET);
      b.line(Math.round(cx), Math.round(y0 + 0.16 * U), Math.round(cx + 0.02 * U), Math.round(y0 + 0.4 * U), C_WET);
    }
    rimLit(b, -1);
    return b;
  });
}

/**
 * The executioner of a past death: a sack hood with two slits, a butcher's shoulders and belly, a leather apron,
 * a great bearded axe. pose 0 = axe raised high, 1 = coming down, 2 = buried (the blow has landed). `h` is the
 * figure's height without the axe; the sprite is padded above and to the sides for the swing.
 */
export function executioner(h: number, pose = 0): IndexSprite {
  h = Math.max(40, Math.round(h));
  pose = Math.max(0, Math.min(2, pose | 0));
  return cached(`executioner:${h}:${pose}`, () => {
    const pad = Math.round(h * 0.62);
    const w = Math.round(h * 1.5);
    const b = new PixelBuffer(w, h + pad);
    const cx = w * 0.5;
    const u = h;
    const Y = (v: number): number => pad + v * u;
    // legs, boots
    for (const sx of [-1, 1]) {
      b.fillPolygon(
        [
          [cx + sx * 0.03 * u, Y(0.6)],
          [cx + sx * 0.18 * u, Y(0.6)],
          [cx + sx * 0.2 * u, Y(0.9)],
          [cx + sx * 0.22 * u, Y(1)],
          [cx + sx * 0.05 * u, Y(1)],
          [cx + sx * 0.06 * u, Y(0.9)],
        ],
        C_BODY,
      );
      b.hline(Math.round(cx + sx * 0.055 * u), Math.round(cx + sx * 0.2 * u), Math.round(Y(0.86)), C_FOLD);
    }
    // trunk: wide shoulders over a hard belly
    b.fillPolygon(
      [
        [cx - 0.29 * u, Y(0.2)],
        [cx - 0.23 * u, Y(0.42)],
        [cx - 0.22 * u, Y(0.66)],
        [cx + 0.22 * u, Y(0.66)],
        [cx + 0.23 * u, Y(0.42)],
        [cx + 0.29 * u, Y(0.2)],
        [cx + 0.13 * u, Y(0.12)],
        [cx - 0.13 * u, Y(0.12)],
      ],
      C_BODY,
    );
    b.fillEllipse(Math.round(cx - 0.21 * u), Math.round(Y(0.36)), Math.round(0.42 * u), Math.round(0.34 * u), C_BODY);
    // the apron: bib, straps crossing the chest, a rope at the waist, what has dried on it
    b.fillPolygon(
      [
        [cx - 0.1 * u, Y(0.27)],
        [cx - 0.16 * u, Y(0.54)],
        [cx - 0.15 * u, Y(0.86)],
        [cx + 0.15 * u, Y(0.86)],
        [cx + 0.16 * u, Y(0.54)],
        [cx + 0.1 * u, Y(0.27)],
      ],
      C_FOLD,
    );
    b.line(Math.round(cx - 0.1 * u), Math.round(Y(0.27)), Math.round(cx - 0.2 * u), Math.round(Y(0.15)), C_FOLD);
    b.line(Math.round(cx + 0.1 * u), Math.round(Y(0.27)), Math.round(cx + 0.2 * u), Math.round(Y(0.15)), C_FOLD);
    for (let i = 0; i < 4; i++) b.line(Math.round(cx - 0.09 * u + i * 0.06 * u), Math.round(Y(0.56)), Math.round(cx - 0.11 * u + i * 0.075 * u), Math.round(Y(0.85)), C_BODY);
    b.fillRect(Math.round(cx - 0.22 * u), Math.round(Y(0.5)), Math.round(0.44 * u), Math.max(2, Math.round(0.022 * u)), C_VOID);
    b.fillRect(Math.round(cx - 0.02 * u), Math.round(Y(0.49)), Math.max(2, Math.round(0.04 * u)), Math.max(3, Math.round(0.04 * u)), C_RIM);
    const stain = prng(h * 3 + 11);
    for (let i = 0; i < Math.round(u * 0.3); i++) {
      const sx = cx + stain.range(-0.12, 0.12) * u;
      const sy = Y(stain.range(0.56, 0.84));
      b.set(Math.round(sx), Math.round(sy), C_WET);
      if (i % 3 === 0) b.set(Math.round(sx), Math.round(sy) + 1, C_WET);
    }
    // hood: a blunt sack, stitched down the middle, tied at the neck
    b.fillPolygon(
      [
        [cx - 0.115 * u, Y(0.22)],
        [cx - 0.1 * u, Y(0.04)],
        [cx - 0.04 * u, Y(-0.025)],
        [cx + 0.06 * u, Y(-0.01)],
        [cx + 0.105 * u, Y(0.06)],
        [cx + 0.115 * u, Y(0.22)],
        [cx, Y(0.27)],
      ],
      C_BODY,
    );
    for (let y = Y(0.0); y < Y(0.22); y += 3) b.set(Math.round(cx + 0.005 * u), Math.round(y), C_FOLD);
    b.hline(Math.round(cx - 0.11 * u), Math.round(cx + 0.11 * u), Math.round(Y(0.205)), C_FOLD);
    // arms (bare, banded at the wrist) and the axe
    const hands: Pt = pose === 0 ? [cx + 0.06 * u, Y(-0.2)] : pose === 1 ? [cx - 0.04 * u, Y(0.0)] : [cx - 0.08 * u, Y(0.48)];
    const ang = pose === 0 ? -0.9 : pose === 1 ? -2.45 : 2.5;
    const sl = 0.6 * u;
    const head: Pt = [hands[0] + Math.cos(ang) * sl, hands[1] + Math.sin(ang) * sl];
    const butt: Pt = [hands[0] - Math.cos(ang) * sl * 0.3, hands[1] - Math.sin(ang) * sl * 0.3];
    const elbowL: Pt = pose === 2 ? [cx - 0.34 * u, Y(0.42)] : [cx - 0.34 * u, Y(pose === 0 ? -0.02 : 0.1)];
    const elbowR: Pt = pose === 2 ? [cx + 0.27 * u, Y(0.44)] : [cx + 0.36 * u, Y(pose === 0 ? -0.04 : 0.08)];
    const gripL: Pt = [hands[0] - Math.cos(ang) * 0.07 * u, hands[1] - Math.sin(ang) * 0.07 * u];
    const gripR: Pt = [hands[0] + Math.cos(ang) * 0.07 * u, hands[1] + Math.sin(ang) * 0.07 * u];
    limb(b, [butt, head], Math.max(1, 0.016 * u), Math.max(1, 0.016 * u), C_FOLD);
    limb(b, [[cx - 0.25 * u, Y(0.2)], elbowL, gripL], 0.075 * u, 0.045 * u);
    limb(b, [[cx + 0.26 * u, Y(0.2)], elbowR, gripR], 0.075 * u, 0.045 * u);
    b.fillCircle(Math.round(gripL[0]), Math.round(gripL[1]), 0.05 * u, C_BODY);
    b.fillCircle(Math.round(gripR[0]), Math.round(gripR[1]), 0.05 * u, C_BODY);
    // the blade: a bearded crescent across the shaft's end, a spike behind it
    const nx = -Math.sin(ang);
    const ny = Math.cos(ang);
    const tx = Math.cos(ang);
    const ty = Math.sin(ang);
    const bl = 0.24 * u;
    const side = pose === 2 ? -1 : 1;
    const P = (along: number, across: number): Pt => [head[0] + tx * along * bl + nx * across * side * bl, head[1] + ty * along * bl + ny * across * side * bl];
    b.fillPolygon([P(-0.5, 0), P(-0.85, 0.7), P(-0.45, 1.3), P(0.3, 1.3), P(0.8, 0.65), P(0.4, 0.4), P(0.3, 0)], C_RIM);
    b.fillPolygon([P(-0.35, 0), P(-0.2, 0.5), P(0.2, 0.5), P(0.25, 0)], C_FOLD);
    b.fillPolygon([P(-0.3, 0), P(-0.1, -0.7), P(0.2, 0)], C_FOLD);
    // the edge catches what light there is
    const edge = [P(-0.85, 0.7), P(-0.45, 1.3), P(0.3, 1.3), P(0.8, 0.65)];
    for (let i = 0; i + 1 < edge.length; i++) b.line(Math.round(edge[i]![0]), Math.round(edge[i]![1]), Math.round(edge[i + 1]![0]), Math.round(edge[i + 1]![1]), C_CORE);
    // form: the right flank of everything turns from the light into the deepest dark, through a narrow dithered edge
    for (let y = 0; y < b.h; y++) {
      let x0 = -1;
      for (let x = 0; x <= w; x++) {
        const solid = x < w && b.get(x, y) === C_BODY;
        if (solid && x0 < 0) x0 = x;
        if (!solid && x0 >= 0) {
          const run = x - x0;
          if (run >= 5) {
            const from = x0 + Math.round(run * 0.62);
            for (let xx = from; xx < x; xx++) if (xx - from > 2 || BAY4[((y & 3) << 2) | (xx & 3)]! < 8) b.set(xx, y, C_VOID);
          }
          x0 = -1;
        }
      }
    }
    // sinew on the arms, creases in the hood
    b.line(Math.round(cx - 0.27 * u), Math.round(Y(0.19)), Math.round(elbowL[0] + 0.02 * u), Math.round(elbowL[1] + 0.01 * u), C_FOLD);
    b.line(Math.round(cx + 0.24 * u), Math.round(Y(0.19)), Math.round(elbowR[0] - 0.03 * u), Math.round(elbowR[1] + 0.01 * u), C_FOLD);
    b.line(Math.round(cx - 0.06 * u), Math.round(Y(0.0)), Math.round(cx - 0.085 * u), Math.round(Y(0.18)), C_FOLD);
    b.line(Math.round(cx + 0.05 * u), Math.round(Y(0.02)), Math.round(cx + 0.08 * u), Math.round(Y(0.19)), C_VOID);
    b.line(Math.round(cx - 0.02 * u), Math.round(Y(0.14)), Math.round(cx - 0.05 * u), Math.round(Y(0.24)), C_VOID);
    rimLit(b, -1, 0.7);
    // eye slits
    b.fillRect(Math.round(cx - 0.065 * u), Math.round(Y(0.095)), Math.max(2, Math.round(0.04 * u)), Math.max(1, Math.round(0.012 * u)), C_EYE);
    b.fillRect(Math.round(cx + 0.03 * u), Math.round(Y(0.095)), Math.max(2, Math.round(0.04 * u)), Math.max(1, Math.round(0.012 * u)), C_EYE);
    if (pose === 2) {
      // what the axe opened
      const r = prng(h * 7 + 3);
      for (let i = 0; i < Math.round(u * 0.3); i++) {
        const a = -Math.PI * r.range(0.1, 0.9);
        const d = r.range(0.05, 0.45) * u;
        const px = Math.round(head[0] + Math.cos(a) * d);
        const py = Math.round(head[1] + Math.sin(a) * d * 0.8);
        b.set(px, py, C_WET);
        if (i % 2) b.set(px + 1, py, C_WET);
        if (i % 3 === 0) b.set(px, py + 1, C_WET);
      }
    }
    return b;
  });
}

/**
 * A skull as large as the view: the face that comes with a spike of horror. It is modelled, not drawn flat: a
 * height field (cranium, brow ridges, cheekbones, nasal bone, the two jaws, the hollows of the temples and under
 * the cheekbones) is lit hard from the upper left, and everything the light does not reach is simply not there, so
 * half the skull stays in the dark it comes out of. Roles: rim = bone in the light, pale = bone, fold = bone in
 * shadow, body = cold deep shadow, void = sockets and gaps, core / eye = the embers far back in the sockets.
 */
export function visage(h: number, jaw = 0): IndexSprite {
  h = Math.max(40, Math.round(h));
  return cached(`visage:${h}:${jaw}`, () => {
    const w = Math.round(h * 0.78);
    const H = h + 12;
    const b = new PixelBuffer(w, H);
    const drop = jaw * 0.055;
    const r = prng(h * 13 + 1);
    const Z = new Float32Array(w * H).fill(-1);
    /** 0 bone, 1 orbit, 2 nose, 3 mouth */
    const hole = new Uint8Array(w * H);
    const ell = (u: number, v: number, cu: number, cv: number, ru: number, rv: number): number => {
      const a = (u - cu) / ru;
      const c = (v - cv) / rv;
      const d = 1 - a * a - c * c;
      return d > 0 ? Math.sqrt(d) : -1;
    };
    const bump = (u: number, v: number, cu: number, cv: number, ru: number, rv: number): number => {
      const a = (u - cu) / ru;
      const c = (v - cv) / rv;
      const d = 1 - a * a - c * c;
      return d > 0 ? d * d : 0;
    };
    const U = (x: number): number => (x + 0.5 - w / 2) / (w / 2);
    const V = (y: number): number => (y + 0.5) / h;
    const mouthTop = 0.758;
    const mouthBot = 0.822 + drop;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < w; x++) {
        const u = U(x);
        const v = V(y);
        const au = Math.abs(u);
        let z = ell(u, v, 0, 0.33, 0.97, 0.335);
        z = Math.max(z, ell(u, v, 0, 0.58, 0.8, 0.2) * 0.84);
        z = Math.max(z, ell(u, v, 0, 0.71, 0.52, 0.1) * 0.8);
        // the lower jaw: its body under the mouth, its two branches rising beside the upper jaw to the hinge
        const body = Math.max(ell(u, v, 0, 0.875 + drop, 0.58, 0.125) * 0.66, ell(u, v, 0, 0.945 + drop, 0.36, 0.07) * 0.7);
        const branch = ell(au, v, 0.55, 0.78 + drop * 0.5, 0.1, 0.15) * 0.5;
        if (v > mouthBot - 0.01) z = Math.max(z, body);
        z = Math.max(z, branch);
        if (z < 0) continue;
        z += 0.24 * bump(au, v, 0.4, 0.405, 0.47, 0.062);
        z += 0.2 * bump(au, v, 0.68, 0.595, 0.3, 0.058);
        z += 0.12 * bump(u, v, 0, 0.47, 0.12, 0.1);
        z += 0.12 * bump(u, v, 0, 0.95 + drop, 0.26, 0.06);
        z -= 0.3 * bump(au, v, 0.93, 0.47, 0.22, 0.15);
        z -= 0.34 * bump(au, v, 0.56, 0.7, 0.21, 0.075);
        Z[y * w + x] = z;
        // orbits: not circles: squarish, heavier at the outer corner, which droops
        const oa = (au - 0.42) / 0.275;
        const oc = (v - 0.502 - 0.022 * oa) / 0.098;
        if (Math.pow(Math.abs(oa), 2.7) + Math.pow(Math.abs(oc), 2.7) < 1) hole[y * w + x] = 1;
        // nose: a pear split by the septum
        const nt = (v - 0.535) / 0.165;
        if (nt > 0 && nt < 1 && au < 0.025 + 0.15 * Math.pow(nt, 0.8) * (nt > 0.84 ? (1 - nt) / 0.16 : 1) && !(au < 0.016 && nt > 0.5)) hole[y * w + x] = 2;
        if (v > mouthTop && v < mouthBot && au < 0.5 - (v - mouthTop) * 0.4) hole[y * w + x] = 3;
      }
    }
    // light: hard, from the upper left; the far side of the head is given up to the dark
    const L = [-0.62, -0.52, 0.59];
    const side = (u: number): number => (u < 0.08 ? 1 : u > 0.74 ? 0 : 1 - (u - 0.08) / 0.66);
    const zAt = (x: number, y: number): number => (x < 0 || y < 0 || x >= w || y >= H ? -0.4 : Z[y * w + x]! < 0 ? -0.4 : Z[y * w + x]!);
    const lit = new Float32Array(w * H);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < w; x++) {
        const k = y * w + x;
        if (Z[k]! < 0) continue;
        const gx = ((zAt(x + 1, y) - zAt(x - 1, y)) / 2) * (w / 2);
        const gy = ((zAt(x, y + 1) - zAt(x, y - 1)) / 2) * (w / 2);
        const n = 1 / Math.hypot(gx, gy, 1);
        const lam = Math.max(0, (-gx * L[0]! - gy * L[1]! + L[2]!) * n);
        const u = U(x);
        const v = V(y);
        lit[k] = lam * (0.25 + 0.75 * side(u)) * (v > 0.8 ? 0.82 : 1) + 0.03 * side(u);
        if (hole[k] === 1) {
          // inside the orbit: the far lower wall catches a little light, the rest is the pit
          const oa = (Math.abs(u) - 0.42) / 0.275;
          const oc = (v - 0.502 - 0.022 * oa) / 0.098;
          const wall = Math.pow(Math.abs(oa), 2.7) + Math.pow(Math.abs(oc), 2.7);
          const facing = (u > 0 ? oa : -oa) * 0.6 + oc * 0.7;
          lit[k] = wall > 0.62 && facing > 0.25 ? 0.2 * side(u) * (wall - 0.5) * 2 : -1;
        } else if (hole[k]) {
          lit[k] = -1;
        }
      }
    }
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < w; x++) {
        const k = y * w + x;
        if (Z[k]! < 0) continue;
        const u = U(x);
        const v = lit[k]! + (BAY4[((y & 3) << 2) | (x & 3)]! - 7.5) * 0.006;
        if (lit[k]! < 0) {
          // a pit: ink where the bone around it shows, nothing at all on the dark side
          if (side(u) > 0.22) b.set(x, y, C_VOID);
          continue;
        }
        if (v >= 0.72) b.set(x, y, C_RIM);
        else if (v >= 0.5) b.set(x, y, C_PALE);
        else if (v >= 0.3) b.set(x, y, C_FOLD);
        else if (v >= 0.13) b.set(x, y, C_BODY);
      }
    }
    // teeth: long, uneven, some gone; roots show as ridges in the bone of the jaw
    const teeth = 11;
    const span = 0.9;
    for (let row = 0; row < 2; row++) {
      for (let i = 0; i < teeth; i++) {
        if ((row === 0 && (i === 6 || i === 9)) || (row === 1 && (i === 3 || i === 4 || i === 8))) continue;
        const uc = (-span / 2 + ((i + 0.5) / teeth) * span) * (1 - 0.08 * row);
        const tw = Math.max(1.2, ((span / teeth) * (w / 2)) / 2 - 0.6);
        const fang = i === 2 || i === 8;
        const len = h * (row === 0 ? (fang ? 0.07 : 0.048) : 0.04) * (0.75 + r.next() * 0.5);
        const xc = w / 2 + uc * (w / 2);
        const y0 = row === 0 ? mouthTop * h - 1 : (mouthBot + 0.012) * h - len;
        const sd = side(uc);
        if (sd < 0.12) continue;
        const chip = r.next();
        for (let d = 0; d < len; d++) {
          const t = row === 0 ? d / len : 1 - d / len;
          // the crown narrows to its biting edge; a chipped one loses a corner
          const half = tw * (t > 0.7 ? 1 - (t - 0.7) * (fang ? 2.6 : 1.1) : 1);
          for (let dx = -Math.ceil(half); dx <= Math.ceil(half); dx++) {
            if (Math.abs(dx) > half) continue;
            if (chip < 0.35 && t > 0.72 && dx > 0) continue;
            const x = Math.round(xc + dx);
            const y = Math.round(y0 + d);
            b.set(x, y, dx <= -half + 1 && sd > 0.6 ? C_RIM : dx >= half - 1 ? (sd > 0.5 ? C_FOLD : C_BODY) : sd > 0.5 ? C_PALE : C_FOLD);
          }
        }
        // the root, up into the bone
        const ry = row === 0 ? mouthTop * h - 2 : (mouthBot + 0.012) * h + 1;
        for (let d = 0; d < h * 0.03; d++) {
          const x = Math.round(xc + tw + 0.5);
          const y = Math.round(row === 0 ? ry - d : ry + d);
          const c = b.get(x, y);
          if (c === C_PALE || c === C_RIM) b.set(x, y, C_FOLD);
          else if (c === C_FOLD) b.set(x, y, C_BODY);
        }
      }
    }
    // sutures and cracks, deep enough to hold shadow: an ink line with a lit lip under it
    const scratch = (x: number, y: number, deep: boolean): void => {
      const c = b.get(x, y);
      if (c === 0 || c === C_VOID) return;
      b.set(x, y, deep ? C_VOID : c === C_RIM ? C_PALE : c === C_PALE ? C_FOLD : C_BODY);
      if (deep && b.get(x, y + 1) === C_PALE) b.set(x, y + 1, C_RIM);
    };
    const crack = (x0: number, y0: number, ang: number, len: number, deep: boolean, fork = 0.12): void => {
      let x = x0;
      let y = y0;
      for (let i = 0; i < len; i++) {
        scratch(Math.round(x), Math.round(y), deep && i < len * 0.7);
        ang += r.range(-0.55, 0.55);
        x += Math.cos(ang);
        y += Math.sin(ang);
        if (r.chance(fork) && len > 8) crack(x, y, ang + r.pick([-1, 1]) * 0.9, len * 0.4, false, 0);
      }
    };
    // the coronal suture: a fine zigzag across the dome
    let sx = w * 0.07;
    let sy = h * 0.2;
    for (let i = 0; i < 26; i++) {
      const nx = sx + w * 0.034;
      const ny = h * (0.2 - Math.sin((i / 25) * Math.PI) * 0.075) + (i % 2 ? h * 0.012 : 0);
      for (let t = 0; t <= 4; t++) scratch(Math.round(sx + ((nx - sx) * t) / 4), Math.round(sy + ((ny - sy) * t) / 4), false);
      sx = nx;
      sy = ny;
    }
    crack(w * 0.5, 2, Math.PI / 2, h * 0.2, true);
    crack(w * 0.3, h * 0.13, 1.9, h * 0.16, true);
    crack(w * 0.2, h * 0.39, -2.2, h * 0.1, false);
    crack(w * 0.33, h * 0.6, 1.8, h * 0.1, false);
    crack(w * 0.47, h * 0.69, 1.7, h * 0.06, true);
    crack(w * 0.22, h * 0.62, 0.9, h * 0.08, false);
    // pits and old stains running down from the sockets
    for (let i = 0; i < Math.round(w * 1.1); i++) {
      const x = Math.round(r.range(0.05, 0.7) * w);
      const y = Math.round(r.range(0.04, 0.95) * h);
      scratch(x, y, false);
      if (i % 3 === 0) scratch(x + 1, y, false);
      if (i % 4 === 0) scratch(x, y + 1, false);
    }
    for (const su of [0.2, 0.26, 0.33, 0.39]) {
      const len = h * r.range(0.03, 0.09);
      for (let d = 0; d < len; d++) scratch(Math.round(su * w + Math.sin(d / 5)), Math.round(h * 0.6 + d), false);
    }
    // an ember far back in each socket: a single hot pixel and its dimmer neighbours; the one on the dark side burns alone
    for (const eu of [-0.4, 0.4]) {
      const x = Math.round(w / 2 + eu * (w / 2));
      const y = Math.round(h * 0.505);
      b.set(x, y, C_CORE);
      b.set(x + 1, y, C_EYE);
      if (h > 160) {
        b.set(x, y + 1, C_EYE);
        b.set(x - 1, y, C_EYE);
      }
    }
    return b;
  });
}

/**
 * The phantom limb: the forearm and hand that are not there any more, seen as the hero's own. A gaunt, grasping
 * hand: knuckles bent, fingers of different lengths curled toward the palm, tendons standing on its back; it is
 * solid where it is felt most (the hand) and breaks up toward the elbow, where there is nothing. Roles: pale =
 * flesh, rim = its lit edge and the nails, fold = creases and the shadowed flank, body = deep shadow between the
 * tendons, core = where it itches.
 */
export function phantomArm(h: number, frame = 0): IndexSprite {
  h = Math.max(40, Math.round(h));
  frame %= 3;
  return cached(`phantom:${h}:${frame}`, () => {
    const w = Math.round(h * 0.82);
    const b = new PixelBuffer(w, h);
    const grip = [0, 0.22, -0.1][frame]!;
    const wrist: Pt = [w * 0.5, h * 0.56];
    // forearm: two bones under thin skin, widening toward an elbow that is not there
    limb(b, [[w * 0.14, h * 1.02], [w * 0.34, h * 0.78], wrist], h * 0.105, h * 0.058, C_PALE);
    b.fillCircle(Math.round(wrist[0] + h * 0.045), Math.round(wrist[1] + h * 0.012), h * 0.03, C_PALE);
    // the back of the hand: a wedge from the wrist to the row of knuckles
    const knuckles: Pt[] = [
      [w * 0.4, h * 0.36],
      [w * 0.5, h * 0.325],
      [w * 0.6, h * 0.335],
      [w * 0.685, h * 0.375],
    ];
    b.fillPolygon([[wrist[0] - h * 0.055, wrist[1]], [w * 0.345, h * 0.4], ...knuckles, [w * 0.72, h * 0.43], [wrist[0] + h * 0.07, wrist[1] + h * 0.01]], C_PALE);
    // fingers: three joints, each bending further toward the palm (a grasp, not a wave); lengths differ
    const lens = [0.2, 0.235, 0.215, 0.16];
    const dirs = [-1.98, -1.7, -1.45, -1.18];
    knuckles.forEach((k0, i) => {
      const l = lens[i]! * h;
      const bend = 0.34 + grip + (i === 3 ? 0.12 : 0) + (i === 0 ? -0.08 : 0);
      const a0 = dirs[i]!;
      const k1: Pt = [k0[0] + Math.cos(a0) * l * 0.44, k0[1] + Math.sin(a0) * l * 0.44];
      const a1 = a0 + bend;
      const k2: Pt = [k1[0] + Math.cos(a1) * l * 0.32, k1[1] + Math.sin(a1) * l * 0.32];
      const a2 = a1 + bend * 1.25;
      const tip: Pt = [k2[0] + Math.cos(a2) * l * 0.27, k2[1] + Math.sin(a2) * l * 0.27];
      limb(b, [k0, k1], h * 0.03, h * 0.026, C_PALE);
      limb(b, [k1, k2], h * 0.026, h * 0.022, C_PALE);
      limb(b, [k2, tip], h * 0.022, h * 0.016, C_PALE);
      // bony joints, a crease across each
      for (const k of [k0, k1, k2]) {
        b.fillCircle(Math.round(k[0]), Math.round(k[1]), h * 0.03, C_PALE);
        b.hline(Math.round(k[0] - h * 0.017), Math.round(k[0] + h * 0.017), Math.round(k[1] + 1), C_FOLD);
      }
      // the nail
      b.fillRect(Math.round(tip[0] - h * 0.012), Math.round(tip[1] - h * 0.012), Math.max(2, Math.round(h * 0.026)), Math.max(2, Math.round(h * 0.026)), C_RIM);
      // the tendon from the wrist to this knuckle, with the hollow beside it
      b.line(Math.round(wrist[0] + (i - 1.5) * h * 0.012), Math.round(wrist[1] - 2), Math.round(k0[0]), Math.round(k0[1] + h * 0.02), C_RIM);
      if (i < 3) b.line(Math.round(wrist[0] + (i - 1) * h * 0.012), Math.round(wrist[1] - 3), Math.round((k0[0] + knuckles[i + 1]![0]) / 2), Math.round((k0[1] + knuckles[i + 1]![1]) / 2 + h * 0.035), C_BODY);
    });
    // the thumb: set low on the side, hooked
    const t0: Pt = [w * 0.36, h * 0.46];
    const t1: Pt = [w * 0.24, h * 0.39];
    const t2: Pt = [w * 0.19 + grip * 10, h * 0.3];
    const t3: Pt = [w * 0.215 + grip * 16, h * 0.24];
    limb(b, [[wrist[0] - h * 0.03, wrist[1] - h * 0.02], t0, t1], h * 0.04, h * 0.03, C_PALE);
    limb(b, [t1, t2, t3], h * 0.028, h * 0.018, C_PALE);
    b.fillCircle(Math.round(t1[0]), Math.round(t1[1]), h * 0.032, C_PALE);
    b.hline(Math.round(t1[0] - h * 0.017), Math.round(t1[0] + h * 0.017), Math.round(t1[1] + 1), C_FOLD);
    b.fillRect(Math.round(t3[0] - h * 0.012), Math.round(t3[1] - h * 0.012), Math.max(2, Math.round(h * 0.026)), Math.max(2, Math.round(h * 0.026)), C_RIM);
    // wrist creases, the gap between the two bones of the forearm, a vein
    b.line(Math.round(wrist[0] - h * 0.05), Math.round(wrist[1] + h * 0.012), Math.round(wrist[0] + h * 0.06), Math.round(wrist[1] - h * 0.012), C_FOLD);
    b.line(Math.round(wrist[0] - h * 0.055), Math.round(wrist[1] + h * 0.03), Math.round(wrist[0] + h * 0.05), Math.round(wrist[1] + h * 0.008), C_FOLD);
    b.line(Math.round(w * 0.28), Math.round(h * 0.9), Math.round(wrist[0] - h * 0.01), Math.round(wrist[1] + h * 0.06), C_BODY);
    b.line(Math.round(w * 0.33), Math.round(h * 0.84), Math.round(w * 0.37), Math.round(h * 0.72), C_FOLD);
    b.line(Math.round(w * 0.37), Math.round(h * 0.72), Math.round(wrist[0] - h * 0.03), Math.round(wrist[1] + h * 0.05), C_FOLD);
    // lit hard from the upper left: a bright edge there, a shadowed flank two pixels deep on the right
    const src = b.data.slice();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (src[y * w + x] !== C_PALE) continue;
        const clear = (dx: number, dy: number): boolean => {
          const xx = x + dx;
          const yy = y + dy;
          return xx < 0 || yy < 0 || xx >= w || yy >= h || src[yy * w + xx]! >>> 24 === 0;
        };
        if (clear(-1, 0) || clear(0, -1)) b.data[y * w + x] = C_RIM;
        else if (clear(1, 0) || clear(2, 0) || clear(0, 1)) b.data[y * w + x] = C_FOLD;
      }
    }
    // toward the elbow it breaks up: there is nothing there
    for (let y = Math.round(h * 0.66); y < h; y++) {
      const t = (y - h * 0.66) / (h * 0.34);
      for (let x = 0; x < w; x++) if (BAY4[((y & 3) << 2) | (x & 3)]! < t * 18) b.data[y * w + x] = 0;
    }
    return b;
  });
}

// ---- glyphs -----------------------------------------------------------------------------------------------------

export const RUNE_W = 5;
export const RUNE_H = 7;
export const RUNE_COUNT = 28;
/** Pixels between glyphs of a whisper. */
export const LETTER_GAP = 1;

const runes: Uint8Array[] = [];
/** Rune `n` as 7 rows of 5 bits: a stem with hooks, bars and a dot, no two alike. */
export function rune(n: number): Uint8Array {
  n = ((n % RUNE_COUNT) + RUNE_COUNT) % RUNE_COUNT;
  if (runes.length === 0) {
    for (let k = 0; k < RUNE_COUNT; k++) {
      const b = new PixelBuffer(RUNE_W, RUNE_H);
      const r = prng(k * 7919 + 13);
      const on = PAL.bone[7]!;
      const stem = r.pick([0, 2, 2, 4]);
      b.vline(stem, r.int(0, 1), RUNE_H - 1 - r.int(0, 1), on);
      const strokes = 2 + r.int(0, 2);
      for (let s = 0; s < strokes; s++) {
        const y = r.pick([0, 1, 3, 5, 6]);
        switch (r.int(0, 4)) {
          case 0:
            b.hline(Math.min(stem, r.pick([0, 4])), Math.max(stem, r.pick([0, 4])), y, on);
            break;
          case 1:
            b.line(stem, y, stem < 3 ? 4 : 0, Math.max(0, y - 2), on);
            break;
          case 2:
            b.line(stem, y, stem < 3 ? 4 : 0, Math.min(RUNE_H - 1, y + 2), on);
            break;
          case 3:
            b.vline(stem < 3 ? 4 : 0, Math.max(0, y - 1), Math.min(RUNE_H - 1, y + 2), on);
            break;
          default:
            b.set(stem < 3 ? 4 : 0, y, on);
        }
      }
      const rows = new Uint8Array(RUNE_H);
      for (let y = 0; y < RUNE_H; y++) for (let x = 0; x < RUNE_W; x++) if (b.get(x, y) >>> 24) rows[y]! |= 1 << x;
      runes.push(rows);
    }
  }
  return runes[n]!;
}

const letters = new Map<string, { w: number; rows: Uint8Array }>();
/** A letter of the 3 × 5 font as rows of bits. */
export function letter(ch: string): { w: number; rows: Uint8Array } {
  let g = letters.get(ch);
  if (!g) {
    const b = new PixelBuffer(7, 5);
    const w = Math.max(1, drawText(b, ch, 0, 0, PAL.bone[7]!));
    const rows = new Uint8Array(5);
    for (let y = 0; y < 5; y++) for (let x = 0; x < 7; x++) if (b.get(x, y) >>> 24) rows[y]! |= 1 << x;
    letters.set(ch, (g = { w, rows }));
  }
  return g;
}

/** What the walls say (the afflictions' barks, cut to whispers). */
export const WHISPERS: readonly string[] = [
  'THEY ARE WATCHING FROM THE WALLS',
  'WHO MOVED',
  'IT KNOWS YOUR NAME',
  'DO NOT TURN AROUND',
  'THE CANDLE IS OUT',
  'BEHIND YOU',
  'WE ARE ALREADY DEAD',
  'LET IT BLEED',
  'IT WAS ALWAYS OUT',
  'WHY YOU AND NOT THEM',
  'COUNT THE BONES',
  'THE DARK HAS TEETH',
];
