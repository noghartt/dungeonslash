# World systems — dungeons, rooms, runs, village

Owner: sim-world. Code: `src/sim/dungeon/`, `src/sim/run/`, `src/sim/village/`; data: `src/data/dungeons/`,
`src/data/shops/` (text events: `src/data/events/`, content-events). GDD §2, §9, §10; ADR 0004, 0007.

Every number below is a named constant or a table in code; this page says where.

## 1. Level generation (`sim/dungeon/level.ts`)

A level is a seeded layered DAG: `generateLevel(dungeon, depth, seed)`; the seed of level `d` of a run is
`hashSeed(run.seed, 'level', dungeon, d)`, so maps never depend on what happened before.

| Step | Rule |
|---|---|
| Rows | `rng.int(def.rows)` + ⌊(depth − 1) / 3⌋, clamped to [rows.min, 12]. Ossuary 9–12, Cathedral and Abbey 10–12. |
| Width | Rows 0 … rows − 2: 2–4 nodes (`def.nodesPerRow`), +1 with 25% from depth 3 (max 4). Last row: the boss alone. |
| Edges | Between two rows a monotone "staircase" walk: start at both left nodes, then step right in the upper row (30%), the lower row (30%) or both (40%), linking the current pair each time. Every node has ≥ 1 edge in and out. Then every single-exit room gets a second exit to a neighbouring column that crosses nothing; if the **variety rules** still fail (a planar layered map can give a choice in at most `lower − 1` rooms of a row), the cheapest crossing exits are added one at a time until they hold. Of the first 8 valid candidates (each its own seeded attempt) the one with the fewest crossings is kept (≈ 4.7 short adjacent "X" crossings per map on average; if no candidate were valid, a fallback gives every room before the camp two exits, which always is). |
| Variety (#661) | On EVERY road, ≥ 70% of the steps before the camp row offer a choice (≥ 2 exits) — a per-road minimum count by DP (rev-sim #690); never two forced steps in a row (camp row → boss excepted); every road from the entrance to the boss meets at least one elite, shrine or event (dull roads get a plain room turned into an event); on depth 1 an elite is never the only way on — from every non-elite room some road to the boss avoids elites (#709). Checked by `varietyProblems`, part of `validateLevel`; tested over 500 seeds. |
| Camp row | Row `rows − 2` is all `rest`, except column 1 of a row of ≥ 3 nodes which is a `merchant` (unless its parent is one). |
| Boss | Row `rows − 1`, id `bossId`. |
| Reveal | Rows 0–2 and the boss are revealed at start; entering a room reveals everything up to 2 rows below it, elites up to 3 rows below (#709); `reveal: map` effects reveal all. |
| Jitter | `jx` ∈ ±0.35, `jy` ∈ ±0.3 (hand-drawn look). |
| Flood (ADR 0029) | Only where `DungeonDef.flood` is set (the Drowned Abbey): a node is `flooded` with `floodChance` = 30 % + 8 % × (depth − 1), at most 55 %; never in row 0, never a rest, merchant, exit or the boss. Decided by `hashSeed(level seed, 'flood', dungeon, depth, nodeId) % 100`, not by the level's rng stream: maps of dungeons without a flood are generated exactly as before. |

Room types of rows 1 … rows − 3 are rolled from `DungeonDef.roomWeights`, filtered by placement rules:

| Type | Ossuary w | Cathedral w | Abbey w | Placement rules |
|---|---|---|---|---|
| combat | 34 | 36 | 36 | row 0 is always combat |
| elite | 8 | 9 | 9 | from row ⌊0.35 · rows⌋; never below an elite; ≤ 2 + ⌊depth/2⌋ per level; **at least one per level** (forced on a mid-level combat node when none was rolled) |
| treasure | 9 | 9 | 9 | from row 1; never below a treasure; ≤ 1 per row |
| curio | 14 | 11 | 11 | from row 1 |
| trap | 8 | 7 | 8 | from row 1 |
| shrine | 5 | 7 | 6 | from row 2; ≤ 1 per row |
| rest | 6 | 6 | 6 | from row 3; never below a rest; not in the row before the camp row |
| merchant | 4 | 4 | 4 | from row 2; never below a merchant ("no two merchants in a row"); ≤ 2 per level, ≤ 1 per row |
| event | 10 | 12 | 12 | from row 1 |
| exit | 2 | 2 | 2 | from the middle row; ≤ 1 per level; not in the two rows before the camp (rare: ≈ 15–25% of maps) |

`validateLevel(map)` returns problems: duplicate ids, rows out of range / empty / > 4 nodes, columns not 0..n−1, boss
missing / not alone in the last row / with exits, edges skipping rows or to unknown nodes, duplicate edges, dead
ends, nodes unreachable from row 0, nodes that cannot reach the boss, jitter out of range, and the variety rules
(`crossingCount` reports crossings for the drawing; they are no longer a validity problem).
The tests generate thousands of maps (3 dungeons × depths 1–8 × 60 seeds) and assert an empty list.

Dungeon cards (contract-6): Ossuary `recommendedLevel` 1, `dangerTier` 1; Crimson Cathedral 4 / 2 (tuned as the second
dungeon, one tier after the Ossuary at equal depth); Drowned Abbey 12 / 3 (the third, one tier after the Cathedral).

**What opens a dungeon** (`isDungeonUnlocked(state, id)`, sim/run; ADR 0029): it is listed in
`village.unlockedDungeons` (the Ossuary from the start; the Cathedral after any boss kill, see §5), or its own rule
holds — `DungeonDef.unlock: { dungeon, depth, hint }`, true when `village.progress[dungeon] >= depth`. The Drowned
Abbey's rule is the first boss of the Crimson Cathedral. The rule is read from `progress`, so a save made before the
abbey existed opens it without a migration; `enterDungeon` writes the id into `unlockedDungeons` on first entry, and
`recordBossKill` when the rule comes true (with a log line). The Gate shows `hint` on the locked card.

## 2. Light, hunger, darkness (`sim/dungeon/light.ts`, `sim/run/flow.ts`)

Light starts at 100 and loses `LIGHT_DECAY_PER_ROOM` = 6 per room entered (and whatever the fight burns: the
combat engine reports `CombatState.light`). Band checks use the **effective light** = run light + the hero's
`lightBonus` (lantern, torch, tree), clamped 0..100.

| Band (effective light) | Stress per room | Ambush base % | Extra enemy chance | Enemy levels |
|---|---|---|---|---|
| radiant ≥ 76 | 0 | 3 | 0 | +0 |
| dim ≥ 51 | 1 | 8 | 5% | +0 |
| shadowy ≥ 26 | 3 | 15 | 15% | +0 |
| dark ≥ 1 | 6 | 25 | 30% | +1 |
| pitch black 0 | 10 | 40 | 50% | +2 |

Better loot in the dark is applied by `sim/items.rollLoot` from the light value (rarity, +1 roll at dark /
pitch black). `ignore_darkness_stress` skips the darkness stress.

**Ambush** (combat and elite rooms only): `clamp(base − 1.5 × (PER − 10) + ambushChance stat, 0, 75)` %;
`cannot_be_surprised` → 0. Otherwise the hero surprises the enemies with
`clamp(4 + 2 × (PER − 10) + (light ≥ 76 ? 6 : light ≥ 51 ? 3 : 0), 0, 40)` %. Bosses never ambush.

**Per room entered**, in order: light −6 (−3 with `lantern_bearer`) → in a **flooded** room (`roomFlood(run)`, ADR 0029)
`floodLightLoss` more (`flood.lightLoss` 4; 2 with `lantern_bearer`) and the room's log line → run buffs with `roomsLeft` tick → hunger → wounds tick (`tickWounds`:
infection, sepsis, timed wounds) → persistent statuses tick (bleed, blight) → carried curses
(`carriedStressPerRoom`, e.g. `cursed_idol`) → the build's `roomEntered` triggers (`grave_pact`: +3 stress) →
darkness stress. Damage over time never rolls the deathblow (it wears the hero down to Death's Door); starvation hits
and heart attacks can kill (cause `starvation`, `heartAttack`).

**Loadout warnings** (`loadoutWarnings`, the Gate): severe only for what is likely to kill — no weapon, no rations,
no belt, a badly hurt or afflicted hero, stress ≥ 90, mangled limbs or sepsis. The light meter is the expedition's own
torch (starts lit at 100, refuelled by `torch_bundle`; a held torch / lantern only adds `lightBonus`), so missing torch
bundles is a plain warning (`no_light` without bundles and without a light source, `no_torches` with one). No origin's
starter kit triggers a severe warning (tested).

**Hunger**: a meal is due every `nextMealAt` ∈ 5–7 rooms (rolled again after each meal). A ration is eaten
automatically; without one the hero is **starving**: each room 5% max HP to the torso (`STARVATION_HP_PCT`) and
+8 stress (`STARVATION_STRESS`) until fed (`ration` used or a rest).

**Heart attack outside combat** (stress reaches 200): the torso's remaining HP is dealt (Death's Door), stress
−50; already on Death's Door → death (`heartAttack`).

## 3. Encounters (`sim/dungeon/encounter.ts`)

`rollEncounter(dungeon, depth, kind, light, rng)`: weighted pick among sim-combat's `ENCOUNTERS` of that dungeon and
kind usable at the depth (endless depths reuse the deepest tables); fallback when no table fits: 2–3 enemies at
depth 1, 2–4 at depth 2, 3–4 deeper (elite rooms: the dungeon's elite + 1–2), ordered by preferred rank. Level =
depth + the band's enemy levels (bosses: depth). Darkness may add one more enemy in the next free rank. Bosses:
`DUNGEON_BOSSES[dungeon][(depth − 1) % n]` (n = the dungeon's bosses: three in the Ossuary and the Cathedral, one in
the Drowned Abbey, whose Abbess is the boss of every level and gains a phase per level instead: sim/combat, ADR
0029), encounter id `boss_<bossId>`.

## 4. Rooms (`sim/dungeon/rooms.ts`, `sim/run/rooms.ts`)

`generateRoom(state, nodeId)` is seeded by `hashSeed(run.seed, 'room', dungeon, depth, nodeId)`; `roomPrompt`
turns the room into a `RoomPrompt` with `RoomChoice`s (enabled / disabled reason / check chance / hint), and
`resolveRoom(state, choiceId)` applies one. Every room can be left with `leaveRoom` unless a fight is running or
the boss has not been fought. Choice ids already taken are kept in `RoomState.used` (greyed out).

### 4.1 Checks

`score` = Σ listed attributes (mode `sum`, default) or the best one (mode `best`) + `stat / 5`;
**chance % = clamp(50 + 5 × (score − difficulty), 5, 95)**. Difficulties: one attribute 10 easy / 13 medium /
16 hard; two summed 20 / 26 / 32. The chance shown on the choice is the chance rolled.

### 4.2 Requirements and prices (contract-2, contract-3)

`item` (carried; `consumesItem` spends one), `gold` (a PRICE in carried coins, taken on choosing unless
`consumesGold: false`), `hp` (a PRICE paid exactly: the torso first — down to 0, Death's Door but never death — then
legs, arms and head kept at ≥ 1 HP while possible; no wound, no deathblow roll; disabled when total HP ≤ price), `attributes`, `flag` / `notFlag`, `trauma`, `origin`, `lightBands`,
`stressMin` / `stressMax`. Events can also be gated at spawn time with `requiresFlag` / `excludesFlag`; `once`
events appear at most once per expedition.

A disabled choice always carries `disabledText` (contract-10): the missing requirement in the player's words,
"Needs a Crypt Key", "Needs 30 coin on you (you carry 12)", "Needs WIL 13 (you have 10)", and for story tokens
the words of `FLAG_NEEDS` (src/data/events/flags.ts), "Needs the dying hunter's wax-sealed tin". It never says "Not here".

**Risk is telegraphed** (R8, #907, contract-10). `RoomChoice.risks` lists what the choice's outcomes can do:
`fight` (a `combat` effect), `wound` (damage, a wound, a harmful status), `stress` (positive stress), `loss`
(items taken, light lost) and `curse` (a negative trauma or buff). Chained events (`next`) count fully: anything
reachable through any of their choices, followed path by path.
`risksOnFailureOnly` is set when only the failure branch is risky, so the UI can say "On failure: a fight". Content
rule (data test `depth-risk.test.ts`): no event that can be rolled at depth 1 may start an elite-tier or mimic fight.
The Quicksilver Trail (mimic) and the Toll-Keeper of the Charnel Arch (grave knight) therefore have `minDepth: 2`.
The treasure-room mimic is a separate case and is kept. src/data/events is owned by sim-world now.

### 4.3 Room table

| Room | Generated | Choices and rules |
|---|---|---|
| combat / elite | encounter + ambush roll | the fight starts on entry |
| boss | boss encounter | prompt "Face it" (time to use items), then the fight; cannot flee |
| treasure | chest event; locked 25% (+3%/depth, max 45%); unlocked chests are a **mimic** 10% (+2%/depth, max 25%) | `inspect` (PER + searchPower vs 12, once): reveals a mimic. Unlocked: `open`. Locked: `unlock` (spends a `crypt_key`) or `force` (STR check; failure hurts and the lock holds). Opening a hidden mimic → fight, hero surprised; a revealed mimic can be fought with the advantage (`fight`, enemies surprised) or left. Loot: `<dungeon>_treasure`, locked chests `<dungeon>_treasure_locked`. |
| curio | curio event (coffin, altar ×2, bookshelf, corpse pile, reliquary, skull niche) | `search` (PER + LCK + searchPower/5) for `curio_<curio>` loot, risk of wounds / blight / bleed / stress; an alternative (rite, pray, burn, drink, study); `leave` |
| trap | trap event; **detected** with PER + trapSense/5 vs 11 + ⌊depth/2⌋ (+1 shadowy, +2 dark, +4 pitch black) | never free (ruling R2): detected → `disarm` (two attributes, small reward), `edge` (one attribute, milder failure) or `back` (turn back to the previous node; the trap room stays armed and unvisited, and stays **detected**: `MapNode.trapDetected`, contract-9 — entering again offers the same choices at any light); `leaveRoom` / moving on are refused until one of them resolved. Undetected: it springs on entry (`_sprung`, an AGI reflex save). Failures: damage, heavy bleed, blight, fractures. |
| shrine | shrine event | `pray` (WIL + LCK gamble: boon / light / stress / curse), `offer_blood` (an HP price for a 3–4 fight boon), `desecrate` (STR (+WIL): valuables, or a trauma) |
| rest | rest event | `rest` (spends a ration: feeds, heals 35% max HP, −20 stress, stops light bleeding), `vigil` (no ration: WIL check, −15 stress and 10% HP or +8 stress); scroll slots can be prepared while in the room. A rest never mends wounds, so its prompt `notes` (contract-12) list each one with what would mend it (`woundNotes`): "Right leg mangled: a Field Surgery Kit could treat it — you carry none." A hero with no field surgery kit also gets a plain Gate warning, `no_surgery_kit` (#1059). |
| merchant | peddler stock (`stockShop('peddler')`) | trade with `buy` / `sell` (carried coins); `leave` |
| event | text event of `data/events` (fallbacks in `data/dungeons/rooms.ts`) | 2–3 choices, checks, outcomes; `next` chains continue in the same room |
| exit | rope ladder | `climb` (extract, method `exit`), `stay` |

Flat `damage` of room events scales with depth: × (1 + 0.25 × (depth − 1)) (`depthDamageScale`).

**The Drowned Abbey's own rooms** (ADR 0029; `ABBEY_ROOM_EVENTS`, every one `dungeons: ['drowned_abbey']`, appended
after everything else so the pools of the other dungeons are the same lists as before): three curios (an altar under
the tide, a barnacled reliquary, what the tide left), two traps (the sluice gate, hook lines: their failures deal
frost and **take light**), a shrine (the bell that fell), a rest (the ringers' loft) and a sea chest, next to the
shared ones; and ten text events of its own (`src/data/events/abbey.ts`: the tide clock, the choir that still sings,
the font of brine, the anchoress — her word, given for bread, opens the sacristy —, the wreckers' light, the bell
under the floor, the cellarer's ledger, the feeding pool (level 2+: it can raise the eel), the sacristy, the pilgrims
of the ebb).

### 4.4 Effects outside combat (`sim/run/effects.ts`)

damage (rolled part, elemental resists apply; `stress` damage goes to the stress bar) · heal (`pctMaxHp`,
`healingReceived`) · essence · stress (stress resist, resolve test, heart attack) · status (only `bleed` /
`blight` persist; same rules as the engine: resisted by resistBleed / resistBlight, a light bleed refreshes, heavy bleed
stacks to 2, blight to 5, the effect's duration kept) · cleanse · wound (`part`: id, `arm`, `leg`, random;
`eye` for eye wounds; injury chances − injuryResist percent points, sim/body `injuryChance`) · treatWound · light · feed · coatWeapon · extract · reveal · buff (run buff with `rooms` /
`fights`) · gold (`gold_coins` × (1 + goldFind%)) · xp (× xpGain) · item · loot (`rollLoot` with depth, effective light,
magicFind, goldFind) · removeItem · trauma · combat (an ENCOUNTERS id or a CreatureId → that lone creature at the
current depth) · flag. Items, coins and loot go to the room's **loot pile** (grid `loot`, 8 wide, from 4 rows, growing in place by 4 rows until everything fits).

## 5. Run flow (`sim/run/flow.ts`, `fight.ts`)

`enterDungeon` → run seed `hashSeed(state.seed, 'run', meta.expeditions)`, light 100, hunger 5–7 →
[`moveTo` → `resolveRoom`* / `advanceCombat`* → loot → `leaveRoom`]* → boss → **aftermath**: `descend` (next level,
new map, keep everything) or `extract(state, 'boss')`.

* **Fights**: seed `hashSeed(run.seed, depth, nodeId, 'fight', attempt)` (contract-2 F1). The fight's context carries
  the run's buffs and, in a flooded room, the water's own curse (`fightBuffs`: the `TimedBonus` `flood` built from
  `DungeonDef.flood`, "Knee-deep water": speed −6 % more, dodge −6; it lives in the fight's context only). `advanceCombat` resolves one
  action and, on the call that ends the fight, applies it:
  * victory → XP (`CombatResult.xp`, already scaled by xpGain), enemy loot + the room table (`<dungeon>_combat` /
    `_elite` / `_boss`, or `_treasure` after a mimic) into the loot pile; boss → `bossDefeated`, `progress[dungeon]`,
    next MVP dungeon unlocked, dungeons whose own `unlock` rule now holds unlocked (the Drowned Abbey, §1), +40 × depth XP; run buffs with `fightsLeft` tick (weapon oils are worn by the engine).
  * defeat → `die` (cause and killer from the combat's `death` event).
  * fled (contract-6, ruling R1) → the hero slips PAST the fight: he stays on the node, marked `visited` + `fled`
    (passed for movement, never fought again), no loot, no XP, `FLEE_STRESS` (10) stress; events `combatEnded
    { outcome: 'fled', fledNode }` then `stress { reason: 'fled' }`. Bosses cannot be fled.
* **Room XP**: 18 × depth per room left (`ROOM_XP_PER_DEPTH`), next to sim-combat's fight XP ×4 (`XP_MULT`); ruling
  #801: a depth-1 clear brings a new hero to level 3 by the boss room — the careful bot, who fights ~2.5 standard rooms
  on the way, arrives at level 3 in 68% of 1 200 first expeditions (mean 3.08); a hero who fights every room is level 3. The hero spends skill points between
  rooms (the build is locked only during a fight).
* **Resolved-room XP** (#935): a curio searched, a trap disarmed or edged past, an event seen through or a shrine
  used also pays `RESOLVED_ROOM_XP_PER_DEPTH` = 14 × depth, once per room, and so does a rest that is used
  (ration eaten or vigil kept, #1109). The neutral built-in 'leave' (walking
  past) pays nothing, and neither does an outcome that starts a fight: the fight pays its own XP, and a flight pays
  none. Named walk-away choices with their own effects are resolutions, so they do pay.

  This keeps a careful road from starving. Over 640 first expeditions:

  | bot | Warden arrivals after ≤ 2 fights at level 3+ | all arrivals at L2 / L3 / L4 |
  |---|---|---|
  | default | 75 % (192 of 256) | 64 / 308 / 2 |
  | fight-avoiding (`fightAversion` 6) | 71 % (219 of 308) | 89 / 297 / 0 |

  The default road does not reach level 4. Arrivals at level 3 and ≥ 90 % HP win the Warden 61 % (185 of 303) and
  61 % (177 of 290).
* **useItem** outside combat (map, rooms, village where allowed): meds need something to treat, `torch_bundle` adds
  light, `ration` feeds, oils coat the main hand (or `target.weaponId`; refused without a striking weapon — not a shield, catalyst or lantern), `return_bell` extracts, `lethe_water` refunds `target.nodeId`
  (checked with `canRefund`, then spent).
* **Extraction** (`canExtract` / `extract`): `boss` in the aftermath, `exit` inside an exit room, `return_bell`
  anywhere outside a fight (spends the bell). Carried coins are deposited; the summary lists items found this run.
* **Death** (ADR 0007; the summary lists timed conditions such as Death's Door recovery under `conditions`, not `wounds` — contract-7): `loseCarried` (everything but the pouch), carried coins lost, a random negative trauma, the
  hero is patched up by the Gravedigger: every wound the Surgeon could heal is healed (severed limbs and lost eyes stay
  — prosthetics), stress is wrung down to at most 50 (`DEATH_STRESS_CAP`), statuses cleared, HP 25% to the torso,
  some to the head, 25% spread — level, XP and tree kept. Without this a single death (three mangled limbs, stress
  130, no gold for the Surgeon) locked the hero out of the game: the bot never recovered from its first death.
* **Burial kit** (R4b, #709, contract-8; R6 #907): the Gravedigger also leaves a `rope_belt` and a `satchel` (so it
  can be carried: a naked hero has 1×1 pockets), `rusted_shortsword`, `tattered_robe`, 1 `ration`
  and 1 `torch_bundle` in the stash, flagged `charity` (merchants pay at most 1 gold a unit; charity stacks only with
  charity); a piece that does not fit the stash is put on the naked hero instead (equipment slots, pockets) and the
  log says so — nothing in the stash is ever displaced. A dead-broke hero of any origin can walk back in armed. Every
  origin's kit tools are shop staples, and the market always sells the cheapest base of every weapon type and armour
  slot (`cheapestPerClass`, derived from the item data; a class whose only base drops deeper — the scythe — is sold at
  that base's item level) (R4a). The field surgery kit is a staple at the Apothecary as well as at the Surgeon
  (#1109): supplies are looked for where supplies are sold.
* **Death debt** (ruling #376, contract-4; softened by R7 #907, contract-10). The patch-up is not free. The
  Gravedigger bills `DEATH_FEE_PCT` = 50 % of what the Surgeon (the `surgeonCost` of each mended wound) and the
  Chapel (`stressReliefPrice` of the stress taken off) would have charged, and at least `DEATH_FEE_MIN` = 25 gold.
  - He takes at most `DEATH_FEE_BANK_SHARE_PCT` = 50 % of the banked gold toward it, `floor`ed (`gold` event
    `deathFee`). The rest becomes `village.debt` (`debtAdded`).
  - The debt never exceeds `DEBT_CAP` = 300. Whatever would go beyond the cap is written off, and the log says so.
    An older save that owes more is capped at its next settlement (a deposit, a sale or a death), before anything else.
    `RunSummary.deathFee` is the fee actually charged (`feePaid + debtAdded`).
  - Every later gain of banked gold pays `DEBT_REPAY_SHARE_PCT` = 50 % of it, rounded up, to the debt; the rest
    reaches the Vault. This covers coins deposited on extraction, on return or at the Vault (`debtRepaid` before
    `deposited`; the summary's `gold` is what was actually banked, `debtRepaid` what went to the debt) and the
    proceeds of sales in village shops.
  - While in debt, village buy prices are +10 % (`DEBT_PRICE_PCT`; the peddler does not care).
  - Example: an empty Vault, 50 owed, a ruby sold for 28: 14 pays the debt (36 left), 14 is banked.

  So a death still costs half a proper treatment, the lost kit and a trauma. It never beats paying the Surgeon, a
  broke hero is never stuck, and one death never empties the Vault.
* **Permadeath** (post-MVP, ADR 0028; `GameState.mode === 'permadeath'`, set only by `newGame({ mode })`, missing =
  standard): `die` loses the carried gear and coins as above, then stops — no trauma, no patch-up, no fee or debt, no
  burial kit (`dieForGood`). The run ends `dead` with `RunSummary.permadeath = true` and the log line "No one comes
  down for you. The dead stay dead."; `returnToVillage` refuses (`invalid`). `isFallen(state)` and
  `fallenRecord(state)` (`src/sim/run/permadeath.ts`) give the app what it needs to erase the save and write the
  Graveyard entry (`src/app/graveyard.ts`). The bot, `sim:fuzz`, `sim:balance` and `sim:expeditions` play standard.
* **returnToVillage**: deposit coins (pouch coins after a death), clear `foundThisRun`, full HP (mangled limbs stay
  at 0 until treated), statuses and the Death's Door recovery cleared, the virtue fades, `meta.expeditions` + 1,
  shops restocked.

**The company** (post-MVP hirelings, ADR 0030; `src/sim/party`, called from the flow at fixed points — every hook
returns at once when nobody is hired, so a hero alone plays the same rolls as before):

| When | What (`sim/party`) |
|---|---|
| `enterDungeon` | `payWages`: each wage leaves banked gold in formation order; whoever cannot be paid does not march and **leaves the company for good** (the Gate's loadout check warns: `company_unpaid`, severe). |
| the hero eats: a meal is due (`enterRoomTicks`), a ration from the pack before it is (`feed` effect), the meal of a rest | `feedCompany`: one ration each from the hero's bags, in formation order — the hunger clock is shared, so it cannot be reset on one mouth. Unfed: +10 stress and 5 % of max HP off the torso (never below 1). While the hero starves, every room is such a meal. |
| `startFight` | `partyForFight`: a copy of members and formation goes into `CombatContext.party`. |
| after every `advanceCombat` | `mirrorCompany`: part HP, conditions and stress of each hireling are copied back; kills are credited. |
| a fight ends | `companyAfterFight`: the dead leave the company (`run.fallen`, fate `dead`), the broken desert on a victory or a flight (`deserted`), the formation follows the ranks the fight ended in, and on a victory every survivor earns 60 % of its XP. |
| a rest is used | `restCompany`: whoever ate at the rest's meal (the row above: charged once) mends 35 % of max HP, −20 stress; whoever went hungry, and everyone on a vigil, 8 % and −6. |
| `treatHireling(itemId, hirelingId)` | a public action (dungeon, outside a fight): a carried consumable used on a hireling; refused when it would do nothing. |
| `die` | `companyWhenHeroFalls`: each hireling gets out with `clamp(60 − 5 × (depth − 1) − 15 if stress ≥ 70 − 20 if a leg is ruined, 10, 90)` %, rolled from `hashSeed(run.seed, 'company-escape', depth, position, id)`: `escaped` (still hired, +25 stress) or `lost`. |
| `extract` | `RunSummary.company`: the fallen and, for everyone still marching, `returned`. |
| `returnToVillage` | `companyHome`: everything but a severed limb restored, −30 stress, the expedition counted, a new roster rolled. |

Formation changes (`setFormation`) are allowed in the village, on the map before the first room of a level, and in a
rest room. `loadoutWarnings` adds `company_unpaid` (severe) and `company_rations` (fewer rations than mouths).
`checkInvariants` covers the company: at most three, unique ids, part HP within class and level, stress 0–100, a
sound formation, nobody dead outside a fight, nobody both hired and offered.

**Settling the hero** (ruling #476): every SUCCESSFUL public run action and village service ends with `settleHero`
(and `moveTo` settles right after the room is generated, before any fight starts; a fled fight settles before the hero
leaves the room): part HP and essence are clamped to the current maxima (never raised), and the prepared scroll slots
GROW to `scrollSlots` at once and only TRAILING empty slots beyond the stat are trimmed. An occupied slot never moves:
scrolls at index ≥ `scrollSlots` stay where they are, prepared but SEALED (not castable, sim-combat) until the stat
recovers (a concussion healed, a boon back) or the player unprepares them; holes before a sealed scroll stay (#477).
Invariant outside fights: `scrolls.length === scrollSlots`, or longer only up to a sealed scroll in the last slot.

## 6. Economy (`src/data/shops`, `sim/village`)

Prices come from `itemValue` (sim-items): **buy** = ⌈value(1 unit) × buyPct⌉ × (1 + priceMod%), **sell** =
⌊value(1 unit) × sellPct⌋ (≥ 1) per unit × units, 0 when the shop does not buy that kind; both at market pressure 0
(a base the hero traded moves them, §6.2). Sold items become **buyback** offers until the next restock (last 12) at exactly the sale price per unit (any
number of the units): selling and buying back is gold-neutral. A purchase must land whole (a partial stack merge is
`no_space`). Village shops use banked gold and only work in the village;
the peddler trades in carried `gold_coins` inside its room.

| Shop | buy % | sell % | Buys | Staples (unlimited) | Random stock per restock |
|---|---|---|---|---|---|
| market (Pale Market) | 100 | 35 | everything | ration, torch_bundle, bandage, torch, lantern, rope_belt, satchel, the cheapest weapon and armour of each class (rusted_shortsword, hatchet, wooden_buckler, tattered_robe, hood, trousers, boots, gloves) | 1–2 armour, 0–1 jewellery, 1–2 of coin_purse / crypt_key / lantern |
| smithy (Iron & Ichor) | 110 | 45 | weapon, offhand, armour, jewellery, rune | every origin kit (R4: longsword, kite_shield, chainmail, serrated_cleaver, flintlock_pistol, hunter_coat, ritual_dagger, grimoire_catalyst, gravedigger_shovel, lantern) + rusted_shortsword, hatchet, mace, spear, wooden_buckler, leather_jerkin, leather_greaves, repair_kit | 3–5 weapons, 1–2 off-hands, 3–4 armour (common 60 / magic 32 / rare 8), 0–1 rune |
| apothecary | 110 | 45 | consumable, ammo, oil | bandage, tourniquet, splint, antiseptic, smelling_salts, blood_vial, antidote, ration, torch_bundle, quicksilver_bullets, **return_bell** (the one sure way out, always for sale), field_surgery_kit, repair_kit | 2–4 of greater_blood_vial / laudanum / field_surgery_kit / fire_bomb / throwing_knives, 1–3 oils, 0–1 apothecary_box |
| scriptorium | 115 | 45 | scroll, tome | scroll_case, grimoire_catalyst, ritual_dagger, occult_vestments | 3–5 scrolls, 0–1 tome |
| vault | 110 | 40 | container, belt, backpack | containers, leather_belt, rucksack | 0–2 of bandolier / gravedigger_pack / pilgrim_reliquary |
| chapel (Chapel of Ash) | 100 | 40 | valuable | lethe_water | 1–2 holy_water |
| surgeon | 100 | 40 | prosthetic | hook_hand, peg_leg, glass_eye, splint, field_surgery_kit | 0–2 of clockwork_arm / iron_leg / eldritch_eye |
| peddler (dungeon) | **175** | **25** | everything | ration, torch_bundle, bandage | 2–3 meds / return_bell / crypt_key, 0–1 scroll, 1–2 gear (common 30 / magic 50 / rare 20) |

**Scaling**: stock tier = 1 + deepest boss killed in any dungeon (max 10) (`villageTier`); item level = tier;
magic weight × (1 + 0.15 (tier − 1)), rare × (1 + 0.3 (tier − 1)); from tier 3 every entry rolls one more item.
Stackable stock comes in 2–4 units per roll. Shops restock after every expedition (`restockShops`, seeded by the save
seed and `meta.expeditions`). Starting gold: 250 (`STARTING_GOLD`).

### 6.1 Services

| Building | Service | Price |
|---|---|---|
| vault | `vault_expand`: +4 stash rows (12 → 40) | 250, 500, 900, 1400, 2100, 3000, 4200 (`VAULT_UPGRADE_COSTS`) |
| vault | `pouch_upgrade`: secure pouch 2×2 → 3×3 (`VillageState.pouchLevel` owns the size) | 600 |
| smithy | `socket_rune` (spends the rune item) | 75 |
| smithy | `unsocket_rune` (the rune comes back as an item) | 120 |
| smithy | `repair_all` / `repair_item` (post-MVP, ADR 0031): mend every damaged owned item / one | Σ ⌈ whole value × missing fraction × 0.5 ⌉ (`repairPrice`) |
| chapel | `stress_relief`: stress → 0 | 40 + stress |
| chapel | `cure_affliction` | 250 |
| chapel | `cure_trauma` (negative traumas) | `TraumaDef.cureCost` (fallback 300) |
| surgeon | `heal_wounds`: every wound the Surgeon can heal + full HP | Σ `WoundDef.surgeonCost` (fallback 120 each) |
| surgeon | `treat_wound`: one wound | its `surgeonCost` (severed limbs need a prosthetic) |
| surgeon | `fit_prosthetic` (severed limb) / `eye_transplant` (lost eye), also replacing a fitted one by a different one: spends the prosthetic item | `ProstheticProps.fitCost` (fallback 200) |

`depositCoins` moves carried coins into banked gold — village only (extraction and the return bank them through
the internal `bankCarriedCoins`; in a dungeon coins stay at risk); `withdrawCoins` turns banked gold into
`gold_coins` for the peddler. Every multi-step village action runs on a copy and commits only on success
(`transact`), so a failed action leaves the state untouched.

### 6.2 The flea market and price pressure (`sim/village/market.ts`, ADR 0032)

**Pressure** per item base, −50 … +20 percent points (`VillageState.market.pressure`, missing = 0). During a visit
trades are counted in `pending`: a sale to any merchant (peddler included) or on the flea board −1 per sale (a stack
is one sale), a purchase of a non-staple +1; a shop's common staples count nothing, and buying a sold lot back in
full cancels its −1. At every restock
(`restockShops` → `tickMarket`): buyers first, then `p ← trunc(p / 2) + 8 × pending`, clamped; the last 8 values of a
base that moved are kept in `history` (a base whose points are all 0 is forgotten). Prices never change inside a visit.

| Price | Formula (p = pressure of the base) |
|---|---|
| merchant pays (sell) | ⌊value × sellPct × (100 + p) / 10 000⌋ (≥ 1) per unit; charity 1 |
| merchant asks (buy) | ⌈value × buyPct × (100 + max(0, p)) / 10 000⌉ × (1 + priceMod %) × debt; a shop's common staples at list |
| flea fair value | round(value × 55 % × (100 + p) %), ≥ 1, whole stack (value includes durability, ADR 0031) |
| listing fee | ⌈fair × 4 % × (ask / fair)⁴⌉, ≥ 1 (−20 %: 2 %, fair 4 %, +20 % 8 %, +50 % 20 %, +150 % 157 %) |
| buyer chance per restock | curve at ask / (fair × premium): 0.5 → 98 %, 0.8 → 90 %, 1 → 55 %, 1.2 → 36 %, 1.5 → 20 %, 2 → 6 %, ≥ 2.5 → 0 (linear between) |
| premium | rare 1.1, relic 1.25, set piece ≥ 1.15, cursed 0.85, else 1 |

**The board** (Pale Market, village only): `listItem(state, itemId, ask)` takes a Vault item (nested containers in the
Vault too; not charity or coin; containers empty), ask 1 … 3 × fair, pays the fee from banked gold and holds the item
in `market.listings` (≤ 12). `withdrawListing` puts it back in the Vault (fee kept) through `placeInStash` (merge, then split into Vault-sized
stacks with fresh ids, all or nothing); `relistListing` sets a new ask
for a new fee. At the restock each `listed` listing rolls once (seed: save seed, `flea`, expedition, listing id): sold,
the ask is banked through `bankGold` (half to a death debt, ADR 0007) and counts as a sale; not sold, it becomes
`unsold` until relisted or withdrawn. `market.report` (sold lines, unsold count, `seen`) feeds the board's "while you
were away" box and a village notice until `dismissMarketReport`.

**No arbitrage**: the expected flea income of any ask is below what buying the item from a merchant costs at a −25 %
price modifier (worst case 64 %), and so is relisting until it sells, `ask − fee / chance` (worst 95 %, a relic),
also for a staple bought at list before its pressure rose (`market.test.ts`).

## 7. Bot and invariants (`sim/run/bot.ts`, `sim/run/invariants.ts`)

`createBot(seed, policy?)`, `botStep(state, bot)` (exactly one public-API action), `playExpedition(state, bot)`
(`policy.hire`, off by default, lets it hire: §8.1).
Durability (ADR 0031): in the village the bot has everything repaired when it keeps its reserve, else the most worn
equipped pieces below 70 % one by one (`BOT_REPAIR_BELOW`); its supplies end with one `repair_kit`, used on the road
when a piece it wears turns worn or broken. A sprung trap that is not dodged wears every armour piece by 4
(`springTrap`);
`checkInvariants(state)`: JSON safety + round trip, `validateBody`, `validateLevel`, grid bounds / overlap, unique
item ids across hero, stash, loot and shops, gold / HP / stress / light / hunger ranges, room phase ⇔ fight, run
status ⇔ room. The integration test (`sim/run/expedition.test.ts`) plays many seeded expeditions and asserts the
invariants after every step; the statistics are below.

Where the bot goes: a random open dungeon of the MVP (`MVP_DUNGEONS`), as always — or `BotPolicy.dungeon` when that
dungeon is open at the Gate (ADR 0029: the abbey's expedition measure). A bot that was not told to never walks into
the Drowned Abbey, so opening the abbey moved no number of the two older measures.

### 7.1 Bot statistics (main @ sim-combat merge, 40 seeds × 4 expeditions, 4 origins, depth policy 1–3)

`[expeditions] n=160 deaths=148 extractions=12 meanDepth=1.00 maxDepth=1 bossKills=6 meanFinalLevel=2.15`, no invariant
broken, no stuck run, same seed ⇒ same final state. First expeditions alone (80 seeds): 17 extracted, 11 killed the
first boss. Per fight in a first expedition: fights 1–2 are won 97–100%, fight 3 ~70%, fight 4+ ~60%: deaths are
deathblows on head/torso while total HP is still 20–60, after elites, ambushes or the third 3-enemy group in falling
light. The bot is simple (no gear upgrades beyond re-kitting, rings the bell before a boss below level 3); the numbers
describe the run flow working end to end, not the intended difficulty — balance belongs to the combat bands
(docs/systems/combat.md).

## 8. Expedition targets (balance pass 2, #357)

The game must be brutal but not hopeless. Measured with `measureExpeditions` (src/sim/run/expeditions.ts; tools' `pnpm sim:expeditions` reports the same against the block below, tiers `fresh` = `first`, `l4` = `veteran`, metrics per docs/TESTING.md): the bot
as a competent-player proxy (field care between rooms, default tactics, shopping from the 250 starting gold, fights a
boss only when healthy, otherwise rings the bell / takes an exit). `first` = a new hero's first expedition (stops
after the depth-1 boss); `veteran` = level 4, worn gear one tier up (magic, item level 2), rested (full HP and essence), +300 gold, may descend to
depth 2. Fractions of expeditions; `healthyStandardDeaths` = share of deaths of class `healthy` (see "One
classifier" below: a standard-room fight at tier, entered healthy by the vital parts). Deaths should come from
greed (pushing on hurt, darkness, hunger) and from the player's under-levelled gambles, not from healthy heroes.
Print: `EXPEDITIONS=1 EXP_SEEDS=200 pnpm vitest run src/sim/run/expeditions.bench.test.ts`.

```expedition-targets
[{"tier": "fresh", "survive": [0.55, 0.70], "reachBoss": [0.55, 0.65], "killBoss": [0.25, 0.35], "healthyDeaths": [0, 0.2], "note": "a new hero's first expedition, stopping after the depth-1 boss"},
 {"tier": "l4", "killBoss": [0.45, 0.6], "extractFromD2": [0.1, 0.2], "healthyDeaths": [0, 0.25], "note": "level 4, worn gear one tier up, rested, +300 gold, may descend to depth 2"},
 {"tier": "abbey", "survive": [0.45, 0.7], "reachBoss": [0.2, 0.4], "killBoss": [0.1, 0.25], "note": "the Drowned Abbey at its tuned level (12, rare ilvl-6 gear, +600 gold), stopping after the depth-1 boss; the healthy-standard share is reported, not judged (ADR 0029)"}]
```

### The Drowned Abbey as an expedition (ADR 0029)

Scenario `abbey` of `measureExpeditions` / `sim:expeditions`: the proxy is `makeAbbeyVeteran` — the level the abbey's
first level is tuned for (12), its points on seeded nodes that are not keystones, everything worn but the containers
regenerated as rare at item level 6 (the `l12` tier of the fight yardstick), rested, +600 gold, the first boss of the
Crimson Cathedral dead — and its bot is told where to go (`dungeon: 'drowned_abbey'`) and what to pack
(`ABBEY_SUPPLIES`: five vials, three bandages, four torch bundles, three rations, a tourniquet on top of the usual).

| run (640 seeds) | survived | reached boss | killed boss | deaths: greed / boss / elite / healthy / hazard | by origin: survived, killed (templar · hunter · occultist · gravedigger) |
|---|---|---|---|---|---|
| abbey, as landed | 59% | 30% | 17% | 265: 4 / 84 / 1 / 176 / 0 | 54%, 13% · 75%, 31% · 54%, 7% · 51%, 16% |

* **It is the hardest dungeon, and the measure says so**: a hero exactly at its tier, in kit bases, brings home the
  Abbess's head one time in six and comes home at all a little more than one time in two.
* **Where they die: in its rooms, healthy** (66 % of deaths). That is arithmetic, not a fault of the abbey: a
  standard room at tier is won 85–95 % (sim-combat's band, 91–93 % here), a road to the boss holds three or four of
  them, and the bot does not walk round the flooded ones. The Ossuary's first level escapes it because its rooms
  may read 97–100 % (#801); the Cathedral at level 8 would show the same and has no expedition measure. The abbey's
  band therefore judges survival, reaching and killing; the healthy share is information.
* The occultist kills the Abbess least (7 %): in single fights he wins her 60 % (docs/systems/combat.md §9), so it
  is the state he arrives in — the abbey's bodies resist his fire, and his fights there are the longest.
* The two older scenarios did not move: every run record of `first` and `veteran` is identical before and after.

Split of the levers: sim-world — escape and recovery (bot realism, return bell price, rests, room mix and elite placement, treatment prices); sim-combat — in-fight lethality (deathblows on
healthy heroes, depth-1 elites and bosses).

| run (120 seeds) | survived | reached boss | killed boss | depth 2 | extracted from d2 | healthy standard deaths |
|---|---|---|---|---|---|---|
| first, before pass 2 | 15% | 48% | 11% | – | – | 19 of 102 deaths |
| veteran, before pass 2 | 24% | 54% | 30% | 19% | 3% | 33 of 91 deaths |
| first, sim-world levers, interim (160 seeds) | 35% | 51% | 15% | – | – | 18 of 104 deaths |
| veteran, sim-world levers, interim (160 seeds) | 36% | 64% | 34% | 18% | 5% | 26 of 103 deaths |
| first, bot + sim-combat pass 2 (e819aed), `sim:expeditions` 640 | 52% | 64% | 25% | – | – | 15 of 307 deaths |
| veteran, bot + sim-combat pass 2 (e819aed), `sim:expeditions` 640 | 51% | 82% | 51% | 31% | 16% | 65 of 312 deaths |
| first, balance-2 tip (fight XP ×4, room XP 18×depth, points spent in the dungeon), `sim:expeditions` 640 | 57% | 63% | 27% | – | – | 23 of 273 deaths |
| veteran, balance-2 tip, `sim:expeditions` 640 | 58% | 72% | 45% | 26% | 14% | 51 of 271 deaths |
| first, balance-2 tip, `measureExpeditions` 1 200 seeds (three seed ranges) | 59% | 62% | 28% | – | – | 37 of 498 deaths |

Rulings #801: (1) a fresh starter's first standard room may read 97–100% (sim-combat); (2) XP: a depth-1 clear brings
a new hero to level 3 by the boss — sim-combat's fight XP ×4 plus room XP 18 × depth: of 1 200 first expeditions 743
reached the Warden, 508 of them at level 3 (68%; mean 3.08, it was 1.97 before). All level-3 arrivals win 225 of 508
= 44%, the subset at ≥ 90% HP at entry (with whatever supplies the bot had left) 222 of 504 = 44%; level-2 arrivals
win 115 of 235 = 49%. sim-combat's direct fixture (healthy level-3 starter, 3 vials, 3 bandages) wins 59%, so the
Warden was left as is; the expedition gap is the state the hero arrives in (supplies spent, conditions, the bot's
random skill nodes). (3) `greedDeathShare` is no target: the careful proxy never pushes on hurt. Information only, a
greedy persona (`--policy '{"greed":1,"extractBelowHpPct":15,"bossMinHpPct":40,"fleeBelowHpPct":15}'`, 320 runs):
46% survive, 78% reach the boss, 31% kill it; 5 of 173 deaths are "greed" by tools' class, 144 are the boss.

Targets revised by the coordinator (#844, "brutal but not hopeless"): first expedition reach 55–65% (was 45–55: more
heroes seeing the Warden is good), veteran boss kill 45–60% (was 50–60) and extraction from depth 2 10–20%. All
in band on the balance-2 tip; veteran boss kill 45% sits on the edge — EDGE, WATCH (level-4 arrivals win 64%, the
gap is reach: 72%, with depth-2 standard deaths of the gravedigger, depth 2 being tuned for level 8).

Boss door (sim-combat #890, after balance-2): the gap between sim-combat's fixture (level-3 starter wins the Warden
59%) and the expedition (44%) was the arrival state. Light costs ~14 points in the shadowy band. Untreated wounds
cost more: of 114 level-3 arrivals, 41 carried an unsplinted fracture, 16 an infection and 23 sepsis, and clearing
the wounds alone took the win from 47% to 56%. The bot now keeps a torch bundle for the boss door and walks in
radiant (mean light 85, it was ≈45). Between rooms it relights below dim, and spends its last bundle only below
shadowy. It also buys a splint and two antiseptics after its vials, kit and bandages. Result over 1 200 first
expeditions: level-3 arrivals win 253 of 466 = 54% (was 44%). `sim:expeditions --runs 160` on main f83b0c5 (with balance-2b)
→ with this bot: first 58/61/27 → 67% survive (two over its band: the careful proxy) / 58% reach / 31% kill;
veteran 58/73/49% kill/13% d2 → 62/72/53%/15%, its healthy-standard death share 25% → 32% (79 of 244: fewer boss
deaths, more of the gravedigger's depth-2 standard deaths — depth 2 is tuned for level 8).

**One classifier** (coordinator #914). The healthy-standard number has a single definition, implemented once in
`src/sim/run/expeditions.ts` (`healthyOnEntry`, `DeathClass`, `measureExpeditions` with `onRun` records). Tools'
`sim:expeditions` reports these numbers and has no classifier of its own.
- **Healthy on entry**: judged by the parts that kill, not by total HP. Head and torso are each at least
  `HEALTHY_VITAL_PCT` = 50 % of their own maximum. Neither the weapon arm (armR) nor a leg is mangled or severed
  without a prosthetic. The hero is not starving, and light is at least `HEALTHY_MIN_LIGHT` = 20. It is measured
  on the step before the move into the room.
- **Death classes** (`classifyDeath`, a pure function, checked in this order):
  - `hazard`: the fatal step was the move itself (starvation or bleeding on the way, a sprung trap, an entry
    effect), whatever the room and the hero's health. Deaths between rooms count here too.
  - `boss` / `elite`: died in that room, whatever his health.
  - In a standard room's fight: `healthy` if he entered healthy, which is the number #357 caps at 20 % / 25 % of
    deaths and is judged on ALL of them (#996); else `greed`.
  - Any other room: `greed` if he walked in while not healthy, else `hazard`.
  - `underLevelled` (`isUnderLevelled`) is an informational count on top of the classes: any death (any class,
    any room) of a hero below the fatal depth's tuned level − `AT_TIER_SLACK` (2), using sim/combat `tunedLevel` by default (#958, #1117: Ossuary rooms 1 / 8 / 12, its first boss 4; the boss level is used for a death in the boss room).
    It is never subtracted from the judged share.
- **The veteran** is `makeVeteran`: level 4, the points spent, worn gear regenerated as magic at item level 2,
  rested, +300 gold.

640 per tier with this definition:

| tier | survived | reached boss | killed boss | d2 | extracted d2 | deaths: greed / boss / elite / healthy / hazard | healthy share | under-levelled (info) |
|---|---|---|---|---|---|---|---|---|
| first | 70% | 58% | 33% | – | – | 193: 0 / 160 / 0 / 21 / 12 | 11% | 0 |
| veteran | 65% | 73% | 51% | 28% | 16% | 225: 12 / 146 / 4 / 53 / 10 | 24% | 64 |

The veteran's 64 under-levelled deaths are his depth-2 deaths at level 5 or below (depth 2 is tuned for 8). They are
counted inside the classes above and never subtracted from the judged healthy share (#996). Measured on main with
rest XP (#1109) and sim/combat's `tunedLevel`.

The first-expedition survive band is 55–70 % (#904).

### 8.1 With a company (post-MVP hirelings, ADR 0030)

The targets above are the single-hero game's and its numbers did not move: with hirelings in the code,
`pnpm sim:expeditions` (bot policy `{}`: it never hires) prints the same tables row for row as main without them —
first 69 % / 58 % / 32 %, veteran 62 % / 73 % / 50 %, 26 % reach depth 2, 15 % extract from it, the abbey's proxy
59 % / 30 % / 17 % — and
`src/sim/combat/solo-digest.test.ts` pins whole solo fights (a bone thrall among them) to digests captured on main.

A bot told to hire (`BotPolicy.hire = { classes, max, reserve?, fitPct?, matched? }`) signs up to `max` hirelings in
its order of preference while the fee and one expedition's wages leave 60 gold for supplies, carries the same meals
for every mouth (and as many again for a second level), and gives a spare vial to a hireling below half HP between
rooms. It never re-orders the line. Two readings, 640 expeditions per tier and policy each:

* **matched** (`"matched": true`): exactly the rules of the bot alone — a boss is fought whenever the *hero* is
  healthy, a level descended whenever *he* is at 60 % HP. The company's state is ignored.
* **prudent** (the default): the same, and the company must be fit — every hireling still marching at
  `fitPct` = 65 % HP or better before a boss, head and torso at half before a descent — else the bell is rung.

Policies: **S** one hireling, sellsword first · **3** up to three (sellsword, doctor, marksman, flagellant) ·
**B** up to two, back line first (marksman, doctor) · **F** one hireling, flagellant first.

| matched | tier | survived | reached boss | killed boss | depth 2 | extracted from d2 |
|---|---|---|---|---|---|---|
| alone | first | 69% | 58% | 32% | – | – |
| S | first | 70% | 77% | 48% | – | – |
| 3 | first | 69% | 83% | 53% | – | – |
| B | first | 69% | 84% | 55% | – | – |
| F | first | 69% | 69% | 39% | – | – |
| alone | veteran, one level (`maxDepth` 1) | 75% | 71% | 48% | – | – |
| S | veteran, one level | 81% | 84% | 66% | – | – |
| 3 | veteran, one level | 84% | 88% | 72% | – | – |
| B | veteran, one level | 85% | 84% | 69% | – | – |
| F | veteran, one level | 78% | 83% | 61% | – | – |
| alone | veteran (may descend) | 62% | 73% | 50% | 26% | 15% |
| S | veteran | 67% | 87% | 68% | 41% | 28% |
| 3 | veteran | 52% | 94% | 78% | 52% | 20% |
| B | veteran | 54% | 92% | 76% | 52% | 22% |
| F | veteran | 65% | 86% | 64% | 36% | 23% |

| prudent | tier | survived | reached boss | killed boss | depth 2 | extracted from d2 |
|---|---|---|---|---|---|---|
| S | first | 74% | 69% | 44% | – | – |
| 3 | first | 71% | 78% | 51% | – | – |
| B | first | 70% | 82% | 54% | – | – |
| F | first | 74% | 60% | 36% | – | – |
| S | veteran | 77% | 81% | 64% | 16% | 11% |
| 3 | veteran | 74% | 92% | 76% | 18% | 8% |
| B | veteran | 74% | 87% | 72% | 19% | 8% |
| F | veteran | 73% | 78% | 58% | 15% | 9% |

**On one level, hiring is not a trap** (coordinator ruling: under the matched rule, survival with a company ≥ alone
± 2, boss kills higher). The claim is scoped to what was measured — an expedition of one level, these four
policies — and there it holds for every one: first 69–70 % against 69 %, veteran 78–85 % against 75 %, with the
boss killed 7–24 points more often. Kills cannot be only a little higher: a proxy that reaches the boss `R` % of the
time and dies elsewhere about 2 % of the time survives `98 − (R − kills)`, so equal survival at a reach of 77–84 % *is*
46–53 % kills. The road is where a company helps most (fewer ruined limbs, fewer bells), and every door reached is
a gamble the matched proxy takes.

**The one place it does not hold, accepted as is (ADR 0030): a matched veteran who descends with two or three hirelings** (52–54 % against
62 %; with one hireling 65–67 %). They kill the first boss 76–78 % of the time and so go down twice as often
(52 % against 26 %), to a level tuned for level 8 with a level-5 hero. Of those descents, 30–33 % die in its
rooms (alone: 42 %; the rooms are *safer* with a company) and 25–31 % walk healthy into its boss and die there
(alone: 2 %; a hero alone almost never reaches that boss fit to fight), the rest win or ring the bell. A company
keeps the hero healthy, and a hero-only rule reads "healthy" as "go on". The prudent proxy, which looks at the line before a boss and before the stairs,
survives 74 %. The game says as much before the choice (the aftermath screen's under-levelled warning, the Gate's
company warnings); no number of the answer was found that fixes a gamble taken four levels under without making
the second level easier with a company than the first.

In the Drowned Abbey (its level-12 proxy, 640, ADR 0029; hirelings there are the Gate's, out of their depth and
answered with less): alone 59 % / 30 % / 17 %; matched, one sellsword 65 % / 54 % / 33 %; matched, up to three
58 % / 49 % / 23 %; prudent, up to three 59 % / 45 % / 21 %. Not tuned on; it reads the same way.

How the answer was set, in the order measured (first expedition, policies S · 3; survive / reach / kill):

| the dungeon's answer to a hireling | proxy | first |
|---|---|---|
| none | hero-only | 83 / 76 / 60 |
| +45 / 50 / 60 % enemy HP at the start of the fight (rooms / elite / boss) | hero-only | 57 / 75 / 33 · 54 / 81 / 36 |
| +45 / 50 / 45 % HP, heads weighed by level and line | prudent | 69 / 69 / 39 · 67 / 77 / 46 |
| the same | hero-only (matched) | 65 / 76 / 42 · 65 / 81 / 48 |
| **harder to hurt while they STAND, 45 / 50 / 50 %, level, line, count and depth weights** | **matched** | **70 / 77 / 48 · 69 / 83 / 53** |

The first landing (boss 60) kept the kills in their single-hero bands and cost 8–15 points of survival: the boss was
harder per arrival (44 % against 55 %), and the hirelings who died in a fight left the hero with the inflated
enemies they had drawn. The answer is now a hardening counted from who stands (`companyHardening`: enemies take
`1 / (1 + Σ shares)` of every packet of damage; their HP is what it always was), so a dead company costs nothing.
A higher share on the road (55) moved nothing measurable; a level step of 0.2 and a level-relative weight at
bosses both made the veteran worse.

What an expedition does to the company (400 expeditions per tier, prudent, up to three hired): of the hirelings who
marched, 45 % (first) / 24 % (veteran) died in a fight and 47 % / 60 % came home with the hero; the rest were with
him when he fell (about two in five of those got out), and under 1 % deserted. Before their Death's Door and the
fall to the rear, 78 % / 71 % died in a fight. Stress comes home at about 11–13 after the night's relief:
desertion is the cost of marching the same people again and again.

Interim numbers (before sim-combat's pass 2), sim-world levers so far: the return bell affordable (sim-items: value
45), the bot plans its path (cheapest danger path to the boss over the DAG, unrevealed rooms at the dungeon's expected
danger: fights cost, elites a lot unless fresh, rests/exits welcome when hurt), flees a losing
non-boss fight below 40% HP, rings the bell below 50% HP, with a crippled leg or weapon arm (sim-combat #481: limbs decide
fights), or before a boss when below 90% HP, carries a field surgery kit, and fights the boss when
healthy. Deaths now come mostly from the depth-1 boss (63 of 112 first-expedition deaths; boss win ≈ 25% at level
1–2) and from deathblows in standard rooms — both in-fight lethality (sim-combat).  A room-clear part regeneration was tried
(+10% per room) and moved nothing measurable; it is not in the game.
