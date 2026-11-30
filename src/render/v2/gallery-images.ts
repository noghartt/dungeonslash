// What the v2 galleries (gallery.html#v2, the catalog) keep decoded. The whole pack is gigabytes of RGBA (actors
// ~1.7 GiB, view models ~1 GiB), so a gallery decodes the files of the entries it SHOWS, counts who uses them, and
// lets go of unused ones beyond a small budget — least recently used first — or all of them when the page moves on.
// Browser only in effect (without a decoder `acquire` resolves at once and nothing is held).

import { loadV2Images } from './loader';
import { pinV2Files, unpinV2Files } from './resident';
import { evictV2Images, v2ImageAny, v2MaskAny } from './store';

/** Decoded bytes the galleries may keep of files no entry is using (a few sheets, so neighbours reuse them). */
export const GALLERY_IDLE_BUDGET = 256 * 1024 * 1024;

const refs = new Map<string, number>();
/** files no one uses, oldest first (Map keeps insertion order) */
const idle = new Map<string, true>();

const bytes = (path: string): number => {
  const b = v2ImageAny(path);
  if (b) return b.w * b.h * 4;
  const m = v2MaskAny(path);
  return m ? m.w * m.h : 0;
};

function trim(budget: number): void {
  let total = 0;
  for (const p of idle.keys()) total += bytes(p);
  const drop: string[] = [];
  for (const p of idle.keys()) {
    if (total <= budget) break;
    total -= bytes(p);
    drop.push(p);
  }
  for (const p of drop) idle.delete(p);
  if (drop.length) evictV2Images(drop);
}

/** Use these pack files: decoded (a few at a time, loader.ts) before the promise resolves. Pair with `releaseGalleryFiles`. */
export async function acquireGalleryFiles(files: readonly string[]): Promise<void> {
  for (const f of files) {
    refs.set(f, (refs.get(f) ?? 0) + 1);
    idle.delete(f);
  }
  // (the game's residency, resident.ts, must not let go of what a gallery shows)
  pinV2Files(files);
  await loadV2Images(files);
}

/** No longer used by this caller; unused files beyond the budget are evicted, oldest first. */
export function releaseGalleryFiles(files: readonly string[]): void {
  for (const f of files) {
    const n = (refs.get(f) ?? 0) - 1;
    if (n > 0) {
      refs.set(f, n);
      continue;
    }
    refs.delete(f);
    unpinV2Files([f]);
    idle.delete(f);
    idle.set(f, true);
  }
  trim(GALLERY_IDLE_BUDGET);
}

/** Evict every decoded file no entry is using (the page navigated away). */
export function evictGalleryFiles(): void {
  trim(0);
}

/** Debug / tests: files in use and files kept idle. */
export function galleryFilesStatus(): { used: number; idle: number; idleBytes: number } {
  let idleBytes = 0;
  for (const p of idle.keys()) idleBytes += bytes(p);
  return { used: refs.size, idle: idle.size, idleBytes };
}
