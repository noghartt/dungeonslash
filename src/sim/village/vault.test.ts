import { describe, expect, it } from 'vitest';
import { emptyGameState } from '../defaults';
import { STASH_MAX_ROWS } from '../../data/ids';
import { MAX_VAULT_LEVEL, upgradeVault, vaultUpgrade } from './services';

describe('vault upgrades', () => {
  it('grow the stash by 4 rows per level up to 40, with rising prices', () => {
    expect(vaultUpgrade(0)).toEqual({ rows: 12, nextCost: 250 });
    expect(vaultUpgrade(1).rows).toBe(16);
    expect(MAX_VAULT_LEVEL).toBe(7);
    expect(vaultUpgrade(7)).toEqual({ rows: STASH_MAX_ROWS, nextCost: null });
    let last = 0;
    for (let l = 0; l < 7; l++) {
      const c = vaultUpgrade(l).nextCost as number;
      expect(c).toBeGreaterThan(last);
      last = c;
    }
  });

  it('charges banked gold, resizes the stash, refuses in a run / when poor / at max', () => {
    const state = emptyGameState(1);
    const r = upgradeVault(state);
    expect(r).toEqual({ ok: true, value: { rows: 16, paid: 250 } });
    expect(state.village.gold).toBe(0);
    expect(state.village.stash.h).toBe(16);
    const before = structuredClone(state);
    expect(upgradeVault(state)).toMatchObject({ ok: false, reason: 'not_enough_gold' });
    expect(state).toEqual(before);
    state.village.gold = 1e6;
    for (let i = 0; i < 6; i++) expect(upgradeVault(state).ok).toBe(true);
    expect(state.village.stash.h).toBe(40);
    expect(upgradeVault(state)).toMatchObject({ ok: false, reason: 'max_level' });
    state.run = {} as never;
    expect(upgradeVault(state)).toMatchObject({ ok: false, reason: 'not_in_village' });
  });
});
