// What of the v2 pack stays decoded while the game runs (ADR 0036). Decoded, the pack is ~2.8 GiB of RGBA — a
// dungeon's creature roster alone 330–580 MiB — so the game does NOT decode a level's every sheet up front:
//
//   * the level's loading screen brings what its first frames need: the dungeon's textures, props and backdrop,
//     the hands the hero shows at rest and a small common set of effects (scenes/fp/warmup.ts);
//   * a fight's creatures are staged when their room is entered (`stageV2Encounter`), smallest rank first so the
//     figure is v2 at once, then the rank it stands in; a rank not decoded yet is drawn with the nearest decoded
//     rank of the same creature (cels.ts), never popping from one look to another;
//   * everything else — another rank after a creature steps up, an effect, a gesture of the bare hands, a body
//     blow — is asked for the first time it is drawn (`requestV2Files`) and shows its fallback for those frames;
//   * at most V2_DECODE_CONCURRENCY images decode at once (loader.ts), requests of one moment go as one batch;
//   * the decoded files stay within V2_RESIDENT_BUDGET: the least recently drawn go first (never one drawn in the
//     last V2_RESIDENT_HOT_MS, never a pinned one: the level's own textures and the hero's hands); a new level, or
//     the legacy set, lets go of everything the next screens do not show.
//
// Only the pack's world art is managed here (actors, effects, view models, environments, backdrops): the screens'
// stills and the icon atlases are small and kept by their own modules.

import { canDecodeV2, loadV2Images } from './loader';
import { evictV2Images, onArtChange, v2Active, v2Decoded, v2DecodedFiles, v2Failed, v2LastUsed, v2Pack } from './store';

/** Decoded bytes of world art the game keeps (soft: what was drawn in the last moments is never let go). */
export const V2_RESIDENT_BUDGET = 192 * 1024 * 1024;
/** A file drawn this recently is in use: never evicted for the budget. */
export const V2_RESIDENT_HOT_MS = 1500;

const MANAGED = ['actors/', 'fx/', 'viewmodels/', 'env/', 'backdrops/'];
const managed = (path: string): boolean => MANAGED.some((p) => path.startsWith(p));

const pinned = new Set<string>();
const queued = new Set<string>();
const inFlight = new Set<string>();
let flushing = false;

const nowMs = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Bytes of managed files decoded now, per kind (`actors`, `fx`, `viewmodels`, `env`, `backdrops`): debug hooks. */
export function v2ResidentByKind(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [path, b] of v2DecodedFiles()) {
    if (!managed(path)) continue;
    const kind = path.slice(0, path.indexOf('/'));
    out[kind] = (out[kind] ?? 0) + b.w * b.h * 4;
  }
  return out;
}

/** Bytes of managed files decoded now. */
export function v2ResidentBytes(): number {
  let n = 0;
  for (const [path, b] of v2DecodedFiles()) if (managed(path)) n += b.w * b.h * 4;
  return n;
}

/**
 * Keep the managed files within `budget`: the least recently drawn unpinned files go first; files drawn in the
 * last V2_RESIDENT_HOT_MS are kept even over budget (they are on screen). Returns how many were evicted.
 */
export function trimV2Resident(budget = V2_RESIDENT_BUDGET): number {
  const files: { path: string; bytes: number; used: number }[] = [];
  let total = 0;
  for (const [path, b] of v2DecodedFiles()) {
    if (!managed(path)) continue;
    const bytes = b.w * b.h * 4;
    total += bytes;
    if (!pinned.has(path)) files.push({ path, bytes, used: v2LastUsed(path) });
  }
  if (total <= budget) return 0;
  files.sort((a, b) => a.used - b.used);
  const hot = nowMs() - V2_RESIDENT_HOT_MS;
  const drop: string[] = [];
  for (const f of files) {
    if (total <= budget) break;
    if (f.used >= hot) break; // the rest is in use
    drop.push(f.path);
    total -= f.bytes;
  }
  return drop.length ? evictV2Images(drop) : 0;
}

function flush(): void {
  flushing = false;
  if (!v2Active() || queued.size === 0) {
    queued.clear();
    return;
  }
  const batch = [...queued];
  queued.clear();
  for (const f of batch) inFlight.add(f);
  void loadV2Images(batch).then(() => {
    for (const f of batch) inFlight.delete(f);
    trimV2Resident();
  });
}

/**
 * Ask for pack files to be decoded (fire and forget): what is decoded, on its way or failed is not asked again.
 * The requests of one moment go as one batch (decoded a few at a time, published together); `alone` sends what is
 * queued as a batch of its own at once. Nothing happens without a decoder or under the legacy set.
 */
export function requestV2Files(files: readonly (string | undefined)[], o: { alone?: boolean } = {}): void {
  if (!v2Active() || !canDecodeV2()) return;
  const pack = v2Pack();
  let any = false;
  for (const f of files) {
    if (!f || !pack.images.has(f) || queued.has(f) || inFlight.has(f) || v2Decoded(f) || v2Failed(f) !== undefined) continue;
    queued.add(f);
    any = true;
  }
  if (!any) return;
  // `alone`: these go as a batch of their own, now (published before whatever is asked next)
  if (o.alone) return flush();
  if (flushing) return;
  flushing = true;
  queueMicrotask(flush);
}

/** Files asked for and not arrived yet (tests, tools). */
export function v2ResidentPending(): number {
  return queued.size + inFlight.size;
}

/** Wait until every file asked for has arrived (or failed): tests, tools. */
export async function settleV2Resident(): Promise<void> {
  for (let i = 0; i < 1000 && v2ResidentPending() > 0; i++) await new Promise((r) => setTimeout(r, 1));
}

/**
 * A new level: these files are what its screens show first (its textures, the hero's hands) and are never let go
 * for the budget; every other managed file is evicted now — the creatures, effects and hands of the last level.
 */
export function setV2ResidentLevel(keep: readonly string[]): void {
  pinned.clear();
  for (const f of keep) pinned.add(f);
  const drop: string[] = [];
  for (const [path] of v2DecodedFiles()) if (managed(path) && !pinned.has(path)) drop.push(path);
  if (drop.length) evictV2Images(drop);
}

/** Pin more files (the galleries' entries on screen) without evicting anything; `unpinV2Files` lets them go. */
export function pinV2Files(files: readonly string[]): void {
  for (const f of files) pinned.add(f);
}

export function unpinV2Files(files: readonly string[]): void {
  for (const f of files) pinned.delete(f);
}

/** Switching to the legacy set: nothing of the pack's world art is shown, so none of it is kept. */
let wasV2 = v2Active();
onArtChange(() => {
  const isV2 = v2Active();
  const left = wasV2 && !isV2;
  wasV2 = isV2;
  if (!left) return;
  queued.clear();
  pinned.clear();
  const drop: string[] = [];
  for (const [path] of v2DecodedFiles()) if (managed(path)) drop.push(path);
  if (drop.length) evictV2Images(drop);
});

/** Forget everything (tests). */
export function resetV2Resident(): void {
  pinned.clear();
  queued.clear();
  inFlight.clear();
  flushing = false;
}
