/**
 * sim/stats against the REAL sim/items and sim/inventory: equipment bonuses and synergies, per-part armour with
 * itemArmor (local affixes), unusable hands, carried items, relic keystones, tree changes with prepared scrolls,
 * and createHero's kit placement.
 */
import { describe, expect, it } from 'vitest';
import { seedRng } from '../../core/rng';
import { BODY_PARTS, ORIGINS, TREE_START_NODES } from '../../data/ids';
import type { EquipSlot, ItemBaseId } from '../../data/ids';
import { getOrigin } from '../../data/origins';
import { severLimb, validateBody } from '../body';
import { blankHero } from '../defaults';
import { carriedItems } from '../inventory';
import { createItem, equipmentSynergies, itemArmor } from '../items';
import type { GenContext, Hero, ItemInstance } from '../types';
import {
  allocateNode,
  canRefund,
  collectModifiers,
  computeStats,
  createHero,
  effectiveEquipment,
  pathToNode,
  refundNode,
  sealedScrollSlots,
  syncScrollSlotCount,
} from './index';

const gen = (): GenContext => ({ rng: seedRng(1), ids: { next: 1 } });
const ctx = gen();
const item = (baseId: ItemBaseId, patch: Partial<ItemInstance> = {}): ItemInstance => ({ ...createItem(baseId, ctx), ...patch });
const relic = (baseId: ItemBaseId, relicId: string): ItemInstance => item(baseId, { rarity: 'relic', relicId });

function equipped(slots: Partial<Record<EquipSlot, ItemInstance | ItemBaseId>>, origin: Hero['origin'] = 'templar'): Hero {
  const h = blankHero({ origin });
  for (const [slot, it] of Object.entries(slots) as [EquipSlot, ItemInstance | ItemBaseId][]) {
    h.inventory.equipment[slot] = typeof it === 'string' ? item(it) : it;
  }
  return h;
}

describe('computeStats with real equipment', () => {
  it('adds item bonuses and tag synergies; weapon accuracy is conditional on its weapon type', () => {
    const h = equipped({ mainHand: 'longsword', offHand: 'kite_shield', chest: 'chainmail', head: 'iron_sallet' });
    const s = computeStats(h);
    const syn = equipmentSynergies(h.inventory.equipment);
    expect(s.tagCounts).toEqual(syn.tagCounts);
    expect(s.tagCounts.iron).toBeGreaterThanOrEqual(2);
    expect(s.stats.speed).toBeLessThan(100); // shield and mail slow you down
    const swordAcc = s.conditional.find((m) => m.target === 'accuracy' && m.when?.weaponTypes?.includes('sword'));
    expect(swordAcc?.value).toBe(5);
  });

  it('per-part armour = itemArmor × coverage, plus the global armour stat', () => {
    const helm = item('iron_sallet');
    const s = computeStats(equipped({ head: helm }));
    expect(s.armorByPart.head).toBe(itemArmor(helm));
    expect(s.armorByPart.head).toBeGreaterThan(0);
    for (const p of BODY_PARTS) if (p !== 'head') expect(s.armorByPart[p]).toBe(0);
  });

  it('a locally reinforced helmet raises head armour only (local affixes are not global armour)', () => {
    const plain = computeStats(equipped({ head: 'iron_sallet', chest: 'chainmail' }));
    const reinforced = item('iron_sallet', {
      rarity: 'magic',
      affixes: [
        { affixId: 'reinforced', tier: 3, values: [60] },
        { affixId: 'iron_bound', tier: 3, values: [4] },
      ],
    });
    const s = computeStats(equipped({ head: reinforced, chest: 'chainmail' }));
    expect(itemArmor(reinforced)).toBe(Math.round((5 + 4) * 1.6));
    expect(s.armorByPart.head).toBe(14);
    expect(s.armorByPart.head).toBeGreaterThan(plain.armorByPart.head);
    for (const p of BODY_PARTS) if (p !== 'head') expect(s.armorByPart[p]).toBe(plain.armorByPart[p]);
    expect(s.stats.armor).toBe(0);
  });

  it('global armour (ring/belt affix) adds to every part', () => {
    const ring = item('iron_band', { rarity: 'magic', affixes: [{ affixId: 'ironclad', tier: 1, values: [1] }] });
    const s = computeStats(equipped({ head: 'iron_sallet', ring1: ring }));
    expect(s.stats.armor).toBe(1);
    for (const p of BODY_PARTS) expect(s.armorByPart[p]).toBe((p === 'head' ? 5 : 0) + 1);
  });

  it('ignores items held by unusable hands', () => {
    const h = equipped({ mainHand: 'longsword', offHand: 'kite_shield' });
    expect(computeStats(h).armorByPart.armL).toBeGreaterThan(0);
    expect(computeStats(h).stats.speed).toBe(97);
    severLimb(h.body, 'armL', gen());
    const s = computeStats(h);
    expect(s.armorByPart.armL).toBe(0); // the shield arm is gone, and the shield's armour with it
    expect(s.stats.speed).toBe(100); // the shield's −3 speed is gone too
    expect(effectiveEquipment(h).offHand).toBeNull();
    expect(effectiveEquipment(h).mainHand?.baseId).toBe('longsword');
  });

  it('a two-hander needs both arms with a full grip', () => {
    const h = equipped({ mainHand: 'zweihander' });
    expect(effectiveEquipment(h).mainHand?.baseId).toBe('zweihander');
    severLimb(h.body, 'armL', gen());
    expect(effectiveEquipment(h).mainHand).toBeNull();
    h.body.prosthetics.armL = 'hook_hand';
    expect(effectiveEquipment(h).mainHand).toBeNull();
    h.body.prosthetics.armL = 'clockwork_arm';
    expect(effectiveEquipment(h).mainHand?.baseId).toBe('zweihander');
  });

  it('applies carried bonuses (cursed idol)', () => {
    const h = blankHero();
    h.inventory.pockets.items.push({ x: 0, y: 0, item: item('cursed_idol') });
    const s = computeStats(h);
    expect(s.stats.stressResist).toBe(-10);
    expect(s.rules).toContain('stress_while_carried');
    expect(collectModifiers(h).some((m) => m.source.kind === 'carried')).toBe(true);
  });
});

describe('relic keystones', () => {
  it('a relic keystone does not stack with the allocated keystone node', () => {
    const h = equipped({ offHand: relic('grimoire_catalyst', 'glass_psalter') });
    const s = computeStats(h);
    expect(s.rules).toContain('glass_cannon');
    expect(s.stats.damageTaken).toBe(40);
    h.tree.allocated.push('glass_cannon');
    const both = computeStats(h);
    expect(both.stats.damageTaken).toBe(40);
    expect(both.stats.damage).toBe(40);
    expect(both.breakdown.some((m) => m.source.id === 'keystone:glass_cannon')).toBe(false);
  });

  it('two copies of a keystone relic count the keystone once', () => {
    const one = computeStats(equipped({ ring1: relic('blood_ruby_ring', 'vicars_covenant') }));
    const two = computeStats(equipped({ ring1: relic('blood_ruby_ring', 'vicars_covenant'), ring2: relic('blood_ruby_ring', 'vicars_covenant') }));
    expect(two.rules.filter((r) => r === 'blood_magic')).toHaveLength(1);
    expect(two.breakdown.filter((m) => m.source.id === 'keystone:blood_magic' && m.target === 'spellPower')).toHaveLength(1);
    // the second ring adds only its own relic bonus (+25 spell power), not the keystone's +10 again
    expect(two.stats.spellPower - one.stats.spellPower).toBe(25);
  });
});

describe('tree changes with prepared scrolls (sealed slots, #476)', () => {
  it('a refund that lowers scrollSlots keeps every prepared scroll in place; the excess slot is sealed', () => {
    const h = blankHero({ origin: 'occultist' });
    h.skillPoints = 20;
    for (const id of pathToNode(h, 'the_black_library')) expect(allocateNode(h, id).ok).toBe(true);
    const n = h.inventory.scrolls.length;
    expect(n).toBe(computeStats(h).stats.scrollSlots);
    h.inventory.scrolls = Array.from({ length: n }, (_, i) => item('scroll_pyre', { id: `s${i}` }));
    expect(canRefund(h, 'the_black_library').ok).toBe(true);
    expect(refundNode(h, 'the_black_library').ok).toBe(true);
    const slots = computeStats(h).stats.scrollSlots;
    expect(slots).toBe(n - 1);
    expect(h.inventory.scrolls.map((x) => x?.id)).toEqual(Array.from({ length: n }, (_, i) => `s${i}`));
    expect(sealedScrollSlots(h, slots)).toEqual([n - 1]);
    // the stat recovers: the seal lifts, nothing moved
    expect(allocateNode(h, 'the_black_library').ok).toBe(true);
    expect(sealedScrollSlots(h, computeStats(h).stats.scrollSlots)).toEqual([]);
    expect(h.inventory.scrolls).toHaveLength(n);
  });

  it('trims only EMPTY excess slots and never moves an occupied one', () => {
    const h = blankHero({ origin: 'templar' });
    h.inventory.scrolls = [null, item('scroll_pyre', { id: 'a' }), null, item('scroll_pyre', { id: 'b' }), null];
    syncScrollSlotCount(h, 2);
    expect(h.inventory.scrolls.map((x) => x?.id ?? null)).toEqual([null, 'a', null, 'b']); // b keeps index 3
    syncScrollSlotCount(h, 6);
    expect(h.inventory.scrolls.map((x) => x?.id ?? null)).toEqual([null, 'a', null, 'b', null, null]);
    syncScrollSlotCount(h, 0);
    expect(h.inventory.scrolls.map((x) => x?.id ?? null)).toEqual([null, 'a', null, 'b']);
    expect(sealedScrollSlots(h, 0)).toEqual([0, 1, 2, 3]);
    h.inventory.scrolls[3] = null; // unprepared by hand
    syncScrollSlotCount(h, 1);
    expect(h.inventory.scrolls.map((x) => x?.id ?? null)).toEqual([null, 'a']);
  });

  it('[null, null, C] at stat 1 stays as is; recovery to 3 unseals C in place', () => {
    const h = blankHero({ origin: 'templar' });
    h.inventory.scrolls = [null, null, item('scroll_pyre', { id: 'C' })];
    syncScrollSlotCount(h, 1);
    expect(h.inventory.scrolls.map((x) => x?.id ?? null)).toEqual([null, null, 'C']);
    expect(sealedScrollSlots(h, 1)).toEqual([1, 2]);
    // an unrelated allocation while C is sealed succeeds and moves nothing
    h.skillPoints = 1;
    expect(allocateNode(h, 'ring_0').ok).toBe(true);
    expect(h.inventory.scrolls.map((x) => x?.id ?? null)).toEqual([null, null, 'C']);
    syncScrollSlotCount(h, 3);
    expect(h.inventory.scrolls.map((x) => x?.id ?? null)).toEqual([null, null, 'C']);
    expect(sealedScrollSlots(h, 3)).toEqual([]);
  });

  it('allocations with prepared scrolls in buffed slots never move them', () => {
    const boon = { buffs: [{ id: 'b', name: 'Boon', positive: true, bonus: { modifiers: [{ target: 'scrollSlots' as const, kind: 'flat' as const, value: 1 }] } }] };
    const h = blankHero({ origin: 'templar' });
    h.skillPoints = 3;
    h.inventory.scrolls = [item('scroll_pyre', { id: 's1' }), item('scroll_pyre', { id: 's2' })];
    expect(allocateNode(h, 'ring_0').ok).toBe(true); // village stats: 1 slot, the 2nd is sealed, not moved
    expect(h.inventory.scrolls.map((x) => x?.id)).toEqual(['s1', 's2']);
    expect(allocateNode(h, 'ring_1', boon).ok).toBe(true);
    expect(sealedScrollSlots(h, computeStats(h, boon).stats.scrollSlots)).toEqual([]);
    expect(canRefund(h, 'ring_1', boon).ok).toBe(true);
  });
});

describe('createHero (real kits)', () => {
  it('creates a full level-1 hero for every origin with the whole kit', () => {
    for (const origin of ORIGINS) {
      const c: GenContext = { rng: seedRng(7), ids: { next: 1 } };
      const h = createHero({ name: '  Ash ', origin }, c);
      expect(h.name).toBe('Ash');
      expect(h.level).toBe(1);
      expect(h.skillPoints).toBe(0);
      expect(h.tree.allocated).toEqual([TREE_START_NODES[origin]]);
      const s = computeStats(h);
      expect(h.essence).toBe(s.stats.maxEssence);
      let hp = 0;
      for (const p of BODY_PARTS) hp += h.body.parts[p].hp;
      expect(hp).toBe(s.stats.maxHp);
      expect(validateBody(h.body)).toEqual([]);
      expect(h.tactics.length).toBe(getOrigin(origin).tactics.length);
      expect(h.inventory.scrolls.length).toBe(s.stats.scrollSlots);
      expect(h.inventory.equipment.pouch?.baseId).toBe('reliquary_pouch');
      const units = (baseId: ItemBaseId) => carriedItems(h).filter((i) => i.baseId === baseId).reduce((n, i) => n + i.stack, 0);
      for (const k of getOrigin(origin).kit) expect(units(k.baseId), `${origin} ${k.baseId}`).toBe(k.count ?? 1);
      expect(JSON.parse(JSON.stringify(h))).toEqual(h);
      expect(createHero({ name: 'Ash', origin }, { rng: seedRng(7), ids: { next: 1 } })).toEqual(h);
    }
  });

  it('equips the templar kit, prepares the occultist scrolls, packs the gravedigger lantern', () => {
    const t = createHero({ name: 'T', origin: 'templar' }, gen());
    expect(t.inventory.equipment.mainHand?.baseId).toBe('longsword');
    expect(t.inventory.equipment.offHand?.baseId).toBe('kite_shield');
    expect(t.inventory.equipment.chest?.baseId).toBe('chainmail');
    expect(t.inventory.equipment.head?.baseId).toBe('iron_sallet');
    expect(t.inventory.equipment.belt?.baseId).toBe('leather_belt');
    expect(computeStats(t).armorByPart.torso).toBeGreaterThan(0);
    const o = createHero({ name: 'O', origin: 'occultist' }, gen());
    expect(o.inventory.scrolls.map((x) => x?.baseId)).toEqual(['scroll_ember_volley', 'scroll_rite_of_mending']);
    const g = createHero({ name: 'G', origin: 'gravedigger' }, gen());
    expect(g.inventory.equipment.mainHand?.baseId).toBe('gravedigger_shovel');
    expect(g.inventory.equipment.offHand).toBeNull();
    expect(carriedItems(g).some((i) => i.baseId === 'lantern')).toBe(true);
  });
});
