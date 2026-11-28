/**
 * Keystone rule flags the engine owns (docs/systems/character.md §6 "who implements what"), exercised through
 * the real tree nodes: berserker_heart, ghoul_hunger, lantern_bearer, blood_magic, martyrdom, eldritch_sight.
 */
import { describe, expect, it } from 'vitest';
import type { KeystoneId } from '../../data/ids';
import { getSkill } from '../../data/skills';
import type { Combatant, CombatantPart, Hero } from '../types';
import { inflict } from './damage';
import { partOf } from './fight';
import { availableSkills, checkSpellRequirements, command, evaluateTactics, fleeChance } from './index';
import { effStat } from './stats';
import { actNext, eventsOf, makeHero, startFight } from './testkit';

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
