#!/usr/bin/env node
// Browser smoke test: serves the built game (`pnpm build` first), opens each route in headless Chrome, waits for the
// page's ready flag (window.__ds / __gallery / __jukebox, whichever the page defines), saves a screenshot per route
// into screenshots/ and fails on page errors (exceptions, console.error, failed requests, window.__ds.errors).
//
// Usage: node scripts/smoke.mjs [route ...]      e.g. node scripts/smoke.mjs '#/village' '/gallery.html#ossuary'
// Env:   CHROME_PATH (or PI_DURABLE_CHROME) - Chrome binary; WAIT_MS - extra settle time per route (default 1500)
// Flags: --url <base>  use a running server instead of vite preview;  --out <dir>  screenshot dir (default screenshots)
//        --device <name>  a phone / tablet preset of scripts/lib/devices.mjs (iphone-landscape, iphone-portrait,
//                         iphone-se-landscape, android-landscape, ipad-landscape, …; `--device list` prints them):
//                         viewport, pixel ratio, touch, user agent and safe area; the file is <route>@<device>.png,
//                         scaled to stay within 2000 px so image tools can read it (--full-res keeps device pixels)
import { mkdirSync } from 'node:fs';
import { parseCli } from './lib/args.mjs';
import { launchBrowser, sleep, watchPage } from './lib/browser.mjs';
import { DEVICES, applyDevice, readableClip, resolveDevice } from './lib/devices.mjs';
import { resolveBase } from './lib/server.mjs';
import { slug } from './lib/report.mjs';

const { values, positionals } = parseCli({
  url: { type: 'string', description: 'base URL of a running server (default: vite preview of dist/)' },
  out: { type: 'string', default: 'screenshots', description: 'screenshot directory' },
  'ready-timeout': { type: 'string', default: '15000', description: 'ms to wait for the ready flag' },
  'nav-timeout': { type: 'string', default: '90000', description: 'ms allowed for the page to load (the whole gallery takes ~30 s)' },
  device: { type: 'string', description: 'phone / tablet preset (scripts/lib/devices.mjs; "list" prints them)' },
  'full-res': { type: 'boolean', description: 'with --device: screenshot in device pixels (an iPhone is 2532 px wide)' },
}, process.argv.slice(2), 'Usage: smoke.mjs [--device <name>] [route ...]');

if (values.device === 'list') {
  for (const [name, d] of Object.entries(DEVICES)) console.log(`${name.padEnd(26)} ${d.width}x${d.height} @${d.deviceScaleFactor}${d.safeArea ? `  safe area ${JSON.stringify(d.safeArea)}` : ''}`);
  process.exit(0);
}
let device = null;
try { device = resolveDevice(values.device); } catch (e) { console.error(`smoke: ${e.message}`); process.exit(2); }

const routes = positionals.length ? positionals : [''];
const waitMs = Number(process.env.WAIT_MS ?? 1500);
const readyTimeout = Number(values['ready-timeout']);
const navTimeout = Number(values['nav-timeout']);

let base, browser;
const failures = [];
try {
  base = await resolveBase(values.url, process.cwd());
  browser = await launchBrowser();
  mkdirSync(values.out, { recursive: true });
  for (const route of routes) {
    const page = await browser.newPage();
    if (device) await applyDevice(page, device);
    const sink = watchPage(page);
    const problems = [];
    try {
      const target = base.url + (route.startsWith('#') || route === '' ? '/' + route : route);
      await page.goto(target, { waitUntil: 'networkidle0', timeout: navTimeout });
      // Pages that publish a ready flag are given time to reach it.
      const flags = await page.evaluate(() => ['__ds', '__gallery', '__jukebox'].filter((k) => k in window));
      for (const f of flags) {
        try {
          await page.waitForFunction((n) => window[n] && window[n].ready === true, { timeout: readyTimeout }, f);
        } catch {
          problems.push(`window.${f}.ready not true after ${readyTimeout} ms`);
        }
      }
      await sleep(waitMs);
      const dsErrors = await page.evaluate(() => (Array.isArray(window.__ds?.errors) ? window.__ds.errors.map(String) : []));
      for (const e of dsErrors) problems.push(`__ds.errors: ${e}`);
    } catch (e) {
      problems.push(`navigation: ${e.message}`);
    }
    const name = (slug(route) === 'x' ? 'root' : slug(route)) + (device ? `@${slug(device.name ?? `${device.width}x${device.height}`)}` : '') + '.png';
    const clip = values['full-res'] ? null : readableClip(device);
    try { await page.screenshot({ path: `${values.out}/${name}`, ...(clip ? { clip } : {}) }); } catch (e) { problems.push(`screenshot failed: ${e.message}`); }
    const all = [...sink.errors, ...problems];
    console.log(`${all.length ? 'FAIL' : 'ok  '} ${route || '/'}${device ? ` (${device.name ?? 'device'} ${device.width}x${device.height} @${device.deviceScaleFactor})` : ''} -> ${values.out}/${name}`);
    for (const e of all) console.log(`     ${e}`);
    if (all.length) failures.push(route);
    await page.close();
  }
} catch (e) {
  console.error(`smoke: ${e.message}`);
  failures.push('(setup)');
} finally {
  await browser?.close();
  await base?.close();
}
process.exit(failures.length ? 1 : 0);
