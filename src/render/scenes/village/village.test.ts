import { afterEach, describe, expect, it } from 'vitest';
import { BUILDINGS, VIEW_H, VIEW_W } from '../../../data/ids';
import { PixelBuffer, isOnPalette } from '../../pixel';
import { getVillageArt, getVillageLayout, setVillageArt, type VillageArtAdapter } from './index';

describe('render/scenes/village Gravenhold adapter', () => {
  afterEach(() => {
    setVillageArt(null);
  });

  it('exposes all 8 Gravenhold buildings with in-bounds rects, silhouette polygons, doors and per-pixel hit-testing', { timeout: 20000 }, () => {
    const art = getVillageArt();
    const layout = getVillageLayout();
    expect(layout.map((b) => b.id).sort()).toEqual([...BUILDINGS].sort());

    for (const b of layout) {
      const r = art.rects[b.id];
      expect(r.id).toBe(b.id);
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(VIEW_W);
      expect(r.y + r.h).toBeLessThanOrEqual(VIEW_H);
      expect(b.polygon.length).toBeGreaterThanOrEqual(4);
      expect(art.hit(r.x + Math.floor(r.w / 2), r.y + Math.floor(r.h / 2))).toBe(b.id);
    }

    // Open sky hits nothing
    expect(art.hit(5, 5)).toBeNull();
    // Front-row buildings win over back-row buildings where bounding boxes overlap
    const apoth = art.rects.apothecary;
    expect(art.hit(apoth.x + Math.floor(apoth.w / 2), apoth.y + Math.floor(apoth.h / 2))).toBe('apothecary');
    const smithy = art.rects.smithy;
    expect(art.hit(smithy.x + Math.floor(smithy.w / 2), smithy.y + Math.floor(smithy.h / 2))).toBe('smithy');
  });

  it('draws deterministically, stays 100% on the master palette, and highlights hovered buildings', { timeout: 20000 }, () => {
    const art = getVillageArt();
    const a = new PixelBuffer(VIEW_W, VIEW_H);
    const b = new PixelBuffer(VIEW_W, VIEW_H);
    const c = new PixelBuffer(VIEW_W, VIEW_H);
    art.draw(a, 0, null);
    art.draw(b, 0, null);
    art.draw(c, 0, 'chapel');

    expect(a.data).toEqual(b.data);

    let offPalette = 0;
    let diffOnHover = 0;
    const distinct = new Set<number>();
    for (let i = 0; i < a.data.length; i++) {
      const px = a.data[i]!;
      distinct.add(px);
      if (!isOnPalette(px)) offPalette++;
      if (px !== c.data[i]!) diffOnHover++;
    }
    expect(offPalette).toBe(0);
    expect(distinct.size).toBeGreaterThan(25);
    expect(diffOnHover).toBeGreaterThan(100);
  });

  it('supports swapping and resetting the adapter via setVillageArt', () => {
    const original = getVillageArt();
    const custom: VillageArtAdapter = {
      rects: original.rects,
      hit: () => 'gate',
      draw: () => {},
    };
    setVillageArt(custom);
    expect(getVillageArt()).toBe(custom);
    expect(getVillageArt().hit(0, 0)).toBe('gate');

    setVillageArt(null);
    expect(getVillageArt().hit(5, 5)).toBeNull();
  });
});
