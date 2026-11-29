import { describe, expect, it } from 'vitest';
import { isOnPalette } from '../pixel/palette';
import { frameArt, plaqueArt } from './art';
import { VIEW_H, VIEW_W, frameExtent, type FrameSpec } from './layout';
import { ROTATE_MIN_COLS, ROTATE_MIN_ROWS, ROTATE_PANEL_H, ROTATE_PANEL_W, fullscreenGlyph, rotateArt } from './shell-art';
import { backdropArt } from './wall';

const SPECS: FrameSpec[] = [
  { band: 16, ornX: true, ornY: true },
  { band: 16, ornX: true, ornY: false },
  { band: 16, ornX: false, ornY: true },
  { band: 16, ornX: false, ornY: false },
  { band: 8, ornX: false, ornY: false },
  { band: 3, ornX: false, ornY: false },
];

describe('frameArt', () => {
  it('is null without a band', () => {
    expect(frameArt({ band: 0, ornX: false, ornY: false })).toBeNull();
  });

  it.each(SPECS)('band $band ornX $ornX ornY $ornY: sized to its extent, hollow over the game, on palette', (spec) => {
    const art = frameArt(spec)!;
    const ext = frameExtent(spec);
    expect(art.buf.w).toBe(VIEW_W + 2 * ext.x);
    expect(art.buf.h).toBe(VIEW_H + 2 * ext.y);
    expect([art.gx, art.gy]).toEqual([ext.x, ext.y]);
    let opaque = 0;
    for (let y = 0; y < art.buf.h; y++) {
      for (let x = 0; x < art.buf.w; x++) {
        const c = art.buf.data[y * art.buf.w + x]!;
        const inGame = x >= art.gx && x < art.gx + VIEW_W && y >= art.gy && y < art.gy + VIEW_H;
        if (inGame) expect(c >>> 24).toBe(0);
        if (c >>> 24 === 0) continue;
        expect(c >>> 24).toBe(255);
        expect(isOnPalette(c)).toBe(true);
        opaque++;
      }
    }
    // the band is closed all round the game
    for (let x = art.gx - 1; x <= art.gx + VIEW_W; x++) {
      expect(art.buf.data[(art.gy - 1) * art.buf.w + x]! >>> 24).toBe(255);
      expect(art.buf.data[(art.gy + VIEW_H) * art.buf.w + x]! >>> 24).toBe(255);
    }
    expect(opaque).toBeGreaterThan(2 * spec.band * (VIEW_W + VIEW_H));
  });

  it('has candles exactly where ornaments stick out', () => {
    expect(frameArt({ band: 16, ornX: false, ornY: false })!.lights).toHaveLength(0);
    expect(frameArt({ band: 16, ornX: true, ornY: false })!.lights).toHaveLength(2);
    expect(frameArt({ band: 16, ornX: false, ornY: true })!.lights).toHaveLength(4);
    expect(frameArt({ band: 16, ornX: true, ornY: true })!.lights).toHaveLength(6);
  });

  it('is deterministic and cached', () => {
    const a = frameArt({ band: 16, ornX: true, ornY: true }, 3)!;
    expect(frameArt({ band: 16, ornX: true, ornY: true }, 3)).toBe(a);
    const b = frameArt({ band: 16, ornX: true, ornY: true }, 4)!;
    expect(b.buf.w).toBe(a.buf.w);
  });
});

describe('backdropArt', () => {
  it('fills the whole grid on palette, the frame on top, the game rect ink', () => {
    const grid = { cols: 820, rows: 470, gx: 90, gy: 55, left: 0, top: 0, cssW: 0, cssH: 0 };
    const spec: FrameSpec = { band: 16, ornX: true, ornY: true };
    const buf = backdropArt(grid, spec);
    expect([buf.w, buf.h]).toEqual([820, 470]);
    for (let i = 0; i < buf.data.length; i += 7) {
      const c = buf.data[i]!;
      expect(c >>> 24).toBe(255);
      expect(isOnPalette(c)).toBe(true);
    }
    const art = frameArt(spec)!;
    // a frame pixel lands where the frame says
    const fx = grid.gx - art.gx;
    const fy = grid.gy - art.gy;
    const probe = (art.gy - 1) * art.buf.w + art.gx + 100;
    expect(buf.data[(fy + art.gy - 1) * buf.w + fx + art.gx + 100]).toBe(art.buf.data[probe]);
    // the wall is never flat black: far from the game there is still texture
    const far = new Set<number>();
    for (let x = 0; x < 60; x++) far.add(buf.data[2 * buf.w + x]!);
    expect(far.size).toBeGreaterThan(1);
  });

  it('works without a frame and on a tall phone grid', () => {
    const buf = backdropArt({ cols: 640, rows: 1385, gx: 0, gy: 512, left: 0, top: 0, cssW: 0, cssH: 0 }, { band: 0, ornX: false, ornY: false });
    expect(buf.h).toBe(1385);
  });
});

describe('the shell notices (ADR 0027)', () => {
  it('plaqueArt: the slim band closed round a transparent panel, candles above it', () => {
    const art = plaqueArt(ROTATE_PANEL_W, ROTATE_PANEL_H);
    expect(art.lights).toHaveLength(4);
    expect([art.gx, art.gy]).toEqual([8, 8 + 14]);
    expect([art.buf.w, art.buf.h]).toEqual([ROTATE_PANEL_W + 16, ROTATE_PANEL_H + 16 + 14]);
    for (let y = art.gy; y < art.gy + ROTATE_PANEL_H; y++) {
      expect(art.buf.data[y * art.buf.w + art.gx + 3]! >>> 24).toBe(0);
      expect(art.buf.data[y * art.buf.w + art.gx - 1]! >>> 24).toBe(255);
      expect(art.buf.data[y * art.buf.w + art.gx + ROTATE_PANEL_W]! >>> 24).toBe(255);
    }
    for (const c of art.buf.data) if (c >>> 24 !== 0) expect(isOnPalette(c)).toBe(true);
    expect(plaqueArt(ROTATE_PANEL_W, ROTATE_PANEL_H)).toBe(art);
    expect(plaqueArt(40, 20, false).lights).toHaveLength(0);
  });

  it('rotateArt: wall and plaque on palette, the panel inside the canvas, at phone sizes', () => {
    for (const [cols, rows] of [
      [ROTATE_MIN_COLS, ROTATE_MIN_ROWS],
      [195, 422],
      [188, 334],
      [240, 520],
    ] as const) {
      const { buf, panel } = rotateArt(cols, rows);
      expect([buf.w, buf.h]).toEqual([cols, rows]);
      expect([panel.w, panel.h]).toEqual([ROTATE_PANEL_W, ROTATE_PANEL_H]);
      // the whole plaque (band, candles) is on the canvas
      expect(panel.x).toBeGreaterThanOrEqual(8);
      expect(panel.y).toBeGreaterThanOrEqual(8 + 14);
      expect(panel.x + panel.w).toBeLessThanOrEqual(cols - 8);
      expect(panel.y + panel.h).toBeLessThanOrEqual(rows - 8);
      for (let i = 0; i < buf.data.length; i += 5) {
        const c = buf.data[i]!;
        expect(c >>> 24).toBe(255);
        expect(isOnPalette(c)).toBe(true);
      }
      // the picture is painted: the panel is not one flat colour
      const seen = new Set<number>();
      for (let x = 0; x < panel.w; x++) seen.add(buf.data[(panel.y + 20) * buf.w + panel.x + x]!);
      expect(seen.size).toBeGreaterThan(4);
    }
  });

  it('fullscreenGlyph: two different 15 px glyphs on palette', () => {
    const enter = fullscreenGlyph(false);
    const leave = fullscreenGlyph(true);
    expect([enter.w, enter.h, leave.w, leave.h]).toEqual([15, 15, 15, 15]);
    expect(Array.from(enter.data)).not.toEqual(Array.from(leave.data));
    for (const c of [...enter.data, ...leave.data]) if (c >>> 24 !== 0) expect(isOnPalette(c)).toBe(true);
  });
});
