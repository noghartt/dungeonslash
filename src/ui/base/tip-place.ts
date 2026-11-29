/**
 * Where the tooltip box goes (pure, view pixels). With the mouse: below the anchor, above it when it would not
 * fit — as it always was. With a finger: never under the finger — above the anchor first (the hand comes from
 * below), then beside the finger, below only as the last resort; always inside the view.
 */
export interface TipRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TipPlacement {
  left: number;
  top: number;
  side: 'below' | 'above' | 'right' | 'left';
}

/** Half-size of the area a fingertip hides around the touch point (it reaches further down: the finger). */
export const FINGER = { left: 12, right: 12, up: 14, down: 26 } as const;

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export function placeTip(anchor: TipRect, size: { w: number; h: number }, view: { w: number; h: number }, touch: { x: number; y: number } | null = null, gap = 3, margin = 2): TipPlacement {
  const maxLeft = Math.max(margin, view.w - size.w - margin);
  const maxTop = Math.max(margin, view.h - size.h - margin);
  if (!touch) {
    let top = anchor.y + anchor.h + gap;
    let side: TipPlacement['side'] = 'below';
    if (top + size.h > view.h - margin) {
      top = anchor.y - size.h - gap;
      side = 'above';
    }
    return { left: clamp(Math.round(anchor.x), margin, maxLeft), top: clamp(Math.round(top), margin, maxTop), side };
  }
  const p = touch;
  const zone = { x0: p.x - FINGER.left, y0: p.y - FINGER.up, x1: p.x + FINGER.right, y1: p.y + FINGER.down };
  const cx = anchor.x + anchor.w / 2;
  const cy = Math.min(anchor.y + anchor.h / 2, p.y);
  const candidates: TipPlacement[] = [
    { side: 'above', left: cx - size.w / 2, top: Math.min(anchor.y, zone.y0) - gap - size.h },
    { side: 'right', left: Math.max(anchor.x + anchor.w, zone.x1) + gap, top: cy - size.h / 2 },
    { side: 'left', left: Math.min(anchor.x, zone.x0) - gap - size.w, top: cy - size.h / 2 },
    { side: 'below', left: cx - size.w / 2, top: Math.max(anchor.y + anchor.h, zone.y1) + gap },
  ];
  const fits = (c: TipPlacement): boolean => {
    // the free axis may slide along the edge; the placing axis must not be clamped
    if (c.side === 'above' || c.side === 'below') return c.top >= margin && c.top + size.h <= view.h - margin;
    return c.left >= margin && c.left + size.w <= view.w - margin;
  };
  const overlap = (c: TipPlacement): number => {
    const w = Math.min(c.left + size.w, zone.x1) - Math.max(c.left, zone.x0);
    const h = Math.min(c.top + size.h, zone.y1) - Math.max(c.top, zone.y0);
    return w > 0 && h > 0 ? w * h : 0;
  };
  const place = (c: TipPlacement): TipPlacement => ({ side: c.side, left: clamp(Math.round(c.left), margin, maxLeft), top: clamp(Math.round(c.top), margin, maxTop) });
  for (const c of candidates) {
    if (!fits(c)) continue;
    const placed = place(c);
    if (overlap(placed) === 0) return placed;
  }
  // nothing fits cleanly (a huge tooltip): the placement that hides the least of it
  const placed = candidates.map(place);
  placed.sort((a, b) => overlap(a) - overlap(b));
  return placed[0] as TipPlacement;
}
