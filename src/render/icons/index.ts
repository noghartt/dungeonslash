/**
 * ICONS — the seam between the UI and the icon art.
 *
 * Owner: art-ui. The seam (names, parameters, sizes, caching) was laid down by foundation; the drawing is real
 * pixel art generated in code (ADR 0002): DOM-free generators in ./art/ return master-palette PixelBuffers, this
 * module turns them into cached canvases. Gallery: `gallery.html#icons` (every icon) and `#ui` (the skin).
 *
 * STABLE API (do not change names, parameters or sizes without the coordinator):
 *
 *   CELL = 24                                                    one inventory cell, in pixels
 *   itemIcon(baseId, { rarity?, relicId? })  (w·24) × (h·24)     w, h = the item base size, UNROTATED; a relic
 *                                                                with its `relicId` gets its unique variant
 *   skillIcon(id) · spellIcon(id)      24 × 24
 *   statusIcon(id) · woundIcon(id) · mindIcon(traumaId | afflictionId | virtueId)
 *   attributeIcon(id) · uiIcon(name)   12 × 12
 *   treeNodeIcon(node, state)          small 12 · notable / start 20 · keystone 28; state locked|available|allocated
 *   bodyDiagram(body, { w?, h?, maxHp? })   48 × 96 by default (96 × 192 large); front view, the hero's RIGHT arm
 *                                            is on the LEFT; bodyPartRect(part, w, h) = its clickable areas
 *
 * Contract for every implementation:
 *  - Returns an `HTMLCanvasElement` that is CACHED per key and shared: never draw on it or resize it; show it
 *    with `<Icon source={…} />` (src/ui/base/icon.tsx) or `g.drawImage(icon, x, y)`.
 *  - Deterministic: same arguments → same pixels. No randomness, no time.
 *  - Nothing touches the DOM at import time: canvases are created on first use, so sim-free unit tests under
 *    node can import this module (and test the pure helpers at the bottom).
 *
 * ASSETS V2 (ADR 0036): item, relic, skill, spell and the small status / wound / mind / attribute / UI icons are
 * taken from the v2 icon pack (src/render/v2/icons.ts, `assets/v2/icons`) when the player's art set is `v2`, the
 * atlas is decoded and the pack has a picture of exactly the seam's size; everything else — and everything under
 * `legacy` — is the procedural art. The rarity cue stays engine-drawn on top of either. A cached canvas keeps its
 * IDENTITY when the art changes (the set is switched, the atlas arrives): it is REPAINTED IN PLACE and
 * `onIconsChange` listeners are told, so whoever copied its pixels (`<Icon>` blits it into its own canvas) copies
 * them again: `iconsVersion()` as an effect dependency, or `useIconsVersion()` of src/ui/base/icon.tsx.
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
import { BODY_PARTS } from '../../data/ids';
import { findItemBase } from '../../data/items';
import { partHpSplit } from '../../sim/defaults';
import type { Body, TreeNodeDef } from '../../sim/types';
import type { PixelBuffer } from '../pixel/buffer';
import { u32ToHex } from '../pixel/palette';
import { bodyArt, partBounds } from './art/body';
import { drawItemIcon } from '../fp/hud/items';
import { applyRarity } from './art/rarity';
import { skillArt, spellArt } from './art/skills';
import { attributeIconArt, mindIconArt, statusArt, uiIconArt, woundArt } from './art/small';
import { treeNodeArt } from './art/tree';
import { skillFamily } from './art/skills';
import { v2Icon } from '../v2/icons';
import { onArtChange } from '../v2/store';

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
  | 'bell'
  // post-MVP title extras (ADR 0028)
  | 'github';

export type TreeNodeState = 'locked' | 'available' | 'allocated';

/**
 * How a body part is drawn — the alarm scale shared with the character screen and the battle HUD, least to most
 * alarming (ui/character `partTone`):
 *
 * | look        | when                                          | diagram                                    |
 * |-------------|-----------------------------------------------|--------------------------------------------|
 * | ok          | HP > 66 % of the part's max                   | bone parchment                             |
 * | hurt        | 25 % < HP ≤ 66 %                              | amber (gold ramp)                          |
 * | critical    | 0 < HP ≤ 25 %                                 | red (blood 3–6)                            |
 * | mangled     | limb at 0 HP / `mangled`                      | dark meat, a bone gash, drips              |
 * | severed     | limb cut off                                  | dotted ghost + stump with a bone end       |
 * | prosthetic  | severed with a fitted prosthetic              | the hook / clockwork arm / peg / iron leg  |
 * | deathsDoor  | head or torso at 0 HP (Death's Door)          | arterial red, ringed in blood              |
 */
export type BodyPartLook = 'ok' | 'hurt' | 'critical' | 'mangled' | 'severed' | 'prosthetic' | 'deathsDoor';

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

/**
 * Icon of an item base at its unrotated size. `rarity` adds the rarity cue (ART_DIRECTION §3: magic teal glow,
 * rare gold glow + iron corners, cursed violet glow + thorns, relic copper glow + bone corners); a `relic`
 * with its `relicId` (ItemInstance.relicId) shows that relic's unique variant of the base.
 */
export function itemIcon(baseId: ItemBaseId, opts: { rarity?: Rarity; relicId?: string } = {}): HTMLCanvasElement {
  const rarity = opts.rarity ?? 'common';
  const relic = rarity === 'relic' && opts.relicId ? opts.relicId : '';
  return cached(
    `item:${baseId}:${rarity}:${relic}`,
    () => v2ItemArt(baseId, relic),
    // the cue is drawn on a copy: the pack's picture is shared by every rarity of the base
    (art) => applyRarity(art, rarity),
    () => applyRarity(drawItemIcon(baseId, { rarity, ...(relic ? { relicId: relic } : {}) }), rarity),
  );
}

/**
 * The v2 picture of an item at its inventory size — a relic's own variant when the pack has one, else its base
 * (the relic cue is engine-drawn either way) — or undefined: draw the procedural art.
 */
function v2ItemArt(baseId: ItemBaseId, relicId: string): PixelBuffer | undefined {
  const { w, h } = itemIconSize(baseId);
  return (relicId ? v2Icon(`relic/${relicId}`, w, h) : undefined) ?? v2Icon(`item/${baseId}`, w, h);
}

/** Is this item drawn from the v2 pack right now? (Layouts that pose the legacy art by its geometry ask first.) */
export function itemIconIsV2(baseId: ItemBaseId, relicId?: string): boolean {
  return v2ItemArt(baseId, relicId ?? '') !== undefined;
}

const same = (art: PixelBuffer): PixelBuffer => art;
const v2Square = (key: string, size: number) => (): PixelBuffer | undefined => v2Icon(key, size, size);

/** 24×24 skill icon: square iron plate (blood-iron for enemy skills) with a pictogram of the action. */
export function skillIcon(id: SkillId): HTMLCanvasElement {
  // an enemy or tree skill without a picture of its own shows its family's (bite, claw, shriek, a swing…)
  return cached(`skill:${id}`, () => v2Icon(`skill/${id}`, CELL, CELL) ?? v2Icon(`skill/${skillFamily(id)}`, CELL, CELL), same, () => skillArt(id));
}

/** 24×24 spell icon: a round seal in the spell school's colour, its sigil in the field, a pictogram in front. */
export function spellIcon(id: SpellId): HTMLCanvasElement {
  return cached(`spell:${id}`, v2Square(`spell/${id}`, CELL), same, () => spellArt(id));
}

export function statusIcon(id: StatusId): HTMLCanvasElement {
  return cached(`status:${id}`, v2Square(`status/${id}`, SMALL), same, () => statusArt(id));
}

export function woundIcon(id: WoundId): HTMLCanvasElement {
  return cached(`wound:${id}`, v2Square(`wound/${id}`, SMALL), same, () => woundArt(id));
}

/** Traumas (positive / negative), afflictions and virtues share one icon family (a symbol on a category disc). */
export function mindIcon(id: TraumaId | AfflictionId | VirtueId): HTMLCanvasElement {
  return cached(`mind:${id}`, v2Square(`mind/${id}`, SMALL), same, () => mindIconArt(id));
}

export function attributeIcon(id: AttributeId): HTMLCanvasElement {
  return cached(`attr:${id}`, v2Square(`attr/${id}`, SMALL), same, () => attributeIconArt(id));
}

/** Small symbols for HUD counters and buttons. Transparent background, 1 px ink outline. */
export function uiIcon(name: UiIconName): HTMLCanvasElement {
  return cached(`ui:${name}`, v2Square(`ui/${name}`, SMALL), same, () => uiIconArt(name));
}

/** A passive tree node: 12 px small, 20 px notable / start, 28 px keystone (GDD §8). */
export function treeNodeIcon(node: TreeNodeDef, state: TreeNodeState): HTMLCanvasElement {
  return cached(`tree:${node.id}:${node.kind}:${state}`, none, same, () => treeNodeArt(node, state, treeNodeSize(node.kind)));
}

/**
 * Tarkov-style body silhouette in the manner of an anatomical woodcut (GDD §4.1, §11): each part engraved and
 * coloured by condition — bone parchment ok, amber hurt, red critical, dark meat with a bone gash mangled, a dotted
 * ghost with a stump severed, the fitted limb itself prosthetic; eyes bone white / bloodshot / an empty socket /
 * glass or eldritch; wound markers (fracture crack, infection spots, concussion stars); Death's Door rings head and
 * torso in blood. 48 × 96 by default, 96 × 192 for the large variant (any size works). Front view: the hero's
 * right arm and leg are on the LEFT of the image.
 */
export function bodyDiagram(body: Body, opts: BodyDiagramOptions = {}): HTMLCanvasElement {
  const w = Math.max(12, Math.round(opts.w ?? 48));
  const h = Math.max(24, Math.round(opts.h ?? 96));
  const looks = BODY_PARTS.map((part) => bodyPartLook(body, part, opts.maxHp));
  const eyes = (['eyeR', 'eyeL'] as const).map((eye) => eyeLook(body, eye)) as [EyeLookId, EyeLookId];
  const pros = (['armL', 'armR', 'legL', 'legR', 'eyeL', 'eyeR'] as const).map((p) => body.prosthetics[p] ?? '-');
  // wound markers in a canonical order (deduplicated): the same body always paints the same pixels
  const marks = [
    ...new Set(
      body.wounds
        .filter((x) => x.type === 'fracture' || x.type === 'infection' || x.type === 'sepsis' || x.type === 'concussion')
        .map((x) => `${x.type}@${x.part ?? ''}`),
    ),
  ].sort();
  const key = `body:${w}x${h}:${looks.join(',')}:${eyes.join(',')}:${pros.join(',')}:${marks.join(',')}:${body.deathsDoor ? 'dd' : ''}`;
  const hit = bodyCache.get(key);
  if (hit) {
    // refresh its place in the LRU order
    bodyCache.delete(key);
    bodyCache.set(key, hit);
    return hit;
  }
  const lookOf = Object.fromEntries(BODY_PARTS.map((p, i) => [p, looks[i] ?? 'ok'])) as Record<BodyPartId, BodyPartLook>;
  const canvas = toCanvas(
    bodyArt({
      w,
      h,
      looks: lookOf,
      eyes,
      prosthetics: body.prosthetics,
      wounds: marks.map((m) => {
        const [type, part] = m.split('@') as [WoundId, string];
        return part ? { type, part: part as BodyPartId } : { type };
      }),
      deathsDoor: body.deathsDoor,
    }),
  );
  bodyCache.set(key, canvas);
  if (bodyCache.size > BODY_CACHE_LIMIT) bodyCache.delete(bodyCache.keys().next().value as string);
  return canvas;
}

/** Drop every cached canvas (art hot-reload, tests). */
export function clearIconCache(): void {
  cache.clear();
  bodyCache.clear();
}

/** Replace how canvases are made (tests under node pass a fake); null restores `document.createElement`. */
export function setIconCanvasFactory(factory: ((w: number, h: number) => HTMLCanvasElement) | null): void {
  canvasFactory = factory;
  cache.clear();
  bodyCache.clear();
}

/**
 * A number that changes whenever the art changed (the art set was switched, images of the v2 pack arrived) and
 * cached icon canvases may have been repainted in place: put it in the dependencies of whatever copies an icon's
 * pixels or picks an icon by the art in use.
 */
export function iconsVersion(): number {
  return version;
}

/** Call `fn` (in a microtask) after the art changed and the cached canvases were repainted. Returns the unsubscribe. */
export function onIconsChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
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

/** How a body part should be drawn (table on `BodyPartLook`). Without `maxHp` only the structural states are known. */
export function bodyPartLook(body: Body, part: BodyPartId, maxHp?: number): BodyPartLook {
  const state = body.parts[part];
  const vital = part === 'head' || part === 'torso';
  if (state.condition === 'severed') return !vital && body.prosthetics[part] ? 'prosthetic' : 'severed';
  if (state.condition === 'mangled') return 'mangled';
  if (state.hp <= 0) return vital ? 'deathsDoor' : 'mangled';
  if (maxHp === undefined || maxHp <= 0) return 'ok';
  const max = partHpSplit(maxHp)[part];
  const ratio = max > 0 ? Math.min(1, state.hp / max) : 0;
  return ratio > 0.66 ? 'ok' : ratio > 0.25 ? 'hurt' : 'critical';
}

/**
 * Clickable area of a body part in a `bodyDiagram` of size w × h (same scaling as the art), in whole pixels.
 * Rectangles of neighbouring parts may overlap slightly (arms beside the torso); test the smaller part first.
 */
export function bodyPartRect(part: BodyPartId, w = 48, h = 96): { x: number; y: number; w: number; h: number } {
  const b = partBounds(part);
  const sx = w / 48;
  const sy = h / 96;
  const x0 = Math.floor(b.x * sx);
  const y0 = Math.floor(b.y * sy);
  return { x: x0, y: y0, w: Math.ceil((b.x + b.w) * sx) - x0, h: Math.ceil((b.y + b.h) * sy) - y0 };
}

type EyeLookId = 'intact' | 'injured' | 'lost' | 'prosthetic';

function eyeLook(body: Body, eye: EyeId): EyeLookId {
  const state = body.eyes[eye];
  return state === 'lost' && body.prosthetics[eye] ? 'prosthetic' : state;
}

// ===============================================================================================================
// Canvas plumbing
// ===============================================================================================================

/**
 * Icon canvases: a finite set (items × rarities × relics, skills, spells, small icons, tree nodes), kept for the
 * session. Body diagrams depend on the hero's state and size, so they live in a small LRU of their own.
 */
interface Entry {
  canvas: HTMLCanvasElement;
  /** the pack's picture this canvas shows (undefined: the procedural art) */
  from: PixelBuffer | undefined;
  v2: () => PixelBuffer | undefined;
  finish: (art: PixelBuffer) => PixelBuffer;
  legacy: () => PixelBuffer;
}

const cache = new Map<string, Entry>();
const bodyCache = new Map<string, HTMLCanvasElement>();
const BODY_CACHE_LIMIT = 48;
let canvasFactory: ((w: number, h: number) => HTMLCanvasElement) | null = null;
let version = 0;
const listeners = new Set<() => void>();
const none = (): undefined => undefined;

/**
 * The canvas of `key`: the pack's picture (`v2`, finished by `finish`) when there is one right now, else the
 * procedural `legacy` art. Made once; `refresh` repaints it when its source changes.
 */
function cached(key: string, v2: () => PixelBuffer | undefined, finish: (art: PixelBuffer) => PixelBuffer, legacy: () => PixelBuffer): HTMLCanvasElement {
  let entry = cache.get(key);
  if (!entry) {
    const from = v2();
    entry = { canvas: toCanvas(from ? finish(from) : legacy()), from, v2, finish, legacy };
    cache.set(key, entry);
  }
  return entry.canvas;
}

/**
 * The art changed (src/render/v2/store): every cached canvas whose source is no longer the one it shows is
 * repainted IN PLACE — the canvases are shared and held by components, their identity is the contract. The
 * listeners are told in a microtask, once per burst, after every other cache that repaints in place on the same
 * change (the equipment tab's, a portrait's) had its turn: whoever copies pixels then copies the new ones.
 */
function refresh(): void {
  for (const entry of cache.values()) {
    const from = entry.v2();
    if (from === entry.from) continue;
    try {
      const art = from ? entry.finish(from) : entry.legacy();
      // a picture of another size cannot be shown by this canvas (the seam's sizes are fixed): keep what it shows
      if (art.w !== entry.canvas.width || art.h !== entry.canvas.height) continue;
      paint(entry.canvas, art, true);
      entry.from = from;
    } catch {
      /* one icon that cannot be drawn must not stop the others */
    }
  }
  version += 1;
  if (announcing) return;
  announcing = true;
  queueMicrotask(() => {
    announcing = false;
    for (const fn of [...listeners]) {
      try {
        fn();
      } catch {
        /* a listener that throws must not stop the others */
      }
    }
  });
}

let announcing = false;

onArtChange(refresh);

function createCanvas(w: number, h: number): HTMLCanvasElement {
  if (canvasFactory) return canvasFactory(w, h);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

type Ctx = Pick<CanvasRenderingContext2D, 'fillRect' | 'fillStyle'> & Partial<Pick<CanvasRenderingContext2D, 'putImageData' | 'clearRect'>>;

/** A finished PixelBuffer as a new canvas. */
function toCanvas(buf: PixelBuffer): HTMLCanvasElement {
  const canvas = createCanvas(buf.w, buf.h);
  paint(canvas, buf, false);
  return canvas;
}

/**
 * Write a PixelBuffer onto a canvas of its size. Browsers get one putImageData (which replaces every pixel);
 * contexts without it (the node test fake) get run-length fillRects of the same pixels over a cleared canvas, so
 * both paths paint identical colours.
 */
function paint(canvas: HTMLCanvasElement, buf: PixelBuffer, again: boolean): void {
  const g = canvas.getContext('2d') as Ctx | null;
  if (!g) throw new Error('icons: Canvas2D is not available');
  if (typeof g.putImageData === 'function' && typeof ImageData !== 'undefined') {
    const bytes = new Uint8ClampedArray(buf.w * buf.h * 4);
    bytes.set(new Uint8Array(buf.data.buffer, buf.data.byteOffset, buf.w * buf.h * 4));
    g.putImageData(new ImageData(bytes, buf.w, buf.h), 0, 0);
    return;
  }
  if (again) g.clearRect?.(0, 0, buf.w, buf.h);
  for (let y = 0; y < buf.h; y++) {
    let x = 0;
    while (x < buf.w) {
      const c = buf.data[y * buf.w + x]!;
      let run = 1;
      while (x + run < buf.w && buf.data[y * buf.w + x + run] === c) run++;
      if (c >>> 24 !== 0) {
        g.fillStyle = u32ToHex(c);
        g.fillRect(x, y, run, 1);
      }
      x += run;
    }
  }
}
