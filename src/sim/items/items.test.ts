import { describe, expect, it } from 'vitest';
import { seedRng } from '../../core/rng';
import { getAffix } from '../../data/affixes';
import { ITEM_BASES } from '../../data/ids';
import type { ItemBaseId } from '../../data/ids';
import { getItemBase, LOOT_TABLES } from '../../data/items';
import { emptyEquipment } from '../defaults';
import type { GenContext, ItemInstance, LootEntry } from '../types';
import {
  baseOf,
  canStack,
  carriedBonuses,
  createItem,
  describeItem,
  beltLantern,
  equipmentBonuses,
  equipmentSynergies,
  generateItem,
  itemArmor,
  itemBonus,
  itemName,
  itemSize,
  itemTags,
  itemValue,
  lootEntryActive,
  rollLoot,
} from '.';

const ctx = (seed = 1): GenContext => ({ rng: seedRng(seed), ids: { next: 1 } });
const json = (v: unknown): unknown => JSON.parse(JSON.stringify(v));

describe('createItem', () => {
  it('makes a common instance with deterministic ids, clamped stacks, charges and sockets', () => {
    const c = ctx();
    const a = createItem('bandage', c, { count: 99 });
    expect(a).toMatchObject({ id: 'i1', baseId: 'bandage', rarity: 'common', stack: 5, rotated: false, ilvl: 1, affixes: [] });
    expect(createItem('bandage', c, { count: 0 }).stack).toBe(1);
    expect(createItem('scroll_pyre', c).charges).toBe(2);
    expect(createItem('zweihander', c).sockets).toEqual([null, null]);
    expect(createItem('rusted_shortsword', c).sockets).toBeUndefined();
    expect(c.ids.next).toBe(6);
  });

  it('gives containers an empty inner grid owned by the item, with a private copy of the filter', () => {
    const c = ctx();
    const belt = createItem('leather_belt', c);
    expect(belt.contents).toMatchObject({ id: `item:${belt.id}`, w: 3, h: 1, mode: 'slots', items: [], owner: { itemId: belt.id, baseId: 'leather_belt' } });
    expect(belt.contents?.filter).toEqual(getItemBase('leather_belt').container?.filter);
    expect(belt.contents?.filter).not.toBe(getItemBase('leather_belt').container?.filter);
    expect(createItem('reliquary_pouch', c).contents).toMatchObject({ w: 2, h: 2 });
    expect(createItem('satchel', c).contents).toMatchObject({ w: 4, h: 3, mode: 'cells' });
    expect(json(belt)).toEqual(belt);
  });
});

describe('generateItem', () => {
  it('is deterministic for a seed', () => {
    const a = generateItem('longsword', ctx(7), { ilvl: 3, magicFind: 50 });
    const b = generateItem('longsword', ctx(7), { ilvl: 3, magicFind: 50 });
    expect(a).toEqual(b);
    const many = Array.from({ length: 40 }, (_, i) => JSON.stringify(generateItem('longsword', ctx(i), { ilvl: 3 })));
    expect(new Set(many).size).toBeGreaterThan(5);
  });

  it('rolls 1–2 affixes on magic, 3–4 on rare, 2 strong + 1 curse on cursed; one per group', () => {
    for (let seed = 1; seed < 200; seed++) {
      const magic = generateItem('iron_sallet', ctx(seed), { ilvl: 2, rarity: 'magic' });
      expect(magic.affixes.length).toBeGreaterThanOrEqual(1);
      expect(magic.affixes.length).toBeLessThanOrEqual(2);
      expect(magic.affixes.filter((a) => getAffix(a.affixId).type === 'prefix').length).toBeLessThanOrEqual(1);
      expect(magic.affixes.filter((a) => getAffix(a.affixId).type === 'suffix').length).toBeLessThanOrEqual(1);

      const rare = generateItem('longsword', ctx(seed), { ilvl: 4, rarity: 'rare' });
      expect(rare.affixes.length).toBeGreaterThanOrEqual(3);
      expect(rare.affixes.length).toBeLessThanOrEqual(4);
      expect(rare.affixes.filter((a) => getAffix(a.affixId).type === 'prefix').length).toBeLessThanOrEqual(2);
      expect(rare.affixes.filter((a) => getAffix(a.affixId).type === 'suffix').length).toBeLessThanOrEqual(2);
      expect(rare.name).toMatch(/^\S+ \S+$/);

      const cursed = generateItem('silver_ring', ctx(seed), { ilvl: 2, rarity: 'cursed' });
      expect(cursed.affixes.filter((a) => getAffix(a.affixId).type === 'curse')).toHaveLength(1);
      expect(cursed.affixes.filter((a) => getAffix(a.affixId).type !== 'curse')).toHaveLength(2);
      expect(cursed.name).toContain('Silver Ring');
      expect(itemName(cursed)).toBe(cursed.name);

      for (const it of [magic, rare, cursed]) {
        const groups = it.affixes.map((a) => getAffix(a.affixId).group);
        expect(new Set(groups).size).toBe(groups.length);
      }
    }
  });

  it('respects item level tiers and rolls values inside the tier ranges', () => {
    for (let seed = 1; seed < 150; seed++) {
      for (const ilvl of [1, 2, 4, 9]) {
        const it = generateItem('chainmail', ctx(seed * 10 + ilvl), { ilvl, rarity: 'rare' });
        for (const a of it.affixes) {
          const def = getAffix(a.affixId);
          const tier = def.tiers.find((t) => t.tier === a.tier);
          expect(tier, a.affixId).toBeDefined();
          expect(tier?.minIlvl).toBeLessThanOrEqual(ilvl);
          tier?.mods.forEach((m, i) => {
            expect(a.values[i]).toBeGreaterThanOrEqual(m.min);
            expect(a.values[i]).toBeLessThanOrEqual(m.max);
          });
        }
      }
    }
  });

  it('only rolls affixes that fit the base (no local armour on rings, no weapon affixes on boots)', () => {
    for (let seed = 1; seed < 300; seed++) {
      const ring = generateItem('iron_band', ctx(seed), { ilvl: 5, rarity: 'rare' });
      for (const a of ring.affixes) expect(getAffix(a.affixId).group.startsWith('local_')).toBe(false);
      const boots = generateItem('worn_boots', ctx(seed), { ilvl: 5, rarity: 'rare' });
      for (const a of boots.affixes) expect(['cruel', 'honed', 'serrated', 'swift']).not.toContain(a.affixId);
    }
  });

  it('turns a relic roll into the base unique, or rare when the base has none', () => {
    const relic = generateItem('longsword', ctx(3), { ilvl: 1, rarity: 'relic', relicId: 'aldrics_oath' });
    expect(relic).toMatchObject({ rarity: 'relic', relicId: 'aldrics_oath', affixes: [] });
    expect(itemName(relic)).toBe('Aldric’s Oath');
    expect(itemBonus(relic).skills).toContain('smite');
    expect(itemTags(relic)).toEqual(expect.arrayContaining(['holy', 'silver', 'iron']));
    // the zweihänder's only random unique (the Tollkeeper) needs ilvl 2; Pale Moonlight is exclusive
    const noRelic = generateItem('zweihander', ctx(3), { ilvl: 1, rarity: 'relic' });
    expect(noRelic.rarity).toBe('rare');
    // a relic with minIlvl 2 is not available at ilvl 1
    expect(generateItem('plate_cuirass', ctx(3), { ilvl: 1, rarity: 'relic' }).rarity).toBe('rare');
    expect(generateItem('plate_cuirass', ctx(3), { ilvl: 2, rarity: 'relic' }).relicId).toBe('ironheart_cuirass');
  });

  it('exclusive uniques never come from the random relic roll; a named relicId gives exactly that one', () => {
    for (let s = 1; s <= 60; s++) {
      const it = generateItem('zweihander', ctx(s), { ilvl: 9, rarity: 'relic' });
      expect(it.relicId).toBe('the_tollkeeper');
      expect(generateItem('morning_star', ctx(s), { ilvl: 9, rarity: 'relic' }).rarity).toBe('rare'); // only the exclusive Vael Scourge
    }
    const moon = generateItem('zweihander', ctx(4), { ilvl: 1, rarity: 'relic', relicId: 'pale_moonlight' });
    expect(moon).toMatchObject({ rarity: 'relic', relicId: 'pale_moonlight', affixes: [] });
    expect(itemName(moon)).toBe('Pale Moonlight');
    // a relicId of another base is ignored
    expect(generateItem('longsword', ctx(4), { ilvl: 3, rarity: 'relic', relicId: 'pale_moonlight' }).relicId).not.toBe('pale_moonlight');
  });

  it('keeps stackables and consumables common', () => {
    const it = generateItem('bandage', ctx(), { ilvl: 5, rarity: 'rare', count: 3 });
    expect(it).toMatchObject({ rarity: 'common', affixes: [], stack: 3 });
    expect(generateItem('satchel', ctx(), { ilvl: 5, rarity: 'rare' }).rarity).toBe('common');
  });

  it('magic find and item level raise the share of non-common items', () => {
    const share = (ilvl: number, magicFind: number): number => {
      let n = 0;
      for (let seed = 0; seed < 1500; seed++) if (generateItem('mace', ctx(seed), { ilvl, magicFind }).rarity !== 'common') n++;
      return n / 1500;
    };
    const base = share(1, 0);
    expect(base).toBeGreaterThan(0.2);
    expect(base).toBeLessThan(0.5);
    expect(share(1, 150)).toBeGreaterThan(base + 0.1);
    expect(share(6, 0)).toBeGreaterThan(base + 0.05);
  });
});

describe('queries', () => {
  it('itemSize swaps when rotated; baseOf finds the def', () => {
    const it = createItem('zweihander', ctx());
    expect(itemSize(it)).toEqual({ w: 2, h: 5 });
    expect(itemSize({ ...it, rotated: true })).toEqual({ w: 5, h: 2 });
    expect(baseOf(it).name).toBe('Zweihänder');
  });

  it('names magic items "Prefix Base of Suffix"', () => {
    const it: ItemInstance = { ...createItem('serrated_cleaver', ctx()), rarity: 'magic', affixes: [{ affixId: 'of_the_leech', tier: 1, values: [2] }] };
    expect(itemName(it)).toBe('Serrated Cleaver of the Leech');
    it.affixes.unshift({ affixId: 'cruel', tier: 1, values: [10] });
    expect(itemName(it)).toBe('Cruel Serrated Cleaver of the Leech');
  });

  it('collects tags from base, affixes and socketed runes', () => {
    const it: ItemInstance = {
      ...createItem('longsword', ctx()),
      rarity: 'magic',
      affixes: [{ affixId: 'silvered', tier: 1, values: [12] }],
      sockets: ['rune_flame'],
    };
    expect(itemTags(it)).toEqual(['silver', 'flame', 'iron']);
  });

  it('itemBonus: base implicit, weapon implicit tied to the weapon type, light, affixes, rune bonus', () => {
    const sword: ItemInstance = {
      ...createItem('longsword', ctx()),
      rarity: 'magic',
      affixes: [{ affixId: 'of_the_ox', tier: 2, values: [2] }],
      sockets: ['rune_blood'],
    };
    const mods = itemBonus(sword).modifiers ?? [];
    expect(mods).toContainEqual({ target: 'accuracy', kind: 'flat', value: 5, when: { weaponTypes: ['sword'] } });
    expect(mods).toContainEqual({ target: 'STR', kind: 'flat', value: 2 });
    expect(mods).toContainEqual({ target: 'lifesteal', kind: 'flat', value: 3 });
    expect(itemBonus(sword).skills).toBeUndefined();
    expect(itemBonus(createItem('lantern', ctx())).modifiers).toContainEqual({ target: 'lightBonus', kind: 'flat', value: 25 });
    expect(itemBonus(createItem('rusted_shortsword', ctx())).modifiers).toEqual([{ target: 'speed', kind: 'flat', value: 2 }]);
  });

  it('armour affixes are local on armour pieces and global elsewhere', () => {
    const plate: ItemInstance = {
      ...createItem('chainmail', ctx()),
      rarity: 'rare',
      affixes: [
        { affixId: 'iron_bound', tier: 1, values: [2] },
        { affixId: 'reinforced', tier: 1, values: [20] },
      ],
    };
    expect(itemArmor(plate)).toBe(12); // (8 + 2) × 1.2
    expect((itemBonus(plate).modifiers ?? []).some((m) => m.target === 'armor')).toBe(false);
    const ring: ItemInstance = { ...createItem('iron_band', ctx()), rarity: 'magic', affixes: [{ affixId: 'ironclad', tier: 1, values: [1] }] };
    expect(itemArmor(ring)).toBe(0);
    expect(itemBonus(ring).modifiers).toContainEqual({ target: 'armor', kind: 'flat', value: 1 });
    expect(itemArmor(createItem('kite_shield', ctx()))).toBe(6);
  });

  it('itemValue scales with rarity, affix tiers, stack, scroll charges and runes', () => {
    const c = ctx();
    const common = createItem('longsword', c);
    expect(itemValue(common)).toBe(40);
    const magic: ItemInstance = { ...common, rarity: 'magic', affixes: [{ affixId: 'cruel', tier: 2, values: [20] }] };
    expect(itemValue(magic)).toBe(Math.round(40 * 1.75 * 1.24));
    const rare: ItemInstance = { ...magic, rarity: 'rare' };
    expect(itemValue(rare)).toBeGreaterThan(itemValue(magic));
    expect(itemValue({ ...common, sockets: ['rune_flame'] })).toBe(40 + 80);
    expect(itemValue(createItem('gold_coins', c, { count: 37 }))).toBe(37);
    const scroll = createItem('scroll_pyre', c);
    const full = itemValue(scroll);
    expect(itemValue({ ...scroll, charges: 1 })).toBeLessThan(full);
    const relic = generateItem('longsword', c, { ilvl: 1, rarity: 'relic' });
    expect(itemValue(relic)).toBe(400);
  });

  it('charity items (contract-8) are worth 1 a unit, say so, and stack only with charity', () => {
    const c = ctx();
    const sword: ItemInstance = { ...createItem('rusted_shortsword', c), charity: true };
    expect(itemValue(sword)).toBe(1);
    expect(describeItem(sword).value).toBe(1);
    expect(describeItem(sword).lines.join(' ')).toMatch(/charity/);
    const rations = { ...createItem('ration', c, { count: 2 }), charity: true };
    expect(itemValue(rations)).toBe(2);
    expect(canStack(rations, createItem('ration', c))).toBe(false);
    expect(canStack(rations, { ...createItem('ration', c), charity: true })).toBe(true);
  });

  it('canStack: same stackable base, different instances, room in one of them', () => {
    const c = ctx();
    const a = createItem('bandage', c, { count: 2 });
    const b = createItem('bandage', c, { count: 5 });
    expect(canStack(a, b)).toBe(true);
    expect(canStack(a, a)).toBe(false);
    expect(canStack(b, { ...b, id: 'x' })).toBe(false);
    expect(canStack(createItem('longsword', c), createItem('longsword', c))).toBe(false);
    expect(canStack(a, createItem('ration', c))).toBe(false);
  });

  it('describeItem works for every base and generated rarity, and round-trips as JSON', () => {
    const c = ctx(5);
    for (const id of ITEM_BASES) {
      for (const rarity of ['common', 'magic', 'rare', 'cursed', 'relic'] as const) {
        const it = generateItem(id as ItemBaseId, c, { ilvl: 4, rarity });
        const view = describeItem(it);
        expect(view.name.length).toBeGreaterThan(0);
        expect(view.value).toBeGreaterThan(0);
        expect(json(it)).toEqual(it);
        if (baseOf(it).weapon && baseOf(it).weapon?.damage[1]) expect(view.lines[0]).toMatch(/damage/);
      }
    }
    expect(describeItem(createItem('torch_bundle', c)).lines).toContain('Use in a fight from the belt; between rooms from any bag');
    expect(describeItem(createItem('ration', c)).lines).toContain('Use between rooms from any bag');
    const idol = describeItem(createItem('cursed_idol', c));
    expect(idol.lines.join('\n')).toMatch(/stress per room/);
    expect(carriedBonuses([createItem('cursed_idol', c), createItem('ruby', c)])).toHaveLength(1);
  });
});

describe('equipment synergies and bonuses', () => {
  it('counts tags and set pieces and unlocks thresholds', () => {
    const c = ctx();
    const eq = emptyEquipment();
    eq.neck = createItem('silver_chain', c);
    eq.ring1 = createItem('silver_ring', c);
    eq.offHand = createItem('holy_censer', c);
    eq.medallion = createItem('medallion_of_saints', c);
    eq.ring2 = createItem('signet_ring', c);
    const syn = equipmentSynergies(eq);
    expect(syn.tagCounts.silver).toBe(3);
    expect(syn.tagCounts.holy).toBe(3);
    expect(syn.setCounts.pale_bishop).toBe(3);
    const ids = syn.active.map((a) => a.source.id);
    expect(ids).toEqual(expect.arrayContaining(['silver_2', 'holy_2', 'holy_3', 'pale_bishop_2', 'pale_bishop_3']));
    expect(ids).not.toContain('pale_bishop_4');
    eq.neck = createItem('rosary', c);
    expect(equipmentSynergies(eq).active.map((a) => a.source.id)).toContain('pale_bishop_4');
  });

  it('set pieces count distinct bases', () => {
    const c = ctx();
    const eq = emptyEquipment();
    eq.ring1 = createItem('signet_ring', c);
    eq.ring2 = createItem('signet_ring', c);
    expect(equipmentSynergies(eq).setCounts.pale_bishop).toBe(1);
  });

  it('equipmentBonuses lists implicit, affix, rune and relic parts with sources', () => {
    const c = ctx();
    const eq = emptyEquipment();
    eq.mainHand = { ...createItem('longsword', c), rarity: 'magic', affixes: [{ affixId: 'cruel', tier: 1, values: [10] }], sockets: ['rune_flame'] };
    eq.offHand = generateItem('lantern', c, { ilvl: 2, rarity: 'relic' });
    const parts = equipmentBonuses(eq);
    expect(parts.map((p) => p.source.kind)).toEqual(['item', 'affix', 'rune', 'item', 'item', 'item']);
    expect(parts[1]?.source).toMatchObject({ kind: 'affix', id: 'cruel' });
    expect(parts[4]?.bonus.rules).toContain('lantern_bearer');
    expect(parts[5]?.source.id).toBe('keystone:lantern_bearer');
  });

  it('a relic granting a keystone flag carries the whole keystone (rev-sim #134)', () => {
    const c = ctx();
    const psalter = generateItem('grimoire_catalyst', c, { ilvl: 2, rarity: 'relic' });
    expect(psalter.relicId).toBe('glass_psalter');
    const mods = itemBonus(psalter).modifiers ?? [];
    expect(mods.some((m) => m.target === 'damageTaken' && m.value > 0)).toBe(true);
    expect(mods.some((m) => m.target === 'maxHp' && m.value < 0)).toBe(true);
    const maw = generateItem('war_scythe', c, { ilvl: 2, rarity: 'relic' });
    expect(maw.relicId).toBe('ghoulmaw');
    expect(itemBonus(maw).triggers?.some((t) => t.on === 'kill' && t.effects.some((e) => e.kind === 'consumeCorpse'))).toBe(true);
    expect(itemBonus(maw).rules).toEqual(['ghoul_hunger']);
  });
});

describe('belt-hung lantern (GDD §5.1)', () => {
  it('counts as worn from the belt, not from bags, and never twice', () => {
    const c = ctx();
    const eq = emptyEquipment();
    eq.belt = createItem('leather_belt', c);
    const lantern = createItem('lantern', c);
    const light = (): number => equipmentBonuses(eq).flatMap((p) => p.bonus.modifiers ?? []).filter((m) => m.target === 'lightBonus').reduce((n, m) => n + m.value, 0);
    expect(light()).toBe(0);
    eq.belt.contents?.items.push({ x: 1, y: 0, item: lantern });
    expect(beltLantern(eq)).toBe(lantern);
    expect(light()).toBe(25);
    expect(equipmentBonuses(eq).find((p) => p.source.id === 'lantern')?.bonus.modifiers).toContainEqual({ target: 'searchPower', kind: 'flat', value: 10 });
    expect(equipmentSynergies(eq).tagCounts.iron).toBe(0);
    eq.belt.contents?.items.push({ x: 2, y: 0, item: createItem('lantern', c) });
    expect(light()).toBe(25);
    eq.offHand = createItem('lantern', c);
    expect(beltLantern(eq)).toBeNull();
    expect(light()).toBe(25);
    eq.offHand = createItem('torch', c);
    expect(light()).toBe(15 + 25);
  });

  it('gives only light and search power: no other affixes, rules, keystones, tags (rev-sim #159)', () => {
    const c = ctx();
    const eq = emptyEquipment();
    eq.belt = createItem('leather_belt', c);
    const scribe: ItemInstance = {
      ...createItem('lantern', c),
      rarity: 'rare',
      affixes: [
        { affixId: 'of_the_scribe', tier: 1, values: [1] },
        { affixId: 'lantern_lit', tier: 1, values: [4] },
        { affixId: 'of_the_owl', tier: 1, values: [1] },
      ],
    };
    eq.belt.contents?.items.push({ x: 0, y: 0, item: scribe });
    const mods = equipmentBonuses(eq).flatMap((p) => p.bonus.modifiers ?? []);
    expect(mods.map((m) => m.target).sort()).toEqual(['lightBonus', 'lightBonus', 'searchPower']);
    const relic = generateItem('lantern', c, { ilvl: 2, rarity: 'relic' });
    eq.belt.contents?.items.splice(0, 1, { x: 0, y: 0, item: relic });
    const parts = equipmentBonuses(eq);
    expect(parts.some((p) => p.source.id.startsWith('keystone:') || p.bonus.rules?.length || p.bonus.triggers?.length)).toBe(false);
    expect(parts.flatMap((p) => p.bonus.modifiers ?? []).every((m) => m.target === 'lightBonus' || m.target === 'searchPower')).toBe(true);
    // iron ×3 threshold is not reached through a belt lantern
    eq.mainHand = createItem('longsword', c);
    eq.head = createItem('iron_sallet', c);
    expect(equipmentSynergies(eq).tagCounts.iron).toBe(2);
    expect(equipmentSynergies(eq).active.some((a) => a.source.id === 'iron_3')).toBe(false);
  });
});

describe('rollLoot', () => {
  const opts = { depth: 1, light: 100, magicFind: 0, goldFind: 0 };

  it('is deterministic and advances ids', () => {
    const a = ctx(11);
    const b = ctx(11);
    expect(rollLoot('ossuary_elite', a, opts)).toEqual(rollLoot('ossuary_elite', b, opts));
    expect(a.ids.next).toBeGreaterThan(1);
  });

  it('every table rolls valid items at every depth', () => {
    for (const table of LOOT_TABLES) {
      for (const depth of [1, 2, 3, 6]) {
        const c = ctx(depth * 7);
        for (let i = 0; i < 6; i++) {
          for (const it of rollLoot(table.id, c, { ...opts, depth, light: 40 })) {
            const base = baseOf(it);
            expect(it.stack).toBeGreaterThanOrEqual(1);
            expect(it.stack).toBeLessThanOrEqual(base.maxStack);
            expect(base.minIlvl ?? 1, `${table.id}@${depth}: ${it.baseId}`).toBeLessThanOrEqual(depth);
            expect(base.kind).not.toBe('pouch');
            expect(it.ilvl).toBe(depth);
          }
        }
      }
    }
  });

  it('adds gold coins scaled by depth and gold find', () => {
    const gold = (depth: number, goldFind: number): number => {
      let total = 0;
      for (let seed = 0; seed < 200; seed++) {
        for (const it of rollLoot('ossuary_treasure', ctx(seed), { ...opts, depth, goldFind })) if (it.baseId === 'gold_coins') total += it.stack;
      }
      return total;
    };
    const g1 = gold(1, 0);
    expect(g1).toBeGreaterThan(200 * 20 * 0.9);
    expect(gold(3, 0)).toBeGreaterThan(g1 * 1.3);
    expect(gold(1, 100)).toBeGreaterThan(g1 * 1.7);
  });

  it('darkness improves rarity and adds a roll', () => {
    const stats = (light: number): { count: number; magicPlus: number } => {
      let count = 0;
      let magicPlus = 0;
      for (let seed = 0; seed < 400; seed++) {
        for (const it of rollLoot('crimson_cathedral_elite', ctx(seed), { ...opts, light })) {
          if (it.baseId === 'gold_coins') continue;
          count++;
          if (it.rarity !== 'common') magicPlus++;
        }
      }
      return { count, magicPlus };
    };
    const bright = stats(100);
    const dark = stats(0);
    expect(dark.count).toBeGreaterThan(bright.count);
    expect(dark.magicPlus / dark.count).toBeGreaterThan(bright.magicPlus / bright.count);
  });
});

describe('uniques in loot', () => {
  const opts = { depth: 1, light: 100, magicFind: 0, goldFind: 0 };
  const find = (table: string, o: typeof opts & { seed?: number }, pred: (i: ItemInstance) => boolean, tries = 400): ItemInstance | undefined => {
    for (let s = 0; s < tries; s++) {
      const hit = rollLoot(table, ctx(s), o).find(pred);
      if (hit) return hit;
    }
    return undefined;
  };

  it('a relicId entry drops exactly that unique, on its base, with no affixes', () => {
    const veil = find('boss_red_bride', opts, (i) => i.relicId === 'the_red_brides_veil');
    expect(veil).toMatchObject({ baseId: 'leather_hood', rarity: 'relic', affixes: [] });
    expect(describeItem(veil!).lore).toMatch(/death/);
    expect(describeItem(veil!).unique).toBe(true);
  });

  it('entry gates: maxDepth, lightBands, the relic minIlvl and the seed secret', () => {
    const take: LootEntry = { baseId: 'rusted_shortsword', relicId: 'take_this', weight: 1, maxDepth: 1 };
    expect(lootEntryActive(take, 1, 'radiant')).toBe(true);
    expect(lootEntryActive(take, 2, 'radiant')).toBe(false);
    const moon: LootEntry = { baseId: 'zweihander', relicId: 'pale_moonlight', weight: 1, lightBands: ['pitch_black'] };
    expect(lootEntryActive(moon, 3, 'pitch_black')).toBe(true);
    expect(lootEntryActive(moon, 3, 'dark')).toBe(false);
    expect(lootEntryActive(moon, 2, 'pitch_black'), 'Pale Moonlight has minIlvl 3').toBe(false);
    expect(lootEntryActive({ baseId: 'longsword', relicId: 'pale_moonlight', weight: 1 }, 5, 'dim'), 'relic on another base').toBe(false);
    const secret: LootEntry = { baseId: 'grey_cartridge', weight: 1, secret: { mod: 7, rem: 3 } };
    expect(lootEntryActive(secret, 1, 'dim')).toBe(false);
    expect(lootEntryActive(secret, 1, 'dim', 10)).toBe(true);
    expect(lootEntryActive(secret, 1, 'dim', 11)).toBe(false);
    expect(lootEntryActive(secret, 1, 'dim', -4)).toBe(true);
  });

  it('the grey cartridge shows up only in secret seeds; Pale Moonlight only in pitch-black deep hoards', () => {
    const cart = (seed?: number) => find('curio_bookshelf', { ...opts, ...(seed === undefined ? {} : { seed }) }, (i) => i.baseId === 'grey_cartridge', 300);
    expect(cart()).toBeUndefined();
    expect(cart(4)).toBeUndefined();
    expect(cart(3)).toBeDefined();
    const moon = (depth: number, light: number) => find('ossuary_boss', { ...opts, depth, light }, (i) => i.relicId === 'pale_moonlight', 300);
    expect(moon(3, 100)).toBeUndefined();
    expect(moon(2, 0)).toBeUndefined();
    expect(moon(3, 0)).toBeDefined();
  });

  it('a desecrated shrine can give up the Stolen Halo', () => {
    expect(find('shrine_desecrated', opts, (i) => i.relicId === 'the_stolen_halo')).toBeDefined();
  });
});

