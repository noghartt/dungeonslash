import { describe, expect, it } from 'vitest';
import { CREATURES } from '../../data/ids';
import type { SkillAnim } from '../../sim/types';
import { blankHero } from '../../sim/defaults';
import { PixelBuffer } from '../pixel/buffer';
import { ACTOR_ANIMS, ANIM_FALLBACK, SKILL_ANIMS, createEnemyActor, createHeroActor, heroLook, type ActorEvent } from './index';
import { RigActor } from './rig-actor';
import { REFERENCE_HERO_DEF, placeholderActor } from './reference';
import { PAL } from '../pixel/palette';

// compile-time: SKILL_ANIMS lists every SkillAnim of the contract
type Missing = Exclude<SkillAnim, (typeof SKILL_ANIMS)[number]>;
const exhaustive: [Missing] extends [never] ? true : false = true;

describe('actor contract', () => {
  it('lists every skill anim and gives every anim a fallback chain', () => {
    expect(exhaustive).toBe(true);
    for (const a of ACTOR_ANIMS) expect(ANIM_FALLBACK[a]).toBeDefined();
    expect(new Set(ACTOR_ANIMS).size).toBe(ACTOR_ANIMS.length);
  });

  it('fires release/impact then done, in order, and returns to idle', () => {
    const hero = new RigActor(REFERENCE_HERO_DEF);
    const events: ActorEvent['type'][] = [];
    hero.play('swing_heavy', { onEvent: (e) => events.push(e.type) });
    const tm = hero.timing('swing_heavy');
    expect(tm.impact).toBeGreaterThan(0);
    for (let t = 0; t < tm.duration + 100; t += 16) hero.update(16);
    expect(events).toEqual(['impact', 'done']);
    expect(hero.anim).toBe('idle');
  });

  it('respects playback speed and lets a done-listener chain the next anim', () => {
    const hero = new RigActor(REFERENCE_HERO_DEF);
    let done = 0;
    hero.play('swing_light', { speed: 2, onEvent: (e) => e.type === 'done' && (done++, hero.play('hit')) });
    hero.update(hero.timing('swing_light').duration / 2 + 1);
    expect(done).toBe(1);
    expect(hero.anim).toBe('hit');
  });

  it('fires moments at their exact time and hands the rest of a big step to a chained anim', () => {
    const hero = new RigActor(REFERENCE_HERO_DEF);
    const tm = hero.timing('swing_heavy');
    const at: number[] = [];
    hero.play('swing_heavy', { onEvent: (e) => e.type === 'impact' && (at.push(hero.time), hero.play('hit')) });
    const step = tm.impact! * tm.duration + 40;
    hero.update(step); // one big step crosses the impact
    expect(at).toEqual([tm.impact! * tm.duration]);
    expect(hero.anim).toBe('hit');
    expect(hero.time).toBeCloseTo(40);
  });

  it('fires a looping clip moment every cycle and wraps its pose', () => {
    const hero = new RigActor(REFERENCE_HERO_DEF);
    const d = hero.timing('idle').duration;
    hero.play('idle');
    const a = Array.from(hero.frame().buf.data);
    hero.update(d * 3); // three whole cycles later the pose is the same
    expect(Array.from(hero.frame().buf.data)).toEqual(a);
  });

  it('ends death on the dead pose', () => {
    const e = createEnemyActor('ghoul');
    e.play('death');
    e.update(5000);
    expect(e.anim).toBe('dead');
  });

  it('falls back to an implemented anim', () => {
    const e = placeholderActor('skeleton_soldier') as RigActor;
    e.play('bite');
    expect(e.anim).toBe('bite');
    expect(e.playing).toBe('swing_light');
  });

  it('flips frames around the anchor and mirrors attach points', () => {
    const hero = new RigActor(REFERENCE_HERO_DEF);
    const right = hero.frame({ flip: false });
    const left = hero.frame({ flip: true });
    expect(left.anchor[0]).toBe(hero.size.w - 1 - right.anchor[0]);
    const tipR = hero.attach('weaponTip', { flip: false })!;
    const tipL = hero.attach('weaponTip', { flip: true })!;
    expect(tipR[0]).toBeGreaterThan(0);
    expect(tipL[0]).toBeCloseTo(-tipR[0]);
    expect(hero.attach('head')![1]).toBeLessThan(-60);
  });

  it('draws into the scene buffer and flags emissive + occlusion masks', () => {
    const hero = new RigActor(REFERENCE_HERO_DEF);
    const g = new PixelBuffer(200, 150);
    const emissive = new Uint8Array(200 * 150);
    const occlusion = new Uint8Array(200 * 150);
    hero.draw(g, 100, 140, { emissive, occlusion });
    expect(occlusion.some((v) => v)).toBe(true);
    expect(emissive.some((v) => v)).toBe(true); // lantern glass
    expect(hero.lights(100, 140).length).toBe(1);
  });

  it('detaches a part as a gib and draws the stump afterwards', () => {
    const e = placeholderActor('skeleton_soldier');
    const before = e.frame().buf.data.slice();
    const gib = e.detach('head')!;
    expect(gib.buf.w * gib.buf.h).toBeGreaterThan(20);
    expect(gib.blood).toBe('undead');
    expect(e.attach('head')).toBeUndefined();
    expect(e.detach('head')).toBeUndefined();
    expect(Array.from(e.frame().buf.data)).not.toEqual(Array.from(before));
  });

  it('does not detach a part twice through its parent', () => {
    const hero = new RigActor(REFERENCE_HERO_DEF);
    const hand = hero.detach('armR');
    expect(hand).toBeDefined();
    expect(hero.detach('armR')).toBeUndefined();
    const torso = hero.detach('torso');
    if (torso) {
      // the severed arm does not come off a second time with the torso
      const full = new RigActor(REFERENCE_HERO_DEF).detach('torso')!;
      expect(torso.buf.data.filter((v) => v).length).toBeLessThan(full.buf.data.filter((v) => v).length);
    }
  });

  it('dresses stumps when gore is off and keeps them dry when reduced', () => {
    const blood = new Set(PAL.blood.slice(2));
    const count = (gore: 'off' | 'reduced' | 'full') => {
      const hero = new RigActor(REFERENCE_HERO_DEF);
      hero.setCondition({ gore });
      hero.setParts({ armR: 'severed' });
      hero.update(200); // a drip frame
      return hero.frame().buf.data.filter((c) => blood.has(c)).length;
    };
    const [off, reduced, full] = [count('off'), count('reduced'), count('full')];
    expect(reduced).toBeGreaterThan(off);
    expect(full).toBeGreaterThan(reduced);
  });

  it('steps a boss phase when transform ends; setPhase jumps without animating', () => {
    const boss = new RigActor(REFERENCE_HERO_DEF, { phase: 0 });
    const v0 = boss.frame();
    boss.setPhase(0);
    expect(boss.frame()).toBe(v0); // same phase: cached frame kept
    let phaseAtDone = -1;
    boss.play('transform', { onEvent: (e) => e.type === 'done' && (phaseAtDone = 1) });
    boss.update(boss.timing('transform').duration + 1);
    expect(phaseAtDone).toBe(1);
    boss.setPhase(3);
    expect(boss.frame()).not.toBe(v0);
  });

  it('builds an actor for every creature id (placeholders until art lands)', () => {
    for (const id of CREATURES) {
      const a = createEnemyActor(id, { seed: 1 });
      expect(a.id).toBe(id);
      expect(a.frame().buf.bounds()).toBeDefined();
    }
  });

  it('maps a hero to a look and an actor', () => {
    const hero = blankHero({ origin: 'hunter' });
    hero.body.parts.armL = { hp: 0, condition: 'severed' };
    hero.body.eyes.eyeR = 'lost';
    const look = heroLook(hero);
    expect(look.parts.armL).toBe('severed');
    expect(look.eyes.eyeR).toBe('lost');
    expect(look.condition.mind).toBe('steady');
    const actor = createHeroActor(look);
    expect(actor.attach('head')).toBeDefined();
    expect(actor.attach('offhand')).toBeUndefined(); // the left arm is gone
  });
});
