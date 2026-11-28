/**
 * sim/village — Gravenhold services: shops, vault and pouch upgrades, chapel, surgeon, smithy (GDD §10).
 * Owner: sim-world (Phase 2).
 *
 * STUB: signatures are the contract; bodies arrive in Phase 2.
 * Content: src/data/shops (getShop). Prices come from sim/items.itemValue and the shop's multipliers.
 * All actions are `not_in_village` while a run is active, except trading with the `peddler`.
 */
import { notImplemented } from '../../core/errors';
import type { BuildingId, ServiceId, ShopId } from '../../data/ids';
import type {
  GameState,
  GenContext,
  InstanceId,
  ItemInstance,
  ItemTarget,
  Result,
  ServiceOffer,
  ServiceTarget,
  ShopState,
  VillageState,
} from '../types';

const todo = (fn: string): never => notImplemented(`sim/village.${fn}`);

/** Starting village: 250 gold, empty 10×12 stash, shops stocked. */
export function createVillage(ctx: GenContext): VillageState {
  return todo('createVillage');
}

/** Roll a shop's stock (village shops at restock; the peddler when its room is generated). */
export function stockShop(shopId: ShopId, ctx: GenContext, opts: { depth: number; expedition: number }): ShopState {
  return todo('stockShop');
}

/** Restock every village shop (after each expedition, GDD §10). */
export function restockShops(state: GameState): void {
  todo('restockShops');
}

/** The shop's state: a village shop, or the peddler of the current merchant room. */
export function getShopState(state: GameState, shopId: ShopId): ShopState | null {
  return todo('getShopState');
}

/** What the shop charges for an item (value × buyPct, rarity/affix scaling, `priceMod`). */
export function buyPrice(state: GameState, shopId: ShopId, item: ItemInstance): number {
  return todo('buyPrice');
}

/** What the shop pays for an item; 0 when it does not buy that kind. */
export function sellPrice(state: GameState, shopId: ShopId, item: ItemInstance): number {
  return todo('sellPrice');
}

/**
 * Buy `count` units of an offer (by the offered item's id). The item goes to `target`, or is auto-stowed (hero
 * first, then stash in the village). Village shops take banked gold; the peddler takes carried `gold_coins`.
 */
export function buy(state: GameState, shopId: ShopId, offerItemId: InstanceId, count?: number, target?: ItemTarget): Result<{ itemId: InstanceId; paid: number }> {
  return todo('buy');
}

/** Sell an item (or `count` of a stack) from anywhere the player can reach; it becomes a buyback offer. */
export function sell(state: GameState, shopId: ShopId, itemId: InstanceId, count?: number): Result<{ gained: number }> {
  return todo('sell');
}

/** Rows the stash has at a vault level, and the price of the next upgrade (null at the maximum). */
export function vaultUpgrade(level: number): { rows: number; nextCost: number | null } {
  return todo('vaultUpgrade');
}

/** Buy +4 stash rows (GDD §7.1). */
export function upgradeVault(state: GameState): Result<{ rows: number; paid: number }> {
  return todo('upgradeVault');
}

/** Grow the secure pouch to 3×3. */
export function upgradePouch(state: GameState): Result<{ paid: number }> {
  return todo('upgradePouch');
}

/** Every service the building offers right now, with targets, prices and availability. */
export function listServices(state: GameState, building: BuildingId): ServiceOffer[] {
  return todo('listServices');
}

/**
 * Perform a service: chapel (stress relief, cure affliction / trauma), surgeon (heal all wounds, treat one,
 * fit a prosthetic, eye transplant), smithy (socket / unsocket a rune), vault (expand, pouch).
 */
export function treat(state: GameState, service: ServiceId, target?: ServiceTarget): Result<{ paid: number }> {
  return todo('treat');
}

/** Move all carried `gold_coins` into banked gold (automatic on return; also a Vault button). */
export function depositCoins(state: GameState): number {
  return todo('depositCoins');
}

/** Take banked gold out as `gold_coins` items to carry into a dungeon (for the peddler). */
export function withdrawCoins(state: GameState, amount: number): Result<{ itemId: InstanceId }> {
  return todo('withdrawCoins');
}
