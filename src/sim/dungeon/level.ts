/**
 * Level maps: seeded layered DAGs (GDD §9.1), Slay-the-Spire-like.
 *
 * Construction (docs/systems/world.md "Generation"):
 *  1. `rows` from the dungeon's range (+1 row every 3 depths, capped); the last row is the boss alone, the row
 *     before it is the camp row (rest sites, maybe a peddler).
 *  2. Every other row gets 2–4 nodes (deeper levels lean wider).
 *  3. Edges between two consecutive rows are a monotone "staircase" walk over both rows: start at the two left
 *     nodes, repeatedly step right in the upper row, the lower row or both, linking the current pair each time.
 *     Every node gets at least one edge in and out, branches and merges appear naturally, and crossings are kept few
 *     (short adjacent crossings are allowed so every road can meet the variety rules; the fewest-crossing candidate wins).
 *  4. Room types are rolled row by row from the dungeon's weights, filtered by placement rules that look at the
 *     row and at the node's parents (no elite on elite, no two merchants in a row, rare single exit…).
 */
import { createRng, hashSeed, type Rng } from '../../core/rng';
import { clamp } from '../../core/math';
import type { DungeonId, RoomType } from '../../data/ids';
import { getDungeon } from '../../data/dungeons';
import type { FloodDef, LevelMap, MapNode, RoomId } from '../types';

/** Room types the generator may roll (boss is placed). */
const ROLLED_TYPES: readonly RoomType[] = ['combat', 'elite', 'treasure', 'curio', 'trap', 'shrine', 'rest', 'merchant', 'event', 'exit'];

/** Rows a level has at a depth: the dungeon range shifted up by one every 3 depths, capped at 12. */
export function rowsForDepth(min: number, max: number, depth: number, rng: Rng): number {
  const shift = Math.floor((Math.max(1, depth) - 1) / 3);
  return clamp(rng.int(min, max) + shift, min, Math.max(max, 12));
}

/** Rounded jitter without −0 (JSON round trips turn −0 into 0). */
const jitter = (rng: Rng, amp: number): number => Math.round(rng.range(-amp, amp) * 100) / 100 + 0;

export const nodeId = (row: number, col: number): RoomId => `r${row}c${col}`;

interface Ctx {
  rows: number;
  row: number;
  parents: MapNode[];
  rowTypes: RoomType[];
  counts: Partial<Record<RoomType, number>>;
  depth: number;
}

/**
 * Placement rules. Returns false when `type` may not go on a node of `row` with these parents.
 *  - row 0: combat only; row 1: no elite / rest / merchant / exit / shrine.
 *  - elite: from 35% of the level on, never on an elite parent, at most 2 + ⌊depth/2⌋ per level.
 *  - rest: from row 3, never on a rest parent, never in the row right before the camp row.
 *  - merchant: from row 2, never on a merchant parent, at most 2 per level, at most 1 per row.
 *  - exit: from the middle of the level, at most one per level, never in the last two rows before the camp.
 *  - treasure: never on a treasure parent; at most 1 per row.
 */
function allowed(type: RoomType, c: Ctx): boolean {
  const { row, rows, parents } = c;
  const parentHas = (t: RoomType): boolean => parents.some((p) => p.type === t);
  const inRow = (t: RoomType): number => c.rowTypes.filter((x) => x === t).length;
  const count = (t: RoomType): number => c.counts[t] ?? 0;
  const camp = rows - 2;
  if (row === 0) return type === 'combat';
  if (row === 1 && (type === 'elite' || type === 'rest' || type === 'merchant' || type === 'exit' || type === 'shrine')) return false;
  switch (type) {
    case 'elite':
      return row >= Math.floor(rows * 0.35) && !parentHas('elite') && count('elite') < 2 + Math.floor(c.depth / 2);
    case 'rest':
      return row >= 3 && row < camp - 1 && !parentHas('rest');
    case 'merchant':
      return row >= 2 && !parentHas('merchant') && count('merchant') < 2 && inRow('merchant') === 0;
    case 'exit':
      return row >= Math.floor(rows / 2) && row < camp - 1 && count('exit') === 0;
    case 'treasure':
      return !parentHas('treasure') && inRow('treasure') === 0;
    case 'shrine':
      return inRow('shrine') === 0;
    default:
      return true;
  }
}

/** Monotone non-crossing edges covering every node of both rows. */
function linkRows(upper: MapNode[], lower: MapNode[], rng: Rng): void {
  let i = 0;
  let j = 0;
  const link = (): void => {
    const a = upper[i] as MapNode;
    const b = lower[j] as MapNode;
    if (!a.next.includes(b.id)) a.next.push(b.id);
  };
  link();
  while (i < upper.length - 1 || j < lower.length - 1) {
    const canI = i < upper.length - 1;
    const canJ = j < lower.length - 1;
    if (canI && canJ) {
      const r = rng.next();
      if (r < 0.3) i++;
      else if (r < 0.6) j++;
      else {
        i++;
        j++;
      }
    } else if (canI) i++;
    else j++;
    link();
  }
}

/** Width of a regular row: 2–4, a little wider on deeper levels. */
function rowWidth(rng: Rng, min: number, max: number, depth: number): number {
  const lo = Math.max(2, min);
  const hi = Math.min(4, Math.max(lo, max));
  const w = rng.int(lo, hi);
  return depth >= 3 && w < hi && rng.chance(0.25) ? w + 1 : w;
}

/** Max attempts at a map that satisfies the variety rules (each attempt is its own seeded stream). */
export const LEVEL_ATTEMPTS = 60;

/** Valid candidates compared for the cleanest drawing (fewest crossing edges). */
export const LEVEL_CANDIDATES = 8;

export function generateLevel(dungeon: DungeonId, depth: number, seed: number): LevelMap {
  let best: LevelMap | null = null;
  let bestCross = Infinity;
  let valid = 0;
  for (let attempt = 0; attempt < LEVEL_ATTEMPTS && valid < LEVEL_CANDIDATES; attempt++) {
    const map = buildLevel(dungeon, depth, seed, attempt);
    if (varietyProblems(map).length > 0 || !map.nodes.some((n) => n.type === 'elite')) continue;
    valid++;
    const c = crossingCount(map);
    if (c < bestCross) {
      best = map;
      bestCross = c;
    }
    if (c === 0) break;
  }
  if (best) return best;
  // no valid candidate (never seen in tests): give every room before the camp a second exit — always valid
  const fallback = buildLevel(dungeon, depth, seed, LEVEL_ATTEMPTS, true);
  if (varietyProblems(fallback).length > 0) throw new Error(`generateLevel: no valid map for ${dungeon} d${depth} s${seed}`);
  return fallback;
}

function buildLevel(dungeon: DungeonId, depth: number, seed: number, attempt: number, everyRoomChooses = false): LevelMap {
  const def = getDungeon(dungeon);
  const rng = createRng(attempt === 0 ? hashSeed(seed >>> 0, 'level', dungeon, depth) : hashSeed(seed >>> 0, 'level', dungeon, depth, attempt));
  const rows = rowsForDepth(def.rows[0], def.rows[1], depth, rng);
  const grid: MapNode[][] = [];
  const counts: Partial<Record<RoomType, number>> = {};

  // 1. nodes per row
  for (let row = 0; row < rows; row++) {
    const width = row === rows - 1 ? 1 : rowWidth(rng, def.nodesPerRow[0], def.nodesPerRow[1], depth);
    const nodes: MapNode[] = [];
    for (let col = 0; col < width; col++) {
      nodes.push({
        id: nodeId(row, col),
        row,
        col,
        type: 'combat',
        next: [],
        revealed: false,
        visited: false,
        jx: jitter(rng, 0.35),
        jy: jitter(rng, 0.3),
      });
    }
    grid.push(nodes);
  }

  // 2. edges
  for (let row = 0; row < rows - 1; row++) linkRows(grid[row] as MapNode[], grid[row + 1] as MapNode[], rng);
  // extra non-crossing branches so most rooms offer a choice (the camp row → boss stays a single step)
  for (let row = 0; row < rows - 2; row++) enrichRows(grid[row] as MapNode[], grid[row + 1] as MapNode[], rng, everyRoomChooses);
  for (const nodes of grid) for (const n of nodes) n.next.sort();
  forceChoices(grid, rows, rng);

  // 3. room types
  const parentsOf = new Map<RoomId, MapNode[]>();
  for (const nodes of grid) for (const n of nodes) for (const id of n.next) parentsOf.set(id, [...(parentsOf.get(id) ?? []), n]);
  const weights = def.roomWeights;
  for (let row = 0; row < rows; row++) {
    const nodes = grid[row] as MapNode[];
    const rowTypes: RoomType[] = [];
    for (const n of nodes) {
      let type: RoomType;
      if (row === rows - 1) type = 'boss';
      else if (row === rows - 2) {
        // Camp row before the boss: rest sites, one peddler when the row is wide.
        type = nodes.length >= 3 && n.col === 1 && !(parentsOf.get(n.id) ?? []).some((p) => p.type === 'merchant') ? 'merchant' : 'rest';
      } else {
        const ctx: Ctx = { rows, row, parents: parentsOf.get(n.id) ?? [], rowTypes, counts, depth };
        const options = ROLLED_TYPES.filter((t) => (weights[t] ?? 0) > 0 && allowed(t, ctx));
        type = options.length > 0 ? rng.weighted(options, (t) => weights[t] ?? 0) : 'combat';
      }
      n.type = type;
      rowTypes.push(type);
      counts[type] = (counts[type] ?? 0) + 1;
    }
  }

  // 4. guarantee one elite in the middle third when none was rolled
  if (!counts.elite) {
    const lo = Math.floor(rows * 0.35);
    const hi = rows - 4;
    const candidates = grid
      .slice(lo, hi + 1)
      .flat()
      .filter((n) => n.type === 'combat' && !(parentsOf.get(n.id) ?? []).some((p) => p.type === 'elite') && !n.next.some((id) => grid.flat().find((m) => m.id === id)?.type === 'elite'));
    if (candidates.length > 0) rng.pick(candidates).type = 'elite';
  }

  // 5. every road from the entrance to the boss meets at least one elite, shrine or event
  ensureInterestingRoads(grid, rng);

  const nodes = grid.flat();
  for (const n of nodes) n.revealed = n.row <= 2 || n.type === 'boss' || (n.type === 'elite' && n.row <= ELITE_REVEAL_AHEAD);
  // 6. the biome's flood (ADR 0029): decided per node by a hash of the level seed, never by this level's rng stream
  //    (dungeons without a flood are generated exactly as before)
  if (def.flood) for (const n of nodes) if (isFlooded(def.flood, seed, dungeon, depth, n)) n.flooded = true;
  const boss = grid[rows - 1]?.[0] as MapNode;
  return { dungeon, depth, seed: seed >>> 0, rows, nodes, bossId: boss.id };
}

/** Chance in percent that a room of a level stands under water (`DungeonDef.flood`, ADR 0029). */
export function floodChance(flood: FloodDef, depth: number): number {
  return Math.max(0, Math.min(flood.maxPct, flood.chancePct + flood.perDepthPct * (Math.max(1, Math.floor(depth)) - 1)));
}

function isFlooded(flood: FloodDef, seed: number, dungeon: DungeonId, depth: number, n: MapNode): boolean {
  if (n.row === 0 || flood.never.includes(n.type)) return false;
  return hashSeed(seed >>> 0, 'flood', dungeon, depth, n.id) % 100 < floodChance(flood, depth);
}

/** How many existing edges between these rows an edge from upper column `i` to lower column `k` would cross. */
function crossingsOf(upper: MapNode[], lower: MapNode[], i: number, k: number): number {
  let n = 0;
  for (const a of upper) {
    for (const id of a.next) {
      const b = lower.find((m) => m.id === id);
      if (b && ((a.col < i && b.col > k) || (a.col > i && b.col < k))) n++;
    }
  }
  return n;
}
const crosses = (upper: MapNode[], lower: MapNode[], i: number, k: number): boolean => crossingsOf(upper, lower, i, k) > 0;

/**
 * Give every single-exit room a second exit to a neighbouring column that crosses nothing. A planar layered map can
 * offer a choice in at most `lower − 1` rooms of a row, so `forceChoices` may then add crossing exits (always between
 * adjacent columns of adjacent rows, a short "X") until the variety rules hold.
 */
function enrichRows(upper: MapNode[], lower: MapNode[], rng: Rng, allowCrossing = false): void {
  if (lower.length < 2) return;
  for (const a of upper) {
    if (a.next.length >= 2) continue;
    const j = lower.findIndex((n) => n.id === a.next[0]);
    const options = rng.shuffle([j - 1, j + 1].filter((k) => k >= 0 && k < lower.length));
    const k = allowCrossing ? options[0] : options.find((k) => !crosses(upper, lower, a.col, k));
    if (k !== undefined) a.next.push((lower[k] as MapNode).id);
  }
}

/**
 * Second pass when the planar map breaks the variety rules: single-exit rooms (in random order) get their crossing
 * second exit one at a time until the rules hold, so a map has only the crossings it needs.
 */
function forceChoices(grid: MapNode[][], rows: number, rng: Rng): void {
  const nodes = grid.flat();
  const structural = (): boolean => !choicesOk(nodes, rows);
  for (let guard = 0; guard < 96 && structural(); guard++) {
    // the cheapest fix first: the single-exit room whose second exit crosses the fewest edges (random tie-break)
    const options: { n: MapNode; k: number; cost: number }[] = [];
    for (const n of grid.slice(0, rows - 2).flat()) {
      if (n.next.length !== 1) continue;
      const upper = grid[n.row] as MapNode[];
      const lower = grid[n.row + 1] as MapNode[];
      const j = lower.findIndex((m) => m.id === n.next[0]);
      for (const k of [j - 1, j + 1]) if (k >= 0 && k < lower.length) options.push({ n, k, cost: crossingsOf(upper, lower, n.col, k) });
    }
    if (options.length === 0) return;
    const least = Math.min(...options.map((o) => o.cost));
    const pick = rng.pick(options.filter((o) => o.cost === least));
    pick.n.next.push(((grid[pick.n.row + 1] as MapNode[])[pick.k] as MapNode).id);
    pick.n.next.sort();
  }
}

/** Number of crossing edge pairs (drawing quality; not a validity problem since the variety rules). */
export function crossingCount(map: LevelMap): number {
  const byId = new Map(map.nodes.map((n) => [n.id, n]));
  let count = 0;
  for (let r = 0; r < map.rows - 1; r++) {
    const edges: [number, number][] = [];
    for (const n of map.nodes.filter((x) => x.row === r)) for (const id of n.next) edges.push([n.col, byId.get(id)?.col ?? 0]);
    for (const [a, b] of edges) for (const [c, d] of edges) if (a < c && b > d) count++;
  }
  return count;
}

/** Interesting rooms: what makes a road worth choosing beyond fights and chests. */
export const INTERESTING_ROOMS: readonly RoomType[] = ['elite', 'shrine', 'event'];

/** Fewest interesting rooms on any road from each node to the boss (the node itself included). */
function fewestInteresting(nodes: readonly MapNode[]): Map<RoomId, { n: number; via: RoomId | null }> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out = new Map<RoomId, { n: number; via: RoomId | null }>();
  for (const node of [...nodes].sort((a, b) => b.row - a.row)) {
    let best: { n: number; via: RoomId | null } = { n: 0, via: null };
    if (node.next.length > 0) {
      best = { n: Infinity, via: null };
      for (const id of node.next) {
        const m = out.get(id);
        if (m && byId.has(id) && m.n < best.n) best = { n: m.n, via: id };
      }
    }
    out.set(node.id, { n: best.n + (INTERESTING_ROOMS.includes(node.type) ? 1 : 0), via: best.via });
  }
  return out;
}

/** Turn a plain room on each dull road into an event until every road from the entrance has something. */
function ensureInterestingRoads(grid: MapNode[][], rng: Rng): void {
  const nodes = grid.flat();
  const rows = grid.length;
  for (let guard = 0; guard < 24; guard++) {
    const dp = fewestInteresting(nodes);
    const dull = (grid[0] ?? []).find((n) => (dp.get(n.id)?.n ?? 0) === 0);
    if (!dull) return;
    const road: MapNode[] = [];
    for (let id: RoomId | null = dull.id; id; id = dp.get(id)?.via ?? null) road.push(nodes.find((n) => n.id === id) as MapNode);
    const candidates = road.filter((n) => n.row >= 1 && n.row <= rows - 3 && ['combat', 'curio', 'trap', 'treasure'].includes(n.type));
    if (candidates.length === 0) return;
    rng.pick(candidates).type = 'event';
  }
}

/** Share of a road's steps (rooms before the camp row) that must offer a choice. */
export const MIN_CHOICE_SHARE = 0.7;

/** Fast structural check used while building: every road's choice minimum and no forced chains. */
function choicesOk(nodes: readonly MapNode[], rows: number): boolean {
  const need = Math.ceil(MIN_CHOICE_SHARE * (rows - 2));
  const fewest = fewestChoices(nodes, rows);
  for (const n of nodes) if (n.row === 0 && (fewest.get(n.id) ?? 0) < need) return false;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const n of nodes) {
    if (n.row > rows - 3 || n.next.length !== 1) continue;
    const child = byId.get(n.next[0] as RoomId);
    if (child && child.row <= rows - 3 && child.next.length === 1) return false;
  }
  return true;
}

/** Fewest choice rooms (≥ 2 exits) on any road from each node down to the camp row. */
function fewestChoices(nodes: readonly MapNode[], rows: number): Map<RoomId, number> {
  const out = new Map<RoomId, number>();
  for (const node of [...nodes].sort((a, b) => b.row - a.row)) {
    if (node.row > rows - 3) {
      out.set(node.id, 0);
      continue;
    }
    const tail = Math.min(...node.next.map((id) => out.get(id) ?? 0));
    out.set(node.id, (node.next.length >= 2 ? 1 : 0) + (Number.isFinite(tail) ? tail : 0));
  }
  return out;
}

/**
 * Variety rules (play-opus #651 / #661, rev-sim #690): on every road at least 70% of the steps before the camp row offer a choice
 * (≥ 2 exits); never two forced steps in a row (the camp row → boss excepted); every road from the entrance to the
 * boss meets at least one elite, shrine or event.
 */
export function varietyProblems(map: LevelMap): string[] {
  const problems: string[] = [];
  const byId = new Map(map.nodes.map((n) => [n.id, n]));
  const steps = map.nodes.filter((n) => n.row <= map.rows - 3);
  // every road walks one room per row before the camp, so "70% of the steps" is a minimum count per road (DP)
  const roadSteps = map.rows - 2;
  const need = Math.ceil(MIN_CHOICE_SHARE * roadSteps);
  const fewest = fewestChoices(map.nodes, map.rows);
  for (const n of map.nodes.filter((x) => x.row === 0)) {
    const got = fewest.get(n.id) ?? 0;
    if (got < need) problems.push(`${n.id}: a road with only ${got} of ${roadSteps} steps offering a choice`);
  }
  for (const n of steps) {
    if (n.next.length !== 1) continue;
    const child = byId.get(n.next[0] as RoomId);
    if (child && child.row <= map.rows - 3 && child.next.length === 1) problems.push(`${n.id} → ${child.id}: two forced steps in a row`);
  }
  const dp = fewestInteresting(map.nodes);
  for (const n of map.nodes.filter((x) => x.row === 0)) if ((dp.get(n.id)?.n ?? 0) === 0) problems.push(`${n.id}: a road to the boss with no elite, shrine or event`);
  // on depth 1 an elite is never the only way on (#709): from every room that is not an elite, some road avoids them
  if (map.depth <= 1) {
    const avoid = new Map<RoomId, boolean>();
    for (const n of [...map.nodes].sort((a, b) => b.row - a.row)) avoid.set(n.id, n.type !== 'elite' && (n.next.length === 0 || n.next.some((id) => avoid.get(id))));
    for (const n of map.nodes) if (n.type !== 'elite' && !avoid.get(n.id)) problems.push(`${n.id}: every road from here runs through an elite`);
  }
  return problems;
}

export function getNode(map: LevelMap, id: RoomId): MapNode {
  const node = map.nodes.find((n) => n.id === id);
  if (!node) throw new Error(`unknown map node: ${id}`);
  return node;
}

export function findNode(map: LevelMap, id: RoomId): MapNode | undefined {
  return map.nodes.find((n) => n.id === id);
}

export function availableMoves(map: LevelMap, position: RoomId | null): RoomId[] {
  if (position === null) return map.nodes.filter((n) => n.row === 0).map((n) => n.id);
  const node = findNode(map, position);
  return node ? [...node.next] : [];
}

/** Reveal room types up to `ahead` rows below `row` (and the boss). */
/** Elites (and the boss) show from this many rows ahead, one more than other rooms (#709). */
export const ELITE_REVEAL_AHEAD = 3;

export function revealAhead(map: LevelMap, row: number, ahead = 2): void {
  for (const n of map.nodes) {
    if (n.row <= row + ahead || n.type === 'boss' || (n.type === 'elite' && n.row <= row + Math.max(ahead, ELITE_REVEAL_AHEAD))) n.revealed = true;
  }
}

/** Structural problems plus, unless `variety: false`, the generation-time variety rules (`varietyProblems`). */
export function validateLevel(map: LevelMap, opts: { variety?: boolean } = {}): string[] {
  const problems: string[] = [];
  const byId = new Map<RoomId, MapNode>();
  for (const n of map.nodes) {
    if (byId.has(n.id)) problems.push(`duplicate node id ${n.id}`);
    byId.set(n.id, n);
  }
  if (map.rows < 2) problems.push(`too few rows: ${map.rows}`);
  const rows: MapNode[][] = Array.from({ length: Math.max(0, map.rows) }, () => []);
  for (const n of map.nodes) {
    if (!Number.isInteger(n.row) || n.row < 0 || n.row >= map.rows) {
      problems.push(`${n.id}: row ${n.row} out of range`);
      continue;
    }
    rows[n.row]?.push(n);
    if (Math.abs(n.jx) > 0.5 || Math.abs(n.jy) > 0.5) problems.push(`${n.id}: jitter out of range`);
  }
  rows.forEach((r, i) => {
    if (r.length === 0) problems.push(`row ${i} is empty`);
    if (r.length > 4) problems.push(`row ${i} has ${r.length} nodes`);
    const cols = r.map((n) => n.col).sort((a, b) => a - b);
    cols.forEach((c, k) => {
      if (c !== k) problems.push(`row ${i}: columns not 0..${r.length - 1}`);
    });
  });
  const boss = byId.get(map.bossId);
  if (!boss) problems.push(`boss node ${map.bossId} missing`);
  else {
    if (boss.type !== 'boss') problems.push(`boss node has type ${boss.type}`);
    if (boss.row !== map.rows - 1) problems.push('boss is not in the last row');
    if (boss.next.length > 0) problems.push('boss has outgoing edges');
  }
  const bosses = map.nodes.filter((n) => n.type === 'boss');
  if (bosses.length !== 1) problems.push(`${bosses.length} boss nodes`);
  if ((rows[map.rows - 1]?.length ?? 0) !== 1) problems.push('last row must hold only the boss');

  for (const n of map.nodes) {
    if (new Set(n.next).size !== n.next.length) problems.push(`${n.id}: duplicate edges`);
    for (const id of n.next) {
      const m = byId.get(id);
      if (!m) problems.push(`${n.id} → ${id}: unknown target`);
      else if (m.row !== n.row + 1) problems.push(`${n.id} → ${id}: edge skips rows`);
    }
    if (n.id !== map.bossId && n.next.length === 0) problems.push(`${n.id}: dead end`);
  }
  // reachability from row 0 and to the boss
  const reach = new Set<RoomId>();
  const stack = (rows[0] ?? []).map((n) => n.id);
  while (stack.length > 0) {
    const id = stack.pop() as RoomId;
    if (reach.has(id)) continue;
    reach.add(id);
    for (const nx of byId.get(id)?.next ?? []) stack.push(nx);
  }
  const reachesBoss = new Set<RoomId>([map.bossId]);
  for (let r = map.rows - 2; r >= 0; r--) for (const n of rows[r] ?? []) if (n.next.some((id) => reachesBoss.has(id))) reachesBoss.add(n.id);
  for (const n of map.nodes) {
    if (!reach.has(n.id)) problems.push(`${n.id}: unreachable`);
    if (!reachesBoss.has(n.id)) problems.push(`${n.id}: cannot reach the boss`);
  }
  if (opts.variety !== false) problems.push(...varietyProblems(map));
  return [...new Set(problems)];
}
