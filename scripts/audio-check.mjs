#!/usr/bin/env node
// Audio checker: opens the jukebox, renders every track and SFX offline (OfflineAudioContext, in the page), measures them
// and writes a waveform + spectrogram PNG per item plus artifacts/audio/report.json.
//
// Usage: node scripts/audio-check.mjs [id ...]      track ids and/or sfx ids; default: everything
// Flags: --url <base>       use a running server (default: vite preview of dist/ - `pnpm build` first)
//        --page <path>      jukebox page (default /jukebox.html)        --out <dir>  (default artifacts/audio)
//        --seconds <n>      render length for tracks (default 20)        --intensity <0..1>  track intensity (default: page's)
//        --max-seconds <n>  cap for the loop render (default 180)       --no-seam  skip the loop-seam check
//        --full             render each track for introSeconds + loopSeconds + 0.5 s and measure that single render
//        --tracks | --sfx   only tracks / only SFX
//        --silence-db <dB>  silence threshold (default -60)               --max-clip <n>  allowed clipped runs (default 0)
//        --strict           warnings fail too
// Hard failures (exit 1): silence, clipping, NaN/Inf samples, wrong duration, render exception, page errors.
// Loop seam: needs window.__jukebox.loopSeconds[id] (length of the repeating region) and optionally introSeconds[id]
// (first-pass offset). One render of intro + loop + 0.5 s is made and the sample step / level across the barline at
// t = intro + loop is compared with the local step (the sequencer schedules continuously across wraps, so the seam is
// measured inside a single render, not between the start and end of a truncated capture).
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCli } from './lib/args.mjs';
import { f32FromBase64, measure, renderPlot, seamAt } from './lib/audio.mjs';
import { launchBrowser, waitForReady, watchPage } from './lib/browser.mjs';
import { prepareOutDir } from './lib/outdir.mjs';
import { writePng } from './lib/png.mjs';
import { c, fmt, pct, slug, table } from './lib/report.mjs';
import { resolveBase } from './lib/server.mjs';

const { values, positionals } = parseCli({
  url: { type: 'string', description: 'base URL of a running server' },
  page: { type: 'string', default: '/jukebox.html', description: 'jukebox page path' },
  out: { type: 'string', default: 'artifacts/audio', description: 'artifact folder' },
  seconds: { type: 'string', default: '20', description: 'track render length (s)' },
  intensity: { type: 'string', description: 'track intensity 0..1' },
  'max-seconds': { type: 'string', default: '180', description: 'cap for the seam render (s)' },
  full: { type: 'boolean', description: 'render tracks for intro + one full loop (+0.5 s) and measure that (also gives the seam)' },
  'no-seam': { type: 'boolean', description: 'skip loop seam check' },
  tracks: { type: 'boolean', description: 'only tracks' },
  sfx: { type: 'boolean', description: 'only sfx' },
  'silence-db': { type: 'string', default: '-60', description: 'silence threshold dBFS' },
  'max-clip': { type: 'string', default: '0', description: 'allowed clipped runs' },
  strict: { type: 'boolean', description: 'warnings fail too' },
}, process.argv.slice(2), 'Usage: audio-check.mjs [id ...]');

const seconds = Number(values.seconds);
const silenceDb = Number(values['silence-db']);
const maxClip = Number(values['max-clip']);
const maxSeam = Number(values['max-seconds']);

/** Render in the page; returns channel data as base64 Float32 per channel. */
const renderInPage = (page, kind, id, secs, intensity) => page.evaluate(async (k, i, s, inten) => {
  const j = window.__jukebox;
  const buf = k === 'track' ? (inten === undefined ? await j.renderTrack(i, s) : await j.renderTrack(i, s, inten)) : await j.renderSfx(i);
  const enc = (f32) => {
    const u8 = new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength);
    let str = '';
    for (let o = 0; o < u8.length; o += 0x8000) str += String.fromCharCode.apply(null, u8.subarray(o, o + 0x8000));
    return btoa(str);
  };
  return { sampleRate: buf.sampleRate, length: buf.length, channels: Array.from({ length: buf.numberOfChannels }, (_, c) => enc(buf.getChannelData(c))) };
}, kind, id, secs, intensity);

let base, browser;
const report = { url: null, page: values.page, seconds, items: [], pageErrors: [], summary: {} };
let hardFail = false;
let outReady = false; // report.json is only written into a directory that prepareOutDir accepted
try {
  prepareOutDir(values.out); // first: a refused --out must stop everything before any file is written
  outReady = true;
  base = await resolveBase(values.url, process.cwd());
  report.url = base.url;
  browser = await launchBrowser();
  const page = await browser.newPage();
  const sink = watchPage(page);
  await page.goto(base.url + values.page, { waitUntil: 'load' });
  await waitForReady(page, '__jukebox', 20000);
  const manifest = await page.evaluate(() => ({ tracks: [...window.__jukebox.tracks], sfx: [...window.__jukebox.sfx], loops: window.__jukebox.loopSeconds ?? {}, intros: window.__jukebox.introSeconds ?? {} }));
  const ids = (a) => Array.isArray(a) && a.every((x) => typeof x === 'string' && x);
  const bad = (m) => { throw new Error(`malformed window.__jukebox: ${m}`); };
  if (!ids(manifest.tracks) || !ids(manifest.sfx)) bad('`tracks` and `sfx` must be arrays of id strings');
  if (new Set([...manifest.tracks, ...manifest.sfx]).size !== manifest.tracks.length + manifest.sfx.length) bad('duplicate ids');
  if (manifest.tracks.length === 0 && !values.sfx) bad('no tracks registered');
  if (manifest.sfx.length === 0 && !values.tracks) bad('no sfx registered');
  for (const [k, v] of [...Object.entries(manifest.loops), ...Object.entries(manifest.intros)]) if (typeof v !== 'number' || !(v >= 0)) bad(`loopSeconds/introSeconds["${k}"] must be a number >= 0`);
  const all = [...manifest.tracks.map((id) => ({ kind: 'track', id })), ...manifest.sfx.map((id) => ({ kind: 'sfx', id }))];
  const unknown = positionals.filter((p) => !all.some((a) => a.id === p));
  if (unknown.length) throw new Error(`unknown id(s): ${unknown.join(', ')}. Tracks: ${manifest.tracks.join(', ')}. SFX: ${manifest.sfx.join(', ')}`);
  let items = positionals.length ? all.filter((a) => positionals.includes(a.id)) : all;
  if (values.tracks) items = items.filter((a) => a.kind === 'track');
  if (values.sfx) items = items.filter((a) => a.kind === 'sfx');
  if (!items.length) throw new Error('nothing to check (jukebox lists no tracks/sfx?)');
  const intensity = values.intensity === undefined ? undefined : Number(values.intensity);

  for (const { kind, id } of items) {
    const item = { kind, id, flags: [] };
    const flag = (level, code, msg) => item.flags.push({ level, code, msg });
    const t0 = Date.now();
    try {
      const loop = manifest.loops[id], intro = manifest.intros[id] ?? 0;
      const seamLen = loop ? Math.min(intro + loop + 0.5, maxSeam) : 0;
      const want = kind === 'track' ? (values.full && loop ? seamLen : seconds) : undefined;
      const r = await renderInPage(page, kind, id, want, intensity);
      const channels = r.channels.map(f32FromBase64);
      Object.assign(item, measure(channels, r.sampleRate, { silenceDb }));
      item.renderMs = Date.now() - t0;
      if (!item.samples) flag('error', 'empty', 'rendered buffer has zero length');
      if (item.nonFinite) flag('error', 'nan', `${item.nonFinite} NaN/Infinity samples`);
      if (item.peakDb < silenceDb || item.silentFraction >= 0.98) flag('error', 'silent', `silent: peak ${fmt(item.peakDb)} dBFS, ${pct(item.silentFraction, 0)} of 50 ms windows below ${silenceDb} dB`);
      if (item.clipRuns > maxClip) flag('error', 'clipping', `${item.clipRuns} clipped runs (${item.clipSamples} samples >= 0.999), peak ${item.peak.toFixed(3)}`);
      if (want !== undefined && Math.abs(item.duration - want) > Math.max(0.02, want * 0.01)) flag('error', 'duration', `rendered ${fmt(item.duration, 2)} s, asked for ${want} s`);
      if (kind === 'sfx' && item.duration > 15) flag('warn', 'long-sfx', `SFX lasts ${fmt(item.duration, 1)} s`);
      if (item.dcMax > 0.02) flag('warn', 'dc-offset', `DC offset ${item.dcMax.toFixed(3)}`);
      if (kind === 'track' && Number.isFinite(item.lufs) && item.lufs < -40) flag('warn', 'too-quiet', `${fmt(item.lufs)} LUFS`);
      if (Number.isFinite(item.lufs) && item.lufs > -8 && kind === 'track') flag('warn', 'too-loud', `${fmt(item.lufs)} LUFS`);
      if (kind === 'sfx' && item.peakDb < -30 && item.peakDb >= silenceDb) flag('warn', 'too-quiet', `peak only ${fmt(item.peakDb)} dBFS`);
      if (kind === 'track' && item.silentFraction > 0.5 && item.silentFraction < 0.98) flag('warn', 'mostly-silent', `${pct(item.silentFraction, 0)} of the track is silent`);
      if (item.samples) {
        const plot = renderPlot({ title: `${kind}/${id}`, channels, sr: r.sampleRate, stats: item });
        const file = join(values.out, kind === 'track' ? 'tracks' : 'sfx', `${slug(id)}.png`);
        writePng(file, plot.width, plot.height, plot.data);
        item.plot = file;
      }
      if (kind === 'track' && loop && !values['no-seam'] && item.samples && !item.flags.some((f) => f.code === 'silent')) {
        const at = intro + loop;
        if (seamLen < at + 0.5) flag('warn', 'seam-partial', `intro+loop is ${fmt(at, 1)} s but --max-seconds caps the render at ${maxSeam} s: seam not measured (raise --max-seconds)`);
        else {
          const rs = seamLen === want ? r : await renderInPage(page, kind, id, seamLen, intensity);
          item.seam = { loopSeconds: loop, introSeconds: intro, renderedSeconds: seamLen, ...seamAt(rs.channels.map(f32FromBase64), rs.sampleRate, at) };
          if (item.seam.jump > Math.max(0.05, 8 * item.seam.stepRms)) flag('warn', 'seam-click', `step ${item.seam.jump.toFixed(3)} across the barline at ${fmt(at, 2)} s (${item.seam.ratio.toFixed(0)}x the local step)`);
          if (Math.abs(item.seam.energyDb) > 12) flag('warn', 'seam-level', `level jumps ${fmt(item.seam.energyDb)} dB across the barline at ${fmt(at, 2)} s`);
        }
      }
    } catch (e) {
      flag('error', 'render', `render failed: ${String(e.message).split('\n')[0]}`);
    }
    report.items.push(item);
  }
  report.pageErrors.push(...sink.errors);
  await page.close();
} catch (e) {
  console.error(c.red(`audio-check: ${e.message}`));
  report.fatal = e.message;
  hardFail = true;
} finally {
  await browser?.close();
  await base?.close();
}

// loudness balance across tracks
const tl = report.items.filter((i) => i.kind === 'track' && Number.isFinite(i.lufs)).map((i) => i.lufs);
if (tl.length > 1 && Math.max(...tl) - Math.min(...tl) > 8) {
  report.balance = `track loudness spread ${fmt(Math.max(...tl) - Math.min(...tl))} LU (min ${fmt(Math.min(...tl))}, max ${fmt(Math.max(...tl))} LUFS)`;
}

const lvl = (it) => (it.flags.some((f) => f.level === 'error') ? 'error' : it.flags.some((f) => f.level === 'warn') ? 'warn' : 'ok');
if (report.items.length) {
  table(['item', 'dur s', 'peak dB', 'rms dB', 'LUFS', 'dc', 'silent', 'clip', 'seam', 'flags'], report.items.map((i) => [
    `${i.kind}/${i.id}`, fmt(i.duration ?? NaN, 2), fmt(i.peakDb ?? NaN), fmt(i.rmsDb ?? NaN), Number.isFinite(i.lufs) ? fmt(i.lufs) : '-inf',
    (i.dcMax ?? NaN).toFixed(3), pct(i.silentFraction ?? NaN, 0), i.clipRuns ?? '-', i.seam ? i.seam.jump.toFixed(3) : '-',
    i.flags.length ? i.flags.map((f) => (f.level === 'error' ? c.red : c.yellow)(f.code)).join(' ') : c.green('ok'),
  ]));
  console.log('');
  for (const i of report.items) for (const f of i.flags) console.log(`${f.level === 'error' ? c.red('ERROR') : c.yellow('warn ')} ${i.kind}/${i.id}: [${f.code}] ${f.msg}`);
}
if (report.balance) console.log(c.yellow(`warn  balance: ${report.balance}`));
for (const e of [...new Set(report.pageErrors)]) console.log(c.red(`page error: ${e}`));

const errors = report.items.filter((i) => lvl(i) === 'error').length;
const warnings = report.items.filter((i) => lvl(i) === 'warn').length + (report.balance ? 1 : 0);
report.summary = { items: report.items.length, errors, warnings, pageErrors: report.pageErrors.length };
if (outReady) writeFileSync(join(values.out, 'report.json'), JSON.stringify(report, (k, v) => (typeof v === 'number' && !Number.isFinite(v) ? String(v) : v), 2));
const fail = hardFail || errors > 0 || report.pageErrors.length > 0 || (values.strict && warnings > 0);
console.log(`\naudio:check ${fail ? c.red('FAILED') : c.green('ok')}: ${report.items.length} items, ${errors} with errors, ${warnings} warnings, ${report.pageErrors.length} page errors -> ${values.out}/ (report.json, tracks/*.png, sfx/*.png)`);
process.exit(fail ? 1 : 0);
