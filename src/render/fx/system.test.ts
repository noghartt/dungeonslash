import { describe, expect, it } from 'vitest';
import { SPELLS, STATUSES } from '../../data/ids';
import type { CombatEvent } from '../../sim/types';
import { PixelBuffer } from '../pixel/buffer';
import { FxSystem, fxForCombatEvent, lightingPreset, playFx, spells } from './index';
const anchor = { x: 60, y: 50, sx: 15, sy: 70, dir: 1, feet: 100, height: 70 } as const;
function frame(f: FxSystem) {
  let g = new PixelBuffer(145, 120);
  f.drawBack(g);
  f.drawFront(g);
  f.drawGlow(g);
  return g;
}
describe('combat presentation contract', () => {
  it('every scroll has a dispatchable family; status application and expiry round trip', () => {
    const f = new FxSystem();
    for (const spellId of SPELLS) {
      const e: CombatEvent = {
        type: 'spellCast',
        actor: 'hunter',
        targets: ['rat'],
        spellId,
        form: 'scroll',
        itemId: '1',
        slot: 0,
        anim: 'cast',
      };
      expect(spells[spellId]).toHaveLength(2);
      const [d] = fxForCombatEvent(e);
      expect(d?.target).toBe('rat');
      playFx(f, d!, anchor);
    }
    for (const status of STATUSES) {
      const ds = fxForCombatEvent({ type: 'statusApplied', target: 'rat', status, duration: 2, stacks: 1 });
      ds.forEach((d) => playFx(f, d, anchor));
      expect(frame(f).bounds()).toBeDefined();
      fxForCombatEvent({ type: 'statusExpired', by: 'time', target: 'rat', status }).forEach((d) =>
        playFx(f, d, anchor),
      );
    }
  });
  it('dismember retains source, target joint and blood kind without mutating its event', () => {
    const event = Object.freeze({
      type: 'dismember',
      actor: 'a',
      target: 'b',
      role: 'head',
      part: 'head',
      kind: 'decapitate',
      intensity: 3,
    } as const);
    expect(fxForCombatEvent(event, { fluid: () => 'undead' })).toEqual([
      { op: 'gore', actor: 'a', target: 'b', part: 'head', kind: 'decapitate', intensity: 3, fluid: 'undead' },
    ]);
    expect(fxForCombatEvent({ type: 'light', light: 20, delta: -2 })).toEqual([]);
  });
  it('seed and elapsed time, not cadence or draw count, determine pixels', () => {
    const a = new FxSystem({ seed: 123, floorY: 85 }),
      b = new FxSystem({ seed: 123, floorY: 85 });
    for (const f of [a, b]) f.fountain(40, 72, 'fresh');
    a.update(330);
    for (let j = 0; j < 22; j++) {
      b.update(15);
      frame(b);
    }
    expect(frame(a).data).toEqual(frame(b).data);
  });
  it('bounded particles settle into bounded permanent floor stains', () => {
    const f = new FxSystem({ capacity: 32, decalCap: 7, floorY: 85 });
    f.spray(40, 55, 0, 'fresh', 4);
    expect(f.particleCount).toBe(32);
    f.update(3200);
    expect(f.particleCount).toBe(0);
    expect(f.decals.count).toBeGreaterThan(7);
    f.mark('footprint', 11, 40);
    const oldMark = frame(f).crop(4, 36, 16, 8);
    for (let i = 0; i < 20; i++) f.mark('pool', 100, 100);
    expect(f.decals.growing).toBe(7);
    f.update(900);
    expect(frame(f).crop(4, 36, 16, 8).data).toEqual(oldMark.data);
    expect(oldMark.bounds()).toBeDefined();
    const g = frame(f);
    f.update(2000);
    expect(frame(f).data).toEqual(g.data);
  });
  it('settings suppress decals/gibs and camera displacement, not the sever event', () => {
    const f = new FxSystem({ gore: 'off', screenShake: 0 });
    f.impact('block', 33, 50, 1, true);
    expect(f.timeScale).toBe(0);
    expect(f.shake.x || f.shake.y).toBeFalsy();
    let detached = false;
    playFx(
      f,
      { op: 'gore', kind: 'decapitate', target: 'rat', intensity: 3, fluid: 'fresh' },
      {
        ...anchor,
        detach: () => {
          detached = true;
          return undefined;
        },
      },
    );
    f.update(2300);
    expect(detached).toBe(true);
    expect(f.timeScale).toBe(1);
    expect(f.decals.count).toBe(0);
    expect(lightingPreset('pitch_black').heroRadius).toBe(0);
  });
  it('masked stamps never stain protected props', () => {
    const mask = new Uint8Array(145 * 120),
      f = new FxSystem({ width: 145, height: 120, masks: { floorMask: mask, wallMask: mask } });
    f.mark('splat', 60, 60);
    expect(frame(f).bounds()).toBeUndefined();
    mask.fill(1);
    expect(frame(f).bounds()).toBeUndefined(); // Occlusion was checked at bake, not on redraw.
    f.mark('splat', 60, 60);
    expect(frame(f).bounds()).toBeDefined();
  });
});
