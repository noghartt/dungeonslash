/**
 * Where the 640×360 game sits in the window, and how much ornamental frame fits around it (pure, unit-tested).
 *
 * Policy (ADR 0009 + the shell frame, ADR 0026; small windows and phones: ADR 0027):
 *  - The scale is counted in DEVICE pixels per view pixel. From 2 device px up it is a whole number: the largest
 *    that fits the game WITH at least the slim band around it (the game is always framed — a window that is an
 *    exact multiple, fullscreen included, gives up one scale step for the frame); only when even 2 device px leave
 *    no room for the slim band does the game keep 2 and take what margin is left. The frame then takes that
 *    margin: the full band (16 view px, plus its candles and crests where they fit), the slim band (8), a
 *    hairline (3) or nothing.
 *  - Between 1 and 2 device px the scale is fractional (pixelated) and sized so the game AND the widest band that
 *    keeps it at ≥ 1 device px fit; below 1 device px the bare game fills the window. Fractional scales snap down to
 *    a 1/40 step, which keeps the game rect whole device pixels on both axes (640 and 360 are 16·40 and 9·40).
 *  - A SMALL window is COMPACT (phones, small tablets, a small desktop window): when the framed policy above would
 *    leave the game below `COMPACT_BELOW` CSS px per view px, the frame may not cost any size. The game takes the
 *    largest scale that fits — a whole number of device pixels when the exact fit would be less than 5 % bigger
 *    (`COMPACT_WHOLE_WITHIN`), else the fractional fit on the 1/40 step: at 2–4 device px per view px an uneven
 *    pixel is a fraction of a millimetre, a game 8–25 % larger is what a thumb needs — and the frame gets only
 *    the margin that is left over anyway (on a phone in landscape: the wall left and right, usually no band;
 *    never a band below 1 device px per view px).
 *  - Safe area (notch, home indicator): the game rect lies inside the insets; the frame and the wall run under them.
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

/** Insets of the safe area (CSS px): `env(safe-area-inset-*)`. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}
export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

/** The frame may cost a scale step only while the game keeps at least this many CSS px per view px (≥ 800×450). */
export const COMPACT_BELOW = 1.25;
/** A compact window keeps a whole device-pixel scale unless the exact fit is at least this much bigger. */
export const COMPACT_WHOLE_WITHIN = 1.05;
/** In portrait, below this many CSS px per view px the game is too small to play: ask for landscape. */
export const ROTATE_BELOW = 0.9;

export interface LayoutOptions {
  /** safe-area insets, CSS px: the game rect stays inside them, the frame and the wall may run under them */
  safe?: Partial<Insets> | null;
  /** see `COMPACT_BELOW` (the default); 0 = never compact (the framed policy of ADR 0026 at every size) */
  compactBelow?: number;
}

export interface StageLayout {
  /** CSS px per view px (the overlay's transform and the canvas size) */
  scale: number;
  /** device px per view px (`scale × devicePixelRatio`): whole from 2 up (a compact window may be fractional) */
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
  /** free margin around the game on each side (to the window edge, the smaller side of the axis), whole view px */
  marginX: number;
  marginY: number;
  /** a small window: the game took the largest scale that fits, the frame only what was left (ADR 0027) */
  compact: boolean;
  /** the safe-area insets the game was kept inside, CSS px */
  safe: Insets;
}

const EPS = 1e-6;
const NO_FRAME: FrameSpec = { band: 0, ornX: false, ornY: false };

/** The outer extent of a frame around the game, view px per side (band + ornaments on that axis). */
export function frameExtent(f: FrameSpec): { x: number; y: number } {
  const orn = f.band === FULL_BAND ? FRAME_ORNAMENT : 0;
  return { x: f.band + (f.ornX ? orn : 0), y: f.band + (f.ornY ? orn : 0) };
}

/** Insets as finite, non-negative numbers; insets that leave no room for a game are ignored. */
function cleanInsets(safe: Partial<Insets> | null | undefined, viewW: number, viewH: number): Insets {
  if (!safe) return NO_INSETS;
  const n = (v: number | undefined): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
  const out: Insets = { top: n(safe.top), right: n(safe.right), bottom: n(safe.bottom), left: n(safe.left) };
  if (out.left + out.right > viewW / 2 || out.top + out.bottom > viewH / 2) return NO_INSETS;
  return out;
}

/** Fractional scales snap down to 1/40: then 640 and 360 are both whole device pixels (16 : 9 = 640 : 360). */
const snap40 = (device: number): number => Math.max(1 / 40, Math.floor(device * 40 + EPS) / 40);

/** The framed policy (ADR 0026) for a free area of `W × H` device px: the scale and, below 2, the band it was sized for. */
function framedScale(W: number, H: number, fit: number): { device: number; band: number } {
  if (fit >= 2 - EPS) {
    const slim = FRAME_BANDS[1];
    const framed = Math.floor(Math.min(W / (VIEW_W + 2 * slim), H / (VIEW_H + 2 * slim)) + EPS);
    return { device: Math.max(2, Math.min(Math.floor(fit + EPS), framed)), band: 0 };
  }
  let device = fit;
  let band = 0;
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
  return { device: snap40(device), band };
}

/** The compact policy: the largest scale that fits; whole device pixels when the fraction would add under 5 %. */
function compactScale(fit: number): number {
  const whole = Math.floor(fit + EPS);
  if (whole >= 1 && fit < whole * COMPACT_WHOLE_WITHIN) return whole;
  return snap40(fit);
}

/** Layout for a viewport of `viewW × viewH` CSS px at `devicePixelRatio`. */
export function computeLayout(viewW: number, viewH: number, devicePixelRatio = 1, options: LayoutOptions = {}): StageLayout {
  const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  if (!(Number.isFinite(viewW) && Number.isFinite(viewH) && viewW > 0 && viewH > 0)) {
    return { scale: 1, device: dpr, dpr, x: 0, y: 0, w: VIEW_W, h: VIEW_H, viewW: VIEW_W, viewH: VIEW_H, frame: NO_FRAME, marginX: 0, marginY: 0, compact: false, safe: NO_INSETS };
  }
  const safe = cleanInsets(options.safe, viewW, viewH);
  // the safe rect in device px, its near corner on a whole device pixel (the whole window when there are no insets)
  const sx0 = Math.ceil(safe.left * dpr - EPS);
  const sy0 = Math.ceil(safe.top * dpr - EPS);
  const W = viewW * dpr - safe.right * dpr - sx0;
  const H = viewH * dpr - safe.bottom * dpr - sy0;
  const fit = Math.min(W / VIEW_W, H / VIEW_H);
  const framed = framedScale(W, H, fit);
  const compactBelow = options.compactBelow ?? COMPACT_BELOW;
  const compact = framed.device / dpr < compactBelow - EPS;
  const device = compact ? compactScale(fit) : framed.device;
  const wDev = Math.min(W, Math.round(VIEW_W * device));
  const hDev = Math.min(H, Math.round(VIEW_H * device));
  // the margin runs to the window edge (the frame may lie under a notch); the tighter side of each axis counts
  const marginX = Math.max(0, Math.floor((Math.min(sx0, safe.right * dpr) + (W - VIEW_W * device) / 2) / device + EPS));
  const marginY = Math.max(0, Math.floor((Math.min(sy0, safe.bottom * dpr) + (H - VIEW_H * device) / 2) / device + EPS));
  // a band the scale was sized for (framed, below 2 device px); otherwise whatever the margin holds — but never a
  // band of less than a device pixel per view pixel (it would be mush)
  const left = device >= 1 - EPS ? (FRAME_BANDS.find((F) => F <= Math.min(marginX, marginY)) ?? 0) : 0;
  const band = !compact && fit < 2 - EPS ? framed.band : left;
  const full = band === FULL_BAND;
  const frame: FrameSpec = {
    band,
    ornX: full && marginX >= FULL_BAND + FRAME_ORNAMENT,
    ornY: full && marginY >= FULL_BAND + FRAME_ORNAMENT,
  };
  // centred in the safe rect on whole DEVICE pixels: a half-pixel offset would blur every scaled pixel
  const x = (sx0 + Math.max(0, Math.floor((W - wDev) / 2))) / dpr;
  const y = (sy0 + Math.max(0, Math.floor((H - hDev) / 2))) / dpr;
  return { scale: device / dpr, device, dpr, x, y, w: wDev / dpr, h: hDev / dpr, viewW, viewH, frame, marginX, marginY, compact, safe };
}

/**
 * Should the player be asked to turn the device? Portrait, and the game below `ROTATE_BELOW` CSS px per view px
 * (a phone held upright: a 0.6× band across the middle). Whether the device can turn at all (a coarse primary
 * pointer) is the caller's question: a narrow desktop window is not asked.
 */
export function rotateAdvised(l: StageLayout): boolean {
  return l.viewH > l.viewW && l.scale < ROTATE_BELOW - EPS;
}

/**
 * Where a square touch target of `size` CSS px (drawing a `glyph`-px picture in its middle) sits in the window's
 * top right corner: the picture `gap` px inside the safe area's corner, the target around it inside the window
 * (it may reach under a notch). Null when the TARGET — not just the picture — would touch the game or its frame:
 * a control of the shell must never take a touch that was meant for the game's edge.
 */
export function cornerTarget(l: StageLayout, size: number, glyph: number, gap = 4): { x: number; y: number; size: number } | null {
  if (!(size > 0) || size > l.viewW || size > l.viewH) return null;
  const pad = Math.max(0, (size - glyph) / 2);
  const x = Math.min(l.viewW - size, Math.max(0, l.viewW - l.safe.right - gap - glyph - pad));
  const y = Math.min(l.viewH - size, Math.max(0, l.safe.top + gap - pad));
  const ext = frameExtent(l.frame);
  const x0 = l.x - ext.x * l.scale;
  const y0 = l.y - ext.y * l.scale;
  const x1 = l.x + l.w + ext.x * l.scale;
  const y1 = l.y + l.h + ext.y * l.scale;
  const touches = x < x1 - EPS && x + size > x0 + EPS && y < y1 - EPS && y + size > y0 + EPS;
  return touches ? null : { x, y, size };
}

/** What the browser reports about the window, CSS px (0 / undefined = unknown). */
export interface ViewportProbe {
  innerW: number;
  innerH: number;
  /** `documentElement.clientWidth/Height`: the layout viewport without scrollbars */
  clientW: number;
  clientH: number;
  /** `window.visualViewport`, where it exists */
  visual?: { width: number; height: number; scale: number } | null;
  /** a text field has the focus (an on-screen keyboard may cover part of the window) */
  editing?: boolean;
  /** the size of the last layout */
  last?: { w: number; h: number } | null;
}

/**
 * The size the game is laid out in. Desktop: the layout viewport (`clientWidth/Height`, capped by `innerWidth/
 * Height`), as in ADR 0026. Where the VISUAL viewport is unscaled and differs from it by more than a pixel (a phone
 * browser's toolbars sliding in and out, an on-screen keyboard), the visual viewport is what the player sees and
 * wins. While a text field has the focus a window that only got SHORTER keeps its last size: the keyboard covers
 * the game instead of squeezing it (the browser pans the focused field into view), and the layout is measured
 * again when the field loses the focus.
 */
export function measureViewport(p: ViewportProbe): { w: number; h: number } {
  const pos = (v: number | undefined): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : Infinity);
  let w = Math.min(pos(p.innerW), pos(p.clientW));
  let h = Math.min(pos(p.innerH), pos(p.clientH));
  const v = p.visual;
  if (v && Math.abs(v.scale - 1) < 0.01 && pos(v.width) !== Infinity && pos(v.height) !== Infinity && (Math.abs(v.width - w) > 1 || Math.abs(v.height - h) > 1)) {
    w = v.width;
    h = v.height;
  }
  if (!Number.isFinite(w)) w = VIEW_W;
  if (!Number.isFinite(h)) h = VIEW_H;
  const last = p.last;
  if (p.editing && last && Math.abs(last.w - w) <= 1 && h < last.h) return { w: last.w, h: last.h };
  return { w, h };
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
