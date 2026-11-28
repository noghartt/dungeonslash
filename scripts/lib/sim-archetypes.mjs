// Hero archetypes for the balance matrix: an origin × a progression tier, built only through the public sim API
// (sim/stats.createHero / grantXp / allocateNode, sim/items.generateItem) so the numbers reflect the real rules.
import { mulberry32 } from './sim-fuzz.mjs';

export const ORIGINS = ['templar', 'hunter', 'occultist', 'gravedigger'];

/**
 * Progression tiers. `level` is reached with grantXp and its points are spent on random allocatable tree nodes
 * (seeded, never keystones when avoidable); `gear` regenerates every non-container equipped item of the origin kit
 * at `ilvl` with `rarity` (same base ids, better rolls): 'kit' keeps the starting kit untouched.
 */
export const TIERS = {
  starter: { level: 1, gear: 'kit', note: 'origin kit, level 1' },
  l4: { level: 4, gear: { ilvl: 2, rarity: 'magic' }, note: 'level 4, ilvl 2 magic gear' },
  l8: { level: 8, gear: { ilvl: 4, rarity: 'magic' }, note: 'level 8, ilvl 4 magic gear' },
  l12: { level: 12, gear: { ilvl: 6, rarity: 'rare' }, note: 'level 12, ilvl 6 rare gear' },
};

/** Slots whose item is a container (belt, backpack, pouch): never regenerated, they carry the supplies. */
const KEEP_SLOTS = new Set(['belt', 'backpack', 'pouch']);

/**
 * Build a hero. `api` = { stats, items, rngMod } (module namespaces; rngMod = src/core/rng for `seedRng`).
 * Returns the hero; the same (origin, tier, seed) always gives the same hero.
 */
export function buildHero(api, origin, tierName, seed) {
  const tier = TIERS[tierName];
  if (!tier) throw new Error(`unknown tier "${tierName}" (known: ${Object.keys(TIERS).join(', ')})`);
  const ctx = { rng: api.rngMod.seedRng(seed), ids: { next: 1 } };
  const hero = api.stats.createHero({ name: `${origin}-${tierName}`, origin }, ctx);
  const pick = mulberry32(seed ^ 0x5bd1e995);
  // levels
  let guard = 0;
  while (hero.level < tier.level && guard++ < 200) api.stats.grantXp(hero, Math.max(1, api.stats.xpToNext(hero.level) - hero.xp));
  // passive points
  guard = 0;
  while (hero.skillPoints > 0 && guard++ < 200) {
    const nodes = api.stats.allocatableNodes(hero);
    if (!nodes.length) break;
    const plain = nodes.filter((id) => !/keystone|^ks_/i.test(String(id)));
    const id = pick.pick(plain.length ? plain : nodes);
    const r = api.stats.allocateNode(hero, id);
    if (!r.ok) break;
  }
  // gear
  if (tier.gear !== 'kit') {
    for (const [slot, item] of Object.entries(hero.inventory.equipment)) {
      if (!item || KEEP_SLOTS.has(slot)) continue;
      hero.inventory.equipment[slot] = api.items.generateItem(item.baseId, ctx, { ilvl: tier.gear.ilvl, rarity: tier.gear.rarity });
    }
  }
  return hero;
}
