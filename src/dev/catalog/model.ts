// Asset catalog model: every gallery entry with where it came from, grouped for browsing, plus the art areas of the
// ownership map so the catalog can show which ones have shipped assets. Pure: no DOM.

/**
 * The gallery contract (`src/render/pixel/gallery-types.ts` `GalleryEntry`), restated structurally so the catalog
 * does not depend on the art toolkit's files being present.
 */
export interface CatalogEntry {
  id: string;
  group: string;
  w: number;
  h: number;
  scale?: number;
  animated?: boolean;
  label?: string;
  draw(ctx: CanvasRenderingContext2D, tMs: number): void;
  /** decode what `draw` needs (gallery-types GalleryEntry.prepare); paired with one `release()` */
  prepare?(): Promise<void>;
  release?(): void;
}

export interface CatalogItem {
  /** `<group>/<id>`: the gallery's `data-asset` and the catalog's deep-link hash. */
  readonly key: string;
  readonly entry: CatalogEntry;
  /** The `gallery.ts` module that registered it, relative to `src/` (`render/pixel/gallery.ts`). */
  readonly source: string;
  /** The art area that owns the module (see {@link AREAS}). */
  readonly area: string;
}

export interface CatalogGroup {
  readonly name: string;
  readonly keys: readonly string[];
  readonly animated: number;
}

export interface Area {
  readonly name: string;
  readonly owner: string;
  /** Directory under `src/`; a module belongs to the longest matching one. */
  readonly dir: string;
  readonly scope: string;
}

export interface AreaStatus extends Area {
  readonly modules: readonly string[];
  readonly keys: readonly string[];
}

export interface Catalog {
  readonly items: ReadonlyMap<string, CatalogItem>;
  readonly groups: readonly CatalogGroup[];
  readonly areas: readonly AreaStatus[];
  /** `<group>/<id>` registered more than once (the later ones are dropped, as in the gallery). */
  readonly duplicates: readonly string[];
}

/** The art areas of docs/ARCHITECTURE.md's ownership map, in phase order. */
export const AREAS: readonly Area[] = [
  { name: 'toolkit', owner: 'art-toolkit (P1)', dir: 'render/pixel', scope: 'palette, sprite DSL, lighting, 9-slice, style frame' },
  { name: 'actors', owner: 'art-actors (P2)', dir: 'render/sprites', scope: 'hero paper-doll, 12 enemies, 6 bosses, gibs, animation set' },
  { name: 'world', owner: 'art-world (P2)', dir: 'render/env', scope: 'Ossuary + Crimson Cathedral dioramas, props, level map, village' },
  { name: 'fx', owner: 'art-world (P2)', dir: 'render/fx', scope: 'lighting presets, particles, decals, shake, hit-stop' },
  { name: 'icons', owner: 'art-ui (P2)', dir: 'render/icons', scope: 'item icons, status/wound icons, ornaments, cursors, body diagram' },
  { name: 'scenes', owner: 'ui-battle (P3)', dir: 'render/scenes', scope: 'battle, room and village scenes' },
];

/** Same order as the gallery page: palette, toolkit and style frame first, then alphabetical. */
export const GROUP_ORDER: readonly string[] = ['palette', 'toolkit', 'styleframe'];

const groupRank = (group: string): number => {
  const i = GROUP_ORDER.indexOf(group);
  return i < 0 ? GROUP_ORDER.length : i;
};

/** `../../render/pixel/gallery.ts` (a glob key from `src/dev/catalog/`) -> `render/pixel/gallery.ts`. */
export const sourceOf = (globPath: string): string => globPath.replace(/^(\.\.\/)+/, '');

export function areaOf(source: string, areas: readonly Area[] = AREAS): string {
  let best: Area | undefined;
  for (const area of areas) {
    if (source.startsWith(`${area.dir}/`) && (best === undefined || area.dir.length > best.dir.length)) best = area;
  }
  return best?.name ?? source.split('/').slice(0, -1).join('/');
}

export function buildCatalog(modules: Readonly<Record<string, { galleryEntries?: readonly CatalogEntry[] }>>, areas: readonly Area[] = AREAS): Catalog {
  const items = new Map<string, CatalogItem>();
  const duplicates: string[] = [];
  for (const path of Object.keys(modules).sort()) {
    const source = sourceOf(path);
    for (const entry of modules[path]?.galleryEntries ?? []) {
      const key = `${entry.group}/${entry.id}`;
      if (items.has(key)) {
        duplicates.push(key);
        continue;
      }
      items.set(key, { key, entry, source, area: areaOf(source, areas) });
    }
  }

  const byGroup = new Map<string, string[]>();
  for (const item of items.values()) byGroup.set(item.entry.group, [...(byGroup.get(item.entry.group) ?? []), item.key]);
  const groups = [...byGroup.entries()]
    .sort(([a], [b]) => groupRank(a) - groupRank(b) || a.localeCompare(b))
    .map(([name, keys]) => ({ name, keys, animated: keys.filter((key) => items.get(key)?.entry.animated === true).length }));

  const known = new Set(areas.map((area) => area.name));
  const extra = [...new Set([...items.values()].map((item) => item.area))].filter((name) => !known.has(name));
  const statusOf = (area: Area): AreaStatus => {
    const own = [...items.values()].filter((item) => item.area === area.name);
    return { ...area, modules: [...new Set(own.map((item) => item.source))], keys: own.map((item) => item.key) };
  };
  return {
    items,
    groups,
    areas: [...areas.map(statusOf), ...extra.map((dir) => statusOf({ name: dir, owner: '?', dir, scope: '' }))],
    duplicates,
  };
}

/** Matches a search query against an item's key, label and source (case-insensitive, every word must match). */
export function matches(item: CatalogItem, query: string): boolean {
  const hay = `${item.key} ${item.entry.label ?? ''} ${item.source} ${item.area}`.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => hay.includes(word));
}
