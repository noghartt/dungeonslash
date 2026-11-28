/** Internal coin settlement of sim/village (not part of the public village API). */
import { consumeItems, countItems } from '../inventory';
import type { GameState } from '../types';

/** Internal settlement: bank every carried coin, whatever the situation (extraction, return). */
export function bankCarriedCoins(state: GameState): number {
  const hero = state.hero;
  if (!hero) return 0;
  const n = countItems(hero, 'gold_coins');
  if (n <= 0) return 0;
  const r = consumeItems(hero, 'gold_coins', n);
  if (!r.ok) return 0;
  state.village.gold += n;
  return n;
}
