/**
 * The balance targets of the brief as assertions (bands are wider than docs/systems/combat.md states them, to
 * leave room for sampling error at a few hundred fights per cell; the bench prints the exact table):
 * depth-1 standard fights are won but cost something, elites are a coin weighted the hero's way, the first boss
 * is about even at level 4 with supplies, fights have the right length, every origin is viable, and tactics and
 * builds change the numbers.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { ORIGINS } from '../../data/ids';
import type { OriginId, SpellId } from '../../data/ids';
import { defaultTactics, getSkill } from '../../data/skills';
import { getSpell } from '../../data/spells';
import { partMaxHp } from '../body';
import { baseOf } from '../items';
import { computeStats } from '../stats';
import { availableSkills, simulateFight, tunedLevel } from './index';
import { beltCount, makeHero } from './testkit';
import { KNOWN_MISSES, TIER_FIGHTS, TIER_ROWS, challenger, deepTable, encounterPicker, fieldCare, limbCliffTable, measure, starter, tablePicker, tierMisses } from './balance';
import type { BalanceRow, FightStats } from './balance';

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
      // The waiver for room one (#801) ends here: from the third fight on, no origin is at 100%.
      expect(row.win, `${origin} in a row`).toBeLessThan(0.995);
      expect(row.wounds, `${origin} wounds`).toBeGreaterThan(0.08);
      // (The occultist mends with the Rite before she touches the belt.)
      expect(row.itemsUsed, `${origin} consumables`).toBeGreaterThan(origin === 'occultist' ? 0.003 : 0.02);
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

describe('every level of both dungeons at its intended tier (balance pass 2, #338)', () => {
  // One reference run for both tests: the same rows the doc table and the bench print.
  let rows: BalanceRow[] = [];
  beforeAll(() => {
    rows = deepTable(TIER_FIGHTS);
  }, 180_000);

  it('the tiers of the table are the tuned levels of the depths (`tunedLevel`, ruling #958)', () => {
    const level = { starter: 1, l4: 4, l8: 8, l12: 12, l16: 16 } as const;
    for (const row of TIER_ROWS) {
      for (const kind of row.kinds) {
        const tuned = tunedLevel(row.dungeon, row.depth, kind === 'boss' ? 'boss' : 'rooms');
        // An `under` row is fought one tier (four levels) below what the depth is tuned for.
        expect(`${row.dungeon} L${row.depth} ${kind}: ${level[row.tier] + (row.under ? 4 : 0)}`).toBe(`${row.dungeon} L${row.depth} ${kind}: ${tuned}`);
      }
    }
    expect([1, 2, 3, 4, 5].map((d) => tunedLevel('ossuary', d))).toEqual([1, 8, 12, 16, 20]);
    expect([1, 2, 3, 4].map((d) => tunedLevel('crimson_cathedral', d))).toEqual([8, 12, 16, 20]);
    expect([1, 2, 3, 4].map((d) => tunedLevel('drowned_abbey', d))).toEqual([12, 16, 20, 24]);
    expect(tunedLevel('ossuary', 1, 'boss')).toBe(4);
    expect(tunedLevel('ossuary', 99)).toBe(60);
  });

  it('the strict targets: every miss is a documented one, and every documented miss still misses', () => {
    // Means in band (standard 85–95%, elite 60–75%, boss 45–65%; 20 points lower one tier under-levelled), no
    // cell never lost or never won, standard fights 8–20 actions, bosses ≤ 35, every origin within 15 points of
    // its cell's mean. Nothing is rounded away: `tierMisses` lists what misses, `KNOWN_MISSES` what is known and
    // explained in docs/systems/combat.md §9. A new miss fails here; so does a fixed one still on the list.
    expect([...new Set(rows.map((r) => r.scenario))]).toHaveLength(TIER_ROWS.reduce((n, r) => n + r.kinds.length, 0));
    const misses = tierMisses(rows);
    expect(misses.map((m) => m.key).sort(), misses.map((m) => `${m.key} = ${m.value} (target ${m.target})`).join('; ')).toEqual([...KNOWN_MISSES].sort());
  });

  it('tierMisses lists a hero who never loses or never wins by name, even inside the mean and the spread', () => {
    const cell = (scenario: string, wins: number[], turns = 12): BalanceRow[] =>
      ORIGINS.map((origin, i) => ({ scenario, origin, stats: { fights: 100, win: (wins[i] as number) / 100, defeat: 0, fled: 0, turns, turnsInBand: 1, hpLostPct: 0, stress: 0, wounds: 0, severed: 0, itemsUsed: 0, deathsDoor: 0, stalemates: 0, deathCauses: {} } }));
    // 100 / 94 / 92 / 94: mean 95, everyone within 15 — only the perfect templar is a miss.
    expect(tierMisses(cell('ossuary L2 combat, l8', [100, 94, 92, 94])).map((m) => m.key)).toEqual(['ossuary L2 combat, l8: templar never lost']);
    // A shut-out origin inside a low under-levelled cell: 0 / 30 / 28 / 26 is a mean of 21 (below 25–45).
    expect(tierMisses(cell('crimson_cathedral L3 boss, l12 (one tier under)', [0, 30, 28, 26], 30)).map((m) => m.key)).toEqual([
      'crimson_cathedral L3 boss, l12 (one tier under): templar never won',
      'crimson_cathedral L3 boss, l12 (one tier under): mean',
      'crimson_cathedral L3 boss, l12 (one tier under): templar',
    ]);
    // Everyone at 100: four names and the mean; nothing when all is in band.
    expect(tierMisses(cell('ossuary L1 combat, starter', [100, 100, 100, 100])).map((m) => m.what)).toEqual(['templar never lost', 'hunter never lost', 'occultist never lost', 'gravedigger never lost', 'mean']);
    expect(tierMisses(cell('ossuary L2 boss, l8', [55, 60, 50, 52], 30))).toEqual([]);
    expect(tierMisses(cell('ossuary L2 boss, l8', [55, 60, 50, 52], 36)).map((m) => m.what)).toEqual(['actions']);
  });

  it('smoke: nobody is shut out and nothing stalls, whatever the next tuning step does to the bands', () => {
    for (const scenario of [...new Set(rows.map((r) => r.scenario))]) {
      const cells = rows.filter((r) => r.scenario === scenario);
      const mean = (cells.reduce((n, c) => n + c.stats.win, 0) / cells.length) * 100;
      for (const c of cells) {
        expect(c.stats.win * 100, `${scenario} ${c.origin}`).toBeGreaterThan(Math.min(10, mean - 25));
        expect(c.stats.stalemates, `${scenario} ${c.origin} stalemates`).toBe(0);
      }
    }
  });
});

describe('the limb cliff (ADR 0024)', () => {
  it('a weapon arm lost before the Warden costs most of the fight, but no origin is left with nothing', () => {
    const rows = limbCliffTable(120);
    const mean = (state: string): number => {
      const cells = rows.filter((r) => r.scenario.endsWith(state));
      return cells.reduce((n, r) => n + r.stats.win, 0) / cells.length;
    };
    const whole = mean('whole');
    const arm = mean('weapon arm');
    expect(arm, 'the weapon arm still matters').toBeLessThan(whole * 0.6);
    expect(arm, 'mean with the weapon arm mangled').toBeGreaterThan(0.1);
    // Not a 0% fight for anyone (the templar and the gravedigger were 1% and 0% before ADR 0024).
    for (const r of rows.filter((x) => x.scenario.endsWith('weapon arm'))) expect(r.stats.win, r.origin).toBeGreaterThan(0);
  }, 120_000);
});

describe('between two fights (ruling #709)', () => {
  it('fieldCare stops what drains on the way and mends a vital part the total hides', () => {
    const hero = makeHero('templar', { unbelt: ['torch_bundle', 'bandage'], quick: { tourniquet: 1, antidote: 1 } });
    hero.statuses.push({ status: 'bleed', severity: 'heavy', duration: -1, stacks: 1, potency: 3, part: 'torso' }, { status: 'blight', duration: 4, stacks: 2, potency: 2 });
    const max = computeStats(hero).stats.maxHp;
    hero.body.parts.torso.hp = Math.floor(partMaxHp(max, 'torso') * 0.4); // the total still reads about 78%
    const vials = beltCount(hero, 'blood_vial');
    fieldCare(hero);
    expect(hero.statuses.filter((s) => s.status === 'bleed' || s.status === 'blight')).toEqual([]);
    expect(beltCount(hero, 'tourniquet')).toBe(0);
    expect(beltCount(hero, 'blood_vial')).toBeLessThan(vials);
    expect(hero.body.parts.torso.hp / partMaxHp(max, 'torso')).toBeGreaterThan(0.6);
  });

  it('every kit has an answer to armour: a piercing, blunt or elemental hit it can use from the first room', () => {
    for (const origin of ORIGINS) {
      const hero = makeHero(origin);
      const skills = availableSkills(hero).filter((s) => s.usable).map((s) => getSkill(s.skillId));
      const spells = hero.inventory.scrolls.flatMap((it) => (it ? [getSpell(it.baseId.replace(/^(scroll|tome)_/, '') as SpellId)] : []));
      const answers = [...skills, ...spells].filter((a) =>
        a.effects.some((e) => {
          if (e.kind !== 'damage' || e.damageType === 'stress') return false;
          const type = e.damageType === 'weapon' ? baseOf(hero.inventory.equipment.mainHand!).weapon?.damageType : e.damageType;
          return (e.armorPierce ?? 0) > 0 || type === 'pierce' || type === 'blunt' || !['slash', 'pierce', 'blunt'].includes(type ?? '');
        }),
      );
      expect(answers.map((a) => a.id), origin).not.toEqual([]);
    }
    // And the complaint itself: a dagger against the grave knight's plate always draws blood.
    // (and no such fight lasts for ever: R5 ends it).
    const stabber = starter('occultist', { tactics: defaultTactics('occultist').filter((r) => r.do.kind !== 'spell') });
    const fight = simulateFight(stabber(), encounterPicker('oss_grave_knight', 1)(), 5, { keepEvents: true });
    const stabs = (fight.events ?? []).filter((e) => e.type === 'damage' && e.actor === 'hero' && e.source === 'skill');
    expect(stabs.length).toBeGreaterThan(3);
    expect(stabs.every((e) => e.type === 'damage' && e.amount >= 1)).toBe(true);
    expect(measure(stabber, encounterPicker('oss_grave_knight', 1), { fights: 60, seed: 5 }).stalemates).toBe(0);
  });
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
