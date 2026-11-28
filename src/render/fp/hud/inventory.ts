// Inventory overlay (Dungeonbound-like, STYLE.md §9, GDD §7): the first-person view stays visible under a
// Bayer-dithered veil; iron-framed panels hold the equipment doll, the backpack grid (24 px cells), pockets, belt
// slots and the reliquary pouch; the item under the cursor follows it with a placement preview and a tooltip.

import { PixelBuffer } from '../../pixel/buffer';
import { cachedBuffer } from '../../pixel/cache';
import { bayer4 } from '../../pixel/dither';
import { waxSeal } from '../../pixel/frames';
import { INK } from '../../pixel/palette';
import { outline } from '../../pixel/post';
import { parseSprite } from '../../pixel/sprite';
import { FP_H, FP_W } from '../types';
import { CELL, ITEM_NAMES, RARITY_COLOR, drawItemIcon, drawItemWell, itemIconBuffer, itemSize, type HudItemId, type Rarity } from './items';
import { BL, BN, GO, RU, S, SI, ST, TE, VI, veil } from './paint';
import { ICON, drawSlot, inkText, panel, text, textWidth, type SlotEntry, type SlotItem } from './widgets';

export const EQUIP_SLOTS = [
  'head',
  'chest',
  'hands',
  'legs',
  'feet',
  'neck',
  'medallion',
  'ring1',
  'ring2',
  'mainHand',
  'offHand',
  'belt',
  'backpack',
  'pouch',
] as const;
export type EquipSlot = (typeof EQUIP_SLOTS)[number];

export interface GridItem {
  id: HudItemId;
  /** cell of the item's top-left */
  x: number;
  y: number;
  rotated?: boolean;
  rarity?: Rarity;
  count?: number;
}

export interface Grid {
  cols: number;
  rows: number;
  items: GridItem[];
}

export interface TooltipLine {
  text: string;
  tone?: 'base' | 'implicit' | 'affix' | 'curse' | 'flavor' | 'req';
}

export interface Tooltip {
  name: string;
  rarity: Rarity;
  /** type line, e.g. 'DAGGER - ONE HAND' */
  kind?: string;
  lines: TooltipLine[];
  value?: number;
}

export interface HeldItem {
  id: HudItemId;
  rotated?: boolean;
  rarity?: Rarity;
  /** cursor position (screen px) */
  x: number;
  y: number;
  /** the grid cell under the item's top-left and whether it fits there */
  target?: { grid: 'backpack' | 'pouch'; cx: number; cy: number; valid: boolean };
  tooltip?: Tooltip;
}

export interface InventoryOverlay {
  equipment: Partial<Record<EquipSlot, SlotItem>>;
  backpack: Grid & { name: string };
  pockets: SlotEntry[];
  belt: SlotEntry[];
  pouch: Grid;
  held?: HeldItem;
  gold?: number;
  /** total armour shown on the doll title */
  armour?: number;
  /** a tooltip shown for an item hovered (not held) */
  hover?: { x: number; y: number; tooltip: Tooltip };
}

// ---- layout -----------------------------------------------------------------------------------------------------

/** Equipment doll slot rectangles (screen px; w×h in cells) inside the doll panel at (4, 4). */
export const DOLL_SLOTS: Record<EquipSlot, { x: number; y: number; w: number; h: number; label: string }> = {
  head: { x: 78, y: 22, w: 2, h: 2, label: 'HEAD' },
  neck: { x: 132, y: 22, w: 1, h: 1, label: 'NECK' },
  medallion: { x: 160, y: 22, w: 1, h: 1, label: 'MED' },
  chest: { x: 78, y: 76, w: 2, h: 3, label: 'CHEST' },
  mainHand: { x: 48, y: 76, w: 1, h: 4, label: 'MAIN' },
  offHand: { x: 132, y: 76, w: 2, h: 3, label: 'OFF' },
  ring1: { x: 18, y: 76, w: 1, h: 1, label: 'RING' },
  ring2: { x: 18, y: 104, w: 1, h: 1, label: 'RING' },
  legs: { x: 78, y: 154, w: 2, h: 2, label: 'LEGS' },
  hands: { x: 132, y: 154, w: 2, h: 2, label: 'HANDS' },
  belt: { x: 18, y: 180, w: 2, h: 1, label: 'BELT' },
  feet: { x: 78, y: 208, w: 2, h: 2, label: 'FEET' },
  backpack: { x: 18, y: 208, w: 2, h: 2, label: 'PACK' },
  pouch: { x: 132, y: 208, w: 2, h: 2, label: 'POUCH' },
};

const DOLL = { x: 4, y: 4, w: 196, h: 262 };
const PACK = { x: 206, y: 4 };
const SIDE_X = 352;

// ---- pieces -----------------------------------------------------------------------------------------------------

/** A panel title: engraved caps on a dark iron lip under the frame's top edge. */
function title(buf: PixelBuffer, s: string, x: number, y: number, w: number, right?: string): void {
  buf.fillRect(x + 5, y + 5, w - 10, 9, S[1]!);
  buf.hline(x + 5, x + w - 6, y + 13, ST[2]!);
  text(buf, s, x + 9, y + 7, BN[6]!, { shadow: true });
  if (right) text(buf, right, x + w - 9, y + 7, BN[4]!, { align: 'right', shadow: true });
}

/** The hero's silhouette behind the doll slots (stone, cold rim, a faint coat and tricorn). */
function heroSilhouette(): PixelBuffer {
  return cachedBuffer('fp/hud/inv/silhouette', () => {
    const g = new PixelBuffer(120, 236);
    const cx = 60;
    // tricorn and head
    g.fillPolygon([[cx - 22, 18], [cx, 4], [cx + 22, 18], [cx, 24]], S[3]!);
    g.fillEllipse(cx - 11, 14, 22, 26, S[3]!);
    // coat: shoulders to tattered hem, arms hanging
    g.fillPolygon([[cx - 30, 52], [cx + 30, 52], [cx + 34, 120], [cx + 38, 176], [cx - 38, 176], [cx - 34, 120]], S[2]!);
    g.fillPolygon([[cx - 30, 52], [cx - 44, 64], [cx - 48, 140], [cx - 38, 142], [cx - 34, 80]], S[2]!);
    g.fillPolygon([[cx + 30, 52], [cx + 44, 64], [cx + 48, 140], [cx + 38, 142], [cx + 34, 80]], S[2]!);
    g.fillRect(cx - 8, 40, 16, 14, S[2]!);
    // legs and boots
    g.fillRect(cx - 22, 176, 18, 52, S[2]!);
    g.fillRect(cx + 4, 176, 18, 52, S[2]!);
    g.fillRect(cx - 26, 222, 24, 10, S[3]!);
    g.fillRect(cx + 2, 222, 24, 10, S[3]!);
    for (let x = cx - 38; x <= cx + 38; x += 4) for (let y = 170 + ((x >> 2) % 3) * 2; y < 177; y++) g.set(x, y, 0);
    // cold rim on the upper-left edges
    const src = g.clone();
    for (let y = 1; y < g.h; y++) for (let x = 1; x < g.w; x++) {
      if (!src.get(x, y)) continue;
      if (!src.get(x - 1, y) || !src.get(x, y - 1)) g.set(x, y, S[4]!);
    }
    return g;
  });
}

function dollPanel(buf: PixelBuffer, o: InventoryOverlay): void {
  panel(buf, 'iron', DOLL.x, DOLL.y, DOLL.w, DOLL.h);
  title(buf, 'THE HUNTER', DOLL.x, DOLL.y, DOLL.w, o.armour !== undefined ? `ARMOUR ${o.armour}` : undefined);
  // the silhouette, dithered into the panel so the slots stay the focus
  const sil = heroSilhouette();
  buf.blit(sil, DOLL.x + DOLL.w / 2 - sil.w / 2 + 4, DOLL.y + 20, { map: (c, x, y) => (bayer4(x, y) < 0.85 ? c : S[2]!) });
  // a chain linking the rings, hanging from the shoulders
  for (const s of EQUIP_SLOTS) {
    const r = DOLL_SLOTS[s];
    const it = o.equipment[s];
    const w = r.w * CELL;
    const h = r.h * CELL;
    const x = DOLL.x + r.x;
    const y = DOLL.y + r.y;
    buf.fillRect(x - 1, y - 1, w + 2, h + 2, INK);
    drawItemWell(buf, x, y, w, h, it?.rarity);
    if (it) {
      const icon = itemIconBuffer(it.id);
      const sw = Math.min(icon.w, w);
      const sh = Math.min(icon.h, h);
      const crop = icon.crop(Math.floor((icon.w - sw) / 2), Math.floor((icon.h - sh) / 2), sw, sh);
      buf.blit(crop, x + Math.floor((w - sw) / 2), y + Math.floor((h - sh) / 2));
    } else {
      text(buf, r.label, x + w / 2, y + h / 2 - 2, S[5]!, { align: 'center' });
    }
  }
}

/** Draw a grid of cells with its items (cell grooves, then the items with their rarity wells). */
function drawGrid(buf: PixelBuffer, g: Grid, x: number, y: number): void {
  buf.fillRect(x - 1, y - 1, g.cols * CELL + 2, g.rows * CELL + 2, INK);
  for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) drawItemWell(buf, x + c * CELL, y + r * CELL, CELL, CELL);
  for (const it of g.items) {
    const { w, h } = itemSize(it.id, it.rotated);
    const px = x + it.x * CELL;
    const py = y + it.y * CELL;
    drawItemWell(buf, px, py, w * CELL, h * CELL, it.rarity ?? 'common');
    drawItemIcon(buf, it.id, px, py, it.rotated);
    if (it.count !== undefined && it.count > 1) inkText(buf, String(it.count), px + w * CELL - 2, py + h * CELL - 7, BN[6]!, { align: 'right' });
  }
}

function backpackPanel(buf: PixelBuffer, o: InventoryOverlay): { gx: number; gy: number } {
  const b = o.backpack;
  const w = b.cols * CELL + 20;
  const h = b.rows * CELL + 32;
  panel(buf, 'iron', PACK.x, PACK.y, w, h);
  title(buf, b.name.toUpperCase(), PACK.x, PACK.y, w, `${b.cols}X${b.rows}`);
  const gx = PACK.x + 10;
  const gy = PACK.y + 20;
  drawGrid(buf, b, gx, gy);
  return { gx, gy };
}

function sidePanels(buf: PixelBuffer, o: InventoryOverlay): { px: number; py: number } {
  const x = SIDE_X;
  let y = 4;
  // pockets
  const pw = 4 * (CELL + 3) + 17;
  panel(buf, 'iron', x, y, pw, 56);
  title(buf, 'POCKETS', x, y, pw);
  o.pockets.slice(0, 4).forEach((e, i) => drawSlot(buf, x + 9 + i * (CELL + 3), y + 21, e, { size: CELL }));
  y += 60;
  // belt
  panel(buf, 'iron', x, y, pw, 56);
  title(buf, 'BELT', x, y, pw, `${o.belt.length} SLOTS`);
  o.belt.forEach((e, i) => drawSlot(buf, x + 9 + i * (CELL + 3), y + 21, e, { size: CELL, hotkey: String(i + 1) }));
  y += 60;
  // the reliquary pouch: a bone frame (it survives death)
  const p = o.pouch;
  const ow = p.cols * CELL + 24;
  const oh = p.rows * CELL + 36;
  panel(buf, 'bone', x, y, ow, oh);
  const px = x + 12;
  const py = y + 22;
  text(buf, 'POUCH', x + ow / 2, y + 9, BN[6]!, { align: 'center', shadow: true });
  drawGrid(buf, p, px, py);
  // wax seal: "kept on death"
  buf.blit(waxSeal(), x + ow - 9, y + oh - 11);
  // purse
  const gx = x + ow + 6;
  buf.blit(ICON.coin(), gx, y + 12);
  inkText(buf, String(o.gold ?? 0), gx + 10, y + 13, GO[6]!);
  text(buf, 'KEPT ON', gx, y + 30, BN[4]!);
  text(buf, 'DEATH', gx, y + 38, BN[4]!);
  return { px, py };
}

// ---- tooltip and the held item ----------------------------------------------------------------------------------

const TONE: Record<NonNullable<TooltipLine['tone']>, number> = {
  base: BN[6]!,
  implicit: BN[4]!,
  affix: TE[6]!,
  curse: VI[6]!,
  flavor: RU[5]!,
  req: S[7]!,
};

/** Wrap a line at `max` characters on spaces. */
function wrap(s: string, max: number): string[] {
  const out: string[] = [];
  let cur = '';
  for (const word of s.split(' ')) {
    if (cur && (cur + ' ' + word).length > max) {
      out.push(cur);
      cur = word;
    } else cur = cur ? cur + ' ' + word : word;
  }
  if (cur) out.push(cur);
  return out;
}

/** An iron tooltip: name in the rarity colour (plus a rarity-coloured rule), type line, affixes, value. */
export function drawTooltip(buf: PixelBuffer, t: Tooltip, x: number, y: number, maxChars = 34): { w: number; h: number } {
  const rc = RARITY_COLOR[t.rarity];
  const rows: { s: string; c: number; gap?: number }[] = [];
  for (const l of wrap(t.name.toUpperCase(), maxChars)) rows.push({ s: l, c: rc });
  if (t.kind) rows.push({ s: t.kind.toUpperCase(), c: BN[4]!, gap: 1 });
  rows.push({ s: '', c: 0, gap: 3 });
  for (const l of t.lines) {
    const c = TONE[l.tone ?? 'base'];
    for (const s of wrap(l.text.toUpperCase(), maxChars)) rows.push({ s, c });
  }
  const textW = Math.max(...rows.map((r) => textWidth(r.s)), 60);
  const w = textW + 22;
  const lines = rows.length + (t.value !== undefined ? 1 : 0);
  const h = lines * 7 + 22 + rows.reduce((a, r) => a + (r.gap ?? 0), 0);
  // keep on screen
  const tx = Math.max(2, Math.min(FP_W - w - 2, x));
  const ty = Math.max(2, Math.min(FP_H - h - 2, y));
  panel(buf, t.rarity === 'relic' ? 'bone' : 'iron', tx, ty, w, h);
  // rarity glow line under the name
  let cy = ty + 9;
  rows.forEach((r, i) => {
    if (r.s) text(buf, r.s, tx + 11, cy, r.c, { shadow: i === 0 });
    cy += 7 + (r.gap ?? 0);
    if (i === 0 || (r.s === '' && r.gap === 3)) {
      if (r.s === '') {
        for (let xx = tx + 9; xx < tx + w - 9; xx++) if (bayer4(xx, cy - 6) < 0.6 || Math.abs(xx - tx - w / 2) < w / 4) buf.set(xx, cy - 6, xx % 2 ? rc : ST[3]!);
      }
    }
  });
  if (t.value !== undefined) {
    buf.blit(ICON.coin(), tx + 10, cy - 1);
    text(buf, `${t.value}`, tx + 20, cy, GO[6]!);
  }
  return { w, h };
}

/** The bone-and-iron gauntlet cursor (points up-left). 11×13. */
function cursor(): PixelBuffer {
  return cachedBuffer('fp/hud/inv/cursor', () =>
    outline(
      parseSprite(
        `
        W.........
        WW........
        WBW.......
        WBBW......
        WBBBW.....
        WBBBBW....
        WBBBBBW...
        WBBBbbbW..
        WBBbWWWWW.
        WbbW......
        Wb.bW.....
        W...bW....
        `,
        { W: BN[7]!, B: BN[5]!, b: BN[3]! },
      ),
    ),
  );
}

function heldItem(buf: PixelBuffer, h: HeldItem, origin: { backpack: { gx: number; gy: number }; pouch: { px: number; py: number } }): void {
  const { w, h: hh } = itemSize(h.id, h.rotated);
  // placement preview on the grid: cells tinted sick (fits) or blood (blocked)
  if (h.target) {
    const o = h.target.grid === 'backpack' ? { x: origin.backpack.gx, y: origin.backpack.gy } : { x: origin.pouch.px, y: origin.pouch.py };
    const col = h.target.valid ? SI[5]! : BL[6]!;
    const dim = h.target.valid ? SI[2]! : BL[2]!;
    for (let cy = 0; cy < hh; cy++) {
      for (let cx = 0; cx < w; cx++) {
        const x = o.x + (h.target.cx + cx) * CELL;
        const y = o.y + (h.target.cy + cy) * CELL;
        for (let yy = 1; yy < CELL - 1; yy++) for (let xx = 1; xx < CELL - 1; xx++) if ((xx + yy) % 2 === 0) buf.set(x + xx, y + yy, dim);
        buf.strokeRect(x, y, CELL, CELL, col);
      }
    }
  }
  // the item lifted off the grid: drop shadow, then the icon, then the cursor gripping it
  const icon = itemIconBuffer(h.id, h.rotated);
  const ix = h.x - 6;
  const iy = h.y - 6;
  buf.blit(icon, ix + 3, iy + 3, { map: (_c, x, y) => (bayer4(x, y) < 0.5 ? S[0]! : 0) });
  buf.blit(icon, ix, iy);
  buf.blit(cursor(), h.x, h.y);
}

// ---- overlay ----------------------------------------------------------------------------------------------------

/** Draw the inventory overlay over a 480×270 frame (veil, panels, held item, tooltip). */
export function drawInventoryOverlay(buf: PixelBuffer, o: InventoryOverlay): void {
  // the view stays, two steps down its ramps under a half-density stone veil
  veil(buf, 0, 0, FP_W, FP_H, 2, 0.5);
  dollPanel(buf, o);
  const backpack = backpackPanel(buf, o);
  const pouch = sidePanels(buf, o);
  if (o.held) {
    heldItem(buf, o.held, { backpack, pouch });
    if (o.held.tooltip) {
      // under the backpack, so it never hides the grids
      drawTooltip(buf, o.held.tooltip, PACK.x, PACK.y + o.backpack.rows * CELL + 36, Math.floor((SIDE_X - 4 - PACK.x - 22) / 4));
    }
  }
  if (o.hover) drawTooltip(buf, o.hover.tooltip, o.hover.x, o.hover.y);
}

/** The default tooltip of an item (name and rarity only) when no affix data is at hand. */
export function basicTooltip(id: HudItemId, rarity: Rarity = 'common'): Tooltip {
  return { name: ITEM_NAMES[id], rarity, lines: [] };
}
