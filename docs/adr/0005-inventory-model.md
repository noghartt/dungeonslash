# ADR 0005: Grid inventory, nested containers, belt-only combat use, secure pouch

* Status: accepted
* Date: 2026-11-28

## Context

The design asks for RE4/Tarkov-style inventory pressure plus Tarkov "modal" containers and stash expansion.

## Decision

* An item instance has `{ id, baseId, rarity, affixes, stack, rotated, ... }` and lives in exactly one **location**:
  a grid cell `(containerId, x, y)` or an equipment slot. Grids are `{ id, w, h, filter?, items: placement[] }`.
* Placement validity: in bounds, no overlap, filter accepts the item, container-in-container rule (inner item's
  outer size must be smaller than the container's outer size), stack merge when same stackable base.
* Hero grids: `pockets` (4×1×1), backpack grid (from the equipped backpack), belt quick slots (from the belt;
  1×1-or-larger slots that accept only consumables/torches/ammo), secure pouch. Container items own their inner
  grid (opened in a modal).
* **Only belt items and prepared scrolls are usable in combat.**
* Death clears everything except the pouch grid.
* Stash: 10×12 base, +4 rows per Vault upgrade up to 10×40.

## Consequences

* All inventory logic is pure functions on serializable grids — easy to test and to drive from the drag-and-drop UI.
* The UI must show validity while dragging (green/red cells) using the same `canPlace` used by the sim.
