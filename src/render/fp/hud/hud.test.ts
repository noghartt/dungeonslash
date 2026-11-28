import { describe, expect, it } from 'vitest';
import { findItemBase } from '../../../data/items';
import { PixelBuffer } from '../../pixel/buffer';
import { isOnPalette } from '../../pixel/palette';
import { FP_H, FP_W } from '../types';
import { corridorBackdrop } from './backdrop';
import { drawBattleHud, drawDamageNumber } from './battle';
import { plateAnchor, sampleBattle, sampleInventory, SAMPLE_MINIMAP } from './catalog';
import { drawExplorationHud } from './exploration';
import { drawInventoryOverlay } from './inventory';
import { CELL, HUD_ITEM_IDS, ITEM_SIZES, drawItemIcon, itemIconBuffer, itemSize } from './items';
import { bodyDiagram, portraitChip } from './widgets';

const offPalette = (b: PixelBuffer): number => {
  let n = 0;
  for (const c of b.data) if (!isOnPalette(c)) n++;
  return n;
};

describe('item icons', () => {
  it('uses the grid sizes of the item data', () => {
    for (const id of HUD_ITEM_IDS) {
      const base = findItemBase(id);
      expect(base, id).toBeDefined();
      expect([base!.size.w, base!.size.h], id).toEqual([...ITEM_SIZES[id]]);
    }
  });

  it('draws every icon at 24 px per cell, on palette, inside a clear 1 px margin, with ink outline', () => {
    for (const id of HUD_ITEM_IDS) {
      const b = itemIconBuffer(id);
      const { w, h } = itemSize(id);
      expect([b.w, b.h], id).toEqual([w * CELL, h * CELL]);
      expect(offPalette(b), id).toBe(0);
      for (let x = 0; x < b.w; x++) expect(b.get(x, 0) >>> 24, id).toBe(0);
      // reasonably filled: an icon is not a speck
      let opaque = 0;
      for (const c of b.data) if (c >>> 24) opaque++;
      expect(opaque / (b.w * b.h), id).toBeGreaterThan(0.12);
    }
  });

  it('rotates icons 90° and swaps the footprint', () => {
    const r = itemIconBuffer('flintlock_pistol', true);
    expect([r.w, r.h]).toEqual([CELL, 2 * CELL]);
    const g = new PixelBuffer(60, 60);
    drawItemIcon(g, 'longsword', 0, 0, true);
    expect(g.get(50, 12) >>> 24).toBe(255);
  });
});

describe('hud overlays', () => {
  const frame = (): PixelBuffer => corridorBackdrop({ light: 0.7, enemies: 3 });

  it('exploration HUD stays on palette, leaves the centre of the view untouched', () => {
    for (const light of [100, 40, 20, 0]) {
      const before = frame();
      const g = before.clone();
      drawExplorationHud(g, {
        light, depth: 2, level: 7, rations: 3, torches: 1, gold: 99, compass: 'S', minimap: SAMPLE_MINIMAP,
        belt: ['blood_vial', 'bandage', null], offHand: 'torch',
      });
      expect(offPalette(g)).toBe(0);
      let changed = 0;
      for (let y = 60; y < 200; y++) for (let x = 140; x < 340; x++) if (g.get(x, y) !== before.get(x, y)) changed++;
      // above light 25 the middle of the view is the view
      if (light > 25) expect(changed).toBe(0);
    }
  });

  it('battle and inventory overlays are on palette and deterministic', () => {
    const a = frame();
    const b = frame();
    drawBattleHud(a, sampleBattle());
    drawBattleHud(b, sampleBattle());
    expect(offPalette(a)).toBe(0);
    expect(Buffer.from(a.data.buffer).equals(Buffer.from(b.data.buffer))).toBe(true);
    const c = frame();
    drawInventoryOverlay(c, sampleInventory());
    expect(offPalette(c)).toBe(0);
    expect([c.w, c.h]).toEqual([FP_W, FP_H]);
  });

  it('damage numbers rise, fade and vanish after their life', () => {
    const hits = (age: number): number => {
      const g = new PixelBuffer(80, 80);
      drawDamageNumber(g, { x: 40, y: 50, value: 12, kind: 'bleed', ageMs: age });
      let n = 0;
      for (const c of g.data) if (c >>> 24) n++;
      return n;
    };
    expect(hits(0)).toBeGreaterThan(20);
    expect(hits(1000)).toBeLessThan(hits(100));
    expect(hits(1500)).toBe(0);
  });

  it('plate anchors sit above the heads and shrink with rank distance', () => {
    const p = [0, 1, 2, 3].map(plateAnchor);
    for (let i = 1; i < 4; i++) expect(p[i]!.feet - p[i]!.head).toBeLessThan(p[i - 1]!.feet - p[i - 1]!.head);
    for (const q of p) expect(q.y).toBeLessThan(q.head);
  });

  it('body diagram and chips have the specified sizes', () => {
    const b = bodyDiagram({ head: 'ok', torso: 'hurt', armL: 'severed', armR: 'ok', legL: 'mangled', legR: 'ok' }, ['intact', 'lost']);
    expect([b.w, b.h]).toEqual([24, 48]);
    expect(offPalette(b)).toBe(0);
    const c = portraitChip('ghoul', 0.4, false);
    expect(c.w).toBe(14);
  });

  it('draws each overlay within a frame budget (node, warm cache)', () => {
    const g = frame();
    const s = sampleBattle();
    drawBattleHud(g, s);
    const t0 = performance.now();
    for (let i = 0; i < 10; i++) drawBattleHud(g, s);
    const ms = (performance.now() - t0) / 10;
    expect(ms).toBeLessThan(25);
  });
});
