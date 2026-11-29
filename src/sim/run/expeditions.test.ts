import { describe, expect, it } from 'vitest';
import { enterDungeon, newGame } from './index';
import { classifyDeath, healthyOnEntry, isUnderLevelled, measureExpeditions } from './expeditions';
import { statsOf } from './hero';
import { partMaxHp } from '../body';

describe('healthy on entry (#914)', () => {
  const fresh = () => {
    const s = newGame({ seed: 5, origin: 'templar' });
    if (!enterDungeon(s, 'ossuary').ok) throw new Error('enter');
    return s;
  };
  it('a fresh hero is healthy; a hurt torso or head, a mangled leg, starvation or the dark are not', () => {
    expect(healthyOnEntry(fresh())).toBe(true);
    const torso = fresh();
    torso.hero!.body.parts.torso.hp = Math.floor(partMaxHp(statsOf(torso).stats.maxHp, 'torso') * 0.4);
    expect(healthyOnEntry(torso)).toBe(false);
    const leg = fresh();
    leg.hero!.body.parts.legL.condition = 'mangled';
    expect(healthyOnEntry(leg)).toBe(false);
    const dark = fresh();
    dark.run!.light = 10;
    expect(healthyOnEntry(dark)).toBe(false);
    const hungry = fresh();
    hungry.run!.hunger.starving = true;
    expect(healthyOnEntry(hungry)).toBe(false);
  });

  it('every death gets exactly one class and the records add up', () => {
    const runs: { deathClass: string | null; outcome: string }[] = [];
    const s = measureExpeditions({ seeds: 12, scenario: 'first', onRun: (r) => runs.push(r) });
    expect(runs.length).toBe(12);
    expect(Object.values(s.deathClasses).reduce((a, b) => a + b, 0)).toBe(s.deaths);
    expect(runs.filter((r) => r.outcome === 'dead').every((r) => r.deathClass !== null)).toBe(true);
  }, 60_000);
});

describe('classifyDeath (rev-sim #963, #958)', () => {
  const base = { action: 'advanceCombat', room: 'combat' as const, healthyAtEntry: true, heroLevel: 5, tunedLevel: 4 };
  it('a death on the move itself is a hazard whatever the room or health', () => {
    for (const room of ['boss', 'elite', 'combat', 'event', 'trap'] as const) {
      for (const healthyAtEntry of [true, false]) expect(classifyDeath({ ...base, action: 'moveTo', room, healthyAtEntry })).toBe('hazard');
    }
    expect(classifyDeath({ ...base, room: 'map' })).toBe('hazard');
  });
  it('boss and elite rooms take precedence over health', () => {
    expect(classifyDeath({ ...base, room: 'elite', healthyAtEntry: false })).toBe('elite');
    expect(classifyDeath({ ...base, room: 'boss', healthyAtEntry: false })).toBe('boss');
  });
  it('a standard fight: healthy at entry (vitals before the move) or greed; under-levelled is informational only (#996)', () => {
    expect(classifyDeath(base)).toBe('healthy');
    expect(classifyDeath({ ...base, healthyAtEntry: false })).toBe('greed');
    // judged on all healthy-standard deaths: under-levelled ones stay `healthy`
    expect(classifyDeath({ ...base, heroLevel: 5, tunedLevel: 8 })).toBe('healthy');
    expect(isUnderLevelled({ ...base, heroLevel: 5, tunedLevel: 8 })).toBe(true);
    expect(isUnderLevelled({ ...base, heroLevel: 6, tunedLevel: 8 })).toBe(false);
    expect(isUnderLevelled({ ...base, tunedLevel: undefined })).toBe(false);
    // at the fatal depth, whatever the room or class (rev-sim #1007)
    expect(isUnderLevelled({ ...base, room: 'elite', heroLevel: 1, tunedLevel: 8 })).toBe(true);
    expect(isUnderLevelled({ ...base, room: 'boss', action: 'moveTo', heroLevel: 5, tunedLevel: 8 })).toBe(true);
  });
  it('another room: greed when walked into unhealthy, else hazard', () => {
    expect(classifyDeath({ ...base, action: 'resolveRoom', room: 'event', healthyAtEntry: false })).toBe('greed');
    expect(classifyDeath({ ...base, action: 'resolveRoom', room: 'event' })).toBe('hazard');
  });
});
