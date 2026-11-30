// The icon and UI-skin atlases of the v2 pack (ADR 0036; owner: icons-ui): `assets/v2/icons/icons.json` and
// `assets/v2/ui/ui.json` name rectangles on a few PNG atlases — item bases at their inventory size, relic
// variants, skill and spell icons, the small status / wound / mind icons, and the pieces of the UI skin (9-slice
// frames and images). The icon seam (src/render/icons) and the skin provider (src/ui/art) ask here first and draw
// their own procedural art for whatever is missing, not decoded yet, the wrong size, or when the set is `legacy`.
//
//   icons.json  { "sheets": { "items": "items.png", … },
//                 "icons":  { "item/longsword": ["items", x, y, w, h], "skill/slash": […], "status/bleed": […] } }
//   ui.json     { "sheets": { "skin": "skin.png" },
//                 "frames": { "panel-iron": { "at": ["skin", x, y, w, h], "slice": [t, r, b, l], "fill": true,
//                                             "repeat": "repeat", "pad": 1 } },
//                 "images": { "cell": ["skin", x, y, 24, 24] } }
//
// Keys are `<family>/<id>`: `item/<ItemBaseId>`, `relic/<relicId>`, `skill/<SkillId | enemy_<family>>`,
// `spell/<SpellId>`, `status/<StatusId>`, `wound/<WoundId>`, `mind/<id>`, `attr/<AttributeId>`, `ui/<name>`,
// `body/<name>`, `portrait/<name>`. A rectangle that is malformed is skipped and reported (`problems`); one that
// does not lie on its decoded sheet is rejected when first asked for. DOM-free; decoding is loader.ts's.

import { PixelBuffer } from '../pixel/buffer';
import { loadV2Images } from './loader';
import { packPath } from './pack';
import { rejectV2Sheet, v2Active, v2Image, v2ImageAny, v2Pack } from './store';

/** A rectangle on a sheet of the pack (`sheet` is a pack path, e.g. `icons/items.png`). */
export interface V2IconRect {
  sheet: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A 9-slice frame of the UI skin: its rectangle plus the CSS `border-image` numbers. */
export interface V2SkinFrameDef extends V2IconRect {
  t: number;
  r: number;
  b: number;
  l: number;
  fill: boolean;
  repeat: 'repeat' | 'stretch' | 'round';
  pad: number;
}

export interface V2IconPack {
  /** `<family>/<id>` → rectangle */
  icons: Map<string, V2IconRect>;
  frames: Map<string, V2SkinFrameDef>;
  images: Map<string, V2IconRect>;
  /** the PNGs (pack paths) the rectangles lie on */
  files: string[];
  problems: string[];
}

export const EMPTY_ICON_PACK: V2IconPack = { icons: new Map(), frames: new Map(), images: new Map(), files: [], problems: [] };

/** The largest atlas side and rectangle count read from a file (a malformed file cannot ask for the moon). */
const MAX_SIDE = 4096;
const MAX_RECTS = 4096;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

function sheetsOf(raw: unknown, dir: string, has: (path: string) => boolean, problems: string[], where: string): Map<string, string> {
  const out = new Map<string, string>();
  if (!isObj(raw)) return out;
  for (const [name, file] of Object.entries(raw)) {
    if (typeof file !== 'string' || !/^[\w.-]+\.png$/.test(file)) problems.push(`${where}: sheet "${name}": bad file`);
    else if (!has(`${dir}/${file}`)) problems.push(`${where}: sheet "${name}": ${file} not found`);
    else out.set(name, `${dir}/${file}`);
  }
  return out;
}

function rectOf(raw: unknown, sheets: Map<string, string>): V2IconRect | string {
  if (!Array.isArray(raw) || raw.length !== 5) return 'not [sheet, x, y, w, h]';
  const [name, x, y, w, h] = raw as unknown[];
  const sheet = typeof name === 'string' ? sheets.get(name) : undefined;
  if (!sheet) return `unknown sheet "${String(name)}"`;
  if (!isInt(x, 0, MAX_SIDE) || !isInt(y, 0, MAX_SIDE) || !isInt(w, 1, MAX_SIDE) || !isInt(h, 1, MAX_SIDE)) return 'bad rectangle';
  return { sheet, x, y, w, h };
}

/**
 * Read the two JSON files (already parsed; either may be undefined). `has` says whether a pack path is a PNG of
 * the pack. Pure: tests feed it literals.
 */
export function parseIconPack(iconsJson: unknown, uiJson: unknown, has: (path: string) => boolean): V2IconPack {
  const problems: string[] = [];
  const icons = new Map<string, V2IconRect>();
  const frames = new Map<string, V2SkinFrameDef>();
  const images = new Map<string, V2IconRect>();
  const files = new Set<string>();
  if (iconsJson !== undefined) {
    const where = 'icons/icons.json';
    if (!isObj(iconsJson)) problems.push(`${where}: not an object`);
    else {
      const sheets = sheetsOf(iconsJson.sheets, 'icons', has, problems, where);
      const entries = isObj(iconsJson.icons) ? Object.entries(iconsJson.icons).slice(0, MAX_RECTS) : [];
      for (const [key, raw] of entries) {
        const r = rectOf(raw, sheets);
        if (typeof r === 'string' || !/^[a-z]+\/[\w-]+$/i.test(key)) problems.push(`${where}: ${key}: ${typeof r === 'string' ? r : 'bad key'}`);
        else {
          icons.set(key, r);
          files.add(r.sheet);
        }
      }
    }
  }
  if (uiJson !== undefined) {
    const where = 'ui/ui.json';
    if (!isObj(uiJson)) problems.push(`${where}: not an object`);
    else {
      const sheets = sheetsOf(uiJson.sheets, 'ui', has, problems, where);
      const frameEntries = isObj(uiJson.frames) ? Object.entries(uiJson.frames).slice(0, MAX_RECTS) : [];
      for (const [name, raw] of frameEntries) {
        const r = isObj(raw) ? rectOf(raw.at, sheets) : 'not an object';
        const slice = isObj(raw) && Array.isArray(raw.slice) ? (raw.slice as unknown[]) : [];
        if (typeof r === 'string') {
          problems.push(`${where}: frame ${name}: ${r}`);
          continue;
        }
        const [t, rr, b, l] = slice;
        // the slices leave a centre: a frame whose borders eat the whole image cannot be a border-image
        if (slice.length !== 4 || !isInt(t, 0, r.h) || !isInt(b, 0, r.h) || !isInt(rr, 0, r.w) || !isInt(l, 0, r.w) || t + b >= r.h || l + rr >= r.w) {
          problems.push(`${where}: frame ${name}: bad slice`);
          continue;
        }
        const o = raw as Record<string, unknown>;
        const repeat = o.repeat === 'stretch' || o.repeat === 'round' ? o.repeat : 'repeat';
        frames.set(name, { ...r, t, r: rr, b, l, fill: o.fill !== false, repeat, pad: isInt(o.pad, 0, 64) ? o.pad : 1 });
        files.add(r.sheet);
      }
      const imageEntries = isObj(uiJson.images) ? Object.entries(uiJson.images).slice(0, MAX_RECTS) : [];
      for (const [name, raw] of imageEntries) {
        const r = rectOf(raw, sheets);
        if (typeof r === 'string') problems.push(`${where}: image ${name}: ${r}`);
        else {
          images.set(name, r);
          files.add(r.sheet);
        }
      }
    }
  }
  return { icons, frames, images, files: [...files].sort(), problems };
}

/** The two JSON files of the shipped pack, as Vite bundles them (raw text, parsed here one by one). */
function discoverIconPack(): V2IconPack {
  const raw = import.meta.glob<string>(['/assets/v2/icons/icons.json', '/assets/v2/ui/ui.json'], { eager: true, query: '?raw', import: 'default' });
  const parsed: Record<string, unknown> = {};
  const problems: string[] = [];
  for (const [file, text] of Object.entries(raw)) {
    try {
      parsed[packPath(file)] = JSON.parse(text) as unknown;
    } catch (error) {
      problems.push(`${packPath(file)}: not JSON (${error instanceof Error ? error.message : String(error)})`);
    }
  }
  const images = v2Pack().images;
  const pack = parseIconPack(parsed['icons/icons.json'], parsed['ui/ui.json'], (p) => images.has(p));
  return { ...pack, problems: [...problems, ...pack.problems] };
}

let pack: V2IconPack | undefined;

/** The discovered icon pack (empty when the files are not there). */
export function v2IconPack(): V2IconPack {
  if (!pack) {
    try {
      pack = discoverIconPack();
    } catch {
      pack = EMPTY_ICON_PACK;
    }
  }
  return pack;
}

/** Replace the icon pack (tests, tools); undefined discovers it again. */
export function setV2IconPack(next: V2IconPack | undefined): void {
  pack = next;
  requested = false;
}

let requested = false;

/**
 * Fetch and decode the atlases (once; resolves with how many arrived — 0 under Node, where nothing decodes). The
 * store announces their arrival (`onArtChange`), which is when the seam repaints its canvases and the skin
 * provider sets its variables again.
 */
export function loadV2Icons(): Promise<number> {
  requested = true;
  const files = v2IconPack().files;
  return files.length ? loadV2Images(files) : Promise.resolve(0);
}

/** Crops per decoded atlas: an atlas that is replaced (tests, a later batch) takes its crops with it. */
const crops = new WeakMap<PixelBuffer, Map<string, PixelBuffer | null>>();

function cut(r: V2IconRect, sheet: PixelBuffer): PixelBuffer | undefined {
  let made = crops.get(sheet);
  if (!made) {
    made = new Map();
    crops.set(sheet, made);
  }
  const key = `${r.x},${r.y},${r.w},${r.h}`;
  let hit = made.get(key);
  if (hit === undefined) {
    if (r.x + r.w > sheet.w || r.y + r.h > sheet.h) {
      rejectV2Sheet(r.sheet, `a rectangle (${key}) lies outside the ${sheet.w} × ${sheet.h} image`);
      hit = null;
    } else {
      hit = new PixelBuffer(r.w, r.h);
      for (let y = 0; y < r.h; y++) hit.data.set(sheet.data.subarray((r.y + y) * sheet.w + r.x, (r.y + y) * sheet.w + r.x + r.w), y * r.w);
    }
    made.set(key, hit);
  }
  return hit ?? undefined;
}

function pixels(r: V2IconRect | undefined, any: boolean): PixelBuffer | undefined {
  if (!r) return undefined;
  // the first question under the v2 set starts the download; the answer is the legacy art until it arrives
  if (!requested && (any || v2Active())) void loadV2Icons();
  const sheet = any ? v2ImageAny(r.sheet) : v2Image(r.sheet);
  return sheet ? cut(r, sheet) : undefined;
}

/**
 * The v2 picture of `<family>/<id>` — only while the v2 set is chosen, its atlas is decoded and, when a size is
 * given, the picture has exactly that size (an icon of another size would break the layout it is shown in). The
 * same buffer is returned for as long as the atlas lives: compare identities to know whether the art changed.
 */
export function v2Icon(key: string, w?: number, h?: number): PixelBuffer | undefined {
  const r = v2IconPack().icons.get(key);
  if (!r || (w !== undefined && r.w !== w) || (h !== undefined && r.h !== h)) return undefined;
  return pixels(r, false);
}

/** As `v2Icon`, whatever the set (the gallery reviews the pack under either setting). */
export function v2IconAny(key: string): PixelBuffer | undefined {
  return pixels(v2IconPack().icons.get(key), true);
}

/** Is there a rectangle for this key (whatever is decoded or chosen)? */
export function hasV2Icon(key: string): boolean {
  return v2IconPack().icons.has(key);
}

export interface V2SkinFrame {
  buf: PixelBuffer;
  t: number;
  r: number;
  b: number;
  l: number;
  fill: boolean;
  repeat: 'repeat' | 'stretch' | 'round';
  pad: number;
}

/** A 9-slice frame of the v2 skin, while the v2 set is chosen and its atlas is decoded. */
export function v2SkinFrame(name: string): V2SkinFrame | undefined {
  const def = v2IconPack().frames.get(name);
  const buf = pixels(def, false);
  return def && buf ? { buf, t: def.t, r: def.r, b: def.b, l: def.l, fill: def.fill, repeat: def.repeat, pad: def.pad } : undefined;
}

/** An image of the v2 skin (tile, strip, ornament), while the v2 set is chosen and its atlas is decoded. */
export function v2SkinImage(name: string, w?: number, h?: number): PixelBuffer | undefined {
  const r = v2IconPack().images.get(name);
  if (!r || (w !== undefined && r.w !== w) || (h !== undefined && r.h !== h)) return undefined;
  return pixels(r, false);
}

const sheetIds = new WeakMap<PixelBuffer, number>();
let nextSheetId = 1;

/**
 * What the v2 skin is made of right now: '' while it is not shown (the set is `legacy`, nothing decoded yet), else
 * a key that changes when another decoded atlas takes over. The skin provider sets its variables again when this
 * changes. (Asking also starts the download under the v2 set, like every other question here.)
 */
export function v2SkinKey(): string {
  const p = v2IconPack();
  if (p.frames.size + p.images.size === 0) return '';
  if (!requested && v2Active()) void loadV2Icons();
  const sheets = new Set<string>();
  for (const f of p.frames.values()) sheets.add(f.sheet);
  for (const i of p.images.values()) sheets.add(i.sheet);
  const ids: number[] = [];
  for (const file of [...sheets].sort()) {
    const buf = v2Image(file);
    if (!buf) continue;
    let id = sheetIds.get(buf);
    if (id === undefined) {
      id = nextSheetId++;
      sheetIds.set(buf, id);
    }
    ids.push(id);
  }
  return ids.join(',');
}
