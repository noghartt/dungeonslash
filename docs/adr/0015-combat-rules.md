# ADR 0015: Combat rules of record — one call = one turn, one rng stream, vital parts, truthful intents

* Status: accepted (refines ADR 0004)
* Date: 2026-11-28

## Context

ADR 0004 fixed the shape (pure engine, events, same seed ⇒ same fight) but left open what one `next()` resolves, where
randomness comes from, how deaths work for each side, and what the balance targets are. The engine in
`src/sim/combat/` settled these; `docs/systems/combat.md` §1–§10 holds the full rules, tables and the measured
balance. This ADR records the decisions that other areas (run flow, battle scene, audio, UI) rely on.

## Decision

* **One call = one combatant's turn** (`next(state, hero, ctx)`, `src/sim/combat/index.ts`): `turnStart`, the
  start-of-turn work of statuses (ticks), then the action or the loss of it (`turnSkipped`). The first call opens the
  fight (`combatStart`, opening line, horror stress, first `intent`s) and may end it; the call that ends it returns
  `combatEnd`; afterwards `[]`. ATB gauges (0..1000) advance to the first full one; ties go to the hero. Commands
  (`flee`, `useBeltItem`, `castScroll`; max 8) are queued and consumed at the hero's next turn before tactics.
* **One rng stream.** Every roll draws from `CombatState.rng`, seeded by `createCombat` from `CombatContext.seed`
  (`sim/run` derives it per room and attempt, never from `run.rng`); the `GenContext` argument only mints ids.
  `CombatState` is plain JSON and resumes exactly from a save after any `next()`.
* **In-fight bonuses target stat keys only** (`StatusDef.bonus`, timed buffs, lost parts, boss phases): attributes
  are folded once by `computeStats` before the fight. The hero's uncollapsed layers are kept in `tally.heroLayers`, so
  conditional modifiers go through `contextualStat` exactly and a resumed fight computes the same numbers (ADR 0013).
* **Death differs by side.** A creature dies when a **vital part** reaches 0 (limbs at 0 are mangled and pass 50 %
  to the trunk; loss of a part weakens by role and disables only *special* skills, every creature keeps a plain
  attack). The hero goes to **Death's Door** at head/torso 0 and dies only to a blow that fails `deathblowResist`.
  **DoT ticks never roll the deathblow.** **Bosses cannot die with a phase unseen**: the killing blow triggers the
  next phase instead. Creatures have no stress bar (stress "damage" delays their gauge, only versus tagged targets).
* **Truthful intents.** An enemy announces its next action at the end of its own turn (`intent`, with targets in
  order for flurries) and re-announces after any turn that made it impossible, so the HUD plates never lie.
* **Prose is hashed, not rolled**: log lines are picked by a hash of (seed, turn, event index), so adding a line
  cannot change an outcome.
* **Hero-side ranks** (contract-2): a summon stands at rank 1, the hero steps to rank 2; enemy melee then hits the
  summon, reach and missiles may pick the hero (weight 2:1); at most one summon on the hero's side.
* **Flee**: `clamp(fleeChance − 5 × (enemies − 1) + 10 × failed attempts, 5, 95)`; 0 where `canFlee` is false (bosses),
  a leg is ruined or `berserker_heart`; failure costs the turn and 8 stress. After a successful flight the *run* undoes
  the step (`finishFight` in `src/sim/run/fight.ts`, contract `AfterFight`): the fight's XP so far is kept, the
  node is marked unvisited, `run.position` returns to `run.previous`, the room is cleared and the status is `map`.
  Entering the room again pays light and hunger again and restarts the fight with enemies at full strength from the
  seed `hashSeed(run.seed, depth, nodeId, 'fight', attempt)`; wounds, stress, spent items and burnt light are kept.
  A defeat makes `advanceCombat` call `die` itself, with the cause and killer from the engine's `death` event.
* **Default tactics per origin** (`defaultTactics`, `src/data/skills/tactics.ts`): a shared survival block (vials on
  Death's Door, bleeds, laudanum at stress ≥ 85) then an origin list; the fallback is the best usable weapon skill and
  never spends ammo or picks a stance. They are what the balance table is measured with.
* **Balance targets** (brief): standard fight ≈ 90 % with attrition, elite ≈ 65–75 %, first boss ≈ 50–60 % at level 4
  with supplies. `balance.test.ts` asserts wider bands on every run; `pnpm sim:balance` reads the bands from the
  `balance-targets` block in `combat.md`. Knobs live in `src/sim/combat/tuning.ts`.

## Consequences

* The battle scene animates a batch per call and pauses trivially; the hero's mirror (`hero.body`, stress, belt,
  charges) is current after every call, so a save between calls is valid.
* Measured now: fresh starters win 98–100 % of depth-1 fights, third fight in a row 88–95 %, elites 62–79 %, the
  Ossuary boss 47–72 % (hunter strongest). Depths 2–3, endless depths and **the Cathedral (elite, Vicar) are
  only sanity-checked**: under-equipped heroes lose most of them (Vicar 2–45 %); expect to lower `scaling` once gear
  tiers (`sim:balance` `l8`/`l12`) are run in Phase 4.
* Limb attrition, not single fights, is the main killer; vials between fights are worth more than in them.
* `intent` truthfulness and the "never disarm" data test constrain content authors.
