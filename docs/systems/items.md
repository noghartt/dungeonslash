# Items, loot and inventory (sim-items)

Owner: `sim-items`. Code: `src/sim/items/`, `src/sim/inventory/`. Content: `src/data/items/` (bases, relics, loot
tables), `src/data/affixes/`, `src/data/sets/` (sets and tag synergies). Spec: GDD §6, §7, §9.1, §10; ADR 0005, 0007.
The tables at the end are generated from the registries (regenerate them when the data changes).

## Rules

### Item instances

* `createItem(base, ctx, {count, ilvl})`: a `common` instance with id `i<n>` from `ctx.ids`, `stack` clamped to
  1..`maxStack`, scroll `charges` from `SPELL_ITEM_INFO` (src/data/items/spells.ts), empty rune `sockets`, and for
  every base with a `container` block an empty inner grid `item:<id>` with `owner: {itemId, baseId}` and a private
  copy of the filter.
* `generateItem(base, ctx, {ilvl, rarity?, magicFind?, count?})`: bases that cannot have affixes (all stackables,
  consumables, containers, bags, scrolls…) are always `common`. Otherwise the rarity is rolled with these weights
  (non-common weights × `1 + magicFind / 100`):

  | rarity | weight |
  |---|---|
  | common | 100 |
  | magic | 40 + 4 × ilvl |
  | rare | 10 + 2.5 × ilvl |
  | cursed | 4 + ilvl |
  | relic | 0.6 + 0.3 × ilvl, only when the base has a relic with `minIlvl ≤ ilvl` (else 0; a forced relic without one becomes rare) |

  At ilvl 1 with no magic find ≈ 27% magic, 8% rare, 3% cursed.
* Affixes: magic 1–2 (≤ 1 prefix, ≤ 1 suffix); rare 3–4 (≤ 2 prefixes, ≤ 2 suffixes); cursed = 1 prefix + 1 suffix
  at the **strong** tier (the best tier unlocked at the item level, or one above it when it exists) + 1 curse. One
  affix per `group`. An affix fits a base when its `kinds`, `slots` and `weaponTypes` filters all pass; groups
  starting with `local_` need an `armor` block. Tiers unlock at item levels 1, 2, 4, 6, 9 (`ILVL_TIERS`); among the
  unlocked tiers lower ones are more likely (weights n, n−1, …, 1 from the lowest).
* Names: common → base name; magic → "Prefix Base Suffix" computed from the affixes ("Serrated Cleaver of the
  Leech"); rare → a stored two-word name ("Gallows Verdict"); cursed → stored "Prefix Base Curse"
  ("Grave-Kissed Silver Ring of Rot"); relic → the relic's name.
* Tags (`itemTags`): base tags ∪ affix `addsTag` ∪ relic `extraTags` ∪ tags of socketed runes, each once per item.

### Bonuses for sim/stats

* `equipmentBonuses(equipment)` lists, per equipped item: the implicit (`{kind:'item', id: baseId}`: base bonus,
  weapon `accuracy` / `critChance` as flat modifiers conditional on `weaponTypes: [type]`, `light.lightBonus`), each
  affix (`{kind:'affix'}`), each socketed rune's `rune.bonus` (`{kind:'rune'}`) and the relic (`{kind:'item', id:
  relicId}`). Weapon and rune skills are NOT in `Bonus.skills` (sim/combat `availableSkills`); relic skills are.
  A relic whose rules include a keystone flag also grants that keystone node's whole bonus (modifiers, triggers:
  e.g. Glass Psalter → `glass_cannon`'s damage taken and less max HP) as a part with source id
  `keystone:<id>`; sim/stats skips it when the hero has allocated the same keystone (no double stacking).
* **Local armour**: on items with an `armor` block (armour and shields), affix modifiers targeting `armor` raise the
  piece's own armour and are not in the bonus. `itemArmor(item) = round((armor + Σ local flat) × (1 + Σ local
  increased / 100))`; per part: `itemArmor × covers[part]`. `armor` affixes on jewellery / belts are global.
* Percent stats that start at 0 (`physDamage`, `spellPower`, `damage`, `damageTaken`, `lifesteal`, …) always use
  **flat** percent points in the data ("+15% spell power" = flat `spellPower` 15).
* `equipmentSynergies(equipment)`: tag counts (each equipped item counts each tag once), set counts (distinct
  equipped bases of the set) and the active thresholds, cumulative, as `{kind:'synergy', id:'<tag>_<n>'}` /
  `{kind:'set', id:'<set>_<n>'}` sources.
* `carriedBonuses(items)` / `carriedStressPerRoom(items)`: `cursed_idol` (rule `stress_while_carried`).

### Prices

`itemValue(item) = round((base.value × RARITY_VALUE × (1 + 0.12 × Σ tiers of non-curse affixes) × chargeFactor +
Σ socketed rune values) × stack)`, at least 1. `RARITY_VALUE`: common 1, magic 1.75, rare 3, cursed 2, relic 10.
Scroll `chargeFactor = 0.4 + 0.6 × charges / fresh charges`. Charity items (contract-8, the Gravedigger's burial kit)
are worth 1 gold a unit and stack only with charity units. Container contents are not included. Shops apply their
`buyPct` / `sellPct` on top, and the market pressure of the base (sim/village, world.md §6.2); the flea market's fair
value is 55 % of it under the same pressure (ADR 0032).

### Durability (post-MVP, ADR 0031)

Code: `src/sim/items/durability.ts` (rules), `src/data/items/durability.ts` (numbers), `src/sim/combat/wear.ts` (in a
fight), `src/sim/run/wear.ts` (traps, the repair kit), `src/sim/village/repair.ts` (the smithy).

* **What wears** (`durabilityClass`): main-hand weapons, off-hand shields and firearms, armour (head, chest, hands,
  legs, feet). Never: jewellery, belts, bags, pouches, containers, catalysts, censers, torches, lanterns,
  consumables, scrolls, runes, valuables, prosthetics (`maxDurability` = 0).
* **Maximum** = `DURABILITY_BASE[class] × DURABILITY_RARITY[rarity]`, rounded:

  | class | base | | rarity | × |
  |---|---|---|---|---|
  | one-handed weapon | 45 | | common | 1 |
  | two-handed weapon | 65 | | magic | 1.1 |
  | firearm | 40 | | rare | 1.25 |
  | shield | 60 | | cursed | 1 |
  | head | 30 | | relic | 1.6 |
  | chest | 45 | | | |
  | hands, legs, feet | 35 | | | |

* **State**: `ItemInstance.wear` = points lost; missing = whole (old saves and fresh items), cleared when fully
  repaired. `wearState`: `whole` ≥ 25 % left, `worn` below 25 %, `broken` at 0.
* **Wear (fixed, never rolled)** — `WEAR`: a skill used from a held item 1 (firearms per shot, shields per bash or
  brace); a blow landing on a part: 1 to each armour piece / shield whose `covers` includes the part (physical
  damage only, not ticks or costs); a guard soaking a blow: 1 to a held shield; a trap that catches the hero (sprung
  unseen, or a failed disarm of a detected one): 4 to every armour piece and a held shield; a weapon riposte: 1; `wearGear { amount, what }` effects (enemy skills `enemy_rusty_slash` +1,
  `enemy_crushing_blow` +3, `enemy_swallow` +2, `enemy_mimic_spit` +3 armour and weapon).
* **Effects**: worn weapon ×0.9 damage on its skills (`WORN_DAMAGE_MULT`); worn armour / shield ×0.9 armour inside
  `itemArmor` (`WORN_ARMOR_MULT`); broken: `itemArmor` 0, and the item is skipped by `effectiveEquipment` (sim/stats)
  and `equipmentSynergies` / `equipmentBonuses` — no modifiers, rules, skills, tags, set pieces. A broken main-hand
  weapon disarms (ADR 0024 improvised attacks); it still fills the hand. Crossing a threshold in a fight emits
  `itemWorn` and recomputes the hero.
* **Value**: `itemValue × (0.4 + 0.6 × fraction left)` for damaged items (runes keep their full worth).
* **Repair**: `repairPrice(item) = ⌈ itemValue(whole) × missing / max × 0.5 ⌉` (≥ 1 when anything is missing).
  Smithy services `repair_all` (every damaged owned item: equipped in slot order, then carried and stashed) and
  `repair_item`. The `repair_kit` (consumable, dungeon / village, `repairGear { pct: 40 }`) restores 40 % of the
  maximum of `UseItemTarget.gearId` or the equipped piece with the lowest fraction; refused (`unavailable`) when
  nothing is damaged.
* **Tooltip**: `describeItem` adds "Durability c/m" and the worn / broken line, and `ItemView.durability`.

### Loot

`rollLoot(table, ctx, {depth, light, magicFind, goldFind})`: `rolls` entries (+1 when the light band is dark or
pitch black and the table can roll at all), each picked by weight among entries with `minDepth ≤ depth` (base
entries also need the base's `minIlvl ≤ depth`); a kind entry picks a base of that kind by `dropWeight` among bases
with `minIlvl ≤ depth`. Items get `ilvl = depth`; magic find = finder's + darkness (radiant 0, dim +10, shadowy +25,
dark +45, pitch black +75). Gold: `gold` range × (1 + 0.25 × (depth − 1)) × (1 + goldFind / 100), as `gold_coins`
stacks. Stackables over `maxStack` are split. Never drops pouches (drop weight 0, no pouch entries).

Table ids (agreed with sim-world and sim-combat):

| id | used by |
|---|---|
| `<dungeon>_combat`, `_elite`, `_boss`, `_treasure`, `_curio`, `_event`, `_shrine`, `_trap` | `DungeonDef.loot` per room type (`roomLootTable`) |
| `<dungeon>_treasure_locked` | the crypt-key chest (`roomLootTable(d, 'treasure', {locked: true})`) |
| `<dungeon>_merchant_stock` | a pool for the dungeon peddler |
| `enemy_minion`, `enemy_normal`, `enemy_elite`, `mimic`, `boss_<bossId>` | `EnemyDef.loot` (`enemyLootTable(tier, creature)`) |
| `curio_<curioId>` | curios |
| `minor_trinkets`, `field_supplies`, `scrolls_any`, `valuables_any`, `gear_any` | events, shrines, `{kind:'loot'}` effects |

### Uniques and easter eggs (items-data)

* Content: `src/data/items/uniques.ts`. **Unique relics** sit on existing affixable bases (same size and slot) and
  work exactly like the first sixteen relics. **Unique bases** (`UNIQUE_ITEM_BASES` in ids.ts: consumables and one
  valuable) have `unique: true` and drop weight 0, so kind entries and shops never pick them.
* Every unique carries `lore` (an in-world flavour quote), `visual` (renderer hint: `glow`, `engraving`, `palette`
  as master-palette ramp names, a one-line `shape`) and `dropHint`. `describeItem` passes `lore`, `visual`,
  `unique` and `easterEgg` on in the `ItemView`; trigger lines now read as text ("On a critical hit: 40% chance to
  inflict stun (1 turn)", `formatTrigger`).
* **Exclusive** relics (`exclusive: true`; all easter eggs are) never come from the random `relic` rarity roll
  (`randomRelicsOfBase`); they drop only from loot entries that name them. A base whose only relics are exclusive
  rolls `rare` instead of `relic`.
* Loot entries (additive fields): `relicId` (with `baseId` = the relic's base) drops exactly that unique, gated by
  its `minIlvl`; `maxDepth` ("first floor only"); `lightBands` (the band at the roll: Pale Moonlight only in pitch
  black); `secret: {mod, rem}` (only when `rollLoot` gets `opts.seed` with `seed mod mod = rem`, never without a
  seed). `lootEntryActive(entry, depth, band, seed?)` is the single gate.
* Drop conditions: a specific boss (`BOSS_UNIQUES`, weight 2 ≈ 7% per kill, easter eggs 0.5–0.8 ≈ 2–3%), depth
  (`minDepth` / `maxDepth`), light band, curios (bookshelf, corpse pile), traps, mimics, shrines, the new table
  `shrine_desecrated` (the spoils of a desecrated shrine: valuables and the Stolen Halo) and the save-seed secret
  `CARTRIDGE_SECRET` (seed ≡ 3 mod 7: the grey cartridge). A data test caps every unique entry at 5% of its table's
  weight and checks that each exclusive / unique base is reachable.
* Wiring: every shrine `desecrate` success (src/data/dungeons/rooms.ts) rolls `shrine_desecrated`, and sim/run's
  loot calls (`safeRollLoot` from fights, rooms and `{kind:'loot'}` effects) pass `seed: state.seed`, so the
  cartridge secret is live in one save in seven. Balance: `sim:balance` and `sim:fuzz` unchanged (fixed kits),
  `sim:expeditions` within noise.

### Inventory (ADR 0005)

* **Grids**: `cells` (an item covers w×h, h×w rotated) or `slots` (one item per cell whatever its size, never
  rotated: pockets, belts, scroll case, coin purse). Placement checks, in order: merge onto a stack of the same base
  with room at (x, y) → bounds → filter (`kinds`/`baseIds` alternatives, `excludeKinds`, unrotated `maxW`/`maxH`) →
  nesting (`Grid.owner`: a container only into a strictly larger outer AREA, never into its own grid; this also makes
  cycles impossible) → stash-only (`relic_case` only in grid `stash`) → stack cap → overlap (slots grids report the
  occupant as `swapWith`).
* **Stack caps** (contract-2): a stack may hold `maxStack`, or the owning container's `stackLimit` when larger
  (`coin_purse` 1000). A bigger stack is refused elsewhere (`stack_full`); `moveItem` moves at most what fits and
  `quickMove` / `stow` at state level split it into capped stacks with fresh ids.
* **What stacks** (`sameStackKind` / `canStack` in sim/items, `sameStackable` in grid.ts): the same base with
  `maxStack` > 1 and the same stack-relevant properties — rarity, affixes, generated name, relic, scroll charges,
  rune sockets (none = empty list), weapon coating and the Gravedigger's `charity` mark (it changes the value). Not
  compared: `ilvl` (the target keeps its own), rotation and provenance (`foundThisRun`): identical things always
  share a stack, wherever they came from.
* **Merges** move units out of the incoming item: a full merge leaves the incoming instance at `stack` 0 (used up);
  a partial one leaves the rest where it was (dropped by hand: the overflow stays on the source). Every path that
  places items merges first: dropping onto a stack (`moveItem` / `canPlace` report `mergeInto`), `splitStack`
  onto a stack, `autoPlace` / `stow` / `quickMove` (Take all) / `sortGrid` (top up every partial stack of every
  target grid, then free cells, overflow split into capped stacks), loot piles (`addToRoomLoot`), shop buys
  (`buy` stows or merges at the target cell; a buy must land whole).
* **Belt top-ups**: `stow` puts a new stack on the belt only for combat items, but a partial stack the player hung
  there by hand (rations, a torch bundle) is topped up like any other (`mergeOnlyTargets`). The pouch is still
  filled only by hand.
* **Splitting** (UI): shift-drag asks how many units on drop; the context menu's Split picks a count and carries it.
* **Hero**: pockets (4 slots, 1×1 only), belt (`slots`, consumables / ammo / oils / `torch` / `lantern`), backpack, pouch;
  belt/backpack/pouch grids are the `contents` of the equipped items. `stow` order (play-opus #661): the belt only
  for combat-usable items (consumables / oils usable in a fight, ammo) and the lantern → nested containers whose
  filter names the item (scroll case, apothecary box, coin purse) → backpack → pockets → other nested containers;
  existing stacks are topped up first everywhere. The secure pouch is filled only by hand. `quickMove` of a stack
  that does not fit whole tops up existing stacks with what fits and leaves the rest where it was.
  `consumeItems` order: belt → pockets → backpack → their nested containers → pouch (never equipment or prepared
  scrolls).
* **Equipment** (`canEquip`): the base lists the slot (`wrong_slot`); main hand needs a usable right arm, off hand a
  usable left arm, a two-hander both (`hand_unusable`, from sim/body `usableHands`); the off hand is blocked while
  the main hand holds a two-hander (`two_handed`); attribute requirements against the hero's final attributes
  (`requirements`); the pouch slot is `slot_blocked` once a pouch is in it. Equipping swaps the occupant back to
  where the new item came from (else it is stowed, else the stash in the village / the loot pile in a run); a
  two-hander pushes the off-hand item into the bags (or fails with `two_handed`).
* **Belt-hung lantern** (GDD §5.1): a `lantern` in a belt quick slot still gives its light and search: only its
  `lightBonus` / `searchPower` modifiers (implicit, affixes, relic) go into `equipmentBonuses`
  (`beltLanternBonuses`); no other stats, rules, keystones, tags or set pieces. Only the first one in the belt
  counts, and only while no lantern is held in the off hand. In pockets / backpack it gives nothing.
  It is not a combat action (no `consumable` block); torches must be held. This is how the gravedigger carries the
  kit lantern next to the two-handed shovel (`stow` puts a lantern on the belt first when there is a free slot).
* **The secure pouch** (contract-2): one per save, equipped by `createHero` and never moved, unequipped, stowed,
  quick-moved or discarded (`slot_blocked`); `loseCarried` keeps it and its contents; `upgradePouch` (sim/village)
  resizes its grid.
* **Scroll slots**: only `scroll` / `tome` items (`wrong_slot`); occupied slots swap. Sealed slots (coordinator
  ruling #476): when the `scrollSlots` stat drops, prepared scrolls are never displaced — slots at index ≥ the stat
  keep their scroll SEALED (not castable, sim/combat) until the stat recovers or the player unprepares it; nothing
  can be prepared into a sealed slot (`unavailable`). `syncScrollSlots` / `scrollSlotsFor`: grow to the stat with
  empty slots, trim only TRAILING empty slots beyond it (#483: holes before a sealed scroll stay), so
  `length === scrollSlots || (length > scrollSlots && last slot occupied)`. Inventory actions apply this after any change of equipment or prepared scrolls; sim-world's
  `settleHero` at its sync points.
* **Access** (`canAccess`, the table on `InventoryAccess`): every state-level action checks the source and the
  target; a nested container inherits the rule of its outermost holder. During a fight nothing (`in_combat`), after
  a run ended nothing (`not_in_run`), the stash only in the village (`not_in_village`), scroll slots in the village
  or a Rest room (`unavailable`), the loot pile while the room has one.
* **Atomicity**: every state-level action runs in a transaction (`Tx`) and rolls back on failure, so `{ok:false}`
  leaves the state untouched. `canPlace` is a dry run of `moveItem` (same answer, state unchanged).
* **Stats follow the gear**: after any action that changes the equipment or the prepared scrolls, the hero's stats
  are recomputed with the run's context (light, buffs): HP per part and essence are capped at the new maxima but
  never raised (swapping gear never heals); scroll slots follow the sealed-slot rule below.
* **Sorting** (`sortGrid(state, gridId, by = 'kind')`): re-packs a `cells` grid first-fit in a deterministic order
  (`kind`: kind, larger footprint first, name, rarity; `size`; `name`; `value` highest first), merging same-base
  stacks up to their cap and rotating where that packs; falls back to largest-first, `no_space` (unchanged) when
  neither fits; access-checked; a no-op on `slots` grids.
* **foundThisRun** (provenance): set by sim/run on loot it creates (and on peddler purchases), never by inventory
  moves, so an item carried into the dungeon, dropped on a loot pile and taken back is not "found". Found and
  carried-in units DO share a stack (user report: two torch-bundle stacks side by side); the stack then records how
  many of its units were found, `foundUnits` (missing = all of them), read through `foundUnitsOf` (clamped to
  `stack`: units used out of a mixed stack are the carried-in ones first). Merges and splits move the found units
  first (`transferUnitsTx`, `splitOffTx`); the extraction summary and the stake count `foundPortion`, so they stay
  exact (play-astra #626.4). Both fields are cleared in the village. Saves with stacks split by provenance are not
  consolidated on load: they merge on the next drop / Take all / sort.
* `autoPlace` / `stow` of an item that already sits in one of the target grids re-place it (no duplicate, no
  0-unit placement left behind).
* **Death**: `loseCarried(hero)` removes every equipped item except the pouch, the prepared scrolls and the pockets;
  returns the lost top-level items.

### API for other areas

* sim/stats: `equipmentBonuses`, `equipmentSynergies`, `itemArmor`, `carriedItems` + `baseOf(i).carriedBonus`
  (or `carriedBonuses`), `canEquip`, `stow`, `createItem`.
* Durability (ADR 0031): `maxDurability`, `durabilityOf`, `durabilityFraction`, `wearState`, `isBroken`, `isWorn`,
  `addWear`, `restoreDurability`, `missingDurability`, `repairPrice`.
* sim/combat: `heroGrids(hero).belt` (slot x = quick-slot index), `baseOf(item).weapon/consumable`, `removeFromGrid`,
  `rollLoot`, `generateItem`.
* sim/run, sim/village: `rollLoot`, `roomLootTable`, `enemyLootTable`, `findGrid`, `findItem`, `quickMove`, `stow`,
  `consumeItems`, `countItems`, `loseCarried`, `itemValue`, `createGrid` (loot grids).
* UI: `canPlace` (drag feedback), `moveItem`, `sortGrid`, `equip`, `unequip`, `rotate`, `splitStack`, `quickMove`, `discard`,
  `prepareScroll`, `unprepareScroll`, `describeItem`, `itemName`, `occupancy`.
* Tests and fixtures: `src/sim/inventory/testkit.ts` (`villageKit`, `enterRoom`, `inventoryProblems`, `unitTotals`).

## Item bases

### Main hand

| id | name | size | type | hands | damage | sockets | req | tags | set | implicit | value | ilvl |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| rusted_shortsword | Rusted Shortsword | 1×3 | sword | 1 | 3–6 slash | 0 |  |  |  | +2 speed | 8 | 1 |
| longsword | Longsword | 1×4 | sword | 1 | 6–10 slash | 1 | STR 11 | iron |  | +5 acc | 40 | 1 |
| bastard_sword | Bastard Sword | 1×5 | greatsword | 2 | 9–15 slash | 2 | STR 14, AGI 10 | iron |  | −6 speed | 70 | 1 |
| zweihander | Zweihänder | 2×5 | greatsword | 2 | 12–20 slash | 2 | STR 17 | iron |  | −12 speed | 110 | 2 |
| hatchet | Hatchet | 1×2 | axe | 1 | 4–8 slash | 0 |  | hunter |  | +4 speed | 20 | 1 |
| bearded_axe | Bearded Axe | 2×3 | axe | 1 | 6–11 slash | 1 | STR 12 | iron |  |  | 45 | 1 |
| executioner_axe | Executioner’s Axe | 2×4 | axe | 2 | 13–22 slash | 2 | STR 16 | blood iron | butchers_regalia | +5% crit; −12 speed | 120 | 2 |
| mace | Mace | 1×3 | mace | 1 | 5–9 blunt | 1 | STR 11 | iron |  |  | 35 | 1 |
| morning_star | Morning Star | 2×3 | mace | 1 | 7–12 blunt | 1 | STR 13 | iron |  | +3% crit | 65 | 2 |
| warhammer | Warhammer | 2×5 | mace | 2 | 13–21 blunt | 2 | STR 18 | iron |  | −15 speed | 115 | 2 |
| spear | Spear | 1×5 | spear | 1 | 6–10 pierce | 1 | AGI 11 | hunter |  | +5 acc | 35 | 1 |
| halberd | Halberd | 2×6 | spear | 2 | 11–18 pierce | 2 | STR 15, AGI 12 | iron |  | −8 speed | 95 | 2 |
| stiletto | Stiletto | 1×2 | dagger | 1 | 3–6 pierce | 1 | AGI 12 | hunter | nightstalker | +8% crit; +10 speed | 45 | 1 |
| ritual_dagger | Ritual Dagger | 1×2 | dagger | 1 | 3–5 pierce | 1 | INT 11 | blood void |  | +5% crit; +6 speed; +10% spell power | 50 | 1 |
| war_scythe | War Scythe | 2×5 | scythe | 2 | 10–17 slash | 2 | STR 13, AGI 13 | bone |  | +4% crit; −8 speed | 100 | 2 |
| serrated_cleaver | Serrated Cleaver | 1×3 | cleaver | 1 | 5–9 slash | 1 | AGI 11 | blood hunter | butchers_regalia |  | 50 | 1 |
| gravedigger_shovel | Gravedigger’s Shovel | 1×5 | shovel | 2 | 7–12 blunt | 1 |  | bone iron |  | −5 speed; +5 search power | 30 | 1 |

### Off hand

| id | name | size | type | hands | damage | sockets | req | tags | set | implicit | value | ilvl |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| wooden_buckler | Wooden Buckler | 2×2 | shield | 1 | 1–3 blunt | 0 |  |  |  | armour 2; +4% dodge | 15 | 1 |
| kite_shield | Kite Shield | 2×3 | shield | 1 | 2–4 blunt | 0 | STR 11 | iron |  | armour 6; −3 speed | 50 | 1 |
| flintlock_pistol | Flintlock Pistol | 2×1 | firearm | 1 | 10–16 pierce | 1 | PER 11 | hunter silver |  | +5 acc; +5% crit; ammo quicksilver_bullets | 70 | 1 |
| blunderbuss | Blunderbuss | 3×1 | firearm | 1 | 14–24 pierce | 1 | STR 12 | hunter iron |  | −10 acc; ammo quicksilver_bullets; −3 speed | 95 | 2 |
| grimoire_catalyst | Grimoire | 2×2 | catalyst | 1 | 0–0 occult | 1 | INT 12 | void |  | +15% spell power; +5 maximum essence | 60 | 1 |
| holy_censer | Holy Censer | 1×2 | catalyst | 1 | 0–0 holy | 1 | WIL 11 | holy | pale_bishop | +10 light; +8% spell power; +5% stress resistance | 55 | 1 |
| torch | Torch | 1×2 | torch | 1 | 2–4 fire | 0 |  | flame |  | +15 light | 4 | 1 |
| lantern | Lantern | 1×2 | lantern | 1 | 0–0 blunt | 0 |  | iron |  | +25 light; +10 search power | 40 | 1 |

### Armour

| id | name | size | slot | armour | req | tags | set | implicit | value | ilvl |
|---|---|---|---|---|---|---|---|---|---|---|
| leather_hood | Leather Hood | 2×2 | head | 2 |  | hunter | nightstalker | +2% dodge | 12 | 1 |
| iron_sallet | Iron Sallet | 2×2 | head | 5 |  | iron |  |  | 40 | 1 |
| plague_doctor_mask | Plague Doctor’s Mask | 2×2 | head | 2 |  |  |  | +20% blight resistance; +5% stress resistance | 55 | 1 |
| templar_greathelm | Templar Greathelm | 2×2 | head | 9 | STR 13 | holy iron |  | −2 Perception; +10% holy resistance | 90 | 2 |
| bone_crown | Bone Crown | 2×1 | head | 1 |  | bone void |  | +2 Intellect; +2 Willpower | 110 | 2 |
| tattered_robe | Tattered Robe | 2×3 | chest | 1 |  |  |  | +5 maximum essence | 5 | 1 |
| leather_jerkin | Leather Jerkin | 2×3 | chest | 4 |  |  |  |  | 25 | 1 |
| chainmail | Chainmail | 2×3 | chest | 8 | STR 11 | iron |  | −3 speed | 70 | 1 |
| hunter_coat | Hunter’s Coat | 2×3 | chest | 5 |  | hunter | nightstalker | +3% dodge; +10% bleed resistance | 60 | 1 |
| plate_cuirass | Plate Cuirass | 3×3 | chest | 14 | STR 15 | iron |  | −8 speed; −5% dodge | 150 | 2 |
| occult_vestments | Occult Vestments | 2×3 | chest | 2 | INT 11 | void |  | +10% spell power; +10 maximum essence | 65 | 1 |
| leather_gloves | Leather Gloves | 1×2 | hands | 1 |  |  |  | +3% accuracy | 10 | 1 |
| chain_gauntlets | Chain Gauntlets | 2×2 | hands | 3 | STR 11 | iron | butchers_regalia |  | 35 | 1 |
| plate_gauntlets | Plate Gauntlets | 2×2 | hands | 5 | STR 13 | iron |  | −2% dodge | 70 | 2 |
| cloth_trousers | Cloth Trousers | 2×2 | legs | 1 |  |  |  |  | 6 | 1 |
| leather_greaves | Leather Greaves | 2×2 | legs | 3 |  |  | butchers_regalia |  | 25 | 1 |
| plate_greaves | Plate Greaves | 2×3 | legs | 7 | STR 13 | iron |  | −4 speed | 85 | 2 |
| worn_boots | Worn Boots | 2×2 | feet | 1 |  |  |  |  | 6 | 1 |
| hunter_boots | Hunter’s Boots | 2×2 | feet | 2 |  | hunter | nightstalker | +4 speed; +5% flee chance | 45 | 1 |
| iron_sabatons | Iron Sabatons | 2×2 | feet | 5 | STR 12 | iron |  | −3 speed | 60 | 1 |

### Jewellery

| id | name | size | slot | armour | req | tags | set | implicit | value | ilvl |
|---|---|---|---|---|---|---|---|---|---|---|
| rosary | Rosary | 1×1 | neck |  |  | holy | pale_bishop | +2 Willpower; +5% stress resistance | 35 | 1 |
| bone_charm_necklace | Bone Charm Necklace | 1×1 | neck |  |  | bone |  | +5% injury resistance; +4 maximum health | 30 | 1 |
| silver_chain | Silver Chain | 1×1 | neck |  |  | silver |  | +10% occult resistance | 45 | 1 |
| medallion_of_saints | Medallion of Saints | 1×1 | medallion |  |  | holy silver | pale_bishop | +15% holy resistance; +5% deathblow resistance | 60 | 1 |
| blood_medallion | Blood Medallion | 1×1 | medallion |  |  | blood | butchers_regalia | +2% lifesteal | 60 | 1 |
| eye_medallion | Eye Medallion | 1×1 | medallion |  |  | void |  | +2 Perception; +10 search power | 55 | 1 |
| iron_band | Iron Band | 1×1 | ring1/ring2 |  |  | iron |  | +1 Strength; +5 maximum health | 15 | 1 |
| silver_ring | Silver Ring | 1×1 | ring1/ring2 |  |  | silver |  | +8% occult resistance; +1 Luck | 35 | 1 |
| blood_ruby_ring | Blood Ruby Ring | 1×1 | ring1/ring2 |  |  | blood |  | +2% lifesteal | 70 | 2 |
| bone_ring | Bone Ring | 1×1 | ring1/ring2 |  |  | bone |  | +5 maximum essence; +1 Intellect | 35 | 1 |
| signet_ring | Signet Ring | 1×1 | ring1/ring2 |  |  | holy | pale_bishop | +10% gold find; +1 Willpower | 50 | 1 |

### Belts, backpacks, pouch, containers

| id | name | outer | inner | mode | filter | notes | value |
|---|---|---|---|---|---|---|---|
| rope_belt | Rope Belt | 2×1 | 2×1 | slots | consumable, ammo, oil, torch, lantern |  | 5 |
| leather_belt | Leather Belt | 2×1 | 3×1 | slots | consumable, ammo, oil, torch, lantern |  | 25 |
| bandolier | Bandolier | 3×1 | 5×1 | slots | consumable, ammo, oil, torch, lantern |  | 70 |
| satchel | Satchel | 2×3 | 4×3 | cells | any |  | 20 |
| rucksack | Rucksack | 3×3 | 5×4 | cells | any |  | 60 |
| gravedigger_pack | Gravedigger’s Pack | 3×4 | 6×5 | cells | any | −2 speed | 120 |
| pilgrim_reliquary | Pilgrim’s Reliquary | 4×4 | 6×7 | cells | any | −4 speed | 220 |
| reliquary_pouch | Reliquary Pouch | 1×2 | 2×2 | cells | any |  | 50 |
| scroll_case | Scroll Case | 1×2 | 4×1 | slots | scroll |  | 45 |
| apothecary_box | Apothecary Box | 2×2 | 3×3 | cells | consumable, oil, ammo |  | 60 |
| coin_purse | Coin Purse | 1×1 | 2×1 | slots | gold_coins, ancient_coin | stacks up to 1000 | 30 |
| relic_case | Relic Case | 2×2 | 4×4 | cells | valuable | stash only | 150 |

### Consumables, oils, ammo, runes, keys, valuables, prosthetics

| id | name | kind | size | stack | use | effects | value |
|---|---|---|---|---|---|---|---|
| bandage | Bandage | consumable | 1×1 | 5 | combat/dungeon/village → self | cleanse, heal 3–5, treatWound eyeInjured, treatWound eyeLost | 6 |
| tourniquet | Tourniquet | consumable | 1×1 | 3 | combat/dungeon/village → self | cleanse, treatWound severed | 12 |
| splint | Splint | consumable | 1×2 | 2 | combat/dungeon/village → self | treatWound fracture | 15 |
| antiseptic | Antiseptic | consumable | 1×1 | 3 | combat/dungeon/village → self | treatWound infection | 12 |
| field_surgery_kit | Field Surgery Kit | consumable | 2×2 | 1 | dungeon/village → self | treatWound mangled, stress 10 | 60 |
| smelling_salts | Smelling Salts | consumable | 1×1 | 3 | combat/dungeon/village → self | cleanse, treatWound concussion, stress -5 | 10 |
| blood_vial | Blood Vial | consumable | 1×1 | 5 | combat/dungeon/village → self | heal 15–22 | 18 |
| greater_blood_vial | Greater Blood Vial | consumable | 1×1 | 3 | combat/dungeon/village → self | heal 30–40, status regen | 45 |
| laudanum | Laudanum | consumable | 1×1 | 3 | combat/dungeon/village → self | stress -25, buff | 20 |
| antidote | Antidote | consumable | 1×1 | 3 | combat/dungeon/village → self | cleanse | 12 |
| ration | Ration | consumable | 1×1 | 3 | dungeon → self | feed, heal 2–4 | 5 |
| torch_bundle | Torch Bundle | consumable | 1×2 | 3 | combat/dungeon → none | light 40 | 8 |
| lethe_water | Lethe Water | consumable | 1×1 | 1 | dungeon/village → self | respec | 150 |
| return_bell | Return Bell | consumable | 1×1 | 1 | dungeon → none | extract | 45 |
| fire_oil | Fire Oil | oil | 1×1 | 3 | combat/dungeon/village → weapon | coatWeapon | 20 |
| holy_water | Holy Water | oil | 1×1 | 3 | combat/dungeon/village → weapon | coatWeapon | 20 |
| frost_resin | Frost Resin | oil | 1×1 | 3 | combat/dungeon/village → weapon | coatWeapon | 20 |
| quicksilver_bullets | Quicksilver Bullets | ammo | 1×1 | 12 |  |  | 2 |
| fire_bomb | Fire Bomb | consumable | 1×1 | 3 | combat → allEnemies | damage 6–10, status burn | 25 |
| throwing_knives | Throwing Knives | consumable | 1×1 | 6 | combat → enemy | damage 4–7, status bleed | 3 |
| repair_kit | Repair Kit | consumable | 1×1 | 3 | dungeon/village → none | repairGear 40% | 30 |
| rune_flame | Rune of Flame | rune | 1×1 | 1 | socket: fire, ember_strike |  | 80 |
| rune_frost | Rune of Frost | rune | 1×1 | 1 | socket: frost, rime_cut |  | 80 |
| rune_storm | Rune of Storms | rune | 1×1 | 1 | socket: shock, arc_lash |  | 80 |
| rune_blood | Rune of Blood | rune | 1×1 | 1 | socket: slash, blood_spray |  | 90 |
| rune_holy | Rune of the Saints | rune | 1×1 | 1 | socket: holy, smite |  | 90 |
| rune_void | Rune of the Void | rune | 1×1 | 1 | socket: occult, void_rend |  | 100 |
| crypt_key | Crypt Key | key | 1×1 | 5 |  |  | 25 |
| gold_coins | Gold Coins | currency | 1×1 | 100 |  |  | 1 |
| silver_chalice | Silver Chalice | valuable | 1×2 | 1 |  |  | 60 |
| candelabra | Candelabra | valuable | 2×3 | 1 |  |  | 75 |
| ancient_coin | Ancient Coin | valuable | 1×1 | 10 |  |  | 15 |
| ruby | Ruby | valuable | 1×1 | 5 |  |  | 80 |
| sapphire | Sapphire | valuable | 1×1 | 5 |  |  | 90 |
| onyx | Onyx | valuable | 1×1 | 5 |  |  | 70 |
| bone_reliquary | Bone Reliquary | valuable | 2×2 | 1 |  |  | 140 |
| saint_finger_bone | Saint’s Finger Bone | valuable | 1×1 | 1 |  |  | 100 |
| vial_of_ichor | Vial of Ichor | valuable | 1×1 | 1 |  |  | 85 |
| cursed_idol | Cursed Idol | valuable | 1×2 | 1 |  | +4 stress/room carried | 320 |
| oil_painting | Oil Painting | valuable | 3×2 | 1 |  |  | 260 |
| hook_hand | Hook Hand | prosthetic | 1×2 | 1 | armL/armR fit 120g |  | 80 |
| clockwork_arm | Clockwork Arm | prosthetic | 2×3 | 1 | armL/armR fit 400g |  | 350 |
| peg_leg | Peg Leg | prosthetic | 1×3 | 1 | legL/legR fit 100g |  | 60 |
| iron_leg | Iron Leg | prosthetic | 1×3 | 1 | legL/legR fit 350g |  | 300 |
| glass_eye | Glass Eye | prosthetic | 1×1 | 1 | eyeL/eyeR fit 60g |  | 40 |
| eldritch_eye | Eldritch Eye | prosthetic | 1×1 | 1 | eyeL/eyeR fit 600g |  | 500 |

## Affixes

### prefixes (33)

| id | name | group | rolls on | tag | T1 | top tier |
|---|---|---|---|---|---|---|
| cruel | Cruel | phys_damage | weapon |  | +8–14% physical damage | T5 (ilvl 9): +51–65% physical damage |
| honed | Honed | crit_chance | weapon |  | +2–3% critical chance | T5 (ilvl 9): +11–13% critical chance |
| steady | Steady | accuracy | weapon/offhand |  | +3–5% accuracy | T5 (ilvl 9): +17–21% accuracy |
| serrated | Serrated | status_chance | weapon | blood | +4–6% status chance | T5 (ilvl 9): +20–25% status chance |
| smouldering | Smouldering | element_damage | weapon/offhand | flame | +8–12% damage with fire | T5 (ilvl 9): +36–45% damage with fire |
| rimebound | Rimebound | element_damage | weapon/offhand | frost | +8–12% damage with frost | T5 (ilvl 9): +36–45% damage with frost |
| storm_touched | Storm-Touched | element_damage | weapon/offhand | storm | +8–12% damage with shock | T5 (ilvl 9): +36–45% damage with shock |
| hallowed | Hallowed | element_damage | weapon/offhand | holy | +8–12% damage with holy | T5 (ilvl 9): +36–45% damage with holy |
| void_touched | Void-Touched | element_damage | weapon/offhand | void | +8–12% damage with occult | T5 (ilvl 9): +36–45% damage with occult |
| silvered | Silvered | versus_damage | weapon/offhand | silver | +10–15% damage against undead, beast, vampire | T5 (ilvl 9): +41–52% damage against undead, beast, vampire |
| flaying | Flaying | versus_damage | weapon | hunter | +10–15% damage against human, cultist | T5 (ilvl 9): +41–52% damage against human, cultist |
| grave_kissed | Grave-Kissed | crit_mult | weapon/offhand | bone | +10–15% critical multiplier | T5 (ilvl 9): +41–52% critical multiplier |
| stalking | Stalking | dark_damage | weapon/offhand | hunter | +10–15% damage in shadow or darkness or pitch black | T5 (ilvl 9): +41–52% damage in shadow or darkness or pitch black |
| swift | Swift | speed | weapon |  | +3–4 speed | T5 (ilvl 9): +12–14 speed |
| fleet | Fleet | speed | slots feet |  | +3–4 speed | T5 (ilvl 9): +12–14 speed |
| iron_bound | Iron-Bound | local_armor | armor/offhand | iron | +1–2 armour | T5 (ilvl 9): +7–9 armour |
| reinforced | Reinforced | local_armor_pct | armor/offhand |  | 15–25% increased armour | T5 (ilvl 9): 81–100% increased armour |
| vital | Vital | max_hp | armor/offhand/belt |  | +4–7 maximum health | T5 (ilvl 9): +26–33 maximum health |
| unyielding | Unyielding | injury_resist | armor |  | +4–6% injury resistance | T5 (ilvl 9): +20–25% injury resistance |
| shadowed | Shadowed | dodge | armor/jewelry/belt |  | +2–3% dodge | T5 (ilvl 9): +11–13% dodge |
| martyrs | Martyr’s | deathblow | armor/jewelry/belt | holy | +3–4% deathblow resistance | T5 (ilvl 9): +15–18% deathblow resistance |
| lucid | Lucid | stress_resist | armor/jewelry/belt |  | +4–6% stress resistance | T5 (ilvl 9): +20–25% stress resistance |
| sanguine | Sanguine | lifesteal | weapon/jewelry | blood | +1–1% lifesteal | T5 (ilvl 9): +5–6% lifesteal |
| arcane | Arcane | spell_power | offhand/jewelry/armor |  | +6–10% spell power | T5 (ilvl 9): +32–40% spell power |
| wellspring | Wellspring | max_essence | offhand/jewelry/armor |  | +3–5 maximum essence | T5 (ilvl 9): +21–27 maximum essence |
| gilded | Gilded | gold_find | armor/jewelry/belt |  | +6–10% gold find | T5 (ilvl 9): +32–40% gold find |
| fortunate | Fortunate | magic_find | jewelry |  | +5–8% magic find | T5 (ilvl 9): +27–35% magic find |
| lantern_lit | Lantern-Lit | light | offhand/jewelry, slots offHand/neck/medallion | flame | +3–5 light | T5 (ilvl 9): +17–21 light |
| bone_carved | Bone-Carved | max_hp | jewelry | bone | +3–5 maximum health | T5 (ilvl 9): +20–25 maximum health |
| pilgrims | Pilgrim’s | xp_gain | jewelry |  | +4–6% experience gained | T5 (ilvl 9): +20–25% experience gained |
| ironclad | Ironclad | global_armor | jewelry/belt | iron | +1–1 armour | T5 (ilvl 9): +4–5 armour |
| frostbitten | Frostbitten | resist_pair | armor | frost | +8–12% frost resistance; +3–5% fire resistance | T5 (ilvl 9): +33–40% frost resistance; +12–15% fire resistance |
| stormproof | Stormproof | resist_pair | armor | storm | +8–12% shock resistance; +3–5% frost resistance | T5 (ilvl 9): +33–40% shock resistance; +12–15% frost resistance |

### suffixes (35)

| id | name | group | rolls on | tag | T1 | top tier |
|---|---|---|---|---|---|---|
| of_the_ox | of the Ox | attr_STR | weapon/offhand/armor/jewelry/belt |  | +1–1 Strength | T5 (ilvl 9): +6–7 Strength |
| of_the_wolf | of the Wolf | attr_AGI | weapon/offhand/armor/jewelry/belt |  | +1–1 Agility | T5 (ilvl 9): +6–7 Agility |
| of_the_bear | of the Bear | attr_VIT | weapon/offhand/armor/jewelry/belt |  | +1–1 Vitality | T5 (ilvl 9): +6–7 Vitality |
| of_the_owl | of the Owl | attr_INT | weapon/offhand/armor/jewelry/belt |  | +1–1 Intellect | T5 (ilvl 9): +6–7 Intellect |
| of_the_anchorite | of the Anchorite | attr_WIL | weapon/offhand/armor/jewelry/belt |  | +1–1 Willpower | T5 (ilvl 9): +6–7 Willpower |
| of_the_hawk | of the Hawk | attr_PER | weapon/offhand/armor/jewelry/belt |  | +1–1 Perception | T5 (ilvl 9): +6–7 Perception |
| of_the_magpie | of the Magpie | attr_LCK | weapon/offhand/armor/jewelry/belt |  | +1–1 Luck | T5 (ilvl 9): +6–7 Luck |
| of_the_furnace | of the Furnace | resistFire | armor/jewelry/belt/offhand |  | +6–10% fire resistance | T5 (ilvl 9): +31–38% fire resistance |
| of_winter | of Winter | resistFrost | armor/jewelry/belt/offhand |  | +6–10% frost resistance | T5 (ilvl 9): +31–38% frost resistance |
| of_grounding | of Grounding | resistShock | armor/jewelry/belt/offhand |  | +6–10% shock resistance | T5 (ilvl 9): +31–38% shock resistance |
| of_the_plague_pit | of the Plague Pit | resistBlight | armor/jewelry/belt/offhand |  | +6–10% blight resistance | T5 (ilvl 9): +31–38% blight resistance |
| of_clotting | of Clotting | resistBleed | armor/jewelry/belt/offhand | blood | +6–10% bleed resistance | T5 (ilvl 9): +31–38% bleed resistance |
| of_the_saint | of the Saint | resistHoly | armor/jewelry/belt/offhand | holy | +6–10% holy resistance | T5 (ilvl 9): +31–38% holy resistance |
| of_the_abyss | of the Abyss | resistOccult | armor/jewelry/belt/offhand | void | +6–10% occult resistance | T5 (ilvl 9): +31–38% occult resistance |
| of_the_leech | of the Leech | lifesteal | weapon/jewelry | blood | +1–2% lifesteal | T5 (ilvl 9): +5–7% lifesteal |
| of_haste | of Haste | speed | jewelry/belt |  | +2–3 speed | T5 (ilvl 9): +10–12 speed |
| of_the_shade | of the Shade | dodge | armor/offhand/jewelry |  | +2–3% dodge | T5 (ilvl 9): +11–13% dodge |
| of_precision | of Precision | accuracy | weapon/jewelry/armor |  | +3–5% accuracy | T5 (ilvl 9): +17–21% accuracy |
| of_slaughter | of Slaughter | crit_mult | weapon/jewelry |  | +8–12% critical multiplier | T5 (ilvl 9): +34–42% critical multiplier |
| of_ruin | of Ruin | crit_chance | jewelry/armor, slots hands/neck/medallion/ring1/ring2 |  | +1–2% critical chance | T5 (ilvl 9): +5–7% critical chance |
| of_vigour | of Vigour | max_hp_pct | armor/belt |  | 3–4% increased maximum health | T5 (ilvl 9): 12–14% increased maximum health |
| of_the_lamp | of the Lamp | light | armor/belt, slots head/belt | flame | +3–5 light | T5 (ilvl 9): +17–21 light |
| of_searching | of Searching | search | armor/jewelry |  | +3–5 search power | T5 (ilvl 9): +17–21 search power |
| of_wariness | of Wariness | traps | armor/jewelry |  | +4–6 trap sense; −-3–2% ambush chance | T5 (ilvl 9): +20–25 trap sense; −-12–10% ambush chance |
| of_flight | of Flight | flee | armor, slots feet/legs |  | +4–6% flee chance | T5 (ilvl 9): +20–25% flee chance |
| of_iron_nerve | of Iron Nerve | stress_resist | jewelry/offhand |  | +4–6% stress resistance | T5 (ilvl 9): +20–25% stress resistance |
| of_the_mender | of the Mender | healing | armor/jewelry/belt |  | +5–8% healing received | T5 (ilvl 9): +27–35% healing received |
| of_dread | of Dread | stress_dealt | weapon/offhand | void | +8–12% stress dealt | T5 (ilvl 9): +34–42% stress dealt |
| of_plunder | of Plunder | gold_find | weapon/armor/belt |  | +6–10% gold find | T5 (ilvl 9): +32–40% gold find |
| of_fortune | of Fortune | magic_find | armor/belt, slots head/hands/belt |  | +4–7% magic find | T5 (ilvl 9): +25–32% magic find |
| of_wisdom | of Wisdom | essence_regen | offhand/jewelry/armor |  | +1–1 essence per turn | T5 (ilvl 9): +3–4 essence per turn |
| of_the_scribe | of the Scribe | scroll_slots | offhand/jewelry |  | +1–1 scroll slots | T5 (ilvl 9): +2–2 scroll slots |
| of_the_hunt | of the Hunt | versus_beast | weapon/offhand | hunter | +10–15% damage against beast | T5 (ilvl 9): +41–52% damage against beast |
| of_the_crusade | of the Crusade | versus_undead | weapon/offhand | holy | +10–15% damage against undead, eldritch | T5 (ilvl 9): +41–52% damage against undead, eldritch |
| of_the_executioner | of the Executioner | low_hp_damage | weapon | iron | +12–18% damage against elite and boss foes | T5 (ilvl 9): +47–58% damage against elite and boss foes |

### curses (13)

| id | name | group | rolls on | tag | T1 | top tier |
|---|---|---|---|---|---|---|
| of_rot | of Rot | curse_of_rot | weapon/offhand/armor/jewelry/belt |  | -10–6% reduced maximum health | T3 (ilvl 4): -18–14% reduced maximum health |
| of_the_hunted | of the Hunted | curse_of_the_hunted | weapon/offhand/armor/jewelry/belt |  | +8–12% ambush chance | T3 (ilvl 4): +16–22% ambush chance |
| of_frailty | of Frailty | curse_of_frailty | weapon/offhand/armor/jewelry/belt |  | −-14–8% injury resistance | T3 (ilvl 4): −-26–20% injury resistance |
| of_madness | of Madness | curse_of_madness | weapon/offhand/armor/jewelry/belt |  | −-14–8% stress resistance | T3 (ilvl 4): −-26–20% stress resistance |
| of_the_open_vein | of the Open Vein | curse_of_the_open_vein | weapon/offhand/armor/jewelry/belt |  | −-25–15% bleed resistance | T3 (ilvl 4): −-45–35% bleed resistance |
| of_gloom | of Gloom | curse_of_gloom | weapon/offhand/armor/jewelry/belt |  | −-10–6 light | T3 (ilvl 4): −-18–14 light |
| of_sloth | of Sloth | curse_of_sloth | weapon/offhand/armor/jewelry/belt |  | −-8–5 speed | T3 (ilvl 4): −-14–11 speed |
| of_brittle_bone | of Brittle Bone | curse_of_brittle_bone | weapon/offhand/armor/jewelry/belt |  | −-12–8% deathblow resistance | T3 (ilvl 4): −-20–16% deathblow resistance |
| of_withering | of Withering | curse_of_withering | weapon/offhand/armor/jewelry/belt |  | −-20–12% healing received | T3 (ilvl 4): −-36–28% healing received |
| of_misfortune | of Misfortune | curse_of_misfortune | weapon/offhand/armor/jewelry/belt |  | −-20–12% magic find; −-2–1 Luck | T3 (ilvl 4): −-36–28% magic find; −-4–3 Luck |
| of_greed | of Greed | curse_of_greed | weapon/offhand/armor/jewelry/belt |  | +10–15% shop prices | T3 (ilvl 4): +20–30% shop prices |
| of_cataracts | of Cataracts | curse_of_cataracts | weapon/offhand/armor/jewelry/belt |  | −-8–5% accuracy; −-1–1 Perception | T3 (ilvl 4): −-14–11% accuracy; −-2–2 Perception |
| of_the_flayed | of the Flayed | curse_of_the_flayed | weapon/offhand/armor/jewelry/belt |  | +6–9% damage taken | T3 (ilvl 4): +12–16% damage taken |

## Relics

| id | name | base | ilvl | grants |
|---|---|---|---|---|
| aldrics_oath | Aldric’s Oath | longsword | 1 | +30% damage with holy; +20% damage against undead, vampire; +3 Willpower; skill smite |
| gorefathers_saw | The Gorefather’s Saw | serrated_cleaver | 1 | +5% lifesteal; +10% status chance; rule crits_cause_hemorrhage |
| widows_kiss | The Widow’s Kiss | stiletto | 1 | +10% critical chance; +50% critical multiplier; +25% damage in darkness or pitch black |
| lantern_of_the_drowned_saint | Lantern of the Drowned Saint | lantern | 2 | +20 light; +15 search power; rule lantern_bearer; rule ignore_darkness_stress |
| crown_of_ten_thousand_eyes | Crown of Ten Thousand Eyes | bone_crown | 2 | +4 Intellect; −15% stress resistance; rule eldritch_sight |
| ironheart_cuirass | Ironheart | plate_cuirass | 2 | +3 Vitality; +20 maximum health; rule iron_flesh |
| vicars_covenant | The Vicar’s Covenant | blood_ruby_ring | 2 | +25% spell power; +10 maximum health; rule blood_magic |
| martyrs_rosary | The Martyr’s Rosary | rosary | 1 | +3 Willpower; +10% deathblow resistance; rule martyrdom |
| beak_of_the_plague_saint | Beak of the Plague Saint | plague_doctor_mask | 2 | +40% blight resistance; +40% damage with blight; +10% status chance |
| final_verdict | Final Verdict | executioner_axe | 2 | +30% critical multiplier; On a kill: relieve 5 stress, gain frenzy (2 turns) |
| the_gravediggers_due | The Gravedigger’s Due | gravedigger_shovel | 1 | +40% gold find; +25% magic find; +30% damage against undead |
| eye_of_the_abyss | Eye of the Abyss | eye_medallion | 2 | +10% accuracy; +15 trap sense; −5% stress resistance; rule cannot_be_surprised |
| glass_psalter | The Glass Psalter | grimoire_catalyst | 2 | +40% spell power; +15 maximum essence; rule glass_cannon |
| heart_of_the_beast | Heart of the Beast | blood_medallion | 2 | +15 maximum health; +3% lifesteal; rule berserker_heart |
| silver_psalm | Silver Psalm | flintlock_pistol | 1 | +40% damage against beast, vampire; +5% critical chance |
| ghoulmaw | Ghoulmaw | war_scythe | 2 | +10 maximum health; +15% damage against human, cultist; rule ghoul_hunger |

### Hand-authored uniques and easter eggs

★ exclusive (only from the loot entries that name it), 🥚 easter egg.

| id | name | base | ilvl | grants | found | visual |
|---|---|---|---|---|---|---|
| requiem_of_ash | Requiem of Ash | longsword | 1 | +25% damage with fire; +8 light; +10% fire resistance; On a critical hit: inflict burn (2 turns) | any longsword drop (relic roll) | flame, runes, stone+gold+blood |
| the_penitent_blade | The Penitent Blade | bastard_sword | 2 | +30% damage below 50% health; +3% lifesteal; −10% bleed resistance | any bastard sword drop, depth 2+ | blood, scripture, steel+blood+bone |
| the_tollkeeper | The Tollkeeper | zweihander | 2 | +30% critical multiplier; +20% damage against elite and boss foes; +15% gold find | any zweihänder drop, depth 2+ | ghost, coins, steel+stone+gold |
| thornwife | Thornwife | hatchet | 1 | +12% status chance; +2 speed; On a critical hit: inflict bleed (3 turns) | any hatchet drop | blood, thorns, rust+blood+sick |
| the_hungry_beard | The Hungry Beard | bearded_axe | 1 | +4% lifesteal; +8 maximum health; +15% damage against beast | any bearded axe drop | none, teeth, steel+bone+blood |
| bellringer | Bellringer | mace | 1 | +8% accuracy; +20% damage against undead; On a critical hit: 40% chance to inflict stun (1 turn) | any mace drop | holy, scripture, gold+steel |
| the_carillon | The Carillon | warhammer | 2 | +15% physical damage; +15% stress dealt; On hit: 35% chance to stagger the target | any warhammer drop, depth 2+ | gold, scripture, gold+rust+steel |
| tidecaller ★ | Tidecaller | spear | 1 | +30% damage with frost; +20% damage against aquatic; +15% shock resistance; On a critical hit: inflict frostbite (2 turns) | the Tidebound Abbess | frost, waves, teal+bone+steel |
| the_gibbet_hook | The Gibbet Hook | halberd | 2 | +10% accuracy; +15% damage against human, cultist; On hit: 30% chance to pull the target 1 rank forward | any halberd drop, depth 2+ | none, chains, steel+rust |
| sister_marrows_letter_opener | Sister Marrow’s Letter-Opener | ritual_dagger | 1 | +15% spell power; +5 maximum essence; On a kill: restore 4 essence | any ritual dagger drop | void, runes, bone+violet |
| the_unbroken_vow | The Unbroken Vow | kite_shield | 1 | +15% injury resistance; +8% deathblow resistance; +10% holy resistance; On a block: relieve 3 stress | any kite shield drop | holy, scripture, bone+gold+steel |
| the_millers_lid | The Miller’s Lid | wooden_buckler | 1 | +6% dodge; +3 speed; On a dodge: gain riposte (1 turn) | any wooden buckler drop | none, cracks, rust+bone |
| the_hymnal_of_teeth ★ | The Hymnal of Teeth | grimoire_catalyst | 1 | +25% spell power; +20% stress dealt; −8% stress resistance; When you cast a spell: gain 2 stress | the Choir of Teeth | void, teeth, bone+violet+blood |
| the_weeping_censer ★ | The Weeping Censer | holy_censer | 1 | +20% damage with holy; +15% healing received; When you cast a spell: heal 2–4 | the Bleeding Saint | blood, scripture, gold+blood |
| the_everburning_brand ★ | The Everburning Brand | lantern | 1 | +10 light; +15% damage with fire; +10% damage against undead; At the start of a fight: brighten the light by 10 | Ossuary boss hoards, locked chests depth 2+ (rare) | flame, none, steel+gold+teal |
| the_anglers_lure | The Angler’s Lure | lantern | 2 | +12 light; +20% magic find; +10 search power; +8% ambush chance | any lantern drop, depth 2+ | ghost, waves, teal+steel+stone |
| the_hollow_helm | The Hollow Helm | templar_greathelm | 2 | +15% stress resistance; +15% occult resistance; +5% deathblow resistance; −1 Perception | any templar greathelm drop, depth 2+ | holy, cracks, steel+stone+gold |
| the_red_brides_veil ★ | The Red Bride’s Veil | leather_hood | 1 | +8% dodge; +20% damage in darkness or pitch black; +15% critical multiplier against human | the Red Bride | blood, filigree, blood+bone |
| rat_kings_mantle ★ | The Rat King’s Mantle | tattered_robe | 1 | +30% blight resistance; +5 speed; +8 maximum essence; −10% healing received | the Rat Mother | bile, none, sick+rust+flesh |
| the_stitched_saint | The Stitched Saint | chainmail | 1 | +12 maximum health; +15% bleed resistance; When hit: 25% chance to heal 2–3 | any chainmail drop | none, veins, steel+flesh+gold |
| robes_of_the_unwritten | Robes of the Unwritten | occult_vestments | 2 | +20% spell power; +1 essence per turn; +1 scroll slots; −8 maximum health | any occult vestments drop, depth 2+ | void, runes, violet+bone+stone |
| the_wardens_ribs ★ | The Warden’s Ribs | leather_jerkin | 1 | +1 armour; +15% injury resistance; +6 maximum health; On a kill: heal 2–4 | the Bone Warden | ghost, skulls, bone+rust |
| the_surgeons_last_gloves | The Surgeon’s Last Gloves | leather_gloves | 1 | +15% healing received; +6% accuracy; +4% critical chance | any leather gloves drop | blood, none, bone+blood |
| fist_of_the_penitent | Fist of the Penitent | plate_gauntlets | 2 | +12% physical damage; +1 Willpower; On a critical hit: 30% chance to inflict stun (1 turn) | any plate gauntlets drop, depth 2+ | none, scripture, steel+bone |
| kneel_never | Kneel-Never | plate_greaves | 2 | +20% injury resistance; +10% deathblow resistance; −10% flee chance | any plate greaves drop, depth 2+ | none, none, steel+gold |
| boots_of_the_long_walk | Boots of the Long Walk | worn_boots | 1 | +6 speed; +15% flee chance; −8% ambush chance | any worn boots drop | none, none, rust+stone |
| the_hangmans_knot | The Hangman’s Knot | bone_charm_necklace | 1 | +8% deathblow resistance; At Death's Door: heal 6–10, gain regen (3 turns) | any bone charm necklace drop | none, skulls, bone+rust |
| the_silver_tongue | The Silver Tongue | silver_chain | 1 | −12% shop prices; +2 Luck; +8% occult resistance | any silver chain drop | none, filigree, steel+flesh |
| the_oathbreakers_band | The Oathbreaker’s Band | iron_band | 1 | +3 Strength; +12% physical damage; −12% stress resistance | any iron band drop | none, cracks, steel+rust |
| the_magpies_hoard | The Magpie’s Hoard | signet_ring | 1 | +30% gold find; +15% magic find; +6% ambush chance | any signet ring drop | gold, none, gold+blood+teal |
| the_marrow_ring | The Marrow Ring | bone_ring | 1 | +8 maximum essence; On a kill: restore 3 essence | any bone ring drop | none, none, bone+gold |
| the_tear_of_saint_ines | The Tear of Saint Ines | medallion_of_saints | 1 | +15% healing received; +12% stress resistance; +10% frost resistance | any medallion of saints drop | holy, none, steel+teal+gold |
| the_stolen_halo ★ | The Stolen Halo | silver_ring | 1 | +20% damage with occult; +12% magic find; −20% holy resistance; +8% spell power | a desecrated shrine (loot table shrine_desecrated) | void, scripture, gold+violet |
| the_smugglers_cinch | The Smuggler’s Cinch | leather_belt | 1 | +20% gold find; +10 trap sense; +3% dodge | any leather belt drop | none, coins, rust+gold |
| the_vael_scourge ★ 🥚 | The Vael Scourge | morning_star | 2 | +40% damage against vampire; +20% damage against undead; +15% damage with holy; +2 Willpower | the Red Bride or Vicar Sanguis (rare) | holy, chains, steel+gold+bone |
| pale_moonlight ★ 🥚 | Pale Moonlight | zweihander | 3 | +30% damage with occult; +20% spell power; +10 light; +5% critical chance in darkness or pitch black | boss hoards in pitch black, depth 3+ | moon, stars, teal+steel+bone |
| take_this ★ 🥚 | Take This | rusted_shortsword | 1 | +1 Strength; +1 Agility; +1 Vitality; +5% accuracy; +10% experience gained | curios on depth 1 only | none, none, rust+blood |
| big_fearsome_gun ★ 🥚 | The Big Fearsome Gun | blunderbuss | 2 | +30% damage; +25% stress dealt; −4 speed | mimics (rare) | flame, skulls, gold+rust+steel |
| pyramid_of_penance ★ 🥚 | The Pyramid of Penance | iron_sallet | 3 | +4 Strength; +20% physical damage; −15% stress resistance; −3 Perception; −4 speed | elite enemies in darkness or pitch black, depth 3+ | none, none, rust+steel+blood |
| the_jolly_sun ★ 🥚 | The Jolly Sun | medallion_of_saints | 1 | +12 light; +12% stress resistance; +10% holy resistance; +10% experience gained | shrine rooms (rare) | gold, none, gold+bone |
| the_third_lid ★ 🥚 | The Third Lid | eye_medallion | 2 | +20 trap sense; +12 search power; +8% critical chance against eldritch; −15% stress resistance; +15% experience gained | the Choir of Teeth (rare) | void, eyes, violet+flesh+teal |
| the_ringers_cowl ★ | The Ringer’s Cowl | leather_hood | 1 | +25% frost resistance; +12% stress resistance; −4 light | the Drowned Abbey: elite rooms and locked chests | frost, waves, stone+teal+bone |
| the_lampreys_tooth ★ | The Lamprey’s Tooth | stiletto | 1 | +6% critical chance; +5% lifesteal; On a critical hit: inflict heavy bleed (until treated) | the Drowned Abbey: elite rooms (the eel horror’s pool) | bile, teeth, bone+sick+rust |
| pearl_of_the_tide ★ | Pearl of the Tide | eye_medallion | 1 | +14% spell power; +20% damage with frost; +15% frost resistance; −8% stress resistance | the Tidebound Abbess (rare) | ghost, waves, bone+teal+violet |

### Unique bases

| id | name | kind | size | effects | found |
|---|---|---|---|---|---|
| saints_last_breath | Saint’s Last Breath | consumable | 1×1 | heal, cleanse, stress | the Bleeding Saint, shrines (rare) |
| old_blood_ichor | Ichor of the Old Blood | consumable | 1×1 | buff, stress | Vicar Sanguis, crimson cathedral boss hoards |
| madmans_notes 🥚 | A Madman’s Notes | consumable | 1×2 | xp, stress, trauma (15%) | bookshelves (rare), the Choir of Teeth |
| grey_cartridge 🥚 | Grey Cartridge | consumable | 1×1 | reveal (50%), xp, stress, trauma (10%) | secret: only some world seeds (bookshelves, locked chests) |
| the_lost_lunch 🥚 | Someone’s Lost Lunch | consumable | 1×1 | feed, heal, stress | corpse piles, field supplies (very rare) |
| wall_roast 🥚 | Roast Found in a Wall | consumable | 2×1 | feed, heal | traps and curios (rare): it was in the wall |
| pile_of_secrets 🥚 | A Miserable Little Pile of Secrets | valuable | 1×1 | carried: +8% experience gained; −5% stress resistance | Vicar Sanguis, the Red Bride (rare) |

## Sets

**Regalia of the Pale Bishop** (`pale_bishop`): holy_censer, rosary, medallion_of_saints, signet_ring

- 2 pieces: +2 Intellect, 10% increased spell power
- 3 pieces: 20% increased holy damage, +10% occult resistance
- 4 pieces: 25% more healing received, 15% increased spell power; casting a spell relieves 3 stress

**The Butcher’s Regalia** (`butchers_regalia`): serrated_cleaver, executioner_axe, chain_gauntlets, blood_medallion, leather_greaves

- 2 pieces: +2 Strength, +10% status chance
- 3 pieces: 20% increased physical damage, 3% lifesteal
- 4 pieces: Critical hits cause hemorrhage; kills heal 3% of max HP

**Garb of the Nightstalker** (`nightstalker`): stiletto, leather_hood, hunter_coat, hunter_boots

- 2 pieces: +2 Agility, +5 dodge
- 3 pieces: +5% critical chance; 25% increased damage in darkness
- 4 pieces: Cannot be surprised; darkness causes no stress; +30% critical multiplier in darkness

## Tag synergies

| tag | name | thresholds |
|---|---|---|
| blood | Blood Communion | ×3: 6% lifesteal<br>×5: Critical hits cause hemorrhage |
| holy | Sanctity | ×2: +10% holy and occult resistance<br>×3: 20% increased damage against undead and eldritch things, +10% stress resistance<br>×5: +10% deathblow resistance |
| silver | Silvered Hunt | ×2: 25% increased damage against beasts and undead<br>×4: +8% critical chance against vampires |
| bone | Ossuary Rites | ×2: +10 max essence<br>×3: +10% injury resistance, +5% deathblow resistance<br>×5: Kills restore 5 essence |
| flame | Kindling | ×2: 15% increased fire damage, +5 light<br>×4: +10% fire resistance, +10% status chance |
| frost | Rime | ×2: 15% increased frost damage, +15% frost resistance<br>×4: 5% reduced damage taken |
| storm | Tempest | ×2: 15% increased shock damage, +3 speed<br>×4: +5% critical chance with shock damage |
| void | Abyssal Gaze | ×2: 15% increased occult damage, 10% increased spell power<br>×4: +25% stress dealt, −10% stress resistance |
| hunter | Hunter’s Instinct | ×2: +5 accuracy, +3% critical chance<br>×4: 20% increased damage against beasts, +10% flee chance |
| iron | Iron Discipline | ×3: +2 armour on every part, +10% injury resistance<br>×5: 10% reduced damage taken, −5 speed |

## Loot tables

| id | rolls | gold | entries |
|---|---|---|---|
| ossuary_combat | 0–2 | 3–15 | consumable:30 ration:8 torch_bundle:8 valuable:12 weapon:8 armor:10 offhand:4 jewelry:4 scroll:6 ammo:4 oil:3 rune:1@2+ crypt_key:3 bone_crown:2 bone_ring:2 bone_charm_necklace:2 rune_holy:2 mace:2 gravedigger_shovel:2 saint_finger_bone:2 holy_water:2 scroll_grave_chill:2 scroll_corpse_explosion:2 |
| ossuary_elite | 2–3 | 15–40 | weapon:14 armor:14 offhand:6 jewelry:10 scroll:10 tome:0.6@2+ rune:4 valuable:14 consumable:14 belt:3 backpack:2 container:2 bone_crown:3 bone_ring:3 bone_charm_necklace:3 rune_holy:3 mace:3 gravedigger_shovel:3 saint_finger_bone:3 holy_water:3 scroll_grave_chill:3 scroll_corpse_explosion:3 |
| ossuary_boss | 4–5 | 50–120 | weapon:16 armor:16 offhand:8 jewelry:14 scroll:8 tome:2 rune:6 valuable:14 backpack:3 belt:3 container:3 greater_blood_vial:4 lethe_water:1 ★pale_moonlight:0.8@3+[pitch_black] ★the_everburning_brand:1 bone_crown:4 bone_ring:4 bone_charm_necklace:4 rune_holy:4 mace:4 gravedigger_shovel:4 saint_finger_bone:4 holy_water:4 scroll_grave_chill:4 scroll_corpse_explosion:4 |
| ossuary_treasure | 2–3 | 20–60 | valuable:25 jewelry:10 weapon:8 armor:8 scroll:8 consumable:10 container:3 rune:2 crypt_key:3 bone_crown:2 bone_ring:2 bone_charm_necklace:2 rune_holy:2 mace:2 gravedigger_shovel:2 saint_finger_bone:2 holy_water:2 scroll_grave_chill:2 scroll_corpse_explosion:2 |
| ossuary_treasure_locked | 3–4 | 50–120 | valuable:25 jewelry:14 weapon:12 armor:12 scroll:8 tome:1@2+ rune:5 container:4 backpack:2 return_bell:2 lethe_water:1 ★pale_moonlight:0.5@3+[pitch_black] ★the_everburning_brand:0.6@2+ grey_cartridge:2{seed%7=3} bone_crown:3 bone_ring:3 bone_charm_necklace:3 rune_holy:3 mace:3 gravedigger_shovel:3 saint_finger_bone:3 holy_water:3 scroll_grave_chill:3 scroll_corpse_explosion:3 |
| ossuary_curio | 1–2 | 5–20 | valuable:20 consumable:20 scroll:8 jewelry:5 rune:2 crypt_key:4 weapon:3 armor:3 ★take_this:1.5@≤1 wall_roast:0.5 bone_crown:2 bone_ring:2 bone_charm_necklace:2 rune_holy:2 mace:2 gravedigger_shovel:2 saint_finger_bone:2 holy_water:2 scroll_grave_chill:2 scroll_corpse_explosion:2 |
| ossuary_event | 1–2 | 5–25 | consumable:20 valuable:15 scroll:8 jewelry:6 weapon:4 armor:4 rune:2 bone_crown:2 bone_ring:2 bone_charm_necklace:2 rune_holy:2 mace:2 gravedigger_shovel:2 saint_finger_bone:2 holy_water:2 scroll_grave_chill:2 scroll_corpse_explosion:2 |
| ossuary_shrine | 1–1 |  | scroll:12 rune_holy:4 holy_water:8 rosary:3 medallion_of_saints:2 saint_finger_bone:4 jewelry:4 tome:0.5@2+ ★the_jolly_sun:0.4 saints_last_breath:0.6 |
| ossuary_trap | 0–1 | 0–10 | consumable:10 ammo:5 weapon:3 valuable:3 crypt_key:2 wall_roast:0.6 |
| ossuary_merchant_stock | 6–9 |  | consumable:30 scroll:10 weapon:6 armor:6 jewelry:4 oil:6 ammo:6 rune:2 container:2 belt:2 backpack:1 return_bell:2 bone_crown:2 bone_ring:2 bone_charm_necklace:2 rune_holy:2 mace:2 gravedigger_shovel:2 saint_finger_bone:2 holy_water:2 scroll_grave_chill:2 scroll_corpse_explosion:2 |
| crimson_cathedral_combat | 0–2 | 3–15 | consumable:30 ration:8 torch_bundle:8 valuable:12 weapon:8 armor:10 offhand:4 jewelry:4 scroll:6 ammo:4 oil:3 rune:1@2+ crypt_key:3 blood_ruby_ring:2 blood_medallion:2 ritual_dagger:2 serrated_cleaver:2 executioner_axe:2 rune_blood:2 blood_vial:2 ruby:2 scroll_sanguine_lance:2 scroll_hemoplague:2 |
| crimson_cathedral_elite | 2–3 | 15–40 | weapon:14 armor:14 offhand:6 jewelry:10 scroll:10 tome:0.6@2+ rune:4 valuable:14 consumable:14 belt:3 backpack:2 container:2 blood_ruby_ring:3 blood_medallion:3 ritual_dagger:3 serrated_cleaver:3 executioner_axe:3 rune_blood:3 blood_vial:3 ruby:3 scroll_sanguine_lance:3 scroll_hemoplague:3 |
| crimson_cathedral_boss | 4–5 | 50–120 | weapon:16 armor:16 offhand:8 jewelry:14 scroll:8 tome:2 rune:6 valuable:14 backpack:3 belt:3 container:3 greater_blood_vial:4 lethe_water:1 ★pale_moonlight:0.8@3+[pitch_black] old_blood_ichor:1 blood_ruby_ring:4 blood_medallion:4 ritual_dagger:4 serrated_cleaver:4 executioner_axe:4 rune_blood:4 blood_vial:4 ruby:4 scroll_sanguine_lance:4 scroll_hemoplague:4 |
| crimson_cathedral_treasure | 2–3 | 20–60 | valuable:25 jewelry:10 weapon:8 armor:8 scroll:8 consumable:10 container:3 rune:2 crypt_key:3 blood_ruby_ring:2 blood_medallion:2 ritual_dagger:2 serrated_cleaver:2 executioner_axe:2 rune_blood:2 blood_vial:2 ruby:2 scroll_sanguine_lance:2 scroll_hemoplague:2 |
| crimson_cathedral_treasure_locked | 3–4 | 50–120 | valuable:25 jewelry:14 weapon:12 armor:12 scroll:8 tome:1@2+ rune:5 container:4 backpack:2 return_bell:2 lethe_water:1 ★pale_moonlight:0.5@3+[pitch_black] ★the_everburning_brand:0.6@2+ grey_cartridge:2{seed%7=3} blood_ruby_ring:3 blood_medallion:3 ritual_dagger:3 serrated_cleaver:3 executioner_axe:3 rune_blood:3 blood_vial:3 ruby:3 scroll_sanguine_lance:3 scroll_hemoplague:3 |
| crimson_cathedral_curio | 1–2 | 5–20 | valuable:20 consumable:20 scroll:8 jewelry:5 rune:2 crypt_key:4 weapon:3 armor:3 ★take_this:1.5@≤1 wall_roast:0.5 blood_ruby_ring:2 blood_medallion:2 ritual_dagger:2 serrated_cleaver:2 executioner_axe:2 rune_blood:2 blood_vial:2 ruby:2 scroll_sanguine_lance:2 scroll_hemoplague:2 |
| crimson_cathedral_event | 1–2 | 5–25 | consumable:20 valuable:15 scroll:8 jewelry:6 weapon:4 armor:4 rune:2 blood_ruby_ring:2 blood_medallion:2 ritual_dagger:2 serrated_cleaver:2 executioner_axe:2 rune_blood:2 blood_vial:2 ruby:2 scroll_sanguine_lance:2 scroll_hemoplague:2 |
| crimson_cathedral_shrine | 1–1 |  | scroll:12 rune_holy:4 holy_water:8 rosary:3 medallion_of_saints:2 saint_finger_bone:4 jewelry:4 tome:0.5@2+ ★the_jolly_sun:0.4 saints_last_breath:0.6 |
| crimson_cathedral_trap | 0–1 | 0–10 | consumable:10 ammo:5 weapon:3 valuable:3 crypt_key:2 wall_roast:0.6 |
| crimson_cathedral_merchant_stock | 6–9 |  | consumable:30 scroll:10 weapon:6 armor:6 jewelry:4 oil:6 ammo:6 rune:2 container:2 belt:2 backpack:1 return_bell:2 blood_ruby_ring:2 blood_medallion:2 ritual_dagger:2 serrated_cleaver:2 executioner_axe:2 rune_blood:2 blood_vial:2 ruby:2 scroll_sanguine_lance:2 scroll_hemoplague:2 |
| drowned_abbey_combat | 0–2 | 3–15 | consumable:30 ration:8 torch_bundle:8 valuable:12 weapon:8 armor:10 offhand:4 jewelry:4 scroll:6 ammo:4 oil:3 rune:1@2+ crypt_key:3 sapphire:2 frost_resin:2 rune_frost:2 rune_storm:2 spear:2 silver_chain:2 scroll_rime_shard:2 scroll_storm_litany:2 |
| drowned_abbey_elite | 2–3 | 15–40 | weapon:14 armor:14 offhand:6 jewelry:10 scroll:10 tome:0.6@2+ rune:4 valuable:14 consumable:14 belt:3 backpack:2 container:2 ★the_lampreys_tooth:0.8 ★the_ringers_cowl:0.8 sapphire:3 frost_resin:3 rune_frost:3 rune_storm:3 spear:3 silver_chain:3 scroll_rime_shard:3 scroll_storm_litany:3 |
| drowned_abbey_boss | 4–5 | 50–120 | weapon:16 armor:16 offhand:8 jewelry:14 scroll:8 tome:2 rune:6 valuable:14 backpack:3 belt:3 container:3 greater_blood_vial:4 lethe_water:1 ★pale_moonlight:0.8@3+[pitch_black] sapphire:4 frost_resin:4 rune_frost:4 rune_storm:4 spear:4 silver_chain:4 scroll_rime_shard:4 scroll_storm_litany:4 |
| drowned_abbey_treasure | 2–3 | 20–60 | valuable:25 jewelry:10 weapon:8 armor:8 scroll:8 consumable:10 container:3 rune:2 crypt_key:3 sapphire:2 frost_resin:2 rune_frost:2 rune_storm:2 spear:2 silver_chain:2 scroll_rime_shard:2 scroll_storm_litany:2 |
| drowned_abbey_treasure_locked | 3–4 | 50–120 | valuable:25 jewelry:14 weapon:12 armor:12 scroll:8 tome:1@2+ rune:5 container:4 backpack:2 return_bell:2 lethe_water:1 ★pale_moonlight:0.5@3+[pitch_black] ★the_everburning_brand:0.6@2+ ★the_ringers_cowl:0.6 grey_cartridge:2{seed%7=3} sapphire:3 frost_resin:3 rune_frost:3 rune_storm:3 spear:3 silver_chain:3 scroll_rime_shard:3 scroll_storm_litany:3 |
| drowned_abbey_curio | 1–2 | 5–20 | valuable:20 consumable:20 scroll:8 jewelry:5 rune:2 crypt_key:4 weapon:3 armor:3 ★take_this:1.5@≤1 wall_roast:0.5 sapphire:2 frost_resin:2 rune_frost:2 rune_storm:2 spear:2 silver_chain:2 scroll_rime_shard:2 scroll_storm_litany:2 |
| drowned_abbey_event | 1–2 | 5–25 | consumable:20 valuable:15 scroll:8 jewelry:6 weapon:4 armor:4 rune:2 sapphire:2 frost_resin:2 rune_frost:2 rune_storm:2 spear:2 silver_chain:2 scroll_rime_shard:2 scroll_storm_litany:2 |
| drowned_abbey_shrine | 1–1 |  | scroll:12 rune_holy:4 holy_water:8 rosary:3 medallion_of_saints:2 saint_finger_bone:4 jewelry:4 tome:0.5@2+ ★the_jolly_sun:0.4 saints_last_breath:0.6 |
| drowned_abbey_trap | 0–1 | 0–10 | consumable:10 ammo:5 weapon:3 valuable:3 crypt_key:2 wall_roast:0.6 |
| drowned_abbey_merchant_stock | 6–9 |  | consumable:30 scroll:10 weapon:6 armor:6 jewelry:4 oil:6 ammo:6 rune:2 container:2 belt:2 backpack:1 return_bell:2 sapphire:2 frost_resin:2 rune_frost:2 rune_storm:2 spear:2 silver_chain:2 scroll_rime_shard:2 scroll_storm_litany:2 |
| enemy_minion | 0–1 | 0–4 | consumable:6 valuable:3 ammo:2 ration:2 |
| enemy_normal | 0–1 | 1–8 | consumable:10 valuable:6 weapon:3 armor:3 jewelry:1 scroll:2 ammo:2 |
| enemy_elite | 1–2 | 10–30 | weapon:8 armor:8 jewelry:5 scroll:5 rune:2 valuable:6 consumable:6 ★pyramid_of_penance:0.3@3+[dark/pitch_black] |
| mimic | 2–4 | 30–80 | valuable:20 jewelry:10 weapon:6 armor:6 rune:3 scroll:5 tome:0.5 ★big_fearsome_gun:0.8 |
| boss_bone_warden | 2–3 | 40–100 | weapon:8 armor:8 jewelry:8 rune:3 valuable:6 tome:1 bone_crown:6 bone_ring:6 bone_charm_necklace:6 war_scythe:6 rune_holy:6 ★the_wardens_ribs:2 |
| boss_rat_mother | 2–3 | 40–100 | weapon:8 armor:8 jewelry:8 rune:3 valuable:6 tome:1 plague_doctor_mask:6 antidote:6 gravedigger_pack:6 bone_ring:6 scroll_hemoplague:6 ★rat_kings_mantle:2 |
| boss_choir_of_teeth | 2–3 | 40–100 | weapon:8 armor:8 jewelry:8 rune:3 valuable:6 tome:1 rosary:6 eye_medallion:6 bone_reliquary:6 rune_void:6 scroll_whispers_of_the_void:6 ★the_hymnal_of_teeth:2 ★the_third_lid:0.6 madmans_notes:1 |
| boss_vicar_sanguis | 2–3 | 40–100 | weapon:8 armor:8 jewelry:8 rune:3 valuable:6 tome:1 blood_ruby_ring:6 blood_medallion:6 serrated_cleaver:6 rune_blood:6 flintlock_pistol:6 old_blood_ichor:2 ★the_vael_scourge:0.5 pile_of_secrets:0.6 |
| boss_bleeding_saint | 2–3 | 40–100 | weapon:8 armor:8 jewelry:8 rune:3 valuable:6 tome:1 medallion_of_saints:6 holy_censer:6 rune_holy:6 greater_blood_vial:6 saint_finger_bone:6 ★the_weeping_censer:2 saints_last_breath:2 |
| boss_red_bride | 2–3 | 40–100 | weapon:8 armor:8 jewelry:8 rune:3 valuable:6 tome:1 stiletto:6 silver_ring:6 blood_ruby_ring:6 ruby:6 oil_painting:6 ★the_red_brides_veil:2 ★the_vael_scourge:0.8 pile_of_secrets:0.6 |
| boss_tidebound_abbess | 2–3 | 40–100 | weapon:8 armor:8 jewelry:8 rune:3 valuable:6 tome:1 sapphire:6 frost_resin:6 rune_frost:6 silver_chain:6 pilgrim_reliquary:6 ★tidecaller:2 ★pearl_of_the_tide:0.8 |
| curio_coffin | 1–2 | 0–15 | jewelry:10 valuable:12 ancient_coin:8 weapon:4 armor:4 |
| curio_altar | 1–2 | 0–15 | scroll:12 holy_water:6 saint_finger_bone:4 rune_holy:2 jewelry:3 |
| curio_bookshelf | 1–2 | 0–15 | scroll:20 tome:1@2+ scroll_case:3 madmans_notes:1 grey_cartridge:1.2{seed%7=3} |
| curio_corpse_pile | 1–2 | 0–15 | consumable:16 ration:6 ancient_coin:4 weapon:4 armor:4 crypt_key:3 the_lost_lunch:1 |
| curio_reliquary | 1–2 | 0–15 | bone_reliquary:4 saint_finger_bone:6 silver_chalice:6 jewelry:6 rune_holy:2 |
| minor_trinkets | 1–1 | 2–10 | valuable:10 ancient_coin:6 jewelry:2 |
| field_supplies | 1–2 |  | bandage:10 ration:8 torch_bundle:8 blood_vial:6 splint:3 antiseptic:3 tourniquet:3 antidote:3 the_lost_lunch:0.3 |
| scrolls_any | 1–1 |  | scroll:20 tome:1@2+ |
| valuables_any | 1–2 | 5–20 | valuable:20 |
| gear_any | 1–1 |  | weapon:10 offhand:4 armor:12 jewelry:6 |
| shrine_desecrated | 1–2 | 5–20 | valuable:20 ancient_coin:6 jewelry:4 ★the_stolen_halo:1.5 |
