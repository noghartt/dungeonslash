// Catalog group `scenes`: the composed first-person frames (480 × 270, shown ×2).

import { PixelBuffer } from '../../pixel/buffer';
import { putBuffer } from '../../pixel/canvas';
import type { GalleryEntry } from '../../pixel/gallery-types';
import { FP_H, FP_W } from '../types';
import { FP_SCENES, renderScene } from './index';

const scratch = new PixelBuffer(FP_W, FP_H);

export const fpCatalogEntries: GalleryEntry[] = FP_SCENES.map((def) => ({
  id: def.id,
  group: 'scenes',
  w: FP_W,
  h: FP_H,
  scale: 2,
  animated: def.animated,
  label: def.label,
  draw: (ctx, tMs) => putBuffer(ctx, renderScene(def, tMs, scratch)),
}));
