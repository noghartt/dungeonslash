// The v2 music and effect logic of index.ts (ADR 0037) against a fake AudioContext: decodes resolve when the test
// says so, timers and the audio clock are fake. What the browser e2e (scripts/scenarios/audio-v2.mjs) cannot
// time: a stale decode after a track change, Stop during a decode, a timeout and then a late decode, a switch
// during a fade, the two-transport bound, disposal, the set switch while booting, the synth left alone on a
// fallback, and a browser that cannot decode Ogg Opus.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildAudioPack } from './pack';

vi.mock('./rank-bank', () => ({ prepareRanks: () => ranks.promise, voice: () => undefined }));
vi.mock('./foley', () => ({ sample: async () => ({ duration: 0.2, length: 6400 }) }));
vi.mock('./effect-rack', () => ({ strike: () => undefined }));
vi.mock('./score', () => ({ events: () => [] }));

let ranks: { promise: Promise<void>; resolve: () => void };
const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => (resolve = r));
  return { promise, resolve };
};

// --- a fake WebAudio context --------------------------------------------------------------------------------
type Fake = Record<string, unknown> & { connected: boolean; started?: boolean; stopped?: boolean };
const param = () => ({
  value: 0,
  setValueAtTime: () => undefined,
  linearRampToValueAtTime: () => undefined,
  setTargetAtTime: () => undefined,
  cancelScheduledValues: () => undefined,
  cancelAndHoldAtTime: () => undefined,
});
const sources: Fake[] = [];
const filters: Fake[] = [];
let ctx: FakeContext | undefined;
function node(extra: Record<string, unknown> = {}): Fake {
  const n: Fake = {
    context: ctx,
    connected: true,
    connect: () => undefined,
    disconnect: () => {
      n.connected = false;
    },
    gain: param(),
    frequency: param(),
    Q: param(),
    threshold: param(),
    knee: param(),
    ratio: param(),
    attack: param(),
    release: param(),
    pan: param(),
    ...extra,
  };
  return n;
}
const text = (b: ArrayBuffer) => new TextDecoder().decode(b);
/** decodes waiting for the test: url → settle */
const decodes = new Map<string, { resolve: () => void; reject: () => void }>();
let probeOk = true,
  autoDecode: (url: string) => boolean = (url) => url.includes('/sfx/');
const fetched: string[] = [];
const buffer = (duration: number) => ({ duration, length: Math.round(duration * 48000), sampleRate: 48000, numberOfChannels: 2 });

class FakeContext {
  t0 = Date.now();
  state = 'suspended';
  constructor() {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    ctx = this;
  }
  sampleRate = 48000;
  destination = node();
  get currentTime() {
    return (Date.now() - this.t0) / 1000;
  }
  addEventListener() {}
  removeEventListener() {}
  resume() {
    this.state = 'running';
    return Promise.resolve();
  }
  suspend() {
    this.state = 'suspended';
    return Promise.resolve();
  }
  close() {
    this.state = 'closed';
    return Promise.resolve();
  }
  createGain = () => node();
  createAnalyser = () => node();
  createDynamicsCompressor = () => node();
  createConvolver = () => node();
  createStereoPanner = () => node();
  createBiquadFilter = () => {
    const f = node();
    filters.push(f);
    return f;
  };
  createBuffer = (ch: number, length: number) => ({ length, duration: length / 48000, getChannelData: () => new Float32Array(length), numberOfChannels: ch });
  createBufferSource = () => {
    const s: Fake = node({
      start: () => {
        s.started = true;
      },
      stop: () => {
        s.stopped = true;
      },
    });
    sources.push(s);
    return s;
  };
  decodeAudioData(b: ArrayBuffer) {
    const what = text(b);
    if (what.startsWith('OggS')) return probeOk ? Promise.resolve(buffer(0.05)) : Promise.reject(new Error('EncodingError'));
    if (autoDecode(what)) return Promise.resolve(buffer(0.3));
    return new Promise((resolve, reject) => {
      decodes.set(what, { resolve: () => resolve(buffer(6)), reject: () => reject(new Error('EncodingError')) });
    });
  }
}

const pack = () =>
  buildAudioPack(
    JSON.stringify({
      version: 1,
      music: { battle: { file: 'music/battle.ogg', loopStart: 1 }, title: { file: 'music/title.ogg' } },
      sfx: { hit_flesh: { files: ['sfx/hit_flesh/1.ogg', 'sfx/hit_flesh/2.ogg'] } },
    }),
    new Map([
      ['music/battle.ogg', '/m/battle.ogg'],
      ['music/title.ogg', '/m/title.ogg'],
      ['sfx/hit_flesh/1.ogg', '/sfx/hf1.ogg'],
      ['sfx/hit_flesh/2.ogg', '/sfx/hf2.ogg'],
    ]),
  );

const flush = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};
type Engine = typeof import('./index');
async function engine(opts: { set?: 'legacy' | 'v2'; init?: boolean } = {}): Promise<Engine> {
  const e = await import('./index');
  e.setAudioPack(pack());
  if (opts.set) e.audio.setSoundSet(opts.set);
  if (opts.init !== false) {
    ranks.resolve();
    await e.audio.init();
    await flush();
  }
  return e;
}
const live = (s: Fake) => s.started && !s.stopped;

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
  ranks = deferred();
  sources.length = 0;
  filters.length = 0;
  decodes.clear();
  fetched.length = 0;
  probeOk = true;
  autoDecode = (url) => url.includes('/sfx/');
  vi.stubGlobal('AudioContext', FakeContext);
  vi.stubGlobal('document', { hidden: false });
  vi.stubGlobal('fetch', async (url: string) => {
    fetched.push(url);
    return { ok: true, arrayBuffer: async () => new TextEncoder().encode(url).buffer };
  });
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('audio v2 music in the engine (fake context)', () => {
  it('a decode that lands after the player moved on to another track is dropped', async () => {
    const e = await engine();
    e.audio.playMusic('battle');
    await flush();
    e.audio.playMusic('title');
    await flush();
    decodes.get('/m/battle.ogg')!.resolve();
    await flush();
    expect(e.audioV2Status()).toMatchObject({ playing: null, waiting: 'title' });
    expect(sources.filter(live)).toHaveLength(0);
    decodes.get('/m/title.ogg')!.resolve();
    await flush();
    expect(e.audioV2Status()).toMatchObject({ playing: { id: 'title', source: 'v2' }, waiting: null, transports: 1 });
    expect(sources.filter(live)).toHaveLength(1);
  });

  it('Stop during a decode: nothing starts when it lands', async () => {
    const e = await engine();
    e.audio.playMusic('battle');
    await flush();
    e.audio.stopMusic();
    decodes.get('/m/battle.ogg')!.resolve();
    await flush();
    await vi.advanceTimersByTimeAsync(e.DECODE_GRACE_MS + 100);
    expect(e.audioV2Status()).toMatchObject({ playing: null, waiting: null, transports: 0 });
    expect(sources.filter(live)).toHaveLength(0);
  });

  it('a decode slower than the grace: that play is the synth; the late decode does not cut in; the next play is the file', async () => {
    const e = await engine();
    e.audio.playMusic('battle');
    await vi.advanceTimersByTimeAsync(e.DECODE_GRACE_MS + 10);
    expect(e.audioV2Status()).toMatchObject({ playing: { id: 'battle', source: 'synth' }, last: { music: { fallback: 'timeout' } } });
    decodes.get('/m/battle.ogg')!.resolve();
    await flush();
    expect(e.audioV2Status()).toMatchObject({ playing: { id: 'battle', source: 'synth' }, decodedMusic: ['battle'] });
    expect(sources.filter(live)).toHaveLength(0);
    e.audio.playMusic('title');
    await flush();
    decodes.get('/m/title.ogg')!.resolve();
    await flush();
    e.audio.playMusic('battle');
    expect(e.audioV2Status()).toMatchObject({ playing: { id: 'battle', source: 'v2' } });
  });

  it('switching during a fade keeps at most two transports, and a retired file is stopped and disconnected', async () => {
    autoDecode = () => true;
    const e = await engine();
    e.audio.playMusic('title', { fadeMs: 2000 });
    await flush();
    await vi.advanceTimersByTimeAsync(500);
    e.audio.playMusic('battle', { fadeMs: 2000 });
    await flush();
    expect(e.audioV2Status().transports).toBe(2);
    await vi.advanceTimersByTimeAsync(300);
    // a third switch mid-fade: the oldest goes at once
    e.audio.playMusic('village', { fadeMs: 2000 });
    expect(e.audioV2Status()).toMatchObject({ transports: 2, playing: { id: 'village', source: 'synth' } });
    e.audio.playMusic('title', { fadeMs: 2000 });
    await flush();
    expect(e.audioV2Status().transports).toBeLessThanOrEqual(2);
    await vi.advanceTimersByTimeAsync(5000);
    expect(e.audioV2Status()).toMatchObject({ transports: 1, playing: { id: 'title', source: 'v2' } });
    // every file transport but the one playing was stopped, and its filter disconnected
    const [first, second, third] = sources;
    for (const s of [first!, second!]) expect(s.stopped && !s.connected).toBe(true);
    expect(live(third!)).toBe(true);
    // (filters[0] is the master highpass of the mixer)
    expect(filters.slice(1, 3).every((f) => !f.connected)).toBe(true);
    expect(filters[3]!.connected).toBe(true);
  });

  it('the intensity lowpass sweeps from ≈6 kHz to open, open from 0.5', async () => {
    const e = await engine();
    expect(e.toneCutoff(0)).toBeCloseTo(6000);
    expect(e.toneCutoff(0.25)).toBeGreaterThan(6000);
    expect(e.toneCutoff(0.25)).toBeLessThan(20000);
    expect(e.toneCutoff(0.5)).toBeCloseTo(20000);
    expect(e.toneCutoff(1)).toBeCloseTo(20000);
  });

  it('a set switch onto a file that times out or fails leaves the synth version playing (no restart)', async () => {
    for (const how of ['timeout', 'failed'] as const) {
      vi.resetModules();
      decodes.clear();
      const e = await engine({ set: 'legacy' });
      e.audio.playMusic('battle');
      expect(e.audioV2Status()).toMatchObject({ playing: { id: 'battle', source: 'synth' }, transports: 1 });
      e.audio.setSoundSet('v2');
      await flush();
      expect(e.audioV2Status().waiting).toBe('battle');
      if (how === 'timeout') await vi.advanceTimersByTimeAsync(e.DECODE_GRACE_MS + 10);
      else decodes.get('/m/battle.ogg')!.reject();
      await flush();
      const s = e.audioV2Status();
      expect(s, how).toMatchObject({ playing: { id: 'battle', source: 'synth' }, waiting: null, transports: 1 });
      // the synth transport was not restarted: the last music play is still the first one, without a fallback
      expect(s.last.music, how).toEqual({ id: 'battle', source: 'synth' });
    }
  });

  it('switching to v2 while init() is still booting decodes the effects (M2)', async () => {
    const e = await engine({ set: 'legacy', init: false });
    const booting = e.audio.init();
    await flush();
    expect(fetched).toEqual([]);
    e.audio.setSoundSet('v2');
    await flush();
    expect(fetched.sort()).toEqual(['/sfx/hf1.ogg', '/sfx/hf2.ogg']);
    ranks.resolve();
    await booting;
    await flush();
    expect(e.audioV2Status()).toMatchObject({ decodedSfx: 2, sfxTakes: 2 });
    e.audio.sfx('hit_flesh');
    expect(e.audioV2Status().last.sfx).toMatchObject({ id: 'hit_flesh', source: 'v2' });
  });

  it('a browser that cannot decode Ogg Opus: the v2 set plays the synth and downloads nothing (M1)', async () => {
    probeOk = false;
    const e = await import('./index');
    e.setAudioPack(pack());
    e.audio.playMusic('title');
    ranks.resolve();
    await e.audio.init();
    await flush();
    expect(await e.audio.v2Supported()).toBe(false);
    expect(e.audioV2Status()).toMatchObject({ set: 'v2', v2Supported: false, v2Unsupported: true, playing: { id: 'title', source: 'synth' } });
    e.audio.sfx('hit_flesh');
    expect(e.audioV2Status().last.sfx).toEqual({ id: 'hit_flesh', source: 'synth' });
    e.audio.playMusic('battle');
    e.audio.setSoundSet('legacy');
    e.audio.setSoundSet('v2');
    await vi.advanceTimersByTimeAsync(3000);
    expect(fetched).toEqual([]);
    expect(await e.auditionSeam('battle')).toBeNull();
  });

  it('the seam audition does not play when Stop came during its decode', async () => {
    const e = await engine();
    const seam = e.auditionSeam('battle');
    await flush();
    e.audio.stopMusic();
    decodes.get('/m/battle.ogg')!.resolve();
    expect(await seam).toBeNull();
    expect(e.audioV2Status()).toMatchObject({ playing: null, transports: 0 });
  });

  it('a new pack cancels a track waiting on the old bank’s decode and asks the new bank', async () => {
    const e = await engine();
    e.audio.playMusic('battle');
    await flush();
    const old = decodes.get('/m/battle.ogg')!;
    decodes.clear();
    e.setAudioPack(
      buildAudioPack(JSON.stringify({ version: 1, music: { battle: { file: 'music/battle.ogg' } } }), new Map([['music/battle.ogg', '/m/battle-new.ogg']])),
    );
    await flush();
    old.resolve();
    await flush();
    expect(e.audioV2Status()).toMatchObject({ playing: null, waiting: 'battle' });
    decodes.get('/m/battle-new.ogg')!.resolve();
    await flush();
    expect(e.audioV2Status()).toMatchObject({ playing: { id: 'battle', source: 'v2' }, transports: 1 });
  });
});
