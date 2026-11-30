// The v2 pack's full-screen scenes (ADR 0036, docs/ASSETS_V2.md §2.6): `assets/v2/scenes/<id>/scene.json` — the
// title key art and its loop, the village street and its building masks, the level map's desk and vellum, the
// loading niche, the shop interiors. Like the rest of the pack they are discovered from files, never named in
// code that draws something else, and every scene falls back to the procedural art while its images are missing,
// undecoded, the wrong size, or the art set is `legacy`.
//
//   v2Scenes()                          what exists (parsed scene.json per folder), pure data
//   v2SceneImage('title', 'base', w, h) a still of a scene — ONLY while the set is v2 and it is decoded (and w × h)
//   loadV2Scenes(ids?)                  fetch + decode the stills (one batch, through the shared store / loader)
//   requestV2Scenes(['village'])        the same for the screen shown, fire-and-forget, once per art epoch (entering
//                                       a screen, a late switch to v2); the other scenes follow one at a time when
//                                       the page is idle (prefetchV2Scenes)
//   v2ScenesPending(ids?)               stills still on their way: a screen may hold its picture instead of
//                                       showing the legacy one for a few frames and then popping
//   v2SceneLoop('title')                the decoded loop of a scene (requested on first ask; own, compact storage:
//                                       sparse DELTA frames over the base still — a 6 s title loop is ~2 MB, not
//                                       36 full frames)
//
// The scenes' own drawing lives with the screens (src/render/env, src/render/scenes/map, src/app/scenes); this
// module only knows files, pixels and bounds. DOM-free but for the decoder it borrows from loader.ts.

import type { PixelBuffer } from '../pixel/buffer';
import { hexToU32 } from '../pixel/palette';
import { canDecodeV2, loadV2Images, v2Decoder, v2Loading, v2Pending, withDeadline, V2_IMAGE_TIMEOUT_MS } from './loader';
import { packPath } from './pack';
import { joinPath, playProblem, type HasFile, type Parsed } from './parse';
import { artEpoch, onArtChange, rejectV2Sheet, v2Active, v2Image, v2ImageAny, v2Pack } from './store';

/** A loop over a scene's base still: delta frames (transparent = the still shows) in rows of `perFile` per sheet. */
export interface V2SceneLoop {
  files: readonly string[];
  frames: number;
  perFile: number;
  fps: number;
  frameW: number;
  frameH: number;
  /** where a frame's left top lies on the scene (default 0, 0) */
  x: number;
  y: number;
}

export interface V2SceneDef {
  id: string;
  /** named stills → pack path (`base`, `ids`, `desk`, …) */
  images: Readonly<Record<string, string>>;
  loop?: V2SceneLoop;
  /**
   * Named lists of numbers in scene pixels — where the code animates the still (a flame's point, a window's rect,
   * a chimney's mouth): `"torch": [[19, 222], [95, 222]]`. What a name means is its scene's business.
   */
  marks: Readonly<Record<string, readonly (readonly number[])[]>>;
  /** named colours (`#rrggbb` → the buffer's u32): the mask colour of a building, a light's tint */
  colors: Readonly<Record<string, number>>;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const int = (v: unknown, lo: number, hi: number): number | undefined => {
  const n = num(v);
  return n !== undefined && Number.isInteger(n) && n >= lo && n <= hi ? n : undefined;
};

/** What a scene file may ask of the runtime: frames no larger than the game frame times two, a few marks. */
export const V2_SCENE_LIMITS = { side: 1280, sheetW: 4096, marks: 64, points: 512, numbers: 8 } as const;

/** A mark's point: 1..8 integers, positions within ±side, sizes (third and fourth number) within 0..side. */
function markPointOk(p: unknown): p is number[] {
  if (!Array.isArray(p) || p.length < 1 || p.length > V2_SCENE_LIMITS.numbers) return false;
  return p.every((v, i) => int(v, i === 2 || i === 3 ? 0 : -V2_SCENE_LIMITS.side, V2_SCENE_LIMITS.side) !== undefined);
}

/** Parse one `scene.json` (`dir` = its folder as a pack path). A wrong file loses the scene, never throws. */
export function parseScene(raw: unknown, dir: string, has: HasFile): Parsed<V2SceneDef> {
  if (!isObj(raw)) return { ok: false, reason: 'not an object' };
  const warnings: string[] = [];
  const id = dir.split('/').pop() ?? dir;
  const images: Record<string, string> = {};
  if (raw['images'] !== undefined && !isObj(raw['images'])) return { ok: false, reason: 'images is not an object' };
  for (const [name, file] of Object.entries((raw['images'] as Obj | undefined) ?? {})) {
    const path = typeof file === 'string' ? joinPath(dir, file) : null;
    if (!path || !has(path)) warnings.push(`image "${name}": file not found`);
    else images[name] = path;
  }
  let loop: V2SceneLoop | undefined;
  const lr = raw['loop'];
  if (lr !== undefined) {
    const why = ((): string | null => {
      if (!isObj(lr)) return 'not an object';
      const frames = num(lr['frames']);
      const fps = num(lr['fps']);
      const bad = playProblem(frames, fps);
      if (bad || frames === undefined || fps === undefined) return bad ?? 'bad frames';
      const frameW = int(lr['frameW'], 1, V2_SCENE_LIMITS.side);
      const frameH = int(lr['frameH'], 1, V2_SCENE_LIMITS.side);
      if (frameW === undefined || frameH === undefined) return 'bad frame size';
      const perFile = int(lr['perFile'] ?? frames, 1, frames);
      if (perFile === undefined || perFile * frameW > V2_SCENE_LIMITS.sheetW) return `bad perFile (a sheet is at most ${V2_SCENE_LIMITS.sheetW} px wide)`;
      const list = Array.isArray(lr['files']) ? lr['files'] : [];
      const files: string[] = [];
      for (const f of list) {
        const path = typeof f === 'string' ? joinPath(dir, f) : null;
        if (!path || !has(path)) return `sheet "${String(f)}" not found`;
        files.push(path);
      }
      if (files.length !== Math.ceil(frames / perFile)) return `${files.length} sheets for ${frames} frames of ${perFile}`;
      loop = { files, frames, perFile, fps, frameW, frameH, x: int(lr['x'] ?? 0, -V2_SCENE_LIMITS.side, V2_SCENE_LIMITS.side) ?? 0, y: int(lr['y'] ?? 0, -V2_SCENE_LIMITS.side, V2_SCENE_LIMITS.side) ?? 0 };
      return null;
    })();
    // a loop that is wrong is dropped; the still it would have moved is still a picture
    if (why) warnings.push(`loop: ${why}`);
  }
  const marks: Record<string, number[][]> = {};
  if (isObj(raw['marks'])) {
    const names = Object.keys(raw['marks']);
    if (names.length > V2_SCENE_LIMITS.marks) warnings.push(`more than ${V2_SCENE_LIMITS.marks} marks: the rest is ignored`);
    for (const name of names.slice(0, V2_SCENE_LIMITS.marks)) {
      const list = raw['marks'][name];
      if (!Array.isArray(list) || list.length > V2_SCENE_LIMITS.points) {
        warnings.push(`mark "${name}": not a list of at most ${V2_SCENE_LIMITS.points} points`);
        continue;
      }
      // every number is a whole pixel inside the largest scene (a size never negative): a mark is a loop bound in
      // the code that animates it, so `[0, 0, 8, 1e20]` must never reach a draw. A wrong point is dropped, the
      // others are kept.
      const pts: number[][] = [];
      let dropped = 0;
      for (const p of list) {
        if (markPointOk(p)) pts.push(p);
        else dropped++;
      }
      if (dropped > 0) warnings.push(`mark "${name}": ${dropped} point(s) dropped (each is 1..${V2_SCENE_LIMITS.numbers} whole numbers within ±${V2_SCENE_LIMITS.side}, sizes ≥ 0)`);
      marks[name] = pts;
    }
  } else if (raw['marks'] !== undefined) warnings.push('marks is not an object');
  const colors: Record<string, number> = {};
  if (isObj(raw['colors'])) {
    for (const [name, hex] of Object.entries(raw['colors'])) {
      if (typeof hex === 'string' && /^#?[0-9a-f]{6}$/i.test(hex.trim())) colors[name] = hexToU32(hex.trim().startsWith('#') ? hex.trim() : `#${hex.trim()}`);
      else warnings.push(`color "${name}": not #rrggbb`);
    }
  }
  if (Object.keys(images).length === 0 && !loop) return { ok: false, reason: 'no image of the scene was found' };
  const value: V2SceneDef = { id, images, marks, colors };
  if (loop) value.loop = loop;
  return { ok: true, value, warnings };
}

export interface V2SceneSet {
  scenes: ReadonlyMap<string, V2SceneDef>;
  /** `path: reason` of every scene file skipped or patched */
  problems: readonly string[];
}

/** Build the scenes from `raw` (path → the file's TEXT) and the question "does this pack file exist". */
export function buildScenes(raw: Readonly<Record<string, string>>, has: HasFile): V2SceneSet {
  const scenes = new Map<string, V2SceneDef>();
  const problems: string[] = [];
  for (const file of Object.keys(raw).sort()) {
    const path = packPath(file);
    const m = /^scenes\/([^/]+)\/scene\.json$/.exec(path);
    if (!m) continue;
    let json: unknown;
    try {
      json = JSON.parse(raw[file]!) as unknown;
    } catch (error) {
      problems.push(`${path}: not JSON (${error instanceof Error ? error.message : String(error)})`);
      continue;
    }
    const parsed = parseScene(json, `scenes/${m[1]}`, has);
    if (!parsed.ok) {
      problems.push(`${path}: ${parsed.reason}`);
      continue;
    }
    for (const w of parsed.warnings) problems.push(`${path}: ${w}`);
    const named = isObj(json) ? json['id'] : undefined;
    if (typeof named === 'string' && named !== m[1]) problems.push(`${path}: id "${named}" is not its folder "${m[1]}" (the folder wins)`);
    scenes.set(m[1]!, parsed.value);
  }
  return { scenes, problems };
}

const EMPTY: V2SceneSet = { scenes: new Map(), problems: [] };
let found: V2SceneSet | undefined;

/** The scenes of the shipped pack (Vite's glob over `assets/v2/scenes`; the PNGs are the pack's own, store.ts). */
export function v2SceneSet(): V2SceneSet {
  if (!found) {
    try {
      const raw = import.meta.glob<string>('/assets/v2/scenes/*/scene.json', { eager: true, query: '?raw', import: 'default' });
      const images = v2Pack().images;
      found = buildScenes(raw, (p) => images.has(p));
      // what is wrong with a scene file shows where every other problem of the pack does (`__ds.art().problems`)
      for (const line of found.problems) {
        const at = line.indexOf(': ');
        rejectV2Sheet(at < 0 ? line : line.slice(0, at), at < 0 ? 'problem' : line.slice(at + 2));
      }
    } catch {
      found = EMPTY;
    }
  }
  return found;
}

/** Replace the scenes (tests, tools); undefined: discover again. Forgets every decoded loop. */
export function setV2Scenes(next: V2SceneSet | undefined): void {
  found = next;
  loops.clear();
  asked.clear();
}

export function v2Scenes(): ReadonlyMap<string, V2SceneDef> {
  return v2SceneSet().scenes;
}

export function v2Scene(id: string): V2SceneDef | undefined {
  return v2SceneSet().scenes.get(id);
}

/** The points of a mark (none: an empty list). */
export function v2SceneMarks(def: V2SceneDef | undefined, name: string): readonly (readonly number[])[] {
  return def?.marks[name] ?? [];
}

// ---- stills (the shared store holds the pixels) --------------------------------------------------------------------

/**
 * A still of a scene, while the v2 set is chosen and it is decoded; with `w` / `h`, only if it is that size (a
 * sheet of another size is reported once and the scene is drawn by the legacy art).
 */
export function v2SceneImage(scene: string, name: string, w?: number, h?: number): PixelBuffer | undefined {
  const path = v2Scene(scene)?.images[name];
  const buf = v2Image(path);
  if (!buf || path === undefined) return undefined;
  if ((w !== undefined && buf.w !== w) || (h !== undefined && buf.h !== h)) {
    rejectV2Sheet(path, `${buf.w}×${buf.h}, the scene needs ${w ?? '?'}×${h ?? '?'}`);
    return undefined;
  }
  return buf;
}

/** The still whatever the set (galleries review the pack under either setting). */
export function v2SceneImageAny(scene: string, name: string): PixelBuffer | undefined {
  return v2ImageAny(v2Scene(scene)?.images[name]);
}

/** The stills (pack paths) of these scenes — of every scene without `ids`. Loop sheets are not stills. */
export function v2SceneFiles(ids?: readonly string[]): string[] {
  const out: string[] = [];
  for (const [id, def] of v2Scenes()) if (!ids || ids.includes(id)) out.push(...Object.values(def.images));
  return out;
}

/**
 * Fetch and decode the stills of these scenes (all scenes without `ids`) in ONE batch, so the art changes once.
 * Nothing is fetched under the legacy set or without a decoder. Resolves with how many arrived; never rejects.
 */
export function loadV2Scenes(ids?: readonly string[]): Promise<number> {
  if (!v2Active()) return Promise.resolve(0);
  return loadV2Images(v2SceneFiles(ids));
}

/** Stills of these scenes that are wanted (v2 chosen, a decoder there) and neither decoded nor given up. */
export function v2ScenesPending(ids?: readonly string[]): number {
  return v2Active() ? v2Pending(v2SceneFiles(ids)) : 0;
}

/** Stills of these scenes a load is actually working on now (not merely missing: a still never asked for is not). */
export function v2ScenesLoading(ids?: readonly string[]): number {
  return v2Active() ? v2Loading(v2SceneFiles(ids)) : 0;
}

/** The epoch in which each scene was last asked for (`requestV2Scenes`). */
const asked = new Map<string, number>();
/**
 * Make sure the stills of THESE scenes (the screen being shown: `['village']`) are on their way. Asked by the
 * screens whenever they draw; costs nothing after the first call of an art epoch. This is what loads a scene when
 * its screen is entered, or when the player switches to v2 after the boot. Only the asked scene is decoded at once;
 * once it is there the others follow one at a time while the page is idle (`prefetchV2Scenes`).
 */
export function requestV2Scenes(ids: readonly string[]): void {
  const epoch = artEpoch();
  const fresh = ids.filter((id) => asked.get(id) !== epoch);
  if (fresh.length === 0) return;
  for (const id of fresh) asked.set(id, epoch);
  if (v2ScenesPending(fresh) > 0) void loadV2Scenes(fresh).then(() => prefetchV2Scenes());
  else prefetchV2Scenes();
}

/** Run `fn` when the page has nothing better to do (a browser's idle callback; else a short timer). */
export type IdleRunner = (fn: () => void) => void;
const defaultIdle: IdleRunner = (fn) => {
  const ric = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  if (typeof ric === 'function') ric(fn, { timeout: 3000 });
  else setTimeout(fn, 250);
};
let idleRunner: IdleRunner = defaultIdle;
let prefetching = false;

/** Replace how idle work is scheduled (tests: run it by hand); undefined: the browser's. */
export function setV2SceneIdle(run: IdleRunner | undefined): void {
  idleRunner = run ?? defaultIdle;
  prefetching = false;
}

/**
 * Decode the stills of the scenes not on screen yet ONE SCENE AT A TIME, each when the page is idle, so the title
 * screen never decodes every painting of the game in one go and the next screen (most often the village) is ready
 * when it is entered. Stops under the legacy set and when nothing is left; asking again while it runs is free.
 */
export function prefetchV2Scenes(): void {
  if (prefetching || !v2Active()) return;
  prefetching = true;
  const step = (): void => {
    const next = v2Active() ? [...v2Scenes().keys()].find((id) => v2ScenesPending([id]) > 0) : undefined;
    if (next === undefined) {
      prefetching = false;
      return;
    }
    void loadV2Scenes([next]).then(() => idleRunner(step));
  };
  idleRunner(step);
}

// ---- loops (own storage: sparse delta frames) --------------------------------------------------------------------

/** One frame of a loop: the pixels that differ from the base still (`at` = y · frameW + x in the loop's frame). */
export interface V2LoopFrame {
  at: Uint32Array;
  color: Uint32Array;
}

export interface V2LoopData {
  def: V2SceneLoop;
  frames: readonly V2LoopFrame[];
  /** pixels held by all frames together (memory = 8 bytes each) */
  pixels: number;
}

// A load in flight is its own object: the load checks between sheets and at its end that the entry of its scene is
// STILL that object. A load the art set or a reset left behind (legacy → v2 starts another of the same scene) stops
// there and never writes its 'ready' or its failure over the newer request.
interface LoopRequest {
  state: 'loading';
  done: Promise<void>;
}
type LoopState = LoopRequest | { state: 'failed'; reason: string } | { state: 'ready'; data: V2LoopData };
const loops = new Map<string, LoopState>();

/**
 * The most a scene loop may keep (bytes of sparse frames: 8 per changed pixel). A loop is a few changed pixels per
 * frame over its still (the title's 6 s are ~2 MB); a valid file of 64 dense 1280² frames would keep ~800 MiB. A
 * loop over this is refused and the still shows.
 */
export const V2_LOOP_MAX_BYTES = 32 * 1024 * 1024;

/**
 * Cut a decoded sheet (a row of `count` frames) into sparse frames. `budget`: bytes the frames may take at most
 * (what is left of V2_LOOP_MAX_BYTES after the loop's earlier sheets) — checked while COUNTING, before anything is
 * allocated; over it the answer is the reason.
 */
export function cutLoopSheet(sheet: PixelBuffer, def: V2SceneLoop, count: number, budget = V2_LOOP_MAX_BYTES): V2LoopFrame[] | string {
  const { frameW: w, frameH: h } = def;
  if (sheet.w < w * count || sheet.h < h) return `${sheet.w}×${sheet.h}, needs ${w * count}×${h}`;
  const counts: number[] = [];
  let total = 0;
  for (let f = 0; f < count; f++) {
    let n = 0;
    for (let y = 0; y < h; y++) {
      const row = y * sheet.w + f * w;
      for (let x = 0; x < w; x++) if (sheet.data[row + x]! >>> 24 !== 0) n++;
    }
    counts.push(n);
    total += n * 8;
    if (total > budget) return `the loop's changed pixels take more than ${Math.round(V2_LOOP_MAX_BYTES / 1048576)} MiB: the still is shown`;
  }
  const out: V2LoopFrame[] = [];
  for (let f = 0; f < count; f++) {
    const n = counts[f]!;
    const at = new Uint32Array(n);
    const color = new Uint32Array(n);
    let k = 0;
    for (let y = 0; y < h; y++) {
      const row = y * sheet.w + f * w;
      for (let x = 0; x < w; x++) {
        const c = sheet.data[row + x]!;
        if (c >>> 24 === 0) continue;
        at[k] = y * w + x;
        color[k++] = c;
      }
    }
    out.push({ at, color });
  }
  return out;
}

async function loadLoop(id: string, def: V2SceneLoop, decode: NonNullable<ReturnType<typeof v2Decoder>>, me: LoopRequest): Promise<void> {
  const urls = v2Pack().images;
  const frames: V2LoopFrame[] = [];
  const current = (): boolean => loops.get(id) === me;
  try {
    // one sheet at a time: a decoded sheet is megabytes, its frames are kilobytes
    for (let s = 0; s < def.files.length; s++) {
      // superseded (the set went back to legacy, the scenes were replaced, a newer request took the key): stop
      if (!current()) return;
      const path = def.files[s]!;
      const url = urls.get(path);
      if (url === undefined) throw new Error(`${path}: not in the pack`);
      // the deadline is a race, not only an abort signal: a decoder that ignores the signal fails the loop at the
      // deadline (the still shows) instead of leaving it 'loading' for good
      const sheet = await withDeadline(V2_IMAGE_TIMEOUT_MS * 2, (signal) => decode(url, signal));
      if (!current()) return;
      const cut = cutLoopSheet(sheet, def, Math.min(def.perFile, def.frames - s * def.perFile), V2_LOOP_MAX_BYTES - frames.reduce((n, f) => n + f.at.length * 8, 0));
      if (typeof cut === 'string') {
        rejectV2Sheet(path, cut);
        throw new Error(`${path}: ${cut}`);
      }
      frames.push(...cut);
    }
    if (!current()) return;
    loops.set(id, { state: 'ready', data: { def, frames, pixels: frames.reduce((n, f) => n + f.at.length, 0) } });
  } catch (error) {
    if (current()) loops.set(id, { state: 'failed', reason: error instanceof Error ? error.message : String(error) });
  }
}

/**
 * The loop of a scene, once decoded and while the v2 set is chosen. The first ask starts the download (sheets one
 * after another, in the background); until it is there the caller shows the still.
 */
export function v2SceneLoop(id: string): V2LoopData | undefined {
  if (!v2Active()) return undefined;
  const st = loops.get(id);
  if (st) return st.state === 'ready' ? st.data : undefined;
  const def = v2Scene(id)?.loop;
  const decode = def && canDecodeV2() ? v2Decoder() : null;
  if (!def || !decode) return undefined;
  // (the state is set before the work starts: `loadLoop` checks it is still wanted when it is done)
  let start!: () => void;
  const gate = new Promise<void>((resolve) => (start = resolve));
  const me: LoopRequest = { state: 'loading', done: gate.then(() => loadLoop(id, def, decode, me)) };
  loops.set(id, me);
  start();
  return undefined;
}

/** Ask for the loop of a scene and wait for it (galleries, tools): true once it is there. */
export async function loadV2SceneLoop(id: string): Promise<boolean> {
  v2SceneLoop(id);
  const st = loops.get(id);
  if (st?.state === 'loading') await st.done;
  return loops.get(id)?.state === 'ready';
}

/** Hand a decoded loop in (tests, tools). */
export function provideV2Loop(id: string, frames: readonly V2LoopFrame[]): void {
  const def = v2Scene(id)?.loop;
  if (def) loops.set(id, { state: 'ready', data: { def, frames, pixels: frames.reduce((n, f) => n + f.at.length, 0) } });
}

/** Lay frame `index` of a loop over `target` (the scene's frame, already holding the base still). */
export function drawV2LoopFrame(target: PixelBuffer, loop: V2LoopData, index: number): void {
  const f = loop.frames[((index % loop.frames.length) + loop.frames.length) % loop.frames.length];
  if (!f) return;
  const { x: ox, y: oy, frameW } = loop.def;
  const d = target.data;
  if (ox === 0 && oy === 0 && frameW === target.w) {
    for (let i = 0; i < f.at.length; i++) d[f.at[i]!] = f.color[i]!;
    return;
  }
  for (let i = 0; i < f.at.length; i++) {
    const p = f.at[i]!;
    const x = ox + (p % frameW);
    const y = oy + ((p / frameW) | 0);
    if (x >= 0 && y >= 0 && x < target.w && y < target.h) d[y * target.w + x] = f.color[i]!;
  }
}

// a loop is megabytes: it goes when the player goes back to the legacy art (and is fetched again on the way back)
onArtChange(() => {
  if (!v2Active()) loops.clear();
});

export interface V2SceneStatus {
  scenes: string[];
  stills: number;
  pending: number;
  loops: Record<string, string>;
  problems: readonly string[];
}

/** What the scenes hold and how far they are (debug hook, gallery caption). */
export function v2SceneStatus(): V2SceneStatus {
  const out: Record<string, string> = {};
  for (const [id, def] of v2Scenes()) {
    if (!def.loop) continue;
    const st = loops.get(id);
    out[id] = !st ? 'not asked' : st.state === 'ready' ? `${st.data.frames.length} frames, ${st.data.pixels} px` : st.state === 'failed' ? `failed: ${st.reason}` : 'loading';
  }
  return { scenes: [...v2Scenes().keys()], stills: v2SceneFiles().length, pending: v2ScenesPending(), loops: out, problems: v2SceneSet().problems };
}
