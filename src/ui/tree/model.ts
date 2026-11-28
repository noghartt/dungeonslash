/**
 * Pure helpers of the passive tree view (GDD §8): node states, search, tooltip text, stat-delta previews and the
 * view geometry. Rules (adjacency, paths, refunds, stats) are always asked from sim/stats, never recomputed here.
 */
import { TREE_START_NODES } from '../../data/ids';
import type { AttributeId, StatKey } from '../../data/ids';
import { TREE_NODES, findTreeNode, formatBonus } from '../../data/tree';
import { allocatableNodes, computeStats, formatModifier } from '../../sim/stats';
import type { ComputedStats, FailReason, GameState, Hero, StatContext, TreeNodeDef, TreeNodeId } from '../../sim/types';

/** `allocated` · `available` (adjacent, allocatable with a point) · `unallocated` (further out) · `locked`. */
export type NodeState = 'allocated' | 'available' | 'unallocated' | 'locked';

const START_IDS: ReadonlySet<string> = new Set(Object.values(TREE_START_NODES));

export function nodeStates(hero: Hero): Map<TreeNodeId, NodeState> {
  const out = new Map<TreeNodeId, NodeState>();
  const allocated = new Set(hero.tree.allocated);
  const available = new Set(allocatableNodes(hero));
  const own = TREE_START_NODES[hero.origin];
  for (const node of TREE_NODES) {
    let st: NodeState = 'unallocated';
    if (allocated.has(node.id)) st = 'allocated';
    else if (START_IDS.has(node.id) && node.id !== own) st = 'locked';
    else if (available.has(node.id)) st = 'available';
    out.set(node.id, st);
  }
  return out;
}

const KIND_LABEL: Record<TreeNodeDef['kind'], string> = {
  start: 'Origin',
  small: 'Passive',
  notable: 'Notable',
  keystone: 'Keystone',
};

export const kindLabel = (node: TreeNodeDef): string => KIND_LABEL[node.kind];

/** Tooltip text of a node: modifier lines (from the Modifier data), flavour and, for keystones, the rule text. */
export interface NodeText {
  lines: string[];
  flavour: string | null;
  rule: string | null;
}

export function nodeText(node: TreeNodeDef): NodeText {
  const lines = formatBonus(node.bonus);
  const known = new Set(lines);
  // the description is "<flavour>[\n<rule>]\n<modifier lines>": whatever is not a modifier line is prose
  const prose = node.description.split('\n').filter((l) => l.trim().length > 0 && !known.has(l));
  if (node.kind === 'keystone' && prose.length >= 2) return { lines, flavour: prose.slice(0, -1).join(' '), rule: prose[prose.length - 1] ?? null };
  if (node.kind === 'keystone') return { lines, flavour: null, rule: prose[0] ?? null };
  return { lines, flavour: prose.length ? prose.join(' ') : null, rule: null };
}

/** Lower-case text a node is searched by: name, cluster, modifier lines, keystone prose. */
const SEARCH_TEXT = new Map<TreeNodeId, string>(
  TREE_NODES.map((n) => [n.id, [n.name, n.cluster ?? '', n.keystone ?? '', n.description, ...formatBonus(n.bonus)].join('\n').toLowerCase()]),
);

/** Nodes whose name, cluster or stat lines contain every word of the query. Empty query = none. */
export function searchNodes(query: string): TreeNodeId[] {
  const words = query.toLowerCase().split(/\s+/).filter((w) => w.length > 0);
  if (words.length === 0) return [];
  const out: TreeNodeId[] = [];
  for (const n of TREE_NODES) {
    const text = SEARCH_TEXT.get(n.id) ?? '';
    if (words.every((w) => text.includes(w))) out.push(n.id);
  }
  return out;
}

// --- stat delta ----------------------------------------------------------------------------------------------

export interface DeltaLine {
  key: AttributeId | StatKey;
  delta: number;
  text: string;
}

const round2 = (v: number): number => Math.round(v * 100) / 100;

/** Differences between two `computeStats` results, attributes first, as "+12 Maximum HP" / "+3% Critical Chance". */
export function diffStats(before: ComputedStats, after: ComputedStats): DeltaLine[] {
  const out: DeltaLine[] = [];
  for (const k of Object.keys(before.attributes) as AttributeId[]) {
    const d = round2((after.attributes[k] ?? 0) - (before.attributes[k] ?? 0));
    if (d !== 0) out.push({ key: k, delta: d, text: formatModifier({ target: k, kind: 'flat', value: d }) });
  }
  for (const k of Object.keys(before.stats) as StatKey[]) {
    const d = round2((after.stats[k] ?? 0) - (before.stats[k] ?? 0));
    if (d !== 0) out.push({ key: k, delta: d, text: formatModifier({ target: k, kind: 'flat', value: d }) });
  }
  return out;
}

/**
 * What allocating `add` and refunding `remove` would change, asked from sim/stats on a copy of the hero
 * (`computeStats` is pure; the copy shares everything but the tree).
 */
export function treeDelta(hero: Hero, add: readonly TreeNodeId[], remove: readonly TreeNodeId[] = [], ctx?: StatContext): DeltaLine[] {
  const before = computeStats(hero, ctx);
  const allocated = hero.tree.allocated.filter((id) => !remove.includes(id)).concat(add.filter((id) => !hero.tree.allocated.includes(id)));
  const after = computeStats({ ...hero, tree: { allocated } }, ctx);
  return diffStats(before, after);
}

/** Conditional modifiers (`when`) never show in the delta; list them so the preview is not silent about them. */
export function conditionalLines(ids: readonly TreeNodeId[]): string[] {
  const out: string[] = [];
  for (const id of ids) {
    const node = findTreeNode(id);
    for (const m of node?.bonus.modifiers ?? []) if (m.when) out.push(formatModifier(m));
  }
  return out;
}

// --- messages ------------------------------------------------------------------------------------------------

const REASON_TEXT: Partial<Record<FailReason, string>> = {
  not_enough_points: 'Not enough passive points. Each level grants one.',
  not_adjacent: 'Not connected to your allocated nodes.',
  locked: 'Sealed: another origin begins here.',
  invalid: 'Already allocated.',
  disconnects_tree: 'Forgetting it would sever the rest of your tree from its root.',
  no_space: 'Unprepare a scroll first: you would lose a scroll slot.',
  not_found: 'You carry no Lethe Water.',
  in_combat: 'The build is locked while a fight rages. Only tactics may change.',
  not_in_run: 'Not now.',
  unavailable: 'Not possible here.',
};

export function reasonText(reason: FailReason, message?: string): string {
  return REASON_TEXT[reason] ?? message ?? reason.replace(/_/g, ' ');
}

// --- geometry ------------------------------------------------------------------------------------------------

/** Zoom levels in screen pixels per tree unit. Level 3 (the first with node icons) is the default. */
export const ZOOMS = [1 / 6, 1 / 4, 1 / 3, 1 / 2, 3 / 4] as const;
export const DEFAULT_ZOOM = 3;
/** First zoom level drawn with the icon art (src/render/icons `treeNodeIcon`). */
export const ICON_ZOOM = 3;
const ICON_SIZE: Record<TreeNodeDef['kind'], number> = { small: 12, notable: 20, start: 20, keystone: 28 };

/** Half-size of the area drawn around the layout, in tree units (keystones sit at r 900). */
export const TREE_RADIUS = 1000;

/** Integer position of a node inside the static layer at zoom `z` (layer origin top-left). */
export function layerPos(node: { x: number; y: number }, z: number): { x: number; y: number } {
  const s = ZOOMS[z] ?? ZOOMS[DEFAULT_ZOOM];
  const half = Math.round(TREE_RADIUS * s);
  return { x: Math.round(node.x * s) + half, y: Math.round(node.y * s) + half };
}

export function layerSize(z: number): number {
  const s = ZOOMS[z] ?? ZOOMS[DEFAULT_ZOOM];
  return Math.round(TREE_RADIUS * s) * 2 + 1;
}

/** Radius in screen pixels of a node's hit area / sprite at zoom `z`. */
export function nodeRadius(kind: TreeNodeDef['kind'], z: number): number {
  if (z >= ICON_ZOOM) return Math.floor(ICON_SIZE[kind] / 2);
  const base = kind === 'keystone' ? 8 : kind === 'notable' ? 6 : kind === 'start' ? 7 : 4;
  if (z <= 0) return Math.max(2, base - 3);
  if (z === 1) return Math.max(3, base - 1);
  return base;
}

/** Labels of the clusters (mean position of their nodes), for the chart. */
export interface ClusterLabel {
  key: string;
  name: string;
  x: number;
  y: number;
}

export const CLUSTER_LABELS: readonly ClusterLabel[] = (() => {
  const sums = new Map<string, { x: number; y: number; n: number; notable: boolean }>();
  for (const node of TREE_NODES) {
    const c = node.cluster;
    if (!c || c === 'ring' || c === 'start' || c.includes('_')) continue;
    // the wheel only: spokes, keystone paths and keystones would pull the label off the cluster's centre
    if (node.kind === 'keystone' || /_(spoke|path)_/.test(node.id)) continue;
    const s = sums.get(c) ?? { x: 0, y: 0, n: 0, notable: false };
    s.x += node.x;
    s.y += node.y;
    s.n += 1;
    sums.set(c, s);
  }
  const out: ClusterLabel[] = [];
  for (const [key, s] of sums) {
    if (s.n < 3) continue;
    out.push({ key, name: key.charAt(0).toUpperCase() + key.slice(1), x: Math.round(s.x / s.n), y: Math.round(s.y / s.n) });
  }
  return out;
})();

/** A fight is running in the current room: the build (tree, equipment) is locked, only tactics may change. */
export function fightInProgress(s: GameState): boolean {
  const room = s.run?.room;
  return !!room && room.phase === 'combat';
}
