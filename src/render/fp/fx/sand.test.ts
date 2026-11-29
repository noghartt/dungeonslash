import { describe, expect, it } from 'vitest';
import { isOnPalette, PAL, rampOf } from '../../pixel/palette';
import { SandGrid } from './sand';

const spray = (g: SandGrid): SandGrid => {
  for (let k = 0; k < 12; k++) g.deposit(8 + ((k * 13) % 48), 6 + ((k * 7) % 20), 'blood', 3 + ((k * 5) % 14), { vx: 0.5, vy: 0.2 });
  return g;
};

describe('SandGrid: determinism', () => {
  it('same seed and deposits give the same state; another seed differs', () => {
    const a = spray(new SandGrid(64, 96, { mode: 'wall', seed: 5 })).step(240);
    const b = spray(new SandGrid(64, 96, { mode: 'wall', seed: 5 })).step(240);
    const c = spray(new SandGrid(64, 96, { mode: 'wall', seed: 6 })).step(240);
    expect(a.digest()).toBe(b.digest());
    expect(a.digest()).not.toBe(c.digest());
    expect([...a.render().data]).toEqual([...b.render().data]);
  });

  it('stepTo(ms) lands on the same fixed step as step(n)', () => {
    const a = spray(new SandGrid(64, 96, { mode: 'wall', seed: 5 })).step(90);
    const b = spray(new SandGrid(64, 96, { mode: 'wall', seed: 5 })).stepTo(1500).stepTo(1000);
    expect(b.steps).toBe(90);
    expect(a.digest()).toBe(b.digest());
  });

  it('an empty grid is inactive and renders fully transparent', () => {
    const g = new SandGrid(40, 40, { mode: 'floor' });
    expect(g.active).toBe(false);
    g.step(10);
    expect(g.render().data.every((c) => c === 0)).toBe(true);
  });
});

describe('SandGrid: wall mode', () => {
  it('a heavy bead runs down, leaves a film behind and never gains volume', () => {
    const g = new SandGrid(32, 96, { mode: 'wall', seed: 3 });
    g.deposit(16, 10, 'blood', 16, { plain: true });
    const v0 = g.totalVolume();
    expect(v0).toBe(16);
    g.step(180);
    expect(g.totalVolume()).toBeLessThanOrEqual(v0);
    let lowest = 0;
    let trail = 0;
    for (let y = 0; y < 96; y++) for (let x = 0; x < 32; x++) {
      if (g.volume(x, y) > 0 || g.stainAt(x, y) > 0) lowest = Math.max(lowest, y);
      if (g.stainAt(x, y) > 0) trail++;
    }
    expect(lowest).toBeGreaterThan(30);
    expect(trail).toBeGreaterThan(15);
  });

  it('a small drop on dry stone stays where it landed', () => {
    const g = new SandGrid(32, 64, { mode: 'wall', seed: 3 });
    g.deposit(10, 10, 'blood', 1, { plain: true });
    g.step(300);
    expect(g.get(10, 10)).toBe('blood');
  });

  it('gathers on a ledge and never enters static cells', () => {
    const g = new SandGrid(48, 64, { mode: 'wall', seed: 9 });
    g.fillRect(0, 56, 48, 8, 'stone');
    for (let k = 0; k < 6; k++) g.deposit(10 + k * 5, 8, 'blood', 90, { plain: true });
    g.step(1200);
    let onLedge = 0;
    for (let x = 0; x < 48; x++) {
      if (g.volume(x, 55) > 0 || g.stainAt(x, 55) > 0) onLedge++;
      for (let y = 56; y < 64; y++) expect(g.get(x, y)).toBe('stone');
    }
    expect(onLedge).toBeGreaterThan(4);
  });

  it('openBottom spills what reaches the foot of the face', () => {
    const g = new SandGrid(16, 24, { mode: 'wall', seed: 2, openBottom: true });
    g.deposit(8, 2, 'blood', 30, { plain: true });
    g.step(400);
    expect(g.spilled).toBe(true);
    expect(g.spill.reduce((s, v) => s + v, 0)).toBeGreaterThan(0);
  });

  it('beads prefer mortar joints when a mask is given', () => {
    const run = (mortar: boolean): number => {
      let inJoint = 0;
      for (let seed = 1; seed <= 8; seed++) {
        const g = new SandGrid(33, 80, { mode: 'wall', seed, mortar: mortar ? (x) => x === 20 : undefined });
        for (let k = 0; k < 4; k++) g.deposit(18 + (seed % 5), 4 + k * 3, 'blood', 16, { plain: true });
        g.step(500);
        for (let y = 20; y < 80; y++) if (g.stainAt(20, y) > 0 || g.volume(20, y) > 0) inJoint++;
      }
      return inJoint;
    };
    expect(run(true)).toBeGreaterThan(run(false) * 1.3 + 10);
  });

  it('blood clots: the colour darkens along its ramp and the grid falls asleep', () => {
    const g = new SandGrid(16, 16, { mode: 'wall', seed: 1 });
    g.deposit(8, 8, 'blood', 2, { plain: true });
    g.step(1);
    const fresh = rampOf(g.colorAt(8, 8))!;
    expect(fresh.ramp).toBe('blood');
    expect(g.active).toBe(true);
    g.step(60 * 40);
    const dried = rampOf(g.colorAt(8, 8))!;
    expect(dried.ramp).toBe('blood');
    expect(dried.index).toBeLessThan(fresh.index);
    expect(g.active).toBe(false);
  });

  it('ichor is darker than blood', () => {
    const g = new SandGrid(16, 16, { mode: 'wall', seed: 1 });
    g.deposit(4, 8, 'blood', 2, { plain: true });
    g.deposit(12, 8, 'ichor', 2, { plain: true });
    expect(rampOf(g.colorAt(12, 8))!.index).toBeLessThan(rampOf(g.colorAt(4, 8))!.index);
  });

  it('dust piles at ~45 degrees, bone chips steeper', () => {
    const pile = (m: 'dust' | 'bone_chip'): number => {
      const g = new SandGrid(64, 48, { mode: 'wall', seed: 7 });
      g.fillRect(0, 44, 64, 4, 'stone');
      g.addEmitter({ x: 32, y: 2, mat: m, rate: 0.5, total: 160 });
      g.step(1500);
      expect(g.active).toBe(false);
      expect(g.count(m)).toBeGreaterThan(120);
      let height = 0;
      for (let y = 0; y < 44; y++) if (g.get(32, y) === m) height++;
      return height;
    };
    const dust = pile('dust');
    const chips = pile('bone_chip');
    expect(dust).toBeGreaterThan(6);
    expect(dust).toBeLessThan(16);
    expect(chips).toBeGreaterThan(dust);
  });

  it('wax runs, then sets; embers rise and die', () => {
    const g = new SandGrid(32, 48, { mode: 'wall', seed: 7 });
    g.fillRect(0, 44, 32, 4, 'stone');
    g.deposit(10, 10, 'wax', 8);
    g.set(24, 40, 'ember', 60);
    g.step(20);
    let emberY = 99;
    for (let y = 0; y < 48; y++) for (let x = 0; x < 32; x++) if (g.get(x, y) === 'ember') emberY = y;
    expect(emberY).toBeLessThan(40);
    g.step(600);
    expect(g.count('ember')).toBe(0);
    expect(g.count('wax')).toBeGreaterThan(0);
    expect(g.active).toBe(false);
    let low = 0;
    for (let y = 0; y < 48; y++) for (let x = 0; x < 32; x++) if (g.get(x, y) === 'wax') low = Math.max(low, y);
    expect(low).toBeGreaterThan(10);
  });
});

describe('SandGrid: floor mode', () => {
  const pool = (o: ConstructorParameters<typeof SandGrid>[2], steps = 900): SandGrid => {
    const g = new SandGrid(96, 96, o);
    g.addEmitter({ x: 48, y: 48, mat: 'blood', rate: 6, total: 1800 });
    return g.step(steps);
  };
  const centroid = (g: SandGrid): [number, number, number] => {
    let sx = 0;
    let sy = 0;
    let n = 0;
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (g.volume(x, y) > 0) {
      sx += x;
      sy += y;
      n++;
    }
    return [sx / n, sy / n, n];
  };

  it('a pour spreads into a pool around the source, thin at the rim, without creating volume', () => {
    const g = pool({ mode: 'floor', seed: 3 });
    const [cx, cy, n] = centroid(g);
    expect(n).toBeGreaterThan(300);
    expect(Math.abs(cx - 48)).toBeLessThan(8);
    expect(Math.abs(cy - 48)).toBeLessThan(8);
    expect(g.totalVolume()).toBeLessThanOrEqual(1800);
    expect(g.totalVolume()).toBeGreaterThan(1500);
    // depth stays shallow: limited flow levels the pool instead of piling a cone
    let max = 0;
    for (let i = 0; i < g.aux.length; i++) if (g.mat[i] === 1) max = Math.max(max, g.aux[i]!);
    expect(max).toBeLessThan(20);
  });

  it('flows a little toward the slope', () => {
    const flat = centroid(pool({ mode: 'floor', seed: 3 }));
    const tilted = centroid(pool({ mode: 'floor', seed: 3, slope: [1.5, 0] }));
    expect(tilted[0]).toBeGreaterThan(flat[0] + 1);
  });

  it('a drain swallows the pool', () => {
    const g = pool({ mode: 'floor', seed: 3, drain: { x: 56, y: 48, radius: 30 } }, 2400);
    expect(g.totalVolume()).toBeLessThan(900);
  });

  it('soaks into mortar joints (dark soaked stain along the groove beyond the pool)', () => {
    const g = pool({ mode: 'floor', seed: 3, mortar: (_x, y) => y === 52 }, 1500);
    let soaked = 0;
    let far = 0;
    for (let x = 0; x < 96; x++) {
      if (g.stainAt(x, 52) === 3 || g.volume(x, 52) > 0) {
        soaked++;
        far = Math.max(far, Math.abs(x - 48));
      }
    }
    const [, , n] = centroid(g);
    expect(soaked).toBeGreaterThan(20);
    // the groove carries blood further than the pool's own radius
    expect(far).toBeGreaterThan(Math.sqrt(n / Math.PI) + 3);
  });

  it('renders on-palette blood with a dark rim and alpha 0 elsewhere', () => {
    const g = pool({ mode: 'floor', seed: 3 }, 600);
    const buf = g.render();
    const seen = new Set<number>();
    for (let i = 0; i < buf.data.length; i++) {
      const c = buf.data[i]!;
      if (c === 0) {
        expect(g.mat[i] === 0 && (g.stain[i]! & 3) === 0).toBe(true);
        continue;
      }
      expect(isOnPalette(c)).toBe(true);
      expect(rampOf(c)!.ramp).toBe('blood');
      seen.add(c);
    }
    expect(seen.has(PAL.blood[2]!)).toBe(true);
    expect(seen.has(PAL.blood[4]!)).toBe(true);
    expect(seen.size).toBeGreaterThanOrEqual(4);
  });

  it('a splat throws its satellites along the impact direction', () => {
    const g = new SandGrid(64, 64, { mode: 'floor', seed: 8 });
    g.deposit(32, 32, 'blood', 12, { vx: 2, vy: 0 });
    let right = 0;
    let left = 0;
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) if (g.stainAt(x, y)) x > 32 ? right++ : x < 32 ? left++ : 0;
    expect(right).toBeGreaterThan(left * 1.5);
  });
});
