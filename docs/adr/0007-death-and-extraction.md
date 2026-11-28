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
