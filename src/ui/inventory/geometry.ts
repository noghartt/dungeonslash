/** Pure layout helpers of the inventory UI (no DOM). */

const SCALES = [1, 0.75, 0.5, 0.375, 0.25];

/** Largest pixel-friendly scale at which a w×h picture fits a box (1 when it fits as is). */
export function fitScale(w: number, h: number, boxW: number, boxH: number): number {
  for (const s of SCALES) if (w * s <= boxW && h * s <= boxH) return s;
  return SCALES[SCALES.length - 1] ?? 0.25;
}

/** Cell under a point of a grid element, minus the grab offset of the carried item (cells grids). */
export function dropCell(px: number, py: number, cell: number, grab: { x: number; y: number }, slots: boolean): { x: number; y: number } {
  const cx = Math.floor(px / cell);
  const cy = Math.floor(py / cell);
  return slots ? { x: cx, y: cy } : { x: cx - grab.x, y: cy - grab.y };
}

/**
 * Grab cell after a 90° turn of the carried item, following its art: turning to `rotated` (the icon turns
 * clockwise) maps (x, y) → (newW − 1 − y, x); turning back is the inverse, (x, y) → (y, newH − 1 − x).
 * `footprint` is the NEW footprint; the result is clamped into it.
 */
export function rotateGrab(grab: { x: number; y: number }, footprint: { w: number; h: number }, clockwise: boolean): { x: number; y: number } {
  const p = clockwise ? { x: footprint.w - 1 - grab.y, y: grab.x } : { x: grab.y, y: footprint.h - 1 - grab.x };
  return { x: Math.max(0, Math.min(footprint.w - 1, p.x)), y: Math.max(0, Math.min(footprint.h - 1, p.y)) };
}
