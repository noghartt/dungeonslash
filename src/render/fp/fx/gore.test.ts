import { describe, expect, it } from 'vitest';
import { isOnPalette } from '../../pixel/palette';
import { TEX, wallKey } from '../types';
import { GoreWorld, goreBurst, type GoreBurstOptions } from './gore';

const blow: GoreBurstOptions = { seed: 4, origin: [1.2, 1.5, 0.7], dir: [0.8, -0.5, 0.3], kind: 'fresh', amount: 60, severed: 'head', gibPxPerUnit: 100 };
const count = (b: ReturnType<typeof goreBurst>, kind: string): number => b.particles.filter((p) => p.kind === kind).length;

describe('goreBurst', () => {
  it('is a pure function of its options', () => {
    expect(goreBurst(blow)).toEqual(goreBurst(blow));
    expect(goreBurst({ ...blow, seed: 5 })).not.toEqual(goreBurst(blow));
  });

  it('full: droplets, arterial pulses, mist, a bleeding gib and a pool that grows', () => {
    const b = goreBurst(blow);
    expect(count(b, 'droplet')).toBeGreaterThan(60);
    expect(b.particles.some((p) => p.kind === 'droplet' && (p.delayMs ?? 0) > 200)).toBe(true);
    expect(count(b, 'mist')).toBeGreaterThan(0);
    for (const m of b.particles.filter((p) => p.kind === 'mist')) expect(m.lifeMs).toBeLessThanOrEqual(420);
    const gib = b.particles.find((p) => p.kind === 'gib')!;
    expect(gib.sprite).toBeDefined();
    expect(gib.bleed).toBeGreaterThan(0);
    expect(gib.fade).toBe(false);
    expect(b.decals.some((d) => d.material === 'blood' && d.durationMs > 0)).toBe(true);
    // the spray goes where it was aimed
    const mean = b.particles.filter((p) => p.kind === 'droplet' && !p.delayMs).reduce((s, p) => s + p.vx, 0);
    expect(mean).toBeGreaterThan(0);
  });

  it('reduced: half the spray, no mist, gibs fade, pools do not grow', () => {
    const full = goreBurst({ ...blow, severed: undefined });
    const red = goreBurst({ ...blow, severed: undefined, setting: 'reduced' });
    expect(count(red, 'droplet')).toBe(Math.round(count(full, 'droplet') / 2));
    expect(count(red, 'mist')).toBe(0);
    expect(red.decals.every((d) => d.durationMs === 0)).toBe(true);
    expect(goreBurst({ ...blow, setting: 'reduced' }).particles.find((p) => p.kind === 'gib')!.fade).toBe(true);
  });

  it('off: no blood at all, dust and chips instead, the severed part still flies', () => {
    const off = goreBurst({ ...blow, setting: 'off' });
    expect(count(off, 'droplet')).toBe(0);
    expect(count(off, 'mist')).toBe(0);
    expect(count(off, 'dust')).toBeGreaterThan(0);
    expect(count(off, 'chip')).toBeGreaterThan(0);
    const gib = off.particles.find((p) => p.kind === 'gib')!;
    expect(gib.bleed).toBe(0);
    expect(off.decals.every((d) => d.material !== 'blood' && d.material !== 'ichor')).toBe(true);
  });

  it('undead bleed ichor, shed chips and dust, and use the skull gib', () => {
    const u = goreBurst({ ...blow, kind: 'undead' });
    expect(u.particles.filter((p) => p.kind === 'droplet').every((p) => p.blood === 'undead')).toBe(true);
    expect(count(u, 'chip')).toBeGreaterThan(count(goreBurst(blow), 'chip'));
    expect(count(u, 'dust')).toBeGreaterThan(0);
    expect(u.decals[0]!.material).toBe('ichor');
  });

  it('a caller gib sprite is used as is', () => {
    const sprite = goreBurst(blow).particles.find((p) => p.kind === 'gib')!.sprite!;
    expect(goreBurst({ ...blow, kind: 'undead', gibSprite: sprite }).particles.find((p) => p.kind === 'gib')!.sprite).toBe(sprite);
  });
});

describe('GoreWorld', () => {
  const make = (setting: 'off' | 'reduced' | 'full' = 'full'): GoreWorld => new GoreWorld({ w: 3, h: 3 }, (_cx, cy) => cy === 0, 1, 11, { setting }).addEvent(100, blow);

  it('owns decal buffers of the contract sizes', () => {
    const w = make();
    const f = w.at(1500);
    expect([f.decals.floor!.w, f.decals.floor!.h]).toEqual([3 * TEX, 3 * TEX]);
    expect(f.decals.wall!.size).toBeGreaterThan(0);
    for (const [key, buf] of f.decals.wall!) {
      expect(key).toMatch(/^\d+,0,s$/);
      expect([buf.w, buf.h]).toEqual([TEX, TEX]);
    }
    expect(f.tMs).toBe(1500);
  });

  it('nothing before the event, particles in flight right after, decals later', () => {
    const w = make();
    expect(w.at(50).points).toHaveLength(0);
    const fly = w.at(350);
    expect(fly.points.length).toBeGreaterThan(40);
    expect(fly.billboards.some((b) => b.kind === 'gib')).toBe(true);
    expect(fly.billboards.some((b) => b.kind === 'mist')).toBe(true);
    const late = w.at(4000);
    expect(late.points.length).toBeLessThan(10);
    expect(late.billboards.filter((b) => b.kind === 'gib')).toHaveLength(1);
    expect(w.floor.stainCount() + w.floor.count('blood')).toBeGreaterThan(50);
    // the spray was aimed at the wall row: at least one face caught blood, and all of it is palette blood
    const wall = [...late.decals.wall!.values()];
    expect(wall.some((b) => b.data.some((c) => c !== 0))).toBe(true);
    for (const b of [late.decals.floor!, ...wall]) for (const c of b.data) expect(isOnPalette(c)).toBe(true);
  });

  it('state at t is the same forward, after going back, and in a second world', () => {
    const a = make();
    a.at(600);
    const d1 = [a.at(2000).points.length, a.floor.digest(), a.walls.get(wallKey(1, 0, 's'))?.digest()];
    a.at(900); // back in time: replays from 0
    const d2 = [a.at(2000).points.length, a.floor.digest(), a.walls.get(wallKey(1, 0, 's'))?.digest()];
    const b = make();
    const d3 = [b.at(2000).points.length, b.floor.digest(), b.walls.get(wallKey(1, 0, 's'))?.digest()];
    expect(d2).toEqual(d1);
    expect(d3).toEqual(d1);
  });

  it('caches the frame for the same time and updates decal buffers in place', () => {
    const w = make();
    const f1 = w.at(1000);
    expect(w.at(1000)).toBe(f1);
    expect(w.at(1005)).toBe(f1); // same 60 Hz step
    const f2 = w.at(1200);
    expect(f2).not.toBe(f1);
    expect(f2.decals.floor).toBe(f1.decals.floor);
  });

  it('an event added in the past replays the world', () => {
    const w = make();
    w.at(3000);
    const before = w.floor.digest();
    w.addEvent(200, { ...blow, seed: 9, origin: [2.2, 2.2, 0.6], severed: undefined });
    w.at(3000);
    expect(w.floor.digest()).not.toBe(before);
  });

  it('blood that runs off a wall foot lands on the floor in front of it', () => {
    const w = new GoreWorld({ w: 3, h: 3 }, (_cx, cy) => cy === 0, 1, 3);
    w.addDecal(0, { surface: { cx: 1, cy: 0, side: 's' }, x: 32, y: TEX - 6, material: 'blood', amount: 40, durationMs: 0 });
    w.at(3000);
    let foot = 0;
    for (let y = TEX; y < TEX + 6; y++) for (let x = TEX; x < 2 * TEX; x++) if (w.floor.volume(x, y) > 0 || w.floor.stainAt(x, y) > 0) foot++;
    expect(foot).toBeGreaterThan(0);
  });

  it('a pool stops at the foot of a wall (the floor under solid cells stays dry)', () => {
    const w = new GoreWorld({ w: 3, h: 3 }, (_cx, cy) => cy === 0, 1, 3);
    w.addDecal(0, { surface: 'floor', x: 1.5, y: 1.08, material: 'blood', amount: 1500, durationMs: 2000 });
    w.at(6000);
    let under = 0;
    let open = 0;
    for (let y = 0; y < 3 * TEX; y++) for (let x = 0; x < 3 * TEX; x++) {
      if (w.floor.volume(x, y) > 0) y < TEX ? under++ : open++;
    }
    expect(under).toBe(0);
    expect(open).toBeGreaterThan(200);
  });

  it('gore off leaves no blood on any decal', () => {
    const w = make('off');
    const f = w.at(4000);
    expect(w.floor.count('blood') + w.floor.stainCount()).toBe(0);
    expect(f.decals.wall!.size).toBe(0);
    expect(w.floor.count('bone_chip') + w.floor.count('dust')).toBeGreaterThan(0);
  });

  it('settles: after the blood has dried nothing is busy', () => {
    const w = make('reduced');
    w.at(45000);
    expect(w.busy).toBe(false);
  });
});
