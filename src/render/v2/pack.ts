// The v2 pack, assembled from the files found under `assets/v2` (ADR 0036). Pure: `buildPack` takes the parsed
// JSON files and the PNG URLs by path, so tests feed it fixtures and the browser feeds it Vite's globs
// (discover.ts). Everything is discovered from files — an asset that lands later is picked up by the next build
// with no code change — and a file that is wrong only loses its own asset (`problems` says why).

import { parseActor, parseEnv, parseFx, parseViewModel } from './parse';
import type { V2ActorDef, V2EnvDef, V2FxDef, V2Pack, V2ViewModelDef } from './types';

/** `/assets/v2/actors/ghoul/actor.json`, `../../assets/v2/…` → `actors/ghoul/actor.json` (unchanged without the prefix). */
export function packPath(file: string): string {
  const at = file.lastIndexOf('assets/v2/');
  return at >= 0 ? file.slice(at + 'assets/v2/'.length) : file.replace(/^\/+/, '');
}

export const EMPTY_PACK: V2Pack = { actors: new Map(), env: new Map(), viewmodels: new Map(), fx: new Map(), backdrops: new Map(), images: new Map(), problems: [] };

/**
 * Build the pack from `json` (path → parsed JSON value) and `images` (path → URL). Paths may carry any prefix up
 * to `assets/v2/`.
 */
/**
 * The pack's JSON files as TEXT (path → file content), each parsed on its own: a file that is not JSON is
 * reported and skipped — its asset falls back to the legacy art — instead of breaking the bundle or the module
 * that would have imported it.
 */
export function parsePackJson(raw: Readonly<Record<string, string>>): { json: Record<string, unknown>; problems: string[] } {
  const json: Record<string, unknown> = {};
  const problems: string[] = [];
  for (const file of Object.keys(raw).sort()) {
    try {
      json[file] = JSON.parse(raw[file]!) as unknown;
    } catch (error) {
      problems.push(`${packPath(file)}: not JSON (${error instanceof Error ? error.message : String(error)})`);
    }
  }
  return { json, problems };
}

export function buildPack(json: Readonly<Record<string, unknown>>, images: Readonly<Record<string, string>>, found: readonly string[] = []): V2Pack {
  const urls = new Map<string, string>();
  for (const [file, url] of Object.entries(images)) urls.set(packPath(file), url);
  const has = (p: string): boolean => urls.has(p);
  const actors = new Map<string, V2ActorDef>();
  const env = new Map<string, V2EnvDef>();
  const viewmodels = new Map<string, V2ViewModelDef>();
  const fx = new Map<string, V2FxDef>();
  const backdrops = new Map<string, string>();
  const problems: string[] = [...found];
  for (const file of Object.keys(json).sort()) {
    const path = packPath(file);
    const m = /^(actors|env|viewmodels|fx)\/([^/]+)\/(actor|env|viewmodel|fx)\.json$/.exec(path);
    if (!m) continue; // other JSON in the pack (notes, provenance data) is not ours to read
    const dir = `${m[1]}/${m[2]}`;
    const folder = m[2]!;
    const raw = json[file];
    const take = <T>(kind: string, parsed: ReturnType<typeof parseActor> | ReturnType<typeof parseEnv> | ReturnType<typeof parseViewModel> | ReturnType<typeof parseFx>, into: Map<string, T>): void => {
      if (m[1] !== kind) return;
      if (!parsed.ok) {
        problems.push(`${path}: ${parsed.reason}`);
        return;
      }
      for (const w of parsed.warnings) problems.push(`${path}: ${w}`);
      // the FOLDER names the asset (it is what the runtime looks up): an `id` that disagrees is reported and
      // REPLACED by the folder's name, so everything that resolves by `def.id` (cels, effects, hands) finds it
      const value = parsed.value as unknown as T & { id?: string; dungeon?: string };
      const named = value.id ?? value.dungeon;
      if (named !== undefined && named !== folder) problems.push(`${path}: id "${named}" is not its folder "${folder}" (the folder wins)`);
      if (kind === 'env') value.dungeon = folder;
      else value.id = folder;
      into.set(folder, value);
    };
    if (m[3] === 'actor') take('actors', parseActor(raw, dir, has), actors);
    else if (m[3] === 'env') take('env', parseEnv(raw, dir, has), env);
    else if (m[3] === 'viewmodel') take('viewmodels', parseViewModel(raw, dir, has), viewmodels);
    else take('fx', parseFx(raw, dir, has), fx);
  }
  for (const path of urls.keys()) {
    const m = /^backdrops\/([^/]+)\.png$/.exec(path);
    if (m && !m[1]!.endsWith('.emit')) backdrops.set(m[1]!, path);
  }
  return { actors, env, viewmodels, fx, backdrops, images: urls, problems };
}

/** How many assets of each class a pack holds (debug hook, gallery caption). */
export function packCounts(p: V2Pack): { actors: number; textures: number; props: number; viewmodels: number; fx: number; backdrops: number; images: number } {
  let textures = 0;
  let props = 0;
  for (const e of p.env.values()) {
    textures += Object.keys(e.textures).length;
    props += Object.keys(e.props).length;
  }
  return { actors: p.actors.size, textures, props, viewmodels: p.viewmodels.size, fx: p.fx.size, backdrops: p.backdrops.size, images: p.images.size };
}

export interface V2Need {
  /** dungeon id: its textures, props and backdrop */
  dungeon?: string;
  /** creature ids (a boss form's own folder `<id>_<form>` comes with its creature) */
  creatures?: readonly string[];
  /** every view model and effect sheet (default true: they are few and every fight may ask for any) */
  shared?: boolean;
  /**
   * Only these view models instead of every one (the hero's hands: a view model sheet is tens of megabytes decoded,
   * and the pack holds one per weapon). Effects still come with `shared`.
   */
  viewmodels?: readonly string[];
}

/** The PNGs (pack paths) a need asks for, sheets and emissive masks. No need at all: every image of the pack. */
export function packFiles(p: V2Pack, need?: V2Need): string[] {
  if (!need) return [...p.images.keys()];
  const out = new Set<string>();
  const add = (f: string | undefined): void => {
    if (f && p.images.has(f)) out.add(f);
  };
  const env = need.dungeon ? p.env.get(need.dungeon) : undefined;
  if (env) {
    for (const t of Object.values(env.textures)) (add(t.file), add(t.emit));
    for (const pr of Object.values(env.props)) (add(pr.file), add(pr.emit));
    add(env.backdrop);
  }
  // a vista that stands alone (`backdrops/<dungeon>.png`, no env.json naming it) is the dungeon's too
  if (need.dungeon) add(p.backdrops.get(need.dungeon));
  for (const id of need.creatures ?? []) {
    for (const [aid, a] of p.actors) {
      if (aid !== id && !aid.startsWith(`${id}_`)) continue;
      for (const r of a.ranks) (add(r?.file), add(r?.emit), add(r?.parts));
    }
  }
  if (need.shared !== false) {
    for (const [id, v] of p.viewmodels) if (!need.viewmodels || need.viewmodels.includes(id)) (add(v.file), add(v.emit));
    for (const f of p.fx.values()) (add(f.file), add(f.emit));
  }
  return [...out];
}
