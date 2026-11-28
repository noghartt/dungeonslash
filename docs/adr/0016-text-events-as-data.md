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
  any check is rolled*; `requires.hp` is taken from the torso first and can put the hero on Death's Door, and the
  choice is disabled when total HP ≤ the price. Outcomes never repeat a price: `gold` effects only give coins
  (negative gold is a test failure) and a choice with `requires.hp` has no `damage` effect. `consumesGold: false`
  is the rare "show the purse, do not spend it"; the data writes `consumesGold: true` explicitly on gold gates.
* **Story flags are cleared on payoff.** Flags live in `GameState.flags`; a `flag` effect sets them, `requiresFlag` /
  `excludesFlag` on the event and `requires.flag` / `notFlag` on a choice gate on them. Every flag some event sets to
  `true` must be set back to `false` by some event, and every flag that is required must be set by one; zero-weight
  events must be reachable through a `next` chain. This keeps chains finishable and saves free of dangling state.
* **Once per expedition.** Every event is `once: true`; `RunState.seenEvents` remembers them (an exploit guard:
  no repeating a profitable event).
* **Closed vocabulary outside a fight.** Only persistent statuses (`bleed`, `blight`) may be applied; `essence`
  effects are refused (not applied by `sim/run`), `reveal` is `map` only, damage types exclude `weapon`, `combat`
  and `summon` name known creatures or encounters, loot effects name tables agreed with `sim/items`
  (`field_supplies`, `<dungeon>_event`…), every id is canonical (`ids.ts`), event/choice ids are snake_case.
* **Shape limits**: 2–3 choices, at least one unconditional, a checked choice has a failure outcome, every
  attribute is used by some `StatCheck`, text lengths bounded, `weight ≥ 0`.
* **Shared art keys.** `art` names one of 14 diorama props (`statue, altar, font, cart, chest, corpse, mirror, door,
  pillar, organ, window, pilgrims, lectern, hooks`), so art-world draws each once and any event can use it.

## Consequences

* The room screen needs one panel for all text rooms; content writers cannot invent mechanics, only compose effects.
* Resolution lives in `sim/run`, which is still a stub: the rules above are tested on the data, not yet on play.
* The loot-table check uses a hand-copied list of agreed table ids, not the `LOOT_TABLES` registry (marked TODO in
  the test); a renamed table is only caught when `sim/run` rolls it.
* `combat.encounterId` may be a bare `CreatureId` (a lone creature at the current depth; contract-2): `sim/run` must
  implement that reading.
* Gold-gated choices need the explicit `consumesGold: true` although it is the contract default.
* The shared prop list is a test constant, not an exported contract; art-world must keep its props in sync by hand.
