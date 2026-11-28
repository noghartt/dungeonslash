#!/usr/bin/env node
// Browser smoke test: serves the built game (`pnpm build` first), opens each route in headless Chrome, waits for the
// page's ready flag (window.__ds / __gallery / __jukebox, whichever the page defines), saves a screenshot per route
// into screenshots/ and fails on page errors (exceptions, console.error, failed requests, window.__ds.errors).
//
// Usage: node scripts/smoke.mjs [route ...]      e.g. node scripts/smoke.mjs '#/village' '/gallery.html#ossuary'
// Env:   CHROME_PATH (or PI_DURABLE_CHROME) - Chrome binary; WAIT_MS - extra settle time per route (default 1500)
// Flags: --url <base>  use a running server instead of vite preview;  --out <dir>  screenshot dir (default screenshots)
import { mkdirSync } from 'node:fs';
import { parseCli } from './lib/args.mjs';
import { launchBrowser, sleep, watchPage } from './lib/browser.mjs';
import { resolveBase } from './lib/server.mjs';
import { slug } from './lib/report.mjs';

const { values, positionals } = parseCli({
  url: { type: 'string', description: 'base URL of a running server (default: vite preview of dist/)' },
  out: { type: 'string', default: 'screenshots', description: 'screenshot directory' },
  'ready-timeout': { type: 'string', default: '15000', description: 'ms to wait for the ready flag' },
  'nav-timeout': { type: 'string', default: '90000', description: 'ms allowed for the page to load (the whole gallery takes ~30 s)' },
}, process.argv.slice(2), 'Usage: smoke.mjs [route ...]');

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
    const name = (slug(route) === 'x' ? 'root' : slug(route)) + '.png';
    try { await page.screenshot({ path: `${values.out}/${name}` }); } catch (e) { problems.push(`screenshot failed: ${e.message}`); }
    const all = [...sink.errors, ...problems];
    console.log(`${all.length ? 'FAIL' : 'ok  '} ${route || '/'} -> ${values.out}/${name}`);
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
