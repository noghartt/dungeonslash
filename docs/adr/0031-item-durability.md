# ADR 0031: Item durability — gear wears by fixed amounts, breaks in its slot, and is mended at the smithy

* Status: accepted
* Date: 2026-12-02

## Context

The post-MVP backlog asks for durability and repair: weapons and armour should wear down over expeditions, so the
smithy has a reason to exist between runs and a long descent costs something besides blood and light. Three things
constrained the design. Saves already exist and must load unchanged (no `GAME_STATE_VERSION` bump). The combat
engine is deterministic with one rng stream (ADR 0015), so a new rule that drew random numbers would move every
measured fight (ADR 0023). And ADR 0024 already decided what a hero with no usable weapon does: he fights with what
is left.

## Decision

* **What wears** (`durabilityClass`, `src/data/items/durability.ts`): main-hand weapons, shields and firearms in the
  off hand, and armour pieces (head, chest, hands, legs, feet). Jewellery, belts, bags, containers, catalysts,
  censers, torches, lanterns, consumables, scrolls and runes do not. Catalysts and light sources were left out on
  purpose: nothing in a fight strikes with them, and the torch already burns the run's light.
* **Maximum by class and rarity** (`DURABILITY_BASE` × `DURABILITY_RARITY`): one-hander 45, two-hander 65, firearm 40,
  shield 60, helmet 30, chest 45, gloves / legs / boots 35; magic ×1.1, rare ×1.25, cursed ×1, **relic ×1.6**.
* **Stored as points lost**: `ItemInstance.wear?: number` (additive, optional). A missing field is a whole item, so
  every item of an older save, every fresh drop and every shop offer is at full durability with no migration.
  Restoring durability fully deletes the field.
* **Wear is fixed, never rolled** (`WEAR`): every skill used from a held item wears it by 1 (a firearm per shot, a
  shield per bash or brace, a weapon riposte per counter; a relic's own skill — Smite from Aldric's Oath — keeps the
  relic's id, so its damage, worn penalty and wear all go through the one item `weaponItemFor` resolves); every blow that lands on a part wears each armour piece covering that part (and a
  shield covering it) by 1; a raised guard that soaks a blow wears a held shield by 1; a trap that catches the hero
  (sprung unseen, or a failed disarm / edge past of a detected one: `trapWear`) wears every armour piece by 4; `wearGear` effects on enemy skills add their own amount (Rusty Slash
  +1, Crushing Blow +3, the great maw's Swallow +2, the mimic's Digestive Spit +3 to armour and weapon; the Drowned
  Abbey adds five more, ADR 0029). Because
  nothing is rolled, a fight with gear that crosses no threshold resolves exactly as before (a test switches wear
  off and compares the events).
* **Thresholds** (`wearState`): *whole*; *worn* below 25 % (a worn weapon's skills deal ×0.9 damage, a worn armour
  piece or shield keeps 90 % of its armour); *broken* at 0: the item stays in its slot but gives nothing — no
  modifiers, armour, skills, tags or set pieces (`effectiveEquipment` and `equipmentSynergies` skip it). A broken
  main-hand weapon makes the hero disarmed (`mainGrip` → `none`), so the ADR 0024 body attacks take over; the hand
  that holds it is still full, so no off-hand grip is improvised around it.
* **In a fight**: crossing a threshold emits the additive `CombatEvent` `itemWorn` (`condition: 'worn' | 'broken'`,
  slot, durability after) and a log line ("Your longsword's edge splinters."), then recomputes the hero at once
  (`refreshHero`), so a broken chest piece's armour is gone for the next blow. The audio director maps a *broken*
  `itemWorn` to the existing `hit_armor` cue (a two-line addition in `src/audio/director.ts`, no new sound); the
  battle timeline plays it like `loot`; fx and the view ignore it.
* **Repair at Iron & Ichor** (`src/sim/village/repair.ts`, hooked into `listServices` / `treat` in two lines):
  services `repair_all` and `repair_item` (new `ServiceId`s, smithy). Price per item
  `⌈ value of the whole item × missing fraction × 0.5 ⌉` (`repairPrice`), so a relic costs more to mend than a common
  sword. Village only, atomic. No Vault discount: repairs are cheap enough already (a typical expedition costs a
  starter 15–30 gold to mend).
* **The field repair kit** (`repair_kit`, 1×1, stack 3, 30 gold; staple at the smithy and the apothecary; drops as a
  consumable, weight 4): `repairGear` restores 40 % of the maximum of the most worn piece worn (or
  `UseItemTarget.gearId`, only where the access table lets the hero reach it: never the stash from a dungeon), usable between rooms (rest rooms included) and in the village, never in a fight; refused
  when nothing is damaged. Its icon is code-drawn in `src/render/icons/art/items/consumables.ts`.
* **Value**: a damaged item is worth `value × (0.4 + 0.6 × durability fraction)` (`itemValue`), so selling broken
  gear pays less than mending it and selling it whole.
* **The bot** repairs in the village (everything when it can keep its reserve, else the most worn equipped pieces
  below 70 %) and carries one repair kit (bought last, with what is left), which it uses on the road when a piece it
  wears turns worn or broken.

## Consequences

* Measured with the careful bot (`DURABILITY=1 pnpm vitest run src/sim/run/durability.bench.test.ts`, 200 seeds): an
  extracted first expedition costs the main weapon 14–27 % and the chest 18–25 % (templar and gravedigger at the top,
  the hunter and occultist, who shoot and cast, at the bottom); a veteran's depth-2 run 18–30 %. Nothing breaks in
  one expedition; a hero who never visits the smithy has a worn weapon after three or four.
* Balance does not move: `sim:balance` is identical cell for cell (fresh gear never crosses a threshold in one
  reference fight) and `sim:expeditions` stays at 0 out of band (first 69 / 58 / 32 % before and after; veteran
  62 / 73 / 50 %, extraction from depth 2 14 → 15 %, healthy-standard death share 28 → 27 %, still an *edge*).
  Durability is a cost across expeditions, which the per-expedition yardstick does not see; the fuzz bot plays
  several in a row and repairs.
* A broken item mid-fight changes the hero's stats in the fight (recompute), which is the one place where stats
  are not fixed for the whole fight; wear below a threshold changes nothing until it crosses one.
* The paper doll and the gear grids show a wear pip (amber below 75 %, red when worn) and cross out a broken piece;
  tooltips carry a durability bar; the smithy's Services tab lists the repairs with their bars. The first-person
  battle view does not yet show a broken weapon (the hero's viewmodel keeps the whole blade) — open.
* Not done: durability for catalysts and lights, wear on dropped loot (everything drops whole), a Vault-level
  discount, and repairing in the dungeon at a merchant.
