import { describe, expect, it } from 'vitest';
import { seedRng } from '../../core/rng';
import { emptyGameState } from '../defaults';
import { enterRoom } from '../inventory/testkit';
import type { GameState } from '../types';
import {
  allocateNodeIn,
  allocatePathIn,
  buildAccess,
  canAllocateIn,
  canRefundIn,
  computeStats,
  createHero,
  refundNodeIn,
  runStatContext,
} from './index';

function game(): GameState {
  const state = emptyGameState(5);
  state.hero = createHero({ name: 'T', origin: 'templar' }, { rng: seedRng(5), ids: state.ids });
  state.hero.skillPoints = 10;
  return state;
}

describe('state-level tree actions (#628 bug 3)', () => {
  it('are refused with in_combat during a fight and leave the state untouched', () => {
    const state = game();
    expect(allocateNodeIn(state, 'ring_0').ok).toBe(true);
    enterRoom(state, { type: 'combat', phase: 'combat', loot: false });
    const before = structuredClone(state);
    expect(buildAccess(state)).toMatchObject({ ok: false, reason: 'in_combat' });
    expect(canAllocateIn(state, 'ring_1')).toMatchObject({ ok: false, reason: 'in_combat' });
    expect(allocateNodeIn(state, 'ring_1')).toMatchObject({ ok: false, reason: 'in_combat' });
    expect(allocatePathIn(state, 'n_spoke_1')).toMatchObject({ ok: false, reason: 'in_combat' });
    expect(canRefundIn(state, 'ring_0')).toMatchObject({ ok: false, reason: 'in_combat' });
    expect(refundNodeIn(state, 'ring_0')).toMatchObject({ ok: false, reason: 'in_combat' });
    expect(state).toEqual(before);
  });

  it('work in the village and in a room outside a fight, with the run context', () => {
    const state = game();
    expect(runStatContext(state)).toBeUndefined();
    expect(allocateNodeIn(state, 'ring_0').ok).toBe(true);
    const run = enterRoom(state, { type: 'treasure', phase: 'loot' });
    run.buffs = [{ id: 'b', name: 'Boon', positive: true, bonus: { modifiers: [{ target: 'maxHp', kind: 'increased', value: 50 }] } }];
    expect(runStatContext(state)).toEqual({ light: 80, buffs: run.buffs });
    const hero = state.hero!;
    const buffedMax = computeStats(hero, runStatContext(state)).stats.maxHp;
    // full buffed HP survives an in-run allocation (no clamp to the village maximum)
    hero.body.parts.torso.hp = Math.round(buffedMax * 0.36);
    const torso = hero.body.parts.torso.hp;
    expect(allocateNodeIn(state, 'ring_1').ok).toBe(true);
    expect(hero.body.parts.torso.hp).toBe(torso);
    expect(canRefundIn(state, 'ring_1').ok).toBe(true);
    expect(refundNodeIn(state, 'ring_1').ok).toBe(true);
    expect(allocatePathIn(state, 'n_spoke_1').ok).toBe(true);
  });

  it('refuse without a hero', () => {
    expect(allocateNodeIn(emptyGameState(1), 'ring_0')).toMatchObject({ ok: false, reason: 'invalid' });
  });
});
