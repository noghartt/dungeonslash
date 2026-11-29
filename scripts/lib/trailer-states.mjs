// Game states for the full trailer (scripts/trailer.mjs --cut full), built in node with the REAL sim (src/sim through
// Vite's SSR loader, as the e2e fixtures do) and handed to the filmed page with `__ds.loadState`. Seeded: the same
// states every run.
//
//   richState()      a level-9 templar back in Gravenhold: relics worn, a full belt, a packed gravedigger's pack
//                    with one 2×3 hole, a vault full of loot (the candelabra that fills the hole among it)
//   maimedState()    the same hero, right arm severed and left arm mangled (the doll, the improvised fight)
//   mapState()       an Ossuary level map, a few rooms walked, a shrine ahead (entered from the map on screen)
//   aftermathState() the Bone Warden dead, the spoils taken: Return to Gravenhold or Descend
import { createSimLoader } from './sim-loader.mjs';
import { fightOutcome, playFight, roomFixture } from '../scenarios/run-lib/fixture.mjs';

async function withSim(fn) {
  const loader = await createSimLoader();
  try {
    const sim = {
      run: await loader.load('src/sim/run/index'),
      items: await loader.load('src/sim/items/index'),
      inv: await loader.load('src/sim/inventory/index'),
      body: await loader.load('src/sim/body/index'),
      stats: await loader.load('src/sim/stats/index'),
      village: await loader.load('src/sim/village/index'),
      rng: await loader.load('src/core/rng'),
    };
    return await fn(sim);
  } finally {
    await loader.close();
  }
}

/** Where the hole of the pack is (the candelabra, 2×3, is dragged into it). */
export const PACK_HOLE = { x: 2, y: 0 };

/** The kit worn: [base, rarity, named relic, slot]. */
const KIT = [
  ['templar_greathelm', 'relic', 'the_hollow_helm', 'head'],
  ['chainmail', 'relic', 'the_stitched_saint', 'chest'],
  ['plate_gauntlets', 'rare', null, 'hands'],
  ['plate_greaves', 'relic', 'kneel_never', 'legs'],
  ['iron_sabatons', 'magic', null, 'feet'],
  ['rosary', 'rare', null, 'neck'],
  ['medallion_of_saints', 'relic', 'the_tear_of_saint_ines', 'medallion'],
  ['silver_ring', 'relic', 'the_stolen_halo', 'ring1'],
  ['blood_ruby_ring', 'magic', null, 'ring2'],
  ['longsword', 'relic', 'requiem_of_ash', 'mainHand'],
  ['kite_shield', 'relic', 'the_unbroken_vow', 'offHand'],
];

/** The gravedigger's pack (6×5): [base, x, y, count, rotated]. Columns 2–3 of rows 0–2 stay free. */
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
  ['tourniquet', 2],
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
  ['hunter_coat', 'rare'],
  ['spear', 'relic', 'tidecaller'],
  ['blunderbuss', 'relic', 'big_fearsome_gun'],
  ['bone_reliquary'],
  ['relic_case'],
  ['plague_doctor_mask', 'relic', 'beak_of_the_plague_saint'],
  ['leather_hood', 'relic', 'the_red_brides_veil'],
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

function outfit(state, sim, { seed = 77 } = {}) {
  const { items, inv, rng } = sim;
  const hero = state.hero;
  const stash = state.village.stash;
  const ctx = { rng: rng.seedRng(seed), ids: state.ids };
  const gen = (baseId, rarity, relicId, count) =>
    rarity ? items.generateItem(baseId, ctx, { ilvl: 12, rarity, ...(relicId ? { relicId } : {}) }) : items.createItem(baseId, ctx, count ? { count } : {});
  const wear = (item, slot) => {
    if (!inv.autoPlace(stash, item).ok) throw new Error(`trailer state: no room for ${item.baseId}`);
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
    if (!res.ok) throw new Error(`trailer state: ${baseId} does not go at ${x},${y} of ${grid.id}: ${res.reason}`);
  };
  eq.backpack.contents.items = [];
  for (const [b, x, y, n, rot] of PACK) put(eq.backpack.contents, b, x, y, n, rot);
  eq.belt.contents.items = [];
  BELT.forEach(([b, n], x) => put(eq.belt.contents, b, x, 0, n));
  hero.inventory.pockets.items = [];
  POCKETS.forEach(([b, n], x) => put(hero.inventory.pockets, b, x, 0, n));
  eq.pouch.contents.items = [];
  for (const [b, x, y, n] of POUCH) put(eq.pouch.contents, b, x, y, n);
  // two vault upgrades bought (20 rows): room below for what the smithy sells
  state.village.gold = 100000;
  for (let i = 0; i < 2; i++) if (!sim.village.upgradeVault(state).ok) throw new Error('trailer state: no vault upgrade');
  // what does not fit stays out (auto-placement is the sim's business)
  for (const [b, r, rel, n] of VAULT) inv.autoPlace(stash, gen(b, r, rel, n));
  // a prepared scroll
  const scroll = gen('scroll_lux_benedicta');
  if (inv.autoPlace(stash, scroll).ok) inv.prepareScroll(state, scroll.id, 0);
  hero.level = 9;
  hero.xp = Math.round(sim.stats.xpToNext(9) * 0.62);
  state.village.gold = 1840;
}

/** The candelabra's instance id in a rich state (the item dragged into the pack). */
export const dragItemId = (state) => state.village.stash.items.find((p) => p.item.baseId === 'candelabra')?.item.id;

/** The instance id of a named relic in the vault of a rich state. */
export const relicId = (state, relic) => state.village.stash.items.find((p) => p.item.relicId === relic)?.item.id;

export function richState() {
  return withSim(async (sim) => {
    const state = sim.run.newGame({ seed: 7, origin: 'templar', name: 'Aldric' });
    outfit(state, sim);
    return JSON.parse(JSON.stringify(state));
  });
}

/** Right arm severed, left arm mangled: no weapon arm, no grip (the improvised attacks). */
function maim(state, sim, seed = 31) {
  const ctx = { rng: sim.rng.seedRng(seed), ids: state.ids };
  sim.body.addWound(state.hero.body, 'severed', ctx, { part: 'armR' });
  sim.body.addWound(state.hero.body, 'mangled', ctx, { part: 'armL' });
}

export function maimedState() {
  return withSim(async (sim) => {
    const state = sim.run.newGame({ seed: 7, origin: 'templar', name: 'Aldric' });
    outfit(state, sim);
    maim(state, sim);
    state.hero.body.parts.torso.hp = Math.round(state.hero.body.parts.torso.hp * 0.55);
    state.hero.mind.stress = 132;
    state.hero.mind.affliction = 'paranoid';
    return JSON.parse(JSON.stringify(state));
  });
}

/** The level map: the hero has walked from the first row to the room before a shrine. */
export async function mapState() {
  const fx = await roomFixture({ type: 'shrine', seed: 3, minRow: 3 });
  const s = structuredClone(fx.state);
  const nodes = s.run.map.nodes;
  const target = nodes.find((n) => n.id === fx.nodeId);
  const parent = nodes.find((p) => p.next.includes(target.id) && p.visited);
  // the trail: one visited node per row back to the first, each a parent of the next
  let at = parent;
  for (let row = parent.row - 1; row >= 0; row--) {
    const prev = nodes.find((p) => p.row === row && p.next.includes(at.id));
    if (!prev) break;
    prev.visited = true;
    at = prev;
  }
  s.run.status = 'map';
  s.run.room = null;
  s.run.position = parent.id;
  return { state: JSON.parse(JSON.stringify(s)), shrineId: target.id };
}

export async function aftermathState() {
  const fx = await roomFixture({ type: 'boss', seed: 11, origin: 'templar', accept: (_room, st, sim) => fightOutcome(st, sim) === 'won' });
  return withSim(async (sim) => {
    const s = structuredClone(fx.state);
    sim.run.resolveRoom(s, 'fight');
    playFight(s, sim);
    // the spoils: everything that fits is taken (the UI's Take all)
    if (s.run.room?.loot) for (const p of [...s.run.room.loot.items]) sim.inv.quickMove(s, p.item.id);
    const left = sim.run.leaveRoom(s);
    if (!left.ok || s.run.status !== 'aftermath') throw new Error(`trailer state: no aftermath (${left.reason ?? s.run.status})`);
    return JSON.parse(JSON.stringify(s));
  });
}
