#!/usr/bin/env node
// End-to-end scenario runner. Scenarios live in scripts/scenarios/*.mjs (see scripts/scenarios/README.md).
//
// Usage: node scripts/e2e.mjs [scenario ...]    names (file stem) or paths; default: all in scripts/scenarios
// Flags: --url <base>  use a running server (e.g. pnpm dev) instead of vite preview of dist/
//        --scenarios <dir>  scenario folder (default scripts/scenarios)   --out <dir>  (default artifacts/e2e)
//        --headed  show the browser   --list  list scenarios   --timeout <ms>  per-scenario cap (default 60000)
//        Scenarios exporting `slow = true` (minutes long) are skipped by default; run them by name, with --slow (all) or --only-slow.
//        A scenario exporting `device` (a preset name of scripts/lib/devices.mjs or { width, height, deviceScaleFactor, isMobile,
//        hasTouch, isLandscape, userAgent?, safeArea? }) runs as that phone / tablet: touch emulation, mobile user agent, safe area.
// Artifacts: <out>/<scenario>/NN-*.png, log.txt, console.txt, state.json; on failure also failure.png and dom.html.
import { existsSync, readdirSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCli } from './lib/args.mjs';
import { launchBrowser, watchPage } from './lib/browser.mjs';
import { applyDevice, resolveDevice } from './lib/devices.mjs';
import { Driver } from './lib/driver.mjs';
import { ensureOutDir, resetChild } from './lib/outdir.mjs';
import { c, slug, table } from './lib/report.mjs';
import { resolveBase } from './lib/server.mjs';

const { values, positionals } = parseCli({
  url: { type: 'string', description: 'base URL of a running server (default: vite preview of dist/)' },
  scenarios: { type: 'string', default: 'scripts/scenarios', description: 'scenario folder' },
  out: { type: 'string', default: 'artifacts/e2e', description: 'artifact folder' },
  headed: { type: 'boolean', description: 'show the browser' },
  list: { type: 'boolean', description: 'list scenarios and exit' },
  slow: { type: 'boolean', description: 'also run the slow scenarios (module export `slow = true`)' },
  'only-slow': { type: 'boolean', description: 'run only the slow scenarios' },
  timeout: { type: 'string', default: '60000', description: 'per-scenario time limit (ms)' },
}, process.argv.slice(2), 'Usage: e2e.mjs [scenario ...]');

const dir = resolve(values.scenarios);
const available = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.mjs')).sort() : [];
const files = positionals.length
  ? positionals.map((p) => (existsSync(p) ? resolve(p) : join(dir, p.endsWith('.mjs') ? p : p + '.mjs')))
  : available.map((f) => join(dir, f));
for (const f of files) if (!existsSync(f)) { console.error(`e2e: scenario not found: ${f}\navailable: ${available.map((a) => a.replace(/\.mjs$/, '')).join(', ')}`); process.exit(2); }
if (values.list) {
  for (const f of files) { const m = await import(pathToFileURL(f).href); console.log(`${basename(f, '.mjs').padEnd(24)} ${m.slow ? '[slow] ' : ''}${m.description ?? ''}`); }
  process.exit(0);
}
if (!files.length) { console.error(`e2e: no scenarios in ${dir}`); process.exit(2); }

let base, browser;
const results = [];
const skippedSlow = [];
try {
  ensureOutDir(values.out);
  base = await resolveBase(values.url, process.cwd());
  browser = await launchBrowser({ headed: values.headed });
  for (const file of files) {
    const mod = await import(pathToFileURL(file).href);
    if (typeof mod.run !== 'function') throw new Error(`${file} does not export an async run(t) function`);
    const name = slug(mod.name ?? basename(file, '.mjs'));
    // slow scenarios: only by name, with --slow, or alone with --only-slow
    if (!positionals.length && (values['only-slow'] ? !mod.slow : mod.slow && !values.slow)) { skippedSlow.push(name); continue; }
    const outDir = resetChild(values.out, name);
    const vp = mod.viewport ?? { width: 1280, height: 720 };
    const device = resolveDevice(mod.device);
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    // a phone / tablet (touch, pixel ratio, user agent, safe area), or the desktop window with a mouse
    if (device) await applyDevice(page, device);
    else await page.setViewport({ ...vp, deviceScaleFactor: 1 });
    const sink = watchPage(page, { ignore: (mod.ignoreErrors ?? []).map((r) => (r instanceof RegExp ? r : new RegExp(r))) });
    const t = new Driver({ page, sink, outDir, baseUrl: base.url, device });
    const limit = mod.timeoutMs ?? Number(values.timeout);
    const t0 = Date.now();
    let error = null;
    let timer;
    try {
      await Promise.race([
        (async () => { await mod.run(t); await t.checkErrors(); })(),
        new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(`scenario timed out after ${limit} ms (last step: ${t.stepName})`)), limit); }),
      ]);
      await t.dumpFinal();
    } catch (e) {
      error = e;
      t.log(`FAILED: ${e.message}`);
      await t.dumpFailure();
    } finally {
      clearTimeout(timer);
    }
    const ms = Date.now() - t0;
    results.push({ name, ok: !error, ms, shots: t.shots.length, error, outDir });
    console.log(`${error ? c.red('FAIL') : c.green('ok  ')} ${name} (${ms} ms, ${t.shots.length} screenshots) -> ${outDir}/`);
    if (error) console.log(c.red('     ' + String(error.message).split('\n').join('\n     ')));
    await context.close().catch(() => {});
  }
} catch (e) {
  console.error(`e2e: ${e.message}`);
  process.exitCode = 2;
} finally {
  await browser?.close();
  await base?.close();
}
if (skippedSlow.length) console.log(`\n(skipped slow scenarios: ${skippedSlow.join(', ')}; run them with --slow / --only-slow or by name)`);
if (results.length) {
  console.log('');
  table(['scenario', 'result', 'ms', 'shots'], results.map((r) => [r.name, r.ok ? c.green('pass') : c.red('FAIL'), r.ms, r.shots]));
}
process.exit(process.exitCode || (results.some((r) => !r.ok) ? 1 : 0));
