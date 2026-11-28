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

/** Grab offset after a 90° turn of the carried item: swap the axes, clamp into the new footprint. */
export function rotateGrab(grab: { x: number; y: number }, footprint: { w: number; h: number }): { x: number; y: number } {
  return { x: Math.min(grab.y, footprint.w - 1), y: Math.min(grab.x, footprint.h - 1) };
}
