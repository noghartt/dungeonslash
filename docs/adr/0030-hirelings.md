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
  line steps back; a full line of four has no room for one.
* **The dungeon answers numbers, and hiring is never a trap.** Every hireling who walks into a fight raises the HP
  of every creature in it by 45 / 45 / 50 / 45 % (minion / normal / elite / boss, `COMPANY_ENEMY_HP_PCT`); damage is
  not raised. A head is weighed: +9 % per hireling level beyond the first (their own growth, answered in kind), and
  at a boss a back-liner counts 0.65 of a head (a gun or a pair of hands is not a body in the boss's way).
  Measured: with no answer one sellsword took the first boss from 32 % to 60 % and a veteran's from 50 % to 78 %,
  and no price in gold holds a band once gold accumulates. The first landing (boss 60, unweighed) kept the kills
  in their bands but cost the proxy 8–15 points of survival: the boss was harder per arrival and the company
  brought the hero to its door more often. The coordinator ruled that out (survival with a company ≥ alone ± 2);
  the numbers above are the ones that meet it with the least extra kills.
* **Costs are the game's own currencies.** A signing fee and a wage per expedition from banked gold (paid at the
  Gate in formation order; whoever is not paid leaves for good — the Gate warns first), a ration each at every meal
  and rest (hunger costs them stress and HP, never life), the hero's vials if he chooses to spend them
  (`treatHireling`). Light is shared. Belt items, scrolls and tactics stay the hero's.
* **Death and the road home.** A hireling who dies in a fight is gone with their kit. When the hero falls the
  company breaks: each hireling gets out with 60 % (less by depth, a shaken mind, a ruined leg), rolled from a seed
  of its own; survivors stay under contract, the others are lost. Extraction brings everyone home; a night in
  Gravenhold mends what a surgeon can set and takes 30 stress off. `RunSummary.company` says what became of each.
* **Additive state, no migration.** `GameState.party?`, `VillageState.roster?`, `RunState.fallen?`,
  `RunSummary.company?`, `CombatContext.party?`, `Combatant.kind 'hireling'` / `classId?`. A hero who hires nobody
  never gets any of them: the save stays byte-identical, a fight draws the same rolls (`placeParty`, the company
  hooks of sim/run and every `isHireling` branch do nothing), and `sim:expeditions` prints the same tables. The
  roster is derived from the save seed and the expedition count until someone is hired.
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

* Measured (`pnpm sim:expeditions --policy '{"hire":…}'`, 640 per tier, world.md §8.1, after item durability
  (ADR 0031) was merged): the no-hire tables are identical to main's, row for row (first 69 % survive / 58 % reach /
  32 % kill, veteran 62 / 73 / 50, 15 % out of depth 2). A bot that hires one sellsword: first 69 / 69 / 39, veteran
  75 / 77 / 56. Up to three: first 67 / 77 / 46, veteran 68 / 84 / 61. Back line first: 68 / 81 / 51 and 77 / 77 / 62.
  One flagellant: 70 / 59 / 31 and 70 / 73 / 49. Survival is at or above the single-hero numbers everywhere.
* **Equal survival and a safer road mean more boss kills, by arithmetic.** A proxy that reaches the boss `R` % of the
  time survives about `98 − (R − kills)`: at a reach of 77–81 %, equal survival *is* 46–51 % kills, above the
  single-hero band (25–35 %). The road, not the boss, is where a company helps most (fewer ruined limbs, fewer bells
  rung), and raising the road's share from 45 to 55 did not change that. The bands of world.md §8 stay the
  single-hero game's; a company is measured against "alone", not against them.
* The hiring proxy is more careful than the first one: it fights a boss only with the company fit (65 % HP each) and
  descends only with everyone's head and torso at half. A captain who walks a half-dead line up to a boss still pays
  for every head; the Gate and the Company tab show the line's state, the game does not stop him.
* `COMPANY_ENEMY_HP_PCT` and its two weights are tuned on four bot policies in the Ossuary's first two levels; other
  mixes (three back-liners, a level-10 company in the Cathedral) are extrapolation. It makes long fights longer, so
  the escalation ("the dark loses patience") decides more company fights than solo ones.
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
