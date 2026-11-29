import { describe, expect, it } from 'vitest';
import type { CombatEvent } from '../../../sim/types';
import { fpActorToLegacy, fpBodyFromCombatant, fpBodyKey, fpBodyReduce, fpLegacyToActor, partOf, type FpBodyState } from './look';

const T = 'e1';

describe('fpBodyFromCombatant (pure sim → body state)', () => {
  it('maps part conditions and opens the vital parts by hp thresholds', () => {
    const b = fpBodyFromCombatant({
      parts: [
        { id: 'head', hp: 2, maxHp: 7, condition: 'ok' },
        { id: 'torso', hp: 3, maxHp: 20, condition: 'ok' },
        { id: 'armL', hp: 0, maxHp: 6, condition: 'severed' },
        { id: 'armR', hp: 0, maxHp: 6, condition: 'mangled' },
        { id: 'legL', hp: 6, maxHp: 6, condition: 'ok' },
        { id: 'tail', hp: 0, maxHp: 4, condition: 'severed' },
      ],
      statuses: [{ status: 'bleed', severity: 'heavy' }, { status: 'burn', stacks: 2 }],
      hp: 11,
      maxHp: 49,
    });
    expect(b.parts).toEqual({ torso: 'mangled', armL: 'severed', armR: 'mangled', tail: 'severed' });
    expect(b.jaw).toBe(true);
    expect(b.bleed).toBe(true);
    expect(b.burn).toBeGreaterThan(0.5);
    expect(b.hpFrac).toBeCloseTo(11 / 49);
  });

  it('a healthy combatant has an empty body state', () => {
    const b = fpBodyFromCombatant({ parts: [{ id: 'head', hp: 7, maxHp: 7, condition: 'ok' }, { id: 'torso', hp: 20, maxHp: 20, condition: 'ok' }] });
    expect(b).toEqual({ parts: {} });
  });
});

describe('fpBodyReduce (CombatEvent fold)', () => {
  const fold = (evs: CombatEvent[], b: FpBodyState = {}) => evs.reduce(fpBodyReduce, b);

  it('dismember: sever, decapitate, pulp, gib the trunk', () => {
    expect(partOf(fold([{ type: 'dismember', target: T, part: 'armR', role: 'arm', kind: 'sever', intensity: 2 }]), 'armR')).toBe('severed');
    const d = fold([{ type: 'dismember', target: T, part: 'head', role: 'head', kind: 'decapitate', intensity: 3 }]);
    expect(partOf(d, 'head')).toBe('severed');
    expect(d.pulped).toBeFalsy();
    expect(fold([{ type: 'dismember', target: T, part: 'head', role: 'head', kind: 'gib', intensity: 2 }]).pulped).toBe(true);
    expect(partOf(fold([{ type: 'dismember', target: T, part: 'torso', role: 'torso', kind: 'gib', intensity: 3 }]), 'torso')).toBe('mangled');
  });

  it('eye wounds fill the left eye, then the right; a lost eye stays lost', () => {
    const w = (wound: 'eyeLost' | 'eyeInjured'): CombatEvent => ({ type: 'wound', target: T, wound, part: 'head' });
    const a = fold([w('eyeInjured')]);
    expect(a.eyes).toEqual({ eyeL: 'injured' });
    const b = fold([w('eyeLost'), w('eyeInjured')]);
    expect(b.eyes).toEqual({ eyeL: 'lost', eyeR: 'injured' });
    expect(fold([{ type: 'wound', target: T, wound: 'eyeLost', eye: 'eyeR' }]).eyes).toEqual({ eyeR: 'lost' });
  });

  it('partDamaged thresholds and nothing grows back', () => {
    const b = fold([
      { type: 'partDamaged', target: T, part: 'torso', hp: 2, maxHp: 20, condition: 'ok', previous: 'ok' },
      { type: 'partDamaged', target: T, part: 'head', hp: 1, maxHp: 7, condition: 'ok', previous: 'ok' },
      { type: 'heal', target: T, amount: 10, hp: 30, source: 'skill' } as CombatEvent,
      { type: 'partDamaged', target: T, part: 'torso', hp: 18, maxHp: 20, condition: 'ok', previous: 'ok' },
    ]);
    expect(partOf(b, 'torso')).toBe('mangled');
    expect(b.jaw).toBe(true);
    const s = fold([
      { type: 'dismember', target: T, part: 'legL', role: 'leg', kind: 'sever', intensity: 2 },
      { type: 'partDamaged', target: T, part: 'legL', hp: 6, maxHp: 6, condition: 'ok', previous: 'severed' },
    ]);
    expect(partOf(s, 'legL')).toBe('severed');
  });

  it('statuses and fire', () => {
    const b = fold([
      { type: 'statusApplied', target: T, status: 'bleed', severity: 'light', duration: 3, stacks: 1 },
      { type: 'statusApplied', target: T, status: 'burn', duration: 3, stacks: 1 },
    ]);
    expect(b.bleed).toBe(true);
    expect(b.burn).toBeGreaterThan(0);
    const c = fold([{ type: 'statusExpired', target: T, status: 'bleed', by: 'time' }], b);
    expect(c.bleed).toBe(false);
    expect(fold([{ type: 'death', target: T, cause: 'burn', leavesCorpse: true }]).burn).toBe(1);
  });

  it('is pure: the input is never mutated, unrelated events return it unchanged', () => {
    const b: FpBodyState = { parts: { armL: 'mangled' }, eyes: { eyeL: 'injured' } };
    const snap = JSON.stringify(b);
    fold([
      { type: 'dismember', target: T, part: 'armR', role: 'arm', kind: 'sever', intensity: 2 },
      { type: 'wound', target: T, wound: 'eyeLost', part: 'head' },
    ], b);
    expect(JSON.stringify(b)).toBe(snap);
    const log: CombatEvent = { type: 'log', text: 'x', tone: 'info' };
    expect(fpBodyReduce(b, log)).toBe(b);
  });
});

describe('keys and legacy states', () => {
  it('fpBodyKey is stable and distinguishes states', () => {
    const a = fpBodyKey({ parts: { armL: 'severed', legR: 'mangled' }, bleed: true });
    const b = fpBodyKey({ parts: { legR: 'mangled', armL: 'severed' }, bleed: true });
    expect(a).toBe(b);
    expect(fpBodyKey({ parts: { armL: 'severed' } })).not.toBe(fpBodyKey({ parts: { armR: 'severed' } }));
    expect(fpBodyKey(undefined)).toBe('-');
  });

  it('legacy states round-trip', () => {
    for (const s of ['idle', 'hit', 'severed_arm', 'decapitated', 'eye_gouged', 'dead'] as const) {
      const { pose, body } = fpLegacyToActor(s);
      expect(fpActorToLegacy(pose, body)).toBe(s);
    }
  });
});
