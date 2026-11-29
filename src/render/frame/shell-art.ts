// Art of the shell's own notices on phones (ADR 0027; DOM-free, master palette, gallery `#frame`):
//
//  - the ROTATE layer: the wall the game's frame hangs on, with a candle-lit plaque in its middle — an iron-and-gilt
//    band (the frame's slim tier and its skull corner blocks) around a dark stone panel that shows a device held
//    upright, a turning arrow and the device on its side. The words and the buttons are DOM text in the bundled
//    pixel fonts, laid over the panel on the same pixel grid (src/app/mobile.ts).
//  - the FULLSCREEN glyph: an iron plate with gilt corner brackets (pointing out = enter, pointing in = leave).

import { PixelBuffer } from '../pixel/buffer';
import { PAL } from '../pixel/palette';
import { hash3, valueNoise2 } from '../pixel/prng';
import { plaqueArt } from './art';
import { wallAround } from './wall';

/** The plaque's panel in art px (even, so the wall's courses stay on whole pixels). */
export const ROTATE_PANEL_W = 164;
export const ROTATE_PANEL_H = 144;
/** Room the plaque needs around its panel: the band, the candles above it, a little wall. */
export const ROTATE_MIN_COLS = ROTATE_PANEL_W + 2 * 8 + 6;
export const ROTATE_MIN_ROWS = ROTATE_PANEL_H + 2 * 8 + 14 + 8;
/** Height of the picture (the two devices and the arrow) at the top of the panel; the words go below it. */
export const ROTATE_PICTURE_H = 40;

const INK = PAL.stone[0]!;

export interface RotateArt {
  buf: PixelBuffer;
  /** the panel (where the words go) in `buf` */
  panel: { x: number; y: number; w: number; h: number };
}

/** A device seen from the front, `w × h` with its top-left at (x, y): an iron case, a dark glass, a home bar. */
function device(buf: PixelBuffer, x: number, y: number, w: number, h: number, lit: boolean): void {
  const rim = lit ? PAL.gold[5]! : PAL.steel[4]!;
  const rimLit = lit ? PAL.gold[7]! : PAL.steel[6]!;
  const rimDark = lit ? PAL.gold[3]! : PAL.steel[2]!;
  // ink outline with clipped corners, then the case
  buf.fillRect(x, y - 1, w, h + 2, INK);
  buf.fillRect(x - 1, y, w + 2, h, INK);
  buf.fillRect(x + 1, y, w - 2, h, rim);
  buf.fillRect(x, y + 1, w, h - 2, rim);
  // lit from the upper left
  buf.hline(x + 1, x + w - 2, y, rimLit);
  buf.vline(x, y + 1, y + h - 2, rimLit);
  buf.hline(x + 1, x + w - 2, y + h - 1, rimDark);
  buf.vline(x + w - 1, y + 1, y + h - 2, rimDark);
  // the glass
  const gx = x + 2;
  const gy = y + 2;
  const gw = w - 4;
  const gh = h - 4;
  buf.fillRect(gx, gy, gw, gh, lit ? PAL.night[2]! : PAL.stone[1]!);
  if (lit) {
    // the game on the turned device: a horizon of stone, a torch and its pool of light
    const floor = gy + Math.round(gh * 0.62);
    buf.fillRect(gx, floor, gw, gy + gh - floor, PAL.night[3]!);
    buf.hline(gx, gx + gw - 1, floor, PAL.night[5]!);
    const tx = gx + Math.round(gw * 0.3);
    buf.fillRect(tx - 2, floor - 3, 5, 3, PAL.rust[3]!);
    buf.fillRect(tx - 1, floor - 5, 3, 3, PAL.gold[4]!);
    buf.set(tx, floor - 4, PAL.gold[7]!);
    buf.set(tx, floor - 6, PAL.gold[5]!);
    buf.vline(tx, floor - 2, floor - 1, PAL.rust[5]!);
    // a figure further in, an arch behind it
    const ax = gx + Math.round(gw * 0.68);
    buf.fillRect(ax - 3, floor - 7, 7, 7, PAL.stone[0]!);
    buf.hline(ax - 2, ax + 2, floor - 8, PAL.stone[0]!);
    buf.strokeRect(ax - 4, floor - 8, 9, 9, PAL.night[4]!);
    buf.fillRect(ax - 1, floor - 4, 2, 4, PAL.bone[3]!);
    buf.set(ax - 1, floor - 5, PAL.bone[5]!);
    buf.hline(gx, gx + gw - 1, floor, PAL.night[5]!);
  } else {
    // upright: the same game squeezed into a band across the middle — the reason to turn it
    const by = gy + Math.round(gh * 0.36);
    const bh = Math.max(3, Math.round(gw * 0.56));
    buf.fillRect(gx, by, gw, bh, PAL.night[2]!);
    buf.hline(gx, gx + gw - 1, by + bh - 2, PAL.night[4]!);
    buf.set(gx + 2, by + bh - 3, PAL.gold[4]!);
  }
}

/** A quarter turn clockwise: an arc from above the upright device over to the lying one, with an arrowhead. */
function turnArrow(buf: PixelBuffer, cx: number, cy: number, r: number): void {
  const gold = PAL.gold[5]!;
  const dark = PAL.gold[2]!;
  const pts: [number, number][] = [];
  // from 200° to 340° (screen angles: 270° is up), clockwise
  for (let a = 205; a <= 335; a += 3) {
    const rad = (a * Math.PI) / 180;
    pts.push([Math.round(cx + Math.cos(rad) * r), Math.round(cy + Math.sin(rad) * r * 0.8)]);
  }
  for (const [x, y] of pts) buf.set(x, y + 1, dark);
  for (const [x, y] of pts) buf.set(x, y, gold);
  // arrowhead at the right end, pointing down-right
  const [ex, ey] = pts[pts.length - 1]!;
  const head = [
    [0, 0],
    [1, 1],
    [2, 2],
    [-3, 1],
    [-2, 1],
    [-1, 1],
    [0, 1],
    [1, 2],
    [2, -3],
    [2, -2],
    [2, -1],
    [2, 0],
    [2, 1],
    [1, 0],
    [0, 2],
    [1, 3],
    [-1, 2],
  ] as const;
  for (const [dx, dy] of head) buf.set(ex + dx, ey + dy + 1, dark);
  for (const [dx, dy] of head) buf.set(ex + dx, ey + dy, gold);
  buf.set(ex + 2, ey + 2, PAL.gold[7]!);
}

/** The plaque's panel: dark stone with a sunk field, the picture at its top and a gilt rule under it. */
function panel(w: number, h: number, seed: number): PixelBuffer {
  const buf = new PixelBuffer(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // slow patches of pitting, never single-pixel noise
      const n = valueNoise2(x / 9, y / 6, seed + 3);
      let c = n > 0.7 ? PAL.stone[1]! : PAL.stone[2]!;
      if ((hash3(x >> 2, y >> 1, seed) & 31) === 0) c = PAL.night[1]!;
      buf.data[y * w + x] = c;
    }
  }
  // a sunk field: shade under the upper and left arris, a lit lower and right one (the light is upper left)
  buf.hline(0, w - 1, 0, INK);
  buf.vline(0, 0, h - 1, INK);
  buf.hline(1, w - 1, 1, PAL.stone[1]!);
  buf.vline(1, 1, h - 1, PAL.stone[1]!);
  buf.hline(1, w - 1, h - 1, PAL.stone[4]!);
  buf.vline(w - 1, 1, h - 1, PAL.stone[4]!);
  // the picture: upright device, the turn, the device on its side
  const mid = Math.floor(w / 2);
  const cy = Math.floor(ROTATE_PICTURE_H / 2) + 2;
  device(buf, mid - 46, cy - 14, 17, 29, false);
  device(buf, mid + 14, cy - 8, 33, 19, true);
  turnArrow(buf, mid - 8, cy + 4, 20);
  // a gilt rule with a boss, between the picture and the words
  const ry = ROTATE_PICTURE_H + 1;
  for (let x = 10; x < w - 10; x++) {
    buf.set(x, ry, (x - mid) % 4 === 0 ? PAL.gold[4]! : PAL.gold[2]!);
    buf.set(x, ry + 1, INK);
  }
  buf.fillRect(mid - 2, ry - 1, 4, 3, PAL.gold[5]!);
  buf.set(mid - 2, ry - 1, PAL.gold[7]!);
  buf.strokeRect(mid - 3, ry - 2, 6, 5, INK);
  return buf;
}

/**
 * The rotate layer for a canvas of `cols × rows` art px: wall, the plaque centred on it, its candles.
 * Smaller than the plaque needs (`ROTATE_MIN_*`) the plaque is clipped by the canvas; the caller picks the scale.
 */
export function rotateArt(cols: number, rows: number, seed = 7): RotateArt {
  const w = ROTATE_PANEL_W;
  const h = ROTATE_PANEL_H;
  // centred, on even coordinates (the wall's running bond is centred on the panel); a little low: the candles
  const x = Math.max(8, (Math.floor((cols - w) / 2) >> 1) << 1);
  const y = Math.max(22, (Math.floor((rows - h) / 2 + 5) >> 1) << 1);
  const buf = wallAround(cols, rows, { x, y, w, h }, plaqueArt(w, h, true, seed), seed);
  buf.blit(panel(w, h, seed), x, y);
  return { buf, panel: { x, y, w, h } };
}

/** The fullscreen toggle, 15 × 15: an iron plate, gilt corner brackets pointing out (`active`: pointing in). */
export function fullscreenGlyph(active: boolean): PixelBuffer {
  const n = 15;
  const buf = new PixelBuffer(n, n);
  buf.fillRect(1, 0, n - 2, n, INK);
  buf.fillRect(0, 1, n, n - 2, INK);
  buf.fillRect(1, 1, n - 2, n - 2, PAL.steel[2]!);
  buf.hline(1, n - 2, 1, PAL.steel[4]!);
  buf.vline(1, 1, n - 2, PAL.steel[4]!);
  buf.hline(2, n - 2, n - 2, PAL.steel[1]!);
  buf.vline(n - 2, 2, n - 2, PAL.steel[1]!);
  const gold = PAL.gold[5]!;
  const lit = PAL.gold[7]!;
  // one bracket per corner: an L of 4 px; `active` turns each one round its corner cell
  const corner = (cx: number, cy: number, sx: number, sy: number): void => {
    const ox = active ? cx + sx * 3 : cx;
    const oy = active ? cy + sy * 3 : cy;
    const dx = active ? -sx : sx;
    const dy = active ? -sy : sy;
    for (let k = 0; k < 4; k++) {
      buf.set(ox + dx * k, oy, gold);
      buf.set(ox, oy + dy * k, gold);
    }
    buf.set(ox, oy, lit);
  };
  corner(3, 3, 1, 1);
  corner(n - 4, 3, -1, 1);
  corner(3, n - 4, 1, -1);
  corner(n - 4, n - 4, -1, -1);
  return buf;
}
