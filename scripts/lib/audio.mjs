// Offline audio analysis (pure JS, no deps): level/loudness/clipping/DC/silence metrics, FFT spectrogram, PNG plots.
import { Canvas } from './image.mjs';
import { drawText, textWidth } from './font.mjs';

const db = (x) => (x > 1e-12 ? 20 * Math.log10(x) : -240);

/** Decode base64 of a little-endian Float32Array. */
export function f32FromBase64(b64) {
  const buf = Buffer.from(b64, 'base64');
  return new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
}

// ---- K-weighted loudness (ITU-R BS.1770, as in libebur128), approximate: mono/stereo channels weighted 1 ----------
function kWeightCoeffs(fs) {
  const f1 = 1681.974450955533, G = 3.999843853973347, Q1 = 0.7071752369554196;
  let K = Math.tan((Math.PI * f1) / fs);
  const Vh = 10 ** (G / 20), Vb = Vh ** 0.4996667741545416;
  let a0 = 1 + K / Q1 + K * K;
  const s1 = { b: [(Vh + (Vb * K) / Q1 + K * K) / a0, (2 * (K * K - Vh)) / a0, (Vh - (Vb * K) / Q1 + K * K) / a0], a: [(2 * (K * K - 1)) / a0, (1 - K / Q1 + K * K) / a0] };
  const f2 = 38.13547087602444, Q2 = 0.5003270373238773;
  K = Math.tan((Math.PI * f2) / fs);
  a0 = 1 + K / Q2 + K * K;
  const s2 = { b: [1, -2, 1], a: [(2 * (K * K - 1)) / a0, (1 - K / Q2 + K * K) / a0] };
  return [s1, s2];
}
function biquad(x, { b, a }) {
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = b[0] * x[i] + b[1] * x1 + b[2] * x2 - a[0] * y1 - a[1] * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}
/** Approximate integrated loudness in LUFS (gated 400 ms blocks). Returns -Infinity for silence. */
export function lufs(channels, fs) {
  const stages = kWeightCoeffs(fs);
  const filtered = channels.map((ch) => stages.reduce((sig, st) => biquad(sig, st), ch));
  const n = filtered[0].length;
  const block = Math.min(n, Math.round(0.4 * fs)), hop = Math.max(1, Math.round(0.1 * fs));
  const powers = [];
  for (let s = 0; s + block <= n; s += hop) {
    let sum = 0;
    for (const ch of filtered) { let e = 0; for (let i = s; i < s + block; i++) e += ch[i] * ch[i]; sum += e / block; }
    powers.push(sum);
  }
  const loud = (p) => -0.691 + 10 * Math.log10(p);
  const abs = powers.filter((p) => p > 0 && loud(p) > -70);
  if (!abs.length) return -Infinity;
  const rel = loud(abs.reduce((a, b) => a + b, 0) / abs.length) - 10;
  const gated = abs.filter((p) => loud(p) > rel);
  return gated.length ? loud(gated.reduce((a, b) => a + b, 0) / gated.length) : -Infinity;
}

/**
 * Measure a rendered buffer.
 * @param {Float32Array[]} channels  @param {number} sr  @param {{silenceDb?: number, clipLevel?: number}} [o]
 */
export function measure(channels, sr, { silenceDb = -60, clipLevel = 0.999 } = {}) {
  const n = channels[0].length;
  let peak = 0, sumSq = 0, nonFinite = 0, clipSamples = 0, clipRuns = 0;
  const dc = [];
  for (const ch of channels) {
    let sum = 0, run = 0;
    for (let i = 0; i < n; i++) {
      const v = ch[i];
      if (!Number.isFinite(v)) { nonFinite++; run = 0; continue; }
      const a = Math.abs(v);
      if (a > peak) peak = a;
      sumSq += v * v; sum += v;
      if (a >= clipLevel) {
        clipSamples++; run++;
        if (run === 2 || (run === 1 && a > 1)) clipRuns++;
      } else run = 0;
    }
    dc.push(sum / Math.max(1, n));
  }
  const rms = Math.sqrt(sumSq / Math.max(1, n * channels.length));
  // silent fraction over 50 ms windows (power averaged across channels)
  const win = Math.max(1, Math.round(0.05 * sr)), thr = 10 ** (silenceDb / 20);
  let silent = 0, windows = 0;
  for (let s = 0; s < n; s += win) {
    const e = Math.min(n, s + win);
    let p = 0;
    for (const ch of channels) for (let i = s; i < e; i++) p += ch[i] * ch[i];
    windows++;
    if (Math.sqrt(p / ((e - s) * channels.length)) < thr) silent++;
  }
  return {
    sampleRate: sr, channels: channels.length, samples: n, duration: n / sr,
    peak, peakDb: db(peak), rms, rmsDb: db(rms), lufs: lufs(channels, sr),
    dc, dcMax: Math.max(...dc.map(Math.abs)), silentFraction: windows ? silent / windows : 1,
    clipSamples, clipRuns, nonFinite,
  };
}

/**
 * Loop seam at time `t` (the barline where the loop wraps, inside ONE continuous render): the sample-to-sample step across
 * the barline relative to the local step (ratio), the absolute step (jump) and the level change over 100 ms either side.
 */
export function seamAt(channels, sr, t) {
  const n = channels[0].length;
  const k = Math.round(t * sr);
  if (k < 2 || k >= n - 1) throw new Error(`seamAt: ${t} s is outside the render`);
  const w = Math.max(8, Math.min(k - 1, n - k - 2, Math.round(0.02 * sr)));
  let jump = 0, stepRms = 0;
  for (const ch of channels) {
    let e = 0, cnt = 0;
    for (let i = k - w; i < k + w; i++) if (i !== k - 1) { e += (ch[i + 1] - ch[i]) ** 2; cnt++; }
    stepRms = Math.max(stepRms, Math.sqrt(e / cnt));
    jump = Math.max(jump, Math.abs(ch[k] - ch[k - 1]));
  }
  const lvl = (from, to) => { let p = 0; for (const ch of channels) for (let i = from; i < to; i++) p += ch[i] * ch[i]; return Math.sqrt(p / (Math.max(1, to - from) * channels.length)); };
  const w2 = Math.min(Math.round(0.1 * sr), k, n - k);
  return { at: t, jump, stepRms, ratio: jump / Math.max(stepRms, 1e-5), energyDb: db(lvl(k, k + w2)) - db(lvl(k - w2, k)) };
}

// ---- spectrogram -----------------------------------------------------------------------------------------------
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = i + k + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}

/** Log-frequency spectrogram: returns { frames, rows, db: Float32Array(frames*rows) (row 0 = lowest freq), fmin, fmax }. */
export function spectrogram(channels, sr, { columns = 1000, rows = 256, fmin = 40 } = {}) {
  const n = channels[0].length;
  const N = sr >= 44100 ? 2048 : 1024;
  const mono = new Float32Array(Math.max(n, N));
  for (const ch of channels) for (let i = 0; i < n; i++) mono[i] += ch[i] / channels.length;
  const hop = Math.max(N / 4, Math.floor((mono.length - N) / (columns - 1)));
  const frames = Math.floor((mono.length - N) / hop) + 1;
  const hann = new Float32Array(N).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)));
  const fmax = sr / 2;
  const mags = new Float32Array(frames * (N / 2));
  const re = new Float64Array(N), im = new Float64Array(N);
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < N; i++) { re[i] = mono[f * hop + i] * hann[i]; im[i] = 0; }
    fft(re, im);
    for (let k = 0; k < N / 2; k++) mags[f * (N / 2) + k] = Math.hypot(re[k], im[k]) / (N / 4);
  }
  const out = new Float32Array(frames * rows);
  const binHz = sr / N;
  for (let r = 0; r < rows; r++) {
    const f = fmin * (fmax / fmin) ** (r / (rows - 1));
    const pos = Math.min(N / 2 - 1.001, f / binHz), k0 = Math.floor(pos), t = pos - k0;
    // widen the band at high rows so a row never skips bins: take the max over the bins the row spans
    const fHi = fmin * (fmax / fmin) ** ((r + 1) / (rows - 1)), kHi = Math.min(N / 2 - 1, Math.ceil(fHi / binHz));
    for (let fr = 0; fr < frames; fr++) {
      const base = fr * (N / 2);
      let m = mags[base + k0] * (1 - t) + mags[base + k0 + 1] * t;
      for (let k = k0 + 1; k <= kHi; k++) m = Math.max(m, mags[base + k]);
      out[fr * rows + r] = db(m);
    }
  }
  return { frames, rows, db: out, fmin, fmax, hop, N };
}

const MAGMA = [[0, [0, 0, 4]], [0.2, [40, 17, 89]], [0.4, [114, 31, 129]], [0.6, [205, 63, 111]], [0.8, [253, 150, 105]], [1, [252, 253, 191]]];
function colormap(t) {
  t = Math.max(0, Math.min(1, t));
  for (let i = 1; i < MAGMA.length; i++) {
    if (t <= MAGMA[i][0]) {
      const [t0, c0] = MAGMA[i - 1], [t1, c1] = MAGMA[i], u = (t - t0) / (t1 - t0);
      return [0, 1, 2].map((k) => Math.round(c0[k] + (c1[k] - c0[k]) * u)).concat(255);
    }
  }
  return [252, 253, 191, 255];
}

/** Plot: header text, waveform (min/max + RMS envelope, clipped columns marked red) over a log-frequency spectrogram. */
export function renderPlot({ title, channels, sr, stats, range = 90 }) {
  const L = 40, W = 1000, WAVE = 150, SPEC = 256, TOP = 24, GAP = 6, BOT = 18;
  const cv = new Canvas(L + W + 8, TOP + WAVE + GAP + SPEC + BOT, [14, 14, 18, 255]);
  const n = channels[0].length;
  const head = `${title}  ${stats.duration.toFixed(2)}S  PEAK ${stats.peakDb.toFixed(1)}DB  RMS ${stats.rmsDb.toFixed(1)}DB  LUFS ${Number.isFinite(stats.lufs) ? stats.lufs.toFixed(1) : '-INF'}  ${sr}HZ`;
  drawText(cv, 4, 6, head, [230, 230, 235, 255], 2);
  // waveform
  const y0 = TOP, mid = y0 + WAVE / 2;
  cv.rect(L, y0, W, WAVE, [22, 22, 28, 255]);
  for (const lvl of [1, 0.5, -0.5, -1]) cv.hline(Math.round(mid - lvl * (WAVE / 2 - 1)), L, L + W - 1, lvl === 1 || lvl === -1 ? [70, 40, 40, 255] : [40, 40, 52, 255]);
  cv.hline(Math.round(mid), L, L + W - 1, [60, 60, 76, 255]);
  for (let x = 0; x < W; x++) {
    const s = Math.floor((x / W) * n), e = Math.max(s + 1, Math.floor(((x + 1) / W) * n));
    let lo = 0, hi = 0, sq = 0, cnt = 0, clip = false;
    for (const ch of channels) for (let i = s; i < e; i++) { const v = ch[i]; if (v < lo) lo = v; if (v > hi) hi = v; sq += v * v; cnt++; if (Math.abs(v) >= 0.999) clip = true; }
    const px = (v) => Math.round(mid - Math.max(-1, Math.min(1, v)) * (WAVE / 2 - 1));
    cv.vline(L + x, px(hi), px(lo), clip ? [255, 60, 60, 255] : [90, 150, 220, 255]);
    const r = Math.sqrt(sq / Math.max(1, cnt));
    cv.vline(L + x, px(r), px(-r), [200, 225, 255, 255]);
  }
  for (const [v, label] of [[1, '+1'], [0, '0'], [-1, '-1']]) drawText(cv, 4, Math.round(mid - v * (WAVE / 2 - 1)) - 2, label, [140, 140, 160, 255]);
  // spectrogram
  const sp = spectrogram(channels, sr, { columns: W, rows: SPEC });
  let ref = -240;
  for (let i = 0; i < sp.db.length; i++) if (sp.db[i] > ref) ref = sp.db[i];
  const sy = y0 + WAVE + GAP;
  for (let x = 0; x < W; x++) {
    const fr = Math.min(sp.frames - 1, Math.floor((x / W) * sp.frames));
    for (let r = 0; r < SPEC; r++) cv.set(L + x, sy + SPEC - 1 - r, colormap((sp.db[fr * sp.rows + r] - (ref - range)) / range));
  }
  for (const f of [100, 1000, 10000]) {
    if (f < sp.fmin || f > sp.fmax) continue;
    const r = Math.round((Math.log(f / sp.fmin) / Math.log(sp.fmax / sp.fmin)) * (SPEC - 1));
    const y = sy + SPEC - 1 - r;
    cv.hline(y, L, L + 4, [255, 255, 255, 255]);
    const label = f >= 1000 ? `${f / 1000}K` : `${f}`;
    drawText(cv, L - textWidth(label) - 3, y - 2, label, [200, 200, 210, 255]);
  }
  // time axis
  const dur = n / sr;
  const step = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60].find((s) => dur / s <= 12) ?? 60;
  for (let t = 0; t <= dur + 1e-9; t += step) {
    const x = L + Math.round((t / dur) * (W - 1));
    cv.vline(x, sy + SPEC, sy + SPEC + 3, [220, 220, 230, 255]);
    drawText(cv, x - 2, sy + SPEC + 6, `${+t.toFixed(2)}`, [200, 200, 210, 255]);
  }
  return cv;
}
