// Gallery group `ossuary` (gallery.html#ossuary): the review sheets of sheets.ts as gallery entries.

import type { GalleryEntry } from '../../pixel/gallery-types';
import { putBuffer } from '../../pixel/canvas';
import type { PixelBuffer } from '../../pixel/buffer';
import { sheets } from './sheets';

export const galleryEntries: GalleryEntry[] = sheets.map((s) => {
  // static sheets are film strips: render once, keep the buffer
  let still: PixelBuffer | undefined;
  return {
    id: s.id,
    group: 'ossuary',
    w: s.w,
    h: s.h,
    scale: s.scale ?? 3,
    animated: s.animated,
    label: s.label,
    draw(ctx, t) {
      putBuffer(ctx, s.animated ? s.render(t) : (still ??= s.render(t)));
    },
  };
});
