// Gallery entries for the window frame (gallery.html#frame): every tier on its wall, and close-ups of the pieces.
import { putBuffer } from '../pixel/canvas';
import type { GalleryEntry } from '../pixel/gallery-types';
import { frameArt } from './art';
import { VIEW_H, VIEW_W, type FrameSpec } from './layout';
import { fullscreenGlyph, rotateArt } from './shell-art';
import { backdropArt } from './wall';

const MARGIN_X = 48;
const MARGIN_Y = 40;

function wallEntry(id: string, spec: FrameSpec, label: string): GalleryEntry {
  const w = VIEW_W + 2 * MARGIN_X;
  const h = VIEW_H + 2 * MARGIN_Y;
  return {
    id,
    group: 'frame',
    w,
    h,
    scale: 1,
    label,
    draw(ctx) {
      const buf = backdropArt({ cols: w, rows: h, gx: MARGIN_X, gy: MARGIN_Y, left: 0, top: 0, cssW: w, cssH: h }, spec);
      putBuffer(ctx, buf);
    },
  };
}

/** A crop of the full frame (with every ornament), for a close look. */
function cropEntry(id: string, x: number, y: number, w: number, h: number, label: string): GalleryEntry {
  return {
    id,
    group: 'frame',
    w,
    h,
    scale: 4,
    label,
    draw(ctx) {
      const art = backdropArt({ cols: VIEW_W + 2 * MARGIN_X, rows: VIEW_H + 2 * MARGIN_Y, gx: MARGIN_X, gy: MARGIN_Y, left: 0, top: 0, cssW: 0, cssH: 0 }, { band: 16, ornX: true, ornY: true });
      putBuffer(ctx, art.crop(x, y, w, h));
    },
  };
}

const FULL: FrameSpec = { band: 16, ornX: true, ornY: true };

export const galleryEntries: GalleryEntry[] = [
  wallEntry('full_ornate', FULL, 'full band, candles, crest, sconces, pendant (room on both axes)'),
  wallEntry('full_band', { band: 16, ornX: false, ornY: false }, 'full band only (16 px margin)'),
  wallEntry('full_sides', { band: 16, ornX: true, ornY: false }, 'full band + side sconces (wide window)'),
  wallEntry('slim', { band: 8, ornX: false, ornY: false }, 'slim band (8–15 px margin)'),
  wallEntry('hairline', { band: 3, ornX: false, ornY: false }, 'hairline (3–7 px margin)'),
  cropEntry('corner_top_left', MARGIN_X - 40, MARGIN_Y - 36, 100, 70, 'top-left corner: skull block, candle'),
  cropEntry('crest', MARGIN_X + VIEW_W / 2 - 40, MARGIN_Y - 34, 80, 44, 'crest and eye keystone'),
  cropEntry('plaque', MARGIN_X + VIEW_W / 2 - 45, MARGIN_Y + VIEW_H - 4, 90, 40, 'MEMENTO MORI plaque, skull pendant'),
  cropEntry('sconce_left', MARGIN_X - 40, MARGIN_Y + VIEW_H / 2 - 26, 60, 44, 'left sconce and rosette'),
  {
    id: 'rotate_layer',
    group: 'frame',
    w: 196,
    h: 422,
    scale: 2,
    label: 'the rotate-your-device layer on a phone held upright (the words are DOM text over the panel)',
    draw(ctx) {
      putBuffer(ctx, rotateArt(196, 422).buf);
    },
  },
  {
    id: 'fullscreen_enter',
    group: 'frame',
    w: 15,
    h: 15,
    scale: 4,
    label: 'fullscreen toggle (touch devices)',
    draw(ctx) {
      putBuffer(ctx, fullscreenGlyph(false));
    },
  },
  {
    id: 'fullscreen_leave',
    group: 'frame',
    w: 15,
    h: 15,
    scale: 4,
    label: 'leave fullscreen',
    draw(ctx) {
      putBuffer(ctx, fullscreenGlyph(true));
    },
  },
  {
    id: 'frame_only',
    group: 'frame',
    w: VIEW_W + 60,
    h: VIEW_H + 60,
    scale: 1,
    label: 'the frame alone (transparent)',
    draw(ctx) {
      const art = frameArt(FULL);
      if (art) putBuffer(ctx, art.buf);
    },
  },
];
