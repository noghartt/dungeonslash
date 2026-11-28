import { describe, expect, it } from 'vitest';
import { isOnPalette, rampOf } from '../../pixel/palette';
import { RANK_PX_PER_UNIT } from '../types';
import { FIRE_FPS, fireEmbers, fireEnergy, fireFlameOffset, fireFrame, fireHeat, fireLight, fireSpec, fireSprite, type FireKind } from './fire';

const KINDS: FireKind[] = ['torch', 'candle', 'brazier', 'campfire'];

describe('cellular fire', () => {
  it('frame n is history-free: stepping there equals jumping there', () => {
    for (let f = 0; f <= 40; f++) fireHeat('torch', f, 77);
    const stepped = fireHeat('torch', 40, 77).heat.slice();
    fireHeat('torch', 3, 77); // go back: restart
    const jumped = fireHeat('torch', 40, 77).heat.slice();
    expect([...jumped]).toEqual([...stepped]);
    expect([...fireHeat('torch', 41, 77).heat]).not.toEqual([...stepped]);
  });

  it('heat is hottest at the bed and cools upward', () => {
    for (const kind of KINDS) {
      const { cols, rows, heat } = fireHeat(kind, 30, 2);
      const row = (y: number): number => {
        let s = 0;
        for (let x = 0; x < cols; x++) s += heat[y * cols + x]!;
        return s;
      };
      expect(row(rows - 1)).toBeGreaterThan(row(Math.floor(rows / 2)));
      expect(row(Math.floor(rows / 2))).toBeGreaterThan(row(0));
      expect(Math.min(...heat)).toBeGreaterThanOrEqual(0);
    }
  });

  it('wind leans the flame', () => {
    const lean = (wind: number): number => {
      let sx = 0;
      let s = 0;
      for (let f = 20; f < 50; f++) {
        const { cols, rows, heat } = fireHeat('torch', f, 5, wind);
        for (let y = 0; y < rows / 2; y++) for (let x = 0; x < cols; x++) {
          sx += heat[y * cols + x]! * (x - (cols - 1) / 2);
          s += heat[y * cols + x]!;
        }
      }
      return sx / s;
    };
    expect(lean(1)).toBeGreaterThan(lean(-1) + 0.5);
  });

  it('fireFrame steps at FIRE_FPS and the energy tracks the level', () => {
    expect(fireFrame(0)).toBe(0);
    expect(fireFrame(1000)).toBe(FIRE_FPS);
    expect(fireEnergy('brazier', 2000, 3, 1)).toBeGreaterThan(fireEnergy('brazier', 2000, 3, 0.3));
  });
});

describe('fireSprite', () => {
  it('is on palette, emissive where the flame is, gold core with rust / gold edges', () => {
    for (const kind of KINDS) {
      const s = fireSprite(kind, 500, RANK_PX_PER_UNIT[0], { seed: 2 });
      expect(s.emissive).toBeDefined();
      expect(s.pxPerUnit).toBe(RANK_PX_PER_UNIT[0]);
      let glow = 0;
      let core = 0;
      for (let i = 0; i < s.buf.data.length; i++) {
        const c = s.buf.data[i]!;
        if (c === 0) {
          expect(s.emissive![i]).toBe(0);
          continue;
        }
        expect(c >>> 24).toBe(255);
        expect(isOnPalette(c)).toBe(true);
        if (s.emissive![i]) {
          glow++;
          const r = rampOf(c)!;
          expect(['gold', 'rust']).toContain(r.ramp);
          if (r.ramp === 'gold' && r.index >= 5) core++;
        }
      }
      expect(glow).toBeGreaterThan(20);
      expect(core).toBeGreaterThan(5);
      expect(s.ox).toBeGreaterThan(0);
      expect(s.oy).toBeGreaterThan(0);
    }
  });

  it('is generated natively per scale and animates', () => {
    const big = fireSprite('torch', 0, RANK_PX_PER_UNIT[0]);
    const small = fireSprite('torch', 0, RANK_PX_PER_UNIT[3]);
    expect(big.buf.h).toBeGreaterThan(small.buf.h * 2);
    const a = [...fireSprite('torch', 0, 137, { seed: 9 }).buf.data];
    const b = [...fireSprite('torch', 500, 137, { seed: 9 }).buf.data];
    expect(b).not.toEqual(a);
    expect([...fireSprite('torch', 0, 137, { seed: 9 }).buf.data]).toEqual(a);
    // same frame -> same cached sprite
    expect(fireSprite('torch', 500, 137, { seed: 9 })).toBe(fireSprite('torch', 510, 137, { seed: 9 }));
  });

  it('the bare flame has its origin at the flame base; the fixture puts it at the foot', () => {
    expect(fireFlameOffset('torch', 137, { fixture: false })).toEqual([0, 0]);
    const [, up] = fireFlameOffset('torch', 137);
    expect(up).toBeGreaterThan(0.15);
    const bare = fireSprite('candle', 0, 229, { fixture: false });
    const full = fireSprite('candle', 0, 229);
    expect(full.buf.h).toBeGreaterThan(bare.buf.h);
    expect(fireSprite('campfire', 0, 137, { pot: true }).buf.h).toBeGreaterThan(fireSprite('campfire', 0, 137).buf.h);
    expect(fireSpec('campfire').w).toBeGreaterThan(fireSpec('candle').w);
  });
});

describe('fire light and embers', () => {
  it('fireLight matches the kind, dims with the level, and bakes the flicker when given a time', () => {
    const torch = fireLight('torch', 2, 3, 0.4, { seed: 5 });
    expect([torch.x, torch.y]).toEqual([2, 3]);
    expect(torch.z).toBeGreaterThan(0.4);
    expect(torch.flicker).toBeGreaterThan(0);
    expect(torch.seed).toBe(5);
    expect(fireLight('candle', 0, 0, 0).radius).toBeLessThan(torch.radius);
    const dim = fireLight('torch', 2, 3, 0.4, { level: 0.3 });
    expect(dim.radius).toBeLessThan(torch.radius);
    expect(dim.intensity!).toBeLessThan(torch.intensity!);
    const a = fireLight('torch', 2, 3, 0.4, { tMs: 100, seed: 5 });
    const b = fireLight('torch', 2, 3, 0.4, { tMs: 900, seed: 5 });
    expect(a.flicker).toBe(0);
    expect(a.intensity).not.toBe(b.intensity);
    expect(fireLight('torch', 2, 3, 0.4, { tMs: 100, seed: 5 })).toEqual(a);
  });

  it('fireEmbers are emissive points rising above the base, stateless in time', () => {
    const e = fireEmbers('campfire', 5, 5, 0, 1234, 3);
    expect(e.length).toBeGreaterThan(5);
    for (const p of e) {
      expect(p.emissive).toBe(true);
      expect(p.z).toBeGreaterThan(0);
      expect(Math.hypot(p.x - 5, p.y - 5)).toBeLessThan(0.8);
      expect(rampOf(p.color)!.ramp).toBe('gold');
    }
    expect(fireEmbers('campfire', 5, 5, 0, 1234, 3)).toEqual(e);
    expect(fireEmbers('candle', 0, 0, 0, 0)).toHaveLength(0);
  });
});
