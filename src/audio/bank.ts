// Audio v2 (ADR 0037): fetching and decoding the files of the pack, on demand and within a budget.
//
// * Compressed bytes are fetched once and kept (Opus: tens of kilobytes per effect, ~1–2 MB per track).
// * Effects are decoded after `audio.init()` (all of them, four at a time) and kept: ~takes × seconds × 192 KB
//   (48 kHz float, per channel).
// * Music is decoded on its first `playMusic`, and only the last MUSIC_RESIDENT tracks stay decoded (a 2-minute
//   stereo track is ~45 MB of float samples); a track let go is decoded again from its kept bytes.
// * A file that fails to DECODE is given up for the session: its id plays the synth (`failed`). A failed FETCH
//   (offline for a moment, a flaky CDN) only costs that play: the bytes are dropped, the next request fetches again.
import type { AudioPack } from './pack';

/**
 * Decoded tracks kept at once: 1 on a phone or tablet (coarse pointer: little memory, and a 2-minute stereo track
 * is ~45 MB of float samples), 3 elsewhere.
 */
export const MUSIC_RESIDENT =
  typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 1 : 3;

export interface BankStatus {
  decodedSfx: number;
  sfxTakes: number;
  decodedMusic: string[];
  failed: string[];
}

export class SampleBank {
  private readonly bytes = new Map<string, Promise<ArrayBuffer>>();
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly decoding = new Map<string, Promise<AudioBuffer>>();
  /** decoded music URLs, least recently used first */
  private readonly musicLru: string[] = [];
  readonly failed = new Set<string>();
  /** set by `close()`: a replaced bank stops its background decoding */
  private closed = false;

  constructor(
    readonly pack: AudioPack,
    private readonly load: (url: string) => Promise<ArrayBuffer> = defaultLoad,
  ) {}

  /** The decoded buffer of `url`, if it is ready now. */
  ready(url: string): AudioBuffer | undefined {
    return this.buffers.get(url);
  }

  /** Fetch the compressed bytes ahead (no decode: needs no AudioContext, costs no memory to speak of). */
  prefetch(url: string): Promise<ArrayBuffer> {
    let p = this.bytes.get(url);
    if (!p) {
      const q = this.load(url);
      this.bytes.set(url, q);
      // a fetch error is not the file's fault: forget it, so a later request tries again
      q.catch(() => {
        if (this.bytes.get(url) === q) this.bytes.delete(url);
      });
      p = q;
    }
    return p;
  }

  /** Stop the background work of this bank (it was replaced): queued effect decodes are dropped. */
  close(): void {
    this.closed = true;
  }

  /** Decode `url` with `c` (once; concurrent callers share the work). Music counts against the resident budget. */
  decode(c: BaseAudioContext, url: string, music = false): Promise<AudioBuffer> {
    const have = this.buffers.get(url);
    if (have) {
      if (music) this.touch(url);
      return Promise.resolve(have);
    }
    if (this.failed.has(url)) return Promise.reject(new Error(`given up: ${url}`));
    let p = this.decoding.get(url);
    if (!p) {
      p = this.prefetch(url)
        .then((bytes) =>
          // decodeAudioData detaches its argument: decode a copy, keep the bytes for a decode after an eviction
          c.decodeAudioData(bytes.slice(0)).catch((error: unknown) => {
            // only a file the browser cannot decode is given up (a fetch error is retried on the next request)
            this.failed.add(url);
            throw error;
          }),
        )
        .then(
          (b) => {
            this.decoding.delete(url);
            this.buffers.set(url, b);
            if (music) this.touch(url);
            return b;
          },
          (error: unknown) => {
            this.decoding.delete(url);
            throw error;
          },
        );
      this.decoding.set(url, p);
    }
    return p;
  }

  /** Decode every take of every effect, `parallel` at a time; resolves when all are settled. */
  async decodeAllSfx(c: BaseAudioContext, parallel = 4): Promise<void> {
    const queue = [...this.pack.sfx.values()].flatMap((s) => s.urls);
    const worker = async () => {
      for (let url = queue.shift(); url !== undefined && !this.closed; url = queue.shift()) await this.decode(c, url).catch(() => undefined);
    };
    await Promise.all(Array.from({ length: parallel }, worker));
  }

  /** Mark a music buffer as just used; let the least recently used go beyond the budget. */
  touch(url: string): void {
    const i = this.musicLru.indexOf(url);
    if (i >= 0) this.musicLru.splice(i, 1);
    this.musicLru.push(url);
    while (this.musicLru.length > MUSIC_RESIDENT) this.buffers.delete(this.musicLru.shift()!);
  }

  status(): BankStatus {
    const takes = [...this.pack.sfx.values()].flatMap((s) => s.urls);
    return {
      decodedSfx: takes.filter((u) => this.buffers.has(u)).length,
      sfxTakes: takes.length,
      decodedMusic: [...this.pack.music].filter(([, t]) => this.buffers.has(t.url)).map(([id]) => id),
      failed: [...this.failed],
    };
  }
}

async function defaultLoad(url: string): Promise<ArrayBuffer> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.arrayBuffer();
}
