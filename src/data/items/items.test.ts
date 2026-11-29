import { describe, expect, it } from 'vitest';
import {
  BACKPACK_BASES,
  BACKPACK_GRID,
  BELT_BASES,
  BELT_SLOTS,
  BOSSES,
  CURIOS,
  DUNGEONS,
  ITEM_BASES,
  KEYSTONES,
  MAIN_HAND_BASES,
  OFF_HAND_BASES,
  RUNE_SKILL,
  RUNES,
  ROOM_TYPES,
  SETS,
  SPELLS,
  TAGS,
  TWO_HANDED_BASES,
  UNIQUE_ITEM_BASES,
  scrollBaseId,
  tomeBaseId,
} from '../ids';
import { AFFIXES } from '../affixes';
import { findTreeNode } from '../tree';
import { WOUND_DEFS } from '../body';
import { getSpell } from '../spells';
import { SET_DEFS, SYNERGIES, getSet, getSynergy } from '../sets';
import {
  ITEM_BASE_DEFS,
  LOOT_TABLES,
  RELICS,
  SPELL_ITEM_INFO,
  enemyLootTable,
  getItemBase,
  getLootTable,
  getRelic,
  itemBasesOfKind,
  roomLootTable,
} from '.';

describe('item bases', () => {
  it('every item id in src/data/ids.ts has exactly one def, and nothing else', () => {
    const defIds = ITEM_BASE_DEFS.map((d) => d.id);
    expect(new Set(defIds).size).toBe(defIds.length);
    expect([...defIds].sort()).toEqual([...ITEM_BASES].sort());
    for (const id of ITEM_BASES) expect(getItemBase(id).id).toBe(id);
    expect(() => getItemBase('nope' as never)).toThrow();
  });

  it('has sane sizes, stacks, values and text', () => {
    for (const d of ITEM_BASE_DEFS) {
      expect(d.size.w, d.id).toBeGreaterThanOrEqual(1);
      expect(d.size.h, d.id).toBeGreaterThanOrEqual(1);
      expect(Number.isInteger(d.size.w) && Number.isInteger(d.size.h), d.id).toBe(true);
      expect(d.maxStack, d.id).toBeGreaterThanOrEqual(1);
      expect(d.value, d.id).toBeGreaterThan(0);
      expect(d.dropWeight, d.id).toBeGreaterThanOrEqual(0);
      expect(d.name.length, d.id).toBeGreaterThan(2);
      expect(d.description.length, d.id).toBeGreaterThan(20);
      if (d.maxStack > 1) expect(d.canHaveAffixes, `${d.id}: stackables are always common`).toBe(false);
      if (d.canHaveAffixes) expect(d.slots?.length, `${d.id}: only equipment rolls affixes`).toBeGreaterThan(0);
      if (d.container) expect(d.maxStack, d.id).toBe(1);
      for (const t of d.tags) expect(TAGS).toContain(t);
    }
  });

  it('creates packing pressure: long weapons, bulky plate, 1×1 gems, a 3×2 painting', () => {
    expect(getItemBase('zweihander').size.h).toBeGreaterThanOrEqual(5);
    expect(getItemBase('halberd').size.h).toBeGreaterThanOrEqual(6);
    expect(getItemBase('plate_cuirass').size.w * getItemBase('plate_cuirass').size.h).toBeGreaterThanOrEqual(9);
    for (const gem of ['ruby', 'sapphire', 'onyx'] as const) expect(getItemBase(gem).size).toEqual({ w: 1, h: 1 });
    expect(getItemBase('oil_painting').size).toEqual({ w: 3, h: 2 });
    expect(getItemBase('scroll_pyre').size).toEqual({ w: 1, h: 2 });
    expect(getItemBase('tome_pyre').size).toEqual({ w: 2, h: 2 });
  });

  it('weapons: main hand / off hand slots, two-handers agree with TWO_HANDED_BASES (contract-2 G10)', () => {
    for (const id of MAIN_HAND_BASES) {
      const d = getItemBase(id);
      expect(d.kind, id).toBe('weapon');
      expect(d.slots, id).toEqual(['mainHand']);
      expect(d.weapon, id).toBeDefined();
      expect(d.weapon?.hands === 2, id).toBe((TWO_HANDED_BASES as readonly string[]).includes(id));
      expect(d.weapon?.damage[0], id).toBeLessThanOrEqual(d.weapon?.damage[1] ?? -1);
      expect(d.weapon?.damage[0], id).toBeGreaterThan(0);
      expect(d.weapon?.sockets, id).toBeLessThanOrEqual(2);
    }
    for (const id of OFF_HAND_BASES) {
      const d = getItemBase(id);
      expect(d.kind, id).toBe('offhand');
      expect(d.slots, id).toEqual(['offHand']);
      expect(d.weapon?.hands, id).toBe(1);
    }
    for (const d of ITEM_BASE_DEFS) if (d.weapon?.hands === 2) expect((TWO_HANDED_BASES as readonly string[]).includes(d.id), d.id).toBe(true);
    expect(getItemBase('flintlock_pistol').weapon?.ammo).toBe('quicksilver_bullets');
    expect(getItemBase('blunderbuss').weapon?.ammo).toBe('quicksilver_bullets');
    expect(getItemBase('torch').light?.lightBonus).toBeGreaterThan(0);
    expect(getItemBase('lantern').light?.lightBonus).toBeGreaterThan(0);
  });

  it('armour covers the right parts', () => {
    expect(getItemBase('iron_sallet').armor?.covers).toEqual({ head: 1 });
    expect(getItemBase('chainmail').armor?.covers).toEqual({ torso: 1, armL: 0.5, armR: 0.5 });
    expect(getItemBase('leather_gloves').armor?.covers).toEqual({ armL: 1, armR: 1 });
    expect(getItemBase('plate_greaves').armor?.covers).toEqual({ legL: 1, legR: 1 });
    expect(getItemBase('worn_boots').armor?.covers).toEqual({ legL: 0.5, legR: 0.5 });
    for (const d of itemBasesOfKind('armor')) expect(d.armor, d.id).toBeDefined();
  });

  it('belts, backpacks, pouch and containers match GDD §7.1', () => {
    for (const id of BELT_BASES) {
      const c = getItemBase(id).container;
      expect(c, id).toMatchObject({ w: BELT_SLOTS[id], h: 1, mode: 'slots' });
      expect(c?.filter?.kinds).toEqual(['consumable', 'ammo', 'oil']);
      expect(c?.filter?.baseIds).toEqual(['torch', 'lantern']);
    }
    for (const id of BACKPACK_BASES) expect(getItemBase(id).container, id).toMatchObject({ w: BACKPACK_GRID[id][0], h: BACKPACK_GRID[id][1], mode: 'cells' });
    expect(getItemBase('reliquary_pouch').container).toMatchObject({ w: 2, h: 2 });
    expect(getItemBase('reliquary_pouch').dropWeight).toBe(0);
    expect(getItemBase('scroll_case').container).toMatchObject({ w: 4, h: 1, mode: 'slots', filter: { kinds: ['scroll'] } });
    expect(getItemBase('apothecary_box').container).toMatchObject({ w: 3, h: 3 });
    expect(getItemBase('coin_purse').container?.stackLimit).toBeGreaterThan(getItemBase('gold_coins').maxStack);
    expect(getItemBase('relic_case').container?.stashOnly).toBe(true);
    // inner grids are larger than the outer size: the point of a container
    for (const d of ITEM_BASE_DEFS) if (d.container && d.kind === 'container') expect(d.container.w * d.container.h, d.id).toBeGreaterThan(d.size.w * d.size.h);
  });

  it('consumables have effects and use contexts; oils coat; runes add their skill', () => {
    for (const d of [...itemBasesOfKind('consumable'), ...itemBasesOfKind('oil')]) {
      expect(d.consumable?.effects.length, d.id).toBeGreaterThan(0);
      expect(d.consumable?.usableIn.length, d.id).toBeGreaterThan(0);
    }
    for (const oil of ['fire_oil', 'holy_water', 'frost_resin'] as const) {
      expect(getItemBase(oil).consumable?.effects[0]).toMatchObject({ kind: 'coatWeapon', oil });
    }
    for (const rune of RUNES) expect(getItemBase(rune).rune?.skill).toBe(RUNE_SKILL[rune]);
    expect(getItemBase('return_bell').consumable?.usableIn).not.toContain('combat');
    expect(getItemBase('cursed_idol').carriedStressPerRoom).toBeGreaterThan(0);
  });

  it('every field-treatment item named by a WoundDef treats that wound (and only those)', () => {
    const named = new Map<string, Set<string>>();
    for (const w of Object.values(WOUND_DEFS)) for (const item of w.treatedBy) (named.get(item) ?? named.set(item, new Set()).get(item))?.add(w.id);
    for (const [item, wounds] of named) {
      const treats = (getItemBase(item as never).consumable?.effects ?? []).flatMap((e) => (e.kind === 'treatWound' ? [e.wound] : []));
      expect(new Set(treats), item).toEqual(wounds);
    }
    for (const d of ITEM_BASE_DEFS) {
      for (const e of d.consumable?.effects ?? []) if (e.kind === 'treatWound') expect(WOUND_DEFS[e.wound].treatedBy, `${d.id} → ${e.wound}`).toContain(d.id);
    }
  });

  it('scroll charges and school tags agree with the spell registry (SPELL_DEFS)', () => {
    for (const spell of SPELLS) {
      const def = getSpell(spell);
      expect(SPELL_ITEM_INFO[spell].charges, spell).toBe(def.scrollCharges);
      expect([...getItemBase(scrollBaseId(spell)).tags].sort(), spell).toEqual([...def.tags].sort());
      expect([...getItemBase(tomeBaseId(spell)).tags].sort(), spell).toEqual([...def.tags].sort());
    }
  });

  it('scroll and tome bases exist for every spell', () => {
    for (const spell of SPELLS) {
      expect(getItemBase(scrollBaseId(spell)).spell).toEqual({ spellId: spell, form: 'scroll' });
      expect(getItemBase(tomeBaseId(spell)).spell).toEqual({ spellId: spell, form: 'tome' });
      expect(SPELL_ITEM_INFO[spell].charges).toBeGreaterThan(0);
    }
  });

  it('prosthetics name sockets and fit costs', () => {
    for (const d of itemBasesOfKind('prosthetic')) {
      expect(d.prosthetic?.sockets.length, d.id).toBeGreaterThan(0);
      expect(d.prosthetic?.fitCost, d.id).toBeGreaterThan(0);
      expect(d.slots, d.id).toBeUndefined();
    }
  });
});

describe('relics', () => {
  it('has at least 12 build-defining uniques on affixable bases', () => {
    expect(RELICS.length).toBeGreaterThanOrEqual(12);
    expect(new Set(RELICS.map((r) => r.id)).size).toBe(RELICS.length);
    for (const r of RELICS) {
      const base = getItemBase(r.baseId);
      expect(base.canHaveAffixes, r.id).toBe(true);
      expect(r.minIlvl, r.id).toBeGreaterThanOrEqual(1);
      expect((r.bonus.modifiers?.length ?? 0) + (r.bonus.rules?.length ?? 0) + (r.bonus.triggers?.length ?? 0), r.id).toBeGreaterThan(0);
      expect(getRelic(r.id)).toBe(r);
    }
    expect(RELICS.filter((r) => r.bonus.rules?.length).length).toBeGreaterThanOrEqual(8);
    // keystone flags on relics bring the keystone node's whole bonus (sim/items relicKeystones)
    for (const r of RELICS) for (const rule of r.bonus.rules ?? []) if ((KEYSTONES as readonly string[]).includes(rule)) expect(findTreeNode(rule)?.kind, `${r.id}: ${rule}`).toBe('keystone');
  });
});

describe('uniques and easter eggs', () => {
  const entries = LOOT_TABLES.flatMap((t) => t.entries.map((e) => ({ table: t.id, e })));

  it('hand-authored uniques: lore, a visual hint and a drop hint on every new one', () => {
    const fresh = RELICS.filter((r) => r.visual);
    expect(fresh.length).toBeGreaterThanOrEqual(30);
    for (const r of fresh) {
      expect(r.lore?.length, r.id).toBeGreaterThan(5);
      expect(r.dropHint?.length, r.id).toBeGreaterThan(3);
      expect(r.description.length, r.id).toBeGreaterThan(20);
    }
    for (const id of UNIQUE_ITEM_BASES) {
      const d = getItemBase(id);
      expect(d.unique, id).toBe(true);
      expect(d.dropWeight, `${id}: never rolled by kind`).toBe(0);
      expect(d.lore && d.visual && d.dropHint, id).toBeTruthy();
    }
    const eggs = [...RELICS.filter((r) => r.easterEgg), ...UNIQUE_ITEM_BASES.map((id) => getItemBase(id)).filter((d) => d.easterEgg)];
    expect(eggs.length).toBeGreaterThanOrEqual(8);
    for (const r of RELICS) if (r.easterEgg) expect(r.exclusive, `${r.id}: easter eggs drop only where placed`).toBe(true);
  });

  it('every exclusive unique and every unique base is reachable from some loot table', () => {
    for (const r of RELICS.filter((x) => x.exclusive)) {
      const hits = entries.filter(({ e }) => e.relicId === r.id);
      expect(hits.length, r.id).toBeGreaterThan(0);
      for (const { table, e } of hits) expect(e.baseId, `${table}: ${r.id}`).toBe(r.baseId);
    }
    for (const id of UNIQUE_ITEM_BASES) expect(entries.some(({ e }) => e.baseId === id), id).toBe(true);
    for (const { table, e } of entries) if (e.relicId) expect(getRelic(e.relicId).baseId, `${table}: ${e.relicId}`).toBe(e.baseId);
  });

  it('unique entries stay rare: at most 5% of a table’s weight each', () => {
    for (const t of LOOT_TABLES) {
      const total = t.entries.reduce((a, e) => a + e.weight, 0);
      for (const e of t.entries) {
        const isUnique = !!e.relicId || (e.baseId !== undefined && (UNIQUE_ITEM_BASES as readonly string[]).includes(e.baseId));
        if (isUnique) expect(e.weight / total, `${t.id}: ${e.relicId ?? e.baseId}`).toBeLessThanOrEqual(0.05);
      }
    }
  });
});

describe('affixes', () => {
  it('has ≥ 60 affixes incl. curses, unique ids, increasing tiers, sane ranges', () => {
    expect(AFFIXES.length).toBeGreaterThanOrEqual(60);
    expect(new Set(AFFIXES.map((a) => a.id)).size).toBe(AFFIXES.length);
    expect(AFFIXES.filter((a) => a.type === 'curse').length).toBeGreaterThanOrEqual(10);
    expect(AFFIXES.filter((a) => a.type === 'prefix').length).toBeGreaterThanOrEqual(25);
    expect(AFFIXES.filter((a) => a.type === 'suffix').length).toBeGreaterThanOrEqual(25);
    for (const a of AFFIXES) {
      expect(a.tiers.length, a.id).toBeGreaterThan(0);
      expect(a.tiers[0]?.minIlvl, a.id).toBe(1);
      a.tiers.forEach((t, i) => {
        expect(t.tier, a.id).toBe(i + 1);
        if (i > 0) expect(t.minIlvl, a.id).toBeGreaterThan(a.tiers[i - 1]?.minIlvl ?? 0);
        for (const m of t.mods) expect(m.min, `${a.id} t${t.tier}`).toBeLessThanOrEqual(m.max);
      });
      if (a.addsTag) expect(TAGS).toContain(a.addsTag);
      if (a.type === 'curse') for (const t of a.tiers) expect(t.mods.length, a.id).toBeGreaterThan(0);
    }
  });

  it('every affix can roll on at least one base', async () => {
    const { affixFits } = await import('../../sim/items/create');
    for (const a of AFFIXES) expect(ITEM_BASE_DEFS.some((b) => affixFits(a, b)), a.id).toBe(true);
  });

  it('percent stats with base 0 are never `increased` (that would multiply 0)', () => {
    const pctFromZero = ['damage', 'damageTaken', 'physDamage', 'spellPower', 'lifesteal', 'statusChance'];
    for (const a of AFFIXES) for (const t of a.tiers) for (const m of t.mods) if (pctFromZero.includes(m.target)) expect(m.kind, a.id).toBe('flat');
  });
});

describe('sets and synergies', () => {
  it('3 named sets with 2/3/4-piece bonuses; pieces point back to their set', () => {
    expect(SET_DEFS.map((s) => s.id).sort()).toEqual([...SETS].sort());
    for (const set of SET_DEFS) {
      expect(set.bonuses.map((b) => b.pieces)).toEqual([2, 3, 4]);
      expect(set.pieces.length).toBeGreaterThanOrEqual(4);
      for (const piece of set.pieces) expect(getItemBase(piece).set, piece).toBe(set.id);
      expect(getSet(set.id)).toBe(set);
    }
    for (const d of ITEM_BASE_DEFS) if (d.set) expect(getSet(d.set).pieces, d.id).toContain(d.id);
  });

  it('every tag has a synergy with increasing thresholds', () => {
    expect(SYNERGIES.map((s) => s.tag).sort()).toEqual([...TAGS].sort());
    for (const s of SYNERGIES) {
      expect(getSynergy(s.tag)).toBe(s);
      s.thresholds.forEach((t, i) => i > 0 && expect(t.count).toBeGreaterThan(s.thresholds[i - 1]?.count ?? 0));
    }
    expect(getSynergy('silver').thresholds[0]?.count).toBe(2);
    expect(getSynergy('blood').thresholds.map((t) => t.count)).toEqual([3, 5]);
    expect(getSynergy('blood').thresholds[1]?.bonus.rules).toContain('crits_cause_hemorrhage');
  });
});

describe('loot tables', () => {
  it('has every agreed id (rooms per dungeon, enemies, bosses, curios, generics)', () => {
    const ids = new Set(LOOT_TABLES.map((t) => t.id));
    expect(ids.size).toBe(LOOT_TABLES.length);
    for (const d of DUNGEONS) {
      for (const kind of ['combat', 'elite', 'boss', 'treasure', 'treasure_locked', 'curio', 'event', 'shrine', 'trap', 'merchant_stock']) {
        expect(ids.has(`${d}_${kind}`), `${d}_${kind}`).toBe(true);
      }
    }
    for (const id of ['enemy_minion', 'enemy_normal', 'enemy_elite', 'mimic', 'minor_trinkets', 'field_supplies', 'scrolls_any', 'valuables_any', 'gear_any']) expect(ids.has(id), id).toBe(true);
    for (const b of BOSSES) expect(ids.has(`boss_${b}`), b).toBe(true);
    for (const c of CURIOS) expect(ids.has(`curio_${c}`), c).toBe(true);
    expect(() => getLootTable('nope')).toThrow();
  });

  it('entries reference real bases, droppable kinds, sane counts', () => {
    for (const t of LOOT_TABLES) {
      expect(t.rolls[0], t.id).toBeLessThanOrEqual(t.rolls[1]);
      expect(t.entries.length, t.id).toBeGreaterThan(0);
      for (const e of t.entries) {
        expect(!!e.baseId !== !!e.kind, `${t.id}: one of baseId / kind`).toBe(true);
        expect(e.weight, t.id).toBeGreaterThan(0);
        if (e.baseId) {
          expect(getItemBase(e.baseId).kind, `${t.id}: ${e.baseId}`).not.toBe('pouch');
        }
        if (e.kind) {
          const depth = Math.max(3, e.minDepth ?? 1);
          expect(itemBasesOfKind(e.kind).some((b) => b.dropWeight > 0 && (b.minIlvl ?? 1) <= depth), `${t.id}: ${e.kind}`).toBe(true);
          expect(e.kind, t.id).not.toBe('pouch');
        }
        if (e.count) expect(e.count[0], t.id).toBeLessThanOrEqual(e.count[1]);
      }
    }
  });

  it('room and enemy helpers return registered ids', () => {
    for (const d of DUNGEONS) {
      for (const r of ROOM_TYPES) {
        const id = roomLootTable(d, r);
        if (id) expect(getLootTable(id).id).toBe(id);
      }
      expect(roomLootTable(d, 'treasure', { locked: true })).toBe(`${d}_treasure_locked`);
      expect(roomLootTable(d, 'rest')).toBeNull();
    }
    expect(enemyLootTable('minion')).toBe('enemy_minion');
    expect(enemyLootTable('elite', 'grave_knight')).toBe('enemy_elite');
    expect(enemyLootTable('boss', 'bone_warden')).toBe('boss_bone_warden');
    expect(enemyLootTable('normal', 'mimic')).toBe('mimic');
  });
});
