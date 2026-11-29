/**
 * The hero's AI = the player's tactics (GDD §5): conditions, first possible match wins, fallback to the best
 * weapon skill, target preferences, the tactics API for the editor, and the default lists per origin.
 */
import { describe, expect, it } from 'vitest';
import { ORIGINS } from '../../data/ids';
import { getOrigin } from '../../data/origins';
import { DEFAULT_TACTICS, MAX_DEFAULT_RULES, VITAL_PCT, defaultTactics } from '../../data/skills';
import type { Combatant, TacticAction, TacticCondition, TacticRule } from '../types';
import { availableSkills, command, evaluateTactics, setTactics, validateTactics } from './index';
import { conditionHolds, decide, preferTarget } from './tactics';
import { actNext, eventsOf, makeHero, startFight } from './testkit';

let n = 0;
const rule = (when: TacticCondition[], action: TacticAction): TacticRule => ({ id: `r${++n}`, enabled: true, when, do: action });
const always: TacticCondition[] = [{ kind: 'always' }];

describe('conditions', () => {
  it('read the fight from the point of view of whoever asks', () => {
    const hero = makeHero('templar');
    hero.mind.stress = 40;
    const t = startFight(hero, ['skeleton_soldier', 'grave_knight', 'crypt_acolyte'], { context: { light: 55 } });
    const [soldier, knight] = t.enemies as [Combatant, Combatant, Combatant];
    const holds = (c: TacticCondition, self: Combatant = t.heroC, target?: Combatant): boolean => conditionHolds(t.state, self, c, t.hero, target);
    expect(holds({ kind: 'always' })).toBe(true);
    expect(holds({ kind: 'selfHpPct', op: 'gte', value: 100 })).toBe(true);
    expect(holds({ kind: 'selfHpPct', op: 'lt', value: 100 })).toBe(false);
    expect(holds({ kind: 'selfPartHpPct', part: 'head', op: 'eq', value: 100 })).toBe(true);
    expect(holds({ kind: 'selfPartCondition', part: 'armL', condition: 'ok' })).toBe(true);
    expect(holds({ kind: 'selfPartCondition', part: 'armL', condition: 'mangled' })).toBe(false);
    expect(holds({ kind: 'selfStatus', status: 'bleed', present: false })).toBe(true);
    expect(holds({ kind: 'selfDeathsDoor', present: false })).toBe(true);
    expect(holds({ kind: 'selfBlind', present: false })).toBe(true);
    expect(holds({ kind: 'selfAffliction', present: false })).toBe(true);
    expect(holds({ kind: 'selfVirtue', present: true })).toBe(false);
    expect(holds({ kind: 'selfEssencePct', op: 'gt', value: 50 })).toBe(true);
    expect(holds({ kind: 'stress', op: 'gte', value: 40 })).toBe(true);
    expect(holds({ kind: 'stress', op: 'gt', value: 40 })).toBe(false);
    expect(holds({ kind: 'enemyCount', op: 'eq', value: 3 })).toBe(true);
    expect(holds({ kind: 'enemyTag', tag: 'undead', present: true })).toBe(true);
    expect(holds({ kind: 'enemyTag', tag: 'aquatic', present: true })).toBe(false);
    expect(holds({ kind: 'enemyTier', tier: 'elite', present: true })).toBe(true);
    expect(holds({ kind: 'enemyTier', tier: 'boss', present: false })).toBe(true);
    expect(holds({ kind: 'enemyIs', id: 'crypt_acolyte', present: true })).toBe(true);
    expect(holds({ kind: 'enemyIs', id: 'ghoul', present: true })).toBe(false);
    expect(holds({ kind: 'enemyAtRank', rank: 3, present: true })).toBe(true);
    expect(holds({ kind: 'enemyAtRank', rank: 4, present: true })).toBe(false);
    expect(holds({ kind: 'corpsePresent', present: false })).toBe(true);
    expect(holds({ kind: 'light', op: 'lte', value: 55 })).toBe(true);
    expect(holds({ kind: 'light', op: 'gt', value: 55 })).toBe(false);
    expect(holds({ kind: 'turn', op: 'eq', value: 1 })).toBe(true);
    // any / all / target
    soldier.parts[1]!.hp = 1;
    soldier.hp = soldier.parts.reduce((s, p) => s + p.hp, 0);
    expect(holds({ kind: 'enemyHpPct', who: 'any', op: 'lt', value: 90 })).toBe(true);
    expect(holds({ kind: 'enemyHpPct', who: 'all', op: 'lt', value: 90 })).toBe(false);
    expect(holds({ kind: 'enemyHpPct', who: 'target', op: 'lt', value: 90 }, t.heroC, knight)).toBe(false);
    expect(holds({ kind: 'enemyHpPct', who: 'target', op: 'lt', value: 90 }, t.heroC, soldier)).toBe(true);
    knight.statuses.push({ status: 'marked', duration: 2, stacks: 1, potency: 1 });
    expect(holds({ kind: 'enemyStatus', who: 'any', status: 'marked', present: true })).toBe(true);
    expect(holds({ kind: 'enemyStatus', who: 'any', status: 'marked', present: false })).toBe(false);
    expect(holds({ kind: 'enemyStatus', who: 'all', status: 'marked', present: true })).toBe(false);
    expect(holds({ kind: 'enemyStatus', who: 'target', status: 'marked', present: false }, t.heroC, soldier)).toBe(true);
    // From an enemy's side, "the enemy" is the hero.
    expect(holds({ kind: 'enemyCount', op: 'eq', value: 1 }, knight)).toBe(true);
    expect(holds({ kind: 'enemyTag', tag: 'human', present: true }, knight)).toBe(true);
    expect(holds({ kind: 'selfHpPct', op: 'lt', value: 100 }, soldier)).toBe(true);
    expect(holds({ kind: 'stress', op: 'gte', value: 1 }, knight)).toBe(false);
  });

  it('blindness and afflictions are visible to rules', () => {
    const hero = makeHero('templar');
    hero.mind.stress = 110;
    hero.mind.affliction = 'paranoid';
    const t = startFight(hero, ['skeleton_soldier']);
    t.heroC.statuses.push({ status: 'blind', duration: 2, stacks: 1, potency: 1 });
    expect(conditionHolds(t.state, t.heroC, { kind: 'selfBlind', present: true }, t.hero)).toBe(true);
    expect(conditionHolds(t.state, t.heroC, { kind: 'selfAffliction', present: true }, t.hero)).toBe(true);
    expect(conditionHolds(t.state, t.heroC, { kind: 'selfStatus', status: 'blind', present: true }, t.hero)).toBe(true);
  });
});

describe('choosing', () => {
  it('first enabled rule whose conditions hold and whose action is possible wins', () => {
    const t = startFight('templar', ['skeleton_soldier', 'skeleton_archer']);
    const rules = [
      rule([{ kind: 'selfHpPct', op: 'lt', value: 50 }], { kind: 'item', baseId: 'blood_vial' }), // condition false
      rule(always, { kind: 'item', baseId: 'fire_bomb' }), // not on the belt
      rule(always, { kind: 'spell', spellId: 'pyre' }), // not prepared
      rule(always, { kind: 'skill', skillId: 'cleave' }), // no greatsword
      { ...rule(always, { kind: 'skill', skillId: 'slash' }), enabled: false },
      rule(always, { kind: 'skill', skillId: 'lunge', prefer: 'back' }),
      rule(always, { kind: 'skill', skillId: 'slash' }),
    ];
    const d = decide(t.state, t.hero, rules);
    expect(d.index).toBe(5);
    expect(evaluateTactics(t.state, t.hero, rules)).toEqual({ index: 5, action: { kind: 'skill', skillId: 'lunge', prefer: 'back' } });
    // In the fight: the matched rule is reported and the action is what it says.
    t.state.tactics = rules;
    actNext(t, t.heroC);
    const events = t.step();
    expect(eventsOf(events, 'tacticMatched')[0]).toEqual({ type: 'tacticMatched', ruleId: rules[5]!.id, index: 5 });
    expect(eventsOf(events, 'skillUsed')[0]).toMatchObject({ skillId: 'lunge', source: 'tactic', targets: [t.enemies[1]!.id] });
    // Lunge is now on cooldown: next turn the same list falls through to slash.
    actNext(t, t.heroC);
    const again = t.step();
    expect(eventsOf(again, 'tacticMatched')[0]?.index).toBe(6);
    expect(eventsOf(again, 'skillUsed')[0]).toMatchObject({ skillId: 'slash', targets: [t.enemies[0]!.id] });
  });

  it('with no rule left the hero falls back to the best usable weapon skill', () => {
    const t = startFight(makeHero('templar', { tactics: [] }), ['skeleton_soldier', 'skeleton_archer']);
    expect(evaluateTactics(t.state, t.hero, [])).toMatchObject({ index: -1, action: { kind: 'skill', skillId: 'lunge' } });
    actNext(t, t.heroC);
    const events = t.step();
    expect(eventsOf(events, 'tacticMatched')[0]).toEqual({ type: 'tacticMatched', ruleId: null, index: -1 });
    expect(eventsOf(events, 'skillUsed')[0]).toMatchObject({ skillId: 'lunge', source: 'fallback' });
    actNext(t, t.heroC);
    expect(eventsOf(t.step(), 'skillUsed')[0]).toMatchObject({ skillId: 'slash', source: 'fallback' });
    // Bare hands when nothing is held: the improvised attacks (ADR 0024), the strongest one first.
    const bare = startFight(makeHero('templar', { tactics: [], equip: { mainHand: null, offHand: null } }), ['skeleton_soldier']);
    expect(evaluateTactics(bare.state, bare.hero, [])).toMatchObject({ index: -1, action: { kind: 'skill', skillId: 'shoulder_charge' } });
    // The fallback never spends ammo or picks a stance.
    const hunter = startFight(makeHero('hunter', { tactics: [] }), ['skeleton_soldier']);
    expect(evaluateTactics(hunter.state, hunter.hero, [])).toMatchObject({ action: { kind: 'skill', skillId: 'saw' } });
    // A scythe reaps a crowd and harvests the dying.
    const reaper = startFight(makeHero('templar', { tactics: [], equip: { mainHand: 'war_scythe', offHand: null } }), ['bone_rat_swarm', 'bone_rat_swarm', 'bone_rat_swarm', 'ghoul']);
    expect(evaluateTactics(reaper.state, reaper.hero, [])).toMatchObject({ action: { kind: 'skill', skillId: 'reap' } });
    const lone = startFight(makeHero('templar', { tactics: [], equip: { mainHand: 'war_scythe', offHand: null } }), ['ghoul']);
    lone.enemies[0]!.hp = 2;
    expect(evaluateTactics(lone.state, lone.hero, [])).toMatchObject({ action: { kind: 'skill', skillId: 'harvest' } });
  });

  it('target-scoped conditions choose the target; preferences order the rest', () => {
    const t = startFight(makeHero('hunter', { tactics: [] }), ['skeleton_soldier', 'ghoul', 'crypt_acolyte']);
    const [soldier, ghoul, acolyte] = t.enemies as [Combatant, Combatant, Combatant];
    ghoul.statuses.push({ status: 'marked', duration: 3, stacks: 1, potency: 1 });
    acolyte.parts[1]!.hp = 1;
    acolyte.hp = acolyte.parts.reduce((s, p) => s + p.hp, 0);
    const shot = (when: TacticCondition[], prefer?: 'front' | 'back' | 'lowestHp' | 'highestHp' | 'lowestHpPct' | 'marked' | 'elite' | 'caster'): string | undefined => {
      const d = decide(t.state, t.hero, [rule(when, prefer ? { kind: 'skill', skillId: 'shoot', prefer } : { kind: 'skill', skillId: 'shoot' })]);
      return d.plan && d.plan.kind === 'skill' ? preferTarget(d.plan.candidates, d.plan.prefer)?.id : undefined;
    };
    expect(shot(always)).toBe(soldier.id);
    expect(shot(always, 'back')).toBe(acolyte.id);
    expect(shot(always, 'marked')).toBe(ghoul.id);
    expect(shot(always, 'caster')).toBe(acolyte.id);
    expect(shot(always, 'lowestHpPct')).toBe(acolyte.id);
    expect(shot(always, 'highestHp')).toBe(ghoul.id);
    expect(shot([{ kind: 'enemyStatus', who: 'target', status: 'marked', present: true }], 'back')).toBe(ghoul.id);
    expect(shot([{ kind: 'enemyHpPct', who: 'target', op: 'lt', value: 80 }])).toBe(acolyte.id);
    // Nobody qualifies: the rule is not possible and the list moves on.
    expect(decide(t.state, t.hero, [rule([{ kind: 'enemyHpPct', who: 'target', op: 'lt', value: 1 }], { kind: 'skill', skillId: 'shoot' })]).index).toBe(-1);
    const elite = startFight(makeHero('hunter', { tactics: [] }), ['skeleton_soldier', 'grave_knight']);
    const d = decide(elite.state, elite.hero, [rule(always, { kind: 'skill', skillId: 'shoot', prefer: 'elite' })]);
    expect(d.plan?.kind === 'skill' && preferTarget(d.plan.candidates, d.plan.prefer)?.id).toBe(elite.enemies[1]!.id);
  });

  it('rules that would do nothing are skipped (no heal at full health, no guard on a guard, no cure without the ill)', () => {
    const t = startFight(makeHero('templar', { quick: { tourniquet: 1 } }), ['skeleton_soldier']);
    const rules = [
      rule(always, { kind: 'item', baseId: 'blood_vial' }),
      rule(always, { kind: 'item', baseId: 'tourniquet' }),
      rule(always, { kind: 'skill', skillId: 'brace' }),
      rule(always, { kind: 'skill', skillId: 'slash' }),
    ];
    expect(decide(t.state, t.hero, rules).index).toBe(2);
    t.heroC.statuses.push({ status: 'guard', duration: 1, stacks: 1, potency: 60 });
    expect(decide(t.state, t.hero, rules).index).toBe(3);
    t.heroC.statuses.push({ status: 'bleed', severity: 'heavy', duration: -1, stacks: 1, potency: 3 });
    expect(decide(t.state, t.hero, rules).index).toBe(1);
    t.hero.body.parts.torso.hp -= 10;
    t.heroC.parts[1]!.hp -= 10;
    t.heroC.hp -= 10;
    expect(decide(t.state, t.hero, rules).index).toBe(0);
  });

  it("target conditions on an action without a target read as \"any enemy\"", () => {
    const t = startFight('templar', ['skeleton_soldier', 'blood_cultist']);
    const bleeding: TacticCondition[] = [{ kind: 'enemyStatus', who: 'target', status: 'bleed', present: true }];
    const weak: TacticCondition[] = [{ kind: 'enemyHpPct', who: 'target', op: 'lt', value: 50 }];
    const rules = [rule(bleeding, { kind: 'flee' }), rule(weak, { kind: 'defend' }), rule(bleeding, { kind: 'skill', skillId: 'brace' }), rule(always, { kind: 'skill', skillId: 'slash' })];
    // Nobody bleeds, nobody is weak: none of the self-aimed rules may fire.
    expect(decide(t.state, t.hero, rules).index).toBe(3);
    t.enemies[1]!.statuses.push({ status: 'bleed', severity: 'light', duration: 3, stacks: 1, potency: 2 });
    expect(decide(t.state, t.hero, rules).index).toBe(0);
    expect(decide(t.state, t.hero, rules.slice(1)).index).toBe(1); // brace (rule 2 of the full list)
    t.enemies[1]!.statuses = [];
    t.enemies[0]!.hp = 1;
    expect(decide(t.state, t.hero, rules).index).toBe(1);
  });

  it('evaluateTactics is a pure preview', () => {
    const t = startFight('occultist', ['skeleton_soldier', 'ghoul', 'bone_rat_swarm'], { seed: 5 });
    const before = JSON.stringify([t.state, t.hero]);
    for (let i = 0; i < 5; i++) evaluateTactics(t.state, t.hero, t.state.tactics);
    expect(JSON.stringify([t.state, t.hero])).toBe(before);
  });
});

describe('the tactics API', () => {
  it('validateTactics: unknown ids and malformed rules are errors, unavailable things are warnings', () => {
    const hero = makeHero('templar');
    const ok = validateTactics(hero, [rule(always, { kind: 'skill', skillId: 'slash' }), rule(always, { kind: 'item', baseId: 'blood_vial' }), rule(always, { kind: 'defend' }), rule(always, { kind: 'flee' })]);
    expect(ok).toEqual([]);
    const problems = validateTactics(hero, [
      rule(always, { kind: 'skill', skillId: 'cleave' }),
      rule(always, { kind: 'spell', spellId: 'pyre' }),
      rule(always, { kind: 'item', baseId: 'fire_bomb' }),
      rule(always, { kind: 'skill', skillId: 'nope' as never }),
      rule(always, { kind: 'skill', skillId: 'enemy_ghoul_claw' }),
      rule(always, { kind: 'spell', spellId: 'nope' as never }),
      rule(always, { kind: 'item', baseId: 'nope' as never }),
      rule([{ kind: 'selfHpPct', op: 'lt', value: Number.NaN }], { kind: 'defend' }),
      rule([{ kind: 'selfStatus', status: 'nope' as never, present: true }], { kind: 'defend' }),
      rule([{ kind: 'nope' } as never], { kind: 'defend' }),
      rule(always, { kind: 'dance' } as never),
      rule(always, { kind: 'skill', skillId: 'slash', prefer: 'weakest' as never }),
      { id: 'r1', enabled: true, when: always, do: { kind: 'defend' } },
    ]);
    const at = (i: number): string[] => problems.filter((p) => p.index === i).map((p) => p.severity);
    // A skill no weapon in hand grants is a fault of the loadout; a spell that is not prepared and an item that
    // is not on the belt are rules that wait (`info`), and say what for.
    expect(at(0)).toEqual(['warning']);
    expect(at(1)).toEqual(['info']);
    expect(at(2)).toEqual(['info']);
    expect(problems.filter((p) => p.severity === 'info').map((p) => p.message)).toEqual(['Waits until Pyre is prepared (scroll or tome).', 'Waits until you carry Fire Bomb on the belt.']);
    for (const i of [3, 4, 5, 6, 7, 8, 9, 10, 11]) expect(at(i), `rule ${i}`).toEqual(['error']);
    expect(problems.every((p) => p.message.length > 0 && typeof p.ruleId === 'string')).toBe(true);
    // Duplicate ids are errors.
    const dup = validateTactics(hero, [{ id: 'same', enabled: true, when: always, do: { kind: 'defend' } }, { id: 'same', enabled: true, when: always, do: { kind: 'flee' } }]);
    expect(dup.map((p) => [p.index, p.severity])).toEqual([[1, 'error']]);
  });

  it('setTactics replaces the list outside a fight and refuses lists with errors', () => {
    const hero = makeHero('templar');
    const good = [rule(always, { kind: 'skill', skillId: 'cleave' }), rule(always, { kind: 'skill', skillId: 'slash' })];
    expect(setTactics(hero, good)).toEqual({ ok: true, value: undefined });
    expect(hero.tactics).toEqual(good);
    expect(hero.tactics).not.toBe(good);
    const before = structuredClone(hero);
    const r = setTactics(hero, [rule(always, { kind: 'skill', skillId: 'nope' as never })]);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toBe('invalid');
    expect(hero).toEqual(before);
  });

  it('the setTactics command changes the rules from the next hero turn, in the fight and on the hero', () => {
    const t = startFight('templar', ['skeleton_soldier']);
    for (const p of t.enemies[0]!.parts) p.hp = p.maxHp = 500;
    const rules = [rule(always, { kind: 'defend' })];
    expect(command(t.state, t.hero, { kind: 'setTactics', tactics: rules })[0]?.type).toBe('commandQueued');
    expect(t.state.tactics).toEqual(rules);
    expect(t.hero.tactics).toEqual(rules);
    expect(t.state.queue).toHaveLength(0);
    actNext(t, t.heroC);
    expect(eventsOf(t.step(), 'skillUsed')[0]).toMatchObject({ skillId: 'defend', source: 'tactic' });
    expect(command(t.state, t.hero, { kind: 'setTactics', tactics: [rule(always, { kind: 'skill', skillId: 'nope' as never })] })[0]).toMatchObject({ type: 'commandRejected', reason: 'invalid' });
    expect(t.state.tactics).toEqual(rules);
  });

  it('availableSkills lists what the loadout grants and what is usable', () => {
    const templar = availableSkills(makeHero('templar'));
    expect(templar.map((s) => s.skillId)).toEqual(['slash', 'lunge', 'riposte_stance', 'shield_bash', 'brace', 'unarmed_strike', 'defend', 'flee']);
    expect(templar.every((s) => s.usable)).toBe(true);
    expect(templar.find((s) => s.skillId === 'slash')).toMatchObject({ from: 'mainHand' });
    expect(templar.find((s) => s.skillId === 'brace')).toMatchObject({ from: 'offHand' });
    expect(templar.find((s) => s.skillId === 'defend')).toMatchObject({ from: 'basic' });
    // Runes add their skill; a ruined arm takes its weapon away; no bullets, no shot.
    const hero = makeHero('hunter');
    hero.inventory.equipment.mainHand!.sockets = ['rune_blood'];
    expect(availableSkills(hero).find((s) => s.skillId === 'blood_spray')).toMatchObject({ from: 'rune', usable: true, itemId: hero.inventory.equipment.mainHand!.id });
    hero.inventory.equipment.belt!.contents!.items = hero.inventory.equipment.belt!.contents!.items.filter((p) => p.item.baseId !== 'quicksilver_bullets');
    expect(availableSkills(hero).find((s) => s.skillId === 'shoot')?.usable).toBe(false);
    hero.body.parts.armR = { hp: 0, condition: 'mangled' };
    hero.body.wounds.push({ id: 'w1', type: 'mangled', part: 'armR', roomsUntreated: 0, treated: false });
    const maimed = availableSkills(hero);
    expect(maimed.find((s) => s.skillId === 'saw')?.usable).toBe(false);
    expect(maimed.find((s) => s.skillId === 'blood_spray')?.usable).toBe(false);
    expect(maimed.find((s) => s.skillId === 'unarmed_strike')?.usable).toBe(true);
    // R5: one ruined leg still runs (badly); two do not.
    hero.body.parts.legL = { hp: 0, condition: 'mangled' };
    hero.body.wounds.push({ id: 'w2', type: 'mangled', part: 'legL', roomsUntreated: 0, treated: false });
    expect(availableSkills(hero).find((s) => s.skillId === 'flee')?.usable).toBe(true);
    hero.body.parts.legR = { hp: 0, condition: 'mangled' };
    hero.body.wounds.push({ id: 'w3', type: 'mangled', part: 'legR', roomsUntreated: 0, treated: false });
    expect(availableSkills(hero).find((s) => s.skillId === 'flee')?.usable).toBe(false);
    // A two-hander with one arm left is swung one-armed (ADR 0024): its attacks, not its stance; with none, nothing.
    const digger = makeHero('gravedigger');
    digger.body.parts.armL = { hp: 0, condition: 'mangled' };
    digger.body.wounds.push({ id: 'w3', type: 'mangled', part: 'armL', roomsUntreated: 0, treated: false });
    expect(availableSkills(digger).find((s) => s.skillId === 'bury')).toMatchObject({ usable: true, grip: 'oneArm' });
    expect(availableSkills(digger).find((s) => s.skillId === 'dig_in')?.usable).toBe(false);
    digger.body.parts.armR = { hp: 0, condition: 'mangled' };
    digger.body.wounds.push({ id: 'w4', type: 'mangled', part: 'armR', roomsUntreated: 0, treated: false });
    expect(availableSkills(digger).find((s) => s.skillId === 'bury')?.usable).toBe(false);
  });
});

describe('default tactics per origin', () => {
  it('ruling #709: at most 8 readable rules, nothing a fresh hero does not carry, and the vital parts are what they watch', () => {
    for (const origin of ORIGINS) {
      const rules = defaultTactics(origin);
      expect(rules.length, origin).toBeLessThanOrEqual(MAX_DEFAULT_RULES);
      expect(rules.length, origin).toBeGreaterThanOrEqual(5);
      // A fresh hero of the origin has no error, no warning and no "waits until…" on his own list.
      expect(validateTactics(makeHero(origin), rules), origin).toEqual([]);
      // Healing is keyed to Death's Door and to the head and torso, never to the total.
      const heals = rules.filter((r) => (r.do.kind === 'item' && (r.do.baseId === 'blood_vial' || r.do.baseId === 'bandage')) || (r.do.kind === 'spell' && r.do.spellId === 'rite_of_mending'));
      expect(heals.length, origin).toBeGreaterThanOrEqual(3);
      // No default rule spends a turn on a bandage in a fight: at Death's Door it buys less than the blow it
      // costs (measured: without it the templar wins 4–13 points more often against elites and bosses).
      expect(rules.some((r) => r.do.kind === 'item' && r.do.baseId === 'bandage'), origin).toBe(false);
      // Every origin drinks at Death's Door and when the torso or the head runs low (#935).
      for (const cue of ['door', 'torso', 'head'] as const) {
        expect(rules.some((r) => r.do.kind === 'item' && r.do.baseId === 'blood_vial' && r.when.some((c) => (cue === 'door' ? c.kind === 'selfDeathsDoor' : c.kind === 'selfPartHpPct' && c.part === cue))), `${origin} ${cue}`).toBe(true);
      }
      for (const r of heals) {
        expect(r.when.every((c) => c.kind === 'selfDeathsDoor' || (c.kind === 'selfPartHpPct' && (c.part === 'head' || c.part === 'torso') && c.value === VITAL_PCT)), `${origin} ${JSON.stringify(r.when)}`).toBe(true);
      }
      expect(rules.some((r) => r.when.some((c) => c.kind === 'selfPartHpPct' && c.part === 'torso'))).toBe(true);
      expect(rules.some((r) => r.when.some((c) => c.kind === 'selfPartHpPct' && c.part === 'head'))).toBe(true);
      expect(rules.some((r) => r.when.some((c) => c.kind === 'selfHpPct'))).toBe(false);
    }
  });

  it('a torso below the mark with the total still high is answered: the vial goes to the torso', () => {
    const hero = makeHero('templar');
    const t = startFight(hero, ['skeleton_soldier']);
    for (const p of t.enemies[0]!.parts) p.hp = p.maxHp = 1000;
    const torso = t.heroC.parts.find((p) => p.id === 'torso')!;
    const cut = torso.hp - Math.floor(torso.maxHp * 0.3);
    t.hero.body.parts.torso.hp -= cut;
    torso.hp -= cut;
    t.heroC.hp -= cut;
    expect(t.heroC.hp / t.heroC.maxHp).toBeGreaterThan(0.7); // the total would not have tripped anything
    actNext(t, t.heroC);
    const events = t.step();
    expect(eventsOf(events, 'itemUsed')[0]).toMatchObject({ baseId: 'blood_vial' });
    expect(t.hero.body.parts.torso.hp).toBeGreaterThan(torso.maxHp * 0.3);
  });

  it('the occultist drinks when the Rite is spent (playtest: dead at Death\'s Door with four vials on the belt)', () => {
    const hero = makeHero('occultist', { quick: { blood_vial: 3 } });
    for (const slot of hero.inventory.scrolls) if (slot?.baseId === 'scroll_rite_of_mending') slot.charges = 1;
    const t = startFight(hero, ['skeleton_soldier']);
    for (const p of t.enemies[0]!.parts) p.hp = p.maxHp = 1000;
    const torso = t.heroC.parts.find((p) => p.id === 'torso')!;
    const wound = (): void => {
      const cut = t.hero.body.parts.torso.hp - Math.floor(torso.maxHp * 0.2);
      t.hero.body.parts.torso.hp -= cut;
      torso.hp -= cut;
      t.heroC.hp -= cut;
    };
    wound();
    actNext(t, t.heroC);
    expect(eventsOf(t.step(), 'spellCast')[0]).toMatchObject({ spellId: 'rite_of_mending' }); // the Rite first
    wound();
    actNext(t, t.heroC);
    expect(eventsOf(t.step(), 'itemUsed')[0]).toMatchObject({ baseId: 'blood_vial' }); // spent: now the belt
    // The head is the vial's alone.
    const head = t.heroC.parts.find((p) => p.id === 'head')!;
    const cut = t.hero.body.parts.head.hp - 2;
    t.hero.body.parts.head.hp -= cut;
    head.hp -= cut;
    t.heroC.hp -= cut;
    t.hero.body.parts.torso.hp = torso.hp = torso.maxHp;
    actNext(t, t.heroC);
    expect(eventsOf(t.step(), 'itemUsed')[0]).toMatchObject({ baseId: 'blood_vial' });
  });

  it('the occultist spends essence: her default rules cast the tome, and the essence comes back', () => {
    const t = startFight('occultist', ['skeleton_soldier', 'skeleton_soldier']);
    for (const c of t.enemies) for (const p of c.parts) p.hp = p.maxHp = 1000;
    const full = t.heroC.essence;
    actNext(t, t.heroC);
    const events = t.step();
    expect(eventsOf(events, 'spellCast')[0]).toMatchObject({ spellId: 'ember_volley', form: 'tome' });
    expect(t.heroC.essence).toBeLessThan(full);
  });

  it('validate without errors against the starting kits, and every origin gets to use its own toys', () => {
    for (const origin of ORIGINS) {
      const hero = makeHero(origin);
      expect(hero.tactics).toEqual(defaultTactics(origin));
      expect(validateTactics(hero, DEFAULT_TACTICS[origin]).filter((p) => p.severity === 'error')).toEqual([]);
      // What createHero hands out (the origin's own list) is valid too.
      expect(validateTactics(hero, getOrigin(origin).tactics).filter((p) => p.severity === 'error')).toEqual([]);
    }
    const used = (origin: (typeof ORIGINS)[number], creatures: Parameters<typeof startFight>[1], seeds = 12): Set<string> => {
      const out = new Set<string>();
      for (let seed = 1; seed <= seeds; seed++) {
        const t = startFight(origin, creatures, { seed });
        for (const e of t.run()) {
          if (e.type === 'skillUsed' && e.actor === 'hero') out.add(e.skillId);
          if (e.type === 'spellCast') out.add(e.spellId);
          if (e.type === 'itemUsed') out.add(e.baseId);
        }
      }
      return out;
    };
    const templar = used('templar', ['grave_knight']);
    for (const s of ['slash', 'lunge', 'riposte_stance', 'shield_bash', 'blood_vial']) expect(templar.has(s), `templar ${s}`).toBe(true);
    const hunter = used('hunter', ['grave_knight', 'skeleton_archer']);
    for (const s of ['saw', 'shoot', 'point_blank']) expect(hunter.has(s), `hunter ${s}`).toBe(true);
    const occultist = used('occultist', ['ghoul', 'ghoul', 'bone_rat_swarm']);
    for (const s of ['stab', 'ember_volley', 'rite_of_mending']) expect(occultist.has(s), `occultist ${s}`).toBe(true);
    const digger = used('gravedigger', ['ghoul', 'ghoul', 'skeleton_soldier', 'skeleton_archer'], 24);
    for (const s of ['bury', 'dig_in']) expect(digger.has(s), `gravedigger ${s}`).toBe(true);
  });
});
