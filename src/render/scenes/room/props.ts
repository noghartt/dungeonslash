/**
 * The room's main prop, drawn in code at the battle staging's detail scale (hero 90 px): chests (closed, open,
 * locked, a mimic), curios (coffin, altar, bookshelf, corpse pile, reliquary), shrines, the rest-site fire, the
 * peddler, traps, the rope ladder and event props picked by `EventDef.art`. Lit from the upper left, 1 px ink
 * outline, palette colours only. Flames are returned as spots the scene draws AFTER lighting (emissive).
 *
 * Adapter seam: if art-env ships props, `propFor` is the one function to point at them.
 */
import type { RoomState } from '../../../sim/types';
import { PixelBuffer } from '../../pixel/buffer';
import { bayer4 } from '../../pixel/dither';
import { LIGHT } from '../../pixel/light';
import type { Light } from '../../pixel/light';
import { INK, PAL } from '../../pixel/palette';
import { outline } from '../../pixel/post';
import { noise3, prng } from '../../pixel/prng';

const S = PAL.stone;
const B = PAL.bone;
const R = PAL.rust;
const G = PAL.gold;
const BL = PAL.blood;
const ST = PAL.steel;
const V = PAL.violet;
const F = PAL.flesh;
const T = PAL.teal;

export interface Flame {
  /** flame base relative to the prop's anchor */
  dx: number;
  dy: number;
  size: number;
}

export interface PropArt {
  buf: PixelBuffer;
  /** the anchor (bottom centre, on the floor) inside buf */
  ax: number;
  ay: number;
  flames: Flame[];
  /** light sources relative to the anchor */
  lights: { dx: number; dy: number; radius: number; color: readonly [number, number, number]; intensity: number; squash?: number }[];
  /** colours drawn unlit (eyes, glass, embers) */
  glow: number[];
  /** hangs from the ceiling: drawn at y = 0, not on the floor */
  hanging?: boolean;
}

function art(w: number, h: number, draw: (g: PixelBuffer) => void, extra: Partial<PropArt> = {}): PropArt {
  const g = new PixelBuffer(w + 2, h + 2);
  const inner = new PixelBuffer(w, h);
  draw(inner);
  g.blit(inner, 1, 1);
  outline(g);
  return { buf: g, ax: Math.floor((w + 2) / 2), ay: h, flames: [], lights: [], glow: [], ...extra };
}

/** A box with a lit top face and a lit left face (light from the upper left). */
function box(g: PixelBuffer, x: number, y: number, w: number, h: number, ramp: readonly number[], base: number): void {
  g.fillRect(x, y, w, h, ramp[base]!);
  g.hline(x, x + w - 1, y, ramp[Math.min(ramp.length - 1, base + 2)]!);
  g.vline(x, y, y + h - 1, ramp[Math.min(ramp.length - 1, base + 1)]!);
  g.vline(x + w - 1, y + 1, y + h - 1, ramp[Math.max(0, base - 1)]!);
  g.hline(x + 1, x + w - 1, y + h - 1, ramp[Math.max(0, base - 2)]!);
}

/** Wood planks running horizontally with grain. */
function planks(g: PixelBuffer, x: number, y: number, w: number, h: number, seed: number, base = 3): void {
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const seam = (j + 1) % 6 === 0;
      const n = noise3(Math.floor((x + i) / 5), y + j, seed);
      let c = n < 0.3 ? R[base - 1]! : n > 0.85 ? R[base + 1]! : R[base]!;
      if (seam) c = R[base - 2]!;
      if (i === 0) c = R[base + 1]!;
      g.set(x + i, y + j, c);
    }
  }
}

function ironBand(g: PixelBuffer, x: number, y: number, w: number): void {
  g.hline(x, x + w - 1, y, ST[4]!);
  g.hline(x, x + w - 1, y + 1, ST[2]!);
  for (let i = 3; i < w - 2; i += 8) g.set(x + i, y, ST[6]!);
}

// ---- chests -------------------------------------------------------------------------------------------------

type ChestState = 'closed' | 'locked' | 'open' | 'mimic' | 'mimicOpen';

function chest(st: ChestState): PropArt {
  const w = 54;
  const h = st === 'open' || st === 'mimicOpen' ? 46 : 36;
  return art(w, h, (g) => {
    const base = h - 22;
    // body
    planks(g, 2, base, w - 4, 21, 5, 3);
    ironBand(g, 2, base + 3, w - 4);
    ironBand(g, 2, base + 15, w - 4);
    g.vline(6, base, base + 20, ST[3]!);
    g.vline(w - 7, base, base + 20, ST[2]!);
    // floor shadow edge
    g.hline(2, w - 3, h - 1, R[0]!);
    if (st === 'open') {
      // lid thrown back, gold glinting inside
      planks(g, 4, 2, w - 8, 12, 9, 2);
      ironBand(g, 4, 5, w - 8);
      g.fillRect(4, base - 3, w - 8, 4, R[1]!);
      for (let i = 0; i < 18; i++) {
        const rx = 7 + ((i * 7) % (w - 16));
        g.set(rx, base - 2 + (i % 2), i % 3 === 0 ? G[6]! : G[4]!);
      }
      g.fillRect(4, base - 1, w - 8, 2, S[1]!);
    } else if (st === 'mimicOpen') {
      // the lid gapes: teeth top and bottom, a tongue lolls out
      planks(g, 2, 0, w - 4, 14, 9, 3);
      ironBand(g, 2, 3, w - 4);
      g.fillRect(4, 14, w - 8, base - 14, BL[1]!);
      for (let i = 4; i < w - 5; i += 4) {
        g.fillPolygon([[i, 14], [i + 3, 14], [i + 1, 19]], B[6]!);
        g.fillPolygon([[i + 1, base], [i + 4, base], [i + 2, base - 5]], B[5]!);
      }
      g.fillEllipse(w / 2 - 6, base - 4, 14, 8, BL[4]!);
      g.fillRect(w / 2 - 4, base, 8, 9, BL[4]!);
      g.vline(w / 2, base, base + 8, BL[2]!);
      g.set(12, 9, T[7]!);
      g.set(w - 13, 9, T[7]!);
    } else {
      // closed lid: a rounded top
      g.fillRect(2, base - 9, w - 4, 9, R[3]!);
      g.hline(4, w - 5, base - 10, R[4]!);
      g.hline(2, w - 3, base - 9, R[5]!);
      ironBand(g, 2, base - 5, w - 4);
      g.hline(2, w - 3, base - 1, R[1]!);
      // lock plate
      g.fillRect(w / 2 - 3, base - 4, 7, 8, ST[5]!);
      g.set(w / 2, base, INK);
      g.set(w / 2, base + 1, INK);
      if (st === 'locked') {
        g.fillRect(w / 2 - 4, base + 2, 9, 7, ST[4]!);
        g.strokeRect(w / 2 - 3, base - 2, 7, 5, ST[3]!);
        g.set(w / 2, base + 4, INK);
      }
      if (st === 'mimic') {
        // a sliver of teeth in the seam and a cold eye: PER saw it
        for (let i = 6; i < w - 6; i += 3) g.set(i, base - 1, B[6]!);
        g.set(9, base - 6, T[7]!);
      }
    }
  }, { glow: st === 'mimic' || st === 'mimicOpen' ? [T[7]!] : [] });
}

// ---- curios -------------------------------------------------------------------------------------------------

function coffin(open: boolean): PropArt {
  const w = 76;
  const h = open ? 36 : 26;
  return art(w, h, (g) => {
    const y0 = h - 18;
    // the coffin lies on the floor, seen from the side: a long hexagon
    g.fillPolygon([[2, y0 + 6], [14, y0], [w - 6, y0 + 2], [w - 2, y0 + 8], [w - 6, y0 + 17], [14, y0 + 17]], R[2]!);
    for (let x = 4; x < w - 4; x++) if (noise3(x, 1, 3) < 0.2) g.vline(x, y0 + 4, y0 + 15, R[1]!);
    g.line(14, y0, w - 6, y0 + 2, R[4]!);
    g.line(2, y0 + 6, 14, y0, R[3]!);
    g.hline(14, w - 6, y0 + 9, R[1]!);
    if (open) {
      // the lid slid aside, leaning; a skeletal hand over the rim
      g.fillPolygon([[8, 2], [w - 20, 0], [w - 16, 6], [12, 8]], R[3]!);
      g.line(8, 2, w - 20, 0, R[5]!);
      g.fillRect(22, y0 - 1, 30, 3, S[0]!);
      for (let i = 0; i < 4; i++) g.vline(30 + i * 2, y0 - 4, y0, B[5]!);
      g.hline(29, 37, y0 - 1, B[4]!);
    } else {
      // a bone cross nailed on the lid
      g.hline(28, 48, y0 + 4, B[4]!);
      g.vline(36, y0 + 1, y0 + 8, B[5]!);
    }
  });
}

function altar(kind: 'altar' | 'idol' | 'bone' | 'blood'): PropArt {
  const w = 60;
  const h = 58;
  const flames: Flame[] = [];
  const a = art(w, h, (g) => {
    const top = h - 26;
    // stone block with a cloth runner
    box(g, 2, top, w - 4, 25, S, 5);
    for (let y = top + 4; y < h - 1; y += 7) g.hline(3, w - 4, y, S[4]!);
    g.fillRect(16, top, w - 32, 18, BL[3]!);
    g.hline(16, w - 17, top, BL[5]!);
    for (let x = 16; x < w - 16; x += 2) g.set(x, top + 18, BL[2]!);
    if (kind === 'idol') {
      // a squat black idol with a gold eye
      g.fillPolygon([[w / 2 - 8, top], [w / 2 + 8, top], [w / 2 + 6, top - 20], [w / 2 - 6, top - 20]], S[2]!);
      g.fillCircle(w / 2, top - 22, 6, S[3]!);
      g.vline(w / 2 - 6, top - 20, top - 1, S[4]!);
      g.set(w / 2, top - 22, G[6]!);
      g.set(w / 2 + 1, top - 22, G[5]!);
    } else if (kind === 'bone') {
      // a pyramid of skulls
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c <= r; c++) {
          const sx = w / 2 - r * 5 + c * 10;
          const sy = top - 22 + r * 7;
          g.fillCircle(sx, sy, 4, B[4]!);
          g.set(sx - 2, sy, INK);
          g.set(sx + 1, sy, INK);
          g.set(sx - 1, sy - 2, B[6]!);
        }
      }
    } else if (kind === 'blood') {
      // a bowl brimming with blood, drips down the stone
      g.fillEllipse(w / 2 - 10, top - 7, 20, 7, S[6]!);
      g.fillEllipse(w / 2 - 8, top - 7, 16, 3, BL[4]!);
      g.set(w / 2 - 3, top - 6, BL[7]!);
      for (const x of [20, 27, 41]) g.vline(x, top, top + 6 + (x % 5), BL[3]!);
    } else {
      // a reliquary book and a dagger
      g.fillRect(w / 2 - 9, top - 4, 18, 4, B[4]!);
      g.vline(w / 2, top - 4, top - 1, R[2]!);
      g.line(w / 2 + 10, top - 1, w / 2 + 16, top - 7, ST[6]!);
    }
    // candles at both ends
    for (const cx of [7, w - 9]) {
      g.fillRect(cx, top - 9, 3, 9, B[5]!);
      g.vline(cx, top - 9, top - 1, B[6]!);
      g.set(cx + 1, top - 10, INK);
      flames.push({ dx: cx + 2 - Math.floor((w + 2) / 2), dy: -(h - (top - 10)) - 1, size: 1 });
    }
  });
  a.flames = flames;
  a.lights = flames.map((f) => ({ dx: f.dx, dy: f.dy - 2, radius: 46, color: LIGHT.candle, intensity: 0.55 }));
  if (kind === 'idol') a.glow = [G[6]!, G[5]!];
  return a;
}

function bookshelf(): PropArt {
  return art(46, 76, (g) => {
    box(g, 0, 0, 46, 76, R, 2);
    g.fillRect(3, 3, 40, 70, R[0]!);
    const rng = prng(31);
    for (let shelf = 0; shelf < 4; shelf++) {
      const y = 3 + shelf * 18;
      g.fillRect(2, y + 16, 42, 2, R[3]!);
      let x = 4;
      while (x < 41) {
        const bw = rng.int(2, 4);
        const bh = rng.int(9, 15);
        if (rng.chance(0.12)) {
          x += bw + 1;
          continue;
        }
        const ramp = rng.pick([BL, R, V, S, PAL.sick]);
        g.fillRect(x, y + 16 - bh, bw, bh, ramp[3]!);
        g.vline(x, y + 16 - bh, y + 15, ramp[4]!);
        g.set(x + Math.floor(bw / 2), y + 18 - bh, G[3]!);
        x += bw;
      }
    }
    // cobweb in the corner
    for (let i = 0; i < 8; i++) g.set(42 - i, 3 + i, S[7]!);
  });
}

function corpsePile(): PropArt {
  return art(70, 32, (g) => {
    // shrouds, a limp arm, a face turned up, flies of blood
    g.fillEllipse(2, 12, 66, 20, S[4]!);
    g.fillEllipse(8, 8, 30, 14, S[5]!);
    g.fillEllipse(34, 6, 30, 16, R[2]!);
    g.fillEllipse(36, 7, 24, 8, R[3]!);
    g.fillCircle(22, 10, 5, F[2]!);
    g.set(20, 9, INK);
    g.set(23, 9, INK);
    g.hline(20, 23, 12, F[0]!);
    g.line(44, 14, 58, 26, F[3]!);
    g.line(45, 14, 59, 26, F[2]!);
    g.fillRect(56, 25, 4, 3, F[3]!);
    g.fillEllipse(10, 25, 40, 7, BL[2]!);
    g.fillEllipse(16, 26, 22, 4, BL[3]!);
    g.set(20, 27, BL[6]!);
  });
}

function reliquary(): PropArt {
  return art(34, 56, (g) => {
    // a pedestal and a gilt box with a glass front: a finger bone inside
    box(g, 8, 30, 18, 26, S, 5);
    g.fillRect(4, 28, 26, 3, S[6]!);
    box(g, 4, 8, 26, 20, G, 3);
    g.fillRect(8, 12, 18, 12, T[2]!);
    g.vline(16, 14, 22, B[6]!);
    g.vline(17, 14, 22, B[4]!);
    g.fillPolygon([[4, 8], [17, 0], [30, 8]], G[2]!);
    g.line(4, 8, 17, 0, G[4]!);
    g.set(17, 1, G[6]!);
  }, { glow: [] });
}

// ---- rest, peddler, traps, ladder -----------------------------------------------------------------------------

function campfire(lit: boolean): PropArt {
  const a = art(46, 18, (g) => {
    // a ring of stones and crossed logs
    for (let i = 0; i < 9; i++) {
      const x = 3 + i * 5;
      g.fillEllipse(x, 10 + (i % 2), 6, 6, S[5 + (i % 2)]!);
    }
    g.line(10, 13, 34, 6, R[3]!);
    g.line(10, 14, 34, 7, R[2]!);
    g.line(12, 6, 36, 13, R[4]!);
    g.line(12, 7, 36, 14, R[2]!);
    if (lit) {
      g.fillEllipse(16, 8, 14, 5, G[2]!);
      g.set(20, 10, G[5]!);
      g.set(25, 9, G[5]!);
    } else {
      g.fillEllipse(17, 9, 12, 4, S[2]!);
      g.set(22, 10, G[3]!);
    }
  });
  if (lit) {
    a.flames = [
      { dx: -1, dy: -9, size: 3 },
      { dx: -5, dy: -8, size: 2 },
      { dx: 4, dy: -8, size: 2 },
    ];
    a.lights = [
      { dx: 0, dy: -14, radius: 150, color: LIGHT.torch, intensity: 0.85 },
      { dx: 0, dy: 0, radius: 120, color: LIGHT.torch, intensity: 0.7, squash: 0.32 },
    ];
  } else {
    a.lights = [{ dx: 0, dy: -4, radius: 26, color: LIGHT.blood, intensity: 0.4 }];
    a.glow = [G[3]!];
  }
  return a;
}

function peddler(): PropArt {
  const a = art(66, 64, (g) => {
    // the stained cloth with wares
    g.fillPolygon([[0, 60], [10, 52], [64, 52], [66, 63], [0, 63]], BL[2]!);
    g.hline(10, 63, 52, BL[4]!);
    const wares: [number, number, number][] = [[14, 56, 0], [22, 55, 1], [30, 57, 2], [52, 56, 3], [58, 57, 1]];
    for (const [x, y, k] of wares) {
      if (k === 0) g.fillRect(x, y - 4, 3, 5, PAL.sick[5]!);
      if (k === 1) g.fillRect(x, y - 2, 5, 3, B[5]!);
      if (k === 2) g.fillCircle(x, y - 2, 2, BL[5]!);
      if (k === 3) g.line(x - 4, y, x + 3, y - 3, ST[6]!);
    }
    // the hunched figure under a heavy hooded cloak
    g.fillPolygon([[28, 54], [32, 22], [40, 14], [50, 16], [56, 28], [58, 54]], S[3]!);
    g.fillPolygon([[32, 22], [40, 14], [44, 16], [38, 30], [33, 54], [28, 54]], S[4]!);
    g.fillEllipse(38, 14, 14, 13, S[3]!);
    g.fillEllipse(40, 17, 9, 8, S[0]!);
    // two pinpoint eyes and a long nose
    g.set(42, 20, G[5]!);
    g.set(45, 20, G[5]!);
    g.vline(44, 21, 24, F[2]!);
    // a skeletal hand out to the wares
    g.line(36, 40, 26, 46, F[3]!);
    g.hline(23, 26, 47, F[3]!);
    // the shuttered lantern on a pole
    g.vline(60, 8, 54, R[2]!);
    g.hline(56, 61, 8, R[3]!);
    g.fillRect(55, 10, 6, 8, ST[3]!);
    g.fillRect(56, 12, 4, 4, G[5]!);
    g.set(57, 13, G[7]!);
    // a sack
    g.fillEllipse(8, 40, 16, 16, R[3]!);
    g.fillEllipse(10, 41, 10, 10, R[4]!);
    g.hline(13, 18, 41, R[1]!);
  });
  a.glow = [G[5]!, G[7]!];
  a.lights = [{ dx: 25, dy: -50, radius: 90, color: LIGHT.lantern, intensity: 0.7 }];
  return a;
}

function trap(kind: string, sprung: boolean, detected: boolean): PropArt {
  if (kind === 'trap_pendulum') {
    const a = art(40, 150, (g) => {
      g.vline(20, 0, 128, ST[3]!);
      g.vline(21, 0, 128, ST[2]!);
      g.fillPolygon([[2, 128], [38, 128], [20, 148]], ST[5]!);
      g.line(2, 128, 20, 148, ST[7]!);
      g.hline(2, 38, 128, ST[3]!);
      if (sprung) for (const x of [10, 14, 22]) g.vline(x, 132, 140, BL[4]!);
    });
    a.hanging = true;
    return a;
  }
  return art(72, 20, (g) => {
    // a plate of floor stones with spikes; detected traps show the seams chalked
    g.fillRect(0, 12, 72, 8, S[4]!);
    g.hline(0, 71, 12, S[6]!);
    for (let x = 0; x < 72; x += 12) g.vline(x, 12, 19, S[2]!);
    if (detected && !sprung) for (let x = 0; x < 72; x += 2) g.set(x, 11, B[6]!);
    if (sprung) {
      for (let i = 0; i < 9; i++) {
        const x = 4 + i * 8;
        g.fillPolygon([[x, 12], [x + 5, 12], [x + 2, 0 + (i % 3)]], ST[5]!);
        g.vline(x + 1, 3 + (i % 3), 11, ST[7]!);
        if (i % 3 === 1) {
          g.vline(x + 2, 1 + (i % 3), 6, BL[4]!);
          g.set(x + 2, 13, BL[5]!);
        }
      }
      g.fillEllipse(20, 14, 26, 5, BL[3]!);
    } else {
      for (let i = 0; i < 9; i++) g.set(6 + i * 8, 13, S[1]!);
    }
  });
}

function ladder(): PropArt {
  const a = art(30, 262, (g) => {
    for (let y = 0; y < 262; y++) {
      const sway = Math.round(Math.sin(y / 30) * 1);
      g.set(4 + sway, y, R[4]!);
      g.set(5 + sway, y, R[3]!);
      g.set(24 + sway, y, R[3]!);
      g.set(25 + sway, y, R[2]!);
      if (y % 14 === 8) g.hline(5 + sway, 24 + sway, y, R[4]!);
      if (y % 14 === 9) g.hline(5 + sway, 24 + sway, y, R[2]!);
    }
  });
  a.hanging = true;
  // the daylight-less grey of the surface far above
  a.lights = [{ dx: 0, dy: -250, radius: 180, color: LIGHT.moon, intensity: 0.6, squash: 2.2 }];
  return a;
}

// ---- event props ----------------------------------------------------------------------------------------------

function statue(weeping: boolean): PropArt {
  return art(40, 96, (g) => {
    box(g, 4, 76, 32, 20, S, 5);
    // a hooded saint, hands together
    g.fillPolygon([[10, 76], [12, 30], [20, 16], [28, 30], [30, 76]], S[6]!);
    g.fillPolygon([[10, 76], [12, 30], [20, 16], [20, 76]], S[7]!);
    g.fillEllipse(14, 14, 12, 14, S[6]!);
    g.fillEllipse(16, 18, 8, 9, S[3]!);
    g.fillRect(17, 40, 6, 8, S[8]!);
    for (let y = 30; y < 76; y += 6) g.set(14 + (y % 4), y, S[5]!);
    if (weeping) {
      g.vline(18, 22, 34, BL[4]!);
      g.vline(22, 22, 30, BL[4]!);
      g.set(18, 35, BL[6]!);
    }
  });
}

function pilgrims(n: number): PropArt {
  const w = 30 * n;
  return art(w, 70, (g) => {
    for (let i = 0; i < n; i++) {
      const x = i * 28 + 2;
      const h = 60 + ((i * 7) % 9);
      const top = 70 - h;
      const ramp = i % 2 ? V : S;
      g.fillPolygon([[x, 69], [x + 6, top + 14], [x + 12, top], [x + 18, top + 14], [x + 24, 69]], ramp[3]!);
      g.fillPolygon([[x, 69], [x + 6, top + 14], [x + 12, top], [x + 12, 69]], ramp[4]!);
      g.fillEllipse(x + 8, top + 6, 8, 9, S[0]!);
      g.vline(x + 22, top + 10, 69, R[3]!);
      g.set(x + 22, top + 9, G[4]!);
    }
  });
}

function font(): PropArt {
  return art(42, 42, (g) => {
    box(g, 16, 18, 10, 24, S, 5);
    g.fillEllipse(2, 6, 38, 16, S[6]!);
    g.fillEllipse(6, 8, 30, 8, S[1]!);
    g.fillEllipse(9, 9, 22, 5, T[1]!);
    g.set(14, 10, T[4]!);
    g.hline(4, 37, 14, S[4]!);
  });
}

function lectern(): PropArt {
  return art(30, 50, (g) => {
    g.vline(15, 16, 48, R[3]!);
    g.vline(14, 16, 48, R[4]!);
    g.fillRect(6, 46, 18, 4, R[2]!);
    g.fillPolygon([[0, 14], [30, 6], [30, 12], [0, 20]], R[3]!);
    g.fillPolygon([[2, 12], [15, 7], [15, 11], [2, 16]], B[5]!);
    g.fillPolygon([[15, 7], [28, 4], [28, 8], [15, 11]], B[6]!);
    for (let i = 0; i < 4; i++) g.hline(4 + i, 12, 12 - i, B[3]!);
    g.vline(26, 8, 20, BL[4]!);
  });
}

function door(): PropArt {
  return art(56, 88, (g) => {
    g.fillRect(0, 10, 56, 78, S[5]!);
    g.fillEllipse(0, 0, 56, 30, S[5]!);
    g.fillRect(6, 16, 44, 72, R[2]!);
    g.fillEllipse(6, 6, 44, 24, R[2]!);
    for (let x = 6; x < 50; x += 7) g.vline(x, 12, 87, R[1]!);
    for (const y of [26, 54, 78]) ironBand(g, 6, y, 44);
    g.fillCircle(40, 54, 3, ST[5]!);
    g.set(39, 53, ST[7]!);
  });
}

function hooks(): PropArt {
  const a = art(44, 190, (g) => {
    for (const [x, len] of [[8, 120], [22, 160], [36, 100]] as const) {
      for (let y = 0; y < len; y += 3) g.set(x, y, ST[3]!), g.set(x + 1, y + 1, ST[2]!);
      g.line(x, len, x + 3, len + 4, ST[5]!);
      g.line(x + 3, len + 4, x + 1, len + 7, ST[5]!);
    }
    // a carcass on the middle hook
    g.fillEllipse(15, 160, 16, 28, F[2]!);
    g.fillEllipse(17, 164, 10, 18, BL[3]!);
    g.vline(23, 186, 189, BL[4]!);
  });
  a.hanging = true;
  return a;
}

function mirror(): PropArt {
  return art(36, 86, (g) => {
    g.fillEllipse(0, 0, 36, 86, G[2]!);
    g.fillEllipse(4, 4, 28, 78, S[2]!);
    for (let y = 8; y < 78; y++) for (let x = 6; x < 30; x++) if (g.get(x, y) === S[2] && bayer4(x, y) < 0.15 + (x - 6) / 80) g.set(x, y, T[3]!);
    g.line(12, 20, 20, 60, S[6]!);
  }, { glow: [T[3]!] });
}

/** Which prop a room shows, from its type, its state and the event's art key. */
export function propFor(room: RoomState, artKey: string | undefined): PropArt | null {
  const d = room.detail;
  switch (d.type) {
    case 'combat':
    case 'elite':
    case 'boss':
      return null;
    case 'treasure':
      if (d.mimicRevealed) return chest(room.phase === 'prompt' ? 'mimic' : 'mimicOpen');
      if (d.opened) return chest('open');
      return chest(d.locked ? 'locked' : 'closed');
    case 'curio':
      switch (d.curio) {
        case 'coffin':
          return coffin(d.searched);
        case 'altar':
          return altar('altar');
        case 'bookshelf':
          return bookshelf();
        case 'corpse_pile':
          return corpsePile();
        case 'reliquary':
          return reliquary();
      }
      return altar('altar');
    case 'trap':
      return trap(artKey ?? 'trap_spikes', d.sprung, d.detected);
    case 'shrine':
      return altar(artKey === 'shrine_idol' ? 'idol' : artKey === 'shrine_bone' ? 'bone' : artKey === 'shrine_blood' ? 'blood' : 'altar');
    case 'rest':
      return campfire(d.rested);
    case 'merchant':
      return peddler();
    case 'exit':
      return ladder();
    case 'event':
      return eventProp(artKey);
  }
}

export function eventProp(key: string | undefined): PropArt | null {
  switch (key) {
    case 'statue':
      return statue(true);
    case 'pillar':
      return statue(false);
    case 'pilgrims':
      return pilgrims(3);
    case 'pilgrim':
      return pilgrims(1);
    case 'font':
      return font();
    case 'lectern':
    case 'organ':
      return lectern();
    case 'bookshelf':
      return bookshelf();
    case 'door':
    case 'window':
      return door();
    case 'hooks':
      return hooks();
    case 'mirror':
      return mirror();
    case 'coffin':
    case 'sarcophagus':
      return coffin(false);
    case 'corpse':
    case 'corpse_pile':
    case 'cart':
      return corpsePile();
    case 'chest':
      return chest('closed');
    case 'altar':
      return altar('altar');
    case 'reliquary':
      return reliquary();
    case 'rest':
      return campfire(true);
    case 'exit':
      return ladder();
    default:
      return key?.startsWith('trap_') ? trap(key, false, true) : key?.startsWith('shrine_') ? altar('altar') : null;
  }
}

/** Absolute lights of a prop standing with its anchor at (x, y). */
export function propLights(p: PropArt, x: number, y: number): Light[] {
  return p.lights.map((l, i) => ({ x: x + l.dx, y: y + l.dy, radius: l.radius, color: l.color, intensity: l.intensity, flicker: 0.18, seed: 50 + i, ...(l.squash ? { squash: l.squash } : {}) }));
}
