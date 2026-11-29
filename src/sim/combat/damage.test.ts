/**
 * Resolution rules one by one: accuracy vs dodge, armour and resists, crits, hit locations and called shots,
 * creature parts (mangle, sever, decapitate, gib, overflow), execution, boss phases, the hero's body through
 * sim/body (wounds, Death's Door, deathblow).
 */
import { describe, expect, it } from 'vitest';
import { getSkill } from '../../data/skills';
import type { CombatEvent, Combatant, CombatantPart, Effect } from '../types';
import { armorOf, heal, inflict, phasesAt, pickPart } from './damage';
import { hitChance, runAction, skillAction } from './effects';
import type { ActionDef } from './effects';
import { partOf, trunkOf } from './fight';
import { effStat } from './stats';
import { eventsOf, logText, makeHero, restore, setHeroStat, startFight } from './testkit';
import { ARMOR_K, ARMOR_MAX_REDUCTION } from './tuning';

const part = (c: Combatant, id: string): CombatantPart => partOf(c, id as never) as CombatantPart;
const action = (effects: Effect[], extra: Partial<ActionDef> = {}): ActionDef => ({ name: 'test', target: { side: 'enemy', ranks: [1, 2, 3, 4], scope: 'single' }, effects, kind: 'skill', melee: true, ...extra });

describe('accuracy vs dodge', () => {
  it('hit chance = skill accuracy + accuracy − dodge, clamped to 5..95', () => {
    const t = startFight('templar', ['skeleton_soldier']);
    const foe = t.enemies[0]!;
    setHeroStat(t, 'accuracy', 10);
    foe.stats.dodge = 20;
    expect(hitChance(t.f, t.heroC, foe, 60).hit).toBeCloseTo(0.5);
    foe.stats.dodge = 90;
    expect(hitChance(t.f, t.heroC, foe, 60).hit).toBeCloseTo(0.05);
    foe.stats.dodge = 0;
    expect(hitChance(t.f, t.heroC, foe, 200).hit).toBeCloseTo(0.95);
    // Statuses move it: a blinded attacker, a marked target.
    foe.stats.dodge = 20;
    t.heroC.statuses.push({ status: 'blind', duration: 2, stacks: 1, potency: 1 });
    expect(hitChance(t.f, t.heroC, foe, 60).hit).toBeCloseTo(0.15);
    t.heroC.statuses = [];
    foe.statuses.push({ status: 'marked', duration: 2, stacks: 1, potency: 1 });
    expect(hitChance(t.f, t.heroC, foe, 60).hit).toBeCloseTo(0.55);
  });

  it('rolls come out at the stated rate, as miss or dodge events', () => {
    const t = startFight('templar', ['skeleton_soldier'], { seed: 5 });
    const foe = t.enemies[0]!;
    setHeroStat(t, 'accuracy', 0);
    foe.stats.dodge = 30;
    let hits = 0;
    const n = 4000;
    for (let i = 0; i < n; i++) hits += runAction(t.f, t.heroC, action([], { accuracy: 80 }), [foe], 'skill').hits;
    expect(hits / n).toBeGreaterThan(0.47);
    expect(hits / n).toBeLessThan(0.53);
    const misses = eventsOf(t.f.out, 'miss').length;
    const dodges = eventsOf(t.f.out, 'dodge').length;
    expect(misses + dodges).toBe(n - hits);
    // 20 points of the failure are the skill's own inaccuracy, 30 the dodge.
    expect(dodges / (misses + dodges)).toBeGreaterThan(0.52);
    expect(dodges / (misses + dodges)).toBeLessThan(0.68);
  });

  it('an action without accuracy cannot miss', () => {
    const t = startFight('templar', ['skeleton_soldier']);
    t.enemies[0]!.stats.dodge = 90;
    expect(runAction(t.f, t.heroC, action([{ kind: 'stress', amount: 1 }]), [t.enemies[0]!], 'spell')).toEqual({ hits: 1, attacks: 0 });
  });
});

describe('mitigation', () => {
  it('armour removes armour / (armour + K) of physical damage, capped; pierce ignores a share of it', () => {
    const t = startFight('templar', ['grave_knight']);
    const foe = t.enemies[0]!;
    const torso = part(foe, 'torso');
    torso.hp = torso.maxHp = 10_000;
    foe.maxHp = 20_000;
    const hit = (armor: number, pierce = 0): number => {
      torso.armor = armor;
      t.f.out.length = 0;
      inflict(t.f, { actor: t.heroC, target: foe, amount: 100, damageType: 'slash', part: torso, crit: false, source: 'skill', armorPierce: pierce });
      return eventsOf(t.f.out, 'damage')[0]!.amount;
    };
    expect(hit(0)).toBe(100);
    expect(hit(20)).toBe(Math.round(100 * (1 - 20 / (20 + ARMOR_K))));
    expect(hit(5)).toBe(80);
    expect(hit(10_000)).toBe(Math.round(100 * (1 - ARMOR_MAX_REDUCTION)));
    expect(hit(20, 1)).toBe(100);
    expect(hit(20, 0.5)).toBe(Math.round(100 * (1 - 10 / (10 + ARMOR_K))));
    expect(eventsOf(t.f.out, 'damage')[0]!.mitigated).toBe(100 - eventsOf(t.f.out, 'damage')[0]!.amount);
    expect(armorOf(t.f, foe, torso)).toBe(20);
  });

  it('elemental damage ignores armour and is cut by the matching resist; creatures can be immune, the hero caps at 90', () => {
    const t = startFight('templar', ['grave_knight']);
    const foe = t.enemies[0]!;
    const torso = part(foe, 'torso');
    torso.hp = torso.maxHp = 10_000;
    torso.armor = 50;
    const hit = (target: Combatant, p: CombatantPart, type: 'fire' | 'holy' | 'frost' | 'occult'): number => {
      t.f.out.length = 0;
      inflict(t.f, { actor: target === foe ? t.heroC : foe, target, amount: 100, damageType: type, part: p, crit: false, source: 'spell' });
      return eventsOf(t.f.out, 'damage')[0]!.amount;
    };
    foe.stats.resistFire = 0;
    expect(hit(foe, torso, 'fire')).toBe(100);
    foe.stats.resistFire = 40;
    expect(hit(foe, torso, 'fire')).toBe(60);
    foe.stats.resistHoly = -30;
    expect(hit(foe, torso, 'holy')).toBe(130);
    foe.stats.resistFrost = 100;
    expect(hit(foe, torso, 'frost')).toBe(0);
    setHeroStat(t, 'resistOccult', 400);
    setHeroStat(t, 'maxHp', 100_000);
    t.hero.body.parts.torso.hp = 5000;
    const heroTorso = part(t.heroC, 'torso');
    heroTorso.maxHp = 50_000;
    heroTorso.hp = 5000;
    expect(hit(t.heroC, heroTorso, 'occult')).toBe(10);
  });

  it('marked targets take a quarter more; a guard soaks its share and says so', () => {
    const t = startFight('templar', ['grave_knight']);
    const foe = t.enemies[0]!;
    const torso = part(foe, 'torso');
    torso.hp = torso.maxHp = 10_000;
    torso.armor = 0;
    foe.statuses.push({ status: 'marked', duration: 3, stacks: 1, potency: 1 });
    inflict(t.f, { actor: t.heroC, target: foe, amount: 100, damageType: 'slash', part: torso, crit: false, source: 'skill' });
    expect(eventsOf(t.f.out, 'damage')[0]!.amount).toBe(125);
    foe.statuses = [{ status: 'guard', duration: 1, stacks: 1, potency: 40 }];
    t.f.out.length = 0;
    inflict(t.f, { actor: t.heroC, target: foe, amount: 100, damageType: 'slash', part: torso, crit: false, source: 'skill' });
    expect(eventsOf(t.f.out, 'block')[0]).toMatchObject({ actor: t.heroC.id, target: foe.id, absorbed: 40 });
    expect(eventsOf(t.f.out, 'damage')[0]!.amount).toBe(60);
    // Status ticks and costs are final: no guard, no armour.
    t.f.out.length = 0;
    inflict(t.f, { target: foe, amount: 7, damageType: 'fire', part: torso, crit: false, source: 'status', raw: true });
    expect(eventsOf(t.f.out, 'damage')[0]).toMatchObject({ amount: 7, mitigated: 0, source: 'status' });
    expect(eventsOf(t.f.out, 'block')).toHaveLength(0);
  });
});

describe('crits', () => {
  it('multiply damage by critMult, are told in the hit event, and shake a hero who takes one', () => {
    const t = startFight('templar', ['grave_knight'], { seed: 8 });
    const foe = t.enemies[0]!;
    for (const p of foe.parts) {
      p.hp = p.maxHp = 10_000;
      p.armor = 0;
    }
    setHeroStat(t, 'critChance', 100);
    setHeroStat(t, 'critMult', 200);
    setHeroStat(t, 'damage', 0);
    setHeroStat(t, 'physDamage', 0);
    runAction(t.f, t.heroC, action([{ kind: 'damage', damageType: 'slash', amount: { min: 10, max: 10 } }]), [foe], 'skill');
    expect(eventsOf(t.f.out, 'hit')[0]).toMatchObject({ crit: true, actor: t.heroC.id, target: foe.id });
    expect(eventsOf(t.f.out, 'damage')[0]).toMatchObject({ amount: 20, crit: true });
    // canCrit: false (and spells by default) never crit.
    t.f.out.length = 0;
    runAction(t.f, t.heroC, action([{ kind: 'damage', damageType: 'fire', amount: { min: 10, max: 10, scale: 'none' } }], { kind: 'spell' }), [foe], 'spell');
    expect(eventsOf(t.f.out, 'hit')[0]!.crit).toBe(false);
    // The hero on the receiving end.
    foe.stats.critChance = 100;
    setHeroStat(t, 'stressResist', 0);
    const before = t.hero.mind.stress;
    t.f.out.length = 0;
    runAction(t.f, foe, action([{ kind: 'damage', damageType: 'slash', amount: { min: 3, max: 3 } }]), [t.heroC], 'skill');
    expect(eventsOf(t.f.out, 'stress').some((e) => e.reason === 'critTaken' && e.delta > 0)).toBe(true);
    expect(t.hero.mind.stress).toBeGreaterThan(before);
  });
});

describe('hit locations', () => {
  it('follow the hit weights; called shots bias them; what is cut off cannot be hit', () => {
    const t = startFight('templar', ['skeleton_soldier'], { seed: 3 });
    const foe = t.enemies[0]!;
    const sample = (called?: Parameters<typeof pickPart>[3], actor: Combatant | undefined = undefined): Record<string, number> => {
      const count: Record<string, number> = {};
      for (let i = 0; i < 6000; i++) {
        const p = pickPart(t.f, actor, foe, called);
        count[p.id] = (count[p.id] ?? 0) + 1;
      }
      return count;
    };
    const plain = sample();
    expect(plain.torso! / 6000).toBeGreaterThan(0.36);
    expect(plain.torso! / 6000).toBeLessThan(0.44);
    expect(plain.head! / 6000).toBeGreaterThan(0.06);
    expect(plain.head! / 6000).toBeLessThan(0.1);
    const called = sample(getSkill('skull_bash').calledShot);
    expect(called.head! / 6000).toBeGreaterThan(0.3);
    const limb = sample(getSkill('rend_limb').calledShot);
    expect((limb.armL! + limb.armR! + limb.legL! + limb.legR!) / 6000).toBeGreaterThan(0.8);
    // The hero's Perception finds heads (GDD §4.1).
    t.heroC.attributes = { ...t.heroC.attributes!, PER: 20 };
    const keen = sample(undefined, t.heroC);
    expect(keen.head!).toBeGreaterThan(plain.head! * 1.3);
    part(foe, 'armL').condition = 'severed';
    expect(sample().armL).toBeUndefined();
  });
});

describe('creature bodies', () => {
  it('a limb at 0 is mangled, half the excess goes to the trunk, and the creature is weaker for it', () => {
    const t = startFight('templar', ['skeleton_soldier']);
    const foe = t.enemies[0]!;
    const arm = part(foe, 'armR');
    arm.armor = 0;
    const torsoBefore = trunkOf(foe).hp;
    const dmgBefore = effStat(t.state, foe, 'damage');
    const out = inflict(t.f, { actor: t.heroC, target: foe, amount: arm.hp + 4, damageType: 'blunt', part: arm, crit: false, source: 'skill' });
    expect(arm.hp).toBe(0);
    expect(arm.condition).toBe('mangled');
    expect(trunkOf(foe).hp).toBe(torsoBefore - 2);
    expect(out.killed).toBe(false);
    expect(eventsOf(t.f.out, 'partDamaged')[0]).toMatchObject({ part: 'armR', condition: 'mangled', previous: 'ok' });
    expect(eventsOf(t.f.out, 'damage').map((e) => e.source)).toEqual(['skill', 'overflow']);
    expect(foe.hp).toBe(foe.parts.reduce((n, p) => n + p.hp, 0));
    // One arm less: a quarter less damage (role default), and further hits on the ruin pass half on.
    expect(100 + effStat(t.state, foe, 'damage')).toBeCloseTo((100 + dmgBefore) * 0.75);
    t.f.out.length = 0;
    inflict(t.f, { actor: t.heroC, target: foe, amount: 4, damageType: 'blunt', part: arm, crit: false, source: 'skill' });
    expect(trunkOf(foe).hp).toBe(torsoBefore - 4);
    expect(eventsOf(t.f.out, 'damage').map((e) => e.source)).toEqual(['overflow']);
  });

  it('a slash with a sever chance takes the limb off: dismember event, gore prose, skills that need it are gone', () => {
    const t = startFight('templar', ['skeleton_soldier'], { seed: 2 });
    const foe = t.enemies[0]!;
    const arm = part(foe, 'armL');
    inflict(t.f, { actor: t.heroC, target: foe, amount: arm.hp, damageType: 'slash', part: arm, crit: false, source: 'skill', severChance: 1 });
    expect(arm.condition).toBe('severed');
    expect(eventsOf(t.f.out, 'dismember')[0]).toMatchObject({ target: foe.id, part: 'armL', role: 'arm', kind: 'sever', actor: t.heroC.id });
    expect(logText(t.f.out).some((l) => /shield arm/.test(l))).toBe(true);
    // The shield shove needs the shield arm: over many turns it is never chosen again.
    const used = new Set<string>();
    foe.stats.maxHp = 1;
    for (const p of foe.parts) if (p.vital) p.hp = p.maxHp = 100_000;
    t.heroC.stats.speed = 1;
    if (t.state.tally?.heroLayers) t.state.tally.heroLayers.speed = [1, 0, 1];
    for (let i = 0; i < 60; i++) for (const e of eventsOf(t.step(), 'skillUsed')) if (e.actor === foe.id) used.add(e.skillId);
    expect(used.has('enemy_rusty_slash')).toBe(true);
    expect(used.has('enemy_shield_shove')).toBe(false);
  });

  it('a vital part at 0 kills; a head taken by a blade is a decapitation', () => {
    const t = startFight('templar', ['blood_cultist', 'blood_cultist']);
    const [a, b] = t.enemies as [Combatant, Combatant];
    const out = inflict(t.f, { actor: t.heroC, target: a, amount: 999, damageType: 'slash', part: part(a, 'head'), crit: false, source: 'skill', severChance: 1 });
    expect(out.killed).toBe(true);
    expect(a.alive).toBe(false);
    expect(a.hp).toBe(0);
    expect(eventsOf(t.f.out, 'dismember')[0]).toMatchObject({ kind: 'decapitate', role: 'head' });
    expect(eventsOf(t.f.out, 'death')[0]).toMatchObject({ target: a.id, killer: t.heroC.id, cause: 'decapitated' });
    // The line closes up behind the dead.
    expect(eventsOf(t.f.out, 'move')[0]).toMatchObject({ target: b.id, from: 2, to: 1 });
    expect(b.rank).toBe(1);
    // A torso emptied by a modest blow leaves a corpse; a blow of most of its life at once leaves gibs.
    t.f.out.length = 0;
    const torso = part(b, 'torso');
    inflict(t.f, { actor: t.heroC, target: b, amount: torso.hp, damageType: 'pierce', part: torso, crit: false, source: 'skill' });
    expect(eventsOf(t.f.out, 'death')[0]).toMatchObject({ cause: 'damage', leavesCorpse: true });
    expect(b.corpse).toBe(true);
    const t2 = startFight('templar', ['blood_cultist']);
    const c = t2.enemies[0]!;
    inflict(t2.f, { actor: t2.heroC, target: c, amount: c.maxHp, damageType: 'blunt', part: part(c, 'torso'), crit: false, source: 'spell', raw: true });
    expect(eventsOf(t2.f.out, 'dismember').some((e) => e.kind === 'gib' && e.intensity === 3)).toBe(true);
    expect(eventsOf(t2.f.out, 'death')[0]!.leavesCorpse).toBe(false);
    expect(c.corpse).toBe(false);
  });

  it('swarms leave no corpse and nothing to cut off', () => {
    const t = startFight('templar', ['bone_rat_swarm']);
    const foe = t.enemies[0]!;
    inflict(t.f, { actor: t.heroC, target: foe, amount: 5, damageType: 'slash', part: foe.parts[0]!, crit: false, source: 'skill', severChance: 1 });
    inflict(t.f, { actor: t.heroC, target: foe, amount: 5, damageType: 'slash', part: foe.parts[0]!, crit: false, source: 'skill', severChance: 1 });
    expect(foe.alive).toBe(false);
    expect(eventsOf(t.f.out, 'dismember')).toHaveLength(0);
    expect(eventsOf(t.f.out, 'death')[0]!.leavesCorpse).toBe(false);
  });

  it('healing mends the trunk first and never a destroyed limb', () => {
    const t = startFight('templar', ['ghoul']);
    const foe = t.enemies[0]!;
    const arm = part(foe, 'armL');
    inflict(t.f, { actor: t.heroC, target: foe, amount: arm.hp, damageType: 'blunt', part: arm, crit: false, source: 'skill' });
    const torso = part(foe, 'torso');
    torso.hp -= 5;
    foe.hp -= 5;
    t.f.out.length = 0;
    expect(heal(t.f, foe, 50, 'skill')).toBe(5);
    expect(torso.hp).toBe(torso.maxHp);
    expect(arm.hp).toBe(0);
    expect(eventsOf(t.f.out, 'heal')[0]).toMatchObject({ amount: 5, hp: foe.hp });
  });
});

describe('execution', () => {
  it('harvest kills outright below a quarter of health, bosses only take double', () => {
    const harvest = skillAction(getSkill('harvest'));
    const t = startFight(makeHero('templar', { equip: { mainHand: 'war_scythe', offHand: null } }), ['ghoul', 'bone_warden'], { seed: 6 });
    const [ghoul, warden] = t.enemies as [Combatant, Combatant];
    ghoul.stats.dodge = -500;
    for (const p of ghoul.parts) p.hp = 1;
    ghoul.hp = ghoul.parts.reduce((n, p) => n + p.hp, 0);
    expect((ghoul.hp / ghoul.maxHp) * 100).toBeLessThanOrEqual(25);
    runAction(t.f, t.heroC, { ...harvest, accuracy: 500 }, [ghoul], 'skill', { damage: [1, 1], damageType: 'slash', riders: [] });
    expect(eventsOf(t.f.out, 'death')[0]).toMatchObject({ target: ghoul.id, cause: 'executed' });
    for (const p of warden.parts) p.hp = Math.max(1, Math.floor(p.maxHp * 0.2));
    warden.hp = warden.parts.reduce((n, p) => n + p.hp, 0);
    warden.phase = 0; // already unbound: no phase left to save it
    t.f.out.length = 0;
    runAction(t.f, t.heroC, { ...harvest, accuracy: 500 }, [warden], 'skill', { damage: [1, 1], damageType: 'slash', riders: [] });
    expect(eventsOf(t.f.out, 'death').every((e) => e.cause !== 'executed')).toBe(true);
  });
});

describe('boss phases', () => {
  it('the Vicar turns into a beast at half health: new form, new skills, healed', () => {
    const t = startFight('templar', ['vicar_sanguis'], { context: { canFlee: false } });
    const vicar = t.enemies[0]!;
    expect(vicar.phase).toBe(-1);
    expect(vicar.form).toBe('base');
    const leg = part(vicar, 'armR');
    const armor = leg.armor;
    leg.armor = 0;
    for (const p of vicar.parts) if (!p.vital && p !== leg) p.hp = 1;
    part(vicar, 'torso').hp = Math.floor(part(vicar, 'torso').maxHp * 0.5);
    vicar.hp = vicar.parts.reduce((n, p) => n + p.hp, 0);
    expect((vicar.hp / vicar.maxHp) * 100).toBeLessThanOrEqual(50 + (leg.hp / vicar.maxHp) * 100);
    const hpBefore = vicar.hp;
    inflict(t.f, { actor: t.heroC, target: vicar, amount: leg.hp, damageType: 'blunt', part: leg, crit: false, source: 'skill' });
    leg.armor = armor;
    const change = eventsOf(t.f.out, 'phaseChange')[0];
    expect(change).toMatchObject({ target: vicar.id, phase: 0, form: 'beast' });
    expect(change!.text).toMatch(/Vicar/);
    expect(vicar.form).toBe('beast');
    expect(vicar.name).toBe('The Vicar-Beast');
    expect(vicar.hp).toBeGreaterThan(hpBefore - 20);
    expect(eventsOf(t.f.out, 'heal').length).toBe(1);
    expect(logText(t.f.out)).toContain(change!.text);
    expect(vicar.intent?.skillId.startsWith('enemy_vicar') || vicar.intent?.skillId === 'enemy_blood_howl').toBe(true);
    expect(effStat(t.state, vicar, 'speed')).toBeGreaterThan(vicar.stats.speed);
  });

  it('a killing blow on a boss with a phase left triggers the phase instead; after the last phase it dies', () => {
    const t = startFight('templar', ['vicar_sanguis'], { context: { canFlee: false } });
    const vicar = t.enemies[0]!;
    const first = inflict(t.f, { actor: t.heroC, target: vicar, amount: 9999, damageType: 'slash', part: part(vicar, 'head'), crit: true, source: 'skill', severChance: 1 });
    expect(first.killed).toBe(false);
    expect(vicar.alive).toBe(true);
    expect(vicar.form).toBe('beast');
    expect(part(vicar, 'head').hp).toBeGreaterThan(0);
    expect(part(vicar, 'head').condition).toBe('ok');
    expect(eventsOf(t.f.out, 'death')).toHaveLength(0);
    const second = inflict(t.f, { actor: t.heroC, target: vicar, amount: 9999, damageType: 'slash', part: part(vicar, 'torso'), crit: false, source: 'skill' });
    expect(second.killed).toBe(true);
    expect(vicar.alive).toBe(false);
  });

  it('every boss shows every phase before it can be killed (whole fights)', () => {
    for (const [boss, phases] of [['bone_warden', 1], ['rat_mother', 1], ['choir_of_teeth', 2], ['vicar_sanguis', 1], ['bleeding_saint', 1], ['red_bride', 2]] as const) {
      const hero = makeHero('templar', { level: 6 });
      const t = startFight(hero, [boss], { seed: 12, context: { canFlee: false } });
      const events: CombatEvent[] = [];
      for (let i = 0; i < 600 && !t.state.outcome; i++) {
        // An immortal, tireless hero: the test is about the boss.
        restore(t.hero);
        setHeroStat(t, 'damage', 300);
        for (const e of t.step()) events.push(e);
      }
      const changes = eventsOf(events, 'phaseChange').filter((e) => e.target === t.enemies[0]!.id);
      expect(changes.map((e) => e.phase), boss).toEqual(Array.from({ length: phases }, (_, i) => i));
      expect(t.state.outcome, boss).toBe('victory');
      expect(t.enemies[0]!.alive).toBe(false);
    }
  });
});

describe('a boss that returns with a phase more (ADR 0029, `BossPhaseDef.minLevel`)', () => {
  /** A whole fight against the Abbess of a level with an immortal, tireless hero: the phases she showed. */
  const phasesShown = (level: number): { forms: string[]; outcome: string | null } => {
    const hero = makeHero('templar', { level: 6 });
    const t = startFight(hero, ['tidebound_abbess'], { seed: 12, level, context: { canFlee: false, dungeon: 'drowned_abbey', roomType: 'boss' } });
    const events: CombatEvent[] = [];
    for (let i = 0; i < 900 && !t.state.outcome; i++) {
      restore(t.hero);
      // held under, he would miss her for ever: the test is about her
      t.heroC.statuses = [];
      setHeroStat(t, 'damage', 300);
      for (const e of t.step()) events.push(e);
    }
    return { forms: eventsOf(events, 'phaseChange').filter((e) => e.target === t.enemies[0]!.id).map((e) => e.form), outcome: t.state.outcome };
  };

  it('the Tidebound Abbess: High Tide on the first level, the Pearl from the second, the Deluge from the third', () => {
    expect(phasesShown(1)).toEqual({ forms: ['high_tide'], outcome: 'victory' });
    expect(phasesShown(2)).toEqual({ forms: ['high_tide', 'pearl'], outcome: 'victory' });
    expect(phasesShown(3)).toEqual({ forms: ['high_tide', 'pearl', 'deluge'], outcome: 'victory' });
    expect(phasesShown(7).forms).toEqual(['high_tide', 'pearl', 'deluge']);
  });

  it('a killing blow is refused once per phase SHE HAS at that level, then she dies', () => {
    for (const [level, saves] of [[1, 1], [2, 2], [3, 3]] as const) {
      const t = startFight('templar', ['tidebound_abbess'], { level, context: { canFlee: false } });
      const abbess = t.enemies[0]!;
      expect(phasesAt({ phases: [] }, level)).toEqual([]);
      for (let i = 0; i < saves; i++) {
        const blow = inflict(t.f, { actor: t.heroC, target: abbess, amount: 9999, damageType: 'blunt', part: part(abbess, 'torso'), crit: false, source: 'skill' });
        expect(blow.killed, `level ${level}, blow ${i + 1}`).toBe(false);
        expect(abbess.phase).toBe(i);
      }
      const last = inflict(t.f, { actor: t.heroC, target: abbess, amount: 9999, damageType: 'blunt', part: part(abbess, 'torso'), crit: false, source: 'skill' });
      expect(last.killed, `level ${level}`).toBe(true);
    }
  });
});

describe('the hero body in a fight (through sim/body)', () => {
  it('a limb at 0 is a wound: mangled event, part diagram, stress, and the hand is lost', () => {
    const t = startFight('templar', ['skeleton_soldier']);
    setHeroStat(t, 'stressResist', 0);
    const foe = t.enemies[0]!;
    const arm = part(t.heroC, 'armR');
    arm.armor = 0;
    inflict(t.f, { actor: foe, target: t.heroC, amount: arm.hp + 6, damageType: 'blunt', part: arm, crit: false, source: 'skill' });
    expect(t.hero.body.parts.armR.condition).toBe('mangled');
    expect(arm.condition).toBe('mangled');
    expect(eventsOf(t.f.out, 'wound')[0]).toMatchObject({ target: 'hero', wound: 'mangled', part: 'armR' });
    expect(eventsOf(t.f.out, 'partDamaged').some((e) => e.part === 'armR' && e.condition === 'mangled' && e.previous === 'ok')).toBe(true);
    expect(eventsOf(t.f.out, 'damage').map((e) => e.source)).toEqual(['skill', 'overflow']);
    expect(eventsOf(t.f.out, 'stress').some((e) => e.reason === 'wound')).toBe(true);
    expect(t.hero.body.wounds.some((w) => w.type === 'mangled' && w.part === 'armR')).toBe(true);
    // The sword arm is gone: the fallback is bare hands or the shield.
    t.f.out.length = 0;
    const events = (() => {
      for (const c of t.state.combatants) c.gauge = c === t.heroC ? 999 : 0;
      return t.step();
    })();
    const used = eventsOf(events, 'skillUsed')[0];
    expect(['unarmed_strike', 'shield_bash', 'brace']).toContain(used?.skillId);
  });

  it("head or torso at 0 is Death's Door; the next blow there kills unless the deathblow is resisted", () => {
    for (const [resist, dies] of [[100, false], [0, true]] as const) {
      const t = startFight('templar', ['skeleton_soldier']);
      setHeroStat(t, 'deathblowResist', resist);
      const foe = t.enemies[0]!;
      const head = part(t.heroC, 'head');
      head.armor = 0;
      inflict(t.f, { actor: foe, target: t.heroC, amount: head.hp, damageType: 'blunt', part: head, crit: false, source: 'skill' });
      expect(t.hero.body.deathsDoor).toBe(true);
      expect(t.heroC.deathsDoor).toBe(true);
      expect(eventsOf(t.f.out, 'deathsDoor')[0]).toMatchObject({ target: 'hero', entered: true });
      expect(t.heroC.alive).toBe(true);
      t.f.out.length = 0;
      inflict(t.f, { actor: foe, target: t.heroC, amount: 3, damageType: 'blunt', part: part(t.heroC, 'torso'), crit: false, source: 'skill' });
      if (dies) {
        expect(t.heroC.alive).toBe(false);
        expect(eventsOf(t.f.out, 'death')[0]).toMatchObject({ target: 'hero', killer: foe.id, cause: 'deathblow' });
      } else {
        expect(t.heroC.alive).toBe(true);
        expect(eventsOf(t.f.out, 'deathblowResisted')[0]).toMatchObject({ target: 'hero' });
      }
    }
  });

  it("healing head and torso above 0 leaves Death's Door (with the recovery wound)", () => {
    const t = startFight('templar', ['skeleton_soldier']);
    const head = part(t.heroC, 'head');
    head.armor = 0;
    inflict(t.f, { actor: t.enemies[0]!, target: t.heroC, amount: head.hp, damageType: 'blunt', part: head, crit: false, source: 'skill' });
    t.f.out.length = 0;
    expect(heal(t.f, t.heroC, 10, 'item')).toBeGreaterThan(0);
    expect(t.hero.body.deathsDoor).toBe(false);
    expect(eventsOf(t.f.out, 'deathsDoor')[0]).toMatchObject({ entered: false });
    expect(eventsOf(t.f.out, 'wound')[0]).toMatchObject({ wound: 'deathsDoorRecovery' });
    expect(t.hero.body.wounds.some((w) => w.type === 'deathsDoorRecovery')).toBe(true);
    expect(part(t.heroC, 'head').hp).toBeGreaterThan(0);
  });

  it('iron_flesh cannot be severed; without it a mangled limb comes off under a sure sever', () => {
    for (const iron of [true, false]) {
      const hero = makeHero('templar');
      if (iron) hero.tree.allocated.push('iron_flesh');
      const t = startFight(hero, ['executioner'], { seed: 4 });
      expect(t.heroC.rules.includes('iron_flesh')).toBe(iron);
      setHeroStat(t, 'injuryResist', 0);
      const foe = t.enemies[0]!;
      const leg = part(t.heroC, 'legL');
      inflict(t.f, { actor: foe, target: t.heroC, amount: 999, damageType: 'slash', part: leg, crit: false, source: 'skill', armorPierce: 1 });
      t.f.out.length = 0;
      setHeroStat(t, 'injuryResist', 0);
      if (t.heroC.alive) inflict(t.f, { actor: foe, target: t.heroC, amount: 30, damageType: 'slash', part: leg, crit: true, source: 'skill', severChance: 5, armorPierce: 1 });
      if (iron) expect(t.hero.body.parts.legL.condition).toBe('mangled');
      else {
        expect(t.hero.body.parts.legL.condition).toBe('severed');
        expect(eventsOf(t.f.out, 'dismember')[0]).toMatchObject({ target: 'hero', part: 'legL', kind: 'sever' });
        expect(eventsOf(t.f.out, 'wound').some((e) => e.wound === 'severed')).toBe(true);
      }
    }
  });
});
