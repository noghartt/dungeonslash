// Puppeteer helpers: launch headless Chrome, collect page/console errors, wait for `window.<global>.ready`.
import puppeteer from 'puppeteer-core';
import { findChrome } from './chrome.mjs';

/**
 * `gatedAudio`: keep the browser's real autoplay policy (an AudioContext only starts inside a user gesture), for the
 * one check that the game's audio unlock works. Everything else runs ungated, so sound never depends on input.
 */
export async function launchBrowser({ headed = false, width = 1280, height = 720, gatedAudio = false } = {}) {
  return puppeteer.launch({
    executablePath: findChrome(),
    headless: !headed,
    args: [
      gatedAudio ? '--autoplay-policy=document-user-activation-required' : '--autoplay-policy=no-user-gesture-required',
      '--use-gl=angle', '--enable-unsafe-swiftshader',
      '--force-color-profile=srgb', '--disable-lcd-text', '--font-render-hinting=none',
      '--no-sandbox',
    ],
    defaultViewport: { width, height, deviceScaleFactor: 1 },
  });
}

/**
 * Record everything that should fail a run on `page`: uncaught exceptions, console.error, failed same-origin
 * requests and HTTP >= 400. Returns { errors: string[], console: string[], clear() }.
 * `ignore` is an array of RegExp matched against the message.
 */
export function watchPage(page, { ignore = [] } = {}) {
  const sink = { errors: [], console: [], clear() { this.errors.length = 0; } };
  const err = (msg) => { if (!ignore.some((re) => re.test(msg))) sink.errors.push(msg); };
  page.on('pageerror', (e) => err(`pageerror: ${e.stack ?? e.message}`.split('\n').slice(0, 4).join(' | ')));
  page.on('console', (m) => {
    sink.console.push(`[${m.type()}] ${m.text()}`);
    if (m.type() === 'error' && !/favicon\.ico/.test(m.location()?.url ?? '')) err(`console.error: ${m.text()}`);
  });
  page.on('requestfailed', (r) => {
    if (r.url().startsWith('data:')) return;
    err(`requestfailed: ${r.url()} (${r.failure()?.errorText ?? 'unknown'})`);
  });
  page.on('response', (r) => { if (r.status() >= 400 && !/\/favicon\.ico$/.test(r.url())) err(`http ${r.status()}: ${r.url()}`); });
  return sink;
}

/** Wait until `window[name]` exists and `.ready === true`. Rejects with a helpful message. */
export async function waitForReady(page, name, timeout = 15000) {
  try {
    await page.waitForFunction((n) => window[n] && window[n].ready === true, { timeout }, name);
  } catch {
    const info = await page.evaluate((n) => ({ exists: !!window[n], ready: window[n]?.ready }), name).catch(() => ({}));
    throw new Error(`window.${name}.ready not true after ${timeout} ms (window.${name} ${info.exists ? 'exists, ready=' + info.ready : 'is undefined'})`);
  }
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
