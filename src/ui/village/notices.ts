/**
 * Village hub notice strip builder: summarises the last expedition, shop restocks, untreated wounds and mind state.
 */
import { getAfflictionDef } from '../../data/body';
import { STRESS_RESOLVE_THRESHOLD } from '../../data/ids';
import type { BuildingId } from '../../data/ids';
import type { GameState } from '../../sim/types';
import { dungeonName } from './dungeons';

export type NoticeTone = 'info' | 'ok' | 'warn' | 'danger';

export interface VillageNotice {
  readonly id: string;
  readonly text: string;
  readonly detail?: string;
  readonly tone: NoticeTone;
  /** Optional building shortcut when clicking the notice. */
  readonly building?: BuildingId;
}

export function buildVillageNotices(state: GameState): VillageNotice[] {
  const notices: VillageNotice[] = [];
  const h = state.hero;

  // 1. Last expedition summary
  const last = state.lastRun;
  if (last) {
    const place = `${dungeonName(last.dungeon)} D${last.depth}`;
    if (last.outcome === 'extracted') {
      const goldPart = last.gold > 0 ? `, +${last.gold}g` : '';
      const lootPart = last.items.length > 0 ? `, ${last.items.length} loot` : '';
      notices.push({
        id: 'last-run',
        tone: 'ok',
        text: `Returned from ${place}${goldPart}${lootPart}`,
        detail: `${last.counters.kills} slain · ${last.counters.roomsCleared} rooms cleared`,
        building: 'vault',
      });
    } else {
      const killer = last.killer ? ` by ${last.killer}` : '';
      notices.push({
        id: 'last-run',
        tone: 'danger',
        text: `Dragged back from ${place}${killer}`,
        detail: `Lost ${last.gold}g & carried gear outside the secure pouch`,
        building: 'surgeon',
      });
    }
  }

  // 2. Shops restocked after an expedition (only when an actual shop record matches the current expedition)
  if (state.meta.expeditions > 0) {
    const restocked = Object.values(state.village.shops).some((shop) => shop && shop.restockedAt === state.meta.expeditions);
    if (restocked) {
      notices.push({
        id: 'restocked',
        tone: 'info',
        text: 'Shops restocked with new wares',
        detail: `Expedition #${state.meta.expeditions}`,
        building: 'market',
      });
    }
  }

  if (h) {
    // 3. Untreated wounds / Death's Door
    const untreated = h.body.wounds.filter((w) => !w.treated).length;
    if (h.body.deathsDoor) {
      notices.push({
        id: 'deaths-door',
        tone: 'danger',
        text: "On Death's Door — visit Surgeon",
        building: 'surgeon',
      });
    } else if (untreated > 0) {
      notices.push({
        id: 'wounds',
        tone: 'danger',
        text: `${untreated} untreated wound${untreated === 1 ? '' : 's'} — Surgeon`,
        building: 'surgeon',
      });
    }

    // 4. Affliction or high stress
    if (h.mind.affliction) {
      const def = getAfflictionDef(h.mind.affliction);
      notices.push({
        id: 'affliction',
        tone: 'danger',
        text: `Afflicted: ${def.name} — Chapel`,
        detail: def.description,
        building: 'chapel',
      });
    } else if (h.mind.stress >= STRESS_RESOLVE_THRESHOLD) {
      notices.push({
        id: 'stress',
        tone: 'warn',
        text: `Stress ${h.mind.stress}/200 — Chapel`,
        building: 'chapel',
      });
    }
  }

  return notices;
}
