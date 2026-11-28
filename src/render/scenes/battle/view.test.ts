import { describe, expect, it } from 'vitest';
import type { CreatureId, OriginId } from '../../../data/ids';
import { createCombat, isOver, next } from '../../../sim/combat';
import { genContext, makeHero } from '../../../sim/combat/testkit';
import type { CombatContext, CombatEvent, EncounterInstance } from '../../../sim/types';
import { effectiveLight as simEffectiveLight } from '../../../sim/combat/fight';
import { applyEvent, effectiveLight, fingerprint, viewOf } from './view';

const context = (seed: number, over: Partial<CombatContext> = {}): CombatContext => ({ seed, light: 100, dungeon: 'ossuary', depth: 1, roomType: 'combat', ambush: 'none', canFlee: true, ...over });
const group = (...ids: CreatureId[]): EncounterInstance => ({ enemies: ids.map((id, i) => ({ id, rank: (i + 1) as 1 | 2 | 3 | 4, level: 1 })) });

/** Play a fight; after every action the view reduced from the events must equal the view of the real state. */
function check(origin: OriginId, encounter: EncounterInstance, seed: number, over: Partial<CombatContext> = {}, level = 1): { steps: number; types: Set<string> } {
  const hero = makeHero(origin, { level, belt: { blood_vial: 2, bandage: 1 } });
  const ctx = genContext(seed);
  const state = createCombat(hero, encounter, context(seed, over), ctx);
  const types = new Set<string>();
  let steps = 0;
  let view = viewOf(state, hero);
  while (!isOver(state) && steps < 300) {
    const events: CombatEvent[] = next(state, hero, ctx);
    for (const e of events) {
      types.add(e.type);
      applyEvent(view, e);
    }
    const real = viewOf(state, hero);
    // a boss entering a phase is healed part by part and only its vital parts are reported: the resync at the end
    // of the action covers the rest, so the comparison leaves that body out
    for (const e of events) {
      if (e.type !== 'phaseChange') continue;
      const mine = view.combatants.find((c) => c.id === e.target);
      const theirs = real.combatants.find((c) => c.id === e.target);
      if (mine && theirs) Object.assign(mine, { parts: theirs.parts, hp: theirs.hp });
    }
    expect(effectiveLight(real), 'the light the fight is fought in').toBe(simEffectiveLight(state));
    expect(fingerprint(view), `${origin} seed ${seed} step ${steps}: ${events.map((e) => e.type).join(' ')}`).toEqual(fingerprint(real));
    view = real;
    steps += 1;
  }
  return { steps, types };
}

describe('battle view', () => {
  it('follows real fights event by event (hp, parts, stress, statuses, ranks, corpses, intents)', () => {
    const seen = new Set<string>();
    const fights: [OriginId, EncounterInstance, Partial<CombatContext>, number][] = [
      ['templar', group('skeleton_soldier', 'skeleton_archer'), {}, 1],
      ['hunter', group('ghoul', 'bone_rat_swarm', 'crypt_acolyte'), {}, 1],
      ['occultist', group('skeleton_soldier', 'skeleton_soldier', 'crypt_acolyte'), {}, 1],
      ['gravedigger', group('grave_knight'), { roomType: 'elite' }, 1],
      ['templar', group('blood_cultist', 'flagellant_zealot', 'beast_hound', 'crimson_priest'), { dungeon: 'crimson_cathedral', light: 10 }, 4],
      ['hunter', group('vampire_thrall', 'executioner'), { dungeon: 'crimson_cathedral', ambush: 'heroSurprised' }, 4],
      ['occultist', group('bone_warden'), { roomType: 'boss', canFlee: false }, 4],
      ['templar', group('vicar_sanguis'), { roomType: 'boss', canFlee: false, dungeon: 'crimson_cathedral' }, 6],
      ['gravedigger', group('rat_mother'), { roomType: 'boss', canFlee: false, light: 0 }, 6],
    ];
    let steps = 0;
    for (const [origin, encounter, over, level] of fights) {
      for (let seed = 1; seed <= 12; seed++) {
        const r = check(origin, encounter, seed * 7 + 1, over, level);
        steps += r.steps;
        for (const t of r.types) seen.add(t);
      }
    }
    expect(steps).toBeGreaterThan(800);
    // the sample must exercise the events that matter to the HUD
    for (const t of ['damage', 'partDamaged', 'statusApplied', 'statusExpired', 'stress', 'death', 'move', 'intent', 'heal', 'dismember', 'summon', 'phaseChange', 'deathsDoor', 'combatEnd']) {
      expect(seen.has(t), `no ${t} event in the sample`).toBe(true);
    }
  });

  it('shows the light the fight is fought in: the torch plus the hero\'s own light source', () => {
    // play-astra: raw 17 with a lantern is Shadowy, not Dark; raw 0 with one is Dark, not Pitch Black
    for (const light of [0, 17, 60, 100]) {
      const hero = makeHero('gravedigger');
      const state = createCombat(hero, group('ghoul'), context(3, { light }), genContext(3));
      const view = viewOf(state, hero);
      const bonus = state.combatants[0]?.stats.lightBonus ?? 0;
      expect(bonus, 'the gravedigger carries a lantern').toBeGreaterThan(0);
      expect(view.light).toBe(light);
      expect(view.lightBonus).toBe(bonus);
      expect(effectiveLight(view)).toBe(simEffectiveLight(state));
      expect(effectiveLight(view)).toBe(Math.min(100, light + bonus));
      // the torch burning down moves the sum with it
      applyEvent(view, { type: 'light', delta: -1, light: Math.max(0, light - 1) });
      expect(effectiveLight(view)).toBe(Math.min(100, Math.max(0, light - 1) + bonus));
    }
    const plain = makeHero('templar');
    const state = createCombat(plain, group('ghoul'), context(3, { light: 17 }), genContext(3));
    expect(effectiveLight(viewOf(state, plain))).toBe(simEffectiveLight(state));
  });

  it('a view at rest mirrors the state', () => {
    const hero = makeHero('templar');
    const state = createCombat(hero, group('ghoul', 'skeleton_archer'), context(5), genContext(5));
    const view = viewOf(state, hero);
    expect(view.combatants.map((c) => c.id)).toEqual(state.combatants.map((c) => c.id));
    expect(view.combatants[0]?.kind).toBe('hero');
    expect(view.combatants[0]?.parts.map((p) => p.id)).toEqual(['head', 'torso', 'armL', 'armR', 'legL', 'legR']);
    expect(view.combatants[1]?.intent).toBeDefined();
    // a copy, not an alias
    (view.combatants[1] as { hp: number }).hp = -5;
    expect(state.combatants[1]?.hp).toBeGreaterThan(0);
  });
});
