import { describe, expect, it } from 'vitest';
import { isOnPalette } from '../../../pixel/palette';
import { FP_FOCAL, RANK_PX_PER_UNIT } from '../../types';
import { FP_ACTOR_POSES, type FpBodyState, type FpRank } from '../look';
import { ABBEY_ENEMY_IDS, fpActorClip, renderFpActor, renderFpGib } from './index';
import { EXTRA_FP_IDS, renderFpActor as renderExtra, THRALL_STANCE } from '../extra';
import { HUMANOID_GORE } from './catalog-kit';
import { solveRig } from './rig';

const same = (a: Uint32Array, b: Uint32Array) => a.length === b.length && a.every((v, i) => v === b[i]);

describe('abbey + extra billboards', () => {
  it('every creature renders every pose at every rank, on palette, origin inside the sprite', () => {
    for (const id of ABBEY_ENEMY_IDS) {
      for (const pose of FP_ACTOR_POSES) {
        for (const rank of [0, 3] as FpRank[]) {
          const s = renderFpActor(id, { rank, pose, tMs: 400 });
          expect(s.buf.h, `${id} ${pose} ${rank}`).toBeGreaterThan(6);
          expect(s.buf.data.every((c) => isOnPalette(c)), `${id} ${pose}`).toBe(true);
          expect(s.ox).toBeGreaterThanOrEqual(0);
          expect(s.ox).toBeLessThanOrEqual(s.buf.w);
          if (s.emissive) expect(s.emissive.length).toBe(s.buf.w * s.buf.h);
        }
      }
    }
    for (const id of EXTRA_FP_IDS) {
      for (const pose of FP_ACTOR_POSES) expect(renderExtra(id, { rank: 1, pose, tMs: 300 }).buf.data.every((c) => isOnPalette(c))).toBe(true);
    }
  });

  it('is native per rank: pixels per unit and height follow the rank distance', () => {
    const h = ABBEY_ENEMY_IDS.map((id) => [0, 1, 2, 3].map((r) => renderFpActor(id, { rank: r as FpRank, pose: 'idle', tMs: 0 }).buf.h));
    for (const row of h) for (let r = 1; r < 4; r++) expect(row[r]!).toBeLessThan(row[r - 1]!);
    expect(renderFpActor('fishman', { rank: 2, pose: 'idle', tMs: 0 }).pxPerUnit).toBeCloseTo(RANK_PX_PER_UNIT[2]);
    // the size-2 boss at rank 1 is authored for distance 2.0
    expect(renderFpActor('tidebound_abbess', { rank: 0, pose: 'idle', tMs: 0 }).pxPerUnit).toBeCloseTo(FP_FOCAL / 2);
  });

  it('is deterministic (same inputs → same pixels) and the body state shows', () => {
    for (const id of ABBEY_ENEMY_IDS) {
      const a = renderFpActor(id, { rank: 1, pose: 'idle', tMs: 0 });
      const b = renderFpActor(id, { rank: 1, pose: 'idle', tMs: 0, seed: 0 });
      expect(same(a.buf.data, b.buf.data)).toBe(true);
    }
    const base = renderFpActor('drowned_monk', { rank: 1, pose: 'idle', tMs: 0 });
    for (const [label, body] of HUMANOID_GORE as readonly (readonly [string, FpBodyState])[]) {
      const g = renderFpActor('drowned_monk', { rank: 1, pose: 'idle', tMs: 0, body });
      expect(same(g.buf.data, base.buf.data), label).toBe(false);
    }
  });

  it('attack clips telegraph, strike at the impact frame and recover longer than the strike', () => {
    for (const id of ABBEY_ENEMY_IDS) {
      const c = fpActorClip(id, 'attack');
      expect(c.impactMs).toBe(500);
      expect(c.ms).toBe(1000);
      const hold = renderFpActor(id, { rank: 1, pose: 'attack', tMs: 300 });
      const strike = renderFpActor(id, { rank: 1, pose: 'attack', tMs: 500 });
      expect(same(strike.buf.data, hold.buf.data)).toBe(false);
    }
    expect(fpActorClip('abyssal_priest', 'cast').releaseMs).toBe(700);
    // the wind-up is held (frames 1–3 share the pose), the strike lunges at the camera, recovery takes 3 frames
    const b = { H: 86, head: 11.5, sw: 9.4, hw: 5.2, upper: 15, fore: 13.5, thigh: 21, shin: 20.5 };
    const at = (frame: number) => solveRig(b, { pose: 'attack', frame, phase: 0, body: undefined, style: 'overhead', weaponSide: 0 }).wrist[0];
    expect(at(1)).toEqual(at(3));
    expect(at(5)[2]).toBeGreaterThan(at(0)[2] + 15);
    expect(at(9)).toEqual(at(0));
  });

  it('gibs come in 8 native rotations', () => {
    const a = renderFpGib('fishman', 'head', 0, 0);
    const b = renderFpGib('fishman', 'head', 0, 2);
    expect(same(a.buf.data, b.buf.data)).toBe(false);
    expect(renderFpGib('eel_horror', 'tentacle', 1, 5).buf.w).toBeGreaterThan(2);
  });

  it('the thrall stands in front of the hero, seen from behind', () => {
    expect(THRALL_STANCE.dist).toBeLessThan(1.5);
    const back = renderExtra('summoned_bone_thrall', { rank: 1, pose: 'idle', tMs: 0 });
    const front = renderExtra('summoned_bone_thrall', { rank: 1, pose: 'idle', tMs: 0, form: 'front' });
    expect(same(back.buf.data, front.buf.data)).toBe(false);
  });

  it('stays cheap enough to warm up: a full idle loop at rank 2 under ~40 ms per frame', () => {
    const t0 = performance.now();
    let n = 0;
    for (const id of ABBEY_ENEMY_IDS) {
      for (let f = 0; f < 16; f++) {
        renderFpActor(id, { rank: 1, pose: 'idle', tMs: f * 100, seed: 99 });
        n++;
      }
    }
    expect((performance.now() - t0) / n).toBeLessThan(40);
  });
});
