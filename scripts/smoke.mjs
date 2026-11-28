#!/usr/bin/env node
// Browser smoke test: serves the built game (`pnpm build` first), opens it in headless Chrome,
// visits each route, saves a screenshot per route into screenshots/ and fails on page errors.
//
// Usage: node scripts/smoke.mjs [route ...]      e.g. node scripts/smoke.mjs '#/village' '#/gallery'
// Env:   CHROME_PATH (or PI_DURABLE_CHROME) - Chrome binary; WAIT_MS - settle time per route (default 1500)
import { preview } from 'vite';
import puppeteer from 'puppeteer-core';
import { existsSync, mkdirSync } from 'node:fs';

const candidates = [
  process.env.CHROME_PATH,
  process.env.PI_DURABLE_CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);
const executablePath = candidates.find((p) => existsSync(p));
if (!executablePath) {
  console.error('No Chrome found; set CHROME_PATH');
  process.exit(2);
}

const routes = process.argv.slice(2);
if (routes.length === 0) routes.push('');
const waitMs = Number(process.env.WAIT_MS ?? 1500);

const server = await preview({ preview: { port: 0, strictPort: false }, logLevel: 'error' });
const url = server.resolvedUrls?.local?.[0];
if (!url) throw new Error('preview server did not start');

const browser = await puppeteer.launch({
  executablePath,
  headless: true,
  args: ['--autoplay-policy=no-user-gesture-required', '--use-gl=angle', '--enable-unsafe-swiftshader'],
  defaultViewport: { width: 1280, height: 720 },
});
mkdirSync('screenshots', { recursive: true });
const failures = [];
try {
  for (const route of routes) {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
    });
    await page.goto(url + route, { waitUntil: 'networkidle0' });
    await new Promise((r) => setTimeout(r, waitMs));
    const name = (route.replace(/[^a-z0-9]+/gi, '_').replace(/^_|_$/g, '') || 'root') + '.png';
    await page.screenshot({ path: `screenshots/${name}` });
    console.log(`${errors.length ? 'FAIL' : 'ok  '} ${route || '/'} -> screenshots/${name}`);
    for (const e of errors) console.log(`     ${e}`);
    if (errors.length) failures.push(route);
    await page.close();
  }
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}
process.exit(failures.length ? 1 : 0);
