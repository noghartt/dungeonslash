// Deterministic frame capture for the media tools (scripts/trailer.mjs): a virtual clock injected into the page
// before any of its code runs, so the game is stepped frame by frame instead of running against the wall clock.
//
//   await installVirtualTime(page, { audioSeconds: 90 });   // before page.goto
//   await page.goto(url); …wait for __ds.ready…
//   await startVirtualTime(page);                            // from here rAF, timers and performance.now are virtual
//   await stepFrames(page, 1, 1000 / 30);                    // advance 33.3 ms: due timers, then one rAF round
//
// While virtual time is on:
//  * `requestAnimationFrame` callbacks run only in `__vt.step(ms)`, with the virtual timestamp (the stage's
//    fixed-step loop then runs exactly ms / 16.7 updates per step);
//  * `setTimeout` / `setInterval` fire in `__vt.step` at their virtual due time (the audio director's delayed
//    layers stay on the picture they belong to);
//  * `performance.now()` returns the virtual time; CSS animations are paused and set to it;
//  * `AudioContext` is an OfflineAudioContext of `audioSeconds` whose `currentTime` is the virtual clock, so the
//    game's own engine schedules its sounds on the frames they belong to; `renderAudio(page, from, to)` renders
//    the whole session offline and returns a window of it.
// Nothing here touches the game's code: it only replaces browser clocks in the page that is being filmed.
import { writeFileSync } from 'node:fs';

/** Runs in the page before its scripts (page.evaluateOnNewDocument). */
function virtualTimeShim(opts) {
  const real = {
    raf: window.requestAnimationFrame.bind(window),
    caf: window.cancelAnimationFrame.bind(window),
    now: performance.now.bind(performance),
    setTimeout: window.setTimeout.bind(window),
    clearTimeout: window.clearTimeout.bind(window),
    setInterval: window.setInterval.bind(window),
    clearInterval: window.clearInterval.bind(window),
  };
  const vt = {
    on: false,
    now: 0,
    t0: 0,
    frames: 0,
    rafs: new Map(),
    timers: new Map(),
    nextId: 1 << 24,
    audio: null,
    audioZero: null,
    offlineRenders: 0,
    sampleRate: opts.sampleRate || 48000,
    audioSeconds: opts.audioSeconds || 0,
    errors: [],
    sounds: [],
  };
  window.__vt = vt;

  // Callbacks registered on the real clock that come due after the switch are handed to the virtual one (they run
  // inside the next `step`), so nothing of the page runs between two filmed frames.
  window.requestAnimationFrame = (cb) => {
    if (vt.on) {
      const id = vt.nextId++;
      vt.rafs.set(id, cb);
      return id;
    }
    const id = real.raf((ts) => (vt.on ? vt.rafs.set(id, cb) : cb(ts)));
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    if (!vt.rafs.delete(id)) real.caf(id);
  };
  performance.now = () => (vt.on ? vt.now : real.now());
  window.setTimeout = (fn, ms, ...args) => {
    if (vt.on) {
      const id = vt.nextId++;
      vt.timers.set(id, { due: vt.now + Math.max(0, Number(ms) || 0), fn, args, every: 0 });
      return id;
    }
    const id = real.setTimeout(() => (vt.on ? vt.timers.set(id, { due: vt.now, fn, args, every: 0 }) : typeof fn === 'function' && fn(...args)), ms);
    return id;
  };
  window.setInterval = (fn, ms, ...args) => {
    const every = Math.max(1, Number(ms) || 0);
    if (vt.on) {
      const id = vt.nextId++;
      vt.timers.set(id, { due: vt.now + every, fn, args, every });
      return id;
    }
    const id = real.setInterval(() => {
      if (!vt.on) return typeof fn === 'function' && fn(...args);
      real.clearInterval(id);
      vt.timers.set(id, { due: vt.now, fn, args, every });
    }, ms);
    return id;
  };
  window.clearTimeout = (id) => {
    vt.timers.delete(id);
    real.clearTimeout(id);
  };
  window.clearInterval = (id) => {
    vt.timers.delete(id);
    real.clearInterval(id);
  };

  // count offline renders (the audio engine prints its ranks and samples at init) to know when it is ready
  const OfflineCtx = window.OfflineAudioContext;
  if (OfflineCtx) {
    const render = OfflineCtx.prototype.startRendering;
    OfflineCtx.prototype.startRendering = function (...a) {
      if (this !== vt.audio) vt.offlineRenders++;
      return render.apply(this, a);
    };
  }
  if (OfflineCtx && vt.audioSeconds > 0) {
    // the game's "live" context: an offline one whose clock is the virtual clock
    class FilmedAudioContext extends OfflineCtx {
      constructor() {
        super({ numberOfChannels: 2, length: Math.ceil(vt.audioSeconds * vt.sampleRate), sampleRate: vt.sampleRate });
        vt.audio = this;
      }
      get currentTime() {
        return vt.audioZero === null ? 0 : Math.max(0, (vt.now - vt.audioZero) / 1000);
      }
      get state() {
        return 'running';
      }
      get baseLatency() {
        return 0;
      }
      get outputLatency() {
        return 0;
      }
      resume() {
        return Promise.resolve();
      }
      suspend() {
        return Promise.resolve();
      }
      close() {
        return Promise.resolve();
      }
      // every buffer that starts playing is logged (virtual ms, buffer length): the trailer finds its moments by ear
      createBufferSource() {
        const s = super.createBufferSource();
        const start = s.start.bind(s);
        s.start = (when = 0, ...rest) => {
          const b = s.buffer;
          if (b) vt.sounds.push({ ms: vt.now - vt.t0, frame: vt.frames, len: b.length, sr: b.sampleRate });
          return start(when, ...rest);
        };
        return s;
      }
    }
    window.AudioContext = FilmedAudioContext;
    window.webkitAudioContext = FilmedAudioContext;
  }

  vt.start = () => {
    if (vt.on) return vt.now;
    vt.now = Math.ceil(real.now());
    vt.t0 = vt.now;
    vt.on = true;
    if (vt.audioZero === null) vt.audioZero = vt.now;
    for (const a of document.getAnimations()) a.pause();
    return vt.now;
  };
  /** Resolves once the compositor has produced two real frames: a screenshot after it shows the latest canvas and DOM. */
  vt.presented = () => new Promise((r) => real.raf(() => real.raf(() => r())));
  vt.audioTime = () => (vt.audioZero === null ? 0 : (vt.now - vt.audioZero) / 1000);
  const run = (fn, args) => {
    try {
      if (typeof fn === 'function') fn(...args);
    } catch (e) {
      vt.errors.push(String(e && e.stack ? e.stack : e));
      console.error(e);
    }
  };
  /** Advance `ms`: fire due timers in order, then one round of animation frames at the new time. */
  vt.step = (ms) => {
    const end = vt.now + ms;
    for (let guard = 0; guard < 10000; guard++) {
      let id = -1;
      let next = null;
      for (const [k, t] of vt.timers) if (t.due <= end && (!next || t.due < next.due)) (id = k), (next = t);
      if (!next) break;
      vt.now = Math.max(vt.now, next.due);
      if (next.every) next.due += next.every;
      else vt.timers.delete(id);
      run(next.fn, next.args);
    }
    vt.now = end;
    const cbs = [...vt.rafs.values()];
    vt.rafs.clear();
    for (const cb of cbs) run(cb, [vt.now]);
    for (const a of document.getAnimations()) {
      if (a.playState !== 'paused') a.pause();
      a.currentTime = vt.now - vt.t0;
    }
    vt.frames++;
    return vt.now;
  };
}

/** Inject the virtual clock (call before page.goto). `audioSeconds` > 0 also films the game's audio. */
export async function installVirtualTime(page, { audioSeconds = 0, sampleRate = 48000 } = {}) {
  await page.evaluateOnNewDocument(virtualTimeShim, { audioSeconds, sampleRate });
}

/** Switch the page to virtual time (idempotent). Lets the pending real animation frame land in the virtual queue. */
export async function startVirtualTime(page) {
  await page.evaluate(() => window.__vt.start());
  // the stage's loop has one real rAF pending: let it fire once so its next request lands in the virtual queue
  await new Promise((r) => setTimeout(r, 120));
  await page.evaluate(() => window.__vt.step(1000 / 60));
}

/** Advance `n` frames of `ms` each (no screenshots). */
export async function stepFrames(page, n, ms = 1000 / 30) {
  return page.evaluate(
    (count, each) => {
      let t = 0;
      for (let i = 0; i < count; i++) t = window.__vt.step(each);
      return t;
    },
    n,
    ms,
  );
}

/**
 * Screenshot the page as it is after the last step: waits for the compositor to present it, then captures until two
 * captures in a row agree (headless Chrome now and then hands back a garbled, tiled frame; it never repeats).
 * Returns the number of captures it took.
 */
export async function shoot(page, path) {
  await page.evaluate(() => window.__vt.presented());
  // the viewport as it is: capturing "beyond" it resizes the page for the capture
  const grab = () => page.screenshot({ captureBeyondViewport: false });
  let last = await grab();
  let n = 1;
  for (; n < 6; n++) {
    // each capture from a freshly composited frame, so a garbled one is not simply captured twice
    await page.evaluate(() => window.__vt.presented());
    const next = await grab();
    if (Buffer.compare(next, last) === 0) break;
    last = next;
  }
  if (n >= 6) throw new Error(`shoot: no two captures of ${path} agree`);
  writeFileSync(path, last);
  return n + 1;
}

/** Wait for the audio engine to finish printing its ranks and samples (the offline-render count settles). */
export async function waitAudioReady(page, { quietMs = 900, timeoutMs = 60000, min = 30 } = {}) {
  const t0 = Date.now();
  let last = -1;
  let since = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const n = await page.evaluate(() => (window.__vt.audio ? window.__vt.offlineRenders : -1));
    if (n !== last) {
      last = n;
      since = Date.now();
    } else if (n >= min && Date.now() - since >= quietMs) return n;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`audio engine not ready after ${timeoutMs} ms (${last} offline renders)`);
}

/** The audio clock of the filmed context (seconds), to mark where a shot starts. */
export const audioNow = (page) => page.evaluate(() => window.__vt.audioTime());

/**
 * Render the filmed context (once per page) and return [from, to) seconds of it as interleaved stereo Float32.
 * Returns { sampleRate, channels: 2, data: Float32Array }.
 */
export async function renderAudio(page, windows) {
  const out = await page.evaluate(async (wins) => {
    const vt = window.__vt;
    if (!vt.audio) throw new Error('no filmed AudioContext (audio not initialised?)');
    vt.rendered ??= await vt.audio.startRendering();
    const b = vt.rendered;
    const res = [];
    for (const [from, to] of wins) {
      const a = Math.max(0, Math.round(from * b.sampleRate));
      const z = Math.min(b.length, Math.round(to * b.sampleRate));
      const n = Math.max(0, z - a);
      const inter = new Float32Array(n * 2);
      const l = b.getChannelData(0);
      const r = b.numberOfChannels > 1 ? b.getChannelData(1) : l;
      for (let i = 0; i < n; i++) {
        inter[2 * i] = l[a + i];
        inter[2 * i + 1] = r[a + i];
      }
      const bytes = new Uint8Array(inter.buffer);
      let s = '';
      for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      res.push(btoa(s));
    }
    return { sampleRate: b.sampleRate, res };
  }, windows);
  return out.res.map((b64) => ({ sampleRate: out.sampleRate, channels: 2, data: new Float32Array(new Uint8Array(Buffer.from(b64, 'base64')).buffer) }));
}
