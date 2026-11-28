/**
 * The balance targets of the brief as assertions (bands are wider than docs/systems/combat.md states them, to
 * leave room for sampling error at a few hundred fights per cell; the bench prints the exact table):
 * depth-1 standard fights are won but cost something, elites are a coin weighted the hero's way, the first boss
 * is about even at level 4 with supplies, fights have the right length, every origin is viable, and tactics and
 * builds change the numbers.
 */
import { describe, expect, it } from 'vitest';
import { ORIGINS } from '../../data/ids';
import type { OriginId } from '../../data/ids';
import { defaultTactics } from '../../data/skills';
import { TIER_ROWS, TIER_TARGETS, challenger, deepTable, encounterPicker, measure, starter, tablePicker } from './balance';
import type { FightStats } from './balance';

const FIGHTS = 300;
const cell = (origin: OriginId, kind: 'fresh' | 'row' | 'elite' | 'boss', fights = FIGHTS): FightStats => {
  switch (kind) {
    case 'fresh':
      return measure(starter(origin), tablePicker('ossuary', 1, 'combat'), { fights, seed: 101 });
    case 'row':
      return measure(starter(origin), tablePicker('ossuary', 1, 'combat'), { fights, seed: 102, gauntlet: 3 });
    case 'elite':
      return measure(starter(origin), tablePicker('ossuary', 1, 'elite'), { fights, seed: 103 });
    default:
      return measure(challenger(origin), tablePicker('ossuary', 1, 'boss'), { fights, seed: 104, context: { roomType: 'boss', canFlee: false } });
  }
};

describe('balance targets (Ossuary, level 1)', () => {
  it('standard fights: won nearly always when fresh, ≈90% as the third in a row, and they cost something', () => {
    for (const origin of ORIGINS) {
      const fresh = cell(origin, 'fresh');
      expect(fresh.win, `${origin} fresh`).toBeGreaterThanOrEqual(0.93);
      expect(fresh.turns, `${origin} fresh actions`).toBeGreaterThan(6);
      expect(fresh.turns, `${origin} fresh actions`).toBeLessThan(16);
      expect(fresh.hpLostPct, `${origin} attrition`).toBeGreaterThan(8);
      expect(fresh.hpLostPct, `${origin} attrition`).toBeLessThan(32);
      expect(fresh.stress, `${origin} stress`).toBeGreaterThan(1.5);
      expect(fresh.stalemates).toBe(0);
      const row = cell(origin, 'row');
      expect(row.win, `${origin} in a row`).toBeGreaterThan(0.8);
      expect(row.win, `${origin} in a row`).toBeLessThan(0.99);
      expect(row.wounds, `${origin} wounds`).toBeGreaterThan(0.08);
      expect(row.itemsUsed, `${origin} consumables`).toBeGreaterThan(0.02);
    }
  }, 60_000);

  it('elites ≈ 65–75% and the first boss ≈ 50–60% at level 4 with supplies; every origin is viable', () => {
    let elite = 0;
    let boss = 0;
    for (const origin of ORIGINS) {
      const e = cell(origin, 'elite');
      const b = cell(origin, 'boss');
      expect(e.win, `${origin} elite`).toBeGreaterThan(0.48);
      expect(e.win, `${origin} elite`).toBeLessThan(0.9);
      expect(b.win, `${origin} boss`).toBeGreaterThan(0.33);
      expect(b.win, `${origin} boss`).toBeLessThan(0.85);
      expect(e.stalemates + b.stalemates).toBe(0);
      expect(b.turns, `${origin} boss actions`).toBeGreaterThan(15);
      expect(b.turns, `${origin} boss actions`).toBeLessThan(48);
      elite += e.win / ORIGINS.length;
      boss += b.win / ORIGINS.length;
    }
    expect(elite).toBeGreaterThan(0.6);
    expect(elite).toBeLessThan(0.8);
    expect(boss).toBeGreaterThan(0.47);
    expect(boss).toBeLessThan(0.66);
  }, 60_000);
});

describe('every level of both dungeons at its intended tier (balance pass 2)', () => {
  it('standard ≈ 85–95%, elite ≈ 60–75%, boss ≈ 45–65% (the Cathedral\'s third level 20 points lower), and no origin is left behind', () => {
    const rows = deepTable(120);
    const scenarios = [...new Set(rows.map((r) => r.scenario))];
    expect(scenarios).toHaveLength(TIER_ROWS.reduce((n, r) => n + r.kinds.length, 0));
    for (const scenario of scenarios) {
      const cells = rows.filter((r) => r.scenario === scenario);
      const kind = (['combat', 'elite', 'boss'] as const).find((k) => scenario.includes(` ${k},`))!;
      const under = scenario.includes('one tier under') ? 20 : 0;
      const mean = (cells.reduce((n, c) => n + c.stats.win, 0) / cells.length) * 100;
      // The targets with room for sampling error at 120 fights a cell and for the next tuning step.
      const slack = kind === 'combat' ? 6 : 10;
      expect(mean, `${scenario} mean`).toBeGreaterThan(TIER_TARGETS[kind][0] - under - slack);
      expect(mean, `${scenario} mean`).toBeLessThan(Math.min(100.01, TIER_TARGETS[kind][1] - under + slack));
      for (const c of cells) {
        // Nobody is shut out, nobody walks through: within 30 points of the mean (the aim is 15; see the doc).
        expect(c.stats.win * 100, `${scenario} ${c.origin}`).toBeGreaterThan(mean - 32);
        expect(c.stats.win * 100, `${scenario} ${c.origin}`).toBeLessThan(mean + 32);
        expect(c.stats.stalemates, `${scenario} ${c.origin} stalemates`).toBe(0);
      }
      const turns = cells.reduce((n, c) => n + c.stats.turns, 0) / cells.length;
      if (kind === 'combat') expect(turns, `${scenario} actions`).toBeLessThan(30);
      if (kind === 'boss') expect(turns, `${scenario} actions`).toBeLessThan(45);
    }
  }, 120_000);
});

describe('choices matter', () => {
  it('tactics: the templar answering the boss with a riposte wins far more often than one who only swings', () => {
    const base = defaultTactics('templar');
    const noStance = base.filter((r) => !(r.do.kind === 'skill' && r.do.skillId === 'riposte_stance'));
    const first = base.findIndex((r) => r.do.kind === 'skill');
    const turtle = [...base.slice(0, first), { id: 'turtle', enabled: true, when: [{ kind: 'selfStatus' as const, status: 'guard' as const, present: false }], do: { kind: 'skill' as const, skillId: 'brace' as const } }, ...base.slice(first)];
    const boss = encounterPicker('boss_bone_warden', 1);
    const opts = { fights: 400, seed: 7, context: { canFlee: false } };
    const withStance = measure(challenger('templar'), boss, opts).win;
    const without = measure(challenger('templar', { tactics: noStance }), boss, opts).win;
    const turtled = measure(challenger('templar', { tactics: turtle }), boss, opts).win;
    expect(withStance - without).toBeGreaterThan(0.12);
    expect(withStance - turtled).toBeGreaterThan(0.1);
  }, 60_000);

  it('tactics: a gravedigger who digs in against the boss and the elite beats one who only swings', () => {
    const noDig = defaultTactics('gravedigger').filter((r) => !(r.do.kind === 'skill' && r.do.skillId === 'dig_in'));
    const opts = { fights: 400, seed: 7, context: { canFlee: false } };
    const boss = encounterPicker('boss_bone_warden', 1);
    expect(measure(challenger('gravedigger'), boss, opts).win - measure(challenger('gravedigger', { tactics: noDig }), boss, opts).win).toBeGreaterThan(0.1);
    const knight = encounterPicker('oss_grave_knight', 1);
    expect(measure(starter('gravedigger'), knight, opts).win - measure(starter('gravedigger', { tactics: noDig }), knight, opts).win).toBeGreaterThan(0.06);
  }, 60_000);

  it('tactics: an occultist told to read the scrolls ends fights sooner and less hurt than one who only stabs', () => {
    const stabOnly = defaultTactics('occultist').filter((r) => r.do.kind !== 'spell');
    const pick = tablePicker('ossuary', 1, 'combat');
    const reader = measure(starter('occultist'), pick, { fights: 400, seed: 11 });
    const stabber = measure(starter('occultist', { tactics: stabOnly }), pick, { fights: 400, seed: 11 });
    expect(stabber.turns).toBeGreaterThan(reader.turns * 1.4);
    expect(stabber.hpLostPct).toBeGreaterThan(reader.hpLostPct * 1.3);
    expect(reader.win).toBeGreaterThan(stabber.win);
  }, 60_000);

  it('builds: armour, a level, a full belt and the right weapon each move the win rate', () => {
    const knight = encounterPicker('oss_grave_knight', 1);
    const armoured = measure(starter('templar'), knight, { fights: 400, seed: 21 }).win;
    const naked = measure(starter('templar', { equip: { chest: null, head: null, offHand: null } }), knight, { fights: 400, seed: 21 }).win;
    expect(armoured - naked).toBeGreaterThan(0.1);

    const boss = encounterPicker('boss_bone_warden', 1);
    const prepared = measure(challenger('gravedigger'), boss, { fights: 400, seed: 22, context: { canFlee: false } }).win;
    const green = measure(starter('gravedigger'), boss, { fights: 400, seed: 22, context: { canFlee: false } }).win;
    expect(prepared - green).toBeGreaterThan(0.06);

    // The shovel was made for the dead: against the cult's living it is just a shovel.
    const dead = measure(starter('gravedigger'), encounterPicker('oss_two_soldiers', 1), { fights: 300, seed: 23 });
    const living = measure(starter('gravedigger'), encounterPicker('cat_two_cultists', 1), { fights: 300, seed: 23 });
    expect(living.turns).toBeGreaterThan(dead.turns * 1.25);

    // A hunter out of bullets is half a hunter.
    const loaded = measure(starter('hunter'), knight, { fights: 400, seed: 24 }).win;
    const empty = measure(starter('hunter', { unbelt: ['quicksilver_bullets'] }), knight, { fights: 400, seed: 24 }).win;
    expect(loaded - empty).toBeGreaterThan(0.1);
  }, 60_000);

  it('the dark is harder: the same fights at light 0 cost more', () => {
    const pick = tablePicker('ossuary', 1, 'combat');
    const lit = measure(starter('templar'), pick, { fights: 400, seed: 31, context: { light: 100 } });
    const dark = measure(starter('templar'), pick, { fights: 400, seed: 31, context: { light: 0 } });
    expect(dark.hpLostPct).toBeGreaterThan(lit.hpLostPct * 1.15);
    expect(dark.stress).toBeGreaterThan(lit.stress + 5);
    expect(dark.win).toBeLessThan(lit.win);
  }, 60_000);

  it('deeper is harder: level scaling bites', () => {
    const hero = challenger('templar');
    const d1 = measure(hero, tablePicker('ossuary', 1, 'combat'), { fights: 300, seed: 41 });
    const d3 = measure(hero, tablePicker('ossuary', 3, 'combat'), { fights: 300, seed: 41 });
    expect(d3.win).toBeLessThan(d1.win - 0.2);
  }, 60_000);
});
