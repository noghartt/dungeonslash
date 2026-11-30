/**
 * The level map drawn as a parchment unrolled left to right on the desk: burnt edges, inked paths, sigils per room,
 * fog over the rows (columns) nobody has seen yet. `drawChart` paints the static chart (cached by the caller per state); the scene adds
 * the animated marks (pulsing rings, the hero's flame) and the candle-lit desk around it.
 *
 * This is the level map's renderer of record (coordinator ruling #504).
 */
import { PixelBuffer } from '../../pixel/buffer';
import { bayer4 } from '../../pixel/dither';
import { drawText, textWidth } from '../../pixel/font';
import { parchmentPanel } from '../../pixel/frames';
import { nineSliceBuffer } from '../../pixel/nine-slice';
import { INK, PAL, shiftColor } from '../../pixel/palette';
import { fbm2, noise3, valueNoise2 } from '../../pixel/prng';
import type { Chart, ChartEdge, ChartNode } from './model';
import { glyph } from './glyphs';
import type { GlyphKind } from './glyphs';

const B = PAL.bone;
const R = PAL.rust;
const BL = PAL.blood;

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

function drawEdge(g: PixelBuffer, e: ChartEdge, ox: number, oy: number): void {
  const a = e.from;
  const b = e.to;
  const ra = a.r + 2;
  const rb = b.r + 2;
  const seed = a.node.row * 31 + a.node.col * 7 + b.node.col * 3;
  const ax = a.x + ox;
  const ay = a.y + oy;
  const bx = b.x + ox;
  const by = b.y + oy;
  const pts = wobblyLine(ax, ay, bx, by, seed);
  pts.forEach(([x, y], i) => {
    if (Math.hypot(x - ax, y - ay) < ra || Math.hypot(x - bx, y - by) < rb) return;
    switch (e.state) {
      case 'walked':
        // the trail you bled along: a solid dark-red ink line with a darker shoulder
        g.set(x, y, BL[3]!);
        g.set(x, y + 1, BL[2]!);
        break;
      case 'open':
        if (i % 5 < 3) {
          g.set(x, y, R[1]!);
          g.set(x, y + 1, R[2]!);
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
 * The fog: everything right of what the hero has seen is smudged with soot — one continuous band from the first
 * unseen row (screen column) to the last, feathered at its left edge with an ordered dither (never noise).
 */
function fog(g: PixelBuffer, chart: Chart, ox: number): void {
  const rows = chart.fogRows.map((f, i) => (f ? i : -1)).filter((i) => i >= 0);
  if (!rows.length) return;
  const pitch = chart.rowX.length > 1 ? chart.rowX[1]! - chart.rowX[0]! : 40;
  const x0 = (chart.rowX[rows[0]!] ?? 0) + ox - Math.round(pitch * 0.6);
  const x1 = (chart.rowX[rows[rows.length - 1]!] ?? 0) + ox + Math.round(pitch * 0.5);
  for (let x = Math.max(0, x0); x < Math.min(g.w, x1); x++) {
    const edge = Math.min(1, (x - x0) / 24, (x1 - x) / 10);
    for (let y = 0; y < g.h; y++) {
      const c = g.get(x, y);
      if (c !== B[3] && c !== B[4] && c !== B[5] && c !== B[6]) continue;
      const n = fbm2(x / 13, y / 34, 17);
      const d = edge * (0.55 + n * 0.5);
      const th = bayer4(x, y);
      if (d > th + 0.5) g.set(x, y, B[2]!);
      else if (d > th) g.set(x, y, B[3]!);
    }
  }
}

/**
 * The soot of the unseen on a PAINTED sheet (assets v2): the same band as `fog`, but the paper keeps its own
 * stains and creases under it — every pixel of the sheet steps down its own ramp, two steps where the soot is
 * thick, by the same ordered dither.
 */
function paintedFog(g: PixelBuffer, chart: Chart, ox: number): void {
  const rows = chart.fogRows.map((f, i) => (f ? i : -1)).filter((i) => i >= 0);
  if (!rows.length) return;
  const pitch = chart.rowX.length > 1 ? chart.rowX[1]! - chart.rowX[0]! : 40;
  const x0 = (chart.rowX[rows[0]!] ?? 0) + ox - Math.round(pitch * 0.6);
  const x1 = (chart.rowX[rows[rows.length - 1]!] ?? 0) + ox + Math.round(pitch * 0.5);
  for (let x = Math.max(0, x0); x < Math.min(g.w, x1); x++) {
    const edge = Math.min(1, (x - x0) / 24, (x1 - x) / 10);
    for (let y = 0; y < g.h; y++) {
      const c = g.get(x, y);
      if (c >>> 24 === 0) continue;
      const n = fbm2(x / 13, y / 34, 17);
      const d = edge * (0.55 + n * 0.5);
      const th = bayer4(x, y);
      if (d > th + 0.5) g.set(x, y, shiftColor(c, -3));
      else if (d > th) g.set(x, y, shiftColor(c, -2));
    }
  }
}

/**
 * The static chart: parchment the size of `chart.rect`, stains, fog, inked paths, node sigils, the boss label.
 * Buffer coordinates = stage coordinates − rect origin.
 */
export function drawChart(chart: Chart, opts: { seed: number; title?: string; paper?: PixelBuffer }): PixelBuffer {
  const { rect } = chart;
  const ox = -rect.x;
  const oy = -rect.y;
  // assets v2 (ADR 0036): a painted sheet of vellum the size of the chart (ragged, transparent at its edges) is
  // the paper when the scene has one; the inks, the sigils and the soot of the unseen are drawn on it all the same
  const paper = opts.paper && opts.paper.w === rect.w && opts.paper.h === rect.h ? opts.paper : null;
  const g = paper ? paper.clone() : nineSliceBuffer(parchmentPanel(), rect.w, rect.h);
  if (paper) paintedFog(g, chart, ox);
  else {
    parchment(g, opts.seed);
    fog(g, chart, ox);
  }
  // faint column rules, like a ledger turned on its side
  chart.rowX.forEach((x, row) => {
    if (chart.fogRows[row]) return;
    for (let y = 12; y < rect.h - 12; y++) {
      if ((y + row) % 7 !== 0) continue;
      if (!paper) g.set(x + ox, y, B[4]!);
      else if (g.get(x + ox, y) >>> 24 !== 0) g.set(x + ox, y, shiftColor(g.get(x + ox, y), -1));
    }
  });
  for (const e of chart.edges) if (e.state !== 'walked') drawEdge(g, e, ox, oy);
  for (const e of chart.edges) if (e.state === 'walked') drawEdge(g, e, ox, oy);
  for (const n of chart.nodes) drawNode(g, n, ox, oy);
  const boss = chart.nodes.find((n) => n.node.type === 'boss');
  if (boss && opts.title) {
    const words = opts.title.split(' ');
    words.forEach((w, i) => {
      const tw = textWidth(w);
      drawText(g, w, Math.round(boss.x + ox - tw / 2), boss.y + oy + boss.r + 5 + i * 7, BL[3]!);
    });
  }
  return g;
}

/** What a node shows: its room type once revealed (or walked), else "?". */
export function glyphKind(n: ChartNode): GlyphKind {
  if (n.state === 'current' || n.node.visited) return n.node.type;
  return n.node.revealed && !n.fogged ? n.node.type : 'unknown';
}

/** Is the flood of a node on the chart? Known with the room itself: once its sigil shows (ADR 0029). */
export function showsFlood(n: ChartNode): boolean {
  return !!n.node.flooded && glyphKind(n) !== 'unknown';
}

function drawNode(g: PixelBuffer, n: ChartNode, ox: number, oy: number): void {
  const kind = glyphKind(n);
  const buf = glyph(kind, kind === 'unknown' && n.state !== 'reachable' ? 'unknown' : n.state);
  g.blit(buf, n.x + ox - Math.floor(buf.w / 2), n.y + oy - Math.floor(buf.h / 2));
  if (showsFlood(n)) floodMark(g, n.x + ox, n.y + oy + n.r + 2, n.r + 3, n.state === 'visited' || n.state === 'fled');
}

/**
 * A flooded room (the Drowned Abbey, ADR 0029): two lines of water inked under its sigil, in the one cold ink on the
 * chart, so a road through the wet rooms can be seen and walked round. Faded once the room is behind the hero.
 */
function floodMark(g: PixelBuffer, cx: number, y: number, half: number, walked: boolean): void {
  const T = PAL.teal;
  for (let row = 0; row < 2; row++) {
    for (let dx = -half + row; dx <= half - row; dx++) {
      const up = (dx + row * 2 + 64) % 4 < 2 ? 0 : 1;
      g.set(cx + dx, y + row * 3 + up, walked ? T[4]! : row === 0 ? T[2]! : T[3]!);
    }
  }
}

/** A rolled end of the scroll (left or right): a wooden rod with bone knobs, `h` tall. */
export function scrollRoller(h: number): PixelBuffer {
  const g = new PixelBuffer(9, h + 16);
  const band = [INK, R[3]!, R[5]!, R[6]!, R[5]!, R[4]!, R[2]!, R[1]!, INK];
  for (let y = 8; y < h + 8; y++) {
    band.forEach((c, x) => g.set(x, y, c));
    if (noise3(0, y, 41) < 0.12) g.set(4, y, R[3]!);
  }
  for (const cy of [4, h + 11]) {
    g.fillCircle(4, cy, 4, INK);
    g.fillCircle(4, cy, 3, B[4]!);
    g.set(2, cy - 1, B[6]!);
    g.set(3, cy - 2, B[5]!);
    g.set(6, cy + 1, B[2]!);
    g.set(5, cy + 2, B[3]!);
  }
  return g;
}
