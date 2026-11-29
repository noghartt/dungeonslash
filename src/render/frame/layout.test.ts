import { describe, expect, it } from 'vitest';
import { COMPACT_BELOW, FRAME_BANDS, FRAME_ORNAMENT, FULL_BAND, ROTATE_BELOW, VIEW_H, VIEW_W, backdropGrid, computeLayout, cornerTarget, frameExtent, measureViewport, rotateAdvised } from './layout';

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

/** Phones and tablets (CSS px @ dpr), landscape; every test also takes them upright (ADR 0027). */
const DEVICES: [number, number, number][] = [
  [844, 390, 3],
  [932, 430, 3],
  [667, 375, 2],
  [740, 360, 4],
  [915, 412, 2.625],
  [1180, 820, 2],
  [1024, 768, 2],
];
const BOTH_WAYS: [number, number, number][] = DEVICES.flatMap(([w, h, d]) => [
  [w, h, d],
  [h, w, d],
]);
/** The framed policy of ADR 0026 at every size (what `computeLayout` did before small windows went compact). */
const FRAMED = { compactBelow: 0 };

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
      const fit = Math.min((w * dpr) / VIEW_W, (h * dpr) / VIEW_H);
      if (fit < 2) continue;
      const framed = Math.floor(Math.min((w * dpr) / (VIEW_W + 16), (h * dpr) / (VIEW_H + 16)));
      const expected = Math.max(2, Math.min(Math.floor(fit), framed));
      expect(computeLayout(w, h, dpr, FRAMED).device).toBe(expected);
      // the default policy is the same wherever that leaves the game at least COMPACT_BELOW CSS px per view px
      // (of these sizes only the phone, 844×390 @3, is smaller: amended with ADR 0027, see the compact tests)
      const l = computeLayout(w, h, dpr);
      expect(l.compact).toBe(expected / dpr < COMPACT_BELOW);
      if (!l.compact) expect(l.device).toBe(expected);
    }
    expect(SIZES.filter(([w, h, dpr]) => computeLayout(w, h, dpr).compact && Math.min((w * dpr) / VIEW_W, (h * dpr) / VIEW_H) >= 2)).toEqual([[844, 390, 3]]);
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
    // (amended with ADR 0027: a phone held upright is a compact window now — the framed policy still sizes it for the band)
    const phone = computeLayout(390, 844, 3, FRAMED);
    expect(phone.device).toBeGreaterThanOrEqual(1);
    expect(phone.frame.band).toBe(FULL_BAND);
    const exact = computeLayout(640, 360);
    expect(exact).toMatchObject({ scale: 1, device: 1, x: 0, y: 0 });
    expect(exact.frame.band).toBe(0);
    const tiny = computeLayout(390, 844, 1);
    expect(tiny.frame.band).toBe(0);
    expect(tiny.scale).toBe(0.6); // 390 / 640 = 0.61, snapped down to the 1/40 step
    // (amended with ADR 0027: a 672×392 window is compact now; the framed policy gives it 1× with the full band)
    expect(computeLayout(672, 392, 1, FRAMED)).toMatchObject({ scale: 1, frame: { band: FULL_BAND } });
    // the fractional sizes of ADR 0026 that stay framed: at least COMPACT_BELOW CSS px per view px with the band
    for (const [w, h, dpr] of [
      [1024, 768, 1],
      [960, 540, 1],
      [1279, 720, 1],
      [1093, 520, 1.25],
    ] as const) {
      expect(computeLayout(w, h, dpr)).toEqual(computeLayout(w, h, dpr, FRAMED));
      expect(computeLayout(w, h, dpr).compact).toBe(false);
    }
  });

  it('is the framed policy of ADR 0026 wherever the framed game keeps 1.25 CSS px per view px', () => {
    for (const [w, h, dpr] of [...SIZES, ...BOTH_WAYS]) {
      const framed = computeLayout(w, h, dpr, FRAMED);
      const l = computeLayout(w, h, dpr);
      expect(framed.compact).toBe(false);
      expect(l.compact).toBe(framed.scale < COMPACT_BELOW - 1e-9);
      if (!l.compact) expect(l).toEqual(framed);
      // compact never makes the game smaller, and never larger than the window holds
      expect(l.scale).toBeGreaterThanOrEqual(framed.scale - 1e-9);
      expect(l.scale).toBeLessThanOrEqual(Math.min(w / VIEW_W, h / VIEW_H) + 1e-9);
    }
    // desktop windows and tablets in landscape stay framed
    for (const [w, h, dpr] of [
      [1280, 720, 1],
      [1366, 768, 1],
      [1440, 900, 2],
      [1920, 1080, 1],
      [2560, 1440, 1],
      [1024, 768, 1],
      [1180, 820, 2],
      [1024, 768, 2],
    ] as const) {
      expect(computeLayout(w, h, dpr).compact).toBe(false);
    }
    expect(computeLayout(1180, 820, 2)).toMatchObject({ scale: 1.5, device: 3, frame: { band: FULL_BAND } });
    expect(computeLayout(1024, 768, 2)).toMatchObject({ scale: 1.5, device: 3, frame: { band: FULL_BAND } });
  });

  it('compact (phones, small windows): the largest game that fits, the frame only where it is free', () => {
    // [w, h, dpr, device px per view px]: the exact fit on the 1/40 step, or the whole number when that is within 5 %
    for (const [w, h, dpr, device] of [
      [844, 390, 3, 3.25], // 3.25 fits: 8 % more than 3
      [932, 430, 3, 3.575], // 3.583 fits, snapped down to 1/40
      [667, 375, 2, 2], // 2.083 fits: 4 % more than 2 is not worth uneven pixels
      [740, 360, 4, 4], // an exact 4×
      [915, 412, 2.625, 3], // 3.004 fits
      [820, 1180, 2, 2.55], // a tablet upright: 2.5625 fits (framed it would be 2 = 1 CSS px per view px)
      [768, 1024, 2, 2.4],
      [390, 844, 3, 1.825], // a phone upright: the band across the middle, as wide as the window
      [412, 915, 2.625, 1.675],
      [672, 392, 1, 1.05], // a small desktop window: no band (it would cost the 5 %)
      [660, 380, 1, 1], // 1.03 fits: 1 is crisp
      [800, 600, 1, 1.25],
      [700, 400, 2, 2.175],
    ] as const) {
      const l = computeLayout(w, h, dpr);
      expect(l.compact, `${w}x${h}@${dpr}`).toBe(true);
      expect(l.device, `${w}x${h}@${dpr}`).toBeCloseTo(device, 9);
      // the frame takes the margin that is left and nothing more
      expect(l.frame.band).toBe(FRAME_BANDS.find((b) => b <= Math.min(l.marginX, l.marginY)) ?? 0);
    }
    // below 1 device px per view px the game is bare, whatever margin is left (a band of sub-pixel carving is mush)
    expect(computeLayout(390, 844, 1)).toMatchObject({ compact: true, scale: 0.6, frame: { band: 0 } });
    // a phone in landscape: the height decides, the wall shows left and right, no band
    expect(computeLayout(844, 390, 3)).toMatchObject({ frame: { band: 0 }, marginY: 0 });
    expect(computeLayout(844, 390, 3).marginX).toBeGreaterThan(40);
    // noticeably bigger than framed: 844×390 +8 %, 932×430 +19 %, 915×412 +50 %, 740×360 +33 %
    expect(computeLayout(915, 412, 2.625).scale / computeLayout(915, 412, 2.625, FRAMED).scale).toBeCloseTo(1.5, 6);
    expect(computeLayout(740, 360, 4).scale / computeLayout(740, 360, 4, FRAMED).scale).toBeCloseTo(4 / 3, 6);
    // no cliff where compact ends: a slightly larger window never shows a much smaller game (at most the frame's cost)
    for (const dpr of [1, 2, 2.625, 3, 4]) {
      let before = 0;
      for (let w = 600; w <= 1400; w += 1) {
        const l = computeLayout(w, (w * 9) / 16, dpr);
        expect(l.scale, `${w}@${dpr}`).toBeGreaterThan(before * 0.9);
        before = l.scale;
      }
    }
  });

  it.each(BOTH_WAYS)('keeps the game on whole device pixels inside %ix%i @%s', (w, h, dpr) => {
    const l = computeLayout(w, h, dpr);
    expect(l.x).toBeGreaterThanOrEqual(0);
    expect(l.y).toBeGreaterThanOrEqual(0);
    expect(l.x + l.w).toBeLessThanOrEqual(w + 1e-9);
    expect(l.y + l.h).toBeLessThanOrEqual(h + 1e-9);
    expect(l.w).toBeCloseTo(VIEW_W * l.scale, 9);
    expect(l.h).toBeCloseTo(VIEW_H * l.scale, 9);
    expect(Math.abs(l.w * dpr - Math.round(l.w * dpr))).toBeLessThan(1e-6);
    expect(Math.abs(l.h * dpr - Math.round(l.h * dpr))).toBeLessThan(1e-6);
    expect(Math.abs(l.x * dpr - Math.round(l.x * dpr))).toBeLessThan(1e-6);
    expect(Math.abs(l.y * dpr - Math.round(l.y * dpr))).toBeLessThan(1e-6);
    const ext = frameExtent(l.frame);
    expect(ext.x).toBeLessThanOrEqual(l.marginX);
    expect(ext.y).toBeLessThanOrEqual(l.marginY);
  });

  it('keeps the game inside the safe area; the frame and the wall may run under it', () => {
    // an iPhone in landscape as a home-screen app: the notch left and right, the home indicator below
    const safe = { top: 0, right: 47, bottom: 21, left: 47 };
    const l = computeLayout(844, 390, 3, { safe });
    expect(l.safe).toEqual(safe);
    expect(l.x).toBeGreaterThanOrEqual(47);
    expect(l.x + l.w).toBeLessThanOrEqual(844 - 47 + 1e-9);
    expect(l.y + l.h).toBeLessThanOrEqual(390 - 21 + 1e-9);
    expect(l).toMatchObject({ compact: true, device: 3, scale: 1 }); // 369 px of height: 3.075 fits, 3 is crisp
    expect(l.x).toBeCloseTo(47 + (750 - 640) / 2, 6); // centred in the safe rect
    expect(l.frame.band).toBe(3); // 4 view px above the game: the hairline is free
    // the same phone upright: the notch above, the indicator below
    const up = computeLayout(390, 844, 3, { safe: { top: 47, bottom: 34 } });
    expect(up.y).toBeGreaterThanOrEqual(47);
    expect(up.y + up.h).toBeLessThanOrEqual(844 - 34 + 1e-9);
    expect(up.safe).toEqual({ top: 47, right: 0, bottom: 34, left: 0 });
    // every device, every orientation, fractional insets and ratios: inside, on whole device pixels
    for (const [w, h, dpr] of BOTH_WAYS) {
      const insets = { top: 20.5, right: 44, bottom: 21, left: 47.3 };
      const s = computeLayout(w, h, dpr, { safe: insets });
      expect(s.x).toBeGreaterThanOrEqual(insets.left - 1e-9);
      expect(s.y).toBeGreaterThanOrEqual(insets.top - 1e-9);
      expect(s.x + s.w).toBeLessThanOrEqual(w - insets.right + 1e-6);
      expect(s.y + s.h).toBeLessThanOrEqual(h - insets.bottom + 1e-6);
      expect(Math.abs(s.x * dpr - Math.round(s.x * dpr))).toBeLessThan(1e-6);
      expect(Math.abs(s.y * dpr - Math.round(s.y * dpr))).toBeLessThan(1e-6);
      const ext = frameExtent(s.frame);
      expect(ext.x).toBeLessThanOrEqual(s.marginX);
      expect(ext.y).toBeLessThanOrEqual(s.marginY);
      expect(s.marginX).toBeLessThanOrEqual(Math.min(s.x, w - s.x - s.w) / s.scale + 1e-6);
      expect(s.marginY).toBeLessThanOrEqual(Math.min(s.y, h - s.y - s.h) / s.scale + 1e-6);
    }
    // no insets, nonsense insets and insets that would leave no game: the plain layout
    const plain = computeLayout(844, 390, 3);
    expect(computeLayout(844, 390, 3, { safe: null })).toEqual(plain);
    expect(computeLayout(844, 390, 3, { safe: { top: Number.NaN, left: -4 } })).toEqual(plain);
    expect(computeLayout(844, 390, 3, { safe: { left: 500, right: 500 } })).toEqual(plain);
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

describe('rotateAdvised', () => {
  it('asks for landscape exactly when the window is upright and the game below 0.9 CSS px per view px', () => {
    const upright = (w: number, h: number, dpr: number): boolean => rotateAdvised(computeLayout(w, h, dpr));
    // phones held upright
    expect(upright(390, 844, 3)).toBe(true);
    expect(upright(430, 932, 3)).toBe(true);
    expect(upright(375, 667, 2)).toBe(true);
    expect(upright(360, 740, 4)).toBe(true);
    expect(upright(412, 915, 2.625)).toBe(true);
    // tablets upright are large enough to play
    expect(upright(820, 1180, 2)).toBe(false);
    expect(upright(768, 1024, 2)).toBe(false);
    // landscape never, however small
    for (const [w, h, dpr] of DEVICES) expect(upright(w, h, dpr)).toBe(false);
    expect(upright(500, 300, 1)).toBe(false);
    // the threshold itself
    expect(upright(576, 1000, 1)).toBe(false); // 0.9 exactly
    expect(upright(575, 1000, 1)).toBe(true);
    expect(ROTATE_BELOW).toBe(0.9);
  });
});

describe('cornerTarget', () => {
  const hits = (t: { x: number; y: number; size: number }, l: ReturnType<typeof computeLayout>): boolean => {
    const ext = frameExtent(l.frame);
    return t.x < l.x + l.w + ext.x * l.scale && t.x + t.size > l.x - ext.x * l.scale && t.y < l.y + l.h + ext.y * l.scale && t.y + t.size > l.y - ext.y * l.scale;
  };

  it('is the whole 44 px target that must clear the game, not the 30 px picture in it', () => {
    // 640×440 @2: the game starts at y = 40. The picture (y 7–37) would clear it, the target (y 0–44) would not
    const tight = computeLayout(640, 440, 2);
    expect(tight).toMatchObject({ x: 0, y: 40, w: 640, h: 360 });
    expect(cornerTarget(tight, 44, 30)).toBeNull();
    // a little taller and the target fits above the game
    const roomy = computeLayout(640, 450, 2);
    expect(roomy.y).toBe(45);
    expect(cornerTarget(roomy, 44, 30)).toEqual({ x: 640 - 44, y: 0, size: 44 });
    expect(cornerTarget(computeLayout(740, 360, 4), 44, 30)).not.toBeNull(); // 50 px of wall beside the game
    // an exact 16:9 window: no corner is free
    expect(cornerTarget(computeLayout(640, 360, 3), 44, 30)).toBeNull();
    expect(cornerTarget(computeLayout(667, 375, 2), 44, 30)).toBeNull(); // 13 px of margin
  });

  it('stays in the window, keeps the picture inside the safe area, and clears the frame with its ornaments', () => {
    const safe = { top: 0, right: 47, bottom: 21, left: 47 };
    const phone = computeLayout(844, 390, 3, { safe });
    const t = cornerTarget(phone, 44, 30)!;
    expect(t).not.toBeNull();
    // the picture (centred in the target) ends 4 px inside the safe corner
    expect(t.x + 7 + 30).toBeCloseTo(844 - 47 - 4, 6);
    expect(t.y).toBe(0);
    expect(hits(t, phone)).toBe(false);
    // upright: below the notch
    const up = computeLayout(390, 844, 3, { safe: { top: 47, bottom: 34 } });
    expect(cornerTarget(up, 44, 30)).toEqual({ x: 390 - 44, y: 47 + 4 - 7, size: 44 });
    for (const [w, h, dpr] of [...SIZES, ...BOTH_WAYS]) {
      const l = computeLayout(w, h, dpr);
      const c = cornerTarget(l, 44, 30);
      if (!c) continue;
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.y).toBeGreaterThanOrEqual(0);
      expect(c.x + c.size).toBeLessThanOrEqual(w + 1e-9);
      expect(c.y + c.size).toBeLessThanOrEqual(h + 1e-9);
      expect(hits(c, l), `${w}x${h}@${dpr}`).toBe(false);
    }
    // a framed tablet: free wall in the corner, beyond the candles
    expect(cornerTarget(computeLayout(1180, 820, 2), 44, 30)).not.toBeNull();
    // a window smaller than the target has none
    expect(cornerTarget(computeLayout(40, 30, 1), 44, 30)).toBeNull();
  });
});

describe('measureViewport', () => {
  const desktop = { innerW: 1280, innerH: 720, clientW: 1280, clientH: 720 };
  it('is the layout viewport on a desktop (ADR 0026), capped by innerWidth / innerHeight', () => {
    expect(measureViewport(desktop)).toEqual({ w: 1280, h: 720 });
    expect(measureViewport({ innerW: 1280, innerH: 720, clientW: 1265, clientH: 720 })).toEqual({ w: 1265, h: 720 }); // a scrollbar
    expect(measureViewport({ innerW: 1280, innerH: 720, clientW: 0, clientH: 0 })).toEqual({ w: 1280, h: 720 });
    expect(measureViewport({ innerW: 0, innerH: 0, clientW: 0, clientH: 0 })).toEqual({ w: VIEW_W, h: VIEW_H });
    // a visual viewport that agrees within a pixel changes nothing (browser zoom reports fractions)
    expect(measureViewport({ ...desktop, visual: { width: 1279.6, height: 720.4, scale: 1 } })).toEqual({ w: 1280, h: 720 });
    // a pinch-zoomed visual viewport is a magnifier, not a window size
    expect(measureViewport({ ...desktop, visual: { width: 640, height: 360, scale: 2 } })).toEqual({ w: 1280, h: 720 });
  });

  it('follows the visual viewport when a phone browser shows or hides its toolbars', () => {
    const phone = { innerW: 844, innerH: 390, clientW: 844, clientH: 390 };
    expect(measureViewport({ ...phone, visual: { width: 844, height: 340, scale: 1 } })).toEqual({ w: 844, h: 340 });
    expect(measureViewport({ ...phone, clientH: 340, innerH: 340, visual: { width: 844, height: 390, scale: 1 } })).toEqual({ w: 844, h: 390 });
  });

  it('does not squeeze the game under an on-screen keyboard, and measures again when the field is left', () => {
    const phone = { innerW: 844, innerH: 390, clientW: 844, clientH: 390 };
    const last = { w: 844, h: 390 };
    const keyboard = { width: 844, height: 170, scale: 1 };
    expect(measureViewport({ ...phone, visual: keyboard, editing: true, last })).toEqual(last);
    // …also where the keyboard resizes the layout viewport itself (older Android)
    expect(measureViewport({ innerW: 844, innerH: 170, clientW: 844, clientH: 170, editing: true, last })).toEqual(last);
    // the field loses the focus with the keyboard still up for a moment, then it is gone
    expect(measureViewport({ ...phone, visual: keyboard, editing: false, last })).toEqual({ w: 844, h: 170 });
    expect(measureViewport({ ...phone, visual: { width: 844, height: 390, scale: 1 }, editing: false, last: { w: 844, h: 170 } })).toEqual({ w: 844, h: 390 });
    // turning the device while typing is a new window
    expect(measureViewport({ innerW: 390, innerH: 844, clientW: 390, clientH: 844, visual: { width: 390, height: 500, scale: 1 }, editing: true, last })).toEqual({ w: 390, h: 500 });
    // a window that grew while typing is taken at once
    expect(measureViewport({ ...phone, innerH: 420, clientH: 420, editing: true, last })).toEqual({ w: 844, h: 420 });
  });
});

describe('backdropGrid', () => {
  it.each([...SIZES, ...BOTH_WAYS])('covers the window on the game pixel grid at %ix%i @%s', (w, h, dpr) => {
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
