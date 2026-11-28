// Contact sheets of icon art (DOM-free): used by the gallery and by offline previews.

import { drawText, textWidth } from '../../pixel/font';
import { nineSliceBuffer } from '../../pixel/nine-slice';
import { ironFrame } from '../../pixel/frames';
import { PixelBuffer, bn, st } from './kit';

export interface SheetItem {
  label: string;
  art: PixelBuffer;
}

export interface SheetOptions {
  /** max width of the sheet */
  width?: number;
  /** draw an inventory-like cell grid behind each icon (24 px cells) */
  cells?: number;
  /** background colour */
  bg?: number;
  /** label under each item */
  labels?: boolean;
  gap?: number;
  /** a 2× copy next to every icon (readability check) */
  twice?: boolean;
}

/** Lay out icons in rows (shelf packing), each on its own dark cell with a label. */
export function contactSheet(items: readonly SheetItem[], o: SheetOptions = {}): PixelBuffer {
  const width = o.width ?? 640;
  const gap = o.gap ?? 6;
  const labelH = o.labels === false ? 0 : 8;
  const boxes: { x: number; y: number; it: SheetItem; w: number; h: number }[] = [];
  let x = gap;
  let y = gap;
  let rowH = 0;
  for (const it of items) {
    const iw = it.art.w * (o.twice ? 3 : 1) + (o.twice ? 2 : 0);
    const lw = o.labels === false ? 0 : Math.min(textWidth(it.label), 120);
    const w = Math.max(iw, lw);
    const h = it.art.h * (o.twice ? 2 : 1) + labelH;
    if (x + w + gap > width && x > gap) {
      x = gap;
      y += rowH + gap;
      rowH = 0;
    }
    boxes.push({ x, y, it, w, h });
    x += w + gap;
    rowH = Math.max(rowH, h);
  }
  const H = y + rowH + gap;
  const g = new PixelBuffer(width, Math.max(8, H)).clear(o.bg ?? st(1));
  for (const b of boxes) {
    const { art } = b.it;
    if (o.cells) {
      g.blit(nineSliceBuffer(ironFrame(), art.w, art.h), b.x, b.y);
    } else {
      g.fillRect(b.x, b.y, art.w, art.h, st(2));
    }
    g.blit(art, b.x, b.y);
    if (o.twice) {
      const ox = b.x + art.w + 2;
      g.fillRect(ox, b.y, art.w * 2, art.h * 2, st(2));
      for (let yy = 0; yy < art.h; yy++) {
        for (let xx = 0; xx < art.w; xx++) {
          const c = art.get(xx, yy);
          if (c >>> 24 === 0) continue;
          g.fillRect(ox + xx * 2, b.y + yy * 2, 2, 2, c);
        }
      }
    }
    if (o.labels !== false) drawText(g, b.it.label.toUpperCase().slice(0, 30), b.x, b.y + b.h - labelH + 2, bn(4));
  }
  return g;
}
