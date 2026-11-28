/**
 * The level map drawn as an unrolled parchment scroll: burnt edges, inked paths, sigils per room, fog over the
 * rows nobody has seen yet. `drawChart` paints the static chart (cached by the caller per state); the scene adds
 * the animated marks (pulsing rings, the hero's flame) and the candle-lit desk around it.
 *
 * Adapter seam: when art-env lands its level-map art, `drawChart` is the one function to replace.
 */
import { PixelBuffer } from '../../pixel/buffer';
import { bayer4 } from '../../pixel/dither';
import { drawText, textWidth } from '../../pixel/font';
import { parchmentPanel } from '../../pixel/frames';
import { nineSliceBuffer } from '../../pixel/nine-slice';
import { INK, PAL } from '../../pixel/palette';
import { fbm2, noise3, valueNoise2 } from '../../pixel/prng';
import type { Chart, ChartEdge, ChartNode } from './model';
import { glyph, nodeRadius } from './glyphs';
import type { GlyphKind } from './glyphs';

const B = PAL.bone;
const R = PAL.rust;
const BL = PAL.blood;

/** Margin of parchment around the chart's node area, left/right. */
export const PARCH_PAD = 12;

/** Points of a slightly wavering hand-drawn line from a to b (deterministic per edge). */
function wobblyLine(x0: number, y0: number, x1: number, y1: number, seed: number): [number, number][] {
  const n = Math.max(2, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
  const pts: [number, number][] = [];
  let last = '';
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const bend = Math.sin(t * Math.PI) * (noise3(seed, 3, 1) - 0.5) * 6;
    const nx = -(y1 - y0) / n;
    const ny = (x1 - x0) / n;
    const len = Math.hypot(nx, ny) || 1;
    const x = Math.round(x0 + (x1 - x0) * t + (nx / len) * bend);
    const y = Math.round(y0 + (y1 - y0) * t + (ny / len) * bend);
    const k = `${x},${y}`;
    if (k !== last) pts.push([x, y]);
    last = k;
  }
  return pts;
}

function drawEdge(g: PixelBuffer, e: ChartEdge, ox: number): void {
  const a = e.from;
  const b = e.to;
  const ra = nodeRadius(a.node.type === 'boss' ? 'boss' : a.node.type) + 2;
  const rb = nodeRadius(b.node.type === 'boss' ? 'boss' : b.node.type) + 2;
  const seed = a.node.row * 31 + a.node.col * 7 + b.node.col * 3;
  const pts = wobblyLine(a.x + ox, a.y, b.x + ox, b.y, seed);
  pts.forEach(([x, y], i) => {
    if (Math.hypot(x - a.x - ox, y - a.y) < ra || Math.hypot(x - b.x - ox, y - b.y) < rb) return;
    switch (e.state) {
      case 'walked':
        // the trail you bled along: a solid dark-red ink line with a darker shoulder
        g.set(x, y, BL[3]!);
        g.set(x + 1, y, BL[2]!);
        break;
      case 'open':
        if (i % 5 < 3) {
          g.set(x, y, R[1]!);
          g.set(x + 1, y, R[2]!);
        }
        break;
      case 'known':
        if (i % 4 < 2) g.set(x, y, R[2]!);
        break;
      case 'fog':
        if (i % 6 === 0) g.set(x, y, R[3]!);
        break;
    }
  });
}

/**
 * Repaint the parchment's inside with low-frequency noise (no repeating tile), plus a few water stains and
 * scorch blotches so the scroll looks handled. Only pixels of the fill are touched; the burnt edge stays.
 */
function parchment(g: PixelBuffer, seed: number): void {
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      const c = g.get(x, y);
      if (c !== B[4] && c !== B[5] && c !== B[6]) continue;
      const n = fbm2(x / 46, y / 46, seed) * 0.75 + valueNoise2(x / 7, y / 5, seed + 3) * 0.25;
      let out: number = n < 0.34 ? B[4]! : n < 0.66 ? B[5]! : B[6]!;
      // soft dithered seams between the tones
      if (n > 0.3 && n < 0.38) out = bayer4(x, y) < (n - 0.3) / 0.08 ? B[5]! : B[4]!;
      else if (n > 0.62 && n < 0.7) out = bayer4(x, y) < (n - 0.62) / 0.08 ? B[6]! : B[5]!;
      const stain = fbm2(x / 30 + 9, y / 30, seed + 11);
      if (stain > 0.76) out = out === B[6] ? B[5]! : B[4]!;
      // the rim of a dried water stain: a thin darker ring
      if (stain > 0.755 && stain < 0.765 && bayer4(x, y) < 0.75) out = B[3]!;
      g.set(x, y, out);
    }
  }
}

/**
 * The fog: everything below what the hero has seen is smudged with soot — one continuous band from the first
 * unseen row down to the last, feathered at its top edge with an ordered dither (never noise).
 */
function fog(g: PixelBuffer, chart: Chart): void {
  const rows = chart.fogRows.map((f, i) => (f ? i : -1)).filter((i) => i >= 0);
  if (!rows.length) return;
  const y0 = (chart.rowY[rows[0]!] ?? 0) - 20;
  const y1 = (chart.rowY[rows[rows.length - 1]!] ?? 0) + 18;
  for (let y = Math.max(0, y0); y < Math.min(g.h, y1); y++) {
    const edge = Math.min(1, (y - y0) / 22, (y1 - y) / 12);
    for (let x = 0; x < g.w; x++) {
      const c = g.get(x, y);
      if (c !== B[3] && c !== B[4] && c !== B[5] && c !== B[6]) continue;
      const n = fbm2(x / 34, y / 13, 17);
      const d = edge * (0.55 + n * 0.5);
      const th = bayer4(x, y);
      if (d > th + 0.35) g.set(x, y, B[2]!);
      else if (d > th) g.set(x, y, B[3]!);
    }
  }
}

/**
 * The static chart: parchment as tall as the chart, stains, fog, inked paths, node sigils, labels.
 * Coordinates: chart x + PARCH_PAD, chart y.
 */
export function drawChart(chart: Chart, opts: { seed: number; title?: string }): PixelBuffer {
  const w = chart.w + PARCH_PAD * 2;
  const h = chart.h;
  const g = nineSliceBuffer(parchmentPanel(), w, h);
  parchment(g, opts.seed);
  fog(g, chart);
  // faint row rules, like a ledger
  chart.rowY.forEach((y, row) => {
    if (chart.fogRows[row]) return;
    for (let x = 14; x < w - 14; x++) if ((x + row) % 7 === 0) g.set(x, y, B[4]!);
  });
  for (const e of chart.edges) if (e.state !== 'walked') drawEdge(g, e, PARCH_PAD);
  for (const e of chart.edges) if (e.state === 'walked') drawEdge(g, e, PARCH_PAD);
  for (const n of chart.nodes) drawNode(g, n, PARCH_PAD);
  // the master's name under the boss
  const boss = chart.nodes.find((n) => n.node.type === 'boss');
  if (boss && opts.title) {
    const tw = textWidth(opts.title);
    drawText(g, opts.title, Math.round(boss.x + PARCH_PAD - tw / 2), boss.y + nodeRadius('boss') + 4, BL[3]!);
  }
  return g;
}

/** What a node shows: its room type once revealed (or walked), else "?". */
export function glyphKind(n: ChartNode): GlyphKind {
  if (n.state === 'current' || n.node.visited) return n.node.type;
  return n.node.revealed && !n.fogged ? n.node.type : 'unknown';
}

function drawNode(g: PixelBuffer, n: ChartNode, ox: number): void {
  const kind = glyphKind(n);
  const buf = glyph(kind, kind === 'unknown' && n.state !== 'reachable' ? 'unknown' : n.state);
  g.blit(buf, n.x + ox - Math.floor(buf.w / 2), n.y - Math.floor(buf.h / 2));
}

/** A rolled end of the scroll (top or bottom): a wooden rod with bone knobs, `w` wide. */
export function scrollRoller(w: number): PixelBuffer {
  const g = new PixelBuffer(w + 16, 9);
  for (let x = 8; x < w + 8; x++) {
    g.set(x, 0, INK);
    g.set(x, 1, R[5]!);
    g.set(x, 2, R[6]!);
    g.set(x, 3, R[5]!);
    g.set(x, 4, R[4]!);
    g.set(x, 5, R[3]!);
    g.set(x, 6, R[2]!);
    g.set(x, 7, R[1]!);
    g.set(x, 8, INK);
    if (noise3(x, 0, 41) < 0.12) g.set(x, 4, R[3]!);
  }
  for (const cx of [4, w + 11]) {
    g.fillCircle(cx, 4, 4, INK);
    g.fillCircle(cx, 4, 3, B[4]!);
    g.set(cx - 1, 2, B[6]!);
    g.set(cx - 2, 3, B[5]!);
    g.set(cx + 1, 6, B[2]!);
    g.set(cx + 2, 5, B[3]!);
  }
  return g;
}
