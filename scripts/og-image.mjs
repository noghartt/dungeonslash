#!/usr/bin/env node
// The social preview card (Open Graph / Twitter): composes a README still with the logo and tagline in headless
// Chrome and saves a 1200x630 PNG to public/og.png (served at /og.png; index.html's og:image points at it).
// The still is cropped, never scaled, so its pixels stay crisp.
//
// Usage: node scripts/og-image.mjs [--shot docs/media/shot-ossuary-decapitation.png] [--out public/og.png]
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseCli } from './lib/args.mjs';
import { launchBrowser } from './lib/browser.mjs';

const { values } = parseCli({
  shot: { type: 'string', default: 'docs/media/shot-ossuary-decapitation.png', description: '1280x720 still behind the card' },
  out: { type: 'string', default: 'public/og.png', description: 'output PNG' },
}, process.argv.slice(2), 'Usage: og-image.mjs [--shot <png>] [--out <png>]');

const W = 1200, H = 630;
const b64 = (p) => readFileSync(p).toString('base64');
const font = (pkg, file) => `data:font/woff2;base64,${b64(`node_modules/@fontsource/${pkg}/files/${file}`)}`;

const html = `<!doctype html><html><head><style>
@font-face { font-family: 'Jacquard 24'; src: url(${font('jacquard-24', 'jacquard-24-latin-400-normal.woff2')}); }
@font-face { font-family: 'VT323'; src: url(${font('vt323', 'vt323-latin-400-normal.woff2')}); }
@font-face { font-family: 'Silkscreen'; src: url(${font('silkscreen', 'silkscreen-latin-400-normal.woff2')}); }
html, body { margin: 0; width: ${W}px; height: ${H}px; overflow: hidden; background: #050408; }
.shot { position: absolute; left: -40px; top: -34px; width: 1280px; height: 720px; image-rendering: pixelated;
  background: url(data:image/png;base64,${b64(values.shot)}); }
.shade { position: absolute; inset: 0;
  background: linear-gradient(to top, rgba(5,4,8,0.97) 0%, rgba(5,4,8,0.92) 30%, rgba(5,4,8,0.35) 50%, rgba(5,4,8,0) 62%),
              radial-gradient(ellipse at 60% 35%, rgba(0,0,0,0) 45%, rgba(0,0,0,0.55) 100%); }
.frame { position: absolute; inset: 10px; border: 3px solid #6e1a1f; box-shadow: inset 0 0 0 2px #050408, inset 0 0 0 4px #3a1014; }
.card { position: absolute; left: 56px; right: 56px; bottom: 44px; color: #efe3c8; }
.logo { font-family: 'Jacquard 24'; font-size: 120px; line-height: 0.9; letter-spacing: 1px;
  text-shadow: 6px 6px 0 #6e1a1f, 0 0 24px rgba(0,0,0,0.8); }
.tag { margin-top: 18px; font-family: 'VT323'; font-size: 40px; line-height: 1; color: #d8c9a6; text-shadow: 3px 3px 0 #000; }
.row { margin-top: 18px; display: flex; align-items: center; gap: 18px; }
.play { font-family: 'Silkscreen'; font-size: 22px; letter-spacing: 2px; color: #fff4dc; background: #7d1d23;
  border: 3px solid #c0383f; box-shadow: 4px 4px 0 #000; padding: 8px 18px; }
.url { font-family: 'VT323'; font-size: 32px; color: #c9a96b; text-shadow: 2px 2px 0 #000; }
</style></head><body>
<div class="shot"></div><div class="shade"></div><div class="frame"></div>
<div class="card">
  <div class="logo">DungeonSlash</div>
  <div class="tag">A gothic autobattle roguelike. Limbs come off. Heads too.</div>
  <div class="row"><span class="play">PLAY FREE IN THE BROWSER</span><span class="url">dungeonslash.noghartt.dev</span></div>
</div>
</body></html>`;

const browser = await launchBrowser({ width: W, height: H });
try {
  const page = await browser.newPage();
  await page.setContent(html, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  mkdirSync(dirname(values.out), { recursive: true });
  await page.screenshot({ path: values.out, clip: { x: 0, y: 0, width: W, height: H } });
  console.log(`og-image: ${values.out} (${W}x${H})`);
} finally {
  await browser.close();
}
