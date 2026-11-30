#!/usr/bin/env node
// Capture the game's 640×360 stage canvas (no UI) at exact frame times, for review strips / GIFs of the animated
// v2 scenes (title, village, map, loading). Needs `pnpm build` first.
//
//   node scripts/assets/capture_scenes.mjs --out <dir> [--frames 48] [--step 100] [--settle 2500] [--ui] [--hover x,y] <route> [name]
//
// Writes <dir>/<name>-000.png … (1x). `--ui` screenshots the whole page (the UI over the canvas) at 1280×720
// instead. Turn the frames into a GIF / strip with scripts/assets/pack_scenes.py gif|strip.
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { launchBrowser, sleep, watchPage, waitForReady } from '../lib/browser.mjs';
import { installVirtualTime, startVirtualTime, stepFrames } from '../lib/capture.mjs';
import { resolveBase } from '../lib/server.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: 'string', default: 'screenshots/scenes' },
    frames: { type: 'string', default: '1' },
    step: { type: 'string', default: '100' },
    settle: { type: 'string', default: '2500' },
    url: { type: 'string' },
    ui: { type: 'boolean', default: false },
    eval: { type: 'string' },
    hover: { type: 'string' },
    loading: { type: 'boolean', default: false },
  },
});
const [route = '/', name = 'scene'] = positionals;
const frames = Number(values.frames);
const step = Number(values.step);

const base = await resolveBase(values.url, process.cwd());
const browser = await launchBrowser();
let failed = false;
try {
  mkdirSync(values.out, { recursive: true });
  const page = await browser.newPage();
  const sink = watchPage(page);
  if (values.loading) {
    // the loading screen is up for a second or less: shoot it in real time, as soon as it shows
    await page.goto(base.url + (route.startsWith('#') || route === '' ? '/' + route : route), { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForSelector('[data-testid="loading"]', { timeout: 15000 });
    for (let i = 0; i < frames; i++) {
      await page.screenshot({ path: `${values.out}/${name}-${String(i).padStart(3, '0')}.png` });
      await sleep(step);
    }
    console.log(`captured ${frames} loading frame(s) of ${route}`);
    await browser.close();
    await base.close?.();
    process.exit(0);
  }
  await installVirtualTime(page);
  await page.goto(base.url + (route.startsWith('#') || route === '' ? '/' + route : route), { waitUntil: 'networkidle0', timeout: 90000 });
  await waitForReady(page, '__ds');
  await sleep(Number(values.settle));
  if (values.eval) await page.evaluate(values.eval);
  if (values.hover) {
    // the pointer over a point of the 640×360 frame (the page shows it at 2×)
    const [hx, hy] = values.hover.split(',').map(Number);
    await page.mouse.move(hx * 2, hy * 2);
    await sleep(200);
  }
  await startVirtualTime(page);
  for (let i = 0; i < frames; i++) {
    await stepFrames(page, 1, step);
    const file = `${values.out}/${name}-${String(i).padStart(3, '0')}.png`;
    if (values.ui) await page.screenshot({ path: file });
    else {
      const data = await page.evaluate(() => document.querySelector('[data-testid="stage-canvas"]').toDataURL('image/png'));
      writeFileSync(file, Buffer.from(data.split(',')[1], 'base64'));
    }
  }
  const info = await page.evaluate(() => JSON.stringify(window.__ds?.art?.() ?? null));
  console.log(`captured ${frames} frame(s) of ${route} -> ${values.out}/${name}-*.png`);
  console.log(`art: ${info}`);
  if (sink.errors.length) {
    failed = true;
    console.error(sink.errors.join('\n'));
  }
} finally {
  await browser.close();
  await base.close?.();
}
process.exit(failed ? 1 : 0);
