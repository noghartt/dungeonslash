import { describe, expect, it } from 'vitest';
import { PixelBuffer } from '../../pixel/buffer';
import { isOnPalette, PAL } from '../../pixel/palette';
import { RANK_PX_PER_UNIT, TEX } from '../types';
import {
  CATHEDRAL_TEXTURE_IDS,
  FLAME_COLORS,
  OSSUARY_TEXTURE_IDS,
  PROP_IDS,
  PROP_INFO,
  TEXTURE_FLAMES,
  TEXTURE_INFO,
  cathedralTextures,
  drawFlame,
  ossuaryTextures,
  renderProp,
} from './index';
import { buildOssuaryTextures } from './ossuary/index';
import { mod, tfbm, tnoise } from './tex';

const allTex = () => ({ ...ossuaryTextures(), ...cathedralTextures() });

describe('tileable noise', () => {
  it('wraps every TEX texels in both axes', () => {
    for (const [x, y] of [[0, 0], [3.5, 7.25], [17, 40], [63.9, 1]] as const) {
      expect(tnoise(x, y, 8, 5)).toBeCloseTo(tnoise(x + TEX, y, 8, 5), 9);
      expect(tnoise(x, y, 8, 5)).toBeCloseTo(tnoise(x, y + TEX, 8, 5), 9);
      expect(tfbm(x, y, 16, 9)).toBeCloseTo(tfbm(x - TEX, y + 2 * TEX, 16, 9), 9);
    }
  });
  it('stays in [0, 1)', () => {
    for (let i = 0; i < 200; i++) {
      const v = tfbm(i * 1.7, i * 0.9, 12, 3);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
    expect(mod(-1, 64)).toBe(63);
  });
});

describe('textures', () => {
  it('has every id with the declared size, opaque except the see-through ones, on the master palette', () => {
    const tex = allTex();
    for (const id of [...OSSUARY_TEXTURE_IDS, ...CATHEDRAL_TEXTURE_IDS]) {
      const t = tex[id];
      const info = TEXTURE_INFO[id];
      expect(t.id).toBe(id);
      expect([t.buf.w, t.buf.h]).toEqual([info.w, info.h]);
      let clear = 0;
      let bad = 0;
      for (const c of t.buf.data) {
        if (c >>> 24 === 0) clear++;
        else if (c >>> 24 !== 255) bad++;
        if (!isOnPalette(c)) bad++;
      }
      expect(bad, id).toBe(0);
      if (info.seeThrough) expect(clear).toBeGreaterThan(t.buf.w * t.buf.h * 0.15);
      else expect(clear).toBe(0);
      expect(Boolean(t.emissive)).toBe(info.emissive);
      if (t.emissive) {
        expect(t.emissive.length).toBe(t.buf.w * t.buf.h);
        expect(t.emissive.some((v) => v === 1)).toBe(true);
      }
    }
  });

  it('is deterministic and cached', () => {
    const a = buildOssuaryTextures();
    const b = buildOssuaryTextures();
    for (const id of OSSUARY_TEXTURE_IDS) expect(a[id].buf.data).toEqual(b[id].buf.data);
    expect(ossuaryTextures()).toBe(ossuaryTextures());
    expect(cathedralTextures()).toBe(cathedralTextures());
  });

  it('keeps the wall albedo mid-to-light (no baked darkness)', () => {
    const tex = allTex();
    const lum = (c: number) => (c & 255) * 0.3 + ((c >>> 8) & 255) * 0.59 + ((c >>> 16) & 255) * 0.11;
    for (const id of [...OSSUARY_TEXTURE_IDS, ...CATHEDRAL_TEXTURE_IDS]) {
      const t = tex[id];
      let sum = 0;
      let n = 0;
      for (const c of t.buf.data) if (c >>> 24) (sum += lum(c), n++);
      // the darkest material here (black marble, iron, dark wood) still averages above stone[3]
      expect(sum / n, id).toBeGreaterThan(lum(PAL.stone[3]!));
    }
  });

  it('places baked flames on emissive texels', () => {
    for (const [id, flames] of Object.entries(TEXTURE_FLAMES)) {
      const t = allTex()[id as keyof ReturnType<typeof allTex>];
      for (const f of flames!) expect(t.emissive![(f.v - 1) * t.buf.w + f.u]).toBe(1);
    }
  });
});

describe('props', () => {
  it('renders every prop natively at rank scales, origin inside, ink outline, on palette', () => {
    for (const id of PROP_IDS) {
      for (const r of [0, 2] as const) {
        const k = RANK_PX_PER_UNIT[r];
        const s = renderProp(id, k, 0);
        expect(s.pxPerUnit).toBeCloseTo(k, 1);
        expect(s.ox).toBeGreaterThanOrEqual(0);
        expect(s.ox).toBeLessThan(s.buf.w);
        expect(s.oy).toBeGreaterThanOrEqual(0);
        expect(s.oy).toBeLessThan(s.buf.h);
        const info = PROP_INFO[id];
        // the sprite spans about its world size at this scale (flames, finials, sway room add a little)
        expect(s.buf.w).toBeGreaterThanOrEqual(Math.floor(info.w * k * 0.85));
        expect(s.buf.w).toBeLessThanOrEqual(Math.ceil(info.w * k * 1.6) + 12);
        let ink = 0;
        let bad = 0;
        for (const c of s.buf.data) {
          if (!isOnPalette(c) || (c >>> 24 !== 0 && c >>> 24 !== 255)) bad++;
          if (c === PAL.stone[0]) ink++;
        }
        expect(bad, id).toBe(0);
        expect(ink).toBeGreaterThan(0);
        if (info.lights.some((l) => l.kind !== 'ember') || id === 'treasure_chest_open' || id === 'censer') {
          expect(s.emissive, id).toBeDefined();
          expect(s.emissive!.some((v) => v === 1)).toBe(true);
        }
      }
    }
  });

  it('scales natively: a rank-1 prop is ~RANK ratio bigger than its rank-3 version', () => {
    const ratio = RANK_PX_PER_UNIT[0] / RANK_PX_PER_UNIT[2];
    for (const id of PROP_IDS) {
      const a = renderProp(id, RANK_PX_PER_UNIT[0], 0).buf;
      const b = renderProp(id, RANK_PX_PER_UNIT[2], 0).buf;
      expect(a.h / b.h).toBeGreaterThan(ratio * 0.85);
      expect(a.h / b.h).toBeLessThan(ratio * 1.15);
    }
  });

  it('is deterministic in time and animates the flames', () => {
    const a = renderProp('candle_cluster', 120, 0);
    const b = renderProp('candle_cluster', 120, 0);
    expect(a).toBe(b);
    const frames = new Set<string>();
    for (let t = 0; t < 1000; t += 100) frames.add(renderProp('candle_cluster', 120, t).buf.data.join(','));
    expect(frames.size).toBeGreaterThan(3);
    expect(() => renderProp('nope' as never, 100, 0)).toThrow();
  });
});

describe('drawFlame', () => {
  it('returns the emissive pixels it drew, in flame colours, deterministic, flickering at 10 fps', () => {
    for (const size of [2, 3, 6, 14, 30]) {
      const g = new PixelBuffer(64, 64);
      const mask = new Uint8Array(64 * 64);
      const px = drawFlame(g, 32, 60, size, 250, 7, mask);
      expect(px.length).toBeGreaterThan(0);
      for (const i of px) {
        expect(FLAME_COLORS).toContain(g.data[i]);
        expect(mask[i]).toBe(1);
      }
      const g2 = new PixelBuffer(64, 64);
      drawFlame(g2, 32, 60, size, 250, 7);
      expect(g2.data).toEqual(g.data);
      // same 100 ms frame = same picture
      const g3 = new PixelBuffer(64, 64);
      drawFlame(g3, 32, 60, size, 299, 7);
      expect(g3.data).toEqual(g.data);
    }
    const seen = new Set<string>();
    for (let t = 0; t < 2000; t += 100) {
      const g = new PixelBuffer(32, 40);
      drawFlame(g, 16, 38, 14, t, 3);
      seen.add(g.data.join(','));
    }
    expect(seen.size).toBeGreaterThan(4);
  });
});
