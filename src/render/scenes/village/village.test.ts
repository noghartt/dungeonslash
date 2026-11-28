import { describe, expect, it } from 'vitest';
import { BUILDINGS, VIEW_H, VIEW_W } from '../../../data/ids';
import { PixelBuffer, isOnPalette } from '../../pixel';
import { PLACEHOLDER_BUILDING_RECTS, createPlaceholderVillageArt } from './placeholder';

describe('render/scenes/village placeholder adapter', () => {
  it('defines non-overlapping rects inside 640×360 for all 8 buildings', () => {
    const art = createPlaceholderVillageArt();
    for (const id of BUILDINGS) {
      const r = art.rects[id];
      expect(r.id).toBe(id);
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(VIEW_W);
      expect(r.y + r.h).toBeLessThanOrEqual(VIEW_H);
      expect(art.hit(r.x + Math.floor(r.w / 2), r.y + Math.floor(r.h / 2))).toBe(id);
    }
    expect(art.hit(5, 5)).toBeNull();
    // pairwise non-overlapping
    for (let i = 0; i < BUILDINGS.length; i++) {
      for (let j = i + 1; j < BUILDINGS.length; j++) {
        const a = PLACEHOLDER_BUILDING_RECTS[BUILDINGS[i]!];
        const b = PLACEHOLDER_BUILDING_RECTS[BUILDINGS[j]!];
        const overlapX = a.x < b.x + b.w && b.x < a.x + a.w;
        const overlapY = a.y < b.y + b.h && b.y < a.y + a.h;
        expect(overlapX && overlapY, `${a.id} overlaps ${b.id}`).toBe(false);
      }
    }
  });

  it('draws deterministically, stays 100% on the master palette, and highlights hovered buildings', () => {
    const art = createPlaceholderVillageArt();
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
    expect(distinct.size).toBeGreaterThan(15);
    expect(diffOnHover).toBeGreaterThan(80);
  });
});
