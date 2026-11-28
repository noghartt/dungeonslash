import { describe, expect, it } from 'vitest';
import { CathedralActor } from './actors';
import { kindList } from './paint';
import type { CreaturePartId } from '../../../data/ids';

describe('Crimson Cathedral procession', () => {
  it.each(kindList)('%s leaves the exact severed subtree and hides the live attachment', (id) => {
    const a = new CathedralActor(id),
      part: CreaturePartId = id === 'beast_hound' ? 'hindR' : id === 'bleeding_saint' ? 'extraArmL' : 'head';
    const at = a.attach(part);
    expect(at).toBeDefined();
    expect(a.attach(part, { flip: false })![0]).toBeCloseTo(-at![0]);
    const gib = a.detach(part);
    expect(gib?.buf.bounds()).toBeTruthy();
    expect(gib!.from).toEqual(at);
    expect(a.attach(part)).toBeUndefined();
    expect(a.detach(part)).toBeUndefined();
  });
  it('fires marks at the sampled attack pose, permits chained playback and wraps loops', () => {
    const a = new CathedralActor('crimson_priest'),
      events: string[] = [];
    a.play('cast', {
      onEvent(e) {
        events.push(e.type);
        expect(a.time).toBe(e.t);
        if (e.type === 'impact') a.play('hit');
      },
    });
    a.update(2000);
    expect(events).toEqual(['release', 'impact']);
    expect(a.anim).toBe('hit');
    expect(a.time).toBe(0);
    a.play('cast', { loop: true, onEvent: (e) => events.push(e.type) });
    a.update(a.timing('cast').duration * 2);
    expect(events.slice(2)).toEqual(['release', 'impact', 'release', 'impact']);
    expect(a.time).toBe(0);
  });
  it('Vicar keeps losses through transformation, including the new horned head', () => {
    const a = new CathedralActor('vicar_sanguis');
    a.detach('armL');
    const first = a.attach('mouth');
    a.play('transform');
    a.update(2000);
    expect(a.anim).toBe('idle');
    expect(a.attach('armL')).toBeUndefined();
    expect(a.attach('mouth')).not.toEqual(first);
    expect(a.detach('head')!.buf.w).toBeGreaterThan(40);
  });
  it('casts the chain from the surviving left arm and drops it if that arm is lost', () => {
    const a = new CathedralActor('executioner');
    a.play('throw');
    a.update(a.timing('throw').duration * 0.39);
    const hook = a.attach('weaponTip')!,
      hand = a.attach('offhand')!;
    expect(hook[0]).toBeLessThan(hand[0] - 60);
    a.detach('armL');
    expect(a.attach('offhand')).toBeUndefined();
    expect(a.attach('weaponTip')).not.toEqual(hook);
  });
  it.each(kindList)('%s settles on the floor, not on its feet or its halo', (k) => {
    const a = new CathedralActor(k);
    a.play('dead');
    const { buf, anchor } = a.frame(),
      b = buf.bounds()!;
    expect(b.h).toBeLessThanOrEqual(a.height * 0.35 + 5);
    expect(b.y + b.h - 1).toBeCloseTo(anchor[1] + 1, 0);
  });
  it('the unbound saint leaves the reliquary behind', () => {
    const a = new CathedralActor('bleeding_saint');
    const x = a.attach('mass')![0] - a.attach('torso')![0];
    a.setPhase(1);
    expect(a.attach('mass')![0] - a.attach('torso')![0]).toBeGreaterThan(x + 32);
  });
  it('howl lifts the muzzle throughout anticipation; the reliquary remains bolted during recoil', () => {
    const dog = new CathedralActor('beast_hound'),
      idle = dog.attach('mouth')![1];
    dog.play('shriek');
    for (const dt of [160, 160, 120]) {
      dog.update(dt);
      expect(dog.attach('mouth')![1]).toBeLessThan(idle - 6);
    }
    const saint = new CathedralActor('bleeding_saint'),
      frame = saint.attach('mass');
    for (const move of ['stagger', 'dodge'] as const) {
      saint.play(move);
      saint.update(240);
      expect(saint.attach('mass')).toEqual(frame);
    }
  });
  it('death holds the final corpse and replays stay deterministic', () => {
    const a = new CathedralActor('beast_hound');
    a.play('death');
    a.update(1000);
    const held = a.frame().buf.data.slice();
    expect(a.anim).toBe('dead');
    a.update(360);
    expect(a.frame().buf.data).toEqual(held);
  });
});
