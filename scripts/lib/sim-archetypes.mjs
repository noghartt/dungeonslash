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
  // `base`: when src/sim/combat/balance.ts (sim-combat's reference builders, the ones the docs/systems/combat.md targets
  // are written for) is available, the hero starts from that builder (`starter` = the kit, `challenger` = level 4 with a
  // belt refilled at the Apothecary); otherwise from `createHero`. Then levels, passive points and gear are applied.
  starter: { level: 1, gear: 'kit', base: 'starter', note: 'origin kit, level 1' },
  l2: { level: 2, gear: 'kit', base: 'challenger', baseOpts: { level: 2 }, note: 'level 2, kit gear, shop supplies on the belt (the Warden-at-level-2 row of the combat bench)' },
  l4: { level: 4, gear: 'kit', base: 'challenger', note: 'level 4, kit gear, shop supplies on the belt (the first-boss challenger)' },
  l8: { level: 8, gear: { ilvl: 4, rarity: 'magic' }, base: 'challenger', note: 'level 8, ilvl 4 magic gear, supplies' },
  l12: { level: 12, gear: { ilvl: 6, rarity: 'rare' }, base: 'challenger', note: 'level 12, ilvl 6 rare gear, supplies' },
  // post-MVP drowned abbey (ADR 0029): the tier its second level is tuned for. Keep it LAST: sim:balance numbers its
  // fights in tier order, so a tier added in front would give every later cell other seeds.
  l16: { level: 16, gear: { ilvl: 8, rarity: 'rare' }, base: 'challenger', note: 'level 16, ilvl 8 rare gear, supplies' },
};

/** Slots whose item is a container (belt, backpack, pouch): never regenerated, they carry the supplies. */
const KEEP_SLOTS = new Set(['belt', 'backpack', 'pouch']);

/**
 * Build a hero. `api` = { stats, items, rngMod, balance? } (module namespaces; rngMod = src/core/rng for `seedRng`,
 * balance = src/sim/combat/balance with the reference `starter` / `challenger` builders).
 * Returns the hero; the same (origin, tier, seed) always gives the same hero.
 */
export function buildHero(api, origin, tierName, seed) {
  const tier = TIERS[tierName];
  if (!tier) throw new Error(`unknown tier "${tierName}" (known: ${Object.keys(TIERS).join(', ')})`);
  const ctx = { rng: api.rngMod.seedRng(seed), ids: { next: 1_000_000 } };
  const hero = typeof api.balance?.[tier.base] === 'function' ? api.balance[tier.base](origin, tier.baseOpts)() : api.stats.createHero({ name: `${origin}-${tierName}`, origin }, { rng: ctx.rng, ids: { next: 1 } });
  advanceHero(api, hero, tier, seed, ctx);
  restoreHero(api, hero);
  return hero;
}

/**
 * Level `hero` up to `tier.level` (grantXp), spend the points on seeded random allocatable nodes (keystones avoided) and, unless
 * `tier.gear` is 'kit', regenerate every non-container equipped item at the tier's ilvl / rarity. `ctx` = { rng, ids } for item
 * creation. Does NOT heal: call `restoreHero` afterwards. Works on any hero, also the one inside a GameState.
 */
export function advanceHero(api, hero, tier, seed, ctx) {
  const pick = mulberry32(seed ^ 0x5bd1e995);
  let guard = 0;
  while (hero.level < tier.level && guard++ < 200) api.stats.grantXp(hero, Math.max(1, api.stats.xpToNext(hero.level) - hero.xp));
  guard = 0;
  while (hero.skillPoints > 0 && guard++ < 200) {
    const nodes = api.stats.allocatableNodes(hero);
    if (!nodes.length) break;
    const plain = nodes.filter((id) => !/keystone|^ks_/i.test(String(id)));
    const id = pick.pick(plain.length ? plain : nodes);
    if (!api.stats.allocateNode(hero, id).ok) break;
  }
  if (tier.gear !== 'kit') {
    for (const [slot, item] of Object.entries(hero.inventory.equipment)) {
      if (!item || KEEP_SLOTS.has(slot)) continue;
      hero.inventory.equipment[slot] = api.items.generateItem(item.baseId, ctx, { ilvl: tier.gear.ilvl, rarity: tier.gear.rarity });
    }
  }
}

/**
 * Leaving levelling and gear changes behind: every healthy part at the (new) maximum, no Death's Door, full essence, no
 * stress, scroll slots resized to the final `scrollSlots` stat. Wounds and prosthetics are left alone (the kits have none).
 * Without this a hero levelled up after creation carries the HP / essence of its level-1 self.
 */
export function restoreHero(api, hero) {
  api.inventory?.syncScrollSlots?.(hero, api.stats.computeStats(hero).stats.scrollSlots);
  const st = api.stats.computeStats(hero).stats;
  const fresh = api.body.createBody(st.maxHp);
  for (const [id, part] of Object.entries(hero.body.parts)) if (part.condition === 'ok') part.hp = fresh.parts[id].hp;
  hero.body.deathsDoor = false;
  api.body.clampBody?.(hero.body, st.maxHp);
  hero.essence = Math.round(st.maxEssence ?? 0);
  hero.mind.stress = 0;
}

/** Problems of a freshly built archetype (empty = at full health with nothing carried over from level 1). */
export function archetypeProblems(api, hero) {
  const out = [];
  const st = api.stats.computeStats(hero).stats;
  for (const [id, part] of Object.entries(hero.body.parts)) {
    const max = api.body.partMaxHp(st.maxHp, id);
    if (part.condition === 'ok' && part.hp !== max) out.push(`${id} hp ${part.hp}/${max}`);
  }
  if (Math.round(st.maxEssence ?? 0) !== hero.essence) out.push(`essence ${hero.essence}/${Math.round(st.maxEssence ?? 0)}`);
  if (hero.body.wounds.length) out.push(`${hero.body.wounds.length} wound(s)`);
  if (hero.mind.stress) out.push(`stress ${hero.mind.stress}`);
  return out;
}
