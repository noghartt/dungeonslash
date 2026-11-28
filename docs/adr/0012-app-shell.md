# ADR 0012: App shell — transactional store, guarded save, pure flow machine, debug hook

* Status: accepted
* Date: 2026-11-28

## Context

Sim actions mutate the state they are given (ADR 0011) while Preact components need to see change, a failed action
must never leave half a change behind, and a browser save can be old, damaged or edited. The same shell must be
drivable by e2e tools and by agents that cannot see the screen (ADR 0010). Details for screen authors:
`src/app/README.md`.

## Decision

* **Store with clone-on-update** (`src/core/store.ts`, instance `gameStore` in `src/app/store.ts`). `update(fn)` hands
  `fn` a `structuredClone` draft; on return the draft becomes the new state, so every commit is a new object graph
  (UI keeps ids, not references) and subscribers/signals fire once. A throw or a failed `Result` discards the draft.
  Nested `update` calls join the outer draft; **any nested failure poisons the whole transaction**, even when the
  outer function catches it and returns success. To try one action and fall back to another, use two top-level
  updates. `set()` inside `update()` throws.
* **Only sim actions write state**, through `game.act(fn, name)` (`src/app/game.ts`): atomic, and a failed
  `Result` emits `appEvents 'rejected'` (the audio director plays `ui_error`, ADR 0017). Signals `state`, `hero`,
  `run`, `village`, `combat` are read-only views.
* **Save** (`src/core/save.ts`): envelope `{ app, version, savedAt, data }` under `ds.save`. Load order: parse →
  foreign `app` refused → newer `version` refused (never guessed at) → `migrations[v]` chain
  (`GAME_MIGRATIONS` in `store.ts`, empty while the version is 1) → `validateGameState` (structural: everything the
  shell dereferences to pick and draw a screen, ids checked against `ids.ts`; rule-level validation stays in the sim).
  A corrupt, invalid or unmigratable save is **quarantined** to `ds.save.corrupt` before the next autosave can
  overwrite it. Autosave is debounced 250 ms after any commit plus on `pagehide`. `game.loadState` (debug hook,
  import) validates too and throws on a bad state.
* **Flow machine** (`src/app/flow.ts`, pure): phases `title, village, gate, map, room, battle, aftermath, death,
  extraction`, events and a transition table; `phaseOfState(state)` says where a state resumes (never `title` or
  `gate`, which are choices, not state). The **screen is not saved**: it is derived from `hero` / `run.status` /
  `run.room.phase`. `screenAllowed` guards every navigation; an illegal request falls back to the current phase's
  screen. Flow actions (`newGame`, `enterDungeon`, `moveTo`, `descend`, `extract`…) run the sim action in a
  transaction, then move the screen, then emit `run` events (screen first so audio cues land in the right place).
  Combat is the exception: `advanceCombat()` per action, `finishBattle()` when the animation ends.
* **Side screens vs scenes.** `character, stash, shop, tree, settings` are opened with `navigate` / closed with `back()`
  and never move the flow; each has per-phase rules (`canOpenSide`: stash only in village/gate; shop in the village or in *any* `room`
  phase, although only a merchant room has a shop to show — the guard is looser than the intent). A flow screen owns a canvas scene (`registerScene`); a side screen shows the scene underneath, so a
  battle keeps running behind the character sheet.
* **Skeleton fallback.** While a sim area was a stub, a flow action that hit `NotImplementedError` moved the flow
  machine alone and set `simReady` false, so the screens could be walked before the sim existed. With every area real
  it no longer triggers; the code stays until someone removes it.
* **Debug hook** `window.__ds` is always installed, also in production (`src/app/debug.ts`): `ready`, `screen()`,
  `state()`, `navigate`, `newGame`, `loadState`, `save`, `errors`, `stage.advance(ms)`, `game`…; URL `?seed=N`, `?fresh=1`,
  `?new=1`, `#/<screen>?k=v`. Every interactive element carries `data-testid="<screen>-<element>[-<id>]"`.

## Consequences

* All-or-nothing state changes without per-action undo code in the UI; cost: a deep clone of the whole state per
  transaction (fine at current save sizes, to be watched as stashes fill up).
* Poisoning makes composite actions safe but forbids "try, catch, continue" inside a transaction.
* A damaged save is moved aside, not lost; a newer-version save is left untouched.
* `validateGameState` is deliberately shallow: a save that passes can still break a sim invariant.
* The production hook exposes the live state; acceptable for a single-player static game.
