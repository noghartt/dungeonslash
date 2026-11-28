# ADR 0022: Nothing is forced out of a scroll slot; a successful flee slips past the fight

* Status: accepted (both implemented)
* Date: 2026-11-28

## Context

Two early rules made a hard choice for the player or for the sim. (1) When the `scrollSlots` stat fell (a concussion,
a lost ring, a Rest-room boon expiring) the first design refused the change with `no_space` or pushed prepared
scrolls into the bags, which let a fight-time stat change either block a build edit or silently disarm the hero.
(2) A successful flee sent the hero back to the previous node and let the same fight be re-entered, which made fleeing
a free retry and left no cost on the map. Playtests and reviews (rulings #476/#477, R1 of #661) replaced both.

## Decision

**Sealed scroll slots (contract-5).**
* `HeroInventory.scrolls` has at least `scrollSlots` entries. A prepared slot whose index is **at or beyond the stat is
  sealed** (`isScrollSlotSealed`, `src/sim/inventory/hero.ts`): its scroll stays where it is, cannot be cast, and nothing
  can be prepared or moved into the slot (`unavailable`, "that scroll slot is sealed"); the player may unprepare it by
  hand, and it unseals when the stat recovers.
* `scrollSlotsFor` / `syncScrollSlots` / `syncScrollSlotCount` **grow** the array to the stat at once and **trim only
  trailing empty slots** beyond it; an empty slot before a sealed scroll stays, so indices never shift. They displace
  nothing and always succeed. Invariant outside fights: `length === scrollSlots`, or longer with the last slot occupied.
  `reconcileStatChange` (tree), the inventory reconcile (gear) and `settleHero` (run) each apply this same rule; `settleHero` does nothing while
  a fight runs (the prepared list is frozen).
* Combat reads the stat at the moment of use (`src/sim/combat/tactics.ts`, `index.ts`): tactic rules skip a sealed
  copy and use another copy in an open slot; `castScroll` on a sealed slot is rejected with `requirements` when
  commanded and again when its turn comes (`spellFailed`); a concussion taken mid-fight seals the slot at once;
  `validateTactics` warns "its scroll slot is sealed".

**Flee slips past (contract-6, ruling R1 of #661).**
* A successful flee means the hero got *past* the fight: `run.room` is cleared, `run.status` is `map`, `run.position`
  **stays** on the node, which is marked `visited` and `fled` (`MapNode.fled`) and counts as passed for movement (the
  next choices are its `next`). It gives **no loot and no XP**, can never be fought again, and costs
  `FLEE_STRESS` = 10 stress (`RunEvent stress`, reason `fled`) on top of the light the fight burnt; wounds, stress and
  spent items are kept. A failed attempt still costs the turn and stress and lets the enemies act; bosses cannot be
  fled (`cannot_flee`). Events: `combatEnded { outcome: 'fled', fledNode }`, then `stress`.
* **Trap rooms are never free (R2).** A *detected* trap bars the way until it is disarmed, edged past or turned back
  from (`moveTo`/`leaveRoom` refuse with "the trap still bars the way"); "Turn back" (`turnBack`, `src/sim/run/rooms.ts`)
  returns the hero to `RunState.previous` with the trap room unvisited and still armed. `previous` serves only that now;
  `RunState.attempts` is unused and kept so old saves stay valid.
* Implemented in `finishFight` (`src/sim/run/fight.ts`): the fled node is marked `visited` + `fled`, `settleHero` runs
  first, the log says "You slip past them into the dark. No spoils.", then `heroStress(FLEE_STRESS, 'fled')` (a heart
  attack there kills).
* Same round: `DungeonDef.recommendedLevel` / `dangerTier` (1–5) so the Gate announces a cliff before the hero walks off it.

## Consequences

* A fight-time or gear stat change never destroys or relocates a build choice, and the save cannot lose a scroll;
  the price is a prepared scroll that is visibly dead weight until fixed, and a list longer than the stat.
* Slipping past makes fleeing a real decision (skip the fight and its spoils, pay stress and light, keep going) instead of
  a retry loop, and removes the re-entry bookkeeping; the cost is a map where nodes can be passed without being cleared.
* The flee rule replaced the contract-2 `AfterFight` text (ADR 0015 and the world docs were updated); old saves keep
  working because `attempts` and `previous` stay in the contract.
* The combat engine may still report a `combatEnd`/`xp` for a fight that ends in flight; the run discards it (rev-sim noted
  it, a sim-combat follow-up).
