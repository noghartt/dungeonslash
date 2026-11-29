/**
 * Gravenhold buildings (GDD §10): names, service summaries, alerts and navigation helpers.
 */
import { game, navigate } from '../../app/game';
import { BUILDINGS } from '../../data/ids';
import type { BuildingId } from '../../data/ids';
import { STRESS_RESOLVE_THRESHOLD } from '../../data/ids';
import type { GameState } from '../../sim/types';
import { isTimedCondition } from './conditions';

export interface BuildingMeta {
  readonly id: BuildingId;
  readonly name: string;
  readonly shortName: string;
  readonly service: string;
  readonly actionHint: string;
}

export const BUILDING_META: Readonly<Record<BuildingId, BuildingMeta>> = {
  vault: {
    id: 'vault',
    name: 'The Vault',
    shortName: 'Vault',
    service: 'Stash gear, dig deeper rows, grow the secure pouch',
    actionHint: 'Open Vault',
  },
  smithy: {
    id: 'smithy',
    name: 'Iron & Ichor',
    shortName: 'Smithy',
    service: 'Weapons, armour, socket & unsocket runes',
    actionHint: 'Enter Forge',
  },
  market: {
    id: 'market',
    name: 'The Pale Market',
    shortName: 'Market',
    service: 'Buy rations & torches, sell valuables and salvage',
    actionHint: 'Browse Stalls',
  },
  apothecary: {
    id: 'apothecary',
    name: 'Apothecary',
    shortName: 'Apothecary',
    service: 'Bandages, splints, blood vials, ammo & oils',
    actionHint: 'Enter Shop',
  },
  scriptorium: {
    id: 'scriptorium',
    name: 'Scriptorium',
    shortName: 'Scriptorium',
    service: 'Arcane scrolls and forbidden tomes',
    actionHint: 'Enter Archive',
  },
  chapel: {
    id: 'chapel',
    name: 'Chapel of Ash',
    shortName: 'Chapel',
    service: 'Ease stress, purge afflictions & traumas, Lethe Water',
    actionHint: 'Enter Chapel',
  },
  surgeon: {
    id: 'surgeon',
    name: "Surgeon's Hall",
    shortName: 'Surgeon',
    service: 'Mend wounds, fit prosthetics, transplant eyes',
    actionHint: 'Enter Clinic',
  },
  gate: {
    id: 'gate',
    name: "Gravedigger's Gate",
    shortName: 'Gate',
    service: 'Choose a dungeon, check loadout & descend',
    actionHint: 'Approach Gate',
  },
};

/** Left-to-right display order across Gravenhold's street (matches `art-env` Gravenhold silhouettes). */
export const STREET_ORDER: readonly BuildingId[] = [
  'gate',
  'surgeon',
  'apothecary',
  'chapel',
  'market',
  'scriptorium',
  'smithy',
  'vault',
];

/** Canonical building list (from src/data/ids.ts). */
export const ALL_BUILDINGS = BUILDINGS;

/** Navigate to the screen owned by `building`. */
export function openBuilding(building: BuildingId): void {
  if (building === 'vault') navigate('stash');
  else if (building === 'gate') game.openGate();
  else navigate('shop', { building });
}

export type BuildingAlertKind = 'danger' | 'warn' | 'info';

export interface BuildingAlert {
  kind: BuildingAlertKind;
  text: string;
}

/** Optional status badge on a building (untreated wounds at Surgeon, affliction/stress at Chapel, fresh stock). */
export function buildingAlert(state: GameState, building: BuildingId): BuildingAlert | null {
  const h = state.hero;
  if (!h) return null;
  if (building === 'surgeon') {
    const lasting = h.body.wounds.filter((w) => !isTimedCondition(w));
    const untreated = lasting.filter((w) => !w.treated).length;
    if (untreated > 0) return { kind: 'danger', text: `${untreated} untreated` };
    if (lasting.length > 0) return { kind: 'warn', text: `${lasting.length} wound${lasting.length === 1 ? '' : 's'}` };
  }
  if (building === 'chapel') {
    if (h.mind.affliction) return { kind: 'danger', text: 'Afflicted' };
    if (h.mind.stress >= STRESS_RESOLVE_THRESHOLD) return { kind: 'warn', text: 'High stress' };
  }
  if (building === 'market' || building === 'smithy' || building === 'apothecary' || building === 'scriptorium') {
    const shop = state.village.shops[building];
    if (state.meta.expeditions > 0 && shop && shop.restockedAt === state.meta.expeditions) {
      return { kind: 'info', text: 'Restocked' };
    }
  }
  return null;
}
