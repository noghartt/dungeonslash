import { describe, expect, it } from 'vitest';
import { createRng, seedRng } from '../../core/rng';
import { AFFLICTIONS, NEGATIVE_TRAUMAS, POSITIVE_TRAUMAS, STRESS_MAX, VIRTUES } from '../../data/ids';
import { VIRTUE_DEFS } from '../../data/body';
import { calmMind, neutralComputedStats } from '../defaults';
import type { Mind } from '../types';
import {
  STRESS_AFTER_HEART_ATTACK,
  addStress,
  addTrauma,
  cureAffliction,
  heroVirtueChance,
  removeTrauma,
  stressAfterResist,
  validateMind,
  virtueChance,
} from './index';

const o = (stressResist = 0, vc = 25) => ({ stressResist, virtueChance: vc, reason: 'attack' as const });

describe('stress', () => {
  it('gains are reduced by stressResist, relief is not', () => {
    const mind = calmMind();
    expect(addStress(mind, 20, o(50), seedRng(1))).toMatchObject({ delta: 10, stress: 10, heartAttack: false });
    expect(addStress(mind, -4, o(50), seedRng(1))).toMatchObject({ delta: -4, stress: 6 });
    expect(addStress(mind, -100, o(), seedRng(1)).stress).toBe(0);
    expect(stressAfterResist(10, -50)).toBe(15);
    expect(stressAfterResist(10, 200)).toBe(1);
  });

  it('rolls one resolve test when crossing 100', () => {
    const mind = calmMind();
    addStress(mind, 95, o(), seedRng(3));
    const r = addStress(mind, 10, o(), seedRng(3));
    expect(r.resolve).toBeDefined();
    expect(r.resolve?.virtueChance).toBe(25);
    expect(!!mind.affliction !== !!mind.virtue).toBe(true);
    const again = addStress(mind, 10, o(), seedRng(4));
    expect(again.resolve).toBeUndefined();
  });

  it('virtue chance controls the outcome', () => {
    let virtues = 0;
    for (let seed = 1; seed <= 500; seed++) {
      const mind: Mind = { ...calmMind(), stress: 99 };
      const r = addStress(mind, 1, o(0, 40), seedRng(seed));
      if (r.resolve?.virtue) {
        virtues++;
        expect(VIRTUES).toContain(mind.virtue);
        expect(mind.stress).toBe(100 - VIRTUE_DEFS[r.resolve.virtue].stressHeal);
      } else {
        expect(AFFLICTIONS).toContain(mind.affliction);
        expect(mind.stress).toBe(100);
      }
    }
    expect(virtues / 500).toBeGreaterThan(0.33);
    expect(virtues / 500).toBeLessThan(0.47);
    const always: Mind = { ...calmMind(), stress: 99 };
    expect(addStress(always, 5, o(0, 100), seedRng(9)).resolve?.virtue).toBeDefined();
  });

  it('heart attack at 200, stress drops back', () => {
    const mind: Mind = { ...calmMind(), stress: 190, affliction: 'paranoid' };
    const r = addStress(mind, 30, o(), seedRng(1));
    expect(r.heartAttack).toBe(true);
    expect(r.stress).toBe(STRESS_AFTER_HEART_ATTACK);
    expect(mind.affliction).toBe('paranoid');
  });

  it('relief to 0 ends affliction or virtue', () => {
    const mind: Mind = { ...calmMind(), stress: 50, virtue: 'stalwart' };
    addStress(mind, -60, o(), seedRng(1));
    expect(mind.virtue).toBeNull();
  });

  it('virtueChance = 25 + 2·(WIL − 10), clamped 5..90; iron_will forces 100', () => {
    expect(virtueChance(10)).toBe(25);
    expect(virtueChance(20)).toBe(45);
    expect(virtueChance(0)).toBe(5);
    expect(virtueChance(100)).toBe(90);
    const s = neutralComputedStats();
    expect(heroVirtueChance(s)).toBe(25);
    s.rules.push('iron_will');
    expect(heroVirtueChance(s)).toBe(100);
  });

  it('cureAffliction', () => {
    const mind: Mind = { ...calmMind(), affliction: 'fearful' };
    expect(cureAffliction(mind).ok).toBe(true);
    expect(cureAffliction(mind)).toMatchObject({ ok: false, reason: 'invalid' });
  });

  it('fuzz: stress stays in 0..200 and the mind stays valid', () => {
    const rng = createRng('mind');
    const state = seedRng(5);
    const mind = calmMind();
    for (let i = 0; i < 5000; i++) {
      const r = addStress(mind, rng.int(-60, 80), o(rng.int(-50, 80), rng.int(0, 100)), state);
      expect(r.stress).toBe(mind.stress);
      expect(mind.stress).toBeGreaterThanOrEqual(0);
      expect(mind.stress).toBeLessThanOrEqual(STRESS_MAX);
      expect(validateMind(mind)).toEqual([]);
    }
  });
});

describe('traumas', () => {
  it('adds specific and random traumas without duplicates', () => {
    const mind = calmMind();
    const state = seedRng(2);
    expect(addTrauma(mind, 'tremors', state)).toBe('tremors');
    expect(addTrauma(mind, 'tremors', state)).toBeNull();
    for (let i = 0; i < NEGATIVE_TRAUMAS.length - 1; i++) expect(addTrauma(mind, 'randomNegative', state)).not.toBeNull();
    expect(addTrauma(mind, 'randomNegative', state)).toBeNull();
    expect([...mind.traumas].sort()).toEqual([...NEGATIVE_TRAUMAS].sort());
    const p = addTrauma(mind, 'randomPositive', state);
    expect(POSITIVE_TRAUMAS).toContain(p);
    expect(removeTrauma(mind, 'tremors').ok).toBe(true);
    expect(removeTrauma(mind, 'tremors')).toMatchObject({ ok: false, reason: 'not_found' });
    expect(validateMind(mind)).toEqual([]);
  });
});
