import { describe, expect, it } from 'vitest';
import { SPELLS, STATUSES } from '../../../../data/ids';
import { PixelBuffer } from '../../../pixel/buffer';
import { PAL, PALETTE_U32 } from '../../../pixel/palette';
import { fxAreaFrame } from './field';
import {
  areaEffects,
  drawScreenFx,
  EFFECTS,
  fxClip,
  fxForSpell,
  fxForStatus,
  fxFrame,
  fxParticles,
  playEffect,
  type FxId,
} from './index';
const target = { x: 3.2, y: 1.5, z: 0.45 };
describe('first person combat effects', () => {
  it('covers each spell/status; every sampled frame has ink and light and stays on palette', () => {
    const palette = new Set([...PALETTE_U32, 0]);
    for (const id of SPELLS) expect(EFFECTS[fxForSpell(id).impact]).toBeDefined();
    for (const id of STATUSES) expect(fxClip(fxForStatus(id).aura).loop).toBe(true);
    for (const id of Object.keys(EFFECTS) as FxId[]) {
      const f = fxFrame(id, 450, target)!;
      expect(f.lights[0]!.radius).toBeGreaterThan(0);
      const spr = f.billboards[0]!.sprite;
      expect(spr.buf.bounds()).toBeDefined();
      expect(spr.buf.data.every((c) => palette.has(c))).toBe(true);
    }
  });
  it('travels from the cast point to the impact point and ends; statuses loop', () => {
    const from = { x: 1, y: 3, z: 0.18 };
    expect(fxFrame('rime_shard', 0, target, { from })!.billboards[0]!.x).toBe(1);
    expect(fxFrame('rime_shard', 600, target, { from })!.billboards[0]!.x).toBeCloseTo(target.x);
    expect(fxFrame('rime_shard', 1200, target)).toBeNull();
    expect(fxFrame('burn', 300, target)!.billboards[0]!.sprite).toBe(fxFrame('burn', 1500, target)!.billboards[0]!.sprite);
    expect(playEffect('heal', { rank: 3 }, 75).billboards[0]!.y).toBe(3.5);
  });
  it('emits only at onset, and caches quantized afterimages without retaining expired frames', () => {
    expect(playEffect('slash', target, 0).particles.length).toBeGreaterThan(0);
    for (const t of [-1, 1, 500, 1200, 3000]) expect(playEffect('slash', target, t).particles).toEqual([]);
    const subject = { buf: new PixelBuffer(4, 8).clear(PAL.bone[4]!), ox: 2, oy: 8, pxPerUnit: 10 };
    const sample = (id: 'death' | 'dodge', t: number) => fxFrame(id, t, target, { subject })!.billboards[0]!.sprite;
    expect(sample('death', 240)).toBe(sample('death', 299));
    expect(sample('death', 240)).not.toBe(sample('death', 300));
    expect(sample('dodge', 200)).toBe(sample('dodge', 700));
  });
  it('emits deterministic blood or dry chips for gore-off', () => {
    const p = fxParticles('slash', target, { seed: 4 });
    expect(p).toEqual(fxParticles('slash', target, { seed: 4 }));
    expect(p.some((s) => s.kind === 'droplet')).toBe(true);
    expect(fxParticles('blunt', target, { gore: 'off' }).every((s) => !['mist', 'droplet'].includes(s.kind))).toBe(true);
  });
  it('scales peripheral auras to the viewport and leaves the centre available', () => {
    for (const [w, h] of [
      [640, 360],
      [480, 270],
    ] as const) {
      const b = new PixelBuffer(w, h).clear(PAL.stone[1]!);
      drawScreenFx(b, 'burn', 450, 1);
      expect(b.data.some((c) => c !== PAL.stone[1])).toBe(true);
      expect(b.get(w / 2, h / 2)).toBe(PAL.stone[1]);
      expect(b.data).toEqual(
        new PixelBuffer(w, h).clear(PAL.stone[1]!).blit(playEffect('burn', { screen: { w, h } }, 450).overlay!.buf, 0, 0)
          .data,
      );
    }
  });
  it('builds a continuous field for every area spell in halls on either axis', () => {
    for (const id of areaEffects)
      for (const [dx, dy] of [
        [1, 0],
        [0, -1],
      ] as const) {
        const f = fxAreaFrame(id, 500, [target, { x: 3.2 + 3 * dx, y: 1.5 + 3 * dy, z: 0.45 }]);
        expect(f).not.toBeNull();
        expect(f!.lights.length).toBeGreaterThan(0);
        expect(f!.points.length + f!.billboards.length).toBeGreaterThan(0);
      }
  });
});
