import { describe, expect, it } from 'vitest';
import { seedRng } from '../../core/rng';
import type { Snapshot } from '../../render/scenes/battle';
import { addWound } from '../../sim/body';
import { createCombat, next } from '../../sim/combat';
import { makeHero } from '../../sim/combat/testkit';
import { computeStats } from '../../sim/stats';
import type { Hero } from '../../sim/types';
import { openScrollSlots, scrollSlots } from './scrolls';

function fight(hero: Hero): Snapshot {
  const ids = { next: 7000 };
  const combat = createCombat(hero, { enemies: [{ id: 'skeleton_soldier', rank: 1, level: 1 }] }, { seed: 4, light: 100, dungeon: 'ossuary', depth: 1, roomType: 'combat', ambush: 'none', canFlee: true }, { rng: seedRng(4), ids });
  return { hero, combat };
}

const view = { cooldowns: {}, essence: 99 };

describe('prepared scrolls in the battle HUD', () => {
  it('judges each slot on its own: an open copy is castable, the same spell in a slot beyond the count is sealed', () => {
    // an occultist holds two scrolls; a third is prepared in slot 2 (the stat fell after it was prepared)
    const hero = makeHero('occultist', { scrolls: ['scroll_rime_shard', 'scroll_rite_of_mending', 'scroll_rime_shard'] });
    const snap = fight(hero);
    expect(Math.floor(computeStats(hero).stats.scrollSlots)).toBe(2);
    expect(openScrollSlots(snap)).toBe(2);
    expect(hero.inventory.scrolls.length).toBe(3);
    const slots = scrollSlots(snap, view);
    expect(slots.map((s) => s.spell?.id)).toEqual(['rime_shard', 'rite_of_mending', 'rime_shard']);
    expect(slots.map((s) => s.sealed)).toEqual([false, false, true]);
    // the two copies of Rime Shard get different answers
    expect(slots[0]!.block).toBe('');
    expect(slots[2]!.block).toMatch(/^Sealed: only 2 scroll slots now/);
    expect(slots[0]!.charges).toBe(slots[0]!.item!.charges);
  });

  it('a real wound seals the slot and is named: a concussed hunter', () => {
    const hero = makeHero('hunter', { scrolls: ['scroll_ember_volley'] });
    expect(Math.floor(computeStats(hero).stats.scrollSlots)).toBe(1);
    expect(scrollSlots(fight(structuredClone(hero)), view)[0]).toMatchObject({ sealed: false, block: '' });
    // INT 10 → 8: no slot left; the scroll stays where it is
    expect(addWound(hero.body, 'concussion', { rng: seedRng(1), ids: { next: 900 } }, { part: 'head' })).not.toBeNull();
    expect(Math.floor(computeStats(hero).stats.scrollSlots)).toBe(0);
    const snap = fight(hero);
    expect(hero.inventory.scrolls.length).toBe(1);
    expect(openScrollSlots(snap)).toBe(0);
    const [slot] = scrollSlots(snap, view);
    expect(slot?.sealed).toBe(true);
    expect(slot?.block).toMatch(/^Sealed: only 0 scroll slots now \(.*Concussion.*\)/i);
  });

  it('a curse in force in the fight seals a slot the standing stats still grant, and is named', () => {
    const hero = makeHero('occultist', { scrolls: ['scroll_rime_shard', 'scroll_rite_of_mending'] });
    const snap = fight(hero);
    const ctx = { rng: seedRng(4), ids: { next: 8000 } };
    next(snap.combat, hero, ctx);
    expect(openScrollSlots(snap)).toBe(2);
    snap.combat.combatants[0]!.buffs.push({ name: 'Hex of Fog', bonus: { modifiers: [{ target: 'scrollSlots', kind: 'flat', value: -1 }] }, turnsLeft: 3, positive: false });
    expect(openScrollSlots(snap)).toBe(1);
    const slots = scrollSlots(snap, view);
    expect(slots.map((s) => s.sealed)).toEqual([false, true]);
    expect(slots[1]!.block).toMatch(/^Sealed: only 1 scroll slot now \(Hex of Fog\)/);
    // the curse lifts: the slot opens again, nothing moved
    snap.combat.combatants[0]!.buffs.pop();
    expect(scrollSlots(snap, view).map((s) => s.sealed)).toEqual([false, false]);
  });

  it('shows what is spent on screen, cooldowns and empty slots', () => {
    const hero = makeHero('occultist', { scrolls: ['scroll_rime_shard', 'tome_ember_volley'] });
    const snap = fight(hero);
    const scroll = hero.inventory.scrolls[0]!;
    const shown = scrollSlots(snap, { cooldowns: { ember_volley: 2 }, essence: 99 }, { [scroll.id]: 0 });
    expect(shown[0]!.charges).toBe(0);
    expect(shown[0]!.block).toBe('No charges left.');
    expect(shown[1]!.charges).toBeNull();
    expect(shown[1]!.block).toBe('Ready in 2 turns.');
    expect(scrollSlots(snap, { cooldowns: {}, essence: 0 })[1]!.block).toMatch(/^Needs \d+ essence/);
    hero.inventory.scrolls[0] = null;
    expect(scrollSlots(fight(hero), view)[0]).toMatchObject({ item: null, spell: null, block: '' });
  });
});
