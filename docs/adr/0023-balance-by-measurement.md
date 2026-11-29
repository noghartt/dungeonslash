# ADR 0023: Balance is measured at two levels — per fight and per expedition — and tuned by finding the cause

* Status: accepted (pass 2 and pass 2b landed)
* Date: 2026-11-28

## Context

ADR 0015 set the targets of the brief (standard fight ≈ 90 %, elite ≈ 65–75 %, first boss ≈ 50–60 %). The first
playthrough bots disagreed with the fight tables: a hero who won 98–100 % of single fights died in 148 of 160 bot
expeditions (world.md §7.1), because a run is a chain of fights with attrition between them. Tuning enemy numbers
until a table looked right would have fixed the wrong thing.

## Decision

* **Two yardsticks, both deterministic and run by tools, both reading their bands from fenced blocks in the docs.**
  *Per fight*: `src/sim/combat/balance.ts` and `pnpm sim:balance` run archetypes × encounters (`starter`, `l4`, `l8`,
  `l12`: the origin's kit, raised in level and re-rolled to magic/rare bases, six differently rolled heroes per cell) and compare
  win rate, fight length and damage with the ```balance-targets block in `docs/systems/combat.md` §9; `balance.test.ts`
  fails on a miss not on the documented list. *Per expedition*: `measureExpeditions`
  (`src/sim/run/expeditions.ts`, `pnpm sim:expeditions`) plays whole runs with a careful bot (plans a path over the DAG,
  field care between rooms, shops from 250 gold, fights a boss only when healthy, otherwise rings the bell) and
  compares survive / reach / kill / extract fractions with the ```expedition-targets block in `docs/systems/world.md` §8.
  The bot is a proxy for a competent player, not a player; its policy is a parameter (a greedy persona is reported as
  information only).
* **Intended progression**: Ossuary depth 1 ≈ levels 1–4, depth 2 ≈ 8, depth 3 ≈ 12, the Cathedral one tier later at equal
  depth. At the intended tier: standard 85–95 %, elite 60–75 %, boss 45–65 %, one tier under 20 points less, every
  origin within 15 points of its cell's mean, no cell never won or never lost. A fresh hero's *first* standard room may
  read 97–100 % (a documented waiver); the 85–95 % applies from the third fight of a run.
* **Expedition targets** ("brutal but not hopeless", revised by the coordinator): a new hero's first expedition survives
  and reaches the boss 55–65 % of the time and kills it 25–35 %; a level-4 veteran kills it 45–60 % and extracts from
  depth 2 10–20 %; at most 20–25 % of deaths in a standard room entered at ≥ 70 % HP (deaths should be greed, not bad luck).
* **Find the cause before moving numbers.** 1100 deaths over six-fight gauntlets showed that heroes reached Death's Door
  at 18 % of total HP: what killed was **limbs** (a limb is 13 % of max HP, two hits mangle it; 62–82 % of the dead had lost
  the weapon arm, and a fight entered without it was won 44–68 % instead of ~95 %). Ruling #502 therefore changed the
  *rules* before the enemies: a mangled leg costs 25 % speed (was 50 %), a severed one 35 %, and the occultist's kit holds
  a tome of Ember Volley instead of a one-fight scroll. Default rules that spent a turn and a bandage to save a limb
  at 35–50 % HP made every cell worse, so they were not added.
* **Rules changed in pass 2** (`docs/systems/combat.md` §9 "What pass 2 changed"): a *quick action* (a `gauge` effect on
  oneself during one's own turn sets what remains of the gauge: stances cost half a turn); one riposte per attack;
  summons stand where they can be reached; enemy tier multipliers and per-level scaling lowered and
  creature/boss HP retuned so depth makes fights sharper, not longer; the gravedigger's `bury` / `dig_in` give him a
  combat identity; `describeSpell` / `describeSkill` so the UI can say what a spell does.
* **Experience (ruling #801)**: a creature is worth `XP_MULT` = 4 × its listed XP, and sim/run adds
  `ROOM_XP_PER_DEPTH` = 18 per room left, so a careful first expedition reaches level 3 by the boss room (68 % of 1 200
  runs, mean 3.08); a fight that ends in flight pays nothing (ADR 0022).
* **Pass 2b (ruling #709, playtest findings)** — `src/sim/combat/tuning.ts`, `docs/systems/combat.md` §9:
  * **"The dark loses patience" (R5).** From the hero's 20th own turn (`ESCALATION_TURN`) every packet of HP damage from
    either side, ticks included, is raised by 10 % per further *hero* turn (`ESCALATION_STEP`); creatures no longer heal,
    running `regen` ends (`statusExpired`) and none takes hold; the hero's own vials and spells still heal. It counts hero
    turns, not actions of all sides, so a boss fight of 31–34 actions does not escalate by itself. `escalation(state)`
    (`src/sim/combat/index.ts`) is the single read the HUD uses for its tag and banner. A fight that can be neither won
    nor lost therefore ends.
  * **Flight on one leg**: a hero with one useless leg flees at a third of the chance (`ONE_LEG_FLEE_FACTOR`), with two
    not at all.
  * **One enemy frightens only so much**: at most 15 / 25 / 40 / 60 stress per fight from a single enemy by tier
    (`STRESS_CAP_PER_ENEMY`, counted in `tally.stressBy`, after the hero's resistance); a lone grave knight had taken a
    mind from 30 to 177. Wounds, Death's Door and darkness are not capped.
  * **A blow that lands does at least 1 damage**, through any armour and a raised guard.
  * **Vital parts are the life bars.** Default tactics (≤ 8 rules per origin, naming only what the kit carries, so a
    fresh hero's list has no warnings) heal on Death's Door and on head or torso below 35 % of its *own* maximum
    (`VITAL_PCT`), never on total HP; the occultist's Volley is the tome and spends essence; the battle HUD shows head and torso
    as the bars and the Gate's loadout check reports the weakest vital part (`src/ui/village/dungeons.ts`).
* **Never stranded (R4, #709).** (a) Every origin's kit tools are shop staples and the market always sells the cheapest
  base of every weapon type and armour slot (`cheapestPerClass`). (b) On death the Gravedigger also leaves a *burial kit* in the
  stash — `rope_belt`, `satchel` (R6: a naked hero could not carry the 1×2 torch bundle), `rusted_shortsword`, `tattered_robe`, a ration,
  a torch bundle — flagged `ItemInstance.charity` (contract-8):
  merchants pay at most 1 gold a unit and charity stacks only with charity; a piece that does not fit the stash is put on
  the naked hero instead, and nothing already in the stash is displaced. A dead-broke hero of any origin can re-enter armed.
  (This extends the patch-up and death debt of ADR 0007.)

## Consequences

* Every number is a named constant (`tuning.ts`, `ids.ts`, `flow.ts`) with its measurement in the docs; a retune is
  "change a constant, re-run two commands". Pass 2 cut the first-expedition death rate from ~85 % to ~41 % and moved the
  veteran boss kill from 30 % to ~45 %.
* The yardsticks share the sim, not a player. At the landing the **veteran boss kill sits on the edge of its band** (45 %,
  reach is the gap: depth 2 is tuned for level 8), the five unwaived per-fight misses are within 3 points, the
  yardstick keeps *kit* bases at every tier (real runs find better gear, so later levels are probably too hard to
  tune from it), and **the endless depths (4+) are untested** (+25–30 % damage per level is steep there) and the Cathedral's third level is
  deliberately one tier under-levelled (33–48 % at level 12).
* Nobody has judged the feel of this difficulty with a human hand yet; playtests (Phase 4) can overturn a target, which is
  why the targets are data, not code.
* Re-measured on the merged pass-2b tip: 3200 expeditions in band (first 58 % survive / 61 % reach / 27 % kill; veteran
  56 % / 73 % / 49 % kill / 13 % extract from depth 2), but `sim:balance` now shows **8 warnings (was 4)**: win rates
  too high at l8 Ossuary d2 combat, l12 Ossuary d3 combat and elite, l12 Cathedral d2 boss and d3 combat, fights too
  long at l12 Cathedral d3 boss, and the templar is an outlier at the Cathedral depth-1 elite (7 % starter, 15 % l4).
  They are open work for a later pass, not recorded as accepted.
* The escalation is a rule about the *fight*, not the player: a stalemate-prone build is ended by the dark rather than
  fixed, and the log and HUD word it slightly differently ("nothing mends" vs "Regeneration stops": vials and spells
  still heal) until the prose is aligned.
