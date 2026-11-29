// Catalog entries for the shared fp contract: the framing guide (horizon, rank distances, human heights per rank).

import { PixelBuffer } from '../pixel/buffer';
import { putBuffer } from '../pixel/canvas';
import { drawText } from '../pixel/font';
import { PAL } from '../pixel/palette';
import type { GalleryEntry } from '../pixel/gallery-types';
import { EYE_HEIGHT, FP_FOCAL, FP_H, FP_W, HORIZON_Y, HUMAN_HEIGHT, RANK_DIST, RANK_LANE } from './types';

/** Framing guide: where the floor line and a 0.85-unit human land for each rank distance. */
export function framingGuide(): PixelBuffer {
  const g = new PixelBuffer(FP_W, FP_H).clear(PAL.stone[1]!);
  g.hline(0, FP_W - 1, HORIZON_Y, PAL.stone[5]!);
  for (let r = 0; r < 4; r++) {
    const d = RANK_DIST[r]!;
    const scale = FP_FOCAL / d;
    const feet = Math.round(HORIZON_Y + EYE_HEIGHT * scale);
    const head = Math.round(feet - HUMAN_HEIGHT * scale);
    const cx = Math.round(FP_W / 2 + RANK_LANE[r]! * scale);
    const hw = Math.round(0.18 * scale);
    const c = [PAL.blood[6]!, PAL.gold[5]!, PAL.teal[6]!, PAL.violet[6]!][r]!;
    if (feet < FP_H) g.hline(0, FP_W - 1, feet, PAL.stone[3]!);
    g.strokeRect(cx - hw, head, hw * 2, Math.min(FP_H - 1, feet) - head, c);
    drawText(g, `R${r + 1} ${Math.round(HUMAN_HEIGHT * scale)}PX`, cx - hw + 2, head + 2, c);
  }
  // bottom HUD deck
  g.strokeRect(0, FP_H - 54, FP_W, 54, PAL.steel[4]!);
  drawText(g, 'HUD DECK', 4, FP_H - 50, PAL.steel[6]!);
  return g;
}

export const fpCatalogEntries: GalleryEntry[] = [
  {
    id: 'framing_guide',
    group: 'core',
    w: FP_W,
    h: FP_H,
    scale: 2,
    label: 'horizon, rank 1–4 distances, a 0.85-unit human per rank, HUD deck',
    draw: (ctx) => putBuffer(ctx, framingGuide()),
  },
];
