// The runtime state of the v2 art (ADR 0036): which set the player chose, the pack that was discovered, the
// decoded images, and the one question every adapter asks — "is there v2 art for this, right now?". DOM-free.
//
//   setArtSet('legacy' | 'v2')      the player's setting (src/app pushes it); default 'v2'
//   v2Pack()                         what exists (JSON, discovered once)
//   provideV2Images([path, buf]…)    decoded pixels arrive (loader.ts in the browser, tests by hand)
//   v2Image(path)                    the pixels of a pack file — ONLY while the set is 'v2' and they are decoded
//   artEpoch() / onArtChange(fn)     changes whenever an answer may have changed: caches of art keyed by
//                                    anything that depends on the set drop themselves on it
//
// Under Vitest / Node nothing is ever decoded (no image decoder), so `v2Image` answers undefined for everything
// and every adapter draws the legacy art: the tests see the same pixels whatever lies in `assets/v2`.

import type { PixelBuffer } from '../pixel/buffer';
import { discoverPack } from './discover';
import { EMPTY_PACK } from './pack';
import { DEFAULT_ART_SET, type ArtSet, type V2Pack } from './types';

let set: ArtSet = DEFAULT_ART_SET;
let epoch = 0;
let pack: V2Pack | undefined;
const images = new Map<string, PixelBuffer>();
const failed = new Map<string, string>();
const listeners = new Set<() => void>();
/** what the runtime found wrong with decoded sheets (`path: reason`): the asset is drawn by the legacy art */
const rejected = new Map<string, string>();

function changed(): void {
  epoch += 1;
  for (const fn of [...listeners]) {
    try {
      fn();
    } catch {
      /* a cache that cannot drop itself must not stop the others */
    }
  }
}

export function artSet(): ArtSet {
  return set;
}

/** Choose the art set. Returns true when it changed (caches were dropped: warm what the screen needs again). */
export function setArtSet(next: ArtSet): boolean {
  if (next === set) return false;
  set = next;
  changed();
  return true;
}

/** A number that changes whenever the art an adapter resolves to may have changed (set switched, images arrived). */
export function artEpoch(): number {
  return epoch;
}

/** Call `fn` on every change of the art (to drop a cache). Returns the unsubscribe. */
export function onArtChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** The discovered pack (empty when `assets/v2` is). */
export function v2Pack(): V2Pack {
  if (!pack) {
    try {
      pack = discoverPack();
    } catch {
      pack = EMPTY_PACK;
    }
  }
  return pack;
}

/** Replace the pack (tests, tools): forgets every decoded image. */
export function setV2Pack(next: V2Pack | undefined): void {
  pack = next;
  images.clear();
  lastUsed.clear();
  failed.clear();
  rejected.clear();
  changed();
}

/** Decoded pixels of pack files arrive: one change for the whole batch. */
export function provideV2Images(batch: readonly (readonly [string, PixelBuffer])[]): void {
  if (batch.length === 0) return;
  for (const [path, buf] of batch) {
    images.set(path, buf);
    lastUsed.set(path, now());
    failed.delete(path);
    rejected.delete(path);
  }
  v2DecodedBytes(); // (keeps the peak)
  changed();
}

/**
 * Forget the decoded pixels of these pack files (the gallery evicts what it no longer shows: the whole pack is
 * gigabytes decoded). One change for the batch when anything was dropped; a later load decodes them again.
 */
export function evictV2Images(paths: Iterable<string>): number {
  let n = 0;
  for (const path of paths) if (images.delete(path)) (n++, lastUsed.delete(path));
  if (n > 0) changed();
  return n;
}

/** A pack file could not be fetched or decoded: its asset stays legacy for the session. */
export function failV2Image(path: string, reason: string): void {
  failed.set(path, reason);
}

/**
 * A decoded sheet is not what its JSON says (a 63 × 64 floor, a clip row outside the image): its ONE asset is
 * drawn by the legacy art, and `v2Status().problems` says why. Recorded once per file.
 */
export function rejectV2Sheet(path: string, reason: string): void {
  if (!rejected.has(path)) rejected.set(path, reason);
}

let decodedPeak = 0;
/** Bytes of decoded pixels the store holds now, and the most it has held (tools: the gallery's memory). */
export function v2DecodedBytes(): { now: number; peak: number } {
  let now = 0;
  for (const b of images.values()) now += b.w * b.h * 4;
  if (now > decodedPeak) decodedPeak = now;
  return { now, peak: decodedPeak };
}

/** Is this pack file decoded (whatever the set)? */
export function v2Decoded(path: string): boolean {
  return images.has(path);
}

export function v2Failed(path: string): string | undefined {
  return failed.get(path);
}

/** Is the v2 set chosen? (Whether an asset HAS v2 art is asked per asset: `v2Image`, cels.ts.) */
export function v2Active(): boolean {
  return set === 'v2';
}

/** The pixels of a pack file, while the v2 set is chosen and they are decoded; else undefined (draw legacy). */
export function v2Image(path: string | undefined): PixelBuffer | undefined {
  if (set !== 'v2' || path === undefined) return undefined;
  const b = images.get(path);
  // when it was last asked for: the residency (resident.ts) lets the least recently used sheets go first
  if (b) lastUsed.set(path, now());
  return b;
}

const lastUsed = new Map<string, number>();
const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** When a decoded pack file was last read through `v2Image` (ms, the clock of `performance.now()`), or -∞. */
export function v2LastUsed(path: string): number {
  return lastUsed.get(path) ?? Number.NEGATIVE_INFINITY;
}

/** The pack files decoded now (resident.ts walks them to keep within its budget). */
export function v2DecodedFiles(): IterableIterator<[string, PixelBuffer]> {
  return images.entries();
}

/** Start counting the peak of decoded bytes again (tests, tools). */
export function resetV2DecodedPeak(): void {
  decodedPeak = 0;
  v2DecodedBytes();
}

/** The pixels of a pack file whatever the set (the gallery reviews the pack under either setting). */
export function v2ImageAny(path: string | undefined): PixelBuffer | undefined {
  return path !== undefined ? images.get(path) : undefined;
}

export interface V2Status {
  set: ArtSet;
  epoch: number;
  /** PNGs in the pack / decoded / failed */
  images: number;
  decoded: number;
  failed: string[];
  /** JSON files skipped or patched, then decoded sheets that are not what their JSON says (`path: reason`) */
  problems: readonly string[];
}

export function v2Status(): V2Status {
  const p = v2Pack();
  return { set, epoch, images: p.images.size, decoded: images.size, failed: [...failed].map(([k, v]) => `${k}: ${v}`), problems: [...p.problems, ...[...rejected].map(([k, v]) => `${k}: ${v}`)] };
}
