// Where the apparitions go: eyes that open only where the frame is dark, watchers standing at a believable
// distance on the floor, whispers that crawl along the edges, things that keep to the rim of the light.

import { EYE_HEIGHT, FP_FOCAL } from '../../types';
import { LETTER_GAP, ROLE, RUNE_COUNT, RUNE_H, RUNE_W, WHISPERS, crawler, eyePair, hanged, letter, mourner, reacher, rune, watcher, type EyeHue } from './art';
import { rnd, type Fx } from './ctx';
import type { IndexSprite } from './frame';
import { CLEAR } from './frame';
import { INK_I, LUM, SHADE, UP1, UP2, pi, tint } from './pal';

const TAU = Math.PI * 2;

/** Blit a role sprite: each role is a colour to put, or a table that remaps what is under it. */
export function blitRoles(fx: Fx, s: IndexSprite, dx: number, dy: number, roles: Readonly<Record<number, number | Uint8Array | undefined>>, o: { amount?: number; flipX?: boolean; minDepth?: number; phase?: number } = {}): number {
  const f = fx.f;
  const th = Math.round((o.amount ?? 1) * 16);
  if (th <= 0) return 0;
  dx |= 0;
  dy |= 0;
  const ph = o.phase ?? 0;
  let drawn = 0;
  for (let sy = 0; sy < s.h; sy++) {
    const y = dy + sy;
    if (y < 0 || y >= f.h) continue;
    for (let sx = 0; sx < s.w; sx++) {
      const p = s.data[sy * s.w + (o.flipX ? s.w - 1 - sx : sx)]!;
      if (p === CLEAR) continue;
      const x = dx + sx;
      if (x < 0 || x >= f.w) continue;
      const k = y * f.w + x;
      if (o.minDepth !== undefined && fx.depth && fx.depth[k]! < o.minDepth) continue;
      if (th < 16 && BAYER[(((y + ph) & 3) << 2) | ((x + ph) & 3)]! >= th) continue;
      const r = roles[p];
      if (r === undefined) f.idx[k] = p;
      else if (typeof r === 'number') f.idx[k] = r;
      else f.idx[k] = r[f.idx[k]!]!;
      drawn++;
    }
  }
  return drawn;
}
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** A shadow shape in three low-contrast darks (deep folds, cloth, ridges) with a broken cold rim and live eyes. */
export const SHADOW_ROLES: Readonly<Record<number, number | Uint8Array>> = {
  [ROLE.body]: pi('night', 1),
  [ROLE.fold]: pi('night', 2),
  [ROLE.rim]: pi('night', 5),
  [ROLE.void]: pi('stone', 0),
  [ROLE.eye]: pi('gold', 5),
  [ROLE.core]: pi('gold', 7),
  [ROLE.wet]: pi('blood', 3),
  [ROLE.pale]: pi('night', 4),
};

/** A ghost: it lightens and cools what is behind it. */
export const GHOST_ROLES: Readonly<Record<number, number | Uint8Array>> = {
  [ROLE.body]: tint('teal', 26, 4),
  [ROLE.fold]: tint('teal', 10, 3),
  [ROLE.rim]: tint('teal', 70, 6),
  [ROLE.void]: SHADE[5]!,
  [ROLE.eye]: pi('teal', 7),
  [ROLE.core]: pi('bone', 7),
  [ROLE.wet]: tint('blood', 30, 5),
  [ROLE.pale]: tint('teal', 60, 6),
};

export interface EyesOptions {
  /** how many pairs may be open at once */
  count: number;
  /** only where the frame is at most this bright (0..255) */
  maxLum?: number;
  /** keep out of the middle: least distance from the centre (0 = anywhere, 1 = the frame's edge) */
  minDist?: number;
  hues?: readonly EyeHue[];
  /** largest size (0..4) */
  maxSize?: number;
  /** seconds a pair lives */
  life?: number;
  salt?: number;
  /** restrict to distances ≤ this (for a ring) */
  maxDist?: number;
  /** centre of the gaze (default the frame's) */
  cx?: number;
  cy?: number;
  /** more of the large ones */
  big?: boolean;
  /** share of its cycle a slot is there at all (default 0.86): lower = fewer open at once */
  duty?: number;
}

/**
 * Eyes in the dark. Each slot lives through a cycle (blink open, watch, blink, close, gone) at a place chosen by
 * the seed; a place is taken only if the frame is dark there, so they keep to shadow and the periphery.
 */
export function eyesInTheDark(fx: Fx, o: EyesOptions): number {
  const { f } = fx;
  const hues = o.hues ?? ['gold', 'teal', 'bone'];
  const maxLum = o.maxLum ?? 26;
  const minDist = o.minDist ?? 0.6;
  const maxDist = o.maxDist ?? 9;
  const salt = o.salt ?? 0;
  const cx0 = o.cx ?? fx.w / 2;
  const cy0 = o.cy ?? fx.h / 2;
  let open = 0;
  for (let i = 0; i < o.count; i++) {
    const life = (o.life ?? 3.6) * (0.7 + rnd(fx, i, salt, 1) * 0.8) * 1000;
    const tt = fx.tMs + rnd(fx, i, salt, 2) * life + life;
    const cyc = Math.floor(tt / life);
    const duty = o.duty ?? 0.86;
    if ((tt % life) / life > duty) continue;
    const p = ((tt % life) / life / duty) * 0.86;
    // a few tries for a dark place
    let x = -1;
    let y = -1;
    for (let k = 0; k < 5; k++) {
      const ax = Math.floor(rnd(fx, i * 16 + k, cyc + salt, 3) * (fx.w - 30)) + 15;
      const ay = Math.floor(rnd(fx, i * 16 + k, cyc + salt, 4) * (fx.h - 20)) + 10;
      const d = Math.hypot((ax - cx0) / (fx.w / 2), (ay - cy0) / (fx.h / 2));
      if (d < minDist || d > maxDist) continue;
      if (f.blockLum(ax - 9, ay - 4, 18, 8) > maxLum) continue;
      x = ax;
      y = ay;
      break;
    }
    if (x < 0) continue;
    const r = rnd(fx, i, cyc + salt, 5);
    const maxSize = o.maxSize ?? 3;
    const size = Math.min(maxSize, o.big ? (r < 0.12 ? 0 : r < 0.34 ? 1 : r < 0.62 ? 2 : r < 0.86 ? 3 : 4) : r < 0.3 ? 0 : r < 0.58 ? 1 : r < 0.8 ? 2 : r < 0.94 ? 3 : 4);
    const hue = hues[Math.floor(rnd(fx, i, cyc + salt, 6) * hues.length)]!;
    // lids: open over two frames, one blink in the middle, half-lidded before they go
    const stage = p < 0.04 ? 1 : p > 0.42 && p < 0.455 ? 0 : p > 0.455 && p < 0.48 ? 1 : p > 0.8 ? 1 : 2;
    const look = (cx0 - x) / (fx.w / 2) + (p > 0.55 ? 0.5 * Math.sign(rnd(fx, i, cyc, 7) - 0.5) : 0);
    const single = rnd(fx, i, cyc + salt, 8) < 0.1;
    const sp = eyePair(size, hue, look, stage, rnd(fx, i, cyc + salt, 9) < 0.6, single);
    f.blit(sp, x - (sp.w >> 1), y - (sp.h >> 1));
    open++;
  }
  return open;
}

export interface WatcherOptions {
  slots: number;
  /** seconds between visits of a slot */
  period?: number;
  /** distance in cells, nearest and farthest */
  near?: number;
  far?: number;
  salt?: number;
  roles?: Readonly<Record<number, number | Uint8Array>>;
  /** stipple (ghosts) */
  amount?: number;
  kind?: 'watcher' | 'mourner' | 'hanged';
  /** share of the period it is there */
  duty?: number;
  /** ceiling height in cells (the hanged hang from it) */
  ceiling?: number;
}

/**
 * False figures standing in the room: placed on the floor at a distance (so their size and feet are right for
 * the perspective), hidden behind nearer walls when the depth buffer is given, there for a moment and gone.
 */
export function watchers(fx: Fx, o: WatcherOptions): number {
  const period = (o.period ?? 5) * 1000;
  const near = o.near ?? 2.6;
  const far = o.far ?? 6.5;
  const salt = o.salt ?? 0;
  const duty = o.duty ?? 0.42;
  const kind = o.kind ?? 'watcher';
  let shown = 0;
  for (let i = 0; i < o.slots; i++) {
    const tt = fx.tMs + rnd(fx, i, salt, 21) * period + period;
    const cyc = Math.floor(tt / period);
    const p = (tt % period) / period;
    if (p > duty) continue;
    // a place on the floor that can be seen: a few tries for a distance and a side (never dead centre: they stand
    // where you are not quite looking); with the depth buffer, the floor at the feet must not be behind a wall
    let d = 0;
    let sx = 0;
    let side = 1;
    let found = false;
    for (let k = 0; k < 7 && !found; k++) {
      d = near + rnd(fx, i * 8 + k, cyc + salt, 22) * (far - near);
      side = rnd(fx, i * 8 + k, cyc + salt, 23) < 0.5 ? -1 : 1;
      sx = Math.round(fx.w / 2 + side * (0.05 + rnd(fx, i * 8 + k, cyc + salt, 24) * 0.38) * fx.w);
      if (!fx.depth) break;
      const fy = Math.min(fx.h - 1, Math.round(fx.horizon + (EYE_HEIGHT * FP_FOCAL) / d) - 2);
      const hy = Math.max(0, Math.round(fx.horizon + ((EYE_HEIGHT - 0.6) * FP_FOCAL) / d));
      found = fx.depth[fy * fx.w + sx]! >= d - 0.2 && fx.depth[hy * fx.w + sx]! >= d - 0.1;
    }
    if (fx.depth && !found) continue;
    const scale = FP_FOCAL / d;
    const feet = Math.round(fx.horizon + EYE_HEIGHT * scale);
    const q = p / duty;
    // it is solid while you are not sure, and breaks up the moment you look
    const amount = (o.amount ?? 1) * (q < 0.08 ? 0.5 : q > 0.9 ? 0.4 : 1);
    let sp: IndexSprite;
    let y0: number;
    if (kind === 'hanged') {
      const ceil = Math.round(fx.horizon - ((o.ceiling ?? 1) - EYE_HEIGHT) * scale);
      const hh = Math.round((feet - ceil) * 0.86);
      if (hh < 24) continue;
      sp = hanged(hh, Math.round(Math.sin(fx.tMs / 900 + i) * 1.4));
      y0 = ceil;
    } else {
      const hh = Math.round((kind === 'mourner' ? 0.8 : 0.98) * scale);
      sp = kind === 'mourner' ? mourner(hh, Math.floor(rnd(fx, i, cyc + salt, 25) * 4)) : watcher(hh, q > 0.55 ? Math.floor(rnd(fx, i, cyc + salt, 26) * 3) : 0, i);
      y0 = feet - sp.h;
    }
    const n = blitRoles(fx, sp, sx - (sp.w >> 1), y0, o.roles ?? SHADOW_ROLES, { amount, flipX: side > 0, minDepth: d - 0.08, phase: fx.step & 1 });
    if (n > 0) shown++;
  }
  return shown;
}

export interface WhisperOptions {
  lines: number;
  /** how a glyph pixel lands: a table over what is under it */
  table?: Uint8Array;
  /** share of the words that surface as readable letters (the rest stay runes) */
  legible?: number;
  salt?: number;
  /** 1 or 2 */
  scale?: number;
  /** on the walls (default): short blocks left and right of the view; false = one line straight across the middle (the whisper stinger) */
  periphery?: boolean;
  amount?: number;
}

/**
 * Whispers as faint glyph text: lines of runes that drift along slow curves; now and then a word surfaces in
 * plain letters for a breath and sinks back. Drawn through a table (one or two steps lighter), so it is faint
 * and never off-palette.
 */
export function whispers(fx: Fx, o: WhisperOptions): void {
  const { f } = fx;
  const table = o.table ?? UP2;
  const salt = o.salt ?? 0;
  const scale = o.scale ?? 1;
  const legible = o.legible ?? 0.3;
  const th = Math.round((o.amount ?? 1) * 16);
  const wall = o.periphery !== false;
  for (let li = 0; li < o.lines; li++) {
    const period = 5200 + rnd(fx, li, salt, 31) * 3000;
    const tt = fx.tMs + rnd(fx, li, salt, 32) * period + period;
    const cyc = Math.floor(tt / period);
    const p = (tt % period) / period;
    const text = WHISPERS[Math.floor(rnd(fx, li, cyc + salt, 33) * WHISPERS.length)]!;
    const words = text.split(' ');
    // on the walls: a short block of lines to the left or the right of the view, clear of its middle (where the
    // fight is) and of its corners (where a HUD sits); otherwise one line straight across
    const left = (li + cyc) % 2 === 0;
    const maxW = wall ? fx.w * 0.25 : fx.w;
    const x0 = wall ? Math.round(fx.w * (left ? 0.035 + rnd(fx, li, cyc + salt, 35) * 0.05 : 0.7 + rnd(fx, li, cyc + salt, 35) * 0.04)) : Math.round(fx.w / 2 - (text.length * 6 * scale) / 2);
    const y0 = wall ? Math.round(fx.h * (left ? 0.24 + rnd(fx, li, cyc + salt, 34) * 0.3 : 0.4 + rnd(fx, li, cyc + salt, 34) * 0.2)) : Math.round(fx.h * (0.36 + rnd(fx, li, cyc + salt, 34) * 0.2));
    const rowH = (RUNE_H + 3) * scale;
    const waveA = (wall ? 1.5 : 3) + rnd(fx, li, cyc, 36) * 2;
    const waveL = 26 + rnd(fx, li, cyc, 37) * 30;
    const phase = rnd(fx, li, cyc, 38) * TAU + fx.tMs / 1700;
    const creep = Math.round((p - 0.5) * 10) * (li & 1 ? -1 : 1);
    // the text writes itself in, holds, and is eaten from the front
    const shownTo = p < 0.3 ? p / 0.3 : 1;
    const eatenTo = p > 0.75 ? (p - 0.75) / 0.25 : 0;
    let gi = 0;
    let x = x0;
    let row = 0;
    const total = text.length;
    words.forEach((word, wi) => {
      const plain = rnd(fx, li * 64 + wi, Math.floor(fx.tMs / 700) + salt, 39) < legible;
      let wordW = 0;
      for (const ch of word) wordW += ((plain ? letter(ch).w : RUNE_W) + LETTER_GAP) * scale;
      if (x > x0 && x + wordW > x0 + maxW) {
        x = x0 + (row & 1 ? 0 : 3 * scale);
        row++;
      }
      for (let ci = 0; ci < word.length; ci++, gi++) {
        const frac = gi / total;
        const gw = (plain ? letter(word[ci]!).w : RUNE_W) * scale;
        if (frac <= shownTo && frac >= eatenTo) {
          const y = y0 + row * rowH + creep + Math.round(Math.sin(x / waveL + phase) * waveA);
          if (plain) {
            const g = letter(word[ci]!);
            drawBits(f, g.rows, g.w, 5, x, y + scale, scale, table, th);
          } else {
            // a rune that will not hold still
            const rn = Math.floor(rnd(fx, li * 64 + gi, Math.floor(fx.tMs / 420) + cyc, 40) * RUNE_COUNT);
            drawBits(f, rune(rn), RUNE_W, RUNE_H, x, y, scale, table, th);
          }
        }
        x += gw + LETTER_GAP * scale;
      }
      x += 4 * scale;
      gi++;
    });
  }
}

function drawBits(f: Fx['f'], rows: Uint8Array, gw: number, gh: number, x: number, y: number, scale: number, table: Uint8Array, th: number): void {
  for (let ry = 0; ry < gh; ry++) {
    const bits = rows[ry]!;
    if (!bits) continue;
    for (let rx = 0; rx < gw; rx++) {
      if (!(bits & (1 << rx))) continue;
      for (let sy = 0; sy < scale; sy++) {
        for (let sx = 0; sx < scale; sx++) {
          const px = x + rx * scale + sx;
          const py = y + ry * scale + sy;
          if (th < 16 && BAYER[((py & 3) << 2) | (px & 3)]! >= th) continue;
          f.map(px, py, table);
        }
      }
    }
  }
}

export interface RingShape {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

/**
 * Things at the edge of the light: crawlers that walk the rim of the lit pool on the floor and arms that reach in
 * from the dark and draw back when the flame steadies. `ring` is the light's edge on screen.
 */
export function edgeThings(fx: Fx, ring: RingShape, o: { crawlers: number; arms: number; salt?: number }): void {
  const salt = o.salt ?? 0;
  for (let i = 0; i < o.crawlers; i++) {
    const period = 6400 + rnd(fx, i, salt, 51) * 4000;
    const tt = fx.tMs + rnd(fx, i, salt, 52) * period + period;
    const cyc = Math.floor(tt / period);
    const p = (tt % period) / period;
    if (p > 0.55) continue;
    const q = p / 0.55;
    const dir = rnd(fx, i, cyc + salt, 53) < 0.5 ? -1 : 1;
    // along the lower arc of the ring (the floor), from one side toward the other, never crossing the middle
    const a0 = dir > 0 ? Math.PI * 0.95 : Math.PI * 0.05;
    const a = a0 + dir * -1 * q * Math.PI * 0.3;
    const rr = 0.98 + 0.08 * Math.sin(q * Math.PI);
    const x = ring.cx + Math.cos(a) * ring.rx * rr;
    const y = Math.max(fx.horizon + 14, ring.cy + Math.sin(a) * ring.ry * rr);
    const hh = Math.round((16 + ((y - fx.horizon) / (fx.h - fx.horizon)) * 30) * fx.u);
    const sp = crawler(hh, Math.floor(fx.tMs / 140) & 3);
    const amount = q < 0.1 ? 0.5 : q > 0.88 ? 0.5 : 1;
    blitRoles(fx, sp, Math.round(x - sp.w / 2), Math.round(y - sp.h), SHADOW_ROLES, { amount, flipX: dir < 0 });
  }
  for (let i = 0; i < o.arms; i++) {
    const period = 4600 + rnd(fx, i, salt, 61) * 3600;
    const tt = fx.tMs + rnd(fx, i, salt, 62) * period + period;
    const cyc = Math.floor(tt / period);
    const p = (tt % period) / period;
    if (p > 0.5) continue;
    const q = p / 0.5;
    const fromLeft = rnd(fx, i, cyc + salt, 63) < 0.5;
    const y = Math.round(ring.cy + (rnd(fx, i, cyc + salt, 64) - 0.35) * ring.ry * 1.1);
    const len = Math.round((60 + rnd(fx, i, cyc + salt, 65) * 50) * fx.u);
    // reach in, hold with the fingers working, snatch back
    const out = q < 0.35 ? q / 0.35 : q > 0.8 ? 1 - (q - 0.8) / 0.2 : 1;
    const dyy = (y - ring.cy) / ring.ry;
    const edgeX = Math.sqrt(Math.max(0, 1 - dyy * dyy)) * ring.rx;
    const sp = reacher(len, q > 0.35 && q < 0.8 ? Math.floor(fx.tMs / 180) % 3 : 0);
    const reach = Math.round(len * (out * 0.9 - 0.15));
    const x = fromLeft ? Math.round(ring.cx - edgeX - len + reach) : Math.round(ring.cx + edgeX - reach);
    blitRoles(fx, sp, x, y - (sp.h >> 1), SHADOW_ROLES, { flipX: !fromLeft });
  }
}

/**
 * The darkness has teeth: an upper and a lower jaw along the edge of the light (never a ring), set crooked, the
 * teeth uneven, some missing, a few long fangs; dim bone barely out of the black, in dark gums. They only show
 * where the frame is dark behind them, part and close slowly, and lengthen on the pulse.
 */
export function teethRing(fx: Fx, ring: RingShape, bite: number, count = 46): void {
  const { f } = fx;
  const dimA = pi('bone', 0);
  const dimB = pi('bone', 1);
  const lit = pi('bone', 2);
  const hot = pi('bone', 3);
  const gum = pi('blood', 0);
  const gumL = pi('blood', 1);
  // the jaws gape and close, out of step with each other
  const gape = 0.06 * Math.sin(fx.tMs / 1700);
  for (let jawI = 0; jawI < 2; jawI++) {
    const upper = jawI === 0;
    // each jaw is an arc of the ring, pushed off-centre so the mouth is crooked
    const a0 = upper ? Math.PI * 1.13 : Math.PI * 0.1;
    const a1 = upper ? Math.PI * 1.9 : Math.PI * 0.86;
    const offX = (upper ? -0.07 : 0.09) * ring.rx;
    const squash = 1 + (upper ? gape : -gape);
    const n = Math.round(count * 0.42);
    for (let i = 0; i < n; i++) {
      const slot = rnd(fx, i, jawI, 71);
      // gaps in the row: about a third of the teeth are gone
      if (slot < 0.3) continue;
      const a = a0 + ((i + 0.5 + (rnd(fx, i, jawI, 74) - 0.5) * 0.6) / n) * (a1 - a0);
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      const fang = slot > 0.9;
      const mid = Math.sin(((i + 0.5) / n) * Math.PI);
      const len = (5 + rnd(fx, i, jawI, 72) * 7 + (fang ? 12 : 0)) * (0.5 + 0.7 * mid) * (1 + bite * 0.35) * fx.u;
      const half = (1.8 + rnd(fx, i, jawI, 73) * 2 + (fang ? 1 : 0)) * fx.u;
      const bx = ring.cx + offX + cos * ring.rx;
      const by = ring.cy + sin * ring.ry * squash;
      if (bx < -20 || by < -20 || bx > fx.w + 20 || by > fx.h + 20) continue;
      // only out of real darkness
      if (f.lum(Math.max(0, Math.min(fx.w - 1, bx)), Math.max(0, Math.min(fx.h - 1, by))) > 18) continue;
      // teeth lean: none of them points quite at the middle
      const leanA = a + Math.PI + (rnd(fx, i, jawI, 75) - 0.5) * 0.5;
      const dx = Math.cos(leanA);
      const dy = Math.sin(leanA);
      const tx = -dy;
      const ty = dx;
      const steps = Math.ceil(len);
      for (let k = -Math.ceil(2 * fx.u); k < steps; k++) {
        const t = k / steps;
        const wHere = k < 0 ? half + 1.5 : half * (1 - t * t);
        const px = bx + dx * k;
        const py = by + dy * k;
        for (let s = -Math.ceil(wHere); s <= Math.ceil(wHere); s++) {
          if (Math.abs(s) > wHere) continue;
          const x = Math.round(px + tx * s);
          const y = Math.round(py + ty * s);
          if (!f.inside(x, y)) continue;
          if (k < 0) {
            // the gum the tooth is set in
            f.put(x, y, k === -1 ? gumL : gum);
            continue;
          }
          // lit from the light's side: one flank a step paler, the other lost
          const litSide = s < 0;
          const edge = Math.abs(s) > wHere - 1;
          f.put(x, y, edge ? (litSide ? lit : INK_I) : t > 0.8 && fang ? hot : litSide ? dimB : dimA);
        }
      }
    }
  }
}

/** Mean brightness of the whole frame (0..255), sampled. */
export function meanLum(fx: Fx): number {
  const { f } = fx;
  let sum = 0;
  let n = 0;
  for (let i = 0; i < f.idx.length; i += 37) {
    sum += LUM[f.idx[i]!]!;
    n++;
  }
  return sum / n;
}

export { UP1 };
