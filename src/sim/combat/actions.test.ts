/**
 * Actions end to end: player commands, belt items, ammo, scrolls and tomes with every requirement kind, runes and
 * oils, ranks and reach, corpses and summons, enemy intents, XP and loot.
 */
import { describe, expect, it } from 'vitest';
import { SPELLS, SPELL_REQUIREMENT_KINDS } from '../../data/ids';
import type { SpellRequirementKind } from '../../data/ids';
import { getSkill } from '../../data/skills';
import { getSpell } from '../../data/spells';
import { heroGrids } from '../inventory';
import { computeStats } from '../stats';
import type { CombatEvent, Combatant, CombatantPart, Hero, TacticRule } from '../types';
import { inflict } from './damage';
import { runAction, skillAction } from './effects';
import { partOf } from './fight';
import { checkSpellRequirements, command, fleeChance, isOver, scrollSlotsNow, simulateFight, validateTactics } from './index';
import { reachable, weaponFor, skillSources } from './tactics';
import { XP_MULT } from './tuning';
import { actNext, beltCount, encounterOf, eventsOf, genContext, give, makeHero, setHeroStat, startFight } from './testkit';

const part = (c: Combatant, id: string): CombatantPart => partOf(c, id as never) as CombatantPart;
const only = (rule: Omit<TacticRule, 'id' | 'enabled'>): TacticRule[] => [{ id: 'only', enabled: true, ...rule }];

function heroTurn(t: ReturnType<typeof startFight>): CombatEvent[] {
  actNext(t, t.heroC);
  return t.step();
}

function tough(t: ReturnType<typeof startFight>): void {
  for (const c of t.enemies) {
    for (const p of c.parts) p.hp = p.maxHp = 1000;
    c.hp = c.maxHp = c.parts.length * 1000;
  }
}

describe('player commands', () => {
  it('are queued, consumed at the hero turn in order, and beat the tactics', () => {
    const t = startFight(makeHero('templar', { quick: { fire_bomb: 2 } }), ['skeleton_soldier', 'skeleton_soldier']);
    tough(t);
    const slot = heroGrids(t.hero).belt!.items.find((p) => p.item.baseId === 'fire_bomb')!.x;
    expect(command(t.state, t.hero, { kind: 'useBeltItem', slot })).toEqual([{ type: 'commandQueued', command: { kind: 'useBeltItem', slot } }]);
    expect(t.state.queue).toHaveLength(1);
    const events = heroTurn(t);
    expect(eventsOf(events, 'tacticMatched')).toHaveLength(0);
    expect(eventsOf(events, 'itemUsed')[0]).toMatchObject({ baseId: 'fire_bomb', slot, targets: t.enemies.map((e) => e.id) });
    expect(eventsOf(events, 'itemConsumed')[0]).toMatchObject({ baseId: 'fire_bomb', reason: 'used', stackLeft: 1 });
    expect(eventsOf(events, 'damage').filter((e) => e.damageType === 'fire' && e.source === 'item')).toHaveLength(2);
    expect(beltCount(t.hero, 'fire_bomb')).toBe(1);
    expect(t.state.queue).toHaveLength(0);
    // The last one empties the slot.
    command(t.state, t.hero, { kind: 'useBeltItem', slot });
    expect(eventsOf(heroTurn(t), 'itemConsumed')[0]).toMatchObject({ stackLeft: 0 });
    expect(beltCount(t.hero, 'fire_bomb')).toBe(0);
    expect(heroGrids(t.hero).belt!.items.some((p) => p.item.baseId === 'fire_bomb')).toBe(false);
    // An empty slot is refused at once; a command that became impossible is rejected at the turn and tactics take over.
    expect(command(t.state, t.hero, { kind: 'useBeltItem', slot })[0]).toMatchObject({ type: 'commandRejected', reason: 'not_found' });
    const vial = heroGrids(t.hero).belt!.items.find((p) => p.item.baseId === 'blood_vial')!;
    command(t.state, t.hero, { kind: 'useBeltItem', slot: vial.x });
    vial.item.stack = 0;
    heroGrids(t.hero).belt!.items = heroGrids(t.hero).belt!.items.filter((p) => p !== vial);
    const after = heroTurn(t);
    expect(eventsOf(after, 'commandRejected')[0]).toMatchObject({ reason: 'unavailable' });
    expect(eventsOf(after, 'tacticMatched')).toHaveLength(1);
    expect(eventsOf(after, 'skillUsed')).toHaveLength(1);
  });

  it('a chosen target is honoured; cancel empties the queue; the queue is bounded', () => {
    const t = startFight(makeHero('templar', { quick: { throwing_knives: 3 } }), ['skeleton_soldier', 'skeleton_soldier', 'skeleton_archer']);
    tough(t);
    const slot = heroGrids(t.hero).belt!.items.find((p) => p.item.baseId === 'throwing_knives')!.x;
    command(t.state, t.hero, { kind: 'useBeltItem', slot, target: t.enemies[2]!.id });
    expect(eventsOf(heroTurn(t), 'itemUsed')[0]?.targets).toEqual([t.enemies[2]!.id]);
    command(t.state, t.hero, { kind: 'flee' });
    command(t.state, t.hero, { kind: 'useBeltItem', slot });
    expect(command(t.state, t.hero, { kind: 'cancel' })[0]?.type).toBe('commandQueued');
    expect(t.state.queue).toHaveLength(0);
    for (let i = 0; i < 8; i++) expect(command(t.state, t.hero, { kind: 'flee' })[0]?.type).toBe('commandQueued');
    expect(command(t.state, t.hero, { kind: 'flee' })[0]).toMatchObject({ type: 'commandRejected', reason: 'unavailable' });
    expect(command(t.state, t.hero, { kind: 'dance' } as never)[0]).toMatchObject({ type: 'commandRejected', reason: 'invalid' });
  });

  it('a lantern on the belt is not something to use in a fight', () => {
    const t = startFight('gravedigger', ['skeleton_soldier']);
    const lantern = heroGrids(t.hero).belt!.items.find((p) => p.item.baseId === 'lantern');
    expect(lantern).toBeDefined();
    expect(command(t.state, t.hero, { kind: 'useBeltItem', slot: lantern!.x })[0]).toMatchObject({ type: 'commandRejected', reason: 'unavailable' });
  });
});

describe('fleeing', () => {
  it('is an agility check: fewer enemies and earlier failures help; success ends the fight as fled', () => {
    const t = startFight('hunter', ['skeleton_soldier', 'skeleton_soldier', 'skeleton_soldier']);
    setHeroStat(t, 'fleeChance', 50);
    expect(fleeChance(t.state, t.hero)).toBe(40);
    t.state.tally!.fleeAttempts = 2;
    expect(fleeChance(t.state, t.hero)).toBe(60);
    setHeroStat(t, 'fleeChance', 500);
    expect(fleeChance(t.state, t.hero)).toBe(95);
    command(t.state, t.hero, { kind: 'flee' });
    setHeroStat(t, 'fleeChance', 1000);
    let events: CombatEvent[] = [];
    for (let i = 0; i < 40 && !isOver(t.state); i++) {
      if (t.state.queue.length === 0) command(t.state, t.hero, { kind: 'flee' });
      events = heroTurn(t);
      if (eventsOf(events, 'fleeAttempt')[0]?.success) break;
    }
    expect(eventsOf(events, 'fleeAttempt')[0]).toMatchObject({ actor: 'hero', success: true });
    expect(t.state.outcome).toBe('fled');
    expect(events[events.length - 1]).toMatchObject({ type: 'combatEnd', outcome: 'fled' });
    // contract-6: slipping past pays nothing, even for what fell before the hero ran.
    const ran = startFight('hunter', ['bone_rat_swarm', 'grave_knight'], { seed: 5 });
    inflict(ran.f, { actor: ran.heroC, target: ran.enemies[0]!, amount: 9999, damageType: 'pierce', part: ran.enemies[0]!.parts.find((p) => p.vital)!, crit: false, source: 'skill', raw: true });
    setHeroStat(ran, 'fleeChance', 1000);
    command(ran.state, ran.hero, { kind: 'flee' });
    actNext(ran, ran.heroC);
    const out = ran.step();
    expect(ran.state.outcome).toBe('fled');
    expect(eventsOf(out, 'xp')).toEqual([]);
    expect(eventsOf(out, 'combatEnd')[0]!.result).toMatchObject({ outcome: 'fled', xp: 0, loot: [], kills: ['bone_rat_swarm'] });
    expect(t.state.result?.loot).toEqual([]);
  });

  it('a failed attempt costs the turn and the nerve', () => {
    const t = startFight('templar', ['skeleton_soldier']);
    setHeroStat(t, 'fleeChance', -1000);
    setHeroStat(t, 'stressResist', 0);
    expect(fleeChance(t.state, t.hero)).toBe(5);
    let failed: CombatEvent[] | null = null;
    for (let i = 0; i < 30 && !failed && !isOver(t.state); i++) {
      command(t.state, t.hero, { kind: 'flee' });
      const events = heroTurn(t);
      if (eventsOf(events, 'fleeAttempt')[0]?.success === false) failed = events;
    }
    expect(failed).not.toBeNull();
    expect(eventsOf(failed!, 'turnSkipped')[0]).toMatchObject({ reason: 'fleeFailed' });
    expect(eventsOf(failed!, 'stress').some((e) => e.reason === 'fleeFailed' && e.delta > 0)).toBe(true);
    expect(t.state.tally!.fleeAttempts).toBeGreaterThan(0);
  });

  it('is impossible where the room forbids it or both legs are ruined; on one leg it is a crawl at a third of the chance (R5)', () => {
    const boss = startFight('templar', ['bone_warden'], { context: { canFlee: false } });
    expect(fleeChance(boss.state, boss.hero)).toBe(0);
    expect(command(boss.state, boss.hero, { kind: 'flee' })[0]).toMatchObject({ type: 'commandRejected', reason: 'cannot_flee' });
    const whole = startFight(makeHero('templar'), ['skeleton_soldier']);
    const full = fleeChance(whole.state, whole.hero);
    const hero = makeHero('templar');
    hero.body.parts.legL = { hp: 0, condition: 'mangled' };
    hero.body.wounds.push({ id: 'w1', type: 'mangled', part: 'legL', roomsUntreated: 0, treated: false });
    const lame = startFight(hero, ['skeleton_soldier']);
    expect(fleeChance(lame.state, lame.hero)).toBe(Math.max(1, Math.round(full / 3)));
    expect(fleeChance(lame.state, lame.hero)).toBeGreaterThan(0);
    expect(command(lame.state, lame.hero, { kind: 'flee' })[0]).toMatchObject({ type: 'commandQueued' });
    expect(eventsOf(heroTurn(lame), 'fleeAttempt')).toHaveLength(1);
    const none = makeHero('templar');
    none.body.parts.legL = { hp: 0, condition: 'mangled' };
    none.body.parts.legR = { hp: 0, condition: 'mangled' };
    none.body.wounds.push({ id: 'w1', type: 'mangled', part: 'legL', roomsUntreated: 0, treated: false }, { id: 'w2', type: 'mangled', part: 'legR', roomsUntreated: 0, treated: false });
    const legless = startFight(none, ['skeleton_soldier']);
    expect(fleeChance(legless.state, legless.hero)).toBe(0);
    expect(command(legless.state, legless.hero, { kind: 'flee' })[0]).toMatchObject({ reason: 'cannot_flee' });
    legless.state.tactics = only({ when: [{ kind: 'always' }], do: { kind: 'flee' } });
    expect(eventsOf(heroTurn(legless), 'fleeAttempt')).toHaveLength(0);
  });
});

describe('belt items and ammo', () => {
  it('a vial heals the worst parts first and is spent; a bandage closes a light bleed only', () => {
    const hero = makeHero('templar');
    hero.body.parts.head.hp = 2;
    hero.body.parts.torso.hp = 10;
    hero.statuses.push({ status: 'bleed', severity: 'light', duration: 3, stacks: 1, potency: 2 }, { status: 'bleed', severity: 'heavy', duration: -1, stacks: 1, potency: 3 });
    const t = startFight(hero, ['skeleton_soldier']);
    tough(t);
    t.enemies[0]!.stats.accuracy = -1000;
    const belt = heroGrids(t.hero).belt!;
    const slotOf = (id: string): number => belt.items.find((p) => p.item.baseId === id)!.x;
    command(t.state, t.hero, { kind: 'useBeltItem', slot: slotOf('blood_vial') });
    const drink = heroTurn(t);
    const healed = eventsOf(drink, 'heal').find((e) => e.source === 'item')!;
    expect(healed.amount).toBeGreaterThanOrEqual(15);
    expect(t.hero.body.parts.head.hp).toBeGreaterThan(2);
    expect(eventsOf(drink, 'partDamaged').some((e) => e.target === 'hero' && e.part === 'head')).toBe(true);
    expect(beltCount(t.hero, 'blood_vial')).toBe(1);
    command(t.state, t.hero, { kind: 'useBeltItem', slot: slotOf('bandage') });
    const bind = heroTurn(t);
    expect(eventsOf(bind, 'statusExpired').filter((e) => e.by === 'cleanse').map((e) => e.status)).toEqual(['bleed']);
    expect(t.heroC.statuses.filter((s) => s.status === 'bleed').map((s) => s.severity)).toEqual(['heavy']);
    expect(t.hero.statuses.map((s) => s.severity)).toEqual(['heavy']);
  });

  it('shooting spends a bullet from the belt; without bullets the pistol is useless', () => {
    const t = startFight('hunter', ['skeleton_soldier', 'skeleton_archer']);
    tough(t);
    t.state.tactics = only({ when: [{ kind: 'always' }], do: { kind: 'skill', skillId: 'shoot', prefer: 'back' } });
    const events = heroTurn(t);
    expect(eventsOf(events, 'skillUsed')[0]).toMatchObject({ skillId: 'shoot', targets: [t.enemies[1]!.id], anim: 'shoot', sfx: 'gunshot' });
    expect(eventsOf(events, 'itemConsumed')[0]).toMatchObject({ baseId: 'quicksilver_bullets', reason: 'ammo', stackLeft: 11 });
    expect(beltCount(t.hero, 'quicksilver_bullets')).toBe(11);
    // Reloading takes a turn: the rule is not possible now, the fallback saws.
    expect(eventsOf(heroTurn(t), 'skillUsed')[0]).toMatchObject({ skillId: 'saw', source: 'fallback' });
    expect(eventsOf(heroTurn(t), 'skillUsed')[0]).toMatchObject({ skillId: 'shoot' });
    heroGrids(t.hero).belt!.items = heroGrids(t.hero).belt!.items.filter((p) => p.item.baseId !== 'quicksilver_bullets');
    heroTurn(t);
    expect(eventsOf(heroTurn(t), 'skillUsed')[0]).toMatchObject({ skillId: 'saw', source: 'fallback' });
  });

  it('shots break stances and stagger', () => {
    const t = startFight('hunter', ['grave_knight'], { seed: 3 });
    tough(t);
    const knight = t.enemies[0]!;
    const shoot = { ...skillAction(getSkill('shoot')), accuracy: 1000 };
    let staggers = 0;
    for (let i = 0; i < 200; i++) {
      knight.statuses = [{ status: 'guard', duration: 2, stacks: 1, potency: 50 }, { status: 'riposte', duration: 2, stacks: 1, potency: 70 }];
      knight.gauge = 800;
      t.f.out.length = 0;
      if (runAction(t.f, t.heroC, shoot, [knight], 'skill', { damage: [10, 16], damageType: 'pierce', riders: [] }).hits === 0) continue;
      expect(knight.statuses).toHaveLength(0);
      expect(eventsOf(t.f.out, 'riposte')).toHaveLength(0);
      if (eventsOf(t.f.out, 'gauge').length > 0) {
        staggers += 1;
        expect(knight.gauge).toBe(550);
      }
    }
    expect(staggers).toBeGreaterThan(70);
    expect(staggers).toBeLessThan(130);
  });

  it('oils coat the weapon: an elemental rider on every weapon hit, for a number of fights', () => {
    const hero = makeHero('templar', { quick: { holy_water: 1 } });
    const t = startFight(hero, ['skeleton_soldier']);
    tough(t);
    const slot = heroGrids(t.hero).belt!.items.find((p) => p.item.baseId === 'holy_water')!.x;
    command(t.state, t.hero, { kind: 'useBeltItem', slot });
    heroTurn(t);
    expect(t.hero.inventory.equipment.mainHand?.coating).toEqual({ oil: 'holy_water', fightsLeft: 3 });
    t.state.tactics = only({ when: [{ kind: 'always' }], do: { kind: 'skill', skillId: 'slash' } });
    setHeroStat(t, 'accuracy', 1000);
    const events = heroTurn(t);
    const dmg = eventsOf(events, 'damage').filter((e) => e.target === t.enemies[0]!.id && e.source === 'skill');
    expect(dmg.map((e) => e.damageType)).toEqual(['slash', 'holy']);
    expect(dmg[1]!.amount).toBeGreaterThan(0);
    // One fight later the coating has one fight less; after the last it is gone.
    const r = simulateFight(t.hero, encounterOf(['bone_rat_swarm']), 1);
    expect(r.hero.inventory.equipment.mainHand?.coating?.fightsLeft).toBe(2);
    r.hero.inventory.equipment.mainHand!.coating!.fightsLeft = 1;
    expect(simulateFight(r.hero, encounterOf(['bone_rat_swarm']), 1).hero.inventory.equipment.mainHand?.coating).toBeUndefined();
  });

  it('a socketed rune adds its element to weapon hits and its skill to the list', () => {
    const hero = makeHero('templar', { tactics: [] });
    hero.inventory.equipment.mainHand!.sockets = ['rune_flame'];
    const t = startFight(hero, ['blood_cultist']);
    tough(t);
    const src = skillSources(t.hero, []).find((s) => s.skillId === 'slash')!;
    expect(weaponFor(t.hero, src)).toMatchObject({ damageType: 'slash', type: 'sword', riders: ['fire'] });
    setHeroStat(t, 'accuracy', 1000);
    const essence = t.heroC.essence;
    const events = heroTurn(t);
    expect(eventsOf(events, 'skillUsed')[0]).toMatchObject({ skillId: 'ember_strike', source: 'fallback' });
    expect(eventsOf(events, 'essence')[0]).toMatchObject({ target: 'hero', delta: -getSkill('ember_strike').cost!.essence! });
    expect(t.hero.essence).toBeLessThan(essence);
    expect(eventsOf(events, 'damage').some((e) => e.damageType === 'fire')).toBe(true);
    const next = heroTurn(t);
    expect(eventsOf(next, 'skillUsed')[0]?.skillId).not.toBe('ember_strike');
    expect(eventsOf(next, 'damage').filter((e) => e.source === 'skill').map((e) => e.damageType)).toContain('fire');
  });
});

describe('scrolls and tomes', () => {
  it('a scroll cast spends a charge; at zero it crumbles and frees nothing but ash', () => {
    const t = startFight(makeHero('occultist', { scrolls: ['scroll_ember_volley', 'scroll_rite_of_mending'] }), ['skeleton_soldier', 'skeleton_soldier', 'skeleton_archer']);
    tough(t);
    const scroll = t.hero.inventory.scrolls[0]!;
    expect(scroll.charges).toBe(getSpell('ember_volley').scrollCharges);
    t.state.tactics = only({ when: [{ kind: 'always' }], do: { kind: 'spell', spellId: 'ember_volley' } });
    const essence = t.heroC.essence;
    const first = heroTurn(t);
    expect(eventsOf(first, 'spellCast')[0]).toMatchObject({ actor: 'hero', spellId: 'ember_volley', form: 'scroll', itemId: scroll.id, slot: 0, chargesLeft: 2, anim: 'cast' });
    expect(eventsOf(first, 'hit').length + eventsOf(first, 'miss').length + eventsOf(first, 'dodge').length).toBe(3);
    expect(t.heroC.essence).toBeGreaterThanOrEqual(essence); // scrolls cost no essence
    heroTurn(t);
    const last = heroTurn(t);
    expect(eventsOf(last, 'spellCast')[0]?.chargesLeft).toBe(0);
    expect(eventsOf(last, 'itemConsumed')[0]).toMatchObject({ itemId: scroll.id, reason: 'crumbled', stackLeft: 0 });
    expect(t.hero.inventory.scrolls[0]).toBeNull();
    // Nothing left to read: the rule is skipped.
    expect(eventsOf(heroTurn(t), 'skillUsed')[0]?.source).toBe('fallback');
  });

  it('a tome costs essence and cools down; castScroll can be commanded by slot', () => {
    const hero = makeHero('occultist', { scrolls: ['tome_rime_shard'] });
    const t = startFight(hero, ['skeleton_soldier', 'ghoul']);
    tough(t);
    const cost = getSpell('rime_shard').tomeCost;
    const essence = t.heroC.essence;
    expect(command(t.state, t.hero, { kind: 'castScroll', slot: 0, target: t.enemies[1]!.id })[0]?.type).toBe('commandQueued');
    const events = heroTurn(t);
    expect(eventsOf(events, 'spellCast')[0]).toMatchObject({ spellId: 'rime_shard', form: 'tome', targets: [t.enemies[1]!.id] });
    expect(eventsOf(events, 'spellCast')[0]?.chargesLeft).toBeUndefined();
    expect(eventsOf(events, 'essence')[0]).toMatchObject({ delta: -cost.essence! });
    expect(t.heroC.essence).toBe(essence - cost.essence!);
    expect(t.heroC.cooldowns['spell:rime_shard']).toBeGreaterThan(0);
    expect(t.hero.inventory.scrolls[0]).not.toBeNull();
    // On cooldown: the command is rejected when its turn comes.
    command(t.state, t.hero, { kind: 'castScroll', slot: 0 });
    expect(eventsOf(heroTurn(t), 'commandRejected')[0]).toMatchObject({ reason: 'unavailable' });
    expect(command(t.state, t.hero, { kind: 'castScroll', slot: 5 })[0]).toMatchObject({ type: 'commandRejected', reason: 'not_found' });
  });

  it('contract-5: a prepared slot at or beyond the scrollSlots stat is sealed — rules skip it, commands are refused, the check says why', () => {
    // An occultist at level 1 has two slots; the third scroll sits in a sealed one (index 2).
    const hero = makeHero('occultist', { scrolls: ['scroll_rite_of_mending', 'scroll_grave_chill', 'scroll_ember_volley'] });
    expect(computeStats(hero).stats.scrollSlots).toBe(2);
    hero.tactics = [{ id: 'volley', enabled: true, when: [{ kind: 'always' }], do: { kind: 'spell', spellId: 'ember_volley' } }];
    expect(validateTactics(hero, hero.tactics).map((p) => [p.severity, p.message])).toEqual([['warning', 'Ember Volley: its scroll slot is sealed']]);
    expect(checkSpellRequirements(hero, 'ember_volley', 'scroll')).toEqual({ ok: false, failed: ['attribute'] });
    expect(checkSpellRequirements(hero, 'ember_volley', 'scroll', undefined, 2).ok).toBe(false);
    expect(checkSpellRequirements(hero, 'grave_chill', 'scroll', undefined, 1).ok).toBe(true);
    // No copy prepared: the answer is the spell's own requirements (an item still in the bags).
    expect(checkSpellRequirements(hero, 'rime_shard', 'scroll')).toEqual({ ok: true, failed: [] });

    const t = startFight(hero, ['skeleton_soldier', 'skeleton_soldier', 'skeleton_archer']);
    tough(t);
    expect(checkSpellRequirements(t.hero, 'ember_volley', 'scroll', t.state)).toEqual({ ok: false, failed: ['attribute'] });
    // The rule finds only the sealed copy: skipped, the fallback acts, the scroll keeps its charges.
    const charges = t.hero.inventory.scrolls[2]!.charges;
    const first = heroTurn(t);
    expect(eventsOf(first, 'spellCast')).toEqual([]);
    expect(eventsOf(first, 'skillUsed')[0]?.source).toBe('fallback');
    expect(t.hero.inventory.scrolls[2]!.charges).toBe(charges);
    expect(command(t.state, t.hero, { kind: 'castScroll', slot: 2 })[0]).toMatchObject({ type: 'commandRejected', reason: 'requirements' });
    expect(command(t.state, t.hero, { kind: 'castScroll', slot: 1 })[0]?.type).toBe('commandQueued');
    expect(eventsOf(heroTurn(t), 'spellCast')[0]).toMatchObject({ spellId: 'grave_chill' });

    // A second copy in an open slot is what a rule casts.
    const twice = makeHero('occultist', { scrolls: ['scroll_ember_volley', 'scroll_rite_of_mending', 'scroll_ember_volley'] });
    twice.tactics = hero.tactics;
    expect(validateTactics(twice, twice.tactics)).toEqual([]);
    expect(checkSpellRequirements(twice, 'ember_volley', 'scroll').ok).toBe(true);
    const t2 = startFight(twice, ['skeleton_soldier', 'skeleton_soldier']);
    tough(t2);
    const cast = heroTurn(t2);
    expect(eventsOf(cast, 'spellCast')[0]).toMatchObject({ spellId: 'ember_volley' });
    expect([t2.hero.inventory.scrolls[0]!.charges, t2.hero.inventory.scrolls[2]!.charges]).toEqual([2, 3]);
  });

  it('contract-5: a concussion in the fight seals the slot at once, and a queued cast fails when its turn comes', () => {
    // tools' fuzz seed 1: a hunter (INT 10, one slot) is concussed: INT 8, no slot left.
    const hero = makeHero('hunter', { scrolls: ['scroll_ember_volley'] });
    expect(computeStats(hero).stats.scrollSlots).toBe(1);
    const t = startFight(hero, ['skeleton_soldier', 'skeleton_soldier']);
    tough(t);
    expect(command(t.state, t.hero, { kind: 'castScroll', slot: 0 })[0]?.type).toBe('commandQueued');
    const concuss = skillAction({ ...getSkill('enemy_shield_shove'), effects: [{ kind: 'wound', wound: 'concussion' }] });
    runAction(t.f, t.enemies[0]!, concuss, [t.heroC], 'skill');
    expect(t.hero.body.wounds.map((w) => w.type)).toContain('concussion');
    expect(checkSpellRequirements(t.hero, 'ember_volley', 'scroll', t.state)).toEqual({ ok: false, failed: ['attribute'] });
    expect([scrollSlotsNow(t.hero, t.state), scrollSlotsNow(makeHero('hunter')), scrollSlotsNow(makeHero('occultist'))]).toEqual([0, 1, 2]);
    const events = heroTurn(t);
    expect(eventsOf(events, 'spellCast')).toEqual([]);
    expect(eventsOf(events, 'spellFailed')[0]).toMatchObject({ spellId: 'ember_volley', failed: ['attribute'] });
    expect(eventsOf(events, 'commandRejected')[0]).toMatchObject({ reason: 'requirements' });
    // The scroll stays where it is, untouched.
    expect(t.hero.inventory.scrolls[0]).toMatchObject({ baseId: 'scroll_ember_volley', charges: 3 });
    expect(command(t.state, t.hero, { kind: 'castScroll', slot: 0 })[0]).toMatchObject({ type: 'commandRejected', reason: 'requirements' });
  });

  it('checkSpellRequirements reports each requirement kind', () => {
    const failing = (hero: Hero, spell: (typeof SPELLS)[number], form: 'scroll' | 'tome', t?: ReturnType<typeof startFight>): SpellRequirementKind[] => checkSpellRequirements(hero, spell, form, t?.state).failed;
    const seen = new Set<SpellRequirementKind>();
    const note = (kinds: SpellRequirementKind[]): SpellRequirementKind[] => {
      for (const k of kinds) seen.add(k);
      return kinds;
    };
    const occultist = makeHero('occultist');
    const templar = makeHero('templar');
    // attribute
    expect(checkSpellRequirements(occultist, 'pyre', 'scroll')).toEqual({ ok: true, failed: [] });
    expect(note(failing(templar, 'pyre', 'scroll'))).toEqual(['attribute']);
    // catalyst (tome of pyre) — the occultist holds one, lacks INT 15 at level 1
    expect(note(failing(templar, 'pyre', 'tome'))).toEqual(['attribute', 'catalyst']);
    // sight: lost eyes or the blind status; Sight Beyond needs none
    const blind = makeHero('occultist');
    blind.body.eyes = { eyeL: 'lost', eyeR: 'lost' };
    blind.body.wounds.push({ id: 'e1', type: 'eyeLost', eye: 'eyeL', roomsUntreated: 0, treated: false }, { id: 'e2', type: 'eyeLost', eye: 'eyeR', roomsUntreated: 0, treated: false });
    expect(note(failing(blind, 'ember_volley', 'scroll'))).toEqual(['sight']);
    expect(failing(blind, 'sight_beyond', 'scroll')).toEqual([]);
    const dazzled = startFight(makeHero('occultist'), ['skeleton_soldier']);
    dazzled.heroC.statuses.push({ status: 'blind', duration: 2, stacks: 1, potency: 1 });
    expect(failing(dazzled.hero, 'ember_volley', 'scroll', dazzled)).toEqual(['sight']);
    dazzled.heroC.buffs.push({ name: 'Sight Beyond', bonus: { rules: ['eldritch_sight'] }, turnsLeft: 3, positive: true });
    expect(failing(dazzled.hero, 'ember_volley', 'scroll', dazzled)).toEqual([]);
    // freeHand: dagger + grimoire leave none; put the grimoire away and there is one
    expect(note(failing(occultist, 'sanctuary', 'scroll'))).toEqual(['freeHand']);
    const free = makeHero('occultist', { equip: { offHand: null } });
    expect(failing(free, 'sanctuary', 'scroll')).toEqual([]);
    expect(note(failing(makeHero('gravedigger'), 'sanctuary', 'scroll'))).toContain('freeHand'); // a two-hander fills both
    // bothArms
    const oneArm = makeHero('occultist');
    oneArm.body.parts.armL = { hp: 0, condition: 'mangled' };
    oneArm.body.wounds.push({ id: 'w1', type: 'mangled', part: 'armL', roomsUntreated: 0, treated: false });
    expect(note(failing(oneArm, 'storm_litany', 'scroll'))).toEqual(['bothArms']);
    expect(failing(occultist, 'storm_litany', 'scroll')).toEqual([]);
    // stress windows
    expect(note(failing(occultist, 'whispers_of_the_void', 'scroll'))).toEqual(['stress']);
    const broken = makeHero('occultist');
    broken.mind.stress = 120;
    expect(failing(broken, 'whispers_of_the_void', 'scroll')).toEqual([]);
    expect(failing(broken, 'consecrate', 'scroll')).toEqual(['stress']);
    // blood: the torso must hold more than the price
    expect(failing(occultist, 'sanguine_lance', 'scroll')).toEqual([]);
    const drained = makeHero('occultist');
    drained.body.parts.torso.hp = getSpell('sanguine_lance').scrollCost!.hp!;
    expect(note(failing(drained, 'sanguine_lance', 'scroll'))).toEqual(['blood']);
    // corpse: only in a fight, only with one on the field
    expect(note(failing(occultist, 'corpse_explosion', 'scroll'))).toEqual(['corpse']);
    const field = startFight(makeHero('occultist'), ['skeleton_soldier', 'skeleton_soldier']);
    expect(failing(field.hero, 'corpse_explosion', 'scroll', field)).toEqual(['corpse']);
    inflict(field.f, { actor: field.heroC, target: field.enemies[0]!, amount: 8, damageType: 'pierce', part: part(field.enemies[0]!, 'torso'), crit: false, source: 'skill', raw: true });
    expect(field.enemies[0]!.corpse).toBe(true);
    expect(failing(field.hero, 'corpse_explosion', 'scroll', field)).toEqual([]);
    expect([...seen].sort()).toEqual([...SPELL_REQUIREMENT_KINDS].sort());
  });

  it('every spell can be cast from scroll and tome by a hero who meets it', () => {
    for (const spell of SPELLS) {
      for (const form of ['scroll', 'tome'] as const) {
        const hero = makeHero('occultist', { level: 12, scrolls: [`${form}_${spell}`], equip: spell === 'sanctuary' ? { mainHand: null } : {} });
        hero.baseAttributes = { STR: 14, AGI: 16, VIT: 14, INT: 20, WIL: 18, PER: 14, LCK: 10 };
        const t = startFight(hero, ['blood_cultist', 'blood_cultist', 'blood_cultist']);
        tough(t);
        for (const p of t.enemies[2]!.parts) p.hp = 1;
        inflict(t.f, { actor: t.heroC, target: t.enemies[2]!, amount: 5, damageType: 'pierce', part: part(t.enemies[2]!, 'torso'), crit: false, source: 'skill', raw: true });
        t.enemies[2]!.corpse = true;
        t.hero.mind.stress = t.heroC.stress = getSpell(spell).requirements.stressMin ?? 0;
        t.heroC.essence = t.hero.essence = t.heroC.maxEssence;
        t.hero.body.parts.torso.hp = Math.max(t.hero.body.parts.torso.hp, 30);
        expect(checkSpellRequirements(t.hero, spell, form, t.state), `${form} ${spell}`).toEqual({ ok: true, failed: [] });
        command(t.state, t.hero, { kind: 'castScroll', slot: 0 });
        const events = heroTurn(t);
        expect(eventsOf(events, 'spellCast')[0], `${form} ${spell}`).toMatchObject({ spellId: spell, form });
        expect(eventsOf(events, 'commandRejected')).toHaveLength(0);
        expect(events.filter((e) => e.type === 'log').length).toBeGreaterThan(0);
      }
    }
  });

  it('blood spells are paid from the torso; blood_magic turns essence costs into blood', () => {
    const hero = makeHero('occultist', { scrolls: ['scroll_sanguine_lance', 'tome_rime_shard'] });
    const t = startFight(hero, ['blood_cultist']);
    tough(t);
    const torso = t.hero.body.parts.torso.hp;
    command(t.state, t.hero, { kind: 'castScroll', slot: 0 });
    const events = heroTurn(t);
    const cost = eventsOf(events, 'damage').find((e) => e.source === 'cost')!;
    expect(cost).toMatchObject({ target: 'hero', part: 'torso', amount: getSpell('sanguine_lance').scrollCost!.hp });
    expect(t.hero.body.parts.torso.hp).toBe(torso - cost.amount);
    expect(eventsOf(events, 'wound')).toHaveLength(0);
    // blood_magic
    t.heroC.rules = [...t.heroC.rules, 'blood_magic'];
    const essence = t.heroC.essence;
    const before = t.hero.body.parts.torso.hp;
    command(t.state, t.hero, { kind: 'castScroll', slot: 1 });
    const tome = heroTurn(t);
    expect(eventsOf(tome, 'spellCast')[0]?.form).toBe('tome');
    expect(eventsOf(tome, 'essence').filter((e) => e.delta < 0)).toHaveLength(0);
    expect(t.heroC.essence).toBeGreaterThanOrEqual(essence);
    expect(t.hero.body.parts.torso.hp).toBe(before - getSpell('rime_shard').tomeCost.essence!);
  });

  it('a failed command cast says why', () => {
    const hero = makeHero('occultist', { scrolls: ['scroll_whispers_of_the_void'] });
    const t = startFight(hero, ['blood_cultist']);
    command(t.state, t.hero, { kind: 'castScroll', slot: 0 });
    const events = heroTurn(t);
    expect(eventsOf(events, 'spellFailed')[0]).toMatchObject({ spellId: 'whispers_of_the_void', failed: ['stress'] });
    expect(eventsOf(events, 'commandRejected')[0]).toMatchObject({ reason: 'requirements' });
    expect(t.hero.inventory.scrolls[0]?.charges).toBe(getSpell('whispers_of_the_void').scrollCharges);
  });
});

describe('ranks and reach', () => {
  it('melee reaches the front rank, a lunge the second, a bullet anyone; trick_shift adds a rank', () => {
    const t = startFight('hunter', ['skeleton_soldier', 'ghoul', 'skeleton_archer', 'crypt_acolyte']);
    const ids = (skill: string, extended = false): string[] => reachable(t.state, t.heroC, getSkill(skill as never).target, extended).map((c) => c.id);
    const e = t.enemies.map((c) => c.id);
    expect(ids('saw')).toEqual([e[0]]);
    expect(ids('lunge')).toEqual([e[0], e[1]]);
    expect(ids('shoot')).toEqual(e);
    expect(ids('reap')).toEqual(e);
    expect(ids('saw', true)).toEqual([e[0], e[1]]);
    expect(ids('cleave', true)).toEqual([e[0], e[1]]); // area skills keep their arc
    // In the fight: the shift is a fight-long stance and the saw then reaches rank 2.
    tough(t);
    t.state.tactics = [
      { id: 'a', enabled: true, when: [{ kind: 'turn', op: 'eq', value: 1 }], do: { kind: 'skill', skillId: 'trick_shift' } },
      { id: 'b', enabled: true, when: [{ kind: 'always' }], do: { kind: 'skill', skillId: 'saw', prefer: 'back' } },
    ];
    expect(eventsOf(heroTurn(t), 'buffApplied')[0]).toMatchObject({ name: 'Trick Stance', turns: -1 });
    expect(eventsOf(heroTurn(t), 'skillUsed')[0]).toMatchObject({ skillId: 'saw', targets: [e[1]] });
    for (let i = 0; i < 6; i++) heroTurn(t);
    expect(t.heroC.buffs.map((b) => b.name)).toEqual(['Trick Stance']);
  });

  it('a big boss fills two ranks; the dead make room; a point-blank shot throws its target back', () => {
    const t = startFight('hunter', ['bone_warden', 'skeleton_soldier', 'skeleton_archer'], { seed: 2, context: { canFlee: false } });
    expect(t.enemies.map((c) => [c.rank, c.size])).toEqual([[1, 2], [3, 1], [4, 1]]);
    expect(reachable(t.state, t.heroC, getSkill('lunge').target, false).map((c) => c.id)).toEqual([t.enemies[0]!.id]);
    const two = startFight('hunter', ['skeleton_soldier', 'skeleton_archer', 'ghoul'], { seed: 2 });
    tough(two);
    const [a, b, c] = two.enemies as [Combatant, Combatant, Combatant];
    const blast = { ...skillAction(getSkill('point_blank')), accuracy: 1000, effects: getSkill('point_blank').effects.map((e) => (e.kind === 'move' ? { ...e, chance: 1 } : e)) };
    runAction(two.f, two.heroC, blast, [a], 'skill', { damage: [1, 1], damageType: 'pierce', riders: [] });
    expect([a.rank, b.rank, c.rank]).toEqual([2, 1, 3]);
    const moves = eventsOf(two.f.out, 'move').map((e) => `${e.target}:${e.from}>${e.to}`).sort();
    expect(moves).toEqual([`${a.id}:1>2`, `${b.id}:2>1`].sort());
  });

  it('archers and casters stay back; dragged to the front they fight differently', () => {
    const t = startFight('templar', ['skeleton_soldier', 'skeleton_archer'], { seed: 4 });
    tough(t);
    // Fifty rounds of arrows: they scratch, so the hero is still there to be shot at.
    for (const c of t.enemies) c.stats.physDamage = -100;
    const archer = t.enemies[1]!;
    t.heroC.stats.speed = 1;
    t.state.tally!.heroLayers!.speed = [1, 0, 1];
    const used = new Set<string>();
    for (let i = 0; i < 30; i++) for (const e of eventsOf(t.step(), 'skillUsed')) if (e.actor === archer.id) used.add(e.skillId);
    expect([...used].sort()).toEqual(['enemy_aimed_shot', 'enemy_bone_arrow']);
    expect(t.heroC.alive).toBe(true);
    // The soldier dies: the archer is now the front rank.
    inflict(t.f, { actor: t.heroC, target: t.enemies[0]!, amount: 99999, damageType: 'pierce', part: part(t.enemies[0]!, 'torso'), crit: false, source: 'skill', raw: true });
    expect(archer.rank).toBe(1);
    used.clear();
    for (let i = 0; i < 20; i++) for (const e of eventsOf(t.step(), 'skillUsed')) if (e.actor === archer.id) used.add(e.skillId);
    expect([...used]).toEqual(['enemy_bow_bash']);
  });
});

describe('corpses and summons', () => {
  it('corpse_explosion needs a corpse and uses it up', () => {
    const hero = makeHero('occultist', { scrolls: ['scroll_corpse_explosion'], tactics: only({ when: [{ kind: 'corpsePresent', present: true }], do: { kind: 'spell', spellId: 'corpse_explosion' } }) });
    const t = startFight(hero, ['blood_cultist', 'blood_cultist', 'blood_cultist']);
    tough(t);
    expect(eventsOf(heroTurn(t), 'spellCast')).toHaveLength(0);
    inflict(t.f, { actor: t.heroC, target: t.enemies[0]!, amount: 99999, damageType: 'pierce', part: part(t.enemies[0]!, 'torso'), crit: false, source: 'skill', raw: true });
    t.enemies[0]!.corpse = true;
    const events = heroTurn(t);
    expect(eventsOf(events, 'spellCast')[0]).toMatchObject({ spellId: 'corpse_explosion' });
    expect(eventsOf(events, 'corpseConsumed')[0]).toMatchObject({ target: t.enemies[0]!.id, by: 'hero' });
    expect(t.enemies[0]!.corpse).toBe(false);
    expect(eventsOf(events, 'damage').filter((e) => e.source === 'spell').map((e) => e.target).sort()).toEqual([t.enemies[1]!.id, t.enemies[2]!.id].sort());
    expect(eventsOf(heroTurn(t), 'spellCast')).toHaveLength(0);
  });

  it('a bone thrall stands in front of the hero, takes the melee, fights, and falls apart in time', () => {
    const hero = makeHero('occultist', { scrolls: ['scroll_bone_thrall'], tactics: only({ when: [{ kind: 'corpsePresent', present: true }], do: { kind: 'spell', spellId: 'bone_thrall' } }) });
    const t = startFight(hero, ['skeleton_soldier', 'skeleton_soldier', 'skeleton_archer'], { seed: 6 });
    tough(t);
    inflict(t.f, { actor: t.heroC, target: t.enemies[0]!, amount: 99999, damageType: 'pierce', part: part(t.enemies[0]!, 'torso'), crit: false, source: 'skill', raw: true });
    t.enemies[0]!.corpse = true; // (a blow that size leaves gibs; the test wants a body)
    const events = heroTurn(t);
    const summon = eventsOf(events, 'summon')[0]!;
    expect(summon.combatant).toMatchObject({ side: 'hero', kind: 'summon', defId: 'summoned_bone_thrall', rank: 1, turnsLeft: 6 });
    expect(eventsOf(events, 'move').find((e) => e.target === 'hero')).toMatchObject({ from: 1, to: 2 });
    expect(t.heroC.rank).toBe(2);
    const thrall = t.state.combatants.find((c) => c.id === summon.combatant.id)!;
    expect(thrall.intent).toBeDefined();
    // Melee now lands on the thrall, arrows may still find the hero; the thrall hits back at the enemy.
    const melee = new Set<string>();
    const all: CombatEvent[] = [];
    for (let i = 0; i < 60 && thrall.alive; i++) for (const e of t.step()) all.push(e);
    for (const e of eventsOf(all, 'skillUsed')) {
      if (e.skillId === 'enemy_rusty_slash' || e.skillId === 'enemy_shield_shove') for (const target of e.targets) melee.add(target);
    }
    expect([...melee]).toEqual([thrall.id]);
    expect(eventsOf(all, 'skillUsed').some((e) => e.actor === thrall.id && e.skillId.startsWith('enemy_thrall'))).toBe(true);
    expect(thrall.alive).toBe(false);
    expect(eventsOf(all, 'death').find((e) => e.target === thrall.id)).toBeDefined();
    expect(eventsOf(all, 'move').some((e) => e.target === 'hero' && e.to === 1)).toBe(true);
    expect(t.heroC.rank).toBe(1);
    expect(thrall.corpse).toBe(false);
  });

  it('an acolyte raises the dead; summoned creatures give neither XP nor loot; at most two stand at once', () => {
    const t = startFight('templar', ['skeleton_soldier', 'crypt_acolyte'], { seed: 3 });
    const acolyte = t.enemies[1]!;
    for (const p of acolyte.parts) p.hp = p.maxHp = 1000;
    inflict(t.f, { actor: t.heroC, target: t.enemies[0]!, amount: 99999, damageType: 'pierce', part: part(t.enemies[0]!, 'torso'), crit: false, source: 'skill', raw: true });
    t.enemies[0]!.corpse = true;
    t.heroC.stats.speed = 1;
    t.state.tally!.heroLayers!.speed = [1, 0, 1];
    const events: CombatEvent[] = [];
    for (let i = 0; i < 40 && eventsOf(events, 'summon').length === 0; i++) for (const e of t.step()) events.push(e);
    const summon = eventsOf(events, 'summon')[0]!;
    expect(summon).toMatchObject({ actor: acolyte.id, combatant: { defId: 'skeleton_soldier', side: 'enemy', kind: 'summon', rank: 1 } });
    expect(eventsOf(events, 'corpseConsumed')[0]).toMatchObject({ target: t.enemies[0]!.id, by: acolyte.id });
    expect(acolyte.rank).toBe(2);
    // Kill everything: only the two original creatures count.
    for (const c of t.state.combatants) {
      if (c.side === 'enemy' && c.alive) inflict(t.f, { actor: t.heroC, target: c, amount: 99999, damageType: 'pierce', part: c.parts.find((p) => p.vital)!, crit: false, source: 'skill', raw: true });
    }
    const end = t.step();
    const result = eventsOf(end, 'combatEnd')[0]!.result;
    expect(result.kills.sort()).toEqual(['crypt_acolyte', 'skeleton_soldier']);
    expect(result.xp).toBe((12 + 15) * XP_MULT);

    const boss = startFight('templar', ['bone_warden'], { seed: 1, context: { canFlee: false } });
    tough(boss);
    boss.heroC.stats.speed = 1;
    boss.state.tally!.heroLayers!.speed = [1, 0, 1];
    // Nobody dies in this one: the hero only watches, and nothing the Warden or his dead do can hurt.
    boss.hero.tactics = [];
    boss.state.tactics = [];
    let most = 0;
    for (let i = 0; i < 150 && !boss.state.outcome; i++) {
      for (const c of boss.state.combatants) {
        if (c.side !== 'enemy' || !c.alive) continue;
        c.stats.physDamage = -100;
        for (const p of c.parts) p.hp = p.maxHp = 1000;
        c.hp = c.maxHp = c.parts.length * 1000;
      }
      boss.step();
      most = Math.max(most, boss.state.combatants.filter((c) => c.alive && c.side === 'enemy' && c.kind === 'summon').length);
    }
    expect(boss.state.outcome).toBeNull();
    expect(most).toBe(2);
  });
});

describe('enemy intents', () => {
  it('are announced a turn ahead and carried out', () => {
    let matched = 0;
    let total = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const t = startFight('templar', ['ghoul', 'crypt_acolyte', 'skeleton_archer'], { seed });
      const planned = new Map<string, string>();
      while (!isOver(t.state)) {
        const before = new Map(t.state.combatants.map((e) => [e.id, e.intent?.skillId]));
        const events = t.step();
        for (const e of eventsOf(events, 'skillUsed')) {
          if (e.actor === 'hero') continue;
          total += 1;
          if (before.get(e.actor) === e.skillId) matched += 1;
        }
        for (const e of eventsOf(events, 'intent')) {
          planned.set(e.actor, e.intent.skillId);
          expect(['attack', 'heavy', 'debuff', 'stress', 'buff', 'heal', 'summon', 'guard', 'unknown']).toContain(e.intent.kind);
        }
        for (const e of t.state.combatants) if (e.alive && e.side === 'enemy' && !t.state.outcome) expect(e.intent?.skillId).toBe(planned.get(e.id));
      }
    }
    expect(total).toBeGreaterThan(50);
    // Only what happens inside the creature's own turn (its bleed ticks, a stun) can still change its mind.
    expect(matched / total).toBeGreaterThan(0.97);
  });
});

describe('XP and loot', () => {
  it('victory pays XP scaled by level and xpGain, and rolls the loot tables of the slain', () => {
    const base = simulateFight(makeHero('templar', { level: 8 }), encounterOf(['bone_rat_swarm']), 3);
    expect(base.outcome).toBe('victory');
    expect(base.result.xp).toBe(8 * XP_MULT);
    const deep = simulateFight(makeHero('templar', { level: 12 }), encounterOf(['bone_rat_swarm'], 3), 3);
    expect(deep.result.xp).toBe(Math.round(8 * XP_MULT * 1.6));
    let items = 0;
    let withEvent = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const r = simulateFight(makeHero('hunter', { level: 10 }), encounterOf(['grave_knight']), seed, { keepEvents: true });
      if (r.outcome !== 'victory') continue;
      items += r.result.loot.length;
      const loot = eventsOf(r.events!, 'loot')[0];
      if (loot) {
        withEvent += 1;
        expect(loot.items).toEqual(r.result.loot);
      }
      expect(eventsOf(r.events!, 'xp')[0]?.amount).toBe(r.result.xp);
      const ids = r.result.loot.map((i) => i.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
    expect(items).toBeGreaterThan(10);
    expect(withEvent).toBeGreaterThan(10);
  });

  it('a defeat reports the wounds and the stress the fight cost', () => {
    const hero = makeHero('occultist');
    hero.mind.stress = 10;
    const ctx = genContext();
    give(hero, 'throwing_knives', 1, ctx);
    const r = simulateFight(hero, encounterOf(['grave_knight', 'grave_knight', 'executioner'], 4), 2, { keepEvents: true });
    expect(r.outcome).toBe('defeat');
    expect(r.result.loot).toEqual([]);
    expect(r.result.stressGained).toBe(r.hero.mind.stress - 10);
    expect(r.result.woundsTaken.length).toBe(r.hero.body.wounds.length);
    expect(eventsOf(r.events!, 'death').some((e) => e.target === 'hero')).toBe(true);
  });
});
