// Reusable item parts: blades, grips, guards, pommels, hafts, straps, gems, bottles, cloth folds.
// Every helper draws in the house light (upper left) with master-palette ramps.

import { valueNoise2 } from '../../pixel/prng';
import {
  M, type Material, type PixelBuffer, type Pt, ball, bl, bn, cyl, cylH, go, hpx, line, orb, px, ramp, ru, sl, st, tone,
  type RampName,
} from './kit';

export interface BladeOpts {
  /** colour ramp of the blade (default steel) */
  ramp?: RampName;
  /** base tone index of the flat (default 5) */
  base?: number;
  /** fuller (groove) rows [from, to] */
  fuller?: readonly [number, number];
  /** rust density 0..1 (more near the base) */
  rust?: number;
  /** blood: rows from the tip that are stained */
  blood?: number;
  /** nicks on the edges: rows */
  nicks?: readonly number[];
  seed?: number;
}

/**
 * A straight, symmetric blade, tip up: rows y0 (tip) .. y1 (base), centred on column `c`, half width `k(t)` in
 * whole pixels (t = 0 at the tip, 1 at the base). Lit bevel on the left, dark bevel on the right, fuller in the
 * middle (reference: the toolkit longsword).
 */
export function bladeV(g: PixelBuffer, c: number, y0: number, y1: number, k: (t: number) => number, o: BladeOpts = {}): void {
  const r = o.ramp ?? 'steel';
  const b = o.base ?? 5;
  const seed = o.seed ?? 7;
  for (let y = y0; y <= y1; y++) {
    const t = (y - y0) / Math.max(1, y1 - y0);
    const kk = Math.max(0, Math.round(k(t)));
    for (let x = c - kk; x <= c + kk; x++) {
      const u = x - c;
      let col: number;
      if (u === -kk) col = ramp(r, b + 2);
      else if (u === kk) col = ramp(r, b - 2);
      else if (u === 0 && o.fuller && y >= o.fuller[0] && y <= o.fuller[1] && kk >= 2) col = ramp(r, b - 3);
      else if (u < 0) col = ramp(r, b + 1);
      else col = ramp(r, b);
      if (o.rust && valueNoise2(x / 2.2, y / 2.6, seed) > 1 - o.rust * (0.55 + t * 0.8)) col = valueNoise2(x / 1.5, y / 1.5, seed + 3) < 0.45 ? ru(3) : ru(u < 0 ? 5 : 4);
      if (o.blood && y - y0 < o.blood && hpx(x, y, seed + 2) < 0.55 + (o.blood - (y - y0)) / o.blood * 0.4) col = u <= -kk + 1 ? bl(6) : bl(4);
      g.plot(x, y, col);
    }
    if (o.nicks?.includes(y)) {
      g.set(c + kk, y, 0);
      if (kk > 1) g.set(c - kk, y + 1, 0);
    }
  }
}

/**
 * Axe / cleaver blade polygon with the cutting edge on the LEFT: bright edge, a ground bevel, a body that darkens
 * towards the socket on the right, and a darker lower rim. `base` = body tone (steel ramp by default).
 */
export function axeBlade(g: PixelBuffer, polyPts: readonly Pt[], o: { ramp?: RampName; base?: number; bevel?: number } = {}): void {
  const r = o.ramp ?? 'steel';
  const b = o.base ?? 5;
  const bevel = o.bevel ?? 3;
  const tmp = new Map<number, number>();
  let x0 = Infinity;
  let x1 = -Infinity;
  for (const [x] of polyPts) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
  }
  g.fillPolygon(polyPts, (x, y) => {
    tmp.set(y, Math.min(tmp.get(y) ?? Infinity, x));
    return 0xff00ff00;
  });
  g.map((c, x, y) => {
    if (c !== 0xff00ff00) return c;
    const left = tmp.get(y) ?? x;
    const d = x - left;
    const u = (x - x0) / Math.max(1, x1 - x0);
    if (d === 0) return ramp(r, b + 3);
    if (d < bevel) return ramp(r, b + (d === 1 ? 2 : 1));
    if (d === bevel) return ramp(r, b - 1);
    return ramp(r, u > 0.7 ? b - 1 : b);
  });
}

/** Single-edged blade as a polygon lit from the left (edge = left side gets the bright line). */
export function edgeLeft(g: PixelBuffer, x: number, y0: number, y1: number, c = sl(8)): void {
  for (let y = y0; y <= y1; y++) {
    let xx = x;
    while (xx < g.w && g.get(xx, y) >>> 24 === 0) xx++;
    if (xx < g.w) g.set(xx, y, c);
  }
}

/** Brighten the leftmost opaque pixel of every row in [y0, y1] (bright cutting edge on the left). */
export function leftEdge(g: PixelBuffer, x0: number, x1: number, y0: number, y1: number, c: number): void {
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (g.get(x, y) >>> 24 !== 0) {
        g.set(x, y, c);
        break;
      }
    }
  }
}

/** Darken the rightmost opaque pixel of every row (shadow edge). */
export function rightEdge(g: PixelBuffer, x0: number, x1: number, y0: number, y1: number, c: number): void {
  for (let y = y0; y <= y1; y++) {
    for (let x = x1; x >= x0; x--) {
      if (g.get(x, y) >>> 24 !== 0) {
        g.set(x, y, c);
        break;
      }
    }
  }
}

/** Brighten the topmost opaque pixel of every column. */
export function topEdge(g: PixelBuffer, x0: number, x1: number, y0: number, y1: number, c: number | ((x: number) => number)): void {
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      if (g.get(x, y) >>> 24 !== 0) {
        g.set(x, y, typeof c === 'number' ? c : c(x));
        break;
      }
    }
  }
}

export type GripStyle = 'leather' | 'wire' | 'cord' | 'wood' | 'bone' | 'black';

/** A wrapped grip, rows y0..y1 centred on `c` with half width `k`. */
export function grip(g: PixelBuffer, c: number, y0: number, y1: number, k: number, style: GripStyle = 'leather'): void {
  for (let y = y0; y <= y1; y++) {
    for (let x = c - k; x <= c + k; x++) {
      const u = x - c;
      const side = u < 0 ? 1 : u > 0 ? -1 : 0;
      let col: number;
      switch (style) {
        case 'leather': {
          const band = (y + (u > 0 ? 1 : 0)) % 3 === 0;
          col = band ? ru(1) : ru(3 + side);
          if (u === -k && !band) col = ru(5);
          break;
        }
        case 'wire': {
          const band = y % 2 === 0;
          col = band ? sl(u < 0 ? 6 : 4) : ru(u < 0 ? 3 : 2);
          break;
        }
        case 'cord': {
          const band = (y + u) % 2 === 0;
          col = band ? bn(3 + side) : bn(2);
          break;
        }
        case 'wood':
          col = ru(4 + side);
          if (hpx(x, y, 3) < 0.12) col = ru(3);
          break;
        case 'bone': {
          const joint = (y - y0) % 5 === 4;
          col = joint ? bn(2) : bn(4 + side);
          break;
        }
        case 'black': {
          const band = y % 3 === 0;
          col = band ? st(1) : st(3 + side);
          break;
        }
      }
      g.plot(x, y, col);
    }
  }
}

/** Horizontal bar (crossguard, band) lit on top: x0..x1, rows y..y+h-1. */
export function bar(g: PixelBuffer, x0: number, x1: number, y: number, h: number, m: Material = M.steel): void {
  cylH(g, x0, y, x1 - x0 + 1, h, m);
}

/** Vertical shaft (haft, pole) centred on `c` with half width `k` (k = 1 → 3 px), rows y0..y1. */
export function shaft(g: PixelBuffer, c: number, y0: number, y1: number, k: number, m: Material = M.wood, grain = true): void {
  cyl(g, c - k, y0, k * 2 + 1, y1 - y0 + 1, m);
  if (grain) {
    for (let y = y0 + 2; y <= y1; y += 5) {
      const x = c + ((y >> 2) % 2 === 0 ? 0 : k > 0 ? 1 : 0);
      if (hpx(x, y, 11) < 0.6) g.set(x, y, tone(m, -0.8));
    }
  }
}

/** Round pommel / knob. */
export function knob(g: PixelBuffer, cx: number, cy: number, r: number, m: Material = M.steel): void {
  orb(g, cx, cy, r, r, m);
}

/** A metal band around a shaft (iron ring), 2 rows. */
export function band(g: PixelBuffer, c: number, y: number, k: number, m: Material = M.iron): void {
  cylH(g, c - k - 1, y, k * 2 + 3, 2, m);
}

/** A rivet: bright pixel with a dark lower-right. */
export function rivet(g: PixelBuffer, x: number, y: number, light = sl(8), dark = sl(2)): void {
  g.set(x, y, light);
  g.plot(x + 1, y + 1, dark);
}

/** Cut gem (faceted): table, crown facets, bright glint. `r`: gem ramp. */
export function gem(g: PixelBuffer, cx: number, cy: number, rx: number, ry: number, r: RampName, base = 4): void {
  g.fillEllipse(cx - rx, cy - ry, rx * 2 + 1, ry * 2 + 1, (x, y) => {
    const nx = (x - cx) / Math.max(1, rx);
    const ny = (y - cy) / Math.max(1, ry);
    // facets: quadrants with stepped tones, table in the middle
    if (Math.abs(nx) < 0.45 && Math.abs(ny) < 0.45) return ramp(r, base + 1);
    if (nx <= 0 && ny <= 0) return ramp(r, base + 2);
    if (nx > 0 && ny <= 0) return ramp(r, base);
    if (nx <= 0 && ny > 0) return ramp(r, base - 1);
    return ramp(r, base - 2);
  });
  g.plot(cx - Math.max(1, Math.floor(rx / 2)), cy - Math.max(1, Math.floor(ry / 2)), ramp(r, 7));
}

/** Small round bead (rosaries, chains). */
export function bead(g: PixelBuffer, x: number, y: number, r: RampName, base: number): void {
  g.plot(x, y, ramp(r, base + 1));
  g.plot(x + 1, y, ramp(r, base));
  g.plot(x, y + 1, ramp(r, base - 1));
  g.plot(x + 1, y + 1, ramp(r, base - 2));
}

/** A chain of links between two points (2 px pitch alternating link orientation). */
export function chain(g: PixelBuffer, x0: number, y0: number, x1: number, y1: number, r: RampName = 'steel', base = 5): void {
  const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / 2));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const x = Math.round(x0 + (x1 - x0) * t);
    const y = Math.round(y0 + (y1 - y0) * t);
    g.plot(x, y, ramp(r, i % 2 === 0 ? base + 1 : base - 1));
  }
}

/**
 * Glass bottle body: a shaded ellipse or rectangle of glass (steel tones on the rim), liquid filling from `fill`
 * (0..1 of the height) in ramp `liquid`, with a bright glint on the upper left. Draws inside the given box.
 */
export function bottle(g: PixelBuffer, x: number, y: number, w: number, h: number, liquid: RampName, fill = 0.75, round = true, lbase = 4): void {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const inside = (px2: number, py2: number): boolean => {
    if (!round) return px2 >= x && px2 < x + w && py2 >= y && py2 < y + h;
    const nx = (px2 + 0.5 - cx) / (w / 2);
    const ny = (py2 + 0.5 - cy) / (h / 2);
    return nx * nx + ny * ny <= 1.02;
  };
  const top = y + Math.round(h * (1 - fill));
  for (let py2 = y; py2 < y + h; py2++) {
    for (let px2 = x; px2 < x + w; px2++) {
      if (!inside(px2, py2)) continue;
      const rim = !inside(px2 - 1, py2) || !inside(px2 + 1, py2) || !inside(px2, py2 + 1) || !inside(px2, py2 - 1);
      const u = (px2 + 0.5 - x) / w;
      let c: number;
      if (rim) c = u < 0.5 ? sl(5) : sl(2);
      else if (py2 >= top) {
        const s = 1 - u * 2.2 + 0.3;
        c = py2 === top ? ramp(liquid, lbase + 2) : s > 0.5 ? ramp(liquid, lbase + 1) : s > -0.4 ? ramp(liquid, lbase) : ramp(liquid, lbase - 2);
      } else c = u < 0.45 ? sl(3) : sl(2);
      g.plot(px2, py2, c);
    }
  }
  // glint
  const gx = Math.round(x + w * 0.28);
  const gy = Math.round(y + h * 0.3);
  g.plot(gx, gy, sl(8));
  g.plot(gx, gy + 1, sl(7));
  if (h > 9) g.plot(gx, gy + 2, sl(6));
}

/** Cork / stopper with a wax-sealed lip. */
export function cork(g: PixelBuffer, cx: number, y: number, w: number, h: number, waxRamp: RampName | null = null): void {
  const x = Math.round(cx - w / 2);
  cyl(g, x, y, w, h, M.wood);
  if (waxRamp) {
    for (let i = 0; i < w + 2; i++) g.plot(x - 1 + i, y + h - 1, ramp(waxRamp, i < (w + 2) / 2 ? 5 : 4));
    g.plot(x - 1, y + h, ramp(waxRamp, 4));
    g.plot(x + w, y + h, ramp(waxRamp, 3));
  }
}

/** Neck of a bottle (glass tube). */
export function neck(g: PixelBuffer, cx: number, y0: number, y1: number, w: number): void {
  const x = Math.round(cx - w / 2);
  for (let y = y0; y <= y1; y++) {
    for (let i = 0; i < w; i++) g.plot(x + i, y, i === 0 ? sl(6) : i === w - 1 ? sl(2) : sl(3));
  }
  // lip
  for (let i = -1; i <= w; i++) g.plot(x + i, y0, i < w / 2 ? sl(6) : sl(4));
}

/** Folded cloth / parchment strip as a polygon with stepped vertical folds. */
export function folds(g: PixelBuffer, polyPts: readonly Pt[], m: Material, period = 5, seed = 1): void {
  let x0 = Infinity;
  let x1 = -Infinity;
  for (const [x] of polyPts) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
  }
  g.fillPolygon(polyPts, (x, y) => {
    const u = (x + 0.5 - x0) / Math.max(1, x1 - x0);
    const fold = Math.sin(((x + Math.floor(hpx(0, Math.floor(y / 6), seed) * 3)) / period) * Math.PI * 2);
    const s = 0.9 - u * 1.6 + fold * 0.45;
    return tone(m, s, x, y);
  });
}

/**
 * Clumped stains (rust, dried blood, dirt) over opaque pixels in a box: value-noise blobs, not salt and pepper.
 * `colours` dark → light; `density` 0..1 is the covered share.
 */
export function blotch(g: PixelBuffer, x: number, y: number, w: number, h: number, density: number, seed: number, colours: readonly number[], scale = 3): void {
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) {
      const c = g.get(xx, yy);
      if (c >>> 24 === 0 || c === st(0)) continue;
      const n = valueNoise2(xx / scale, yy / scale, seed);
      if (n < 1 - density) continue;
      const k = Math.min(colours.length - 1, Math.floor(((n - (1 - density)) / Math.max(0.01, density)) * colours.length));
      g.set(xx, yy, colours[k] ?? c);
    }
  }
}

/** Dried blood blotches. */
export function grime(g: PixelBuffer, x: number, y: number, w: number, h: number, density: number, seed: number, fresh = false): void {
  blotch(g, x, y, w, h, density, seed, fresh ? [bl(3), bl(4), bl(5)] : [bl(1), bl(2), bl(3)]);
}

/**
 * Blood along the LEFT (cutting) edge of the art in rows y0..y1: a wet band `depth` px deep with drips running
 * down from it, clipped to the art. Reads as a used edge, not noise.
 */
export function edgeBlood(g: PixelBuffer, x0: number, x1: number, y0: number, y1: number, depth: number, seed: number): void {
  for (let y = y0; y <= y1; y++) {
    let x = x0;
    while (x <= x1 && (g.get(x, y) >>> 24 === 0 || g.get(x, y) === st(0))) x++;
    if (x > x1) continue;
    const d = Math.max(1, Math.round(depth * (0.6 + valueNoise2(0, y / 3, seed) * 0.8)));
    for (let i = 0; i < d; i++) paintOn(g, x + i, y, i === 0 ? bl(6) : i === d - 1 ? bl(3) : bl(4));
    if (hpx(x, y, seed) < 0.22) {
      const len = 2 + Math.floor(hpx(y, x, seed + 1) * 5);
      for (let j = 1; j <= len; j++) paintOn(g, x + d - 1, y + j, j === len ? bl(5) : bl(3));
    }
  }
}

/** Blood drips hanging from a point (rows downward), clipped to the art. */
export function drip(g: PixelBuffer, x: number, y: number, len: number): void {
  for (let j = 0; j < len; j++) paintOn(g, x, y + j, j === len - 1 ? bl(5) : j === 0 ? bl(4) : bl(3));
}

function paintOn(g: PixelBuffer, x: number, y: number, c: number): void {
  const d = g.get(x, y);
  if (d >>> 24 !== 0 && d !== st(0)) g.set(x, y, c);
}

/** Emissive flame (torch, candle, lantern core): outer gold[3] → gold[5] → core gold[7]. */
export function flame(g: PixelBuffer, cx: number, yBase: number, h: number, w: number, seed = 1): void {
  for (let y = 0; y < h; y++) {
    const t = y / Math.max(1, h - 1); // 0 top .. 1 base
    const hw = Math.max(0.5, w * Math.sin(Math.PI * Math.min(1, t * 0.85 + 0.12)) * (0.55 + t * 0.45));
    const sway = Math.round(Math.sin(t * 5 + seed) * (1 - t) * 1.2);
    const yy = yBase - h + 1 + y;
    for (let x = Math.round(cx - hw + sway); x <= Math.round(cx + hw + sway); x++) {
      const d = Math.abs(x - (cx + sway)) / Math.max(0.8, hw);
      const core = d < 0.45 && t > 0.45;
      const mid = d < 0.8 && t > 0.2;
      g.plot(x, yy, core ? go(7) : mid ? go(5) : go(3));
    }
  }
}

/** A tiny skull (5×5 area) used as an ornament. */
export function skull5(g: PixelBuffer, x: number, y: number, light = 6): void {
  const B = bn(light);
  const b = bn(light - 2);
  const k = st(0);
  const rows = ['.BBB.', 'BBBBb', 'BkBkb', '.BbB.', '.b.b.'];
  rows.forEach((row, j) => {
    for (let i = 0; i < 5; i++) {
      const ch = row[i];
      if (ch === 'B') g.plot(x + i, y + j, B);
      else if (ch === 'b') g.plot(x + i, y + j, b);
      else if (ch === 'k') g.plot(x + i, y + j, k);
    }
  });
}

/** Strap / belt band across a region (leather with a stitched line). */
export function strap(g: PixelBuffer, x0: number, y0: number, x1: number, y1: number, w: number, m: Material = M.leather): void {
  g.capsule(x0, y0, x1, y1, w / 2, w / 2, (s, _t, x, y) => tone(m, s, x, y));
}

/** Buckle: a small square frame of brass/iron. */
export function buckle(g: PixelBuffer, x: number, y: number, w: number, h: number, m: Material = M.brass): void {
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const edge = i === 0 || j === 0 || i === w - 1 || j === h - 1;
      if (!edge) continue;
      g.plot(x + i, y + j, tone(m, i === 0 || j === 0 ? 0.7 : -0.6));
    }
  }
  g.plot(x + Math.floor(w / 2), y + 1, tone(m, 0.2));
  g.plot(x + Math.floor(w / 2), y + h - 2, tone(m, -0.2));
}

/** Coin seen face-on. */
export function coin(g: PixelBuffer, cx: number, cy: number, r: number, m: Material = M.gold, mark = true): void {
  orb(g, cx, cy, r, r, m);
  if (mark && r >= 3) {
    g.strokeEllipse(Math.round(cx - r + 1), Math.round(cy - r + 1), r * 2 - 1, r * 2 - 1, tone(m, -0.3));
    px(g, cx, cy, tone(m, 0.9));
  }
}

/** Coin seen edge-on in a stack (2 rows). */
export function coinEdge(g: PixelBuffer, x: number, y: number, w: number, m: Material = M.gold): void {
  for (let i = 0; i < w; i++) {
    const u = i / Math.max(1, w - 1);
    g.plot(x + i, y, tone(m, 0.9 - u * 1.5));
    g.plot(x + i, y + 1, tone(m, 0.1 - u * 1.5));
  }
}

/** Ball shaded with a material (re-export for item files). */
export { ball, orb, cyl, cylH, line };
