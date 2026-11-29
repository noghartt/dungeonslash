# ADR 0029: The Drowned Abbey — the third dungeon

* Status: accepted (post-MVP backlog item; measured and tuned on the branch that landed it)
* Date: 2026-12-06

## Context

The MVP shipped two dungeons. The third, `drowned_abbey`, existed as ids (GDD §9.2: four enemies, one boss), a
`DungeonDef` with `available: false`, loot tables, and the complete first-person art (five billboards with gore, a
biome of textures and room dioramas). There were no `EnemyDef`s, so nothing could be fought, and the Gate showed it
sealed.

Four things had to be decided, because the data that existed did not answer them:

* the GDD lists **four creatures and no elite**, and every level needs an elite room;
* it lists **one boss**, and a dungeon has a boss on every level (`DUNGEON_BOSSES[d][(depth − 1) % n]`);
* what **opens** it;
* how it is **tuned**: the fight yardstick (ADR 0023) ended at level 12, which is where this dungeon begins.

## Decision

### The roster

| creature | tier | what it does |
|---|---|---|
| `drowned_monk` | normal, undead | a slow bell flail; **Drag Under** (the `drowning` status); a toll that frightens |
| `fishman` | normal, beast | a trident that reaches rank 2; a gaff hook to the legs (bleeds, stagger); **Cast Net** (a curse: dodge −12, speed −10 % for two turns) |
| `abyssal_priest` | normal, human cultist | brine bolts; **Call the Tide** (frost on everyone, frostbite, **the torch loses 5**); mends allies; a litany |
| `eel_horror` | **elite**, beast | a lamprey bite that goes for the trunk; **Constrict** (a curse: accuracy −15, dodge −15, a fracture); **Pull Under** (`drowning`); a tail thrash |
| `tidebound_abbess` | boss | an anchor on a chain, **Undertow** (`drowning`), **Flood the Nave** (frost, the torch loses 8), her bells, a monk called up out of the water |

* **The elite is one of the four**: the eel horror (`ELITES` gains it). A fifth creature would have needed art; the
  eel is the one that reads as a single large thing, and its art already has a body of its own. It stands on a
  free-form body plan (`bodyPlan: 'boss'`): eyeless head, column, ring of teeth, tail coil, feelers. No arms, no
  legs; the tail carries Constrict and the Thrash, the maw Pull Under.
* All of them are `aquatic`, resist frost and are **weak to shock** (−20 to −25); the four creatures also resist
  fire a little (20–25): a wet hide. That fire resistance and the eel's bleed resistance are balance levers as
  much as flavour (below).
* What is the abbey's own in a fight: `drowning`, curses that hamper (`buff` effects with `positive: false`),
  and `light` effects with a negative amount on `to: 'self'` — a tide that lands douses the torch once, a tide that
  misses everyone wets nothing.
* **Salt and iron on the gear** (the `wearGear` hook of ADR 0031, added when durability landed): the three tides
  wear the armour on the part they strike and what the hero holds (Call the Tide and Flood the Nave 1, the Deluge
  2, `what: 'all'`), the Abbess's anchor and the eel's coil crush the armour they land on (2). Fixed amounts, no
  roll: no cell of either fight yardstick and no record of the abbey's expedition measure changed with them. It is
  a cost across expeditions: the abbey sends a hero to the smithy sooner.

### `drowning`, a fourteenth status

`STATUSES` gains `drowning` (appended): a debuff of two own turns, never resisted, that at the start of each own
turn deals its potency (3 from every skill that drowns; the status's default is 2) to the trunk as raw damage — no
armour, no guard — and, on the hero, 3 stress (`StatusDef.tickStress`, new and optional; creatures have no stress
bar). While it lasts: accuracy −10, dodge −10. Like every tick it never rolls the deathblow. The stress counts
against the fight's budget and against the measure (`STRESS_CAP_PER_ENEMY`) of whoever applied it **last**: a
refresh by another creature takes the status over (`source`), for statuses that frighten only.

The creatures that drown carry a `when` (no foe is drowning) so they do not spend a turn on a hero who is already
under — and `EnemySkillUse.recheck` (new, optional), because a `when` is otherwise read once, when the intent is
announced: two monks could both announce Drag Under, and the second carried his out on a hero the first already
held (review of this branch, seed 1 of three monks). With `recheck` the announced intent falls when its `when` no
longer holds, and a new one is announced at once, like any intent that became impossible. Only the abbey's three
drowning skills carry the flag, so no older fight draws a different number.

Everything else about it is the status system's: the HUD's icon and line, the log's prose, `cleanse`, tactic
conditions. It is not persistent and cannot be given by an event.

### One boss, three levels

The Tidebound Abbess is the boss of **every** level of the abbey. `BossPhaseDef.minLevel` (new, optional) says from
which boss level a phase exists; gated phases come last in the list (data test), so the phases in force are a
prefix and phase indices mean the same at every level (`phasesAt` in `sim/combat/damage.ts`).

| level | phases she has | |
|---|---|---|
| 1 | `high_tide` at 55 % | the skirt of her habit comes apart into tentacles: Riptide (three lashes), +15 % speed and damage |
| 2 | + `pearl` at 30 % | she bares the Pearl of the Tide: The Pearl Looks Back (occult, marks), +25 % dread |
| 3+ | + `deluge` at 12 % | the abbey drowns again: Deluge (frost on everyone, `drowning`, the torch loses 10) |

"A boss cannot die with a phase unseen" holds per level: on level 1 one killing blow is refused, on level 3 three.
Her own numbers do not grow with level (`scaling` 0 / 0): the phases are the growth. New boss ids were the
alternative; they would have needed two more billboards, and the GDD names one boss.

### What opens it

`DungeonDef.unlock?: { dungeon, depth, hint }` (new, optional): the dungeon is open when
`village.progress[dungeon] >= depth`. The abbey's rule is **the first boss of the Crimson Cathedral dead**.
`isDungeonUnlocked(state, id)` (sim/run) is the one read: listed in `unlockedDungeons`, or the rule holds.
`enterDungeon`, the Gate and the bot ask it. `recordBossKill` also writes the id into `unlockedDungeons` and logs a
line. The Gate shows the rule's own words (`hint`) while it is locked.

A hero level was the other candidate. The boss was chosen because it cannot be met by accident: whoever killed the
Vicar is about level 8–9, has seen a boss with a phase, and reads "Tuned Lv 12" on the card with the Gate's
existing under-levelled warning.

`MVP_DUNGEONS` keeps meaning "the first two": the unlock chain of the Cathedral and the bot's default choice of
where to go read it.

### Flooded rooms

`DungeonDef.flood?: FloodDef` (new, optional) and `MapNode.flooded?`. A room of an abbey level is flooded with
30 % + 8 % per further depth (at most 55 %), never in the first row, never a rest, a peddler, an exit or the boss.
It is decided when the level is generated by a hash of (level seed, dungeon, depth, node id), not by the level's
rng stream, so the maps of the other dungeons are generated exactly as before.

* Walking into a flooded room costs **4 more light** (2 with `lantern_bearer`), after the room's own 6
  (`floodLightLoss`, the one number the sim charges and the map's tooltip shows).
* A fight fought in one gives the hero **Knee-deep water** for its length: speed −6 % (more), dodge −6. It is a
  `TimedBonus` put into `CombatContext.buffs` by `fightBuffs` (sim/run); the combat engine was not touched, and
  nothing has to be taken off afterwards.
* The map marks a flooded room once its sigil shows (two lines of water under it) and says what it costs in its
  tooltip, from the def. The battle HUD shows curses the hero walked in under on his plate.

Measured: a flooded standard room is won about 6 points less often at tier, a flooded elite room about 9. The first
numbers (−10 % speed, −8 dodge) cost 12 and 14–18 and were cut: one mechanic among several, not a second tier.

### Tuning (ADR 0023)

* **Tuned levels**: 12 / 16 / 20 (`tunedLevel`, two tiers above the Ossuary). The fight yardstick gains a tier,
  `l16` (level 16, the kit's bases as rare items of item level 8), in `VETERAN_TIERS` and in tools'
  `sim:balance`. The abbey's rows: level 1 at `l12`, level 2 at `l16`, level 3 at `l16` one tier under (targets 20
  points lower), exactly the Cathedral's shape one tier higher.
* **The abbey grows gently with depth.** Four levels and two item levels on kit bases (ADR 0023) put the level-16
  hero 5 points ahead of the level-12 one in the first level's rooms, 14 against the eel and 20 against the
  Abbess; a fourth body in a room costs about 40. So: three bodies in every standard room of levels 1–3 (four from
  level 4), +27 % damage per level and no more HP; the eel alone on levels 1 and 2 (+4 % HP, +12 % damage a
  level), with a fishman in some rooms of level 3.
* **Origins.** The spread of the first measurements came from two things, and both were closed with resistances
  rather than with damage. The occultist's Ember Volley is fire: a wet hide (fire 20–25) took him from the top of
  every cell to the middle. The hunter's cleaver bleeds: the eel's slime (bleed 90) did the same for the elite
  cells. The gravedigger is the low origin throughout at level 16 (the shovel has one base, ADR 0023): the eel's
  bite is aimed at the trunk (`calledShot` torso ×3) because a bite that takes limbs takes his two-hander first,
  and the eel is slow and heavy (speed 84) rather than fast, which is what a hero who digs in is good against.
  Self-healing on the bite was removed: it was worth 13 points of win rate and all of it against slow heroes.
* **Results** are in docs/systems/combat.md §9 (both yardsticks) and docs/systems/world.md §8 (the expedition
  measure). Every abbey cell is inside its band with every origin within 15 points; `KNOWN_MISSES` did not grow.
  The Ossuary's and the Cathedral's numbers did not move: the reference rows are measured on their own seeded
  streams, and `sim:balance` fights what was added after the MVP in a second pass, so every older cell keeps its
  fight seeds (90 rows and 360 cells compared bit for bit).
* **The expedition measure** (`sim:expeditions`, scenario `abbey`): the bot can be told where to go
  (`BotPolicy.dungeon`); not told, it keeps to the MVP's dungeons, so the two older scenarios read what they read
  (every run record identical). The proxy is `makeAbbeyVeteran`: level 12, seeded tree points, rare gear of item
  level 6, 600 gold more, the Cathedral's first boss dead.

### Content

Ten text events (`src/data/events/abbey.ts`, ADR 0016's format; one small chain: the anchoress gives a word for
bread, the word opens the sacristy), three curios, two traps (their failures take light), a shrine, a rest and a
chest of its own (`ABBEY_ROOM_EVENTS`), three exclusive uniques (the Ringer's Cowl, the Lamprey's Tooth, the Pearl
of the Tide; they drop only from the abbey's own tables, so no other loot roll changed).

## Consequences

* **Contract additions** (all optional or appended): `STATUSES` + `drowning`, `ELITES` + `eel_horror`;
  `StatusDef.tickStress`, `BossPhaseDef.minLevel`, `EnemySkillUse.recheck`, `DungeonDef.unlock`, `DungeonDef.flood`
  (+ `FloodDef`), `MapNode.flooded`. `Record<StatusId, …>` tables gained an entry each (icons, fx, prose).
* **Saves**: no version bump, no migration. A save from before opens the abbey from its `progress` the moment it
  is read; `flooded` is absent on maps generated before (dry); a fight saved mid-way has no `drowning` in it.
* **At its tier the abbey kills in its rooms.** A standard room is won 85–95 % by the hero it is tuned for (the
  target of #338), and a road to the boss holds three or four of them: in the expedition measure 66 % of the
  proxy's deaths are healthy-standard deaths. That is the same arithmetic as the Cathedral at level 8, which has
  no expedition measure; the Ossuary's first level avoids it only because its rooms may read 97–100 %. The abbey
  scenario therefore has bands on survival, reaching and killing the boss, and reports the healthy share without
  judging it. Whether rooms at tier should be safer and elites and bosses carry the risk is a question for all
  three dungeons, not for this one.
* **Thin margins**, written down so nobody is surprised: the gravedigger at −14 of the mean in the under-levelled
  level-3 rooms (band ±15), the level-3 boss at 34 actions (≤ 35), level-2 rooms at 88–89 % (≥ 85). A change to
  heroes that moves the level-16 tier will show here first.
* The Abbess's art has one form. Her phases change her name, her skills and her numbers, not her billboard; a
  phase art (`tidebound_abbess_<form>`, which `billboardOf` would pick up by itself) is open.
* Sound is the audio work's (`dungeon_abbey`, five `sfx_*` cues): the director picks the track by dungeon id and
  a skill cue by creature; `DungeonDef.music` names the track, and the abbey's skills name a cue of their own
  where one fits (`sfx_drown_gurgle` for the three that drown, `sfx_tide_bell` for the bells, `sfx_eel_lash` for
  coil, thrash and riptide, `sfx_splash_step` for the two tides), since an explicit `sfx` wins over the creature's.
* Flooded rooms have no upside. A reason to walk through water (better loot in it, as in the dark) would make the
  marks on the map a choice rather than a warning.
