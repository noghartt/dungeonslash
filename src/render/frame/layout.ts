/**
 * Where the 640×360 game sits in the window, and how much ornamental frame fits around it (pure, unit-tested).
 *
 * Policy (ADR 0009 + the shell frame):
 *  - The scale is counted in DEVICE pixels per view pixel. From 2 device px up it is a whole number: the largest
 *    that fits the game WITH at least the slim band around it (the game is always framed — a window that is an
 *    exact multiple, fullscreen included, gives up one scale step for the frame); only when even 2 device px leave
 *    no room for the slim band does the game keep 2 and take what margin is left. The frame then takes that
 *    margin: the full band (16 view px, plus its candles and crests where they fit), the slim band (8), a
 *    hairline (3) or nothing.
 *  - Between 1 and 2 device px the scale is fractional (pixelated) and sized so the game AND the widest band that
 *    keeps it at ≥ 1 device px fit; below 1 device px the bare game fills the window. Fractional scales snap down to
 *    a 1/40 step, which keeps the game rect whole device pixels on both axes (640 and 360 are 16·40 and 9·40).
 *  - Nothing is ever cut: the game rect lies inside the window at every size and aspect.
 */
import { VIEW_H, VIEW_W } from '../../data/ids';

export { VIEW_H, VIEW_W };

/** Band thicknesses in view px, widest first: full (carved stone, iron, gilt), slim (iron + gilt), hairline. */
export const FRAME_BANDS = [16, 8, 3] as const;
export const FULL_BAND = FRAME_BANDS[0];
/** How far the full band's ornaments (candles, crests, sconces, pendants) stick out beyond it, view px. */
export const FRAME_ORNAMENT = 14;

export interface FrameSpec {
  /** band thickness in view px (0 = no frame) */
  band: number;
  /** the side ornaments (sconces with candles) stick out left and right */
  ornX: boolean;
  /** the top and bottom ornaments (corner candles, crest, pendants) stick out */
  ornY: boolean;
}

export interface StageLayout {
  /** CSS px per view px (the overlay's transform and the canvas size) */
  scale: number;
  /** device px per view px (`scale × devicePixelRatio`): whole from 2 up */
  device: number;
  dpr: number;
  /** the game rect in CSS px; `x`/`y` lie on whole device pixels */
  x: number;
  y: number;
  w: number;
  h: number;
  /** viewport in CSS px */
  viewW: number;
  viewH: number;
  frame: FrameSpec;
  /** free margin around the game on each side, whole view px */
  marginX: number;
  marginY: number;
}

const EPS = 1e-6;
const NO_FRAME: FrameSpec = { band: 0, ornX: false, ornY: false };

/** The outer extent of a frame around the game, view px per side (band + ornaments on that axis). */
export function frameExtent(f: FrameSpec): { x: number; y: number } {
  const orn = f.band === FULL_BAND ? FRAME_ORNAMENT : 0;
  return { x: f.band + (f.ornX ? orn : 0), y: f.band + (f.ornY ? orn : 0) };
}

/** Layout for a viewport of `viewW × viewH` CSS px at `devicePixelRatio`. */
export function computeLayout(viewW: number, viewH: number, devicePixelRatio = 1): StageLayout {
  const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  if (!(Number.isFinite(viewW) && Number.isFinite(viewH) && viewW > 0 && viewH > 0)) {
    return { scale: 1, device: dpr, dpr, x: 0, y: 0, w: VIEW_W, h: VIEW_H, viewW: VIEW_W, viewH: VIEW_H, frame: NO_FRAME, marginX: 0, marginY: 0 };
  }
  const W = viewW * dpr;
  const H = viewH * dpr;
  const fit = Math.min(W / VIEW_W, H / VIEW_H);
  let device = fit;
  let band = 0;
  if (fit >= 2 - EPS) {
    const slim = FRAME_BANDS[1];
    const framed = Math.floor(Math.min(W / (VIEW_W + 2 * slim), H / (VIEW_H + 2 * slim)) + EPS);
    device = Math.max(2, Math.min(Math.floor(fit + EPS), framed));
  } else {
    if (fit >= 1) {
      for (const F of FRAME_BANDS) {
        const s = Math.min(W / (VIEW_W + 2 * F), H / (VIEW_H + 2 * F));
        if (s >= 1 - EPS) {
          device = s;
          band = F;
          break;
        }
      }
    }
    // fractional scales snap down to 1/40: then 640 and 360 are both whole device pixels (16 : 9 = 640 : 360)
    device = Math.max(1 / 40, Math.floor(device * 40 + EPS) / 40);
  }
  const wDev = Math.min(W, Math.round(VIEW_W * device));
  const hDev = Math.min(H, Math.round(VIEW_H * device));
  const marginX = Math.max(0, Math.floor((W - VIEW_W * device) / 2 / device + EPS));
  const marginY = Math.max(0, Math.floor((H - VIEW_H * device) / 2 / device + EPS));
  if (fit >= 2 - EPS) band = FRAME_BANDS.find((F) => F <= Math.min(marginX, marginY)) ?? 0;
  const full = band === FULL_BAND;
  const frame: FrameSpec = {
    band,
    ornX: full && marginX >= FULL_BAND + FRAME_ORNAMENT,
    ornY: full && marginY >= FULL_BAND + FRAME_ORNAMENT,
  };
  // centred on whole DEVICE pixels: a half-pixel offset would blur every scaled pixel
  const x = Math.max(0, Math.floor((W - wDev) / 2)) / dpr;
  const y = Math.max(0, Math.floor((H - hDev) / 2)) / dpr;
  return { scale: device / dpr, device, dpr, x, y, w: wDev / dpr, h: hDev / dpr, viewW, viewH, frame, marginX, marginY };
}

/**
 * The backdrop grid: a canvas of whole view pixels covering the window, aligned with the game's pixel grid.
 * `gx`/`gy` = the game's top-left cell in it; `left`/`top` = its CSS offset (≤ 0); `cssW`/`cssH` its CSS size.
 */
export interface BackdropGrid {
  cols: number;
  rows: number;
  gx: number;
  gy: number;
  left: number;
  top: number;
  cssW: number;
  cssH: number;
}

export function backdropGrid(l: StageLayout): BackdropGrid {
  const n = l.device;
  const gxDev = l.x * l.dpr;
  const gyDev = l.y * l.dpr;
  const gx = Math.max(0, Math.ceil(gxDev / n - EPS));
  const gy = Math.max(0, Math.ceil(gyDev / n - EPS));
  const right = Math.max(0, Math.ceil((l.viewW * l.dpr - gxDev - VIEW_W * n) / n - EPS));
  const bottom = Math.max(0, Math.ceil((l.viewH * l.dpr - gyDev - VIEW_H * n) / n - EPS));
  const cols = gx + VIEW_W + right;
  const rows = gy + VIEW_H + bottom;
  return { cols, rows, gx, gy, left: (gxDev - gx * n) / l.dpr, top: (gyDev - gy * n) / l.dpr, cssW: (cols * n) / l.dpr, cssH: (rows * n) / l.dpr };
}
