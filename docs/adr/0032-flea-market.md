# ADR 0032: The flea market — a simulated crowd at the Pale Market, and one price memory for every merchant

* Status: accepted
* Date: 2026-12-05

## Context

The post-MVP backlog asked for Tarkov-style player-driven prices. DungeonSlash is single-player, so "players" must be
a simulated market that reacts to the hero: a board to list loot at one's own price, buyers who come while the hero
is away, and prices that remember what the hero sold and bought. Constraints: the sim stays deterministic and the
state plain JSON (ADR 0004, 0011); old saves load unchanged (no version bump); balance measured by
`sim:expeditions` must not move (ADR 0023); the death debt rule — half of every income repays it — must hold
(ADR 0007 addendum); and no loop of buying from merchants and listing may print gold. Code:
`src/sim/village/market.ts` (+ hooks in `shops.ts`), UI `src/ui/inventory/flea.tsx`; rules and numbers in
`docs/systems/world.md` §6.2.

## Decision

* **State**: an optional `VillageState.market` (`MarketState`, types.ts block "post-MVP flea market"): `pressure`,
  `pending`, `history` per item base, `listings` (≤ 12) and the last `report`. Missing = an untouched market;
  neutral entries are pruned, so a save that never trades never grows one.
* **Pressure** per base, percent points in −50 … +20. During a visit trades are only *counted* (`pending`: a sale to
  any merchant or on the board −1, a purchase of a non-staple +1; a buyback undoes a sale and counts nothing; a shop's
  common staples are fixed-price and count nothing; buying a sold lot back in full cancels its sale, so selling and
buying back leaves the pressure where it was). At the restock (`restockShops`, after every expedition) the old
  pressure halves toward 0 and 8 × pending is added. **Prices never move inside a visit**, which removes every
  pump-and-dump within one visit and, since `sim:expeditions` measures single expeditions from a fresh save, keeps the
  bot at pressure 0 throughout.
* **Merchants read it** (village shops and the peddler): they pay `sellPct × (100 + p) %` and sell at
  `buyPct × (100 + max(0, p)) %` — a glut lowers what they pay but never sells below list (otherwise "sell to make a
  glut, buy cheap, list high" would be a loop). Pressure 0 takes the old arithmetic path, so today's prices are exact.
* **The board**: only Vault items (nested containers in the Vault included; not charity, not coin, containers empty)
  are listed, at a whole-gold ask between 1 and 3 × fair; the item leaves the stash into the listing (escrow).
  *Fair value* = 55 % of `itemValue` × (100 + p) % (merchants pay 25–45 %); `itemValue` carries the item's condition
  (ADR 0031: a broken piece 40 %), so a damaged item's fair value, fee and listing scale exactly like its sell price,
  and a listing keeps its wear through escrow. *Fee* = 4 % of fair × (ask / fair)⁴, at
  least 1, paid from banked gold and never refunded: 2 % at −20 %, 4 % at fair, 8 % at +20 %, 20 % at +50 %, 157 % at
  +150 %. Withdrawal puts the item back in the Vault like a stow (`placeInStash`, sim/inventory): it merges into matching
stacks and splits a stack larger than the Vault allows (one filled in a coin purse) into fresh-id stacks, wholly or
not at all (`no_space` changes nothing), and returns the id of the stack it ended in.
* **Buyers** come at the restock, once per listing, with a chance read linearly from a curve at ask / (fair × premium):
  0.5 → 98 %, 0.8 → 90 %, 1.0 → 55 %, 1.2 → 36 %, 1.5 → 20 %, 2.0 → 6 %, 2.5+ → 0. Premium: rare 1.1, relic 1.25,
  a set piece at least 1.15, cursed 0.85. The roll is seeded by `(save seed, 'village', 'flea', expedition, listing
  id)`, so it is independent of order and reproducible. Buyers see the pressure of the visit the listing was made in
  (they come before the fold). A sold listing banks its ask through `bankGold` — **flea income is income**: half of it
  (rounded up) repays a death debt — and counts as supply; an unsold one turns `unsold` and stays until relisted (a
  new fee) or withdrawn, so a listing is a one-night bet.
* **What the player sees**: a Flea tab at the Pale Market (picker or drag from the Vault → price presets −20 %/fair/
  +20 %/+50 % and ± steps → fee and buyer chance → confirm; my listings with Take / Relist), a "while you were away"
  report on the board and a village notice until read, and in every item tooltip at the market the flea fair value with
  a trend arrow and a sparkline of the last ≤ 8 restocks.

## Consequences

* **No arbitrage, shown by test** (`market.test.ts`): for every base, rarity, pressure and ask the expected flea income
  (chance × ask − fee) stays below the cheapest a merchant could sell the item for (list × 0.75, i.e. a −25 % price
  modifier; the best in the game is −12 %): the worst case is 64 % of the cost. A simulated loop of 40 seeds × 12
  rounds (buy a non-staple, list at any preset, withdraw-and-sell the unsold) always loses gold. The stronger bound —
  relisting until it sells, expected `ask − fee / chance` — also stays below that cost for every case, including a
  staple bought at list before its pressure rose to +20 % (worst 95 %, a relic at +20 %; relics are never sold by
  merchants). The bound rests on
  merchants never selling below list and on a −25 % floor for `priceMod`; a stronger discount would need the test re-run.
* `sim:expeditions` (640 per scenario) is byte-identical before and after: the bot never lists and pressure stays 0
  within a single measured expedition. A multi-expedition player who sells the same base repeatedly earns less for it
  (−8 % per sale, down to half), which is the point; that is not measured by any yardstick yet.
* Merchants now price a base by the whole economy, so a tooltip's "Sells here for" can differ from the plain
  percentage of the value; `sellUnitPrice` without a state still gives the plain price (old callers).
* The save validator (`marketProblems`, called by `validateGameState`) checks every market shape the sim and UI read
  (pressure, pending, history, listings, report) and every escrowed item with `escrowItemProblem` (canonical base,
  rarity, affix ids and tiers, relic, sockets, charges, coating, wear, an empty container grid — there is no general
  item validator in the save path), so a malformed import is refused instead of crashing the village; a listing that
  still cannot be valued is hidden by the board and dropped at the restock.
* Buyback lots carry `ShopOffer.supplyCounted` (types.ts, flea block) when their sale was counted as supply; only those
  cancel their count when bought back in full, so a lot from an older save adds no spurious demand.
* Listed items are in no grid: `findItem`, `ownedItems` and the run summary do not see them, and they survive death
  (they are in the village). A listing of a stack is sold whole.
* Untuned: 55 %, the fee exponent, the curve and the step are first guesses; the premium for set pieces does not look
  at whether the set is complete.
