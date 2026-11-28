/**
 * ICONS — the seam between the UI and the icon art.
 *
 * Owner: art-ui (Phase 2). PLACEHOLDER bodies by foundation: every function below already returns a deterministic
 * canvas of the final size (flat tile, 1 px ink outline, a 2–3 letter glyph or a simple shape derived from the
 * id), so UI code can be written and tested now; art-ui replaces the drawing, NOT the signatures.
 *
 * STABLE API (do not change names, parameters or sizes without the coordinator):
 *
 *   CELL = 24                                                    one inventory cell, in pixels
 *   itemIcon(baseId, { rarity? })      (w·24) × (h·24)           w, h = the item base size, UNROTATED
 *   skillIcon(id) · spellIcon(id)      24 × 24
 *   statusIcon(id) · woundIcon(id) · mindIcon(traumaId | afflictionId | virtueId)
 *   attributeIcon(id) · uiIcon(name)   12 × 12
 *   treeNodeIcon(node, state)          small 12 · notable / start 20 · keystone 28; state locked|available|allocated
 *   bodyDiagram(body, { w?, h?, maxHp? })   48 × 96 by default; front view, the hero's RIGHT arm is on the LEFT
 *
 * Contract for every implementation:
 *  - Returns an `HTMLCanvasElement` that is CACHED per key and shared: never draw on it or resize it; show it
 *    with `<Icon source={…} />` (src/ui/base/icon.tsx) or `g.drawImage(icon, x, y)`.
 *  - Deterministic: same arguments → same pixels. No randomness, no time.
 *  - Nothing touches the DOM at import time: canvases are created on first use, so sim-free unit tests under
 *    node can import this module (and test the pure helpers at the bottom).
 */
import type {
  AfflictionId,
  AttributeId,
  BodyPartId,
  EyeId,
  ItemBaseId,
  ItemKind,
  Rarity,
  SkillId,
  SpellId,
  StatusId,
  TraumaId,
  VirtueId,
  WoundId,
} from '../../data/ids';
import { AFFLICTIONS, BODY_PARTS, POSITIVE_TRAUMAS, VIRTUES } from '../../data/ids';
import { findItemBase } from '../../data/items';
import { partHpSplit } from '../../sim/defaults';
import type { Body, TreeNodeDef } from '../../sim/types';

/** One inventory cell in pixels. */
export const CELL = 24;
/** Side of the small square icons (statuses, wounds, attributes, UI). */
export const SMALL = 12;

export type UiIconName =
  | 'gold'
  | 'light'
  | 'ration'
  | 'torch'
  | 'lock'
  | 'key'
  | 'rotate'
  | 'weight'
  | 'skull'
  | 'heart'
  | 'essence'
  | 'stress'
  | 'eye'
  | 'hand'
  | 'search'
  | 'flee'
  | 'pause'
  | 'play'
  | 'speed'
  | 'close'
  | 'check'
  | 'warn'
  | 'arrow_up'
  | 'arrow_down'
  | 'arrow_left'
  | 'arrow_right'
  | 'plus'
  | 'minus'
  | 'info'
  | 'sort'
  | 'trash'
  | 'bag'
  | 'sword'
  | 'shield'
  | 'scroll'
  | 'level'
  | 'xp'
  | 'depth'
  | 'hunger'
  | 'bell';

export type TreeNodeState = 'locked' | 'available' | 'allocated';

/** How a body part is drawn. `prosthetic`: severed with a fitted prosthetic. */
export type BodyPartLook = 'ok' | 'hurt' | 'critical' | 'mangled' | 'severed' | 'prosthetic';

export interface BodyDiagramOptions {
  /** Size in pixels; default 48 × 96. */
  w?: number;
  h?: number;
  /** The hero's max HP (`computeStats(hero).stats.maxHp`): lets wounded parts show as hurt / critical. */
  maxHp?: number;
}

// ===============================================================================================================
// Public API
// ===============================================================================================================

/** Icon of an item base at its unrotated size; `rarity` tints the frame (GDD §7.3). */
export function itemIcon(baseId: ItemBaseId, opts: { rarity?: Rarity } = {}): HTMLCanvasElement {
  const rarity = opts.rarity ?? 'common';
  return cached(`item:${baseId}:${rarity}`, () => {
    const { w, h } = itemIconSize(baseId);
    const kind = findItemBase(baseId)?.kind;
    return tile(w, h, { fill: kind ? KIND_COLOR[kind] : INK_SOFT, rim: RARITY_COLOR[rarity], glyph: glyphOf(baseId, 3), shade: shadeOf(baseId) });
  });
}

export function skillIcon(id: SkillId): HTMLCanvasElement {
  return cached(`skill:${id}`, () => tile(CELL, CELL, { fill: pick(SKILL_COLORS, id), rim: BONE_DIM, glyph: glyphOf(id.replace(/^(enemy|tree)_/, ''), 3), shape: 'diamond' }));
}

export function spellIcon(id: SpellId): HTMLCanvasElement {
  return cached(`spell:${id}`, () => tile(CELL, CELL, { fill: pick(SPELL_COLORS, id), rim: GOLD, glyph: glyphOf(id, 3), shape: 'round' }));
}

export function statusIcon(id: StatusId): HTMLCanvasElement {
  return cached(`status:${id}`, () => tile(SMALL, SMALL, { fill: STATUS_COLOR[id] ?? INK_SOFT, rim: INK, glyph: glyphOf(id, 2) }));
}

export function woundIcon(id: WoundId): HTMLCanvasElement {
  return cached(`wound:${id}`, () => tile(SMALL, SMALL, { fill: BLOOD_DARK, rim: BLOOD, glyph: glyphOf(id, 2) }));
}

/** Traumas (positive / negative), afflictions and virtues share one icon family. */
export function mindIcon(id: TraumaId | AfflictionId | VirtueId): HTMLCanvasElement {
  return cached(`mind:${id}`, () => tile(SMALL, SMALL, { fill: mindColor(id), rim: INK, glyph: glyphOf(id, 2), shape: 'round' }));
}

export function attributeIcon(id: AttributeId): HTMLCanvasElement {
  return cached(`attr:${id}`, () => tile(SMALL, SMALL, { fill: ATTRIBUTE_COLOR[id], rim: BONE_DIM, glyph: id.slice(0, 2) }));
}

/** Small monochrome symbols for HUD counters and buttons. Transparent background. */
export function uiIcon(name: UiIconName): HTMLCanvasElement {
  return cached(`ui:${name}`, () => {
    const canvas = createCanvas(SMALL, SMALL);
    const g = context(canvas);
    const color = UI_COLOR[name] ?? BONE;
    const bitmap = UI_BITMAPS[name];
    if (bitmap) {
      drawBitmap(g, bitmap, 3, 3, INK); // 1 px drop shadow
      drawBitmap(g, bitmap, 2, 2, color);
    } else {
      const text = glyphOf(name, 2);
      drawText(g, text, Math.floor((SMALL - textWidth(text)) / 2) + 1, 5, INK);
      drawText(g, text, Math.floor((SMALL - textWidth(text)) / 2), 4, color);
    }
    return canvas;
  });
}

/** A passive tree node: 12 px small, 20 px notable / start, 28 px keystone (GDD §8). */
export function treeNodeIcon(node: TreeNodeDef, state: TreeNodeState): HTMLCanvasElement {
  return cached(`tree:${node.id}:${node.kind}:${state}`, () => {
    const size = treeNodeSize(node.kind);
    const look = TREE_LOOK[state];
    const label = node.kind === 'small' ? glyphOf(node.bonus.modifiers?.[0]?.target ?? node.name, 2) : glyphOf(node.keystone ?? node.name, 3);
    return tile(size, size, { fill: look.fill, rim: look.rim, glyph: label, glyphColor: look.glyph, shape: node.kind === 'small' ? 'round' : node.kind === 'keystone' ? 'octagon' : 'diamond', doubleRim: node.kind === 'keystone' });
  });
}

/**
 * Tarkov-style body silhouette coloured per part (GDD §4.1, §11): green ok, amber hurt, orange critical, dark red
 * mangled, hollow severed, steel prosthetic; the eyes are two pixels (bright intact, amber injured, black lost,
 * steel prosthetic). Front view: the hero's right arm and leg are on the LEFT of the image.
 */
export function bodyDiagram(body: Body, opts: BodyDiagramOptions = {}): HTMLCanvasElement {
  const w = Math.max(12, Math.round(opts.w ?? 48));
  const h = Math.max(24, Math.round(opts.h ?? 96));
  const looks = BODY_PARTS.map((part) => bodyPartLook(body, part, opts.maxHp));
  const eyes = (['eyeL', 'eyeR'] as const).map((eye) => eyeLook(body, eye));
  return cached(`body:${w}x${h}:${looks.join(',')}:${eyes.join(',')}`, () => {
    const canvas = createCanvas(w, h);
    const g = context(canvas);
    const sx = w / 48;
    const sy = h / 96;
    const box = (x: number, y: number, bw: number, bh: number, look: BodyPartLook): void => {
      const rx = Math.round(x * sx);
      const ry = Math.round(y * sy);
      const rw = Math.max(2, Math.round(bw * sx));
      const rh = Math.max(2, Math.round(bh * sy));
      rect(g, rx - 1, ry - 1, rw + 2, rh + 2, INK);
      if (look === 'severed') {
        // a hollow outline and a bloody stump at the top
        rect(g, rx, ry, rw, rh, PART_COLOR.severed);
        rect(g, rx + 1, ry + 1, Math.max(0, rw - 2), Math.max(0, rh - 2), INK);
        rect(g, rx, ry, rw, Math.max(1, Math.round(2 * sy)), BLOOD);
      } else {
        rect(g, rx, ry, rw, rh, PART_COLOR[look]);
        rect(g, rx, ry, rw, 1, lighten(PART_COLOR[look]));
      }
    };
    const lookOf = (part: BodyPartId): BodyPartLook => looks[BODY_PARTS.indexOf(part)] ?? 'ok';
    for (const part of BODY_PARTS) {
      const [x, y, bw, bh] = BODY_LAYOUT[part];
      box(x, y, bw, bh, lookOf(part));
    }
    // eyes on the head: the hero's right eye is on the left
    const [hx, hy] = BODY_LAYOUT.head;
    const eyeSize = Math.max(1, Math.round(2 * sx));
    rect(g, Math.round((hx + 3) * sx), Math.round((hy + 5) * sy), eyeSize, eyeSize, EYE_COLOR[eyes[1] ?? 'intact']);
    rect(g, Math.round((hx + 7) * sx), Math.round((hy + 5) * sy), eyeSize, eyeSize, EYE_COLOR[eyes[0] ?? 'intact']);
    return canvas;
  });
}

/** Drop every cached canvas (art hot-reload, tests). */
export function clearIconCache(): void {
  cache.clear();
}

/** Replace how canvases are made (tests under node pass a fake); null restores `document.createElement`. */
export function setIconCanvasFactory(factory: ((w: number, h: number) => HTMLCanvasElement) | null): void {
  canvasFactory = factory;
  cache.clear();
}

// ===============================================================================================================
// Pure helpers (exported for tests and for layout code that needs sizes without drawing)
// ===============================================================================================================

/** Pixel size of an item icon: its base size in cells × CELL (1×1 for an unknown base). */
export function itemIconSize(baseId: ItemBaseId): { w: number; h: number } {
  const size = findItemBase(baseId)?.size;
  return { w: Math.max(1, size?.w ?? 1) * CELL, h: Math.max(1, size?.h ?? 1) * CELL };
}

export function treeNodeSize(kind: TreeNodeDef['kind']): number {
  return kind === 'small' ? 12 : kind === 'keystone' ? 28 : 20;
}

/**
 * Up to `max` capital letters / digits for an id: initials of its words (`kite_shield` → KS, `eyeInjured` → EI,
 * `scroll_ember_volley` → SEV), or the first letters of a single word (`longsword` → LON).
 */
export function glyphOf(id: string, max = 3): string {
  const words = id
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  if (words.length === 0) return '?';
  const text = words.length === 1 ? (words[0] as string).slice(0, max) : words.map((w) => w[0]).join('').slice(0, max);
  return text.toUpperCase();
}

/** How a body part should be drawn. Without `maxHp` only the structural states are known. */
export function bodyPartLook(body: Body, part: BodyPartId, maxHp?: number): BodyPartLook {
  const state = body.parts[part];
  if (state.condition === 'severed') return part !== 'head' && part !== 'torso' && body.prosthetics[part] ? 'prosthetic' : 'severed';
  if (state.condition === 'mangled') return 'mangled';
  if (maxHp === undefined || maxHp <= 0) return state.hp <= 0 ? 'critical' : 'ok';
  const max = partHpSplit(maxHp)[part];
  const ratio = max > 0 ? state.hp / max : 0;
  return ratio <= 0.34 ? 'critical' : ratio <= 0.67 ? 'hurt' : 'ok';
}

function eyeLook(body: Body, eye: EyeId): 'intact' | 'injured' | 'lost' | 'prosthetic' {
  const state = body.eyes[eye];
  return state === 'lost' && body.prosthetics[eye] ? 'prosthetic' : state;
}

// ===============================================================================================================
// Placeholder drawing — art-ui replaces everything below
// ===============================================================================================================

const INK = '#050408';
const INK_SOFT = '#2d2836';
const BONE = '#d9ceb5';
const BONE_BRIGHT = '#f1e9d2';
const BONE_DIM = '#9b917f';
const GOLD = '#c8a149';
const BLOOD = '#9f1b22';
const BLOOD_DARK = '#4a0c12';

const RARITY_COLOR: Record<Rarity, string> = { common: '#6a6256', magic: '#5f8fd6', rare: '#e0bb4c', cursed: '#9a58c4', relic: '#e0703a' };

const KIND_COLOR: Record<ItemKind, string> = {
  weapon: '#4b5563',
  offhand: '#5c5142',
  armor: '#3f4a55',
  jewelry: '#7a5c22',
  belt: '#5a4129',
  backpack: '#4d3a26',
  pouch: '#5a2f2f',
  container: '#4a4030',
  consumable: '#6f2327',
  ammo: '#5c5c44',
  oil: '#77551c',
  rune: '#43357a',
  scroll: '#7d6f4c',
  tome: '#47264a',
  key: '#6f6638',
  valuable: '#7d6427',
  currency: '#94792a',
  prosthetic: '#3f6068',
};

const SKILL_COLORS = ['#5a2a2a', '#3d4a5c', '#4a4a32', '#5a3d22', '#3a3a5a'] as const;
const SPELL_COLORS = ['#6a2f1c', '#2f5a6a', '#5a5a22', '#6a5a2f', '#5a1f2a', '#3d2a6a'] as const;

const STATUS_COLOR: Partial<Record<StatusId, string>> = {
  bleed: '#8a1a1f',
  blight: '#5d7330',
  burn: '#b55a1f',
  frostbite: '#4f8a9c',
  shocked: '#a89a2f',
  stun: '#6a6256',
  blind: '#1a1721',
  marked: '#8a2f5a',
  guard: '#4b5563',
  riposte: '#5c5c7a',
  regen: '#4f7a3d',
  hallowed: '#a8994f',
  frenzy: '#a8321f',
};

const ATTRIBUTE_COLOR: Record<AttributeId, string> = {
  STR: '#7a2a22',
  AGI: '#4f7a3d',
  VIT: '#8a1a1f',
  INT: '#2f5a8a',
  WIL: '#5a3d8a',
  PER: '#8a6a22',
  LCK: '#2f7a6a',
};

const PART_COLOR: Record<BodyPartLook, string> = {
  ok: '#6f9a52',
  hurt: '#c8a149',
  critical: '#c2562f',
  mangled: '#7a1218',
  severed: '#2a2530',
  prosthetic: '#5f8a96',
};

const EYE_COLOR = { intact: BONE_BRIGHT, injured: '#c8a149', lost: INK, prosthetic: '#5f8a96' } as const;

const UI_COLOR: Partial<Record<UiIconName, string>> = {
  gold: GOLD,
  light: '#e17a2d',
  torch: '#e17a2d',
  heart: '#d2332f',
  skull: BONE_BRIGHT,
  essence: '#4b8db1',
  stress: '#a98fd6',
  warn: '#e0bb4c',
  check: '#6f9a52',
  close: '#d2332f',
  xp: GOLD,
  level: GOLD,
  key: GOLD,
  bell: GOLD,
};

const TREE_LOOK: Record<TreeNodeState, { fill: string; rim: string; glyph: string }> = {
  locked: { fill: '#1a1721', rim: '#3b3546', glyph: '#6a6256' },
  available: { fill: '#2d2836', rim: GOLD, glyph: BONE },
  allocated: { fill: '#6f1219', rim: BONE_BRIGHT, glyph: BONE_BRIGHT },
};

/** x, y, w, h of each part in the 48 × 96 layout. */
const BODY_LAYOUT: Record<BodyPartId, readonly [number, number, number, number]> = {
  head: [18, 4, 12, 14],
  torso: [14, 21, 20, 33],
  armR: [5, 22, 7, 32],
  armL: [36, 22, 7, 32],
  legR: [14, 57, 9, 35],
  legL: [25, 57, 9, 35],
};

/** 3 × 5 pixel font, one row per digit, bit 4 = left column… stored as five 3-bit rows. */
const FONT: Record<string, readonly number[]> = {
  A: [2, 5, 7, 5, 5], B: [6, 5, 6, 5, 6], C: [3, 4, 4, 4, 3], D: [6, 5, 5, 5, 6], E: [7, 4, 6, 4, 7], F: [7, 4, 6, 4, 4],
  G: [3, 4, 5, 5, 3], H: [5, 5, 7, 5, 5], I: [7, 2, 2, 2, 7], J: [1, 1, 1, 5, 2], K: [5, 5, 6, 5, 5], L: [4, 4, 4, 4, 7],
  M: [5, 7, 7, 5, 5], N: [6, 5, 5, 5, 5], O: [2, 5, 5, 5, 2], P: [6, 5, 6, 4, 4], Q: [2, 5, 5, 6, 3], R: [6, 5, 6, 5, 5],
  S: [3, 4, 2, 1, 6], T: [7, 2, 2, 2, 2], U: [5, 5, 5, 5, 7], V: [5, 5, 5, 5, 2], W: [5, 5, 7, 7, 5], X: [5, 5, 2, 5, 5],
  Y: [5, 5, 2, 2, 2], Z: [7, 1, 2, 4, 7],
  '0': [7, 5, 5, 5, 7], '1': [2, 6, 2, 2, 7], '2': [6, 1, 2, 4, 7], '3': [6, 1, 2, 1, 6], '4': [5, 5, 7, 1, 1],
  '5': [7, 4, 6, 1, 6], '6': [3, 4, 6, 5, 2], '7': [7, 1, 2, 2, 2], '8': [2, 5, 2, 5, 2], '9': [2, 5, 3, 1, 6],
  '?': [6, 1, 2, 0, 2],
};

const ARROW_UP = ['...##...', '..####..', '.######.', '########', '...##...', '...##...', '...##...', '...##...'];
const transpose = (rows: readonly string[]): string[] => rows.map((_, x) => rows.map((row) => row[x]).join(''));

/** 8 × 8 shapes; names without one fall back to a two-letter glyph. */
const UI_BITMAPS: Partial<Record<UiIconName, readonly string[]>> = {
  arrow_up: ARROW_UP,
  arrow_down: [...ARROW_UP].reverse(),
  arrow_left: transpose(ARROW_UP),
  arrow_right: transpose([...ARROW_UP].reverse()),
  close: ['##....##', '###..###', '.######.', '..####..', '..####..', '.######.', '###..###', '##....##'],
  check: ['.......#', '......##', '.....##.', '#...##..', '##.##...', '.###....', '..#.....', '........'],
  pause: ['.##..##.', '.##..##.', '.##..##.', '.##..##.', '.##..##.', '.##..##.', '.##..##.', '.##..##.'],
  play: ['##......', '####....', '######..', '########', '########', '######..', '####....', '##......'],
  speed: ['#...#...', '##..##..', '###.###.', '########', '###.###.', '##..##..', '#...#...', '........'],
  heart: ['.##..##.', '########', '########', '########', '.######.', '..####..', '...##...', '........'],
  skull: ['.######.', '########', '#..##..#', '#..##..#', '########', '.##..##.', '.######.', '.#.##.#.'],
  gold: ['..####..', '.######.', '###.####', '###.####', '###.####', '###.####', '.######.', '..####..'],
  light: ['...#....', '..##....', '..###...', '.####.#.', '.######.', '.######.', '..####..', '........'],
  torch: ['...#....', '..###...', '..###...', '...#....', '..###...', '...#....', '...#....', '...#....'],
  lock: ['..####..', '.#....#.', '.#....#.', '########', '########', '###..###', '########', '########'],
  key: ['.##.....', '#..#....', '#..#####', '.##..#.#', '........', '........', '........', '........'],
  eye: ['........', '..####..', '.#.##.#.', '#..##..#', '.#.##.#.', '..####..', '........', '........'],
  warn: ['...##...', '..####..', '..#..#..', '.##..##.', '.##..##.', '########', '###..###', '########'],
  plus: ['...##...', '...##...', '...##...', '########', '########', '...##...', '...##...', '...##...'],
  minus: ['........', '........', '........', '########', '########', '........', '........', '........'],
  essence: ['...#....', '..###...', '..###...', '.#####..', '.#####..', '.#####..', '..###...', '........'],
  stress: ['#..#..#.', '.#.#.#..', '..###...', '#######.', '..###...', '.#.#.#..', '#..#..#.', '........'],
};

interface TileOptions {
  fill: string;
  rim: string;
  glyph: string;
  glyphColor?: string;
  /** 0..2: nudges the fill so neighbours of one kind differ a little. */
  shade?: number;
  shape?: 'square' | 'round' | 'diamond' | 'octagon';
  doubleRim?: boolean;
}

type Ctx = Pick<CanvasRenderingContext2D, 'fillRect' | 'fillStyle'>;

const cache = new Map<string, HTMLCanvasElement>();
let canvasFactory: ((w: number, h: number) => HTMLCanvasElement) | null = null;

function cached(key: string, make: () => HTMLCanvasElement): HTMLCanvasElement {
  let canvas = cache.get(key);
  if (!canvas) {
    canvas = make();
    cache.set(key, canvas);
  }
  return canvas;
}

function createCanvas(w: number, h: number): HTMLCanvasElement {
  if (canvasFactory) return canvasFactory(w, h);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

function context(canvas: HTMLCanvasElement): Ctx {
  const g = canvas.getContext('2d');
  if (!g) throw new Error('icons: Canvas2D is not available');
  return g;
}

function rect(g: Ctx, x: number, y: number, w: number, h: number, color: string): void {
  if (w <= 0 || h <= 0) return;
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
}

/** Is pixel (x, y) inside the shape that fills a w × h box? */
function inside(shape: NonNullable<TileOptions['shape']>, x: number, y: number, w: number, h: number): boolean {
  if (shape === 'square') return true;
  const dx = Math.abs(x + 0.5 - w / 2) / (w / 2);
  const dy = Math.abs(y + 0.5 - h / 2) / (h / 2);
  if (shape === 'round') return dx * dx + dy * dy <= 1.02;
  if (shape === 'diamond') return dx + dy <= 1.3;
  return dx + dy <= 1.45; // octagon: a square with cut corners
}

/** The placeholder tile: ink outline, rim, flat fill with a top highlight, centred glyph. */
function tile(w: number, h: number, o: TileOptions): HTMLCanvasElement {
  const canvas = createCanvas(w, h);
  const g = context(canvas);
  const shape = o.shape ?? 'square';
  const fill = o.shade ? shadeColor(o.fill, o.shade) : o.fill;
  const rimWidth = o.doubleRim ? 2 : 1;
  const cap = rimWidth + 2;
  // colour of one pixel: transparent outside, ink outline, rim, then the fill with a highlight along the top edge
  const colorAt = (x: number, y: number): string | null => {
    const d = depth(shape, x, y, w, h, cap);
    if (d === 0) return null;
    if (d === 1) return INK;
    if (d <= 1 + rimWidth) return o.rim;
    if (d === 2 + rimWidth && depth(shape, x, y - 1, w, h, cap) < d) return lighten(fill);
    return fill;
  };
  for (let y = 0; y < h; y++) {
    let x = 0;
    while (x < w) {
      const color = colorAt(x, y);
      // run-length: paint equal neighbours in one rect
      let run = 1;
      while (x + run < w && colorAt(x + run, y) === color) run++;
      if (color) rect(g, x, y, run, 1, color);
      x += run;
    }
  }
  const scale = Math.min(w, h) >= 48 ? 2 : 1;
  let text = o.glyph;
  while (text.length > 1 && textWidth(text) * scale > w - 4) text = text.slice(0, -1);
  const tx = Math.floor((w - textWidth(text) * scale) / 2);
  const ty = Math.floor((h - 5 * scale) / 2);
  drawText(g, text, tx + 1, ty + 1, INK, scale);
  drawText(g, text, tx, ty, o.glyphColor ?? BONE_BRIGHT, scale);
  return canvas;
}

/** Distance in pixels from the border of the shape, capped at `cap` (0 = outside). */
function depth(shape: NonNullable<TileOptions['shape']>, x: number, y: number, w: number, h: number, cap: number): number {
  if (!inside(shape, x, y, w, h)) return 0;
  for (let d = 1; d <= cap; d++) {
    if (x - d < 0 || y - d < 0 || x + d >= w || y + d >= h) return d;
    if (shape !== 'square' && (!inside(shape, x - d, y, w, h) || !inside(shape, x + d, y, w, h) || !inside(shape, x, y - d, w, h) || !inside(shape, x, y + d, w, h))) return d;
  }
  return cap + 1;
}

function textWidth(text: string): number {
  return text.length * 4 - 1;
}

function drawText(g: Ctx, text: string, x: number, y: number, color: string, scale = 1): void {
  g.fillStyle = color;
  for (let i = 0; i < text.length; i++) {
    const rows = FONT[text[i] as string] ?? (FONT['?'] as readonly number[]);
    for (let row = 0; row < 5; row++) {
      const bits = rows[row] ?? 0;
      for (let col = 0; col < 3; col++) {
        if (bits & (4 >> col)) g.fillRect(x + (i * 4 + col) * scale, y + row * scale, scale, scale);
      }
    }
  }
}

function drawBitmap(g: Ctx, rows: readonly string[], x: number, y: number, color: string): void {
  g.fillStyle = color;
  for (let row = 0; row < rows.length; row++) {
    const line = rows[row] as string;
    for (let col = 0; col < line.length; col++) if (line[col] === '#') g.fillRect(x + col, y + row, 1, 1);
  }
}

/** Stable small hash of an id (FNV-1a). */
function hashOf(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function pick<T>(list: readonly T[], id: string): T {
  return list[hashOf(id) % list.length] as T;
}

function shadeOf(id: string): number {
  return hashOf(id) % 3;
}

function channel(hex: string, index: number): number {
  return Number.parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16);
}

function toHex(r: number, g: number, b: number): string {
  const c = (v: number): string => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

function lighten(hex: string, amount = 28): string {
  return toHex(channel(hex, 0) + amount, channel(hex, 1) + amount, channel(hex, 2) + amount);
}

function shadeColor(hex: string, shade: number): string {
  const k = shade === 1 ? 12 : shade === 2 ? -10 : 0;
  return toHex(channel(hex, 0) + k, channel(hex, 1) + k, channel(hex, 2) + k);
}

function mindColor(id: TraumaId | AfflictionId | VirtueId): string {
  if ((AFFLICTIONS as readonly string[]).includes(id)) return '#5a1f4a';
  if ((VIRTUES as readonly string[]).includes(id)) return '#8a6a22';
  return (POSITIVE_TRAUMAS as readonly string[]).includes(id) ? '#3d6a3d' : '#3d2a6a';
}
