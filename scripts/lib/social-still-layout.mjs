import { join, relative } from 'node:path';
import { readFileSync, writeFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { openPage } from './trailer-kit.mjs';
import { writePlatePdf } from './social-still-pdf.mjs';
const site = 'dungeonslash.noghartt.dev';
const features = [
  ['tactics', 'Orders', 'Write your tactics.', 'Your hunter follows the first rule that fits.'],
  ['inventory', 'Provisions', 'Every slot counts.', 'Torches and treasure compete for the same cells.'],
  ['gore', 'Anatomy', 'Limbs fall. Minds break.', 'A severed arm changes how a hunter fights.'],
  ['company-fight', 'Formation', 'Hire a company.', 'Up to three hirelings fight at your side.'],
  ['drowning', 'Depths', 'The Drowned Abbey.', 'Its tides steal torchlight. Its monks drag you under.'],
  ['glossary', 'Marginalia', 'Follow the words.', 'Lock a tooltip to read the terms inside it.'],
  ['passives', 'Progression', 'Choose your path.', 'Build your hunter one passive at a time.'],
  ['bestiary', 'Bestiary', 'Made entirely in code.', 'Every pixel and every note. No asset files.'],
];
const fileData = (f) => 'data:image/png;base64,' + readFileSync(f).toString('base64');
const put = (f, u) => writeFileSync(f, Buffer.from(u.split(',')[1], 'base64'));
const png = (path) => {
  const b = readFileSync(path);
  return { path, w: b.readUInt32BE(16), h: b.readUInt32BE(20), bytes: b.length };
};
// Canvas uses the loaded game fonts. A screenshot is sampled only at its original size (or a whole-number multiple).
async function plate({ w, h, src, id, kind, head, sub, no, chapter, site }) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { alpha: false });
  g.imageSmoothingEnabled = false;
  const img = new Image();
  img.src = src;
  await img.decode();
  const theme = getComputedStyle(document.documentElement),
    color = (n) => theme.getPropertyValue('--ds-' + n).trim();
  const box = (x, y, w, h, n) => {
    g.fillStyle = color(n);
    g.fillRect(x, y, w, h);
  };
  const text = (s, x, y, size, font, n = 'bone-bright', align = 'left', limit = w - 110) => {
    g.textAlign = align;
    g.textBaseline = 'alphabetic';
    do {
      g.font = `${size--}px "${font}"`;
    } while (g.measureText(s).width > limit && size > 18);
    g.fillStyle = color(n);
    g.fillText(s, x, y);
  };
  const image = (x, y, width, height, zoom = 1, cx = 0.5, cy = 0.5) => {
    g.save();
    g.beginPath();
    g.rect(x, y, width, height);
    g.clip();
    g.drawImage(
      img,
      Math.round(x + (width - img.width * zoom) * cx),
      Math.round(y + (height - img.height * zoom) * cy),
      img.width * zoom,
      img.height * zoom,
    );
    g.restore();
  };
  const logo = 'Jacquard 24',
    caps = 'Silkscreen',
    body = 'VT323',
    portrait = h > w,
    cover = kind === 'cover',
    cta = kind === 'cta';
  const small = h < 700,
    margin = small ? 32 : 48;
  box(0, 0, w, h, 'void');
  if (cover) {
    const tall = w === 1080,
      z = 2;
    g.drawImage(
      img,
      Math.round(w * (tall ? 0.5 : 0.71) - 640 * z),
      tall ? (portrait ? 8 : -40) : -100,
      img.width * z,
      img.height * z,
    );
    const wash = tall ? g.createLinearGradient(0, h * 0.53, 0, h * 0.88) : g.createLinearGradient(w * 0.66, 0, w * 0.12, 0);
    wash.addColorStop(0, 'rgba(5,4,8,0)');
    wash.addColorStop(1, 'rgba(5,4,8,.97)');
    g.fillStyle = wash;
    g.fillRect(0, 0, w, h);
    const m = tall ? 54 : small ? 42 : 62;
    box(m, 45, 74, 5, 'blood-bright');
    text('FIELD GUIDE   /   V.0.5.0', m, 83, small ? 18 : 24, caps);
    const baseline = tall ? h - 241 : Math.round(h * 0.66);
    text('A GOTHIC AUTOBATTLE ROGUELIKE', m, baseline - (small ? 89 : 136), small ? 19 : 26, caps, 'ember');
    text(head, m, baseline, small ? 120 : tall ? 170 : 158, logo);
    text(sub, m, baseline + (small ? 50 : 69), small ? 35 : 44, body);
    box(m, h - 102, tall ? w - m * 2 : w * 0.5, 2, 'gold-dim');
    text(site, m, h - 50, small ? 34 : 44, body, 'parchment');
    return c.toDataURL();
  }
  box(14, 14, w - 28, h - 28, 'gold-dim');
  box(16, 16, w - 32, h - 32, 'ink');
  // A ruled folio with brass corner studs, a rubric and a vermilion running number.
  for (const x of [13, w - 23]) for (const y of [13, h - 23]) box(x, y, 10, 10, 'ember');
  const folio = cover
    ? 'DUNGEONSLASH  /  FIELD GUIDE'
    : cta
      ? 'DUNGEONSLASH  /  END OF FIELD GUIDE'
      : 'DUNGEONSLASH  /  ' + chapter.toUpperCase();
  text(folio, margin, small ? 52 : 74, small ? 20 : 26, caps, 'parchment');
  text(cover || cta ? 'V.0.5.0' : no, w - margin, small ? 52 : 74, small ? 20 : 26, caps, 'ember', 'right');
  const y = portrait ? 174 : small ? 74 : 105;
  const bottom = portrait ? y + 720 : h === 1080 ? 792 : small ? 426 : 598;
  if (portrait) text('PLATE    /    ' + (no || 'X'), margin, 139, 22, body, 'bone-dim');
  box(margin - 3, y - 3, w - margin * 2 + 6, bottom - y + 6, 'gold-dim');
  box(margin, y, w - 2 * margin, bottom - y, 'coal');
  const zoom = 1;
  const focusX = { 'company-fight': 0, glossary: 0.85, inventory: 0.56, tactics: 0, gore: 0.12, title: 0 }[id] ?? 0.5;
  if (id === 'bestiary') {
    // The rank-4 catalog wraps by sprite width, not on a uniform grid. Lift complete
    // actors (without the tiny catalog IDs) onto a shared baseline in each cell.
    const specimens = [
      ['Bone Warden', 284, 250, 214, 292, 1],
      ['Bleeding Saint', 1338, 229, 190, 313, 1],
      ['Drowned Monk', 1654, 32, 112, 154, 2],
      ['Tidebound Abbess', 1684, 281, 222, 261, 1],
    ];
    const cols = portrait ? 2 : 4, rows = specimens.length / cols;
    const cw = (w - margin * 2) / cols, ch = (bottom - y - 8) / rows;
    // This corner of the catalog is its flat background. Use precisely the same ink
    // around the lifted sprites so their bounding boxes are invisible.
    g.drawImage(img, 0, 0, 1, 1, margin, y, cw * cols, ch * rows);
    specimens.forEach(([name, sx, sy, sw, sh, k], i) => {
      const left = margin + (i % cols) * cw, top = y + Math.floor(i / cols) * ch;
      const mid = Math.round(left + cw / 2), baseline = Math.round(top + ch / 2 + 135);
      if (i % cols) box(left, top + 12, 2, ch - 24, 'stone-700');
      if (i >= cols) box(left + 12, top, cw - 24, 2, 'stone-700');
      g.drawImage(img, sx, sy, sw, sh, mid - sw * k / 2, baseline - sh * k, sw * k, sh * k);
      text(name, mid, baseline + 32, 36, body, 'parchment', 'center', cw - 32);
    });
  } else if (!cover && !cta && w > img.width + margin * 2) {
    // Wide feature plates: keep the complete width; cut only the quiet vertical margins.
    box(margin, y, w - margin * 2, bottom - y, 'coal');
    image((w - img.width) / 2, y, img.width, bottom - y, 1, 0.5, id === 'company-fight' ? 0.12 : id === 'gore' ? 0.2 : 0.48);
  } else image(margin, y, w - margin * 2, bottom - y, zoom, focusX, 0.48);
  box(margin, bottom - 7, w - 2 * margin, 7, 'blood');
  const x = margin + 14;
  const eyebrow = cover ? 'A GOTHIC AUTOBATTLE ROGUELIKE' : cta ? 'THE NEXT HUNT' : 'FIELD NOTE   /   ' + chapter.toUpperCase();
  text(eyebrow, x, bottom + (small ? 34 : 52), small ? 17 : 22, caps, 'ember');
  text(
    head,
    x,
    bottom + (small ? 100 : portrait ? 174 : h === 1080 ? 155 : 153),
    small ? 78 : cover ? 134 : portrait ? 100 : 110,
    logo,
  );
  text(sub, x, bottom + (small ? 136 : portrait ? 248 : 205), small ? 35 : 43, body, 'bone');
  box(x, h - (small ? 44 : 73), w - 2 * x, 2, 'gold-dim');
  text(cta ? 'github.com/noghartt/dungeonslash' : site, x, h - (small ? 18 : 34), small ? 23 : 31, body, 'bone-dim');
  text(
    cover ? 'BROWSER EDITION' : cta ? 'SOURCE' : 'THE HUNTER’S FIELD GUIDE',
    w - x,
    h - (small ? 18 : 34),
    small ? 14 : 18,
    caps,
    'bone-dim',
    'right',
  );
  return c.toDataURL();
}
export async function compose(browser, base, dir, work, groups, onlyIds = null) {
  const has = (g) => groups.includes(g);
  const shots = join(dir, 'shots');
  const { page } = await openPage(browser, base, '/?fresh=1');
  try {
    await page.evaluate(() =>
      Promise.all(['96px "Jacquard 24"', '24px Silkscreen', '40px VT323'].map((f) => document.fonts.load(f))),
    );
    if (has('shots'))
      for (const f of readdirSync(shots).filter((f) => f.endsWith('.png') && !f.includes('@2x'))) {
        const u = await page.evaluate(
          async (src) => {
            const i = new Image();
            i.src = src;
            await i.decode();
            const c = document.createElement('canvas');
            c.width = i.width * 2;
            c.height = i.height * 2;
            const g = c.getContext('2d');
            g.imageSmoothingEnabled = false;
            g.drawImage(i, 0, 0, c.width, c.height);
            return c.toDataURL();
          },
          fileData(join(shots, f)),
        );
        put(join(shots, f.replace('.png', '@2x.png')), u);
      }
    const render = async (group, file, w, h, opts) => {
      if (onlyIds && !onlyIds.has(opts.id)) return;
      const src = fileData(
        opts.kind === 'cover' ? join(work, 'cover.png') : join(opts.id === 'bestiary' ? work : shots, opts.id + '.png'),
      );
      put(join(dir, group, file + '.png'), await page.evaluate(plate, { w, h, src, site, ...opts }));
    };
    const cover = { kind: 'cover', id: 'abbess', head: 'DungeonSlash', sub: 'Build your hunter. Watch the build fight.' };
    if (has('keyart'))
      for (const [w, h] of [
        [1600, 900],
        [1200, 627],
        [1080, 1080],
        [1080, 1350],
      ])
        await render('keyart', `abbess-${w}x${h}`, w, h, cover);
    const feat = (i) => {
      const [id, chapter, head, sub] = features[i];
      return { id, chapter, head, sub, no: `${String(i + 1).padStart(2, '0')} / 08` };
    };
    if (has('cards'))
      for (let i = 0; i < features.length; i++)
        for (const [w, h] of [
          [1080, 1350],
          [1600, 900],
        ])
          await render('cards', `${features[i][0]}-${w}x${h}`, w, h, feat(i));
    if (has('x-set'))
      for (const [n, i] of [1, 0, 3, 4].entries())
        await render('x-set', `${n + 1}-${features[i][0]}`, 1600, 900, { ...feat(i), no: `${n + 1} / 4` });
    if (has('carousel')) {
      await render('carousel', '01-cover', 1080, 1350, cover);
      for (let i = 0; i < features.length; i++)
        await render('carousel', `${String(i + 2).padStart(2, '0')}-${features[i][0]}`, 1080, 1350, feat(i));
      await render('carousel', '10-play', 1080, 1350, { kind: 'cta', id: 'title', head: 'Play free in the browser.', sub: site });
      const folder = join(dir, 'carousel');
      const files = readdirSync(folder)
        .filter((f) => f.endsWith('.png'))
        .sort()
        .map((f) => join(folder, f));
      await writePlatePdf(files, join(folder, 'carousel.pdf'), page);
    }
    if (has('index')) await contact(browser, dir);
  } finally {
    await page.close();
  }
}
async function contact(browser, dir) {
  const imgs = ['keyart', 'cards', 'x-set', 'carousel', 'shots'].flatMap((group) =>
    readdirSync(join(dir, group))
      .filter((f) => f.endsWith('.png'))
      .sort()
      .map((f) => png(join(dir, group, f))),
  );
  if (!imgs.length) throw Error('No images to index');
  const figure = (i, embed) =>
    `<figure><a href="${relative(dir, i.path)}"><img src="${embed ? fileData(i.path) : relative(dir, i.path)}"></a><figcaption>${relative(dir, i.path)}<br>${i.w} × ${i.h} · ${Math.round(i.bytes / 1024)} KiB</figcaption></figure>`;
  const css =
    '<style>*{box-sizing:border-box}body{margin:16px;background:#0b0a10;color:#e4d9b8;font:14px monospace}h1{font:32px Georgia}a{color:#cbbd98}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(224px,1fr));gap:10px}figure{margin:0;background:#1c1a25;padding:6px}img{width:100%;height:142px;object-fit:contain}figcaption{font-size:12px}</style>';
  writeFileSync(
    join(dir, 'index.html'),
    `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>DungeonSlash | Social stills</title>${css}<h1>DungeonSlash · 0.5.0</h1><p><a href="carousel/carousel.pdf">Carousel PDF</a> · <a href="contact-sheet.png">Contact sheet</a></p><main>${imgs.map((i) => figure(i, false)).join('')}</main>`,
  );
  const p = await browser.newPage();
  try {
    await p.setViewport({ width: 1980, height: 900 });
    await p.setContent(
      `${css}<h1>DungeonSlash · 0.5.0 / Press plates</h1><main>${imgs.map((i) => figure(i, true)).join('')}</main>`,
    );
    await p.evaluate(() => Promise.all([...document.images].map((i) => i.decode())));
    await p.screenshot({ path: join(dir, 'contact-sheet.png'), fullPage: true });
  } finally {
    await p.close();
  }
  const manifest = [...imgs, png(join(dir, 'contact-sheet.png'))].map((i) => ({
    ...i,
    path: relative(dir, i.path),
    format: 'PNG',
    duration: null,
  }));
  if (manifest.some((i) => i.bytes >= 5_000_000)) throw Error('image exceeds 5 MB');
  for (const [f, format, more] of [
    ['carousel/carousel.pdf', 'PDF', { pages: 10, w: 1080, h: 1350 }],
    ['index.html', 'HTML', {}],
  ])
    if (existsSync(join(dir, f))) manifest.push({ path: f, format, ...more, bytes: statSync(join(dir, f)).size, duration: null });
  writeFileSync(
    join(dir, 'manifest.json'),
    JSON.stringify(
      {
        files: manifest.map((f) => ({ ...f, absolutePath: join(dir, f.path) })),
        // Zero-based frames since the virtual battle clock was started after loadState.
        shotTiming: {
          fps: 30,
          unit: 'frame',
          drowning: 288,
          abbess: 570,
          'company-fight': 153,
          gore: 777,
          'deaths-door': 536,
          cover: 606,
        },
        cover: {
          headline: 'DungeonSlash',
          kicker: 'A gothic autobattle roguelike',
          line: 'Build your hunter. Watch the build fight.',
          url: site,
        },
        cta: { headline: 'Play free in the browser.', url: site, source: 'github.com/noghartt/dungeonslash' },
        captions: features.map(([shot, chapter, headline, line]) => ({ shot, chapter, headline, line })),
      },
      null,
      2,
    ),
  );
}
