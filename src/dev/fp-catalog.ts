// First-person 2.5D asset catalog (/fp-catalog.html): exploration of DungeonSlash in a Barony / Dungeonbound-like
// first-person view (docs/explore/first-person/). Follows the gallery contract so `pnpm art:check --page
// /fp-catalog.html` and `pnpm smoke` work on it:
//   * entries come from every `src/render/fp/**/catalog.ts` exporting `fpCatalogEntries: GalleryEntry[]`;
//   * each asset is a `<canvas data-asset="<group>/<id>" data-group="<group>">` at native size, CSS-upscaled;
//   * `fp-catalog.html#<group>` shows one group; `?t=<ms>` freezes animation time;
//   * `window.__gallery = { ready, groups, assets, palette, t, errors }`;
//   * extra: `window.__fpPerf` = per-entry draw time in ms (browser performance measurements for the report).

import type { GalleryEntry, GalleryState } from '../render/pixel/gallery-types';
import { PALETTE_HEX } from '../render/pixel/palette';

declare global {
  interface Window {
    __gallery: GalleryState;
    __fpPerf: Record<string, number>;
  }
}

const GROUP_ORDER = ['scenes', 'textures', 'props', 'enemies', 'viewmodels', 'particles', 'hud', 'core'];
const GROUP_NOTES: Record<string, string> = {
  scenes: 'composed first-person frames (480×270, raycast + billboards + world light + fluids + HUD)',
  textures: 'wall / floor / ceiling textures, 64 texels per cell, both biomes',
  props: 'billboard props (authored for 1:1 at rank distances)',
  enemies: 'enemy billboards at the 4 rank distances: idle / hit / dismembered / dead',
  viewmodels: "the hero's hands and equipped weapons, idle sway and attacks",
  particles: 'falling-sand blood, gore bursts, gibs, embers, fire, fog',
  hud: 'HUD and overlay pieces',
  core: 'renderer debug views',
};

const modules = import.meta.glob<{ fpCatalogEntries?: GalleryEntry[] }>('../render/fp/**/catalog.ts', { eager: true });

function collect(): GalleryEntry[] {
  const seen = new Set<string>();
  const out: GalleryEntry[] = [];
  for (const path of Object.keys(modules).sort()) {
    for (const e of modules[path]!.fpCatalogEntries ?? []) {
      const key = `${e.group}/${e.id}`;
      if (seen.has(key)) {
        console.error(`fp-catalog: duplicate asset ${key} (in ${path})`);
        continue;
      }
      seen.add(key);
      out.push(e);
    }
  }
  return out;
}

const groupRank = (g: string): number => {
  const i = GROUP_ORDER.indexOf(g);
  return i < 0 ? GROUP_ORDER.length : i;
};

const entries = collect();
const groups = [...new Set(entries.map((e) => e.group))].sort((a, b) => groupRank(a) - groupRank(b) || a.localeCompare(b));
const tParam = new URLSearchParams(location.search).get('t');
const frozenT = tParam !== null && tParam !== '' && Number.isFinite(Number(tParam)) ? Number(tParam) : null;

const state: GalleryState = { ready: false, groups, assets: [], palette: [...PALETTE_HEX], t: frozenT, errors: [] };
window.__gallery = state;
window.__fpPerf = {};

const style = document.createElement('style');
style.textContent = `
  html, body { margin: 0; background: #0b0a10; color: #cbbd98; font: 12px/1.3 ui-monospace, Menlo, monospace; }
  html { scrollbar-width: none; } ::-webkit-scrollbar { display: none; }
  header { padding: 8px 8px 0; color: #e4d9b8; } header small { color: #8d7c60; }
  .group { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-start; margin: 0 8px 16px; }
  .group-title { margin: 12px 8px 2px; font-size: 14px; color: #e4d9b8; letter-spacing: 2px; text-transform: uppercase; }
  .group-note { margin: 0 8px 8px; color: #8d7c60; }
  figure { margin: 0; }
  canvas { display: block; image-rendering: pixelated; image-rendering: crisp-edges; background: #050408; }
  figcaption { padding: 2px 4px 0; color: #8d7c60; max-width: 960px; }
  figcaption b { color: #cbbd98; font-weight: normal; }
  nav { padding: 8px; border-bottom: 1px solid #272432; }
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
const FRAME_MS = 1000 / 15;

function drawOne(m: Mounted, t: number): void {
  if (m.failed) return;
  const { entry, ctx } = m;
  const t0 = performance.now();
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
    console.error(`fp-catalog: draw failed ${msg}`, err);
  }
  window.__fpPerf[`${entry.group}/${entry.id}`] = Math.round((performance.now() - t0) * 100) / 100;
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

  const header = document.createElement('header');
  header.innerHTML = 'DungeonSlash — first-person 2.5D exploration <small>(all art generated in code; 480×270 internal)</small>';
  app.appendChild(header);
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

  for (const g of shown) {
    const h = document.createElement('h2');
    h.className = 'group-title';
    h.textContent = g;
    app.appendChild(h);
    if (GROUP_NOTES[g]) {
      const p = document.createElement('p');
      p.className = 'group-note';
      p.textContent = GROUP_NOTES[g]!;
      app.appendChild(p);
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
      const ctx = canvas.getContext('2d', { willReadFrequently: false })!;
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

  const t0 = frozenT ?? 0;
  for (const m of mounted) drawOne(m, t0);
  state.ready = true;

  if (frozenT === null && mounted.some((m) => m.entry.animated)) {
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
