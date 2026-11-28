import { describe, expect, it } from 'vitest';
import { enterDungeon, newGame } from './index';
import { healthyOnEntry, measureExpeditions } from './expeditions';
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
