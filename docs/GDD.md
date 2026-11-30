# DungeonSlash — Game Design Document

Status: living document. Owner: coordinator. Changes to rules or canonical IDs go through the coordinator
(see `docs/ARCHITECTURE.md`, "Ownership").

## 1. Pitch

A web-based **autobattle roguelike dungeon crawler** in **2.5D pixel art**, neo-gothic, cryptic and gory
(Bloodborne, Darkest Dungeon, Castlevania, Blasphemous). The player never clicks "attack": they **build** a hunter —
equipment, a brutal grid inventory, a PoE-style passive tree, prepared scroll spells and combat tactics — and then
watch that build survive (or not) descending into procedurally generated, low-light dungeons. Bodies break: limbs are
mangled or severed, eyes are lost, minds crack. Loot is extracted Tarkov-style: die and you lose what you carried.

Pillars:

1. **The build is the gameplay.** Equipment slots + grid inventory + skill tree + scrolls + tactics decide fights.
2. **Brutal resource pressure.** Every item takes grid space. Torches, bandages, rations, ammo and vials compete with
   loot for the same cells. Greed kills.
3. **Bodies and minds break.** Tarkov-style body parts, Darkest-Dungeon-style stress, afflictions and traumas.
4. **Dark, beautiful, gory.** Low light, dynamic torchlight, fog, blood that stays on the floor.

## 2. Core loop

```
Village (prepare) ──> Gravedigger's Gate (choose dungeon) ──> Level map (choose path)
     ^                                                           │
     │                                    rooms: combat / elite / curio / treasure / trap /
     │                                           shrine / rest / merchant / event / exit
     │                                                           │
     └── extract (after a boss, at an Exit room, or with a Return Bell) <── Boss ──> Descend (next level)
         death: lose everything carried except the secure pouch
```

## 3. The hero

One hero, created on the title screen: name + **origin**. He may lead a **company**: up to three **hirelings**
(§3.5), a party of four.

### 3.1 Attributes (7)

| Key | Name | Drives |
|---|---|---|
| `STR` | Strength | physical damage, heavy weapon/armour requirements, injury resistance (minor) |
| `AGI` | Agility | dodge, speed (turn frequency), flee chance, trap evasion |
| `VIT` | Vitality | max HP, bleed/blight resistance, deathblow resistance, injury resistance |
| `INT` | Intellect | spell power, max essence, scroll slots, scroll requirements |
| `WIL` | Willpower | stress resistance, affliction resistance / virtue chance, essence regen, holy/occult resistance |
| `PER` | Perception | accuracy, crit chance, search power (curios, hidden loot), trap detection, ambush avoidance |
| `LCK` | Luck | loot rarity (magic find), gold find, crit chance (minor), random-event outcomes |

Base 10 each, origin adds a spread. Attributes grow from the **skill tree** and **equipment** (PoE model, no
free attribute points).

### 3.2 Origins

| ID | Name | Bias | Starting kit | Tree start |
|---|---|---|---|---|
| `templar` | Templar | STR/VIT | longsword, kite_shield, chainmail, iron_sallet | north |
| `hunter` | Hunter | AGI/PER | serrated_cleaver, flintlock_pistol, hunter_coat, quicksilver_bullets | east |
| `occultist` | Occultist | INT/WIL | ritual_dagger, grimoire_catalyst, occult_vestments, tome_ember_volley, scroll_rite_of_mending | south |
| `gravedigger` | Gravedigger | PER/LCK | gravedigger_shovel, lantern, leather_jerkin, crypt_key | west |

### 3.3 Derived stats (StatBlock keys — canonical)

`maxHp, maxEssence, essenceRegen, speed, dodge, accuracy, critChance, critMult, physDamage, spellPower,
armor (per body part, from coverage), resist.{bleed,blight,fire,frost,shock,holy,occult}, stressResist,
injuryResist, deathblowResist, searchPower, trapSense, fleeChance, lightBonus, magicFind, goldFind,
scrollSlots, xpGain`.

Stat modifiers use PoE-style layers: **flat** → **increased/reduced (additive %)** → **more/less (multiplicative)**.

### 3.4 Levels and XP

XP from kills, rooms cleared, bosses. `xpToNext(L) = round(80 * L^1.6)`. Max level 60 (MVP). **Each level grants 1
passive skill point.** XP is not lost on death.

### 3.5 Hirelings (post-MVP, ADR 0030)

Hired at the **Gravedigger's Gate**: three offers of different classes after every expedition, near the hero's
level. A **signing fee**, a **wage** each time the company marches (unpaid, they leave for good) and a **ration**
each at every meal and rest.

| ID | Class | Line | Does | Fee / wage (lv 1) |
|---|---|---|---|---|
| `sellsword` | Sellsword | front | takes the blows meant for the front, cuts, stuns with the shield, braces | 90 / 30 |
| `marksman` | Marksman | back | shoots any enemy rank, aims for heads; a knife in the front rank | 110 / 35 |
| `flagellant` | Flagellant | front | bleeds the first two enemy ranks, whips up a frenzy, prays the party's dread down | 70 / 20 |
| `plague_doctor` | Plague Doctor | back | mends whoever is worst off, stops bleeding and rot, poisons the enemy line | 130 / 40 |

A hireling is a simpler body than the hero: a fixed kit (theirs: never edited, lost with them), six body parts
(limbs are mangled and severed; a severed limb stays), one **stress** bar 0–100 (at 100 the nerve breaks: weaker
for that fight, gone after it), a **Death's Door of their own** once per fight (the blow that should have killed
leaves them at 1 HP and sends them to the rear), levels to 12 from a share of fight XP. No equipment, tree or
tactics editor: each class fights by its own short skill list. **Dead is dead**; when the hero falls each hireling
gets out or is lost; a night in Gravenhold mends what can be set and eases the nerves.

## 4. Body, injuries and the mind

### 4.1 Body parts

`head, torso, armL, armR, legL, legR`. The head also tracks `eyeL, eyeR` (`intact | injured | lost`).
Max HP is split across parts: head 12%, torso 36%, each arm 13%, each leg 13%.

* Attacks roll a **hit location** (weights: torso 40, armL/armR 14, legL/legR 12, head 8). Skills can make
  **called shots** (bias to a part). PER raises the hero's head-hit weight.
* Armour protects only the parts it **covers** (helmet → head, chest → torso + arms at half, gloves → arms,
  legs → legs, boots → legs at half).
* A part at 0 HP is **mangled**: arm → items in that hand unusable and their bonuses gone; leg → −50% dodge,
  −25% speed (−35% when severed; prosthetics give part of it back), cannot flee; head or torso → **Death's Door**. Damage to a mangled limb overflows 50% to the torso.
* **Fighting with what is left** (ADR 0024): in a fight a one-handed weapon whose arm is ruined is taken up by the
  free other hand (−15 accuracy, ×0.8 damage), and a two-hander is swung with the one arm left that still has a
  full grip (−10, ×0.75). Neither grip holds a stance. A hero with no usable weapon fights with the body: punch,
  stump bash, kick, headbutt, bite, shoulder charge, by what is still there. These are blunt blows that scale with
  Strength, and the stump and the head pay for some of them. Creatures with no working arm kick and bite.
* **Severed**: a big hit on a mangled limb (or executioner skills) cuts it off. Permanent until the Surgeon fits a
  **prosthetic**. Gore event.
* **Eyes**: head hits can injure/destroy an eye. One eye lost: −accuracy, −PER. Both lost: permanently **Blind**
  (huge accuracy penalty; cannot read most scrolls) until an *Eldritch Eye* transplant.
* **Death's Door**: head or torso at 0. Any further hit to head/torso rolls `deathblowResist` (base 60%) or dies.
  Healing above 0 removes it and applies *Death's Door Recovery* (debuff for 3 rooms).

### 4.2 Wounds and statuses (canonical IDs)

Combat statuses: `bleed` (light/heavy), `blight` (poison), `burn`, `frostbite` (slow), `shocked` (stun chance),
`stun`, `blind` (temporary), `marked`, `guard`, `riposte`, `regen`, `hallowed`, `frenzy`; and, from the creatures
of the Drowned Abbey, `drowning` (held under: suffocation and stress each turn; ADR 0029).

Persistent wounds (survive combat, need items or the Surgeon): `fracture` (limb), `mangled` (limb),
`severed` (limb), `concussion` (head), `eyeInjured`, `eyeLost`, `infection` (untreated wound after 3 rooms; escalates
to `sepsis`: −max HP), `deathsDoorRecovery`.

Field treatment items: `bandage` (light bleed), `tourniquet` (heavy bleed, any limb), `splint` (fracture),
`antiseptic` (infection), `field_surgery_kit` (mangled → fractured), `smelling_salts` (stun/concussion).

### 4.3 Stress, afflictions, virtues, traumas

* **Stress** 0–200 (Darkest Dungeon). Sources: crits taken, darkness, horrors, gore, traps, failed curios,
  certain enemies' attacks (`stress` damage type on skills), hunger.
* At **100** → resolve check: virtue chance `25% + WIL bonus`, else affliction.
  * Afflictions: `paranoid, hopeless, masochistic, frenzied, fearful, irrational` (take random bad actions,
    refuse healing, extra stress, etc.).
  * Virtues: `stalwart, courageous, focused, vigorous, powerful` (stress −, buffs).
* At **200** → heart attack: Death's Door.
* **Traumas (quirks)** persist between runs until treated at the Chapel. Gained from afflictions, deaths, gore, events.
  * Negative: `hemophobia, claustrophobia, nyctophobia, ossophobia, night_terrors, tremors, kleptomania,
    phantom_limb, survivors_guilt, flagellant_urge`.
  * Positive: `hardened, eagle_eye, iron_gut, night_owl, bloodlust, lucky, quick_reflexes, steady_hands`.

## 5. Combat — autobattle

The hero and his company (up to four in a line, **ranks 1–4**, ordered by the player in Gravenhold, at the mouth
of a level and at rests) vs **1–4 enemies** in ranks (`rank 1` front … `rank 4` back). Enemy blows reach by rank:
whoever stands in front takes what is meant for the front; the hero may stand behind (from rank 3 his melee is
weaker). Every hireling standing in a fight makes its enemies harder to bring down (45–50 % each, less for the second and third, nothing once fallen). First person (ADR 0025): the
company is a column of plates at the left edge, the line top to bottom.

* **Turn order** — ATB: each combatant fills a gauge by `speed`; the fullest acts. The sim resolves **one action at a
  time** and returns a list of `CombatEvent`s; the renderer animates them and then asks for the next action.
* **Hero AI = player tactics.** An ordered list of rules `when <condition> do <action>` (FF12 gambits), evaluated
  top-down; first match wins; fallback = best weapon skill. Conditions: own HP%/part state/status, stress, enemy
  count/type/rank/HP%, light level, turn number. Actions: a weapon skill, a prepared scroll, a belt consumable,
  defend, flee.
* **Player interventions** during combat: pause, speed 1×/2×/4×, **Flee** (AGI check; fails cost a turn + stress),
  **Use belt item** (queued as the hero's next action). Only items in **belt slots** are usable in combat.
* **Skills** come from the equipped weapons (weapon type → skills), runes, scrolls and the tree.
* **Damage types**: `slash, pierce, blunt, fire, frost, shock, blight, holy, occult` + `stress` (mental).
* **Enemies have body parts too** (simplified per body plan) and can be dismembered and decapitated → gore events
  (blood spray, flying limbs, gibs, persistent blood decals). Losing an arm weakens them; losing the head kills.
* **Combat log** with gory prose ("The ghoul's claws open your left eye.").

### 5.1 Weapon types → skills

| Type | Hands | Skills (IDs) |
|---|---|---|
| `sword` | 1H | `slash`, `lunge` (rank 2), `riposte_stance` |
| `greatsword` | 2H | `cleave` (ranks 1–2), `overhead_smash` (stun) |
| `axe` | 1H/2H | `hack` (bleed), `rend_limb` (called shot: limb, sever chance) |
| `mace` | 1H/2H | `crush` (fracture chance), `skull_bash` (head, stun) |
| `spear` | 1H/2H | `thrust` (ranks 1–2), `impale` (pierce armour) |
| `dagger` | 1H | `stab` (crit), `gouge_eye` (head, blind) |
| `scythe` | 2H | `reap` (all ranks, weak), `harvest` (execute below 25%) |
| `cleaver` | 1H | `saw` (heavy bleed), `trick_shift` (swap stance: +reach) |
| `shovel` | 2H | `dig_in` (guard), `bury` (blunt, stress to undead) |
| `firearm` | off | `shoot` (ammo, interrupts/staggers), `point_blank` (ammo, huge) |
| `shield` | off | `shield_bash`, `brace` (guard) |
| `torch` | off | `burn` (fire), light source |
| `catalyst` | off | spell power; enables catalyst-only scrolls |
| `lantern` | off / belt | light source, `searchPower`. May also **hang on the belt**: a lantern in a belt quick slot still gives its light and search bonus (it costs a quick slot instead of the off hand), so two-handed builds can carry one. Torches must be held. |

Runes socketed in weapons add an element and a skill: `rune_flame` (`ember_strike`), `rune_frost` (`rime_cut`),
`rune_storm` (`arc_lash`), `rune_blood` (`blood_spray`, lifesteal), `rune_holy` (`smite`), `rune_void` (`void_rend`).
Oils (`fire_oil, holy_water, frost_resin`) give a weapon a temporary element for N fights.

## 6. Spells — scrolls and tomes

Spells are **items**. Before a run (or at a Rest room) the hero **prepares** scrolls into **scroll slots**
(`scrollSlots` stat: 1 + ⌊(INT−10)/4⌋ + tree). Only prepared scrolls can be cast in combat.

* **Scroll** (1×2): N charges; each cast spends one; at 0 it crumbles to ash. Cheap, found often.
* **Tome** (2×2): unlimited casts with a cooldown and essence cost, heavy requirements, rare.
* **Requirements** (any combination): attribute minimums (`INT ≥ 14`), **sight** (not Blind), **a free hand** / both
  arms, a **catalyst** off-hand, a **stress** window (eldritch spells need stress ≥ 100), **blood cost** (HP instead
  of essence), a **corpse** on the field.

Canonical spells (MVP): `ember_volley, pyre, rime_shard, grave_chill, storm_litany, lux_benedicta, rite_of_mending,
consecrate, sanguine_lance, hemoplague, blood_pact, whispers_of_the_void, eldritch_gaze, corpse_explosion,
bone_thrall, sanctuary, sight_beyond, umbral_step`.

## 7. Items, inventory and equipment

### 7.1 Grid inventory (RE4 / Tarkov)

* Every item has a **size W×H** in cells and may be **rotated** (R). Stackables stack up to `maxStack`.
* Hero storage: **pockets** (4 × 1×1, always), **belt** (equip slot; 2–6 quick slots, the only combat-usable
  slots), **backpack** (equip slot; its grid: `satchel` 4×3, `rucksack` 5×4, `gravedigger_pack` 6×5,
  `pilgrim_reliquary` 6×7), **secure pouch** (`reliquary_pouch` 2×2, survives death; upgradable 3×3).
* **Nested containers** ("modal slots"): container items have their own inner grid, opened in a modal, often larger
  than their outer size, with an item filter. `scroll_case` (1×2 → 1×4 scrolls), `apothecary_box`
  (2×2 → 3×3 consumables), `coin_purse` (1×1 → coins only, huge stack), `relic_case` (2×2 → 4×4 valuables, stash
  only). A container cannot hold a container with an equal or larger outer size.
* **Stash** (village): 10 wide × 12 tall, scrollable; Vault upgrades add rows (+4 each, rising cost) up to 10×40.

### 7.2 Equipment slots (canonical)

`head, chest, hands, legs, feet, neck, medallion, ring1, ring2, mainHand, offHand, belt, backpack, pouch` +
**scroll slots** (prepared scrolls) + **prosthetic** sockets (per limb, from the Surgeon).

Two-handed weapons occupy `mainHand` and block `offHand`.

### 7.3 Rarity and affixes

`common` (0 affixes) · `magic` (1–2) · `rare` (3–4) · `cursed` (2 strong affixes + 1 curse) · `relic` (fixed unique).
Item level = dungeon depth tier. Affixes are prefixes/suffixes with tiers by item level (PoE-like).

### 7.3b Durability (post-MVP, ADR 0031)

Weapons, shields, firearms and armour wear: a point for every blow struck with them (a firearm per shot), a point
for every blow landing on a part an armour piece covers, more for traps and for rust, acid and crushing blows. Below
25 % an item is **worn** (−10 % damage or armour); at 0 it is **broken**: it stays in its slot but gives nothing, and
a broken weapon leaves the hero to fight with what is left (§4.1). Relics are sturdy; jewellery, bags, catalysts,
lights and consumables never wear. Iron & Ichor repairs one piece or everything for gold (the missing share of the
item's value); a **repair kit** mends the most worn piece by 40 % between rooms. Damaged gear sells for less.

### 7.4 Tags, synergies and sets (combos)

Items carry **tags**: `blood, holy, silver, bone, flame, frost, storm, void, hunter, iron`. Counting tags across
equipped items unlocks **synergies** (e.g. *silver ×2: +25% damage vs beasts and undead*; *blood ×3: 6% lifesteal,
×5: crits cause hemorrhage*). **Named sets** (MVP): `pale_bishop` (holy/INT), `butchers_regalia` (bleed/STR),
`nightstalker` (AGI/crit/darkness) — 2/3/4-piece bonuses.

### 7.5 Canonical item bases (MVP)

* Main hand: `rusted_shortsword, longsword, bastard_sword(2H), zweihander(2H), hatchet, bearded_axe,
  executioner_axe(2H), mace, morning_star, warhammer(2H), spear, halberd(2H), stiletto, ritual_dagger,
  war_scythe(2H), serrated_cleaver, gravedigger_shovel(2H)`
* Off hand: `wooden_buckler, kite_shield, flintlock_pistol, blunderbuss, grimoire_catalyst, holy_censer,
  torch, lantern`
* Head: `leather_hood, iron_sallet, plague_doctor_mask, templar_greathelm, bone_crown`
* Chest: `tattered_robe, leather_jerkin, chainmail, hunter_coat, plate_cuirass, occult_vestments`
* Hands: `leather_gloves, chain_gauntlets, plate_gauntlets` · Legs: `cloth_trousers, leather_greaves, plate_greaves`
* Feet: `worn_boots, hunter_boots, iron_sabatons`
* Neck: `rosary, bone_charm_necklace, silver_chain` · Medallion: `medallion_of_saints, blood_medallion, eye_medallion`
* Rings: `iron_band, silver_ring, blood_ruby_ring, bone_ring, signet_ring`
* Belt: `rope_belt(2), leather_belt(3), bandolier(5)` · Backpack: `satchel, rucksack, gravedigger_pack,
  pilgrim_reliquary` · Pouch: `reliquary_pouch`
* Containers: `scroll_case, apothecary_box, coin_purse, relic_case`
* Consumables: `bandage, tourniquet, splint, antiseptic, field_surgery_kit, smelling_salts, blood_vial,
  greater_blood_vial, laudanum, antidote, ration, torch_bundle` (refuels light), `lethe_water` (respec 1 point),
  `return_bell` (escape), `fire_oil, holy_water, frost_resin, quicksilver_bullets, fire_bomb, throwing_knives`,
  `repair_kit` (post-MVP, mends worn gear)
* Runes: `rune_flame, rune_frost, rune_storm, rune_blood, rune_holy, rune_void`
* Spells: `scroll_<spellId>`, `tome_<spellId>`
* Keys: `crypt_key`
* Valuables (sell): `gold_coins` (stack), `silver_chalice, candelabra, ancient_coin, ruby, sapphire, onyx,
  bone_reliquary, saint_finger_bone, vial_of_ichor, cursed_idol` (stress while carried), `oil_painting` (3×2)
* Prosthetics (Surgeon): `hook_hand, clockwork_arm, peg_leg, iron_leg, glass_eye, eldritch_eye`

## 8. Passive skill tree (PoE-like)

* ~180–220 nodes for the MVP on a 2D layout; 4 origin start nodes (N/E/S/W), clusters between them.
* Node kinds: **small** (+attribute or minor stat), **notable** (named, strong), **keystone** (rule-changing,
  e.g. `blood_magic` — spells cost HP not essence; `iron_flesh` — cannot be severed, −30% dodge; `eldritch_sight` —
  blindness ignored, PER from INT; `martyrdom`; `berserker_heart`; `lantern_bearer`; `ghoul_hunger` — heal on
  corpse; `glass_cannon`).
* Allocation needs adjacency to an allocated node. 1 point per level. Respec: `lethe_water` refunds 1 node (only if
  the remaining tree stays connected).
* UI: pan/zoom, hover tooltips, search highlight, path preview to a hovered node.

## 9. Dungeons

### 9.1 Structure

A **dungeon** is a biome with **levels (depths)**. Each level is a procedurally generated **map**: a layered
DAG (Slay-the-Spire-like), 9–12 rows, 2–4 nodes per row, branching paths, ending in a **boss** room. After the boss:
**Descend** (next level, harder, better loot, keep everything) or **Return** to the village with the loot.

Room types: `combat, elite, treasure, curio, trap, shrine, rest, merchant, event, exit, boss`. Rooms are seeded:
the same seed gives the same map and the same rolls.

* **Light** (0–100): the torch burns down each room (−6) and in combat; `torch_bundle` refuels. Bands: radiant
  ≥76, dim ≥51, shadowy ≥26, dark ≥1, pitch-black 0. Lower light → more stress, more ambushes, stronger enemies,
  **better loot**. The renderer's light radius follows it.
* **Hunger**: every 5–7 rooms a ration is eaten (or −HP and stress). Rest rooms need a ration to rest.
* **Extraction**: only after a boss, at an `exit` room (rope ladder up; rare), or with `return_bell`.
* **Death**: lose everything equipped and carried except the secure pouch and its contents; gold found this run lost.
  The hero survives (dragged back by the Gravedigger), keeps level and tree, gains a negative trauma.
* **Permadeath** (opt-in per hunt at New Hunt, default off; [ADR 0028](adr/0028-permadeath-and-title-extras.md)):
  death ends the hunt. No Gravedigger, no fee, no burial kit; the save is erased the moment the hero dies and the hero
  is laid in the **Graveyard** (title screen: name, origin, level, where and how they fell). A skull marks a
  permadeath hunt on the title and in the village.

### 9.2 Biomes (canonical IDs)

| Dungeon | Enemies | Bosses (L1 / L2 / L3) |
|---|---|---|
| `ossuary` — The Ossuary, catacombs of bone | `skeleton_soldier, skeleton_archer, ghoul, bone_rat_swarm, crypt_acolyte, grave_knight (elite)` | `bone_warden`, `rat_mother`, `choir_of_teeth` |
| `crimson_cathedral` — The Crimson Cathedral, blood cult | `blood_cultist, flagellant_zealot, beast_hound, crimson_priest, vampire_thrall, executioner (elite)` | `vicar_sanguis` (beast transform), `bleeding_saint`, `red_bride` |
| `drowned_abbey` — The Drowned Abbey, tide-sunk cloister (post-MVP, ADR 0029) | `drowned_monk, fishman, abyssal_priest, eel_horror (elite)` | `tidebound_abbess` on every level: she returns with a phase more each time (`high_tide`; from level 2 `pearl`; from level 3 `deluge`) |

Deeper than level 3 repeats the biome with scaling ("endless depths").

The Drowned Abbey is the third and hardest dungeon (tuned for levels 12 / 16 / 20). It **opens when the first boss of
the Crimson Cathedral is dead**; the Gate says so while it is locked. What is its own:

* **Drowning.** Its creatures hold the hero under (`drowning`: breath and nerve lost every turn, worse aim), net and
  coil him (curses for a turn or two), and call tides that chill and **douse the torch**. They are `aquatic`: cold
  does little to them, lightning a great deal, and a wet hide burns badly.
* **Flooded rooms.** Some rooms of a level stand knee-deep in water, marked on the map once seen: walking in costs
  more light, and a fight there is fought slower and easier to hit. A road can be chosen round them.

### 9.3 Non-combat rooms

* **Curio**: coffin, altar, bookshelf, corpse pile, reliquary — search (PER/LCK) with risk (trap, stress, disease).
* **Treasure**: chest (may be a **mimic**, PER reveals), locked chests need `crypt_key`.
* **Trap**: AGI/PER check; failure → injury (fracture, bleed, eye) or stress.
* **Shrine**: pray (gamble: buff/curse/stress), offer blood (HP for a boon), desecrate.
* **Rest**: spend a ration to heal, treat wounds, reduce stress; prepare scrolls.
* **Merchant**: wandering peddler, high prices.
* **Event**: text event with 2–3 choices and stat checks (weird pilgrims, a weeping statue, a starving child…).

## 10. The village — Gravenhold

A gothic hamlet beneath a blood moon. Hub screen (pixel-art night scene, clickable buildings):

| ID | Building | Service |
|---|---|---|
| `vault` | The Vault | stash; buy stash rows and containers; secure-pouch upgrade |
| `market` | The Pale Market | buy basics, **sell anything** (junk/valuables economy) |
| `smithy` | Iron & Ichor | weapons/armour; socket/unsocket runes; repairs (§7.3b) |
| `apothecary` | Apothecary | consumables, meds, ammo, oils |
| `scriptorium` | Scriptorium | scrolls and tomes |
| `chapel` | Chapel of Ash | stress relief, cure afflictions and traumas, `lethe_water` |
| `surgeon` | Surgeon's Hall | heal wounds, fit prosthetics, eye transplants |
| `gate` | Gravedigger's Gate | choose dungeon, loadout check, enter; **hirelings** wait here (the Company tab) and are paid here |

Shops restock after each expedition. Prices scale with rarity/affixes. Starting gold: 250.

**Flea market** (post-MVP, ADR 0032): at the Pale Market the hero lists Vault items at his own price (fair value
suggested; a listing fee that grows steeply with overpricing); a simulated crowd buys while he is away, more readily
when cheap and for rare, relic and set pieces, and a "sold while you were away" note greets him (flea income repays a
death debt like any income). The market remembers: selling many of one base gluts it (−8 % a sale, to half), buying
raises it, and the memory fades each expedition; every merchant prices by it, never below list. Tooltips at the
market show the fair value and its trend.

## 11. Screens and HUD

Title (new/continue/settings; Graveyard when someone fell in permadeath; changelog and source link, ADR 0028) · Village hub · Character (equipment paper doll, **body diagram**, stats, traumas,
inventory, prepared scrolls, tactics) · Stash (side by side with inventory) · Shops · Skill tree · Dungeon select ·
Level map · Room (2.5D diorama + event/loot panels) · **Battle** · Boss aftermath (Descend/Return) · Death
("YOU DIED") · Extraction summary · Settings (volumes, gore level, screen shake, default combat speed).

**Battle HUD**: hero panel (portrait, HP, essence, stress bar, Tarkov-style body diagram coloured per part with
wound icons), belt quick slots, prepared scrolls with charges/cooldowns, enemy plates (HP, part damage, statuses,
intent), turn-order strip, combat log, speed controls, pause, flee, tactics editor shortcut, light meter.

**Exploration HUD**: light meter, rations/torches count, gold carried, depth/level, minimap of the level DAG.

**Glossary terms** (post-MVP, ADR 0034): the game's words are explained where they stand. Stats, attributes,
statuses, wounds, the mind, light, rarity and the other rules are highlighted in any text (the sheet, item and
battle tooltips, the tree, the gate, shops); hovering one shows its explanation, whose own highlighted words open
further explanations, up to four deep. A tooltip with such words locks after a moment (a gilt line fills) or at once
on Shift, so the mouse can move into it; by touch, a tap pins it and a tap on a word inside opens the next. Every
entry is in the **Codex**, searchable, on the character screen and in Settings.

**Input** (ADR 0033): mouse, touch (ADR 0027), keyboard and gamepad all play the whole game. What a player does is a
named action (confirm, back, rotate, pause, belt 1–6, …) with default keys (the game's original ones) and default
standard-pad buttons (A confirm, B back, X rotate / inspect, Y item menu / flee, LB / RB tabs, Start pause / menu,
View the equipment sheet, D-pad and left stick move the focus, triggers battle speed or tree zoom). Settings → Controls
rebinds any action on either device (swapping a clash) and resets to the defaults. With a pad the focus walks the UI
spatially (grids cell by cell, the tree node by node, modals trap it) under a pixel focus ring shown only to keyboard
and pad players; hints show the pad's glyphs while a pad is in use.

**Onboarding** (post-MVP, [ADR 0035](adr/0035-tutorial-tours.md)): three short guided tours — *First steps* in
Gravenhold (buildings, hero, the Gate, equipment, the grid, belt and secure pouch, attributes and stats, the tree,
tactics), *Into the dark* at the first level map (the map, room types, light, hunger, extraction, the cost of death) and
*First blood* in the first fight (autobattle, turn order, enemy plates and intents, the body, belt, speed / pause /
flee, stress, the log; the fight waits meanwhile). A spotlight frames the thing explained and the card never hides it;
some steps ask the player to do it (open the sheet, drag an item into the pouch, open the tree, pick a room) with a
"Show me". Only the first tour is offered (*I know the way* skips them all); later ones start by themselves, each with
Skip. One-shot hints mark later firsts (a wound to treat, an affliction, a level gained, worn gear, hirelings, the flea
market, the Drowned Abbey, a room's choice). Settings → Tutorial turns hints off and replays everything; the title and
the village offer the replay too.

## 12. Presentation

* Internal resolution **640×360**, integer-scaled, nearest-neighbour. Everything art-wise is **generated in code**
  (no external image or audio files) — see ADR 0002/0003 and `docs/ART_DIRECTION.md`.
* **2.5D**: side-view dioramas with depth (perspective floor, back wall, mid props, foreground silhouettes, parallax),
  dynamic per-pixel-ish lighting (torch radius from the light meter), fog, dust, embers.
* **Gore**: blood particles, sprays, pools/decals that persist for the fight, flying limbs and gibs, decapitations,
  hit-stop, screen shake, red flashes. Settings: gore `off | reduced | full`.
* **Audio**: procedural WebAudio — gothic organ, choir pads, harpsichord, bells, low strings, drums. Tracks:
  `title, village, dungeon_ossuary, dungeon_cathedral, dungeon_abbey, battle, boss, victory, death`.
  In the Drowned Abbey a low choir and submerged organ swell between tolls and water drops. SFX list in ADR 0003.
