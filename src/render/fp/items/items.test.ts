import { describe, expect, it } from 'vitest';
import { ITEM_BASE_DEFS, RELICS } from '../../../data/items';
import { PALETTE_U32 } from '../../pixel/palette';
import { drawItemIcon, drawItemInspect, type ItemArtOptions } from '../hud/items';
import { curio } from './curios';

const palette = new Set([0, ...PALETTE_U32]);
const variants: ItemArtOptions[] = [
  {},
  { rarity: 'magic' },
  { rarity: 'rare' },
  { rarity: 'cursed' },
  { affix: 'fire' },
  { affix: 'holy' },
  { affix: 'poison' },
  { affix: 'blood' },
  { condition: 'bloodied' },
  { condition: 'broken' },
];
describe('inventory forge', () => {
  it('covers every registered grid footprint, not just the demonstration loadout', () => {
    for (const d of ITEM_BASE_DEFS) {
      const g = drawItemIcon(d.id);
      expect([g.w, g.h], d.id).toEqual([d.size.w * 24, d.size.h * 24]);
      const colors = new Set(g.data);
      expect(colors.size, d.id).toBeGreaterThan(4);
      expect(
        [...colors].every((c) => palette.has(c)),
        d.id,
      ).toBe(true);
    }
  });
  it('separates all forge finishes and keeps the broken tip out of the silhouette', () => {
    const icons = variants.map((o) => drawItemIcon('serrated_cleaver', o));
    expect(new Set(icons.map((g) => Buffer.from(g.data.buffer).toString('base64'))).size).toBe(variants.length);
    expect(icons.at(-1)!.bounds()!.y).toBeGreaterThan(icons[0]!.bounds()!.y + 6);
  });
  it('every named relic has its own rendering, and loose curios are not fallback tiles', () => {
    const signatures = new Set<string>();
    for (const r of RELICS) {
      const g = drawItemIcon(r.baseId, { relicId: r.id });
      const base = drawItemIcon(r.baseId);
      expect(
        g.data.some((c, i) => c !== base.data[i]),
        r.id,
      ).toBe(true);
      const bounds = g.bounds()!;
      expect(bounds.x >= 1 && bounds.y >= 1 && bounds.x + bounds.w < g.w && bounds.y + bounds.h < g.h, r.id).toBe(true);
      const key = Buffer.from(g.data.buffer).toString('base64');
      expect(signatures.has(key), r.id).toBe(false);
      signatures.add(key);
    }
    for (const id of [
      'saints_last_breath',
      'old_blood_ichor',
      'madmans_notes',
      'grey_cartridge',
      'the_lost_lunch',
      'wall_roast',
      'pile_of_secrets',
    ]) {
      expect(new Set(curio(id)!.data).size, id).toBeGreaterThan(7);
    }
  });
  it('inspect lives on the same palette with native fine detail and rotates after drawing', () => {
    const g = drawItemInspect('flintlock_pistol', { relicId: 'silver_psalm' });
    const r = drawItemInspect('flintlock_pistol', { relicId: 'silver_psalm', rotated: true });
    expect([r.w, r.h, g.w, g.h]).toEqual([96, 192, 192, 96]);
    expect([...new Set(g.data)].every((c) => palette.has(c))).toBe(true);
    expect(g.data.some((c, i) => Math.floor(i / g.w) % 4 !== 0 && i % 4 !== 0 && c !== g.data[i - 1])).toBe(true);
  });
});
