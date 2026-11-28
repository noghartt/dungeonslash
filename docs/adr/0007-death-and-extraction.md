# ADR 0007: Death and extraction rules (Tarkov-style loss, hero survives)

* Status: accepted (default; permadeath mode open — see TODO "Open decisions")
* Date: 2026-11-28

## Context

The design asks for brutality and Tarkov-like stakes, but also a PoE-like tree that takes many levels to grow.
Full permadeath would wipe tree progress every death.

## Decision

* Death in a dungeon: lose all equipped items, all carried items and gold found this run; keep the secure pouch
  contents, the stash, the village upgrades, level and tree. The hero gains a negative trauma.
* Extraction: after any boss (Return), at an `exit` room, or with `return_bell`.
* A future **Permadeath** setting (new hero on death, stash kept) is tracked as an open decision.

## Consequences

* Gear is the stake, progression is safe; the secure pouch becomes a key upgrade.

## Addendum: the patch-up and death debt (2026-11-28)

* **Why.** Implementing the rule showed that a hero who dies with three mangled limbs, stress 130 and no gold was locked
  out of the game (the bot never recovered from its first death). On death the Gravedigger therefore **patches the hero
  up**: every wound the Surgeon could mend is mended (severed limbs and lost eyes stay: prosthetics), stress is wrung down
  to at most 50 (`DEATH_STRESS_CAP`), statuses are cleared, HP comes back to 25 % in the torso, a little in the head and
  25 % spread; level, XP and tree are kept (`die`, `src/sim/run/flow.ts`).
* **Death debt (contract-4, ruling #376).** Left free, dying naked would have been the cheapest hospital in the game,
  so the patch-up is billed: `deathFee` = `DEATH_FEE_PCT` = 50 % of what the Surgeon (each mended wound's `surgeonCost`)
  and the Chapel (the stress taken off) would have charged for exactly those treatments, at least `DEATH_FEE_MIN` = 25.
  It is taken from banked gold at once; what cannot be paid becomes `VillageState.debt`. While in debt, every gain of
  banked gold pays the debt first (coins banked on extraction, return and at the Vault, and sale proceeds, in
  `src/sim/village/coins.ts`) and village buy prices are `DEBT_PRICE_PCT` = 10 % higher (the peddler is unaffected).
  `RunSummary` carries `deathFee`, `feePaid`, `debtAdded`, `debtRepaid` and `debt`; `gold` events carry the reasons
  `deathFee`, `debtAdded` and `debtRepaid` with the resulting `debt`.
* **Consequences.** Dying to be mended costs half a proper treatment plus the lost kit and a trauma, so it never beats
  paying the Surgeon, and a broke hero is never stuck. The numbers (50 %, minimum 25, +10 %) are untuned.

