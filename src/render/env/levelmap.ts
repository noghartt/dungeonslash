// The level map (GDD §9.1, ADR 0009): the layered DAG drawn as a hand-inked chart on parchment pinned to a dark
// table with bone inlays. Rows run left (entrance) to right (the boss). Node glyphs per room type in five states:
// unknown (?), known, current (blood-wax ring + pin), visited (struck through in red ink), reachable (gold ring,
// pulsing). Ink paths between rows: solid for travelled, dashed gold for the moves open now, dotted for the rest.
// Rows beyond the explored frontier lie under fog.
//
//   drawLevelMap(ctx, run.map, { position: run.position, reachable: moves, hover, t });
//   const id = levelMapHit(run.map, mouseX, mouseY);   // node under the pointer (same layout)

import { PixelBuffer } from '../pixel/buffer';
import { putBuffer, type AnyCtx } from '../pixel/canvas';
import { bayer4, bayer8 } from '../pixel/dither';
import { drawText, textBuffer, textWidth } from '../pixel/font';
import { INK, PAL, ramp } from '../pixel/palette';
import { outline } from '../pixel/post';
import { fbm2, hash3, noise3, prng, valueNoise2 } from '../pixel/prng';
import { parseSprite } from '../pixel/sprite';
import type { RoomType } from '../../data/ids';
import type { LevelMap, MapNode, RoomId } from '../../sim/types';
import { SKULLS, dimBone } from './draw';
import { ROOM_H, ROOM_W } from './stage';

const S = PAL.stone;
const B = PAL.bone;
const R = PAL.rust;
const G = PAL.gold;
const BL = PAL.blood;

export interface MapRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type NodeVisual = 'unknown' | 'known' | 'current' | 'visited' | 'reachable';

export interface LevelMapState {
  /** the node the hero is in / last visited (`RunState.position`) */
  position?: RoomId | null;
  /** nodes the hero may move to now (`availableMoves`) */
  reachable?: readonly RoomId[];
  /** the node under the pointer */
  hover?: RoomId | null;
  /** ms, for the pulsing rings */
  t?: number;
  /** header line (default "THE OSSUARY / THE CRIMSON CATHEDRAL · DEPTH n") */
  title?: string;
  /** where the chart's nodes sit on the 640×360 screen (default: the parchment's inner area) */
  rect?: MapRect;
}

/** Default chart area: inside the parchment, below the header, clear of the bottom HUD deck. */
export const MAP_RECT: MapRect = { x: 64, y: 70, w: 520, h: 206 };

const DUNGEON_NAME: Record<string, string> = { ossuary: 'THE OSSUARY', crimson_cathedral: 'THE CRIMSON CATHEDRAL', drowned_abbey: 'THE DROWNED ABBEY' };

// ---- layout ------------------------------------------------------------------------------------------------------

/** Screen position (centre) of every node for a chart rect. Pure: use it for hit tests. */
export function levelMapLayout(map: LevelMap, rect: MapRect = MAP_RECT): Map<RoomId, { x: number; y: number }> {
  const out = new Map<RoomId, { x: number; y: number }>();
  const rows = Math.max(2, map.rows);
  const perRow = new Map<number, MapNode[]>();
  for (const n of map.nodes) {
    const list = perRow.get(n.row) ?? [];
    list.push(n);
    perRow.set(n.row, list);
  }
  const dx = rect.w / (rows - 1);
  const maxN = Math.max(1, ...[...perRow.values()].map((l) => l.length));
  const dy = Math.min(62, rect.h / Math.max(1, maxN));
  for (const [row, list] of perRow) {
    list.sort((a, b) => a.col - b.col);
    list.forEach((n, i) => {
      const x = rect.x + row * dx + n.jx * dx * 0.28;
      const y = rect.y + rect.h / 2 + (i - (list.length - 1) / 2) * dy + n.jy * dy * 0.3;
      out.set(n.id, { x: Math.round(x), y: Math.round(y) });
    });
  }
  return out;
}

/** The node under a screen point (within its glyph radius), or null. */
export function levelMapHit(map: LevelMap, x: number, y: number, rect: MapRect = MAP_RECT): RoomId | null {
  const pos = levelMapLayout(map, rect);
  let best: RoomId | null = null;
  let bestD = Infinity;
  for (const n of map.nodes) {
    const p = pos.get(n.id)!;
    const r = n.type === 'boss' ? 16 : 11;
    const d = Math.hypot(x - p.x, y - p.y);
    if (d <= r && d < bestD) {
      best = n.id;
      bestD = d;
    }
  }
  return best;
}

/** How a node is drawn given the run state. */
export function nodeVisual(n: MapNode, s: LevelMapState): NodeVisual {
  if (s.position === n.id) return 'current';
  if (s.reachable?.includes(n.id)) return 'reachable';
  if (n.visited) return 'visited';
  return n.revealed ? 'known' : 'unknown';
}

// ---- glyphs ------------------------------------------------------------------------------------------------------

// Ink glyphs, 13×13 ('#' ink, '+' ink mid tone, 'o' blood ink, '.' empty). Drawn on a parchment disc.
const GLYPH_ROWS: Record<Exclude<RoomType, 'boss'>, string> = {
  combat: `
    #.........#
    ##.......##
    .##.....##.
    ..##...##..
    ...##.##...
    ....###....
    ...##.##...
    ..##...##..
    +##.....##+
    ##.......##
    #.........#
  `,
  elite: `
    #.........#
    ##.......##
    .#+#####+#.
    ..#######..
    .##..#..##.
    .##..#..##.
    .#########.
    ..#######..
    ...#.#.#...
    ...#####...
  `,
  treasure: `
    ...........
    ..#######..
    .#+++++++#.
    #+++++++++#
    ###########
    #+++#o#+++#
    #+++###+++#
    #+++++++++#
    ###########
  `,
  curio: `
    .....#.....
    ....###....
    ...##.##...
    ..##...##..
    .##.###.##.
    ##.#####.##
    .##.###.##.
    ..##...##..
    ...##.##...
    ....###....
    .....#.....
  `,
  trap: `
    ...........
    #.#.#.#.#.#
    #+#+#+#+#+#
    ###########
    ...........
    ###########
    #+#+#+#+#+#
    #.#.#.#.#.#
  `,
  shrine: `
    .....o.....
    ....ooo....
    .....#.....
    ....###....
    ....#+#....
    ....#+#....
    ..#######..
    ..#+++++#..
    ..#+++++#..
    .#########.
  `,
  rest: `
    .....o.....
    ....ooo....
    ...oo+oo...
    ...o+++o...
    ....o+o....
    .#.......#.
    ..##...##..
    ....###....
    ..##...##..
    .#.......#.
  `,
  merchant: `
    .....#.....
    ###########
    .#...#...#.
    #.#..#..#.#
    #.#..#..#.#
    ###..#..###
    .....#.....
    ....###....
    ...#####...
  `,
  event: `
    ...#####...
    ..##...##..
    ..##...##..
    .......##..
    .....###...
    ....##.....
    ....##.....
    ...........
    ....##.....
    ....##.....
  `,
  exit: `
    ..#.....#..
    ..#######..
    ..#.....#..
    ..#.....#..
    ..#######..
    ..#.....#..
    ..#.....#..
    ..#######..
    ..#.....#..
    ..#.....#..
  `,
};

const glyphCache = new Map<string, PixelBuffer>();

function glyph(type: Exclude<RoomType, 'boss'>, ink: number, mid: number, red: number): PixelBuffer {
  const key = `${type}|${ink}|${mid}|${red}`;
  let g = glyphCache.get(key);
  if (!g) {
    g = parseSprite(GLYPH_ROWS[type], { '#': ink, '+': mid, o: red });
    glyphCache.set(key, g);
  }
  return g;
}

/** Crowned skull for the boss node (~22 px), drawn procedurally in ink. */
function bossGlyph(g: PixelBuffer, cx: number, cy: number, ink: number, red: number): void {
  // crown
  for (let i = -3; i <= 3; i++) {
    const h = i % 2 === 0 ? 5 : 3;
    g.vline(cx + i * 2, cy - 12 - h, cy - 11, ink);
  }
  g.hline(cx - 7, cx + 7, cy - 11, ink);
  // skull
  for (let y = -10; y <= 9; y++) {
    for (let x = -9; x <= 9; x++) {
      const cr = (x / 9.5) ** 2 + ((y + 1) / 8.5) ** 2 < 1;
      const jaw = Math.abs(x) <= 5 && y > 4 && y <= 9;
      if (!cr && !jaw) continue;
      const eye = ((x + 4) / 2.8) ** 2 + ((y - 0) / 3) ** 2 < 1 || ((x - 4) / 2.8) ** 2 + ((y - 0) / 3) ** 2 < 1;
      const nose = Math.abs(x) < 1.5 && y > 3 && y < 6;
      const teeth = y === 7 && Math.abs(x) <= 5 && x % 2 === 0;
      const edge = !((((x + 1) / 9.5) ** 2 + ((y + 1) / 8.5) ** 2 < 1) && ((((x - 1) / 9.5) ** 2 + ((y + 1) / 8.5) ** 2 < 1)) && (((x / 9.5) ** 2 + ((y) / 8.5) ** 2 < 1)) && (((x / 9.5) ** 2 + ((y + 2) / 8.5) ** 2 < 1)));
      if (eye) g.set(cx + x, cy + y, red);
      else if (nose || teeth || (edge && cr)) g.set(cx + x, cy + y, ink);
      else if (jaw && (Math.abs(x) === 5 || y === 9)) g.set(cx + x, cy + y, ink);
    }
  }
}

// ---- parchment ---------------------------------------------------------------------------------------------------

const parchments = new Map<string, PixelBuffer>();

/** The table, the parchment with burnt edges, stains, creases, the compass rose and the bone pins (cached). */
function parchment(map: LevelMap, title: string): PixelBuffer {
  const key = `${map.dungeon}|${map.depth}|${map.seed}|${title}`;
  let p = parchments.get(key);
  if (p) return p;
  const g = new PixelBuffer(ROOM_W, ROOM_H);
  const rng = prng(map.seed ^ 0x5eed);
  // the table: dark wood, planks, worn
  g.fillRect(0, 0, ROOM_W, ROOM_H, (x, y) => {
    const plank = Math.floor(y / 46);
    const seam = y % 46 === 0;
    const n = valueNoise2(x / 30, y / 2 + plank * 7, 3) * 0.8 + valueNoise2(x / 4, y / 1.2, 4) * 0.4;
    return seam ? R[0]! : ramp('rust', 1 + n * 1.1 + (bayer4(x, y) - 0.5) * 0.4);
  });
  // the sheet: ragged, burnt edge (rust -> ink), mottled bone
  const px0 = 22;
  const py0 = 10;
  const px1 = 618;
  const py1 = 290;
  const edgeD = (x: number, y: number) => {
    const d = Math.min(x - px0, px1 - x, y - py0, py1 - y);
    return d + (fbm2(x / 9, y / 9, 11) - 0.5) * 14;
  };
  for (let y = 0; y < ROOM_H; y++) {
    for (let x = 0; x < ROOM_W; x++) {
      const d = edgeD(x, y);
      if (d < 0) continue;
      let c: number;
      if (d < 1.2) c = INK;
      else if (d < 3) c = R[2]!;
      else if (d < 5) c = R[4]!;
      else {
        const m = fbm2(x / 40, y / 30, 21) * 1.2 + valueNoise2(x / 6, y / 6, 22) * 0.4;
        const age = Math.max(0, 1 - d / 40) * 1.4;
        c = ramp('bone', 5.4 - m - age + (bayer8(x, y) - 0.5) * 0.7);
      }
      g.set(x, y, c);
    }
  }
  // fold creases
  for (const fx of [Math.round(ROOM_W / 3), Math.round((2 * ROOM_W) / 3)]) {
    for (let y = py0 + 4; y < py1 - 4; y++) if (g.get(fx, y) !== INK && edgeD(fx, y) > 4) {
      g.set(fx, y, B[3]!);
      g.set(fx + 1, y, B[6]!);
    }
  }
  for (let x = px0 + 4; x < px1 - 4; x++) if (edgeD(x, 150) > 4) {
    g.set(x, 150, B[3]!);
    g.set(x, 151, B[6]!);
  }
  // stains: a wine/blood ring and splotches
  const ring = (cx: number, cy: number, r: number, col: number) => {
    for (let a = 0; a < Math.PI * 2; a += 0.02) {
      const rr = r + Math.sin(a * 3) * 1.2;
      const x = Math.round(cx + Math.cos(a) * rr);
      const y = Math.round(cy + Math.sin(a) * rr);
      if (edgeD(x, y) > 5 && noise3(Math.round(a * 30), 0, 3) < 0.8) g.set(x, y, col);
    }
  };
  ring(rng.int(460, 560), rng.int(200, 260), 18, BL[3]!);
  ring(rng.int(80, 160), rng.int(220, 260), 13, R[3]!);
  for (let i = 0; i < 5; i++) {
    const sx = rng.int(60, 580);
    const sy = rng.int(40, 270);
    const r = rng.int(3, 9);
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y < r * r * (0.6 + noise3(x, y, i) * 0.6) && edgeD(sx + x, sy + y) > 5) g.set(sx + x, sy + y, i % 2 ? B[3]! : R[4]!);
  }
  // faint ruled grid of the cartographer
  for (let x = px0 + 20; x < px1; x += 40) for (let y = py0 + 30; y < py1 - 10; y += 3) if (edgeD(x, y) > 6) g.set(x, y, B[4]!);
  // compass rose: a skull-sun with rays, bottom right of the sheet
  const cx = 566;
  const cy = 246;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const len = i % 4 === 0 ? 22 : i % 2 === 0 ? 14 : 9;
    g.line(cx, cy, Math.round(cx + Math.cos(a) * len), Math.round(cy + Math.sin(a) * len), i % 4 === 0 ? R[1]! : B[3]!);
  }
  g.blit(SKULLS[0]!, cx - 3, cy - 3, { map: (c) => (c === S[0]! ? R[1]! : dimBone(1)(c)) });
  drawText(g, 'N', cx - 1, cy - 30, R[1]!);
  // header: the name of the place and the depth, an ink rule with a quatrefoil
  const name = `${DUNGEON_NAME[map.dungeon] ?? map.dungeon.toUpperCase()}`;
  const head = textBuffer(name, R[1]!, { scale: 2, outline: false });
  g.blit(head, Math.round(ROOM_W / 2 - head.w / 2), 22);
  const sub = title || `DEPTH ${map.depth}`;
  drawText(g, sub, Math.round(ROOM_W / 2 - textWidth(sub) / 2), 40, BL[3]!);
  for (let x = 170; x < 470; x++) if (Math.abs(x - 320) > 6) g.set(x, 50, (x & 3) === 0 ? B[3]! : R[2]!);
  g.strokeEllipse(316, 47, 9, 7, R[2]!);
  g.set(320, 50, BL[4]!);
  // the legend strip at the bottom
  const legend: [Exclude<RoomType, 'boss'>, string][] = [
    ['combat', 'FIGHT'],
    ['elite', 'ELITE'],
    ['treasure', 'CHEST'],
    ['curio', 'CURIO'],
    ['trap', 'TRAP'],
    ['shrine', 'SHRINE'],
    ['rest', 'REST'],
    ['merchant', 'PEDDLER'],
    ['event', 'EVENT'],
    ['exit', 'LADDER'],
  ];
  let lx = 56;
  for (const [type, label] of legend) {
    const gl = glyph(type, R[1]!, B[3]!, BL[3]!);
    g.blit(gl, lx, 276 - gl.h);
    drawText(g, label, lx + gl.w + 3, 271, R[1]!);
    lx += gl.w + textWidth(label) + 12;
  }
  // bone inlays: femur bars along the table edge and skull pins holding the sheet's corners
  for (const [x, y] of [
    [px0 + 6, py0 + 6],
    [px1 - 6, py0 + 6],
    [px0 + 6, py1 - 8],
    [px1 - 6, py1 - 8],
  ] as const) {
    const pin = new PixelBuffer(16, 16);
    pin.blit(SKULLS[(x + y) % 3]!, 4, 4);
    outline(pin);
    g.blit(pin, x - 7, y - 7);
    g.set(x, y + 1, ST(2));
  }
  for (let x = 6; x < ROOM_W - 6; x += 22) {
    const y = 300 + ((x / 22) % 2 === 0 ? 0 : 1);
    if (x > 200 && x < 440) continue;
    g.hline(x + 2, x + 16, y + 1, B[3]!);
    g.hline(x + 2, x + 16, y + 2, B[1]!);
    g.fillRect(x, y, 3, 4, B[4]!);
    g.fillRect(x + 16, y, 3, 4, B[3]!);
  }
  parchments.set(key, (p = g));
  if (parchments.size > 6) parchments.delete(parchments.keys().next().value!);
  return p;
}

function ST(i: number): number {
  return PAL.steel[i]!;
}

// ---- paths -------------------------------------------------------------------------------------------------------

type Stroke = 'travelled' | 'open' | 'dotted';

/** A hand-inked stroke from a to b: slight wobble, solid / dashed / dotted. */
function stroke(g: PixelBuffer, a: { x: number; y: number }, b: { x: number; y: number }, kind: Stroke, seed: number, t: number): void {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const nx = -(b.y - a.y) / Math.max(1, len);
  const ny = (b.x - a.x) / Math.max(1, len);
  const steps = Math.ceil(len * 1.5);
  const march = kind === 'open' ? Math.floor(t / 120) % 6 : 0;
  for (let i = 0; i <= steps; i++) {
    const s = i / steps;
    const d = s * len;
    if (d < 11 || d > len - 11) continue;
    const wob = Math.sin(s * Math.PI) * (noise3(seed, 0, 1) - 0.5) * 8 + Math.sin(s * 9 + seed) * 0.6;
    const x = Math.round(a.x + (b.x - a.x) * s + nx * wob);
    const y = Math.round(a.y + (b.y - a.y) * s + ny * wob);
    if (kind === 'travelled') {
      g.set(x, y, BL[3]!);
      g.set(x, y + 1, BL[2]!);
    } else if (kind === 'open') {
      if ((Math.floor(d / 3) + 6 - march) % 6 < 4) {
        g.set(x, y, G[3]!);
        g.set(x, y + 1, R[1]!);
      }
    } else if (Math.floor(d) % 4 === 0) g.set(x, y, R[2]!);
  }
}

// ---- nodes -------------------------------------------------------------------------------------------------------

function drawNode(g: PixelBuffer, n: MapNode, p: { x: number; y: number }, v: NodeVisual, hover: boolean, t: number, fog: number): void {
  const boss = n.type === 'boss';
  const r = boss ? 15 : 10;
  const { x, y } = p;
  if (fog > 0.85 && !boss && v === 'unknown') {
    // lost in the fog: only a faint mark
    if (bayer4(x, y) < 0.5) g.set(x, y, R[3]!);
    return;
  }
  // parchment disc, darker for visited
  const disc = v === 'visited' ? B[3]! : v === 'unknown' ? B[4]! : B[6]!;
  for (let yy = -r; yy <= r; yy++) {
    for (let xx = -r; xx <= r; xx++) {
      const d = Math.hypot(xx, yy);
      if (d > r + 0.5) continue;
      if (d > r - 1) g.set(x + xx, y + yy, v === 'unknown' ? ((Math.round(Math.atan2(yy, xx) * 8) & 1) === 0 ? R[2]! : disc) : R[1]!);
      else g.set(x + xx, y + yy, d > r - 3 && xx + yy > 0 ? B[4]! : disc);
    }
  }
  const ink = v === 'visited' ? R[2]! : R[0]!;
  const mid = v === 'visited' ? B[3]! : R[2]!;
  if (boss) bossGlyph(g, x, y + 1, ink, BL[4]!);
  else if (v === 'unknown') {
    const q = textBuffer('?', R[2]!, { scale: 2, outline: false });
    g.blit(q, x - Math.floor(q.w / 2), y - Math.floor(q.h / 2));
  } else {
    const gl = glyph(n.type as Exclude<RoomType, 'boss'>, ink, mid, BL[4]!);
    g.blit(gl, x - Math.floor(gl.w / 2), y - Math.floor(gl.h / 2));
  }
  const pulse = (Math.sin(t / 260) + 1) / 2;
  if (v === 'visited') {
    // struck through in red ink
    g.line(x - r + 2, y + r - 3, x + r - 2, y - r + 3, BL[3]!);
    g.line(x - r + 3, y + r - 3, x + r - 2, y - r + 4, BL[2]!);
  } else if (v === 'current') {
    // a blood-wax ring and the hunter's pin
    for (let a = 0; a < Math.PI * 2; a += 0.03) {
      const rr = r + 3 + (Math.sin(a * 5) > 0.7 ? 1 : 0);
      g.set(Math.round(x + Math.cos(a) * rr), Math.round(y + Math.sin(a) * rr), BL[4]!);
      g.set(Math.round(x + Math.cos(a) * (rr + 1)), Math.round(y + Math.sin(a) * (rr + 1)), BL[2]!);
    }
    const py = y - r - 14 - Math.round(pulse * 2);
    g.vline(x, py, y - r - 2, R[1]!);
    g.fillRect(x - 3, py - 4, 7, 6, BL[5]!);
    g.hline(x - 3, x + 3, py - 4, BL[6]!);
    g.set(x - 2, py - 3, BL[7]!);
  } else if (v === 'reachable' || hover) {
    const rr = r + 3 + (hover ? 1 : Math.round(pulse));
    for (let a = 0; a < Math.PI * 2; a += 0.03) {
      const px = Math.round(x + Math.cos(a) * rr);
      const py2 = Math.round(y + Math.sin(a) * rr);
      if (hover || (Math.floor(a * 6 + t / 200) & 1) === 0) g.set(px, py2, hover ? G[5]! : G[4]!);
    }
  }
}

// ---- fog ---------------------------------------------------------------------------------------------------------

function frontierRow(map: LevelMap, s: LevelMapState): number {
  let f = 0;
  for (const n of map.nodes) {
    if (n.visited || n.revealed || n.id === s.position || s.reachable?.includes(n.id)) f = Math.max(f, n.row);
  }
  return f;
}

function drawFog(g: PixelBuffer, map: LevelMap, s: LevelMapState, rect: MapRect, t: number): (row: number) => number {
  const front = frontierRow(map, s);
  const rows = Math.max(2, map.rows);
  const dx = rect.w / (rows - 1);
  const fogOf = (row: number) => Math.max(0, Math.min(1, (row - front - 0.5) / 1.6));
  const x0 = Math.round(rect.x + (front + 0.5) * dx);
  const drift = Math.floor(t / 90);
  for (let y = 14; y < 262; y++) {
    for (let x = Math.max(24, x0); x < 616; x++) {
      const row = (x - rect.x) / dx;
      const f = fogOf(row);
      if (f <= 0) continue;
      const n = fbm2((x + drift) / 26, y / 18, 41, 3);
      const k = f * (0.55 + n * 0.7);
      const c = g.get(x, y);
      if (c === INK || (c >>> 24) === 0) continue;
      if (k > 0.9 + bayer8(x, y) * 0.3) g.set(x, y, B[2]!);
      else if (k > 0.45 + bayer8(x, y) * 0.5) g.set(x, y, B[3]!);
    }
  }
  return fogOf;
}

// ---- entry points ------------------------------------------------------------------------------------------------

/** Render the whole map screen art (640×360, on-palette). */
export function renderLevelMap(map: LevelMap, state: LevelMapState = {}): PixelBuffer {
  const t = state.t ?? 0;
  const rect = state.rect ?? MAP_RECT;
  const g = parchment(map, state.title ?? '').clone();
  const pos = levelMapLayout(map, rect);
  const byId = new Map(map.nodes.map((n) => [n.id, n] as const));
  // paths under the nodes
  for (const n of map.nodes) {
    const a = pos.get(n.id)!;
    for (const id of n.next) {
      const m = byId.get(id);
      if (!m) continue;
      const b = pos.get(id)!;
      const travelled = (n.visited || n.id === state.position) && (m.visited || m.id === state.position);
      const open = n.id === state.position && !!state.reachable?.includes(id);
      const first = state.position == null && n.row === 0;
      stroke(g, a, b, travelled ? 'travelled' : open ? 'open' : 'dotted', hash3(n.row, n.col, m.col), t);
      void first;
    }
  }
  const fogOf = drawFog(g, map, state, rect, t);
  for (const n of map.nodes) {
    const v = nodeVisual(n, state);
    drawNode(g, n, pos.get(n.id)!, v, state.hover === n.id, t, n.type === 'boss' ? 0 : fogOf(n.row));
  }
  return g;
}

/** Draw the map screen art into a canvas context at (0, 0). */
export function drawLevelMap(ctx: AnyCtx, map: LevelMap, state: LevelMapState = {}): void {
  putBuffer(ctx, renderLevelMap(map, state));
}

/** A small deterministic sample map (gallery / tests): `rows` rows, 2–4 nodes each, a boss at the end. */
export function sampleLevelMap(seed = 7, rows = 11, dungeon: LevelMap['dungeon'] = 'ossuary', depth = 2): LevelMap {
  const rng = prng(seed);
  const types: RoomType[] = ['combat', 'combat', 'combat', 'elite', 'treasure', 'curio', 'trap', 'shrine', 'rest', 'merchant', 'event', 'exit'];
  const nodes: MapNode[] = [];
  const rowsIds: string[][] = [];
  for (let r = 0; r < rows; r++) {
    const n = r === rows - 1 ? 1 : r === 0 ? rng.int(2, 3) : rng.int(2, 4);
    const ids: string[] = [];
    for (let c = 0; c < n; c++) {
      const id = `r${r}c${c}`;
      ids.push(id);
      nodes.push({ id, row: r, col: c, type: r === rows - 1 ? 'boss' : r === rows - 2 ? 'rest' : r === 0 ? 'combat' : rng.pick(types), next: [], revealed: r < 4, visited: false, jx: rng.range(-0.5, 0.5), jy: rng.range(-0.5, 0.5) });
    }
    rowsIds.push(ids);
  }
  const byId = new Map(nodes.map((n) => [n.id, n] as const));
  for (let r = 0; r + 1 < rows; r++) {
    const cur = rowsIds[r]!;
    const nxt = rowsIds[r + 1]!;
    cur.forEach((id, i) => {
      const lo = Math.floor((i / cur.length) * nxt.length);
      const hi = Math.min(nxt.length - 1, Math.floor(((i + 1) / cur.length) * nxt.length));
      for (let j = lo; j <= hi; j++) byId.get(id)!.next.push(nxt[j]!);
    });
    nxt.forEach((id, j) => {
      if (!cur.some((c) => byId.get(c)!.next.includes(id))) byId.get(cur[Math.min(cur.length - 1, Math.floor((j / nxt.length) * cur.length))]!)!.next.push(id);
    });
  }
  return { dungeon, depth, seed, rows, nodes, bossId: rowsIds[rows - 1]![0]! };
}
