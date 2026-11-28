/**
 * The level map as a chart: node states and positions, edge states, fog. Pure and DOM-free so the canvas scene
 * (src/render/scenes/map) and the screen's hit buttons share one layout. Which rooms can be entered comes from
 * the sim (`availableMoves`), passed in: no rule is decided here.
 */
import type { LevelMap, MapNode, RoomId } from '../../../sim/types';

export type NodeState = 'current' | 'reachable' | 'visited' | 'known' | 'unknown';
export type EdgeState = 'walked' | 'open' | 'known' | 'fog';

export interface ChartNode {
  id: RoomId;
  node: MapNode;
  state: NodeState;
  /** centre in chart pixels */
  x: number;
  y: number;
  /** the row lies in the fog (nothing of it is revealed yet) */
  fogged: boolean;
}

export interface ChartEdge {
  from: ChartNode;
  to: ChartNode;
  state: EdgeState;
}

export interface Chart {
  w: number;
  h: number;
  nodes: ChartNode[];
  edges: ChartEdge[];
  byId: Map<RoomId, ChartNode>;
  /** y of each row's centre */
  rowY: number[];
  /** rows whose every node is still unrevealed */
  fogRows: boolean[];
}

export const CHART = {
  /** chart width in pixels (the parchment's inner width) */
  w: 300,
  /** row pitch */
  rowH: 34,
  /** column pitch */
  colW: 66,
  /** space above row 0 and below the boss */
  top: 30,
  bottom: 34,
  /** extra gap before the boss row */
  bossGap: 10,
  /** how far the hand-drawn jitter moves a node, as a share of the pitch */
  jitter: 0.32,
} as const;

/** The state of one node for this position and these legal moves. */
export function nodeState(node: MapNode, position: RoomId | null, moves: readonly RoomId[]): NodeState {
  if (node.id === position) return 'current';
  if (moves.includes(node.id)) return 'reachable';
  if (node.visited) return 'visited';
  return node.revealed ? 'known' : 'unknown';
}

function edgeState(a: ChartNode, b: ChartNode): EdgeState {
  const walkedA = a.state === 'visited' || a.state === 'current';
  const walkedB = b.state === 'visited' || b.state === 'current';
  if (walkedA && walkedB) return 'walked';
  if (a.state === 'current' && b.state === 'reachable') return 'open';
  if (a.fogged || b.fogged) return 'fog';
  return 'known';
}

/** Lay the DAG out top (entrance) to bottom (the boss): the hero descends the page. */
export function layoutChart(map: LevelMap, position: RoomId | null, moves: readonly RoomId[]): Chart {
  const rows: MapNode[][] = Array.from({ length: map.rows }, () => []);
  for (const n of map.nodes) (rows[n.row] ??= []).push(n);
  for (const r of rows) r.sort((a, b) => a.col - b.col);
  const fogRows = rows.map((r) => r.length > 0 && r.every((n) => !n.revealed && !n.visited));
  // the first row with a position below is never fogged (the start)
  const rowY: number[] = [];
  const nodes: ChartNode[] = [];
  const byId = new Map<RoomId, ChartNode>();
  rows.forEach((r, row) => {
    const boss = row === map.rows - 1;
    const y = CHART.top + row * CHART.rowH + (boss ? CHART.bossGap : 0);
    rowY.push(y);
    const n = r.length;
    r.forEach((node) => {
      const jx = boss ? 0 : node.jx * CHART.colW * CHART.jitter;
      const jy = boss ? 0 : node.jy * CHART.rowH * CHART.jitter;
      const cx = Math.round(CHART.w / 2 + (node.col - (n - 1) / 2) * CHART.colW + jx);
      const cy = Math.round(y + jy);
      const c: ChartNode = { id: node.id, node, state: nodeState(node, position, moves), x: cx, y: cy, fogged: !!fogRows[row] && !boss };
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
  const last = rowY[rowY.length - 1] ?? CHART.top;
  return { w: CHART.w, h: last + CHART.bottom, nodes, edges, byId, rowY, fogRows };
}

/** Scroll that keeps the hero's row (or the start) in the upper third of a viewport `viewH` tall. */
export function focusScroll(chart: Chart, position: RoomId | null, viewH: number): number {
  const max = Math.max(0, chart.h - viewH);
  const at = position ? chart.byId.get(position)?.y ?? 0 : 0;
  return Math.max(0, Math.min(max, Math.round(at - viewH * 0.3)));
}

/** Clamp a scroll offset to the chart. */
export function clampScroll(chart: Chart, scroll: number, viewH: number): number {
  return Math.max(0, Math.min(Math.max(0, chart.h - viewH), Math.round(scroll)));
}
