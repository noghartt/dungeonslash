/**
 * Keystone rule flags the engine owns (docs/systems/character.md §6 "who implements what"), exercised through
 * the real tree nodes: berserker_heart, ghoul_hunger, lantern_bearer, blood_magic, martyrdom, eldritch_sight.
 */
import { describe, expect, it } from 'vitest';
import { ORIGINS } from '../../data/ids';
import type { KeystoneId } from '../../data/ids';
import { getSkill } from '../../data/skills';
import type { Combatant, CombatantPart, Hero } from '../types';
import { inflict } from './damage';
import { partOf } from './fight';
import { availableSkills, checkSpellRequirements, command, evaluateTactics, fleeChance } from './index';
import * as await_effects from './effects';
import { effStat } from './stats';
import * as await_tactics from './tactics';
import { partMaxHp } from '../body';
import { computeStats } from '../stats';
import { actNext, eventsOf, makeHero, setHeroStat, startFight } from './testkit';

const part = (c: Combatant, id: string): CombatantPart => partOf(c, id as never) as CombatantPart;

/** A hero with a keystone allocated (the tests do not care how the path got there). */
function withKeystone(origin: Parameters<typeof makeHero>[0], keystone: KeystoneId, opts: Parameters<typeof makeHero>[1] = {}): Hero {
  const hero = makeHero(origin, opts);
  hero.tree.allocated.push(keystone);
  return hero;
}

describe('berserker_heart', () => {
  it('cannot flee or defend: rules skip them, the command is refused, the editor shows them unusable', () => {
    const hero = withKeystone('templar', 'berserker_heart');
    const t = startFight(hero, ['skeleton_soldier']);
    expect(t.heroC.rules).toContain('berserker_heart');
    expect(fleeChance(t.state, t.hero)).toBe(0);
    expect(command(t.state, t.hero, { kind: 'flee' })[0]).toMatchObject({ type: 'commandRejected', reason: 'cannot_flee' });
    const rules = [
      { id: 'a', enabled: true, when: [{ kind: 'always' as const }], do: { kind: 'flee' as const } },
      { id: 'b', enabled: true, when: [{ kind: 'always' as const }], do: { kind: 'defend' as const } },
      { id: 'c', enabled: true, when: [{ kind: 'always' as const }], do: { kind: 'skill' as const, skillId: 'defend' as const } },
      { id: 'd', enabled: true, when: [{ kind: 'always' as const }], do: { kind: 'skill' as const, skillId: 'slash' as const } },
    ];
    expect(evaluateTactics(t.state, t.hero, rules).index).toBe(3);
    const skills = availableSkills(hero);
    expect(skills.find((s) => s.skillId === 'flee')?.usable).toBe(false);
    expect(skills.find((s) => s.skillId === 'defend')?.usable).toBe(false);
    expect(skills.find((s) => s.skillId === 'brace')?.usable).toBe(true); // a shield is not "defend"
    // Without the keystone both are fine.
    const plain = startFight('templar', ['skeleton_soldier']);
    expect(fleeChance(plain.state, plain.hero)).toBeGreaterThan(0);
    expect(evaluateTactics(plain.state, plain.hero, rules).index).toBe(0);
  });
});

describe('ghoul_hunger', () => {
  it('devours the corpse of what it kills and heals 8% of max HP (once, through the tree trigger)', () => {
    const hero = withKeystone('templar', 'ghoul_hunger');
    hero.body.parts.torso.hp -= 20;
    const t = startFight(hero, ['blood_cultist', 'bone_rat_swarm', 'blood_cultist']);
    const [cultist, swarm, other] = t.enemies as [Combatant, Combatant, Combatant];
    const hp = t.heroC.hp;
    inflict(t.f, { actor: t.heroC, target: cultist, amount: part(cultist, 'torso').hp, damageType: 'pierce', part: part(cultist, 'torso'), crit: false, source: 'skill', raw: true });
    expect(eventsOf(t.f.out, 'death')[0]).toMatchObject({ target: cultist.id, leavesCorpse: true });
    expect(eventsOf(t.f.out, 'corpseConsumed')).toEqual([{ type: 'corpseConsumed', target: cultist.id, by: 'hero' }]);
    expect(cultist.corpse).toBe(false);
    const heals = eventsOf(t.f.out, 'heal');
    expect(heals).toHaveLength(1);
    // 8% of max HP, weakened by the keystone's own −40% healing received.
    expect(heals[0]!.amount).toBe(Math.round(t.heroC.maxHp * 0.08 * (1 + effStat(t.state, t.heroC, 'healingReceived') / 100)));
    expect(t.heroC.hp).toBe(hp + heals[0]!.amount);
    // No corpse, no meal — and it never reaches for another body on the field.
    other.alive = false;
    other.corpse = true;
    t.f.out.length = 0;
    inflict(t.f, { actor: t.heroC, target: swarm, amount: 3, damageType: 'pierce', part: swarm.parts[0]!, crit: false, source: 'skill', raw: true });
    inflict(t.f, { actor: t.heroC, target: swarm, amount: 99, damageType: 'pierce', part: swarm.parts[0]!, crit: false, source: 'skill', raw: true });
    expect(swarm.alive).toBe(false);
    expect(eventsOf(t.f.out, 'corpseConsumed')).toHaveLength(0);
    expect(eventsOf(t.f.out, 'heal')).toHaveLength(0);
    expect(other.corpse).toBe(true);
  });
});

describe('lantern_bearer', () => {
  it('the torch burns half as fast in a fight', () => {
    const burnt = (hero: Hero): number => {
      const t = startFight(hero, ['skeleton_soldier'], { context: { light: 90 } });
      for (const p of t.enemies[0]!.parts) p.hp = p.maxHp = 5000;
      t.enemies[0]!.stats.accuracy = -1000;
      for (let i = 0; i < 12; i++) {
        actNext(t, t.heroC);
        t.step();
      }
      return 90 - t.state.light;
    };
    expect(burnt(makeHero('templar'))).toBe(4);
    expect(burnt(withKeystone('templar', 'lantern_bearer'))).toBe(2);
  });
});

describe('blood_magic', () => {
  it('every essence cost is paid from the torso: tomes and rune skills alike', () => {
    const hero = withKeystone('occultist', 'blood_magic', { scrolls: ['tome_rime_shard'], tactics: [] });
    hero.inventory.equipment.mainHand!.sockets = ['rune_flame'];
    const t = startFight(hero, ['blood_cultist']);
    for (const p of t.enemies[0]!.parts) p.hp = p.maxHp = 5000;
    expect(t.heroC.rules).toContain('blood_magic');
    expect(t.heroC.maxEssence).toBe(0);
    expect(checkSpellRequirements(t.hero, 'rime_shard', 'tome', t.state).ok).toBe(true);
    const torso = t.hero.body.parts.torso.hp;
    actNext(t, t.heroC);
    const events = t.step();
    expect(eventsOf(events, 'skillUsed')[0]).toMatchObject({ skillId: 'ember_strike' });
    const cost = eventsOf(events, 'damage').find((e) => e.source === 'cost');
    expect(cost).toMatchObject({ target: 'hero', part: 'torso', amount: getSkill('ember_strike').cost!.essence });
    expect(t.hero.body.parts.torso.hp).toBeLessThanOrEqual(torso - cost!.amount);
    expect(eventsOf(events, 'essence').filter((e) => e.delta < 0)).toHaveLength(0);
    // Too little blood left: the skill is not offered and the spell fails its `blood` requirement.
    t.hero.body.parts.torso.hp = 5;
    part(t.heroC, 'torso').hp = 5;
    expect(checkSpellRequirements(t.hero, 'rime_shard', 'tome', t.state).failed).toEqual(['blood']);
    t.heroC.cooldowns = {};
    const fallback = evaluateTactics(t.state, t.hero, []).action;
    expect(fallback.kind === 'skill' && ['stab', 'gouge_eye'].includes(fallback.skillId)).toBe(true);
  });
});

describe('martyrdom and eldritch_sight', () => {
  it("martyrdom: half again as much damage on Death's Door (a conditional the engine folds in)", () => {
    const t = startFight(withKeystone('templar', 'martyrdom'), ['skeleton_soldier']);
    const before = effStat(t.state, t.heroC, 'damage');
    t.heroC.deathsDoor = true;
    expect((100 + effStat(t.state, t.heroC, 'damage')) / (100 + before)).toBeCloseTo(1.5);
  });

  it('eldritch_sight: a blind reader reads, and blindness does not spoil the aim', () => {
    const hero = withKeystone('occultist', 'eldritch_sight');
    hero.body.eyes = { eyeL: 'lost', eyeR: 'lost' };
    hero.body.wounds.push({ id: 'e1', type: 'eyeLost', eye: 'eyeL', roomsUntreated: 0, treated: false }, { id: 'e2', type: 'eyeLost', eye: 'eyeR', roomsUntreated: 0, treated: false });
    expect(checkSpellRequirements(hero, 'ember_volley', 'scroll').ok).toBe(true);
    const t = startFight(hero, ['skeleton_soldier']);
    expect(checkSpellRequirements(t.hero, 'ember_volley', 'scroll', t.state).ok).toBe(true);
    const aim = effStat(t.state, t.heroC, 'accuracy');
    t.heroC.statuses.push({ status: 'blind', duration: 2, stacks: 1, potency: 1 });
    expect(effStat(t.state, t.heroC, 'accuracy')).toBe(aim);
    expect(checkSpellRequirements(t.hero, 'ember_volley', 'scroll', t.state).ok).toBe(true);
  });
});

describe('injuryResist', () => {
  it('comes off the chance of a skill wound in percent points', async () => {
    const { effectChance } = await import('./effects');
    const { setHeroStat } = await import('./testkit');
    const t = startFight('templar', ['grave_knight']);
    const fracture = getSkill('enemy_crushing_blow').effects.find((e) => e.kind === 'wound')!;
    setHeroStat(t, 'injuryResist', 0);
    expect(effectChance(t.f, fracture, t.heroC)).toBeCloseTo(0.25);
    setHeroStat(t, 'injuryResist', 15);
    expect(effectChance(t.f, fracture, t.heroC)).toBeCloseTo(0.1);
    setHeroStat(t, 'injuryResist', 40);
    expect(effectChance(t.f, fracture, t.heroC)).toBe(0);
    // Creatures have no injuryResist: the skill's chance stands.
    expect(effectChance(t.f, fracture, t.enemies[0]!)).toBeCloseTo(0.25);
  });
});

describe('stat layers in a fight follow sim/stats', () => {
  it('equal contextualStat for every stat, and keep an unconditional "more" multiplying what the fight adds', async () => {
    const { STAT_KEYS } = await import('../../data/ids');
    const { computeStats, contextualStat, INTEGER_STATS } = await import('../stats');
    for (const origin of ['templar', 'hunter', 'occultist', 'gravedigger'] as const) {
      const hero = withKeystone(origin, 'glass_cannon', { level: 5 });
      const t = startFight(hero, ['skeleton_soldier', 'blood_cultist'], { context: { light: 100 } });
      const cs = computeStats(t.hero, { light: 100 });
      for (const key of STAT_KEYS) {
        const tolerance = INTEGER_STATS.has(key) || key === 'scrollSlots' ? 1 : 0.006;
        expect(Math.abs(effStat(t.state, t.heroC, key) - contextualStat(cs, key)), `${origin} ${key}`).toBeLessThanOrEqual(tolerance);
      }
      // glass_cannon is 40% MORE damage; hallowed adds 25% increased against the undead: (100 + 25) × 1.4 − 100.
      const base = effStat(t.state, t.heroC, 'damage');
      t.heroC.statuses.push({ status: 'hallowed', duration: 3, stacks: 1, potency: 1 });
      const vsUndead = effStat(t.state, t.heroC, 'damage', { other: t.enemies[0]! });
      const more = (100 + base) / 100; // the unconditional factor
      expect(100 + vsUndead).toBeCloseTo((100 + base) + 25 * 1.4, 5);
      expect(more).toBeGreaterThanOrEqual(1.4);
      expect(vsUndead).toBeCloseTo(contextualStat(cs, 'damage', [{ target: 'damage', kind: 'increased', value: 25 }]), 1);
      expect(effStat(t.state, t.heroC, 'damage', { other: t.enemies[1]! })).toBeCloseTo(base);
      // A resumed fight (state through JSON) computes the same numbers.
      const copy = JSON.parse(JSON.stringify(t.state)) as typeof t.state;
      expect(effStat(copy, copy.combatants[0]!, 'damage', { other: copy.combatants[1]! })).toBeCloseTo(vsUndead);
    }
  });
});

describe('review findings (rev-sim #231–#252)', () => {
  it('conditional spell power by spell tag reaches the amount (Hemomancy, Umbral Rite)', async () => {
    const { runAction } = await import('./effects');
    const { getSpell } = await import('../../data/spells');
    const { setHeroStat } = await import('./testkit');
    const dealt = (keystones: string[], spellId: 'sanguine_lance' | 'rime_shard'): number => {
      const hero = makeHero('occultist');
      hero.tree.allocated.push(...keystones);
      const t = startFight(hero, ['blood_cultist']);
      const foe = t.enemies[0]!;
      for (const p of foe.parts) {
        p.hp = p.maxHp = 100_000;
        p.armor = 0;
      }
      setHeroStat(t, 'accuracy', 1000);
      const spell = getSpell(spellId);
      let total = 0;
      for (let i = 0; i < 300; i++) {
        t.f.out.length = 0;
        runAction(t.f, t.heroC, { name: spell.name, target: spell.target, effects: spell.effects.filter((e) => e.kind === 'damage'), tags: spell.tags, kind: 'spell', melee: false }, [foe], 'spell');
        total += eventsOf(t.f.out, 'damage').reduce((n, e) => n + e.amount, 0);
      }
      return total / 300;
    };
    const plainBlood = dealt([], 'sanguine_lance');
    const hemoBlood = dealt(['hemomancy', 'sanguine_communion'], 'sanguine_lance');
    const plainFrost = dealt([], 'rime_shard');
    const hemoFrost = dealt(['hemomancy', 'sanguine_communion'], 'rime_shard');
    // +20 points of spell power on top of the occultist's ~57: about +13% for blood spells, nothing for frost.
    expect(hemoBlood / plainBlood).toBeGreaterThan(1.08);
    expect(hemoBlood / plainBlood).toBeLessThan(1.2);
    expect(Math.abs(hemoFrost / plainFrost - 1)).toBeLessThan(0.02);
  });

  it('a lethal blow through a vital part spills nothing: no overflow in the damage dealt, none for lifesteal', async () => {
    const { setHeroStat } = await import('./testkit');
    const t = startFight('templar', ['blood_cultist']);
    const foe = t.enemies[0]!;
    const head = part(foe, 'head');
    head.hp = 1;
    foe.hp = foe.parts.reduce((n, p) => n + p.hp, 0);
    setHeroStat(t, 'lifesteal', 100);
    t.hero.body.parts.torso.hp -= 30;
    part(t.heroC, 'torso').hp -= 30;
    t.heroC.hp -= 30;
    const out = inflict(t.f, { actor: t.heroC, target: foe, amount: 40, damageType: 'pierce', part: head, crit: false, source: 'skill', raw: true });
    expect(out).toEqual({ dealt: 1, killed: true });
    // The corpse has nothing left (hp is Σ parts), but none of that was damage: one point was dealt, one reported.
    expect([foe.hp, foe.parts.reduce((n, p) => n + p.hp, 0)]).toEqual([0, 0]);
    expect(eventsOf(t.f.out, 'damage').map((e) => [e.part, e.amount, e.source])).toEqual([['head', 1, 'skill']]);
  });

  it('the same rune in both weapons: a ruined main arm leaves the off-hand rune usable', async () => {
    const { skillSources, weaponFor } = await import('./tactics');
    const hero = makeHero('hunter');
    hero.inventory.equipment.mainHand!.sockets = ['rune_flame'];
    hero.inventory.equipment.offHand!.sockets = ['rune_flame'];
    expect(skillSources(hero, []).find((s) => s.skillId === 'ember_strike')).toMatchObject({ usable: true, itemId: hero.inventory.equipment.mainHand!.id });
    hero.body.parts.armR = { hp: 0, condition: 'mangled' };
    hero.body.wounds.push({ id: 'w1', type: 'mangled', part: 'armR', roomsUntreated: 0, treated: false });
    const src = skillSources(hero, []).find((s) => s.skillId === 'ember_strike')!;
    expect(src).toMatchObject({ usable: true, itemId: hero.inventory.equipment.offHand!.id });
    expect(weaponFor(hero, src)?.type).toBe('firearm');
    // A tree skill a (now useless) weapon also grants stays usable through the tree.
    expect(skillSources(hero, ['saw']).find((s) => s.skillId === 'saw')).toMatchObject({ usable: true, from: 'tree' });
    expect(skillSources(hero, []).find((s) => s.skillId === 'saw')).toMatchObject({ usable: false, from: 'mainHand' });
  });

  it('loot is rolled in the light the fight was fought in (torch + lantern), not the raw torch', async () => {
    const { simulateFight } = await import('./index');
    const { encounterOf } = await import('./testkit');
    const { bandOfLight } = await import('../items/loot');
    // Raw light 20 is `dark` (an extra loot roll, sim/items); a gravedigger's belt lantern lifts it to `shadowy`.
    const digger = makeHero('gravedigger', { level: 10 });
    const lightBonus = (await import('../stats')).computeStats(digger, { light: 20 }).stats.lightBonus;
    expect(lightBonus).toBeGreaterThanOrEqual(10);
    expect(bandOfLight(20)).toBe('dark');
    expect(bandOfLight(20 + lightBonus)).not.toBe('dark');
    const noLantern = makeHero('gravedigger', { level: 10, unbelt: ['lantern'] });
    let withLantern = 0;
    let without = 0;
    for (let seed = 1; seed <= 150; seed++) {
      const a = simulateFight(digger, encounterOf(['bone_rat_swarm']), seed, { context: { light: 20 } });
      const b = simulateFight(noLantern, encounterOf(['bone_rat_swarm']), seed, { context: { light: 20 } });
      if (a.outcome === 'victory') withLantern += a.result.loot.length;
      if (b.outcome === 'victory') without += b.result.loot.length;
    }
    expect(without).toBeGreaterThan(withLantern);
  });

  it('Sight Beyond lifts the permanent Blind penalty of an eyeless hero exactly while it lasts', async () => {
    const { runAction } = await import('./effects');
    const { getSpell } = await import('../../data/spells');
    const blind = makeHero('occultist', { tactics: [{ id: 'wait', enabled: true, when: [{ kind: 'always' }], do: { kind: 'defend' } }] });
    blind.body.eyes = { eyeL: 'lost', eyeR: 'lost' };
    blind.body.wounds.push({ id: 'e1', type: 'eyeLost', eye: 'eyeL', roomsUntreated: 0, treated: false }, { id: 'e2', type: 'eyeLost', eye: 'eyeR', roomsUntreated: 0, treated: false });
    const t = startFight(blind, ['skeleton_soldier']);
    for (const p of t.enemies[0]!.parts) p.hp = p.maxHp = 100_000;
    t.enemies[0]!.stats.accuracy = -1000;
    expect(t.state.tally?.heroBlind?.some((m) => m.target === 'accuracy' && m.value === -50)).toBe(true);
    const before = { acc: effStat(t.state, t.heroC, 'accuracy'), crit: effStat(t.state, t.heroC, 'critChance'), dodge: effStat(t.state, t.heroC, 'dodge') };
    const spell = getSpell('sight_beyond');
    runAction(t.f, t.heroC, { name: spell.name, target: spell.target, effects: spell.effects, tags: spell.tags, kind: 'spell', melee: false }, [t.heroC], 'spell');
    // The buff's own +15 accuracy / +8 crit / +10 dodge, plus the 50 / 10 the blindness took.
    expect(effStat(t.state, t.heroC, 'accuracy')).toBeCloseTo(before.acc + 15 + 50);
    // (crit was clamped at 0 while blind: more than the buff's 8 comes back, at most 18)
    expect(effStat(t.state, t.heroC, 'critChance')).toBeGreaterThan(before.crit + 8);
    expect(effStat(t.state, t.heroC, 'critChance')).toBeLessThanOrEqual(before.crit + 18);
    expect(effStat(t.state, t.heroC, 'dodge')).toBeCloseTo(before.dodge + 10);
    expect(checkSpellRequirements(t.hero, 'ember_volley', 'scroll', t.state).ok).toBe(true);
    // The same numbers after a save / load…
    const copy = JSON.parse(JSON.stringify(t.state)) as typeof t.state;
    expect(effStat(copy, copy.combatants[0]!, 'accuracy')).toBeCloseTo(before.acc + 65);
    // …and exactly the old ones when the five turns are over.
    for (let i = 0; i < 6; i++) {
      actNext(t, t.heroC);
      t.step();
    }
    expect(t.heroC.buffs).toHaveLength(0);
    expect(effStat(t.state, t.heroC, 'accuracy')).toBeCloseTo(before.acc);
    expect(effStat(t.state, t.heroC, 'critChance')).toBeCloseTo(before.crit);
    expect(checkSpellRequirements(t.hero, 'ember_volley', 'scroll', t.state).failed).toEqual(['sight']);
    // A sighted hero gets only the buff.
    const s = startFight('occultist', ['skeleton_soldier']);
    const acc = effStat(s.state, s.heroC, 'accuracy');
    runAction(s.f, s.heroC, { name: spell.name, target: spell.target, effects: spell.effects, tags: spell.tags, kind: 'spell', melee: false }, [s.heroC], 'spell');
    expect(effStat(s.state, s.heroC, 'accuracy')).toBeCloseTo(acc + 15);
    expect(s.state.tally?.heroBlind).toBeUndefined();
  });

  it('a flurry lands on the targets it announced, in order', async () => {
    const { chooseIntent, intendedPlan } = await import('./enemy-ai');
    const hero = makeHero('occultist', { scrolls: ['scroll_bone_thrall'] });
    const t = startFight(hero, ['bone_warden', 'blood_cultist'], { seed: 9, context: { canFlee: false } });
    const [warden, cultist] = t.enemies as [Combatant, Combatant];
    inflict(t.f, { actor: t.heroC, target: cultist, amount: part(cultist, 'torso').hp, damageType: 'pierce', part: part(cultist, 'torso'), crit: false, source: 'skill', raw: true });
    command(t.state, t.hero, { kind: 'castScroll', slot: 0 });
    actNext(t, t.heroC);
    t.step();
    const thrall = t.state.combatants.find((c) => c.kind === 'summon' && c.side === 'hero')!;
    expect(thrall).toBeDefined();
    warden.phase = 0; // unbound: marrow storm is in its list
    for (let i = 0; i < 200; i++) {
      warden.cooldowns = {};
      chooseIntent(t.f, warden);
      if (warden.intent?.skillId !== 'enemy_marrow_storm') continue;
      const announced = warden.intent.targets.slice();
      expect(announced).toHaveLength(4);
      const plan = intendedPlan(t.f, warden)!;
      expect(plan.skill.id).toBe('enemy_marrow_storm');
      expect(plan.targets.map((x) => x.id)).toEqual(announced);
      if (new Set(announced).size === 2) return; // seen a mixed sequence carried out as announced
    }
    throw new Error('no mixed marrow storm in 200 tries');
  });
});

describe('balance pass 2: quick actions, where summons stand, the shovel', () => {
  it('a stance is a quick action: half the gauge is back when the turn ends, and the event says so', () => {
    const t = startFight(makeHero('gravedigger', { tactics: [{ id: 'dig', enabled: true, when: [{ kind: 'always' }], do: { kind: 'skill', skillId: 'dig_in' } }] }), ['grave_knight']);
    for (const p of t.enemies[0]!.parts) p.hp = p.maxHp = 1000;
    actNext(t, t.heroC);
    const events = t.step();
    expect(eventsOf(events, 'skillUsed')[0]).toMatchObject({ skillId: 'dig_in' });
    expect(eventsOf(events, 'gauge')).toEqual([{ type: 'gauge', target: 'hero', delta: 500, gauge: 500, actor: 'hero' }]);
    expect(t.heroC.gauge).toBe(500);
    expect(t.heroC.statuses.map((s) => [s.status, s.duration, s.potency])).toEqual(expect.arrayContaining([['guard', 2, 70], ['regen', 2, 7]]));
    // An ordinary action leaves nothing behind.
    actNext(t, t.heroC);
    expect(eventsOf(t.step(), 'skillUsed')[0]).toMatchObject({ skillId: 'bury' });
    expect(t.heroC.gauge).toBe(0);
    // The templar's riposte stance is quick too.
    const k = startFight(makeHero('templar', { tactics: [{ id: 'r', enabled: true, when: [{ kind: 'always' }], do: { kind: 'skill', skillId: 'riposte_stance' } }] }), ['grave_knight']);
    actNext(k, k.heroC);
    k.step();
    expect(k.heroC.gauge).toBe(500);
    // A gauge effect on someone else's turn works as before (the hunter's shot staggers at once).
    const h = startFight('hunter', ['grave_knight']);
    h.enemies[0]!.gauge = 600;
    for (const p of h.enemies[0]!.parts) p.hp = p.maxHp = 1000;
    const { runAction, skillAction } = await_effects;
    const stagger = { ...skillAction(getSkill('shoot')), accuracy: 1000, effects: getSkill('shoot').effects.map((e) => (e.kind === 'gauge' ? { ...e, chance: 1 } : e)) };
    runAction(h.f, h.heroC, stagger, [h.enemies[0]!], 'skill', { damage: [1, 1], damageType: 'pierce', riders: [] });
    expect(h.enemies[0]!.gauge).toBe(350);
  });

  it('Bury reaches the second rank, marks what it hits, slows the living and makes the dead falter', () => {
    const t = startFight('gravedigger', ['blood_cultist', 'skeleton_soldier', 'skeleton_archer'], { seed: 4 });
    const [cultist, soldier, archer] = t.enemies as [Combatant, Combatant, Combatant];
    for (const c of t.enemies) for (const p of c.parts) p.hp = p.maxHp = 500;
    const { runAction, skillAction } = await_effects;
    const { reachable } = await_tactics;
    expect(reachable(t.state, t.heroC, getSkill('bury').target, false).map((c) => c.id)).toEqual([cultist.id, soldier.id]);
    const bury = { ...skillAction(getSkill('bury')), accuracy: 1000, effects: getSkill('bury').effects.map((e) => (e.kind === 'gauge' ? { ...e, chance: 1 } : e)) };
    cultist.gauge = soldier.gauge = archer.gauge = 900;
    runAction(t.f, t.heroC, bury, [cultist], 'skill', { damage: [8, 8], damageType: 'blunt', riders: [] });
    expect(cultist.statuses.find((s) => s.status === 'marked')).toMatchObject({ duration: 3 });
    expect(cultist.gauge).toBe(650); // the knees: −250, no dread
    runAction(t.f, t.heroC, bury, [soldier], 'skill', { damage: [8, 8], damageType: 'blunt', riders: [] });
    expect(soldier.gauge).toBeLessThan(650); // the knees and the grave
    expect(archer.gauge).toBe(900);
    // The second blow lands on a Marked target: a quarter more.
    const fresh = startFight('gravedigger', ['blood_cultist'], { seed: 4 });
    for (const p of fresh.enemies[0]!.parts) { p.hp = p.maxHp = 500; p.armor = 0; }
    const torso = { ...bury, critBonus: -1000, calledShot: { parts: ['torso'], weight: 1e6 } } as typeof bury;
    runAction(fresh.f, fresh.heroC, torso, [fresh.enemies[0]!], 'skill', { damage: [10, 10], damageType: 'blunt', riders: [] });
    runAction(fresh.f, fresh.heroC, torso, [fresh.enemies[0]!], 'skill', { damage: [10, 10], damageType: 'blunt', riders: [] });
    const blows = eventsOf(fresh.f.out, 'damage').filter((e) => e.damageType === 'blunt');
    expect(blows.map((e) => e.crit)).toEqual([false, false]);
    expect(blows[1]!.amount).toBe(Math.round(blows[0]!.amount * 1.25));
  });

  it('a swarm that is called goes to the front and everyone behind it moves visibly; a raised fighter steps in front of its caster', () => {
    const t = startFight('templar', ['rat_mother'], { seed: 2, context: { canFlee: false } });
    const mother = t.enemies[0]!;
    const { runAction, skillAction } = await_effects;
    runAction(t.f, mother, skillAction(getSkill('enemy_birth_brood')), [mother], 'skill');
    const summon = eventsOf(t.f.out, 'summon')[0]!;
    expect(summon.combatant).toMatchObject({ defId: 'bone_rat_swarm', rank: 1, kind: 'summon' });
    expect(mother.rank).toBe(2);
    expect(eventsOf(t.f.out, 'move')).toEqual([{ type: 'move', target: mother.id, from: 1, to: 2 }]);
    // The move comes before the summon, so a view built from events never has two creatures in one rank.
    expect(t.f.out.findIndex((e) => e.type === 'move')).toBeLessThan(t.f.out.findIndex((e) => e.type === 'summon'));

    const a = startFight('templar', ['crypt_acolyte', 'crypt_acolyte'], { seed: 3 });
    const [front, back] = a.enemies as [Combatant, Combatant];
    runAction(a.f, back, skillAction({ ...getSkill('enemy_raise_dead'), effects: getSkill('enemy_raise_dead').effects.filter((e) => e.kind === 'summon') }), [back], 'skill');
    expect(eventsOf(a.f.out, 'summon')[0]!.combatant).toMatchObject({ defId: 'skeleton_soldier', rank: 1 });
    expect([front.rank, back.rank]).toEqual([2, 3]);
    expect(eventsOf(a.f.out, 'move').map((e) => [e.target, e.from, e.to])).toEqual([[front.id, 1, 2], [back.id, 2, 3]]);
  });

  it('on Death\'s Door the default rules drink; without a vial they fight on rather than bandage', () => {
    // A bandage at the Door closes it for one blow and costs the turn: measured over the reference table, the
    // lists without that rule win more (the templar 4–13 points against elites and bosses).
    for (const origin of ORIGINS) {
      for (const vial of [true, false]) {
        const hero = makeHero(origin, vial ? {} : { unbelt: ['blood_vial'], scrolls: [] });
        const t = startFight(hero, ['skeleton_soldier']);
        for (const p of t.enemies[0]!.parts) p.hp = p.maxHp = 1000;
        inflict(t.f, { actor: t.enemies[0]!, target: t.heroC, amount: 9999, damageType: 'blunt', part: part(t.heroC, 'head'), crit: false, source: 'skill', raw: true, noInjuries: true });
        expect(t.hero.body.deathsDoor).toBe(true);
        actNext(t, t.heroC);
        const events = t.step();
        if (vial && origin !== 'occultist') {
          expect(eventsOf(events, 'itemUsed')[0], origin).toMatchObject({ baseId: 'blood_vial' });
          expect(t.hero.body.deathsDoor).toBe(false);
        } else if (!vial) {
          expect(eventsOf(events, 'itemUsed'), origin).toEqual([]);
          expect(eventsOf(events, 'skillUsed').length + eventsOf(events, 'spellCast').length, origin).toBeGreaterThan(0);
        }
      }
    }
  });

  it('a hero whose max HP falls as he dies leaves a body within that max', () => {
    // tools' sim:balance case: the hit that mangles the shield arm takes the shield's "+max HP" with it, and the
    // stress of that wound stops a heart already at Death's Door. Nothing refreshed a dead hero, so his parts
    // kept more HP than their new max.
    let lowered = 0;
    for (let seed = 1; seed <= 80; seed++) {
      const hero = makeHero('templar', { seed });
      hero.inventory.equipment.offHand!.affixes = [{ affixId: 'vital', tier: 5, values: [30] }];
      // A plain soldier: nothing he does frightens by itself, so only a wound (or a crit) stops the heart.
      const t = startFight(hero, ['skeleton_soldier'], { seed });
      const before = computeStats(t.hero, { light: t.state.light }).stats.maxHp;
      for (const p of t.enemies[0]!.parts) p.hp = p.maxHp = 1000;
      // Full to the brim at the raised max; then Death's Door through the torso, one hit left in the shield arm,
      // a heart one fright from stopping.
      for (const p of t.heroC.parts) {
        p.hp = p.maxHp;
        t.hero.body.parts[p.id as 'head'].hp = p.maxHp;
      }
      t.heroC.hp = t.heroC.maxHp;
      inflict(t.f, { actor: t.enemies[0]!, target: t.heroC, amount: 9999, damageType: 'blunt', part: part(t.heroC, 'torso'), crit: false, source: 'skill', raw: true, noInjuries: true, noDeathblow: true });
      t.hero.body.parts.armL.hp = 1;
      part(t.heroC, 'armL').hp = 1;
      t.heroC.hp = t.heroC.parts.reduce((n, p) => n + p.hp, 0);
      t.hero.mind.stress = 199;
      t.heroC.stress = 199;
      t.hero.tactics = [];
      t.state.tactics = [];
      setHeroStat(t, 'deathblowResist', 95);
      t.run(40);
      if (t.heroC.alive) continue;
      const after = computeStats(t.hero, { light: t.state.light }).stats.maxHp;
      if (after < before) lowered += 1;
      for (const id of ['head', 'torso', 'armL', 'armR', 'legL', 'legR'] as const) expect(t.hero.body.parts[id].hp, `seed ${seed} ${id}`).toBeLessThanOrEqual(partMaxHp(after, id));
    }
    expect(lowered).toBeGreaterThan(0);
  });

  it('what the plates show always has an event (ui-battle #432): which bleed ended, essence and part maxima after a recompute, every part a phase heals', () => {
    const { removeStatuses, runAction, skillAction } = await_effects;
    // Two bleeds side by side: the expiry names its severity.
    const t = startFight('templar', ['skeleton_soldier']);
    for (const p of t.enemies[0]!.parts) p.hp = p.maxHp = 1000;
    // (Pushed in directly: whether a bleed takes is the business of another test.)
    t.heroC.statuses.push({ status: 'bleed', severity: 'light', duration: 3, stacks: 1, potency: 2, part: 'armL' }, { status: 'bleed', severity: 'heavy', duration: -1, stacks: 1, potency: 3, part: 'torso' });
    expect(t.heroC.statuses.filter((x) => x.status === 'bleed').map((x) => x.severity).sort()).toEqual(['heavy', 'light']);
    t.f.out.length = 0;
    removeStatuses(t.f, t.heroC, ['bleed'], 'light');
    expect(eventsOf(t.f.out, 'statusExpired')).toEqual([{ type: 'statusExpired', target: 'hero', status: 'bleed', by: 'cleanse', severity: 'light' }]);

    // A concussion lowers Intellect and with it the essence the hero can hold: the clamp is an `essence` event.
    const o = startFight('occultist', ['skeleton_soldier']);
    expect(o.heroC.essence).toBe(o.heroC.maxEssence);
    const maxBefore = o.heroC.maxEssence;
    runAction(o.f, o.enemies[0]!, skillAction({ ...getSkill('enemy_shield_shove'), effects: [{ kind: 'wound', wound: 'concussion' }] }), [o.heroC], 'skill');
    expect(o.heroC.maxEssence).toBeLessThan(maxBefore);
    expect(eventsOf(o.f.out, 'essence')).toEqual([{ type: 'essence', target: 'hero', delta: o.heroC.maxEssence - maxBefore, essence: o.heroC.maxEssence }]);

    // An infection takes a tenth of max HP: every part reports its new maximum, hurt or not.
    const i = startFight('templar', ['skeleton_soldier']);
    i.hero.body.parts.armL.hp -= 5;
    part(i.heroC, 'armL').hp -= 5;
    i.heroC.hp -= 5;
    const maxima = i.heroC.parts.map((p) => p.maxHp);
    runAction(i.f, i.enemies[0]!, skillAction({ ...getSkill('enemy_shield_shove'), effects: [{ kind: 'wound', wound: 'infection' }] }), [i.heroC], 'skill');
    const told = eventsOf(i.f.out, 'partDamaged').filter((e) => e.target === 'hero');
    for (const [k, p] of i.heroC.parts.entries()) {
      if (p.maxHp === maxima[k]) continue;
      expect(told.find((e) => e.part === p.id), `partDamaged for ${p.id}`).toMatchObject({ hp: p.hp, maxHp: p.maxHp });
    }
    expect(told.find((e) => e.part === 'armL')).toMatchObject({ hp: i.hero.body.parts.armL.hp });
    expect(i.heroC.parts.some((p, k) => p.maxHp < (maxima[k] as number))).toBe(true);

    // A phase that heals says so for every part it mends, not only the vital ones.
    const b = startFight('templar', ['red_bride'], { context: { canFlee: false } });
    const bride = b.enemies[0]!;
    const limb = bride.parts.find((p) => !p.vital && p.maxHp > 2)!;
    limb.hp = 1;
    bride.hp = bride.parts.reduce((n, p) => n + p.hp, 0);
    const vital = bride.parts.find((p) => p.vital)!;
    b.f.out.length = 0;
    // Down through both thresholds: the second phase heals.
    for (let k = 0; k < 40 && (bride.phase ?? -1) < 1; k++) inflict(b.f, { actor: b.heroC, target: bride, amount: 12, damageType: 'pierce', part: vital.hp > 0 ? vital : bride.parts.find((p) => p.vital && p.hp > 0)!, crit: false, source: 'skill', raw: true });
    expect(eventsOf(b.f.out, 'heal').some((e) => e.target === bride.id && e.source === 'trigger')).toBe(true);
    expect(limb.hp).toBeGreaterThan(1);
    expect(eventsOf(b.f.out, 'partDamaged').filter((e) => e.target === bride.id && e.part === limb.id).pop()).toMatchObject({ hp: limb.hp });
  });

  it('a boss holds its ground: a point-blank shot does not throw it behind its servants', () => {
    const { runAction, skillAction } = await_effects;
    const shot = { ...skillAction(getSkill('point_blank')), accuracy: 1000, effects: getSkill('point_blank').effects.map((e) => (e.kind === 'move' ? { ...e, chance: 1 } : e)) };
    const t = startFight('hunter', ['red_bride', 'vampire_thrall'], { context: { canFlee: false } });
    const [bride, thrall] = t.enemies as [Combatant, Combatant];
    for (const c of t.enemies) for (const p of c.parts) p.hp = p.maxHp = 1000;
    runAction(t.f, t.heroC, shot, [bride], 'skill', { damage: [1, 1], damageType: 'pierce', riders: [] });
    expect([bride.rank, thrall.rank]).toEqual([1, 2]);
    expect(eventsOf(t.f.out, 'move')).toEqual([]);
    // Anything else still flies.
    const k = startFight('hunter', ['grave_knight', 'skeleton_soldier']);
    for (const c of k.enemies) for (const p of c.parts) p.hp = p.maxHp = 1000;
    runAction(k.f, k.heroC, shot, [k.enemies[0]!], 'skill', { damage: [1, 1], damageType: 'pierce', riders: [] });
    expect(k.enemies.map((c) => c.rank)).toEqual([2, 1]);
  });
});
describe('R5 and the limits of one enemy (ruling #709)', () => {
  it('the dark loses patience from a hero turn set by the kind of fight: +25% damage per further turn for both sides, creatures stop healing and regenerating', async () => {
    const { escalation } = await import('./index');
    const { heal } = await import('./damage');
    const { ESCALATION_START, ESCALATION_STEP } = await import('./tuning');
    expect(ESCALATION_START).toEqual({ standard: 10, elite: 13, boss: 15 });
    expect(ESCALATION_STEP).toBe(0.25);
    // The start follows the highest tier that stands in the fight.
    expect(escalation(startFight('templar', ['grave_knight', 'skeleton_soldier']).state).startsAtTurn).toBe(13);
    expect(escalation(startFight('templar', ['bone_warden']).state).startsAtTurn).toBe(15);
    const t = startFight('templar', ['ghoul']);
    const ghoul = t.enemies[0]!;
    for (const p of ghoul.parts) p.hp = p.maxHp = 1000;
    ghoul.hp = ghoul.maxHp = ghoul.parts.length * 1000;
    const hit = (target: Combatant, actor: Combatant): number => {
      t.f.out.length = 0;
      inflict(t.f, { actor, target, amount: 20, damageType: 'pierce', part: part(target, 'torso'), crit: false, source: 'skill', raw: true, noInjuries: true, noDeathblow: true });
      return eventsOf(t.f.out, 'damage')[0]!.amount;
    };
    expect(escalation(t.state)).toEqual({ active: false, damageBonus: 0, startsAtTurn: 10, heroTurn: 1, regenStopped: false });
    t.heroC.turns = 8; // 8 done: the 9th turn is the last quiet one
    expect(escalation(t.state)).toMatchObject({ active: false, heroTurn: 9 });
    expect(hit(ghoul, t.heroC)).toBe(20);
    ghoul.parts[0]!.hp -= 100;
    ghoul.hp -= 100;
    expect(heal(t.f, ghoul, 10, 'skill')).toBe(10);
    t.heroC.turns = 9; // the 10th turn
    expect(escalation(t.state)).toEqual({ active: true, damageBonus: 0.25, startsAtTurn: 10, heroTurn: 10, regenStopped: true });
    expect(hit(ghoul, t.heroC)).toBe(25);
    expect(hit(t.heroC, ghoul)).toBe(25);
    expect(heal(t.f, ghoul, 10, 'skill')).toBe(0);
    t.heroC.turns = 12;
    expect(escalation(t.state)).toMatchObject({ damageBonus: 1, heroTurn: 13 });
    expect(hit(ghoul, t.heroC)).toBe(40);
    // What the hero does for himself still works: his hand, and his own regeneration.
    expect(heal(t.f, t.heroC, 5, 'item')).toBeGreaterThan(0);
    t.heroC.statuses.push({ status: 'regen', duration: 3, stacks: 1, potency: 5 });
    ghoul.statuses.push({ status: 'regen', duration: 3, stacks: 1, potency: 5 });
    t.hero.tactics = [];
    t.state.tactics = [];
    actNext(t, t.heroC);
    expect(eventsOf(t.step(), 'heal').filter((e) => e.source === 'status').map((e) => e.target)).toEqual(['hero']);
    actNext(t, ghoul);
    expect(eventsOf(t.step(), 'heal').filter((e) => e.source === 'status' && e.target === ghoul.id)).toEqual([]);
  });

  it('a creature does not spend its turn mending what can no longer mend (rev-sim #1134)', async () => {
    const { planCreature } = await import('./enemy-ai');
    const mender = (turns: number): Set<string> => {
      const used = new Set<string>();
      for (let seed = 1; seed <= 60; seed++) {
        const t = startFight('templar', ['skeleton_soldier', 'crypt_acolyte'], { seed });
        const [soldier, acolyte] = t.enemies as [Combatant, Combatant];
        // A badly hurt ally: the acolyte's mend is worth a turn, until nothing of theirs heals.
        for (const p of soldier.parts) p.hp = Math.max(1, Math.floor(p.maxHp * 0.3));
        soldier.hp = soldier.parts.reduce((n, p) => n + p.hp, 0);
        t.heroC.turns = turns;
        for (const k of Object.keys(acolyte.cooldowns)) acolyte.cooldowns[k] = 0;
        const plan = planCreature(t.f, acolyte);
        if (plan) used.add(plan.skill.id);
      }
      return used;
    };
    const heals = (ids: Set<string>): string[] => [...ids].filter((id) => getSkill(id as Parameters<typeof getSkill>[0]).effects.some((e) => e.kind === 'heal' || (e.kind === 'status' && e.status === 'regen')));
    expect(heals(mender(0)).length).toBeGreaterThan(0);
    expect(heals(mender(12))).toEqual([]);
  });

  it('the Door grows heavier with it: each step takes 10 points from the chance to refuse a deathblow', async () => {
    const { ESCALATION_DOOR_STEP } = await import('./tuning');
    expect(ESCALATION_DOOR_STEP).toBe(10);
    const refused = (turns: number): number => {
      let n = 0;
      for (let seed = 1; seed <= 300; seed++) {
        const t = startFight('templar', ['ghoul'], { seed });
        setHeroStat(t, 'deathblowResist', 60);
        t.hero.body.deathsDoor = true;
        t.heroC.turns = turns;
        inflict(t.f, { actor: t.enemies[0]!, target: t.heroC, amount: 5, damageType: 'pierce', part: part(t.heroC, 'torso'), crit: false, source: 'skill', raw: true, noInjuries: true });
        if (t.heroC.alive) n++;
      }
      return n / 300;
    };
    const quiet = refused(0);
    const late = refused(12); // four steps: 60 → 20
    expect(quiet).toBeGreaterThan(0.5);
    expect(quiet).toBeLessThan(0.7);
    expect(late).toBeGreaterThan(0.12);
    expect(late).toBeLessThan(0.28);
    // Far enough in, nothing is refused.
    expect(refused(20)).toBe(0);
  });

  it('the log says when it begins, once; what regenerates on their side stops, visibly', () => {
    const t = startFight('templar', ['ghoul']);
    const ghoul = t.enemies[0]!;
    for (const p of ghoul.parts) p.hp = p.maxHp = 100000;
    ghoul.stats.physDamage = -100;
    t.hero.tactics = [];
    t.state.tactics = [];
    t.heroC.turns = 7;
    t.heroC.statuses.push({ status: 'regen', duration: 99, stacks: 1, potency: 3 });
    ghoul.statuses.push({ status: 'regen', duration: 99, stacks: 1, potency: 3 });
    const lines: string[] = [];
    const expired: string[] = [];
    for (let i = 0; i < 12; i++) {
      for (const e of t.step()) {
        if (e.type === 'log' && /dark/i.test(e.text) && /patience|tired of waiting/.test(e.text)) lines.push(e.text);
        if (e.type === 'statusExpired' && e.status === 'regen') expired.push(e.target);
      }
    }
    expect(lines).toHaveLength(1);
    expect(expired).toEqual([ghoul.id]);
    expect(ghoul.statuses.some((x) => x.status === 'regen')).toBe(false);
    expect(t.heroC.statuses.some((x) => x.status === 'regen')).toBe(true);
    t.f.out.length = 0;
    expect(await_effects.applyStatus(t.f, ghoul, ghoul, { status: 'regen', duration: 2, potency: 5 })).toBe(false);
    expect(eventsOf(t.f.out, 'statusResisted')).toEqual([{ type: 'statusResisted', target: ghoul.id, status: 'regen', actor: ghoul.id }]);
    expect(await_effects.applyStatus(t.f, t.heroC, t.heroC, { status: 'regen', duration: 2, potency: 5 })).toBe(true);
  });

  it('one enemy can frighten only so much in one fight: the cap is per enemy and by tier', async () => {
    const { stressHeroBy } = await import('./damage');
    const { STRESS_CAP_PER_ENEMY } = await import('./tuning');
    const t = startFight('templar', ['grave_knight', 'skeleton_soldier']);
    const [knight, soldier] = t.enemies as [Combatant, Combatant];
    setHeroStat(t, 'stressResist', 0);
    const before = t.hero.mind.stress;
    for (let i = 0; i < 20; i++) stressHeroBy(t.f, 9, 'attack', knight);
    expect(t.hero.mind.stress - before).toBe(STRESS_CAP_PER_ENEMY.elite);
    expect(t.state.tally?.stressBy?.[knight.id]).toBe(STRESS_CAP_PER_ENEMY.elite);
    // Another enemy has its own measure.
    for (let i = 0; i < 20; i++) stressHeroBy(t.f, 9, 'attack', soldier);
    expect(t.hero.mind.stress - before).toBe(STRESS_CAP_PER_ENEMY.elite + STRESS_CAP_PER_ENEMY.normal);
    stressHeroBy(t.f, 7, 'wound');
    expect(t.hero.mind.stress - before).toBe(STRESS_CAP_PER_ENEMY.elite + STRESS_CAP_PER_ENEMY.normal + 7);
    // Relief is never capped.
    stressHeroBy(t.f, -5, 'relief');
    expect(t.hero.mind.stress - before).toBe(STRESS_CAP_PER_ENEMY.elite + STRESS_CAP_PER_ENEMY.normal + 2);
  });

  it('one fight can frighten only so much, from every source together: 60 standard, 80 elite, 100 boss (ruling #939)', async () => {
    const { stressHeroBy } = await import('./damage');
    const { FIGHT_STRESS_BUDGET } = await import('./tuning');
    expect(FIGHT_STRESS_BUDGET).toEqual({ standard: 60, elite: 80, boss: 100 });
    for (const [enemies, kind] of [[['skeleton_soldier', 'skeleton_archer'], 'standard'], [['grave_knight', 'skeleton_soldier'], 'elite'], [['bone_warden'], 'boss']] as const) {
      const t = startFight('templar', [...enemies]);
      setHeroStat(t, 'stressResist', -50);
      const before = t.hero.mind.stress;
      // Wounds, Death's Door, the dark, an affliction's gnawing and the enemies' dread all draw on the same budget.
      for (let i = 0; i < 12; i++) {
        stressHeroBy(t.f, 6, 'wound');
        stressHeroBy(t.f, 6, 'deathsDoor');
        stressHeroBy(t.f, 3, 'darkness');
        stressHeroBy(t.f, 4, 'affliction');
        stressHeroBy(t.f, 5, 'attack', t.enemies[0]!);
      }
      expect(t.hero.mind.stress - before).toBe(FIGHT_STRESS_BUDGET[kind]);
      expect(t.state.tally?.stressTotal).toBe(FIGHT_STRESS_BUDGET[kind]);
      // Spent: nothing more lands, and no event claims it did.
      t.f.out.length = 0;
      stressHeroBy(t.f, 20, 'wound');
      expect(eventsOf(t.f.out, 'stress')).toEqual([]);
      // Relief still works, and does not buy the budget back.
      stressHeroBy(t.f, -10, 'relief');
      stressHeroBy(t.f, 20, 'wound');
      expect(t.hero.mind.stress - before).toBe(FIGHT_STRESS_BUDGET[kind] - 10);
    }
  });

  it('a stress event names its reason and, when someone did it, who (contract-11)', async () => {
    const { stressHeroBy } = await import('./damage');
    const t = startFight('templar', ['grave_knight']);
    const knight = t.enemies[0]!;
    t.f.out.length = 0;
    stressHeroBy(t.f, 5, 'attack', knight);
    stressHeroBy(t.f, 5, 'wound');
    expect(eventsOf(t.f.out, 'stress').map((e) => [e.reason, e.actor])).toEqual([['attack', knight.id], ['wound', undefined]]);
    // Entering Death's Door has its own reason.
    t.f.out.length = 0;
    inflict(t.f, { actor: knight, target: t.heroC, amount: 9999, damageType: 'pierce', part: part(t.heroC, 'torso'), crit: false, source: 'skill', raw: true, noInjuries: true, noDeathblow: true });
    expect(t.hero.body.deathsDoor).toBe(true);
    expect(eventsOf(t.f.out, 'stress').filter((e) => e.reason === 'deathsDoor')).toHaveLength(1);
  });

  it('the cap counts the stress that lands: a vulnerable mind fills it sooner, never past it (rev-sim #856)', async () => {
    const { stressHeroBy } = await import('./damage');
    const { STRESS_CAP_PER_ENEMY } = await import('./tuning');
    const t = startFight('templar', ['bone_rat_swarm', 'bone_rat_swarm']);
    const [rat, other] = t.enemies as [Combatant, Combatant];
    setHeroStat(t, 'stressResist', -50); // every fright lands half as hard again
    const before = t.hero.mind.stress;
    stressHeroBy(t.f, 15, 'attack', rat); // 15 raw would land 23: the minion's whole measure (15) lands, no more
    expect(t.hero.mind.stress - before).toBe(STRESS_CAP_PER_ENEMY.minion);
    expect(t.state.tally?.stressBy?.[rat.id]).toBe(STRESS_CAP_PER_ENEMY.minion);
    stressHeroBy(t.f, 15, 'attack', rat); // spent
    expect(t.hero.mind.stress - before).toBe(STRESS_CAP_PER_ENEMY.minion);
    // Two large packets from another enemy: 6 raw lands 9, then only the remaining 6.
    stressHeroBy(t.f, 6, 'attack', other);
    expect(t.state.tally?.stressBy?.[other.id]).toBe(9);
    stressHeroBy(t.f, 40, 'attack', other);
    expect(t.state.tally?.stressBy?.[other.id]).toBe(STRESS_CAP_PER_ENEMY.minion);
    expect(t.hero.mind.stress - before).toBe(2 * STRESS_CAP_PER_ENEMY.minion);
    // A resistant mind: 10 raw at 50% lands 5 and costs 5 of the measure.
    const r = startFight('templar', ['skeleton_soldier']);
    setHeroStat(r, 'stressResist', 50);
    stressHeroBy(r.f, 10, 'attack', r.enemies[0]!);
    expect(r.state.tally?.stressBy?.[r.enemies[0]!.id]).toBe(5);
  });

  it('what the landing sets off does not refund the measure: a virtue at 100 still costs the enemy its count', async () => {
    const { stressHeroBy } = await import('./damage');
    let virtues = 0;
    for (let seed = 1; seed <= 40 && virtues === 0; seed++) {
      const t = startFight(makeHero('templar', { seed }), ['skeleton_soldier'], { seed });
      const foe = t.enemies[0]!;
      setHeroStat(t, 'stressResist', 0);
      t.hero.mind.stress = 99;
      t.heroC.stress = 99;
      stressHeroBy(t.f, 6, 'attack', foe);
      // Whatever the resolve test gave, six landed and six are counted.
      expect(t.state.tally?.stressBy?.[foe.id], `seed ${seed}`).toBe(6);
      if (t.hero.mind.virtue) {
        virtues += 1;
        expect(t.hero.mind.stress).toBeLessThan(105); // the virtue's relief lowered the mind…
        expect(eventsOf(t.f.out, 'virtue')).toHaveLength(1);
        // …and the enemy's measure went on counting from 6, not from a negative net change.
        stressHeroBy(t.f, 100, 'attack', foe);
        expect(t.state.tally?.stressBy?.[foe.id]).toBe(25);
      }
    }
    expect(virtues).toBe(1);
    // A heart attack resets the mind; the count holds what landed before the reset.
    const h = startFight('templar', ['bone_warden'], { context: { canFlee: false } });
    setHeroStat(h, 'stressResist', 0);
    h.hero.mind.stress = 190;
    h.heroC.stress = 190;
    stressHeroBy(h.f, 30, 'attack', h.enemies[0]!);
    expect(eventsOf(h.f.out, 'heartAttack')).toHaveLength(1);
    expect(h.state.tally?.stressBy?.[h.enemies[0]!.id]).toBe(10); // 190 → 200: ten landed
  });

  it('a blow that lands always does at least 1 through any armour and guard', () => {
    const t = startFight('occultist', ['grave_knight']);
    const knight = t.enemies[0]!;
    for (const p of knight.parts) p.armor = 500;
    knight.statuses.push({ status: 'guard', duration: 2, stacks: 1, potency: 90 });
    const out = inflict(t.f, { actor: t.heroC, target: knight, amount: 3, damageType: 'pierce', part: part(knight, 'torso'), crit: false, source: 'skill' });
    expect(out.dealt).toBe(1);
  });
});
