#!/usr/bin/env node
// Self-test of the verification tools: each tool must PASS good fixture input and CATCH bad input
// (blank canvas, off-palette pixels, silent/clipping audio, page errors, bad boundaries, failing scenarios).
// Fixture pages live in scripts/fixtures/pages (served statically); outputs go to artifacts/selftest/.
// Usage: pnpm tools:selftest
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { BOUNDARY_FIXTURES } from './fixtures/boundaries.mjs';
import { dirname, join, resolve } from 'node:path';
import { measure, seamAt } from './lib/audio.mjs';
import { prepareOutDir } from './lib/outdir.mjs';
import { Canvas, imageStats, scaleNearest } from './lib/image.mjs';
import { decodePng, encodePng } from './lib/png.mjs';
import { c, table } from './lib/report.mjs';
import { startStatic } from './lib/server.mjs';

const OUT = 'artifacts/selftest';
prepareOutDir(OUT);
const results = [];
for (const [variant, files] of Object.entries(BOUNDARY_FIXTURES)) {
  for (const [rel, text] of Object.entries(files)) {
    const f = join(OUT, 'boundaries', variant, rel);
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, text);
  }
}
const check = async (name, fn) => {
  try { await fn(); results.push({ name, ok: true }); } catch (e) { results.push({ name, ok: false, msg: e.message }); }
};
const must = (cond, msg) => { if (!cond) throw new Error(msg); };
const REPO = process.cwd();
const sh = (args, { cwd } = {}) => new Promise((done) => {
  const p = spawn(process.execPath, args, { cwd, env: { ...process.env, NO_COLOR: '1' } });
  let out = '';
  p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d));
  p.on('close', (code) => done({ code, out }));
});
const json = (p) => JSON.parse(readFileSync(p, 'utf8'));

// ---- libraries --------------------------------------------------------------------------------------------------
await check('lib/png: encode/decode round trip + scale + stats', () => {
  const cv = new Canvas(5, 4, [10, 20, 30, 255]);
  cv.set(1, 1, [200, 100, 50, 255]); cv.set(2, 2, [0, 0, 0, 0]);
  const back = decodePng(encodePng(5, 4, cv.data));
  must(back.width === 5 && back.height === 4 && Buffer.compare(back.data, cv.data) === 0, 'pixels differ after round trip');
  const up = scaleNearest(cv.data, 5, 4, 3);
  must(up.width === 15 && up.data[(3 * 15 + 3) * 4] === 200, 'scaleNearest wrong');
  const st = imageStats(cv.data);
  must(st.colors === 2 && st.transparent === 1, `stats: colors=${st.colors} transparent=${st.transparent}`);
});
await check('lib/audio: measure + seam on synthetic signals', () => {
  const sr = 8000, n = sr * 2;
  const sine = new Float32Array(n).map((_, i) => 0.5 * Math.sin((2 * Math.PI * 100 * i) / sr));
  const m = measure([sine, sine], sr);
  must(Math.abs(m.peakDb - -6.02) < 0.1 && Math.abs(m.rmsDb - -9.03) < 0.1, `peak/rms ${m.peakDb} ${m.rmsDb}`);
  const ref = new Float32Array(48000 * 3).map((_, i) => 0.5 * Math.sin((2 * Math.PI * 1000 * i) / 48000));
  const l = measure([ref, ref], 48000).lufs; // BS.1770: a mono 0 dBFS 1 kHz sine is -3.01 LUFS; stereo-identical, 0.5 amplitude => -6.0
  must(Math.abs(l - -6.0) < 0.3, `lufs of a 1 kHz 0.5-amplitude stereo sine should be ~ -6.0, got ${l}`);
  must(m.clipRuns === 0 && m.silentFraction === 0 && m.dcMax < 1e-3, 'clean sine flagged');
  const hot = sine.map((v) => Math.max(-1, Math.min(1, v * 4)));
  must(measure([hot], sr).clipRuns > 0, 'clipping not detected');
  must(measure([new Float32Array(n)], sr).silentFraction === 1, 'silence not detected');
  must(measure([sine.map((v) => v + 0.3)], sr).dcMax > 0.29, 'DC not detected');
  must(seamAt([sine], sr, 1).ratio < 3, 'continuous sine should have no seam');
  const cut = new Float32Array(n).map((_, i) => 0.5 * Math.sin((2 * Math.PI * 100 * (i < sr ? i : i + 17)) / sr));
  must(seamAt([cut], sr, 1).jump > 0.2, 'phase jump at the barline should be detected');
});

// ---- boundaries -------------------------------------------------------------------------------------------------
await check('check:boundaries passes the good fixture', async () => {
  const r = await sh(['scripts/check-boundaries.mjs', '--root', `${OUT}/boundaries/good`]);
  must(r.code === 0, r.out);
});
await check('check:boundaries catches every violation in the bad fixture', async () => {
  const r = await sh(['scripts/check-boundaries.mjs', '--root', `${OUT}/boundaries/bad`]);
  must(r.code === 1, 'expected exit 1');
  for (const rule of ['import', 'math-random', 'date-now', 'new-date', 'perf-now', 'document', 'window', 'storage', 'navigator', 'default-export']) must(r.out.includes(`: ${rule}:`), `rule ${rule} not reported`);
  must(!/engine\.ts:10:/.test(r.out), 'boundaries:allow pragma was ignored');
  must(/engine\.ts:13: import.*render/.test(r.out), "Vite root-absolute '/src/render/...' import not caught");
  must(/engine\.ts:14: document/.test(r.out) && /engine\.ts:15: math-random/.test(r.out), 'globalThis.* access not caught');
  must(/engine\.ts:1: import/.test(r.out), 'file:line missing');
});
await check('check:boundaries passes on the repository itself', async () => {
  const r = await sh(['scripts/check-boundaries.mjs']);
  must(r.code === 0, r.out);
});

// ---- browser tools against fixture pages ------------------------------------------------------------------------
const server = await startStatic('scripts/fixtures/pages');
const U = server.url;
const scen = ['--scenarios', 'scripts/fixtures/scenarios'];
try {
  await check('art:check passes a clean gallery', async () => {
    const r = await sh(['scripts/art-check.mjs', '--url', U, '--out', `${OUT}/art-good`, '--determinism']);
    must(r.code === 0, r.out);
    const rep = json(`${OUT}/art-good/report.json`);
    must(rep.summary.assets === 6 && rep.summary.errors === 0 && rep.summary.warnings === 0, JSON.stringify(rep.summary));
  });
  await check('art:check catches blank / size / single-colour / off-palette / dark / washed-out', async () => {
    const r = await sh(['scripts/art-check.mjs', '--url', U, '--page', '/gallery.html?variant=bad', '--out', `${OUT}/art-bad`]);
    must(r.code === 1, 'expected exit 1');
    const flags = Object.fromEntries(json(`${OUT}/art-bad/report.json`).assets.map((a) => [a.key, a.flags.map((f) => f.code)]));
    for (const [k, code] of [['bad/blank', 'blank'], ['bad/wrong_size', 'size-mismatch'], ['bad/mono', 'single-colour'], ['bad/off_palette', 'off-palette'], ['bad/all_black', 'all-black'], ['bad/washed_out', 'washed-out']]) must(flags[k]?.includes(code), `${k} should be flagged ${code}, got ${flags[k]}`);
    must(flags['good_a/thing_0'].length === 0, 'good asset flagged');
  });
  await check('art:check --allow downgrades a flag; --strict fails on warnings', async () => {
    const a = await sh(['scripts/art-check.mjs', '--url', U, '--page', '/gallery.html?variant=bad', '--out', `${OUT}/art-allow`, 'bad']);
    must(a.code === 1, 'blank is still an error');
    const g = await sh(['scripts/art-check.mjs', '--url', U, '--page', '/gallery.html?variant=bad', '--out', `${OUT}/art-strict`, '--allow', 'blank:bad/blank', '--allow', 'size-mismatch:bad/wrong_size']);
    must(g.code === 0, 'allowing both errors should pass:\n' + g.out);
    const s = await sh(['scripts/art-check.mjs', '--url', U, '--page', '/gallery.html?variant=bad', '--out', `${OUT}/art-strict`, '--allow', 'blank:bad/blank', '--allow', 'size-mismatch:bad/wrong_size', '--strict']);
    must(s.code === 1, '--strict should fail on warnings');
  });
  await check('art:check --determinism catches non-reproducible art', async () => {
    const r = await sh(['scripts/art-check.mjs', '--url', U, '--page', '/gallery.html?variant=flaky', '--out', `${OUT}/art-flaky`, '--determinism']);
    must(r.code === 1 && r.out.includes('non-deterministic'), r.out);
  });
  await check('art:check fails on a gallery page error', async () => {
    const r = await sh(['scripts/art-check.mjs', '--url', U, '--page', '/gallery.html?variant=crash', '--out', `${OUT}/art-crash`]);
    must(r.code === 1 && r.out.includes('fixture gallery exploded'), r.out);
  });
  await check('art:check rejects empty / malformed manifests (zero checks must not pass, even without --strict)', async () => {
    for (const v of ['empty', 'nopalette', 'emptygroup', 'badsize']) {
      const r = await sh(['scripts/art-check.mjs', '--url', U, '--page', `/gallery.html?variant=${v}`, '--out', `${OUT}/art-${v}`]);
      must(r.code === 1 && r.out.includes('malformed window.__gallery'), `variant ${v}: expected exit 1 + "malformed window.__gallery":\n${r.out}`);
    }
    const r = await sh(['scripts/art-check.mjs', '--url', U, '--out', `${OUT}/art-nogroup`, 'nope']);
    must(r.code === 1 && r.out.includes('unknown group'), 'unknown group selection must fail');
  });
  await check('audio:check rejects an empty jukebox', async () => {
    const r = await sh(['scripts/audio-check.mjs', '--url', U, '--page', '/jukebox.html?variant=empty', '--out', `${OUT}/audio-empty`]);
    must(r.code === 1 && r.out.includes('no tracks registered'), r.out);
    const u = await sh(['scripts/audio-check.mjs', '--url', U, '--out', `${OUT}/audio-unknown`, 'nope']);
    must(u.code === 1 && u.out.includes('unknown id'), 'unknown id selection must fail');
  });
  await check('tools never write into or delete a directory they do not own (temp project: --out src|.|..|scripts|/|sentinel)', async () => {
    // a throw-away "project" with files that must survive; tools run with it as cwd (never probe the real repository)
    const proj = resolve(`${OUT}/proj`);
    const files = { 'package.json': '{}', 'src/main.tsx': 'x', 'scripts/tool.mjs': 'y', 'report.json': 'precious', 'src/report.json': 'precious', 'scripts/report.json': 'precious', 'sentinel/keep.txt': 'precious' };
    for (const [f, text] of Object.entries(files)) { mkdirSync(dirname(join(proj, f)), { recursive: true }); writeFileSync(join(proj, f), text); }
    const T = (n) => join(REPO, 'scripts', n);
    const scenAbs = ['--scenarios', join(REPO, 'scripts/fixtures/scenarios')];
    const probes = [[T('art-check.mjs')], [T('audio-check.mjs')], [T('e2e.mjs'), ...scenAbs, 'flow']];
    for (const [tool, ...rest] of probes) {
      for (const out of ['sentinel', 'src', '.', '..', 'scripts', '/']) {
        const r = await sh([tool, '--url', U, '--out', out, ...rest], { cwd: proj });
        must(r.code !== 0 && /refusing/.test(r.out), `${tool} --out ${out} should refuse:\n${r.out}`);
      }
    }
    for (const [f, text] of Object.entries(files)) must(readFileSync(join(proj, f), 'utf8') === text, `${f} was modified`);
    must(!existsSync(join(proj, 'src/.ds-tool-output')) && !existsSync(join(proj, 'sentinel/.ds-tool-output')), 'marker written into a refused directory');
    // a group named '..' must not escape --out
    const esc = await sh([T('art-check.mjs'), '--url', U, '--page', '/gallery.html?variant=dots', '--out', 'out/art'], { cwd: proj });
    must(esc.code === 0, `dots variant should run:\n${esc.out}`);
    must(existsSync(join(proj, 'out/art/x/_sheet.png')), 'sheet of group ".." should land in out/art/x/');
    must(!existsSync(join(proj, 'out/_sheet.png')) && !existsSync(join(proj, '_sheet.png')), 'a dot-segment group escaped --out');
    must(readFileSync(join(proj, 'report.json'), 'utf8') === 'precious', 'report.json outside --out was overwritten');
    // an owned directory is reused and cleared; unrelated siblings of an e2e scenario survive
    const owned = `${OUT}/owned`;
    const a = await sh(['scripts/art-check.mjs', '--url', U, '--out', owned]);
    must(a.code === 0, a.out);
    writeFileSync(`${owned}/stale.txt`, 'x');
    const b = await sh(['scripts/art-check.mjs', '--url', U, '--out', owned]);
    must(b.code === 0 && !existsSync(`${owned}/stale.txt`), 'owned dir should be cleared on rerun');
    const e = `${OUT}/e2e-keep`;
    await sh(['scripts/e2e.mjs', '--url', U, ...scen, '--out', e, 'flow']);
    await sh(['scripts/e2e.mjs', '--url', U, ...scen, '--out', e, 'bad-assert']);
    must(existsSync(`${e}/flow/log.txt`) && existsSync(`${e}/bad-assert/log.txt`), 'e2e must only reset the scenario it runs');
  });
  await check('audio:check passes clean audio', async () => {
    const r = await sh(['scripts/audio-check.mjs', '--url', U, '--out', `${OUT}/audio-good`]);
    must(r.code === 0, r.out);
  });
  await check('audio:check catches silence / clipping / DC / loop seam', async () => {
    const r = await sh(['scripts/audio-check.mjs', '--url', U, '--page', '/jukebox.html?variant=bad', '--out', `${OUT}/audio-bad`]);
    must(r.code === 1, 'expected exit 1');
    const flags = Object.fromEntries(json(`${OUT}/audio-bad/report.json`).items.map((i) => [`${i.kind}/${i.id}`, i.flags.map((f) => f.code)]));
    for (const [k, code] of [['track/silent_track', 'silent'], ['track/clipping_track', 'clipping'], ['track/dc_track', 'dc-offset'], ['track/seam_track', 'seam-click'], ['sfx/silent_sfx', 'silent'], ['sfx/clipping_sfx', 'clipping']]) must(flags[k]?.includes(code), `${k} should be flagged ${code}, got ${flags[k]}`);
    must(flags['track/good_track'].length === 0 && flags['sfx/good_sfx'].length === 0, 'good items flagged');
  });
  await check('audio:check fails on a jukebox page error', async () => {
    const r = await sh(['scripts/audio-check.mjs', '--url', U, '--page', '/jukebox.html?variant=crash', '--out', `${OUT}/audio-crash`]);
    must(r.code === 1 && r.out.includes('fixture jukebox exploded'), r.out);
  });
  await check('smoke passes a clean page, fails on a page error', async () => {
    const ok = await sh(['scripts/smoke.mjs', '--url', U, '--out', `${OUT}/smoke`, '/app.html']);
    must(ok.code === 0, ok.out);
    const bad = await sh(['scripts/smoke.mjs', '--url', U, '--out', `${OUT}/smoke`, '/app.html?variant=crash']);
    must(bad.code === 1 && bad.out.includes('fixture app exploded'), bad.out);
  });
  await check('e2e: full flow scenario passes (type, click, drag, waitFor, screenshots)', async () => {
    const r = await sh(['scripts/e2e.mjs', '--url', U, ...scen, '--out', `${OUT}/e2e`, 'flow']);
    must(r.code === 0, r.out);
  });
  await check('e2e: drag works when the page must scroll so both ends fit on screen', async () => {
    const r = await sh(['scripts/e2e.mjs', '--url', U, ...scen, '--out', `${OUT}/e2e`, 'drag-scroll']);
    must(r.code === 0, r.out);
  });
  for (const [name, expect] of [
    ['bad-drag-far', 'cannot both be on screen'],
    ['bad-assert', 'assertState failed: seed is 99'], ['bad-timeout', 'not reached within'], ['bad-crash', 'fixture app exploded'],
    ['bad-console', 'fixture console error'], ['bad-hang', 'ready not true'], ['bad-blank', 'single flat colour'], ['bad-missing', 'not visible'],
  ]) {
    await check(`e2e: ${name} fails with a useful message`, async () => {
      const r = await sh(['scripts/e2e.mjs', '--url', U, ...scen, '--out', `${OUT}/e2e`, name]);
      must(r.code === 1 && r.out.includes(expect), `expected exit 1 and "${expect}":\n${r.out}`);
      must(readFileSync(`${OUT}/e2e/${name}/log.txt`, 'utf8').length > 0, 'log.txt missing');
      readFileSync(`${OUT}/e2e/${name}/dom.html`, 'utf8');
    });
  }
} finally {
  await server.close();
}

table(['check', 'result'], results.map((r) => [r.name, r.ok ? c.green('pass') : c.red('FAIL')]));
for (const r of results.filter((x) => !x.ok)) console.log(c.red(`\n${r.name}:\n${r.msg}`));
const bad = results.filter((r) => !r.ok).length;
console.log(bad ? c.red(`\ntools:selftest: ${bad} failed`) : c.green(`\ntools:selftest: all ${results.length} passed`));
process.exit(bad ? 1 : 0);
