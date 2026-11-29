/**
 * sim/village — Gravenhold services: shops, vault and pouch upgrades, chapel, surgeon, smithy (GDD §10).
 * Owner: sim-world. Tables: docs/systems/world.md "Economy".
 *
 * Content: src/data/shops (getShop). Prices come from sim/items.itemValue and the shop's multipliers.
 * All actions are `not_in_village` while a run is active, except trading with the `peddler`.
 */
import { emptyVillage } from '../defaults';
import { SHOP_DEFS } from '../../data/shops';
import type { GameState, GenContext, InstanceId, Result, VillageState } from '../types';
import { stockShop, giveCoins } from './shops';
import { fail, ok, transact } from './util';
import { bankCarriedCoins } from './coins';

export {
  stockShop,
  restockShops,
  getShopState,
  buyPrice,
  sellPrice,
  sellUnitPrice,
  buy,
  sell,
  listPrice,
  shopBuys,
  tradeProblem,
  purse,
  rarityWeights,
  BUYBACK_LIMIT,
} from './shops';
export { vaultUpgrade, upgradeVault, upgradePouch, listServices, treat, ownedItems, whereIs, MAX_VAULT_LEVEL } from './services';
export { transact, villageTier, gridItems } from './util';
// post-MVP item durability (ADR 0031)
export { damagedItems, repairAllPrice, repairOffers, performRepair } from './repair';

/** Starting village: 250 gold, empty 10×12 stash, shops stocked. */
export function createVillage(ctx: GenContext): VillageState {
  const village = emptyVillage();
  for (const def of SHOP_DEFS) {
    if (!def.building) continue;
    village.shops[def.id] = stockShop(def.id, ctx, { depth: 1, expedition: 0 });
  }
  return village;
}

/**
 * Move all carried `gold_coins` into banked gold (the Vault button). Village only: in a dungeon coins stay at risk
 * until the run is settled (`bankCarriedCoins`, used by extraction and the return to the village).
 */
export function depositCoins(state: GameState): number {
  if (state.run) return 0;
  return bankCarriedCoins(state).coins;
}


/** Take banked gold out as `gold_coins` items to carry into a dungeon (for the peddler). */
export function withdrawCoins(state: GameState, amount: number): Result<{ itemId: InstanceId }> {
  if (state.run) return fail('not_in_village');
  if (!state.hero) return fail('invalid');
  if (!Number.isSafeInteger(amount) || amount < 1) return fail('invalid', 'amount must be a whole number');
  const n = amount;
  if (state.village.gold < n) return fail('not_enough_gold');
  return transact(state, (draft) => {
    draft.village.gold -= n;
    const r = giveCoins(draft, n);
    return r.ok ? ok({ itemId: r.value }) : (r as Result<never>);
  });
}

// --- post-MVP flea market (ADR 0032) ---
export {
  marketOf,
  marketPressure,
  priceTrend,
  fairValue,
  listingFee,
  saleChance,
  demandPremium,
  quoteListing,
  presetAsk,
  maxAsk,
  listings,
  listingProblem,
  listItem,
  withdrawListing,
  relistListing,
  dismissMarketReport,
  tickMarket,
  foldPressure,
  recordTrade,
  ASK_PRESETS,
  MAX_LISTINGS,
  FLEA_FAIR_PCT,
  PRESSURE_STEP,
  PRESSURE_MIN,
  PRESSURE_MAX,
  HISTORY_LEN,
} from './market';
export type { ListingQuote } from './market';
export { isFixedPrice } from './shops';
