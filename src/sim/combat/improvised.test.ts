/**
 * The limb cliff (ADR 0024): a hero without a usable weapon fights with what the body still has, a one-handed
 * weapon goes to the free other hand, and armless creatures kick and bite.
 */
import { describe, expect, it } from 'vitest';
import type { BodyPartId, SkillId } from '../../data/ids';
import { IMPROVISED_SKILLS } from '../../data/ids';
import { getSkill } from '../../data/skills';
import { addWound } from '../body';
import type { CombatEvent, Hero } from '../types';
import { availableSkills, validateTactics } from './index';
import { evaluateTactics } from './index';
import { heroBodyAnim, isDisarmed, improvisedSkills, mainGrip } from './improvised';
import { actNext, eventsOf, makeHero, startFight } from './testkit';

const ctx = { rng: { a: 1, b: 2, c: 3, d: 4 }, ids: { next: 90_000 } };

function maimed(origin: Parameters<typeof makeHero>[0], parts: BodyPartId[], opts: Parameters<typeof makeHero>[1] = {}): Hero {
  const hero = makeHero(origin, { tactics: [], ...opts });
  for (const part of parts) addWound(hero.body, 'mangled', ctx, { part });
  return hero;
}

const usable = (hero: Hero): SkillId[] => availableSkills(hero).filter((s) => s.usable).map((s) => s.skillId);

describe('what a body without a weapon still does', () => {
  it('a whole, armed hero has no improvised attacks', () => {
    const hero = makeHero('templar');
    expect(isDisarmed(hero)).toBe(false);
    expect(improvisedSkills(hero)).toEqual([]);
    for (const id of IMPROVISED_SKILLS) expect(usable(hero)).not.toContain(id);
  });

  it('the weapon arm ruined: the off hand punches, the stump clubs, the legs kick and charge, the head butts', () => {
    const hero = maimed('templar', ['armR']);
    expect(mainGrip(hero)).toBe('none'); // the shield fills the other hand
    expect(improvisedSkills(hero)).toEqual(['punch', 'stump_bash', 'kick', 'headbutt', 'shoulder_charge']);
    const skills = usable(hero);
    expect(skills).not.toContain('slash');
    expect(skills).toContain('shield_bash');
    expect(skills).toContain('kick');
  });

  it('no arm left: bite instead of punch; a ruined leg takes the kick and the charge', () => {
    expect(improvisedSkills(maimed('templar', ['armR', 'armL']))).toEqual(['stump_bash', 'kick', 'headbutt', 'bite', 'shoulder_charge']);
    expect(improvisedSkills(maimed('templar', ['armR', 'legL']))).toEqual(['punch', 'stump_bash', 'headbutt']);
    // A two-hander short of an arm is swung one-armed; with no arm left it is no weapon.
    expect(mainGrip(maimed('gravedigger', ['armL']))).toBe('oneArm');
    expect(improvisedSkills(maimed('gravedigger', ['armL']))).toEqual([]);
    expect(usable(maimed('gravedigger', ['armR']))).toContain('bury');
    expect(improvisedSkills(maimed('gravedigger', ['armL', 'armR']))).toEqual(['stump_bash', 'kick', 'headbutt', 'bite', 'shoulder_charge']);
    // A one-hander with the other hand full is no weapon either.
    expect(mainGrip(maimed('templar', ['armR']))).toBe('none');
    expect(mainGrip(maimed('templar', ['armR'], { equip: { offHand: null } }))).toBe('off');
  });

  it('every improvised attack is blunt or bites, rolls to hit and is weaker than a sword', () => {
    for (const id of IMPROVISED_SKILLS) {
      const def = getSkill(id);
      expect(def.bodyAnim, id).toBeDefined();
      expect(def.accuracy, id).toBeLessThan(85);
      const dmg = def.effects[0];
      expect(dmg?.kind).toBe('damage');
      if (dmg?.kind === 'damage') {
        expect(['blunt', 'pierce']).toContain(dmg.damageType);
        expect(dmg.amount.scale).toBe('none');
        expect(dmg.amount.max).toBeLessThanOrEqual(9);
      }
    }
  });

  it('the fallback fights on with them, and the events say what the body does', () => {
    const t = startFight(maimed('templar', ['armR'], { equip: { offHand: null } }), ['skeleton_soldier'], { seed: 3 });
    // Off hand free: the sword goes to the left hand.
    expect(mainGrip(t.hero)).toBe('off');
    const p = evaluateTactics(t.state, t.hero, []);
    expect(p.action).toMatchObject({ kind: 'skill' });
    actNext(t, t.heroC);
    const used = eventsOf(t.step(), 'skillUsed')[0];
    expect(used).toMatchObject({ source: 'fallback', bodyAnim: 'off_hand', limb: 'armL' });
    expect(['slash', 'lunge']).toContain(used?.skillId);

    const k = startFight(maimed('templar', ['armR']), ['grave_knight'], { seed: 4 });
    const seen = new Map<string, CombatEvent>();
    for (let i = 0; i < 8; i++) {
      if (!k.heroC.alive) break;
      actNext(k, k.heroC);
      for (const e of eventsOf(k.step(), 'skillUsed')) if (e.actor === k.heroC.id) seen.set(e.skillId, e);
      if (!k.enemies[0]?.alive) break;
    }
    // shoulder charge (cd 3), the shield bash (cd 3), headbutt (cd 2), stump bash (cd 2), kick: a rotation
    expect(seen.size).toBeGreaterThanOrEqual(3);
    for (const e of seen.values()) {
      if (e.type !== 'skillUsed' || e.skillId === 'shield_bash') continue;
      expect(e.bodyAnim, e.skillId).toBe(getSkill(e.skillId).bodyAnim);
    }
    const kick = seen.get('kick');
    if (kick?.type === 'skillUsed') expect(kick.limb).toBe('legR');
    const stump = seen.get('stump_bash');
    if (stump?.type === 'skillUsed') expect(stump.limb).toBe('armR');
  });

  it('a gravedigger with his right arm gone swings the shovel in his left (`off_hand`)', () => {
    const t = startFight(maimed('gravedigger', ['armR']), ['grave_knight'], { seed: 2 });
    actNext(t, t.heroC);
    const used = eventsOf(t.step(), 'skillUsed').find((e) => e.actor === t.heroC.id);
    expect(used).toMatchObject({ bodyAnim: 'off_hand', limb: 'armL' });
  });

  it('prosthetics: a hook holds a one-hander but never swings a two-hander; a peg leg kicks', () => {
    const fit = (hero: Hero, part: 'armL' | 'armR' | 'legL' | 'legR', prosthetic?: 'hook_hand' | 'peg_leg'): Hero => {
      hero.body.parts[part] = { hp: 0, condition: 'severed' };
      hero.body.wounds = hero.body.wounds.filter((w) => w.part !== part);
      hero.body.wounds.push({ id: `sev-${part}`, type: 'severed', part, roomsUntreated: 0, treated: false });
      if (prosthetic) hero.body.prosthetics[part] = prosthetic;
      return hero;
    };
    // Right hook, left arm ruined: the shovel cannot be swung at all.
    const hooked = fit(maimed('gravedigger', ['armL']), 'armR', 'hook_hand');
    expect(mainGrip(hooked)).toBe('none');
    expect(improvisedSkills(hooked)).toContain('stump_bash');
    // Right hook, left arm whole: the whole left arm swings it, and the event says so.
    const lefty = fit(makeHero('gravedigger', { tactics: [] }), 'armR', 'hook_hand');
    expect(mainGrip(lefty)).toBe('oneArm');
    expect(heroBodyAnim(lefty, 'bury', undefined, 'oneArm')).toEqual({ bodyAnim: 'off_hand', limb: 'armL' });
    // A hook takes up a one-hander in the other hand.
    const sword = fit(maimed('templar', ['armR'], { equip: { offHand: null } }), 'armL', 'hook_hand');
    expect(mainGrip(sword)).toBe('off');
    // Bare-handed with no arm left, standing on a right peg: the kick is the right leg's.
    const peg = fit(fit(maimed('templar', ['armR', 'armL']), 'legL'), 'legR', 'peg_leg');
    expect(heroBodyAnim(peg, 'unarmed_strike', undefined, undefined)).toEqual({ bodyAnim: 'kick', limb: 'legR' });
  });

  it('the off-hand grip costs accuracy and damage', () => {
    let offHand = 0;
    let mainHand = 0;
    for (let seed = 1; seed <= 40; seed++) {
      for (const which of ['off', 'main'] as const) {
        const hero = which === 'off' ? maimed('templar', ['armR'], { equip: { offHand: null } }) : makeHero('templar', { tactics: [], equip: { offHand: null } });
        const t = startFight(hero, ['skeleton_soldier'], { seed });
        const before = t.enemies[0]!.hp;
        actNext(t, t.heroC);
        t.step();
        const dealt = before - t.enemies[0]!.hp;
        if (which === 'off') offHand += dealt;
        else mainHand += dealt;
      }
    }
    expect(offHand).toBeGreaterThan(0);
    expect(offHand).toBeLessThan(mainHand * 0.85);
  });

  it('a stump bash that lands sometimes opens the stump; a headbutt never takes the head below 1', () => {
    let bled = 0;
    for (let seed = 1; seed <= 60 && bled === 0; seed++) {
      const t = startFight(maimed('templar', ['armR'], { tactics: [{ id: 'r1', enabled: true, when: [{ kind: 'always' }], do: { kind: 'skill', skillId: 'stump_bash' } }] }), ['skeleton_soldier'], { seed });
      actNext(t, t.heroC);
      const events = t.step();
      if (eventsOf(events, 'statusApplied').some((e) => e.target === t.heroC.id && e.status === 'bleed')) bled += 1;
    }
    expect(bled).toBeGreaterThan(0);
    for (let seed = 1; seed <= 40; seed++) {
      const hero = maimed('templar', ['armR'], { tactics: [{ id: 'r1', enabled: true, when: [{ kind: 'always' }], do: { kind: 'skill', skillId: 'headbutt' } }] });
      hero.body.parts.head.hp = 2;
      const t = startFight(hero, ['skeleton_soldier'], { seed });
      actNext(t, t.heroC);
      t.step();
      expect(t.hero.body.parts.head.hp).toBeGreaterThanOrEqual(1);
      expect(t.hero.body.deathsDoor).toBe(false);
    }
  });

  it('a rule may name an improvised attack: it waits until the weapon is lost', () => {
    const hero = makeHero('templar');
    const problems = validateTactics(hero, [{ id: 'k', enabled: true, when: [{ kind: 'always' }], do: { kind: 'skill', skillId: 'kick' } }]);
    expect(problems).toEqual([expect.objectContaining({ severity: 'info' })]);
    expect(validateTactics(maimed('templar', ['armR']), [{ id: 'k', enabled: true, when: [{ kind: 'always' }], do: { kind: 'skill', skillId: 'kick' } }])).toEqual([]);
  });
});

describe('armless creatures', () => {
  it('a skeleton with no working arm kicks, butts or bites, never swings its sword', () => {
    const picks = new Set<string>();
    for (let seed = 1; seed <= 30; seed++) {
      const t = startFight(makeHero('templar', { tactics: [] }), ['skeleton_soldier'], { seed });
      const foe = t.enemies[0]!;
      for (const p of foe.parts) if (p.role === 'arm') {
        p.condition = 'mangled';
        p.hp = 0;
      }
      for (let i = 0; i < 3; i++) {
        actNext(t, foe);
        for (const e of eventsOf(t.step(), 'skillUsed')) {
          if (e.actor !== foe.id) continue;
          picks.add(e.skillId);
          expect(['enemy_kick', 'enemy_headbutt', 'enemy_bite', 'enemy_shield_shove', 'enemy_flail', 'enemy_rusty_slash']).toContain(e.skillId);
          expect(e.skillId).not.toBe('enemy_rusty_slash');
          if (e.skillId === 'enemy_kick') expect(e).toMatchObject({ bodyAnim: 'kick' });
        }
        if (!t.heroC.alive) break;
      }
    }
    expect([...picks].some((id) => id === 'enemy_kick' || id === 'enemy_headbutt' || id === 'enemy_bite')).toBe(true);
  });
});
