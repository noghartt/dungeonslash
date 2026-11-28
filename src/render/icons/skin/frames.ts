// The UI skin's pixel art (DOM-free): 9-slice frames for CSS `border-image`, tiles, bar strips, ghosts, cursors,
// dividers and seals. src/ui/art turns these into data URLs and CSS custom properties (installSkin).
//
// Ornament language (ART_DIRECTION §11): wrought iron (ink edge, steel bevel lit top-left, rivets, rust flecks),
// bone (femur shafts, knuckles, skull corners), burnt parchment, wax seals, tracery. Hover = 1 step lighter +
// a gold[3] inner glow line; pressed = inverted bevel; disabled = stone only.

import type { EquipSlot, Rarity } from '../../../data/ids';
import { PixelBuffer } from '../../pixel/buffer';
import { waxSeal } from '../../pixel/frames';
import { bayer4 } from '../../pixel/dither';
import { noise3 } from '../../pixel/prng';
import { swapRamp } from '../../pixel/post';
import { parseSprite } from '../../pixel/sprite';
import { INK, bl, bn, go, ru, sk, sl, st, te, vi } from '../art/kit';
import { itemArt } from '../art/items';

/** A 9-slice source for CSS border-image: slices (top, right, bottom, left) in source pixels = CSS widths. */
export interface SkinFrame {
  buf: PixelBuffer;
  t: number;
  r: number;
  b: number;
  l: number;
  /** paint the centre (`fill` keyword) */
  fill: boolean;
  repeat: 'repeat' | 'stretch' | 'round';
  /** suggested content padding inside the border, px */
  pad: number;
}

interface BevelOpts {
  /** corner = band thickness region */
  c: number;
  /** tile length of edges and centre */
  T: number;
  /** colours from the outer edge inwards on the lit sides (top, left) */
  lit: readonly number[];
  /** … and on the shadow sides (bottom, right) */
  dark: readonly number[];
  /** centre colour at tile coordinates (periodic in T) */
  fill?: (x: number, y: number) => number;
  /** sides that are open (no band): e.g. tabs have an open bottom */
  open?: { top?: boolean; bottom?: boolean };
}

const mod = (a: number, n: number): number => ((a % n) + n) % n;

/** A bevelled band all round (lit top-left, dark bottom-right) with a periodic fill. */
function bevel(o: BevelOpts): PixelBuffer {
  const { c, T } = o;
  const W = c * 2 + T;
  const H = (o.open?.top ? 0 : c) + T + (o.open?.bottom ? 0 : c);
  const top = o.open?.top ? 0 : c;
  const g = new PixelBuffer(W, H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dTop = o.open?.top ? Infinity : y;
      const dBot = o.open?.bottom ? Infinity : H - 1 - y;
      const dLeft = x;
      const dRight = W - 1 - x;
      const litD = Math.min(dTop, dLeft);
      const darkD = Math.min(dBot, dRight);
      const d = Math.min(litD, darkD);
      if (d < o.lit.length) {
        const lit = litD < darkD || (litD === darkD && x + y < W - 1 + (H - W) / 2);
        const c2 = (lit ? o.lit : o.dark)[d]!;
        if (c2 >>> 24) g.set(x, y, c2);
        continue;
      }
      if (o.fill) {
        const c2 = o.fill(mod(x - c, T), mod(y - top, T));
        if (c2 >>> 24) g.set(x, y, c2);
      }
    }
  }
  return g;
}

function frame(buf: PixelBuffer, c: number, opts: Partial<SkinFrame> = {}): SkinFrame {
  return { buf, t: c, r: c, b: c, l: c, fill: true, repeat: 'repeat', pad: 2, ...opts };
}

/** Rivets on each edge tile (period T) at band depth `d`, plus corner bosses. */
function rivets(g: PixelBuffer, c: number, T: number, d: number, light = sl(7), dark = sl(2)): void {
  const W = g.w;
  const H = g.h;
  const m = c + Math.floor(T / 2);
  for (const [x, y] of [[m, d], [m, H - 1 - d], [d, m], [W - 1 - d, m]] as const) {
    g.set(x, y, x === W - 1 - d || y === H - 1 - d ? sl(5) : light);
    g.set(x + 1 < W ? x + 1 : x, y + 1 < H ? y + 1 : y, dark);
  }
}

const stoneFill = (seed: number, base = 2) => (x: number, y: number): number => (noise3(x, y, seed) < 0.1 ? st(base + 1) : noise3(x + 7, y, seed + 1) < 0.06 ? st(base - 1) : st(base));

// ---- panels -----------------------------------------------------------------------------------------------------

export function panelIron(): SkinFrame {
  const c = 8;
  const T = 16;
  const g = bevel({
    c,
    T,
    lit: [INK, sl(6), sl(5), sl(4), sl(3), INK, st(1)],
    dark: [INK, sl(4), sl(3), sl(2), sl(1), INK, st(3)],
    fill: stoneFill(7),
  });
  // rivets on the band, rust flecks, a hammered stud in each corner
  rivets(g, c, T, 2);
  for (const [x, y] of [[c + 3, 3], [c + 12, g.h - 4], [3, c + 5], [g.w - 4, c + 12]] as const) g.set(x, y, ru(3));
  for (const [x, y] of [[c + 4, 2], [3, c + 11]] as const) g.set(x, y, ru(4));
  const stud = parseSprite(
    `
    oooooooo
    oLLLLLmo
    oLHhLmdo
    oLhRmmdo
    oLLmmmdo
    oLmmmddo
    omdddddo
    oooooooo
    `,
    { o: INK, L: sl(6), H: sl(8), h: sl(7), R: sl(5), m: sl(4), d: sl(2) },
  );
  g.blit(stud, 0, 0);
  g.blit(stud, g.w - 8, 0);
  g.blit(stud, 0, g.h - 8);
  g.blit(stud, g.w - 8, g.h - 8);
  return frame(g, c, { pad: 1 });
}

export function panelStone(): SkinFrame {
  const c = 8;
  const T = 16;
  const g = bevel({
    c,
    T,
    lit: [INK, st(7), st(6), st(6), st(5), INK, st(1)],
    dark: [INK, st(5), st(4), st(4), st(3), INK, st(3)],
    fill: stoneFill(11),
  });
  // mortar joints across the band every 8 px
  for (let i = c; i < c + T; i += 8) {
    for (let d = 1; d <= 4; d++) {
      g.set(i, d, st(3));
      g.set(i + 4, g.h - 1 - d, st(2));
      g.set(d, i + 4, st(3));
      g.set(g.w - 1 - d, i, st(2));
    }
  }
  return frame(g, c, { pad: 1 });
}

export function panelBone(): SkinFrame {
  const c = 9;
  const T = 12;
  const g = bevel({
    c,
    T,
    lit: [0, INK, bn(6), bn(5), bn(5), bn(4), INK, st(1)],
    dark: [0, INK, bn(4), bn(3), bn(3), bn(2), INK, st(2)],
    fill: (x, y) => (noise3(x, y, 9) < 0.05 ? ru(1) : st(1)),
  });
  // knuckled joints: the band bulges 1 px at each tile seam
  for (let i = c; i <= c + T; i += T) {
    for (const k of [i - 1, i]) {
      g.set(k, 0, INK);
      g.set(k, 1, bn(7));
      g.set(k, g.h - 1, INK);
      g.set(k, g.h - 2, bn(5));
      g.set(0, k, INK);
      g.set(1, k, bn(7));
      g.set(g.w - 1, k, INK);
      g.set(g.w - 2, k, bn(5));
    }
  }
  const skull = parseSprite(
    `
    ..oooooo.
    .oBBBBbbo
    oBWBBBbmo
    oBxxBxxmo
    oBxxbxxdo
    obbbnbbdo
    .ommdmmo.
    .omomomo.
    ..ooooo..
    `,
    { o: INK, W: bn(7), B: bn(6), b: bn(5), m: bn(4), d: bn(3), n: st(1), x: st(0) },
  );
  g.blit(skull, 0, 0);
  g.blit(skull, g.w - 9, 0);
  g.blit(skull, 0, g.h - 9);
  g.blit(skull, g.w - 9, g.h - 9);
  return frame(g, c, { pad: 1 });
}

export function panelParchment(): SkinFrame {
  const c = 6;
  const T = 32;
  const W = c * 2 + T;
  const g = new PixelBuffer(W, W);
  const TAU = Math.PI * 2;
  // periodic blotches (seamless in T): soft stains of an old page, Bayer-softened band edges
  const tone = (x: number, y: number): number => {
    const u = mod(x - c, T) / T;
    const v = mod(y - c, T) / T;
    const n = 0.52 + 0.15 * Math.sin(TAU * u + 1.3) * Math.cos(TAU * v * 2 + 0.4) + 0.11 * Math.sin(TAU * (2 * u + v) + 2.1) + 0.07 * Math.cos(TAU * (u - 3 * v));
    const d = n + (bayer4(x, y) - 0.5) * 0.12;
    return d < 0.34 ? bn(4) : d < 0.68 ? bn(5) : bn(6);
  };
  for (let y = 0; y < W; y++) {
    for (let x = 0; x < W; x++) {
      const along = Math.min(x, y) < c ? (y < c ? x : y) : 0;
      const dEdge = Math.min(x, y, W - 1 - x, W - 1 - y);
      const ragged = noise3(mod(along - c, T), Math.min(x, y) < c ? 1 : 2, 31) < 0.4 ? 1 : 0;
      const d = dEdge - ragged;
      let col: number;
      if (d < 0) continue;
      if (d === 0) col = INK;
      else if (d === 1) col = ru(2);
      else if (d === 2) col = bayer4(x, y) < 0.5 ? ru(4) : bn(3);
      else if (d === 3) col = bn(3);
      else col = tone(x, y);
      // corners burn further in
      const corner = Math.min(x, W - 1 - x) + Math.min(y, W - 1 - y);
      if (corner < 5) continue;
      if (corner < 7 && d > 0) col = d === 1 ? INK : ru(2);
      g.set(x, y, col);
    }
  }
  return { buf: g, t: c, r: c, b: c, l: c, fill: true, repeat: 'repeat', pad: 3 };
}

export function panelBlood(): SkinFrame {
  const c = 8;
  const T = 16;
  const g = bevel({
    c,
    T,
    lit: [INK, bl(5), bl(4), bl(3), INK, bl(0)],
    dark: [INK, bl(3), bl(2), bl(1), INK, bl(2)],
    fill: (x, y) => (noise3(x, y, 5) < 0.08 ? bl(2) : bl(1)),
  });
  rivets(g, c, T, 2, bl(6), bl(1));
  // drips running from the top band
  for (const [x, len] of [[c + 4, 3], [c + 11, 2]] as const) for (let j = 0; j < len; j++) g.set(x, 5 + j, j === len - 1 ? bl(5) : bl(3));
  return frame(g, c, { pad: 1 });
}

export function panelDark(): SkinFrame {
  const c = 3;
  const T = 8;
  const g = bevel({ c, T, lit: [INK, st(0), st(1)], dark: [st(4), st(3), st(1)], fill: stoneFill(3, 1) });
  return frame(g, c, { pad: 2 });
}

export function panelPlain(): SkinFrame {
  const c = 2;
  const T = 8;
  const g = bevel({ c, T, lit: [INK, sl(4)], dark: [INK, sl(2)], fill: () => st(2) });
  return frame(g, c, { pad: 2 });
}

// ---- header (title bar with tracery), tooltips, modal --------------------------------------------------------

export function header(): SkinFrame {
  const s = 6;
  const T = 16;
  const W = s * 2 + T;
  const H = T + s;
  const g = new PixelBuffer(W, H);
  // centre: dark stone with a lit upper sliver
  for (let y = 0; y < T; y++) for (let x = 0; x < W; x++) g.set(x, y, y === 0 ? st(4) : y < 3 ? st(3) : st(2));
  // bottom tracery: rail, a row of pointed arches with cusps, ink base
  const frieze = ['55555555', '2.2..2.2', '2..22..2', '2.2..2.2', '.2....2.', 'oooooooo'];
  for (let j = 0; j < s; j++) {
    for (let x = 0; x < W; x++) {
      const ch = frieze[j]![mod(x - s, 8)]!;
      const c = ch === '5' ? sl(5) : ch === '2' ? sl(3) : ch === 'o' ? INK : st(1);
      g.set(x, T + j, c);
    }
  }
  // finials left and right: a slim pinnacle on a column
  for (let y = 0; y < H; y++) {
    for (let i = 0; i < s; i++) {
      const col = i === 0 || i === s - 1 ? INK : i === 1 ? sl(6) : i === s - 2 ? sl(2) : sl(4);
      g.set(i, y, col);
      g.set(W - 1 - i, y, i === 0 ? INK : i === 1 ? sl(5) : i === s - 2 ? sl(1) : sl(3));
    }
  }
  for (const x0 of [0, W - s]) {
    g.set(x0 + 2, T + 2, go(5));
    g.set(x0 + 3, T + 2, go(4));
    g.set(x0 + 2, T + 3, go(3));
    g.set(x0 + 3, T + 3, go(2));
  }
  return { buf: g, t: 0, r: s, b: s, l: s, fill: true, repeat: 'repeat', pad: 1 };
}

const RARITY_LINE: Record<Rarity, number> = { common: bn(4), magic: te(6), rare: go(6), cursed: vi(6), relic: ru(7) };

export function tooltip(rarity?: Rarity): SkinFrame {
  const c = 5;
  const T = 8;
  const line = rarity ? RARITY_LINE[rarity] : go(3);
  const g = bevel({
    c,
    T,
    lit: [INK, sl(4), INK, line, st(0)],
    dark: [INK, sl(2), INK, rarity ? line : go(2), st(0)],
    fill: () => st(0),
  });
  // corner gems (relics get bone knuckles)
  for (const [x, y] of [[1, 1], [g.w - 2, 1], [1, g.h - 2], [g.w - 2, g.h - 2]] as const) {
    g.set(x, y, rarity === 'relic' ? bn(6) : rarity ? line : go(4));
  }
  return frame(g, c, { pad: 1 });
}

export function modal(): SkinFrame {
  const c = 12;
  const T = 16;
  const g = bevel({
    c,
    T,
    lit: [INK, sl(6), sl(5), sl(3), INK, st(3), INK, sl(5), sl(3), INK, st(0), st(1)],
    dark: [INK, sl(4), sl(3), sl(2), INK, st(2), INK, sl(3), sl(2), INK, st(2), st(1)],
    fill: stoneFill(13, 1),
  });
  rivets(g, c, T, 2);
  // gilt studs where the two bands meet the corners
  for (const [x, y] of [[2, 2], [g.w - 3, 2], [2, g.h - 3], [g.w - 3, g.h - 3]] as const) {
    g.set(x, y, go(6));
    g.set(x + (x < 6 ? 1 : -1), y + (y < 6 ? 1 : -1), go(3));
  }
  for (const [x, y] of [[7, 7], [g.w - 8, 7], [7, g.h - 8], [g.w - 8, g.h - 8]] as const) g.set(x, y, sl(7));
  return frame(g, c, { pad: 0 });
}

// ---- buttons, tabs, inputs, wells, bars ------------------------------------------------------------------------

export type ButtonState = 'btn' | 'btn-hover' | 'btn-pressed' | 'btn-disabled' | 'btn-primary' | 'btn-primary-hover' | 'btn-primary-pressed' | 'btn-danger' | 'btn-danger-hover' | 'btn-selected';

const BUTTONS: Record<ButtonState, { lit: number[]; dark: number[]; fill: number; rivet?: number }> = {
  btn: { lit: [INK, sl(5), st(5), st(4)], dark: [INK, sl(2), st(2), st(3)], fill: st(4), rivet: sl(7) },
  'btn-hover': { lit: [INK, sl(6), go(3), st(5)], dark: [INK, sl(3), go(3), st(4)], fill: st(5), rivet: go(6) },
  'btn-pressed': { lit: [INK, sl(2), st(2), st(3)], dark: [INK, sl(4), st(4), st(3)], fill: st(3), rivet: sl(4) },
  'btn-disabled': { lit: [INK, st(4), st(3), st(2)], dark: [INK, st(2), st(2), st(2)], fill: st(2) },
  'btn-primary': { lit: [INK, sl(5), bl(5), bl(4)], dark: [INK, sl(2), bl(2), bl(3)], fill: bl(3), rivet: sl(7) },
  'btn-primary-hover': { lit: [INK, sl(6), go(4), bl(5)], dark: [INK, sl(3), go(3), bl(4)], fill: bl(4), rivet: go(6) },
  'btn-primary-pressed': { lit: [INK, sl(2), bl(1), bl(2)], dark: [INK, sl(4), bl(3), bl(2)], fill: bl(2), rivet: sl(4) },
  'btn-danger': { lit: [INK, bl(5), bl(1), bl(2)], dark: [INK, bl(3), bl(0), bl(1)], fill: bl(1), rivet: bn(6) },
  'btn-danger-hover': { lit: [INK, bl(6), go(3), bl(2)], dark: [INK, bl(4), go(3), bl(2)], fill: bl(2), rivet: bn(7) },
  'btn-selected': { lit: [INK, go(5), go(3), st(5)], dark: [INK, go(3), go(2), st(4)], fill: st(5), rivet: go(7) },
};

export function button(state: ButtonState): SkinFrame {
  const o = BUTTONS[state];
  const c = 4;
  const g = bevel({ c, T: 8, lit: o.lit, dark: o.dark, fill: () => o.fill });
  // corners cut (rounded iron plate) + rivets
  for (const [x, y] of [[0, 0], [g.w - 1, 0], [0, g.h - 1], [g.w - 1, g.h - 1]] as const) g.set(x, y, 0);
  for (const [x, y] of [[1, 1], [g.w - 2, 1], [1, g.h - 2], [g.w - 2, g.h - 2]] as const) g.set(x, y, INK);
  if (o.rivet) {
    g.set(2, 2, o.rivet);
    g.set(g.w - 3, 2, o.rivet);
  }
  return frame(g, c, { pad: 1 });
}

export type TabState = 'tab' | 'tab-hover' | 'tab-active';

export function tab(state: TabState): SkinFrame {
  const look =
    state === 'tab-active'
      ? { lit: [INK, go(4), st(6), st(5)], dark: [INK, sl(3), st(4), st(5)], fill: st(5) }
      : state === 'tab-hover'
        ? { lit: [INK, sl(5), st(5), st(4)], dark: [INK, sl(2), st(3), st(4)], fill: st(4) }
        : { lit: [INK, sl(4), st(4), st(3)], dark: [INK, sl(2), st(2), st(3)], fill: st(3) };
  const c = 4;
  const g = bevel({ c, T: 8, lit: look.lit, dark: look.dark, fill: () => look.fill, open: { bottom: true } });
  g.set(0, 0, 0);
  g.set(g.w - 1, 0, 0);
  g.set(1, 1, INK);
  g.set(g.w - 2, 1, INK);
  return { buf: g, t: c, r: c, b: 0, l: c, fill: true, repeat: 'repeat', pad: 1 };
}

export function input(): SkinFrame {
  const g = bevel({ c: 3, T: 8, lit: [INK, st(0), st(0)], dark: [st(4), st(3), st(0)], fill: () => st(0) });
  return frame(g, 3, { pad: 1 });
}

export function well(): SkinFrame {
  const g = bevel({ c: 3, T: 8, lit: [INK, st(0), st(1)], dark: [st(4), st(3), st(2)], fill: stoneFill(17, 1) });
  return frame(g, 3, { pad: 1 });
}

/** The meter frame: a dark glass vial with iron caps (no fill; the CSS draws back and fill inside). */
export function barFrame(): SkinFrame {
  const c = 2;
  const g = bevel({ c, T: 4, lit: [INK, sl(4)], dark: [INK, sl(2)] });
  g.set(0, 0, 0);
  g.set(g.w - 1, 0, 0);
  g.set(0, g.h - 1, 0);
  g.set(g.w - 1, g.h - 1, 0);
  return { buf: g, t: c, r: c, b: c, l: c, fill: false, repeat: 'stretch', pad: 0 };
}

export type BarKind = 'hp' | 'essence' | 'stress' | 'xp' | 'light' | 'atb';

const BAR_PROFILE: Record<BarKind, { fill: number[]; back: number[]; glint: number }> = {
  hp: { fill: [bl(6), bl(5), bl(5), bl(4), bl(4), bl(3), bl(2)], back: [bl(1), bl(0), bl(0), bl(0), bl(0), bl(1), bl(1)], glint: bl(7) },
  essence: { fill: [te(6), te(5), te(5), te(4), te(4), te(3), te(2)], back: [te(1), te(0), te(0), te(0), te(0), te(1), te(1)], glint: te(7) },
  stress: { fill: [vi(6), vi(5), vi(5), vi(4), vi(4), vi(3), vi(2)], back: [vi(1), vi(0), vi(0), vi(0), vi(0), vi(1), vi(1)], glint: vi(6) },
  xp: { fill: [go(6), go(5), go(5), go(4), go(4), go(3), go(2)], back: [go(1), go(0), go(0), go(0), go(0), go(1), go(1)], glint: go(7) },
  light: { fill: [go(7), go(6), go(5), go(5), go(4), go(3), ru(3)], back: [ru(1), ru(0), ru(0), ru(0), ru(0), ru(1), ru(1)], glint: go(7) },
  atb: { fill: [bn(6), bn(5), bn(5), bn(4), bn(4), bn(3), bn(2)], back: [st(2), st(1), st(1), st(1), st(1), st(2), st(2)], glint: bn(7) },
};

/** An 8 px wide horizontal tile of a bar's fill or back at a given height (4, 7, 9). */
export function barStrip(kind: BarKind, part: 'fill' | 'back', h: number): PixelBuffer {
  const p = BAR_PROFILE[kind];
  const prof = part === 'fill' ? p.fill : p.back;
  const g = new PixelBuffer(8, h);
  for (let y = 0; y < h; y++) {
    const i = Math.min(prof.length - 1, Math.floor((y * prof.length) / h));
    for (let x = 0; x < 8; x++) g.set(x, y, prof[i]!);
  }
  if (part === 'fill' && h > 3) {
    g.set(2, 1, p.glint);
    g.set(3, 1, p.glint);
    if (kind === 'hp' || kind === 'light') g.set(6, h - 2, prof[prof.length - 1]!);
  }
  return g;
}

/** Threshold notch for the stress bar (100 / 200): an ink-flanked bone line with a cap. */
export function barNotch(h = 9): PixelBuffer {
  const g = new PixelBuffer(3, h + 2);
  for (let y = 0; y < h + 2; y++) {
    g.set(0, y, INK);
    g.set(1, y, y === 0 || y === h + 1 ? bn(7) : bn(5));
    g.set(2, y, INK);
  }
  return g;
}

/** 100×7 light meter scale: the five bands (pitch-black 0, dark 1–25, shadowy 26–50, dim 51–75, radiant 76–100). */
export function lightBands(): PixelBuffer {
  const g = new PixelBuffer(100, 7);
  for (let x = 0; x < 100; x++) {
    const band = x < 1 ? 0 : x < 26 ? 1 : x < 51 ? 2 : x < 76 ? 3 : 4;
    const col = [INK, st(1), st(2), ru(1), go(1)][band]!;
    for (let y = 0; y < 7; y++) g.set(x, y, col);
    if (x === 1 || x === 26 || x === 51 || x === 76) for (let y = 0; y < 7; y++) g.set(x, y, y === 0 || y === 6 ? bn(6) : bn(3));
  }
  return g;
}

// ---- inventory cells, equipment plates, ghosts ------------------------------------------------------------------

export type CellState = 'cell' | 'cell-hover' | 'cell-valid' | 'cell-invalid' | 'cell-occupied';

/** One 24×24 grid cell (tile it as the grid background): a recessed socket with an iron rivet in each corner. */
export function cell(state: CellState): PixelBuffer {
  const look = {
    cell: { fill: st(1), hi: st(3), lo: INK, line: 0 },
    'cell-hover': { fill: st(2), hi: st(4), lo: INK, line: go(3) },
    'cell-valid': { fill: sk(1), hi: sk(3), lo: INK, line: sk(5) },
    'cell-invalid': { fill: bl(1), hi: bl(3), lo: INK, line: bl(5) },
    'cell-occupied': { fill: st(2), hi: st(3), lo: INK, line: 0 },
  }[state];
  const g = new PixelBuffer(24, 24);
  for (let y = 0; y < 24; y++) {
    for (let x = 0; x < 24; x++) {
      let c = look.fill;
      if (x === 0 || y === 0) c = look.lo;
      else if (x === 23 || y === 23) c = look.hi;
      else if (look.line && (x === 1 || y === 1 || x === 22 || y === 22)) c = look.line;
      else if ((x === 1 || y === 1) && state !== 'cell-occupied') c = st(0);
      else if (state === 'cell' && noise3(x, y, 21) < 0.04) c = st(2);
      g.set(x, y, c);
    }
  }
  for (const [x, y] of [[2, 2], [21, 2], [2, 21], [21, 21]] as const) g.set(x, y, look.line ? look.line : sl(2));
  return g;
}

export type SlotState = 'slot' | 'slot-hover' | 'slot-valid' | 'slot-invalid' | 'slot-blocked';

export function slot(state: SlotState): SkinFrame {
  const inner = { slot: INK, 'slot-hover': go(3), 'slot-valid': sk(5), 'slot-invalid': bl(5), 'slot-blocked': INK }[state];
  const blocked = state === 'slot-blocked';
  const c = 5;
  const T = 8;
  const g = bevel({
    c,
    T,
    lit: blocked ? [INK, st(4), st(3), INK, st(0)] : [INK, sl(5), sl(4), inner, st(0)],
    dark: blocked ? [INK, st(3), st(2), INK, st(1)] : [INK, sl(3), sl(2), inner, st(2)],
    fill: blocked ? (x, y) => ((x + y) % 4 === 0 ? st(2) : st(0)) : stoneFill(23, 1),
  });
  for (const [x, y] of [[1, 1], [g.w - 2, 1], [1, g.h - 2], [g.w - 2, g.h - 2]] as const) g.set(x, y, blocked ? st(4) : sl(7));
  return frame(g, c, { pad: 0 });
}

export type GhostId = EquipSlot | 'scroll' | 'prosthetic-arm' | 'prosthetic-leg' | 'prosthetic-eye' | 'belt-slot';

/** Which item art lends its silhouette to each empty slot, and at which reduction. */
const GHOST_SOURCE: Record<GhostId, [string, 1 | 2]> = {
  head: ['iron_sallet', 2],
  chest: ['plate_cuirass', 2],
  hands: ['plate_gauntlets', 2],
  legs: ['plate_greaves', 2],
  feet: ['worn_boots', 2],
  neck: ['rosary', 2],
  medallion: ['medallion_of_saints', 2],
  ring1: ['iron_band', 2],
  ring2: ['signet_ring', 2],
  mainHand: ['rusted_shortsword', 1],
  offHand: ['kite_shield', 2],
  belt: ['leather_belt', 2],
  backpack: ['satchel', 2],
  pouch: ['reliquary_pouch', 2],
  scroll: ['scroll_pyre', 2],
  'prosthetic-arm': ['hook_hand', 2],
  'prosthetic-leg': ['peg_leg', 2],
  'prosthetic-eye': ['glass_eye', 2],
  'belt-slot': ['blood_vial', 2],
};

/**
 * An empty slot's ghost: the silhouette of a typical item, carved into the plate (stone, lit lower edge, dark
 * upper edge), so the doll reads as "helmet goes here" without colour noise.
 */
export function ghost(id: GhostId): PixelBuffer {
  const [base, k] = GHOST_SOURCE[id];
  const art = itemArt(base);
  const b = art.bounds();
  if (!b) return new PixelBuffer(4, 4);
  const w = Math.ceil(b.w / k);
  const h = Math.ceil(b.h / k);
  const on = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let n = 0;
      for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) if (art.get(b.x + x * k + i, b.y + y * k + j) >>> 24) n++;
      on[y * w + x] = n * 2 >= k * k ? 1 : 0;
    }
  }
  const g = new PixelBuffer(w + 2, h + 2);
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && on[y * w + x] === 1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!at(x, y)) continue;
      const c = !at(x, y - 1) || !at(x - 1, y) ? st(2) : !at(x, y + 1) || !at(x + 1, y) ? st(5) : st(3);
      g.set(x + 1, y + 1, c);
    }
  }
  return g;
}

// ---- scrollbar, dividers, ornaments, seals -----------------------------------------------------------------------

export function scrollThumb(): PixelBuffer {
  const g = new PixelBuffer(4, 8);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 4; x++) g.set(x, y, x === 0 ? sl(6) : x === 3 ? sl(2) : y % 4 === 0 ? sl(3) : sl(4));
  g.set(1, 2, sl(7));
  return g;
}

export function scrollTrack(): PixelBuffer {
  const g = new PixelBuffer(4, 8);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 4; x++) g.set(x, y, x === 0 ? INK : x === 3 ? st(2) : st(0));
  return g;
}

/** A 16×5 tracery divider tile (repeat-x) and its 7×7 end cap. */
export function dividerTile(mat: 'iron' | 'bone' = 'iron'): PixelBuffer {
  const r = mat === 'iron' ? sl : bn;
  const rows = ['................', '.......o........', '......oLo.......', 'LLLLLLLmLLLLLLLL', 'ddddddoddddddddd'];
  const g = new PixelBuffer(16, 5);
  rows.forEach((row, y) => {
    for (let x = 0; x < 16; x++) {
      const ch = row[x];
      if (ch === 'L') g.set(x, y, r(mat === 'iron' ? 5 : 5));
      else if (ch === 'd') g.set(x, y, r(2));
      else if (ch === 'm') g.set(x, y, r(7));
      else if (ch === 'o') g.set(x, y, INK);
    }
  });
  return g;
}

export function dividerCap(mat: 'iron' | 'bone' = 'iron'): PixelBuffer {
  const r = mat === 'iron' ? sl : bn;
  return parseSprite(
    `
    ...o...
    ..oLo..
    .oLmdo.
    oLmRmdo
    .odmdo.
    ..odo..
    ...o...
    `,
    { o: INK, L: r(6), m: r(4), d: r(2), R: mat === 'iron' ? go(6) : bn(7) },
  );
}

/** A 9×9 gothic corner ornament (top-left; mirror for the others). */
export function cornerOrnament(): PixelBuffer {
  return parseSprite(
    `
    ooooooo..
    oLLLLmdo.
    oLRmmdo..
    oLmo.o...
    oLdo.....
    omo......
    odo......
    oo.......
    .........
    `,
    { o: INK, L: sl(6), R: go(6), m: sl(4), d: sl(2) },
  );
}

/** Wax seal per rarity (common = bone wax, magic teal, rare gold, cursed violet, relic copper) or the blood seal. */
export function seal(rarity?: Rarity): PixelBuffer {
  const base = waxSeal().clone();
  if (!rarity) return base;
  const to = { common: 'bone', magic: 'teal', rare: 'gold', cursed: 'violet', relic: 'rust' } as const;
  return swapRamp(base, 'blood', to[rarity], rarity === 'common' ? -1 : 0);
}

// ---- cursors ------------------------------------------------------------------------------------------------

export type CursorId = 'default' | 'pointer' | 'grab' | 'grabbing' | 'forbidden' | 'text';

const CURSORS: Record<CursorId, { rows: string; hot: [number, number] }> = {
  default: {
    hot: [0, 0],
    rows: `
      o..........
      oo.........
      oWo........
      oWBo.......
      oWBBo......
      oWBBbo.....
      oWBBbbo....
      oWBBbbbo...
      oWBbbooo...
      oWbobo.....
      oo.obo.....
      o...oo.....`,
  },
  pointer: {
    hot: [3, 0],
    rows: `
      ..oo.......
      .oWbo......
      .oWbo......
      .oWbooo....
      .oWbWbooo..
      ooWbWbWbo..
      oWoWbWbWbo.
      oWWbbbbbbo.
      .oWbbbbbbo.
      .oWbbbbbo..
      ..obbbbbo..
      ..ossssso..`,
  },
  grab: {
    hot: [5, 5],
    rows: `
      ...o.o.o...
      ..oWoWoWo..
      .ooWbWbWbo.
      oWoWbWbWbo.
      oWbWbbbbbo.
      .oWbbbbbbo.
      .oWbbbbbo..
      ..obbbbbo..
      ..ossssso..`,
  },
  grabbing: {
    hot: [5, 4],
    rows: `
      ...ooooo...
      ..oWbWbWo..
      .ooWbWbWbo.
      oWbbbbbbbo.
      oWbbbbbbbo.
      .oWbbbbbo..
      ..obbbbbo..
      ..ossssso..`,
  },
  forbidden: {
    hot: [5, 5],
    rows: `
      ...ooooo...
      ..oRRRRRo..
      .oRRoooRRo.
      oRRRRo.oRRo
      oRoRRRo.oRo
      oRo.oRRRoRo
      oRo..oRRRRo
      .oRRo.oRRo.
      ..oRRRRRo..
      ...ooooo...`,
  },
  text: {
    hot: [3, 5],
    rows: `
      ooo.ooo
      oWWoWWo
      .ooWoo.
      ..oWo..
      ..oWo..
      ..oWo..
      ..oWo..
      .ooWoo.
      oWWoWWo
      ooo.ooo`,
  },
};

/** A cursor image at an integer scale (nearest neighbour) and its hotspot. */
export function cursor(id: CursorId, scale = 1): { buf: PixelBuffer; hot: [number, number] } {
  const c = CURSORS[id];
  const src = parseSprite(c.rows, { o: INK, W: bn(7), B: bn(6), b: bn(5), s: sl(4), R: bl(6) });
  const k = Math.max(1, Math.round(scale));
  const g = new PixelBuffer(src.w * k, src.h * k);
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) g.set(x, y, src.get(Math.floor(x / k), Math.floor(y / k)));
  return { buf: g, hot: [c.hot[0] * k, c.hot[1] * k] };
}

export const CURSOR_IDS = Object.keys(CURSORS) as CursorId[];
export const GHOST_IDS = Object.keys(GHOST_SOURCE) as GhostId[];
export const BUTTON_STATES = Object.keys(BUTTONS) as ButtonState[];
