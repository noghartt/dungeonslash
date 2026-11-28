# ADR 0013: Stat layering — flat → increased → more, percent-bonus stats, contextual stats, build changes never refill

* Status: accepted
* Date: 2026-11-28

## Context

GDD §3.3 asks for PoE-style layers, and every system feeds the same numbers: tree, gear, wounds, traumas, statuses,
light, run buffs. Two things went wrong on paper: stats that start at 0 and mean "×(1 + V/100) somewhere else"
(damage, damage taken, magic find) do not fit `base × (1 + inc) × more`, and per-hit conditionals ("20 % increased
damage vs beasts") cannot be folded into a stat that is computed once. Swapping +HP gear or tree nodes must also not
be a healing exploit. Rules and tables: `docs/systems/character.md` §2–§6.

## Decision

* **One pipeline, `computeStats(hero, ctx?)`** (`src/sim/stats/compute.ts`): rules → attributes → stats →
  clamps/rounding → per-part armour. A layer is `(base + Σflat) × max(0, 1 + Σincreased/100) × max(0, Π(1 + more/100))`
  (`applyModifiers`). Every source is a `Bonus` of `Modifier { target, kind: flat | increased | more, value, when? }`
  tagged with a `ModSource` for tooltips: origin, level, tree, items/affixes/runes/sets/synergies
  (`equipmentBonuses`), carried items, body (`bodyBonuses`), run buffs, light band.
* **Percent-bonus stats** (`PERCENT_BONUS_STATS`: `physDamage, spellPower, damage, damageTaken, healingReceived,
  stressDealt, magicFind, goldFind, xpGain`) use `(100 + base + Σflat + Σincreased) × max(0, Πmore) − 100`: `increased` adds
  points like `flat`, only `more` multiplies. Item data therefore writes "+15 % spell power" as flat 15.
* **Conditional modifiers (`when`) are never folded** into `stats`; `computeStats` returns them in
  `ComputedStats.conditional` and the breakdown keeps layers uncollapsed. **`contextualStat(computed, stat, extra)`**
  rebuilds the stat from the unconditional layers plus the conditionals the caller says hold right now (target tags,
  light band, own HP %), so a `more` stays separate from an `increased`: glass_cannon 40 % more + 20 % increased vs
  beasts = (100 + 20) × 1.4 − 100 = 68. Combat uses it per action (ADR 0015).
* **Relic keystones are deduplicated.** A relic with a keystone rule flag also grants that keystone node's whole
  bonus as a part with source id `keystone:<id>`; `collectModifiers` skips it when the node is allocated or another
  relic already gave it (two Vicar's Covenant rings count the keystone once).
* **Build changes clamp, never refill** (`reconcileStatChange`, `src/sim/stats/reconcile.ts`): after any change of
  `maxHp`, `maxEssence` or `scrollSlots`, parts above their new maximum drop to it, essence is clamped, a higher
  maximum heals nothing, prepared-scroll slots grow at once and trim only trailing empty ones; an occupied slot beyond the new count is
  *sealed*, never displaced (ADR 0022). The change always succeeds. Used by `allocateNode` / `refundNode` / `allocatePath`; equipment changes apply the same
  rule inside their own undo log (`src/sim/inventory/state.ts`, ADR 0014).
* **Tree actions take the run's `StatContext`** (`{ light, buffs }`), so buffed maxima and scroll slots count when
  a node is refunded mid-expedition (`lethe_water` in `sim/run` must pass it). Without it the hero is judged unbuffed.
* Per-part armour is the piece's own armour × coverage plus the global `armor` layers (local affixes: ADR 0014).

## Consequences

* One place explains any number: `statBreakdown` lists every modifier with its source.
* Authors must know which stats are percent-bonus stats; a wrong flag silently changes the maths.
* The no-refill rule makes gear swapping safe but also stops a legitimate "swap to a +HP helmet, then heal" plan
  from working without a potion — by design (GDD §4, attrition).
* Callers must compute `before`/`after` with the same context; a missing context on a tree action is a silent
  under-count, not an error.
