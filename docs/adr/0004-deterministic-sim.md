# ADR 0004: Deterministic, DOM-free simulation; combat resolved one action at a time

* Status: accepted
* Date: 2026-11-28

## Context

Combat is automatic and must be watchable with rich animation, but rules must be testable and balanceable by
running thousands of fights headless. Parallel teams build rules, renderer and UI at the same time.

## Decision

* `src/sim/` is pure TypeScript with no DOM access; all randomness via seeded `core/rng.ts`.
* Game state is one serializable `GameState`; content referenced by ID.
* The combat engine exposes `next(): CombatEvent[]` — it resolves exactly one action (or one tick of statuses) and
  returns a typed, ordered list of events (`turnStart, skillUsed, hit, miss, dodge, damage, partDamaged, wound,
  dismember, statusApplied, statusTicked, stress, affliction, virtue, deathsDoor, death, loot, combatEnd, log …`).
  The battle scene animates them, then calls `next()` again. Player commands are queued with
  `engine.command(cmd)` and consumed deterministically.
* A headless `simulateFight(hero, encounter, seed)` exists for tests and balance tooling.

## Consequences

* Renderer and sim can be built in parallel against `CombatEvent` types.
* Animations never decide outcomes. Pausing is trivial (stop calling `next()`).
* Balance can be tuned by scripts that run many seeded fights.
