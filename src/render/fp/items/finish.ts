import type { ItemBaseId, Rarity } from '../../../data/ids';
import { PixelBuffer } from '../../pixel/buffer';
import { INK, PAL, ramp, rampOf, shiftColor } from '../../pixel/palette';
import { noise3 } from '../../pixel/prng';
import { rot90 } from '../hud/paint';
import { nativePortrait } from './portraits';
import { engrave } from './engraving';
import { dressRelic } from './reliquary';
import { smithDetails } from './workbench';
import { vestments, jewelry } from './vestments';
import { fittings } from './furniture';
import { apothecary } from './apothecary';
import { getItemBase } from '../../../data/items';

export interface ItemArtOptions {
  rarity?: Rarity;
  relicId?: string;
  affix?: 'fire' | 'holy' | 'poison' | 'blood';
  condition?: 'bloodied' | 'broken';
  rotated?: boolean;
}

/** Chasing follows the cross section of each row, so on a sword it follows the fuller,
 * on a cuirass it broadens into paired ribs and on a ring it stops at the central void. */
export function finishItem(rough: PixelBuffer, id: ItemBaseId, opts: ItemArtOptions): PixelBuffer {
  const raw = rough.clone();
  switch (getItemBase(id).kind) {
    case 'weapon':
      smithDetails(raw, id, opts.relicId);
      break;
    case 'armor':
      vestments(raw, id);
      break;
    case 'jewelry':
      jewelry(raw, id);
      break;
    case 'consumable':
    case 'oil':
      apothecary(raw, id);
      break;
    default:
      fittings(raw, id);
  }
  const g = raw.clone();
  const { affix, condition } = opts;
  const rarity = opts.rarity ?? (opts.relicId ? 'relic' : 'common');
  const seed = [...id].reduce((s, c) => (Math.imul(s, 31) + c.charCodeAt(0)) | 0, 10);
  const inlay = rarity === 'magic' ? 'teal' : rarity === 'cursed' ? 'violet' : 'gold';
  for (let y = 1; y < g.h - 1; y++) {
    let lo = 1,
      hi = g.w - 2;
    while (lo < hi && !raw.get(lo, y)) lo++;
    while (hi > lo && !raw.get(hi, y)) hi--;
    for (let x = lo; x <= hi; x++) {
      const c = raw.get(x, y),
        m = rampOf(c);
      // Sever the tip and interrupt its outline, leaving a newly exposed jagged fracture.
      const snap = Math.floor(g.h * 0.27 + (x - g.w * 0.5) * 0.45 + Math.sin(x * 1.2) * 1.5);
      if (condition === 'broken' && c && y <= snap) {
        g.set(x, y, 0);
        continue;
      }
      if (!c || c === INK || !m) continue;
      if (condition === 'broken' && y === snap + 1) {
        g.set(x, y, shiftColor(c, 2));
        continue;
      }
      const u = (x - lo) / Math.max(1, hi - lo),
        v = y / g.h;
      const metal = m.ramp === 'steel',
        leather = m.ramp === 'rust';
      // A scumble of oxidation, not spatially uniform salt-and-pepper noise. Leave rivets intact.
      if (
        !opts.relicId &&
        metal &&
        m.index > 2 &&
        m.index < 7 &&
        (id === 'rusted_shortsword' || u > 0.75 || (v > 0.55 && v < 0.66)) &&
        noise3(x >> 2, y >> 2, seed) < 0.12 &&
        noise3(x, y, seed) < 0.49
      )
        g.set(x, y, ramp('rust', m.index - 2));
      else if ((metal || leather) && u > 0.62 && m.index > 1) g.set(x, y, shiftColor(c, -1));
      // A broken illuminated edge against a cold reverse bevel.
      if (metal && raw.get(x - 1, y) === INK && y % 17 < 11) g.set(x, y, ramp('steel', Math.min(7, m.index + 1)));
      const wave = (1 - Math.cos((y * Math.PI) / 6)) * (id === 'serrated_cleaver' ? 0.03 : 0.095);
      const rib = Math.abs(Math.min(u, 1 - u) - (0.18 + wave)) * (hi - lo);
      if (rarity !== 'common' && rarity !== 'relic' && v > 0.34 && v < 0.6 && rib < 0.78 && (metal || leather))
        g.set(x, y, ramp(inlay, u < 0.5 ? (y % 6 === 0 ? 6 : 4) : 2));
      if (rarity === 'rare' && v > 0.34 && v < 0.6 && rib >= 0.82 && rib < 1.6 && y % 12 < 5) g.set(x, y, PAL.gold[1]!);
      // Isolate the affix from the mount: hot edge, central blood channel, crosses, or downward-running bile.
      if (affix === 'fire' && u < 0.38 && v < 0.63) g.set(x, y, ramp('gold', 5.8 - u * 10 + Math.sin(y * 0.26) * 1.2));
      if (
        affix === 'holy' &&
        v > 0.28 &&
        v < 0.57 &&
        (Math.abs(x - (hi + lo) / 2) < 0.8 || (y % 10 === 4 && Math.abs(x - (hi + lo) / 2) < 3))
      )
        g.set(x, y, ramp('gold', y % 10 === 4 ? 6 : 4));
      if (affix === 'blood' && u > 0.65 && v < 0.61 && u > 0.81 + Math.sin(y * 0.43) * 0.11)
        g.set(x, y, ramp('blood', y % 11 === 0 ? 7 : 4));
      if (affix === 'poison' && u > 0.58 && v < 0.65 && noise3(x >> 1, Math.floor(y / 9), seed) > 0.46)
        g.set(x, y, ramp('sick', u > 0.84 ? 2 : 5));
      const streak = noise3(x >> 1, 0, seed);
      if (
        condition === 'bloodied' &&
        id !== 'serrated_cleaver' &&
        v > 0.19 + u * 0.18 &&
        v < 0.29 + u * 0.18 + streak * 0.33 &&
        noise3(x >> 2, y >> 2, seed + 8) > 0.13
      )
        g.set(x, y, ramp('blood', Math.max(1, Math.min(6, m.index - 1 + (streak > 0.89 && u < 0.55 ? 1 : 0)))));
    }
  }
  if (id === 'serrated_cleaver' && condition === 'bloodied') {
    for (const [x, y, len] of [
      [14, 25, 5],
      [16, 27, 13],
      [17, 31, 15],
      [18, 34, 5],
    ] as const) {
      g.vline(x, y, y + len, PAL.blood[3]!);
      g.vline(x - 1, y + 1, y + 3, PAL.blood[5]!);
      g.set(x, y + len - 1, PAL.blood[7]!);
    }
    g.set(12, 52, PAL.blood[3]!);
  }
  if (id === 'serrated_cleaver' && rarity === 'common' && !opts.affix && !condition) {
    for (const y of [16, 31]) {
      for (let j = y; j < y + 2; j++) g.data.fill(0, j * g.w + 4, j * g.w + 7);
      g.set(7, y, INK);
      g.set(7, y + 1, PAL.steel[6]!);
    }
  }
  if (rarity === 'magic' || rarity === 'rare' || rarity === 'cursed') {
    // Attach the maker's device to a substantial piece of material. On a narrow
    // weapon this selects the crossguard, on jewellery the bezel, not its void.
    let bx = 0,
      by = 0,
      best = 0;
    for (let y = Math.floor(g.h * 0.23); y < g.h * 0.78; y++) {
      let start = 0;
      for (let x = 0; x <= g.w; x++) {
        const c = g.get(x, y);
        if (c && c !== INK) continue;
        const width = x - start,
          score = width + y / g.h;
        if (width >= 3 && score > best) {
          bx = start + (width >> 1);
          by = y;
          best = score;
        }
        start = x + 1;
      }
    }
    if (best) {
      const color = rarity === 'magic' ? 'teal' : rarity === 'rare' ? 'gold' : 'violet';
      g.fillPolygon(
        [
          [bx, by - 2],
          [bx + 2, by],
          [bx, by + 2],
          [bx - 2, by],
        ],
        ramp(color, 2),
      );
      g.set(bx - 1, by, ramp(color, 5));
      g.set(bx, by - 1, ramp(color, 6));
      g.set(bx, by, rarity === 'rare' ? PAL.blood[5]! : rarity === 'magic' ? PAL.teal[4]! : INK);
    }
  }
  if (rarity === 'rare' && ['serrated_cleaver', 'longsword', 'stiletto', 'rusted_shortsword'].includes(id)) {
    const cx = g.w >> 1,
      guard = id === 'longsword' ? 65 : id === 'stiletto' ? 29 : 44;
    for (const dir of [-1, 1]) {
      g.line(cx, guard + 1, cx + 7 * dir, guard + 2, PAL.gold[3]!);
      g.line(cx + 7 * dir, guard + 2, cx + 9 * dir, guard - 1, PAL.gold[5]!);
      g.set(cx + 8 * dir, guard - 2, PAL.gold[4]!);
    }
    g.fillCircle(cx, guard + 1, 2, PAL.gold[3]!);
    g.set(cx, guard, PAL.blood[6]!);
    const p = g.bounds();
    if (p) {
      const y = p.y + p.h - 3;
      g.fillCircle(cx, y, 2, PAL.gold[3]!);
      g.set(cx, y - 1, PAL.teal[6]!);
    }
  }
  if (opts.relicId) dressRelic(g, opts.relicId);
  return g;
}

/** Contour-aware subdivision: staircase corners are clipped only when both neighbouring
 * faces agree. Keep opposing cut edges apart (sword points, teeth, letters). */
function subdivide(src: PixelBuffer): PixelBuffer {
  const out = new PixelBuffer(src.w * 2, src.h * 2);
  for (let y = 0; y < src.h; y++)
    for (let x = 0; x < src.w; x++) {
      const c = src.get(x, y),
        n = src.get(x, y - 1),
        s = src.get(x, y + 1),
        e = src.get(x + 1, y),
        w = src.get(x - 1, y);
      const corner = n !== s && w !== e;
      out.set(x * 2, y * 2, corner && w === n ? w : c);
      out.set(x * 2 + 1, y * 2, corner && n === e ? n : c);
      out.set(x * 2, y * 2 + 1, corner && w === s ? w : c);
      out.set(x * 2 + 1, y * 2 + 1, corner && e === s ? e : c);
    }
  return out;
}

// Weak keys keep large portraits out of the icon cache and let both be evicted together.
const portraits = new WeakMap<PixelBuffer, [PixelBuffer, PixelBuffer?]>();
export function inspectItem(icon: PixelBuffer, rotated: boolean, id: ItemBaseId, opts: ItemArtOptions): PixelBuffer {
  let pair = portraits.get(icon);
  if (!pair) {
    const g = nativePortrait(id, opts) ?? subdivide(subdivide(icon));
    for (let y = 2; y < g.h - 2; y++)
      for (let x = 2; x < g.w - 2; x++) {
        const c = g.get(x, y),
          m = rampOf(c);
        if (!c || !m || m.index < 2) continue;
        const p = noise3(x >> 3, y >> 3, 29);
        // At inspect distance, individual whetstone scratches, wood fibres, parchment flecks
        // and raised chasing pick up light at a much finer pitch than the inventory silhouette.
        if (m.ramp === 'steel' && p < 0.48 && (x * 3 + y) % 39 === 0) g.set(x, y, shiftColor(c, p < 0.12 ? 1 : -1));
        if (m.ramp === 'rust' && (x + Math.floor(Math.sin(y / 11) * 2)) % 10 === 0 && p < 0.55)
          g.set(x, y, shiftColor(c, -1));
        if (m.ramp === 'bone' && p < 0.2 && y % 7 === 1 && x % 9 < 4) g.set(x, y, shiftColor(c, -1));
        if (m.ramp === 'gold' && (x + y) % 11 === 0 && p < 0.58) g.set(x, y, shiftColor(c, 1));
        if (m.ramp === 'blood' && m.index >= 4 && p < 0.17 && (x - y) % 17 === 0) g.set(x, y, shiftColor(c, 1));
      }
    engrave(g, id);
    pair = [g];
    portraits.set(icon, pair);
  }
  return rotated ? (pair[1] ??= rot90(pair[0])) : pair[0];
}
