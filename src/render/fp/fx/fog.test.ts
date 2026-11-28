import { describe, expect, it } from 'vitest';
import { PixelBuffer } from '../../pixel/buffer';
import { isOnPalette, PAL } from '../../pixel/palette';
import { quantize } from '../../pixel/post';
import { blendFogSprite, dustMotes, fogWispSprite, fogWisps } from './fog';

describe('fog wisps', () => {
  it("mode 'alpha' is one fog colour with soft alpha; 'dither' is alpha 0 / 255 on palette", () => {
    const a = fogWispSprite({ seed: 3, tMs: 0, pxPerUnit: 76 });
    let soft = 0;
    for (const c of a.buf.data) {
      if (c === 0) continue;
      expect(c & 0xffffff).toBe(PAL.stone[9]! & 0xffffff);
      expect(c >>> 24).toBeLessThan(200);
      soft++;
    }
    expect(soft).toBeGreaterThan(a.buf.data.length * 0.1);
    const d = fogWispSprite({ seed: 3, tMs: 0, pxPerUnit: 76, mode: 'dither' });
    let on = 0;
    for (const c of d.buf.data) {
      if (c === 0) continue;
      expect(c >>> 24).toBe(255);
      expect(isOnPalette(c)).toBe(true);
      on++;
    }
    expect(on).toBeGreaterThan(0);
    expect([a.ox, a.oy]).toEqual([a.buf.w >> 1, a.buf.h >> 1]);
  });

  it('is deterministic, drifts with time and scales with pxPerUnit', () => {
    const a = fogWispSprite({ seed: 3, tMs: 1000, pxPerUnit: 76, w: 1.5 });
    const data = [...a.buf.data];
    const later = [...fogWispSprite({ seed: 3, tMs: 9000, pxPerUnit: 76, w: 1.5 }).buf.data];
    expect(later).not.toEqual(data);
    expect([...fogWispSprite({ seed: 3, tMs: 1000, pxPerUnit: 76, w: 1.5 }).buf.data]).toEqual(data);
    expect(fogWispSprite({ seed: 3, tMs: 0, pxPerUnit: 152, w: 1.5 }).buf.w).toBe(a.buf.w * 2);
  });

  it('blended over stone and clamped, fog lightens the wall and stays on palette', () => {
    const wall = new PixelBuffer(160, 60).clear(PAL.stone[3]!);
    const s = fogWispSprite({ seed: 3, tMs: 0, pxPerUnit: 76, density: 0.9 });
    blendFogSprite(wall, s, 80, 30);
    quantize(wall);
    const seen = new Set(wall.data);
    for (const c of seen) expect(isOnPalette(c)).toBe(true);
    expect(seen.size).toBeGreaterThan(2);
    expect(seen.has(PAL.stone[5]!) || seen.has(PAL.stone[6]!)).toBe(true);
  });

  it('fogWisps stay inside their area and move', () => {
    const o = { seed: 2, area: { x0: 1, y0: 2, x1: 5, y1: 4 }, count: 6, pxPerUnit: 76 } as const;
    const a = fogWisps({ ...o, tMs: 0 });
    const b = fogWisps({ ...o, tMs: 20000 });
    expect(a).toHaveLength(6);
    for (const w of [...a, ...b]) {
      expect(w.x).toBeGreaterThanOrEqual(1);
      expect(w.x).toBeLessThan(5);
      expect(w.y).toBeGreaterThanOrEqual(2);
      expect(w.y).toBeLessThan(4);
      expect(w.z).toBeGreaterThan(0);
    }
    expect(b.map((w) => w.x)).not.toEqual(a.map((w) => w.x));
  });
});

describe('dust motes', () => {
  it('stay inside the shaft, twinkle, and are a pure function of time', () => {
    const o = { seed: 4, from: [1, 1, 1.2] as const, to: [2, 1, 0] as const, r0: 0.08, r1: 0.25, count: 80 };
    const a = dustMotes({ ...o, tMs: 500 });
    expect(a.length).toBeGreaterThan(30);
    expect(a.length).toBeLessThan(80); // some are turned away from the light
    const len = Math.hypot(1, 1.2);
    for (const p of a) {
      const s = ((p.x - 1) * 1 + (p.z - 1.2) * -1.2) / (len * len);
      const px = 1 + s * 1;
      const pz = 1.2 - s * 1.2;
      const d = Math.hypot(p.x - px, p.y - 1, p.z - pz);
      expect(s).toBeGreaterThan(-0.1);
      expect(s).toBeLessThan(1.1);
      expect(d).toBeLessThan(0.25 + 0.06);
      expect(p.emissive).toBeUndefined();
      expect(isOnPalette(p.color)).toBe(true);
    }
    expect(dustMotes({ ...o, tMs: 500 })).toEqual(a);
    expect(dustMotes({ ...o, tMs: 2500 })).not.toEqual(a);
  });
});
