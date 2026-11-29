/**
 * The single-hero fight is byte-identical to the one before hirelings (ADR 0030): digests of whole fights — every
 * event in order, the hero afterwards, outcome and length — captured from `main` at 1d9cf3d (durability, permadeath,
 * flea market and controller in; no hirelings) with the script below, and compared here with what this tree
 * computes. Any change to solo resolution, rolls or prose order moves a digest. (The same capture on d3fefd1, the
 * commit hirelings branched from, equals the capture on the hirelings branch before it merged main, fight for
 * fight; main's later features moved solo events — wear — so the pinned values are main's. They still held on main
 * with the Drowned Abbey merged, 167f97b.)
 *
 * A digest that moves because of an INTENDED change elsewhere in sim/combat is recaptured the same way (run the
 * same fights on the commit that made the change, without `CombatContext.party`); a digest must never be updated to
 * make a hireling change pass.
 *
 * Capture: `git archive main src | tar -x -C /tmp/main`, load `/tmp/main/src/sim/combat/{testkit,index}` through
 * `scripts/lib/sim-loader.mjs` (`createSimLoader({ root: '/tmp/main' })`) and print, per fight,
 * `hashString(JSON.stringify({ events, hero, outcome, turns }))` of
 * `simulateFight(hero, encounter, seed, { keepEvents: true, context })` — exactly `digest()` below.
 */
import { describe, expect, it } from 'vitest';
import { hashString } from '../../core/rng';
import type { CreatureId } from '../../data/ids';
import type { CombatContext, EncounterInstance, Hero } from '../types';
import { simulateFight } from './index';
import { makeHero } from './testkit';

const enc = (ids: CreatureId[], level = 1): EncounterInstance => ({ enemies: ids.map((id, i) => ({ id, rank: (i + 1) as 1 | 2 | 3 | 4, level })) });
const thrallHero = (): Hero => makeHero('occultist', { scrolls: ['scroll_bone_thrall'], tactics: [{ id: 't', enabled: true, when: [{ kind: 'corpsePresent', present: true }], do: { kind: 'spell', spellId: 'bone_thrall' } }] });

const FIGHTS: Record<string, { hero: () => Hero; encounter: EncounterInstance; context: Partial<CombatContext> }> = {
  'templar pack': { hero: () => makeHero('templar'), encounter: enc(['skeleton_soldier', 'ghoul', 'skeleton_archer']), context: {} },
  'hunter swarm': { hero: () => makeHero('hunter'), encounter: enc(['ghoul', 'bone_rat_swarm', 'crypt_acolyte']), context: {} },
  // the occultist raises a bone thrall (a hero-side summon: ranks on the hero's side, the old two-in-a-line rules)
  'occultist thrall': { hero: thrallHero, encounter: enc(['ghoul', 'ghoul', 'ghoul', 'ghoul']), context: {} },
  'gravedigger elite': { hero: () => makeHero('gravedigger'), encounter: enc(['grave_knight']), context: { roomType: 'elite' } },
  'templar boss': { hero: () => makeHero('templar', { level: 4, belt: { blood_vial: 2 } }), encounter: enc(['bone_warden']), context: { roomType: 'boss', canFlee: false } },
  'hunter cathedral dark ambush': { hero: () => makeHero('hunter', { level: 4 }), encounter: enc(['blood_cultist', 'flagellant_zealot', 'beast_hound', 'crimson_priest']), context: { dungeon: 'crimson_cathedral', light: 10, ambush: 'heroSurprised' } },
};

/** `[fight #seed, digest on main without hirelings]`. */
const BEFORE_HIRELINGS: readonly (readonly [string, number])[] = [
  ['templar pack #1', 60364743],
  ['templar pack #2', 3754270068],
  ['templar pack #3', 735228172],
  ['hunter swarm #4', 932525874],
  ['hunter swarm #5', 2363923613],
  ['hunter swarm #6', 2095402319],
  ['occultist thrall #7', 184715116],
  ['occultist thrall #15', 304365482],
  ['occultist thrall #17', 3922847811],
  ['occultist thrall #18', 1742997514],
  ['occultist thrall #23', 1323124278],
  ['gravedigger elite #7', 3294297065],
  ['gravedigger elite #8', 2464616097],
  ['templar boss #9', 137751962],
  ['templar boss #10', 2424753645],
  ['hunter cathedral dark ambush #11', 4039725526],
  ['hunter cathedral dark ambush #12', 2285240053],
];

function digest(name: string, seed: number): { digest: number; summoned: boolean } {
  const f = FIGHTS[name]!;
  const r = simulateFight(f.hero(), f.encounter, seed, { keepEvents: true, context: f.context });
  return { digest: hashString(JSON.stringify({ events: r.events, hero: r.hero, outcome: r.outcome, turns: r.turns })), summoned: r.events!.some((e) => e.type === 'summon') };
}

describe('solo fights are byte-identical to main before hirelings', () => {
  it.each(BEFORE_HIRELINGS)('%s', (label, want) => {
    const [name, seed] = label.split(' #') as [string, string];
    const got = digest(name, Number(seed));
    expect(got.digest).toBe(want);
    // the thrall fights really do raise one (the hero-side rank rules are in the sample)
    if (name === 'occultist thrall') expect(got.summoned).toBe(true);
  });

  it('an empty company is no company: the same digests with `party: { members: [] }` in the context', () => {
    for (const [label, want] of BEFORE_HIRELINGS.slice(0, 6)) {
      const [name, seed] = label.split(' #') as [string, string];
      const f = FIGHTS[name]!;
      const r = simulateFight(f.hero(), f.encounter, Number(seed), { keepEvents: true, context: { ...f.context, party: { members: [], order: ['hero'] } } });
      expect(hashString(JSON.stringify({ events: r.events, hero: r.hero, outcome: r.outcome, turns: r.turns }))).toBe(want);
    }
  });
});
