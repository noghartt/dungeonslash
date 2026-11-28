// Art gallery dev page (/gallery.html). Renders every generated asset for review.
//
// Contract (docs/ART_DIRECTION.md "Gallery"; consumed by tooling — keep it stable):
//   * Entries come from every `src/render/**/gallery.ts` exporting `galleryEntries: GalleryEntry[]`.
//   * Each asset is a `<canvas data-asset="<group>/<id>" data-group="<group>">` at native size, CSS-upscaled
//     with `image-rendering: pixelated`, plus a caption.
//   * `gallery.html#<group>` shows one group; no hash shows all. `?t=<ms>` freezes animation time.
//   * `window.__gallery = { ready, groups, assets, palette, t, errors }` (see GalleryState).

import type { GalleryEntry, GalleryState } from '../render/pixel/gallery-types';
import { PALETTE_HEX } from '../render/pixel/palette';

declare global {
  interface Window {
    __gallery: GalleryState;
  }
}

const GROUP_ORDER = ['palette', 'toolkit', 'styleframe'];

const modules = import.meta.glob<{ galleryEntries?: GalleryEntry[] }>('../render/**/gallery.ts', { eager: true });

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
  const app = document.getElementById('app')!;
  app.textContent = '';
  const want = decodeURIComponent(location.hash.replace(/^#/, ''));
  const shown = want && groups.includes(want) ? [want] : groups;
  mounted = [];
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
      mounted.push({ entry, ctx, failed: false, visible: true });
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
  for (const m of mounted) drawOne(m, t0);
  state.ready = true;

  if (frozenT === null && mounted.some((m) => m.entry.animated)) {
    // only animate what is on screen
    observer = new IntersectionObserver((records) => {
      for (const r of records) {
        const m = mounted.find((x) => x.ctx.canvas === r.target);
        if (m) m.visible = r.isIntersecting;
      }
    });
    for (const m of mounted) if (m.entry.animated) observer.observe(m.ctx.canvas);
    let last = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - last < FRAME_MS) return;
      last = now;
      const t = now - start;
      for (const m of mounted) if (m.entry.animated && m.visible) drawOne(m, t);
    };
    raf = requestAnimationFrame(loop);
  }
}

window.addEventListener('hashchange', mount);
mount();
