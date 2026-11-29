/**
 * Item creation: plain instances, rarity rolls, affixes, names, relics (GDD §7.3).
 */
import { nextId } from '../../core/ids';
import { rngFrom } from '../../core/rng';
import type { Rng } from '../../core/rng';
import { AFFIXES } from '../../data/affixes';
import type { ItemBaseId, Rarity } from '../../data/ids';
import { findRelic, getItemBase, randomRelicsOfBase, SPELL_ITEM_INFO } from '../../data/items';
import { emptyGrid } from '../defaults';
import type { AffixDef, AffixInstance, GenContext, ItemBaseDef, ItemGenOptions, ItemInstance } from '../types';

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * A plain `common` instance of a base: `stack` = count (clamped to 1..maxStack), scroll charges, empty sockets,
 * and for containers / belts / backpacks / pouches an empty inner grid with id `item:<id>` and
 * `owner: { itemId, baseId }`. Ids come from `ctx.ids` with prefix `i`.
 */
export function createItem(baseId: ItemBaseId, ctx: GenContext, opts: { count?: number; ilvl?: number } = {}): ItemInstance {
  const base = getItemBase(baseId);
  const id = nextId(ctx.ids, 'i');
  const item: ItemInstance = {
    id,
    baseId,
    ilvl: Math.max(1, Math.floor(opts.ilvl ?? 1)),
    rarity: 'common',
    affixes: [],
    stack: Math.min(base.maxStack, Math.max(1, Math.floor(opts.count ?? 1))),
    rotated: false,
  };
  if (base.spell?.form === 'scroll') item.charges = SPELL_ITEM_INFO[base.spell.spellId].charges;
  if (base.weapon && base.weapon.sockets > 0) item.sockets = Array.from({ length: base.weapon.sockets }, () => null);
  if (base.container) {
    const c = base.container;
    const grid = emptyGrid(`item:${id}`, c.w, c.h, c.mode, c.filter ? clone(c.filter) : undefined);
    grid.owner = { itemId: id, baseId };
    item.contents = grid;
  }
  return item;
}

// --- rarity --------------------------------------------------------------------------------------------------------

/** Base rarity weights at item level `ilvl` (before magic find). Relic only when the base has an eligible relic. */
export function rarityWeights(ilvl: number, magicFind: number, hasRelic: boolean): Record<Rarity, number> {
  const mf = 1 + Math.max(-90, magicFind) / 100;
  return {
    common: 100,
    magic: (40 + 4 * ilvl) * mf,
    rare: (10 + 2.5 * ilvl) * mf,
    cursed: (4 + ilvl) * mf,
    relic: hasRelic ? (0.6 + 0.3 * ilvl) * mf : 0,
  };
}

const RARITY_ORDER: Rarity[] = ['common', 'magic', 'rare', 'cursed', 'relic'];

export function rollRarity(rng: Rng, ilvl: number, magicFind: number, hasRelic: boolean): Rarity {
  const w = rarityWeights(ilvl, magicFind, hasRelic);
  return RARITY_ORDER[rng.weightedIndex(RARITY_ORDER.map((r) => w[r]))] ?? 'common';
}

// --- affixes -------------------------------------------------------------------------------------------------------

/** Can this affix roll on this base (kinds, slots, weapon types, local armour)? */
export function affixFits(affix: AffixDef, base: ItemBaseDef): boolean {
  if (!base.canHaveAffixes) return false;
  if (affix.kinds && !affix.kinds.includes(base.kind)) return false;
  if (affix.slots && !(base.slots ?? []).some((s) => affix.slots?.includes(s))) return false;
  if (affix.weaponTypes && (!base.weapon || !affix.weaponTypes.includes(base.weapon.type))) return false;
  if (affix.group.startsWith('local_') && !base.armor) return false;
  return true;
}

function rollAffix(rng: Rng, affix: AffixDef, ilvl: number, strong: boolean): AffixInstance | null {
  const available = affix.tiers.filter((t) => t.minIlvl <= ilvl);
  if (!available.length) return null;
  let tier = available[available.length - 1];
  if (strong) {
    // Cursed items: the best tier for the level, or one above it when it exists.
    tier = affix.tiers.find((t) => t.tier === (tier?.tier ?? 0) + 1) ?? tier;
  } else {
    // Lower tiers are more common: weight = position from the top.
    tier = available[rng.weightedIndex(available.map((_, i) => i + 1).reverse())];
  }
  if (!tier) return null;
  return { affixId: affix.id, tier: tier.tier, values: tier.mods.map((m) => rng.int(Math.min(m.min, m.max), Math.max(m.min, m.max))) };
}

function pickAffixes(rng: Rng, base: ItemBaseDef, ilvl: number, type: AffixDef['type'], count: number, used: Set<string>, strong: boolean): AffixInstance[] {
  const out: AffixInstance[] = [];
  for (let i = 0; i < count; i++) {
    const pool = AFFIXES.filter((a) => a.type === type && !used.has(a.group) && affixFits(a, base) && a.tiers.some((t) => t.minIlvl <= ilvl));
    if (!pool.length) break;
    const affix = rng.weighted(pool, (a) => a.weight);
    const inst = rollAffix(rng, affix, ilvl, strong);
    if (!inst) continue;
    used.add(affix.group);
    out.push(inst);
  }
  return out;
}

/** Rolls prefixes / suffixes / curse for a rarity: magic 1–2, rare 3–4 (≤ 2 of each), cursed 2 strong + 1 curse. */
export function rollAffixes(rng: Rng, base: ItemBaseDef, ilvl: number, rarity: Rarity): AffixInstance[] {
  const used = new Set<string>();
  let prefixes = 0;
  let suffixes = 0;
  if (rarity === 'magic') {
    if (rng.int(1, 2) === 2) {
      prefixes = 1;
      suffixes = 1;
    } else if (rng.chance(0.5)) prefixes = 1;
    else suffixes = 1;
  } else if (rarity === 'rare') {
    const n = rng.int(3, 4);
    prefixes = n === 4 ? 2 : rng.chance(0.5) ? 2 : 1;
    suffixes = n - prefixes;
  } else if (rarity === 'cursed') {
    prefixes = 1;
    suffixes = 1;
  } else return [];
  const strong = rarity === 'cursed';
  const out = [...pickAffixes(rng, base, ilvl, 'prefix', prefixes, used, strong), ...pickAffixes(rng, base, ilvl, 'suffix', suffixes, used, strong)];
  if (rarity === 'cursed') out.push(...pickAffixes(rng, base, ilvl, 'curse', 1, used, false));
  return out;
}

// --- names ---------------------------------------------------------------------------------------------------------

const RARE_FIRST = [
  'Grim', 'Dusk', 'Corpse', 'Pale', 'Ash', 'Bone', 'Blood', 'Gloam', 'Rot', 'Wraith', 'Hollow', 'Carrion', 'Thorn',
  'Vesper', 'Requiem', 'Gallows', 'Crypt', 'Sorrow', 'Plague', 'Mourn', 'Dirge', 'Shroud', 'Grave', 'Raven', 'Marrow',
  'Gibbet', 'Ember', 'Black', 'Saint', 'Widow',
] as const;

const RARE_SECOND: Record<string, readonly string[]> = {
  weapon: ['Bite', 'Fang', 'Edge', 'Reaver', 'Hymn', 'Verdict', 'Thirst', 'Kiss', 'Sermon', 'Rend', 'Mercy', 'Toll', 'Harrow', 'Cleft'],
  offhand: ['Bulwark', 'Psalm', 'Lamp', 'Cant', 'Ward', 'Vigil', 'Bark', 'Litany'],
  armor: ['Shroud', 'Mantle', 'Shell', 'Veil', 'Ward', 'Hide', 'Cowl', 'Husk', 'Carapace', 'Coat', 'Skin'],
  jewelry: ['Knot', 'Seal', 'Eye', 'Coil', 'Tear', 'Loop', 'Halo', 'Bead', 'Charm', 'Oath'],
  belt: ['Cinch', 'Girdle', 'Strap', 'Noose', 'Coil'],
};

export function rareName(rng: Rng, base: ItemBaseDef): string {
  const second = RARE_SECOND[base.kind] ?? RARE_SECOND.weapon ?? ['Thing'];
  return `${rng.pick(RARE_FIRST)} ${rng.pick(second)}`;
}

// --- generation ----------------------------------------------------------------------------------------------------

/**
 * A dropped instance: rolls rarity from `ilvl` and `magicFind` (unless forced), affixes by item level, the name;
 * relics become one of the base's uniques (or `rare` when the base has none at this level). Bases that cannot
 * have affixes (stackables, consumables, containers…) always come out `common`.
 */
export function generateItem(baseId: ItemBaseId, ctx: GenContext, opts: ItemGenOptions): ItemInstance {
  const base = getItemBase(baseId);
  const ilvl = Math.max(1, Math.floor(opts.ilvl));
  const item = createItem(baseId, ctx, { count: opts.count, ilvl });
  if (!base.canHaveAffixes || base.maxStack > 1) return item;
  const rng = rngFrom(ctx.rng);
  // a named unique (loot entry `relicId`): exactly that one when it belongs to this base
  const named = opts.relicId ? findRelic(opts.relicId) : undefined;
  if (named && named.baseId === baseId && (opts.rarity ?? 'relic') === 'relic') {
    item.rarity = 'relic';
    item.relicId = named.id;
    return item;
  }
  const relics = randomRelicsOfBase(baseId).filter((r) => r.minIlvl <= ilvl);
  let rarity = opts.rarity ?? rollRarity(rng, ilvl, opts.magicFind ?? 0, relics.length > 0);
  if (rarity === 'relic') {
    if (relics.length) {
      item.rarity = 'relic';
      item.relicId = rng.pick(relics).id;
      return item;
    }
    rarity = 'rare';
  }
  item.rarity = rarity;
  item.affixes = rollAffixes(rng, base, ilvl, rarity);
  if (rarity !== 'common' && item.affixes.length === 0) item.rarity = 'common';
  if (item.rarity === 'rare') item.name = rareName(rng, base);
  if (item.rarity === 'cursed') {
    const prefix = item.affixes.find((a) => AFFIXES.find((d) => d.id === a.affixId)?.type === 'prefix');
    const curse = item.affixes.find((a) => AFFIXES.find((d) => d.id === a.affixId)?.type === 'curse');
    const pre = prefix ? AFFIXES.find((d) => d.id === prefix.affixId)?.name : undefined;
    const post = curse ? AFFIXES.find((d) => d.id === curse.affixId)?.name : undefined;
    item.name = [pre, base.name, post].filter(Boolean).join(' ');
  }
  return item;
}
