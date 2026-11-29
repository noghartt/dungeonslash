import { describe, expect, it } from 'vitest';
import { FRAME_BANDS, FRAME_ORNAMENT, FULL_BAND, VIEW_H, VIEW_W, backdropGrid, computeLayout, frameExtent } from './layout';

/** Viewports of the shell's contract (docs/adr/0026): desktop, laptop, retina, tablet, phone, odd. */
const SIZES: [number, number, number][] = [
  [1280, 720, 1],
  [1366, 768, 1],
  [1440, 900, 1],
  [1440, 900, 2],
  [1440, 790, 2],
  [1326, 777, 2],
  [1512, 870, 2],
  [1728, 1000, 2],
  [1920, 1080, 1],
  [1920, 960, 1],
  [2560, 1440, 1],
  [2560, 1300, 1],
  [1024, 768, 1],
  [800, 600, 1],
  [390, 844, 1],
  [390, 844, 3],
  [844, 390, 3],
  [1500, 860, 1],
  [1093, 520, 1.25],
  [3440, 1440, 1],
  [640, 360, 1],
  [500, 300, 1],
  [1600, 938, 1],
];

describe('computeLayout', () => {
  it.each(SIZES)('keeps the game and its frame inside %ix%i @%s', (w, h, dpr) => {
    const l = computeLayout(w, h, dpr);
    // the game rect lies in the window
    expect(l.x).toBeGreaterThanOrEqual(0);
    expect(l.y).toBeGreaterThanOrEqual(0);
    expect(l.x + l.w).toBeLessThanOrEqual(w + 1e-9);
    expect(l.y + l.h).toBeLessThanOrEqual(h + 1e-9);
    // canvas and overlay scale together: the rect is 640×360 view px at `scale`
    expect(l.w).toBeCloseTo(VIEW_W * l.scale, 9);
    expect(l.h).toBeCloseTo(VIEW_H * l.scale, 9);
    // …in whole device pixels
    expect(Math.abs(l.w * dpr - Math.round(l.w * dpr))).toBeLessThan(1e-6);
    expect(Math.abs(l.h * dpr - Math.round(l.h * dpr))).toBeLessThan(1e-6);
    // the frame (with its ornaments) fits in the margin it was given
    const ext = frameExtent(l.frame);
    expect(ext.x).toBeLessThanOrEqual(l.marginX);
    expect(ext.y).toBeLessThanOrEqual(l.marginY);
    expect(l.x * dpr * 1).toBeCloseTo(Math.round(l.x * dpr), 6); // whole device pixels
    expect(l.y * dpr).toBeCloseTo(Math.round(l.y * dpr), 6);
  });

  it('scales by whole device pixels from 2× up, the largest that fits the game with the slim band', () => {
    for (const [w, h, dpr] of SIZES) {
      const l = computeLayout(w, h, dpr);
      const fit = Math.min((w * dpr) / VIEW_W, (h * dpr) / VIEW_H);
      if (fit < 2) continue;
      const framed = Math.floor(Math.min((w * dpr) / (VIEW_W + 16), (h * dpr) / (VIEW_H + 16)));
      expect(Number.isInteger(l.device)).toBe(true);
      expect(l.device).toBe(Math.max(2, Math.min(Math.floor(fit), framed)));
    }
  });

  it('frames an exact multiple too (fullscreen gives up one scale step), except a bare 2× window', () => {
    expect(computeLayout(1280, 720).frame.band).toBe(0); // 2× exactly: no room, and the game never drops below 2
    expect(computeLayout(1920, 1080)).toMatchObject({ scale: 2, frame: { band: FULL_BAND, ornX: true, ornY: true } });
    expect(computeLayout(2560, 1440)).toMatchObject({ scale: 3, frame: { band: FULL_BAND } });
    expect(computeLayout(3840, 2160)).toMatchObject({ scale: 5, frame: { band: FULL_BAND } });
    expect(computeLayout(1920, 1080, 2)).toMatchObject({ device: 5, frame: { band: FULL_BAND } });
    // the user's window (a little larger than 2×) gets a band instead of game-to-edge
    expect(computeLayout(1326, 777, 2).frame.band).toBe(8);
    expect(computeLayout(1366, 768).frame.band).toBe(8);
    expect(computeLayout(1440, 790, 2).frame).toEqual({ band: FULL_BAND, ornX: true, ornY: false });
    expect(computeLayout(1440, 900).frame).toEqual({ band: FULL_BAND, ornX: true, ornY: true });
    expect(computeLayout(1500, 860).frame).toEqual({ band: FULL_BAND, ornX: true, ornY: true });
    expect(computeLayout(1292, 732).frame.band).toBe(3);
    expect(computeLayout(1290, 730).frame.band).toBe(0);
  });

  it('picks the band that fits the smaller margin, ornaments per axis', () => {
    for (const [w, h, dpr] of SIZES) {
      const l = computeLayout(w, h, dpr);
      if (l.device < 2) continue;
      const m = Math.min(l.marginX, l.marginY);
      expect(l.frame.band).toBe(FRAME_BANDS.find((b) => b <= m) ?? 0);
      expect(l.frame.ornX).toBe(l.frame.band === FULL_BAND && l.marginX >= FULL_BAND + FRAME_ORNAMENT);
      expect(l.frame.ornY).toBe(l.frame.band === FULL_BAND && l.marginY >= FULL_BAND + FRAME_ORNAMENT);
    }
  });

  it('below 2× goes fractional with the widest band that keeps ≥ 1 device px, below 1× bare', () => {
    const tablet = computeLayout(1024, 768);
    expect(tablet.frame.band).toBe(FULL_BAND);
    expect(tablet.scale).toBe(1.5); // 1024 / 672 = 1.52, snapped down to the 1/40 step
    expect(tablet.frame.ornY).toBe(true);
    const phone = computeLayout(390, 844, 3);
    expect(phone.device).toBeGreaterThanOrEqual(1);
    expect(phone.frame.band).toBe(FULL_BAND);
    const exact = computeLayout(640, 360);
    expect(exact).toMatchObject({ scale: 1, device: 1, x: 0, y: 0 });
    expect(exact.frame.band).toBe(0);
    const tiny = computeLayout(390, 844, 1);
    expect(tiny.frame.band).toBe(0);
    expect(tiny.scale).toBe(0.6); // 390 / 640 = 0.61, snapped down to the 1/40 step
    expect(computeLayout(672, 392).frame.band).toBe(FULL_BAND); // 1× exactly with the full band
  });

  it('never returns nonsense', () => {
    for (const [w, h] of [
      [0, 0],
      [-5, 100],
      [Number.NaN, 100],
      [100, Number.POSITIVE_INFINITY],
    ]) {
      const l = computeLayout(w!, h!);
      expect(l.scale).toBe(1);
      expect(l.frame.band).toBe(0);
    }
    expect(computeLayout(1280, 720, 0).scale).toBe(2);
    expect(computeLayout(1280, 720, Number.NaN).scale).toBe(2);
  });
});

describe('backdropGrid', () => {
  it.each(SIZES)('covers the window on the game pixel grid at %ix%i @%s', (w, h, dpr) => {
    const l = computeLayout(w, h, dpr);
    const g = backdropGrid(l);
    const n = l.device / dpr; // CSS px per view px
    // starts at or before the window's corner, ends at or after its far corner
    expect(g.left).toBeLessThanOrEqual(1e-9);
    expect(g.top).toBeLessThanOrEqual(1e-9);
    expect(g.left).toBeGreaterThan(-n - 1e-9);
    expect(g.top).toBeGreaterThan(-n - 1e-9);
    expect(g.left + g.cssW).toBeGreaterThanOrEqual(w - 1e-6);
    expect(g.top + g.cssH).toBeGreaterThanOrEqual(h - 1e-6);
    // the game's top-left cell lands exactly on the game rect
    expect(g.left + g.gx * n).toBeCloseTo(l.x, 6);
    expect(g.top + g.gy * n).toBeCloseTo(l.y, 6);
    expect(g.cols).toBeGreaterThanOrEqual(g.gx + VIEW_W);
    expect(g.rows).toBeGreaterThanOrEqual(g.gy + VIEW_H);
    // the frame fits on the canvas
    const ext = frameExtent(l.frame);
    expect(g.gx).toBeGreaterThanOrEqual(ext.x);
    expect(g.gy).toBeGreaterThanOrEqual(ext.y);
    expect(g.cols - g.gx - VIEW_W).toBeGreaterThanOrEqual(ext.x);
    expect(g.rows - g.gy - VIEW_H).toBeGreaterThanOrEqual(ext.y);
  });
});
