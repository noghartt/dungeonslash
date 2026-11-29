// What grows in from the edges of the view: the blood rim of Death's Door, veins, the crown of thorns of the
// flagellant, the gilt tracery of a virtue. Each is laid out once per frame size and seed, then drawn every frame
// with only its pulse changing.

import { PixelBuffer } from '../../../pixel/buffer';
import { BAYER4 } from '../../../pixel/dither';
import { PAL } from '../../../pixel/palette';
import { outline } from '../../../pixel/post';
import { fbm2, hash3, noise3, prng } from '../../../pixel/prng';
import type { Fx } from './ctx';
import { indexLut, pi, tint } from './pal';

// ---- the blood rim ----------------------------------------------------------------------------------------------

interface RimField {
  /** thickness of the rim at each pixel (0 = the rim never comes here) */
  thick: Uint8Array;
  /** clot / glint noise 0..255 */
  clot: Uint8Array;
  /** per row: the columns [0, left) and [right, w) are the only ones the rim (at up to MAX_GROW) can touch */
  left: Int16Array;
  right: Int16Array;
}

/** The rim is never drawn thicker than this many times its resting thickness (plus the film). */
const MAX_GROW = 3.6;
const FILM = 20;

const rimFields = new Map<string, RimField>();

function rimField(w: number, h: number, seed: number): RimField {
  const key = `${w}x${h}:${seed}`;
  let rf = rimFields.get(key);
  if (rf) return rf;
  const thick = new Uint8Array(w * h);
  const clot = new Uint8Array(w * h);
  const r = prng(seed * 977 + 5);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ex = Math.min(x, w - 1 - x);
      const ey = Math.min(y, h - 1 - y);
      const n = fbm2(x / 27, y / 21, seed + 9, 4);
      const fine = fbm2(x / 7, y / 6, seed + 31, 2);
      const corner = Math.max(0, 1 - (ex + ey * 1.3) / 120);
      const base = (ey < ex ? (y < h / 2 ? 15 : 22) : 19) + (n - 0.42) * 36 + corner * corner * 52 + (fine - 0.5) * 6;
      const t = base;
      thick[y * w + x] = t < 2 ? 0 : t > 250 ? 250 : Math.round(t);
      clot[y * w + x] = Math.floor(fbm2(x / 5, y / 4, seed + 77, 3) * 256);
    }
  }
  const left = new Int16Array(h);
  const right = new Int16Array(h).fill(w);
  for (let y = 0; y < h; y++) {
    const ey = Math.min(y, h - 1 - y);
    let l = 0;
    let r2 = w;
    for (let x = 0; x < w; x++) {
      const t = thick[y * w + x]!;
      if (t === 0) continue;
      const ex = Math.min(x, w - 1 - x);
      const dist = Math.min(ex, ey);
      if (dist <= t * MAX_GROW + FILM) {
        if (x < w / 2) l = x + 1;
        else if (r2 === w) r2 = x;
      }
    }
    left[y] = l;
    right[y] = Math.max(l, r2);
  }
  rimFields.set(key, (rf = { thick, clot, left, right }));
  return rf;
}

const B_INK = pi('stone', 0);
const BLOOD = [0, 1, 2, 3, 4, 5, 6, 7].map((s) => pi('blood', s));

/**
 * The blood-rimmed screen: clotted black-red at the edge, wetter toward its inner lip, long drips from the top,
 * a thin red film beyond the lip. `amount` scales its thickness (1 = at rest), `pulse` 0..1 swells it with the
 * heart.
 */
export function bloodRim(fx: Fx, amount: number, pulse: number): void {
  if (amount <= 0) return;
  const { f, w, h } = fx;
  const rf = rimField(w, h, fx.seed & 7);
  const grow = Math.min(MAX_GROW, amount * (1 + pulse * 0.22) * fx.u);
  const add = Math.min(8, pulse * 3 * amount * fx.u);
  const film = tint('blood', 0, 2);
  const filmW = Math.min(FILM - 3, 9 + 8 * pulse);
  const idx = f.idx;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    const ey = Math.min(y, h - 1 - y);
    const by = (y & 3) << 2;
    const xl = rf.left[y]!;
    const xr = rf.right[y]!;
    for (let x = 0; x < w; x++) {
      if (x === xl) {
        x = xr;
        if (x >= w) break;
      }
      const t0 = rf.thick[row + x]!;
      if (t0 === 0) continue;
      const ex = Math.min(x, w - 1 - x);
      const t = t0 * grow + add;
      const dist = ex < ey ? ex : ey;
      const bay = BAYER4[by | (x & 3)]!;
      const r = dist / t + (bay - 7.5) * 0.006;
      if (r >= 1) {
        // the film beyond the lip
        const over = (dist - t) / filmW;
        if (over < 1 && bay > over * 16 + 5) idx[row + x] = film[idx[row + x]!]!;
        continue;
      }
      const c = rf.clot[row + x]!;
      // a blackout that happens to be blood: ink, then clotted darks; only the wet inner lip is red at all
      let s: number;
      if (r < 0.4) s = -1;
      else if (r < 0.68) s = 0;
      else if (r < 0.88) s = 1;
      else s = 2;
      // clots are darker; the lip is wet in places and catches a glint on a few of its faces
      if (c > 150 && s > 0) s--;
      if (r > 0.94 && c < 78) s = 3;
      if (r > 0.96 && c < 34) s = 4;
      if (r > 0.97 && c < 9) s = 6;
      if (pulse > 0.55 && r > 0.9 && s >= 2 && s < 4) s++;
      idx[row + x] = s < 0 ? B_INK : BLOOD[s]!;
    }
  }
}

/**
 * Slender drips from the upper rim: a thread that thins as it falls and ends in a bead with one wet glint. Each
 * lengthens slowly, lets its bead go, and starts again. `reach` is the rim's thickness along the top.
 */
export function bloodDrips(fx: Fx, amount: number, pulse: number): void {
  if (amount <= 0) return;
  const { f, w, h } = fx;
  const rf = rimField(w, h, fx.seed & 7);
  const t = fx.still ? 0 : fx.tMs;
  const n = Math.round(w / 15);
  const dark = BLOOD[1]!;
  const mid = BLOOD[2]!;
  const wet = BLOOD[4]!;
  const glint = BLOOD[7]!;
  for (let i = 0; i < n; i++) {
    const x = Math.round(((i + 0.2 + (hash3(i, fx.seed, 31) / 4294967296) * 0.6) / n) * w);
    if (x < 2 || x >= w - 2) continue;
    // where the rim ends at this column
    const lip = Math.round(rf.thick[Math.min(h - 1, 6) * w + x]! * amount * fx.u * 0.92);
    const period = 5200 + (hash3(i, fx.seed, 32) % 4200);
    const p = ((t + (hash3(i, fx.seed, 33) % period)) % period) / period;
    const maxLen = (9 + (hash3(i, fx.seed, 34) % 26)) * fx.u * (0.8 + 0.2 * amount);
    // grow for most of the cycle, then the bead falls and the thread draws back
    const grown = p < 0.78 ? p / 0.78 : 1 - (p - 0.78) / 0.22;
    const len = Math.round(maxLen * (0.35 + 0.65 * grown));
    for (let d = -2; d < len; d++) {
      const y = lip + d;
      if (y < 0 || y >= h) continue;
      const k = d / len;
      // the neck: two pixels wide where it leaves the rim, one below
      f.put(x, y, k < 0.5 ? dark : mid);
      if (k < 0.3) f.put(x + 1, y, dark);
    }
    // the bead
    const by = lip + len;
    if (by + 2 < h && p < 0.78) {
      f.put(x, by, wet);
      f.put(x - 1, by, mid);
      f.put(x + 1, by, mid);
      f.put(x, by + 1, wet);
      f.put(x - 1, by + 1, mid);
      f.put(x + 1, by + 1, dark);
      f.put(x, by + 2, mid);
      if (pulse > 0.4 || (i & 1) === 0) f.put(x - 1, by, glint);
    } else if (p >= 0.78) {
      // the bead, fallen
      const fall = (p - 0.78) / 0.22;
      const fy = Math.round(lip + maxLen + fall * fall * h * 0.5);
      if (fy < h - 1) {
        f.put(x, fy, wet);
        f.put(x, fy - 1, mid);
        f.put(x, fy - 2, dark);
      }
    }
  }
}

// ---- veins ------------------------------------------------------------------------------------------------------

interface Veins {
  x: Int16Array;
  y: Int16Array;
  /** steps from the vein's root at the screen edge (0..255) */
  order: Uint8Array;
  /** 1 = trunk (two pixels wide near the root) */
  trunk: Uint8Array;
  n: number;
}

const veinSets = new Map<string, Veins>();

function veinSet(w: number, h: number, seed: number, roots: number): Veins {
  const key = `${w}x${h}:${seed}:${roots}`;
  let v = veinSets.get(key);
  if (v) return v;
  const xs: number[] = [];
  const ys: number[] = [];
  const os: number[] = [];
  const ts: number[] = [];
  const r = prng(seed * 31337 + 7);
  const grow = (x: number, y: number, ang: number, len: number, order: number, trunk: boolean, depth: number): void => {
    for (let i = 0; i < len; i++) {
      xs.push(Math.round(x));
      ys.push(Math.round(y));
      os.push(Math.min(255, order + i));
      ts.push(trunk && i < len * 0.45 ? 1 : 0);
      // wander, but lean toward the middle of the view
      const toC = Math.atan2(h / 2 - y, w / 2 - x);
      let da = toC - ang;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      ang += da * 0.035 + r.range(-0.38, 0.38);
      x += Math.cos(ang);
      y += Math.sin(ang);
      if (x < 0 || y < 0 || x >= w || y >= h) break;
      if (depth < 3 && i > 5 && r.chance(trunk ? 0.07 : 0.045)) grow(x, y, ang + r.pick([-1, 1]) * r.range(0.5, 1.1), Math.round((len - i) * r.range(0.35, 0.7)), order + i, false, depth + 1);
    }
  };
  for (let k = 0; k < roots; k++) {
    // roots spread round the perimeter
    const per = (k + r.range(0.1, 0.9)) / roots;
    const P = 2 * (w + h);
    const s = per * P;
    let x: number;
    let y: number;
    if (s < w) [x, y] = [s, 0];
    else if (s < w + h) [x, y] = [w - 1, s - w];
    else if (s < 2 * w + h) [x, y] = [2 * w + h - s, h - 1];
    else [x, y] = [0, P - s];
    const ang = Math.atan2(h / 2 - y, w / 2 - x) + r.range(-0.5, 0.5);
    grow(x, y, ang, Math.round(r.range(46, 120)), 0, true, 0);
  }
  veinSets.set(key, (v = { x: Int16Array.from(xs), y: Int16Array.from(ys), order: Uint8Array.from(os), trunk: Uint8Array.from(ts), n: xs.length }));
  return v;
}

/**
 * Veins creeping in from the edges. `reach` 0..1 is how far along each vein the blood has pushed (it surges with
 * the pulse); `ramp` picks the blood (red for frenzy and Death's Door, violet for the eldritch).
 */
export function veins(fx: Fx, reach: number, bright: number, ramp: 'blood' | 'violet' = 'blood', roots = 26): void {
  if (reach <= 0) return;
  const { f, w, h } = fx;
  const v = veinSet(w, h, (fx.seed & 3) + (ramp === 'violet' ? 9 : 0), roots);
  const maxOrder = Math.round(reach * 150);
  const top = ramp === 'blood' ? 6 : 5;
  for (let i = 0; i < v.n; i++) {
    const o = v.order[i]!;
    if (o > maxOrder) continue;
    const x = v.x[i]!;
    const y = v.y[i]!;
    const k = o / maxOrder;
    // thick and bright at the root, a dark thread at the tip
    const s = Math.max(1, Math.min(top, Math.round(4 - k * 2.6 + bright * 1.6)));
    f.put(x, y, pi(ramp, s));
    if (v.trunk[i]) {
      if (x + 1 < w) f.put(x + 1, y, pi(ramp, s - 1));
      if (y + 1 < h && o < maxOrder * 0.3) f.put(x, y + 1, pi(ramp, s - 2));
    }
  }
}

// ---- sparse overlays (laid out once, drawn as a list of pixels) -------------------------------------------------

export interface Sparse {
  pos: Int32Array;
  col: Uint8Array;
  n: number;
}

export function toSparse(b: PixelBuffer): Sparse {
  const lut = indexLut();
  const pos: number[] = [];
  const col: number[] = [];
  for (let i = 0; i < b.data.length; i++) {
    const c = b.data[i]!;
    if (c >>> 24 < 128) continue;
    pos.push(i);
    col.push(lut[(((c & 255) >> 2) << 12) | ((((c >>> 8) & 255) >> 2) << 6) | (((c >>> 16) & 255) >> 2)]!);
  }
  return { pos: Int32Array.from(pos), col: Uint8Array.from(col), n: pos.length };
}

export function drawSparse(fx: Fx, s: Sparse, recolor?: Uint8Array, amount = 1): void {
  const idx = fx.f.idx;
  const w = fx.w;
  const th = Math.round(amount * 16);
  for (let i = 0; i < s.n; i++) {
    const p = s.pos[i]!;
    if (th < 16) {
      const x = p % w;
      const y = (p / w) | 0;
      if (BAYER4[((y & 3) << 2) | (x & 3)]! >= th) continue;
    }
    idx[p] = recolor ? recolor[s.col[i]!]! : s.col[i]!;
  }
}

/** A point on the frame's border inset by `d`, at perimeter position s (0..1, clockwise from the top left). */
function perimeter(w: number, h: number, d: number, s: number): readonly [number, number, number, number] {
  const iw = w - 1 - 2 * d;
  const ih = h - 1 - 2 * d;
  const P = 2 * (iw + ih);
  let t = (((s % 1) + 1) % 1) * P;
  if (t < iw) return [d + t, d, 0, 1];
  t -= iw;
  if (t < ih) return [w - 1 - d, d + t, -1, 0];
  t -= ih;
  if (t < iw) return [w - 1 - d - t, h - 1 - d, 0, -1];
  t -= iw;
  return [d, h - 1 - d - t, 1, 0];
}

// ---- the crown of thorns ----------------------------------------------------------------------------------------

export interface Thorns {
  art: Sparse;
  /** tips of the thorns that bleed: x, y */
  beads: readonly (readonly [number, number])[];
}

const thornSets = new Map<string, Thorns>();

/** Two briar stems wound round the frame, thorns in and out, a few of them beaded with blood. */
export function thornCrown(w: number, h: number, seed: number): Thorns {
  const key = `${w}x${h}:${seed}`;
  let th = thornSets.get(key);
  if (th) return th;
  const b = new PixelBuffer(w, h);
  const r = prng(seed * 53 + 11);
  const beads: [number, number][] = [];
  const P = 2 * (w + h);
  const WOOD_D = PAL.rust[1]!;
  const WOOD = PAL.rust[2]!;
  const WOOD_L = PAL.rust[4]!;
  const TIP = PAL.bone[3]!;
  const stems = [
    { inset: 9, amp: 5, wave: 46, phase: 0.3, r: 1.7 },
    { inset: 12, amp: 6, wave: 61, phase: 2.1, r: 1.4 },
    { inset: 6, amp: 3.5, wave: 33, phase: 4.4, r: 1.1 },
  ];
  const at = (st: (typeof stems)[number], s: number): readonly [number, number, number, number] => {
    const d = st.inset + Math.sin((s * P) / st.wave * Math.PI * 2 + st.phase) * st.amp + Math.sin((s * P) / 17 + st.phase * 3) * 1.2;
    return perimeter(w, h, Math.max(1.5, d), s);
  };
  // stems: dark wood with a lit upper-left flank
  for (const st of stems) {
    const n = Math.round(P * 1.5);
    for (let i = 0; i < n; i++) {
      const [x, y] = at(st, i / n);
      b.fillCircle(Math.round(x), Math.round(y), st.r, WOOD);
    }
    for (let i = 0; i < n; i++) {
      const [x, y] = at(st, i / n);
      b.set(Math.round(x - st.r * 0.5), Math.round(y - st.r * 0.6), noise3(i >> 2, seed, 5) < 0.7 ? WOOD_L : WOOD);
      b.set(Math.round(x + st.r * 0.6), Math.round(y + st.r * 0.6), WOOD_D);
    }
  }
  // thorns: long curved spikes, alternately inward and outward, off both main stems
  for (const st of stems.slice(0, 2)) {
    for (let s = r.range(0, 0.01); s < 1; s += r.range(9, 17) / P) {
      const [x, y, nx, ny] = at(st, s);
      const inward = r.chance(0.68);
      const dirx = inward ? nx : -nx;
      const diry = inward ? ny : -ny;
      // lean along the stem a little, like a rose thorn
      const lean = r.range(-0.7, 0.7);
      const tx = -ny;
      const ty = nx;
      const len = inward ? r.range(6, 13) : r.range(3, 6);
      const ax = dirx + tx * lean;
      const ay = diry + ty * lean;
      const an = Math.hypot(ax, ay);
      const ux = ax / an;
      const uy = ay / an;
      const tipX = x + ux * len;
      const tipY = y + uy * len;
      b.fillPolygon(
        [
          [x - uy * 2, y + ux * 2],
          [x + uy * 2, y - ux * 2],
          [tipX, tipY],
        ],
        WOOD,
      );
      b.line(Math.round(x - uy * 1.2), Math.round(y + ux * 1.2), Math.round(tipX), Math.round(tipY), WOOD_L);
      b.set(Math.round(tipX), Math.round(tipY), TIP);
      if (inward && len > 8 && r.chance(0.42)) beads.push([Math.round(tipX), Math.round(tipY)]);
    }
  }
  outline(b);
  thornSets.set(key, (th = { art: toSparse(b), beads }));
  return th;
}

// ---- the gilt frame (virtues) ------------------------------------------------------------------------------------

export type TraceryKind = 'plate' | 'arches' | 'eye' | 'vine' | 'flame';
const traceries = new Map<string, Sparse>();

const G1 = PAL.gold[1]!;
const G2 = PAL.gold[2]!;
const G3 = PAL.gold[3]!;
const G4 = PAL.gold[4]!;
const G5 = PAL.gold[5]!;
const G6 = PAL.gold[6]!;
const G7 = PAL.gold[7]!;

function arc(c: PixelBuffer, cx: number, cy: number, rad: number, a0: number, a1: number, col: number): void {
  const n = Math.ceil(Math.abs(a1 - a0) * rad * 1.5);
  for (let i = 0; i <= n; i++) {
    const a = a0 + ((a1 - a0) * i) / n;
    c.set(Math.round(cx + Math.cos(a) * rad), Math.round(cy + Math.sin(a) * rad), col);
  }
}

/** A quatrefoil boss: four lobes about a bright stud. */
function quatrefoil(c: PixelBuffer, cx: number, cy: number, r: number): void {
  for (const [ox, oy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    c.fillCircle(cx + ox * r, cy + oy * r, r, G2);
    arc(c, cx + ox * r, cy + oy * r, r, 0, Math.PI * 2, G4);
    c.set(cx + ox * r - 1, cy + oy * r - 1, G6);
  }
  c.fillCircle(cx, cy, 1, G5);
  c.set(cx, cy, G7);
}

/** The emblem of a virtue, about 21 × 17, centred on (cx, cy). */
function emblem(c: PixelBuffer, kind: TraceryKind, cx: number, cy: number): void {
  if (kind === 'plate') {
    // stalwart: a heater shield with a cross
    c.fillPolygon([[cx - 8, cy - 8], [cx + 9, cy - 8], [cx + 9, cy + 1], [cx + 0.5, cy + 10], [cx - 8, cy + 1]], G2);
    c.polyline([[cx - 8, cy - 8], [cx + 8, cy - 8], [cx + 8, cy + 1], [cx, cy + 9], [cx - 8, cy + 1]], G4, true);
    c.hline(cx - 7, cx + 7, cy - 7, G6);
    c.vline(cx - 7, cy - 7, cy, G5);
    c.fillRect(cx - 1, cy - 6, 2, 13, G5);
    c.fillRect(cx - 6, cy - 3, 12, 2, G5);
    c.set(cx - 1, cy - 3, G7);
    for (const [rx, ry] of [[-6, -6], [6, -6], [0, 6]] as const) c.set(cx + rx, cy + ry, G7);
  } else if (kind === 'arches') {
    // courageous: a risen sun, rays about a disc
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const long = i % 2 === 0 ? 10 : 7;
      c.line(Math.round(cx + Math.cos(a) * 5), Math.round(cy + Math.sin(a) * 5), Math.round(cx + Math.cos(a) * long), Math.round(cy + Math.sin(a) * long), i % 2 === 0 ? G5 : G3);
    }
    c.fillCircle(cx, cy, 4, G4);
    c.fillCircle(cx, cy, 3, G5);
    c.fillCircle(cx - 1, cy - 1, 1, G7);
    arc(c, cx, cy, 4, 0, Math.PI * 2, G3);
  } else if (kind === 'eye') {
    // focused: one open eye under a brow of rays
    c.fillEllipse(cx - 10, cy - 5, 21, 11, G2);
    c.strokeEllipse(cx - 10, cy - 5, 21, 11, G4);
    arc(c, cx, cy + 9, 13, -Math.PI * 0.82, -Math.PI * 0.18, G6);
    c.fillCircle(cx, cy, 4, G5);
    c.fillCircle(cx, cy, 2, PAL.stone[0]!);
    c.set(cx - 2, cy - 2, G7);
    c.set(cx - 1, cy - 3, G7);
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI * (0.2 + 0.15 * i);
      c.line(Math.round(cx + Math.cos(a) * 11), Math.round(cy + Math.sin(a) * 8), Math.round(cx + Math.cos(a) * 14), Math.round(cy + Math.sin(a) * 11), G4);
    }
  } else if (kind === 'vine') {
    // vigorous: a heart in leaf
    c.fillCircle(cx - 3, cy - 2, 4, PAL.blood[4]!);
    c.fillCircle(cx + 3, cy - 2, 4, PAL.blood[4]!);
    c.fillPolygon([[cx - 7, cy], [cx + 8, cy], [cx + 0.5, cy + 9]], PAL.blood[4]!);
    c.fillCircle(cx - 4, cy - 3, 1, PAL.blood[6]!);
    arc(c, cx - 3, cy - 2, 4, Math.PI * 0.9, Math.PI * 1.9, G5);
    arc(c, cx + 3, cy - 2, 4, Math.PI * 1.1, Math.PI * 2.1, G5);
    c.line(cx - 7, cy + 1, cx, cy + 9, G4);
    c.line(cx + 7, cy + 1, cx, cy + 9, G4);
    for (const sx of [-1, 1]) {
      c.fillPolygon([[cx + sx * 7, cy - 4], [cx + sx * 13, cy - 8], [cx + sx * 14, cy - 2], [cx + sx * 9, cy]], PAL.sick[4]!);
      c.line(cx + sx * 7, cy - 3, cx + sx * 13, cy - 6, PAL.sick[6]!);
    }
  } else {
    // powerful: a flame in a ring
    arc(c, cx, cy, 9, 0, Math.PI * 2, G3);
    c.fillPolygon([[cx - 5, cy + 6], [cx - 6, cy], [cx - 2, cy - 4], [cx - 1, cy - 9], [cx + 3, cy - 3], [cx + 5, cy - 6], [cx + 6, cy + 1], [cx + 4, cy + 6]], G3);
    c.fillPolygon([[cx - 3, cy + 6], [cx - 3, cy + 1], [cx, cy - 4], [cx + 3, cy + 1], [cx + 2, cy + 6]], G5);
    c.fillPolygon([[cx - 1, cy + 6], [cx - 1, cy + 3], [cx, cy], [cx + 1, cy + 3], [cx + 1, cy + 6]], G7);
  }
}

/**
 * The gilt frame of a virtue, in the UI's ornament language: a moulded double line all round the view like the
 * border of an illuminated page, studded at intervals, pointed tracery in the corners, a lozenge half way down
 * each side and the virtue's own emblem at the top (shield, sun, eye, heart in leaf, flame). Each virtue also
 * dresses the line its own way: rivets, crockets, ticks, leaves, tongues of fire.
 */
export function tracery(w: number, h: number, kind: TraceryKind): Sparse {
  const key = `${w}x${h}:${kind}`;
  let s = traceries.get(key);
  if (s) return s;
  const b = new PixelBuffer(w, h);
  const I0 = 3;
  const I1 = 6;
  // the moulding: a dark outer fillet, a bright inner bead, lit from the upper left
  b.strokeRect(I0, I0, w - I0 * 2, h - I0 * 2, G2);
  b.strokeRect(I1, I1, w - I1 * 2, h - I1 * 2, G4);
  b.hline(I1, w - 1 - I1, I1, G5);
  b.vline(I1, I1, h - 1 - I1, G5);
  b.hline(I0 + 1, w - 2 - I0, h - 1 - I0, G1);
  b.vline(w - 1 - I0, I0 + 1, h - 2 - I0, G1);
  // dressing along the line
  const P = 2 * (w + h);
  const stepPx = kind === 'plate' ? 12 : kind === 'eye' ? 8 : 16;
  for (let d = stepPx / 2; d < P; d += stepPx) {
    const [x, y, nx, ny] = perimeter(w, h, I1, d / P);
    const px = Math.round(x);
    const py = Math.round(y);
    // keep clear of the corners and the emblems
    const ex = Math.min(px, w - 1 - px);
    const ey = Math.min(py, h - 1 - py);
    if (ex < 34 && ey < 34) continue;
    if (kind === 'plate') {
      // rivets between the two lines
      b.fillRect(Math.round(x - nx * 1.5) - 1, Math.round(y - ny * 1.5) - 1, 2, 2, G5);
      b.set(Math.round(x - nx * 1.5) - 1, Math.round(y - ny * 1.5) - 1, G7);
    } else if (kind === 'eye') {
      // measured ticks, every fourth one long
      const long = Math.round(d / stepPx) % 4 === 0;
      b.line(px, py, Math.round(x + nx * (long ? 5 : 2)), Math.round(y + ny * (long ? 5 : 2)), long ? G5 : G3);
    } else if (kind === 'vine') {
      // leaves, alternately in and out
      const k = Math.round(d / stepPx);
      const sgn = k & 1 ? 1 : -1.6;
      const tx = -ny;
      const ty = nx;
      const tipX = x + nx * 5 * sgn + tx * 4;
      const tipY = y + ny * 5 * sgn + ty * 4;
      b.fillPolygon([[x - tx * 2, y - ty * 2], [x + nx * 3 * sgn - tx, y + ny * 3 * sgn - ty], [tipX, tipY], [x + tx * 3, y + ty * 3]], PAL.sick[k % 3 === 0 ? 3 : 4]!);
      b.line(px, py, Math.round(tipX), Math.round(tipY), PAL.sick[6]!);
    } else if (kind === 'flame') {
      // tongues of fire licking inward
      const k = Math.round(d / stepPx);
      const len = 5 + (k % 3) * 2;
      const tx = -ny;
      const ty = nx;
      b.fillPolygon([[x - tx * 3, y - ty * 3], [x + nx * len + tx * 2, y + ny * len + ty * 2], [x + tx * 3, y + ty * 3]], G3);
      b.line(px, py, Math.round(x + nx * (len - 2) + tx), Math.round(y + ny * (len - 2) + ty), G5);
      b.set(Math.round(x + nx), Math.round(y + ny), G7);
    } else {
      // crockets: small hooked buds
      b.fillRect(Math.round(x + nx * 2) - 1, Math.round(y + ny * 2) - 1, 2, 2, G4);
      b.set(Math.round(x + nx * 3), Math.round(y + ny * 3), G6);
      b.set(Math.round(x - nx * 1.5), Math.round(y - ny * 1.5), G6);
    }
  }
  // corners: pointed arcs springing from the corner, cusped, a quatrefoil in the spandrel
  const corner = new PixelBuffer(64, 64);
  arc(corner, I1, 62, 56, -Math.PI / 2, -Math.PI / 2 + 1.05, G4);
  arc(corner, I1, 62, 53, -Math.PI / 2, -Math.PI / 2 + 0.95, G2);
  arc(corner, 62, I1, 56, Math.PI, Math.PI - 1.05, G4);
  arc(corner, 62, I1, 53, Math.PI, Math.PI - 0.95, G2);
  arc(corner, I1, I1, 30, 0.12, Math.PI / 2 - 0.12, G5);
  arc(corner, I1, I1, 27, 0.2, Math.PI / 2 - 0.2, G3);
  for (const a of [0.42, Math.PI / 4, Math.PI / 2 - 0.42]) {
    // cusps pointing at the corner
    const qx = I1 + Math.cos(a) * 27;
    const qy = I1 + Math.sin(a) * 27;
    corner.fillPolygon([[qx + 2, qy - 2], [qx - 2, qy + 2], [I1 + Math.cos(a) * 21, I1 + Math.sin(a) * 21]], G4);
    corner.set(Math.round(I1 + Math.cos(a) * 22), Math.round(I1 + Math.sin(a) * 22), G7);
  }
  quatrefoil(corner, 17, 17, 3);
  corner.set(40, 40, G6);
  corner.set(39, 41, G4);
  corner.set(41, 39, G4);
  b.blit(corner, 0, 0);
  b.blit(corner, w - corner.w, 0, { flipX: true });
  b.blit(corner, 0, h - corner.h, { flipY: true });
  b.blit(corner, w - corner.w, h - corner.h, { flipX: true, flipY: true });
  // lozenges half way down each side
  for (const sx of [0, 1]) {
    const x = sx ? w - 1 - I1 : I1;
    const y = h >> 1;
    const dir = sx ? -1 : 1;
    b.fillPolygon([[x, y - 16], [x + dir * 9, y], [x, y + 16]], G2);
    b.polyline([[x, y - 16], [x + dir * 8, y], [x, y + 16]], G4);
    b.line(x + dir, y - 12, x + dir * 6, y - 2, G6);
    b.fillCircle(x + dir * 3, y, 1, G5);
    b.set(x + dir * 3, y, G7);
    b.set(x + dir * 11, y, G5);
    b.set(x + dir * 13, y, G3);
  }
  // the emblem, top centre, hung from the line; a small boss at the bottom
  const ex = w >> 1;
  b.fillRect(ex - 14, I0, 29, 4, 0);
  b.line(ex - 14, I1, ex - 11, I1 + 6, G4);
  b.line(ex + 14, I1, ex + 11, I1 + 6, G4);
  emblem(b, kind, ex, I1 + 10);
  quatrefoil(b, ex, h - 1 - I1 - 1, 2);
  outline(b);
  traceries.set(key, (s = toSparse(b)));
  return s;
}
