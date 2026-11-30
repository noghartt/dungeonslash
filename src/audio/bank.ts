// Audio v2 (ADR 0037): fetching and decoding the files of the pack, on demand and within a budget.
//
// * Compressed bytes are fetched once and kept (Opus: tens of kilobytes per effect, ~1–2 MB per track).
// * Effects are decoded after `audio.init()` (all of them, four at a time) and kept: a few MB in all.
// * Music is decoded on its first `playMusic`, and only the last MUSIC_RESIDENT tracks stay decoded (a 2-minute
//   stereo track is ~45 MB of float samples); a track let go is decoded again from its kept bytes.
// * A file that fails to fetch or decode is given up for the session: its id plays the synth (`failed`).
import type { AudioPack } from './pack';

export const MUSIC_RESIDENT = 3;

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
      p = this.load(url);
      this.bytes.set(url, p);
      p.catch(() => {
        this.failed.add(url);
      });
    }
    return p;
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
        // decodeAudioData detaches its argument: decode a copy, keep the bytes for a decode after an eviction
        .then((bytes) => c.decodeAudioData(bytes.slice(0)))
        .then(
          (b) => {
            this.decoding.delete(url);
            this.buffers.set(url, b);
            if (music) this.touch(url);
            return b;
          },
          (error: unknown) => {
            this.decoding.delete(url);
            this.failed.add(url);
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
      for (let url = queue.shift(); url !== undefined; url = queue.shift()) await this.decode(c, url).catch(() => undefined);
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
