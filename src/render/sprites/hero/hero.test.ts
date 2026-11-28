import { describe, expect, it } from 'vitest';
import { ITEM_BASE_DEFS } from '../../../data/items';
import { ORIGINS, type ItemBaseId } from '../../../data/ids';
import { blankHero } from '../../../sim/defaults';
import { ACTOR_ANIMS, type EyeVisual, type HeroLook } from '../types';
import { createHeroActor, heroLook } from './index';
import { heroDef } from './actor';
import { heroClips } from './clips';
import { HEAD_ITEMS } from './heads';
import { weaponVisual } from './weapons';
import { RigActor, type RigActorState } from '../rig-actor';
import { HERO_SKELETON } from '../../pixel/styleframe/hero';
import { PixelBuffer } from '../../pixel/buffer';
import { PAL, PALETTE_U32 } from '../../pixel/palette';
import { clearHeroPortraits, heroPortrait, ITEM_WEAR, portraitEyePixel } from './portrait';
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
    for (const id of bySlot('head')) {
      expect(HEAD_ITEMS[id], id).toBeDefined();
      expect(ITEM_WEAR[id], `portrait ${id}`).toBeDefined();
    }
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

  it('never clips a frame: each loadout measures a canvas that holds every pose of its longest reach', () => {
    const opaque = (b: PixelBuffer) => b.data.reduce((n, c) => n + (c >>> 24 ? 1 : 0), 0);
    const loadouts: [string, ItemBaseId, ItemBaseId?][] = [['zweihander', 'zweihander'], ['halberd', 'halberd'], ['spear', 'spear'], ['torch', 'longsword', 'torch'], ['censer', 'mace', 'holy_censer']];
    for (const [name, main, off] of loadouts) {
      const look = lookOf('templar', { ...ORIGIN_KITS.templar, mainHand: { baseId: main, rarity: 'common' }, offHand: off ? { baseId: off, rarity: 'common' } : undefined });
      const def = heroDef(look);
      const pad = 40;
      const big = { ...def, size: { w: def.size.w + 2 * pad, h: def.size.h + 2 * pad, origin: [def.size.origin[0] + pad, def.size.origin[1] + pad] as const } };
      for (const anim of new RigActor(def).anims) {
        const d = def.clips[anim]!.timing.duration;
        for (let t = 0; t < d; t += 125) {
          const a = new RigActor(def);
          const b = new RigActor(big);
          for (const x of [a, b]) {
            x.play(anim);
            x.update(t);
          }
          expect(opaque(a.frame({ flip: false }).buf), `${name} ${anim} @${t}`).toBe(opaque(b.frame({ flip: false }).buf));
        }
      }
    }
  }, 60_000);

  it('builds defs from the drawn fields only, copied: later mutation of a look changes nothing; the cache is bounded', () => {
    const look = lookOf('hunter');
    const def = heroDef(look);
    expect(heroDef({ ...look, equipment: { ...look.equipment, ring1: { baseId: 'iron_band', rarity: 'rare', relicId: 'x' } } })).toBe(def);
    look.equipment.mainHand = { baseId: 'zweihander', rarity: 'common' };
    expect(def.size).toEqual(heroDef(lookOf('hunter')).size);
    expect(heroDef(look)).not.toBe(def);
    for (const id of Object.keys(WEAPONS) as ItemBaseId[]) for (const r of ['common', 'magic', 'rare', 'cursed'] as const) heroDef(lookOf('templar', { mainHand: { baseId: id, rarity: r } }));
    // the most recently used survive, the first ones were dropped and rebuild as fresh objects
    expect(heroDef(lookOf('hunter'))).not.toBe(def);
  });

  it('places every light on its art, only while shown: belt lantern on its bone, no off-hand light while drinking, each eldritch eye', () => {
    const grave = createHeroActor(lookOf('gravedigger')) as RigActor;
    const lantern = grave.lights(0, 0)[0]!;
    expect(lantern.y).toBeGreaterThan(-50); // at the belt, not up at the chest
    expect(lantern.y).toBeLessThan(-20);
    const torchLook = lookOf('templar', { ...ORIGIN_KITS.templar, offHand: { baseId: 'torch', rarity: 'common' } });
    const torch = createHeroActor(torchLook);
    expect(torch.lights(0, 0).length).toBe(1);
    torch.play('use_item');
    expect(torch.lights(0, 0).length).toBe(0);
    const eyeL = createHeroActor(lookOf('templar', ORIGIN_KITS.templar, { eyes: { eyeL: 'eldritch', eyeR: 'intact' } }));
    const [glow] = eyeL.lights(0, 0);
    const at = eyeL.attach('eyeL')!;
    expect([glow!.x, glow!.y]).toEqual([at[0], at[1]]);
  });

  it('gates gore: no blade smear without a sword arm, a bandage instead of blood on a mangled limb with gore off', () => {
    const w = weaponVisual('serrated_cleaver');
    const swing = heroClips({ weapon: w, off: 'none' }, HERO_SKELETON).swing_heavy!;
    const st: RigActorState = { parts: {}, statuses: [], condition: {}, seed: 0, elite: false, phase: 0, t: 0, anim: 'swing_heavy' };
    const t = swing.timing.duration * 0.4;
    const drawn = (s: RigActorState) => {
      const b = new PixelBuffer(400, 300);
      swing.overlay!(b, t, [200, 250], { ...s, t });
      return b.bounds() !== undefined;
    };
    expect(drawn(st)).toBe(true);
    expect(drawn({ ...st, parts: { armR: 'severed' } })).toBe(false);
    expect(drawn({ ...st, parts: { armR: 'mangled' } })).toBe(false);
    const blood = new Set<number>([PAL.blood[3]!, PAL.blood[5]!]);
    const bloodCount = (gore: 'off' | 'full') => {
      const a = createHeroActor(lookOf('templar', ORIGIN_KITS.templar, { parts: { head: 'ok', torso: 'ok', armL: 'ok', armR: 'ok', legL: 'mangled', legR: 'ok' } }));
      a.setCondition({ gore });
      return a.frame().buf.data.filter((c) => blood.has(c)).length;
    };
    expect(bloodCount('off')).toBeLessThan(bloodCount('full'));
  });

  it('draws a portrait per size: on-palette, opaque, cached per drawn look, distinct per state, bloodless with gore off', () => {
    const palette = new Set(PALETTE_U32);
    for (const o of ORIGINS) {
      for (const size of [32, 48, 64] as const) {
        const p = heroPortrait(lookOf(o), { size, frame: true });
        expect([p.w, p.h]).toEqual([size, size]);
        expect(p.data.every((c) => palette.has(c)), `${o} ${size}`).toBe(true);
      }
    }
    const look = lookOf('templar', { ...ORIGIN_KITS.templar, head: undefined });
    expect(heroPortrait(look)).toBe(heroPortrait(lookOf('templar', { ...ORIGIN_KITS.templar, head: undefined })));
    const px = (l: HeroLook) => Array.from(heroPortrait(l, { size: 48 }).data).join();
    const states = (['intact', 'injured', 'lost', 'glass', 'eldritch'] as const).map((e) => px({ ...look, eyes: { eyeL: 'intact', eyeR: e } }));
    expect(new Set(states).size).toBe(5);
    expect(px({ ...look, condition: { ...look.condition, deathsDoor: true } })).not.toBe(px(look));
    expect(px({ ...look, condition: { ...look.condition, mind: 'afflicted' } })).not.toBe(px({ ...look, condition: { ...look.condition, mind: 'virtuous' } }));
    const blood = new Set<number>([PAL.blood[3]!, PAL.blood[4]!, PAL.blood[5]!]);
    const count = (l: HeroLook) => heroPortrait(l, { size: 64 }).data.filter((c) => blood.has(c)).length;
    const gory = { ...look, condition: { ...look.condition, bloodied: 1, deathsDoor: true } };
    expect(count(gory)).toBeGreaterThan(count(look));
    expect(count({ ...gory, condition: { ...gory.condition, gore: 'off' } })).toBe(count(look));
    // a closed helm hides the face: eye states do not show, except an eldritch glow in the slit
    const helm = lookOf('templar', { ...ORIGIN_KITS.templar, head: { baseId: 'templar_greathelm', rarity: 'common' } });
    expect(px({ ...helm, eyes: { eyeL: 'intact', eyeR: 'lost' } })).toBe(px(helm));
    expect(px({ ...helm, eyes: { eyeL: 'intact', eyeR: 'eldritch' } })).not.toBe(px(helm));
  });

  it('portrait: one normalized blood value for key and pixels; each lost eye padded on its own side; gore off sheds no eye blood', () => {
    const look = lookOf('templar', { ...ORIGIN_KITS.templar, head: undefined });
    const withBlood = (b: number) => ({ ...look, condition: { ...look.condition, bloodied: b } });
    // .50 and .51 share a key, so they must share pixels too (drawn from the same rounded value), whichever is
    // drawn first into an empty cache
    clearHeroPortraits();
    const a = Array.from(heroPortrait(withBlood(0.51), { size: 64 }).data).join();
    clearHeroPortraits();
    const b = Array.from(heroPortrait(withBlood(0.5), { size: 64 }).data).join();
    expect(a).toBe(b);
    // a lost far (left) eye leaves the near eye as it is; a lost near eye covers it
    const eyes = (eyeL: EyeVisual, eyeR: EyeVisual) => heroPortrait({ ...look, eyes: { eyeL, eyeR } }, { size: 64 });
    const [nx, ny] = portraitEyePixel(64, true);
    const [fx, fy] = portraitEyePixel(64, false);
    expect(eyes('lost', 'intact').get(nx, ny)).toBe(eyes('intact', 'intact').get(nx, ny));
    expect(eyes('intact', 'lost').get(nx, ny)).not.toBe(eyes('intact', 'intact').get(nx, ny));
    expect(eyes('lost', 'intact').get(fx, fy)).not.toBe(eyes('intact', 'intact').get(fx, fy));
    expect(eyes('lost', 'lost').get(nx, ny)).toBe(eyes('intact', 'lost').get(nx, ny));
    // gore off: no blood from any eye state, but an injured eye still differs from a healthy one
    const ramp = new Set<number>(PAL.blood);
    const off = (e: EyeVisual) => heroPortrait({ ...look, eyes: { eyeL: e, eyeR: e }, condition: { ...look.condition, gore: 'off' } }, { size: 64 });
    const base = off('intact').data.filter((c) => ramp.has(c)).length;
    for (const e of ['injured', 'lost', 'glass', 'eldritch'] as const) expect(off(e).data.filter((c) => ramp.has(c)).length, e).toBe(base);
    expect(Array.from(off('injured').data).join()).not.toBe(Array.from(off('intact').data).join());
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
