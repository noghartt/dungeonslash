// The level map (GDD §9.1, ADR 0009; coordinator ruling #454): the layered DAG as a hand-inked chart on a
// parchment sheet pinned to a dark desk, read LEFT (entrance) to RIGHT (the boss) with the whole level on the
// 640×360 screen. Node sigils per room type in five states — unknown (?), known, current (blood-wax ring + pin),
// visited (struck through in red ink), reachable (gold ring, pulsing); hover brightens, selected rings solid.
// The walked trail is blood ink, the open moves dashed gold, the rest dotted; columns nobody has seen lie under
// fog. No legend or text but the boss label: the map screen's panels carry the key (ui-run).
//
//   const lay = layoutLevelMap(run.map);                       // hit-testing: lay.nodes[id] = { x, y, r }
//   drawLevelMap(frame, run.map, { states, trail, hover, light: run.light, t });   // 640×360, lit, clamped

import { PixelBuffer } from '../pixel/buffer';
import { bayer4, bayer8 } from '../pixel/dither';
import { drawText, textBuffer, textWidth } from '../pixel/font';
import { LightMap } from '../pixel/light';
import { INK, PAL, ramp } from '../pixel/palette';
import { outline, quantize } from '../pixel/post';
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

/** Default chart area: the map screen's (HUD strip above, key and "the way on" panels below). */
export const MAP_RECT: MapRect = { x: 8, y: 30, w: 624, h: 220 };

export interface LevelMapView {
  /** where the chart's nodes sit (default MAP_RECT); the parchment sheet frames it */
  rect?: MapRect;
  /** state of every node, computed by the map screen from `availableMoves` (no rules here) */
  states: Record<RoomId, NodeVisual>;
  /** what each sigil shows (default: its type once revealed or visited, else 'unknown') */
  shows?: Record<RoomId, RoomType | 'unknown'>;
  /** the walked path in order, the current room last (blood ink) */
  trail: readonly RoomId[];
  hover?: RoomId | null;
  selected?: RoomId | null;
  /** the run's light 0..100: the desk's candlelight and vignette */
  light?: number;
  /** drawn under the boss sigil (e.g. the boss's name) */
  bossLabel?: string;
  t: number;
}

const NODE_R = 10;
const BOSS_R = 15;

// ---- layout ------------------------------------------------------------------------------------------------------

/**
 * Node centres and radii for a chart rect: rows become columns left → right (row 0 at the left, the boss alone
 * at the right edge), nodes of a row spread vertically, nudged by the map's hand-drawn jitter. Pure; the map
 * screen hit-tests with it.
 */
export function layoutLevelMap(map: LevelMap, rect: MapRect = MAP_RECT): { nodes: Record<RoomId, { x: number; y: number; r: number }>; bounds: MapRect } {
  const nodes: Record<RoomId, { x: number; y: number; r: number }> = {};
  const rows = Math.max(2, map.rows);
  const perRow = new Map<number, MapNode[]>();
  for (const n of map.nodes) {
    const list = perRow.get(n.row) ?? [];
    list.push(n);
    perRow.set(n.row, list);
  }
  const padX = BOSS_R + 6;
  const padY = NODE_R + 8;
  const dx = (rect.w - padX * 2) / (rows - 1);
  const maxN = Math.max(1, ...[...perRow.values()].map((l) => l.length));
  const dy = Math.min(64, (rect.h - padY * 2) / Math.max(1, maxN - 1 || 1));
  for (const [row, list] of perRow) {
    list.sort((a, b) => a.col - b.col);
    list.forEach((n, i) => {
      const boss = n.type === 'boss';
      const jx = boss ? 0 : n.jx * Math.min(dx * 0.26, 10);
      const jy = boss ? 0 : n.jy * Math.min(dy * 0.26, 10);
      const x = rect.x + padX + row * dx + jx;
      const y = rect.y + rect.h / 2 + (list.length > 1 ? (i - (list.length - 1) / 2) * dy : 0) + jy;
      nodes[n.id] = { x: Math.round(x), y: Math.round(y), r: boss ? BOSS_R : NODE_R };
    });
  }
  return { nodes, bounds: { ...rect } };
}

/** The node under a screen point (within its sigil), or null. */
export function levelMapHit(map: LevelMap, x: number, y: number, rect: MapRect = MAP_RECT): RoomId | null {
  const { nodes } = layoutLevelMap(map, rect);
  let best: RoomId | null = null;
  let bestD = Infinity;
  for (const [id, p] of Object.entries(nodes)) {
    const d = Math.hypot(x - p.x, y - p.y);
    if (d <= p.r + 1 && d < bestD) {
      best = id;
      bestD = d;
    }
  }
  return best;
}

/**
 * A view for a run's position (gallery and tests; the map screen builds its own from the sim's moves):
 * current / reachable (the moves given) / visited / known / unknown, the trail as the visited chain.
 */
export function levelMapView(map: LevelMap, position: RoomId | null, reachable: readonly RoomId[], t = 0, trail: readonly RoomId[] = []): LevelMapView {
  const states: Record<RoomId, NodeVisual> = {};
  for (const n of map.nodes) states[n.id] = n.id === position ? 'current' : reachable.includes(n.id) ? 'reachable' : n.visited ? 'visited' : n.revealed ? 'known' : 'unknown';
  return { states, trail, t };
}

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

// ---- the desk and the sheet ------------------------------------------------------------------------------------

const sheets = new Map<string, PixelBuffer>();

/** The desk (dark wood), the sheet framing `rect` (mottled, burnt edges, creases, stains, a ruled grid, a skull-sun
 * compass in a corner) and skull pins at its corners. Cached per rect and seed. */
function sheet(rect: MapRect, seed: number): PixelBuffer {
  const key = `${rect.x}|${rect.y}|${rect.w}|${rect.h}|${seed}`;
  let p = sheets.get(key);
  if (p) return p;
  const g = new PixelBuffer(ROOM_W, ROOM_H);
  const rng = prng(seed ^ 0x5eed);
  g.fillRect(0, 0, ROOM_W, ROOM_H, (x, y) => {
    const plank = Math.floor(y / 46);
    if (y % 46 === 0) return R[0]!;
    const n = valueNoise2(x / 30, y / 2 + plank * 7, 3) * 0.8 + valueNoise2(x / 4, y / 1.2, 4) * 0.4;
    return ramp('rust', 1 + n * 1.1 + (bayer4(x, y) - 0.5) * 0.4);
  });
  const px0 = Math.max(1, rect.x - 6);
  const py0 = Math.max(1, rect.y - 8);
  const px1 = Math.min(ROOM_W - 2, rect.x + rect.w + 6);
  const py1 = Math.min(ROOM_H - 2, rect.y + rect.h + 8);
  const edgeD = (x: number, y: number) => Math.min(x - px0, px1 - x, y - py0, py1 - y) + (fbm2(x / 9, y / 9, 11) - 0.5) * 10;
  for (let y = py0 - 6; y <= py1 + 6; y++) {
    for (let x = px0 - 6; x <= px1 + 6; x++) {
      const d = edgeD(x, y);
      if (d < 0) continue;
      let c: number;
      if (d < 1.2) c = INK;
      else if (d < 3) c = R[2]!;
      else if (d < 5) c = R[4]!;
      else {
        const m = fbm2(x / 40, y / 30, 21) * 1.2 + valueNoise2(x / 6, y / 6, 22) * 0.4;
        const age = Math.max(0, 1 - d / 34) * 1.4;
        c = ramp('bone', 5.4 - m - age + (bayer8(x, y) - 0.5) * 0.7);
      }
      g.set(x, y, c);
    }
  }
  // fold creases: thirds across, half down
  for (const fx of [Math.round(px0 + (px1 - px0) / 3), Math.round(px0 + (2 * (px1 - px0)) / 3)]) {
    for (let y = py0 + 4; y < py1 - 4; y++) if (edgeD(fx, y) > 4) {
      g.set(fx, y, B[3]!);
      g.set(fx + 1, y, B[6]!);
    }
  }
  const fy = Math.round((py0 + py1) / 2);
  for (let x = px0 + 4; x < px1 - 4; x++) if (edgeD(x, fy) > 4) {
    g.set(x, fy, B[3]!);
    g.set(x, fy + 1, B[6]!);
  }
  // stains: a wine ring, a rust ring, blotches
  const ring = (cx: number, cy: number, r: number, col: number) => {
    for (let a = 0; a < Math.PI * 2; a += 0.02) {
      const rr = r + Math.sin(a * 3) * 1.2;
      const x = Math.round(cx + Math.cos(a) * rr);
      const y = Math.round(cy + Math.sin(a) * rr);
      if (edgeD(x, y) > 5 && noise3(Math.round(a * 30), 0, 3) < 0.8) g.set(x, y, col);
    }
  };
  ring(rng.int(px0 + 60, px1 - 60), rng.int(py0 + 30, py1 - 30), 16, BL[3]!);
  ring(rng.int(px0 + 40, px1 - 40), rng.int(py0 + 30, py1 - 30), 11, R[3]!);
  for (let i = 0; i < 5; i++) {
    const sx = rng.int(px0 + 20, px1 - 20);
    const sy = rng.int(py0 + 12, py1 - 12);
    const r = rng.int(3, 8);
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y < r * r * (0.6 + noise3(x, y, i) * 0.6) && edgeD(sx + x, sy + y) > 5) g.set(sx + x, sy + y, i % 2 ? B[3]! : R[4]!);
  }
  // the cartographer's faint ruled grid
  for (let x = px0 + 20; x < px1; x += 40) for (let y = py0 + 8; y < py1 - 6; y += 3) if (edgeD(x, y) > 6) g.set(x, y, B[4]!);
  // a skull-sun compass in the lower-left corner of the sheet
  const cx = px0 + 30;
  const cy = py1 - 26;
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const len = i % 4 === 0 ? 18 : i % 2 === 0 ? 11 : 7;
    g.line(cx, cy, Math.round(cx + Math.cos(a) * len), Math.round(cy + Math.sin(a) * len), i % 4 === 0 ? R[2]! : B[3]!);
  }
  g.blit(SKULLS[0]!, cx - 3, cy - 3, { map: (c) => (c === S[0]! ? R[1]! : dimBone(1)(c)) });
  // skull pins holding the sheet's corners
  for (const [x, y] of [
    [px0 + 6, py0 + 6],
    [px1 - 6, py0 + 6],
    [px0 + 6, py1 - 7],
    [px1 - 6, py1 - 7],
  ] as const) {
    const pin = new PixelBuffer(16, 16);
    pin.blit(SKULLS[(x + y) % 3]!, 4, 4);
    outline(pin);
    g.blit(pin, x - 7, y - 7);
  }
  sheets.set(key, (p = g));
  if (sheets.size > 6) sheets.delete(sheets.keys().next().value!);
  return p;
}

// ---- strokes -----------------------------------------------------------------------------------------------------

type Stroke = 'walked' | 'open' | 'known' | 'fog';

/** A hand-inked stroke from a to b, clear of both sigils: solid blood ink / dashed gold (marching) / dotted. */
function stroke(g: PixelBuffer, a: { x: number; y: number; r: number }, b: { x: number; y: number; r: number }, kind: Stroke, seed: number, t: number): void {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const nx = -(b.y - a.y) / Math.max(1, len);
  const ny = (b.x - a.x) / Math.max(1, len);
  const steps = Math.ceil(len * 1.5);
  const march = kind === 'open' ? Math.floor(t / 120) % 6 : 0;
  for (let i = 0; i <= steps; i++) {
    const s = i / steps;
    const d = s * len;
    if (d < a.r + 2 || d > len - b.r - 2) continue;
    const wob = Math.sin(s * Math.PI) * (noise3(seed, 0, 1) - 0.5) * 7 + Math.sin(s * 9 + seed) * 0.6;
    const x = Math.round(a.x + (b.x - a.x) * s + nx * wob);
    const y = Math.round(a.y + (b.y - a.y) * s + ny * wob);
    if (kind === 'walked') {
      g.set(x, y, BL[3]!);
      g.set(x, y + 1, BL[2]!);
    } else if (kind === 'open') {
      if ((Math.floor(d / 3) + 6 - march) % 6 < 4) {
        g.set(x, y, G[3]!);
        g.set(x, y + 1, R[1]!);
      }
    } else if (kind === 'known') {
      if (Math.floor(d) % 4 === 0) g.set(x, y, R[2]!);
    } else if (Math.floor(d) % 6 === 0) g.set(x, y, R[3]!);
  }
}

// ---- sigils ------------------------------------------------------------------------------------------------------

function drawSigil(g: PixelBuffer, x: number, y: number, r: number, shows: RoomType | 'unknown', v: NodeVisual, hover: boolean, selected: boolean, t: number): void {
  const boss = shows === 'boss';
  const unknown = shows === 'unknown';
  // parchment disc (darker once walked)
  const disc = v === 'visited' ? B[3]! : unknown ? B[4]! : hover ? B[7]! : B[6]!;
  for (let yy = -r; yy <= r; yy++) {
    for (let xx = -r; xx <= r; xx++) {
      const d = Math.hypot(xx, yy);
      if (d > r + 0.5) continue;
      if (d > r - 1) g.set(x + xx, y + yy, unknown ? ((Math.round(Math.atan2(yy, xx) * 8) & 1) === 0 ? R[2]! : disc) : R[1]!);
      else g.set(x + xx, y + yy, d > r - 3 && xx + yy > 0 ? B[4]! : disc);
    }
  }
  const ink = v === 'visited' ? R[2]! : R[0]!;
  const mid = v === 'visited' ? B[3]! : R[2]!;
  if (boss) bossGlyph(g, x, y + 1, ink, BL[4]!);
  else if (unknown) {
    const q = textBuffer('?', v === 'reachable' ? R[1]! : R[2]!, { scale: 2, outline: false });
    g.blit(q, x - Math.floor(q.w / 2), y - Math.floor(q.h / 2));
  } else {
    const gl = glyph(shows as Exclude<RoomType, 'boss'>, ink, mid, BL[4]!);
    g.blit(gl, x - Math.floor(gl.w / 2), y - Math.floor(gl.h / 2));
  }
  const pulse = (Math.sin(t / 260) + 1) / 2;
  if (v === 'visited') {
    g.line(x - r + 2, y + r - 3, x + r - 2, y - r + 3, BL[3]!);
    g.line(x - r + 3, y + r - 3, x + r - 2, y - r + 4, BL[2]!);
  } else if (v === 'current') {
    for (let a = 0; a < Math.PI * 2; a += 0.03) {
      const rr = r + 3 + (Math.sin(a * 5) > 0.7 ? 1 : 0);
      g.set(Math.round(x + Math.cos(a) * rr), Math.round(y + Math.sin(a) * rr), BL[4]!);
      g.set(Math.round(x + Math.cos(a) * (rr + 1)), Math.round(y + Math.sin(a) * (rr + 1)), BL[2]!);
    }
    const py = y - r - 13 - Math.round(pulse * 2);
    g.vline(x, py, y - r - 2, R[1]!);
    g.fillRect(x - 3, py - 4, 7, 6, BL[5]!);
    g.hline(x - 3, x + 3, py - 4, BL[6]!);
    g.set(x - 2, py - 3, BL[7]!);
  }
  if (v === 'reachable' || hover || selected) {
    const rr = r + 3 + (hover || selected ? 1 : Math.round(pulse));
    for (let a = 0; a < Math.PI * 2; a += 0.03) {
      const px = Math.round(x + Math.cos(a) * rr);
      const py2 = Math.round(y + Math.sin(a) * rr);
      const solid = selected || hover;
      if (solid || (Math.floor(a * 6 + t / 200) & 1) === 0) g.set(px, py2, selected ? G[6]! : hover ? G[5]! : G[4]!);
      if (selected) g.set(Math.round(x + Math.cos(a) * (rr + 1)), Math.round(y + Math.sin(a) * (rr + 1)), G[3]!);
    }
  }
}

// ---- entry points ------------------------------------------------------------------------------------------------

const lms = new Map<number, LightMap>();

/** The desk's candlelight for a light meter: ambient and vignette (a dim run darkens the edges of the sheet). */
function deskLight(light: number): LightMap {
  const m = Math.max(0, Math.min(100, Math.round(light))) ;
  const bucket = Math.round(m / 10) * 10;
  let lm = lms.get(bucket);
  if (!lm) {
    const k = bucket / 100;
    lm = new LightMap(ROOM_W, ROOM_H, { ambient: [0.62 + 0.3 * k, 0.57 + 0.28 * k, 0.56 + 0.2 * k], steps: 6, edge: 0.45, vignette: 0.25 + 0.35 * (1 - k) });
    lm.setStatic([{ x: 320, y: 140, radius: 560, color: [0.7, 0.58, 0.42], intensity: 0.18 + 0.2 * k, squash: 0.55, falloff: 0.8 }]);
    lms.set(bucket, lm);
  }
  return lm;
}

/** Draw the whole map screen art (desk, sheet, chart) into a 640×360 buffer, lit by the run's light, clamped. */
export function drawLevelMap(target: PixelBuffer, map: LevelMap, view: LevelMapView): void {
  const rect = view.rect ?? MAP_RECT;
  const t = view.t;
  const g = target;
  g.copyFrom(sheet(rect, map.seed));
  const { nodes } = layoutLevelMap(map, rect);
  const byId = new Map(map.nodes.map((n) => [n.id, n] as const));
  const stateOf = (id: RoomId): NodeVisual => view.states[id] ?? 'unknown';
  const showOf = (n: MapNode): RoomType | 'unknown' => view.shows?.[n.id] ?? (n.revealed || n.visited || n.type === 'boss' ? n.type : 'unknown');
  // fog: columns (rows of the DAG) whose every node is still unseen
  const seen = (n: MapNode) => n.revealed || n.visited || stateOf(n.id) !== 'unknown';
  const rowFog: boolean[] = [];
  for (const n of map.nodes) rowFog[n.row] = (rowFog[n.row] ?? true) && !seen(n) && n.type !== 'boss';
  // paths
  const trailPairs = new Set<string>();
  for (let i = 0; i + 1 < view.trail.length; i++) trailPairs.add(`${view.trail[i]}>${view.trail[i + 1]}`);
  const current = view.trail[view.trail.length - 1] ?? map.nodes.find((n) => stateOf(n.id) === 'current')?.id;
  const kinds: Stroke[] = ['fog', 'known', 'open', 'walked'];
  for (const kind of kinds) {
    for (const n of map.nodes) {
      for (const id of n.next) {
        const m = byId.get(id);
        if (!m) continue;
        const k: Stroke = trailPairs.has(`${n.id}>${id}`) ? 'walked' : n.id === current && stateOf(id) === 'reachable' ? 'open' : rowFog[n.row] || rowFog[m.row] ? 'fog' : 'known';
        if (k === kind) stroke(g, nodes[n.id]!, nodes[id]!, k, hash3(n.row, n.col, m.col), t);
      }
    }
  }
  // fog over the unseen columns, drifting
  const rows = Math.max(2, map.rows);
  const colW = (rect.w - (BOSS_R + 6) * 2) / (rows - 1);
  const drift = Math.floor(t / 90);
  const fogAt = (x: number) => {
    const col = Math.round((x - rect.x - (BOSS_R + 6)) / colW);
    const a = rowFog[Math.max(0, Math.min(rows - 1, col))] ? 1 : 0;
    const b = rowFog[Math.max(0, Math.min(rows - 1, col - 1))] ? 1 : 0;
    const f = ((x - rect.x - (BOSS_R + 6)) / colW) - col + 0.5;
    return a * Math.min(1, f + 0.5) + b * Math.max(0, 0.5 - f);
  };
  for (let x = rect.x - 4; x < rect.x + rect.w + 4; x++) {
    const f = fogAt(x);
    if (f <= 0) continue;
    for (let y = rect.y - 6; y < rect.y + rect.h + 6; y++) {
      const c = g.get(x, y);
      if (c === INK || c >>> 24 === 0 || PAL.rust.includes(c)) continue;
      const n = fbm2((x + drift) / 26, y / 18, 41, 3);
      const k = f * (0.55 + n * 0.7);
      if (k > 0.9 + bayer8(x, y) * 0.3) g.set(x, y, B[2]!);
      else if (k > 0.45 + bayer8(x, y) * 0.5) g.set(x, y, B[3]!);
    }
  }
  // sigils
  for (const n of map.nodes) {
    const p = nodes[n.id]!;
    const v = stateOf(n.id);
    if (rowFog[n.row] && v === 'unknown') {
      if (bayer4(p.x, p.y) < 0.5) g.set(p.x, p.y, R[3]!);
      continue;
    }
    drawSigil(g, p.x, p.y, p.r, showOf(n), v, view.hover === n.id, view.selected === n.id, t);
  }
  if (view.bossLabel) {
    const boss = nodes[map.bossId];
    if (boss) {
      const w = textWidth(view.bossLabel);
      drawText(g, view.bossLabel, Math.round(Math.min(rect.x + rect.w - w, Math.max(rect.x, boss.x - w / 2))), boss.y + boss.r + 5, BL[3]!);
    }
  }
  // candlelight over the desk; then the palette clamp
  const lm = deskLight(view.light ?? 100);
  lm.render([], t);
  lm.apply(g);
  quantize(g);
}

/** Render the map screen art into a fresh 640×360 buffer. */
export function renderLevelMap(map: LevelMap, view: LevelMapView): PixelBuffer {
  const g = new PixelBuffer(ROOM_W, ROOM_H);
  drawLevelMap(g, map, view);
  return g;
}

/** A deterministic sample map (gallery / tests): `rows` rows, 2–4 nodes each, the boss alone at the end. */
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
