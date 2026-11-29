// Crimson Cathedral props as billboards, drawn natively for any pixels-per-unit: a pew (seen from behind, as you
// walk the nave), the altar (frontal with the eye sigil, candlesticks, a chalice, spilled blood), a tall
// candelabra, a hanging banner (sways), a hanging censer (swings, smokes), a flagellant's hook with flayed strips.

import { PixelBuffer } from '../../../pixel/buffer';
import { bayer4 } from '../../../pixel/dither';
import { PAL, ramp } from '../../../pixel/palette';
import { noise3, valueNoise2 } from '../../../pixel/prng';
import { osc, stepTime } from '../../../pixel/rig';
import type { FpSprite } from '../../types';
import { eyeSigil } from '../cathedral/walls';
import { candle, chain, stud, woodTone, woodTone as woodToneBase } from './common';
import { PropCanvas, cylinder, tone } from './kit';

const S = PAL.stone;
const B = PAL.bone;
const R = PAL.rust;
const G = PAL.gold;
const ST = PAL.steel;
const BL = PAL.blood;
const F = PAL.flesh;
const V = PAL.violet;

// ---- pew ---------------------------------------------------------------------------------------------------------

/** A pew seen from behind: a panelled back with a carved tracery band, poppyhead bench ends, the seat's edge. */
export function pew(k: number, _t: number): FpSprite {
  const c = new PropCanvas(k, { left: 0.57, right: 0.57, down: 0.01, up: 0.56 });
  const g = c.g;
  const seed = 81;
  const woodTone = (x: number, y: number, v: number, kk: number, sd: number, h = true) => woodToneBase(x, y, v - 0.6, kk, sd, h);
  const xl = c.X(-0.5);
  const xr = c.X(0.5);
  const top = c.Y(0.45);
  const seat = c.Y(0.2);
  const ew = Math.max(3, Math.round(0.055 * k));
  // the back: top rail, tracery band, panels, the seat's lip below; open underneath (see-through)
  c.fill(xl, top, xr, seat + Math.max(2, 0.03 * k), (x, y) => x >= xl && x < xr && y >= top && y < seat + Math.max(2, 0.03 * k), (x, y) => {
    const j = (y - top) / (seat - top);
    if (j < 0.08) return woodTone(x, y, j < 0.03 ? 5 : 3.8, k, seed);
    if (j < 0.11) return R[1]!;
    if (j < 0.36) {
      // tracery band: little pointed arches in a row
      const pw = Math.max(5, Math.round(0.07 * k));
      const u = ((x - xl) % pw) / pw;
      const v = (j - 0.11) / 0.25;
      const pa = (uu: number, vv: number, grow: number) => vv < 0.92 + grow * 0.3 && (vv > 0.5 ? Math.abs(uu - 0.5) < 0.3 + grow : Math.hypot(uu - 0.5 + 0.42, vv - 0.5) < 0.72 + grow && Math.hypot(uu - 0.5 - 0.42, vv - 0.5) < 0.72 + grow);
      const arch = pa(u, v, 0);
      const rim = !arch && pa(u, v, 0.12);
      if (arch) return R[1]!;
      if (rim) return u < 0.5 ? R[4]! : R[2]!;
      return woodTone(x, y, 3.2, k, seed + 1);
    }
    if (j < 0.39) return R[1]!;
    if (j > 1) return woodTone(x, y, j > 1.05 ? 2.4 : 4.4, k, seed + 3);
    // plain panels framed by muntins
    const mw = Math.max(1, Math.round(0.015 * k));
    const pw = Math.max(8, Math.round(0.16 * k));
    const px = (x - xl) % pw;
    if (px < mw) return woodTone(x, y, 4.2, k, seed + 4);
    if (px < mw + 1) return R[1]!;
    return woodTone(x, y, 3 + (px < mw + 2 ? 0.7 : 0), k, seed + 5, false);
  });
  // a stretcher rail low between the ends, the floor showing through above and below it
  const sy = c.Y(0.06);
  const sh = Math.max(2, Math.round(0.03 * k));
  for (let y = Math.round(sy); y < sy + sh; y++) for (let x = Math.round(xl); x < xr; x++) g.set(x, y, woodTone(x, y, y === Math.round(sy) ? 4.4 : 2.6, k, seed + 6));
  // bench ends with poppyhead finials (carved fleur), quatrefoil carving, lit on the left
  for (const ex of [xl - ew + 1, xr - 1]) {
    const yTop = c.Y(0.5);
    c.fill(ex, yTop, ex + ew, c.Y(0), (x, y) => x >= ex && x < ex + ew && y >= yTop && y < c.Y(0), (x, y) => {
      const u = (x - ex) / ew;
      return woodTone(x, y, cylinder(u, 2.8), k, seed + 7);
    });
    // quatrefoil carved into the end
    const qy = c.Y(0.3);
    const qr = ew * 0.28;
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
      g.fillCircle(Math.round(ex + ew / 2 + dx * qr * 0.8), Math.round(qy + dy * qr * 0.8), Math.max(0.5, qr * 0.6), R[1]!);
    }
    // the poppyhead: three curled lobes above the end
    const px = ex + ew / 2;
    const py = yTop;
    const pr = Math.max(1.5, ew * 0.45);
    for (const [dx, dy, r] of [[0, -pr * 1.1, pr * 0.75], [-pr * 0.9, -pr * 0.3, pr * 0.6], [pr * 0.9, -pr * 0.3, pr * 0.6]] as const) {
      g.fillCircle(Math.round(px + dx), Math.round(py + dy), r, (x2, y2) => (x2 + y2 < px + dx + py + dy ? R[5]! : R[3]!));
    }
  }
  // a hymnal left on the seat, peeking over the back
  const bx = Math.round(c.X(0.22));
  const bw = Math.max(3, Math.round(0.06 * k));
  const bh = Math.max(2, Math.round(0.025 * k));
  g.fillRect(bx, Math.round(top) - bh, bw, bh, (x, y) => (y === Math.round(top) - bh ? B[5]! : x === bx ? BL[4]! : BL[3]!));
  return c.finish();
}

// ---- altar -------------------------------------------------------------------------------------------------------

/** Standing candlestick of tarnished brass with a tall candle (base at floor row `y`). */
function candlestick(c: PropCanvas, x: number, y: number, h: number, seed: number, tMs: number): void {
  const { k, g } = c;
  const bw = Math.max(3, 0.05 * k);
  const sw = Math.max(1, Math.round(0.012 * k));
  // foot, knopped stem, drip pan
  c.fill(x - bw, y - 0.025 * k, x + bw, y, (px, py) => Math.abs(px - x) < bw * (1 - (y - py) / (0.04 * k)), (px) => (px < x ? G[4]! : G[2]!));
  for (let py = Math.round(y - h); py < y - 0.02 * k; py++) for (let i = -sw; i <= sw; i++) g.set(Math.round(x) + i, py, i < 0 ? G[4]! : i === 0 ? G[3]! : G[1]!);
  for (const kv of [0.35, 0.7]) {
    const ky = Math.round(y - h * kv);
    g.fillCircle(Math.round(x), ky, Math.max(1, sw * 2), (px, py) => (px + py < x + ky ? G[5]! : G[2]!));
  }
  const panY = Math.round(y - h);
  // two side branches curling out of the upper knop, each with its own pan and a shorter candle
  const armR = Math.max(0.7, 0.008 * k);
  const ky = y - h * 0.7;
  for (const s of [-1, 1]) {
    const ex = x + s * 0.075 * k;
    const ey = y - h * 0.86;
    let px = x;
    let py = ky;
    for (let q = 1; q <= 10; q++) {
      const j = q / 10;
      const nx = x + (ex - x) * Math.sin(j * Math.PI * 0.5);
      const ny = ky + (ey - ky) * (1 - Math.cos(j * Math.PI * 0.5)) + Math.sin(j * Math.PI) * 0.015 * k;
      g.capsule(px, py, nx, ny, armR, armR, (s2) => (s2 > 0.3 ? G[4]! : s2 > -0.3 ? G[3]! : G[1]!));
      px = nx;
      py = ny;
    }
    const pw = Math.max(1, Math.round(bw * 0.5));
    for (let i = -pw; i <= pw; i++) {
      g.set(Math.round(ex) + i, Math.round(ey), G[4]!);
      g.set(Math.round(ex) + i, Math.round(ey) + 1, G[1]!);
    }
    candle(c, ex, Math.round(ey), Math.max(2, 0.026 * k), Math.max(3, 0.08 * k), seed + 7 * s, tMs + 90 * s, true);
  }
  for (let i = -Math.round(bw * 0.8); i <= bw * 0.8; i++) {
    g.set(Math.round(x) + i, panY, G[4]!);
    g.set(Math.round(x) + i, panY + 1, G[1]!);
  }
  candle(c, x, panY, Math.max(2, 0.03 * k), Math.max(4, 0.15 * k), seed, tMs, true);
}

export function altar(k: number, t: number): FpSprite {
  const c = new PropCanvas(k, { left: 0.63, right: 0.63, down: 0.01, up: 1.0 });
  const g = c.g;
  const x = c.X(0);
  // a step of the predella
  const stl = c.X(-0.62);
  const str = c.X(0.62);
  const sTop = c.Y(0.05);
  c.fill(stl, sTop, str, c.Y(0), (px, py) => px >= stl && px < str && py >= sTop && py < c.Y(0), (px, py) => (py < sTop + 1 ? S[8]! : tone('stone', 5.6 + (px < stl + 2 ? 1 : 0), px, py)));
  // the block (stone), its mensa slab overhanging with a moulded lip
  const bl = c.X(-0.55);
  const br = c.X(0.55);
  const bTop = c.Y(0.54);
  c.fill(bl, bTop, br, sTop, (px, py) => px >= bl && px < br && py >= bTop && py < sTop, (px, py) => tone('stone', 5.8 + (px < bl + 2 ? 1 : px > br - 0.05 * k ? -1 : 0) + (valueNoise2(px / 4, py / 4, 3) - 0.5) * 0.7, px, py));
  // blind tracery on the block's ends beside the frontal: a pointed arch with a trefoil, carved in
  for (const u0 of [-0.52, 0.44]) {
    const ax0 = c.X(u0);
    const ax1 = c.X(u0 + 0.08);
    const aTop = c.Y(0.46);
    const aBot = c.Y(0.1);
    const aw = ax1 - ax0;
    c.fill(ax0, aTop, ax1, aBot, (px, py) => {
      const lx = (px - ax0) / aw;
      const ly = (py - aTop) / aw;
      if (ly > 0.62) return lx > 0.08 && lx < 0.92;
      const r = 0.84;
      return Math.hypot(lx - r + 0.0, ly - 0.62) < r && Math.hypot(lx - (1 - r), ly - 0.62) < r && lx > 0.08 && lx < 0.92;
    }, (px, py) => {
      const lx = (px - ax0) / aw;
      return lx < 0.22 ? S[3]! : lx > 0.8 ? S[7]! : py < aTop + aw * 0.9 && Math.abs(lx - 0.5) < 0.18 ? S[3]! : S[4]!;
    });
  }
  const ml = c.X(-0.6);
  const mr = c.X(0.6);
  const mTop = c.Y(0.6);
  c.fill(ml, mTop, mr, bTop + 1, (px, py) => px >= ml && px < mr && py >= mTop && py <= bTop, (px, py) => {
    const j = (py - mTop) / (bTop - mTop);
    return j < 0.2 ? S[8]! : j < 0.55 ? tone('stone', 7, px, py) : j < 0.85 ? S[5]! : S[3]!;
  });
  // the frontal: crimson cloth over the block, gold orphrey bands, a fringe, the eye sigil
  const fl = c.X(-0.42);
  const fr = c.X(0.42);
  const fTop = bTop + 1;
  const fBot = c.Y(0.1);
  c.fill(fl, fTop, fr, fBot + 0.03 * k, (px, py) => px >= fl && px < fr && py >= fTop && py < fBot + (Math.floor(px / Math.max(2, 0.02 * k)) % 2 ? 0.02 * k : 0), (px, py) => {
    const u = (px - fl) / (fr - fl);
    if (py >= fBot) return Math.floor(px) % 2 ? G[3]! : G[2]!; // fringe
    if (Math.abs(u - 0.12) < 0.025 || Math.abs(u - 0.88) < 0.025) return py % 3 ? G[3]! : G[4]!;
    if (py < fTop + Math.max(2, 0.03 * k)) return G[3]!;
    const fold = Math.sin(u * Math.PI * 6) * 0.85;
    // Repeating ogival pomegranates in the woven damask. The gold runs only along one flank;
    // the rest disappears into the folds instead of reading as a tiled overlay.
    const warp = (u * 11) % 1, weft = ((py-fTop) / (0.108*k) + 0.16*Math.sin(6*Math.PI*u)) % 1;
    const bud = Math.abs(warp-.5)*1.7 + Math.abs(weft-.55)*1.2;
    if (u > .18 && u < .82 && bud > .42 && bud < .53 && fold > -.45) return warp < .5 && weft < .55 ? R[4]! : BL[2]!;
    return tone('blood', 3.45 + fold - (u > 0.9 ? 0.8 : 0) + (u < 0.05 ? 0.6 : 0), px, py, 0.25);
  });
  eyeSigil(g, x, Math.round((fTop + fBot) / 2 - 0.02 * k), Math.max(4, 0.09 * k), G[4]!, S[0]!, BL[6]!);
  // the blood: spilled from the overturned chalice across the mensa, over its moulded lip, soaked dark into the
  // frontal (a spreading stain, darker than the crimson), runs over the bare stone, a glossy pool on the step
  const cx = Math.round(c.X(0.12));
  const spill0 = cx - Math.round(0.14 * k);
  const spill1 = cx + Math.round(0.08 * k);
  for (let px = spill0; px < spill1; px++) {
    g.set(px, Math.round(mTop), (px - spill0) % 9 === 4 ? BL[7]! : BL[5]!);
    g.set(px, Math.round(mTop) + 1, BL[4]!);
    for (let py = Math.round(mTop) + 2; py <= bTop; py++) g.set(px, py, BL[3]!);
  }
  // the soak into the cloth: a dark ragged stain under the spill
  const soakH = 0.16 * k;
  c.fill(spill0 - 0.03 * k, fTop, spill1 + 0.03 * k, fTop + soakH, (px, py) => {
    const u = (px - (spill0 + spill1) / 2) / ((spill1 - spill0) / 2 + 0.03 * k);
    const depth = (1 - u * u) * soakH * (0.6 + valueNoise2(px / 4, 1, 5) * 0.6);
    return py - fTop < depth && g.get(Math.round(px), Math.round(py)) >>> 24 !== 0;
  }, (px, py) => (bayer4(px, py) < 0.15 ? BL[3]! : BL[2]!));
  // runs: a couple down the soaked cloth, two over the bare stone at the right of the frontal
  const runs: [number, number][] = [[-0.04, 0.3], [0.08, 0.38], [0.46, 0.34], [0.5, 0.22]];
  runs.forEach(([u, l], i) => {
    const rx = Math.round(c.X(u));
    const len = Math.round(l * k);
    const w = Math.max(1, Math.round(0.01 * k));
    const y0 = u > 0.4 ? Math.round(bTop) : Math.round(fTop + soakH * 0.5);
    if (u > 0.4) for (let px = rx - 1; px <= rx + w; px++) g.set(px, Math.round(mTop) + 1, BL[4]!);
    for (let q = 0; q < len; q++) for (let j = 0; j < w; j++) g.set(rx + j + (q > len * 0.6 ? 1 : 0), y0 + q, q > len - 3 ? BL[6]! : u > 0.4 ? (j === 0 ? BL[5]! : BL[4]!) : BL[2]!);
    void i;
  });
  const poolY = Math.round(sTop + 1);
  for (let i = -Math.round(0.26 * k); i < 0.3 * k; i++) {
    const px = Math.round(c.X(0.12)) + i;
    const d = Math.abs(i) / (0.28 * k);
    if (d > 1) continue;
    g.set(px, poolY - 1, d < 0.85 ? BL[4]! : BL[3]!);
    g.set(px, poolY, d < 0.7 ? BL[5]! : BL[4]!);
    if (d < 0.8) g.set(px, poolY + 1, d < 0.5 ? BL[4]! : BL[3]!);
    if (noise3(i, 1, 9) < 0.1 && d < 0.6) g.set(px, poolY, BL[7]!);
  }
  // on the mensa: two candlesticks, the fallen chalice, an open book
  const mensaY = Math.round(mTop);
  candlestick(c, c.X(-0.42), mensaY, 0.17 * k, 91, t);
  candlestick(c, c.X(0.42), mensaY, 0.17 * k, 92, t + 170);
  // a chalice knocked on its side: the bowl's dark mouth toward the spill, a knopped stem, the round foot standing up
  const chx = c.X(0.16);
  const chr = Math.max(2, 0.03 * k);
  const cyy = mensaY - chr * 0.95;
  // bowl: a cone lying on its side, widening toward the mouth on the left
  c.fill(chx - chr * 2.4, cyy - chr, chx, cyy + chr, (px, py) => {
    const j = (chx - px) / (chr * 2.4); // 0 at the stem .. 1 at the mouth
    return j >= 0 && j <= 1 && Math.abs(py - cyy) <= chr * (0.25 + j * 0.75);
  }, (px, py) => {
    const j = (chx - px) / (chr * 2.4);
    if (j > 0.88) return Math.abs(py - cyy) < chr * 0.6 ? BL[4]! : G[5]!; // the mouth, wine-dark inside
    return py < cyy - chr * 0.2 * (0.25 + j * 0.75) ? G[6]! : py > cyy + chr * 0.4 ? G[2]! : G[4]!;
  });
  // stem with a knop, the foot as an upright disc
  for (let px = Math.round(chx); px < chx + chr * 1.2; px++) {
    g.set(px, Math.round(cyy), G[4]!);
    g.set(px, Math.round(cyy) + 1, G[2]!);
  }
  g.fillCircle(Math.round(chx + chr * 0.55), Math.round(cyy), Math.max(1, chr * 0.3), (px, py) => (px + py < chx + chr * 0.55 + cyy ? G[5]! : G[2]!));
  c.fill(chx + chr * 1.2, cyy - chr * 0.95, chx + chr * 1.2 + Math.max(1, chr * 0.4), cyy + chr * 0.95, () => true, (px) => (px < chx + chr * 1.35 ? G[5]! : G[2]!));
  // an open book at the left, its pages catching the light
  const bk = c.X(-0.2);
  const bkw = Math.max(4, 0.13 * k);
  const bkh = Math.max(2, 0.03 * k);
  c.fill(bk - bkw / 2, mensaY - bkh, bk + bkw / 2, mensaY, (px, py) => Math.abs(px - bk) <= bkw / 2 - (py - (mensaY - bkh)) * 0.3, (px, py) => (Math.abs(px - bk) < 0.6 ? B[3]! : py === Math.round(mensaY - bkh) ? B[7]! : px < bk ? B[6]! : B[5]!));
  for (let px = Math.round(bk - bkw / 2); px < bk + bkw / 2; px++) g.set(px, mensaY, BL[2]!);
  return c.finish();
}

// ---- candelabra --------------------------------------------------------------------------------------------------

/** A tall standing candelabra of blackened iron: claw tripod, knopped stem, five branches with drip pans and candles. */
export function candelabra(k: number, t: number): FpSprite {
  const c = new PropCanvas(k, { left: 0.24, right: 0.24, down: 0.01, up: 1.0 });
  const g = c.g;
  const x = c.X(0);
  const base = c.Y(0);
  const iron = (s: number) => ST[s > 0.4 ? 5 : s > -0.2 ? 3 : 2]!;
  // tripod legs with claw feet
  const legR = Math.max(0.8, 0.012 * k);
  for (const s of [-1, 0, 1]) {
    const fx = x + s * 0.15 * k;
    const fy = base - (s === 0 ? 0.01 * k : 0);
    g.capsule(x, c.Y(0.12), fx, fy - 0.02 * k, legR, legR, iron);
    g.capsule(fx - 0.02 * k, fy, fx + 0.02 * k, fy, legR * 1.2, legR * 1.2, iron);
  }
  // the stem with knops
  const sw = Math.max(1, Math.round(0.014 * k));
  for (let py = Math.round(c.Y(0.62)); py < c.Y(0.1); py++) for (let i = -sw; i <= sw; i++) g.set(x + i, py, i < 0 ? ST[5]! : i === 0 ? ST[3]! : ST[2]!);
  for (const kv of [0.14, 0.36, 0.54]) {
    const ky = Math.round(c.Y(kv));
    g.fillCircle(x, ky, Math.max(1.2, sw * 2.4), (px, py) => (px + py < x + ky ? ST[6]! : ST[2]!));
  }
  // five branches: the centre straight up, two pairs curving out and up
  const armR = Math.max(0.7, 0.01 * k);
  const tips: [number, number][] = [];
  for (const [s, h, up] of [[-1, 0.56, 0.74], [-0.55, 0.6, 0.8], [0, 0.62, 0.84], [0.55, 0.6, 0.8], [1, 0.56, 0.74]] as const) {
    const ex = x + s * 0.18 * k;
    const ey = c.Y(up);
    if (s === 0) {
      for (let py = Math.round(ey); py < c.Y(h); py++) for (let i = -sw; i <= sw; i++) g.set(x + i, py, i < 0 ? ST[5]! : ST[3]!);
    } else {
      // a curve: out from the stem, then up to the pan
      let px = x;
      let py = c.Y(h);
      for (let q = 0; q <= 16; q++) {
        const j = q / 16;
        const nx = x + (ex - x) * Math.sin(j * Math.PI * 0.5);
        const ny = c.Y(h) + (ey - c.Y(h)) * (1 - Math.cos(j * Math.PI * 0.5)) - Math.sin(j * Math.PI) * 0.03 * k;
        g.capsule(px, py, nx, ny, armR, armR, iron);
        px = nx;
        py = ny;
      }
    }
    tips.push([ex, ey]);
  }
  // drip pans and candles
  tips.forEach(([px, py], i) => {
    const pw = Math.max(2, 0.03 * k);
    for (let q = -Math.round(pw); q <= pw; q++) {
      g.set(Math.round(px) + q, Math.round(py), ST[q < 0 ? 5 : 3]!);
      g.set(Math.round(px) + q, Math.round(py) + 1, ST[1]!);
    }
    candle(c, px, Math.round(py), Math.max(2, 0.026 * k), Math.max(3, (0.07 + (i % 2) * 0.025) * k), 101 + i, t + i * 60, true);
    // wax stalactites hanging from the pans
    const wl = Math.round(0.02 * k + noise3(i, 3, 3) * 0.05 * k);
    for (let q = 0; q < wl; q++) g.set(Math.round(px) + (i % 2 ? 1 : -1), Math.round(py) + 2 + q, q === wl - 1 ? B[6]! : B[5]!);
  });
  return c.finish();
}

// ---- hanging -----------------------------------------------------------------------------------------------------

/** Shear rows below y0 sideways by up to `amount` px at the bottom (pendulum sway without rotating the art). */
function swayRows(g: PixelBuffer, y0: number, amount: number, curve = 1): void {
  if (Math.round(amount) === 0) return;
  const src = g.data.slice();
  g.data.fill(0);
  for (let y = 0; y < g.h; y++) {
    const j = y <= y0 ? 0 : (y - y0) / (g.h - y0);
    const dx = Math.round(amount * Math.pow(j, curve));
    for (let x = 0; x < g.w; x++) {
      const c = src[y * g.w + x]!;
      if (c >>> 24 && x + dx >= 0 && x + dx < g.w) g.data[y * g.w + x + dx] = c;
    }
  }
}

/** A crimson banner hanging from a rod (origin: the rod's middle, at the ceiling hook); sways at 8 fps. */
export function banner(k: number, t: number): FpSprite {
  const c = new PropCanvas(k, { left: 0.22, right: 0.22, down: 0.92, up: 0.03 });
  const g = c.g;
  const x0 = c.X(-0.17);
  const x1 = c.X(0.17);
  const rodY = c.Y(-0.02);
  // rod with finials
  for (let px = Math.round(c.X(-0.21)); px < c.X(0.21); px++) {
    g.set(px, Math.round(rodY), ST[5]!);
    g.set(px, Math.round(rodY) + 1, ST[2]!);
  }
  for (const s of [-1, 1]) {
    const fx = Math.round(c.X(s * 0.21));
    g.fillCircle(fx, Math.round(rodY), Math.max(1, 0.012 * k), (px, py) => (px + py < fx + rodY ? ST[6]! : ST[3]!));
  }
  // cords up to the hook
  for (let q = 0; q < Math.round(rodY - c.oy); q++) {
    const j = q / Math.max(1, rodY - c.oy);
    g.set(Math.round(c.X(0) + (x0 - c.X(0)) * (1 - j) * 0.6), Math.round(c.oy + q), R[3]!);
    g.set(Math.round(c.X(0) + (x1 - c.X(0)) * (1 - j) * 0.6), Math.round(c.oy + q), R[2]!);
  }
  const top = Math.round(rodY) + 2;
  const bottom = c.Y(-0.85);
  const bw = x1 - x0;
  for (let px = Math.round(x0); px < x1; px++) {
    const i = px - x0;
    const u = i / bw;
    // swallowtail with tatters
    const tail = bottom - (Math.abs(u - 0.5) < 0.18 ? (0.18 - Math.abs(u - 0.5)) * 0.6 * k : 0) - (noise3(px, 3, 7) < 0.3 ? 0.02 * k : 0);
    for (let py = top; py < tail; py++) {
      if (py > tail - 0.06 * k && noise3(px, py, 9) < 0.08) continue;
      const fold = Math.sin(u * Math.PI * 3 + 0.4);
      let v = 4.1 + fold * 0.9 + (u < 0.06 ? 0.6 : 0) - (u > 0.94 ? 1 : 0);
      if (py > tail - 3) v -= 0.8;
      let col = tone('blood', v, px, py, 0.45);
      if (Math.abs(u - 0.07) < 0.02 || Math.abs(u - 0.93) < 0.02) col = G[3]!;
      if (Math.abs(py - (top + 0.05 * k)) < Math.max(0.6, 0.008 * k)) col = G[3]!;
      g.set(px, py, col);
    }
  }
  eyeSigil(g, c.X(0), Math.round(c.Y(-0.36)), Math.max(4, 0.085 * k), G[4]!, S[0]!, BL[6]!);
  // sway: the cloth swings from the rod at 8 fps
  swayRows(g, top, osc(stepTime(t, 8), 3800, Math.max(1, 0.025 * k), 0.4), 1.6);
  return c.finish();
}

/** A censer hanging on three chains (origin: the hook): pierced tarnished-brass globe with ember light, smoke rising. */
export function censer(k: number, t: number): FpSprite {
  const c = new PropCanvas(k, { left: 0.17, right: 0.17, down: 0.75, up: 0.02 });
  const g = c.g;
  const x = c.X(0);
  const swing = Math.round(osc(stepTime(t, 8), 3000, Math.max(1, 0.025 * k), 0.2));
  const bodyY = c.Y(-0.58);
  const r = Math.max(4, 0.07 * k);
  const bx = x + swing;
  // three chains from the hook to the lid's rim
  for (const s of [-1, 0, 1]) {
    const ex = bx + s * r * 0.85;
    const ey = bodyY - r * 0.55;
    const n = Math.max(4, Math.round(ey - c.oy));
    for (let q = 0; q < n; q++) {
      const j = q / n;
      const px = Math.round(x + (ex - x) * j);
      const py = Math.round(c.oy + (ey - c.oy) * j);
      g.set(px, py, q % 3 === 0 ? ST[6]! : s < 0 ? ST[4]! : ST[3]!);
    }
  }
  // the lid: a pierced dome with a finial cross
  const lidY = bodyY - r * 0.35;
  c.fill(bx - r * 0.95, lidY - r * 1.1, bx + r * 0.95, lidY, (px, py) => Math.hypot((px - bx) / (r * 0.92), (py - lidY) / (r * 1.05)) < 1, (px, py) => {
    const s = -((px - bx) / r + (py - lidY) / r);
    return ramp('gold', s > 0.7 ? 4 : s > 0.1 ? 3 : s > -0.4 ? 2 : 1);
  });
  const fx = Math.round(bx);
  const fy = Math.round(lidY - r * 1.1);
  for (let q = 1; q <= Math.max(2, Math.round(r * 0.5)); q++) g.set(fx, fy - q, G[4]!);
  g.set(fx - 1, fy - Math.max(1, Math.round(r * 0.35)), G[3]!);
  g.set(fx + 1, fy - Math.max(1, Math.round(r * 0.35)), G[2]!);
  // the bowl: a globe with a rim band, pierced with rows of holes where the embers glow (emissive)
  c.fill(bx - r, lidY, bx + r, bodyY + r * 0.9, (px, py) => Math.hypot((px - bx) / r, (py - bodyY) / (r * 0.9)) < 1 && py >= lidY, (px, py) => {
    const s = -((px - bx) / r + (py - bodyY) / r);
    if (Math.abs(py - lidY - 0.5) < 1) return G[4]!;
    const tarnish = valueNoise2(px / 3, py / 3, 11) > 0.62 ? 1 : 0;
    return ramp('gold', (s > 0.7 ? 4 : s > 0 ? 3 : s > -0.6 ? 2 : 1) - tarnish);
  });
  const hs = Math.max(2, Math.round(r / 2.2));
  const frame = Math.floor(stepTime(t, 10) / 100);
  for (let row = 0; row < 2; row++) {
    const hy = Math.round(bodyY + (row - 0.3) * hs * 1.2);
    for (let col = -2; col <= 2; col++) {
      const hx = Math.round(bx + col * hs + (row ? hs / 2 : 0));
      if (Math.hypot((hx - bx) / r, (hy - bodyY) / (r * 0.9)) > 0.75) continue;
      g.set(hx, hy - 1, S[1]!);
      g.set(hx + 1, hy, S[1]!);
      c.glow(hx, hy, (frame + col + row) % 3 ? G[6]! : G[5]!);
      if (k > 150) c.glow(hx, hy + 1, G[4]!);
    }
  }
  // the foot ring
  const footY = Math.round(bodyY + r * 0.9);
  for (let px = Math.round(bx - r * 0.45); px <= bx + r * 0.45; px++) {
    g.set(px, footY, G[3]!);
    g.set(px, footY + 1, G[1]!);
  }
  // smoke (after the outline: smoke has no ink edge): soft ragged puffs curling up from the lid and thinning out
  c.late.push((cc) => {
  const f = stepTime(t, 10);
  const puffs = 7;
  for (let p = 0; p < puffs; p++) {
    const life = ((f / 1400 + p / puffs) % 1);
    const py = bodyY - r * 1.5 - life * 0.42 * k;
    const px = bx + Math.sin(life * 5 + p * 1.7) * 0.035 * k * life + (p % 2 ? 1 : -1) * life * 0.02 * k;
    const pr = Math.max(1, (0.012 + life * 0.03) * k);
    const fade = life;
    for (let yy = Math.floor(py - pr); yy <= py + pr; yy++) for (let xx = Math.floor(px - pr * 1.3); xx <= px + pr * 1.3; xx++) {
      const d = Math.hypot((xx - px) / 1.3, yy - py) / pr;
      if (d > 1 || yy < c.oy + 1) continue;
      if (fade > 0.5 && bayer4(xx, yy) < (fade - 0.5) * 2) continue;
      if (d > 0.75 && noise3(xx, yy, p) < 0.5) continue;
      cc.g.set(xx, yy, d < 0.5 && fade < 0.4 ? S[9]! : d < 0.8 ? S[8]! : S[7]!);
    }
  }
  });
  return c.finish();
}

/** A flagellant's hook on a chain (origin: the ceiling ring): a big barbed hook hung with flayed strips, dripping. */
export function flagellantHook(k: number, t: number): FpSprite {
  const c = new PropCanvas(k, { left: 0.1, right: 0.12, down: 0.86, up: 0.02 });
  const g = c.g;
  const x = c.X(0);
  const lw = Math.max(3, Math.round(0.024 * k));
  const len = Math.round(0.45 * k);
  chain(c, x, c.Y(0), len, lw);
  // the hook: an eye, a thick shank, a deep curve ending in a barb pointing up
  const y0 = c.oy + len;
  const th = Math.max(1, 0.014 * k);
  const shankEnd = y0 + 0.12 * k;
  g.capsule(x, y0, x, shankEnd, th, th, (s) => (s > 0.3 ? ST[6]! : s > -0.3 ? ST[4]! : ST[2]!));
  const r = Math.max(3, 0.055 * k);
  let px = x;
  let py = shankEnd;
  for (let a = 0; a <= Math.PI * 1.2; a += 0.12) {
    const nx = x + r - Math.cos(a) * r;
    const ny = shankEnd + Math.sin(a) * r;
    g.capsule(px, py, nx, ny, th, th * (1 - a / (Math.PI * 1.5)), (s) => (s > 0.3 ? ST[6]! : s > -0.3 ? ST[4]! : ST[2]!));
    px = nx;
    py = ny;
  }
  g.set(Math.round(px), Math.round(py) - 1, ST[7]!);
  // flayed strips of skin hanging from the curve: ribbons with raw red undersides, ending in drips
  const strips: [number, number, number][] = [
    [0.2, 0.22, 0.02],
    [0.45, 0.3, 0.024],
    [0.75, 0.2, 0.018],
  ];
  for (const [j, l, w] of strips) {
    const sx = x + r - Math.cos(j * Math.PI) * r;
    const sy = shankEnd + Math.sin(j * Math.PI) * r;
    const sw = Math.max(1, Math.round(w * k));
    const n = Math.round(l * k);
    for (let q = 0; q < n; q++) {
      const wav = Math.sin(q / (0.05 * k) + j * 5) * 0.012 * k;
      const narrow = q > n * 0.75 ? Math.max(1, Math.round(sw * 0.6)) : sw;
      for (let i = 0; i < narrow; i++) {
        const col = q > n - 3 ? BL[4]! : i === 0 ? F[4]! : i === narrow - 1 ? BL[3]! : (q + i) % 7 === 0 ? BL[4]! : F[3]!;
        g.set(Math.round(sx + wav) + i, Math.round(sy) + q, col);
      }
    }
    // a drop falling from the strip's end, 10 fps, looping
    const dropT = (Math.floor(stepTime(t + j * 700, 10) / 100) % 12) / 12;
    const dy = Math.round(sy + n + dropT * dropT * 0.18 * k);
    const dx = Math.round(sx);
    if (dy < g.h - 1) {
      g.set(dx, dy, BL[6]!);
      if (k > 120) g.set(dx, dy + 1, BL[4]!);
    }
  }
  // old blood on the hook itself
  g.set(Math.round(x + r * 0.4), Math.round(shankEnd + r * 0.9), BL[3]!);
  g.set(Math.round(x + r), Math.round(shankEnd + r), BL[2]!);
  swayRows(g, c.oy + 2, osc(stepTime(t, 8), 4600, Math.max(1, 0.012 * k), 2.1), 1);
  return c.finish();
}

void V;
void stud;
