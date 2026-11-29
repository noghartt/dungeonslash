import { describe, expect, it } from 'vitest';
import { createBot, enterDungeon, newGame, playExpedition } from './index';
import { ABBEY_SUPPLIES, EXPEDITION_SCENARIOS, classifyDeath, healthyOnEntry, isUnderLevelled, makeAbbeyVeteran, measureExpeditions, type ExpeditionRun } from './expeditions';
import { checkInvariants } from './invariants';
import { tunedLevel } from '../combat';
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

describe('the Drowned Abbey as an expedition (ADR 0029)', () => {
  it('the abbey scenario plays whole expeditions in the abbey, at its tuned level, without a stuck run', () => {
    const runs: ExpeditionRun[] = [];
    const s = measureExpeditions({ seeds: 16, scenario: 'abbey', onRun: (r) => runs.push(r) });
    expect(EXPEDITION_SCENARIOS).toContain('abbey');
    expect(s.n).toBe(16);
    expect(s.stuck).toBe(0);
    expect(s.deaths + Math.round(s.survived * s.n)).toBe(16);
    expect(Object.values(s.deathClasses).reduce((a, b) => a + b, 0)).toBe(s.deaths);
    // nobody is under-levelled here: the proxy is the hero the first level is tuned for
    expect(s.underLevelledDeaths).toBe(0);
    expect(runs.every((r) => r.rooms > 0)).toBe(true);
    // the same seeds give the same expeditions
    expect(JSON.stringify(measureExpeditions({ seeds: 4, scenario: 'abbey' }))).toBe(JSON.stringify(measureExpeditions({ seeds: 4, scenario: 'abbey' })));
  }, 120_000);

  it('every step of an abbey expedition keeps the invariants (flooded rooms, drowning, the eel, the Abbess)', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const state = newGame({ seed, origin: (['templar', 'hunter', 'occultist', 'gravedigger'] as const)[seed % 4]!, name: `Abbey ${seed}` });
      makeAbbeyVeteran(state, seed);
      const bot = createBot(seed * 31 + 7, { maxDepth: 3, dungeon: 'drowned_abbey', supplies: ABBEY_SUPPLIES, bossMinHpPct: 30, extractBelowHpPct: 20, fleeBelowHpPct: 10 });
      const r = playExpedition(state, bot, {
        maxSteps: 8000,
        onStep: (step, s) => {
          const problems = checkInvariants(s);
          if (problems.length > 0) throw new Error(`seed ${seed} step ${bot.steps} ${step.action}: ${problems.slice(0, 4).join(' | ')}`);
        },
      });
      expect(r.outcome, `seed ${seed}`).not.toBe('stuck');
      expect(state.lastRun?.dungeon).toBe('drowned_abbey');
    }
  }, 120_000);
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

describe('the tuned level is sim/combat\'s (#958, #1117)', () => {
  it('a level-5 hero at the Ossuary\'s depth 2 is under-levelled, a level-6 one is not; depth 1 rooms never are', () => {
    const t2 = tunedLevel('ossuary', 2);
    expect(isUnderLevelled({ action: 'advanceCombat', room: 'combat', healthyAtEntry: true, heroLevel: t2 - 3, tunedLevel: t2 })).toBe(true);
    expect(isUnderLevelled({ action: 'advanceCombat', room: 'combat', healthyAtEntry: true, heroLevel: t2 - 2, tunedLevel: t2 })).toBe(false);
    expect(isUnderLevelled({ action: 'advanceCombat', room: 'combat', healthyAtEntry: true, heroLevel: 1, tunedLevel: tunedLevel('ossuary', 1) })).toBe(false);
  });

  it('measureExpeditions uses it by default: veterans dying at depth 2 at level 5 are counted', () => {
    const s = measureExpeditions({ seeds: 60, scenario: 'veteran' });
    expect(s.underLevelledDeaths).toBeGreaterThan(0);
    expect(s.underLevelledDeaths).toBeLessThanOrEqual(s.deaths);
  }, 120_000);
});
