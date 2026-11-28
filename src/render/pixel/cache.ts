// Keyed memo cache for generated art (DOM-free).

import type { PixelBuffer } from './buffer';

/**
 * Keyed memo for generated art (`cached('skull/3/cracked', () => buildSkull(...))`). Generators are deterministic,
 * so a key fully identifies its output. Bounded: the oldest entries are evicted past `limit`.
 */
export class ArtCache<T> {
  private map = new Map<string, T>();
  hits = 0;
  misses = 0;
  constructor(readonly limit = 2048) {}

  get(key: string, build: () => T): T {
    const v = this.map.get(key);
    if (v !== undefined) {
      this.hits++;
      return v;
    }
    this.misses++;
    const made = build();
    this.map.set(key, made);
    if (this.map.size > this.limit) this.map.delete(this.map.keys().next().value!);
    return made;
  }

  has(key: string): boolean {
    return this.map.has(key);
  }

  clear(): void {
    this.map.clear();
  }

  get size(): number {
    return this.map.size;
  }
}

const sharedBuffers = new ArtCache<PixelBuffer>();

/** Shared cache of generated PixelBuffers (DOM-free values; turn into canvases with canvasFor). */
export function cachedBuffer(key: string, build: () => PixelBuffer): PixelBuffer {
  return sharedBuffers.get(key, build);
}

