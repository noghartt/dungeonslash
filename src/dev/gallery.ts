// Art gallery dev page (/gallery.html). Renders every generated asset for review.
//
// Contract (docs/ART_DIRECTION.md "Gallery"; consumed by tooling — keep it stable):
//   * Entries come from every `src/render/**/gallery.ts` exporting `galleryEntries: GalleryEntry[]`.
//   * Each asset is a `<canvas data-asset="<group>/<id>" data-group="<group>">` at native size, CSS-upscaled
//     with `image-rendering: pixelated`, plus a caption.
//   * `gallery.html#<group>` shows one group; no hash shows all. `?t=<ms>` freezes animation time.
//   * `window.__gallery = { ready, groups, assets, palette, t, errors }` (see GalleryState).

import type { GalleryEntry, GalleryEvict, GalleryState } from '../render/pixel/gallery-types';
import { PALETTE_HEX } from '../render/pixel/palette';
import { v2DecodedBytes, v2Status } from '../render/v2/store';

declare global {
  interface Window {
    __gallery: GalleryState;
  }
}

const GROUP_ORDER = ['palette', 'toolkit', 'styleframe'];

const modules = import.meta.glob<{ galleryEntries?: GalleryEntry[]; galleryEvict?: GalleryEvict }>('../render/**/gallery.ts', { eager: true });

function collect(): GalleryEntry[] {
  const seen = new Set<string>();
  const out: GalleryEntry[] = [];
  for (const path of Object.keys(modules).sort()) {
    for (const e of modules[path]!.galleryEntries ?? []) {
      const key = `${e.group}/${e.id}`;
      if (seen.has(key)) {
        console.error(`gallery: duplicate asset ${key} (in ${path})`);
        continue;
      }
      seen.add(key);
      out.push(e);
    }
  }
  return out;
}

function groupRank(g: string): number {
  const i = GROUP_ORDER.indexOf(g);
  return i < 0 ? GROUP_ORDER.length : i;
}

const entries = collect();
const groups = [...new Set(entries.map((e) => e.group))].sort((a, b) => groupRank(a) - groupRank(b) || a.localeCompare(b));
const tParam = new URLSearchParams(location.search).get('t');
const frozenT = tParam !== null && tParam !== '' && Number.isFinite(Number(tParam)) ? Number(tParam) : null;

const state: GalleryState = { ready: false, groups, assets: [], palette: [...PALETTE_HEX], t: frozenT, errors: [] };
window.__gallery = state;
// tools: what the v2 pack holds decoded now and at most (bytes), and the files that could not be decoded
(window as unknown as { __galleryDecoded: () => { now: number; peak: number; failed: string[] } }).__galleryDecoded = () => ({ ...v2DecodedBytes(), failed: v2Status().failed });

const style = document.createElement('style');
style.textContent = `
  html, body { margin: 0; background: #0b0a10; color: #cbbd98; font: 12px/1.3 ui-monospace, Menlo, monospace; }
  html { scrollbar-width: none; } ::-webkit-scrollbar { display: none; }
  .group { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-start; margin-bottom: 16px; }
  .group-title { margin: 8px; font-size: 14px; color: #e4d9b8; letter-spacing: 2px; text-transform: uppercase; }
  figure { margin: 0; }
  canvas { display: block; image-rendering: pixelated; image-rendering: crisp-edges; background: #050408; }
  figcaption { padding: 2px 4px 0; color: #8d7c60; }
  figcaption b { color: #cbbd98; font-weight: normal; }
  nav { padding: 8px; border-top: 1px solid #272432; }
  nav a { color: #ae9e7c; margin-right: 12px; text-decoration: none; }
  nav a.on { color: #f5efda; text-decoration: underline; }
  .err { color: #e2543c; }
`;
document.head.appendChild(style);

interface Mounted {
  entry: GalleryEntry;
  ctx: CanvasRenderingContext2D;
  failed: boolean;
  visible: boolean;
  /** what `entry.prepare()` loaded is held (paired with one `release()`); entries without `prepare` always are */
  held: boolean;
  /** a prepare in flight */
  preparing: boolean;
}

/** Entries prepared at once (their decoded sheets are what the page holds while it draws them). */
const PREPARE_CONCURRENCY = 4;
/** Bumped by every mount: work of an older mount stops and gives back what it took. */
let generation = 0;

function releaseOne(m: Mounted): void {
  if (!m.held || !m.entry.prepare) return;
  m.held = false;
  try {
    m.entry.release?.();
  } catch (err) {
    console.error(`gallery: release failed ${m.entry.group}/${m.entry.id}`, err);
  }
}

/** Prepare an entry (if it needs it); false when the mount it belongs to is gone or it failed. */
async function prepareOne(m: Mounted, gen: number): Promise<boolean> {
  if (m.held) return true;
  if (!m.entry.prepare) return (m.held = true);
  m.preparing = true;
  try {
    await m.entry.prepare();
  } catch (err) {
    m.preparing = false;
    m.failed = true;
    const msg = `${m.entry.group}/${m.entry.id}: prepare failed: ${err instanceof Error ? err.message : String(err)}`;
    state.errors.push(msg);
    console.error(`gallery: ${msg}`, err);
    return false;
  }
  m.preparing = false;
  m.held = true;
  if (gen !== generation) {
    releaseOne(m);
    return false;
  }
  return true;
}

/** Leave the shown entries: give back what they hold and let every module drop what nothing shows any more. */
function unmountAll(): void {
  for (const m of mounted) releaseOne(m);
  mounted = [];
  for (const mod of Object.values(modules)) {
    try {
      mod.galleryEvict?.();
    } catch (err) {
      console.error('gallery: evict failed', err);
    }
  }
}
let mounted: Mounted[] = [];
let raf = 0;
let observer: IntersectionObserver | undefined;
const start = performance.now();
/** Live animation rate: pixel animations step at 8-12 fps, so 15 fps redraws are plenty and keep the page responsive. */
const FRAME_MS = 1000 / 15;

function drawOne(m: Mounted, t: number): void {
  if (m.failed) return;
  const { entry, ctx } = m;
  try {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, entry.w, entry.h);
    entry.draw(ctx, t);
    ctx.restore();
  } catch (err) {
    ctx.restore();
    m.failed = true;
    const msg = `${entry.group}/${entry.id}: ${err instanceof Error ? err.message : String(err)}`;
    state.errors.push(msg);
    console.error(`gallery: draw failed ${msg}`, err);
  }
}

function mount(): void {
  cancelAnimationFrame(raf);
  observer?.disconnect();
  const gen = ++generation;
  unmountAll();
  const app = document.getElementById('app')!;
  app.textContent = '';
  const want = decodeURIComponent(location.hash.replace(/^#/, ''));
  const shown = want && groups.includes(want) ? [want] : groups;
  state.ready = false;
  state.assets = [];

  for (const g of shown) {
    if (shown.length > 1) {
      const h = document.createElement('h2');
      h.className = 'group-title';
      h.textContent = g;
      app.appendChild(h);
    }
    const sec = document.createElement('section');
    sec.className = 'group';
    sec.dataset.group = g;
    for (const entry of entries.filter((e) => e.group === g)) {
      const scale = Math.max(1, Math.round(entry.scale ?? 3));
      const fig = document.createElement('figure');
      const canvas = document.createElement('canvas');
      canvas.width = entry.w;
      canvas.height = entry.h;
      canvas.style.width = `${entry.w * scale}px`;
      canvas.style.height = `${entry.h * scale}px`;
      canvas.dataset.asset = `${entry.group}/${entry.id}`;
      canvas.dataset.group = entry.group;
      const cap = document.createElement('figcaption');
      cap.innerHTML = `<b>${entry.id}</b> ${entry.w}×${entry.h}${entry.animated ? ' · animated' : ''}${entry.label ? ` · ${entry.label}` : ''}`;
      fig.append(canvas, cap);
      sec.appendChild(fig);
      const ctx = canvas.getContext('2d')!;
      ctx.imageSmoothingEnabled = false;
      mounted.push({ entry, ctx, failed: false, visible: !entry.prepare, held: !entry.prepare, preparing: false });
      state.assets.push({ id: entry.id, group: entry.group, w: entry.w, h: entry.h });
    }
    app.appendChild(sec);
  }
  if (want && !groups.includes(want)) {
    const p = document.createElement('p');
    p.className = 'err';
    p.textContent = `unknown group "${want}"`;
    app.prepend(p);
  }

  const nav = document.createElement('nav');
  const link = (href: string, text: string, on: boolean) => {
    const a = document.createElement('a');
    a.href = href;
    a.textContent = text;
    if (on) a.className = 'on';
    nav.appendChild(a);
  };
  link(location.pathname + location.search, 'all', shown.length > 1);
  for (const g of groups) link(`#${g}`, g, shown.length === 1 && shown[0] === g);
  app.appendChild(nav);

  const t0 = frozenT ?? 0;
  const live = frozenT === null;
  // what needs nothing is drawn at once; what needs its sheets is prepared a few at a time, drawn, and let go
  // again unless it animates on screen (the whole v2 pack decoded together is gigabytes)
  for (const m of mounted) if (!m.entry.prepare) drawOne(m, t0);
  const queue = mounted.filter((m) => m.entry.prepare);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < queue.length && gen === generation) {
      const m = queue[next++]!;
      if (!(await prepareOne(m, gen))) continue;
      drawOne(m, live ? performance.now() - start : t0);
      if (!(live && m.entry.animated && m.visible)) releaseOne(m);
    }
  };
  void Promise.all(Array.from({ length: Math.min(PREPARE_CONCURRENCY, queue.length) }, worker)).then(() => {
    if (gen !== generation) return;
    state.ready = true;
    // what animates on screen now holds its sheets (the rest was let go after its first draw)
    if (live) for (const m of mounted) if (m.entry.prepare && m.entry.animated && m.visible && !m.held && !m.preparing) void prepareOne(m, gen);
  });

  if (live && mounted.some((m) => m.entry.animated)) {
    // only animate what is on screen; a prepared entry holds its sheets only while it is
    observer = new IntersectionObserver((records) => {
      for (const r of records) {
        const m = mounted.find((x) => x.ctx.canvas === r.target);
        if (!m) continue;
        m.visible = r.isIntersecting;
        if (!m.entry.prepare) continue;
        if (m.visible && !m.held && !m.preparing && state.ready) void prepareOne(m, gen);
        else if (!m.visible && !m.preparing) releaseOne(m);
      }
    });
    for (const m of mounted) if (m.entry.animated) observer.observe(m.ctx.canvas);
    let last = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - last < FRAME_MS) return;
      last = now;
      const t = now - start;
      // (not while the shown entries are still being prepared: every decoded batch moves the art epoch, and an
      // animated scene would rebuild its caches on each)
      if (!state.ready) return;
      for (const m of mounted) if (m.entry.animated && m.visible && m.held) drawOne(m, t);
    };
    raf = requestAnimationFrame(loop);
  }
}

window.addEventListener('hashchange', mount);
mount();
