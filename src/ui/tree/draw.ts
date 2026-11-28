/**
 * Canvas drawing of the passive tree: a constellation chart engraved in bone and iron. Everything is drawn with
 * axis-aligned rectangles at integer coordinates (pixel lines, discs, rings), never with anti-aliased paths.
 *
 * The STATIC layer (chart, links, nodes in their states) is drawn once per zoom level / allocation / theme into
 * an offscreen canvas; each frame only blits it and adds the animated bits (hover, path preview, search pulse).
 */
import { TREE_NODES, findTreeNode } from '../../data/tree';
import type { AttributeId } from '../../data/ids';
import type { TreeNodeDef, TreeNodeId } from '../../sim/types';
import { treeNodeSprite } from './icons';
import { CLUSTER_LABELS, ICON_ZOOM, TREE_RADIUS, ZOOMS, layerPos, layerSize, nodeRadius } from './model';
import type { NodeState } from './model';

type Ctx = CanvasRenderingContext2D;

// --- palette (theme variables, so the chart follows the art direction's palette) -------------------------------

export interface TreePalette {
  void: string;
  ink: string;
  coal: string;
  stone900: string;
  stone800: string;
  stone700: string;
  stone600: string;
  stone500: string;
  stone400: string;
  bone: string;
  boneBright: string;
  boneDim: string;
  boneDark: string;
  gold: string;
  goldDim: string;
  blood: string;
  bloodBright: string;
  ember: string;
  holy: string;
  attr: Record<AttributeId, string>;
}

const FALLBACK: Record<string, string> = {
  '--ds-void': '#050408',
  '--ds-ink': '#0b0a0f',
  '--ds-coal': '#131118',
  '--ds-stone-900': '#1a1721',
  '--ds-stone-800': '#221e2a',
  '--ds-stone-700': '#2d2836',
  '--ds-stone-600': '#3b3546',
  '--ds-stone-500': '#4d4659',
  '--ds-stone-400': '#686074',
  '--ds-bone': '#d9ceb5',
  '--ds-bone-bright': '#f1e9d2',
  '--ds-bone-dim': '#9b917f',
  '--ds-bone-dark': '#6a6256',
  '--ds-gold': '#c8a149',
  '--ds-gold-dim': '#86692d',
  '--ds-blood': '#9f1b22',
  '--ds-blood-bright': '#d2332f',
  '--ds-ember': '#e17a2d',
  '--ds-holy': '#ecdf9c',
  '--ds-essence': '#4b8db1',
  '--ds-void-magic': '#7a4fb0',
  '--ds-ok': '#6f9a52',
  '--ds-blight': '#77913b',
};

export function readPalette(): TreePalette {
  const css = typeof document !== 'undefined' ? getComputedStyle(document.documentElement) : null;
  const v = (name: string): string => css?.getPropertyValue(name).trim() || FALLBACK[name] || '#ff00ff';
  return {
    void: v('--ds-void'),
    ink: v('--ds-ink'),
    coal: v('--ds-coal'),
    stone900: v('--ds-stone-900'),
    stone800: v('--ds-stone-800'),
    stone700: v('--ds-stone-700'),
    stone600: v('--ds-stone-600'),
    stone500: v('--ds-stone-500'),
    stone400: v('--ds-stone-400'),
    bone: v('--ds-bone'),
    boneBright: v('--ds-bone-bright'),
    boneDim: v('--ds-bone-dim'),
    boneDark: v('--ds-bone-dark'),
    gold: v('--ds-gold'),
    goldDim: v('--ds-gold-dim'),
    blood: v('--ds-blood'),
    bloodBright: v('--ds-blood-bright'),
    ember: v('--ds-ember'),
    holy: v('--ds-holy'),
    attr: {
      STR: v('--ds-blood-bright'),
      AGI: v('--ds-ok'),
      VIT: v('--ds-ember'),
      INT: v('--ds-essence'),
      WIL: v('--ds-void-magic'),
      PER: v('--ds-holy'),
      LCK: v('--ds-gold'),
    },
  };
}

// --- pixel primitives ------------------------------------------------------------------------------------------

export function px(g: Ctx, x: number, y: number, color: string, w = 1, h = 1): void {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
}

/** Bresenham line of square `t`×`t` dots; `dash` = [on, off] in steps, `phase` shifts the pattern. */
export function pixelLine(g: Ctx, x0: number, y0: number, x1: number, y1: number, color: string, t = 1, dash?: [number, number], phase = 0): void {
  g.fillStyle = color;
  let x = Math.round(x0);
  let y = Math.round(y0);
  const xe = Math.round(x1);
  const ye = Math.round(y1);
  const dx = Math.abs(xe - x);
  const dy = -Math.abs(ye - y);
  const sx = x < xe ? 1 : -1;
  const sy = y < ye ? 1 : -1;
  let err = dx + dy;
  const off = t > 1 ? Math.floor(t / 2) : 0;
  let step = phase;
  for (;;) {
    if (!dash || step % (dash[0] + dash[1]) < dash[0]) g.fillRect(x - off, y - off, t, t);
    step++;
    if (x === xe && y === ye) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
}

/** Filled disc of radius r centred on the pixel (cx, cy): diameter 2r + 1. */
export function disc(g: Ctx, cx: number, cy: number, r: number, color: string): void {
  g.fillStyle = color;
  for (let dy = -r; dy <= r; dy++) {
    const w = Math.floor(Math.sqrt(r * r + r - dy * dy));
    g.fillRect(cx - w, cy + dy, w * 2 + 1, 1);
  }
}

/** One-pixel ring of radius r (the outline of `disc(r)`). */
export function ring(g: Ctx, cx: number, cy: number, r: number, color: string): void {
  g.fillStyle = color;
  for (let dy = -r; dy <= r; dy++) {
    const wo = Math.floor(Math.sqrt(r * r + r - dy * dy));
    const q = (r - 1) * (r - 1) + (r - 1) - dy * dy;
    const wi = r >= 1 && Math.abs(dy) <= r - 1 && q >= 0 ? Math.floor(Math.sqrt(q)) : -1;
    if (wi < 0) {
      g.fillRect(cx - wo, cy + dy, wo * 2 + 1, 1);
      continue;
    }
    const span = Math.max(1, wo - wi);
    g.fillRect(cx - wo, cy + dy, span, 1);
    g.fillRect(cx + wo - span + 1, cy + dy, span, 1);
  }
}

/** Outline of a diamond of "radius" r. */
export function diamond(g: Ctx, cx: number, cy: number, r: number, color: string, filled = false): void {
  g.fillStyle = color;
  for (let dy = -r; dy <= r; dy++) {
    const w = r - Math.abs(dy);
    if (filled) g.fillRect(cx - w, cy + dy, w * 2 + 1, 1);
    else {
      g.fillRect(cx - w, cy + dy, 1, 1);
      g.fillRect(cx + w, cy + dy, 1, 1);
    }
  }
}

// --- deterministic noise for the star field ------------------------------------------------------------------

function hash(n: number): number {
  let x = n | 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

// --- the static layer ------------------------------------------------------------------------------------------

export interface StaticLayerInput {
  zoom: number;
  states: ReadonlyMap<TreeNodeId, NodeState>;
  palette: TreePalette;
}

type LinkState = 'allocated' | 'available' | 'idle' | 'locked';

function linkState(a: NodeState, b: NodeState): LinkState {
  if (a === 'locked' || b === 'locked') return 'locked';
  if (a === 'allocated' && b === 'allocated') return 'allocated';
  if ((a === 'allocated' && b === 'available') || (a === 'available' && b === 'allocated')) return 'available';
  return 'idle';
}

function drawChart(g: Ctx, size: number, zoom: number, p: TreePalette): void {
  const s = ZOOMS[zoom] ?? ZOOMS[2];
  const c = Math.floor(size / 2);
  g.fillStyle = p.void;
  g.fillRect(0, 0, size, size);
  // faint nebula: two discs with a dithered rim
  const bands: [number, string][] = [
    [Math.round(960 * s), p.ink],
    [Math.round(560 * s), p.coal],
  ];
  for (const [r, col] of bands) {
    disc(g, c, c, r - 4, col);
    g.fillStyle = col;
    for (let dy = -r; dy <= r; dy++) {
      const w = Math.floor(Math.sqrt(r * r - dy * dy));
      const inner = r - 4 >= Math.abs(dy) ? Math.floor(Math.sqrt((r - 4) * (r - 4) + (r - 4) - dy * dy)) : -1;
      for (let x = -w; x <= -inner - 1; x++) if (((x + dy) & 1) === 0) g.fillRect(c + x, c + dy, 1, 1);
      for (let x = inner + 1; x <= w; x++) if (((x + dy) & 1) === 0) g.fillRect(c + x, c + dy, 1, 1);
    }
  }
  // stars
  const stars = Math.round((size * size) / 260);
  for (let i = 0; i < stars; i++) {
    const x = Math.floor(hash(i * 3 + 1) * size);
    const y = Math.floor(hash(i * 3 + 2) * size);
    const b = hash(i * 3 + 3);
    g.fillStyle = b > 0.97 ? p.boneDim : b > 0.85 ? p.stone500 : p.stone700;
    g.fillRect(x, y, 1, 1);
    if (b > 0.995) {
      g.fillRect(x - 1, y, 3, 1);
      g.fillRect(x, y - 1, 1, 3);
    }
  }
  // astrolabe rings with ticks
  const rings = [110, 200, 480, 740, 960];
  rings.forEach((r0, i) => {
    const r = Math.round(r0 * s);
    const dotted = i === 2 || i === 3;
    const ticks = i === 4 ? 96 : i === 0 ? 0 : 48;
    // ring as a dotted / solid circle
    const steps = Math.max(48, Math.round(2 * Math.PI * r));
    g.fillStyle = i === 4 ? p.stone600 : p.stone800;
    for (let k = 0; k < steps; k++) {
      if (dotted && k % 3 !== 0) continue;
      const a = (k / steps) * Math.PI * 2;
      g.fillRect(c + Math.round(Math.cos(a) * r), c + Math.round(Math.sin(a) * r), 1, 1);
    }
    g.fillStyle = p.stone600;
    for (let k = 0; k < ticks; k++) {
      const a = (k / ticks) * Math.PI * 2;
      const long = k % (ticks / 8) === 0;
      const len = long ? 4 : 2;
      for (let d = 1; d <= len; d++) g.fillRect(c + Math.round(Math.cos(a) * (r + d)), c + Math.round(Math.sin(a) * (r + d)), 1, 1);
    }
  });
  // eight sector spokes (outer rim), like the meridians of a star chart
  g.fillStyle = p.stone700;
  for (let k = 0; k < 8; k++) {
    const a = ((-90 + 45 * k) * Math.PI) / 180;
    for (let r = Math.round(965 * s); r < Math.round(TREE_RADIUS * s) - 2; r++) g.fillRect(c + Math.round(Math.cos(a) * r), c + Math.round(Math.sin(a) * r), 1, 1);
  }
  // engraved plates under the cluster wheels
  for (const l of CLUSTER_LABELS) {
    const cx = c + Math.round(l.x * s);
    const cy = c + Math.round(l.y * s);
    const r = Math.round(80 * s);
    disc(g, cx, cy + 1, r + 1, '#000');
    disc(g, cx, cy, r, p.stone900);
    ring(g, cx, cy, r, p.stone700);
    if (r > 8) ring(g, cx, cy, r - 3, p.stone800);
  }
  // compass rose at the centre
  const rr = Math.max(4, Math.round(60 * s));
  pixelLine(g, c - rr, c, c + rr, c, p.stone600);
  pixelLine(g, c, c - rr, c, c + rr, p.stone600);
  diamond(g, c, c, Math.max(2, Math.round(rr / 3)), p.goldDim);
  px(g, c, c, p.gold);
}

export function linkPairs(): [TreeNodeDef, TreeNodeDef][] {
  const out: [TreeNodeDef, TreeNodeDef][] = [];
  for (const a of TREE_NODES) {
    for (const id of a.links) {
      if (id <= a.id) continue;
      const b = findTreeNode(id);
      if (b) out.push([a, b]);
    }
  }
  return out;
}

const LINKS = linkPairs();

function drawLink(g: Ctx, a: { x: number; y: number }, b: { x: number; y: number }, st: LinkState, zoom: number, p: TreePalette): void {
  if (st === 'allocated') {
    const t = zoom >= 2 ? 3 : 2;
    pixelLine(g, a.x, a.y + 1, b.x, b.y + 1, '#000', t);
    pixelLine(g, a.x, a.y, b.x, b.y, p.goldDim, t);
    pixelLine(g, a.x, a.y, b.x, b.y, p.bone, 1);
  } else if (st === 'available') {
    pixelLine(g, a.x, a.y + 1, b.x, b.y + 1, '#000', zoom >= 2 ? 2 : 1);
    pixelLine(g, a.x, a.y, b.x, b.y, p.boneDark, zoom >= 2 ? 2 : 1);
  } else if (st === 'idle') {
    if (zoom >= 2) pixelLine(g, a.x, a.y + 1, b.x, b.y + 1, '#000', 2);
    pixelLine(g, a.x, a.y, b.x, b.y, p.stone600, zoom >= 2 ? 2 : 1);
    if (zoom >= 2) pixelLine(g, a.x, a.y, b.x, b.y, p.stone500, 1, [1, 3]);
  } else {
    pixelLine(g, a.x, a.y, b.x, b.y, p.stone800, 1, [2, 2]);
  }
}

/** Draws one node at layer / screen position (x, y). */
export function drawNode(g: Ctx, node: TreeNodeDef, x: number, y: number, st: NodeState, zoom: number, p: TreePalette): void {
  const r = nodeRadius(node.kind, zoom);
  const sprite = zoom >= ICON_ZOOM ? treeNodeSprite(node, st) : null;
  if (sprite) {
    g.drawImage(sprite, Math.round(x - sprite.width / 2), Math.round(y - sprite.height / 2));
    if (st === 'locked') {
      // another origin's start: barred with iron
      const h = Math.floor(sprite.width / 2) - 2;
      pixelLine(g, x - h, y - h, x + h, y + h, p.stone400);
      pixelLine(g, x - h, y + h, x + h, y - h, p.stone400);
    }
    return;
  }
  const lit = st === 'allocated';
  const rim = lit ? p.gold : st === 'available' ? p.bone : st === 'locked' ? p.stone700 : p.stone500;
  const firstAttr = node.bonus.modifiers?.find((m) => m.target in p.attr)?.target as AttributeId | undefined;
  const core = firstAttr ? p.attr[firstAttr] : p.boneDim;
  if (node.kind === 'keystone') {
    diamond(g, x, y + 1, r + 1, '#000', true);
    diamond(g, x, y, r + 1, lit ? p.goldDim : p.stone800, true);
    diamond(g, x, y, r + 1, rim);
    diamond(g, x, y, r - 1, lit ? p.gold : p.stone600);
    disc(g, x, y, Math.max(1, Math.floor(r / 3)), lit ? p.bloodBright : st === 'available' ? p.blood : p.stone600);
    if (lit) px(g, x, y, p.boneBright);
    return;
  }
  if (node.kind === 'start') {
    disc(g, x, y + 1, r, '#000');
    disc(g, x, y, r, st === 'locked' ? p.stone900 : p.stone800);
    ring(g, x, y, r, rim);
    const col = st === 'locked' ? p.stone600 : lit ? p.gold : p.boneDim;
    pixelLine(g, x, y - r + 2, x, y + r - 2, col);
    pixelLine(g, x - r + 3, y - 1, x + r - 3, y - 1, col);
    return;
  }
  disc(g, x, y + 1, r, '#000');
  disc(g, x, y, r, lit ? p.stone700 : p.stone900);
  ring(g, x, y, r, rim);
  if (node.kind === 'notable') {
    ring(g, x, y, r - 2, lit ? p.goldDim : p.stone700);
    // four studs
    px(g, x, y - r - 1, rim);
    px(g, x, y + r + 1, rim);
    px(g, x - r - 1, y, rim);
    px(g, x + r + 1, y, rim);
    disc(g, x, y, Math.max(1, r - 4), lit ? p.bloodBright : st === 'available' ? p.blood : p.stone600);
    if (lit) px(g, x - 1, y - 1, p.boneBright);
    return;
  }
  if (r >= 3) disc(g, x, y, r - 2, lit ? core : st === 'available' ? p.stone500 : p.stone800);
  if (lit && r >= 3) px(g, x - 1, y - 1, p.boneBright);
}

export interface StaticLayer {
  canvas: HTMLCanvasElement;
  zoom: number;
}

export function renderStaticLayer({ zoom, states, palette: p }: StaticLayerInput, reuse?: HTMLCanvasElement): StaticLayer {
  const size = layerSize(zoom);
  const canvas = reuse ?? document.createElement('canvas');
  if (canvas.width !== size) canvas.width = size;
  if (canvas.height !== size) canvas.height = size;
  const g = canvas.getContext('2d');
  if (!g) return { canvas, zoom };
  g.imageSmoothingEnabled = false;
  drawChart(g, size, zoom, p);
  const order: LinkState[] = ['locked', 'idle', 'available', 'allocated'];
  for (const want of order) {
    for (const [a, b] of LINKS) {
      const st = linkState(states.get(a.id) ?? 'unallocated', states.get(b.id) ?? 'unallocated');
      if (st !== want) continue;
      drawLink(g, layerPos(a, zoom), layerPos(b, zoom), st, zoom, p);
    }
  }
  for (const node of TREE_NODES) {
    const pos = layerPos(node, zoom);
    drawNode(g, node, pos.x, pos.y, states.get(node.id) ?? 'unallocated', zoom, p);
  }
  return { canvas, zoom };
}

// --- per-frame overlays ----------------------------------------------------------------------------------------

export interface FrameInput {
  zoom: number;
  /** Screen position of the static layer's origin. */
  offX: number;
  offY: number;
  timeMs: number;
  hovered: TreeNodeId | null;
  /** Path preview: allocated anchor first, then the nodes to allocate. */
  path: TreeNodeId[];
  pathAffordable: boolean;
  matches: readonly TreeNodeId[];
  refundTarget: TreeNodeId | null;
  states: ReadonlyMap<TreeNodeId, NodeState>;
  palette: TreePalette;
}

export function drawFrame(g: Ctx, w: number, h: number, layer: StaticLayer, f: FrameInput): void {
  const p = f.palette;
  g.imageSmoothingEnabled = false;
  g.fillStyle = p.void;
  g.fillRect(0, 0, w, h);
  g.drawImage(layer.canvas, f.offX, f.offY);
  const at = (id: TreeNodeId): { x: number; y: number; node: TreeNodeDef } | null => {
    const node = findTreeNode(id);
    if (!node) return null;
    const lp = layerPos(node, f.zoom);
    return { x: lp.x + f.offX, y: lp.y + f.offY, node };
  };
  // search matches: a slow pulse of holy light
  const pulse = Math.floor(f.timeMs / 350) % 2;
  for (const id of f.matches) {
    const a = at(id);
    if (!a || a.x < -20 || a.y < -20 || a.x > w + 20 || a.y > h + 20) continue;
    const r = nodeRadius(a.node.kind, f.zoom) + 3 + pulse;
    ring(g, a.x, a.y, r, p.holy);
    ring(g, a.x, a.y, r + 1, '#000');
  }
  // path preview: marching ember along the links
  if (f.path.length > 1) {
    const col = f.pathAffordable ? p.ember : p.bloodBright;
    const phase = Math.floor(f.timeMs / 60);
    for (let i = 1; i < f.path.length; i++) {
      const a = at(f.path[i - 1] as TreeNodeId);
      const b = at(f.path[i] as TreeNodeId);
      if (!a || !b) continue;
      pixelLine(g, a.x, a.y, b.x, b.y, '#000', 3);
      pixelLine(g, a.x, a.y, b.x, b.y, col, 1, [3, 2], -phase);
    }
    for (let i = 1; i < f.path.length; i++) {
      const a = at(f.path[i] as TreeNodeId);
      if (!a) continue;
      drawNode(g, a.node, a.x, a.y, f.states.get(a.node.id) ?? 'unallocated', f.zoom, p);
      ring(g, a.x, a.y, nodeRadius(a.node.kind, f.zoom) + 2, col);
    }
  }
  if (f.refundTarget) {
    const a = at(f.refundTarget);
    if (a) {
      const r = nodeRadius(a.node.kind, f.zoom) + 2;
      ring(g, a.x, a.y, r, p.bloodBright);
      pixelLine(g, a.x - r, a.y - r, a.x + r, a.y + r, p.bloodBright);
      pixelLine(g, a.x - r, a.y + r, a.x + r, a.y - r, p.bloodBright);
    }
  }
  if (f.hovered) {
    const a = at(f.hovered);
    if (a) {
      const r = nodeRadius(a.node.kind, f.zoom) + 2;
      ring(g, a.x, a.y, r, p.boneBright);
      ring(g, a.x, a.y, r + 1, '#000');
    }
  }
}
