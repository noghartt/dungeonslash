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
import { failV2Image, provideV2Images, v2Decoded, v2Failed, v2Pack } from './store';

export function canDecodeV2(): boolean {
  return typeof fetch === 'function' && typeof createImageBitmap === 'function' && (typeof OffscreenCanvas !== 'undefined' || typeof document !== 'undefined');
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

async function decode(url: string): Promise<PixelBuffer> {
  const res = await fetch(url);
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

let inflight: Promise<unknown> = Promise.resolve();

/**
 * Decode these pack files (those not decoded and not failed yet) and hand them to the store in ONE batch, so the
 * art changes once. Resolves with how many arrived. Never rejects: a file that fails is recorded and its asset
 * stays legacy.
 */
export function loadV2Images(paths: readonly string[]): Promise<number> {
  if (!canDecodeV2()) return Promise.resolve(0);
  const run = inflight.then(async () => {
    const pack = v2Pack();
    const todo = paths.filter((p) => pack.images.has(p) && !v2Decoded(p) && v2Failed(p) === undefined);
    if (todo.length === 0) return 0;
    const done: [string, PixelBuffer][] = [];
    await Promise.all(
      todo.map(async (path) => {
        try {
          done.push([path, await decode(pack.images.get(path)!)]);
        } catch (error) {
          failV2Image(path, error instanceof Error ? error.message : String(error));
        }
      }),
    );
    provideV2Images(done);
    return done.length;
  });
  inflight = run.catch(() => undefined);
  return run;
}

/** Pack files of `paths` still to decode (0: nothing to wait for). */
export function v2Pending(paths: readonly string[]): number {
  if (!canDecodeV2()) return 0;
  const pack = v2Pack();
  return paths.filter((p) => pack.images.has(p) && !v2Decoded(p) && v2Failed(p) === undefined).length;
}
