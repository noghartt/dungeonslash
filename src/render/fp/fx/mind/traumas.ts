// Traumas (GDD §4.3): quirks that stay with the hero between runs. Most wake only when their cue is in view
// (blood, bones, gold, darkness), which the effect reads from the frame's own palette ramps.

import type { TraumaId } from '../../../../data/ids';
import { BAYER4 } from '../../../pixel/dither';
import { noise3 } from '../../../pixel/prng';
import { GHOST_ROLES, blitRoles, eyesInTheDark, watchers, whispers } from './apparitions';
import { ROLE, phantomArm, visage } from './art';
import { CELL_PX, rampCells, rnd, type Fx } from './ctx';
import { redBloom } from './afflictions';
import { COLD, DOWN1, GREY, LUM, RAMP_ID, RAMP_OF, SAME, SHADE, STEP_OF, UP1, UP2, pi, tint } from './pal';
import { drawSparse, thornCrown } from './rims';

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const view = (fx: Fx): { cx: number; cy: number; rx: number; ry: number } => ({ cx: fx.w / 2, cy: fx.h / 2, rx: fx.w / 2, ry: (fx.h / 2) * 1.15 });

// ---- geometry ---------------------------------------------------------------------------------------------------

/** Warps owned by traumas: claustrophobia's walls leaning in, the tremor's double image. */
export function traumaWarp(fx: Fx): void {
  if (fx.still) return;
  const { f, w, h } = fx;
  if (fx.trauma('claustrophobia') && fx.on('claustrophobia')) {
    // the walls lean closer with every breath in: the sides are pushed toward the middle, more at the top
    const press = (0.13 + 0.06 * (fx.breath * 0.5 + 0.5) + 0.06 * Math.min(1, fx.s)) * fx.k;
    f.breathe(
      w / 2,
      h + 40,
      (y) => 1 - press * (1 - y / h) * 0.9 - press * 0.25,
      (x) => 1 - press * 0.5 * Math.pow(Math.abs(x - w / 2) / (w / 2), 2),
    );
  }
  if (fx.trauma('tremors') && fx.on('tremors')) {
    // bursts: the picture judders by a pixel in bands, as the head shakes with the hands
    const g = Math.floor(fx.step / 3);
    if (noise3(g, fx.seed, 161) < 0.5) {
      const d = fx.step & 1 ? 1 : -1;
      f.shiftRows((y) => (noise3(y >> 3, fx.step, fx.seed + 162) < 0.5 ? d : 0));
    }
  }
}

// ---- negative traumas -------------------------------------------------------------------------------------------

/** 1 = blood from step 2 up, 2 = wet blood (step 3 up). */
const IS_BLOOD = (() => {
  const t = new Uint8Array(GREY.length);
  for (let i = 0; i < t.length; i++) t[i] = RAMP_OF[i] === RAMP_ID.blood ? (STEP_OF[i]! >= 3 ? 2 : STEP_OF[i]! >= 2 ? 1 : 0) : 0;
  return t;
})();

/**
 * Hemophobia — the sight of blood unmans you. Every drop in view turns fresh and arterial, swells, and runs;
 * the more blood on screen, the tighter and greyer everything else gets.
 */
function hemophobia(fx: Fx): void {
  const { f, w, h } = fx;
  const cells = rampCells(f, 'blood', 2);
  const much = clamp01(cells.total / 2600 + (fx.mind.cues?.bleeding ? 0.35 : 0));
  if (much < 0.02) return;
  const idx = f.idx;
  const src = f.tmp;
  src.set(idx);
  const beat = fx.still ? 0.3 : fx.beat;
  const fresh = [pi('blood', 4), pi('blood', 5), pi('blood', 6), pi('blood', 7)];
  // everything that is not blood loses its colour; blood turns fresh and spreads a pixel in every direction
  const th = much * 15;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    const by = (y & 3) << 2;
    for (let x = 0; x < w; x++) {
      const p = src[row + x]!;
      const b2 = IS_BLOOD[p]!;
      if (b2 >= 1) {
        idx[row + x] = fresh[Math.min(3, STEP_OF[p]! - 2 + (beat > 0.5 ? 1 : 0))]!;
      } else if ((x > 0 && IS_BLOOD[src[row + x - 1]!] === 2) || (x + 1 < w && IS_BLOOD[src[row + x + 1]!] === 2) || (y > 0 && IS_BLOOD[src[row - w + x]!] === 2)) {
        idx[row + x] = fresh[0]!;
      } else if (BAYER4[by | (x & 3)]! < th) {
        idx[row + x] = GREY[p]!;
      }
    }
  }
  const isB = (q: number): boolean => IS_BLOOD[q] === 2;
  // and it runs: in every fifth column a thread hangs below each drop, longer the more blood there is
  const run = 3 + Math.round(much * 9 + beat * 4);
  for (let x = (fx.seed & 3) % 5; x < w; x += 5) {
    const len = Math.round(run * (0.4 + noise3(x, fx.seed, 171)) * (0.7 + 0.3 * Math.sin(fx.tMs / 700 + x)));
    let since = 99;
    for (let y = 0; y < h; y++) {
      const k = y * w + x;
      if (isB(src[k]!)) since = 0;
      else if (++since >= 2 && since <= len) idx[k] = since >= len - 1 ? fresh[2]! : fresh[1]!;
    }
  }
  f.radial({ ...view(fx), ragged: 0.08 }, (d) => (d - (0.95 - 0.35 * much) + beat * 0.05) * (3 + 5 * much) * fx.k);
}

/**
 * Claustrophobia — the walls lean closer every room. The sides of the view are pushed in (see `traumaWarp`) and
 * two leaning slabs of shadow close from left and right, and one presses down from above, with every breath.
 */
function claustrophobia(fx: Fx): void {
  const { f, w, h } = fx;
  const close = (0.5 + 0.5 * (fx.still ? 0 : fx.breath)) * 0.5 + Math.min(1, fx.s) * 0.5;
  const reach = Math.round(w * (0.17 + 0.1 * close) * fx.k);
  const idx = f.idx;
  for (let y = 0; y < h; y++) {
    // leaning: wider at the top
    const lean = Math.round(reach * (1 + 0.55 * (1 - y / h)));
    const row = y * w;
    const by = (y & 3) << 2;
    for (let x = 0; x < w; x++) {
      const e = Math.min(x, w - 1 - x);
      if (e >= lean) {
        if (x < w / 2) x = w - 1 - lean;
        continue;
      }
      // a slab of wall: nearly black, with a hard inner face
      const v = e > lean - 3 ? 3 : 5 + (1 - e / lean) * 5;
      const l = Math.min(9, (Math.round(v * 16) + BAYER4[by | (x & 3)]!) >> 4);
      if (l > 0) idx[row + x] = SHADE[l]![idx[row + x]!]!;
    }
  }
  // the ceiling comes down
  const top = Math.round(h * (0.1 + 0.08 * close) * fx.k);
  for (let y = 0; y < top; y++) {
    const row = y * w;
    const v = (1 - y / top) * 6;
    for (let x = 0; x < w; x++) {
      const l = Math.min(9, (Math.round(v * 16) + BAYER4[((y & 3) << 2) | (x & 3)]!) >> 4);
      if (l > 0) idx[row + x] = SHADE[l]![idx[row + x]!]!;
    }
  }
}

/** The world gone dull: cold, and a step down. */
const DULL = (() => {
  const t = new Uint8Array(COLD.length);
  for (let i = 0; i < t.length; i++) t[i] = SHADE[2]![COLD[i]!]!;
  return t;
})();

/**
 * Ossophobia — bones should not walk. Every bone in view stands out pale against a world gone dull, the sockets
 * of the dead light up cold, and the bones will not keep still.
 */
function ossophobia(fx: Fx): void {
  const { f, w, h } = fx;
  const cells = rampCells(f, 'bone', 2);
  const much = clamp01(cells.total / 5000 + (fx.mind.cues?.undead ? 0.4 : 0));
  if (much < 0.03) return;
  const idx = f.idx;
  const boneR = RAMP_ID.bone;
  const jig = !fx.still && fx.step % 3 === 0;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const p = idx[row + x]!;
      if (RAMP_OF[p] === boneR && STEP_OF[p]! >= 2) idx[row + x] = UP2[p]!;
      else idx[row + x] = DULL[p]!;
    }
  }
  // the bones chatter: rows thick with bone slip a pixel
  if (jig) {
    const rowBone = new Uint16Array(h);
    for (let cy = 0; cy < cells.rows; cy++) {
      let n = 0;
      for (let cx = 0; cx < cells.cols; cx++) n += cells.count[cy * cells.cols + cx]!;
      for (let y = cy * CELL_PX; y < Math.min(h, (cy + 1) * CELL_PX); y++) rowBone[y] = n;
    }
    f.shiftRows((y) => (rowBone[y]! > 500 && noise3(y >> 1, fx.step, fx.seed + 181) < 0.4 ? (noise3(y >> 1, fx.step, 182) < 0.5 ? -1 : 1) : 0));
  }
  // cold lights in the bone: a pair of pin-points wherever bone is densest
  const eye = pi('teal', 7);
  const eyeD = pi('teal', 5);
  for (let cy = 0; cy < cells.rows; cy++) {
    for (let cx = 0; cx < cells.cols; cx++) {
      const n = cells.count[cy * cells.cols + cx]!;
      if (n < 36) continue;
      const life = Math.floor(fx.tMs / 900 + rnd(fx, cx, cy, 183) * 9);
      if (rnd(fx, cx * 31 + cy, life, 184) > 0.45 + much * 0.4) continue;
      const x = cx * CELL_PX + 3 + Math.floor(rnd(fx, cx, cy + life, 185) * 9);
      const y = cy * CELL_PX + 3 + Math.floor(rnd(fx, cx, cy + life, 186) * 9);
      f.put(x, y, eye);
      f.put(x + 3, y, eye);
      f.put(x, y + 1, eyeD);
      f.put(x + 3, y + 1, eyeD);
      f.put(x + 1, y, pi('stone', 0));
      f.put(x + 2, y, pi('stone', 0));
    }
  }
  f.radial({ ...view(fx), ragged: 0.08 }, (d) => (d - 0.85) * 5 * much * fx.k);
}

/**
 * Night terrors — rest brings no rest. Every few seconds the lids snap shut for an instant and a face is there
 * behind them: a skull as large as the view, gone before it can be looked at. Between the spikes the edges stay bruised.
 */
function nightTerrors(fx: Fx): void {
  const { f, w, h } = fx;
  const period = fx.mind.cues?.resting ? 3600 : 7200;
  const tt = fx.tMs + 260;
  const p = (tt % period) / period;
  const cyc = Math.floor(tt / period);
  f.radial({ ...view(fx), ragged: 0.1 }, (d) => (d - 0.74) * 7, [SAME, tint('violet', 0, 3)]);
  f.radial({ ...view(fx), ragged: 0.1 }, (d) => (d - 0.72) * 6 * fx.k);
  const spike = (p * period) / 1000;
  if (spike > 0.62 || fx.still) return;
  // 0–0.12 s lids shut; 0.12–0.42 s the face; 0.42–0.62 s lids open again
  const lid = spike < 0.12 ? spike / 0.12 : spike > 0.42 ? 1 - (spike - 0.42) / 0.2 : 1;
  // the lids: two black arcs meeting in the middle
  const gap = Math.round((1 - lid) * h * 0.5);
  const idx = f.idx;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const arc = Math.round(18 * (1 - Math.pow((x - w / 2) / (w / 2), 2)));
      const topEdge = h / 2 - gap - arc * (1 - lid) + arc * 0.3;
      const botEdge = h / 2 + gap + arc * (1 - lid) * 0.6;
      if (y < topEdge || y > botEdge) idx[row + x] = pi('stone', 0);
      else if (y < topEdge + 3 || y > botEdge - 3) idx[row + x] = SHADE[6]![idx[row + x]!]!;
    }
  }
  // and what is there behind them, on the dark
  if (spike >= 0.1 && spike < 0.5) {
    const sp = visage(Math.round(h * 0.86), spike > 0.25 ? 1 : 0);
    const jx = Math.round((noise3(fx.step, cyc, 191) - 0.5) * 6);
    blitRoles(
      fx,
      sp,
      Math.round(w / 2 - sp.w / 2) + jx,
      Math.round(h / 2 - sp.h / 2) + 4,
      { [ROLE.pale]: pi('bone', 2), [ROLE.rim]: pi('bone', 4), [ROLE.fold]: pi('bone', 0), [ROLE.body]: pi('stone', 1), [ROLE.void]: pi('stone', 0), [ROLE.core]: pi('gold', 6), [ROLE.eye]: pi('blood', 5) },
      { amount: spike < 0.16 || spike > 0.44 ? 0.5 : 1, phase: fx.step & 1 },
    );
  }
}

/**
 * Tremors — the hands will not stop shaking. The picture judders in bands (see `traumaWarp`) and bright edges
 * ghost: a faint second outline a pixel or two off, as from a head that shakes.
 */
function tremors(fx: Fx): void {
  const { f, w, h } = fx;
  const g = Math.floor(fx.step / 3);
  const burst = fx.still ? 0.4 : noise3(g, fx.seed, 161) < 0.5 ? 1 : 0.35;
  const idx = f.idx;
  const src = f.tmp;
  src.set(idx);
  const off = burst > 0.5 ? 2 : 1;
  const dir = fx.step & 1 ? 1 : -1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 3; x < w - 3; x++) {
      const p = src[row + x]!;
      const q = src[row + x - dir * off]!;
      // a bright neighbour leaves its ghost on a darker pixel
      if (LUM[q]! - LUM[p]! > 34 && (burst > 0.5 || BAYER4[((y & 3) << 2) | (x & 3)]! < 6)) idx[row + x] = UP2[p]!;
    }
  }
  void h;
}

/**
 * Kleptomania — it is all there for the taking. Gold in view glitters with four-point glints that wink in turn,
 * and the rest of the room falls back a step.
 */
function kleptomania(fx: Fx): void {
  const { f, w, h } = fx;
  const cells = rampCells(f, 'gold', 3);
  if (cells.total < 12) return;
  f.radial({ ...view(fx) }, (d) => 0.8 + d * 0.9, SHADE);
  const idx = f.idx;
  const goldR = RAMP_ID.gold;
  // gold itself comes forward
  for (let i = 0; i < idx.length; i++) {
    const p = idx[i]!;
    if (RAMP_OF[p] === goldR) idx[i] = UP2[UP1[p]!]!;
  }
  const hi = pi('bone', 7);
  const g7 = pi('gold', 7);
  const g6 = pi('gold', 6);
  const g5 = pi('gold', 5);
  for (let cy = 0; cy < cells.rows; cy++) {
    for (let cx = 0; cx < cells.cols; cx++) {
      const n = cells.count[cy * cells.cols + cx]!;
      if (n < 5) continue;
      const slots = n > 60 ? 3 : n > 20 ? 2 : 1;
      for (let s = 0; s < slots; s++) {
        const period = 700 + rnd(fx, cx * 7 + s, cy, 201) * 900;
        const tt = fx.tMs + rnd(fx, cx, cy * 5 + s, 202) * period;
        const cyc = Math.floor(tt / period);
        const p = (tt % period) / period;
        if (p > 0.5) continue;
        // find a gold pixel in the cell for this wink
        let gx = -1;
        let gy = -1;
        for (let k = 0; k < 8; k++) {
          const x = cx * CELL_PX + Math.floor(rnd(fx, cx * 16 + k, cy + cyc, 203 + s) * CELL_PX);
          const y = cy * CELL_PX + Math.floor(rnd(fx, cx * 16 + k, cy + cyc, 204 + s) * CELL_PX);
          if (x < w && y < h && RAMP_OF[idx[y * w + x]!] === goldR) {
            gx = x;
            gy = y;
            break;
          }
        }
        if (gx < 0) continue;
        const size = p < 0.12 || p > 0.4 ? 1 : p < 0.2 || p > 0.32 ? 2 : 3;
        f.put(gx, gy, hi);
        for (let d = 1; d <= size; d++) {
          const c = d === 1 ? g7 : d === 2 ? g6 : g5;
          f.put(gx - d, gy, c);
          f.put(gx + d, gy, c);
          f.put(gx, gy - d, c);
          f.put(gx, gy + d, c);
        }
        if (size === 3) {
          f.put(gx - 1, gy - 1, g5);
          f.put(gx + 1, gy - 1, g5);
          f.put(gx - 1, gy + 1, g5);
          f.put(gx + 1, gy + 1, g5);
        }
      }
    }
  }
}

/** Ghost-flesh: cold teal, lit pale, its shadows the dark of the room. */
export const PHANTOM_ROLES: Readonly<Record<number, number | Uint8Array>> = {
  [ROLE.rim]: pi('teal', 6),
  [ROLE.pale]: pi('teal', 4),
  [ROLE.fold]: pi('teal', 2),
  [ROLE.body]: pi('teal', 1),
  [ROLE.core]: pi('teal', 7),
};

/**
 * Phantom limb — it itches; it is not there. The ghost of the lost forearm and hand rises from its corner of the
 * view, pale and see-through, its fingers working; needle-points of red itch along it.
 */
function phantomLimb(fx: Fx): void {
  const { h, w } = fx;
  const left = (fx.mind.cues?.lostArm ?? 'left') !== 'right';
  const t = fx.still ? 0 : fx.tMs;
  const frame = Math.floor(t / 380) % 3;
  const sp = phantomArm(Math.round(h * 0.62), frame);
  const flick = fx.still ? 1 : noise3(Math.floor(t / 110), fx.seed, 211);
  const bob = Math.round(Math.sin(t / 800) * 2);
  const x = left ? 6 : w - 6 - sp.w;
  const y = h - sp.h + 14 + bob;
  // solid where it is felt (no stipple on a hand): only its colour says it is not there
  blitRoles(fx, sp, x + (flick < 0.12 ? 1 : 0), y, PHANTOM_ROLES, { amount: flick < 0.06 ? 0.5 : 1, flipX: !left });
  // the itch
  for (let i = 0; i < 9; i++) {
    const life = Math.floor(t / 240) + i * 13;
    if (rnd(fx, i, life, 212) > 0.45) continue;
    const px = x + Math.floor((left ? 0.35 : 0.2) * sp.w + rnd(fx, i, life, 213) * sp.w * 0.45);
    const py = y + Math.floor(sp.h * 0.25 + rnd(fx, i, life, 214) * sp.h * 0.6);
    fx.f.put(px, py, pi('blood', 6));
    fx.f.put(px + 1, py, pi('blood', 4));
  }
}

/** The remembered dead: pale, cold, nearly solid. */
const DEAD_ROLES: Readonly<Record<number, number | Uint8Array>> = {
  [ROLE.body]: pi('teal', 2),
  [ROLE.fold]: pi('teal', 1),
  [ROLE.rim]: pi('teal', 5),
  [ROLE.void]: pi('stone', 0),
  [ROLE.eye]: pi('teal', 7),
  [ROLE.core]: pi('bone', 7),
  [ROLE.wet]: pi('blood', 4),
  [ROLE.pale]: pi('teal', 6),
};

/**
 * Survivor's guilt — why you, and not them? The dead stand in the room, far off, pale and still with bowed heads
 * (one hangs from the vault), and the question surfaces in the whispers.
 */
function survivorsGuilt(fx: Fx): void {
  const { f } = fx;
  f.radial({ ...view(fx), ragged: 0.06 }, (d) => (d - 0.45) * 6, [SAME, COLD]);
  f.radial({ ...view(fx), ragged: 0.06 }, (d) => (d - 0.8) * 5 * fx.k);
  watchers(fx, { slots: 6, period: 9, near: 2.2, far: 6.5, duty: 0.8, kind: 'mourner', roles: DEAD_ROLES, amount: 0.88, salt: 40 });
  watchers(fx, { slots: 2, period: 11, near: 2.6, far: 5.2, duty: 0.75, kind: 'hanged', roles: DEAD_ROLES, amount: 0.88, salt: 41 });
  whispers(fx, { lines: 2, table: tint('teal', 40, 5), legible: 0.7, salt: 42 });
}

/**
 * Flagellant urge — pain is the only prayer that is answered. A crown of thorns is wound round the view; its
 * points bead with blood that swells on the pulse and falls, more of it the lower the hero's health.
 */
function flagellantUrge(fx: Fx): void {
  const { f, w, h } = fx;
  const hurt = 1 - clamp01(fx.mind.hpPct ?? 1);
  const beat = fx.still ? 0.3 : fx.beat;
  f.radial({ ...view(fx), ragged: 0.08 }, (d) => (d - 1.0 + 0.22 * hurt + 0.06 * beat) * 8, [SAME, tint('blood', 4, 4)]);
  f.radial({ ...view(fx), ragged: 0.06 }, (d) => (d - 0.84) * 6 * fx.k);
  const th = thornCrown(w, h, fx.seed & 3);
  drawSparse(fx, th.art);
  const wet = pi('blood', 6);
  const mid = pi('blood', 4);
  const dark = pi('blood', 2);
  const t = fx.still ? 0 : fx.tMs;
  th.beads.forEach(([bx, by], i) => {
    if (rnd(fx, i, 0, 221) > 0.45 + hurt * 0.55) return;
    // a bead swells on the tip, lets go, and falls
    const period = 2600 + rnd(fx, i, 0, 222) * 2600;
    const p = ((t + rnd(fx, i, 0, 223) * period) % period) / period;
    f.put(bx, by, wet);
    f.put(bx, by + 1, mid);
    if (p < 0.55) {
      const sw = p / 0.55;
      if (sw > 0.3) {
        f.put(bx - 1, by + 1, mid);
        f.put(bx + 1, by + 1, mid);
        f.put(bx, by + 2, sw > 0.7 || beat > 0.5 ? wet : mid);
      }
      if (sw > 0.7) f.put(bx, by + 3, mid);
    } else {
      const fall = (p - 0.55) / 0.45;
      const y = by + 3 + Math.round(fall * fall * 46);
      f.put(bx, y, wet);
      f.put(bx, y - 1, mid);
      f.put(bx, y - 2, dark);
    }
  });
}

/**
 * Nyctophobia — darkness has teeth. It shows in the dark bands (see `darknessFx`): fangs along the edge of the
 * light, more and larger eyes, more arms. In good light it is only a tightness at the edges.
 */
function nyctophobia(fx: Fx): void {
  if (fx.band === 'radiant' || fx.band === 'dim') {
    fx.f.radial({ ...view(fx), ragged: 0.08 }, (d) => (d - 0.95) * 4 * fx.k);
    eyesInTheDark(fx, { count: 3, maxLum: 14, minDist: 0.8, maxSize: 1, salt: 51 });
  }
}

// ---- positive traumas -------------------------------------------------------------------------------------------

/** Bloodlust — the smell of blood quickens you. Blood in view glows warm and blooms; nothing else changes. */
function bloodlust(fx: Fx): void {
  const { f } = fx;
  const cells = rampCells(f, 'blood', 3);
  if (cells.total < 40) return;
  const much = clamp01(cells.total / 2600);
  const idx = f.idx;
  const bloodR = RAMP_ID.blood;
  const beat = fx.still ? 0.3 : fx.beat;
  const src = f.tmp;
  src.set(idx);
  const glow = [tint('blood', 30, 6), tint('blood', 12, 5)];
  const w = fx.w;
  const h = fx.h;
  for (let y = 1; y < h - 1; y++) {
    const row = y * w;
    for (let x = 1; x < w - 1; x++) {
      const p = src[row + x]!;
      const isB = RAMP_OF[p] === bloodR && STEP_OF[p]! >= 3;
      if (isB) {
        idx[row + x] = UP1[p]!;
        continue;
      }
      const near = (q: number): boolean => RAMP_OF[q] === bloodR && STEP_OF[q]! >= 4;
      if (near(src[row + x - 1]!) || near(src[row + x + 1]!) || near(src[row - w + x]!) || near(src[row + w + x]!)) idx[row + x] = glow[0]![p]!;
      else if (beat > 0.3 && (near(src[row + x - 2]!) || near(src[row + x + 2]!)) && BAYER4[((y & 3) << 2) | (x & 3)]! < 8) idx[row + x] = glow[1]![p]!;
    }
  }
  f.radial({ ...view(fx), ragged: 0.06 }, (d) => (d - 1.12 + 0.14 * beat * much + 0.08 * much) * 8, [SAME, tint('blood', 10, 5)]);
}

/** Eagle eye — nothing escapes your notice. The far middle of the view is a step clearer and its small lights glint. */
function eagleEye(fx: Fx): void {
  const { f, w, h } = fx;
  const idx = f.idx;
  const src = f.tmp;
  src.set(idx);
  const cx = w / 2;
  const cy = fx.horizon;
  const rx = w * 0.3;
  const ry = h * 0.3;
  for (let y = Math.max(1, Math.floor(cy - ry)); y < Math.min(h - 1, cy + ry); y++) {
    const dy = (y - cy) / ry;
    const half = Math.sqrt(Math.max(0, 1 - dy * dy)) * rx;
    const row = y * w;
    for (let x = Math.max(1, Math.floor(cx - half)); x < Math.min(w - 1, cx + half); x++) {
      const p = src[row + x]!;
      const l = LUM[p]!;
      // unsharp: a pixel brighter than its neighbours goes up a step, a darker one down
      const m = (LUM[src[row + x - 1]!]! + LUM[src[row + x + 1]!]! + LUM[src[row - w + x]!]! + LUM[src[row + w + x]!]!) >> 2;
      if (l - m > 9) idx[row + x] = UP1[p]!;
      else if (m - l > 9) idx[row + x] = DOWN1[p]!;
    }
  }
}

/** Lucky — fortune smiles, crookedly. Once in a while a single glint of gold winks somewhere in the room. */
function lucky(fx: Fx): void {
  const { f, w, h } = fx;
  const period = 2800;
  const tt = fx.tMs + 300;
  const p = (tt % period) / period;
  if (p > 0.22) return;
  const cyc = Math.floor(tt / period);
  const x = 40 + Math.floor(rnd(fx, cyc, 0, 231) * (w - 80));
  const y = 30 + Math.floor(rnd(fx, cyc, 0, 232) * (h - 90));
  const size = p < 0.05 || p > 0.17 ? 1 : p < 0.09 || p > 0.13 ? 2 : 4;
  f.put(x, y, pi('bone', 7));
  for (let d = 1; d <= size; d++) {
    const c = pi('gold', 8 - Math.min(3, d));
    f.put(x - d, y, c);
    f.put(x + d, y, c);
    f.put(x, y - d, c);
    f.put(x, y + d, c);
  }
}

const noop = (): void => {};

/**
 * Traumas with a look of their own. `hardened`, `iron_gut`, `night_owl`, `quick_reflexes` and `steady_hands`
 * change other effects instead (duller stress, a lifted dark, steadier hands) and draw nothing here.
 */
const TRAUMAS: Record<TraumaId, (fx: Fx) => void> = {
  hemophobia,
  claustrophobia,
  nyctophobia,
  ossophobia,
  night_terrors: nightTerrors,
  tremors,
  kleptomania,
  phantom_limb: phantomLimb,
  survivors_guilt: survivorsGuilt,
  flagellant_urge: flagellantUrge,
  hardened: noop,
  eagle_eye: eagleEye,
  iron_gut: noop,
  night_owl: noop,
  bloodlust,
  lucky,
  quick_reflexes: noop,
  steady_hands: noop,
};

/** Traumas that read the frame's own colours (blood, bone, gold): they run before anything tints the frame. */
const GRADE: readonly TraumaId[] = ['hemophobia', 'bloodlust', 'ossophobia', 'kleptomania', 'eagle_eye', 'tremors'];
/** Traumas that put something into the room or on the edges: they run after the vignettes. */
const OVERLAY: readonly TraumaId[] = ['claustrophobia', 'nyctophobia', 'survivors_guilt', 'phantom_limb', 'flagellant_urge', 'lucky', 'night_terrors'];

export function traumaGrade(fx: Fx): void {
  for (const id of GRADE) if (fx.trauma(id) && fx.on(id)) TRAUMAS[id](fx);
}

export function traumaOverlay(fx: Fx): void {
  for (const id of OVERLAY) if (fx.trauma(id) && fx.on(id)) TRAUMAS[id](fx);
}
