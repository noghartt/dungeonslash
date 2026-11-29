/**
 * Village services that are not "buy an item" (GDD §10): vault and pouch upgrades, smithy rune sockets, chapel
 * stress relief and cures, surgeon healing, prosthetics and eye transplants. Prices: docs/systems/world.md.
 */
import {
  CURE_AFFLICTION_COST,
  DEFAULT_FIT_COST,
  POUCH_SIZES,
  POUCH_UPGRADE_COST,
  RUNE_SOCKET_COST,
  RUNE_UNSOCKET_COST,
  STRESS_RELIEF_BASE,
  STRESS_RELIEF_PER_POINT,
  VAULT_UPGRADE_COSTS,
} from '../../data/shops';
import {
  BODY_PARTS,
  STASH_BASE_ROWS,
  STASH_MAX_ROWS,
  STASH_ROWS_PER_UPGRADE,
  isItemBaseId,
  type BuildingId,
  type LimbId,
  type ProstheticId,
  type ProstheticSocket,
  type RuneId,
  type ServiceId,
} from '../../data/ids';
import { addStress, cureAffliction, partMaxHp, fitProsthetic, healBody, healWound, removeTrauma } from '../body';
import { createItem, itemName } from '../items';
import { autoPlace, carriedItems, discard, findItem, stow } from '../inventory';
import { computeStats } from '../stats';
import type { GameState, Hero, ItemInstance, Result, ServiceOffer, ServiceTarget } from '../types';
import { findItemBase, traumaCureCost, traumaIsPositive, woundSurgeonCost } from './registry';
import { fail, gridItems, ok, transact, villageCtx } from './util';
import { settleHero } from '../run/hero';
import { performRepair, repairOffers } from './repair';

// --- vault ------------------------------------------------------------------------------------------------------

export const MAX_VAULT_LEVEL = Math.ceil((STASH_MAX_ROWS - STASH_BASE_ROWS) / STASH_ROWS_PER_UPGRADE);

export function vaultUpgrade(level: number): { rows: number; nextCost: number | null } {
  const l = Math.max(0, Math.floor(level));
  const rows = Math.min(STASH_MAX_ROWS, STASH_BASE_ROWS + STASH_ROWS_PER_UPGRADE * l);
  const nextCost = l >= MAX_VAULT_LEVEL ? null : (VAULT_UPGRADE_COSTS[l] ?? VAULT_UPGRADE_COSTS[VAULT_UPGRADE_COSTS.length - 1] ?? null);
  return { rows, nextCost };
}

function inVillage(state: GameState): Result | null {
  if (state.run) return fail('not_in_village');
  if (!state.hero) return fail('invalid', 'no hero');
  return null;
}

export function upgradeVault(state: GameState): Result<{ rows: number; paid: number }> {
  if (state.run) return fail('not_in_village');
  const { nextCost } = vaultUpgrade(state.village.vaultLevel);
  if (nextCost === null) return fail('max_level');
  if (state.village.gold < nextCost) return fail('not_enough_gold');
  state.village.gold -= nextCost;
  state.village.vaultLevel += 1;
  const rows = vaultUpgrade(state.village.vaultLevel).rows;
  state.village.stash.h = rows;
  return ok({ rows, paid: nextCost });
}

export function upgradePouch(state: GameState): Result<{ paid: number }> {
  const problem = inVillage(state);
  if (problem) return problem as Result<never>;
  if (state.village.pouchLevel >= POUCH_SIZES.length - 1) return fail('max_level');
  const pouch = state.hero!.inventory.equipment.pouch;
  if (!pouch?.contents) return fail('not_found', 'no secure pouch equipped');
  if (state.village.gold < POUCH_UPGRADE_COST) return fail('not_enough_gold');
  state.village.gold -= POUCH_UPGRADE_COST;
  state.village.pouchLevel += 1;
  const size = POUCH_SIZES[state.village.pouchLevel] as number;
  pouch.contents.w = Math.max(pouch.contents.w, size);
  pouch.contents.h = Math.max(pouch.contents.h, size);
  return ok({ paid: POUCH_UPGRADE_COST });
}

// --- helpers ----------------------------------------------------------------------------------------------------

/** Everything the player owns in the village: carried + stash (nested containers included). */
export function ownedItems(state: GameState): ItemInstance[] {
  const hero = state.hero;
  return [...(hero ? carriedItems(hero) : []), ...gridItems(state.village.stash)];
}

function heroMaxHp(hero: Hero): number {
  return computeStats(hero).stats.maxHp;
}

/** Chapel price for relieving `stress` points (the Vigil of Ash relieves everything). */
export const stressReliefPrice = (stress: number): number => STRESS_RELIEF_BASE + Math.ceil(stress * STRESS_RELIEF_PER_POINT);

/**
 * Is there anything for a full treatment to do? A wound the Surgeon heals, or HP missing from a part that can heal
 * (intact parts below their maximum; a severed limb's 0 HP is not missing, it is gone).
 */
export function somethingToHeal(hero: Hero): boolean {
  if (hero.body.wounds.some((w) => woundSurgeonCost(w.type) !== undefined)) return true;
  const maxHp = heroMaxHp(hero);
  return BODY_PARTS.some((p) => hero.body.parts[p].condition === 'ok' && hero.body.parts[p].hp < partMaxHp(maxHp, p));
}

function healAllPrice(hero: Hero): number {
  let price = 0;
  for (const w of hero.body.wounds) price += woundSurgeonCost(w.type) ?? 0;
  return price;
}

const LIMB_SOCKETS: readonly ProstheticSocket[] = ['armL', 'armR', 'legL', 'legR'];
const EYE_SOCKETS: readonly ProstheticSocket[] = ['eyeL', 'eyeR'];

/** Sockets a prosthetic item can go into right now: its def's sockets whose limb / eye is gone and not already fitted with this one. */
function openSockets(hero: Hero, item: ItemInstance): ProstheticSocket[] {
  const def = findItemBase(item.baseId);
  const sockets = def?.prosthetic?.sockets ?? [];
  return sockets.filter((s) => {
    // a fitted prosthetic can be replaced by a different one (glass eye → eldritch eye, peg leg → iron leg)
    if (hero.body.prosthetics[s] === item.baseId) return false;
    if ((LIMB_SOCKETS as readonly string[]).includes(s)) return hero.body.parts[s as LimbId].condition === 'severed';
    return hero.body.eyes[s as 'eyeL' | 'eyeR'] === 'lost';
  });
}

function fitPrice(item: ItemInstance): number {
  return findItemBase(item.baseId)?.prosthetic?.fitCost ?? DEFAULT_FIT_COST;
}

const SLOT_WORDS: Record<string, string> = { mainHand: 'main hand', offHand: 'off hand' };
const GRID_WORDS: Record<string, string> = { stash: 'stash', pockets: 'pockets', loot: 'loot pile' };

/**
 * Where an owned item is, in words: "main hand", "stash 3,2", "pack 1,1", "belt 2,1", "pouch 1,1", and for nested
 * containers the holder's own place too ("Satchel at stash 3,2 · 1,1"), so two identical items never read the same.
 */
export function whereIs(state: GameState, itemId: string, depth = 0): string {
  const found = findItem(state, itemId);
  if (!found || depth > 8) return 'unknown';
  const loc = found.location;
  if (loc.kind === 'equip') return SLOT_WORDS[loc.slot] ?? loc.slot;
  if (loc.kind === 'scroll') return 'prepared';
  const cell = `${loc.x + 1},${loc.y + 1}`;
  const top = GRID_WORDS[loc.gridId];
  if (top) return `${top} ${cell}`;
  const holderId = /^item:(.+)$/.exec(loc.gridId)?.[1];
  const holder = holderId ? findItem(state, holderId) : null;
  if (!holder || !holderId) return `a container ${cell}`;
  const eq = state.hero?.inventory.equipment;
  for (const [slot, word] of [['backpack', 'pack'], ['belt', 'belt'], ['pouch', 'pouch']] as const) {
    if (eq?.[slot]?.id === holderId) return `${word} ${cell}`;
  }
  return `${itemName(holder.item)} at ${whereIs(state, holderId, depth + 1)} · ${cell}`;
}

const offer = (service: ServiceId, target: ServiceTarget, label: string, description: string, price: number, gold: number, blocked?: ServiceOffer['disabledReason']): ServiceOffer => {
  const reason = blocked ?? (gold < price ? 'not_enough_gold' : undefined);
  const out: ServiceOffer = { service, target, label, description, price, enabled: reason === undefined };
  if (reason) out.disabledReason = reason;
  return out;
};

// --- listing ----------------------------------------------------------------------------------------------------

export function listServices(state: GameState, building: BuildingId): ServiceOffer[] {
  const hero = state.hero;
  const gold = state.village.gold;
  const away = state.run ? 'not_in_village' : undefined;
  const out: ServiceOffer[] = [];
  if (!hero) return out;
  switch (building) {
    case 'vault': {
      const v = vaultUpgrade(state.village.vaultLevel);
      out.push(
        offer('vault_expand', { kind: 'none' }, 'Expand the vault', `+${STASH_ROWS_PER_UPGRADE} stash rows (now ${v.rows} of ${STASH_MAX_ROWS}).`, v.nextCost ?? 0, gold, away ?? (v.nextCost === null ? 'max_level' : undefined)),
      );
      const maxed = state.village.pouchLevel >= POUCH_SIZES.length - 1;
      const size = POUCH_SIZES[Math.min(state.village.pouchLevel + 1, POUCH_SIZES.length - 1)];
      out.push(offer('pouch_upgrade', { kind: 'none' }, 'Enlarge the secure pouch', `The pouch grows to ${size}×${size}. What is in it survives death.`, maxed ? 0 : POUCH_UPGRADE_COST, gold, away ?? (maxed ? 'max_level' : undefined)));
      break;
    }
    case 'smithy': {
      // post-MVP item durability (ADR 0031): repairs first (repair.ts)
      out.push(...repairOffers(state, (id) => whereIs(state, id)));
      const items = ownedItems(state);
      const runes = items.filter((i) => i.baseId.startsWith('rune_'));
      for (const weapon of items) {
        if (!weapon.sockets) continue;
        // every offer names its weapon and where it is (play-astra #740): two identical removals must be told apart
        const target = `${itemName(weapon)} (${whereIs(state, weapon.id)})`;
        weapon.sockets.forEach((rune, socket) => {
          if (rune === null) {
            for (const r of runes) out.push(offer('socket_rune', { kind: 'item', itemId: weapon.id, runeItemId: r.id, socket }, `Socket ${itemName(r)} into ${target}`, `Set the rune into socket ${socket + 1} of ${target}.`, RUNE_SOCKET_COST, gold, away));
          } else {
            const runeName = findItemBase(rune)?.name ?? rune.replace(/_/g, ' ');
            out.push(offer('unsocket_rune', { kind: 'item', itemId: weapon.id, socket }, `Remove ${runeName} from ${target}`, `Pry the rune out of socket ${socket + 1} of ${target}; it is returned to you.`, RUNE_UNSOCKET_COST, gold, away));
          }
        });
      }
      break;
    }
    case 'chapel': {
      const stress = hero.mind.stress;
      out.push(offer('stress_relief', { kind: 'none' }, 'Vigil of Ash', `Kneel through the night: stress ${stress} → 0.`, stressReliefPrice(stress), gold, away ?? (stress <= 0 ? 'unavailable' : undefined)));
      if (hero.mind.affliction) out.push(offer('cure_affliction', { kind: 'none' }, `Exorcise ${hero.mind.affliction}`, 'Burn the affliction out with ash and psalm.', CURE_AFFLICTION_COST, gold, away));
      for (const t of hero.mind.traumas) {
        if (traumaIsPositive(t)) continue;
        out.push(offer('cure_trauma', { kind: 'trauma', trauma: t }, `Cure ${t.replace(/_/g, ' ')}`, 'Confession, penance and forgetting.', traumaCureCost(t), gold, away));
      }
      break;
    }
    case 'surgeon': {
      const wounds = hero.body.wounds.filter((w) => woundSurgeonCost(w.type) !== undefined);
      out.push(offer('heal_wounds', { kind: 'none' }, 'Full treatment', 'Every wound the Surgeon can mend, mended; every part stitched to full.', healAllPrice(hero), gold, away ?? (somethingToHeal(hero) ? undefined : 'unavailable')));
      for (const w of wounds) {
        const where = w.part ?? w.eye ?? '';
        out.push(offer('treat_wound', { kind: 'wound', woundId: w.id }, `Treat ${w.type}${where ? ` (${where})` : ''}`, 'Remove this wound.', woundSurgeonCost(w.type) ?? 0, gold, away));
      }
      for (const item of ownedItems(state)) {
        const def = findItemBase(item.baseId);
        if (!def?.prosthetic) continue;
        for (const socket of openSockets(hero, item)) {
          const eye = (EYE_SOCKETS as readonly string[]).includes(socket);
          out.push(offer(eye ? 'eye_transplant' : 'fit_prosthetic', { kind: 'prosthetic', itemId: item.id, socket }, `Fit ${def.name} (${socket})`, eye ? 'Into the empty socket it goes.' : 'Bone saw, rivets, a leather strap.', fitPrice(item), gold, away));
        }
      }
      break;
    }
    default:
      break;
  }
  return out;
}

// --- performing -------------------------------------------------------------------------------------------------

function charge(state: GameState, price: number): Result {
  if (state.village.gold < price) return fail('not_enough_gold');
  state.village.gold -= price;
  return ok(undefined);
}

/** Remove one unit of an owned item (stack − 1 or the whole item). */
function spendOne(state: GameState, item: ItemInstance): Result {
  if (item.stack > 1) {
    item.stack -= 1;
    return ok(undefined);
  }
  return discard(state, item.id);
}

export function treat(state: GameState, service: ServiceId, target: ServiceTarget = { kind: 'none' }): Result<{ paid: number }> {
  const problem = inVillage(state);
  if (problem) return problem as Result<never>;
  switch (service) {
    case 'vault_expand': {
      const r = upgradeVault(state);
      return r.ok ? ok({ paid: r.value.paid }) : r;
    }
    case 'pouch_upgrade':
      return upgradePouch(state);
    // post-MVP item durability (ADR 0031): the smithy's repairs (repair.ts)
    case 'repair_item':
    case 'repair_all': {
      const r = performRepair(state, service, target);
      if (r.ok) settleHero(state);
      return r;
    }
    default:
      break;
  }
  if (service === 'heal_wounds' && !somethingToHeal(state.hero!)) return fail('unavailable', 'nothing the Surgeon can mend');
  const result = transact(state, (draft) => {
    const hero = draft.hero as Hero;
    switch (service) {
      case 'stress_relief': {
        if (hero.mind.stress <= 0) return fail('unavailable', 'no stress to relieve');
        const price = stressReliefPrice(hero.mind.stress);
        const paid = charge(draft, price);
        if (!paid.ok) return paid as Result<never>;
        addStress(hero.mind, -hero.mind.stress, { stressResist: 0, virtueChance: 0, reason: 'relief' }, villageCtx(draft, 'chapel', draft.meta.expeditions).rng);
        return ok({ paid: price });
      }
      case 'cure_affliction': {
        if (!hero.mind.affliction) return fail('unavailable');
        const paid = charge(draft, CURE_AFFLICTION_COST);
        if (!paid.ok) return paid as Result<never>;
        const r = cureAffliction(hero.mind);
        return r.ok ? ok({ paid: CURE_AFFLICTION_COST }) : (r as Result<never>);
      }
      case 'cure_trauma': {
        if (target.kind !== 'trauma' || !hero.mind.traumas.includes(target.trauma)) return fail('not_found');
        const price = traumaCureCost(target.trauma);
        const paid = charge(draft, price);
        if (!paid.ok) return paid as Result<never>;
        const r = removeTrauma(hero.mind, target.trauma);
        return r.ok ? ok({ paid: price }) : (r as Result<never>);
      }
      case 'heal_wounds': {
        const price = healAllPrice(hero);
        const paid = charge(draft, price);
        if (!paid.ok) return paid as Result<never>;
        for (const w of [...hero.body.wounds]) if (woundSurgeonCost(w.type) !== undefined) healWound(hero.body, w.id);
        const maxHp = heroMaxHp(hero);
        healBody(hero.body, maxHp * 2, maxHp, { rng: villageCtx(draft, 'surgeon').rng, ids: draft.ids });
        return ok({ paid: price });
      }
      case 'treat_wound': {
        if (target.kind !== 'wound') return fail('invalid');
        const wound = hero.body.wounds.find((w) => w.id === target.woundId);
        if (!wound) return fail('not_found');
        const price = woundSurgeonCost(wound.type);
        if (price === undefined) return fail('unavailable', 'needs a prosthetic');
        const paid = charge(draft, price);
        if (!paid.ok) return paid as Result<never>;
        const r = healWound(hero.body, wound.id);
        return r.ok ? ok({ paid: price }) : (r as Result<never>);
      }
      case 'fit_prosthetic':
      case 'eye_transplant': {
        if (target.kind !== 'prosthetic') return fail('invalid');
        const found = ownedItems(draft).find((i) => i.id === target.itemId);
        if (!found) return fail('not_found');
        const def = findItemBase(found.baseId);
        if (!def?.prosthetic) return fail('invalid', 'not a prosthetic');
        const eye = (EYE_SOCKETS as readonly string[]).includes(target.socket);
        if (eye !== (service === 'eye_transplant')) return fail('invalid', 'wrong service for that socket');
        if (!openSockets(hero, found).includes(target.socket)) return fail('unavailable', 'socket not open');
        const price = fitPrice(found);
        const paid = charge(draft, price);
        if (!paid.ok) return paid as Result<never>;
        const fitted = fitProsthetic(hero.body, target.socket, found.baseId as ProstheticId);
        if (!fitted.ok) return fitted as Result<never>;
        const spent = spendOne(draft, found);
        return spent.ok ? ok({ paid: price }) : (spent as Result<never>);
      }
      case 'socket_rune': {
        if (target.kind !== 'item' || target.runeItemId === undefined || target.socket === undefined) return fail('invalid');
        const items = ownedItems(draft);
        const weapon = items.find((i) => i.id === target.itemId);
        const rune = items.find((i) => i.id === target.runeItemId);
        if (!weapon || !rune) return fail('not_found');
        if (!weapon.sockets || target.socket < 0 || target.socket >= weapon.sockets.length) return fail('invalid', 'no such socket');
        if (weapon.sockets[target.socket] !== null) return fail('slot_blocked', 'socket is taken');
        if (!rune.baseId.startsWith('rune_')) return fail('invalid', 'not a rune');
        const paid = charge(draft, RUNE_SOCKET_COST);
        if (!paid.ok) return paid as Result<never>;
        weapon.sockets[target.socket] = rune.baseId as RuneId;
        const spent = spendOne(draft, rune);
        return spent.ok ? ok({ paid: RUNE_SOCKET_COST }) : (spent as Result<never>);
      }
      case 'unsocket_rune': {
        if (target.kind !== 'item' || target.socket === undefined) return fail('invalid');
        const weapon = ownedItems(draft).find((i) => i.id === target.itemId);
        if (!weapon) return fail('not_found');
        const rune = weapon.sockets?.[target.socket];
        if (!rune || !isItemBaseId(rune)) return fail('invalid', 'socket is empty');
        const paid = charge(draft, RUNE_UNSOCKET_COST);
        if (!paid.ok) return paid as Result<never>;
        (weapon.sockets as (RuneId | null)[])[target.socket] = null;
        const item = createItem(rune, villageCtx(draft, 'rune', draft.ids.next), { count: 1 });
        if (!stow(hero, item).ok && !autoPlace(draft.village.stash, item).ok) return fail('no_space');
        return ok({ paid: RUNE_UNSOCKET_COST });
      }
      default:
        return fail('invalid', `unknown service ${service}`);
    }
  });
  if (result.ok) settleHero(state);
  return result;
}

