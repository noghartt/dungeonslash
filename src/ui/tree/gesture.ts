/**
 * Pinch math of the tree chart (pure). The chart has a few discrete zoom levels (`ZOOMS`); a pinch asks for the
 * level whose scale is nearest — in log space, so each step needs the same relative spread of the fingers — to
 * the scale at the start of the pinch times how much the fingers spread since. Measured from the start of the
 * pinch (not step by step), so wobbling fingers never ratchet the zoom.
 */
export interface Pt {
  x: number;
  y: number;
}

export const distance = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);
export const midpoint = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** The zoom level a pinch asks for. `zoom0`: level when the pinch began; `d0` / `d`: finger spread then / now. */
export function pinchZoom(zoom0: number, d0: number, d: number, zooms: readonly number[]): number {
  if (!(d0 > 0) || !(d > 0)) return zoom0;
  const base = zooms[zoom0];
  if (base === undefined) return zoom0;
  const want = Math.log(base * (d / d0));
  let best = zoom0;
  let bestErr = Infinity;
  zooms.forEach((z, i) => {
    const err = Math.abs(Math.log(z) - want);
    if (err < bestErr - 1e-9) {
      best = i;
      bestErr = err;
    }
  });
  return best;
}
