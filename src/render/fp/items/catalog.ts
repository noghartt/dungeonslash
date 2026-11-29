import { ITEM_BASE_DEFS, RELICS, getItemBase } from '../../../data/items';
import type { ItemBaseId } from '../../../data/ids';
import { putBuffer } from '../../pixel/canvas';
import { lazySheet, type LazySheetItem } from '../../icons/art/sheet';
import type { GalleryEntry } from '../../pixel/gallery-types';
import { curio } from './curios';
import { CELL, drawItemIcon, drawItemInspect, type ItemArtOptions } from '../hud/items';

function specimen(id: ItemBaseId, options: ItemArtOptions = {}, inspect = false, label?: string): LazySheetItem {
  const d = getItemBase(id),
    scale = inspect ? 4 : 1;
  return {
    w: d.size.w * CELL * scale,
    h: d.size.h * CELL * scale,
    label: (label ?? d.name).normalize('NFD').replace(/[\u0300-\u036f'’]/g, ''),
    art: () => (inspect ? drawItemInspect(id, options) : drawItemIcon(id, options)),
  };
}
function plate(group: string, id: string, items: LazySheetItem[], width: number): GalleryEntry {
  const sheet = lazySheet(items, { width, gap: 7 });
  return {
    group,
    id,
    w: sheet.w,
    h: sheet.h,
    scale: 2,
    label: id.replaceAll('_', ' '),
    draw: (ctx) => putBuffer(ctx, sheet.draw()),
  };
}
const lots = new Map<string, LazySheetItem[]>();
for (const d of ITEM_BASE_DEFS) {
  const a = lots.get(d.kind) ?? [];
  a.push(specimen(d.id));
  lots.set(d.kind, a);
}
export const fpCatalogEntries: GalleryEntry[] = [
  ...Array.from(lots, ([k, a]) => plate('items', `inventory_${k}`, a, Math.min(560, Math.max(160, a.length * 60)))),
  plate(
    'items',
    'smiths_finishes',
    (
      [
        {},
        { rarity: 'magic' },
        { rarity: 'rare' },
        { condition: 'bloodied' },
        { condition: 'broken' },
        { affix: 'fire' },
        { affix: 'poison' },
        { affix: 'blood' },
        { affix: 'holy' },
      ] satisfies ItemArtOptions[]
    ).map((o) => specimen('serrated_cleaver', o, false, Object.values(o)[0] ?? 'worn')),
    400,
  ),
  ...Array.from({ length: Math.ceil(RELICS.length / 12) }, (_, i) =>
    plate(
      'uniques',
      `reliquary_${i + 1}`,
      RELICS.slice(i * 12, i * 12 + 12).map((r) => specimen(r.baseId, { relicId: r.id }, false, r.name)),
      530,
    ),
  ),
  plate(
    'uniques',
    'contraband_and_heresies',
    [
      specimen('iron_sallet', { relicId: 'pyramid_of_penance' }, false, 'Pyramid of Penance'),
      specimen('zweihander', { relicId: 'pale_moonlight' }, false, 'Pale Moonlight'),
      specimen('morning_star', { relicId: 'the_vael_scourge' }, false, 'The Vael Scourge'),
      specimen('medallion_of_saints', { relicId: 'the_jolly_sun' }, false, 'The Jolly Sun'),
      ...[
        'grey_cartridge',
        'madmans_notes',
        'the_lost_lunch',
        'wall_roast',
        'pile_of_secrets',
        'saints_last_breath',
        'old_blood_ichor',
      ].map((id) => {
        const icon = curio(id)!;
        return { label: id.replaceAll('_', ' '), w: icon.w, h: icon.h, art: () => icon };
      }),
    ],
    425,
  ),
  plate(
    'inspect',
    'surgeons_cabinet',
    [
      specimen('blood_ruby_ring', { rarity: 'rare' }, true),
      specimen('holy_water', {}, true),
      specimen('grimoire_catalyst', { relicId: 'glass_psalter' }, true),
      specimen('iron_sallet', { condition: 'bloodied' }, true),
      specimen('flintlock_pistol', { relicId: 'silver_psalm' }, true),
    ],
    480,
  ),
];
