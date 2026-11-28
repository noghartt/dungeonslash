import { describe, expect, it } from 'vitest';
import { CREATURES } from '../../data/ids';
import type { SkillAnim } from '../../sim/types';
import { blankHero } from '../../sim/defaults';
import { PixelBuffer } from '../pixel/buffer';
import { ACTOR_ANIMS, ANIM_FALLBACK, SKILL_ANIMS, createEnemyActor, createHeroActor, heroLook, type ActorEvent } from './index';
import { RigActor, type RigActorDef, type RigClip } from './rig-actor';
import { skeleton, type Pose } from '../pixel/rig';
import { REFERENCE_HERO_DEF, placeholderActor } from './reference';
import { PAL } from '../pixel/palette';

// compile-time: SKILL_ANIMS lists every SkillAnim of the contract
type Missing = Exclude<SkillAnim, (typeof SKILL_ANIMS)[number]>;
const exhaustive: [Missing] extends [never] ? true : false = true;


// A synthetic actor whose poses expose the clip time and the phase through the root, so tests can read them back
// through attach(): root x = 20 * clip progress (one-shots) + 100 * phase.
function synthDef(): RigActorDef {
  const prog = (d: number): RigClip['pose'] => (t, st): Pose => ({ root: [20 * (t / d) + 100 * st.phase, 0] });
  const one = (d: number, impact?: number, release?: number): RigClip => ({ pose: prog(d), timing: { duration: d, loop: false, impact, release } });
  return {
    id: 'hero',
    rig: {
      skeleton: skeleton([
        { name: 'body', offset: [0, -10], len: 10, angle: Math.PI },
        { name: 'arm', parent: 'body', offset: [0, -8], len: 8, angle: Math.PI / 2 },
        { name: 'hand', parent: 'arm', offset: [0, 8], len: 4, angle: Math.PI / 2 },
      ]),
      parts: (['body', 'arm', 'hand'] as const).map((bone, i) => ({ id: bone, bone, z: i, draw: (g, b) => g.line(Math.round(b.x0), Math.round(b.y0), Math.round(b.x1), Math.round(b.y1), PAL.bone[5]!) })),
    },
    size: { w: 120, h: 40, origin: [20, 36] },
    height: 20,
    ranks: 1,
    facing: 'right',
    clips: {
      idle: { pose: (_t, st) => ({ root: [100 * st.phase, 0] }), timing: { duration: 400, loop: true, impact: 0.5 } },
      swing_heavy: one(1000, 0.5, 0.5),
      hit: one(400),
      death: one(900),
      transform: one(600),
    },
    partBones: { armR: 'arm', legR: 'hand' },
    attach: { head: { bone: 'body' } },
    emissive: [],
    blood: 'fresh',
  };
}
const rootX = (a: RigActor) => a.attach('head')![0];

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

  it('fires moments at their exact time (release first) and gives the rest of the wall time to a chained anim at its own speed', () => {
    const a = new RigActor(synthDef());
    const seen: string[] = [];
    a.play('swing_heavy', { speed: 2, onEvent: (e) => (seen.push(`${e.type}@${a.time}`), e.type === 'impact' && a.play('hit')) });
    a.update(500 / 2 + 40); // impact at 500 clip ms = 250 wall ms at speed 2, then 40 ms of hit at speed 1
    expect(seen).toEqual(['release@500', 'impact@500']);
    expect(a.anim).toBe('hit');
    expect(a.time).toBeCloseTo(40);
    a.play('hit', { speed: 0 });
    a.update(1000);
    expect(a.time).toBe(0); // speed 0 freezes
  });

  it('fires a looping clip moment every cycle within one coarse step and wraps its pose', () => {
    const a = new RigActor(synthDef());
    let impacts = 0;
    a.onEvent((e) => e.type === 'impact' && impacts++);
    a.play('idle');
    const x0 = rootX(a);
    a.update(400 * 3 + 10);
    expect(impacts).toBe(3);
    expect(rootX(a)).toBe(x0);
  });

  it('samples the exact last pose of a one-shot when it ends', () => {
    const a = new RigActor(synthDef());
    let atDone = -1;
    a.play('death', { onEvent: (e) => e.type === 'done' && (atDone = rootX(a)) });
    a.update(5000);
    expect(atDone).toBeCloseTo(20);
  });

  it('detaches only bones still attached: a hand cut earlier does not come off again with its arm', () => {
    const fresh = new RigActor(synthDef()).detach('armR')!;
    const a = new RigActor(synthDef());
    expect(a.detach('legR')).toBeDefined(); // the hand
    const arm = a.detach('armR')!;
    const count = (g: { buf: { data: Uint32Array } }) => g.buf.data.filter((c) => c >>> 24).length;
    expect(count(arm)).toBeLessThan(count(fresh));
    expect(a.detach('legR')).toBeUndefined();
  });

  it('steps a boss phase when transform ends (listeners see it); setPhase jumps without animating', () => {
    const a = new RigActor(synthDef(), { phase: 0 });
    const v0 = a.frame();
    a.setPhase(0);
    expect(a.frame()).toBe(v0); // same phase: cached frame kept
    let phaseXAtDone = -1;
    a.play('transform', { onEvent: (e) => e.type === 'done' && (phaseXAtDone = rootX(a)) });
    a.update(600);
    expect(phaseXAtDone).toBeCloseTo(120); // phase 1 at the end pose of transform
    expect(a.anim).toBe('idle');
    expect(rootX(a)).toBeCloseTo(100);
    a.setPhase(3);
    expect(rootX(a)).toBeCloseTo(300);
  });

  it('passes the share of HP left to clips and parts (setHealth, clamped; a change re-renders)', () => {
    const def = synthDef();
    const a = new RigActor({ ...def, clips: { ...def.clips, idle: { pose: (_t, st) => ({ root: [40 * (st.health ?? 1), 0] }), timing: { duration: 400, loop: true } } } });
    expect(rootX(a)).toBeCloseTo(40);
    const f = a.frame();
    a.setHealth(0.25);
    expect(rootX(a)).toBeCloseTo(10);
    expect(a.frame()).not.toBe(f);
    a.setHealth(7);
    expect(rootX(a)).toBeCloseTo(40);
    a.setHealth(Number.NaN);
    expect(rootX(a)).toBeCloseTo(40);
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
