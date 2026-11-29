import { describe, expect, it } from 'vitest';
import { WEAR } from '../../data/items';
import { addWear, durabilityOf, maxDurability, wearState } from '../items';
import { computeStats } from '../stats';
import type { CombatEvent } from '../types';
import { simulateFight } from './index';
import { skillSources } from './tactics';
import { isDisarmed } from './improvised';
import { eventsOf, logText, makeHero, startFight } from './testkit';
import { wearFromHit, wearGearEffect, wearHeroItem } from './wear';

const strip = (events: readonly CombatEvent[]) => events.filter((e) => e.type !== 'itemWorn' && e.type !== 'log');

describe('durability in a fight (ADR 0031)', () => {
  it('every skill used from the weapon wears it by a fixed amount; blows taken wear the armour on that part', () => {
    const hero = makeHero('templar');
    const t = startFight(hero, ['skeleton_soldier']);
    const sword = hero.inventory.equipment.mainHand!;
    const mail = hero.inventory.equipment.chest!;
    const events = t.run();
    const uses = eventsOf(events, 'skillUsed').filter((e) => e.actor === t.heroC.id && ['slash', 'lunge', 'riposte_stance'].includes(e.skillId) && e.source !== 'riposte').length;
    expect(uses).toBeGreaterThan(0);
    expect(maxDurability(sword) - durabilityOf(sword)).toBe(uses * WEAR.use);
    const torsoHits = eventsOf(events, 'hit').filter((e) => e.target === t.heroC.id && (e.part === 'torso' || e.part === 'armL' || e.part === 'armR')).length;
    expect(maxDurability(mail) - durabilityOf(mail)).toBeLessThanOrEqual(torsoHits * WEAR.hit + 10);
  });

  it('wear draws no random numbers: a fight with fresh gear plays out exactly as with wear switched off', () => {
    const fight = () => simulateFight(makeHero('hunter'), { enemies: [{ id: 'ghoul', rank: 1, level: 1 }, { id: 'skeleton_soldier', rank: 2, level: 1 }] }, 4, { keepEvents: true });
    const worn = fight();
    const wear = WEAR as unknown as Record<string, number>;
    const saved = { ...wear };
    for (const k of Object.keys(wear)) wear[k] = 0;
    let bare;
    try {
      bare = fight();
    } finally {
      Object.assign(wear, saved);
    }
    expect(strip(worn.events ?? [])).toEqual(strip(bare.events ?? []));
    expect(worn.hero.inventory.equipment.mainHand?.wear ?? 0).toBeGreaterThan(0);
    expect(bare.hero.inventory.equipment.mainHand?.wear).toBeUndefined();
  });

  it('crossing worn and broken emits itemWorn and a log line; a broken weapon leaves the body attacks', () => {
    const hero = makeHero('templar', { equip: { offHand: null } });
    const t = startFight(hero, ['skeleton_soldier']);
    const sword = hero.inventory.equipment.mainHand!;
    addWear(sword, maxDurability(sword) - 1);
    expect(wearState(sword)).toBe('worn');
    expect(isDisarmed(hero)).toBe(false);
    wearHeroItem(t.f, sword, 1);
    const ev = eventsOf(t.f.out, 'itemWorn');
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ itemId: sword.id, slot: 'mainHand', condition: 'broken', durability: 0 });
    expect(logText(t.f.out).some((l) => /splinters|snaps/.test(l))).toBe(true);
    expect(isDisarmed(hero)).toBe(true);
    const sources = skillSources(hero, []);
    expect(sources.some((s) => s.skillId === 'slash')).toBe(false);
    expect(sources.some((s) => s.skillId === 'punch')).toBe(true);
    // the sword stays where it is
    expect(hero.inventory.equipment.mainHand?.id).toBe(sword.id);
    // the fight goes on with fists
    const rest = t.run();
    expect(eventsOf(rest, 'skillUsed').some((e) => e.actor === t.heroC.id && ['punch', 'kick', 'headbutt', 'shoulder_charge', 'unarmed_strike'].includes(e.skillId))).toBe(true);
  });

  it('a broken chest piece takes its armour off the hero combatant at once', () => {
    const hero = makeHero('templar');
    const t = startFight(hero, ['skeleton_soldier']);
    const torso = t.heroC.parts.find((p) => p.id === 'torso')!;
    const before = torso.armor;
    const mail = hero.inventory.equipment.chest!;
    addWear(mail, maxDurability(mail) - 1);
    wearFromHit(t.f, t.heroC, torso);
    expect(wearState(mail)).toBe('broken');
    expect(torso.armor).toBeLessThan(before);
    expect(torso.armor).toBe(computeStats(hero, { light: t.state.light }).armorByPart.torso);
  });

  it('rust, acid and crushing blows (wearGear) wear the struck armour or the weapon', () => {
    const hero = makeHero('templar');
    const t = startFight(hero, ['skeleton_soldier']);
    const head = t.heroC.parts.find((p) => p.id === 'head')!;
    const helm = hero.inventory.equipment.head!;
    const sword = hero.inventory.equipment.mainHand!;
    wearGearEffect(t.f, t.heroC, head, 3);
    expect(maxDurability(helm) - durabilityOf(helm)).toBe(3);
    expect(sword.wear).toBeUndefined();
    wearGearEffect(t.f, t.heroC, head, 2, 'weapon');
    expect(maxDurability(sword) - durabilityOf(sword)).toBe(2);
  });
});
