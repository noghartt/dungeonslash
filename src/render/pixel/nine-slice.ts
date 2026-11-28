// 9-slice frames: corners drawn as-is, edges and centre tiled (or stretched) to any size.

import { PixelBuffer } from './buffer';

export interface NineSlice {
  buf: PixelBuffer;
  /** Insets of the fixed corner regions in source pixels. */
  left: number;
  top: number;
  right: number;
  bottom: number;
  /** How edges fill: 'tile' repeats ornament (default), 'stretch' scales nearest-neighbour. */
  edges?: 'tile' | 'stretch';
  /** How the centre fills; 'none' leaves it transparent. Default 'tile'. */
  center?: 'tile' | 'stretch' | 'none';
}

/** Copy a source rect to a destination rect, tiling or nearest-stretching. */
function fillRegion(
  dst: PixelBuffer,
  src: PixelBuffer,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  mode: 'tile' | 'stretch',
): void {
  if (sw <= 0 || sh <= 0 || dw <= 0 || dh <= 0) return;
  for (let y = 0; y < dh; y++) {
    const oy = mode === 'tile' ? y % sh : Math.min(sh - 1, Math.floor((y * sh) / dh));
    for (let x = 0; x < dw; x++) {
      const ox = mode === 'tile' ? x % sw : Math.min(sw - 1, Math.floor((x * sw) / dw));
      const c = src.get(sx + ox, sy + oy);
      if (c >>> 24 !== 0) dst.set(dx + x, dy + y, c);
    }
  }
}

/** Draw a 9-slice into `dst` covering (x, y, w, h). w/h smaller than the corners are clamped up. */
export function drawNineSlice(dst: PixelBuffer, ns: NineSlice, x: number, y: number, w: number, h: number): void {
  const { buf: s, left: l, top: t, right: r, bottom: b } = ns;
  const edges = ns.edges ?? 'tile';
  const center = ns.center ?? 'tile';
  w = Math.max(w, l + r);
  h = Math.max(h, t + b);
  const cw = s.w - l - r;
  const ch = s.h - t - b;
  const iw = w - l - r;
  const ih = h - t - b;
  if (center !== 'none') fillRegion(dst, s, l, t, cw, ch, x + l, y + t, iw, ih, center);
  fillRegion(dst, s, l, 0, cw, t, x + l, y, iw, t, edges); // top
  fillRegion(dst, s, l, s.h - b, cw, b, x + l, y + h - b, iw, b, edges); // bottom
  fillRegion(dst, s, 0, t, l, ch, x, y + t, l, ih, edges); // left
  fillRegion(dst, s, s.w - r, t, r, ch, x + w - r, y + t, r, ih, edges); // right
  fillRegion(dst, s, 0, 0, l, t, x, y, l, t, 'tile');
  fillRegion(dst, s, s.w - r, 0, r, t, x + w - r, y, r, t, 'tile');
  fillRegion(dst, s, 0, s.h - b, l, b, x, y + h - b, l, b, 'tile');
  fillRegion(dst, s, s.w - r, s.h - b, r, b, x + w - r, y + h - b, r, b, 'tile');
}

/** A new buffer of size w x h holding the frame. */
export function nineSliceBuffer(ns: NineSlice, w: number, h: number): PixelBuffer {
  const out = new PixelBuffer(Math.max(w, ns.left + ns.right), Math.max(h, ns.top + ns.bottom));
  drawNineSlice(out, ns, 0, 0, out.w, out.h);
  return out;
}

/**
 * Build a 9-slice source from four generators: `corner` draws the top-left corner (mirrored to the others),
 * `edgeH` one tile of the top edge (mirrored for the bottom), `edgeV` one tile of the left edge (mirrored for
 * the right), `fill` one tile of the centre.
 */
export function buildNineSlice(opts: {
  corner: PixelBuffer;
  edgeH: PixelBuffer;
  edgeV: PixelBuffer;
  fill?: PixelBuffer;
  center?: NineSlice['center'];
}): NineSlice {
  const { corner, edgeH, edgeV, fill } = opts;
  const c = corner.w;
  const cwid = Math.max(edgeH.w, fill?.w ?? 1);
  const chgt = Math.max(edgeV.h, fill?.h ?? 1);
  const w = c * 2 + cwid;
  const h = c * 2 + chgt;
  const s = new PixelBuffer(w, h);
  // the fill runs under the edges (edges are usually thinner than the corners)
  if (fill) fillRegion(s, fill, 0, 0, fill.w, fill.h, edgeV.w, edgeH.h, w - edgeV.w * 2, h - edgeH.h * 2, 'tile');
  const edgeB = new PixelBuffer(edgeH.w, edgeH.h).blit(edgeH, 0, 0, { flipY: true });
  const edgeR = new PixelBuffer(edgeV.w, edgeV.h).blit(edgeV, 0, 0, { flipX: true });
  fillRegion(s, edgeH, 0, 0, edgeH.w, edgeH.h, c, 0, cwid, edgeH.h, 'tile');
  fillRegion(s, edgeB, 0, 0, edgeB.w, edgeB.h, c, h - edgeB.h, cwid, edgeB.h, 'tile');
  fillRegion(s, edgeV, 0, 0, edgeV.w, edgeV.h, 0, c, edgeV.w, chgt, 'tile');
  fillRegion(s, edgeR, 0, 0, edgeR.w, edgeR.h, w - edgeR.w, c, edgeR.w, chgt, 'tile');
  s.blit(corner, 0, 0);
  s.blit(corner, w - c, 0, { flipX: true });
  s.blit(corner, 0, h - c, { flipY: true });
  s.blit(corner, w - c, h - c, { flipX: true, flipY: true });
  return { buf: s, left: c, top: c, right: c, bottom: c, edges: 'tile', center: opts.center ?? (fill ? 'tile' : 'none') };
}
