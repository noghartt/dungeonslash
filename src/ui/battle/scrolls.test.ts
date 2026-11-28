import { describe, expect, it } from 'vitest';
import { seedRng } from '../../core/rng';
import { createCombat } from '../../sim/combat';
import { makeHero } from '../../sim/combat/testkit';
import { createItem } from '../../sim/items';
import type { Hero } from '../../sim/types';
import type { Snapshot } from '../../render/scenes/battle';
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
    const open = openScrollSlots(snap);
    expect(open).toBe(2);
    expect(hero.inventory.scrolls.length).toBe(3);
    const slots = scrollSlots(snap, view);
    expect(slots.map((s) => s.spell?.id)).toEqual(['rime_shard', 'rite_of_mending', 'rime_shard']);
    expect(slots.map((s) => s.sealed)).toEqual([false, false, true]);
    // the two copies of Rime Shard get different answers
    expect(slots[0]!.block).toBe('');
    expect(slots[2]!.block).toMatch(/^Sealed: your mind holds 2 scrolls now/);
    expect(slots[0]!.charges).toBe(slots[0]!.item!.charges);
  });

  it('seals everything when the mind holds nothing, and says so in words', () => {
    const hero = makeHero('hunter', { scrolls: ['scroll_ember_volley'] });
    const snap = fight(hero);
    // a concussion taken in the fight: the fight's own layers say 0 slots now
    snap.combat.tally = { ...(snap.combat.tally ?? { stressAtStart: 0, woundIdsAtStart: [], lightClock: 0, fleeAttempts: 0 }), heroLayers: { ...(snap.combat.tally?.heroLayers ?? {}), scrollSlots: [0, 0, 1] } };
    expect(openScrollSlots(snap)).toBe(0);
    const [slot] = scrollSlots(snap, view);
    expect(slot?.sealed).toBe(true);
    expect(slot?.block).toMatch(/holds no scroll at all/);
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
    void createItem;
  });
});
