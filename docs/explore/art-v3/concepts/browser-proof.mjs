// Optional: verify the 2x deliverables against Chrome's pixelated native-image presentation.
// Run from repo root: nix develop -c node docs/explore/art-v3/concepts/browser-proof.mjs /tmp/ds-concept-proof
import puppeteer from 'puppeteer-core';
import { readdir, readFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const here = path.dirname(fileURLToPath(import.meta.url));
const dest = process.argv[2];
if (!dest) throw new Error('Pass an output directory outside the checkout');
await mkdir(dest, { recursive: true });
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || process.env.PI_DURABLE_CHROME, headless: true, args: ['--no-sandbox', '--force-color-profile=srgb'] });
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
  for (const file of (await readdir(here)).filter(f => /^\d\d-.*(?<!@2x)\.png$/.test(f))) {
    const src = (await readFile(path.join(here, file))).toString('base64');
    await page.setContent(`<style>*{margin:0}img{width:1280px;height:720px;display:block;image-rendering:pixelated}</style><img src="data:image/png;base64,${src}">`);
    await page.$eval('img', im => im.decode());
    await page.screenshot({ path: path.join(dest, file.replace('.png', '@2x.png')) });
  }
} finally { await browser.close(); }
