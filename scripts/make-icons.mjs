#!/usr/bin/env node
// The home-screen icons of the web app (public/icons/*.png, referenced by index.html and public/manifest.webmanifest),
// rendered from the game's own art: the title backdrop (src/render/env/title.ts — the cathedral of Gravenhold under
// the blood moon), taken from the gallery at a frozen time and cropped square in headless Chrome. No hand-drawn
// asset: run this again when the title art changes, and commit the PNGs.
//
// Usage: pnpm build && node scripts/make-icons.mjs        (then build again so dist/ carries the new icons)
// Flags: --url <base>  use a running server (pnpm dev) instead of vite preview of dist/;  --out <dir>  (default public/icons)
//
//   icon-192.png, icon-512.png   purpose "any": the moon and the cathedral, full bleed
//   icon-maskable-512.png        purpose "maskable": a wider crop, the subject inside the central 80 % safe zone
//   apple-touch-icon.png         180×180, opaque (iOS rounds the corners itself)
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCli } from './lib/args.mjs';
import { launchBrowser, waitForReady, watchPage } from './lib/browser.mjs';
import { decodePng } from './lib/png.mjs';
import { imageStats } from './lib/image.mjs';
import { resolveBase } from './lib/server.mjs';

const { values } = parseCli({
  url: { type: 'string', description: 'base URL of a running server (default: vite preview of dist/)' },
  out: { type: 'string', default: 'public/icons', description: 'output directory' },
}, process.argv.slice(2), 'Usage: make-icons.mjs [--url <base>] [--out <dir>]');

/** The subject in the 640×360 title backdrop: the moon and the cathedral, centred on (469, 122). */
const CENTRE = { x: 469, y: 122 };
const ICONS = [
  { file: 'icon-192.png', size: 192, crop: 160 },
  { file: 'icon-512.png', size: 512, crop: 160 },
  { file: 'icon-maskable-512.png', size: 512, crop: 200 },
  { file: 'apple-touch-icon.png', size: 180, crop: 160 },
];

let base, browser;
try {
  base = await resolveBase(values.url, process.cwd());
  browser = await launchBrowser();
  const page = await browser.newPage();
  const sink = watchPage(page);
  // ?t=0 freezes the gallery's clock: the same clouds, the same icon, every run
  await page.goto(`${base.url}/gallery.html?t=0#env`, { waitUntil: 'load', timeout: 90000 });
  await waitForReady(page, '__gallery', 60000);
  const made = await page.evaluate((icons, centre) => {
    const src = document.querySelector('canvas[data-asset="env/title"]');
    if (!src) throw new Error('the gallery has no env/title canvas');
    return icons.map(({ file, size, crop }) => {
      const x = Math.max(0, Math.min(src.width - crop, Math.round(centre.x - crop / 2)));
      const y = Math.max(0, Math.min(src.height - crop, Math.round(centre.y - crop / 2)));
      // whole pixels first (nearest neighbour, 16×), then one smooth reduction to the icon's size: every art pixel
      // keeps the same weight whatever the ratio
      const big = document.createElement('canvas');
      big.width = big.height = crop * 16;
      const bg = big.getContext('2d');
      bg.imageSmoothingEnabled = false;
      bg.drawImage(src, x, y, crop, crop, 0, 0, big.width, big.height);
      const out = document.createElement('canvas');
      out.width = out.height = size;
      const og = out.getContext('2d', { alpha: false });
      og.fillStyle = '#050408';
      og.fillRect(0, 0, size, size);
      og.imageSmoothingEnabled = true;
      og.imageSmoothingQuality = 'high';
      og.drawImage(big, 0, 0, size, size);
      return { file, size, png: out.toDataURL('image/png') };
    });
  }, ICONS, CENTRE);
  if (sink.errors.length) throw new Error(`page errors:\n  ${sink.errors.join('\n  ')}`);
  mkdirSync(values.out, { recursive: true });
  for (const { file, size, png } of made) {
    const buf = Buffer.from(png.split(',')[1], 'base64');
    const img = decodePng(buf);
    const st = imageStats(img.data, { width: img.width, height: img.height });
    if (img.width !== size || img.height !== size) throw new Error(`${file}: ${img.width}x${img.height}, expected ${size}`);
    if (st.colors < 16) throw new Error(`${file}: only ${st.colors} colours — the title art did not render`);
    writeFileSync(join(values.out, file), buf);
    console.log(`ok   ${join(values.out, file)}  ${size}x${size}, ${st.colors} colours, ${(buf.length / 1024).toFixed(1)} kB`);
  }
} catch (e) {
  console.error(`make-icons: ${e.message}`);
  process.exitCode = 1;
} finally {
  await browser?.close();
  await base?.close();
}
