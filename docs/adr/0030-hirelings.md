# ADR 0030: Hirelings — a company of up to three beside the hero, as creature-shaped fighters, plates, and a dungeon that answers numbers

* Status: accepted (post-MVP backlog; lifts GDD §3 "no party in the MVP")
* Date: 2026-12-02

## Context

The MVP has one hero. The combat contract was already wider than that: sides and ranks on the hero's side
(contract-2, the bone thrall standing in front), `TargetSpec.side 'ally'`, actor ids on every `CombatEvent`. A party
had to be added without moving a single number of the single-hero game (ADR 0023: balance is measured; the
`sim:expeditions` and `sim:balance` tables are frozen), without a save migration, and in a first-person view
(ADR 0025) where the hero is hands and a light and has no figure.

## Decision

* **A hireling is a creature-shaped fighter, not a second hero.** `Hireling` (plain JSON: class, name, level, XP,
  six body parts with HP and condition, stress 0–100, a record) lives in `GameState.party.members`; in a fight it is
  a `Combatant` of the new kind `'hireling'` with the same id and a `classId` instead of a `defId`. Its class
  (`src/data/hirelings`: sellsword, marksman, flagellant, plague doctor) carries a `FighterDef` — an `EnemyDef`
  without an id — so the whole creature half of the engine (parts, weighted skills, cooldowns, announced intents,
  lost parts, armless kicks) plays it unchanged through `defOf`. Their "default tactics" are that weighted list
  with `userRanks` and `when` conditions; there is no editor. Rejected: a hireling as a `Hero` (equipment grid,
  tree, tactics and the hero mirror for four bodies: four times the state, and `sim/body` assumes one), and a
  hireling as an entry of `CREATURES` (every bestiary table, the actor registry and the tactics editor would list
  the player's own people).
* **Simplified on purpose.** A fixed kit (shown, never edited, lost with the body); no persistent wounds beyond a
  part's condition (mangled limbs are set in Gravenhold or by a field surgery kit, severed ones stay); statuses end
  with the fight; one stress bar with one consequence — at 100 the nerve breaks (`Broken`: weaker for the fight,
  gone after it). **A Death's Door of their own, once per fight:** the first blow that would kill leaves the part at
  1 HP, costs 25 stress and sends them to the rear rank (whoever stood behind steps up — often the hero); the next
  one kills. Damage over time never kills them, as it never kills the hero. Without it 71–78 % of the hirelings of a
  hiring bot died in a fight on an expedition; with it (and the final numbers) 23–42 %.
* **The line is the formation.** `party.order` lists hireling ids and `'hero'`, front rank first; a fight places the
  hero's side in that order. Enemy skills already aim by rank, so a front-liner takes what is meant for the front.
  The hero may stand anywhere: ranks 1–2 cost nothing (as behind a thrall); from rank 3 or 4 a melee skill reaches
  past two fighters at −15 accuracy and ×0.75 damage (`BACK_RANK_MELEE`). The formation can be changed in
  Gravenhold, at the mouth of a level and at a rest — not in the middle of a level. A summon takes rank 1 and the
  line steps back; a full line of four has no room for one, which is a requirement of the cast (tactics and queued
  commands alike are refused before a charge, essence or the corpse is spent). Announced sweeps and flurries are
  announced anew when the line changes under them, so a plate's threat count is never stale.
* **The dungeon answers numbers; on one level, hiring is not a trap.** While a hireling *stands* in a fight, every creature
  of the dungeon in it is harder to hurt: each packet of HP damage to an enemy is divided by `1 + Σ shares`
  (`companyHardening`), after armour, resistance and guard have had their say as they would alone, and never to
  nothing: a blow or a tick that would deal 1 or more alone still deals at least 1 (what would deal nothing — a
  full resistance — still deals nothing). The share is 45 / 45 / 50 / 50 % (minion / normal / elite / boss, `COMPANY_ENEMY_HP_PCT`)
  per head; a head is weighed by level (+9 % a level), at a boss by line (a back-liner 0.65), by its place in the
  count (1 / 0.6 / 0.4) and for less when out of its depth (level ÷ the level the place is tuned for, floor 0.5).
  The creatures keep their HP and damage, and the answer is counted from who stands *now*: a hero whose company is
  dead fights exactly the creatures he would have met alone. Measured: with no answer one sellsword took the first
  boss from 32 % to 60 %, and no price in gold holds a band once gold accumulates. The first landing raised enemy
  HP at the start of the fight (boss +60 %): it kept the kills in their bands and cost the proxy 8–15 points of
  survival, because the boss was harder per arrival and dead hirelings left their inflated enemies behind. The
  coordinator ruled that out: with the same boss rule as a hero alone, survival with a company must be at least
  the survival alone (± 2), with more boss kills. That is what was measured and holds **for an expedition of one
  level** (four hiring policies, first expedition and veteran); it is not claimed beyond it, and one measured case
  breaks it and is accepted: a veteran who takes two or three hirelings down to the second level under the
  hero-only rule survives 52–54 % against 62 % alone (Consequences). The hire screen and the battle HUD say what
  the answer is.
* **Costs are the game's own currencies.** A signing fee and a wage per expedition from banked gold (paid at the
  Gate in formation order; whoever is not paid leaves for good — the Gate warns first), a ration each whenever the
  hero eats — a meal that was due, a ration from his pack before it was, the meal of a rest: the hunger clock is
  shared and cannot be reset on one mouth (hunger costs them stress and HP, never life) — and the hero's vials if he
  chooses to spend them (`treatHireling`). Light is shared. Belt items, scrolls and tactics stay the hero's.
* **Death and the road home.** A hireling who dies in a fight is gone with their kit. When the hero falls the
  company breaks: each hireling gets out with 60 % (less by depth, a shaken mind, a ruined leg), rolled from a seed
  of its own; survivors stay under contract, the others are lost. Extraction brings everyone home; a night in
  Gravenhold mends what a surgeon can set and takes 30 stress off. `RunSummary.company` says what became of each.
* **Additive state, no migration.** `GameState.party?`, `VillageState.roster?`, `RunState.fallen?`,
  `RunSummary.company?`, `CombatContext.party?`, `Combatant.kind 'hireling'` / `classId?`. A hero who hires nobody
  never gets any of them: the save stays byte-identical, a fight draws the same rolls (`placeParty`, the company
  hooks of sim/run and every `isHireling` branch do nothing), and `sim:expeditions` prints the same tables. The
  roster is derived from the save seed and the expedition count until someone is hired. What a save does carry is
  checked field by field on load (`validateGameState`: every hireling's numbers, each part at most what class and
  level give it and empty when ruined, nobody a corpse — except a member whom the saved fight itself holds dead,
  as the fight mirrors them until it ends; never in the village, between rooms or on the roster —, at most three, ids of their own, a formation that is exactly them and the hero once each, well-formed
  fate lists): a damaged company is refused, never computed with.
* **In first person the company is plates, not figures.** Your own people stand beside and behind you. The battle
  HUD lists them down the left edge, front rank on top, with the hero's own slim row among them, so the column *is*
  the formation; a plate lunges when its hireling acts, shakes when a blow lands, shows HP, stress, part pips,
  statuses, the announced intent and how many enemies mean to strike it. Blood and sparks of a blow on a hireling
  show at the left edge of the view (`COMPANY_SPOT`); numbers pop beside the plate. Portraits are the hero's own
  bust art wearing the class kit (`render/scenes/fp/company.ts`): no new art. Rejected: billboards from behind at
  the left edge (four classes × poses × wounds of new art, and three figures plus a thrall hide the front rank).
* **One screen, no new route.** The Company tab of the character screen (collected by its tab glob, so no shell
  file changed) holds the roster, hire / dismiss, the line with its arrows, a read-only view of body, kit and
  skills, and field care in a run. The village hero panel, the Gate's loadout check and the exploration strip show
  the company and lead there.

## Consequences

* Measured (`pnpm sim:expeditions --policy '{"hire":…}'`, 640 per tier and policy, world.md §8.1): the no-hire
  tables are identical to main's, row for row, and solo fights are pinned to digests captured on main
  (`solo-digest.test.ts`). **The claim "not a trap" is scoped to what follows: one level, four policies.** Under
  the **matched** rule (the bot's hero-only boss and descent rules, the company's state ignored) a first
  expedition survives 69–70 % with any of four hiring policies against 69 % alone and kills
  the boss 39–55 % against 32 %; a veteran on one level 78–85 % against 75 %, kills 61–72 % against 48 %. Under the
  **prudent** rule (the company must be fit for a boss, whole enough to descend) first 70–74 %, veteran 73–77 %
  against 62 %.
* In the Drowned Abbey (ADR 0029, not tuned on): alone 59 % survive / 17 % kill; matched with one sellsword
  65 % / 33 %, with up to three 58 % / 23 %. A company's fights there found one shared reference (a line-wide debuff
  gave every receiver the skill's own `bonus` object): buffs are now copied per receiver.
* **Equal survival and a safer road mean more boss kills, by arithmetic.** A proxy that reaches the boss `R` % of the
  time survives about `98 − (R − kills)`: at a reach of 77–84 %, equal survival *is* 46–53 % kills, far above the
  single-hero band (25–35 %). The road is where a company helps most. The bands of world.md §8 stay the single-hero
  game's; a company is measured against "alone" under the same rule.
* **The accepted exception: a matched veteran who descends with two or three hirelings survives 52–54 % against
  62 % alone** (up to three 52 %, two back-liners 54 %; 52–53 % before the min-one fix of the hardening). Here
  hiring does cost survival. They kill
  the first boss 76–78 % of the time, go down twice as often, four levels under the second level's tuning; its
  rooms are safer with a company (30–33 % of descents die there against 42 % alone) but 25–31 % of descents walk
  healthy into its boss and die (2 % alone). With one hireling the same veteran survives 65–67 %, and the prudent
  proxy 73–77 % with any company. Not fixed by the answer: any setting that makes that boss winnable four levels
  under makes the second level easier with a company than the first.
  **Accepted as is** (coordinator ruling): the matched rule is a stress test, not a player — it descends on the
  hero's health alone, and a player sees the level a place is tuned for before taking the stairs.
* The answer and its four weights are tuned on four bot policies in the Ossuary's first two levels; other mixes
  (three back-liners, a level-10 company in the Cathedral) are extrapolation. It makes fights longer while the
  company stands, so the escalation ("the dark loses patience") decides more company fights than solo ones.
* The hardening is invisible on an enemy's HP bar (the bar is the creature's own); the player sees smaller numbers.
  The battle HUD says so under the company column (`battle-company-answer`) and the hire screen before signing.
* Two bodies of rules now exist for "a fighter on the hero's side": the hero (sim/body, wounds, afflictions, a
  200-point mind) and the hireling (creature parts, a 100-point bar). Anything that should apply to both (a new
  status, a shrine blessing) must name both.
* Hero spells and belt items still target `self`: the hero cannot heal a hireling in a fight; only the plague
  doctor mends. That is a content gap, not a rule.
* **Durability (ADR 0031) does not apply to hirelings.** Their kit is not made of `ItemInstance`s: it never wears,
  breaks or needs the smithy — its upkeep is in the wage. The wear rules are the hero's alone (`wear.ts` acts only
  on the hero's combatant): a blow that lands on a hireling wears none of the hero's armour, and a hireling's
  skills wear nothing (tested). **Permadeath (ADR 0028)**: the company breaks as on any death and the last screen
  says who got out; the Graveyard keeps only the hero.
* **Controller (ADR 0033)**: the company UI adds no key handler; everything is a focusable button, so the pad's
  spatial navigation plays it (scenario `company-gamepad`). One pad handler was needed: the village's building
  hotspots are boxes that reach up behind the hero panel, so the company row is tied to the portrait above it
  (down from the portrait, up from the row).
* Not done: a stance choice per hireling, hireling equipment or loot shares, hireling traumas and a Chapel service
  for their stress, a Surgeon service for a severed limb, enemy skills that target "the weakest of the line",
  billboards. The endless depths with a company are as untested as without one.
