/**
 * Village hub notice strip builder: summarises the last expedition, shop restocks, untreated wounds and mind state.
 */
import { getAfflictionDef } from '../../data/body';
import { DEBT_CAP, DEBT_PRICE_PCT, DEBT_REPAY_SHARE_PCT, STRESS_RESOLVE_THRESHOLD } from '../../data/ids';
import type { BuildingId } from '../../data/ids';
import type { GameState } from '../../sim/types';
import { isTimedCondition } from './conditions';
import { dungeonName } from './dungeons';

/** Human-readable R7 repayment rule driven by `DEBT_REPAY_SHARE_PCT` and `DEBT_CAP`. */
export function debtRepayText(sharePct: number = DEBT_REPAY_SHARE_PCT, cap: number = DEBT_CAP): string {
  const portion = sharePct === 50 ? 'half' : `${sharePct}%`;
  return `While debt remains, up to ${portion} of each deposit or shop sale (rounded up) repays it. The rest goes to the Vault. Debt cannot exceed ${cap}g.`;
}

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
      const repaidPart = last.debtRepaid && last.debtRepaid > 0 ? `, -${last.debtRepaid}g debt` : '';
      const lootPart = last.items.length > 0 ? `, ${last.items.length} loot` : '';
      notices.push({
        id: 'last-run',
        tone: 'ok',
        text: `Returned from ${place}${goldPart}${repaidPart}${lootPart}`,
        detail: `${last.counters.kills} slain · ${last.counters.roomsCleared} rooms cleared`,
        building: 'vault',
      });
    } else {
      const killer = last.killer ? ` by ${last.killer}` : '';
      const feePart = last.deathFee && last.deathFee > 0 ? ` · fee ${last.deathFee}g` : '';
      const addedPart = last.debtAdded && last.debtAdded > 0 ? ` (+${last.debtAdded}g debt)` : '';
      notices.push({
        id: 'last-run',
        tone: 'danger',
        text: `Dragged back from ${place}${killer}`,
        detail: `Lost ${last.gold}g & carried gear outside the secure pouch${feePart}${addedPart}`,
        building: 'surgeon',
      });
    }
  }

  // 2. Gravedigger's death debt (contract-4, softened by R7 #907)
  const debt = state.village.debt ?? 0;
  if (debt > 0) {
    notices.push({
      id: 'debt',
      tone: 'danger',
      text: `Gravedigger's debt: ${debt}g (+${DEBT_PRICE_PCT}% shop prices)`,
      detail: debtRepayText(),
      building: 'vault',
    });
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

  // post-MVP flea market (ADR 0032): what the board did while the hero was away (until read at the market)
  const report = state.village.market?.report;
  if (report && !report.seen) {
    const total = report.sold.reduce((n, x) => n + x.price, 0);
    notices.push({
      id: 'flea',
      tone: report.sold.length ? 'ok' : 'info',
      text: report.sold.length ? `Flea board: ${report.sold.length} sold for ${total}g` : `Flea board: no buyers (${report.unsold} unsold)`,
      detail: 'Sold while you were away: see the Pale Market',
      building: 'market',
    });
  }

  if (h) {
    // 3. Untreated lasting wounds / Death's Door (timed conditions like deathsDoorRecovery are shown as chips)
    const untreated = h.body.wounds.filter((w) => !w.treated && !isTimedCondition(w)).length;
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

    // 4. Affliction or high stress (R3: the Gravedigger does not cure the mind after death)
    if (h.mind.affliction) {
      const def = getAfflictionDef(h.mind.affliction);
      const afterDeath = last?.outcome === 'dead';
      notices.push({
        id: 'affliction',
        tone: 'danger',
        text: afterDeath ? `Still ${def.name} — the Chapel can lift it` : `Afflicted: ${def.name} — Chapel`,
        detail: afterDeath ? `The Gravedigger does not cure the mind. ${def.description}` : def.description,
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
