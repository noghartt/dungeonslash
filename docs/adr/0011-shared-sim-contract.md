# ADR 0011: One shared contract (ids + types + stubs), changed only additively in numbered rounds

* Status: accepted
* Date: 2026-11-28

## Context

About a dozen workers built `sim/*`, `data/*`, the shell and the first UI in parallel (ADR 0008). They could only agree on
shapes if the shapes existed before the code: ids, state, definitions, events, and the function signatures of every
sim area. Every later conflict (a UI that needs a field, a rule that needs a new status) lands on the same files.

## Decision

* **`src/data/ids.ts`** holds every canonical id as an `as const` array plus its union type (stat keys, statuses,
  item bases, creatures, screens, SFX…). Ids outside the GDD live in marked `EXTRA_*` / "additions" blocks
  (`EXTRA_STAT_KEYS`, `EXTRA_CREATURES`, `EXTRA_RULE_FLAGS`). `src/data/ids.test.ts` enforces non-empty, duplicate-free,
  snake_case lists (camelCase only for the GDD stat/slot keys) and the GDD/ADR 0003 counts.
* **`src/sim/types.ts`** is the whole domain contract, ordered like the GDD (header lists the rules):
  1. **State is plain JSON** (`GameState` and everything reachable): no classes, functions, Maps, Dates, NaN.
     `src/sim/contract.test.ts` round-trips one fully populated state. Items are embedded in grid placements;
     content is referenced by id (`baseId`, `defId`), never embedded.
  2. **Definitions** (`…Def`) live in registries `src/data/<area>/index.ts` with `getX(id)` (throws) and
     `findX(id)`; the map is the last block of `types.ts`.
  3. **Actions mutate their first argument in place and return `Result<T>`; queries are pure** (`canPlace`,
     `computeStats`, previews). `{ ok: false }` must leave the state untouched; `reason` is a `FailReason` the UI
     maps to a message and `ui_error`. `FailReason` and other unions are extended at the end only.
  4. Units: percentages are percent points everywhere (25 = 25 %); definition fields named `chance` are 0..1;
     HP, essence, stress, light and gold are integers.
* **`src/sim/<area>/index.ts` stubs** exported the final signatures from day one and threw
  `notImplemented('sim/<area>.<fn>')` (`src/core/errors.ts`); owners replaced bodies without changing signatures.
  `sim/defaults.ts` supplies neutral constructors (`emptyGameState`, `blankHero`, `healthyBody`…) for tests and the
  shell. Every area is implemented now (sim-world was last, `426b9c4`); the signatures never changed.
* **Change process (additive only).** Owners may add a type, an optional field or an id at the end, in a clearly
  separate block, and must report it in their `[done]` post; they never rename or delete. Gaps found by reviewers
  are batched into numbered rounds landed by `foundation`, then everyone merges main:
  contract-2 (`632190b`: fight randomness, in-fight bonuses by stat key, container `stackLimit`, `UseItemTarget`,
  pouch rules, hero-side ranks, `AfterFight`/`previous`/`attempts`, event gates, tactic conditions) and contract-3
  (`e5b9874`: comment-only ruling that event prices are paid on choice, ADR 0016). Comments tagged `contract-N` in
  `types.ts` mark each addition and its rule.
* Later additions follow the same rule and are marked in place (`RoomState.used?`, `RunState.start?` by sim-world).
* `scripts/check-boundaries.mjs` keeps `sim/` and `data/` DOM-free and deterministic (ADR 0010).

## Consequences

* All areas could be written and reviewed against fixed signatures; the UI could be built before the sim existed.
* `types.ts` (≈2300 lines) is a merge hot spot and a reading burden; its comments carry rules that
  `docs/systems/*.md` repeat, so the two must be updated together.
* Contract comments carry rules that the implementation must honour and the docs repeat (`AfterFight` and the flee
  flow, ADR 0015, are implemented in `sim/run/fight.ts`). The migrations table is `GAME_MIGRATIONS` in `src/app/store.ts`
  (the `GAME_STATE_VERSION` comment still names `core/save.ts`).
* Additive-only means superseded shapes stay: `createCombat` still takes a `GenContext` whose `rng` is never used
  (contract-2 moved the fight's randomness to `CombatState.rng`).
