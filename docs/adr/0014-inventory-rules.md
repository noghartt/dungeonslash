# ADR 0014: Inventory actions are transactions; one access table; the pouch is single and locked

* Status: accepted
* Date: 2026-11-28

## Context

ADR 0005 fixed the model (grids, containers, belt, pouch). Implementing it showed that a move is rarely one step: an
equip swaps the occupant back, a two-hander pushes the off hand into the bags, a stack merges or splits, stats are
recomputed and may refuse the change. Drag-and-drop also needs the exact answer to "would this drop work" before it
happens, and extraction rules (ADR 0007) must not be bypassable through inventory moves. Rules and tables:
`docs/systems/items.md` (Inventory).

## Decision

* **Undo-log transactions** (`src/sim/inventory/tx.ts`): every state-level action (`moveItem`, `equip`, `unequip`,
  `rotate`, `splitStack`, `quickMove`, `discard`, `prepareScroll`/`unprepareScroll`, `sortGrid`) runs inside `run(state, fn)` and a `Tx` that
  records old values, appended and removed placements, and minted ids; a failed `Result` or a throw rolls back,
  restoring the same objects at the same array positions. This is how "`{ ok: false }` leaves the state untouched"
  (ADR 0011) holds for multi-step actions. **`canPlace` is `moveItem` run against the real state and rolled back**
  (`state.ts`), so green/red cells and the action cannot disagree (`PlacementCheck` also reports `mergeInto`/`swapWith`).
* **One access table** (`canAccess`, documented on `InventoryAccess` in `types.ts`), checked for source *and* target:
  village — hero places, scroll slots and stash; run on the map or in a room — hero places, room loot while the
  room has a pile, scroll slots only in a Rest room (`unavailable`), stash refused (`not_in_village`); fight in
  progress — nothing (`in_combat`; the combat engine alone consumes belt items, charges, ammo); run ended — nothing
  (`not_in_run`). A nested container inherits the rule of its outermost holder. Shop stock and buyback are not
  locations: goods change hands only through `buy`/`sell`.
* **Placement order** (`grid.ts`): merge → bounds → filter → nesting → stash-only → stack cap → overlap. Nesting is
  by `Grid.owner`: a container fits only a strictly larger outer area and never its own grid. Grids are `cells`
  (footprint, rotation) or `slots` (one item per cell, never rotated: pockets, belt, scroll case, coin purse).
* **Stack caps**: `maxStack`, or the owning container's `stackLimit` when larger (`coin_purse` 1000); `moveItem` moves what
  fits, `quickMove`/`stow` split into capped stacks with fresh ids. Identical stackables merge whatever their provenance;
  a mixed stack records its found units (`foundUnits`), so the run summary stays exact (amended: stacking fix).
* **Local armour affixes**: `armor` affixes on items with an `armor` block raise that piece only
  (`itemArmor(item) × covers[part]`); on jewellery or belts they are the global `armor` stat.
* **The secure pouch** is single, created by `createHero`, equipped for good and refused by every move
  (`slot_blocked`); `VillageState.pouchLevel` owns its size (2×2 → 3×3, `upgradePouch` resizes the grid in place);
  `loseCarried` keeps it and its contents (ADR 0007).
* **The lantern hangs on the belt**: a `lantern` in a belt quick slot gives only `lightBonus`/`searchPower` (first
  one only, none while one is held), so the gravedigger can carry it beside the two-handed shovel; it is not a combat
  action (GDD §5.1 ruling).
* **`sortGrid(state, gridId, by)`** repacks a `cells` grid first-fit in a deterministic order (kind, footprint, name,
  rarity; or size/name/value), merging stacks, falling back to largest-first, `no_space` when neither fits.
* Equipment changes recompute stats with the run context and cap HP/essence without refilling (ADR 0013); losing a
  scroll slot with a prepared scroll seals the slot instead of refusing or displacing anything (ADR 0022).

## Consequences

* The UI never reimplements a rule, and tests include a seeded grid fuzz and a 6000-action state fuzz asserting
  item conservation, failed ⇒ unchanged and JSON-clean state.
* `canPlace` costs a real move plus rollback per hover; fine at grid sizes, but not free.
* Dry-run equality depends on every mutation going through `Tx`; a direct write in an action would break it silently.
* Pre-change saves keep the old belt filter (no `lantern`), so a save compatibility step is needed once saves ship.
