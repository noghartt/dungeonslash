// Fetching and decoding the pack's PNGs into PixelBuffers (ADR 0036). The only v2 module that needs a browser:
// `fetch` + `createImageBitmap` + a canvas to read the pixels back. Without them (Vitest, Node tools) `canDecodeV2()`
// is false, `loadV2Images` resolves at once with nothing, and the game draws the legacy art.
//
// Decoded pixels are made SAFE for the renderer whatever the file holds: alpha is cut to 0 / 255 and a colour
// that is not on the palette (master + v2 extension) is moved to the nearest one. `scripts/assets/check.py`
// guarantees neither happens in a shipped pack; the runtime does not trust it.

import { PixelBuffer } from '../pixel/buffer';
import { PALETTE_U32, colorDistance } from '../pixel/palette';
import { paletteIndexLut } from '../pixel/relight';
import { quantizeKey } from '../pixel/palette';
import { failV2Image, isV2MaskPath, provideV2Images, toV2Mask, v2Decoded, v2Failed, v2Pack, type V2Mask } from './store';

type Decoder = (url: string, signal: AbortSignal) => Promise<PixelBuffer>;
let installed: Decoder | null = null;

/**
 * Install a decoder in place of the browser's (tests, tools: a Node PNG reader), or null to take it out. With one
 * installed `canDecodeV2()` is true and every load goes through it.
 */
export function setV2Decoder(decoder: Decoder | null): void {
  installed = decoder;
}

export function canDecodeV2(): boolean {
  return installed !== null || (typeof fetch === 'function' && typeof createImageBitmap === 'function' && (typeof OffscreenCanvas !== 'undefined' || typeof document !== 'undefined'));
}

/**
 * Binary alpha and palette colours, in place. Returns how many opaque pixels had to be moved onto the palette
 * (0 for a pack that passed `check.py`).
 */
export function cleanV2Pixels(data: Uint32Array): number {
  const idx = paletteIndexLut();
  const pal = PALETTE_U32;
  const memo = new Map<number, number>();
  let moved = 0;
  for (let i = 0; i < data.length; i++) {
    const c = data[i]!;
    if (c >>> 24 < 128) {
      data[i] = 0;
      continue;
    }
    const o = (c | 0xff000000) >>> 0;
    const p = idx[quantizeKey(o)]!;
    if (p >= 0 && pal[p] === o) {
      data[i] = o;
      continue;
    }
    let q = memo.get(o);
    if (q === undefined) {
      // nearest over the WHOLE palette: this is v2 art, its accents are its own
      let best = Infinity;
      q = pal[0]!;
      for (const k of pal) {
        const d = colorDistance(o & 255, (o >>> 8) & 255, (o >>> 16) & 255, k & 255, (k >>> 8) & 255, (k >>> 16) & 255);
        if (d < best) {
          best = d;
          q = k;
        }
      }
      memo.set(o, q);
    }
    data[i] = q;
    moved++;
  }
  return moved;
}

async function decode(url: string, signal: AbortSignal): Promise<PixelBuffer> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  // no colour management, no premultiplying: the file's own bytes
  const bmp = await createImageBitmap(await res.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const { width: w, height: h } = bmp;
  let ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (typeof OffscreenCanvas !== 'undefined') ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  else {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    ctx = c.getContext('2d', { willReadFrequently: true });
  }
  if (!ctx) throw new Error('no 2d context');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(bmp, 0, 0);
  bmp.close?.();
  const img = ctx.getImageData(0, 0, w, h);
  const data = new Uint32Array(img.data.buffer.slice(0));
  cleanV2Pixels(data);
  return new PixelBuffer(w, h, data);
}

/**
 * The decoder in use — the installed one, else the browser's — or null without one. For callers that keep their
 * own pixels instead of the store's (scenes.ts cuts a title loop into sparse frames and drops the sheets).
 */
export function v2Decoder(): Decoder | null {
  return installed ?? (canDecodeV2() ? decode : null);
}

/** How many images are fetched and decoded at once. */
export const V2_DECODE_CONCURRENCY = 4;

/** How long one image may take to arrive and decode before it is given up for the session (ms). */
export const V2_IMAGE_TIMEOUT_MS = 6000;

export interface V2LoadOptions {
  /**
   * Turn a URL into pixels (default: fetch + decode in the browser). It is handed an abort signal that fires at
   * the deadline. Tests pass their own; with one, `canDecodeV2()` is not asked.
   */
  decode?: (url: string, signal: AbortSignal) => Promise<PixelBuffer>;
  /** deadline per image (default V2_IMAGE_TIMEOUT_MS) */
  timeoutMs?: number;
}

/** `work`, or a rejection at the deadline — whichever comes first; the signal it is given fires at the deadline. */
function deadline<T>(ms: number, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const abort = typeof AbortController !== 'undefined' ? new AbortController() : null;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`timed out after ${ms} ms`));
      abort?.abort();
    }, ms);
    work(abort?.signal ?? ({ aborted: false } as AbortSignal)).then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(timer);
        reject(e instanceof Error ? e : new Error(String(e)));
      },
    );
  });
}

let inflight: Promise<unknown> = Promise.resolve();
/** Pack files asked for by a load that has not finished yet (queued behind another batch or decoding): counted per ask. */
const asked = new Map<string, number>();

/** Pack files of `paths` a load is actually working on now (asked for and not arrived or given up yet). */
export function v2Loading(paths: readonly string[]): number {
  return paths.filter((p) => (asked.get(p) ?? 0) > 0).length;
}

/**
 * `work`, or a rejection at `ms` — whichever comes first (the signal it is given fires then). For callers that
 * decode on their own (scenes.ts cuts a loop's sheets): a decoder that ignores the signal cannot hang them.
 */
export function withDeadline<T>(ms: number, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  return deadline(ms, work);
}

/**
 * Decode these pack files (those not decoded and not failed yet) and hand them to the store in ONE batch, so the
 * art changes once. Resolves with how many arrived. Never rejects, and never waits on one image longer than its
 * deadline: a file that fails or stalls is recorded (its asset stays legacy for the session) and the others are
 * published all the same — a hung request cannot hold the loading screen.
 */
export function loadV2Images(paths: readonly string[], o: V2LoadOptions = {}): Promise<number> {
  if (!o.decode && !canDecodeV2()) return Promise.resolve(0);
  const decoder = o.decode ?? installed ?? decode;
  const timeoutMs = o.timeoutMs ?? V2_IMAGE_TIMEOUT_MS;
  const mine = paths.filter((p) => v2Pack().images.has(p));
  for (const p of mine) asked.set(p, (asked.get(p) ?? 0) + 1);
  const run = inflight.then(async () => {
    const pack = v2Pack();
    const todo = paths.filter((p) => pack.images.has(p) && !v2Decoded(p) && v2Failed(p) === undefined);
    if (todo.length === 0) return 0;
    const done: [string, PixelBuffer | V2Mask][] = [];
    // at most V2_DECODE_CONCURRENCY images in flight: a decoded sheet is tens of megabytes, and a batch of a
    // hundred decoded at once is a peak of gigabytes (each image's deadline starts when its own decode does)
    let next = 0;
    const worker = async (): Promise<void> => {
      while (next < todo.length) {
        const path = todo[next++]!;
        try {
          const buf = await deadline(timeoutMs, (signal) => decoder(pack.images.get(path)!, signal));
          // an emissive mask is kept as one byte per pixel from here on: the batch never holds its RGBA
          done.push([path, isV2MaskPath(path) ? toV2Mask(buf) : buf]);
        } catch (error) {
          failV2Image(path, error instanceof Error ? error.message : String(error));
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(V2_DECODE_CONCURRENCY, todo.length) }, worker));
    provideV2Images(done);
    return done.length;
  });
  inflight = run.catch(() => undefined);
  // (arrived, failed or skipped: no longer in flight for this ask)
  void run.finally(() => {
    for (const p of mine) {
      const n = (asked.get(p) ?? 1) - 1;
      if (n > 0) asked.set(p, n);
      else asked.delete(p);
    }
  });
  return run;
}

/** Pack files of `paths` still to decode (0: nothing to wait for). */
export function v2Pending(paths: readonly string[]): number {
  if (!canDecodeV2()) return 0;
  const pack = v2Pack();
  return paths.filter((p) => pack.images.has(p) && !v2Decoded(p) && v2Failed(p) === undefined).length;
}
