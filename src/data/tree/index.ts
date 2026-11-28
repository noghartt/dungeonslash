/**
 * The passive tree (GDD §8): ~200 nodes generated deterministically from ./content.ts. Owner: sim-character.
 *
 * Layout (tree units, origin = centre, +x east, +y south), see docs/systems/character.md §Tree:
 *  - 4 start nodes at r = 110 on the axes (templar N, hunter E, occultist S, gravedigger W), each linked to 3
 *    nodes of the inner ring;
 *  - inner ring: 16 attribute nodes at r = 200 (every 22.5°);
 *  - 8 sectors (N, NE, E, SE, S, SW, W, NW): spoke (r 255, 300) → cluster A (wheel of 6 at r 400, notable on
 *    the outside) → spoke (r 510, 560) → cluster B (wheel of 6 at r 670, two notables) → path → keystone(s);
 *  - bridges of 3 nodes (middle one notable) link the A clusters of neighbouring sectors (r ≈ 430).
 */
import { ATTRIBUTES, KEYSTONES, TREE_START_NODES } from '../ids';
import type { AttributeId, KeystoneId, OriginId, RuleFlagId } from '../ids';
import type { Bonus, Modifier, TreeNodeDef, TreeNodeId } from '../../sim/types';
import { BRIDGES, SECTORS } from './content';
import type { KeystoneSpec, NotableSpec, SectorSpec, SmallSpec } from './content';
import { formatBonus } from './format';

export { formatBonus, formatModifier, describeCondition, targetLabel, ATTRIBUTE_LABELS, STAT_LABELS } from './format';

const RAD = Math.PI / 180;
const START_R = 110;
const RING_R = 200;
const RING_COUNT = 16;
const SPOKE_A = [255, 300];
const CLUSTER_A_R = 400;
const CLUSTER_A_RADIUS = 55;
const SPOKE_B = [510, 560];
const CLUSTER_B_R = 670;
const CLUSTER_B_RADIUS = 60;
const KEYSTONE_PATH = [785, 835];
const KEYSTONE_R = 900;
/** Second keystone path, in sector-local (u outward, v clockwise) coordinates. */
const KEYSTONE2_PATH: [number, number][] = [
  [760, 95],
  [810, 130],
];
const KEYSTONE2_POS: [number, number] = [870, 165];
const BRIDGE_R = 435;

const ATTR_NAME: Record<AttributeId, string> = {
  STR: 'Strength',
  AGI: 'Agility',
  VIT: 'Vitality',
  INT: 'Intellect',
  WIL: 'Willpower',
  PER: 'Perception',
  LCK: 'Luck',
};

const nodes: TreeNodeDef[] = [];
const byId = new Map<TreeNodeId, TreeNodeDef>();

function local(angleDeg: number, u: number, v: number): { x: number; y: number } {
  const a = angleDeg * RAD;
  // `+ 0` turns −0 into 0 (JSON round trip).
  return { x: Math.round(u * Math.cos(a) - v * Math.sin(a)) + 0, y: Math.round(u * Math.sin(a) + v * Math.cos(a)) + 0 };
}
const polar = (r: number, angleDeg: number): { x: number; y: number } => local(angleDeg, r, 0);

function describe(text: string, bonus: Bonus): string {
  const lines = formatBonus(bonus);
  return [text, ...lines].filter((l) => l.length > 0).join('\n');
}

function add(def: Omit<TreeNodeDef, 'links'>): TreeNodeDef {
  if (byId.has(def.id)) throw new Error(`data/tree: duplicate node id ${def.id}`);
  const node: TreeNodeDef = { ...def, links: [] };
  nodes.push(node);
  byId.set(node.id, node);
  return node;
}

function link(a: TreeNodeDef, b: TreeNodeDef): void {
  if (a.id === b.id) throw new Error(`data/tree: self link ${a.id}`);
  if (!a.links.includes(b.id)) a.links.push(b.id);
  if (!b.links.includes(a.id)) b.links.push(a.id);
}

function attrNode(id: string, a: AttributeId, pos: { x: number; y: number }, cluster?: string): TreeNodeDef {
  const bonus: Bonus = { modifiers: [{ target: a, kind: 'flat', value: 2 }] };
  return add({ id, kind: 'small', name: ATTR_NAME[a], description: describe('', bonus), ...pos, bonus, icon: `attr_${a}`, ...(cluster ? { cluster } : {}) });
}

function smallNode(id: string, spec: SmallSpec, pos: { x: number; y: number }, cluster: string): TreeNodeDef {
  const bonus: Bonus = { modifiers: spec.mods.map((m): Modifier => ({ ...m })) };
  return add({ id, kind: 'small', name: spec.name, description: describe('', bonus), ...pos, bonus, cluster, ...(spec.icon ? { icon: spec.icon } : {}) });
}

function notableNode(spec: NotableSpec, pos: { x: number; y: number }, cluster: string): TreeNodeDef {
  return add({
    id: spec.id,
    kind: 'notable',
    name: spec.name,
    description: describe(spec.flavour, spec.bonus),
    ...pos,
    bonus: spec.bonus,
    cluster,
    icon: spec.icon ?? `notable_${cluster}`,
  });
}

const isKeystoneId = (id: RuleFlagId): id is KeystoneId => (KEYSTONES as readonly string[]).includes(id);

function keystoneNode(spec: KeystoneSpec, pos: { x: number; y: number }, cluster: string): TreeNodeDef {
  const bonus: Bonus = { rules: [...spec.rules] };
  if (spec.modifiers) bonus.modifiers = spec.modifiers;
  if (spec.triggers) bonus.triggers = spec.triggers;
  return add({
    id: spec.id,
    kind: 'keystone',
    name: spec.name,
    description: describe(`${spec.flavour}\n${spec.rule}`, { modifiers: bonus.modifiers ?? [] }),
    ...pos,
    bonus,
    cluster,
    icon: `keystone_${spec.id}`,
    ...(isKeystoneId(spec.id) ? { keystone: spec.id } : {}),
  });
}

/** Wheel of 6 around a centre on the sector axis; index 0 points at the tree centre, 3 outward. */
function wheelPos(sector: SectorSpec, centreR: number, radius: number, k: number): { x: number; y: number } {
  const a = (180 + 60 * k) * RAD;
  return local(sector.angle, centreR + radius * Math.cos(a), radius * Math.sin(a));
}

function build(): void {
  // Inner ring.
  const ring: TreeNodeDef[] = [];
  for (let j = 0; j < RING_COUNT; j++) {
    const angle = -90 + 22.5 * j;
    const sector = SECTORS[Math.floor(j / 2)] as SectorSpec;
    const a: AttributeId = j % 2 === 0 ? sector.attrs[0] : sector.attrs[1];
    ring.push(attrNode(`ring_${j}`, a, polar(RING_R, angle), 'ring'));
  }
  for (let j = 0; j < RING_COUNT; j++) link(ring[j] as TreeNodeDef, ring[(j + 1) % RING_COUNT] as TreeNodeDef);

  const clusterA: TreeNodeDef[][] = [];
  SECTORS.forEach((sector, i) => {
    const ringNode = ring[i * 2] as TreeNodeDef;
    // Start node.
    if (sector.origin) {
      const start = add({
        id: TREE_START_NODES[sector.origin],
        kind: 'start',
        name: `${sector.origin[0]?.toUpperCase()}${sector.origin.slice(1)}`,
        description: `Where the ${sector.origin} begins.`,
        ...polar(START_R, sector.angle),
        bonus: {},
        origin: sector.origin as OriginId,
        cluster: 'start',
        icon: `start_${sector.origin}`,
      });
      link(start, ringNode);
      link(start, ring[(i * 2 + 1) % RING_COUNT] as TreeNodeDef);
      link(start, ring[(i * 2 + RING_COUNT - 1) % RING_COUNT] as TreeNodeDef);
    }
    // Spoke to cluster A.
    let prev = ringNode;
    SPOKE_A.forEach((r, k) => {
      const node = attrNode(`${sector.key}_spoke_${k}`, sector.attrs[k % 2] as AttributeId, polar(r, sector.angle), sector.clusterA.key);
      link(prev, node);
      prev = node;
    });
    // Cluster A wheel: 0 entry, 3 notable (outside), others smalls.
    const wheelA: TreeNodeDef[] = [];
    let small = 0;
    for (let k = 0; k < 6; k++) {
      const pos = wheelPos(sector, CLUSTER_A_R, CLUSTER_A_RADIUS, k);
      wheelA.push(
        k === 3
          ? notableNode(sector.clusterA.notable, pos, sector.clusterA.key)
          : smallNode(`${sector.key}_${sector.clusterA.key}_${small}`, sector.clusterA.smalls[small++] as SmallSpec, pos, sector.clusterA.key),
      );
    }
    for (let k = 0; k < 6; k++) link(wheelA[k] as TreeNodeDef, wheelA[(k + 1) % 6] as TreeNodeDef);
    link(prev, wheelA[0] as TreeNodeDef);
    clusterA.push(wheelA);
    // Spoke to cluster B.
    prev = wheelA[3] as TreeNodeDef;
    SPOKE_B.forEach((r, k) => {
      const node = attrNode(`${sector.key}_spoke_${k + 2}`, sector.attrs[k % 2] as AttributeId, polar(r, sector.angle), sector.clusterB.key);
      link(prev, node);
      prev = node;
    });
    // Cluster B wheel: notables at 2 and 4, smalls at 0, 1, 3, 5.
    const wheelB: TreeNodeDef[] = [];
    small = 0;
    for (let k = 0; k < 6; k++) {
      const pos = wheelPos(sector, CLUSTER_B_R, CLUSTER_B_RADIUS, k);
      wheelB.push(
        k === 2 || k === 4
          ? notableNode(sector.clusterB.notables[k === 2 ? 0 : 1], pos, sector.clusterB.key)
          : smallNode(`${sector.key}_${sector.clusterB.key}_${small}`, sector.clusterB.smalls[small++] as SmallSpec, pos, sector.clusterB.key),
      );
    }
    for (let k = 0; k < 6; k++) link(wheelB[k] as TreeNodeDef, wheelB[(k + 1) % 6] as TreeNodeDef);
    link(prev, wheelB[0] as TreeNodeDef);
    // Keystone paths.
    const [main, extra] = sector.keystones;
    prev = wheelB[3] as TreeNodeDef;
    KEYSTONE_PATH.forEach((r, k) => {
      const node = attrNode(`${sector.key}_path_${k}`, sector.attrs[k % 2] as AttributeId, polar(r, sector.angle), sector.clusterB.key);
      link(prev, node);
      prev = node;
    });
    link(prev, keystoneNode(main, polar(KEYSTONE_R, sector.angle), sector.clusterB.key));
    if (extra) {
      prev = wheelB[4] as TreeNodeDef;
      KEYSTONE2_PATH.forEach(([u, v], k) => {
        const node = attrNode(`${sector.key}_path_${k + 2}`, sector.attrs[(k + 1) % 2] as AttributeId, local(sector.angle, u, v), sector.clusterB.key);
        link(prev, node);
        prev = node;
      });
      link(prev, keystoneNode(extra, local(sector.angle, KEYSTONE2_POS[0], KEYSTONE2_POS[1]), sector.clusterB.key));
    }
  });

  // Bridges between neighbouring A clusters: from wheel node 4 (clockwise side) to the next sector's node 2.
  SECTORS.forEach((sector, i) => {
    const next = SECTORS[(i + 1) % SECTORS.length] as SectorSpec;
    const from = (clusterA[i] as TreeNodeDef[])[4] as TreeNodeDef;
    const to = (clusterA[(i + 1) % SECTORS.length] as TreeNodeDef[])[2] as TreeNodeDef;
    const a0 = Math.atan2(from.y, from.x) / RAD;
    let a1 = Math.atan2(to.y, to.x) / RAD;
    while (a1 < a0) a1 += 360;
    const bridge = BRIDGES[i];
    if (!bridge) throw new Error(`data/tree: missing bridge ${i}`);
    const cluster = `${sector.key}_${next.key}`;
    let prev = from;
    for (let k = 1; k <= 3; k++) {
      const pos = polar(BRIDGE_R, a0 + ((a1 - a0) * k) / 4);
      const node =
        k === 2
          ? notableNode(bridge.notable, pos, cluster)
          : attrNode(`bridge_${cluster}_${k}`, k === 1 ? sector.attrs[1] : next.attrs[0], pos, cluster);
      link(prev, node);
      prev = node;
    }
    link(prev, to);
  });

  // Sanity: every attribute appears somewhere, every start exists.
  for (const a of ATTRIBUTES) if (!nodes.some((nd) => nd.bonus.modifiers?.some((m) => m.target === a))) throw new Error(`data/tree: no node grants ${a}`);
}

build();

/** Every node of the tree, in generation order (starts and ring first). */
export const TREE_NODES: readonly TreeNodeDef[] = nodes;

export function findTreeNode(id: TreeNodeId): TreeNodeDef | undefined {
  return byId.get(id);
}

export function getTreeNode(id: TreeNodeId): TreeNodeDef {
  const node = byId.get(id);
  if (!node) throw new Error(`data/tree: unknown node '${id}'`);
  return node;
}

/** Bounding box of the layout, for the tree view's initial zoom. */
export const TREE_BOUNDS = (() => {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const nd of nodes) {
    minX = Math.min(minX, nd.x);
    minY = Math.min(minY, nd.y);
    maxX = Math.max(maxX, nd.x);
    maxY = Math.max(maxY, nd.y);
  }
  return { minX, minY, maxX, maxY };
})();
