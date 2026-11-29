import { describe, expect, it } from 'vitest';
import { SPELLS, STATUSES } from '../../../../data/ids';
import { PixelBuffer } from '../../../pixel/buffer';
import { PAL } from '../../../pixel/palette';
import { RANK_PX_PER_UNIT } from '../../types';
import { drawScreenFx, fxFrame } from './index';
import { SPELL_ATTACK, spellAttackFrame } from './sequence';

const from = { x: 1.8, y: 3.13, z: 0.64 },
  target = { x: 3.5, y: 3.82, z: 0.43 };
describe('first-person spell action choreography', () => {
  it('charges at the book, travels toward the rank, then strikes it exactly once', () => {
    for (const id of SPELLS) {
      const f = (t: number) => spellAttackFrame(id, t, { from, target });
      expect(f(0)!.lights[0]!.x).toBe(from.x);
      expect(f(SPELL_ATTACK.releaseMs)!.lights[0]!.x).toBe(from.x);
      const mid = f(750)!;
      expect(mid.billboards[0]!.x).toBeGreaterThan(from.x);
      expect(mid.billboards[0]!.x).toBeLessThan(target.x);
      expect(mid.points.length).toBeGreaterThan(0);
      expect(f(SPELL_ATTACK.impactMs)!.lights[0]!.x).toBe(target.x);
      expect(f(SPELL_ATTACK.durationMs)).toBeNull();
      expect(f(-1)).toBeNull();
    }
  });
  it('authors each actor-facing status at the actual density of its near rank', () => {
    for (const id of STATUSES)
      for (const rank of [1, 2] as const) {
        const s = fxFrame(id, 450, target, { rank })!.billboards[0]!.sprite;
        expect(s.pxPerUnit).toBe(RANK_PX_PER_UNIT[rank - 1]);
        expect(s.buf.bounds()).toBeDefined();
      }
  });
  it('keeps both sides visible while preserving the hero’s centre at game resolution', () => {
    for (const id of ['burn', 'bleed', 'hallowed', 'blight', 'cursed'] as const) {
      const bg = PAL.night[2]!,
        b = new PixelBuffer(640, 360).clear(bg);
      drawScreenFx(b, id, 600, 1);
      let left = 0,
        right = 0,
        centre = 0;
      for (let i = 0; i < b.data.length; i++)
        if (b.data[i] !== bg) {
          const x = i % 640;
          if (x < 112) left++;
          else if (x >= 528) right++;
          else centre++;
        }
      expect(left).toBeGreaterThan(150);
      expect(right).toBeGreaterThan(150);
      expect(centre).toBe(0);
    }
  });
});
