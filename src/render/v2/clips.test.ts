import { describe, expect, it } from 'vitest';
import { V2_DODGE_MS, V2_FLINCH_MS, V2_SINK_MS, lightOn, poseClip, poseFrame, poseTiming } from './clips';
import type { V2ActorDef } from './types';

const base: V2ActorDef = {
  id: 'x',
  heightUnits: 1,
  ranks: [],
  clips: { idle: { row: 0, frames: 6, fps: 8, loop: true }, attack: { row: 1, frames: 8, fps: 10, loop: false, impactFrame: 4 } },
  lights: [],
};
const full: V2ActorDef = { ...base, clips: { ...base.clips, hit: { row: 2, frames: 3, fps: 10, loop: false }, dying: { row: 3, frames: 8, fps: 10, loop: false }, cast: { row: 4, frames: 5, fps: 10, loop: false }, block: { row: 5, frames: 2, fps: 4, loop: false }, dodge: { row: 6, frames: 4, fps: 10, loop: false } } };

describe('v2 actor clips', () => {
  it('times the rows the pack has by their own fps and impact frame', () => {
    expect(poseTiming(base, 'idle')).toEqual({ ms: 750, impactMs: 0, frames: 6, loop: true });
    expect(poseTiming(base, 'attack')).toEqual({ ms: 800, impactMs: 400, frames: 8, loop: false });
    expect(poseTiming(full, 'hit')).toEqual({ ms: 300, impactMs: 0, frames: 3, loop: false });
    expect(poseTiming(full, 'dying')).toEqual({ ms: 800, impactMs: 0, frames: 8, loop: false });
    // a block is held: it loops whatever its row says
    expect(poseTiming(full, 'block').loop).toBe(true);
    expect(poseTiming(full, 'dead').loop).toBe(true);
  });

  it('a strike without a marked frame lands in the middle of its row', () => {
    const def: V2ActorDef = { ...base, clips: { ...base.clips, attack: { row: 1, frames: 8, fps: 10, loop: false } } };
    expect(poseTiming(def, 'attack').impactMs).toBe(400);
  });

  it('falls back inside v2: cast → attack, block → idle, the rest are made up on the idle cel', () => {
    expect(poseClip(base, 'cast')?.name).toBe('attack');
    expect(poseClip(base, 'block')?.name).toBe('idle');
    expect(poseClip(base, 'hit')).toBeNull();
    expect(poseClip(base, 'dodge')).toBeNull();
    expect(poseClip(base, 'dying')).toBeNull();
    expect(poseTiming(base, 'cast')).toEqual(poseTiming(base, 'attack'));
    expect(poseTiming(base, 'hit').ms).toBe(V2_FLINCH_MS);
    expect(poseTiming(base, 'dodge').ms).toBe(V2_DODGE_MS);
    expect(poseTiming(base, 'dying').ms).toBe(V2_SINK_MS);
  });

  it('picks the frame: loops wrap, one-shots hold their last frame', () => {
    expect(poseFrame(base, 'idle', 0)).toEqual({ clip: 'idle', frame: 0, shift: 0, sink: 0 });
    expect(poseFrame(base, 'idle', 125 * 7).frame).toBe(1);
    expect(poseFrame(base, 'attack', 450).frame).toBe(4);
    expect(poseFrame(base, 'attack', 99999).frame).toBe(7);
    expect(poseFrame(base, 'attack', -5).frame).toBe(0);
    expect(poseFrame(full, 'dead', 0)).toEqual({ clip: 'dying', frame: 7, shift: 0, sink: 0 });
  });

  it('a hit without a row flinches on the idle cel and comes home; a death without one sinks and stays down', () => {
    expect(poseFrame(base, 'hit', 0)).toMatchObject({ clip: 'idle', frame: 0, sink: 0 });
    expect(poseFrame(base, 'hit', 0).shift).toBeGreaterThan(0);
    expect(poseFrame(base, 'hit', V2_FLINCH_MS).shift).toBe(0);
    const sinks = [0, 200, 400, 600, 2000].map((t) => poseFrame(base, 'dying', t).sink);
    expect(sinks).toEqual([...sinks].sort((a, b) => a - b));
    expect(sinks[0]).toBeGreaterThan(0);
    expect(sinks[4]).toBe(1);
    expect(poseFrame(base, 'dead', 0).sink).toBe(1);
    expect(poseFrame(base, 'dodge', 100).shift).toBeGreaterThan(0);
    expect(poseFrame(base, 'dodge', V2_DODGE_MS).shift).toBe(0);
  });

  it('uses the optional wounded / headless rows only when the pack has them', () => {
    const hurt: V2ActorDef = { ...full, clips: { ...full.clips, idle_wounded: { row: 7, frames: 4, fps: 6, loop: true }, dying_headless: { row: 8, frames: 6, fps: 10, loop: false } } };
    expect(poseClip(hurt, 'idle', { wounded: true })?.name).toBe('idle_wounded');
    expect(poseClip(hurt, 'idle', {})?.name).toBe('idle');
    expect(poseClip(full, 'idle', { wounded: true })?.name).toBe('idle');
    expect(poseClip(hurt, 'dying', { headless: true })?.name).toBe('dying_headless');
    expect(poseFrame(hurt, 'dead', 0, { headless: true })).toMatchObject({ clip: 'dying_headless', frame: 5 });
  });

  it('lights burn on all frames or on one', () => {
    expect(lightOn('all', 3)).toBe(true);
    expect(lightOn(2, 2)).toBe(true);
    expect(lightOn(2, 3)).toBe(false);
  });
});
