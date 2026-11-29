/**
 * Statuses (the thirteen of the GDD and `drowning`), stress and the mind, ripostes, lifesteal, triggers, light and ambush.
 */
import { describe, expect, it } from 'vitest';
import { STATUSES, STRESS_RESOLVE_THRESHOLD } from '../../data/ids';
import { getSkill } from '../../data/skills';
import { getAfflictionDef } from '../../data/body';
import type { Combatant, CombatantPart, Effect } from '../types';
import { inflict, stressHeroBy } from './damage';
import { applyStatus, fireTriggers, removeStatuses, runAction, skillAction } from './effects';
import type { ActionDef } from './effects';
import { partOf } from './fight';
import { effStat, speedOf } from './stats';
import { actNext, eventsOf, makeHero, restore, setHeroStat, startFight } from './testkit';
import { FIGHT_STRESS_BUDGET, STUN_IMMUNITY_KEY } from './tuning';

const part = (c: Combatant, id: string): CombatantPart => partOf(c, id as never) as CombatantPart;
const action = (effects: Effect[], extra: Partial<ActionDef> = {}): ActionDef => ({ name: 'test', target: { side: 'enemy', ranks: [1, 2, 3, 4], scope: 'single' }, effects, kind: 'skill', melee: true, ...extra });

/** Step until `c` has taken `n` more turns. */
function turnsOf(t: ReturnType<typeof startFight>, c: Combatant, n: number): import('../types').CombatEvent[] {
  const out: import('../types').CombatEvent[] = [];
  const target = c.turns + n;
  for (let i = 0; i < 200 && c.alive && c.turns < target && !t.state.outcome; i++) {
    actNext(t, c);
    for (const e of t.step()) out.push(e);
  }
  return out;
}

describe('applying and resisting', () => {
  it('every status can be applied and shows up in an event', () => {
    for (const status of STATUSES) {
      const t = startFight('templar', ['blood_cultist']);
      const foe = t.enemies[0]!;
      expect(applyStatus(t.f, t.heroC, foe, { status, duration: 2 })).toBe(true);
      expect(foe.statuses.map((s) => s.status)).toEqual([status]);
      expect(eventsOf(t.f.out, 'statusApplied')[0]).toMatchObject({ target: foe.id, status, duration: 2, stacks: 1, actor: t.heroC.id });
      expect(removeStatuses(t.f, foe, [status])).toBe(1);
      expect(foe.statuses).toHaveLength(0);
      expect(eventsOf(t.f.out, 'statusExpired')[0]).toMatchObject({ status, by: 'cleanse' });
    }
  });

  it('resists lower the chance; a resist of 100 is immunity (bones do not bleed)', () => {
    const t = startFight('templar', ['skeleton_soldier', 'blood_cultist'], { seed: 9 });
    const [skeleton, cultist] = t.enemies as [Combatant, Combatant];
    for (let i = 0; i < 50; i++) expect(applyStatus(t.f, t.heroC, skeleton, { status: 'bleed', severity: 'light', duration: 3 })).toBe(false);
    expect(skeleton.statuses).toHaveLength(0);
    expect(eventsOf(t.f.out, 'statusResisted')).toHaveLength(50);
    cultist.stats.resistBlight = 50;
    let landed = 0;
    for (let i = 0; i < 2000; i++) {
      cultist.statuses = [];
      if (applyStatus(t.f, t.heroC, cultist, { status: 'blight', duration: 3 })) landed += 1;
    }
    expect(landed / 2000).toBeGreaterThan(0.45);
    expect(landed / 2000).toBeLessThan(0.55);
    // statusChance of the applier works against the resistance.
    setHeroStat(t, 'statusChance', 30);
    landed = 0;
    for (let i = 0; i < 2000; i++) {
      cultist.statuses = [];
      if (applyStatus(t.f, t.heroC, cultist, { status: 'blight', duration: 3 })) landed += 1;
    }
    expect(landed / 2000).toBeGreaterThan(0.75);
    // Buffs are never resisted.
    cultist.stats.resistBleed = 100;
    expect(applyStatus(t.f, cultist, cultist, { status: 'frenzy', duration: 3 })).toBe(true);
  });

  it('stacking: light bleeds never stack, heavy ones and blight do up to their cap, refreshes keep the longer time', () => {
    const t = startFight('templar', ['blood_cultist']);
    const foe = t.enemies[0]!;
    for (let i = 0; i < 4; i++) applyStatus(t.f, t.heroC, foe, { status: 'bleed', severity: 'light', duration: 3 });
    for (let i = 0; i < 4; i++) applyStatus(t.f, t.heroC, foe, { status: 'bleed', severity: 'heavy', duration: -1 });
    for (let i = 0; i < 9; i++) applyStatus(t.f, t.heroC, foe, { status: 'blight', duration: 3 });
    const light = foe.statuses.find((s) => s.status === 'bleed' && s.severity === 'light')!;
    const heavy = foe.statuses.find((s) => s.status === 'bleed' && s.severity === 'heavy')!;
    const blight = foe.statuses.find((s) => s.status === 'blight')!;
    expect(light.stacks).toBe(1);
    expect(heavy.stacks).toBe(2);
    expect(heavy.duration).toBe(-1);
    expect(blight.stacks).toBe(5);
    applyStatus(t.f, t.heroC, foe, { status: 'marked', duration: 2 });
    applyStatus(t.f, t.heroC, foe, { status: 'marked', duration: 5 });
    applyStatus(t.f, t.heroC, foe, { status: 'marked', duration: 1 });
    expect(foe.statuses.filter((s) => s.status === 'marked')).toHaveLength(1);
    expect(foe.statuses.find((s) => s.status === 'marked')!.duration).toBe(5);
    // A bandage-style cleanse leaves the heavy bleed.
    removeStatuses(t.f, foe, ['bleed'], 'light');
    expect(foe.statuses.filter((s) => s.status === 'bleed').map((s) => s.severity)).toEqual(['heavy']);
    removeStatuses(t.f, foe, 'negative');
    expect(foe.statuses).toHaveLength(0);
  });

  it('stun: elites and bosses shrug most of it off, and nobody is stunned twice in a row', () => {
    const t = startFight('templar', ['blood_cultist', 'vicar_sanguis'], { seed: 14 });
    const [cultist, boss] = t.enemies as [Combatant, Combatant];
    let onBoss = 0;
    for (let i = 0; i < 2000; i++) {
      boss.statuses = [];
      if (applyStatus(t.f, t.heroC, boss, { status: 'stun', duration: 1 })) onBoss += 1;
    }
    expect(onBoss / 2000).toBeGreaterThan(0.34);
    expect(onBoss / 2000).toBeLessThan(0.46);
    expect(applyStatus(t.f, t.heroC, cultist, { status: 'stun', duration: 1 })).toBe(true);
    const events = turnsOf(t, cultist, 1);
    expect(eventsOf(events, 'turnSkipped')[0]).toMatchObject({ actor: cultist.id, reason: 'stun' });
    expect(eventsOf(events, 'skillUsed').filter((e) => e.actor === cultist.id)).toHaveLength(0);
    expect(eventsOf(events, 'statusExpired').some((e) => e.status === 'stun' && e.by === 'time')).toBe(true);
    expect(cultist.cooldowns[STUN_IMMUNITY_KEY]).toBeGreaterThan(0);
    expect(applyStatus(t.f, t.heroC, cultist, { status: 'stun', duration: 1 })).toBe(false);
    turnsOf(t, cultist, 2);
    expect(cultist.cooldowns[STUN_IMMUNITY_KEY]).toBeUndefined();
    expect(applyStatus(t.f, t.heroC, cultist, { status: 'stun', duration: 1 })).toBe(true);
  });
});

describe('what statuses do', () => {
  it('bleed, blight and burn tick at the start of the bearer turn and run out', () => {
    const t = startFight('templar', ['blood_cultist'], { seed: 3 });
    const foe = t.enemies[0]!;
    for (const p of foe.parts) p.hp = p.maxHp = 500;
    foe.hp = foe.maxHp = 3000;
    applyStatus(t.f, undefined, foe, { status: 'bleed', severity: 'light', duration: 3, potency: 2 });
    applyStatus(t.f, undefined, foe, { status: 'blight', duration: 2, potency: 3, stacks: 2 });
    applyStatus(t.f, undefined, foe, { status: 'burn', duration: 1, potency: 10 });
    foe.stats.resistFire = 50; // a resist also halves what the fire does each turn
    const first = turnsOf(t, foe, 1);
    const ticks = eventsOf(first, 'damage').filter((e) => e.source === 'status' && e.target === foe.id);
    expect(ticks.map((e) => [e.damageType, e.amount])).toEqual([['slash', 2], ['blight', 6], ['fire', 5]]);
    expect(eventsOf(first, 'statusTicked').map((e) => e.status)).toEqual(['bleed', 'blight', 'burn']);
    expect(eventsOf(first, 'statusExpired').map((e) => e.status)).toEqual(['burn']);
    const second = turnsOf(t, foe, 1);
    expect(eventsOf(second, 'damage').filter((e) => e.source === 'status' && e.target === foe.id)).toHaveLength(2);
    const third = turnsOf(t, foe, 1);
    expect(eventsOf(third, 'damage').filter((e) => e.source === 'status' && e.target === foe.id).map((e) => e.damageType)).toEqual(['slash']);
    expect(foe.statuses).toHaveLength(0);
  });

  it('a creature can bleed out', () => {
    const t = startFight('templar', ['blood_cultist'], { seed: 3 });
    const foe = t.enemies[0]!;
    part(foe, 'torso').hp = 2;
    foe.hp = foe.parts.reduce((n, p) => n + p.hp, 0);
    applyStatus(t.f, t.heroC, foe, { status: 'bleed', severity: 'heavy', duration: -1, potency: 3 });
    const events = turnsOf(t, foe, 1);
    expect(eventsOf(events, 'death')[0]).toMatchObject({ target: foe.id, cause: 'bleed' });
    expect(t.state.outcome).toBe('victory');
  });

  it("the hero is worn down to Death's Door by ticks but only a blow kills", () => {
    const t = startFight(makeHero('templar', { tactics: [{ id: 'wait', enabled: true, when: [{ kind: 'always' }], do: { kind: 'defend' } }] }), ['skeleton_soldier'], { seed: 5 });
    setHeroStat(t, 'deathblowResist', 0);
    setHeroStat(t, 'resistBleed', 0);
    setHeroStat(t, 'resistBlight', 0);
    setHeroStat(t, 'resistFire', 0);
    const foe = t.enemies[0]!;
    foe.stats.accuracy = -1000; // it keeps missing (5% floor aside, checked below)
    t.hero.body.parts.torso.hp = 3;
    part(t.heroC, 'torso').hp = 3;
    applyStatus(t.f, foe, t.heroC, { status: 'bleed', severity: 'heavy', duration: -1, potency: 4 });
    applyStatus(t.f, foe, t.heroC, { status: 'blight', duration: -1, potency: 4 });
    applyStatus(t.f, foe, t.heroC, { status: 'burn', duration: -1, potency: 4 });
    const events = turnsOf(t, t.heroC, 4);
    expect(t.hero.body.deathsDoor).toBe(true);
    expect(eventsOf(events, 'deathsDoor')[0]).toMatchObject({ entered: true });
    const blows = eventsOf(events, 'damage').filter((e) => e.target === 'hero' && e.source === 'skill');
    if (blows.length === 0) {
      expect(t.heroC.alive).toBe(true);
      expect(eventsOf(events, 'death').filter((e) => e.target === 'hero')).toHaveLength(0);
    }
  });

  it('regen heals at the start of the turn', () => {
    const t = startFight('templar', ['ghoul']);
    const foe = t.enemies[0]!;
    part(foe, 'torso').hp -= 6;
    foe.hp -= 6;
    applyStatus(t.f, foe, foe, { status: 'regen', duration: 2, potency: 4 });
    const events = turnsOf(t, foe, 1);
    expect(eventsOf(events, 'heal').find((e) => e.source === 'status')).toMatchObject({ target: foe.id, amount: 4 });
  });

  it('frostbite slows, blind and shocked spoil aim, marked exposes, frenzy and hallowed change the numbers', () => {
    const t = startFight('templar', ['blood_cultist']);
    const foe = t.enemies[0]!;
    const base = { speed: speedOf(t.state, foe), acc: effStat(t.state, foe, 'accuracy'), dodge: effStat(t.state, foe, 'dodge'), dmg: effStat(t.state, foe, 'damage'), taken: effStat(t.state, foe, 'damageTaken') };
    const withStatus = (status: (typeof STATUSES)[number]): void => {
      foe.statuses = [{ status, duration: 2, stacks: 1, potency: 1 }];
    };
    withStatus('frostbite');
    expect(speedOf(t.state, foe)).toBeCloseTo(base.speed * 0.75);
    expect(effStat(t.state, foe, 'dodge')).toBeLessThan(base.dodge);
    withStatus('blind');
    expect(effStat(t.state, foe, 'accuracy')).toBe(base.acc - 35);
    withStatus('shocked');
    expect(effStat(t.state, foe, 'accuracy')).toBe(base.acc - 10);
    withStatus('marked');
    expect(effStat(t.state, foe, 'damageTaken')).toBe(base.taken + 25);
    withStatus('frenzy');
    expect(effStat(t.state, foe, 'damage')).toBeCloseTo(base.dmg + 30);
    expect(speedOf(t.state, foe)).toBeCloseTo(base.speed * 1.15);
    expect(effStat(t.state, foe, 'damageTaken')).toBe(base.taken + 20);
    // Hallowed: steadier mind, and harder blows against the unclean only.
    const undead = startFight('templar', ['skeleton_soldier', 'blood_cultist']);
    const before = effStat(undead.state, undead.heroC, 'stressResist');
    undead.heroC.statuses = [{ status: 'hallowed', duration: 3, stacks: 1, potency: 1 }];
    expect(effStat(undead.state, undead.heroC, 'stressResist')).toBe(before + 30);
    const plain = effStat(undead.state, undead.heroC, 'damage', { other: undead.enemies[1]! });
    expect(effStat(undead.state, undead.heroC, 'damage', { other: undead.enemies[0]! })).toBeCloseTo(plain + 25);
  });

  it('shocked may cost the turn', () => {
    const t = startFight('templar', ['blood_cultist'], { seed: 2 });
    const foe = t.enemies[0]!;
    applyStatus(t.f, t.heroC, foe, { status: 'shocked', duration: 3, potency: 100 });
    const events = turnsOf(t, foe, 1);
    expect(eventsOf(events, 'turnSkipped')[0]).toMatchObject({ actor: foe.id, reason: 'stun' });
    expect(eventsOf(events, 'statusTicked')[0]).toMatchObject({ status: 'shocked' });
  });

  it('a guard set on your own turn covers every hit until your next turn is over', () => {
    const t = startFight('templar', ['skeleton_soldier'], { seed: 6 });
    t.hero.tactics = [{ id: 'g', enabled: true, when: [{ kind: 'turn', op: 'eq', value: 1 }], do: { kind: 'skill', skillId: 'brace' } }];
    t.state.tactics = t.hero.tactics;
    const mine = turnsOf(t, t.heroC, 1);
    expect(eventsOf(mine, 'skillUsed')[0]).toMatchObject({ skillId: 'brace', source: 'tactic' });
    expect(t.heroC.statuses.some((s) => s.status === 'guard')).toBe(true);
    expect(eventsOf(mine, 'statusExpired')).toHaveLength(0);
    // Two enemy turns later it still stands; it falls at the end of the hero's next turn.
    const foe = t.enemies[0]!;
    foe.stats.accuracy = 1000;
    const theirs = turnsOf(t, foe, 2);
    expect(t.heroC.statuses.some((s) => s.status === 'guard')).toBe(true);
    expect(eventsOf(theirs, 'block').length).toBeGreaterThanOrEqual(1);
    const next = turnsOf(t, t.heroC, 1);
    expect(eventsOf(next, 'statusExpired').some((e) => e.status === 'guard' && e.target === 'hero')).toBe(true);
    expect(t.heroC.statuses.some((s) => s.status === 'guard')).toBe(false);
  });

  it('a riposte answers melee attacks, hit or miss, and not arrows', () => {
    const t = startFight('templar', ['skeleton_soldier', 'skeleton_archer'], { seed: 10 });
    const [soldier, archer] = t.enemies as [Combatant, Combatant];
    t.heroC.statuses.push({ status: 'riposte', duration: 5, stacks: 1, potency: 75 });
    setHeroStat(t, 'accuracy', 1000);
    for (const p of soldier.parts) p.hp = p.maxHp = 500;
    const slash = skillAction(getSkill('enemy_rusty_slash'));
    runAction(t.f, soldier, { ...slash, accuracy: -1000 }, [t.heroC], 'skill');
    expect(eventsOf(t.f.out, 'miss').length + eventsOf(t.f.out, 'dodge').length).toBe(1);
    expect(eventsOf(t.f.out, 'riposte')[0]).toMatchObject({ actor: soldier.id, target: 'hero' });
    expect(eventsOf(t.f.out, 'damage').some((e) => e.target === soldier.id && e.actor === 'hero')).toBe(true);
    t.f.out.length = 0;
    runAction(t.f, archer, skillAction(getSkill('enemy_bone_arrow')), [t.heroC], 'skill');
    expect(eventsOf(t.f.out, 'riposte')).toHaveLength(0);
    // Creatures riposte too.
    t.f.out.length = 0;
    soldier.statuses.push({ status: 'riposte', duration: 2, stacks: 1, potency: 70 });
    soldier.stats.accuracy = 1000;
    runAction(t.f, t.heroC, { ...skillAction(getSkill('slash')), accuracy: 1000 }, [soldier], 'skill', { damage: [5, 5], damageType: 'slash', riders: [] });
    expect(eventsOf(t.f.out, 'riposte')[0]).toMatchObject({ actor: 'hero', target: soldier.id });
    expect(eventsOf(t.f.out, 'damage').some((e) => e.target === 'hero')).toBe(true);
  });
});

describe('stress and the mind', () => {
  it('stress attacks raise stress (less with stressResist), never HP', () => {
    const t = startFight('templar', ['crypt_acolyte'], { seed: 4 });
    const foe = t.enemies[0]!;
    setHeroStat(t, 'stressResist', 0);
    const hp = t.heroC.hp;
    runAction(t.f, foe, skillAction(getSkill('enemy_grave_whisper')), [t.heroC], 'skill');
    const gained = t.hero.mind.stress;
    expect(gained).toBeGreaterThanOrEqual(8);
    expect(t.heroC.hp).toBe(hp);
    expect(eventsOf(t.f.out, 'stress')[0]).toMatchObject({ target: 'hero', delta: gained, stress: gained, reason: 'attack' });
    expect(eventsOf(t.f.out, 'damage')).toHaveLength(0);
    setHeroStat(t, 'stressResist', 50);
    stressHeroBy(t.f, 20, 'attack');
    expect(t.hero.mind.stress).toBe(gained + 10);
    stressHeroBy(t.f, -5, 'relief');
    expect(t.hero.mind.stress).toBe(gained + 5);
  });

  it('at 100 the resolve is tested: an affliction or a virtue, announced', () => {
    let afflictions = 0;
    let virtues = 0;
    for (let seed = 1; seed <= 40; seed++) {
      // One fight cannot break a calm mind by itself (`FIGHT_STRESS_BUDGET`): he walks in frayed.
      const frayed = makeHero('templar');
      frayed.mind.stress = STRESS_RESOLVE_THRESHOLD - 40;
      const t = startFight(frayed, ['crypt_acolyte'], { seed });
      setHeroStat(t, 'stressResist', 0);
      stressHeroBy(t.f, 45, 'horror');
      expect(eventsOf(t.f.out, 'resolveTest')).toHaveLength(1);
      const a = eventsOf(t.f.out, 'affliction')[0];
      const v = eventsOf(t.f.out, 'virtue')[0];
      expect(!!a !== !!v).toBe(true);
      if (a) {
        afflictions += 1;
        expect(t.hero.mind.affliction).toBe(a.affliction);
      } else {
        virtues += 1;
        expect(t.hero.mind.virtue).toBe(v!.virtue);
      }
      // No second test while one is active.
      t.f.out.length = 0;
      stressHeroBy(t.f, 20, 'horror');
      expect(eventsOf(t.f.out, 'resolveTest')).toHaveLength(0);
    }
    expect(afflictions).toBeGreaterThan(virtues);
    expect(virtues).toBeGreaterThan(0);
  });

  it("at 200 the heart gives out: Death's Door, and death the second time", () => {
    // A heart attack needs a hero who walked in already frayed: a fight adds 60 / 80 / 100 at most.
    const calm = startFight('templar', ['crypt_acolyte'], { seed: 7 });
    setHeroStat(calm, 'stressResist', 0);
    stressHeroBy(calm.f, 250, 'horror');
    expect(eventsOf(calm.f.out, 'heartAttack')).toEqual([]);
    expect(calm.hero.mind.stress).toBe(FIGHT_STRESS_BUDGET.standard);
    const frayed = makeHero('templar');
    frayed.mind.stress = 170;
    const t = startFight(frayed, ['crypt_acolyte'], { seed: 7 });
    setHeroStat(t, 'stressResist', 0);
    stressHeroBy(t.f, 250, 'horror');
    expect(eventsOf(t.f.out, 'heartAttack')).toHaveLength(1);
    expect(t.hero.body.deathsDoor).toBe(true);
    expect(t.heroC.alive).toBe(true);
    expect(eventsOf(t.f.out, 'deathsDoor')[0]).toMatchObject({ entered: true });
    expect(t.hero.mind.stress).toBeLessThan(200);
    // The second one kills: the same hero, still at Death's Door, in his next fight.
    t.hero.mind.stress = 190;
    const next = startFight(t.hero, ['crypt_acolyte'], { seed: 8 });
    setHeroStat(next, 'stressResist', 0);
    expect(next.hero.body.deathsDoor).toBe(true);
    stressHeroBy(next.f, 250, 'horror');
    expect(next.heroC.alive).toBe(false);
    expect(eventsOf(next.f.out, 'death')[0]).toMatchObject({ target: 'hero', cause: 'heartAttack' });
  });

  it('an afflicted hero sometimes acts on its own and gains stress every turn', () => {
    const seen = new Set<string>();
    let stressTicks = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const hero = makeHero('templar');
      hero.mind.stress = 120;
      hero.mind.affliction = seed % 2 ? 'irrational' : 'fearful';
      const t = startFight(hero, ['skeleton_soldier', 'skeleton_soldier'], { seed });
      for (const p of t.enemies.flatMap((e) => e.parts)) p.hp = p.maxHp = 500;
      const events = turnsOf(t, t.heroC, 3);
      for (const e of eventsOf(events, 'turnSkipped')) if (e.reason === 'affliction') seen.add('skip');
      for (const e of eventsOf(events, 'skillUsed')) if (e.source === 'affliction') seen.add(e.skillId === 'flee' ? 'flee' : e.targets[0] === 'hero' ? 'self' : 'random');
      stressTicks += eventsOf(events, 'stress').filter((e) => e.reason === 'affliction').length;
    }
    expect(getAfflictionDef('irrational').actOut).toContain('attackSelf');
    expect([...seen].sort()).toEqual(['flee', 'random', 'self', 'skip']);
    expect(stressTicks).toBeGreaterThan(60);
  });

  it('a hopeless hero refuses the remedy', () => {
    let refused = 0;
    for (let seed = 1; seed <= 80 && refused === 0; seed++) {
      const hero = makeHero('templar');
      hero.mind.stress = 120;
      hero.mind.affliction = 'hopeless';
      hero.body.parts.torso.hp = 4;
      hero.body.parts.armL.hp = 2;
      hero.body.parts.legL.hp = 2;
      hero.body.parts.legR.hp = 2;
      const t = startFight(hero, ['skeleton_soldier'], { seed });
      t.enemies[0]!.stats.accuracy = -1000;
      const events = turnsOf(t, t.heroC, 1);
      if (eventsOf(events, 'turnSkipped').some((e) => e.reason === 'affliction') && eventsOf(events, 'itemUsed').length === 0 && events.some((e) => e.type === 'log' && /remedy|healed/.test(e.text))) refused += 1;
    }
    expect(refused).toBe(1);
  });

  it('creatures have no mind to break: stress only makes them falter when the skill names their kind', () => {
    const t = startFight(makeHero('gravedigger'), ['skeleton_soldier', 'blood_cultist'], { seed: 3 });
    const [skeleton, cultist] = t.enemies as [Combatant, Combatant];
    for (const c of t.enemies) for (const p of c.parts) p.hp = p.maxHp = 500;
    skeleton.gauge = 900;
    cultist.gauge = 900;
    // The grave-dread alone (Bury's blow to the knees slows anything, living or dead: that is another effect).
    const base = skillAction(getSkill('bury'));
    const bury = { ...base, accuracy: 1000, effects: base.effects.filter((e) => e.kind !== 'gauge') };
    runAction(t.f, t.heroC, bury, [skeleton], 'skill', { damage: [8, 8], damageType: 'blunt', riders: [] });
    expect(eventsOf(t.f.out, 'gauge')[0]).toMatchObject({ target: skeleton.id, actor: 'hero' });
    expect(skeleton.gauge).toBeLessThan(900);
    t.f.out.length = 0;
    runAction(t.f, t.heroC, bury, [cultist], 'skill', { damage: [8, 8], damageType: 'blunt', riders: [] });
    expect(eventsOf(t.f.out, 'gauge')).toHaveLength(0);
    expect(cultist.gauge).toBe(900);
    expect(cultist.stress).toBe(0);
    // The shovel itself hits the living and the dead alike (the dread is all the dead get on top).
    const dmg = (c: Combatant): number => eventsOf(t.f.out, 'damage').filter((e) => e.target === c.id)[0]!.amount;
    t.f.out.length = 0;
    for (const c of t.enemies) {
      c.statuses = [];
      for (const p of c.parts) p.armor = 0;
    }
    const torso = { ...bury, critBonus: -1000, calledShot: { parts: ['torso'], weight: 1e6 } } as typeof bury;
    runAction(t.f, t.heroC, torso, [skeleton], 'skill', { damage: [10, 10], damageType: 'blunt', riders: [] });
    runAction(t.f, t.heroC, torso, [cultist], 'skill', { damage: [10, 10], damageType: 'blunt', riders: [] });
    expect(dmg(skeleton)).toBe(dmg(cultist));
  });
});

describe('lifesteal and triggers', () => {
  it('lifesteal heals the attacker by a share of the HP damage dealt', () => {
    const t = startFight('templar', ['blood_cultist']);
    const foe = t.enemies[0]!;
    for (const p of foe.parts) {
      p.hp = p.maxHp = 500;
      p.armor = 0;
    }
    t.hero.body.parts.torso.hp -= 20;
    part(t.heroC, 'torso').hp -= 20;
    t.heroC.hp -= 20;
    setHeroStat(t, 'lifesteal', 50);
    setHeroStat(t, 'critChance', 0);
    setHeroStat(t, 'physDamage', 0);
    setHeroStat(t, 'damage', 0);
    runAction(t.f, t.heroC, action([{ kind: 'damage', damageType: 'slash', amount: { min: 10, max: 10 } }]), [foe], 'skill');
    expect(eventsOf(t.f.out, 'heal')[0]).toMatchObject({ target: 'hero', amount: 5, source: 'lifesteal' });
  });

  it('build triggers fire on their event with the natural target, and not from other triggers', () => {
    const t = startFight('templar', ['blood_cultist', 'blood_cultist']);
    const [a, b] = t.enemies as [Combatant, Combatant];
    t.heroC.triggers = [
      { on: 'kill', effects: [{ kind: 'stress', amount: -7, to: 'self' }] },
      { on: 'hit', effects: [{ kind: 'status', status: 'marked', duration: 2 }] },
      { on: 'hitTaken', effects: [{ kind: 'damage', damageType: 'holy', amount: { min: 4, max: 4, scale: 'none' } }] },
      { on: 'crit', chance: 0, effects: [{ kind: 'status', status: 'stun', duration: 1 }] },
    ];
    t.hero.mind.stress = 30;
    setHeroStat(t, 'critChance', 0);
    runAction(t.f, t.heroC, action([{ kind: 'damage', damageType: 'slash', amount: { min: 1, max: 1 } }]), [b], 'skill');
    expect(b.statuses.map((s) => s.status)).toEqual(['marked']);
    t.f.out.length = 0;
    inflict(t.f, { actor: t.heroC, target: a, amount: 999, damageType: 'pierce', part: part(a, 'torso'), crit: false, source: 'skill' });
    expect(eventsOf(t.f.out, 'stress').some((e) => e.delta === -7)).toBe(true);
    t.f.out.length = 0;
    b.statuses = [];
    const hpBefore = b.hp;
    inflict(t.f, { actor: b, target: t.heroC, amount: 2, damageType: 'slash', part: part(t.heroC, 'torso'), crit: false, source: 'skill' });
    expect(b.hp).toBeLessThan(hpBefore);
    expect(eventsOf(t.f.out, 'damage').find((e) => e.target === b.id)).toMatchObject({ damageType: 'holy', source: 'trigger', actor: 'hero' });
    expect(b.statuses.some((s) => s.status === 'stun')).toBe(false);
    t.f.out.length = 0;
    fireTriggers(t.f, t.heroC, 'deathsDoor');
    expect(t.f.out).toHaveLength(0);
  });
});

describe('light and ambush', () => {
  it('darkness makes enemies hit harder and wears on the mind; the torch burns down in a fight', () => {
    const lit = startFight('templar', ['skeleton_soldier'], { context: { light: 100 } });
    const dark = startFight('templar', ['skeleton_soldier'], { context: { light: 0 } });
    expect(effStat(dark.state, dark.enemies[0]!, 'damage')).toBeGreaterThan(effStat(lit.state, lit.enemies[0]!, 'damage') + 20);
    expect(effStat(dark.state, dark.enemies[0]!, 'accuracy')).toBeGreaterThan(effStat(lit.state, lit.enemies[0]!, 'accuracy'));
    for (const t of [lit, dark]) for (const p of t.enemies[0]!.parts) p.hp = p.maxHp = 500;
    setHeroStat(dark, 'stressResist', 0);
    const darkEvents = turnsOf(dark, dark.heroC, 2);
    expect(eventsOf(darkEvents, 'stress').filter((e) => e.reason === 'darkness').length).toBe(2);
    const litEvents = turnsOf(lit, lit.heroC, 7);
    expect(eventsOf(litEvents, 'stress').filter((e) => e.reason === 'darkness')).toHaveLength(0);
    expect(eventsOf(litEvents, 'light').map((e) => e.delta)).toEqual([-1, -1]);
    expect(lit.state.light).toBe(98);
    expect(eventsOf(darkEvents, 'light')).toHaveLength(0);
    expect(dark.state.light).toBe(0);
  });

  it('the surprised side loses its first turn', () => {
    const t = startFight('templar', ['skeleton_soldier', 'skeleton_soldier'], { seed: 5, context: { ambush: 'heroSurprised' } });
    setHeroStat(t, 'stressResist', 0);
    const events = turnsOf(t, t.heroC, 1);
    expect(events[0]).toMatchObject({ type: 'combatStart', ambush: 'heroSurprised' });
    expect(eventsOf(events, 'turnSkipped').find((e) => e.actor === 'hero')).toMatchObject({ reason: 'surprised' });
    expect(eventsOf(events, 'stress').some((e) => e.reason === 'horror' && e.delta > 0)).toBe(true);
    expect(eventsOf(events, 'skillUsed').filter((e) => e.actor === 'hero')).toHaveLength(0);
    const again = turnsOf(t, t.heroC, 1);
    expect(eventsOf(again, 'skillUsed').filter((e) => e.actor === 'hero')).toHaveLength(1);

    const e = startFight('templar', ['skeleton_soldier', 'skeleton_soldier'], { seed: 5, context: { ambush: 'enemySurprised' } });
    const first = turnsOf(e, e.enemies[0]!, 1);
    expect(eventsOf(first, 'turnSkipped').find((x) => x.actor === e.enemies[0]!.id)).toMatchObject({ reason: 'surprised' });
    expect(eventsOf(first, 'skillUsed').filter((x) => x.actor === e.enemies[0]!.id)).toHaveLength(0);
  });

  it('cannot_be_surprised turns an ambush into a plain fight', () => {
    const hero = makeHero('templar');
    const t = startFight(hero, ['skeleton_soldier'], { context: { ambush: 'heroSurprised' } });
    t.heroC.rules = [...t.heroC.rules, 'cannot_be_surprised'];
    const events = turnsOf(t, t.heroC, 1);
    expect(events[0]).toMatchObject({ type: 'combatStart', ambush: 'none' });
    expect(eventsOf(events, 'turnSkipped')).toHaveLength(0);
  });
});

describe('drowning (ADR 0029)', () => {
  it('takes breath and nerve at the start of every own turn, spoils the aim, ignores armour and guard, and lets go after its turns', () => {
    const t = startFight('templar', ['drowned_monk'], { context: { dungeon: 'drowned_abbey' } });
    const monk = t.enemies[0]!;
    setHeroStat(t, 'dodge', 30);
    const accuracy = effStat(t.state, t.heroC, 'accuracy');
    const dodge = effStat(t.state, t.heroC, 'dodge');
    expect(applyStatus(t.f, monk, t.heroC, { status: 'drowning', duration: 2, potency: 3 })).toBe(true);
    expect(t.heroC.statuses.find((s) => s.status === 'drowning')).toMatchObject({ duration: 2, source: monk.id });
    expect(effStat(t.state, t.heroC, 'accuracy')).toBe(accuracy - 10);
    expect(effStat(t.state, t.heroC, 'dodge')).toBe(dodge - 10);
    // a raised guard soaks blows, not water
    applyStatus(t.f, t.heroC, t.heroC, { status: 'guard', duration: 3, potency: 90 });
    const torso = part(t.heroC, 'torso');
    const hp = torso.hp;
    const stress = t.hero.mind.stress;
    t.f.out.length = 0;
    const events = turnsOf(t, t.heroC, 1);
    const tick = eventsOf(events, 'statusTicked').find((e) => e.status === 'drowning');
    expect(tick).toMatchObject({ target: t.heroC.id, status: 'drowning' });
    const dmg = eventsOf(events, 'damage').find((e) => e.target === t.heroC.id && e.source === 'status');
    expect(dmg).toMatchObject({ part: 'torso', damageType: 'blunt' });
    expect(eventsOf(events, 'block').filter((e) => e.target === t.heroC.id)).toHaveLength(0);
    expect(dmg!.amount).toBeGreaterThanOrEqual(3);
    expect(torso.hp).toBeLessThanOrEqual(hp - 3);
    // the panic is the monk's doing: it counts against his measure of the hero
    expect(eventsOf(events, 'stress').find((e) => e.reason === 'attack' && e.actor === monk.id && e.delta > 0)).toBeDefined();
    expect(t.hero.mind.stress).toBeGreaterThan(stress);
    expect(t.state.tally?.stressBy?.[monk.id] ?? 0).toBeGreaterThan(0);
    // two own turns, then it is over
    turnsOf(t, t.heroC, 1);
    expect(t.heroC.statuses.some((s) => s.status === 'drowning')).toBe(false);
    expect(effStat(t.state, t.heroC, 'accuracy')).toBe(accuracy);
  });

  it('a creature held under chokes but has no stress bar; a drowned thing never opens the Door by itself', () => {
    const t = startFight('templar', ['blood_cultist']);
    const foe = t.enemies[0]!;
    applyStatus(t.f, t.heroC, foe, { status: 'drowning', duration: 2 });
    const before = foe.hp;
    const events = turnsOf(t, foe, 1);
    expect(foe.hp).toBeLessThan(before);
    expect(eventsOf(events, 'stress').filter((e) => e.target === foe.id)).toHaveLength(0);
    // on the hero the tick wears him down to Death's Door and never rolls the deathblow (as every tick)
    const t2 = startFight('templar', ['drowned_monk']);
    for (const p of t2.heroC.parts) p.hp = 1;
    t2.hero.body.parts.torso.hp = 1;
    t2.hero.body.parts.head.hp = 1;
    applyStatus(t2.f, t2.enemies[0]!, t2.heroC, { status: 'drowning', duration: -1, potency: 50 });
    for (let i = 0; i < 6 && t2.heroC.alive; i++) {
      // nobody else gets to strike: only the water works
      for (const e of t2.enemies) e.gauge = 0;
      actNext(t2, t2.heroC);
      t2.step();
      if (t2.hero.body.deathsDoor) break;
    }
    expect(t2.hero.body.deathsDoor).toBe(true);
    expect(t2.heroC.alive).toBe(true);
  });

  it('a monk drags under, and never while the hero is already drowning (its `when`)', () => {
    let drowned = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const hero = makeHero('templar', { level: 12 });
      // one monk: its intent is chosen and carried out with nobody else to drown the hero in between
      const t = startFight(hero, ['drowned_monk'], { seed, context: { dungeon: 'drowned_abbey' } });
      t.enemies[0]!.maxHp = 9999;
      for (const p of t.enemies[0]!.parts) p.hp = p.maxHp = 2000;
      for (let i = 0; i < 80 && !t.state.outcome; i++) {
        const wasDrowning = t.heroC.statuses.some((s) => s.status === 'drowning');
        const events = t.step();
        for (const e of eventsOf(events, 'skillUsed')) {
          if (e.skillId === 'enemy_drag_under') expect(wasDrowning, `seed ${seed}: dragged under while already drowning`).toBe(false);
        }
        if (eventsOf(events, 'statusApplied').some((e) => e.status === 'drowning' && e.target === t.heroC.id)) drowned += 1;
      }
    }
    expect(drowned).toBeGreaterThan(3);
  });

  it('several monks: an intent to drag under falls when another has the hero under first, and the plates say so (`recheck`)', () => {
    const DROWNERS = ['enemy_drag_under', 'enemy_pull_under', 'enemy_undertow'];
    const drowning = (t: ReturnType<typeof startFight>): boolean => t.heroC.statuses.some((s) => s.status === 'drowning');
    let drags = 0;
    let dropped = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const hero = makeHero('templar', { level: 12 });
      const t = startFight(hero, ['drowned_monk', 'drowned_monk', 'drowned_monk'], { seed, context: { dungeon: 'drowned_abbey' } });
      for (const e of t.enemies) for (const p of e.parts) p.hp = p.maxHp = 2000;
      for (let i = 0; i < 60 && !t.state.outcome; i++) {
        restore(t.hero);
        const under = drowning(t);
        const waiting = t.enemies.filter((e) => e.alive && DROWNERS.includes(e.intent?.skillId ?? '')).length;
        const events = t.step();
        for (const e of eventsOf(events, 'skillUsed')) {
          if (!DROWNERS.includes(e.skillId)) continue;
          drags += 1;
          // (the review's case: seed 1, the second monk's stale Drag Under on a hero the first already holds)
          expect(under, `seed ${seed}, step ${i}: ${e.skillId} on a hero already drowning`).toBe(false);
        }
        // the plates stay honest: while he is under, nobody still announces that it will put him under
        if (drowning(t)) {
          const still = t.enemies.filter((e) => e.alive && DROWNERS.includes(e.intent?.skillId ?? ''));
          expect(still.map((e) => e.id), `seed ${seed}, step ${i}: stale intents`).toEqual([]);
          if (!under && waiting > 1) dropped += 1;
        }
      }
    }
    expect(drags).toBeGreaterThan(20);
    // and the case did come up: more than one monk meant to, one did, the others chose again
    expect(dropped).toBeGreaterThan(0);
  });

  it('whoever holds the hero under LAST owns the panic: a refreshed drowning debits the refresher\'s measure', () => {
    const t = startFight(makeHero('templar', { level: 12 }), ['drowned_monk', 'drowned_monk'], { context: { dungeon: 'drowned_abbey' } });
    const [first, second] = t.enemies as [Combatant, Combatant];
    // past the opening (the horror of the sight of them is on their measures already)
    turnsOf(t, t.heroC, 1);
    t.heroC.statuses = [];
    restore(t.hero);
    applyStatus(t.f, first, t.heroC, { status: 'drowning', duration: 2, potency: 3 });
    expect(t.heroC.statuses.find((s) => s.status === 'drowning')?.source).toBe(first.id);
    applyStatus(t.f, second, t.heroC, { status: 'drowning', duration: 2, potency: 3 });
    expect(t.heroC.statuses.filter((s) => s.status === 'drowning')).toHaveLength(1);
    expect(t.heroC.statuses.find((s) => s.status === 'drowning')?.source).toBe(second.id);
    const before = { ...(t.state.tally?.stressBy ?? {}) };
    const events = turnsOf(t, t.heroC, 1);
    const panic = eventsOf(events, 'stress').filter((e) => e.reason === 'attack' && e.delta > 0 && (e.actor === first.id || e.actor === second.id));
    // (the monks may also act in between: only the tick's own stress is asked about, the one right after the tick)
    const tickAt = events.findIndex((e) => e.type === 'statusTicked' && e.status === 'drowning');
    const after = events.slice(tickAt).find((e) => e.type === 'stress');
    expect(after).toMatchObject({ reason: 'attack', actor: second.id });
    expect(panic.some((e) => e.actor === second.id)).toBe(true);
    expect((t.state.tally?.stressBy?.[second.id] ?? 0) - (before[second.id] ?? 0)).toBeGreaterThan(0);
    expect(t.state.tally?.stressBy?.[first.id] ?? 0).toBe(before[first.id] ?? 0);
    // a status that does not frighten keeps its first holder (kill credit of a bleed, as before)
    const foe = t.enemies[0]!;
    applyStatus(t.f, t.heroC, foe, { status: 'blight', duration: 3 });
    const src = foe.statuses.find((s) => s.status === 'blight')?.source;
    applyStatus(t.f, second, foe, { status: 'blight', duration: 3 });
    expect(foe.statuses.find((s) => s.status === 'blight')?.source).toBe(src);
  });

  it('the tide douses the torch: a priest\'s Call the Tide costs light once per cast, however many it soaks', () => {
    const t = startFight('templar', ['abyssal_priest'], { context: { dungeon: 'drowned_abbey', light: 80 } });
    const priest = t.enemies[0]!;
    const tide = getSkill('enemy_call_the_tide');
    const before = t.state.light;
    setHeroStat(t, 'dodge', -200); // it lands
    runAction(t.f, priest, skillAction(tide), [t.heroC], 'skill');
    expect(t.state.light).toBe(before - 5);
    expect(eventsOf(t.f.out, 'light').at(-1)).toMatchObject({ delta: -5, light: before - 5 });
    // and the brine gets into what he holds (ADR 0031: a fixed point of wear, no roll)
    expect(t.hero.inventory.equipment.mainHand?.wear ?? 0).toBeGreaterThanOrEqual(1);
    // a tide that misses everyone wets nothing (a fresh fight: the light change above recomputed the hero)
    const dry = startFight('templar', ['abyssal_priest'], { context: { dungeon: 'drowned_abbey', light: 80 } });
    let casts = 0;
    for (let i = 0; i < 40; i++) {
      setHeroStat(dry, 'dodge', 500);
      const light = dry.state.light;
      const r = runAction(dry.f, dry.enemies[0]!, skillAction(tide), [dry.heroC], 'skill');
      // (one in twenty lands whatever the dodge: the hit chance never falls below 5%)
      if (r.hits > 0) continue;
      casts += 1;
      expect(dry.state.light).toBe(light);
    }
    expect(casts).toBeGreaterThan(25);
  });
});
