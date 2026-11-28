import { describe, expect, it } from 'vitest';
import {
  AFFLICTIONS,
  ATTRIBUTES,
  CONSUMABLE_BASES,
  ORIGINS,
  PROSTHETICS,
  RULE_FLAGS,
  STAT_KEYS,
  TRAUMAS,
  TREE_START_NODES,
  VIRTUES,
  WOUNDS,
  isItemBaseId,
} from '../ids';
import type { Bonus } from '../../sim/types';
import { getTreeNode } from '../tree';
import { ORIGIN_DEFS, getOrigin } from '../origins';
import {
  AFFLICTION_DEFS,
  LIMB_WOUND_EFFECTS,
  PROSTHETIC_EFFECTS,
  TRAUMA_DEFS,
  VIRTUE_DEFS,
  WOUND_DEFS,
  getAfflictionDef,
  getTraumaDef,
  getVirtueDef,
  getWoundDef,
} from './index';

const TARGETS = new Set<string>([...ATTRIBUTES, ...STAT_KEYS]);
function checkBonus(where: string, bonus: Bonus | undefined): void {
  for (const m of bonus?.modifiers ?? []) {
    expect(TARGETS.has(m.target), `${where}: ${m.target}`).toBe(true);
    expect(Number.isFinite(m.value), where).toBe(true);
  }
  for (const r of bonus?.rules ?? []) expect(RULE_FLAGS as readonly string[]).toContain(r);
}

describe('data/body', () => {
  it('has a def for every canonical id', () => {
    for (const id of WOUNDS) expect(getWoundDef(id).id).toBe(id);
    for (const id of TRAUMAS) expect(getTraumaDef(id).id).toBe(id);
    for (const id of AFFLICTIONS) expect(getAfflictionDef(id).id).toBe(id);
    for (const id of VIRTUES) expect(getVirtueDef(id).id).toBe(id);
    for (const id of PROSTHETICS) expect(PROSTHETIC_EFFECTS[id].id).toBe(id);
    expect(() => getWoundDef('nope' as never)).toThrow();
  });

  it('bonuses reference real stats and rules', () => {
    for (const d of Object.values(WOUND_DEFS)) checkBonus(d.id, d.bonus);
    for (const d of Object.values(TRAUMA_DEFS)) checkBonus(d.id, d.bonus);
    for (const d of Object.values(AFFLICTION_DEFS)) checkBonus(d.id, d.bonus);
    for (const d of Object.values(VIRTUE_DEFS)) checkBonus(d.id, d.bonus);
    for (const d of Object.values(PROSTHETIC_EFFECTS)) checkBonus(d.id, { modifiers: d.modifiers });
    for (const byRole of Object.values(LIMB_WOUND_EFFECTS)) for (const mods of Object.values(byRole)) checkBonus('limb', { modifiers: mods });
  });

  it('treatments are consumables; positive and negative traumas are labelled', () => {
    for (const d of Object.values(WOUND_DEFS)) for (const item of d.treatedBy) expect(CONSUMABLE_BASES as readonly string[]).toContain(item);
    expect(WOUND_DEFS.fracture.treatedBy).toContain('splint');
    expect(WOUND_DEFS.mangled.treatedInto).toBe('fracture');
    expect(WOUND_DEFS.infection.treatedBy).toContain('antiseptic');
    expect(WOUND_DEFS.concussion.treatedBy).toContain('smelling_salts');
    expect(WOUND_DEFS.severed.surgeonCost).toBeUndefined();
    expect(WOUND_DEFS.eyeLost.surgeonCost).toBeUndefined();
    expect(Object.values(TRAUMA_DEFS).filter((t) => t.positive)).toHaveLength(8);
    for (const a of Object.values(AFFLICTION_DEFS)) {
      expect(a.actOutChance).toBeGreaterThan(0);
      expect(a.actOutChance).toBeLessThan(1);
      expect(a.barks.length).toBeGreaterThan(0);
    }
    for (const v of Object.values(VIRTUE_DEFS)) expect(v.stressHeal).toBeGreaterThan(0);
  });
});

describe('data/origins', () => {
  it('has every origin with a valid kit, spread, start and tactics', () => {
    for (const id of ORIGINS) {
      const o = getOrigin(id);
      expect(o.treeStart).toBe(TREE_START_NODES[id]);
      expect(getTreeNode(o.treeStart).origin).toBe(id);
      const spread = Object.values(o.attributes).reduce((a, b) => a + (b ?? 0), 0);
      expect(spread).toBe(8);
      for (const k of o.kit) expect(isItemBaseId(k.baseId), k.baseId).toBe(true);
      expect(o.kit.some((k) => k.baseId === 'reliquary_pouch')).toBe(true);
      expect(o.tactics.length).toBeGreaterThan(0);
      expect(new Set(o.tactics.map((t) => t.id)).size).toBe(o.tactics.length);
      checkBonus(id, o.bonus);
    }
    expect(Object.keys(ORIGIN_DEFS)).toHaveLength(4);
    expect(() => getOrigin('nope' as never)).toThrow();
  });

  it('kits follow GDD §3.2', () => {
    const kit = (id: (typeof ORIGINS)[number]) => getOrigin(id).kit.map((k) => k.baseId);
    expect(kit('templar')).toEqual(expect.arrayContaining(['longsword', 'kite_shield', 'chainmail', 'iron_sallet']));
    expect(kit('hunter')).toEqual(expect.arrayContaining(['serrated_cleaver', 'flintlock_pistol', 'hunter_coat', 'quicksilver_bullets']));
    expect(kit('occultist')).toEqual(expect.arrayContaining(['ritual_dagger', 'grimoire_catalyst', 'occult_vestments']));
    expect(kit('occultist')).toEqual(expect.arrayContaining(['tome_ember_volley', 'scroll_rite_of_mending'])); // ruling #502
    expect(kit('occultist')).not.toContain('scroll_ember_volley');
    expect(kit('gravedigger')).toEqual(expect.arrayContaining(['gravedigger_shovel', 'lantern', 'leather_jerkin', 'crypt_key']));
  });
});
