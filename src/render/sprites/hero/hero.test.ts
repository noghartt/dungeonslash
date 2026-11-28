import { describe, expect, it } from 'vitest';
import { ITEM_BASE_DEFS } from '../../../data/items';
import { ORIGINS, type ItemBaseId } from '../../../data/ids';
import { blankHero } from '../../../sim/defaults';
import { ACTOR_ANIMS } from '../types';
import { createHeroActor, heroLook } from './index';
import { CHEST_LOOKS, FOOT_LOOKS, HAND_LOOKS, LEG_LOOKS } from './armor';
import { lookOf, ORIGIN_KITS } from './kits';
import { OFFHANDS, WEAPONS } from './weapons';

const bySlot = (slot: string) => ITEM_BASE_DEFS.filter((d) => d.slots?.includes(slot as never)).map((d) => d.id as ItemBaseId);

describe('hero paper doll', () => {
  it('has a visual for every wearable base (fails when an item base is added)', () => {
    for (const id of bySlot('mainHand')) expect(WEAPONS[id], id).toBeDefined();
    for (const id of bySlot('offHand')) expect(OFFHANDS[id] ?? WEAPONS[id], id).toBeDefined();
    for (const id of bySlot('chest')) expect(CHEST_LOOKS[id], id).toBeDefined();
    for (const id of bySlot('legs')) expect(LEG_LOOKS[id], id).toBeDefined();
    for (const id of bySlot('feet')) expect(FOOT_LOOKS[id], id).toBeDefined();
    for (const id of bySlot('hands')) expect(HAND_LOOKS[id], id).toBeDefined();
    expect(bySlot('head').length).toBeGreaterThanOrEqual(5);
  });

  it('renders every main-hand, off-hand and head base without errors', () => {
    for (const id of [...bySlot('mainHand'), ...bySlot('offHand'), ...bySlot('head')]) {
      const slot = bySlot('mainHand').includes(id) ? 'mainHand' : bySlot('offHand').includes(id) ? 'offHand' : 'head';
      const a = createHeroActor(lookOf('templar', { ...ORIGIN_KITS.templar, [slot]: { baseId: id, rarity: 'rare' } }));
      expect(a.frame().buf.bounds(), id).toBeDefined();
    }
  });

  it('plays every animation for every origin kit and lands on idle (or dead)', () => {
    for (const o of ORIGINS) {
      const a = createHeroActor(lookOf(o));
      for (const anim of ACTOR_ANIMS) {
        a.play(anim);
        const tm = a.timing(anim);
        for (let t = 0; t <= tm.duration; t += 100) {
          expect(a.frame().buf.bounds(), `${o} ${anim} @${t}`).toBeDefined();
          a.update(100);
        }
      }
    }
  }, 20_000);

  it('implements every hero-relevant skill anim per loadout', () => {
    expect(createHeroActor(lookOf('hunter')).anims).toEqual(expect.arrayContaining(['swing_heavy', 'swing_light', 'shoot', 'use_item', 'flee', 'throw', 'buff', 'guard']));
    expect(createHeroActor(lookOf('occultist')).anims).toEqual(expect.arrayContaining(['stab', 'cast']));
    expect(createHeroActor(lookOf('templar')).anims).toEqual(expect.arrayContaining(['thrust', 'slam', 'guard']));
  });

  it('lands every impact/release on a pose step, so the frame on screen at the moment is the key pose', () => {
    for (const o of ORIGINS) {
      const a = createHeroActor(lookOf(o));
      for (const anim of a.anims) {
        const tm = a.timing(anim);
        for (const m of [tm.impact, tm.release]) {
          if (m === undefined) continue;
          const steps = (m * tm.duration) / (1000 / 12);
          expect(Math.abs(steps - Math.round(steps)), `${o} ${anim}`).toBeLessThan(1e-6);
        }
      }
    }
  });

  it('drops the weapon in death and hauls the dragged corpse off stage, where it stays', () => {
    const a = createHeroActor(lookOf('hunter'));
    a.play('death');
    a.update(5000);
    expect(a.anim).toBe('dead');
    // the cleaver lies on the floor ahead of the feet: steel pixels at floor level right of the anchor
    const f = a.frame();
    const row = f.anchor[1] - 2;
    const steel = Array.from({ length: 30 }, (_, i) => f.buf.get(f.anchor[0] + 12 + i, row)).filter((c) => c >>> 24);
    expect(steel.length).toBeGreaterThan(10);
    let done = 0;
    a.play('dead', { variant: 'dragged', onEvent: (e) => e.type === 'done' && done++ });
    for (let i = 0; i < 40; i++) a.update(200);
    expect(done).toBe(1);
    expect(a.anim).toBe('dead');
    expect(a.attach('head')![0]).toBeLessThan(-200);
  });

  it('keeps the far hand on a two-handed grip', () => {
    const a = createHeroActor(lookOf('gravedigger'));
    const near = a.attach('weapon')!;
    const far = a.attach('offhand')!;
    expect(Math.hypot(near[0] - far[0], near[1] - far[1])).toBeLessThan(14);
  });

  it("maps a damaged hero to its look (severed arm, prosthetic leg, eldritch eye, Death's Door)", () => {
    const hero = blankHero({ origin: 'occultist' });
    hero.body.parts.armR = { hp: 0, condition: 'severed' };
    hero.body.parts.legL = { hp: 0, condition: 'severed' };
    hero.body.prosthetics.legL = 'peg_leg';
    hero.body.prosthetics.eyeR = 'eldritch_eye';
    hero.body.deathsDoor = true;
    hero.mind.affliction = 'paranoid';
    const look = heroLook(hero, { bloodied: 0.5 });
    expect(look.parts.armR).toBe('severed');
    expect(look.parts.legL).toBe('ok');
    expect(look.prosthetics.legL).toBe('peg_leg');
    expect(look.eyes.eyeR).toBe('eldritch');
    expect(look.condition).toEqual({ bloodied: 0.5, deathsDoor: true, mind: 'afflicted' });
    const a = createHeroActor(look);
    expect(a.attach('weaponTip')).toBeUndefined(); // the sword arm is gone
    expect(a.lights(0, 0).some((l) => l.color[2] > l.color[1])).toBe(true); // the eldritch eye glows
  });
});
