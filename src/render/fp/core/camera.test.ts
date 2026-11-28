import { describe, expect, it } from 'vitest';
import { EYE_HEIGHT, FP_FOCAL, FP_W, HORIZON_Y, RANK_DIST } from '../types';
import { FACING, ahead, project, unproject } from './camera';

describe('project / unproject', () => {
  const camera = { x: 3.5, y: 2.5, angle: FACING.e };

  it('puts a floor point straight ahead on the centre line, below the horizon by eye * focal / d', () => {
    const p = project(3.5 + 2.5, 2.5, 0, camera)!;
    expect(p.d).toBeCloseTo(2.5, 12);
    expect(p.sx).toBeCloseTo(FP_W / 2, 9);
    expect(p.sy).toBeCloseTo(HORIZON_Y + (EYE_HEIGHT * FP_FOCAL) / 2.5, 9);
    expect(project(6, 2.5, EYE_HEIGHT, camera)!.sy).toBeCloseTo(HORIZON_Y, 9);
  });

  it('puts points to the right (south when facing east) on the right half', () => {
    expect(project(5.5, 3.0, 0, camera)!.sx).toBeCloseTo(FP_W / 2 + (0.5 * FP_FOCAL) / 2, 9);
    expect(project(5.5, 2.0, 0, camera)!.sx).toBeLessThan(FP_W / 2);
  });

  it('returns null behind the camera', () => {
    expect(project(2, 2.5, 0, camera)).toBeNull();
    expect(project(3.52, 2.5, 0, camera)).toBeNull(); // nearer than NEAR
  });

  it('round-trips through unproject at any angle, eye height and horizon', () => {
    const cam = { x: 1.25, y: 7.5, angle: 2.2, eye: 0.62, horizon: 111 };
    for (const [x, y, z] of [
      [-1, 9, 0],
      [0.5, 10.25, 0.9],
      [-2.5, 8, 2.4],
    ] as const) {
      const p = project(x, y, z, cam)!;
      expect(p).not.toBeNull();
      const w = unproject(p.sx, p.sy, p.d, cam);
      expect(w.x).toBeCloseTo(x, 9);
      expect(w.y).toBeCloseTo(y, 9);
      expect(w.z).toBeCloseTo(z, 9);
    }
  });

  it('ahead() places the battle ranks at their depth', () => {
    for (const angle of [FACING.e, FACING.s, FACING.w, FACING.n, 0.7]) {
      const cam = { x: 4, y: 4, angle };
      const p = ahead(cam, RANK_DIST[2], 0.3);
      const s = project(p.x, p.y, 0, cam)!;
      expect(s.d).toBeCloseTo(RANK_DIST[2], 9);
      expect(s.sx).toBeCloseTo(FP_W / 2 + (0.3 * FP_FOCAL) / RANK_DIST[2], 9);
    }
  });
});
