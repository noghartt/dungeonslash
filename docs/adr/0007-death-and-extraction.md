# ADR 0007: Death and extraction rules (Tarkov-style loss, hero survives)

* Status: accepted (the default, "Mortal"; the opt-in permadeath mode is [ADR 0028](0028-permadeath-and-title-extras.md))
* Date: 2026-11-28

## Context

The design asks for brutality and Tarkov-like stakes, but also a PoE-like tree that takes many levels to grow.
Full permadeath would wipe tree progress every death.

## Decision

* Death in a dungeon: lose all equipped items, all carried items and gold found this run; keep the secure pouch
  contents, the stash, the village upgrades, level and tree. The hero gains a negative trauma.
* Extraction: after any boss (Return), at an `exit` room, or with `return_bell`.
* A future **Permadeath** setting (new hero on death, stash kept) is tracked as an open decision. *Decided in
  [ADR 0028](0028-permadeath-and-title-extras.md): an opt-in mode per hunt in which death ends the hunt and erases the
  whole save (stash included); the fallen are kept in a Graveyard.*

## Consequences

* Gear is the stake, progression is safe; the secure pouch becomes a key upgrade.

## Addendum: the patch-up and death debt (2026-11-28)

* **Why.** Implementing the rule showed that a hero who dies with three mangled limbs, stress 130 and no gold was locked
  out of the game (the bot never recovered from its first death). On death the Gravedigger therefore **patches the hero
  up**: every wound the Surgeon could mend is mended (severed limbs and lost eyes stay: prosthetics), stress is wrung down
  to at most 50 (`DEATH_STRESS_CAP`), statuses are cleared, HP comes back to 25 % in the torso, a little in the head and
  25 % spread; level, XP and tree are kept (`die`, `src/sim/run/flow.ts`).
* **Death debt (contract-4, ruling #376; softened by R7 of #907, contract-10).** Left free, dying naked would have been
  the cheapest hospital in the game, so the patch-up is billed: `deathFee` = `DEATH_FEE_PCT` = 50 % of what the Surgeon
  (each mended wound's `surgeonCost`) and the Chapel (the stress taken off) would have charged for exactly those
  treatments, at least `DEATH_FEE_MIN` = 25. As first implemented it took all the banked gold and made debt of the rest,
  which playtests showed to be a spiral ("0 gold, debt, nothing to carry") rather than brutal-but-fair. As landed
  (`src/sim/run/flow.ts`, `src/sim/village/coins.ts`; constants in `src/data/ids.ts`):
  * he takes at most `DEATH_FEE_BANK_SHARE_PCT` = 50 % of the banked gold toward the fee; the rest becomes
    `VillageState.debt`, which never exceeds `DEBT_CAP` = 300 (what would go beyond is written off and the log says so);
  * while in debt, `DEBT_REPAY_SHARE_PCT` = 50 % (rounded up) of every later gain of banked gold pays the debt and the
    other half reaches the Vault: coins banked on extraction, return and at the Vault, and sale proceeds;
  * village buy prices are `DEBT_PRICE_PCT` = 10 % higher while a debt stands (the peddler is unaffected);
  * `RunSummary` carries `deathFee` (the fee actually charged), `feePaid`, `debtAdded`, `debtRepaid` and `debt`; `gold`
    events carry the reasons `deathFee`, `debtAdded` and `debtRepaid` with the resulting `debt`.
* **The burial kit (R4b, R6).** The Gravedigger also leaves `BURIAL_KIT` in the stash — `rope_belt`, `satchel`,
  `rusted_shortsword`, `tattered_robe`, a ration and a torch bundle — flagged `charity` (merchants pay at most 1 gold a
  unit): the belt and satchel exist because a naked hero has only 1×1 pockets and could not carry the 1×2 torch bundle.
  A piece that does not fit the stash is put on the hero instead (ADR 0023).
* **Consequences.** Dying to be mended costs half a proper treatment, the lost kit, a trauma and a bounded debt (at most
  300, +10 % prices until repaid), so it never beats paying the Surgeon, and a broke hero is never stuck. The numbers
  (50 %, minimum 25, +10 %, share 50/50, cap 300) are untuned.
