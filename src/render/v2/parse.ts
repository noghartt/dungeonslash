// Parsers of the v2 pack's JSON files (docs/ASSETS_V2.md §2). Pure and forgiving in one direction only: a file
// that is not what the contract says is REJECTED with a reason (the asset then falls back to the legacy art),
// optional fields get their defaults, and a sibling `<name>.emit.png` is picked up even when the JSON forgot to
// name it. Nothing here touches pixels.

import type { RGB } from '../pixel/light';
import type { V2ActorDef, V2Clip, V2Corner, V2EnvDef, V2FxDef, V2Light, V2PropDef, V2PropLight, V2RankSheet, V2TextureDef, V2ViewLight, V2ViewModelDef } from './types';

export type Parsed<T> = { ok: true; value: T; warnings: string[] } | { ok: false; reason: string };

/** Does a pack file exist? (pack paths: `actors/ghoul/r1.png`) */
export type HasFile = (path: string) => boolean;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const posInt = (v: unknown): number | undefined => {
  const n = num(v);
  return n !== undefined && Number.isInteger(n) && n > 0 ? n : undefined;
};
const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);

/** `a/b/` + `../c.png` → pack path; null when it would leave the pack. */
export function joinPath(dir: string, file: string): string | null {
  const out: string[] = [];
  for (const part of `${dir}/${file}`.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (out.length === 0) return null;
      out.pop();
    } else out.push(part);
  }
  return out.join('/');
}

/** `#rrggbb` → a light colour (channels 0..1). */
export function hexLight(hex: unknown): RGB | undefined {
  const m = typeof hex === 'string' ? /^#?([0-9a-f]{6})$/i.exec(hex.trim()) : null;
  if (!m) return undefined;
  const v = parseInt(m[1]!, 16);
  return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255];
}

const emitOf = (dir: string, file: string, named: unknown, has: HasFile, warnings: string[]): string | undefined => {
  const explicit = str(named);
  if (explicit) {
    const p = joinPath(dir, explicit);
    if (p && has(p)) return p;
    warnings.push(`emissive mask "${explicit}" not found`);
  }
  const sibling = joinPath(dir, file.replace(/\.png$/i, '.emit.png'));
  return sibling && sibling !== joinPath(dir, file) && has(sibling) ? sibling : undefined;
};

/** A clip row: `frames` ≥ 1, `fps` > 0 (default 10), `row` ≥ 0. */
export function parseClip(raw: unknown, name: string): V2Clip | string {
  if (!isObj(raw)) return `clip "${name}" is not an object`;
  const row = num(raw['row']);
  const frames = posInt(raw['frames']);
  const fps = raw['fps'] === undefined ? 10 : num(raw['fps']);
  if (row === undefined || !Number.isInteger(row) || row < 0) return `clip "${name}": bad row`;
  if (frames === undefined) return `clip "${name}": bad frames`;
  if (fps === undefined || fps <= 0 || fps > 60) return `clip "${name}": bad fps`;
  const clip: V2Clip = { row, frames, fps, loop: raw['loop'] === true };
  const impact = num(raw['impactFrame']);
  if (impact !== undefined) clip.impactFrame = Math.max(0, Math.min(frames - 1, Math.round(impact)));
  // a held one-shot (a loop has no last frame to hold)
  if (raw['hold'] === true && !clip.loop) clip.hold = true;
  return clip;
}

function parseClips(raw: unknown, warnings: string[]): Record<string, V2Clip> | string {
  if (!isObj(raw)) return 'no clips';
  const clips: Record<string, V2Clip> = {};
  for (const [name, c] of Object.entries(raw)) {
    const clip = parseClip(c, name);
    if (typeof clip === 'string') warnings.push(clip);
    else clips[name] = clip;
  }
  return clips;
}

function parseLight(raw: unknown): V2Light | null {
  if (!isObj(raw)) return null;
  const x = num(raw['x']);
  const y = num(raw['y']);
  const color = hexLight(raw['color']);
  if (x === undefined || y === undefined || !color) return null;
  const frame = raw['frame'] === undefined || raw['frame'] === 'all' ? 'all' : num(raw['frame']);
  if (frame === undefined) return null;
  return { frame, x, y, color, radius: Math.max(0.2, Math.min(8, num(raw['radius']) ?? 1.2)), flicker: Math.max(0, Math.min(1, num(raw['flicker']) ?? 0)) };
}

/** `actors/<id>/actor.json`. Needs `idle`, `attack`, a positive height and at least one rank sheet that exists. */
export function parseActor(raw: unknown, dir: string, has: HasFile): Parsed<V2ActorDef> {
  if (!isObj(raw)) return { ok: false, reason: 'not an object' };
  const warnings: string[] = [];
  const id = str(raw['id']) ?? dir.split('/').pop()!;
  const heightUnits = num(raw['heightUnits']);
  if (heightUnits === undefined || heightUnits <= 0 || heightUnits > 6) return { ok: false, reason: 'bad heightUnits' };
  const clips = parseClips(raw['clips'], warnings);
  if (typeof clips === 'string') return { ok: false, reason: clips };
  if (!clips['idle'] || !clips['attack']) return { ok: false, reason: 'needs the clips "idle" and "attack"' };
  const rawRanks = isObj(raw['ranks']) ? raw['ranks'] : {};
  const ranks: (V2RankSheet | undefined)[] = [undefined, undefined, undefined, undefined];
  let any = false;
  for (let r = 0; r < 4; r++) {
    const rr = rawRanks[String(r + 1)];
    if (rr === undefined) continue;
    if (!isObj(rr)) {
      warnings.push(`rank ${r + 1}: not an object`);
      continue;
    }
    const file = str(rr['file']);
    const path = file ? joinPath(dir, file) : null;
    const cellW = posInt(rr['cellW']);
    const cellH = posInt(rr['cellH']);
    const anchorX = num(rr['anchorX']);
    const anchorY = num(rr['anchorY']);
    if (!file || !path || !has(path)) {
      warnings.push(`rank ${r + 1}: sheet "${file ?? ''}" not found`);
      continue;
    }
    if (cellW === undefined || cellH === undefined) {
      warnings.push(`rank ${r + 1}: bad cell size`);
      continue;
    }
    if (anchorX === undefined || anchorY === undefined || anchorX < 0 || anchorX > cellW || anchorY < 0 || anchorY > cellH) {
      warnings.push(`rank ${r + 1}: anchor outside the cell`);
      continue;
    }
    const sheet: V2RankSheet = { file: path, cellW, cellH, anchorX: Math.round(anchorX), anchorY: Math.round(anchorY) };
    const emit = emitOf(dir, file, rr['emit'], has, warnings);
    if (emit) sheet.emit = emit;
    ranks[r] = sheet;
    any = true;
  }
  if (!any) return { ok: false, reason: 'no rank sheet found' };
  const lights = (Array.isArray(raw['lights']) ? raw['lights'] : []).map(parseLight).filter((l): l is V2Light => l !== null);
  return { ok: true, value: { id, heightUnits, ranks, clips, lights }, warnings };
}

const PROP_LIGHT_KINDS: readonly string[] = ['candle', 'torch', 'ember'];

function parsePropLights(raw: unknown): V2PropLight[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: V2PropLight[] = [];
  for (const l of raw) {
    if (!isObj(l)) continue;
    const x = num(l['x']);
    const y = num(l['y']);
    if (x === undefined || y === undefined) continue;
    // an unknown kind burns like a candle: flicker and the light-band rules keep working
    out.push({ x, y, kind: (PROP_LIGHT_KINDS.includes(l['kind'] as string) ? l['kind'] : 'candle') as V2PropLight['kind'] });
  }
  return out;
}

/** `env/<dungeon>/env.json`. Each texture and prop stands alone: a broken one is skipped, the rest are kept. */
export function parseEnv(raw: unknown, dir: string, has: HasFile): Parsed<V2EnvDef> {
  if (!isObj(raw)) return { ok: false, reason: 'not an object' };
  const warnings: string[] = [];
  const dungeon = str(raw['dungeon']) ?? dir.split('/').pop()!;
  const textures: Record<string, V2TextureDef> = {};
  for (const [id, t] of Object.entries(isObj(raw['textures']) ? raw['textures'] : {})) {
    const file = isObj(t) ? str(t['file']) : undefined;
    const path = file ? joinPath(dir, file) : null;
    if (!isObj(t) || !file || !path || !has(path)) {
      warnings.push(`texture ${id}: file not found`);
      continue;
    }
    const tex: V2TextureDef = { id, file: path, frames: posInt(t['frames']) ?? 1, fps: Math.max(1, Math.min(30, num(t['fps']) ?? 8)) };
    const emit = emitOf(dir, file, t['emit'], has, warnings);
    if (emit) tex.emit = emit;
    textures[id] = tex;
  }
  const props: Record<string, V2PropDef> = {};
  for (const [id, p] of Object.entries(isObj(raw['props']) ? raw['props'] : {})) {
    const file = isObj(p) ? str(p['file']) : undefined;
    const path = file ? joinPath(dir, file) : null;
    if (!isObj(p) || !file || !path || !has(path)) {
      warnings.push(`prop ${id}: file not found`);
      continue;
    }
    const frameW = posInt(p['frameW']);
    const frameH = posInt(p['frameH']);
    const pxPerUnit = num(p['pxPerUnit']) ?? 128;
    if (frameW === undefined || frameH === undefined || !(pxPerUnit > 4)) {
      warnings.push(`prop ${id}: bad frame size or pxPerUnit`);
      continue;
    }
    const prop: V2PropDef = {
      id,
      file: path,
      frameW,
      frameH,
      frames: posInt(p['frames']) ?? 1,
      fps: Math.max(1, Math.min(30, num(p['fps']) ?? 10)),
      pxPerUnit,
      // default anchor: bottom centre (a prop standing on the floor)
      anchorX: Math.round(Math.max(0, Math.min(frameW, num(p['anchorX']) ?? frameW / 2))),
      anchorY: Math.round(Math.max(0, Math.min(frameH, num(p['anchorY']) ?? frameH))),
    };
    const lights = parsePropLights(p['lights']);
    if (lights) prop.lights = lights;
    const emit = emitOf(dir, file, p['emit'], has, warnings);
    if (emit) prop.emit = emit;
    props[id] = prop;
  }
  const env: V2EnvDef = { dungeon, textures, props };
  const backdrop = str(raw['backdrop']);
  if (backdrop) {
    // named from the pack root (`backdrops/ossuary_vista.png`) or relative to the env folder
    const path = has(backdrop) ? backdrop : joinPath(dir, backdrop);
    if (path && has(path)) env.backdrop = path;
    else warnings.push(`backdrop "${backdrop}" not found`);
  }
  return { ok: true, value: env, warnings };
}

const CORNERS: readonly V2Corner[] = ['bottom-left', 'bottom-right', 'bottom-center', 'top-left', 'top-right', 'top-center'];

/** `viewmodels/<id>/viewmodel.json`. Needs its sheet, a frame size and an `idle` clip. */
export function parseViewModel(raw: unknown, dir: string, has: HasFile): Parsed<V2ViewModelDef> {
  if (!isObj(raw)) return { ok: false, reason: 'not an object' };
  const warnings: string[] = [];
  const file = str(raw['file']);
  const path = file ? joinPath(dir, file) : null;
  if (!file || !path || !has(path)) return { ok: false, reason: `sheet "${file ?? ''}" not found` };
  const frameW = posInt(raw['frameW']);
  const frameH = posInt(raw['frameH']);
  if (frameW === undefined || frameH === undefined) return { ok: false, reason: 'bad frame size' };
  const clips = parseClips(raw['clips'], warnings);
  if (typeof clips === 'string') return { ok: false, reason: clips };
  if (!clips['idle']) return { ok: false, reason: 'needs the clip "idle"' };
  const hand = raw['hand'] === 'main' || raw['hand'] === 'both' ? raw['hand'] : 'off';
  const corner = CORNERS.includes(raw['corner'] as V2Corner) ? (raw['corner'] as V2Corner) : hand === 'off' ? 'bottom-left' : hand === 'main' ? 'bottom-right' : 'bottom-center';
  const lights: V2ViewLight[] = [];
  for (const l of Array.isArray(raw['lights']) ? raw['lights'] : []) {
    if (!isObj(l)) continue;
    const x = num(l['x']);
    const y = num(l['y']);
    const color = hexLight(l['color']);
    if (x === undefined || y === undefined || !color) continue;
    const light: V2ViewLight = { x, y, color, radius: Math.max(0.2, Math.min(8, num(l['radius']) ?? 3)), flicker: Math.max(0, Math.min(1, num(l['flicker']) ?? 0)) };
    const track = parseTrack(l['track']);
    if (track) light.track = track;
    if (l['hero'] === true) light.hero = true;
    const kind = str(l['kind']);
    if (kind) light.kind = kind;
    lights.push(light);
  }
  const def: V2ViewModelDef = { id: str(raw['id']) ?? dir.split('/').pop()!, hand, corner, file: path, frameW, frameH, offsetX: Math.round(num(raw['offsetX']) ?? 0), offsetY: Math.round(num(raw['offsetY']) ?? 0), clips, lights };
  if (raw['deckLift'] === false) def.deckLift = false;
  const emit = emitOf(dir, file, raw['emit'], has, warnings);
  if (emit) def.emit = emit;
  return { ok: true, value: def, warnings };
}

/** `{ clip: [[x, y], ...] }`: a light's point per frame of a clip; bad points and empty clips are dropped. */
function parseTrack(raw: unknown): Record<string, [number, number][]> | undefined {
  if (!isObj(raw)) return undefined;
  const out: Record<string, [number, number][]> = {};
  for (const [clip, pts] of Object.entries(raw)) {
    if (!Array.isArray(pts)) continue;
    const ok: [number, number][] = [];
    for (const p of pts) {
      const x = Array.isArray(p) ? num(p[0]) : undefined;
      const y = Array.isArray(p) ? num(p[1]) : undefined;
      if (x !== undefined && y !== undefined) ok.push([x, y]);
    }
    if (ok.length) out[clip] = ok;
  }
  return Object.keys(out).length ? out : undefined;
}

/** `fx/<id>/fx.json`. */
export function parseFx(raw: unknown, dir: string, has: HasFile): Parsed<V2FxDef> {
  if (!isObj(raw)) return { ok: false, reason: 'not an object' };
  const warnings: string[] = [];
  const file = str(raw['file']);
  const path = file ? joinPath(dir, file) : null;
  if (!file || !path || !has(path)) return { ok: false, reason: `sheet "${file ?? ''}" not found` };
  const frameW = posInt(raw['frameW']);
  const frameH = posInt(raw['frameH']);
  if (frameW === undefined || frameH === undefined) return { ok: false, reason: 'bad frame size' };
  const fps = num(raw['fps']) ?? 12;
  if (!(fps > 0) || fps > 60) return { ok: false, reason: 'bad fps' };
  const space = raw['space'] === 'screen' ? 'screen' : 'world';
  const id = str(raw['id']) ?? dir.split('/').pop()!;
  const def: V2FxDef = {
    id,
    file: path,
    frameW,
    frameH,
    frames: posInt(raw['frames']) ?? 1,
    fps,
    anchorX: Math.round(num(raw['anchorX']) ?? frameW / 2),
    anchorY: Math.round(num(raw['anchorY']) ?? frameH / 2),
    blend: raw['blend'] === 'add' ? 'add' : 'normal',
    emissive: raw['emissive'] === true,
    space,
    pxPerUnit: Math.max(8, num(raw['pxPerUnit']) ?? 128),
    loop: raw['loop'] === true,
    replaces: (Array.isArray(raw['replaces']) ? raw['replaces'] : []).filter((r): r is string => typeof r === 'string' && r !== ''),
    over: raw['over'] === true,
    gore: typeof raw['gore'] === 'boolean' ? raw['gore'] : /blood|gore/.test(id),
  };
  const emit = emitOf(dir, file, raw['emit'], has, warnings);
  if (emit) def.emit = emit;
  return { ok: true, value: def, warnings };
}
