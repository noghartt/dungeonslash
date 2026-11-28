/**
 * sim/stats against small fakes of sim/items and sim/inventory (the real ones are sim-items'). Covers the
 * equipment inputs of computeStats (bonuses, synergies, coverage armour, unusable hands, carried items) and
 * createHero's kit handling.
 */
import { describe, expect, it, vi } from 'vitest';
import { seedRng } from '../../core/rng';
import { ORIGINS, TREE_START_NODES } from '../../data/ids';
import type { EquipSlot, ItemBaseId } from '../../data/ids';
import { getOrigin } from '../../data/origins';
import { severLimb, validateBody } from '../body';
import { blankHero } from '../defaults';
import type { Bonus, Equipment, GenContext, Hero, ItemInstance } from '../types';

const fakes = vi.hoisted(() => {
  type Def = {
    name: string;
    kind: string;
    slots?: string[];
    hands?: 1 | 2;
    armor?: { armor: number; covers: Record<string, number> };
    bonus?: Bonus;
    carriedBonus?: Bonus;
    requirements?: Record<string, number>;
    keystone?: string;
  };
  const defs: Record<string, Def> = {
    longsword: { name: 'Longsword', kind: 'weapon', slots: ['mainHand'], hands: 1, bonus: { modifiers: [{ target: 'accuracy', kind: 'flat', value: 5 }] } },
    zweihander: { name: 'Zweihander', kind: 'weapon', slots: ['mainHand'], hands: 2, bonus: { modifiers: [{ target: 'critChance', kind: 'flat', value: 7 }] }, requirements: { STR: 16 } },
    kite_shield: { name: 'Kite Shield', kind: 'offhand', slots: ['offHand'], bonus: { modifiers: [{ target: 'dodge', kind: 'flat', value: 4 }] } },
    chainmail: { name: 'Chainmail', kind: 'armor', slots: ['chest'], armor: { armor: 8, covers: { torso: 1, armL: 0.5, armR: 0.5 } } },
    iron_sallet: { name: 'Iron Sallet', kind: 'armor', slots: ['head'], armor: { armor: 5, covers: { head: 1 } }, bonus: { modifiers: [{ target: 'armor', kind: 'increased', value: 20 }] } },
    leather_belt: { name: 'Leather Belt', kind: 'belt', slots: ['belt'] },
    rope_belt: { name: 'Rope Belt', kind: 'belt', slots: ['belt'] },
    satchel: { name: 'Satchel', kind: 'backpack', slots: ['backpack'] },
    reliquary_pouch: { name: 'Reliquary Pouch', kind: 'pouch', slots: ['pouch'] },
    signet_ring: { name: "Vicar's Covenant", kind: 'jewelry', slots: ['ring1', 'ring2'], keystone: 'glass_cannon' },
    bone_crown: { name: 'Glass Psalter', kind: 'armor', slots: ['head'], keystone: 'glass_cannon' },
    cursed_idol: { name: 'Cursed Idol', kind: 'valuable', carriedBonus: { modifiers: [{ target: 'stressResist', kind: 'flat', value: -10 }] } },
  };
  const def = (baseId: string): Def => {
    if (defs[baseId]) return defs[baseId] as Def;
    if (baseId.startsWith('scroll_')) return { name: baseId, kind: 'scroll' };
    const offhands = ['flintlock_pistol', 'grimoire_catalyst', 'lantern'];
    const mains = ['serrated_cleaver', 'ritual_dagger', 'gravedigger_shovel'];
    const chests = ['hunter_coat', 'occult_vestments', 'leather_jerkin'];
    if (offhands.includes(baseId)) return { name: baseId, kind: 'offhand', slots: ['offHand'] };
    if (mains.includes(baseId)) return { name: baseId, kind: 'weapon', slots: ['mainHand'], hands: baseId === 'gravedigger_shovel' ? 2 : 1 };
    if (chests.includes(baseId)) return { name: baseId, kind: 'armor', slots: ['chest'], armor: { armor: 3, covers: { torso: 1 } } };
    return { name: baseId, kind: 'consumable' };
  };
  return { def, stowed: [] as string[] };
});

vi.mock('../items', () => ({
  baseOf: (item: ItemInstance) => {
    const d = fakes.def(item.baseId);
    return {
      id: item.baseId,
      name: d.name,
      kind: d.kind,
      slots: d.slots,
      weapon: d.hands ? { type: 'sword', hands: d.hands, damage: [1, 2], damageType: 'slash', sockets: 0 } : undefined,
      armor: d.armor,
      bonus: d.bonus,
      carriedBonus: d.carriedBonus,
      requirements: d.requirements,
    };
  },
  createItem: (baseId: string, ctx: GenContext, opts?: { count?: number }) => ({
    id: `i${ctx.ids.next++}`,
    baseId,
    ilvl: 1,
    rarity: 'common',
    affixes: [],
    stack: opts?.count ?? 1,
    rotated: false,
  }),
  equipmentBonuses: (eq: Equipment) => {
    const out: { source: { kind: 'item'; id: string; label: string }; bonus: Bonus }[] = [];
    for (const item of Object.values(eq)) {
      if (!item) continue;
      const d = fakes.def(item.baseId);
      if (d.bonus) out.push({ source: { kind: 'item', id: item.id, label: d.name }, bonus: d.bonus });
      if (d.keystone) {
        out.push({
          source: { kind: 'item', id: `keystone:${d.keystone}`, label: d.name },
          bonus: { rules: [d.keystone], modifiers: [{ target: 'damage', kind: 'more', value: 40 }, { target: 'damageTaken', kind: 'flat', value: 40 }] } as Bonus,
        });
      }
    }
    return out;
  },
  equipmentSynergies: (eq: Equipment) => {
    const n = Object.values(eq).filter(Boolean).length;
    return {
      tagCounts: { iron: n },
      setCounts: {},
      active: n >= 3 ? [{ source: { kind: 'synergy', id: 'iron', label: 'Iron ×3' }, description: 'iron', bonus: { modifiers: [{ target: 'injuryResist', kind: 'flat', value: 3 }] } }] : [],
    };
  },
}));

vi.mock('../inventory', () => ({
  carriedItems: (hero: Hero) => [
    ...Object.values(hero.inventory.equipment).filter((i): i is ItemInstance => !!i),
    ...hero.inventory.pockets.items.map((p) => p.item),
    ...hero.inventory.scrolls.filter((i): i is ItemInstance => !!i),
  ],
  canEquip: (hero: Hero, item: ItemInstance, slot: EquipSlot) => {
    const d = fakes.def(item.baseId);
    if (!(d.slots ?? []).includes(slot)) return { ok: false, reason: 'wrong_slot' };
    if (slot === 'offHand') {
      const main = hero.inventory.equipment.mainHand;
      if (main && fakes.def(main.baseId).hands === 2) return { ok: false, reason: 'two_handed' };
    }
    return { ok: true, value: undefined };
  },
  stow: (hero: Hero, item: ItemInstance) => {
    fakes.stowed.push(item.baseId);
    hero.inventory.pockets.items.push({ x: hero.inventory.pockets.items.length, y: 0, item });
    return { ok: true, value: { kind: 'grid', gridId: 'pockets', x: 0, y: 0 } };
  },
}));

// Import after the mocks.
const { computeStats, createHero, collectModifiers, pathToNode, allocateNode, canRefund, refundNode } = await import('./index');

const item = (baseId: ItemBaseId, id: string = baseId): ItemInstance => ({ id, baseId, ilvl: 1, rarity: 'common', affixes: [], stack: 1, rotated: false });

function equipped(slots: Partial<Record<EquipSlot, ItemBaseId>>): Hero {
  const h = blankHero();
  for (const [slot, base] of Object.entries(slots) as [EquipSlot, ItemBaseId][]) h.inventory.equipment[slot] = item(base);
  return h;
}

describe('computeStats with equipment', () => {
  it('adds item bonuses and synergies', () => {
    const s = computeStats(equipped({ mainHand: 'longsword', offHand: 'kite_shield', chest: 'chainmail' }));
    expect(s.stats.accuracy).toBe(5);
    expect(s.stats.dodge).toBe(9);
    expect(s.stats.injuryResist).toBe(8);
    expect(s.tagCounts.iron).toBe(3);
    expect(s.tagCounts.blood).toBe(0);
    expect(s.breakdown.some((m) => m.source.kind === 'synergy')).toBe(true);
  });

  it('computes per-part armour from coverage, scaled by the armour stat', () => {
    const s = computeStats(equipped({ chest: 'chainmail', head: 'iron_sallet' }));
    expect(s.armorByPart).toEqual({ head: 6, torso: 10, armL: 5, armR: 5, legL: 0, legR: 0 });
    expect(s.stats.armor).toBe(0);
  });

  it('ignores items held by unusable hands', () => {
    const h = equipped({ mainHand: 'longsword', offHand: 'kite_shield' });
    severLimb(h.body, 'armR', { rng: seedRng(1), ids: { next: 1 } });
    const s = computeStats(h);
    expect(s.stats.accuracy).toBe(-10); // severed arm penalty, and the sword's +5 is gone
    expect(s.stats.dodge).toBe(9);
    const two = equipped({ mainHand: 'zweihander' });
    expect(computeStats(two).stats.critChance).toBe(12);
    two.body.prosthetics = {};
    severLimb(two.body, 'armL', { rng: seedRng(1), ids: { next: 1 } });
    expect(computeStats(two).stats.critChance).toBe(5);
  });

  it('a relic keystone does not stack with the allocated keystone node', () => {
    const relic = equipped({ head: 'bone_crown' });
    expect(computeStats(relic).stats.damage).toBe(40);
    relic.tree.allocated.push('glass_cannon');
    expect(computeStats(relic).stats.damage).toBe(40);
    expect(computeStats(relic).stats.damageTaken).toBe(40);
    expect(computeStats(relic).breakdown.some((m) => m.source.id === 'keystone:glass_cannon')).toBe(false);
  });

  it('two relics with the same keystone count once', () => {
    const h = equipped({ ring1: 'signet_ring', ring2: 'signet_ring', head: 'bone_crown' });
    const s = computeStats(h);
    expect(s.stats.damage).toBe(40);
    expect(s.stats.damageTaken).toBe(40);
    expect(s.breakdown.filter((m) => m.source.id === 'keystone:glass_cannon' && m.target === 'damage')).toHaveLength(1);
  });

  it('applies carried bonuses', () => {
    const h = blankHero();
    h.inventory.pockets.items.push({ x: 0, y: 0, item: item('cursed_idol') });
    expect(computeStats(h).stats.stressResist).toBe(-10);
    expect(collectModifiers(h).some((m) => m.source.kind === 'carried')).toBe(true);
  });
});

describe('tree changes with prepared scrolls', () => {
  it('refusing a refund that would drop a prepared scroll leaves the hero untouched', () => {
    const h = blankHero({ origin: 'occultist' });
    h.skillPoints = 20;
    for (const id of pathToNode(h, 'the_black_library')) expect(allocateNode(h, id).ok).toBe(true);
    const n = h.inventory.scrolls.length;
    expect(n).toBe(computeStats(h).stats.scrollSlots);
    h.inventory.scrolls = Array.from({ length: n }, (_, i) => item('scroll_pyre', `s${i}`));
    const before = structuredClone(h);
    expect(canRefund(h, 'the_black_library')).toMatchObject({ ok: false, reason: 'no_space' });
    expect(refundNode(h, 'the_black_library')).toMatchObject({ ok: false, reason: 'no_space' });
    expect(h).toEqual(before);
    // With one slot free, the refund drops the empty slot and keeps the scroll.
    h.inventory.scrolls[0] = null;
    expect(refundNode(h, 'the_black_library').ok).toBe(true);
    expect(h.inventory.scrolls.map((s) => s?.id)).toEqual(Array.from({ length: n - 1 }, (_, i) => `s${i + 1}`));
  });
});

describe('tree changes during a run', () => {
  it('a buffed scroll slot does not block unrelated allocations when the run context is passed', () => {
    const boon = { buffs: [{ id: 'b', name: 'Boon', positive: true, bonus: { modifiers: [{ target: 'scrollSlots' as const, kind: 'flat' as const, value: 1 }] } }] };
    const h = blankHero({ origin: 'templar' });
    h.skillPoints = 3;
    h.inventory.scrolls = [item('scroll_pyre', 's1'), item('scroll_pyre', 's2')];
    const before = structuredClone(h);
    expect(allocateNode(h, 'ring_0')).toMatchObject({ ok: false, reason: 'no_space' }); // village stats: 1 slot
    expect(h).toEqual(before);
    expect(allocateNode(h, 'ring_0', boon).ok).toBe(true);
    expect(h.inventory.scrolls.map((x) => x?.id)).toEqual(['s1', 's2']);
    expect(canRefund(h, 'ring_0', boon).ok).toBe(true);
  });
});

describe('createHero', () => {
  it('creates a full level-1 hero for every origin', () => {
    for (const origin of ORIGINS) {
      const ctx: GenContext = { rng: seedRng(7), ids: { next: 1 } };
      const h = createHero({ name: '  Ash ', origin }, ctx);
      expect(h.name).toBe('Ash');
      expect(h.origin).toBe(origin);
      expect(h.level).toBe(1);
      expect(h.skillPoints).toBe(0);
      expect(h.tree.allocated).toEqual([TREE_START_NODES[origin]]);
      const s = computeStats(h);
      expect(h.essence).toBe(s.stats.maxEssence);
      let hp = 0;
      for (const p of Object.values(h.body.parts)) hp += p.hp;
      expect(hp).toBe(s.stats.maxHp);
      expect(validateBody(h.body)).toEqual([]);
      expect(h.tactics.length).toBe(getOrigin(origin).tactics.length);
      expect(new Set(h.tactics.map((t) => t.id)).size).toBe(h.tactics.length);
      expect(h.inventory.scrolls.length).toBe(s.stats.scrollSlots);
      // Every kit item is somewhere.
      const placed = [
        ...Object.values(h.inventory.equipment).filter(Boolean),
        ...h.inventory.pockets.items.map((p) => p.item),
        ...h.inventory.scrolls.filter(Boolean),
      ] as ItemInstance[];
      expect(placed.map((i) => i.baseId).sort()).toEqual(getOrigin(origin).kit.map((k) => k.baseId).sort());
      expect(JSON.parse(JSON.stringify(h))).toEqual(h);
      // Deterministic.
      expect(createHero({ name: 'Ash', origin }, { rng: seedRng(7), ids: { next: 1 } })).toEqual(h);
    }
  });

  it('equips the templar kit and prepares the occultist scrolls', () => {
    const t = createHero({ name: 'T', origin: 'templar' }, { rng: seedRng(1), ids: { next: 1 } });
    expect(t.inventory.equipment.mainHand?.baseId).toBe('longsword');
    expect(t.inventory.equipment.offHand?.baseId).toBe('kite_shield');
    expect(t.inventory.equipment.belt?.baseId).toBe('leather_belt');
    const o = createHero({ name: 'O', origin: 'occultist' }, { rng: seedRng(1), ids: { next: 1 } });
    expect(o.inventory.scrolls.map((s) => s?.baseId)).toEqual(['scroll_ember_volley', 'scroll_rite_of_mending']);
    const g = createHero({ name: 'G', origin: 'gravedigger' }, { rng: seedRng(1), ids: { next: 1 } });
    expect(g.inventory.equipment.mainHand?.baseId).toBe('gravedigger_shovel');
    expect(g.inventory.equipment.offHand).toBeNull();
    expect(g.inventory.pockets.items.some((p) => p.item.baseId === 'lantern')).toBe(true);
  });
});
