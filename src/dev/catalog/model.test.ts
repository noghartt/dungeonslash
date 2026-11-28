import { describe, expect, it } from 'vitest';
import { areaOf, buildCatalog, matches, sourceOf, type CatalogEntry } from './model';

const entry = (group: string, id: string, extra: Partial<CatalogEntry> = {}): CatalogEntry => ({ id, group, w: 8, h: 8, draw: () => {}, ...extra });

describe('catalog model', () => {
  it('maps glob paths to sources and sources to areas', () => {
    expect(sourceOf('../../render/pixel/gallery.ts')).toBe('render/pixel/gallery.ts');
    expect(areaOf('render/pixel/gallery.ts')).toBe('toolkit');
    expect(areaOf('render/sprites/enemies/gallery.ts')).toBe('actors');
    expect(areaOf('render/other/gallery.ts')).toBe('render/other');
  });

  it('groups entries in gallery order and drops duplicates', () => {
    const catalog = buildCatalog({
      '../../render/sprites/gallery.ts': { galleryEntries: [entry('actors', 'ghoul', { animated: true }), entry('palette', 'master')] },
      '../../render/pixel/gallery.ts': { galleryEntries: [entry('palette', 'master'), entry('styleframe', 'room'), entry('toolkit', 'dither')] },
    });
    expect(catalog.groups.map((g) => g.name)).toEqual(['palette', 'toolkit', 'styleframe', 'actors']);
    expect(catalog.duplicates).toEqual(['palette/master']);
    expect(catalog.items.get('palette/master')?.source).toBe('render/pixel/gallery.ts');
    expect(catalog.groups.find((g) => g.name === 'actors')?.animated).toBe(1);
  });

  it('reports every art area, shipped or not', () => {
    const catalog = buildCatalog({
      '../../render/pixel/gallery.ts': { galleryEntries: [entry('toolkit', 'a'), entry('toolkit', 'b')] },
      '../../render/misc/gallery.ts': { galleryEntries: [entry('misc', 'c')] },
    });
    const byName = Object.fromEntries(catalog.areas.map((a) => [a.name, a.keys.length]));
    expect(byName).toMatchObject({ toolkit: 2, actors: 0, world: 0, fx: 0, icons: 0, scenes: 0, 'render/misc': 1 });
  });

  it('searches key, label and source by every word', () => {
    const catalog = buildCatalog({ '../../render/pixel/gallery.ts': { galleryEntries: [entry('styleframe', 'hero_idle', { label: 'hunter idle' })] } });
    const item = catalog.items.get('styleframe/hero_idle')!;
    expect(matches(item, 'HUNTER pixel')).toBe(true);
    expect(matches(item, 'hunter skeleton')).toBe(false);
  });
});
