# ADR 0016: Text events are data with priced choices, flag chains and a closed effect vocabulary

* Status: accepted
* Date: 2026-11-28

## Context

GDD §9.3 asks for short text interactions (2–3 choices, stat checks, consequences) that also drive curios, traps,
shrines, rest sites, chests and exits. They were written as content by a different worker than the one who resolves
them (`sim/run`), so what a choice costs and which effects may appear outside a fight had to be agreed in the
contract, or events would double-charge, leak flags, repeat, or apply fight-only effects in a corridor.

## Decision

`EventDef` (`src/sim/types.ts`) is the single shape; the registry is `src/data/events/` (`EVENTS`, `getEvent`,
`findEvent`; pools: Ossuary, Cathedral, common). `src/data/events/events.test.ts` enforces everything below.

* **Prices are paid when the choice is picked** (contract-3). `requires.gold` is carried `gold_coins` taken *before
  any check is rolled*; `requires.hp` is an exact price (`payRequirements`, `src/sim/run/rooms.ts`): torso first, down to 0 if need be
  (Death's Door, never death), then legs, arms and head kept at ≥ 1 HP while possible; no wound and no deathblow roll,
  because a price is not an attack; the choice is disabled when total HP ≤ the price. Outcomes never repeat a price: `gold` effects only give coins
  (negative gold is a test failure) and a choice with `requires.hp` has no `damage` effect. `consumesGold: false`
  is the rare "show the purse, do not spend it"; the data writes `consumesGold: true` explicitly on gold gates.
* **Story flags are cleared on payoff.** Flags live in `GameState.flags`; a `flag` effect sets them, `requiresFlag` /
  `excludesFlag` on the event and `requires.flag` / `notFlag` on a choice gate on them. Every flag some event sets to
  `true` must be set back to `false` by some event, and every flag that is required must be set by one; zero-weight
  events must be reachable through a `next` chain. This keeps chains finishable and saves free of dangling state.
* **Once per expedition.** Every event is `once: true`; `RunState.seenEvents` records an event when its room is
  entered (and when a chain continues into it) and `eventCandidates` (`src/sim/dungeon/events.ts`) filters seen ones
  and applies `requiresFlag` / `excludesFlag` at spawn time: no repeating a profitable event.
* **Closed vocabulary outside a fight.** Only persistent statuses (`bleed`, `blight`) may be applied; `essence`
  effects are refused by the data test (an authoring rule from when `sim/run` did not apply them; it does now),
  `reveal` is `map` only, damage types exclude `weapon`, `combat`
  and `summon` name known creatures or encounters, loot effects name tables agreed with `sim/items`
  (`field_supplies`, `<dungeon>_event`…), every id is canonical (`ids.ts`), event/choice ids are snake_case.
* **Shape limits**: 2–3 choices, at least one unconditional, a checked choice has a failure outcome, every
  attribute is used by some `StatCheck`, text lengths bounded, `weight ≥ 0`.
* **Risk is telegraphed (R8, contract-10).** `roomPrompt` derives `RoomChoice.risks` (`fight`, `wound`, `stress`, `loss`,
  `curse`) from every outcome a choice can reach, with `risksOnFailureOnly` when only a failed check brings them, and the UI
  prints it before the click ("On failure: a fight"); a disabled choice carries `disabledText` naming the missing
  requirement ("Needs a Gravedigger's Shovel"), never a generic "Not here". Content rule, tested in
  `src/data/events/depth-risk.test.ts`: no event that can be rolled at depth 1 starts an elite-tier or mimic fight (such
  events carry `minDepth: 2`; the treasure-room mimic stays as the GDD has it).
* **Shared art keys.** `art` names one of 14 diorama props (`statue, altar, font, cart, chest, corpse, mirror, door,
  pillar, organ, window, pilgrims, lectern, hooks`), so art-world draws each once and any event can use it.

## Consequences

* The room screen needs one panel for all text rooms; content writers cannot invent mechanics, only compose effects.
* Resolution lives in `src/sim/run/rooms.ts` and `effects.ts`: pay, roll the check, pick a weighted outcome, apply
  effects, follow a `next` chain in the same room. Fight-only effects (`summon`, `gauge`, `move`, `respec`,
  `consumeCorpse`) are ignored outside a fight, and only `bleed`/`blight` persist as statuses, so a data error there is
  silent at play time and caught only by the data test.
* The loot-table check uses a hand-copied list of agreed table ids, not the `LOOT_TABLES` registry (marked TODO in
  the test); a renamed table is only caught when `sim/run` rolls it.
* `combat.encounterId` may be a bare `CreatureId` (a lone creature at the current depth; contract-2): `sim/run`
  implements it, with a random encounter as the fallback for an unknown id.
* Gold-gated choices need the explicit `consumesGold: true` although it is the contract default.
* The shared prop list is a test constant, not an exported contract; art-world must keep its props in sync by hand.
