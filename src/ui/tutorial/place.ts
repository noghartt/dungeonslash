/**
 * Where a tour card goes (pure, view pixels, ADR 0035): never over its anchor, always inside the 640×360 view.
 * Beside the anchor first — below, above, right, left — on the side with the most room, sliding along that side to
 * stay on screen; when no side has room (a huge anchor), the spot of the view that covers the least of it.
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface CardPlacement {
  left: number;
  top: number;
  side: 'below' | 'above' | 'right' | 'left' | 'center' | 'corner';
}

export const VIEW = { w: 640, h: 360 } as const;

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** Area two rects share (0 when apart). */
export function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** The smallest rect holding every rect (null for none). */
export function unionRect(rects: readonly Rect[]): Rect | null {
  if (!rects.length) return null;
  const x0 = Math.min(...rects.map((r) => r.x));
  const y0 = Math.min(...rects.map((r) => r.y));
  const x1 = Math.max(...rects.map((r) => r.x + r.w));
  const y1 = Math.max(...rects.map((r) => r.y + r.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** A rect grown by `by` on every side, kept inside the view. */
export function padRect(r: Rect, by: number, view: { w: number; h: number } = VIEW): Rect {
  const x0 = Math.max(0, r.x - by);
  const y0 = Math.max(0, r.y - by);
  const x1 = Math.min(view.w, r.x + r.w + by);
  const y1 = Math.min(view.h, r.y + r.h + by);
  return { x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) };
}

/**
 * `anchor`: the spotlight (already padded), or null for a card about the whole screen (centred). `gap`: space
 * between anchor and card. `margin`: space kept to the view's edges.
 */
export function placeCard(anchor: Rect | null, size: { w: number; h: number }, view: { w: number; h: number } = VIEW, gap = 4, margin = 4): CardPlacement {
  const maxLeft = Math.max(margin, view.w - size.w - margin);
  const maxTop = Math.max(margin, view.h - size.h - margin);
  if (!anchor) return { side: 'center', left: Math.round((view.w - size.w) / 2), top: Math.round((view.h - size.h) / 2) };
  const cx = anchor.x + anchor.w / 2;
  const cy = anchor.y + anchor.h / 2;
  const room = {
    below: view.h - margin - (anchor.y + anchor.h + gap),
    above: anchor.y - gap - margin,
    right: view.w - margin - (anchor.x + anchor.w + gap),
    left: anchor.x - gap - margin,
  };
  const sides: { side: CardPlacement['side']; left: number; top: number; fits: boolean; spare: number }[] = [
    { side: 'below', left: clamp(cx - size.w / 2, margin, maxLeft), top: anchor.y + anchor.h + gap, fits: room.below >= size.h, spare: room.below - size.h },
    { side: 'above', left: clamp(cx - size.w / 2, margin, maxLeft), top: anchor.y - gap - size.h, fits: room.above >= size.h, spare: room.above - size.h },
    { side: 'right', left: anchor.x + anchor.w + gap, top: clamp(cy - size.h / 2, margin, maxTop), fits: room.right >= size.w, spare: room.right - size.w },
    { side: 'left', left: anchor.x - gap - size.w, top: clamp(cy - size.h / 2, margin, maxTop), fits: room.left >= size.w, spare: room.left - size.w },
  ];
  // the vertical sides read best (the eye goes down from the thing); a side is taken in that order when it fits
  const fit = sides.find((s) => s.fits);
  if (fit) return { side: fit.side, left: Math.round(fit.left), top: Math.round(fit.top) };
  // no side has room: the place (corners, edge middles, centre) that hides the least of the anchor
  const xs = [margin, Math.round((view.w - size.w) / 2), maxLeft];
  const ys = [margin, Math.round((view.h - size.h) / 2), maxTop];
  let best: CardPlacement = { side: 'corner', left: xs[0]!, top: ys[0]! };
  let least = Infinity;
  for (const top of ys) {
    for (const left of xs) {
      const covered = overlapArea({ x: left, y: top, w: size.w, h: size.h }, anchor);
      if (covered < least) {
        least = covered;
        best = { side: 'corner', left, top };
      }
    }
  }
  return best;
}
