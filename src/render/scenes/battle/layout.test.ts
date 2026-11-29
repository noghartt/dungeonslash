import { describe, expect, it } from 'vitest';
import { FP_FOCAL, RANK_DIST, RANK_LANE } from '../../fp/types';
import { ALLY_STANCE } from '../fp/actors';
import { GAME_HORIZON, GAME_W } from '../fp/frame';
import { ALLY_SPOT, STAGE, heightOnScreen, platePosition, slotSpot, slotX, slotY } from './layout';

const enemy = (rank: number, size: 1 | 2 = 1) => ({ side: 'enemy' as const, rank, size });

describe('first-person battle layout', () => {
  it('ranks 1..4 stand at the four rank distances, fanned by their lanes', () => {
    for (let r = 1; r <= 4; r++) {
      expect(slotSpot(enemy(r))).toEqual({ dist: RANK_DIST[r - 1], lane: RANK_LANE[r - 1] });
      expect(slotX(enemy(r))).toBe(Math.round(GAME_W / 2 + (RANK_LANE[r - 1]! * FP_FOCAL) / RANK_DIST[r - 1]!));
    }
    // the fan: rank 1 left, rank 3 beside it, rank 4 near the middle, rank 2 right; all inside the frame
    const xs = [1, 2, 3, 4].map((r) => slotX(enemy(r)));
    expect(xs[0]!).toBeLessThan(xs[2]!);
    expect(xs[2]!).toBeLessThan(xs[3]!);
    expect(xs[3]!).toBeLessThan(xs[1]!);
    for (const x of xs) expect(x > 60 && x < GAME_W - 60).toBe(true);
  });

  it('out-of-range ranks clamp to the nearest slot', () => {
    expect(slotSpot(enemy(0))).toEqual(slotSpot(enemy(1)));
    expect(slotSpot(enemy(9))).toEqual(slotSpot(enemy(4)));
  });

  it('a two-rank creature stands on the axis, no nearer than 2 cells', () => {
    expect(slotSpot(enemy(1, 2))).toEqual({ dist: 2, lane: 0 });
    expect(slotX(enemy(1, 2))).toBe(GAME_W / 2);
    expect(slotSpot(enemy(3, 2)).dist).toBe(RANK_DIST[2]);
  });

  it("the hero's side (a summon) stands close by on the left", () => {
    const ally = { side: 'hero' as const, rank: 1, size: 1 as const };
    expect(slotSpot(ally)).toEqual({ dist: ALLY_SPOT.dist, lane: ALLY_SPOT.lane });
    expect(ALLY_SPOT).toEqual(ALLY_STANCE);
    expect(slotX(ally)).toBeLessThan(GAME_W / 2);
    expect(slotSpot({ ...ally, rank: 2 }).dist).toBeGreaterThan(ALLY_SPOT.dist);
  });

  it("STAGE.floorY is the rank-1 enemy's feet and heights are measured up from it", () => {
    expect(STAGE.floorY).toBe(slotY(enemy(1), 0));
    expect(STAGE.floorY).toBeLessThanOrEqual(STAGE.hudBottom);
    expect(slotY(enemy(1), 0.5)).toBe(GAME_HORIZON);
    const head = slotY(enemy(1), 0.85);
    expect(heightOnScreen(head)).toBe(STAGE.floorY - head);
    expect(heightOnScreen(STAGE.floorY + 50)).toBe(0);
  });

  it('plates float just above the head, on screen and clear of the top strip', () => {
    const w = 76;
    for (let r = 1; r <= 4; r++) {
      const c = enemy(r);
      const head = slotY(c, 0.85);
      const pos = platePosition(slotX(c), heightOnScreen(head), w, 26, r);
      expect(pos.bottom).toBeLessThan(head);
      expect(pos.bottom).toBeGreaterThanOrEqual(STAGE.hudTop + 2 + 26);
      expect(pos.left).toBeGreaterThanOrEqual(1);
      expect(pos.left + w).toBeLessThanOrEqual(STAGE.w - 1);
    }
    // a head above the frame: the plate stays under the turn-order strip
    expect(platePosition(320, 400, w).bottom).toBe(STAGE.hudTop + 2 + 26);
    // at the frame's edge: pushed back inside
    expect(platePosition(2, 100, w).left).toBe(1);
    expect(platePosition(STAGE.w, 100, w).left).toBe(STAGE.w - w - 1);
  });

  it('the plates of the four ranks never overlap', () => {
    const w = 76;
    const h = 30;
    const boxes = [1, 2, 3, 4].map((r) => {
      const c = enemy(r);
      const pos = platePosition(slotX(c), heightOnScreen(slotY(c, 0.85)), w, 26, r);
      return { x0: pos.left, x1: pos.left + w, y0: pos.bottom - h, y1: pos.bottom };
    });
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!;
        const b = boxes[j]!;
        const overlap = a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
        expect(overlap, `ranks ${i + 1} and ${j + 1}`).toBe(false);
      }
    }
  });
});
