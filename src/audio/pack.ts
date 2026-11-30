// Audio v2 (ADR 0037, contract `docs/ASSETS_V2.md` § Audio): the index of the generated sound files.
//
// The pack is DISCOVERED, never named: Vite's globs over `assets/v2/audio` at the repository root bundle
// `audio.json` eagerly as text (a few kilobytes) and turn every `.ogg` under it into a URL that ships in `dist`
// (hashed, like the art pack's PNGs). Nothing is fetched before `audio.init()`. A missing folder, a missing or
// broken `audio.json`, an entry whose file is absent: each costs only itself — that id plays the synth.
//
// Pure (no DOM, no AudioContext): the parsing is unit-tested; `discoverAudioPack` is the only Vite-specific line.
import { MUSIC_TRACKS, SFX_IDS, type SfxId, type TrackId } from './ids';

export interface V2Track {
  /** the file's URL (as shipped) and its path inside the pack (`music/<id>.ogg`) */
  url: string;
  path: string;
  /** seconds; the file plays from 0, then loops [loopStart, end] */
  loopStart: number;
  gain: number;
}
export interface V2Sfx {
  /** one URL per take, in the order of the index (take n = files[n - 1]) */
  urls: string[];
  paths: string[];
  gain: number;
  /** the takes are seamless loops (informational: `audio.sfx` still plays one pass, like the synth) */
  loop: boolean;
}
export interface AudioPack {
  music: Map<TrackId, V2Track>;
  sfx: Map<SfxId, V2Sfx>;
  /** what was skipped and why (a file the index names but the pack lacks, an unknown id, a bad number) */
  problems: string[];
}

export const emptyAudioPack = (problems: string[] = []): AudioPack => ({ music: new Map(), sfx: new Map(), problems });

const ROOT = '/assets/v2/audio/';
/** `/assets/v2/audio/sfx/x/1.ogg` (a glob key) → `sfx/x/1.ogg` (a path as the index writes it) */
export const audioPackPath = (key: string) => (key.startsWith(ROOT) ? key.slice(ROOT.length) : key.replace(/^\.?\//, ''));

/** `v` clamped to [lo, hi]; absent = `fallback`; anything else that is not a usable number is a problem. */
const finite = (v: unknown, fallback: number, lo: number, hi: number, where: string, problems: string[]) => {
  if (v === undefined) return fallback;
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    problems.push(`${where}: ${JSON.stringify(v)} is not a number, ${fallback} used`);
    return fallback;
  }
  const n = Math.max(lo, Math.min(hi, v));
  if (n !== v) problems.push(`${where}: ${v} is out of range, ${n} used`);
  return n;
};

/**
 * The index text and the shipped files (path inside the pack → URL) → the pack. Trusts nothing: unknown ids,
 * files that do not exist, gains outside 0..4 and loop points outside the file are dropped or clamped, with a
 * problem each. `text` undefined = no `audio.json` (an empty pack, no problem: a checkout without the files).
 */
export function buildAudioPack(text: string | undefined, files: ReadonlyMap<string, string>): AudioPack {
  if (text === undefined) return emptyAudioPack();
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return emptyAudioPack([`audio.json: not JSON (${(error as Error).message})`]);
  }
  if (typeof raw !== 'object' || raw === null) return emptyAudioPack(['audio.json: not an object']);
  const r = raw as { version?: unknown; music?: unknown; sfx?: unknown };
  const pack = emptyAudioPack();
  const { problems } = pack;
  if (r.version !== 1) problems.push(`audio.json: version ${JSON.stringify(r.version)} (expected 1); read anyway`);
  const entries = (v: unknown) => (typeof v === 'object' && v !== null ? Object.entries(v as Record<string, unknown>) : []);
  const file = (where: string, p: unknown): [string, string] | undefined => {
    if (typeof p !== 'string' || !p) {
      problems.push(`${where}: no file`);
      return undefined;
    }
    const path = p.replace(/^\.?\//, '');
    const url = files.get(path);
    if (url === undefined) {
      problems.push(`${where}: ${path} is not in the pack`);
      return undefined;
    }
    return [path, url];
  };
  for (const [id, v] of entries(r.music)) {
    if (!(MUSIC_TRACKS as readonly string[]).includes(id)) {
      problems.push(`music.${id}: not a track id`);
      continue;
    }
    const e = (typeof v === 'object' && v !== null ? v : {}) as { file?: unknown; loopStart?: unknown; gain?: unknown };
    const f = file(`music.${id}`, e.file);
    if (!f) continue;
    pack.music.set(id as TrackId, {
      path: f[0],
      url: f[1],
      loopStart: finite(e.loopStart, 0, 0, 3600, `music.${id}.loopStart`, problems),
      gain: finite(e.gain, 1, 0, 4, `music.${id}.gain`, problems),
    });
  }
  for (const [id, v] of entries(r.sfx)) {
    if (!(SFX_IDS as readonly string[]).includes(id)) {
      problems.push(`sfx.${id}: not an sfx id`);
      continue;
    }
    const e = (typeof v === 'object' && v !== null ? v : {}) as { files?: unknown; gain?: unknown; loop?: unknown };
    const list = Array.isArray(e.files) ? e.files : [];
    const found = list
      .slice(0, 8)
      .map((p, i) => file(`sfx.${id}[${i}]`, p))
      .filter((f): f is [string, string] => f !== undefined);
    if (!found.length) {
      if (!list.length) problems.push(`sfx.${id}: no files`);
      continue;
    }
    pack.sfx.set(id as SfxId, {
      paths: found.map((f) => f[0]),
      urls: found.map((f) => f[1]),
      gain: finite(e.gain, 1, 0, 4, `sfx.${id}.gain`, problems),
      loop: e.loop === true,
    });
  }
  return pack;
}

/** The pack shipped with this build (Vite globs; empty in a checkout without `assets/v2/audio`). */
export function discoverAudioPack(): AudioPack {
  const index = import.meta.glob<string>('/assets/v2/audio/audio.json', { eager: true, query: '?raw', import: 'default' });
  const oggs = import.meta.glob<string>('/assets/v2/audio/**/*.ogg', { eager: true, query: '?url', import: 'default' });
  const files = new Map(Object.entries(oggs).map(([k, url]) => [audioPackPath(k), url]));
  return buildAudioPack(Object.values(index)[0], files);
}

/**
 * The take to play: a random one among `ready` (indices of decoded takes), never `last` twice in a row when
 * another is ready. `roll` in [0, 1).
 */
export function pickTake(ready: readonly number[], last: number | undefined, roll: number): number | undefined {
  if (!ready.length) return undefined;
  const pool = ready.length > 1 && last !== undefined ? ready.filter((i) => i !== last) : ready;
  return pool[Math.min(pool.length - 1, Math.floor(roll * pool.length))];
}

/** What a player likely hears after a track: fetched ahead (bytes only) so its first play is not late. */
export const NEXT_TRACK: Partial<Record<TrackId, TrackId[]>> = {
  title: ['village'],
  village: ['dungeon_ossuary'],
  dungeon_ossuary: ['battle'],
  dungeon_cathedral: ['battle'],
  dungeon_abbey: ['battle'],
  battle: ['victory'],
  boss: ['victory'],
};
