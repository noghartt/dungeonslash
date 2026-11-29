// Catalog group `mind` (/fp-catalog.html#mind): stress levels, the five bands of the dark, every affliction,
// virtue and trauma, Death's Door and the madness stingers, each applied over a reference first-person scene.
// The frames are built DOM-free in entries.ts; this file only puts them on canvases.

import { putBuffer } from '../../../pixel/canvas';
import type { GalleryEntry } from '../../../pixel/gallery-types';
import { MIND_CATALOG } from './entries';

export const fpCatalogEntries: GalleryEntry[] = MIND_CATALOG.map((e) => ({
  id: e.id,
  group: 'mind',
  w: e.w,
  h: e.h,
  scale: e.scale,
  animated: e.animated,
  label: e.label,
  draw: (ctx, tMs) => putBuffer(ctx, e.render(tMs)),
}));
