import { describe, expect, it } from 'vitest';
import { isOnPalette, PAL } from '../../../pixel/palette';
import { RANK_PX_PER_UNIT } from '../../types';
import {
  FP_ENEMY_STATES,
  FP_RANKS,
  fpEnemyFrame,
  fpEnemyFrames,
  isOssuaryEnemy,
  OSSUARY_ENEMY_HEIGHT,
  OSSUARY_ENEMY_IDS,
  renderFpEnemy,
  renderFpGib,
} from './index';
import { ratCount } from './rats';
import { GlowBuffer, Painter, finish, hitFlash } from './paint';

const opaque = (c: number) => c >>> 24 !== 0;

describe('ossuary fp enemies', () => {
  it('renders every enemy, state and rank on-palette with its origin on the floor', () => {
    for (const id of OSSUARY_ENEMY_IDS) {
      for (const state of FP_ENEMY_STATES) {
        for (const rank of FP_RANKS) {
          const sp = renderFpEnemy(id, { rank, state, tMs: 0 });
          expect(sp.pxPerUnit).toBe(RANK_PX_PER_UNIT[rank]);
          let n = 0;
          for (const c of sp.buf.data) {
            if (!opaque(c)) continue;
            n++;
            expect(isOnPalette(c)).toBe(true);
          }
          expect(n).toBeGreaterThan(40);
          // feet (or the heap) sit on the origin row: art reaches down to within a few px of oy
          let lowest = -1;
          for (let y = sp.buf.h - 1; y >= 0 && lowest < 0; y--) for (let x = 0; x < sp.buf.w; x++) if (opaque(sp.buf.get(x, y))) lowest = y;
          expect(Math.abs(lowest - sp.oy)).toBeLessThanOrEqual(Math.ceil(0.1 * RANK_PX_PER_UNIT[rank]));
        }
      }
    }
  });

  it('is generated natively per rank: standing heights follow pxPerUnit × world height', () => {
    for (const id of ['skeleton_soldier', 'ghoul'] as const) {
      const hs = FP_RANKS.map((rank) => {
        const sp = renderFpEnemy(id, { rank, state: 'idle', tMs: 0 });
        return sp.oy / RANK_PX_PER_UNIT[rank];
      });
      for (const h of hs) expect(h).toBeGreaterThan(OSSUARY_ENEMY_HEIGHT[id] * 0.92);
      for (const h of hs) expect(h).toBeLessThan(OSSUARY_ENEMY_HEIGHT[id] * 1.12);
    }
    const big = renderFpEnemy('skeleton_soldier', { rank: 0, state: 'idle', tMs: 0 });
    const small = renderFpEnemy('skeleton_soldier', { rank: 3, state: 'idle', tMs: 0 });
    expect(big.buf.h).toBeGreaterThan(small.buf.h * 2.5);
  });

  it('marks the ghost eyes emissive, and they go out with the head', () => {
    const eyes = (id: (typeof OSSUARY_ENEMY_IDS)[number], state: (typeof FP_ENEMY_STATES)[number], rank: 0 | 3 = 0) => {
      const sp = renderFpEnemy(id, { rank, state, tMs: 0 });
      return sp.emissive ? sp.emissive.reduce((a, b) => a + b, 0) : 0;
    };
    for (const id of OSSUARY_ENEMY_IDS) expect(eyes(id, 'idle')).toBeGreaterThan(0);
    expect(eyes('skeleton_soldier', 'idle', 3)).toBeGreaterThan(0);
    expect(eyes('skeleton_soldier', 'decapitated')).toBe(0);
    expect(eyes('ghoul', 'decapitated')).toBe(0);
    expect(eyes('skeleton_soldier', 'eye_gouged')).toBeLessThan(eyes('skeleton_soldier', 'idle'));
    // emissive pixels are the eye colours only
    const sp = renderFpEnemy('skeleton_soldier', { rank: 0, state: 'idle', tMs: 0 });
    sp.emissive!.forEach((m, i) => {
      if (m) expect(PAL.teal).toContain(sp.buf.data[i]);
    });
  });

  it('dismemberment changes the figure; the dead heap is low and wide', () => {
    for (const id of OSSUARY_ENEMY_IDS) {
      const idle = renderFpEnemy(id, { rank: 1, state: 'idle', tMs: 0 });
      for (const state of ['severed_arm', 'decapitated', 'eye_gouged'] as const) {
        const s = renderFpEnemy(id, { rank: 1, state, tMs: 0 });
        const same = s.buf.w === idle.buf.w && s.buf.h === idle.buf.h && s.buf.data.every((c, i) => c === idle.buf.data[i]);
        expect(same).toBe(false);
      }
      const dead = renderFpEnemy(id, { rank: 1, state: 'dead', tMs: 0 });
      expect(dead.oy).toBeLessThan(idle.oy * (id === 'bone_rat_swarm' ? 0.9 : 0.45));
    }
    // decapitated: nothing of the figure sits higher than the neck stump (the head and helm are gone)
    const head = renderFpEnemy('skeleton_soldier', { rank: 0, state: 'idle', tMs: 0 });
    const headless = renderFpEnemy('skeleton_soldier', { rank: 0, state: 'decapitated', tMs: 0 });
    expect(headless.oy).toBeLessThan(head.oy - 0.12 * RANK_PX_PER_UNIT[0]);
  });

  it('animates in stepped frames and caches per frame', () => {
    expect(fpEnemyFrame('ghoul', 'idle', 0)).toBe(0);
    expect(fpEnemyFrame('ghoul', 'idle', 99)).toBe(0);
    expect(fpEnemyFrame('ghoul', 'idle', 100)).toBe(1);
    expect(fpEnemyFrame('ghoul', 'idle', 100 * fpEnemyFrames('ghoul', 'idle'))).toBe(0);
    expect(fpEnemyFrames('ghoul', 'dead')).toBe(1);
    const a = renderFpEnemy('ghoul', { rank: 2, state: 'idle', tMs: 10 });
    const b = renderFpEnemy('ghoul', { rank: 2, state: 'idle', tMs: 90 });
    expect(a).toBe(b);
    const frames = new Set<string>();
    for (let f = 0; f < 16; f++) {
      const sp = renderFpEnemy('skeleton_soldier', { rank: 1, state: 'idle', tMs: f * 100 });
      frames.add(`${sp.buf.w}x${sp.buf.h}:${sp.buf.data.reduce((h, c) => (h * 31 + c) >>> 0, 7)}`);
    }
    expect(frames.size).toBeGreaterThan(4);
  });

  it('hit frames flash toward bone white', () => {
    const count = (state: 'idle' | 'hit') => renderFpEnemy('skeleton_soldier', { rank: 1, state, tMs: 0 }).buf.data.filter((c) => c === PAL.bone[7]).length;
    expect(count('hit')).toBeGreaterThan(count('idle') * 2);
  });

  it('gibs render in 8 native rotations', () => {
    for (const id of OSSUARY_ENEMY_IDS) {
      for (const part of ['head', 'arm'] as const) {
        const sizes = new Set<string>();
        for (let r = 0; r < 8; r++) {
          const sp = renderFpGib(id, part, 1, r);
          expect(sp.buf.data.some(opaque)).toBe(true);
          expect(sp.buf.data.every((c) => !opaque(c) || isOnPalette(c))).toBe(true);
          sizes.add(`${sp.buf.w}x${sp.buf.h}`);
        }
        expect(sizes.size).toBeGreaterThan(1);
        expect(renderFpGib(id, part, 1, 9)).toBe(renderFpGib(id, part, 1, 1));
      }
    }
  });

  it('swarms hold 3–7 rats and the seed varies the swarm', () => {
    expect(ratCount(0)).toBe(5);
    for (let s = 1; s < 40; s++) {
      expect(ratCount(s)).toBeGreaterThanOrEqual(3);
      expect(ratCount(s)).toBeLessThanOrEqual(7);
    }
    const seeds = [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => renderFpEnemy('bone_rat_swarm', { rank: 2, state: 'idle', tMs: 0, seed }).buf.w);
    expect(new Set(seeds).size).toBeGreaterThan(1);
  });

  it('knows its ids', () => {
    expect(isOssuaryEnemy('ghoul')).toBe(true);
    expect(isOssuaryEnemy('vicar_sanguis')).toBe(false);
  });
});

describe('front-view painter', () => {
  it('rasterises natively: the same capsule is proportionally bigger at a bigger scale', () => {
    const area = (ppu: number) => {
      const g = new GlowBuffer(200, 200);
      const p = new Painter(g, ppu, 100, 100, 3);
      p.capsule(-10, -20, 10, 20, 4, 4, { ramp: 'bone', base: 4 });
      return g.data.filter(opaque).length;
    };
    const a = area(100);
    const b = area(200);
    expect(b / a).toBeGreaterThan(3.4);
    expect(b / a).toBeLessThan(4.6);
  });

  it('tracks emissive pixels and clears them when overdrawn', () => {
    const g = new GlowBuffer(20, 20);
    const p = new Painter(g, 100, 10, 10, 3);
    p.glow(() => p.dot(0, 0, PAL.teal[7]!));
    p.dot(2, 2, PAL.bone[4]!);
    expect(g.glow[10 * 20 + 10]).toBe(1);
    const out = finish(g, 10, 10);
    expect(out.emissive?.reduce((a, b) => a + b, 0)).toBe(1);
    const g2 = new GlowBuffer(20, 20);
    const p2 = new Painter(g2, 100, 10, 10, 3);
    p2.glow(() => p2.dot(0, 0, PAL.teal[7]!));
    p2.dot(0, 0, PAL.bone[4]!);
    expect(g2.glow[10 * 20 + 10]).toBe(0);
  });

  it('rotates about a pivot and clips', () => {
    const g = new GlowBuffer(40, 40);
    const p = new Painter(g, 100, 20, 20, 3);
    p.with({ angle: Math.PI / 2 }, () => p.dot(10, 0, PAL.bone[4]!));
    expect(opaque(g.get(20, 30))).toBe(true);
    p.clipTo((u) => u < 0, () => p.capsule(-8, 0, 8, 0, 2, 2, { ramp: 'bone', base: 4 }));
    expect(opaque(g.get(14, 20))).toBe(true);
    expect(opaque(g.get(26, 20))).toBe(false);
  });

  it('finish crops to the art, outlines in ink and keeps the origin', () => {
    const g = new GlowBuffer(50, 50);
    const p = new Painter(g, 100, 25, 40, 3);
    p.capsule(0, 0, 0, -20, 3, 3, { ramp: 'bone', base: 4 });
    const out = finish(g, 25, 40);
    expect(out.buf.w).toBeLessThan(15);
    expect(out.buf.get(0, Math.floor(out.buf.h / 2))).toBe(PAL.stone[0]);
    expect(out.oy).toBeGreaterThanOrEqual(out.buf.h - 5);
  });

  it('hit flash brightens and rims the silhouette in bone white', () => {
    const g = new GlowBuffer(30, 30);
    const p = new Painter(g, 100, 15, 15, 3);
    p.ellipse(0, 0, 10, 10, PAL.stone[5]!);
    hitFlash(g, 0.55);
    expect(g.get(15, 6)).toBe(PAL.bone[7]);
    expect(g.get(15, 15)).toBe(PAL.stone[7]);
  });
});
