// The fights of the trailers (scripts/trailer.mjs, both cuts), made by the real sim with fixed seeds
// (scripts/scenarios/battle-lib/fixture.mjs `buildFight`). `boot` is the URL the filmed page starts from (it warms
// that dungeon's art); frame numbers in the cuts count fixed 1/30 s steps after `loadState`.

const dismemberBy = (turns) => (events) => {
  let t = 0;
  for (const e of events) {
    if (e.type === 'turnStart') t++;
    if (e.type === 'dismember' && e.target !== 'hero' && t <= turns) return true;
  }
  return false;
};

/** No weapon arm and no grip: right arm severed, left arm mangled (the improvised attacks, ADR 0024). */
const maim = ({ hero, body, ctx }) => {
  body.addWound(hero.body, 'severed', ctx, { part: 'armR' });
  body.addWound(hero.body, 'mangled', ctx, { part: 'armL' });
};

export const FIGHTS = {
  // a templar in the Ossuary: rule 6 (the lunge) on turn 4, a ghoul's head on turn 13
  ossuary: {
    boot: 'dungeon=ossuary',
    fight: { seed: 3, origin: 'templar', enemies: ['skeleton_soldier', 'ghoul', 'skeleton_archer', 'bone_rat_swarm'], context: { dungeon: 'ossuary' }, pick: (ev) => ev.some((e) => e.type === 'dismember' && e.kind === 'decapitate' && e.target !== 'hero') },
  },
  ember: {
    boot: 'dungeon=ossuary',
    fight: { seed: 6, origin: 'occultist', enemies: ['skeleton_soldier', 'ghoul', 'crypt_acolyte', 'skeleton_archer'], context: { dungeon: 'ossuary', light: 80 } },
  },
  cathedral: {
    boot: 'dungeon=crimson_cathedral',
    fight: { seed: 5, origin: 'hunter', enemies: ['blood_cultist', 'flagellant_zealot', 'crimson_priest'], context: { dungeon: 'crimson_cathedral', light: 96 }, pick: dismemberBy(4) },
  },
  elite: {
    boot: 'dungeon=ossuary',
    fight: { seed: 5, origin: 'gravedigger', enemies: ['grave_knight', 'crypt_acolyte'], context: { dungeon: 'ossuary', light: 90, roomType: 'elite' }, pick: dismemberBy(4) },
  },
  boss: {
    boot: 'dungeon=ossuary',
    fight: { seed: 3, origin: 'templar', enemies: ['bone_warden'], context: { dungeon: 'ossuary', roomType: 'boss', light: 85 } },
  },
  dark: {
    boot: 'dungeon=ossuary',
    fight: {
      seed: 4,
      origin: 'hunter',
      enemies: ['ghoul', 'skeleton_soldier', 'skeleton_archer'],
      context: { dungeon: 'ossuary', light: 12 },
      edit: ({ hero }) => {
        hero.mind.stress = 150;
        hero.mind.affliction = 'paranoid';
      },
    },
  },
  // the armless templar fights with what is left, by the fallback: a kick (fight seed 9, turn 9), a bite (seed 11, turn 13)
  kick: { boot: 'dungeon=ossuary', fight: { seed: 9, fightSeed: 9, origin: 'templar', enemies: ['skeleton_soldier', 'ghoul'], context: { dungeon: 'ossuary', light: 70 }, edit: maim } },
  bite: { boot: 'dungeon=ossuary', fight: { seed: 9, fightSeed: 11, origin: 'templar', enemies: ['skeleton_soldier', 'ghoul'], context: { dungeon: 'ossuary', light: 70 }, edit: maim } },
};
