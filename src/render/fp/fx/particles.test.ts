import { describe, expect, it } from 'vitest';
import { PixelBuffer } from '../../pixel/buffer';
import { isOnPalette, PAL } from '../../pixel/palette';
import { TEX, type FpSprite, type WallSide } from '../types';
import { MIST_FRAMES, ParticleSystem, mistSprite, rotatedSprite, wallFacePoint, wallFaceUV, type ParticleEnv } from './particles';

interface Log {
  floor: { x: number; y: number; mat: string; amount: number }[];
  wall: { cx: number; cy: number; side: WallSide; u: number; v: number; mat: string }[];
}
const env = (solid: (cx: number, cy: number) => boolean, log: Log, wallHeight = 1): ParticleEnv => ({
  isSolid: solid,
  wallHeight,
  depositFloor: (x, y, mat, amount) => log.floor.push({ x, y, mat, amount }),
  depositWall: (cx, cy, side, u, v, mat) => log.wall.push({ cx, cy, side, u, v, mat }),
});
const newLog = (): Log => ({ floor: [], wall: [] });

describe('wall face coordinates', () => {
  it('wallFaceUV and wallFacePoint are inverse on every side', () => {
    for (const side of ['n', 's', 'e', 'w'] as const) {
      const [x, y, z] = wallFacePoint(side, 3, 5, 20, 12, 1.25);
      const [u, v] = wallFaceUV(side, 3, 5, x, y, z, 1.25);
      expect(u).toBeCloseTo(20);
      expect(v).toBeCloseTo(12);
    }
  });
  it('u runs left to right as seen from outside the face', () => {
    // south face, viewer south of the cell looking north: left is west
    expect(wallFaceUV('s', 2, 2, 2.1, 3, 0.5, 1)[0]).toBeLessThan(wallFaceUV('s', 2, 2, 2.9, 3, 0.5, 1)[0]);
    // north face, viewer looking south: left is east
    expect(wallFaceUV('n', 2, 2, 2.9, 2, 0.5, 1)[0]).toBeLessThan(wallFaceUV('n', 2, 2, 2.1, 2, 0.5, 1)[0]);
    // the foot of the wall is the last row
    expect(wallFaceUV('s', 2, 2, 2.5, 3, 0, 1)[1]).toBe(TEX);
    // pushed out of the face
    expect(wallFacePoint('e', 2, 2, 10, 10, 1, 0.1)[0]).toBeCloseTo(3.1);
  });
});

describe('ParticleSystem', () => {
  it('a droplet falls, lands and deposits its volume on the floor', () => {
    const log = newLog();
    const ps = new ParticleSystem(env(() => false, log));
    ps.spawn({ kind: 'droplet', x: 1.5, y: 1.5, z: 0.5, vx: 1, vy: 0, vz: 0.5, amount: 6 });
    expect(ps.points().length).toBe(2); // trail + head
    expect(ps.points()[0]!.streak).toBeDefined();
    ps.step(120);
    expect(ps.count).toBe(0);
    expect(log.floor).toHaveLength(1);
    expect(log.floor[0]!.amount).toBe(6);
    expect(log.floor[0]!.x).toBeGreaterThan(1.7);
    expect(log.floor[0]!.mat).toBe('blood');
  });

  it('a droplet flying into a wall deposits on the face it hit', () => {
    const log = newLog();
    const ps = new ParticleSystem(env((cx) => cx >= 2, log));
    ps.spawn({ kind: 'droplet', x: 1.5, y: 1.4, z: 0.6, vx: 3, vy: 0, vz: 0.3, blood: 'undead' });
    ps.step(60);
    expect(log.wall).toHaveLength(1);
    const w = log.wall[0]!;
    expect([w.cx, w.cy, w.side, w.mat]).toEqual([2, 1, 'w', 'ichor']);
    expect(w.u).toBeCloseTo(0.4 * TEX, 0);
    expect(w.v).toBeGreaterThan(0);
    expect(w.v).toBeLessThan(TEX);
    // and the other axis
    const log2 = newLog();
    const ps2 = new ParticleSystem(env((_cx, cy) => cy < 1, log2));
    ps2.spawn({ kind: 'droplet', x: 1.3, y: 1.5, z: 0.6, vx: 0, vy: -3, vz: 0.3 });
    ps2.step(60);
    expect(log2.wall[0]!.side).toBe('s');
    expect(log2.wall[0]!.u).toBeCloseTo(0.3 * TEX, 0);
  });

  it('a chip bounces once, then comes to rest as a powder cell of the floor decal', () => {
    const log = newLog();
    const ps = new ParticleSystem(env(() => false, log));
    ps.spawn({ kind: 'chip', x: 1, y: 1, z: 0.4, vx: 0.5, vy: 0, vz: 0 });
    let bounced = false;
    let wasDown = false;
    for (let i = 0; i < 200 && ps.count; i++) {
      ps.step();
      const p = ps.points()[0];
      if (!p) break;
      if (p.z < 0.02) wasDown = true;
      if (wasDown && p.z > 0.04) bounced = true;
    }
    expect(bounced).toBe(true);
    expect(log.floor).toHaveLength(1);
    expect(log.floor[0]!.mat).toBe('bone_chip');
  });

  it('a gib arcs, bounces, rolls, rests and stays; it turns in 45 degree steps', () => {
    const log = newLog();
    const ps = new ParticleSystem(env(() => false, log, 2));
    const buf = new PixelBuffer(12, 10).fillRect(1, 1, 10, 8, PAL.bone[5]!);
    const sprite: FpSprite = { buf, ox: 6, oy: 5, pxPerUnit: 100 };
    ps.spawn({ kind: 'gib', x: 1, y: 1, z: 0.7, vx: 1.2, vy: 0, vz: 2, sprite, spin: 9, bleed: 10 });
    const phases = new Set<string>();
    const rots = new Set<number>();
    let top = 0;
    for (let i = 0; i < 400; i++) {
      ps.step();
      const b = ps.billboards().find((q) => q.kind === 'gib')!;
      phases.add(b.phase!);
      rots.add(b.rot!);
      top = Math.max(top, b.z);
      expect(Number.isInteger(b.rot)).toBe(true);
    }
    expect([...phases].sort()).toEqual(['air', 'rest', 'roll']);
    expect(rots.size).toBeGreaterThan(3);
    expect(top).toBeGreaterThan(0.9);
    const rest = ps.billboards().find((q) => q.kind === 'gib')!;
    expect(rest.z).toBeGreaterThan(0);
    expect(rest.z).toBeLessThan(0.1);
    expect(rest.x).toBeGreaterThan(1.5);
    // it bled on the way and where it stopped
    expect(log.floor.length).toBeGreaterThan(2);
  });

  it('a fading gib dithers out after it came to rest', () => {
    const ps = new ParticleSystem(env(() => false, newLog()));
    const sprite: FpSprite = { buf: new PixelBuffer(8, 8).fillRect(1, 1, 6, 6, PAL.bone[5]!), ox: 4, oy: 4, pxPerUnit: 100 };
    ps.spawn({ kind: 'gib', x: 1, y: 1, z: 0.3, vx: 0.3, vy: 0, vz: 0.5, sprite, fade: true });
    let sawFade = false;
    for (let i = 0; i < 400 && ps.count; i++) {
      ps.step();
      const b = ps.billboards()[0];
      if (b?.opacity !== undefined && b.opacity < 1) sawFade = true;
    }
    expect(sawFade).toBe(true);
    expect(ps.count).toBe(0);
  });

  it('mist is short lived; embers rise and glow; sparks streak and die', () => {
    const ps = new ParticleSystem(env(() => false, newLog(), 3));
    ps.spawn([
      { kind: 'mist', x: 1, y: 1, z: 0.5, vx: 0.5, vy: 0, vz: 0, lifeMs: 400 },
      { kind: 'ember', x: 2, y: 1, z: 0.2, vx: 0, vy: 0, vz: 0.3, lifeMs: 1500 },
      { kind: 'spark', x: 3, y: 1, z: 0.5, vx: 1, vy: 0, vz: 1, lifeMs: 300 },
    ]);
    ps.step(6);
    expect(ps.billboards().filter((b) => b.kind === 'mist')).toHaveLength(1);
    const pts = ps.points();
    expect(pts.filter((p) => p.emissive)).toHaveLength(2);
    expect(pts.some((p) => p.emissive && p.streak)).toBe(true);
    ps.step(24);
    expect(ps.billboards()).toHaveLength(0);
    const ember = ps.points().find((p) => p.emissive && !p.streak)!;
    expect(ember.z).toBeGreaterThan(0.3);
    ps.step(120);
    expect(ps.count).toBe(0);
  });

  it('delayed spawns appear later; the system is deterministic', () => {
    const run = () => {
      const ps = new ParticleSystem(env(() => false, newLog()), 5);
      ps.spawn({ kind: 'droplet', x: 1, y: 1, z: 0.5, vx: 1, vy: 0.2, vz: 1, delayMs: 100 });
      ps.spawn({ kind: 'dust', x: 1, y: 1, z: 0.5, vx: 0.3, vy: 0, vz: 0.4 });
      const before = ps.points().length;
      ps.step(12);
      return { before, pts: ps.points() };
    };
    const a = run();
    expect(a.before).toBeLessThanOrEqual(1);
    expect(a.pts.length).toBeGreaterThanOrEqual(2);
    expect(run()).toEqual(a);
  });
});

describe('sprites', () => {
  it('rotatedSprite keeps the palette, caches, and recentres the origin', () => {
    const buf = new PixelBuffer(14, 8);
    buf.fillRect(2, 2, 10, 4, PAL.flesh[3]!).fillRect(2, 2, 2, 4, PAL.blood[5]!);
    const s: FpSprite = { buf, ox: 0, oy: 0, pxPerUnit: 137 };
    for (let k = 0; k < 8; k++) {
      const r = rotatedSprite(s, k);
      expect(rotatedSprite(s, k)).toBe(r);
      expect(r.pxPerUnit).toBe(137);
      expect(r.buf.w).toBe(r.buf.h);
      expect(r.ox).toBe(Math.round(r.buf.w / 2));
      let n = 0;
      for (const c of r.buf.data) if (c) {
        n++;
        expect(isOnPalette(c)).toBe(true);
      }
      expect(n).toBeGreaterThan(30);
      expect(n).toBeLessThan(50);
    }
    // 90 degrees: the long axis is now vertical
    const b = rotatedSprite(s, 2).buf.bounds()!;
    expect(b.h).toBeGreaterThan(b.w);
  });

  it('mist puffs are stippled (alpha 0 / 255), on palette, and thin out', () => {
    const count = (f: number): number => mistSprite('fresh', f).buf.data.reduce((n, c) => n + (c ? 1 : 0), 0);
    for (let f = 0; f < MIST_FRAMES; f++) for (const c of mistSprite('undead', f).buf.data) expect(c === 0 || (c >>> 24 === 255 && isOnPalette(c))).toBe(true);
    expect(count(MIST_FRAMES - 1) / mistSprite('fresh', MIST_FRAMES - 1).buf.data.length).toBeLessThan(count(1) / mistSprite('fresh', 1).buf.data.length);
  });
});

describe('mist painted for its distance', () => {
  it('mistAt gives the same puff at another scale: bigger, still a one-pixel stipple, the default unchanged', async () => {
    const { mistAt, mistSprite, MIST_PX_PER_UNIT } = await import('./particles');
    const base = mistSprite('fresh', 2, 1);
    expect(base.pxPerUnit).toBe(MIST_PX_PER_UNIT);
    expect(mistSprite('fresh', 2, 1)).toBe(base);
    const near = mistAt(base, MIST_PX_PER_UNIT * 2);
    expect(near.pxPerUnit).toBe(MIST_PX_PER_UNIT * 2);
    expect(near.buf.w).toBeGreaterThan(base.buf.w * 1.7);
    // the same size in the world
    expect(near.buf.w / near.pxPerUnit).toBeCloseTo(base.buf.w / base.pxPerUnit, 1);
    // a stipple, not blown-up blocks: set pixels with an empty neighbour to the right are common
    let lone = 0;
    let set = 0;
    for (let y = 0; y < near.buf.h; y++) {
      for (let x = 0; x < near.buf.w - 1; x++) {
        if (near.buf.data[y * near.buf.w + x]! >>> 24 === 0) continue;
        set++;
        if (near.buf.data[y * near.buf.w + x + 1]! >>> 24 === 0) lone++;
      }
    }
    expect(set).toBeGreaterThan(40);
    expect(lone / set).toBeGreaterThan(0.3);
    // something that is not a mist puff comes back as it is
    const other = { buf: base.buf.clone(), ox: 0, oy: 0, pxPerUnit: 10 };
    expect(mistAt(other, 99)).toBe(other);
  });
});
