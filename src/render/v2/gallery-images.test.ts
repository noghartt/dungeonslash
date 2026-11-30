import { afterEach, describe, expect, it } from 'vitest';
import { PixelBuffer } from '../pixel/buffer';
import { GALLERY_IDLE_BUDGET, acquireGalleryFiles, evictGalleryFiles, galleryFilesStatus, releaseGalleryFiles } from './gallery-images';
import { V2_DECODE_CONCURRENCY, loadV2Images, setV2Decoder } from './loader';
import { EMPTY_PACK } from './pack';
import { evictV2Images, setV2Pack, v2Decoded, v2DecodedBytes, v2ImageAny } from './store';

afterEach(() => {
  evictGalleryFiles();
  setV2Decoder(null);
  setV2Pack(undefined);
});

/** A pack of `n` files `f<i>.png`, each decoding to a sheet of `side` × `side`. */
function pack(n: number, side: number): { decoded: string[]; inFlight: () => number; peak: () => number } {
  setV2Pack({ ...EMPTY_PACK, images: new Map(Array.from({ length: n }, (_, i) => [`f${i}.png`, `u${i}`])) });
  const decoded: string[] = [];
  let now = 0;
  let peak = 0;
  setV2Decoder(async (url) => {
    now++;
    peak = Math.max(peak, now);
    await new Promise((r) => setTimeout(r, 1));
    now--;
    decoded.push(url);
    return new PixelBuffer(side, side);
  });
  return { decoded, inFlight: () => now, peak: () => peak };
}

describe('v2 images: decoding a few at a time, and letting go', () => {
  it('never decodes more than V2_DECODE_CONCURRENCY images at once, and every one arrives', async () => {
    const p = pack(20, 4);
    expect(await loadV2Images(Array.from({ length: 20 }, (_, i) => `f${i}.png`))).toBe(20);
    expect(p.peak()).toBeLessThanOrEqual(V2_DECODE_CONCURRENCY);
    expect(p.peak()).toBeGreaterThan(1);
    expect(p.decoded).toHaveLength(20);
  });

  it('evicts decoded files on demand (and they decode again when asked)', async () => {
    const p = pack(2, 4);
    await loadV2Images(['f0.png', 'f1.png']);
    expect(v2DecodedBytes().now).toBe(2 * 4 * 4 * 4);
    expect(evictV2Images(['f0.png', 'nope.png'])).toBe(1);
    expect(v2Decoded('f0.png')).toBe(false);
    expect(v2DecodedBytes().now).toBe(4 * 4 * 4);
    await loadV2Images(['f0.png']);
    expect(p.decoded).toEqual(['u0', 'u1', 'u0']);
  });

  it('the galleries hold what an entry uses, keep a little that is idle, and drop it all when the page moves on', async () => {
    // sheets of 4 MiB: the idle budget holds this many of them
    const side = 1024;
    const perBudget = Math.floor(GALLERY_IDLE_BUDGET / (side * side * 4));
    const n = perBudget + 6;
    pack(n, side);
    const files = Array.from({ length: n }, (_, i) => `f${i}.png`);
    // shared by two entries: released once, still held
    await acquireGalleryFiles(['f0.png']);
    await acquireGalleryFiles(['f0.png']);
    releaseGalleryFiles(['f0.png']);
    expect(galleryFilesStatus()).toMatchObject({ used: 1, idle: 0 });
    releaseGalleryFiles(['f0.png']);
    expect(galleryFilesStatus()).toMatchObject({ used: 0, idle: 1 });
    // one entry after another: what nobody uses beyond the budget goes, oldest first
    for (const f of files) {
      await acquireGalleryFiles([f]);
      releaseGalleryFiles([f]);
      expect(galleryFilesStatus().idleBytes).toBeLessThanOrEqual(GALLERY_IDLE_BUDGET);
    }
    expect(v2ImageAny('f0.png')).toBeUndefined();
    expect(v2ImageAny(files[n - 1]!)).toBeDefined();
    // a file in use is never evicted, whatever the budget
    await acquireGalleryFiles(['f0.png']);
    evictGalleryFiles();
    expect(v2ImageAny('f0.png')).toBeDefined();
    expect(v2DecodedBytes().now).toBe(side * side * 4);
    releaseGalleryFiles(['f0.png']);
    evictGalleryFiles();
    expect(v2DecodedBytes().now).toBe(0);
  });
});
