// Asset catalog dev page (/catalog.html): browse every gallery entry with search, zoom, backgrounds, a shared
// animation clock and a detail panel (scrub, frame step, draw time, PNG export), plus an overview of which art areas
// have shipped assets. Reads the same `src/render/**/gallery.ts` modules as /gallery.html, whose DOM contract the
// tooling depends on; this page has none of its own.

import { buildCatalog, matches, type CatalogEntry, type CatalogItem } from './model';

type Child = Node | string;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  el.append(...children);
  return el;
}

const ZOOMS = ['auto', 1, 2, 3, 4, 6] as const;
const BACKGROUNDS = ['checker', 'crypt', 'bone', 'magenta'] as const;
const SPEEDS = [0.25, 0.5, 1, 2] as const;
/** Pixel animations step at 8-12 fps; 15 fps redraws keep a grid of lit scenes responsive. */
const FRAME_MS = 1000 / 15;
const STEP_MS = 1000 / 12;
const SCRUB_MAX_MS = 6000;
const DETAIL_WIDTH = 640;

const modules = import.meta.glob<{ galleryEntries?: CatalogEntry[]; galleryEvict?: () => void }>('../../render/**/gallery.ts', { eager: true });
const catalog = buildCatalog(modules);
const settings = { zoom: 'auto' as (typeof ZOOMS)[number], background: 'checker' as (typeof BACKGROUNDS)[number], playing: true, speed: 1 as (typeof SPEEDS)[number] };
let clock = 0;
const errors = new Map<string, string>();
const drawTimes = new Map<string, number>();

interface Live {
  readonly item: CatalogItem;
  readonly ctx: CanvasRenderingContext2D;
  visible: boolean;
  drawn: boolean;
  /** what `entry.prepare()` loaded is held (one `release()` gives it back) */
  held?: boolean;
  preparing?: boolean;
  gone?: boolean;
}
const live = new Set<Live>();

// Entries that decode their art when shown (assets v2: the pack is gigabytes decoded) are prepared a few at a time,
// held while their card is on screen and animating, and given back when it leaves or the view changes.
const PREPARE_CONCURRENCY = 4;
const waiting: Live[] = [];
let preparing = 0;
function pump(): void {
  while (preparing < PREPARE_CONCURRENCY && waiting.length > 0) {
    const l = waiting.shift()!;
    if (l.gone) {
      l.preparing = false;
      continue;
    }
    preparing++;
    void l.item.entry.prepare!().then(
      () => {
        preparing--;
        l.preparing = false;
        l.held = true;
        if (l.gone) release(l);
        else draw(l);
        pump();
      },
      (err: unknown) => {
        preparing--;
        l.preparing = false;
        errors.set(l.item.key, `prepare failed: ${err instanceof Error ? err.message : String(err)}`);
        pump();
      },
    );
  }
}
function release(l: Live): void {
  if (!l.held) return;
  l.held = false;
  l.item.entry.release?.();
}
/** Forget a card: give back what it holds. */
function drop(l: Live): void {
  l.gone = true;
  release(l);
  live.delete(l);
}

function draw(live: Live): void {
  const { item, ctx } = live;
  if (errors.has(item.key)) return;
  if (item.entry.prepare && !live.held) {
    if (!live.preparing) {
      live.preparing = true;
      waiting.push(live);
      pump();
    }
    return;
  }
  const began = performance.now();
  try {
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, item.entry.w, item.entry.h);
    item.entry.draw(ctx, clock);
  } catch (err) {
    errors.set(item.key, err instanceof Error ? err.message : String(err));
    ctx.canvas.closest('.card')?.classList.add('failed');
    console.error(`catalog: draw failed ${item.key}`, err);
  } finally {
    ctx.restore();
  }
  const ms = performance.now() - began;
  drawTimes.set(item.key, (drawTimes.get(item.key) ?? ms) * 0.8 + ms * 0.2);
  live.drawn = true;
  // a still keeps its pixels on the canvas: its sheets can go
  if (!item.entry.animated) release(live);
}

const scaleOf = (entry: CatalogEntry): number => (settings.zoom === 'auto' ? Math.max(1, Math.round(entry.scale ?? 3)) : settings.zoom);

function assetCanvas(item: CatalogItem, scale: number): { canvas: HTMLCanvasElement; live: Live } {
  const canvas = h('canvas', { class: 'sprite', width: String(item.entry.w), height: String(item.entry.h) });
  canvas.style.width = `${item.entry.w * scale}px`;
  canvas.style.aspectRatio = `${item.entry.w} / ${item.entry.h}`;
  return { canvas, live: { item, ctx: canvas.getContext('2d')!, visible: false, drawn: false } };
}

function select<T extends string | number>(label: string, options: readonly T[], value: T, name: (o: T) => string, change: (v: T) => void): HTMLLabelElement {
  const el = h('select', { 'aria-label': label }, ...options.map((o) => h('option', { value: String(o) }, name(o))));
  el.value = String(value);
  el.addEventListener('change', () => change(options.find((o) => String(o) === el.value) ?? value));
  return h('label', {}, `${label} `, el);
}

function button(text: string, click: () => void): HTMLButtonElement {
  const el = h('button', { type: 'button' }, text);
  el.addEventListener('click', click);
  return el;
}

const facts = (rows: Record<string, string>): HTMLTableElement =>
  h('table', { class: 'facts' }, ...Object.entries(rows).map(([k, v]) => h('tr', {}, h('th', { scope: 'row' }, k), h('td', {}, v))));

// ---- layout -------------------------------------------------------------------------------------------------------

const root = document.getElementById('catalog')!;
const search = h('input', { type: 'search', placeholder: 'Search id, label or source (e.g. skeleton, hero attack, nine)', 'aria-label': 'Search assets' });
const count = h('span', { class: 'muted' });
const playButton = button('Pause', () => setPlaying(!settings.playing));
function setPlaying(on: boolean): void {
  settings.playing = on;
  playButton.textContent = on ? 'Pause' : 'Play';
}
const header = h(
  'header',
  {},
  h('h1', {}, 'DungeonSlash asset catalog'),
  search,
  select('Zoom', ZOOMS, settings.zoom, (z) => (z === 'auto' ? 'entry scale' : `${z}x`), (z) => {
    settings.zoom = z;
    refresh();
  }),
  select('Background', BACKGROUNDS, settings.background, (b) => b, (b) => {
    settings.background = b;
    document.body.dataset.bg = b;
  }),
  playButton,
  select('Speed', SPEEDS, settings.speed, (s) => `${s}x`, (s) => {
    settings.speed = s;
  }),
  count,
  h('span', { class: 'links' }, h('a', { href: './gallery.html' }, 'gallery.html'), h('a', { href: './jukebox.html' }, 'jukebox'), h('a', { href: './' }, 'game')),
);
const nav = h('nav', { 'aria-label': 'Groups' });
const main = h('main', { 'aria-live': 'polite' });
const aside = h('aside', { 'aria-label': 'Selected asset' });
document.body.dataset.bg = settings.background;
root.replaceChildren(header, nav, main, aside);

type View = { kind: 'overview' } | { kind: 'group'; name: string } | { kind: 'search'; query: string };
let view: View = { kind: 'overview' };
let selected: string | undefined;

const observer = new IntersectionObserver(
  (records) => {
    for (const r of records) {
      const l = (r.target as HTMLElement & { live?: Live }).live;
      if (l === undefined) continue;
      l.visible = r.isIntersecting;
      if (l.visible && !l.drawn) draw(l);
      else if (!l.visible) release(l);
    }
  },
  { rootMargin: '200px' },
);

function renderNav(): void {
  const navButton = (label: string, n: string, active: boolean, go: () => void): HTMLButtonElement => {
    const el = button('', go);
    el.append(label, h('span', { class: 'muted' }, n));
    el.classList.toggle('active', active);
    return el;
  };
  nav.replaceChildren(
    navButton('overview', '', view.kind === 'overview', () => go({ kind: 'overview' })),
    h('h2', {}, 'Groups'),
    ...catalog.groups.map((g) => navButton(g.name, ` ${g.keys.length}`, view.kind === 'group' && view.name === g.name, () => go({ kind: 'group', name: g.name }))),
    h('h2', {}, 'Areas'),
    ...catalog.areas.map((a) => {
      const el = navButton(a.name, ` ${a.keys.length || '-'}`, view.kind === 'search' && view.query === a.dir, () => {
        search.value = a.dir;
        go({ kind: 'search', query: a.dir });
      });
      el.title = `${a.owner}: ${a.scope}`;
      if (a.keys.length === 0) el.classList.add('empty');
      return el;
    }),
  );
}

/** `thumb` cards fit a 160 px box (the overview strips); others use the zoom. */
function card(item: CatalogItem, thumb = false): HTMLElement {
  const scale = thumb ? Math.min(scaleOf(item.entry), 160 / Math.max(item.entry.w, item.entry.h)) : scaleOf(item.entry);
  const { canvas, live: l } = assetCanvas(item, scale);
  const el = h('button', { type: 'button', class: 'card', 'data-key': item.key }) as HTMLButtonElement & { live?: Live };
  el.live = l;
  live.add(l);
  const meta = `${item.entry.w}×${item.entry.h}${item.entry.animated ? ' · animated' : ''}`;
  el.append(h('span', { class: 'art' }, canvas), h('span', { class: 'id' }, item.entry.id), h('span', { class: 'meta muted' }, meta));
  if (item.entry.label) el.append(h('span', { class: 'label' }, item.entry.label));
  el.classList.toggle('selected', item.key === selected);
  el.classList.toggle('failed', errors.has(item.key));
  el.addEventListener('click', () => openDetail(item.key));
  observer.observe(el);
  return el;
}

function overview(): HTMLElement[] {
  const items = [...catalog.items.values()];
  const shipped = catalog.areas.filter((a) => a.keys.length > 0).length;
  const stats = h(
    'div',
    { class: 'stats' },
    ...[
      [String(items.length), 'assets'],
      [String(items.filter((i) => i.entry.animated).length), 'animated'],
      [String(catalog.groups.length), 'groups'],
      [`${shipped}/${catalog.areas.length}`, 'art areas with assets'],
      [String(errors.size), 'draw errors'],
    ].map(([n, label]) => h('div', { class: 'stat' }, h('b', {}, n!), h('span', { class: 'muted' }, label!))),
  );
  const areaRows = catalog.areas.map((a) => {
    const thumbs = h('div', { class: 'strip' }, ...a.keys.slice(0, 12).map((key) => card(catalog.items.get(key)!, true)));
    const row = h(
      'section',
      { class: `area${a.keys.length === 0 ? ' empty' : ''}` },
      h('h3', {}, a.name, h('span', { class: 'muted' }, ` · ${a.owner} · src/${a.dir}/`)),
      h('p', { class: 'muted' }, a.scope || 'not in the ownership map'),
      a.keys.length === 0 ? h('p', { class: 'pending' }, 'No gallery entries yet') : h('p', {}, `${a.keys.length} assets from ${a.modules.join(', ')}`),
      ...(a.keys.length === 0 ? [] : [thumbs]),
    );
    return row;
  });
  const problems = [
    ...catalog.duplicates.map((k) => `duplicate asset ${k} (later registration dropped)`),
    ...[...errors].map(([k, m]) => `${k}: ${m}`),
  ];
  return [
    h('h2', {}, 'Overview'),
    stats,
    ...(problems.length === 0 ? [] : [h('ul', { class: 'problems' }, ...problems.map((p) => h('li', {}, p)))]),
    ...areaRows,
  ];
}

function refresh(): void {
  observer.disconnect();
  for (const l of [...live]) drop(l);
  for (const mod of Object.values(modules)) mod.galleryEvict?.();
  renderNav();
  let body: HTMLElement[];
  if (view.kind === 'overview') {
    body = overview();
    count.textContent = `${catalog.items.size} assets`;
  } else {
    const items =
      view.kind === 'group'
        ? (catalog.groups.find((g) => g.name === (view as { name: string }).name)?.keys ?? []).map((k) => catalog.items.get(k)!)
        : [...catalog.items.values()].filter((i) => matches(i, (view as { query: string }).query));
    count.textContent = `${items.length} shown`;
    body = [
      h('h2', {}, view.kind === 'group' ? view.name : `Search "${view.query}"`),
      items.length === 0 ? h('p', { class: 'muted' }, 'Nothing here yet.') : h('div', { class: 'cards' }, ...items.map((i) => card(i))),
    ];
  }
  main.replaceChildren(...body);
  main.scrollTop = 0;
  if (selected !== undefined) openDetail(selected);
  else aside.replaceChildren(h('p', { class: 'muted' }, 'Pick an asset to inspect it: scrub its animation, step frames, see its draw time, export a PNG. The URL hash links to it.'));
}

function go(next: View): void {
  view = next;
  if (next.kind !== 'search') search.value = '';
  history.replaceState(null, '', next.kind === 'group' ? `#${encodeURIComponent(next.name)}` : next.kind === 'overview' ? '#' : location.hash);
  refresh();
}

let detailLive: Live | undefined;
function openDetail(key: string): void {
  const item = catalog.items.get(key);
  if (item === undefined) return;
  if (detailLive) drop(detailLive);
  selected = key;
  for (const el of main.querySelectorAll<HTMLElement>('.card')) el.classList.toggle('selected', el.dataset.key === key);
  history.replaceState(null, '', `#${key.split('/').map(encodeURIComponent).join('/')}`);
  const { entry } = item;
  const scale = Math.max(1, Math.min(8, Math.floor(DETAIL_WIDTH / entry.w)));
  const { canvas, live: l } = assetCanvas(item, scale);
  l.visible = true;
  detailLive = l;
  live.add(l);
  draw(l);

  const time = h('span', { class: 'muted time' });
  const scrub = h('input', { type: 'range', min: '0', max: String(SCRUB_MAX_MS), step: '1', 'aria-label': 'Animation time' });
  const drawMs = h('td', {});
  const sync = (): void => {
    time.textContent = `t = ${Math.round(clock)} ms`;
    scrub.value = String(Math.round(clock) % SCRUB_MAX_MS);
    const ms = drawTimes.get(key);
    drawMs.textContent = ms === undefined ? '-' : `${ms.toFixed(1)} ms`;
  };
  detailSync = sync;
  scrub.addEventListener('input', () => {
    setPlaying(false);
    clock = Number(scrub.value);
    redrawAll();
  });
  const step = (by: number): void => {
    setPlaying(false);
    clock = Math.max(0, clock + by * STEP_MS);
    redrawAll();
  };
  const savePng = (): void => {
    const s = Math.max(4, scale);
    const out = h('canvas', { width: String(entry.w * s), height: String(entry.h * s) });
    const ctx = out.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(canvas, 0, 0, out.width, out.height);
    const a = h('a', { href: out.toDataURL('image/png'), download: `${entry.group}-${entry.id}-t${Math.round(clock)}.png` });
    a.click();
  };
  const copy = button('Copy key', () => {
    void navigator.clipboard.writeText(key).then(() => (copy.textContent = 'Copied'));
  });
  const area = catalog.areas.find((a) => a.name === item.area);
  const table = facts({
    group: entry.group,
    size: `${entry.w} × ${entry.h} px (gallery scale ${entry.scale ?? 3}x)`,
    animated: entry.animated ? 'yes (redrawn with the clock)' : 'no (drawn once)',
    source: `src/${item.source}`,
    area: area ? `${area.name} · ${area.owner}` : item.area,
  });
  table.append(h('tr', {}, h('th', { scope: 'row' }, 'draw time'), drawMs));
  aside.replaceChildren(
    h('h2', {}, item.key),
    ...(entry.label ? [h('p', { class: 'note' }, entry.label)] : []),
    h('div', { class: 'stage' }, canvas),
    ...(entry.animated
      ? [h('div', { class: 'row' }, button('◀ frame', () => step(-1)), playButtonMirror(), button('frame ▶', () => step(1)), time), h('div', { class: 'row' }, scrub)]
      : []),
    h('div', { class: 'row' }, copy, button('Save PNG', savePng), h('a', { href: `./gallery.html#${encodeURIComponent(entry.group)}` }, 'in gallery.html')),
    table,
    ...(errors.has(key) ? [h('p', { class: 'error' }, errors.get(key)!)] : []),
  );
  sync();
}

function playButtonMirror(): HTMLButtonElement {
  return button('play / pause', () => setPlaying(!settings.playing));
}

let detailSync: (() => void) | undefined;
function redrawAll(): void {
  for (const l of live) if (l.visible && (l.item.entry.animated || !l.drawn)) draw(l);
  detailSync?.();
}

let last = performance.now();
let lastDraw = 0;
function loop(now: number): void {
  requestAnimationFrame(loop);
  if (settings.playing) clock += (now - last) * settings.speed;
  last = now;
  if (!settings.playing || now - lastDraw < FRAME_MS) return;
  lastDraw = now;
  redrawAll();
}
requestAnimationFrame(loop);

let searchTimer: ReturnType<typeof setTimeout> | undefined;
search.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    const query = search.value.trim();
    view = query === '' ? { kind: 'overview' } : { kind: 'search', query };
    refresh();
  }, 150);
});

/** `#group`, `#group/id` or empty (overview): pasted links and the back button. */
function follow(): void {
  const hash = location.hash.slice(1).split('/').map(decodeURIComponent).join('/');
  const item = catalog.items.get(hash);
  if (item !== undefined) {
    view = { kind: 'group', name: item.entry.group };
    selected = item.key;
  } else if (catalog.groups.some((g) => g.name === hash)) view = { kind: 'group', name: hash };
  else view = { kind: 'overview' };
  search.value = '';
  refresh();
}
window.addEventListener('hashchange', follow);
follow();
