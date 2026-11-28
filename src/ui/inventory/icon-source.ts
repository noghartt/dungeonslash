/**
 * Where item art comes from. TEMPORARY until the icon seam (src/render/icons `itemIcon`) is in main: a flat
 * placeholder tile per base, (w·24)×(h·24), cached. Switch the body to `itemIcon(baseId, { rarity })` then.
 */
import { getItemBase } from '../../data/items';
import type { ItemBaseId, Rarity } from '../../data/ids';

export const CELL = 24;

const cache = new Map<string, HTMLCanvasElement>();

export function itemArt(baseId: ItemBaseId, rarity: Rarity = 'common'): HTMLCanvasElement {
  const key = `${baseId}:${rarity}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const base = getItemBase(baseId);
  const c = document.createElement('canvas');
  c.width = base.size.w * CELL;
  c.height = base.size.h * CELL;
  const g = c.getContext('2d');
  if (g) {
    let h = 0;
    for (const ch of baseId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    g.fillStyle = `hsl(${h % 360} 18% 26%)`;
    g.fillRect(3, 3, c.width - 6, c.height - 6);
    g.fillStyle = '#000';
    g.fillRect(3, 3, c.width - 6, 1);
    g.fillStyle = '#d9ceb5';
    g.font = '8px Silkscreen, monospace';
    g.textBaseline = 'top';
    g.fillText(base.name.slice(0, 2).toUpperCase(), 6, 6);
  }
  cache.set(key, c);
  return c;
}
