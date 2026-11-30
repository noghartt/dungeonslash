// Run at repo root: nix develop -c pnpm exec node docs/explore/art-v3/astra/aperture.mjs /tmp/aperture.png
// Fixed-camera aperture study. No reference assets; no changes to the runtime renderer.
import { createServer } from 'vite';
import { launchBrowser } from '../../../../scripts/lib/browser.mjs';

const server = await createServer({
  server: { host: '127.0.0.1', port: 0 }, logLevel: 'error',
  plugins: [{ name: 'study-page', configureServer(s) {
    s.middlewares.use('/aperture', (_, res) => {
      res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><body></body>');
    });
  } }],
});
let browser;
try {
  await server.listen();
  browser = await launchBrowser();
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/aperture`);
  const stats = await page.evaluate(async () => {
    const { FpRenderer, buildFpMap, FOG } = await import('/src/render/fp/core/index.ts');
    const { cathedralTex } = await import('/src/render/fp/scenes/assets.ts');
    const { gravenholdCauseway } = await import('/src/render/fp/env/causeway.ts');
    const { PixelBuffer } = await import('/src/render/pixel/buffer.ts');
    const t = cathedralTex();
    const map = buildFpMap({
      rows: ['########', '#.C..C..', '#.......', '#.......', '#.......', '#.C..C..', '########'],
      legend: { '#': { wall: t.wall }, C: { wall: t.column } },
      floor: t.floorPlain, ceiling: t.ceiling, wallHeight: 3,
    });
    // The last bays have lost their roof. No special-case wall clipping.
    for (let y = 1; y < map.h - 1; y++) for (let x = 4; x < map.w; x++) map.ceilings[y * map.w + x] = 0;
    const r = new FpRenderer(640, 360), frame = new PixelBuffer(640, 360), matte = gravenholdCauseway();
    const scene = { map, sprites: [], points: [], camera: { x: 1.45, y: 3.5, angle: 0, horizon: 200, cx: 320 },
      ambient: [.37, .40, .52], lights: [{ x: 2, y: 2, z: .8, radius: 3, color: [1.15, .75, .45] }], fog: FOG.ossuary, tMs: 0 };
    const coreMs = [], matteMs = [];
    let count = 0;
    for (let n = -20; n < 120; n++) {
      const start = performance.now();
      r.render(scene, frame);
      const mid = performance.now();
      count = 0;
      for (let y = 0; y < 360; y++) for (let x = 0; x < 640; x++) {
        const i = y * 640 + x;
        if (r.g.normal[i] === 0) { // existing per-pixel void; opaque surfaces/actors win
          frame.data[i] = matte.get(Math.max(0, Math.min(479, x - 80)), Math.min(269, y));
          count++;
        }
      }
      const end = performance.now();
      if (n >= 0) { coreMs.push(mid - start); matteMs.push(end - mid); }
    }
    const quantiles = (xs) => { xs.sort((a, b) => a - b); return [.5, .95].map(q => +xs[Math.ceil(xs.length * q) - 1].toFixed(2)); };
    const c = document.createElement('canvas'); c.width = 640; c.height = 360; document.body.append(c);
    c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(frame.data.buffer), 640, 360), 0, 0);
    return { mattePercent: 100 * count / frame.data.length, coreMsP50P95: quantiles(coreMs), matteMsP50P95: quantiles(matteMs) };
  });
  await (await page.$('canvas')).screenshot({ path: process.argv[2] || '/tmp/aperture.png' });
  console.log(await browser.version(), stats);
} finally { await browser?.close(); await server.close(); }
