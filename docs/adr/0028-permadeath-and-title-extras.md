# ADR 0028: Permadeath mode, the Graveyard, and the title's changelog and source link

* Status: accepted
* Date: 2026-11-29

## Context

ADR 0007 made death survivable (the Gravedigger drags the hero home, billed since its addendum) and left a
**permadeath** setting open (GDD §9.1, TODO "Permadeath mode"). Players who want the old roguelike stake had no way to
choose it. A permadeath hunt has one hard requirement the standard one does not: once the hero is dead, nothing may
bring the hunt back — not the debounced autosave, not the save on page hide (ADR 0027), not a reload on the death
screen.

The title also had no history (the footer read a hard-coded `v0.0.1`, there were no tags) and no way to find the
source.

## Decision

**Mode on the save.** `GameState.mode?: GameMode` (`'standard' | 'permadeath'`, `src/sim/types.ts`, post-MVP block).
Missing = standard, so every existing save, scenario and bot run is untouched; `newGame({ mode: 'permadeath' })` is
the only writer (a standard game carries no field at all). It is chosen in the title's new-game modal ("When you die":
**Mortal** — the Gravedigger drags you home / **Permadeath** — the dead stay dead), default Mortal, reset to Mortal
every time the modal opens. `validateGameState` refuses an unknown mode. No `GAME_STATE_VERSION` bump.

**Death in the sim** (`die`, `src/sim/run/flow.ts`; queries in `src/sim/run/permadeath.ts`). Carried gear and coins
are lost exactly as in standard; then, in permadeath, `dieForGood`: no patch-up, no fee or debt, no burial kit, no
trauma (there is no one left to carry it). The run ends `dead`, `RunSummary.permadeath = true`, the log says "No one
comes down for you. The dead stay dead." `returnToVillage` refuses a fallen hunt. `isFallen(state)` (permadeath +
hero + run `dead`) and `fallenRecord(state)` (the Graveyard entry: name, origin, level, dungeon, depth, cause, killer,
expeditions incl. the fatal one, kills; id = the hunt's `huntId`, see below) are pure.

**Hunt identity.** A permadeath hunt carries `GameState.huntId?: string`, made by the APP (`newHuntId()`:
`crypto.randomUUID`, with a fallback) in `game.newGame` and passed to the sim through `NewGameOptions.huntId` (the sim
stays deterministic; a seed is not an identity: `?seed=N` makes the same seed twice). `game.loadState` gives a
permadeath state without one a fresh id. Burials and tombstones key on it (`huntKey`: `huntId`, fallback seed + run id).

**Burial in the app** (`src/app/graveyard.ts`, wired in `bootstrap.ts`). Two places hold tombstones:
* the **save slot** `ds.save` itself: on a permadeath death it is REPLACED by `{ "buried": huntId }` (not merely
  removed). The tombstone is smaller than any save it replaces, so the write fits even when storage is full. Boot reads
  the slot raw (`readSaveSlot`) and treats a tombstone as no save (nothing loaded, nothing quarantined as corrupt);
* the **Graveyard** key `ds.graveyard`: `{ version: 1, fallen: FallenHero[], buried: string[] }`, entries newest first
  (at most 50, one per hunt, the first date kept) and tombstones (hunt ids, at most 500). A refused write (quota) is
  kept in memory, merged into every read and retried on the next burial check.

`createPermadeathGuard` gives the shell three rules:
* `bury(state)`, on every store commit (synchronously: the slot is a tombstone in the same tick as the fatal
  `advanceCombat`, before the battle scene has finished) and at the top of `saveNow` (autosave, page hide,
  `__ds.save()`). Order: **slot tombstone first** — written only if the slot holds this hunt (same `huntId`), nothing,
  or an older tombstone, so a new hunt saved by another tab is never touched — **then** the Graveyard entry and its
  tombstone (or the retry of a refused one).
* `maySave(state)`: never a fallen hunt, never a permadeath hunt whose id is the slot's tombstone or in the Graveyard's
  tombstones. Every save write checks it, so a second tab still holding the living hunt cannot write it back (even if
  the Graveyard write failed under quota), and boot does not load a buried hunt.
* `buriedElsewhere(state)`: on the `storage` event for the slot or the Graveyard, a tab whose living hunt was buried
  elsewhere drops it (`game.forgetHunt()`) and shows the title.

The death screen shows the permadeath variant (what stays below forever, the epitaph, "Rest in the dark" →
`game.buryHero()`, which empties the session state and shows the title). A reload anywhere after the death finds no
save: the title has no Continue. A fallen state that reaches the title in-session is treated as no save.

**Where the mode shows.** A skull + "Permadeath" on the title's save line (`data-mode`), a skull with a tooltip before
the hero's name in the village hero panel. The title shows **The Graveyard (N)** (`title-graveyard`) when anyone has
fallen: a modal with skull, name, date, level and origin, expeditions and kills, and how and where they died.

**Changelog and version.** `src/app/changelog.ts` is plain typed data (`{ version, date, title, changes[] }[]`,
newest first). The history before 0.5.0 was reconstructed from the git log's `merge:` milestones and the ADRs:
0.1.0 Foundations, 0.1.1 Brutal but fair (death economy, balance passes), 0.2.0 First person (ADR 0024, 0025), 0.3.0
The game in the window (0026), 0.4.0 Phones and tablets (0027), 0.5.0 Post-MVP. The newest entry is the single source
of the version: the title footer reads `APP_VERSION` from it and a unit test asserts it equals `package.json`
`version` (bumped to 0.5.0), the list is sorted (semver strictly descending, dates never ascending) and well formed.
The footer's version text is the button that opens the modal (`title-changelog`, `changelog`), which scrolls inside
the 330 px modal window and closes with Esc, its close button or a tap outside.

**Source link.** A ghost button in the title's bottom-right corner, an `<a target="_blank" rel="noopener
noreferrer">` to `https://github.com/noghartt/dungeonslash` (`title-github`, label and tooltip "Source on GitHub"). Its
mark is `uiIcon('github')`: a 10×10 bone disc with the cat cut out, in the small-icon set of `render/icons` (master
palette, ink outline), shown at 2× in a 28 px target (fingertip-sized, ADR 0027).

## Consequences

* Standard play is byte-for-byte unchanged: no field on a standard save, `die` takes the old path; `sim:balance` and
  `sim:expeditions` are not affected (they never set the mode).
* Permadeath forgives nothing, by design: a crash or a refused storage write after the death still leaves no save
  (the slot becomes the tombstone before anything else is attempted). If storage refuses the Graveyard write, the
  slot tombstone still guards the hunt and the session keeps the entry in memory, retrying it on the next burial
  check; it is lost only if the tab closes before a write succeeds.
* The whole save goes, village and stash included (ADR 0007's open idea of "new hero, stash kept" is not taken):
  one hunt, one grave. Revisit if players want a legacy village.
* **Known limitation: the cross-tab check-then-act race.** localStorage has no transactions and a page-hide save must
  be synchronous, so there is no lock: if tab B checks `maySave` and tab A writes the tombstone within the same few
  milliseconds, B's write can land after A's. Two tabs of one hunt acting in the same instant is accepted as out of
  scope (no locking is added).
* The conditional erase trusts the save on disk: a hunt that dies within the 250 ms autosave delay of its creation
  (only reachable through debug hooks) leaves the save the tab had written before it, which is a different hunt (the
  Graveyard tombstone still guards the dead one).
* The Graveyard is capped at 50 and lives outside the save; clearing site data clears it.
* The changelog is hand-written: a release must add its entry and bump `package.json` together (the test fails
  otherwise).
* e2e: `title-extras`, `run-death-permadeath` (desktop and phone).
