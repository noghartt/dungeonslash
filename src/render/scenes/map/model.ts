/**
 * The level map as a chart: node states and positions, edge states, fog. Pure and DOM-free so the canvas scene
 * (src/render/scenes/map) and the screen's hit buttons share one layout. Which rooms can be entered comes from
 * the sim (`availableMoves`), passed in: no rule is decided here.
 *
 * The chart reads LEFT TO RIGHT (coordinator ruling #454): row 0 (the entrance) at the left, the boss at the right
 * edge, the whole level visible at once inside `rect` (stage pixels).
 */
import type { LevelMap, MapNode, RoomId } from '../../../sim/types';

export type NodeState = 'current' | 'reachable' | 'visited' | 'fled' | 'known' | 'unknown';
export type EdgeState = 'walked' | 'open' | 'known' | 'fog';

export interface MapRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Where the chart sits on the 640×360 stage: under the HUD strip, above the bottom panels. */
export const MAP_RECT: MapRect = { x: 8, y: 30, w: 624, h: 220 };

export interface ChartNode {
  id: RoomId;
  node: MapNode;
  state: NodeState;
  /** centre in stage pixels */
  x: number;
  y: number;
  /** radius of the node's disc */
  r: number;
  /** the row (column on screen) lies in the fog: nothing of it is revealed yet */
  fogged: boolean;
}

export interface ChartEdge {
  from: ChartNode;
  to: ChartNode;
  state: EdgeState;
}

export interface Chart {
  rect: MapRect;
  nodes: ChartNode[];
  edges: ChartEdge[];
  byId: Map<RoomId, ChartNode>;
  /** x of each row (screen column) */
  rowX: number[];
  /** rows whose every node is still unrevealed */
  fogRows: boolean[];
  /** walked path in order, the current room last */
  trail: RoomId[];
}

export const CHART = {
  /** inner margins of the parchment */
  padL: 28,
  padR: 34,
  padY: 26,
  /** largest vertical pitch between the rooms of one row */
  maxPitch: 52,
  /** how far the hand-drawn jitter moves a node, as a share of the pitch */
  jitter: 0.28,
  /** node disc radii */
  r: 9,
  bossR: 14,
} as const;

/** The state of one node for this position and these legal moves. */
export function nodeState(node: MapNode, position: RoomId | null, moves: readonly RoomId[]): NodeState {
  if (node.id === position) return 'current';
  if (moves.includes(node.id)) return 'reachable';
  // contract-6 (R1): a fight fled from is passed, not won — the node is marked `fled`
  if ((node as MapNode & { fled?: boolean }).fled) return 'fled';
  if (node.visited) return 'visited';
  return node.revealed ? 'known' : 'unknown';
}

function edgeState(a: ChartNode, b: ChartNode): EdgeState {
  const walkedA = a.state === 'visited' || a.state === 'fled' || a.state === 'current';
  const walkedB = b.state === 'visited' || b.state === 'fled' || b.state === 'current';
  if (walkedA && walkedB) return 'walked';
  if (a.state === 'current' && b.state === 'reachable') return 'open';
  if (a.fogged || b.fogged) return 'fog';
  return 'known';
}

/** Lay the DAG out left (entrance) to right (the boss) inside `rect`. */
export function layoutChart(map: LevelMap, position: RoomId | null, moves: readonly RoomId[], rect: MapRect = MAP_RECT): Chart {
  const rows: MapNode[][] = Array.from({ length: map.rows }, () => []);
  for (const n of map.nodes) (rows[n.row] ??= []).push(n);
  for (const r of rows) r.sort((a, b) => a.col - b.col);
  const last = map.rows - 1;
  const fogRows = rows.map((r, i) => i !== last && r.length > 0 && r.every((n) => !n.revealed && !n.visited));
  const span = rect.w - CHART.padL - CHART.padR;
  const colPitch = last > 0 ? span / last : 0;
  const widest = Math.max(1, ...rows.map((r) => r.length));
  const pitch = Math.min(CHART.maxPitch, widest > 1 ? (rect.h - CHART.padY * 2) / (widest - 1) : CHART.maxPitch);
  const cy = rect.y + rect.h / 2;
  const rowX: number[] = [];
  const nodes: ChartNode[] = [];
  const byId = new Map<RoomId, ChartNode>();
  rows.forEach((r, row) => {
    const boss = row === last;
    const x = rect.x + CHART.padL + row * colPitch;
    rowX.push(Math.round(x));
    const n = r.length;
    r.forEach((node) => {
      const jx = boss ? 0 : node.jy * colPitch * CHART.jitter;
      const jy = boss ? 0 : node.jx * pitch * CHART.jitter;
      const c: ChartNode = {
        id: node.id,
        node,
        state: nodeState(node, position, moves),
        x: Math.round(x + jx),
        y: Math.round(cy + (node.col - (n - 1) / 2) * pitch + jy),
        r: boss ? CHART.bossR : CHART.r,
        fogged: !!fogRows[row],
      };
      nodes.push(c);
      byId.set(node.id, c);
    });
  });
  const edges: ChartEdge[] = [];
  for (const a of nodes) {
    for (const id of a.node.next) {
      const b = byId.get(id);
      if (b) edges.push({ from: a, to: b, state: edgeState(a, b) });
    }
  }
  const trail = nodes.filter((n) => n.state === 'visited' || n.state === 'fled' || n.state === 'current').sort((a, b) => a.node.row - b.node.row).map((n) => n.id);
  return { rect, nodes, edges, byId, rowX, fogRows, trail };
}

/** The node under a stage point, if any (hit-testing for the screen and tests). */
export function nodeAt(chart: Chart, x: number, y: number): ChartNode | null {
  let best: ChartNode | null = null;
  let bestD = Infinity;
  for (const n of chart.nodes) {
    const d = Math.hypot(n.x - x, n.y - y);
    if (d <= n.r + 3 && d < bestD) {
      best = n;
      bestD = d;
    }
  }
  return best;
}
