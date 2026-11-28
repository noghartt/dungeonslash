#!/usr/bin/env node
// Art checker: opens the gallery, exports every asset canvas as an upscaled PNG, builds a labelled contact sheet per
// group and lints each asset (blank, single colour, off-palette colours, luminance/contrast, declared size).
//
// Usage: node scripts/art-check.mjs [group ...]     default: every group in window.__gallery.groups
// Flags: --url <base>        use a running server (default: vite preview of dist/ - run `pnpm build` first)
//        --page <path>       gallery page (default /gallery.html)       --out <dir>   (default artifacts/art)
//        --t <ms>            freeze animation time via ?t= (default 0)  --scale <n>   PNG upscale (default: auto)
//        --tolerance <n>     max per-channel distance still counted "on palette" (default 0)
//        --max-off-palette <fraction>  warn above this share of off-palette pixels (default 0)
//        --determinism       load every group twice and fail if pixels differ
//        --allow code:glob   downgrade a flag for matching assets (repeatable), e.g. --allow single-colour:ui/*
//                            also read from scripts/art-check.config.json  {"allow":[{"code","asset","reason"}]}
//        --strict            warnings fail the run too          --all   print every asset, not only flagged ones
// Exit: 3 when the page has no window.__gallery at all (gallery not landed yet); 1 on hard failures (blank, size mismatch, missing asset, page errors, non-determinism), or warnings with --strict.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCli } from './lib/args.mjs';
import { launchBrowser, waitForReady, watchPage } from './lib/browser.mjs';
import { hexToRgb, imageStats, scaleNearest } from './lib/image.mjs';
import { prepareOutDir } from './lib/outdir.mjs';
import { decodePng, writePng } from './lib/png.mjs';
import { c, fmt, pct, slug, table } from './lib/report.mjs';
import { resolveBase } from './lib/server.mjs';

const { values, positionals } = parseCli({
  url: { type: 'string', description: 'base URL of a running server' },
  page: { type: 'string', default: '/gallery.html', description: 'gallery page path' },
  out: { type: 'string', default: 'artifacts/art', description: 'artifact folder' },
  t: { type: 'string', default: '0', description: 'animation time (ms) passed as ?t=' },
  scale: { type: 'string', description: 'PNG upscale factor (default auto)' },
  tolerance: { type: 'string', default: '0', description: 'per-channel palette tolerance' },
  'max-off-palette': { type: 'string', default: '0', description: 'warn above this fraction of off-palette pixels' },
  determinism: { type: 'boolean', description: 'render each group twice and compare' },
  allow: { type: 'string', multiple: true, description: 'code:glob downgrade (repeatable)' },
  strict: { type: 'boolean', description: 'warnings fail too' },
  all: { type: 'boolean', description: 'print every asset' },
}, process.argv.slice(2), 'Usage: art-check.mjs [group ...]');

const tolerance = Number(values.tolerance);
const maxOff = Number(values['max-off-palette']);
const globRe = (g) => new RegExp('^' + g.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$');
const allow = [];
for (const spec of values.allow ?? []) { const i = spec.indexOf(':'); allow.push({ code: spec.slice(0, i), re: globRe(spec.slice(i + 1)) }); }
if (existsSync('scripts/art-check.config.json')) {
  for (const a of JSON.parse(readFileSync('scripts/art-check.config.json', 'utf8')).allow ?? []) allow.push({ code: a.code, re: globRe(a.asset), reason: a.reason });
}

const pageUrl = (base, hash) => {
  const u = new URL(base + values.page);
  u.searchParams.set('t', values.t);
  u.hash = hash ? '#' + hash : '';
  return u.href;
};

/** The page does not define window.__gallery at all: the gallery has not landed yet (exit 3), unlike a broken one (exit 1). */
class GalleryMissing extends Error {}
const PLACEHOLDER_MARKER = /gallery:\s*nothing yet/i; // src/dev/gallery.ts placeholder text

/** Open the gallery for one group (fresh tab so the hash is honoured), return page + data. */
async function openGroup(browser, base, group, sinkErrors) {
  const page = await browser.newPage();
  const sink = watchPage(page);
  const resp = await page.goto(pageUrl(base, group), { waitUntil: 'load' });
  if (!group) {
    await page.waitForFunction(() => window.__gallery, { timeout: 4000 }).catch(() => {});
    // "not implemented yet" only for the known placeholder page: HTTP 200, no page / network errors, and its marker text.
    // Anything else without window.__gallery (script crash, 404 asset, wrong --page, blank page) is a failure.
    if (!(await page.evaluate(() => '__gallery' in window))) {
      const text = await page.evaluate(() => document.body?.innerText ?? '');
      if (resp?.status() === 200 && sink.errors.length === 0 && PLACEHOLDER_MARKER.test(text)) { await page.close(); throw new GalleryMissing(); }
    }
  }
  try { await waitForReady(page, '__gallery', 20000); } catch (e) { throw new Error(`${e.message}${resp && resp.status() !== 200 ? `; HTTP ${resp.status()}` : ''}${sink.errors.length ? `; page errors: ${sink.errors.join(' | ')}` : ''}`); }
  await page.waitForNetworkIdle?.({ idleTime: 150, timeout: 5000 }).catch(() => {});
  const items = await page.evaluate((g) => [...document.querySelectorAll('canvas[data-asset]')]
    .filter((el) => !g || el.dataset.group === g)
    .map((el) => ({ key: el.dataset.asset, group: el.dataset.group, w: el.width, h: el.height, png: el.toDataURL('image/png') })), group);
  return { page, sink, items };
}

const buildSheet = (page, group, levels, scaleOverride) => page.evaluate(async (g, lv, forced) => {
  const els = [...document.querySelectorAll('canvas[data-asset]')].filter((el) => !g || el.dataset.group === g);
  const PAD = 8, LABEL = 28, MAXW = 1600, MAXH = 3200, HEAD = 22, TARGET = 160;
  const tiles = els.map((el, i) => {
    const m = Math.max(el.width, el.height);
    const s = forced ? Number(forced) : m <= TARGET ? Math.max(1, Math.floor(TARGET / m)) : (TARGET * 2) / m;
    return { el, level: lv[i], w: Math.max(40, Math.round(el.width * s)), h: Math.round(el.height * s), s };
  });
  const pages = [];
  let cur = null, x = PAD, y = HEAD, rowH = 0;
  const newPage = () => { cur = []; pages.push(cur); x = PAD; y = HEAD; rowH = 0; };
  newPage();
  for (const t of tiles) {
    if (x + t.w + PAD > MAXW) { x = PAD; y += rowH + LABEL + PAD; rowH = 0; }
    if (y + t.h + LABEL > MAXH && cur.length) { newPage(); }
    cur.push({ ...t, x, y });
    x += t.w + PAD; rowH = Math.max(rowH, t.h);
  }
  const out = [];
  for (const [pi, pageTiles] of pages.entries()) {
    const width = Math.min(MAXW, Math.max(320, ...pageTiles.map((t) => t.x + t.w + PAD)));
    const height = Math.max(HEAD + 40, ...pageTiles.map((t) => t.y + t.h + LABEL + PAD));
    const cv = document.createElement('canvas');
    cv.width = width; cv.height = height;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#16161a'; ctx.fillRect(0, 0, width, height);
    ctx.font = '12px monospace'; ctx.textBaseline = 'top';
    ctx.fillStyle = '#e0e0e0'; ctx.fillText(`${g || 'all'}  (${tiles.length} assets${pages.length > 1 ? `, page ${pi + 1}/${pages.length}` : ''})`, PAD, 4);
    for (const t of pageTiles) {
      for (let cy = 0; cy < t.h; cy += 8) for (let cx = 0; cx < t.w; cx += 8) {
        ctx.fillStyle = ((cx + cy) / 8) % 2 ? '#2b2b30' : '#38383e'; ctx.fillRect(t.x + cx, t.y + cy, Math.min(8, t.w - cx), Math.min(8, t.h - cy));
      }
      ctx.imageSmoothingEnabled = t.s < 1;
      ctx.drawImage(t.el, t.x, t.y, Math.round(t.el.width * t.s), t.h);
      ctx.strokeStyle = t.level === 'error' ? '#ff4444' : t.level === 'warn' ? '#ffcc33' : '#44445a';
      ctx.strokeRect(t.x - 0.5, t.y - 0.5, t.w + 1, t.h + 1);
      ctx.fillStyle = t.level === 'error' ? '#ff6666' : t.level === 'warn' ? '#ffd24d' : '#c8c8d0';
      const id = t.el.dataset.asset.slice(t.el.dataset.asset.indexOf('/') + 1);
      const maxChars = Math.max(6, Math.floor(t.w / 7));
      ctx.fillText(id.length > maxChars ? id.slice(0, maxChars - 1) + '…' : id, t.x, t.y + t.h + 3);
      ctx.fillStyle = '#8a8a96';
      ctx.fillText(`${t.el.width}x${t.el.height}${t.s !== 1 ? ' x' + (t.s >= 1 ? t.s : t.s.toFixed(2)) : ''}`, t.x, t.y + t.h + 15);
    }
    out.push(cv.toDataURL('image/png'));
  }
  return out;
}, group, levels, scaleOverride ?? null);

/** A broken registration must not pass with zero checks: reject empty or malformed manifests. */
function validateManifest(m) {
  const bad = (msg) => { throw new Error(`malformed window.__gallery: ${msg}`); };
  if (!Array.isArray(m.groups) || m.groups.length === 0 || m.groups.some((g) => typeof g !== 'string' || !g)) bad('`groups` must be a non-empty array of names');
  if (new Set(m.groups).size !== m.groups.length) bad('duplicate group names');
  if (!Array.isArray(m.assets) || m.assets.length === 0) bad('`assets` must be a non-empty array');
  const seen = new Set();
  for (const a of m.assets) {
    if (!a || typeof a.id !== 'string' || !a.id || !m.groups.includes(a.group)) bad(`asset ${JSON.stringify(a)} needs a string id and a listed group`);
    if (!Number.isInteger(a.w) || !Number.isInteger(a.h) || a.w <= 0 || a.h <= 0) bad(`asset ${a.group}/${a.id} needs positive integer w and h`);
    if (seen.has(`${a.group}/${a.id}`)) bad(`duplicate asset ${a.group}/${a.id}`);
    seen.add(`${a.group}/${a.id}`);
  }
  for (const g of m.groups) if (!m.assets.some((a) => a.group === g)) bad(`group "${g}" has no assets`);
  if (!Array.isArray(m.palette) || m.palette.length === 0 || m.palette.some((h) => typeof h !== 'string' || !/^#[0-9a-f]{6}$/i.test(h))) bad('`palette` must be a non-empty array of #rrggbb strings');
}

const fromDataUrl = (u) => Buffer.from(u.slice(u.indexOf(',') + 1), 'base64');
const sha1 = (buf) => createHash('sha1').update(buf).digest('hex').slice(0, 12);

function analyse(item, declaredMap, palette) {
  const png = decodePng(fromDataUrl(item.png));
  const st = imageStats(png.data, { width: png.width, height: png.height });
  const flags = [];
  const flag = (level, code, msg) => {
    const a = allow.find((x) => x.code === code && x.re.test(item.key));
    flags.push({ level: a ? 'info' : level, code, msg: a ? `${msg} (allowed${a.reason ? ': ' + a.reason : ''})` : msg });
  };
  const decl = declaredMap.get(item.key);
  if (!decl) flag('warn', 'undeclared', 'canvas present but not listed in __gallery.assets');
  else if (decl.w !== item.w || decl.h !== item.h) flag('error', 'size-mismatch', `canvas is ${item.w}x${item.h}, declared ${decl.w}x${decl.h}`);
  if (st.visible === 0) flag('error', 'blank', 'canvas is empty / fully transparent');
  else if (st.colors === 1) flag('warn', 'single-colour', `only one colour (${st.top[0].color})`);
  // palette: opaque pixels only (soft-alpha pixels blend, so they are reported separately)
  let off = 0, opaque = 0;
  const offenders = [];
  for (const [key, count] of st.colorMap) {
    const r = key >> 16, g = (key >> 8) & 255, b = key & 255;
    let best = 1e9, bestHex = '';
    for (const [i, p] of palette.entries()) {
      const d = Math.max(Math.abs(p[0] - r), Math.abs(p[1] - g), Math.abs(p[2] - b));
      if (d < best) { best = d; bestHex = palette.hex[i]; }
    }
    if (best > tolerance) offenders.push({ color: '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join(''), count, nearest: bestHex, distance: best });
  }
  // counts in colorMap include semi-transparent pixels; approximate share over visible pixels
  for (const o of offenders) off += o.count;
  opaque = st.visible;
  offenders.sort((a, b) => b.count - a.count);
  const offPct = opaque ? off / opaque : 0;
  if (st.visible && offPct > maxOff) {
    const w = offenders.slice(0, 3).map((o) => `${o.color}x${o.count}->${o.nearest}(d${o.distance})`).join(' ');
    flag('warn', 'off-palette', `${pct(offPct)} of pixels off the master palette (${offenders.length} colours); worst: ${w}`);
  }
  if (st.visible && st.colors > 1) {
    if (st.meanLuma < 0.03 && st.maxLuma < 0.1) flag('warn', 'all-black', `almost black: mean luma ${fmt(st.meanLuma, 3)}, max ${fmt(st.maxLuma, 3)}`);
    if (st.contrast < 0.1 && st.meanLuma > 0.45) flag('warn', 'washed-out', `low contrast ${fmt(st.contrast, 3)} at mean luma ${fmt(st.meanLuma, 2)}`);
  }
  return {
    key: item.key, group: item.group, w: item.w, h: item.h, declared: decl ? { w: decl.w, h: decl.h } : null,
    visiblePct: st.pixels ? st.visible / st.pixels : 0, softAlphaPct: st.pixels ? st.semi / st.pixels : 0,
    colors: st.colors, offPalettePct: offPct, offenders: offenders.slice(0, 5),
    meanLuma: st.meanLuma, contrast: st.contrast, maxLuma: st.maxLuma, sha1: sha1(Buffer.from(png.data)),
    flags, _png: png,
  };
}

let base, browser;
const report = { url: null, page: values.page, t: Number(values.t), palette: 0, groups: [], assets: [], pageErrors: [], summary: {} };
let hardFail = false;
let placeholder = false; // the known placeholder gallery: exit 3 after cleanup, no report
let outReady = false; // report.json is only written into a directory that prepareOutDir accepted
try {
  prepareOutDir(values.out); // first: a refused --out must stop everything before any file is written
  outReady = true;
  base = await resolveBase(values.url, process.cwd());
  report.url = base.url;
  browser = await launchBrowser();

  // 1. manifest from the un-filtered page
  const first = await openGroup(browser, base.url, null);
  const manifest = await first.page.evaluate(() => JSON.parse(JSON.stringify({ groups: window.__gallery.groups, assets: window.__gallery.assets, palette: window.__gallery.palette, errors: window.__gallery.errors ?? [] })));
  validateManifest(manifest);
  for (const e of manifest.errors) report.pageErrors.push(`__gallery.errors: ${e}`);
  report.pageErrors.push(...first.sink.errors);
  await first.page.close();
  const palette = manifest.palette.map(hexToRgb);
  palette.hex = manifest.palette.map((h) => h.toLowerCase());
  report.palette = palette.length;
  const wanted = positionals.length ? positionals : manifest.groups;
  const unknown = wanted.filter((g) => !manifest.groups.includes(g));
  if (unknown.length) throw new Error(`unknown group(s): ${unknown.join(', ')}. Available: ${manifest.groups.join(', ')}`);
  const declaredMap = new Map(manifest.assets.map((a) => [`${a.group}/${a.id}`, a]));
  for (const a of manifest.assets) if (!declaredMap.has(a.id)) declaredMap.set(a.id, a);

  for (const group of wanted) {
    const { page, sink, items } = await openGroup(browser, base.url, group);
    if (!items.length) throw new Error(`group "${group}" rendered no <canvas data-asset> elements on ${values.page}#${group}`);
    const results = items.map((it) => analyse(it, declaredMap, palette));
    // declared but not rendered
    for (const a of manifest.assets.filter((x) => x.group === group)) {
      if (!items.some((it) => it.key === `${a.group}/${a.id}` || it.key === a.id)) {
        results.push({ key: `${a.group}/${a.id}`, group, w: 0, h: 0, declared: { w: a.w, h: a.h }, colors: 0, offPalettePct: 0, offenders: [], meanLuma: 0, contrast: 0, flags: [{ level: 'error', code: 'missing', msg: 'declared in __gallery.assets but no <canvas data-asset> on the page' }] });
      }
    }
    if (values.determinism) {
      const again = await openGroup(browser, base.url, group);
      const h2 = new Map(again.items.map((it) => [it.key, sha1(Buffer.from(decodePng(fromDataUrl(it.png)).data))]));
      for (const r of results) if (r.sha1 && h2.get(r.key) !== r.sha1) r.flags.push({ level: 'error', code: 'non-deterministic', msg: 'pixels differ between two renders at the same ?t=' });
      await again.page.close();
    }
    const dir = join(values.out, slug(group));
    const used = new Set();
    for (const [i, r] of results.entries()) {
      if (!r._png) continue;
      const m = Math.max(r.w, r.h);
      const k = values.scale ? Number(values.scale) : Math.max(1, Math.min(16, Math.floor(384 / m)));
      const up = k > 1 ? scaleNearest(r._png.data, r.w, r.h, k) : { width: r.w, height: r.h, data: r._png.data };
      let file = slug(r.key.slice(r.key.indexOf('/') + 1));
      for (let n = 2; used.has(file); n++) file = `${slug(r.key.slice(r.key.indexOf('/') + 1))}-${n}`; // distinct ids that slug alike
      used.add(file);
      writePng(join(dir, `${file}.png`), up.width, up.height, up.data);
    }
    const levels = items.map((it) => {
      const r = results.find((x) => x.key === it.key);
      return r?.flags.some((f) => f.level === 'error') ? 'error' : r?.flags.some((f) => f.level === 'warn') ? 'warn' : 'ok';
    });
    const sheets = await buildSheet(page, group, levels, values.scale);
    sheets.forEach((s, i) => { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, sheets.length > 1 ? `_sheet-${i + 1}.png` : '_sheet.png'), fromDataUrl(s)); });
    report.pageErrors.push(...sink.errors);
    await page.close();
    for (const r of results) { delete r._png; report.assets.push(r); }
    report.groups.push({ group, assets: results.length, errors: results.filter((r) => r.flags.some((f) => f.level === 'error')).length, warnings: results.filter((r) => r.flags.some((f) => f.level === 'warn') && !r.flags.some((f) => f.level === 'error')).length });
  }
} catch (e) {
  if (e instanceof GalleryMissing) placeholder = true;
  else {
    console.error(c.red(`art-check: ${e.message}`));
    report.fatal = e.message;
    hardFail = true;
  }
} finally {
  await browser?.close();
  await base?.close();
}
if (placeholder) {
  console.log(c.yellow(`art:check: gallery not implemented: ${values.page} is still the "gallery: nothing yet" placeholder (no window.__gallery); nothing to check (exit 3)`));
  process.exit(3);
}

// ---- report ----------------------------------------------------------------------------------------------------
const rows = report.assets.filter((r) => values.all || r.flags.some((f) => f.level === 'error' || f.level === 'warn'));
if (rows.length) {
  table(['asset', 'size', 'colors', 'off-pal', 'luma', 'contrast', 'flags'], rows.map((r) => [
    r.key, `${r.w}x${r.h}`, r.colors, pct(r.offPalettePct), fmt(r.meanLuma, 2), fmt(r.contrast, 2),
    r.flags.map((f) => (f.level === 'error' ? c.red : f.level === 'warn' ? c.yellow : c.dim)(f.code)).join(' '),
  ]));
  console.log('');
  for (const r of rows) for (const f of r.flags.filter((x) => x.level !== 'info')) console.log(`${f.level === 'error' ? c.red('ERROR') : c.yellow('warn ')} ${r.key}: [${f.code}] ${f.msg}`);
  console.log('');
}
if (report.groups.length) table(['group', 'assets', 'errors', 'warnings'], report.groups.map((g) => [g.group, g.assets, g.errors ? c.red(g.errors) : 0, g.warnings ? c.yellow(g.warnings) : 0]));
for (const e of [...new Set(report.pageErrors)]) console.log(c.red(`page error: ${e}`));

const errors = report.assets.filter((r) => r.flags.some((f) => f.level === 'error')).length;
const warnings = report.assets.filter((r) => r.flags.some((f) => f.level === 'warn')).length;
report.summary = { assets: report.assets.length, errors, warnings, pageErrors: report.pageErrors.length };
if (outReady) writeFileSync(join(values.out, 'report.json'), JSON.stringify(report, null, 2));
const fail = hardFail || errors > 0 || report.pageErrors.length > 0 || (values.strict && warnings > 0);
console.log(`\nart:check ${fail ? c.red('FAILED') : c.green('ok')}: ${report.assets.length} assets, ${errors} with errors, ${warnings} with warnings, ${report.pageErrors.length} page errors -> ${values.out}/ (report.json, <group>/_sheet.png)`);
process.exit(fail ? 1 : 0);
