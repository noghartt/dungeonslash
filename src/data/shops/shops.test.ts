import { describe, expect, it } from 'vitest';
import { BUILDINGS, ITEM_KINDS, SERVICE_BUILDING, SHOPS, isItemBaseId } from '../ids';
import { SHOP_DEFS, VAULT_UPGRADE_COSTS, findShop, getShop, shopOfBuilding } from './index';

describe('shop registry', () => {
  it('has one def per shop id', () => {
    expect(SHOP_DEFS.map((s) => s.id).sort()).toEqual([...SHOPS].sort());
    for (const id of SHOPS) expect(getShop(id).id).toBe(id);
    expect(findShop('nope')).toBeUndefined();
    expect(() => getShop('nope' as never)).toThrow();
  });

  it('places every counter in its building and the services where the contract says', () => {
    for (const b of BUILDINGS) if (b !== 'gate') expect(shopOfBuilding(b)?.building).toBe(b);
    expect(getShop('peddler').building).toBeUndefined();
    for (const def of SHOP_DEFS) for (const svc of def.services) expect(SERVICE_BUILDING[svc]).toBe(def.building);
  });

  it('references real item bases and kinds, never a pouch', () => {
    for (const def of SHOP_DEFS) {
      for (const id of def.staples) expect(isItemBaseId(id), `${def.id}: ${id}`).toBe(true);
      for (const entry of def.stock) {
        for (const id of entry.baseIds ?? []) expect(isItemBaseId(id)).toBe(true);
        for (const k of entry.kinds ?? []) expect(ITEM_KINDS).toContain(k);
        expect(entry.count[0]).toBeLessThanOrEqual(entry.count[1]);
        expect(entry.kinds ?? []).not.toContain('pouch');
      }
      expect(def.staples).not.toContain('reliquary_pouch');
      if (Array.isArray(def.buys)) expect(def.buys).not.toContain('currency');
      expect(def.buyPct).toBeGreaterThan(def.sellPct);
    }
    expect(getShop('market').buys).toBe('all');
  });

  it('prices the peddler high and the vault upgrades rising', () => {
    const village = SHOP_DEFS.filter((s) => s.building).map((s) => s.buyPct);
    expect(getShop('peddler').buyPct).toBeGreaterThan(Math.max(...village));
    expect(getShop('peddler').sellPct).toBeLessThan(Math.min(...SHOP_DEFS.filter((s) => s.building).map((s) => s.sellPct)));
    for (let i = 1; i < VAULT_UPGRADE_COSTS.length; i++) expect(VAULT_UPGRADE_COSTS[i]).toBeGreaterThan(VAULT_UPGRADE_COSTS[i - 1] as number);
    expect(VAULT_UPGRADE_COSTS).toHaveLength(7);
  });
});

describe('never stranded (R4, #709)', () => {
  it('every origin\'s kit weapons, off-hands and ammo are always stocked somewhere in the village', async () => {
    const { ORIGIN_DEFS } = await import('../origins');
    const { getItemBase } = await import('../items');
    const staples = new Set(SHOP_DEFS.filter((s) => s.building).flatMap((s) => s.staples));
    for (const origin of Object.values(ORIGIN_DEFS)) {
      for (const { baseId } of origin.kit) {
        const base = getItemBase(baseId);
        if (base.kind === 'weapon' || base.kind === 'offhand' || base.kind === 'ammo') expect(staples.has(baseId), `${origin.id}: ${baseId}`).toBe(true);
      }
    }
  });

  it('#1109: the field surgery kit is a staple where supplies are sold (Apothecary) and at the Surgeon', () => {
    expect(getShop('apothecary').staples).toContain('field_surgery_kit');
    const surgeon = SHOP_DEFS.find((d) => d.id === 'surgeon');
    if (surgeon) expect(surgeon.staples).toContain('field_surgery_kit');
  });
});
