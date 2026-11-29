// The things a broken mind sees: eyes, watchers, crawlers, reaching arms, the hanged, the executioner of a past
// death, a skull visage, rune glyphs. All are drawn once per size as small palette sprites whose colours are
// *roles* (body, fold, rim, eye …): the effect decides how each role lands on the frame (a shadow that darkens
// what is under it, a ghost that lightens it, an emissive eye that is simply put).

import { PixelBuffer } from '../../../pixel/buffer';
import { drawText } from '../../../pixel/font';
import { PAL, type RampName } from '../../../pixel/palette';
import { outline, rim } from '../../../pixel/post';
import { prng } from '../../../pixel/prng';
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

/** Rim on the side that faces the light (`dir` −1 = lit from the left). */
function rimLit(b: PixelBuffer, dir: -1 | 1): void {
  rim(b, [dir, 0], (c) => (isBody(c) ? C_RIM : c));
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

function drawEye(b: PixelBuffer, x0: number, y0: number, W: number, H: number, hue: EyeHue, look: number, open: number, slit: boolean): void {
  const ramp = PAL[hue as RampName];
  const top = ramp.length - 1;
  const sclera = hue === 'bone' ? PAL.bone[4]! : PAL.bone[3]!;
  const scleraDark = hue === 'bone' ? PAL.bone[2]! : PAL.bone[1]!;
  const rI = H / 2 - 0.1;
  const lookPx = Math.round(look * W * 0.16);
  for (let py = 0; py < H; py++) {
    for (let px = 0; px < W; px++) {
      const nx = (px + 0.5 - W / 2) / (W / 2);
      const ny = (py + 0.5 - H / 2) / (H / 2);
      if (Math.abs(ny) > Math.pow(Math.max(0, 1 - nx * nx), 0.75) + 0.02) continue;
      // the lid comes down from above
      const lid = open >= 2 ? -2 : open === 1 ? -0.15 : 0.55;
      if (ny < lid) {
        b.set(x0 + px, y0 + py, C_VOID);
        continue;
      }
      const ix = px + 0.5 - W / 2 - lookPx;
      const iy = py + 0.5 - H / 2;
      const d = Math.hypot(ix, iy);
      let c: number;
      if (d < rI) {
        const pupil = slit ? Math.abs(ix) < 0.75 && Math.abs(iy) < rI - 0.4 : d < rI * 0.42;
        if (pupil) c = C_VOID;
        else if (ix < -rI * 0.25 && iy < -rI * 0.2 && d < rI * 0.85 && H >= 5) c = ramp[top]!;
        else c = d > rI - 1 && H >= 5 ? ramp[top - 3]! : ramp[top - 1]!;
      } else {
        c = py === 0 || ny < lid + 0.3 ? scleraDark : sclera;
      }
      b.set(x0 + px, y0 + py, c);
    }
  }
}

const EYE_DIM: readonly (readonly [number, number, number])[] = [
  [2, 1, 2],
  [3, 2, 2],
  [5, 3, 3],
  [9, 5, 5],
  [13, 7, 8],
];

/**
 * A pair of eyes in the dark. size 0 (two glints) .. 4 (13 × 7 each, iris, slit pupil, wet glint); `look` −1..1
 * turns the gaze; `open` 0 closed, 1 half-lidded, 2 open. One eye of a pair may be gone (`single`).
 */
export function eyePair(size: number, hue: EyeHue, look: number, open: number, slit = true, single = false): IndexSprite {
  size = Math.max(0, Math.min(EYE_SIZES - 1, size | 0));
  const lk = look < -0.33 ? -1 : look > 0.33 ? 1 : 0;
  return cached(`eye:${size}:${hue}:${lk}:${open}:${slit ? 1 : 0}:${single ? 1 : 0}`, () => {
    const [W, H, gap] = EYE_DIM[size]!;
    const b = new PixelBuffer(W * 2 + gap + 2, H + 2);
    const ramp = PAL[hue as RampName];
    const top = ramp.length - 1;
    if (open <= 0) {
      // closed: a dark lash line, barely there
      b.hline(1, W, 1 + (H >> 1), PAL.stone[3]!);
      if (!single) b.hline(1 + W + gap, W * 2 + gap, 1 + (H >> 1), PAL.stone[3]!);
      return b;
    }
    if (size === 0) {
      const c = open === 1 ? ramp[top - 2]! : ramp[top]!;
      b.set(1 + (lk > 0 ? 1 : 0), 1, c);
      b.set(1 + (lk > 0 ? 0 : 1), 1, ramp[top - 2]!);
      if (!single) {
        b.set(1 + W + gap + (lk > 0 ? 1 : 0), 1, c);
        b.set(1 + W + gap + (lk > 0 ? 0 : 1), 1, ramp[top - 2]!);
      }
      return b;
    }
    if (size === 1) {
      for (const ox of single ? [1] : [1, 1 + W + gap]) {
        b.set(ox, 1, ramp[top - 2]!);
        b.set(ox + 1, 1, open === 1 ? ramp[top - 2]! : ramp[top]!);
        b.set(ox + 2, 1, ramp[top - 2]!);
        b.set(ox + 1 + lk, 2, open === 1 ? ramp[top - 3]! : ramp[top - 1]!);
        if (open === 2) b.set(ox + 1 + lk, 1, C_VOID);
      }
      return b;
    }
    drawEye(b, 1, 1, W, H, hue, lk, open, slit);
    if (!single) drawEye(b, 1 + W + gap, 1, W, H, hue, lk, open, slit);
    return outline(b);
  });
}

// ---- figures ----------------------------------------------------------------------------------------------------

/**
 * The watcher: a hooded, cloaked shape standing where the light ends, arms too long, two pin-point eyes. `h` is
 * its height in pixels (drawn natively for that size). pose 0 stands, 1 leans its head, 2 raises a hand.
 */
export function watcher(h: number, pose = 0, seed = 0): IndexSprite {
  h = Math.max(14, Math.round(h));
  return cached(`watcher:${h}:${pose}:${seed}`, () => {
    const w = Math.round(h * 0.62) | 1;
    const b = new PixelBuffer(w, h);
    const cx = w / 2;
    const u = h;
    const r = prng(seed * 31 + h);
    const lean = pose === 1 ? 0.035 * u : 0;
    // cloak: narrow shoulders, long fall, a ragged hem
    const hem: Pt[] = [];
    const hw = 0.2 * u;
    for (let i = 0; i <= 8; i++) hem.push([cx + hw - (i / 8) * hw * 2, h - (i % 2 ? r.range(0.0, 0.035) * u : r.range(0.02, 0.07) * u)]);
    b.fillPolygon(
      [
        [cx - 0.05 * u, 0.13 * u],
        [cx - 0.155 * u, 0.2 * u],
        [cx - 0.17 * u, 0.5 * u],
        [cx - hw, h - 0.03 * u],
        ...hem.reverse(),
        [cx + hw, h - 0.03 * u],
        [cx + 0.17 * u, 0.5 * u],
        [cx + 0.155 * u, 0.2 * u],
        [cx + 0.05 * u, 0.13 * u],
      ],
      C_BODY,
    );
    // folds
    for (const fx of [-0.11, -0.04, 0.03, 0.1]) {
      const x0 = cx + fx * u;
      b.line(Math.round(x0), Math.round(0.3 * u + r.range(0, 0.1) * u), Math.round(x0 + fx * 0.35 * u), Math.round(h - 0.08 * u), C_FOLD);
    }
    // arms: hanging to the knees, or one raised, beckoning
    const armL: Pt[] = [
      [cx - 0.15 * u, 0.22 * u],
      [cx - 0.21 * u, 0.42 * u],
      [cx - 0.2 * u, 0.62 * u],
    ];
    const armR: Pt[] =
      pose === 2
        ? [
            [cx + 0.15 * u, 0.22 * u],
            [cx + 0.25 * u, 0.3 * u],
            [cx + 0.27 * u, 0.12 * u],
          ]
        : [
            [cx + 0.15 * u, 0.22 * u],
            [cx + 0.21 * u, 0.42 * u],
            [cx + 0.2 * u, 0.62 * u],
          ];
    limb(b, armL, Math.max(1, 0.028 * u), Math.max(0.6, 0.014 * u));
    limb(b, armR, Math.max(1, 0.028 * u), Math.max(0.6, 0.014 * u));
    if (h >= 34) {
      claws(b, armL[2]![0], armL[2]![1], 0.07 * u, Math.PI / 2, 0.9);
      claws(b, armR[2]![0], armR[2]![1], 0.07 * u, pose === 2 ? -Math.PI / 2 : Math.PI / 2, 0.9);
    }
    // hood: a pointed cowl over a void
    const hx = cx + lean;
    b.fillEllipse(Math.round(hx - 0.085 * u), Math.round(0.02 * u), Math.round(0.17 * u), Math.round(0.2 * u), C_BODY);
    b.fillPolygon(
      [
        [hx - 0.06 * u, 0.06 * u],
        [hx + 0.015 * u, -0.01 * u],
        [hx + 0.065 * u, 0.07 * u],
      ],
      C_BODY,
    );
    b.fillEllipse(Math.round(hx - 0.05 * u), Math.round(0.065 * u), Math.max(2, Math.round(0.1 * u)), Math.max(2, Math.round(0.125 * u)), C_VOID);
    rimLit(b, -1);
    // eyes
    const ey = Math.round(0.115 * u);
    const ex = Math.max(1, Math.round(0.022 * u));
    b.set(Math.round(hx - ex - 0.5), ey, C_EYE);
    b.set(Math.round(hx + ex - 0.5), ey, C_EYE);
    if (h >= 60) {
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
    limb(b, [[X(0.4), Y(0.4)], [X(0.47 + reach), Y(0.1)], [X(0.43 + reach * 2), Y(0.97 + liftB)]], arm * 0.9, arm * 0.5, C_FOLD);
    limb(b, [[X(0.78), Y(0.46)], [X(0.7 - reach), Y(0.93)], [X(0.99 - reach), Y(0.9 + liftA * 0.5)]], leg * 0.9, leg * 0.5, C_FOLD);
    // trunk: starved, the spine arched high between the shoulder blades and the pelvis
    b.capsule(X(0.36), Y(0.4), X(0.58), Y(0.34), h * 0.17, h * 0.12, () => C_BODY);
    b.capsule(X(0.56), Y(0.36), X(0.78), Y(0.46), h * 0.11, h * 0.15, () => C_BODY);
    // the knobs of the spine
    for (let i = 0; i < 9; i++) {
      const t = i / 8;
      const sx = X(0.34 + t * 0.44);
      const sy = Y(0.24 - Math.sin(t * Math.PI) * 0.07 + t * 0.08);
      b.fillRect(Math.round(sx), Math.round(sy), Math.max(1, Math.round(h * 0.035)), Math.max(1, Math.round(h * 0.05)), C_BODY);
    }
    // ribs showing through
    for (let i = 0; i < 5; i++) b.line(Math.round(X(0.37 + i * 0.045)), Math.round(Y(0.34)), Math.round(X(0.355 + i * 0.045)), Math.round(Y(0.56)), C_FOLD);
    // near leg: kneeling, the shin and foot dragging behind
    limb(b, [[X(0.76), Y(0.46)], [X(0.64 + reach), Y(0.93)], [X(0.94 + reach), Y(0.94 + liftB * 0.5)]], leg, leg * 0.55);
    // near arm: elbow cocked above the back, hand flat on the floor
    const hand: Pt = [X(0.2 - reach * 2), Y(0.97 + liftA)];
    limb(b, [[X(0.36), Y(0.38)], [X(0.3 - reach), Y(0.04)], hand], arm, arm * 0.55);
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
    rimLit(b, 1);
    rim(b, [0, -1], (c) => (c === C_BODY ? C_RIM : c));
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
      if (len >= 50) {
        // knuckles
        b.set(Math.round(k1[0]), Math.round(k1[1]) - 1, C_BODY);
        b.set(Math.round(k2[0]), Math.round(k2[1]) - 1, C_BODY);
      }
    });
    rimLit(b, 1);
    rim(b, [0, -1], (c) => (c === C_BODY ? C_RIM : c));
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
    rim(b, [-1, 0], (c) => (c === C_BODY ? C_RIM : c));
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
 * A skull as large as the view: the face that comes with a spike of horror. Roles: pale = bone, rim = bone in the
 * light, fold = bone in shadow, void = sockets and gaps, core = the pin-points far back in the sockets.
 */
export function visage(h: number, jaw = 0): IndexSprite {
  h = Math.max(40, Math.round(h));
  return cached(`visage:${h}:${jaw}`, () => {
    const w = Math.round(h * 0.76);
    const b = new PixelBuffer(w, h + 10);
    const X = (v: number): number => v * w;
    const Y = (v: number): number => v * h;
    const drop = jaw * 0.055;
    const r = prng(h * 13 + 1);
    // the jaw first (it hangs lower when open): narrow, square at the chin
    b.fillPolygon(
      [
        [X(0.17), Y(0.58)],
        [X(0.2), Y(0.82 + drop)],
        [X(0.33), Y(0.985 + drop)],
        [X(0.67), Y(0.985 + drop)],
        [X(0.8), Y(0.82 + drop)],
        [X(0.83), Y(0.58)],
      ],
      C_FOLD,
    );
    b.fillPolygon([[X(0.3), Y(0.87 + drop)], [X(0.36), Y(0.965 + drop)], [X(0.64), Y(0.965 + drop)], [X(0.7), Y(0.87 + drop)]], C_PALE);
    // cranium, cheekbones, upper jaw
    b.fillEllipse(Math.round(X(0.02)), 0, Math.round(w * 0.96), Math.round(h * 0.7), C_PALE);
    b.fillPolygon(
      [
        [X(0.06), Y(0.44)],
        [X(0.1), Y(0.62)],
        [X(0.2), Y(0.7)],
        [X(0.27), Y(0.79)],
        [X(0.73), Y(0.79)],
        [X(0.8), Y(0.7)],
        [X(0.9), Y(0.62)],
        [X(0.94), Y(0.44)],
      ],
      C_PALE,
    );
    // form: the brow and the crown catch the light, the temples and the far side fall into shadow
    for (let y = 0; y < Y(0.8); y++) {
      for (let x = 0; x < w; x++) {
        if (b.get(x, y) !== C_PALE) continue;
        const nx = (x - X(0.5)) / (w * 0.48);
        const ny = (y - Y(0.35)) / (h * 0.36);
        const bay = ((x & 1) * 2 + (y & 1) * 3) % 4;
        // lit from the upper left
        const lightv = -nx * 0.55 - ny * 0.55 + (1 - nx * nx - ny * ny * 0.6) * 0.5;
        if (lightv > 0.62 + bay * 0.03) b.set(x, y, C_RIM);
        else if (lightv < -0.02 - bay * 0.035 || nx * nx > 0.78 - bay * 0.02) b.set(x, y, C_FOLD);
      }
    }
    // temples, the hollows under the cheekbones
    b.fillEllipse(Math.round(X(0.02)), Math.round(Y(0.34)), Math.round(w * 0.09), Math.round(h * 0.2), C_FOLD);
    b.fillEllipse(Math.round(X(0.89)), Math.round(Y(0.34)), Math.round(w * 0.09), Math.round(h * 0.2), C_FOLD);
    b.fillPolygon([[X(0.11), Y(0.63)], [X(0.25), Y(0.66)], [X(0.28), Y(0.78)], [X(0.2), Y(0.71)]], C_FOLD);
    b.fillPolygon([[X(0.89), Y(0.63)], [X(0.75), Y(0.66)], [X(0.72), Y(0.78)], [X(0.8), Y(0.71)]], C_FOLD);
    // sockets: deep, tilted under a heavy brow, a shadowed inner rim
    for (const sx of [0, 1]) {
      const m = (v: number): number => (sx ? 1 - v : v);
      const cxs = X(m(0.3));
      b.fillEllipse(Math.round(cxs - w * 0.16), Math.round(Y(0.345)), Math.round(w * 0.32), Math.round(h * 0.24), C_FOLD);
      b.fillEllipse(Math.round(cxs - w * 0.14), Math.round(Y(0.36)), Math.round(w * 0.28), Math.round(h * 0.21), C_VOID);
      // the brow comes down over the inner corner
      b.fillPolygon([[X(m(0.1)), Y(0.33)], [X(m(0.47)), Y(0.41)], [X(m(0.47)), Y(0.35)], [X(m(0.16)), Y(0.285)]], C_PALE);
      b.line(Math.round(X(m(0.12))), Math.round(Y(0.31)), Math.round(X(m(0.46))), Math.round(Y(0.375)), C_RIM);
      b.line(Math.round(X(m(0.12))), Math.round(Y(0.335)), Math.round(X(m(0.47))), Math.round(Y(0.41)), C_FOLD);
    }
    // nose: a split, inverted heart with a lit bridge above it
    b.fillPolygon([[X(0.5), Y(0.5)], [X(0.405), Y(0.655)], [X(0.465), Y(0.685)], [X(0.5), Y(0.635)], [X(0.535), Y(0.685)], [X(0.595), Y(0.655)]], C_VOID);
    b.line(Math.round(X(0.5)), Math.round(Y(0.4)), Math.round(X(0.5)), Math.round(Y(0.5)), C_RIM);
    b.line(Math.round(X(0.5)), Math.round(Y(0.56)), Math.round(X(0.5)), Math.round(Y(0.63)), C_FOLD);
    // the mouth: a dark gap between two rows of long teeth, some gone
    const mx0 = X(0.27);
    const mw = w * 0.46;
    b.fillRect(Math.round(mx0), Math.round(Y(0.765)), Math.round(mw), Math.round(h * (0.125 + drop)), C_VOID);
    const teeth = 10;
    const tw = mw / teeth;
    for (let i = 0; i < teeth; i++) {
      const tx = mx0 + i * tw;
      const fang = i === 2 || i === 7;
      const upLen = h * (fang ? 0.07 : 0.048) * (0.85 + r.next() * 0.3);
      const lowLen = h * 0.042 * (0.8 + r.next() * 0.4);
      const tx0 = Math.round(tx + 0.5);
      const tww = Math.max(1, Math.round(tw - 1));
      if (i !== 5) {
        b.fillRect(tx0, Math.round(Y(0.765)), tww, Math.round(upLen), C_PALE);
        b.vline(tx0, Math.round(Y(0.765)), Math.round(Y(0.765) + upLen - 1), C_RIM);
        if (fang) b.set(tx0 + (tww >> 1), Math.round(Y(0.765) + upLen), C_PALE);
      }
      if (i !== 3 && i !== 8) {
        const ly = Y(0.89 + drop) - lowLen;
        b.fillRect(tx0, Math.round(ly), tww, Math.round(lowLen), C_PALE);
        b.vline(tx0 + tww - 1, Math.round(ly), Math.round(ly + lowLen - 1), C_FOLD);
      }
    }
    b.hline(Math.round(mx0 - 2), Math.round(mx0 + mw + 1), Math.round(Y(0.762)), C_FOLD);
    // sutures and cracks from the crown
    let px = X(0.56);
    let py = 1;
    for (let i = 0; i < 10; i++) {
      const qx = px + r.range(-0.05, 0.03) * w;
      const qy = py + r.range(0.018, 0.04) * h;
      b.line(Math.round(px), Math.round(py), Math.round(qx), Math.round(qy), C_VOID);
      if (i === 4) b.line(Math.round(qx), Math.round(qy), Math.round(qx + 0.1 * w), Math.round(qy + 0.035 * h), C_VOID);
      if (i === 7) b.line(Math.round(qx), Math.round(qy), Math.round(qx - 0.07 * w), Math.round(qy + 0.03 * h), C_VOID);
      px = qx;
      py = qy;
    }
    let sx2 = X(0.12);
    for (let i = 0; i < 16; i++) {
      const nx2 = sx2 + w * 0.048;
      b.line(Math.round(sx2), Math.round(Y(0.17 + (i % 2) * 0.012 - Math.sin((i / 15) * Math.PI) * 0.05)), Math.round(nx2), Math.round(Y(0.17 + ((i + 1) % 2) * 0.012 - Math.sin(((i + 1) / 15) * Math.PI) * 0.05)), C_FOLD);
      sx2 = nx2;
    }
    // the lower edge of every bone form turns to shadow
    rim(b, [0, 1], (c) => (c === C_PALE ? C_FOLD : c));
    // the far side and the under-planes go to cold shadow: the right flank of the cranium, under the cheekbones, the jaw's underside
    for (let y = 0; y < b.h; y++) {
      for (let x = 0; x < w; x++) {
        if (b.get(x, y) !== C_FOLD) continue;
        const nx = (x - X(0.5)) / (w * 0.5);
        const bay = ((x + y * 2) & 3) * 0.05;
        if (nx > 0.62 - bay || y > Y(0.93 + drop) - bay * 20) b.set(x, y, C_BODY);
      }
    }
    // age: pits in the bone, hairline cracks from the sockets and the nose, stains run down from the sockets
    for (let i = 0; i < Math.round(w * 0.9); i++) {
      const x = Math.round(r.range(0.06, 0.94) * w);
      const y = Math.round(r.range(0.04, 0.76) * h);
      const c = b.get(x, y);
      if (c === C_PALE) {
        b.set(x, y, C_FOLD);
        if (i % 3 === 0) b.set(x + 1, y, C_FOLD);
        if (i % 5 === 0) b.set(x, y + 1, C_FOLD);
      } else if (c === C_RIM && i % 2) b.set(x, y, C_PALE);
    }
    const hair = (x0: number, y0: number, ang: number, len: number): void => {
      let x = x0;
      let y = y0;
      for (let i = 0; i < len; i++) {
        const c = b.get(Math.round(x), Math.round(y));
        if (c === C_PALE || c === C_RIM || c === C_FOLD) b.set(Math.round(x), Math.round(y), c === C_FOLD ? C_VOID : C_FOLD);
        ang += r.range(-0.5, 0.5);
        x += Math.cos(ang);
        y += Math.sin(ang);
      }
    };
    hair(X(0.2), Y(0.36), -2.4, h * 0.12);
    hair(X(0.8), Y(0.38), -0.6, h * 0.1);
    hair(X(0.3), Y(0.58), 1.9, h * 0.11);
    hair(X(0.72), Y(0.58), 1.2, h * 0.1);
    hair(X(0.5), Y(0.69), 1.57, h * 0.07);
    hair(X(0.38), Y(0.12), 0.4, h * 0.14);
    for (const sx of [0.24, 0.3, 0.35, 0.66, 0.71, 0.77]) {
      const len = h * r.range(0.04, 0.1);
      for (let d = 0; d < len; d++) {
        const x = Math.round(X(sx) + Math.sin(d / 5) * 0.8);
        const y = Math.round(Y(0.575) + d);
        if (b.get(x, y) === C_PALE || b.get(x, y) === C_RIM) b.set(x, y, C_FOLD);
      }
    }
    // chipped teeth: corners broken off the tips, hairlines up the crowns
    for (let i = 0; i < teeth; i++) {
      const tx0 = Math.round(mx0 + i * tw + 0.5);
      const tww = Math.max(1, Math.round(tw - 1));
      if (r.chance(0.6)) {
        const cornerX = r.chance(0.5) ? tx0 : tx0 + tww - 1;
        for (let d = 0; d < Math.max(1, Math.round(h * 0.014)); d++) {
          // find the tip of this upper tooth and bite into it
          for (let y = Math.round(Y(0.765) + h * 0.075); y > Y(0.765); y--) {
            if (b.get(cornerX, y) === C_PALE || b.get(cornerX, y) === C_RIM || b.get(cornerX, y) === C_FOLD) {
              b.set(cornerX, y, C_VOID);
              break;
            }
          }
        }
      }
      if (r.chance(0.35)) b.vline(tx0 + (tww >> 1), Math.round(Y(0.77)), Math.round(Y(0.795)), C_FOLD);
    }
    // an ember far back in each socket: a single hot pixel and its dimmer neighbour
    const ex = [Math.round(X(0.31)), Math.round(X(0.69))];
    for (const x of ex) {
      b.set(x, Math.round(Y(0.47)), C_CORE);
      b.set(x + 1, Math.round(Y(0.47)), C_EYE);
      if (h > 160) b.set(x, Math.round(Y(0.47)) + 1, C_EYE);
    }
    // it comes out of the dark: the outer few pixels of the silhouette break up
    feather(b, Math.max(3, Math.round(h * 0.045)));
    return b;
  });
}

/** Break up the outer `width` pixels of a sprite's silhouette with an ordered dither (it emerges from the dark). */
function feather(b: PixelBuffer, width: number): void {
  const { w, h } = b;
  const dist = new Uint8Array(w * h);
  // city-block distance to the nearest clear pixel, two sweeps
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const k = y * w + x;
      if (b.data[k]! >>> 24 === 0) dist[k] = 0;
      else dist[k] = Math.min(width + 1, 1 + Math.min(x > 0 ? dist[k - 1]! : 0, y > 0 ? dist[k - w]! : 0));
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const k = y * w + x;
      if (dist[k] === 0) continue;
      dist[k] = Math.min(dist[k]!, 1 + Math.min(x + 1 < w ? dist[k + 1]! : 0, y + 1 < h ? dist[k + w]! : 0));
    }
  }
  const BAY = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const d = dist[y * w + x]!;
      if (d === 0 || d > width) continue;
      if (BAY[((y & 3) << 2) | (x & 3)]! >= (d / (width + 1)) * 16) b.data[y * w + x] = 0;
    }
  }
}

/**
 * The phantom limb: the forearm and open hand that are not there any more, seen as the hero's own (palm away,
 * rising from the lower corner). Roles: pale = flesh that is felt, rim = its lit edge, fold = creases and the
 * shadow between fingers, core = where it itches.
 */
export function phantomArm(h: number, frame = 0): IndexSprite {
  h = Math.max(40, Math.round(h));
  frame %= 3;
  return cached(`phantom:${h}:${frame}`, () => {
    const w = Math.round(h * 0.8);
    const b = new PixelBuffer(w, h);
    const curl = [0, 0.2, -0.12][frame]!;
    // forearm rising from the corner, thinning to the wrist
    limb(b, [[w * 0.1, h + 4], [w * 0.34, h * 0.74], [w * 0.5, h * 0.52]], h * 0.115, h * 0.07, C_PALE);
    // the back of the hand: a wedge, widest at the knuckles
    b.fillPolygon(
      [
        [w * 0.4, h * 0.55],
        [w * 0.33, h * 0.38],
        [w * 0.42, h * 0.3],
        [w * 0.7, h * 0.33],
        [w * 0.74, h * 0.42],
        [w * 0.62, h * 0.56],
      ],
      C_PALE,
    );
    // fingers: four and a thumb, three joints each, tapering
    const base: readonly (readonly [number, number, number, number])[] = [
      [0.43, 0.32, -1.92, 0.2],
      [0.52, 0.3, -1.66, 0.25],
      [0.61, 0.31, -1.42, 0.235],
      [0.69, 0.35, -1.16, 0.185],
    ];
    base.forEach(([bx, by, a, l], i) => {
      const c2 = curl * (i % 2 ? 1 : 0.6);
      const k1: Pt = [w * bx + Math.cos(a) * h * l * 0.42, h * by + Math.sin(a) * h * l * 0.42];
      const k2: Pt = [k1[0] + Math.cos(a + c2 * 0.7) * h * l * 0.32, k1[1] + Math.sin(a + c2 * 0.7) * h * l * 0.32];
      const tip: Pt = [k2[0] + Math.cos(a + c2 * 1.5) * h * l * 0.3, k2[1] + Math.sin(a + c2 * 1.5) * h * l * 0.3];
      limb(b, [[w * bx, h * by], k1, k2, tip], h * 0.034, h * 0.02, C_PALE);
      // knuckle creases and the nail
      b.hline(Math.round(k1[0] - h * 0.02), Math.round(k1[0] + h * 0.02), Math.round(k1[1]), C_FOLD);
      b.hline(Math.round(k2[0] - h * 0.015), Math.round(k2[0] + h * 0.015), Math.round(k2[1]), C_FOLD);
      b.fillRect(Math.round(tip[0] - h * 0.012), Math.round(tip[1] - h * 0.005), Math.max(1, Math.round(h * 0.028)), Math.max(1, Math.round(h * 0.03)), C_RIM);
      // the gap to the next finger
      if (i < 3) b.line(Math.round(w * (bx + 0.045)), Math.round(h * (by + 0.01)), Math.round(w * (bx + 0.05)), Math.round(h * (by + 0.06)), C_FOLD);
    });
    const t1: Pt = [w * 0.24, h * 0.4];
    const t2: Pt = [w * 0.15 + curl * 8, h * 0.3];
    limb(b, [[w * 0.38, h * 0.5], t1, t2], h * 0.04, h * 0.024, C_PALE);
    b.hline(Math.round(t1[0] - h * 0.02), Math.round(t1[0] + h * 0.02), Math.round(t1[1]), C_FOLD);
    b.fillRect(Math.round(t2[0] - h * 0.012), Math.round(t2[1] - h * 0.01), Math.max(1, Math.round(h * 0.028)), Math.max(1, Math.round(h * 0.03)), C_RIM);
    // tendons fanning to the knuckles, the wrist creases, the two bones of the forearm
    for (const [bx, by] of base) b.line(Math.round(w * 0.5), Math.round(h * 0.52), Math.round(w * bx), Math.round(h * (by + 0.04)), C_FOLD);
    b.line(Math.round(w * 0.4), Math.round(h * 0.565), Math.round(w * 0.6), Math.round(h * 0.535), C_FOLD);
    b.line(Math.round(w * 0.39), Math.round(h * 0.585), Math.round(w * 0.58), Math.round(h * 0.56), C_FOLD);
    b.line(Math.round(w * 0.24), Math.round(h * 0.9), Math.round(w * 0.44), Math.round(h * 0.62), C_FOLD);
    // lit from the upper left, shadow down the right flank
    rim(b, [1, 0], (c) => (c === C_PALE ? C_FOLD : c));
    rim(b, [-1, 0], (c) => (c === C_PALE ? C_RIM : c));
    rim(b, [0, -1], (c) => (c === C_PALE ? C_RIM : c));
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
