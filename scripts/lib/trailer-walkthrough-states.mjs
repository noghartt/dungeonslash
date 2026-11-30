// Game states and fights for the walkthrough trailer (scripts/trailer.mjs --cut walkthrough), built in node with the
// REAL sim (src/sim through Vite's SSR loader, as the e2e fixtures do) and handed to the filmed page with
// `__ds.loadState`. Seeded: the same states every run. The hero is the one the New Hunt window makes on screen:
// Vesna, a hunter.
//
//   homeState()        Vesna back in Gravenhold as the abbey's veteran (sim/run/expeditions `makeAbbeyVeteran`:
//                      level 12, the Cathedral's shepherd dead, so the Drowned Abbey is open at the Gate): worn gear
//                      for Iron & Ichor, a packed gravedigger's pack with one hole, a loaded vault, two passive
//                      points to spend, three hirelings waiting at the Gate, the "finish them" rule not written yet
//   abbeyMapState()    the first level of the Drowned Abbey with the company, a few rooms walked, a shrine ahead
//   abbeyAftermath()   the Tidebound Abbess dead, the spoils taken: Return to Gravenhold or Descend
//   maimedHome()       the same hunter without arms (the doll)
//   WALK_FIGHTS        the fights of the cut that scripts/lib/trailer-fights.mjs does not have: the company in the
//                      abbey, the hero held under, the Tidebound Abbess to her High Tide
import { createSimLoader } from './sim-loader.mjs';
import { fightOutcome, playFight, prepareForAbbey, roomFixture } from '../scenarios/run-lib/fixture.mjs';

export const HERO = { name: 'Vesna', origin: 'hunter' };
export const ABBEY = 'drowned_abbey';
/** Game seed of the home state (its Gate roster, its tree). */
const HOME_SEED = 12;

async function withSim(fn) {
  const loader = await createSimLoader();
  try {
    const sim = {
      run: await loader.load('src/sim/run/index'),
      exp: await loader.load('src/sim/run/expeditions'),
      items: await loader.load('src/sim/items/index'),
      inv: await loader.load('src/sim/inventory/index'),
      body: await loader.load('src/sim/body/index'),
      stats: await loader.load('src/sim/stats/index'),
      village: await loader.load('src/sim/village/index'),
      party: await loader.load('src/sim/party/index'),
      level: await loader.load('src/sim/dungeon/level'),
      rng: await loader.load('src/core/rng'),
    };
    return await fn(sim);
  } finally {
    await loader.close();
  }
}

// ---- the hunter at home ---------------------------------------------------------------------------------------------

/** Where the hole of the pack is (the candelabra, 2×3, is dragged into it). */
export const PACK_HOLE = { x: 2, y: 0 };

/** The gravedigger's pack (6×5): [base, x, y, count]. Columns 2–3 of rows 0–2 stay free. */
const PACK = [
  ['torch_bundle', 0, 0, 3],
  ['ration', 0, 2, 3],
  ['holy_water', 0, 3, 2],
  ['crypt_key', 0, 4, 2],
  ['scroll_case', 1, 0],
  ['silver_chalice', 1, 2],
  ['ruby', 1, 4, 3],
  ['field_surgery_kit', 2, 3],
  ['tome_pyre', 4, 0],
  ['cursed_idol', 4, 2],
  ['splint', 5, 2, 2],
  ['sapphire', 4, 4, 2],
  ['ancient_coin', 5, 4, 7],
];
const BELT = [
  ['blood_vial', 4],
  ['greater_blood_vial', 2],
  ['bandage', 5],
  ['fire_bomb', 3],
  ['quicksilver_bullets', 12],
];
const POCKETS = [['smelling_salts', 2], ['laudanum', 1], ['antiseptic', 2], ['return_bell', 1]];
const POUCH = [
  ['saint_finger_bone', 0, 0],
  ['ruby', 1, 0, 2],
  ['gold_coins', 0, 1, 80],
  ['vial_of_ichor', 1, 1],
];
/** The vault, largest first (auto-placed): [base, rarity, named relic, count]. The candelabra is the one dragged. */
const VAULT = [
  ['halberd', 'relic', 'the_gibbet_hook'],
  ['zweihander', 'relic', 'pale_moonlight'],
  ['war_scythe', 'relic', 'ghoulmaw'],
  ['candelabra'],
  ['executioner_axe', 'relic', 'final_verdict'],
  ['plate_cuirass', 'relic', 'ironheart_cuirass'],
  ['oil_painting'],
  ['morning_star', 'relic', 'the_vael_scourge'],
  ['chainmail', 'rare'],
  ['spear', 'relic', 'tidecaller'],
  ['blunderbuss', 'relic', 'big_fearsome_gun'],
  ['bone_reliquary'],
  ['relic_case'],
  ['plague_doctor_mask', 'relic', 'beak_of_the_plague_saint'],
  ['hunter_coat', 'rare'],
  ['tome_ember_volley'],
  ['grimoire_catalyst', 'relic', 'the_hymnal_of_teeth'],
  ['bone_crown', 'relic', 'crown_of_ten_thousand_eyes'],
  ['lantern', 'relic', 'lantern_of_the_drowned_saint'],
  ['scroll_sanguine_lance'],
  ['scroll_storm_litany'],
  ['silver_chalice'],
  ['cursed_idol'],
  ['eye_medallion', 'relic', 'eye_of_the_abyss'],
  ['blood_medallion', 'relic', 'heart_of_the_beast'],
  ['signet_ring', 'rare'],
  ['bone_ring', 'magic'],
  ['onyx', null, null, 3],
  ['ruby', null, null, 4],
  ['fire_oil', null, null, 3],
  ['throwing_knives', null, null, 6],
];
/** What the hunter wears: [base, rarity, named relic, slot] (the coat is the abbey proxy's own rare one). */
const KIT = [
  ['serrated_cleaver', 'relic', 'gorefathers_saw', 'mainHand'],
  ['flintlock_pistol', 'relic', 'silver_psalm', 'offHand'],
  ['leather_hood', 'relic', 'the_red_brides_veil', 'head'],
  ['leather_gloves', 'relic', 'the_surgeons_last_gloves', 'hands'],
  ['leather_greaves', 'rare', null, 'legs'],
  ['hunter_boots', 'rare', null, 'feet'],
  ['rosary', 'rare', null, 'neck'],
  ['medallion_of_saints', 'relic', 'the_tear_of_saint_ines', 'medallion'],
  ['silver_ring', 'relic', 'the_stolen_halo', 'ring1'],
  ['blood_ruby_ring', 'magic', null, 'ring2'],
];
/** How worn the gear comes home (fraction of its durability gone): the smithy's repair list. */
const WEAR = { mainHand: 0.86, chest: 0.8, offHand: 0.55 };

function outfit(state, sim, { seed = 77 } = {}) {
  const { items, inv, rng } = sim;
  const hero = state.hero;
  const stash = state.village.stash;
  const ctx = { rng: rng.seedRng(seed), ids: state.ids };
  const gen = (baseId, rarity, relicId, count) =>
    rarity ? items.generateItem(baseId, ctx, { ilvl: 12, rarity, ...(relicId ? { relicId } : {}) }) : items.createItem(baseId, ctx, count ? { count } : {});
  const wear = (item, slot) => {
    if (!inv.autoPlace(stash, item).ok) throw new Error(`walkthrough state: no room for ${item.baseId}`);
    if (!inv.equip(state, item.id, slot).ok) {
      // a requirement the hero misses: worn anyway (the sheet only shows it)
      inv.removeFromGrid(stash, item.id);
      hero.inventory.equipment[slot] = item;
    }
  };
  wear(items.createItem('gravedigger_pack', ctx), 'backpack');
  wear(items.createItem('bandolier', ctx), 'belt');
  for (const [b, r, rel, slot] of KIT) wear(gen(b, r, rel), slot);
  // what the swaps and the starting kit left behind goes; the grids are laid out by hand
  stash.items = [];
  const eq = hero.inventory.equipment;
  const put = (grid, baseId, x, y, count, rotated = false) => {
    const res = inv.placeInGrid(grid, gen(baseId, null, null, count), x, y, rotated);
    if (!res.ok) throw new Error(`walkthrough state: ${baseId} does not go at ${x},${y} of ${grid.id}: ${res.reason}`);
  };
  eq.backpack.contents.items = [];
  for (const [b, x, y, n] of PACK) put(eq.backpack.contents, b, x, y, n);
  eq.belt.contents.items = [];
  BELT.forEach(([b, n], x) => put(eq.belt.contents, b, x, 0, n));
  hero.inventory.pockets.items = [];
  POCKETS.forEach(([b, n], x) => put(hero.inventory.pockets, b, x, 0, n));
  eq.pouch.contents.items = [];
  for (const [b, x, y, n] of POUCH) put(eq.pouch.contents, b, x, y, n);
  // two vault upgrades bought (20 rows)
  state.village.gold = 100000;
  for (let i = 0; i < 2; i++) if (!sim.village.upgradeVault(state).ok) throw new Error('walkthrough state: no vault upgrade');
  // what does not fit stays out (auto-placement is the sim's business)
  for (const [b, r, rel, n] of VAULT) inv.autoPlace(stash, gen(b, r, rel, n));
  // a prepared scroll (the Gate's loadout check has nothing to say about empty slots)
  const scroll = gen('scroll_lux_benedicta');
  if (inv.autoPlace(stash, scroll).ok) inv.prepareScroll(state, scroll.id, 0);
}

/** The gear comes home worn: `wear` points off each piece of WEAR (ADR 0031). */
function wearGear(state, sim) {
  for (const [slot, part] of Object.entries(WEAR)) {
    const item = state.hero.inventory.equipment[slot];
    if (!item) continue;
    const max = sim.items.maxDurability(item);
    if (!max) throw new Error(`walkthrough state: no durability for ${item.baseId}`);
    item.wear = Math.round(max * part);
  }
}

function veteran(sim, seed = HOME_SEED) {
  const state = sim.run.newGame({ seed, origin: HERO.origin, name: HERO.name });
  sim.exp.makeAbbeyVeteran(state, seed);
  return state;
}

/** The candelabra's instance id in a home state (the item dragged into the pack). */
export const dragItemId = (state) => state.village.stash.items.find((p) => p.item.baseId === 'candelabra')?.item.id;

export function homeState({ settled = false, ready = false } = {}) {
  return withSim(async (sim) => {
    const state = veteran(sim);
    outfit(state, sim);
    if (!settled) wearGear(state, sim);
    // Write the hunter's sixth (back-rank pistol) rule on screen before the company enters combat.
    if (!ready) state.hero.tactics = state.hero.tactics.slice(0, 5);
    // two points to spend on the tree, savings for the company and the smith
    state.hero.skillPoints = 2;
    state.village.gold = 2400;
    if (settled) {
      const offers = [...sim.party.companyRoster(state)];
      for (const offer of offers) sim.party.hire(state, offer.id);
      const line = LINE.map(k => k === 'hero' ? k : sim.party.partyMembers(state).find(m => m.classId === k).id);
      sim.party.setFormation(state, line);
    } else sim.party.companyRoster(state);
    return JSON.parse(JSON.stringify(state));
  });
}

// ---- the company ----------------------------------------------------------------------------------------------------

/** The line as it is ordered on screen (class ids and the hero, front rank first). */
export const LINE = ['sellsword', 'flagellant', 'hero', 'marksman'];

/**
 * A fresh game (any seed) becomes the hunter of the film on the way out of Gravenhold: the home state's build and
 * gear, mended at Iron & Ichor, with the three hirelings of the home roster signed and the line ordered as on screen.
 * `sim`: this file's own modules (the fixtures' `prepare` hooks do not carry sim/party).
 */
function prepareHunt(state, sim, home, { company = true, line = LINE } = {}) {
  sim.exp.makeAbbeyVeteran(state, HOME_SEED);
  outfit(state, sim);
  state.village.gold = 4000;
  if (!company) return;
  state.village.roster = { rolledAt: state.meta.expeditions, offers: structuredClone(home.roster) };
  for (const offer of home.roster) {
    const r = sim.party.hire(state, offer.id);
    if (!r.ok) throw new Error(`walkthrough state: hire refused: ${r.reason}`);
  }
  const ids = line.map((key) => (key === 'hero' ? 'hero' : sim.party.partyMembers(state).find((m) => m.classId === key)?.id));
  if (ids.some((id) => !id)) throw new Error(`walkthrough state: the line ${line.join(',')} names a class that is not in the company`);
  const r = sim.party.setFormation(state, ids);
  if (!r.ok) throw new Error(`walkthrough state: formation refused: ${r.reason}`);
}

/** The roster the home state offers at the Gate (the three hired on screen). */
function homeRoster(sim) {
  return { roster: structuredClone(sim.party.companyRoster(veteran(sim))) };
}

/** Play the fight of a copy to its end, collecting its events. */
function rehearse(copy, sim) {
  if (copy.run.room.phase === 'prompt') {
    const r = sim.run.resolveRoom(copy, 'fight');
    if (!r.ok) return { events: [], outcome: 'refused', turns: 0 };
  }
  const events = [];
  let turns = 0;
  for (let i = 0; i < 4000; i++) {
    const room = copy.run?.room;
    if (!room || room.phase !== 'combat') break;
    turns = room.combat?.turn ?? turns;
    events.push(...sim.run.advanceCombat(copy).events);
  }
  const outcome = copy.run?.status === 'dead' || !copy.run ? 'dead' : copy.run.room && copy.run.room.phase !== 'combat' ? 'won' : copy.run.status;
  return { events, outcome, turns };
}

/**
 * A fight of the Drowned Abbey as the game makes it: the hunter (and the company) walk into a room of `type` through
 * sim/run, which rolls the encounter, lays the flood's curse and seats the company. Game seeds are tried from `seed`
 * until the fight, rehearsed on a copy, satisfies `pick(events, outcome)`.
 * @returns {Promise<{ state: object, seed: number, events: object[], final: { outcome: string, turns: number } }>}
 */
export function abbeyFight({ type = 'combat', seed = 1, minRow = 1, company = true, line = LINE, flooded = false, before, pick = () => true }) {
  return withSim(async (sim) => {
    const home = homeRoster(sim);
    let rehearsal = null;
    const fx = await roomFixture({
      type,
      dungeon: ABBEY,
      seed,
      minRow,
      origin: HERO.origin,
      name: HERO.name,
      prepare: ({ state }) => prepareHunt(state, sim, home, { company, line }),
      before: (ctx) => {
        if (flooded) for (const n of ctx.state.run.map.nodes) if (n.type === type && n.row >= 1) n.flooded = true;
        before?.(ctx);
      },
      accept: (room, copy) => {
        const r = rehearse(copy, sim);
        if (!pick(r.events, r.outcome, copy)) return false;
        rehearsal = r;
        return true;
      },
      edit: ({ state }) => {
        if (state.run.room.phase === 'prompt') sim.run.resolveRoom(state, 'fight');
      },
    });
    if (fx.state.run.room.phase !== 'combat') throw new Error(`walkthrough fight: the ${type} room of seed ${fx.seed} is not a fight`);
    return { state: fx.state, seed: fx.seed, fightSeed: fx.seed, events: rehearsal.events, final: { outcome: rehearsal.outcome, turns: rehearsal.turns } };
  });
}

// ---- the Drowned Abbey: the map, the aftermath ------------------------------------------------------------------------

/**
 * The first level of the Drowned Abbey, the company behind the hunter: a few rooms walked, a room of `type` ahead
 * (entered from the map on screen). Game seeds are tried from `seed` until the level has such a room past `minRow`
 * with a flooded room in sight.
 */
export function abbeyMapState({ type = 'shrine', seed = 1, minRow = 2 } = {}) {
  return withSim(async (sim) => {
    const home = homeRoster(sim);
    for (let s = seed; s < seed + 200; s++) {
      const state = sim.run.newGame({ seed: s, origin: HERO.origin, name: HERO.name });
      prepareHunt(state, sim, home);
      const r = sim.run.enterDungeon(state, ABBEY);
      if (!r.ok) throw new Error(`walkthrough state: enterDungeon refused: ${r.reason}`);
      const nodes = state.run.map.nodes;
      const target = nodes.find((n) => n.type === type && n.row >= minRow && n.row <= minRow + 2);
      if (!target) continue;
      const parent = nodes.find((p) => p.next.includes(target.id));
      if (!parent) continue;
      // the trail: one visited node per row back to the first, each a parent of the next
      for (const n of nodes) if (n.row <= target.row) n.revealed = true;
      let at = parent;
      at.visited = true;
      for (let row = parent.row - 1; row >= 0; row--) {
        const prev = nodes.find((p) => p.row === row && p.next.includes(at.id));
        if (!prev) break;
        prev.visited = true;
        at = prev;
      }
      state.run.position = parent.id;
      const flooded = nodes.filter((n) => n.flooded && n.revealed && !n.visited);
      if (flooded.length === 0) continue;
      // two rooms of torch burnt on the way
      state.run.light = Math.max(40, state.run.light - 8 * parent.row);
      return { state: JSON.parse(JSON.stringify(state)), seed: s, targetId: target.id, floodedId: flooded[0].id };
    }
    throw new Error(`walkthrough state: no abbey map with a ${type} room in 200 seeds`);
  });
}

/** The Tidebound Abbess dead (the fight of `abbeyFight({ type: 'boss' })`, played out), the spoils taken. */
export function abbeyAftermath(fight) {
  return withSim(async (sim) => {
    const s = structuredClone(fight.state);
    playFight(s, sim);
    if (s.run?.room?.loot) for (const p of [...s.run.room.loot.items]) sim.inv.quickMove(s, p.item.id);
    const left = sim.run.leaveRoom(s);
    if (!left.ok || s.run.status !== 'aftermath') throw new Error(`walkthrough state: no aftermath (${left.reason ?? s.run?.status})`);
    return JSON.parse(JSON.stringify(s));
  });
}

// ---- the body ---------------------------------------------------------------------------------------------------------

/** The hunter home without arms: right arm severed, left arm mangled, the mind fraying (the doll, Body & Mind). */
export function maimedState() {
  return withSim(async (sim) => {
    const state = veteran(sim);
    outfit(state, sim);
    const ctx = { rng: sim.rng.seedRng(31), ids: state.ids };
    sim.body.addWound(state.hero.body, 'severed', ctx, { part: 'armR' });
    sim.body.addWound(state.hero.body, 'mangled', ctx, { part: 'armL' });
    state.hero.body.parts.torso.hp = Math.round(state.hero.body.parts.torso.hp * 0.55);
    state.hero.mind.stress = 132;
    state.hero.mind.affliction = 'paranoid';
    state.village.gold = 310;
    return JSON.parse(JSON.stringify(state));
  });
}
