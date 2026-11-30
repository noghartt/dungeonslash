# Character systems — stats, tree, body and mind

Owner: `sim-character` (src/sim/stats, src/sim/body, src/data/tree, src/data/origins, src/data/body).
Source of truth for every number below is the code named in each section; tooltips and balance work cite this
file, so change both together. Units follow `src/sim/types.ts`: percentages are percent points, `chance` fields 0..1.

## 1. Attributes and origins (GDD §3.1–3.2)

Base 10 in every attribute + the origin spread (+8 total). Attributes then only grow from modifiers (tree,
equipment, wounds…, PoE model): `final = max(1, ⌊layers(base)⌋)` (layers: §2). `eldritch_sight` replaces PER
with the final INT.

Tree starts: templar north, hunter east, occultist south, gravedigger west.

| origin | spread | origin bonus | starting kit |
|---|---|---|---|
| `templar` | STR+4 VIT+3 WIL+1 | +10% Holy Resistance; +5% Injury Resistance | longsword, kite_shield, chainmail, iron_sallet, leather_belt, satchel, reliquary_pouch, blood_vial×2, bandage×2, ration×2, torch_bundle×1 |
| `hunter` | AGI+4 PER+3 LCK+1 | +10% Critical Multiplier; +2 Trap Sense | serrated_cleaver, flintlock_pistol, hunter_coat, leather_belt, satchel, reliquary_pouch, quicksilver_bullets×12, blood_vial×2, bandage×2, ration×2 |
| `occultist` | INT+4 WIL+3 PER+1 | +10% Occult Resistance; +5 Maximum Essence | ritual_dagger, grimoire_catalyst, occult_vestments, rope_belt, satchel, reliquary_pouch, tome_ember_volley, scroll_rite_of_mending, blood_vial×1, bandage×2, ration×2 |
| `gravedigger` | PER+3 LCK+3 VIT+2 | +2 Search Power; +10% Gold Find | gravedigger_shovel, lantern, leather_jerkin, leather_belt, satchel, reliquary_pouch, crypt_key, blood_vial×1, bandage×2, ration×2, torch_bundle×1 |

Starting-kit placement (`createHero`): (1) items with equipment slots go into the first free slot `canEquip`
accepts, in kit order; (2) scrolls/tomes into free prepared-scroll slots; (3) the rest is `stow`ed (belt first for
belt items, then pockets, backpack). The gravedigger's `lantern` cannot be held next to the two-handed shovel; `stow` hangs it in a
belt quick slot, where it still gives its light and search bonus (GDD §5.1 ruling). A new hero has full HP, full essence, stress 0,
the start node allocated, 0 skill points and the origin's tactics with fresh rule ids.

## 2. Modifier layers (GDD §3.3)

`final = (base + Σflat) × max(0, 1 + Σincreased / 100) × Π max(0, 1 + more / 100)` — `applyModifiers`.
Negative `increased` is "reduced", negative `more` is "less". Modifiers with `when` are **conditional**: never
folded into `stats`; `computeStats` returns them in `ComputedStats.conditional` for combat/run to apply.

Sources, in collection order (`collectModifiers`, each with a `ModSource` for tooltips):

| kind | what |
|---|---|
| `origin` | `OriginDef.bonus` |
| `level` | per level above 1: +3 maxHp, +1 maxEssence |
| `tree` | every allocated node's `bonus` |
| `item`, `affix`, `rune`, `set`, `synergy` | `equipmentBonuses(eq)` + `equipmentSynergies(eq).active` (sim/items). Items in an unusable hand are skipped (mangled/severed arm without prosthetic; a two-hander needs both hands with a full grip) |
| `item` (`keystone:<id>`) | a relic granting a keystone: skipped when that keystone node is allocated or another relic already gives it |
| `carried` | `baseOf(item).carriedBonus` of every carried item (`cursed_idol`) |
| `wound`, `prosthetic`, `eye`, `trauma`, `affliction`, `virtue` | `bodyBonuses(hero)` (sim/body, §5–6) |
| `buff` | `StatContext.buffs` (run buffs) |
| `light` | band of `clamp(ctx.light + lightBonus, 0, 100)` (only when `ctx.light` is given) |
| `base`, `attribute` | added by `computeStats` (only in `breakdown`) |

Order of evaluation in `computeStats`: rules (union) → attributes → stats → clamps/rounding → per-part armour.

## 3. Derived stats (src/sim/stats/formulas.ts)

Each stat = layers over `base + Σ attribute contributions + level gains`. Contribution = `per × (attr − pivot)`.

| stat | base | attribute contributions | clamp | at all-10 |
|---|---|---|---|---|
| maxHp | 60 | +4 × VIT | ≥ 10, rounded | 100 |
| maxEssence | 10 | +3 × INT, +1 × WIL | ≥ 0, rounded | 50 |
| essenceRegen | 2 | +0.25 × (WIL − 10) | ≥ 0 | 2 |
| speed | 100 | +2 × (AGI − 10) | ≥ 10, rounded | 100 |
| dodge | 5 | +1.2 × (AGI − 10) | 0..90 | 5 |
| accuracy | 0 | +1.5 × (PER − 10) | — | 0 |
| critChance | 5 | +0.5 × (PER − 10), +0.25 × (LCK − 10) | 0..100 | 5 |
| critMult | 150 | — | ≥ 100 | 150 |
| physDamage | 0 | +3 × (STR − 10) | — | 0 |
| spellPower | 0 | +3 × (INT − 10) | — | 0 |
| armor | 0 | — (per part: §4) | — | 0 |
| resistBleed, resistBlight | 0 | +2 × (VIT − 10) | −100..90 | 0 |
| resistFire, resistFrost, resistShock | 0 | — | −100..90 | 0 |
| resistHoly, resistOccult | 0 | +1.5 × (WIL − 10) | −100..90 | 0 |
| stressResist | 0 | +2 × (WIL − 10) | −100..90 | 0 |
| injuryResist | 0 | +1.5 × (VIT − 10), +0.5 × (STR − 10) | −100..90 | 0 |
| deathblowResist | 60 | +1 × (VIT − 10) | 0..95 | 60 |
| searchPower | 0 | +1 × PER, +0.5 × (LCK − 10) | rounded | 10 |
| trapSense | 0 | +1 × PER, +0.5 × (AGI − 10) | rounded | 10 |
| fleeChance | 30 | +2 × (AGI − 10) | 0..95 | 30 |
| lightBonus | 0 | — | −100..100, rounded | 0 |
| magicFind | 0 | +2 × (LCK − 10) | — | 0 |
| goldFind | 0 | +3 × (LCK − 10) | — | 0 |
| scrollSlots | 1 | +⌊(INT − 10) / 4⌋ | 0..12, floored | 1 |
| xpGain, damage, stressDealt, statusChance, priceMod | 0 | — | — | 0 |
| damageTaken | 0 | — | ≥ −90 | 0 |
| lifesteal | 0 | — | 0..100 | 0 |
| healingReceived | 0 | — | ≥ −100 | 0 |
| ambushChance | 0 | −1 × (PER − 10) | — | 0 |

Non-integer stats are rounded to 0.01.

**Percent-bonus stats** (`PERCENT_BONUS_STATS`: physDamage, spellPower, damage, damageTaken, healingReceived,
stressDealt, magicFind, goldFind, xpGain) are used elsewhere as a factor `×(1 + V/100)`. For them `increased` adds
percent points like `flat` (all "increased" are additive, PoE) and `more` multiplies the whole factor:
`V = (100 + base + Σflat + Σincreased) × Π(1 + more/100) − 100`. Example: Powerful (25% increased damage) +
Glass Cannon (40% more damage) → damage = 125 × 1.4 − 100 = 75. Every other stat uses the plain layers.

**Conditionals in context**: `contextualStat(computed, stat, matchingConditionals)` rebuilds the stat's
unconditional layers from `computed.breakdown` (so `more` stays multiplicative), adds the conditional modifiers
the caller found to apply (target tags, light band, own HP%…), then clamps and rounds. Glass Cannon + Beast Slayer
vs a beast: (100 + 20) × 1.4 − 100 = 68. Without extra modifiers it equals `computed.stats[stat]` for every stat.

**Light bands** (GDD §9.1; band of effective light = run light + `lightBonus`). Loot quality by light is
`rollLoot`'s (sim/items), darkness stress and enemy scaling are sim-world/sim-combat's.

| band | light | modifiers |
|---|---|---|
| radiant | ≥ 76 | +5 accuracy |
| dim | ≥ 51 | — |
| shadowy | ≥ 26 | −5 accuracy, +5 ambushChance |
| dark | ≥ 1 | −10 accuracy, +3 dodge, +15 ambushChance |
| pitch_black | 0 | −20 accuracy, +5 dodge, +30 ambushChance |

## 4. Armour per body part

`armorByPart[p] = round(layers_armor(Σ_equipped itemArmor(item) × covers[p]))`: the coverage of each
equipped armour piece (GDD §4.1: helmet → head; chest → torso 1, arms 0.5; gloves → arms; legs → legs;
boots → legs 0.5) is the per-part base, and the `armor` stat's flat / increased / more modifiers are applied on
top of every part (so "+3 armour" adds 3 to each part and "20% increased armour" scales coverage too).
`itemArmor(item)` (sim/items) is the piece's armour INCLUDING its local armour affixes (`iron_bound`,
`reinforced`: they raise only that piece, spread over the parts it covers); those are not in `itemBonus`.
Global `armor` modifiers (jewellery / belt affixes, tree, buffs) are the `armor` stat.

## 5. Levels and XP (GDD §3.4)

`xpToNext(L) = round(80 × L^1.6)`; `grantXp` loops level-ups, +1 skill point each; XP above the threshold carries.
At level 60 XP stays 0.

| level | xpToNext | total XP to reach |
|---|---|---|
| 1 | 80 | 0 |
| 2 | 243 | 80 |
| 3 | 464 | 323 |
| 5 | 1051 | 1522 |
| 10 | 3185 | 10699 |
| 20 | 9655 | 69504 |
| 30 | 18471 | 203971 |
| 40 | 29268 | 435734 |
| 50 | 41826 | 783538 |
| 59 | 54507 | 1209763 |

## 6. Passive tree (GDD §8; src/data/tree)

208 nodes: 4 starts, 160 small, 32 notables, 12 keystones. Generated deterministically by
`src/data/tree/index.ts` from `content.ts`. Layout in tree units (+x east, +y south, centre 0,0):

* starts at r = 110 on the axes (templar N, hunter E, occultist S, gravedigger W), each linked to 3 nodes of
* the inner ring: 16 "+2 attribute" nodes at r = 200 (every 22.5°);
* 8 sectors (N, NE, E, SE, S, SW, W, NW). Each: spoke of 2 attribute nodes (r 255, 300) → cluster A, a wheel of 6
  (centre r 400, radius 55; notable on the outer side) → spoke (r 510, 560) → cluster B, a wheel of 6 (centre
  r 670, radius 60; notables on both flanks) → 2 path nodes (r 785, 835) → keystone (r 900). Sectors N, SW, W, NW
  have a second keystone branching from the clockwise notable of cluster B;
* bridges: 3 nodes (middle one a notable) at r ≈ 435 between the A clusters of neighbouring sectors.

Minimum distance between nodes: 45 units; longest edge < 200. Every link is listed on both ends.

**Rules**: allocation needs 1 point and adjacency to an allocated node; other origins' start nodes are `locked`
(never allocated, never pathed through). `canRefund`: not the own start (`locked`), allocated, and the remaining
set must stay connected to the start (`disconnects_tree`). `pathToNode`: multi-source BFS from the allocated set
over links, ties broken by allocation order then link order (stable preview); its length is the cost.
`allocatePath` allocates a whole preview path atomically.

**State-level entry points** (`src/sim/stats/state.ts`, what the UI and sim/run call): `allocateNodeIn`,
`allocatePathIn`, `canAllocateIn`, `canRefundIn`, `refundNodeIn(state, nodeId)`. They refuse with `in_combat`
while the room's fight runs (`run.room.phase === 'combat'` or a fight without an outcome: the combatant's stats
are taken at fight start, so the build is frozen until the fight ends; only tactics and orders change) and pass
the run's light and buffs (`runStatContext(state)`) to the hero-level functions. `buildAccess(state)` is the check.

**Resources after a build change** (`reconcileStatChange(hero, before, after)`, run by allocate / refund /
allocatePath, exported for other actions that change maxHp / maxEssence / scrollSlots, e.g. equipment): parts above
their new maximum drop to it (`clampBody`) and essence is clamped to the new maxEssence; a HIGHER maximum refills
nothing, so swapping +HP / +essence gear or nodes back and forth can never farm resources. Prepared scroll slots
follow `syncScrollSlotCount` (below): a refund that lowers `scrollSlots` is allowed and seals the excess. During an expedition pass the run
context: `allocateNode / refundNode / allocatePath / canRefund(hero, nodeId, { light, buffs })`, so buffed
maxima and buffed scroll slots count (sim/run's `lethe_water` must do this).

| sector | attributes | cluster A | cluster B | keystones |
|---|---|---|---|---|
| N (templar) | STR, VIT | bulwark | crusade | iron_flesh, unflinching |
| NE | STR, AGI | butchery | abattoir | berserker_heart |
| E (hunter) | AGI, PER | marksman | predator | glass_cannon |
| SE | AGI, INT | nightstalker | umbral | night_hunter |
| S (occultist) | INT, WIL | occult | abyss | eldritch_sight |
| SW | INT, VIT | sanguine | ossuary | blood_magic, ghoul_hunger |
| W (gravedigger) | PER, LCK | grave | lantern | lantern_bearer, grave_pact |
| NW | VIT, WIL | vigil | penitent | martyrdom, iron_will |

### Keystones and their rule flags

The 8 GDD keystones use their `KeystoneId` (`node.keystone` set); the 4 extras (`unflinching`, `night_hunter`,
`grave_pact`, `iron_will`) are rule flags added to `EXTRA_RULE_FLAGS` (node.keystone unset, node.kind
'keystone'). What each flag asks of the other systems:

| flag | who implements | rule |
|---|---|---|
| `iron_flesh` | sim-combat | pass `cannotBeSevered: true` to `applyDamageToPart` |
| `eldritch_sight` | sim-stats (done), sim-combat | stats: PER = INT, no Blind penalty. Combat: `sight` spell requirements and the `blind` status are ignored |
| `blood_magic` | sim-combat | spells/tomes cost their essence cost as HP from the torso (`blood` cost) |
| `berserker_heart` | sim-combat | `flee` / `defend` actions are never possible (tactics skip them, flee command rejected) |
| `glass_cannon`, `martyrdom` | — | modifiers only (`damage` more, `damageTaken`, `selfOnDeathsDoor` conditional) |
| `ghoul_hunger` | sim-combat | trigger on `kill`: consumeCorpse + heal 8% max HP (generic trigger handling) |
| `lantern_bearer` | sim-world | light decays at half rate (per room and in combat) |
| `night_hunter` | sim-world/combat | also grants `ignore_darkness_stress`: no stress from darkness |
| `unflinching` | sim-world/combat | also grants `cannot_be_surprised`: no `heroSurprised` ambushes |
| `grave_pact` | sim-world | trigger on `roomEntered`: +3 stress (generic trigger handling) |
| `iron_will` | sim-body (done) | `heroVirtueChance` returns 100 → resolve tests always give a virtue |

| id | name | (x, y) | rule | modifiers |
|---|---|---|---|---|
| `iron_flesh` | Iron Flesh | (0, -900) | Your limbs cannot be severed. rules: `iron_flesh` | 30% less Dodge; +20% Injury Resistance; 15% increased Armour |
| `unflinching` | Unflinching | (165, -870) | You cannot be surprised (no ambushes) and you cannot dodge. rules: `unflinching`, `cannot_be_surprised` | 100% less Dodge; 40% increased Armour; +10% Injury Resistance; +5% Stress Resistance |
| `berserker_heart` | Berserker Heart | (636, -636) | You cannot flee or defend. rules: `berserker_heart` | 25% more Damage while below 50% HP; 10% increased Speed; −10% Stress Resistance |
| `glass_cannon` | Glass Cannon | (900, 0) | You deal far more damage and take far more. rules: `glass_cannon` | 40% more Damage; +40% Damage Taken; 20% less Maximum HP |
| `night_hunter` | Night Hunter | (636, 636) | Darkness causes you no stress. rules: `night_hunter`, `ignore_darkness_stress` | 20% more Damage in shadow or darkness or pitch black; +10% Critical Chance in darkness or pitch black; −15 Light |
| `eldritch_sight` | Eldritch Sight | (0, 900) | Blindness is ignored (spells need no sight, no Blind penalty). Your Perception equals your Intellect. rules: `eldritch_sight` | −10% Stress Resistance; +10% Occult Resistance |
| `blood_magic` | Blood Magic | (-636, 636) | Spells and tomes cost HP (from the torso) instead of essence. You have no essence. rules: `blood_magic` | 100% less Maximum Essence; 100% less Essence Regeneration; 15% increased Maximum HP; +10% Spell Power |
| `ghoul_hunger` | Ghoul Hunger | (-732, 499) | When you kill an enemy that leaves a corpse, you devour it and heal 8% of your max HP. Other healing is weaker. rules: `ghoul_hunger` | −40% Healing Received; +20% Blight Resistance; triggers: [{"on":"kill","effects":[{"kind":"consumeCorpse"},{"kind":"heal","to":"self","amount":{"min":0,"max":0,"pctMaxHp":8,"scale":"none"}}]}] |
| `lantern_bearer` | Lantern Bearer | (-900, 0) | Your light burns down half as fast. Bright rooms yield poorer loot. rules: `lantern_bearer` | +20 Light; −25% Magic Find; +10% Stress Resistance |
| `grave_pact` | Grave Pact | (-870, -165) | Every room you enter costs you 3 stress. rules: `grave_pact` | +40% Magic Find; +40% Gold Find; 10% less Maximum HP; triggers: [{"on":"roomEntered","effects":[{"kind":"stress","to":"self","amount":3}]}] |
| `martyrdom` | Martyrdom | (-636, -636) | On Death's Door you deal 50% more damage, and deathblows against you are harder to land. rules: `martyrdom` | +25% Deathblow Resistance; 50% more Damage on Death's Door; −25% Healing Received |
| `iron_will` | Iron Will | (-499, -732) | Resolve tests always end in a virtue. You take more stress. rules: `iron_will` | −25% Stress Resistance |

### Notables

| id | name | cluster | (x, y) | effect |
|---|---|---|---|---|
| `bastion_of_iron` | Bastion of Iron | bulwark | (0, -455) | 20% increased Armour; 8% increased Maximum HP; +8% Injury Resistance |
| `oath_of_the_pyre` | Oath of the Pyre | crusade | (-52, -700) | +12% Physical Damage; +15% Fire Resistance; 10% increased Damage vs undead/vampire |
| `unbroken_line` | Unbroken Line | crusade | (52, -700) | +10% Deathblow Resistance; 15% increased Armour; +8% Stress Resistance |
| `red_harvest` | Red Harvest | butchery | (322, -322) | +10% Status Chance; +2% Lifesteal; +10% Physical Damage |
| `the_dismemberer` | The Dismemberer | abattoir | (458, -532) | +25% Critical Multiplier; 15% increased Damage with axe/cleaver/greatsword skills |
| `slaughterhouse_floor` | Slaughterhouse Floor | abattoir | (532, -458) | +10% Stress Resistance; +3% Lifesteal; +15% Bleed Resistance |
| `deadeye` | Deadeye | marksman | (455, 0) | +12% Accuracy; +5% Critical Chance; +15% Critical Multiplier |
| `beast_slayer` | Beast Slayer | predator | (700, -52) | 20% increased Damage vs beast/vampire; +10% Blight Resistance |
| `blood_trail` | Blood Trail | predator | (700, 52) | +6% Critical Chance vs bleeding enemies; +8% Accuracy vs marked enemies; 5% increased Speed |
| `veil_of_night` | Veil of Night | nightstalker | (322, 322) | +10% Dodge in shadow or darkness or pitch black; 6% increased Speed; −10% Ambush Chance |
| `cutthroat` | Cutthroat | umbral | (532, 458) | +25% Critical Multiplier; +8% Critical Chance with dagger skills |
| `umbral_rite` | Umbral Rite | umbral | (458, 532) | +15% Spell Power with void skills and spells; +10% Occult Resistance; 4% increased Speed |
| `the_black_library` | The Black Library | occult | (0, 455) | +1 Scroll Slots; +12% Spell Power; 10% increased Maximum Essence |
| `voice_from_below` | Voice from Below | abyss | (52, 700) | +20% Spell Power at 100+ stress; +15% Stress Dealt |
| `cartographer_of_stars` | Cartographer of Stars | abyss | (-52, 700) | +1 Scroll Slots; +1 Essence Regeneration; +3 Intellect |
| `sanguine_communion` | Sanguine Communion | sanguine | (-322, 322) | +3% Lifesteal; +15% Healing Received; +10% Spell Power with blood skills and spells |
| `choir_of_the_ossuary` | Choir of the Ossuary | ossuary | (-458, 532) | +15% Spell Power with bone skills and spells; +8% Stress Resistance; +8% Occult Resistance |
| `feast_of_crows` | Feast of Crows | ossuary | (-532, 458) | +10% Healing Received; On kill: 50% chance heal |
| `resurrection_man` | Resurrection Man | grave | (-455, 0) | +15% Magic Find; +15% Gold Find; +3 Search Power |
| `keeper_of_the_flame` | Keeper of the Flame | lantern | (-700, 52) | +10 Light; +15% Fire Resistance; +5% Stress Resistance |
| `lucky_bones` | Lucky Bones | lantern | (-700, -52) | +4% Critical Chance; +10% Magic Find; +3 Luck |
| `the_night_watch` | The Night Watch | vigil | (-322, -322) | +12% Stress Resistance; −10% Ambush Chance; 5% increased Maximum HP |
| `saints_endurance` | Saint's Endurance | penitent | (-532, -458) | +10% Deathblow Resistance; +15% Healing Received; +2 Vitality |
| `litany_of_pain` | Litany of Pain | penitent | (-458, -532) | 15% increased Damage while below 50% HP; +6% Stress Resistance; +10% Holy Resistance |
| `butchers_oath` | Butcher's Oath | n_ne | (167, -402) | +10% Physical Damage; +2 Strength |
| `the_flaying_knife` | The Flaying Knife | ne_e | (402, -167) | +4% Critical Chance; +6% Status Chance |
| `moonless_hunt` | Moonless Hunt | e_se | (402, 167) | +10% Accuracy in darkness or pitch black; +10% Critical Multiplier |
| `forbidden_margins` | Forbidden Margins | se_s | (167, 402) | +8% Spell Power; +4% Dodge |
| `hemomancy` | Hemomancy | s_sw | (-167, 402) | +10% Spell Power with blood skills and spells; +10 Maximum Essence |
| `corpse_candles` | Corpse Candles | sw_w | (-402, 167) | +5 Light; +12% Blight Resistance; +2 Search Power |
| `pilgrims_lantern` | Pilgrim's Lantern | w_nw | (-402, -167) | +8% Stress Resistance; +5 Light |
| `holy_wrath` | Holy Wrath | nw_n | (-167, -402) | +10% Holy Resistance; 12% increased Damage vs undead/eldritch |

### Small nodes by cluster

| cluster | nodes |
|---|---|
| ring | Strength (+2 Strength) · Vitality (+2 Vitality) · Strength (+2 Strength) · Agility (+2 Agility) · Agility (+2 Agility) · Perception (+2 Perception) · Agility (+2 Agility) · Intellect (+2 Intellect) · Intellect (+2 Intellect) · Willpower (+2 Willpower) · Intellect (+2 Intellect) · Vitality (+2 Vitality) · Perception (+2 Perception) · Luck (+2 Luck) · Vitality (+2 Vitality) · Willpower (+2 Willpower) |
| bulwark | Strength (+2 Strength) · Vitality (+2 Vitality) · Iron Skin (8% increased Armour) · Thick Blood (5% increased Maximum HP) · Strength (+2 Strength) · Hardy (+5% Injury Resistance) · Vitality (+2 Vitality) |
| crusade | Strength (+2 Strength) · Vitality (+2 Vitality) · Zeal (+6% Physical Damage) · Holy Ward (+8% Holy Resistance) · Crusader's Vigour (4% increased Maximum HP) · Shield Discipline (6% increased Armour) · Strength (+2 Strength) · Vitality (+2 Vitality) · Vitality (+2 Vitality) · Strength (+2 Strength) |
| butchery | Strength (+2 Strength) · Agility (+2 Agility) · Butcher's Edge (+6% Physical Damage) · Agility (+2 Agility) · Rending (+4% Status Chance) · Strength (+2 Strength) · Hack and Saw (6% increased Damage with axe/cleaver skills) |
| abattoir | Strength (+2 Strength) · Agility (+2 Agility) · Meat Hooks (+6% Physical Damage) · Cleaver Rhythm (3% increased Speed) · Blood Spatter (+10% Bleed Resistance) · Strength (+2 Strength) · Strength (+2 Strength) · Agility (+2 Agility) |
| marksman | Agility (+2 Agility) · Perception (+2 Perception) · Keen Sight (+5% Accuracy) · Agility (+2 Agility) · Fleet (+3% Dodge) · Perception (+2 Perception) · Precision (+2% Critical Chance) |
| predator | Agility (+2 Agility) · Perception (+2 Perception) · Stalker (4% increased Speed) · Quicksilver Rounds (10% increased Damage with firearm skills) · Trap Lore (+3 Trap Sense) · Hunter's Pace (+3% Dodge) · Agility (+2 Agility) · Perception (+2 Perception) |
| nightstalker | Agility (+2 Agility) · Intellect (+2 Intellect) · Shadowstep (+3% Dodge) · Intellect (+2 Intellect) · Quiet Feet (−5% Ambush Chance) · Agility (+2 Agility) · Dark Adapted (+6% Accuracy in darkness or pitch black) |
| umbral | Agility (+2 Agility) · Intellect (+2 Intellect) · Venom Lore (+10% Blight Resistance) · Umbral Edge (+2% Critical Chance) · Night Eyes (+3 Trap Sense) · Gloom Weaver (+6% Spell Power) · Agility (+2 Agility) · Intellect (+2 Intellect) |
| occult | Intellect (+2 Intellect) · Willpower (+2 Willpower) · Arcane Reserves (+8 Maximum Essence) · Intellect (+2 Intellect) · Whispered Rites (+6% Spell Power) · Willpower (+2 Willpower) · Ritual Breath (+0.5 Essence Regeneration) |
| abyss | Intellect (+2 Intellect) · Willpower (+2 Willpower) · Abyssal Gaze (+10% Occult Resistance) · Iron Mind (+5% Stress Resistance) · Deep Wells (+8 Maximum Essence) · Stargazer (+6% Spell Power) · Intellect (+2 Intellect) · Willpower (+2 Willpower) |
| sanguine | Intellect (+2 Intellect) · Vitality (+2 Vitality) · Leech (+1% Lifesteal) · Intellect (+2 Intellect) · Haemal Flow (4% increased Maximum HP) · Vitality (+2 Vitality) · Crimson Script (+8% Spell Power with blood skills and spells) |
| ossuary | Intellect (+2 Intellect) · Vitality (+2 Vitality) · Marrow (+8% Blight Resistance) · Bone Ward (6% increased Armour) · Grave Chill (+10% Frost Resistance) · Corpse Lore (+6% Spell Power with bone skills and spells) · Intellect (+2 Intellect) · Vitality (+2 Vitality) · Vitality (+2 Vitality) · Intellect (+2 Intellect) |
| grave | Perception (+2 Perception) · Luck (+2 Luck) · Grave Robber (+8% Gold Find) · Perception (+2 Perception) · Searching Hands (+2 Search Power) · Luck (+2 Luck) · Coffin Sense (+2 Trap Sense) |
| lantern | Perception (+2 Perception) · Luck (+2 Luck) · Lamplighter (+4 Light) · Wick Trimmer (+4 Light) · Luck (+2 Luck) · Watchful (−5% Ambush Chance) · Perception (+2 Perception) · Luck (+2 Luck) · Luck (+2 Luck) · Perception (+2 Perception) |
| vigil | Vitality (+2 Vitality) · Willpower (+2 Willpower) · Vigil (+4% Stress Resistance) · Vitality (+2 Vitality) · Last Rites (+4% Deathblow Resistance) · Willpower (+2 Willpower) · Penance (+8% Holy Resistance) |
| penitent | Vitality (+2 Vitality) · Willpower (+2 Willpower) · Scar Tissue (+5% Injury Resistance) · Hair Shirt (+10% Bleed Resistance) · Prayer Beads (+4% Stress Resistance) · Stubborn Heart (+4% Deathblow Resistance) · Vitality (+2 Vitality) · Willpower (+2 Willpower) · Willpower (+2 Willpower) · Vitality (+2 Vitality) |
| n_ne | Vitality (+2 Vitality) · Strength (+2 Strength) |
| ne_e | Agility (+2 Agility) · Agility (+2 Agility) |
| e_se | Perception (+2 Perception) · Agility (+2 Agility) |
| se_s | Intellect (+2 Intellect) · Intellect (+2 Intellect) |
| s_sw | Willpower (+2 Willpower) · Intellect (+2 Intellect) |
| sw_w | Vitality (+2 Vitality) · Perception (+2 Perception) |
| w_nw | Luck (+2 Luck) · Vitality (+2 Vitality) |
| nw_n | Willpower (+2 Willpower) · Strength (+2 Strength) |

### Prepared scroll slots vs the `scrollSlots` stat (coordinator rule #476)

Nothing is ever forced out of a prepared slot. Slots with index ≥ `scrollSlots` are **sealed**: the scroll stays
but cannot be cast (sim-combat: failed requirement; tactics skip it), the UI shows the seal and its reason
(concussion, sepsis, expired boon…). The player may unprepare it by hand; it unseals when the stat recovers.
Sync (`syncScrollSlotCount(hero, slots)` in sim/stats; sim-world's sync points: after every fight, on room
entry, at Rest, on return to the village, after village actions that change stats; tree actions call it
themselves): GROW to the stat at once; TRIM trailing empty slots beyond the stat; never move an occupied slot
(an empty slot in the middle stays, so the scrolls after it keep their index). `sealedScrollSlots(hero, slots)`
lists the sealed indices. Invariant (outside fights): `scrolls.length === max(scrollSlots, last occupied index
+ 1)`, i.e. `≥ scrollSlots` and the last slot beyond the stat is occupied.

## 7. Body (GDD §4.1, ADR 0006; src/sim/body/body.ts)

**Part HP**: `partMaxHp(maxHp, p) = round(maxHp × share / 100)` (head 12, arms/legs 13 each), torso takes the
rounding rest so parts sum to `round(maxHp)`. Hit-location weights are `HIT_LOCATION_WEIGHT` (combat's).

**`applyDamageToPart(body, part, amount, opts, ctx)`** — `amount` is already mitigated (armour/resist):

| hit on | effect |
|---|---|
| limb, `ok` | HP −amount. At 0: **mangled** (wound `mangled`, removes a fracture) and 50% of the excess (`round`) overflows to the torso (`overflow` = HP the torso actually lost; a Death's-Door torso still rolls the deathblow). Otherwise, a **big** physical hit (≥ 25% of the part's max) may **fracture**: 0.35 blunt / 0.10 slash-pierce (+0.15 crit) |
| limb, mangled / severed | 50% of the damage overflows to the torso. A physical hit on a **mangled** limb may **sever** it: (0.20 if big + 0.20 if crit + 0.10 if slash + `opts.severChance`), only when big, crit or severChance > 0; never with `cannotBeSevered` |
| head / torso | HP −amount. Reaching 0 → **Death's Door** (`body.deathsDoor`). Already on Death's Door: **every** hit (also limb overflow) rolls `deathblowResist` (clamped 0..95) → resisted, or `dead` |
| head, physical | eye wound chance 0.15 slash/pierce, 0.08 blunt (+0.15 crit) → `damageEye` (random non-lost eye). Blunt big hit: concussion 0.35 (+0.15 crit) |

`injuryResist` is percent points OFF every injury chance: `clamp(base − clamp(injuryResist, −100, 90) / 100, 0, 1)`
(a 10% eye chance against 20 injury resist is 0; negative resist adds). Non-physical damage (fire,
frost, shock, blight, holy, occult) never causes wounds. Rolls happen only when the chance is in (0, 1).
`noInjuries` / `noDeathblow` options are for ticks and blood costs.

**Heart attack** (`heartAttack(body)`, call when `addStress` reports `heartAttack`): torso → 0 and Death's Door;
already on Death's Door → `dead` (cause `heartAttack`).

**Healing** `healBody(body, amount, maxHp, ctx, part?)`: `amount` is final (apply `healingReceived` before).
Mangled/severed limbs never heal (treat first). Without `part`, 1 HP at a time goes to the part with the lowest
HP% (head, torso first on ties). When head and torso are both > 0 the hero leaves Death's Door and gets
`deathsDoorRecovery` (3 rooms).

**Hands and legs**: `mainHand` = armR, `offHand` = armL. An arm grips when `ok`, or severed with a prosthetic
(`hook_hand`: one-handed items only; `clockwork_arm`: anything). Two-handers need both arms with full grip.
Fractured limbs still work (penalties only). `canFlee`: both legs `ok` or severed with a walking prosthetic.

**Eyes**: intact → injured → lost. `eyeState` counts a seeing prosthetic (`eldritch_eye`) as intact. Blind =
both effectively lost: the Blind penalty below (ignored with `eldritch_sight`).

| limb wound | arm | leg |
|---|---|---|
| fracture | −15% Physical Damage; −8% Accuracy | 10% reduced Speed; −8% Dodge; −15% Flee Chance |
| mangled | −10% Physical Damage; −10% Accuracy | 50% less Dodge; 25% less Speed |
| severed | −10% Physical Damage; −10% Accuracy | 50% less Dodge; 35% less Speed |

Blind: −50 accuracy, −10 critChance, −10 searchPower, −10 trapSense.

**Prosthetics** (Surgeon; `fitProsthetic` needs the limb severed / eye lost; the stump wound becomes `treated`).
A different prosthetic in the socket is replaced (upgrade: glass eye → eldritch eye, peg leg → iron leg); the same
one again is `invalid`. `removeProsthetic(body, socket)` takes one out. Fees are sim/village's.
A fitted limb prosthetic replaces the limb-wound penalty above with its own modifiers.

| id | sockets | function | grip / walks / sees | modifiers |
|---|---|---|---|---|
| `hook_hand` | armL, armR | 0.5 | oneHanded | +5% Bleed Resistance |
| `clockwork_arm` | armL, armR | 1 | any | +2 Strength; 3% reduced Speed |
| `peg_leg` | legL, legR | 0.5 | walks | −15% Flee Chance |
| `iron_leg` | legL, legR | 1 | walks | +5% Injury Resistance |
| `glass_eye` | eyeL, eyeR | 0 |  | +5% Stress Resistance; +1 Luck |
| `eldritch_eye` | eyeL, eyeR | 1 | sees | +2 Intellect; +10% Occult Resistance; −10% Stress Resistance |

### Invariants (`validateBody`, also run by the seeded fuzz test)

* every part present, HP a non-negative integer; mangled / severed parts at 0 HP; head and torso always `ok`;
* limb condition `mangled` ⇔ exactly one `mangled` wound on it, `severed` ⇔ one `severed` wound; at most one
  fracture per limb and only on an `ok` limb;
* eye `injured` ⇔ one `eyeInjured` wound, `lost` ⇔ one `eyeLost` wound;
* at most one concussion / infection / sepsis / deathsDoorRecovery; never infection and sepsis together;
* `deathsDoor` ⇔ head or torso at 0 HP;
* prosthetics only in fitting sockets of missing parts; wound ids unique.

## 8. Wounds (GDD §4.2; src/data/body)

| id | name | effect (per wound) | treated by | → | infects after (rooms untreated) | Surgeon |
|---|---|---|---|---|---|---|
| `fracture` | Fracture | — | splint |  | 3 | 60 |
| `mangled` | Mangled | −5% Stress Resistance | field_surgery_kit | fracture | 3 | 140 |
| `severed` | Severed | −5% Stress Resistance | tourniquet |  | 3 | no |
| `concussion` | Concussion | −10% Accuracy; 20% reduced Spell Power; −2 Intellect; −10% Stress Resistance | smelling_salts |  | — | 40 |
| `eyeInjured` | Injured Eye | −5% Accuracy; −1 Perception | bandage |  | 3 | 50 |
| `eyeLost` | Lost Eye | −10% Accuracy; −3 Perception | bandage |  | 3 | no |
| `infection` | Infection | 10% reduced Maximum HP; −20% Healing Received; −10% Blight Resistance | antiseptic |  | — | 50 |
| `sepsis` | Sepsis | 25% reduced Maximum HP; −30% Healing Received; −2 Vitality; 10% reduced Speed | — |  | — | 200 |
| `deathsDoorRecovery` | Death's Door Recovery | 10% reduced Speed; −5% Accuracy; 10% reduced Damage; −10% Stress Resistance | — |  | — | 30 |

* `addWound` keeps parts/eyes in sync and returns null when the wound cannot apply (duplicate, wrong place,
  fracture on a mangled limb, infection while septic). A second `deathsDoorRecovery` refreshes the timer.
* `treatWoundWithItem`: the item must be in `treatedBy` (`unavailable`). `treatedInto` changes the wound in
  place (field surgery kit: mangled → untreated fracture, limb back to `ok` at 1 HP). `infection` and
  `concussion` are cured (removed). Anything else is marked `treated` (no more festering; penalties stay until
  the Surgeon).
* `healWound` (Surgeon): removes it; mangled limb back to 1 HP; injured eye back to intact. Severed limbs and lost
  eyes are `unavailable` (prosthetic / transplant).
* `tickWounds` (each room entered): timed wounds count down; untreated wounds age; at `infectsAfterRooms` one
  `infection` is added (only one at a time); an untreated infection becomes `sepsis` after 3 rooms.
* Persistent statuses (`tickPersistentStatuses`, each room entered): `bleed` / `blight` in `hero.statuses` deal
  `potency × stacks` to their part (blight and unlocated bleeds: torso), no injury rolls, cannot kill (torso can
  reach 0 = Death's Door). Durations > 0 count down per room; −1 lasts until treated.

## 9. Mind (GDD §4.3; src/sim/body/mind.ts)

* Stress 0..200. Gains: `round(amount × (1 − clamp(stressResist, −100, 90) / 100))`; relief is not resisted.
* **Resolve test**: when a gain crosses 100 and no affliction/virtue is active. Virtue with `virtueChance`%:
  random virtue, its `stressHeal` is removed at once; else a random affliction. `virtueChance(WIL) =
  clamp(25 + 2 × (WIL − 10), 5, 90)`; `heroVirtueChance(stats)` = 100 with `iron_will`.
* **Heart attack**: a gain reaching 200 → `heartAttack: true`, stress set to 150; the caller applies
  `heartAttack(body)`.
* Relief down to 0 ends the affliction or virtue. The Chapel cures afflictions (`cureAffliction`); virtues
  end with the expedition (`clearVirtue`).

### Afflictions

Combat reads `actOutChance` per own turn (then one of `actOut` at random) and adds `stressPerTurn`.

| id | modifiers | act out | actions | stress / turn |
|---|---|---|---|---|
| `paranoid` | +5% Dodge; −10% Accuracy; −10% Stress Resistance | 20% | refuseHeal, refuseItem, skipTurn | 2 |
| `hopeless` | 20% reduced Damage; −50% Healing Received | 25% | skipTurn, refuseHeal | 3 |
| `masochistic` | +10% Damage Taken; −10% Dodge | 15% | attackSelf, refuseHeal | 2 |
| `frenzied` | 15% increased Damage; −10% Accuracy; −10% Dodge | 30% | randomSkill, refuseItem | 1 |
| `fearful` | +10% Dodge; 25% reduced Damage; +20% Flee Chance | 25% | flee, skipTurn | 2 |
| `irrational` | −15% Accuracy; +5% Critical Chance | 30% | randomSkill, attackSelf, skipTurn | 2 |

### Virtues

| id | modifiers | stress healed on gain |
|---|---|---|
| `stalwart` | +15% Deathblow Resistance; +25% Stress Resistance; +10% Injury Resistance | 15 |
| `courageous` | 15% increased Damage; +20% Stress Resistance | 20 |
| `focused` | +12% Accuracy; +8% Critical Chance | 15 |
| `vigorous` | +25% Healing Received; 10% increased Maximum HP; +20% Bleed Resistance | 15 |
| `powerful` | 25% increased Damage; 10% increased Speed | 10 |

### Traumas (persist between runs, cured at the Chapel)

`addTrauma(mind, id | 'randomNegative' | 'randomPositive', rng)` never duplicates; null when nothing is left.

| id | sign | modifiers | Chapel cost |
|---|---|---|---|
| `hemophobia` | − | 15% reduced Damage vs bleeding enemies; −20% Stress Resistance while bleeding | 200 |
| `claustrophobia` | − | −10% Stress Resistance; −3% Dodge | 180 |
| `nyctophobia` | − | −25% Stress Resistance in darkness or pitch black; −10% Accuracy in darkness or pitch black | 220 |
| `ossophobia` | − | 15% reduced Damage vs undead; −20% Stress Resistance vs undead | 200 |
| `night_terrors` | − | −15% Healing Received outside combat; 10% reduced Maximum Essence | 160 |
| `tremors` | − | −8% Accuracy; −3% Critical Chance; 10% reduced Spell Power | 220 |
| `kleptomania` | − | +15% Shop Prices; +10% Gold Find | 120 |
| `phantom_limb` | − | −5% Stress Resistance; +5% Damage Taken | 150 |
| `survivors_guilt` | − | −15% Stress Resistance; −10% Healing Received | 180 |
| `flagellant_urge` | − | 10% increased Damage while below 50% HP; −25% Healing Received; −15% Bleed Resistance | 160 |
| `hardened` | + | +15% Stress Resistance | 60 |
| `eagle_eye` | + | +8% Accuracy; +2 Perception | 60 |
| `iron_gut` | + | +25% Blight Resistance; +10% Healing Received | 60 |
| `night_owl` | + | +10% Accuracy in darkness or pitch black; +5% Dodge in darkness or pitch black | 60 |
| `bloodlust` | + | 10% increased Damage vs bleeding enemies; +2% Lifesteal | 60 |
| `lucky` | + | +3 Luck; +2% Critical Chance | 60 |
| `quick_reflexes` | + | +6% Dodge; 5% increased Speed | 60 |
| `steady_hands` | + | +5% Accuracy; +15% Critical Multiplier | 60 |

## 10. Hirelings (post-MVP, ADR 0030; src/data/hirelings, src/sim/party)

Up to `HIRELINGS_MAX` = 3 hired fighters beside the hero (`PARTY_MAX` = 4). State: `GameState.party?`
(`members`, `order` = the formation, front first, with `'hero'` among the ids), `VillageState.roster?`; both absent
until somebody is hired (read them through `partyOf`, `formation`, `companyRoster`). All numbers below are named
constants in `src/sim/party/index.ts`, `src/sim/combat/tuning.ts` or the class table.

| Class | Line | HP | Speed | Dodge | Crit | Nerve | Armour head / chest / arms / legs | Fee / wage | Kit |
|---|---|---|---|---|---|---|---|---|---|
| `sellsword` | front | 64 | 96 | 6 | 5 | 20 | 4 / 5 / 3 / 1 | 90 / 30 | longsword, wooden_buckler, chainmail, iron_sallet |
| `marksman` | back | 42 | 104 | 10 | 10 | 0 | 1 / 2 / 1 / 1 | 110 / 35 | blunderbuss, stiletto, hunter_coat, leather_hood |
| `flagellant` | front | 54 | 108 | 8 | 8 | 45 | 0 / 1 / 0 / 0 | 70 / 20 | morning_star, tattered_robe, rosary |
| `plague_doctor` | back | 40 | 100 | 10 | 4 | 10 | 2 / 2 / 1 / 1 | 130 / 40 | plague_doctor_mask, stiletto, leather_jerkin, holy_censer |

* **Body**: the six humanoid parts, `hpShare` head 15 / torso 41 / arms 11 / legs 11, hit weights 6 / 46 / 13 / 11
  (a smaller head than a creature's). Head and torso are vital. Part maxima grow with level; `Hireling.parts` holds
  current HP and condition between fights.
* **Levels**: 1–`HIRELING_MAX_LEVEL` (12), `xpToNext` as the hero; each surviving hireling earns
  `HIRELING_XP_SHARE` = 60 % of a won fight's XP (the hero's XP is not reduced). A level: +9 % HP and +9 % damage
  (of the level-1 values), the class's above-average attributes +0.5; the part maxima rise and the body is mended
  by the difference. Fee and wage grow +25 % / +20 % per level, rounded to 5 gold.
* **Roster** (`rollRoster`): `ROSTER_SIZE` = 3 offers of three different classes, level = hero level − 0…2, names
  nobody in the company bears, rolled from `hashSeed(save seed, 'roster', meta.expeditions)`: the same save and
  visit always offer the same three, a new roll after every expedition. Hired offers leave it. Ids are
  `hl_<expedition>_<index>`.
* **Hire** (`hire`, village only): the fee leaves banked gold; the first front-liner is put before the hero in the
  formation, a second one right behind him (the hero is never put deeper than rank 2 unasked), a back-liner at the
  end. **Dismiss** (`dismiss`, village only):
  nothing refunded.
* **Formation** (`setFormation`): any order of the members and `'hero'`. Allowed in Gravenhold, on the map before
  the first room of a level, and in a rest room outside a fight (`canChangeFormation`). After a fight the stored
  order follows the ranks the fight ended in (a shove, a fall to the rear).
* **Stress** 0–100, no afflictions. In a fight (before the class's `stressResist`): dread aimed at them as rolled;
  a crit taken 6; a limb mangled 10 / severed 15; a comrade fell 15; their own Death's Door 25; the hero at Death's
  Door 10; per own turn in the dark 1, pitch black 2; a kill −3. Outside: a meal missed 10 (whenever the hero eats and there is no ration for them). At 100 the nerve
  **breaks**: `Broken` for the rest of the fight (−15 accuracy, 25 % less damage, +15 % damage taken) and they
  desert when it ends (whoever walks into a fight already at 100, after a hungry march, fights it broken). A rest
  takes 20 off (6 without food), a night in Gravenhold 30.
* **Mending**: nothing between rooms. A rest with a ration each: 35 % of max HP (8 % unfed or on a vigil). The
  plague doctor in a fight. The hero's consumables through `treatHireling` (a dungeon, outside a fight): anything
  with a `heal` effect mends (vital part first), negative `stress` eases, `treatWound: mangled` (a field surgery
  kit) sets a mangled limb at 25 % HP. Back in Gravenhold everything but a severed limb is restored.
* **Portraits**: the hero's bust and paper-doll art wearing the class kit (`render/scenes/fp/company.ts`).

## 10b. The glossary reads these tables (post-MVP, ADR 0034)

`src/data/glossary` generates the player's explanations of attributes, stats, wounds, traumas, afflictions and
virtues from `ATTRIBUTE_SCALING`, `STAT_BASE`, `STAT_CLAMPS`, `LIGHT_MODIFIERS`, `STAT_LABELS` / `ATTRIBUTE_LABELS`
and the defs in `src/data/body` (only a one-line intro per stat and attribute is written by hand). Changing a number
here changes the Codex and every term tooltip; a new stat key, wound or mind state needs an intro (the coverage test
in `glossary.test.ts` fails without one).

## 11. Calling conventions for other areas

* `computeStats(hero, {light, buffs})` is pure and cheap (< 1 ms with 80 nodes); recompute whenever the hero
  changes. `ComputedStats.rules` lists every active rule flag; `triggers` every triggered effect.
* After `computeStats` changes `maxHp`, call `clampBody(hero.body, maxHp)`.
* Damage: mitigate first, then `applyDamageToPart`; emit `partDamaged`, `wound`, `dismember` (severed),
  `deathsDoor`, `deathblowResisted`, `death` from the result.
* Stress: `addStress(mind, amount, {stressResist, virtueChance: heroVirtueChance(stats), reason}, rng)`.
