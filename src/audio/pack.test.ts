import { describe, expect, it } from 'vitest';
import { SampleBank, MUSIC_RESIDENT } from './bank';
import { audioPackPath, buildAudioPack, discoverAudioPack, pickTake } from './pack';
import { random } from './synth';

const files = new Map([
  ['music/battle.ogg', '/a/battle-1.ogg'],
  ['music/title.ogg', '/a/title-1.ogg'],
  ['sfx/hit_flesh/1.ogg', '/a/hf1.ogg'],
  ['sfx/hit_flesh/2.ogg', '/a/hf2.ogg'],
  ['sfx/torch_crackle/1.ogg', '/a/tc1.ogg'],
]);
const index = {
  version: 1,
  music: {
    battle: { file: 'music/battle.ogg', loopStart: 4.21, gain: 0.8 },
    title: { file: 'music/title.ogg' },
    village: { file: 'music/village.ogg' },
    not_a_track: { file: 'music/battle.ogg' },
  },
  sfx: {
    hit_flesh: { files: ['sfx/hit_flesh/1.ogg', 'sfx/hit_flesh/2.ogg', 'sfx/hit_flesh/3.ogg'], gain: 1.0 },
    torch_crackle: { files: ['sfx/torch_crackle/1.ogg'], gain: 0.6, loop: true },
    coins: { files: [] },
    bogus: { files: ['sfx/hit_flesh/1.ogg'] },
  },
};

describe('the audio v2 index (docs/ASSETS_V2.md § Audio)', () => {
  it('reads the contract: tracks with loopStart and gain, effects with their takes, gain and loop', () => {
    const p = buildAudioPack(JSON.stringify(index), files);
    expect(p.music.get('battle')).toEqual({ path: 'music/battle.ogg', url: '/a/battle-1.ogg', loopStart: 4.21, gain: 0.8 });
    expect(p.music.get('title')).toMatchObject({ loopStart: 0, gain: 1 });
    expect(p.sfx.get('hit_flesh')).toEqual({ paths: ['sfx/hit_flesh/1.ogg', 'sfx/hit_flesh/2.ogg'], urls: ['/a/hf1.ogg', '/a/hf2.ogg'], gain: 1, loop: false });
    expect(p.sfx.get('torch_crackle')).toMatchObject({ gain: 0.6, loop: true });
  });

  it('every flaw costs only itself, with a problem: absent files, unknown ids, empty takes', () => {
    const p = buildAudioPack(JSON.stringify(index), files);
    expect([...p.music.keys()].sort()).toEqual(['battle', 'title']);
    expect([...p.sfx.keys()].sort()).toEqual(['hit_flesh', 'torch_crackle']);
    expect(p.problems).toEqual(
      expect.arrayContaining([
        'music.village: music/village.ogg is not in the pack',
        'music.not_a_track: not a track id',
        'sfx.hit_flesh[2]: sfx/hit_flesh/3.ogg is not in the pack',
        'sfx.coins: no files',
        'sfx.bogus: not an sfx id',
      ]),
    );
  });

  it('no audio.json is an empty pack without a problem; a broken one is an empty pack with one', () => {
    expect(buildAudioPack(undefined, files)).toMatchObject({ problems: [] });
    expect(buildAudioPack(undefined, files).music.size).toBe(0);
    const broken = buildAudioPack('{oops', files);
    expect(broken.sfx.size).toBe(0);
    expect(broken.problems[0]).toMatch(/not JSON/);
    expect(buildAudioPack('[1]', files).problems.length).toBeGreaterThan(0);
    // numbers are clamped, not trusted
    const wild = buildAudioPack(JSON.stringify({ version: 1, music: { battle: { file: 'music/battle.ogg', loopStart: -3, gain: 1e9 } } }), files);
    expect(wild.music.get('battle')).toMatchObject({ loopStart: 0, gain: 4 });
    expect(wild.problems).toEqual(
      expect.arrayContaining(['music.battle.loopStart: -3 is out of range, 0 used', 'music.battle.gain: 1000000000 is out of range, 4 used']),
    );
  });

  it('glob keys map to the paths the index writes', () => {
    expect(audioPackPath('/assets/v2/audio/sfx/hit_flesh/1.ogg')).toBe('sfx/hit_flesh/1.ogg');
    expect(audioPackPath('./music/x.ogg')).toBe('music/x.ogg');
  });

  it('the shipped pack (whatever is under assets/v2/audio) parses without throwing', () => {
    const p = discoverAudioPack();
    // the index and the files agree: nothing named that is absent, no unknown id, no number out of range
    expect(p.problems).toEqual([]);
    // every listed file resolved to a URL
    for (const t of p.music.values()) expect(t.url).toBeTruthy();
    for (const s of p.sfx.values()) expect(s.urls.length).toBeGreaterThan(0);
  });
});

describe('take choice', () => {
  it('random among the decoded takes, never the same take twice in a row when another is ready', () => {
    const r = random(7);
    let last: number | undefined;
    const seen = new Set<number>();
    for (let i = 0; i < 200; i++) {
      const t = pickTake([0, 1, 2], last, r())!;
      expect(t).not.toBe(last);
      seen.add(t);
      last = t;
    }
    expect([...seen].sort()).toEqual([0, 1, 2]);
    // a single take repeats; no take = synth
    expect(pickTake([1], 1, 0.5)).toBe(1);
    expect(pickTake([], 0, 0.5)).toBeUndefined();
    expect(pickTake([0, 2], 2, 0.999)).toBe(0);
  });
});

describe('the sample bank', () => {
  const fakeContext = () => {
    let decodes = 0;
    return {
      get decodes() {
        return decodes;
      },
      decodeAudioData: async (b: ArrayBuffer) => {
        decodes++;
        return { duration: b.byteLength, length: b.byteLength } as unknown as AudioBuffer;
      },
    } as unknown as BaseAudioContext & { decodes: number };
  };

  it('fetches once, decodes once, keeps effects and only the last few tracks; gives up a file it cannot decode', async () => {
    const fetched: string[] = [];
    const pack = buildAudioPack(JSON.stringify(index), files);
    const bank = new SampleBank(pack, async (url) => {
      fetched.push(url);
      // tc1: bytes the decoder rejects
      return new ArrayBuffer(url === '/a/tc1.ogg' ? 0 : 8);
    });
    const base = fakeContext();
    const c = {
      get decodes() {
        return base.decodes;
      },
      decodeAudioData: (b: ArrayBuffer) => (b.byteLength ? base.decodeAudioData(b) : Promise.reject(new Error('EncodingError'))),
    } as unknown as BaseAudioContext & { decodes: number };
    await bank.decodeAllSfx(c);
    expect(bank.status()).toMatchObject({ decodedSfx: 2, sfxTakes: 3, failed: ['/a/tc1.ogg'] });
    await bank.decode(c, '/a/hf1.ogg');
    expect(c.decodes).toBe(2);
    await expect(bank.decode(c, '/a/tc1.ogg')).rejects.toThrow();
    // given up: not fetched again
    expect(fetched.filter((u) => u === '/a/tc1.ogg')).toHaveLength(1);
    // music: a budget of MUSIC_RESIDENT decoded tracks, least recently used goes; its bytes are kept
    const urls = Array.from({ length: MUSIC_RESIDENT + 1 }, (_, i) => `/m/${i}.ogg`);
    for (const u of urls) await bank.decode(c, u, true);
    expect(bank.ready(urls[0]!)).toBeUndefined();
    expect(bank.ready(urls[MUSIC_RESIDENT]!)).toBeDefined();
    const before = fetched.length;
    await bank.decode(c, urls[0]!, true);
    expect(fetched.length).toBe(before);
    expect(bank.ready(urls[1]!)).toBeUndefined();
  });

  it('a fetch error is not a give-up: the bytes are dropped and the next request fetches again', async () => {
    let calls = 0;
    const bank = new SampleBank(buildAudioPack(JSON.stringify(index), files), async () => {
      if (++calls === 1) throw new Error('offline');
      return new ArrayBuffer(8);
    });
    const c = fakeContext();
    await expect(bank.decode(c, '/a/battle-1.ogg', true)).rejects.toThrow('offline');
    expect(bank.failed.size).toBe(0);
    await expect(bank.decode(c, '/a/battle-1.ogg', true)).resolves.toBeDefined();
    expect(calls).toBe(2);
    expect(bank.status().decodedMusic).toEqual(['battle']);
  });

  it('a closed (replaced) bank stops decoding its effects in the background', async () => {
    const bank = new SampleBank(buildAudioPack(JSON.stringify(index), files), async () => new ArrayBuffer(8));
    bank.close();
    await bank.decodeAllSfx(fakeContext());
    expect(bank.status().decodedSfx).toBe(0);
  });
});
