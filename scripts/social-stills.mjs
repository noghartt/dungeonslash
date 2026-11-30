import { resolve, join } from 'node:path';
import { existsSync, mkdirSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { launchBrowser } from './lib/browser.mjs';
import { startPreview } from './lib/server.mjs';
import { scenes } from './lib/social-still-scenes.mjs';
const all = ['shots', 'keyart', 'cards', 'x-set', 'carousel', 'index'];
const { values } = parseArgs({ options: { only: { type: 'string' } } });
const groups = values.only?.split(',') ?? all;
for (const g of groups) if (!all.includes(g)) throw Error(`Unknown group: ${g}. Choose ${all.join(', ')}`);
const dir = resolve('artifacts/social/stills'),
  work = resolve('artifacts/social-stills-work');
for (const path of [work, ...all.filter((g) => g !== 'index').map((g) => join(dir, g))]) mkdirSync(path, { recursive: true });
const base = await startPreview();
let browser;
try {
  browser = await launchBrowser({ width: 1280, height: 720 });
  if (groups.includes('shots') || (!groups.every((g) => g === 'index') && !existsSync(join(work, 'bestiary.png'))))
    await scenes(browser, base, join(dir, 'shots'), work);
  const { compose } = await import('./lib/social-still-layout.mjs');
  await compose(browser, base, dir, work, groups);
} finally {
  await browser?.close();
  await base.close();
}
