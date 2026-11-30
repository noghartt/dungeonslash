// The fights and rooms of the painted-art trailer (`pnpm trailer --cut v2`, scripts/lib/trailer-v2.mjs), made by the
// real sim with fixed seeds (scripts/scenarios/battle-lib/fixture.mjs `buildFight`; the rooms walk a fresh level). One hero
// throughout: Aldric the templar as the Drowned Abbey's veteran (sim/run/expeditions `makeAbbeyVeteran`: level 12,
// rare gear) carrying the pack's two slice view models, the longsword in the main hand and a burning lantern in the
// off hand (it lights the hall, and he raises it to look into the dark or to cast).
//
// Fight frame numbers in the cut count fixed 1/30 s steps from the first frame the battle is on screen, after the
// level's loading screen (whose length in frames depends on how fast the pack decodes, so it is not counted).
import { buildFight } from '../scenarios/battle-lib/fixture.mjs';
import { createSimLoader } from './sim-loader.mjs';

export const HERO = { name: 'Aldric', origin: 'templar' };
const DUNGEON = { ossuary: 'ossuary', cathedral: 'crimson_cathedral', abbey: 'drowned_abbey' };

/** Each event with its turn (`turnStart` counts turns): picks and logs say "by turn n". */
export const byTurn = (events) => {
  let t = 0;
  return events.map((e) => {
    if (e.type === 'turnStart') t++;
    return { t, e };
  });
};

/**
 * Village edits (the fixtures' `prepare` hook, either fixture's context): the abbey's veteran with the lantern in the
 * off hand; `spell`: a prepared scroll of it and a first rule that casts it.
 */
const veteran = (spell) => (c) => {
  const { state, hero } = c;
  const items = c.items ?? c.sim.items;
  const inventory = c.inventory ?? c.sim.inv;
  c.sim.exp.makeAbbeyVeteran(state, 12);
  // createItem draws nothing random for a plain lantern or scroll
  const ctx = { rng: undefined, ids: state.ids };
  hero.inventory.equipment.offHand = items.createItem('lantern', ctx);
  if (spell) {
    const scroll = items.createItem(`scroll_${spell}`, ctx);
    if (!inventory.autoPlace(state.village.stash, scroll).ok) throw new Error(`trailer v2: no room in the vault for scroll_${spell}`);
    const r = inventory.prepareScroll(state, scroll.id, 0);
    if (!r.ok) throw new Error(`trailer v2: prepareScroll ${spell}: ${r.reason}`);
    hero.tactics.unshift({ id: `trailer-${spell}`, enabled: true, when: [], do: { kind: 'spell', spellId: spell } });
  }
};

/**
 * The fights (`buildFight` options; `fightSeed` chosen by reading the event streams of a few dozen seeds):
 *  - ossuary: rule 6 lunges at the acolyte on turn 1; on turn 5 a slash takes the near soldier's sword arm (the
 *    soldier's body-part masks cut it out of the painted sheet), on turn 10 a slash drops it in a heap of bones
 *  - cathedral: a flagellant zealot under his bell swings his scourge, cultists and a crimson priest behind
 *  - vicar: Vicar Sanguis under the rose window gathers a crimson bolt and throws it
 *  - abbey: a scroll of Ember Volley on turn 1 (the lantern raised, three darts across the flooded nave), the abyssal
 *    priest burns and falls, the fishman charges with his trident
 *  - abbess: the Tidebound Abbess, her name on the plate, raising the tide
 */
export const V2_FIGHTS = {
  ossuary: {
    boot: 'dungeon=ossuary',
    fight: { seed: 3, fightSeed: 40, origin: HERO.origin, prepare: veteran(), enemies: ['skeleton_soldier', 'crypt_acolyte', 'skeleton_soldier', 'skeleton_archer'], context: { dungeon: DUNGEON.ossuary, light: 72 } },
  },
  cathedral: {
    boot: 'dungeon=crimson_cathedral',
    fight: { seed: 5, fightSeed: 25, origin: HERO.origin, prepare: veteran(), dungeon: DUNGEON.cathedral, enemies: ['blood_cultist', 'flagellant_zealot', 'crimson_priest', 'blood_cultist'], context: { dungeon: DUNGEON.cathedral, light: 90 } },
  },
  vicar: {
    boot: 'dungeon=crimson_cathedral',
    fight: { seed: 5, origin: HERO.origin, prepare: veteran(), dungeon: DUNGEON.cathedral, enemies: ['vicar_sanguis'], context: { dungeon: DUNGEON.cathedral, light: 90, roomType: 'boss', canFlee: false } },
  },
  abbey: {
    boot: 'dungeon=drowned_abbey',
    fight: { seed: 12, fightSeed: 2, origin: HERO.origin, prepare: veteran('ember_volley'), dungeon: DUNGEON.abbey, enemies: ['drowned_monk', 'fishman', 'abyssal_priest'], context: { dungeon: DUNGEON.abbey, light: 88 } },
  },
  abbess: {
    boot: 'dungeon=drowned_abbey',
    fight: { seed: 12, origin: HERO.origin, prepare: veteran(), dungeon: DUNGEON.abbey, enemies: ['tidebound_abbess'], context: { dungeon: DUNGEON.abbey, light: 90, roomType: 'boss', canFlee: false } },
  },
};

export const v2Fight = (id) => buildFight({ ...V2_FIGHTS[id].fight, name: HERO.name });

/**
 * The rooms, walked into on screen: the hero stands on the level map next to the room (`nodeId`); the film moves him
 * in (`__ds.game.moveTo`) on the shot's first frame, so the room scene's step in plays from there (a room loaded
 * straight from a state has been "entered" behind the loading screen and skips it), and in the dark he
 * raises the lantern to look as the step ends (at light 50 and below).
 *  - shrine: the Ossuary's shrine — skull niches with their candle flames, light falling through the vault, the altar
 */
export const V2_ROOMS = {
  shrine: { boot: 'dungeon=ossuary', room: { type: 'shrine', seed: 5, dungeon: DUNGEON.ossuary, light: 50 } },
};

/** The hero on the map beside a room of the type (the first in seed order whose parent he can stand in). */
export async function v2Room(id) {
  const { type, seed, dungeon, light } = V2_ROOMS[id].room;
  const loader = await createSimLoader();
  try {
    const sim = {
      run: await loader.load('src/sim/run/index'),
      items: await loader.load('src/sim/items/index'),
      inv: await loader.load('src/sim/inventory/index'),
      exp: await loader.load('src/sim/run/expeditions'),
    };
    for (let s = seed; s < seed + 50; s++) {
      const state = sim.run.newGame({ seed: s, origin: HERO.origin, name: HERO.name });
      veteran()({ state, hero: state.hero, sim });
      const r = sim.run.enterDungeon(state, dungeon);
      if (!r.ok) throw new Error(`trailer v2 room: enterDungeon ${dungeon}: ${r.reason}`);
      const map = state.run.map;
      for (const node of map.nodes.filter((n) => n.type === type)) {
        const parent = map.nodes.find((p) => p.next.includes(node.id));
        if (!parent) continue;
        // the hero stands in the parent room, already walked (the map shows the trail)
        for (const n of map.nodes) if (n.row < node.row) n.revealed = true;
        parent.visited = true;
        state.run.position = parent.id;
        state.run.light = light;
        // the room must take him in (a probe on a copy)
        const probe = structuredClone(state);
        if (!sim.run.moveTo(probe, node.id).ok || probe.run?.room?.type !== type) continue;
        return { state: JSON.parse(JSON.stringify(state)), nodeId: node.id, seed: s };
      }
    }
    throw new Error(`trailer v2 room: no ${type} room in ${dungeon}`);
  } finally {
    await loader.close();
  }
}
