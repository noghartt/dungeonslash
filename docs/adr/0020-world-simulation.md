# ADR 0020: World simulation — label-seeded level DAGs, one expedition flow, ordered room ticks, a patched-up death

* Status: accepted (extends ADR 0007)
* Date: 2026-11-28

## Context

GDD §2, §9 and §10 describe the loop around the fights: a level map to choose a path through, rooms with text
choices, light and hunger as clocks, extraction or death, and a village that sells and heals. It had to be
deterministic (ADR 0004), resumable from any save, and testable by a bot playing whole expeditions. Rules, tables and
numbers live in `docs/systems/world.md` (code: `src/sim/dungeon/`, `src/sim/run/`, `src/sim/village/`; content:
`src/data/dungeons/`, `src/data/shops/`, `src/data/events/`).

## Decision

* **Seeds derive from labels, never from a running stream.** Run `hashSeed(state.seed, 'run', meta.expeditions)`;
  level `hashSeed(run.seed, 'level', dungeon, depth)`; room `hashSeed(run.seed, 'room', dungeon, depth, nodeId)`;
  fight `hashSeed(run.seed, depth, nodeId, 'fight', attempt)` (contract-2). A map or room therefore never depends on
  what happened before it. (The fight seed still carries an attempt number; it stays 0 now that a fled fight is passed, not restarted: ADR 0022.)
* **Levels are layered DAGs** (`src/sim/dungeon/level.ts`): 9–12 rows (+1 per three depths, max 12) of 2–4 nodes, the
  boss alone in the last row, a camp row of rests (one merchant) before it, edges start as a monotone staircase walk, so
  branches and merges appear by themselves, then second exits are added until the **variety rules** hold: on every road
  at least 70 % of the steps before the camp offer a choice, never two forced steps in a row, every road meets an elite,
  shrine or event, and on depth 1 an elite is never the only way on. A planar layered map cannot satisfy that, so
  **edges cross only where the variety rules need it, between adjacent columns, minimised** (the best of 8 valid
  candidates, ≈ 4.7 short crossings a map; a guaranteed-valid fallback exists and `generateLevel` throws rather than
  return an invalid map). Elites are revealed three rows ahead. Room types are rolled from `DungeonDef.roomWeights`
  under placement rules (row 0 is combat, normally at least one elite per level (forced onto a mid-level combat node when none was rolled), no merchant/elite/rest under its own kind,
  at most one exit). `validateLevel` is the contract and is asserted over thousands of generated maps.
* **One expedition flow** (`src/sim/run/`): `enterDungeon` → [`moveTo` → `resolveRoom`* / `advanceCombat`* → loot →
  `leaveRoom`]* → boss → `aftermath` (`descend` keeps everything and builds the next level, or `extract`). Every public
  action validates first and changes nothing on failure (a refused move does not leave the room); every *successful*
  one ends with **`settleHero`**: part HP and essence are clamped to the current maxima (never raised, ADR 0013) and
  prepared-scroll slots follow `scrollSlots`: they grow at once and trim only trailing empty ones, and a scroll beyond
  the count stays where it is, sealed (ADR 0022). `settleHero` does nothing while a fight runs.
* **Entering a room ticks in a fixed order**: light −6 (−3 with `lantern_bearer`) → timed run buffs → hunger → wounds →
  persistent statuses (bleed, blight) → `roomEntered` triggers → carried curses → darkness stress; then the room is
  generated, `settleHero` runs, and combat/elite rooms and undetected traps act at once. Band of the *effective*
  light (run light + `lightBonus`) sets stress per room, ambush chance, a chance of one extra enemy and enemy levels
  (`src/sim/dungeon/light.ts`); loot gets better in the dark (`rollLoot`). A meal is due every 5–7 rooms; without a
  ration the hero starves (5 % max HP to the torso and 8 stress per room). **Damage over time never rolls the
  deathblow**; starvation and heart attacks can kill.
* **Rooms are `EventDef`s** (ADR 0016) plus built-in behaviour for chests (locked, mimic), traps (detected: they bar the way until disarmed, edged past or turned back from, ADR 0022, and stay detected for the level
  (`MapNode.trapDetected`, contract-9); or sprung),
  shrines, rest sites, exits and bosses (`src/sim/run/rooms.ts`). A check's chance is `clamp(50 + 5 × (score −
  difficulty), 5, 95)` and the chance shown is the chance rolled. Items, coins and loot go to the room's **loot pile**
  (grid `loot`, grown in place by four rows until everything fits, so nothing is silently dropped).
* **Death and extraction as implemented** (ADR 0007 holds): death loses everything carried but the pouch (carried coins
  included) and gains a random negative trauma; extraction (after a boss, in an `exit` room, or by `return_bell` anywhere outside a
  fight) banks carried coins and reports only items `foundThisRun`. Coins found in a dungeon stay `gold_coins` *items*
  until extraction or the return. **New: the Gravedigger patches a dead hero up**: every wound the Surgeon could mend is
  mended (severed limbs and lost eyes stay), stress is wrung down to at most 50, HP is 25 % to the torso, a little to
  the head and 25 % spread; level, XP and tree are kept. Without it one death locked the hero out of the game
  (three mangled limbs, stress 130, no gold). `return_bell` is an Apothecary staple, always for sale. A boss kill
  records `progress` and unlocks the next MVP dungeon; `returnToVillage` heals, restocks and counts the expedition.
* **Village actions are atomic by snapshot** (`transact`, `src/sim/village/util.ts`): the state is cloned first and
  restored on failure or throw. Prices are whole-gold per unit: buying is `⌈value × buyPct⌉`, selling `⌊value × sellPct⌋`
  (≥ 1) times units, and buyback returns at exactly the sale price per unit, so sell-then-buy-back is gold-neutral.
  Stock tier is `1 + deepest boss killed` (max 10). The peddler trades only in carried coins.
* **A bot and invariants test the whole** (`src/sim/run/bot.ts`, `invariants.ts`, `expedition.test.ts`): after every
  step the state is JSON-clean, grids and bodies valid, item ids unique, ranges respected, room phase ⇔ fight; the same
  seed gives the same final state. `pnpm sim:fuzz` drives the same API (ADR 0010).

## Consequences

* The same seed reproduces a map, a room or a fight regardless of path; saving between any two actions is safe.
* Two rollback mechanisms coexist: the inventory `Tx` (ADR 0014) and the village snapshot clone, plus the store's own
  draft (ADR 0012). A village action therefore clones the state twice in the app; fine now, a cost with large stashes.
* The death patch softens ADR 0007's "gear is the stake" only in body and mind; the loss of gear and coins is intact.
  Left free it would have been an incentive (with an empty kit, dying mends every mendable wound and caps stress at 50
  for the price of one trauma, cheaper than the Surgeon plus the Chapel); it is therefore billed (ADR 0007 addendum). Whether that is too soft is a Phase 4
  balance question.
* Bot statistics at landing (160 expeditions, four origins): 148 deaths, 12 extractions, 6 boss kills, maximum depth 1,
  mean final level 2.2. They show the flow works end to end, not the intended difficulty; run-length attrition
  (deathblows on head or torso with 20–60 HP left, the third fight in a row) is an open combat/balance item, and
  combat rooms were already shifted to weights 34/36 for pacing.
* The third dungeon (the Drowned Abbey) exists as data with `available: false`; its card is driven by that flag.
* `settleHero` can leave a scroll prepared beyond the slot count between rooms with full bags; the next room settles it
  before any fight, so it can never be cast.
