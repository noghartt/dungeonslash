/** Internal coin and debt settlement of sim/village (not part of the public village API). */
import { consumeItems, countItems } from '../inventory';
import { DEBT_CAP, DEBT_REPAY_SHARE_PCT } from '../../data/ids';
import type { GameState, RunEvent } from '../types';

/**
 * Bank `amount` gold; while a debt is owed DEBT_REPAY_SHARE_PCT % of it (rounded up) pays the Gravedigger and the
 * rest reaches the Vault (contract-10, R7 #907: income is shared, not confiscated). Returns what was repaid and
 * what was actually banked, and pushes `gold` events (`debtRepaid` before `deposited` / the caller's own reason).
 */
export function bankGold(state: GameState, amount: number, events?: RunEvent[], reason: 'deposited' | null = 'deposited'): { repaid: number; banked: number } {
  const n = Math.max(0, Math.floor(amount));
  if (n > 0) normalizeDebt(state);
  const debt = state.village.debt ?? 0;
  const repaid = Math.min(debt, Math.ceil((n * DEBT_REPAY_SHARE_PCT) / 100));
  if (repaid > 0) {
    state.village.debt = debt - repaid;
    events?.push(debtEvent(repaid, 'debtRepaid', state.village.debt));
  }
  const banked = n - repaid;
  state.village.gold += banked;
  if (banked > 0 && reason) events?.push({ type: 'gold', delta: banked, reason });
  return { repaid, banked };
}

/** Internal settlement: bank every carried coin (extraction, return, Vault), debt first. Returns coins taken. */
export function bankCarriedCoins(state: GameState, events?: RunEvent[]): { coins: number; repaid: number; banked: number } {
  const hero = state.hero;
  if (!hero) return { coins: 0, repaid: 0, banked: 0 };
  const n = countItems(hero, 'gold_coins');
  if (n <= 0) return { coins: 0, repaid: 0, banked: 0 };
  const r = consumeItems(hero, 'gold_coins', n);
  if (!r.ok) return { coins: 0, repaid: 0, banked: 0 };
  return { coins: n, ...bankGold(state, n, events) };
}

/**
 * contract-10: an older save may owe more than DEBT_CAP; the excess is written off at the next settlement (a gain
 * of banked gold or a death), before anything else is computed.
 */
export function normalizeDebt(state: GameState): void {
  if ((state.village.debt ?? 0) > DEBT_CAP) state.village.debt = DEBT_CAP;
}

/** A `gold` event of the debt reasons, carrying the debt after it (contract-4b field `debt`). */
export function debtEvent(delta: number, reason: 'deathFee' | 'debtAdded' | 'debtRepaid', debt: number): RunEvent {
  return { type: 'gold', delta, reason, debt };
}
