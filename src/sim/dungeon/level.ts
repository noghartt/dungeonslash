/**
 * Level maps: seeded layered DAGs (GDD §9.1), Slay-the-Spire-like.
 *
 * Construction (docs/systems/world.md "Generation"):
 *  1. `rows` from the dungeon's range (+1 row every 3 depths, capped); the last row is the boss alone, the row
 *     before it is the camp row (rest sites, maybe a peddler).
 *  2. Every other row gets 2–4 nodes (deeper levels lean wider).
 *  3. Edges between two consecutive rows are a monotone "staircase" walk over both rows: start at the two left
 *     nodes, repeatedly step right in the upper row, the lower row or both, linking the current pair each time.
 *     Every node gets at least one edge in and out, branches and merges appear naturally, and edges never cross.
 *  4. Room types are rolled row by row from the dungeon's weights, filtered by placement rules that look at the
 *     row and at the node's parents (no elite on elite, no two merchants in a row, rare single exit…).
 */
import { createRng, hashSeed, type Rng } from '../../core/rng';
import { clamp } from '../../core/math';
import type { DungeonId, RoomType } from '../../data/ids';
import { getDungeon } from '../../data/dungeons';
import type { LevelMap, MapNode, RoomId } from '../types';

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

export function generateLevel(dungeon: DungeonId, depth: number, seed: number): LevelMap {
  const def = getDungeon(dungeon);
  const rng = createRng(hashSeed(seed >>> 0, 'level', dungeon, depth));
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
  for (const nodes of grid) for (const n of nodes) n.next.sort();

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

  const nodes = grid.flat();
  for (const n of nodes) n.revealed = n.row <= 2 || n.type === 'boss';
  const boss = grid[rows - 1]?.[0] as MapNode;
  return { dungeon, depth, seed: seed >>> 0, rows, nodes, bossId: boss.id };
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
export function revealAhead(map: LevelMap, row: number, ahead = 2): void {
  for (const n of map.nodes) if (n.row <= row + ahead || n.type === 'boss') n.revealed = true;
}

export function validateLevel(map: LevelMap): string[] {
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
  // crossings: two edges a→b, c→d between the same rows with a.col < c.col and b.col > d.col
  for (let r = 0; r < map.rows - 1; r++) {
    const edges: [number, number][] = [];
    for (const n of rows[r] ?? []) for (const id of n.next) {
      const m = byId.get(id);
      if (m) edges.push([n.col, m.col]);
    }
    for (const [a, b] of edges) for (const [c, d] of edges) if (a < c && b > d) {
      problems.push(`row ${r}: edges cross`);
      break;
    }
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
  return [...new Set(problems)];
}
