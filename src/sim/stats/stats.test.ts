import { describe, expect, it } from 'vitest';
import { createRng, seedRng } from '../../core/rng';
import { ATTRIBUTES, MAX_LEVEL, STAT_KEYS, TREE_START_NODES } from '../../data/ids';
import { TREE_NODES } from '../../data/tree';
import { addWound, damageEye, severLimb } from '../body';
import { blankHero } from '../defaults';
import type { GenContext, Hero, Modifier } from '../types';
import {
  applyModifiers,
  contextualStat,
  collectModifiers,
  computeStats,
  grantXp,
  originAttributes,
  totalXpForLevel,
  unmetRequirements,
  xpToNext,
} from './index';

const ctx = (): GenContext => ({ rng: seedRng(1), ids: { next: 1 } });
const hero = (patch: (h: Hero) => void = () => {}): Hero => {
  const h = blankHero();
  patch(h);
  return h;
};

describe('applyModifiers', () => {
  it('layers flat → increased (additive) → more (multiplicative)', () => {
    const mods: Modifier[] = [
      { target: 'maxHp', kind: 'flat', value: 5 },
      { target: 'maxHp', kind: 'increased', value: 20 },
      { target: 'maxHp', kind: 'increased', value: 10 },
      { target: 'maxHp', kind: 'more', value: 50 },
      { target: 'maxHp', kind: 'more', value: -20 },
    ];
    expect(applyModifiers(10, mods)).toBeCloseTo(15 * 1.3 * 1.5 * 0.8);
    expect(applyModifiers(10, [])).toBe(10);
    expect(applyModifiers(10, [{ target: 'maxHp', kind: 'increased', value: -150 }])).toBe(0);
  });
});

describe('computeStats', () => {
  it('derives every stat for a naked base hero', () => {
    const s = computeStats(hero());
    for (const k of STAT_KEYS) expect(Number.isFinite(s.stats[k]), k).toBe(true);
    for (const a of ATTRIBUTES) expect(s.attributes[a]).toBe(10);
    expect(s.stats).toMatchObject({
      maxHp: 100,
      maxEssence: 50,
      essenceRegen: 2,
      speed: 100,
      dodge: 5,
      accuracy: 0,
      critChance: 5,
      critMult: 150,
      physDamage: 0,
      spellPower: 0,
      deathblowResist: 60,
      fleeChance: 30,
      scrollSlots: 1,
      searchPower: 10,
      trapSense: 10,
      resistHoly: 10, // templar origin bonus
      injuryResist: 5,
    });
    expect(s.rules).toEqual([]);
    expect(Object.values(s.armorByPart).every((v) => v === 0)).toBe(true);
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });

  it('scales stats with attributes', () => {
    const s = computeStats(hero((h) => (h.baseAttributes = originAttributes('templar'))));
    expect(s.attributes).toMatchObject({ STR: 14, VIT: 13, WIL: 11 });
    expect(s.stats.maxHp).toBe(112);
    expect(s.stats.physDamage).toBe(12);
    expect(s.stats.injuryResist).toBe(11.5);
    expect(s.stats.stressResist).toBe(2);
    const o = computeStats(hero((h) => ((h.origin = 'occultist'), (h.baseAttributes = originAttributes('occultist')))));
    expect(o.stats.scrollSlots).toBe(2);
    expect(o.stats.spellPower).toBe(12);
    const dumb = computeStats(hero((h) => (h.baseAttributes.INT = 5)));
    expect(dumb.stats.scrollSlots).toBe(0);
  });

  it('adds level gains', () => {
    const s = computeStats(hero((h) => (h.level = 5)));
    expect(s.stats.maxHp).toBe(112);
    expect(s.stats.maxEssence).toBe(54);
    expect(s.breakdown.some((m) => m.source.kind === 'level')).toBe(true);
  });

  it('applies tree nodes and keeps conditionals apart', () => {
    const s = computeStats(hero((h) => h.tree.allocated.push('bastion_of_iron', 'oath_of_the_pyre', 'ring_0')));
    expect(s.stats.maxHp).toBe(108);
    expect(s.attributes.STR).toBe(12);
    expect(s.conditional.map((m) => m.source.id)).toEqual(['oath_of_the_pyre']);
    expect(s.conditional[0]?.when?.versusTags).toEqual(['undead', 'vampire']);
    expect(s.stats.damage).toBe(0);
    expect(s.breakdown.filter((m) => m.target === 'maxHp').map((m) => m.source.kind)).toEqual(['tree', 'base', 'attribute']);
  });

  it('every tree node computes without errors', () => {
    const h = hero((x) => (x.tree.allocated = TREE_NODES.map((n) => n.id)));
    const s = computeStats(h, { light: 50 });
    for (const k of STAT_KEYS) expect(Number.isFinite(s.stats[k]), k).toBe(true);
    expect(s.rules.length).toBeGreaterThanOrEqual(12);
    expect(s.triggers.length).toBeGreaterThan(0);
  });

  it('applies keystone rules', () => {
    const bm = computeStats(hero((h) => h.tree.allocated.push('blood_magic')));
    expect(bm.rules).toContain('blood_magic');
    expect(bm.stats.maxEssence).toBe(0);
    expect(bm.stats.essenceRegen).toBe(0);
    const un = computeStats(hero((h) => h.tree.allocated.push('unflinching')));
    expect(un.stats.dodge).toBe(0);
    expect(un.rules).toEqual(['unflinching', 'cannot_be_surprised']);
    const gc = computeStats(hero((h) => h.tree.allocated.push('glass_cannon')));
    expect(gc.stats.maxHp).toBe(80);
    expect(gc.stats.damageTaken).toBe(40);
    expect(gc.stats.damage).toBe(40);
    const both = computeStats(hero((h) => {
      h.tree.allocated.push('glass_cannon');
      h.mind.virtue = 'powerful';
    }));
    expect(both.stats.damage).toBe(75); // (100 + 25) × 1.4 − 100
  });

  it('eldritch_sight: PER from INT, blindness ignored', () => {
    const blind = hero((h) => {
      const c = ctx();
      for (let i = 0; i < 4; i++) damageEye(h.body, c);
      h.baseAttributes.INT = 20;
    });
    const before = computeStats(blind);
    expect(before.breakdown.some((m) => m.source.id === 'blind')).toBe(true);
    blind.tree.allocated.push('eldritch_sight');
    const after = computeStats(blind);
    expect(after.breakdown.some((m) => m.source.id === 'blind')).toBe(false);
    expect(after.attributes.PER).toBe(20);
    expect(after.stats.accuracy).toBeGreaterThan(before.stats.accuracy);
  });

  it('light bands change accuracy and use lightBonus', () => {
    expect(computeStats(hero(), { light: 100 }).stats.accuracy).toBe(5);
    expect(computeStats(hero(), { light: 60 }).stats.accuracy).toBe(0);
    expect(computeStats(hero(), { light: 0 }).stats.accuracy).toBe(-20);
    const lantern = computeStats(hero((h) => h.tree.allocated.push('lantern_bearer')), { light: 10 });
    expect(lantern.stats.lightBonus).toBe(20);
    expect(lantern.stats.accuracy).toBe(-5); // 30 → shadowy
    expect(computeStats(hero()).breakdown.some((m) => m.source.kind === 'light')).toBe(false);
  });

  it('wounds, afflictions, virtues, traumas and buffs feed in', () => {
    const h = hero();
    severLimb(h.body, 'legL', ctx());
    expect(computeStats(h).stats.speed).toBe(65); // severed leg: 35% less speed (ruling #502)
    expect(computeStats(h).stats.dodge).toBe(2.5);
    h.body.prosthetics.legL = 'peg_leg'; // function 0.5: half the penalty
    expect(computeStats(h).stats.speed).toBe(83); // 100 × (1 − 0.175) = 82.5 → 83
    expect(computeStats(h).stats.dodge).toBe(3.75);
    h.body.prosthetics.legL = 'iron_leg'; // function 1: none
    expect(computeStats(h).stats.speed).toBe(100);
    delete h.body.prosthetics.legL;
    const m = hero();
    addWound(m.body, 'mangled', ctx(), { part: 'legR' });
    expect(computeStats(m).stats.speed).toBe(75); // mangled leg: 25% less speed, 50% less dodge
    expect(computeStats(m).stats.dodge).toBe(2.5);
    addWound(h.body, 'sepsis', ctx());
    expect(computeStats(h).stats.maxHp).toBe(69); // (60 + 4·(10 − 2)) × 0.75
    h.mind.virtue = 'powerful';
    h.mind.traumas.push('lucky');
    const s = computeStats(h, {
      buffs: [{ id: 'b1', name: 'Blessing', bonus: { modifiers: [{ target: 'critMult', kind: 'flat', value: 50 }] }, positive: true }],
    });
    expect(s.attributes.LCK).toBe(13);
    expect(s.stats.critMult).toBe(200);
    expect(s.stats.damage).toBe(25); // powerful: 25% increased damage (percent-bonus stat)
    const kinds = new Set(collectModifiers(h, { buffs: [{ id: 'b', name: 'B', bonus: { modifiers: [{ target: 'dodge', kind: 'flat', value: 1 }] }, positive: true }] }).map((m) => m.source.kind));
    expect(kinds).toEqual(new Set(['origin', 'wound', 'virtue', 'trauma', 'buff']));
  });

  it('clamps stats', () => {
    const h = hero((x) => (x.baseAttributes.VIT = 1));
    h.mind.traumas.push('survivors_guilt');
    const s = computeStats(h, {
      buffs: [
        {
          id: 'c',
          name: 'Curse',
          positive: false,
          bonus: {
            modifiers: [
              { target: 'maxHp', kind: 'more', value: -99 },
              { target: 'deathblowResist', kind: 'flat', value: 500 },
              { target: 'resistFire', kind: 'flat', value: -500 },
              { target: 'STR', kind: 'flat', value: -50 },
            ],
          },
        },
      ],
    });
    expect(s.stats.maxHp).toBe(10);
    expect(s.stats.deathblowResist).toBe(95);
    expect(s.stats.resistFire).toBe(-100);
    expect(s.attributes.STR).toBe(1);
  });

  it('is pure and deterministic', () => {
    const h = hero((x) => x.tree.allocated.push('deadeye'));
    const copy = structuredClone(h);
    expect(computeStats(h, { light: 40 })).toEqual(computeStats(h, { light: 40 }));
    expect(h).toEqual(copy);
  });

  it('is fast enough to call every combat turn', () => {
    const h = hero((x) => (x.tree.allocated = TREE_NODES.slice(0, 80).map((n) => n.id)));
    const rng = createRng(1);
    let sum = 0;
    const t0 = process.hrtime.bigint();
    for (let i = 0; i < 2000; i++) sum += computeStats(h, { light: rng.int(0, 100) }).stats.maxHp;
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    expect(sum).toBeGreaterThan(0);
    expect(ms / 2000).toBeLessThan(1);
  });
});

describe('contextualStat', () => {
  it('equals the computed stat without conditionals, for every stat', () => {
    const h = hero((x) => {
      x.tree.allocated.push('glass_cannon', 'bastion_of_iron', 'deadeye', 'iron_flesh', 'the_black_library');
      x.mind.virtue = 'powerful';
      x.level = 7;
    });
    const s = computeStats(h, { light: 10 });
    for (const k of STAT_KEYS) expect(contextualStat(s, k), k).toBe(s.stats[k]);
  });

  it('folds conditionals into the uncollapsed layers (more stays multiplicative)', () => {
    const s = computeStats(hero((h) => h.tree.allocated.push('glass_cannon', 'beast_slayer')));
    expect(s.stats.damage).toBe(40);
    const vsBeast = s.conditional.filter((m) => m.when?.versusTags?.includes('beast'));
    expect(contextualStat(s, 'damage', vsBeast)).toBe(68);
    expect(contextualStat(s, 'maxHp', vsBeast)).toBe(s.stats.maxHp);
    const dodge = computeStats(hero((h) => h.tree.allocated.push('iron_flesh')));
    expect(contextualStat(dodge, 'dodge', [{ target: 'dodge', kind: 'flat', value: 5 }])).toBe(7); // (5 + 5) × 0.7
  });
});

describe('requirements', () => {
  it('lists unmet attribute minimums', () => {
    const attrs = originAttributes('occultist');
    expect(unmetRequirements(attrs, { INT: 14, STR: 12 })).toEqual(['STR']);
    expect(unmetRequirements(attrs, {})).toEqual([]);
  });
});

describe('xp and levels', () => {
  it('xpToNext = round(80 · L^1.6)', () => {
    expect(xpToNext(1)).toBe(80);
    expect(xpToNext(2)).toBe(Math.round(80 * 2 ** 1.6));
    expect(xpToNext(10)).toBe(Math.round(80 * 10 ** 1.6));
    expect(totalXpForLevel(3)).toBe(xpToNext(1) + xpToNext(2));
  });

  it('grants levels and points, carries the rest, stops at max', () => {
    const h = blankHero();
    expect(grantXp(h, 79)).toEqual({ levelsGained: 0, level: 1 });
    expect(grantXp(h, 1 + xpToNext(2) + 5)).toEqual({ levelsGained: 2, level: 3 });
    expect(h.xp).toBe(5);
    expect(h.skillPoints).toBe(2);
    grantXp(h, 1e12);
    expect(h.level).toBe(MAX_LEVEL);
    expect(h.skillPoints).toBe(MAX_LEVEL - 1);
    expect(h.xp).toBe(0);
    expect(grantXp(h, 1000).levelsGained).toBe(0);
    expect(grantXp(blankHero(), -5).levelsGained).toBe(0);
  });

  it('start node stays allocated', () => {
    expect(blankHero({ origin: 'hunter' }).tree.allocated).toEqual([TREE_START_NODES.hunter]);
  });
});
