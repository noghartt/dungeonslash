# Combat — rules, content and balance

Owner: sim-combat. Code: `src/sim/combat/` (engine), `src/data/skills/`, `src/data/spells/`, `src/data/enemies/`
(content). Read with GDD §4–§6, §9.2, ADR 0004 and ADR 0006. Every number that is not content lives in
`src/sim/combat/tuning.ts`; the content tables at the end of this file are printed from the registries
(`DOCGEN=1 pnpm vitest run src/sim/combat/docgen.bench.test.ts`) and the balance table from 2000 seeded fights
per cell (`BALANCE=2000 pnpm vitest run src/sim/combat/balance.bench.test.ts`).

## 1. Protocol (ADR 0004)

```ts
const state = createCombat(hero, encounter, context, { rng, ids });   // serializable CombatState
while (!isOver(state)) animate(next(state, hero, { rng, ids }));       // one turn per call
state.result                                                            // CombatResult, also in the combatEnd event
```

* `next()` resolves **one combatant's turn**: `turnStart`, the start-of-turn work of its statuses (ticks), then
  its action — or the loss of it (`turnSkipped`: stun, shocked, surprised, affliction, failed flee, nothing
  possible). The first call opens the fight first (`combatStart`, the opening line, horror stress, the enemies'
  `intent`s). The call that ends the fight ends with `combatEnd`. A fight can end in the opening itself (a hero at
  the edge dying of fright): that one call then has no `turnStart`. After the end `next()` returns `[]`.
* **Randomness**: every roll draws from `CombatState.rng`, seeded by `createCombat` from `CombatContext.seed`
  (starting gauges and first intents are already drawn from it). The `ctx` passed in is used for `ctx.ids` only.
  Calls into sim/body and sim/items get `{ rng: state.rng, ids }`. Log prose is chosen by a hash of
  (seed, turn, event index), never by the rng: adding a line cannot change an outcome (tested).
* **State**: `CombatState` is plain JSON; a fight saved after any `next()` resumes exactly (tested by a JSON round
  trip of state and hero after every step). The only data kept outside is a `WeakMap` cache of the hero's tree
  skills, recomputed when missing.
* **Hero mirror**: body and mind are changed only through sim/body on `hero.body` / `hero.mind`, then mirrored into
  the hero combatant (`partDamaged`, `deathsDoor` events come from that diff). After every `next()`:
  `hero.body`, `hero.mind.stress`, `hero.essence`, `hero.statuses` (persistent ones: bleed, blight) and the
  inventory (belt stacks, ammo, scroll charges, weapon coating) are current.
* **Commands** (`command()`): `flee`, `useBeltItem {slot, target?}`, `castScroll {slot, target?}` are queued (max
  8) and consumed oldest-first at the hero's next turn, before tactics; one that cannot be carried out then is
  answered with `commandRejected` (and `spellFailed` with the failed requirement kinds) and the next command or
  the tactics decide. `setTactics` (validated) and `cancel` apply at once.
* `simulateFight(hero, encounter, seed, opts)` runs a whole fight on a copy of the hero (ids start at 10⁹ so
  nothing collides with a save); `maxTurns` (default 500) turns a stalemate into a defeat.
* `CombatResult.xp` is final (already × `xpGain`): pass it to `grantXp`. `loot` holds the rolls of the slain
  enemies' tables (victory only), rolled at the light the fight was fought in (torch + `lightBonus`).
  `CombatState.light` is the torch after the fight.

## 2. Time: ATB

Every living combatant has a gauge 0..1000 filled by its `speed`. `next()` advances all gauges to the moment the
first one is full (ties: the hero, then creation order); that combatant acts and starts again from 0.
Starting gauge = speed + roll(0..250). `previewTurnOrder(state, n)` simulates the same clock.
Effects on the clock: `frostbite` (−25% speed), a mangled leg (hero −25% speed and −50% dodge, a severed one
−35% speed; creatures −20% / −10), `frenzy` (+15%), `gauge` effects (the stagger of `shoot`: −250 at 50%; the
knees under `bury`: −250 at 75%), and stress "damage" on creatures (`falter`, below).

**Quick actions**: a `gauge` effect a combatant puts on itself during its own turn does not move the clock at
once; it is what remains in the gauge when the turn ends (0 for an ordinary action). `dig_in` and
`riposte_stance` put back 500: the next turn comes in half the time. The `gauge` event of such an effect carries
the kept amount (`actor` = `target`).

**Ambush**: the surprised side loses its first turn (`turnSkipped: surprised`); a surprised hero also takes
+8 stress. `cannot_be_surprised` makes it a plain fight.

**Light** (GDD §9.1): the torch loses 1 point every 3 hero turns. The hero's own light modifiers come from
`computeStats` (recomputed when the light changes). Enemies in the band of `light + lightBonus`:

| band | enemy damage | accuracy | crit | hero stress per turn |
|---|---|---|---|---|
| radiant, dim | – | – | – | – |
| shadowy | +8% | +3 | +2 | – |
| dark | +16% | +6 | +4 | 1 |
| pitch black | +28% | +10 | +8 | 3 (not with `ignore_darkness_stress`) |

**Fights end**: from turn 60 on every enemy deals +5% damage per further turn.

## 3. An action

Skills, spells and belt items are all "an `effects` list aimed by a `TargetSpec`".

1. **Targets**. Ranks are 1 (front) … 4; a size-2 creature fills two. Melee skills reach rank 1, reach skills
   1–2, missiles and spells any (`TargetSpec.ranks`); `extended_reach` (the buff of `trick_shift`) adds one rank
   to single-target skills. `all` hits everyone in the ranks, `random` rolls `count` hits (a target can be hit
   more than once), `single` picks by the rule's `prefer` (front, back, lowestHp, highestHp, lowestHpPct, marked,
   elite, caster, random) among the candidates that pass the rule's `who: 'target'` conditions. When a creature
   dies its line closes up (`move` events). The hero's side has ranks too (contract-2): a summon stands at rank 1
   and the hero steps to rank 2 — enemy melee then hits the summon, reach and missiles may pick the hero (weight
   2:1); when the summon falls the hero is the front again. On the enemy side a summoned **swarm** takes the
   front rank, a summoned fighter (a creature whose `preferredRanks` include 1) steps in front of the first
   caster, anything else joins at the back; whoever makes room gets a `move` event before the `summon` event.
2. **Attack roll**, when the action has `accuracy` and the target is hostile:
   `hit% = clamp(accuracy + attacker.accuracy − target.dodge, 5, 95)`. A failure is reported as `dodge` in the
   share the dodge had in it, else `miss`. Actions without `accuracy` (most utilities, mental attacks, some
   spells) cannot miss.
3. **Hit location** (first HP damage of the action on that target; `hit` event): weighted by `hitWeight` of the
   parts still attached (hero: torso 40, arms 14, legs 12, head 8), × the skill's called-shot weight on matching
   roles, × `1 + 0.06 × (PER − 10)` on heads for the hero (min ×0.5). A destroyed non-limb part draws half.
4. **Crit**: `critChance + skill.critBonus` (skills by default, spells and items not): × `critMult`/100.
   A hero who takes a crit gains 6 stress; one who deals one loses 1.
5. **Amount**: `roll(min..max) + weapon × roll(weapon damage) + Σ attr × attribute + pctMaxHp`, × `physDamage`
   (skills) or `spellPower` (spells; healing too), × (1 + `damage`%), each with the conditional modifiers of the
   action's context folded in (damage type, opponent tags / tier / status, weapon type, the skill's or spell's
   tags, light band, own HP%…), × `versus[tag]` of the effect.
6. **Mitigation**: physical damage × `1 − min(0.75, a / (a + 20))` where `a` = armour of the hit part × (1 −
   armorPierce); elemental damage × `1 − resist/100` (hero resists cap at 90, a creature's 100 is immunity);
   then × (1 + `damageTaken`%) (≥ 0.1); then `guard` soaks `potency`% (`block` event). At least 1 gets through
   unless the target is immune.
7. **Riders**: a rune socketed in the weapon and an oil coating each add a second hit of 25% of the blow in
   their element on the same part, on every physical hit made with that weapon.
8. **After**: `lifesteal`% of the HP damage heals the attacker; triggers fire (`hit`, `crit`, `hitTaken`,
   `critTaken`, `kill`, `dodge`, `block`, `dismember`, `goreSeen`, `woundTaken`, `deathsDoor`, `afflicted`,
   `virtuous`, `spellCast`, `corpseCreated`, `turnStart`, `combatStart`; triggered effects do not trigger
   triggers); then the other effects of the action on that target, each with its own `chance`. Effects with
   `to: 'self'` apply once afterwards — unless the action rolled to hit and nothing connected. A `riposte`
   bearer answers every hostile **melee** action against it, hit or miss, with its plain attack at `potency`%.

Stat layers in a fight follow sim/stats exactly: the hero's uncollapsed layers (`tally.heroLayers`, from
`ComputedStats.breakdown`) + statuses, buffs and matching conditionals, so an unconditional "more" keeps
multiplying what the fight adds; percent-bonus stats use `(100 + Σflat + Σincreased) × Πmore − 100`.
In-fight bonuses (statuses, buffs with turns, lost parts, boss phases) target StatKeys only.

## 4. Bodies

### The hero (through sim/body)

`applyDamageToPart` decides everything GDD §4.1 says: mangling at 0 (wound `mangled`; an arm takes its hand's
weapon with it — the tactics fall back to what is left: a makeshift grip or the improvised attacks below, ADR
0024), 50% overflow to the torso,
fractures, eyes and concussions on head hits, severing a mangled limb (`iron_flesh`: never), Death's Door at
head or torso 0, the deathblow roll on every later hit there. The engine adds events, prose and stress
(mangled +6, severed +16, eye injured +6 / lost +14, fracture +4, concussion +4, Death's Door +15), recomputes
the hero's stats after any wound, and reports new wounds in `CombatResult.woundsTaken`. A `wound` effect of a
skill (`crushing_blow`: fracture 25%) loses the hero's `injuryResist` in percent points before it is rolled.

* **DoT ticks never roll the deathblow.** Bleed, blight and burn wear the hero down to Death's Door and keep them
  there; it takes a blow to push a body through (same rule as sim/body's per-room ticks). Bleed drains the part
  it sits on (when that is gone: the torso), blight and burn the torso.
* **Heart attack** (stress 200): `heartAttack(body)` — Death's Door, or death (cause `heartAttack`) when already
  there.
* Blood costs come out of the torso, cause no wounds and cannot kill (a cost the torso cannot pay fails the
  `blood` requirement).

### Fighting with what is left (ADR 0024, the limb cliff)

Code: `src/sim/combat/improvised.ts` (who has what), `actions.ts` (grips, recoil, events), content
`src/data/skills/improvised.ts`. Numbers in `tuning.ts`.

* **Makeshift grips** (`mainGrip(hero)`, exported). A ONE-handed main-hand weapon whose arm is ruined is taken up
  by the other hand when that hand works and holds nothing (`off`: `OFF_HAND_GRIP` −15 accuracy, ×0.8 damage). A
  two-hander with only one arm left that has a full grip (whole, or a clockwork arm; a hook holds one-handers only) and nothing else in the hands is swung one-armed (`oneArm`: `ONE_ARM_GRIP`
  −10 accuracy, ×0.75 damage). A makeshift grip strikes (its weapon's attacks, runes included) but holds no stance
  or guard (`riposte_stance`, `dig_in`). A one-hander whose other hand is full (a shield, a pistol, a catalyst)
  is out of reach: nothing is dropped or swapped in a fight.
* **Disarmed** (`isDisarmed(hero)`): no grip at all on the main-hand weapon (none held, its arm ruined, the other
  hand full or ruined too). Only then are the **improvised attacks** granted (`improvisedSkills(hero)`, from
  `skillSources`), each by what the body still has (`IMPROVISED_RULES`):

  | skill | needs | acc | damage (no `physDamage`) | riders | cd | prio |
  |---|---|---|---|---|---|---|
  | `punch` | an arm with a grip | 82 | 0–2 + 0.6×STR blunt | – | – | 2 |
  | `stump_bash` | a mangled arm, or a severed one without a gripping prosthetic | 78 | 1–3 + 0.7×STR blunt | stun 10%; recoil 35%: light bleed on the stump | 2 | 4 |
  | `kick` | both legs working | 78 | 0–3 + 0.65×STR blunt, called legs ×2 | stagger −150 40% | – | 3 |
  | `headbutt` | always | 74 | 0–3 + 0.55×STR + 0.15×VIT blunt, called head ×3 | stun 20%; recoil 25%: 1–3 to the own head, never below 1 HP | 2 | 5 |
  | `bite` | no arm with a grip | 80 | 0–2 + 0.5×STR pierce | light bleed 35% | – | 3 |
  | `shoulder_charge` | both legs working | 72 | 0–3 + 0.6×STR + 0.2×VIT blunt | push 1 rank 50%, stagger −250 50% | 3 | 6 |

  Their amounts are `scale: 'none'`: Strength (and a little Vitality) scales them, `physDamage` does not, plus
  `IMPROVISED_LEVEL_STEP` (+2%) per level beyond the first. At the templar's 14 Strength they land about as hard
  as his starting sword, at 10 like bare hands. The fallback picks by priority and cooldown, so a disarmed hero
  rotates through them; `unarmed_strike` stays as the last resort. **Recoil** is rolled once after an action
  that connected: the stump's bleed goes on the stump's part (it drains the torso once nothing is left there),
  the head's damage is raw, wound-free and cannot open Death's Door. A tactic rule may name an improvised attack:
  `validateTactics` answers `info` ("Waits until your weapon cannot be used") while the hero is armed.
* **Events.** `skillUsed.bodyAnim` (`BodyAnim`: `punch`, `kick`, `headbutt`, `bite`, `stump_bash`,
  `shoulder_charge`, `off_hand`) and `skillUsed.limb` (the part used: the ruined arm, the kicking leg, `head`,
  `torso` for the charge, `armL` for a weapon in the left hand) are filled for improvised attacks, for
  `unarmed_strike` (punch while an arm works, else kick, else headbutt) and for a weapon swung by the left hand
  because the right arm is ruined (`off_hand`). `anim` stays the `SkillAnim` family (`slam`, `bite`) the battle
  scene knows. A miss without a weapon reads "you lunge at … and find nothing", not "cut only air".

### Creatures

HP is split over the parts of the body plan by `hpShare`. A creature dies when a **vital** part reaches 0.

* Limb at 0 → `mangled`; further damage to it, and the excess of the blow that mangled it, goes 50% to the trunk.
* A part at 0 that is `severable` comes off (`dismember: sever`, or `decapitate` for a head — which kills, cause
  `decapitated`) with chance `severChance` of the skill + 15% slash + 20% crit + 25% overkill (≥ 2× the part's HP)
  + 10% if it was already mangled + 20% for a vital head. Only slashes and skills with a sever chance cut.
  A blunt crit / overkill that empties a vital head pulps it (`dismember: gib`, intensity 2).
* A killing blow of ≥ 60% of max HP leaves gibs, not a corpse (not bosses).
* **Losing a part**: `EnemyPartDef.lostBonus` if given, else by role — arm: −25% damage (more), −5 accuracy; leg:
  −20% speed, −10 dodge; wing: −15 dodge, −10% speed; head (non-vital): −15 accuracy; tail: −5 dodge; mass: +15%
  damage taken. `disablesSkills` removes the *special* skills that need the part (a shield shove, a summons); a
  plain attack never depends on a part (data test), except the archer's bow. With nothing usable left a
  creature flails (`enemy_flail`).
* **Armless** (ADR 0024): a creature with arms, none of them `ok`, drops its armed skills (anims `swing_light`,
  `swing_heavy`, `thrust`, `stab`, `shoot`, `throw`, `claw`) and kicks (`enemy_kick`, a working leg), butts
  (`enemy_headbutt`, cd 2) or bites (`enemy_bite`) instead, those sharing the weight the armed skills had
  (kick 2–5 blunt, called legs ×2, stagger −150 30%; headbutt 3–5 blunt, called head ×3, stun 10%; bite 2–4
  pierce, light bleed 20%; before the multiplier below). They hit
  for `IMPROVISED_FOE_SHARE` (0.8) of the lost skills' weighted mean damage (`foeImprovisedMult`; the arm-loss
  penalties apply on top) and carry `bodyAnim` / `limb` on `skillUsed`. A creature does not riposte with a
  disabled skill.
* Undead and swarms do not bleed (resist 100 = immune, silently), swarms have one part and leave no corpse.
* **Execute** (`executeBelowPct`): kills outright at or below the threshold (cause `executed`); bosses take
  double instead; never against the hero.
* **Stress "damage" on creatures** (`falter`): only when the effect's `versus` names one of their tags
  (`bury` vs undead, `whispers_of_the_void` vs the living): they lose `amount × 20` gauge (bosses half).

### The party (post-MVP hirelings, ADR 0030)

`CombatContext.party` (the hirelings and the formation) puts the hero's side into the fight in that order: rank 1
first, the hero wherever the player put him. Absent or empty, nothing below runs and the fight is the single-hero
fight roll for roll (`company.test.ts` compares the event streams).

* **A hireling is a creature-shaped combatant** of kind `'hireling'` (`classId`, no `defId`; id = `Hireling.id`),
  built by `buildHireling` from the class's `FighterDef` at the hireling's level with the body and stress it walked
  in with. No tier multipliers. Everything under "Creatures" applies: parts, lost-part penalties, `disablesSkills`
  (the sellsword's shield arm, the marksman's gun arm), armless kicks. It takes its turn through the creature AI
  (weighted skills, `userRanks`, `when`), announces its intent, and aims single attacks at whoever is hurt
  (weight 1 + 3 × missing HP share). A hireling who mends judges by what can be mended (`mendablePct`: HP missing
  from parts that still work, or a status the skill removes), not by total HP: a missing limb is not a wound.
  An announced mending is for the one it names: if that one no longer needs it when the intents are refreshed or the turn comes, it is chosen
  anew (`planFromIntent`), however many others are hurt.
* **Intents stay true.** In a fight a hireling walked into, a sweep or flurry announced at somebody who has left
  its reach (a death, a fall to the rear, a shove) is announced anew at the end of that turn (`planFromIntent`),
  so plates and their threat counts never show a blow that will land elsewhere. Without hirelings the old rule
  stands, roll for roll (a flurry keeps its announcement and re-picks at the blow). The list of hireling skills is in §11.
* **Ranks.** Enemy skills aim by `TargetSpec.ranks` at the hero's line as before: front-rank skills hit whoever
  stands in rank 1, reach skills ranks 1–2, missiles anyone (the hero weighs 2, a hireling 1). A death closes the
  line up. A summon takes rank 1 and everyone steps back; with four standing there is no room, and that is a
  requirement of the cast (`noRoomToSummon` in `planSpell`): a tactic rule is skipped and a queued command is
  rejected (`unavailable`, with a log line) before a charge, essence or the corpse is spent. An ambush on the hero catches the hirelings too.
* **The hero behind the line** (`BACK_RANK_MELEE`): his melee skills (the melee animation families) used from
  rank 3 or 4 have −15 accuracy and ×0.75 damage; ranks 1–2, missiles and spells are unaffected.
* **Death's Door, once per fight.** The first blow that would kill a hireling (a vital part to 0) is refused: the
  part stays at 1 HP, `deathsDoor` is reported, 25 stress, and they fall back to the rear rank (`move` events;
  whoever stood behind steps up). The next such blow kills. Status ticks and costs never kill them. A hireling who
  dies gives the others 15 stress and the hero 8 (`gore`).
* **Stress** is `Combatant.stress` (0–100) through `stressHireling`: `stress` events with the hireling as target,
  no budget, no per-enemy cap (those guard the hero's heart). `Broken` is a fight-long buff. Stress "damage" that
  would only delay a creature lands on a hireling's bar instead.
* **Mending** works on hirelings after the escalation too (they are of the hero's making). Hero skills, spells
  and belt items still aim at `self` or the enemy.
* **The dungeon answers numbers** (`companyHardening`, applied in `inflict`): every packet of HP damage to an enemy
  (blows, spells, ticks; not a price paid) is divided by `1 + Σ shares` of the hirelings **standing at that
  moment**; the creatures' HP and damage are untouched, and a hireling who falls takes their share away. The
  division comes last (`mitigate(f, spec, hardening)`): the packet is resolved as on a creature met alone, and what
  would have dealt ≥ 1 deals `max(1, round(through ÷ factor))` — the "a landed blow does at least 1" rule (#709)
  and 1-point ticks survive any factor; what would have dealt 0 (immune, empty) deals 0. A share is
  `COMPANY_ENEMY_HP_PCT` by the enemy's tier — 45 % (minion, normal), 50 % (elite, boss) — times the head's weight
  (`companyAnswerPct`): `1 + 0.09 × (level − 1)`; × 0.65 for a back-liner at a boss; × 1 / 0.6 / 0.4 for the
  heaviest, second and third head; × `level ÷ tunedLevel(dungeon, depth)` clamped to 0.5–1 when out of their depth.
  Set so that hiring is not a trap on an expedition of one level (measured, with the accepted exception, in
  world.md §8.1).
* **After every `next`** sim/party mirrors HP, conditions and stress of the hirelings into `GameState.party` and
  credits kills (`companyReport`), so a save in mid-fight holds them. XP, loot, flee and escalation are the
  hero's, unchanged; a fled fight takes the whole company along.

### Bosses

A boss enters a phase when its HP% drops to `atHpPct` — and **cannot be killed while a phase is unseen**: a blow
that would kill it triggers the next phase instead (vital parts back to ≥ 25%, `healPct` restored, stun /
frostbite / shock / blind shaken off, cooldowns cleared, new skills and intent, cumulative phase bonuses).
`phaseChange` carries the form key (`vicar_sanguis` → `beast`) and the text.

**A boss that returns** (ADR 0029). `BossPhaseDef.minLevel` says from which boss level (= depth) a phase exists;
`phasesAt(def, level)` is the list in force, always a prefix of the def's (gated phases come last: data test). The
Tidebound Abbess is the boss of every level of the Drowned Abbey: one phase on the first, two on the second, three
from the third, and the killing blow is refused once per phase she has at that level.

## 5. Statuses

Durations count the bearer's own turns: start-of-turn work first (ticks, regen, the shocked roll), countdown at
the end of the turn. A status applied or renewed during the bearer's own turn is not counted down on that turn,
so `guard` 1 covers every hit until the bearer's next turn is over. Application: the skill's own `chance`, then
the target resists with the status's resist stat (the applier's `statusChance` works against it); `stun` × 1 /
0.7 / 0.4 for normal / elite / boss and never twice in a row (2 own turns of immunity after one ends).
Light bleeds do not stack; heavy bleeds (until treated) and blight do. DoT potency scales with the applier's
`damage`%. `bleed` and `blight` are persistent on the hero. Table in §11.

**`drowning`** (ADR 0029, the creatures of the Drowned Abbey): two own turns, never resisted. At the start of each
of them its potency goes to the trunk as raw damage (no armour, no guard, no deathblow roll, like every tick) and
the hero gains `StatusDef.tickStress` (3) — counted against the measure of whoever holds him under and against the
fight's budget; creatures have no stress bar. A refresh by another creature takes the status over (`source`: the
panic of the turns to come is the last holder's; only for statuses with `tickStress`). While it lasts: accuracy −10,
dodge −10. The skills that drown carry a `when` (not while a foe is already drowning) and `EnemySkillUse.recheck`:
their `when` is read again when the announced intent is about to be carried out and whenever intents are refreshed,
so of two monks who both announced Drag Under one drags and the other announces something else. Two more things the abbey's skills do with existing effects: curses
(`buff` with `positive: false` on the target: the net, the coil) and `light` with a negative amount on `to: 'self'`,
which takes the torch down once per cast that connected (the tide).

## 6. Stress and the mind (through sim/body)

Sources in a fight: stress attacks (`damageType: 'stress'`, never dodged, × the attacker's `stressDealt`),
horror on sight (`EnemyDef.stressOnSight`), ambush, crits taken, wounds, Death's Door, failed flee, darkness,
an affliction's own drip. Relief: kills (−2 / −6 elite / −15 boss), crits dealt, some skills and items.
`addStress` rolls the resolve test at 100 (`resolveTest` → `affliction` | `virtue`).
Two limits hold in a fight (§9, "What pass 2 changed"): one enemy lands at most 15 / 25 / 40 / 60 by its tier,
and the whole fight, from every source, at most 60 / 80 / 100 (standard / elite / boss).
An **afflicted** hero rolls `actOutChance` each turn for one of its `actOut`s: `skipTurn`, `randomSkill` (a
random attack on a random target), `attackSelf` (half a weapon blow on an own limb), `flee`, `refuseHeal` (when
the chosen action heals), `refuseItem` (when it is a belt item) — the last two cost the turn only when they apply.

## 7. Tactics (the hero's AI)

Rules are tried top-down: enabled, every non-target condition holds, and the action is **possible and useful**
now — the skill is granted and its hand usable, off cooldown, affordable (essence, ammo on the belt, blood),
something is in reach that passes the target conditions; the item is on the belt; the scroll is prepared, has a
charge and passes its requirements; a self-aimed action would change something (no vial at full health, no guard
on a guard, no cure without the ill). Otherwise the **fallback**: the usable weapon skill with the best
`priority` (+3 per target beyond two for area skills, +10 when an execute would trigger; skills with priority 0 —
stances, guards, ammo skills — are never picked); a disarmed hero's improvised attacks are in that list (§4), and
in the end `unarmed_strike`. `tacticMatched` reports the rule
(index −1 = fallback). Planning never touches the rng: `evaluateTactics` is a pure preview.

A rule's `who: 'target'` conditions pick the target of an action aimed at an enemy; on an action without one
(flee, defend, a stance, a vial) they read as "any enemy". A skill granted twice (the same rune in both weapons,
a tree skill a weapon also grants) is used through a usable source.

`validateTactics(hero, rules)`: unknown ids, malformed conditions, duplicate rule ids → `error`; a skill no
equipped weapon grants, a hand that cannot use it, a sealed scroll slot → `warning`; a spell that is not
prepared, an item that is not on the belt → `info` ("Waits until you carry Fire Bomb on the belt."): the rule
only waits, as the default lists do on purpose. Warnings and infos are skipped at runtime. `setTactics(hero, rules)` refuses lists with errors.

**Default tactics** (`defaultTactics(origin)` in `src/data/skills/tactics.ts`; ruling #709): at most 8 rules
(`MAX_DEFAULT_RULES`), naming only what the origin's kit carries, so a fresh hero's list validates clean. The
life bars are the head and the torso: healing is keyed to Death's Door and to either below `VITAL_PCT` (35%) of
its own maximum, never to total HP (a vial and the Rite mend the worst part first). No default rule spends a
turn on a bandage: at Death's Door it closes the Door for one blow and costs the turn that would have dealt one
(measured over the reference table, the lists win more without it: the templar 4–13 points against elites and
bosses). Bandages are for between rooms, or for a rule the player writes. After the last rule the hero uses his
best weapon skill.

| origin | the rules, in order |
|---|---|
| templar | on Death's Door: vial; torso < 35%: vial; head < 35%: vial; `riposte_stance` when an elite is present and no riposte is up; the same for a boss; `lunge` the weakest when rank 2 is held (6 rules: no rule sends the shield bash at an elite, see below) |
| hunter | the same three; `point_blank` at an elite; at a boss; `shoot` the caster when rank 2 is held; `shoot` any target ≤ 35% HP |
| occultist | on Death's Door: `rite_of_mending`, else vial; torso < 35%: the Rite, else a vial (the Rite is a scroll: three charges); head < 35%: vial; `ember_volley` (the tome: essence) against ≥ 2 enemies; against an elite; against a boss |
| gravedigger | the same three as the templar; `dig_in` when no guard is up against an elite; a boss; ≥ 2 enemies; `bury` the weakest in reach |

**Enemy AI**: a weighted choice among the skills usable now (not disabled, in place for `userRanks`, off
cooldown, `when` conditions seen from its side, a target in reach, would do something: heal only the hurt, raise
only with a corpse and room, at most 2 summons alive, no dread once its own measure of the hero or the fight's
stress budget is spent), announced as `intent` at the end of its own turn (first
ones in `createCombat`) and carried out on its next. After every turn, intents that became impossible are
re-announced, so the plates stay honest. A flurry (`random` scope) announces its hits in order
(`Intent.targets` may then name a target more than once) and lands them in that order.

## 8. Spells, items, flee

* **Scroll**: each cast spends a charge (+ `scrollCost`, a blood price for blood spells); at 0 the scroll
  crumbles (`itemConsumed: crumbled`, the slot is emptied). **Tome**: `tomeCost` (essence — HP under
  `blood_magic` — and a cooldown) and `tomeRequirements` on top.
* **Requirements** (`checkSpellRequirements`): attributes; `sight` (lost eyes or the `blind` status, unless
  `eldritch_sight` — which the Sight Beyond buff grants for its duration, lifting the permanent Blind penalty of
  an eyeless hero for exactly that long: `tally.heroBlind`); `freeHand` (a usable arm whose hand
  holds nothing; a two-hander fills both); `bothArms`; `catalyst` in a usable off hand; the stress window; `blood`
  (torso HP > the price); `corpse` on the field (never outside a fight).
* **Sealed slots** (contract-5): a prepared slot whose index is at or beyond the `scrollSlots` stat cannot be
  cast from, in or out of a fight, and the stat is read at that moment (a concussion taken mid-fight seals the
  slot at once; nothing is moved). Tactic rules skip a sealed copy and use another copy in an open slot if there
  is one; `castScroll` on a sealed slot is rejected with `requirements` (at the command, and again when its turn
  comes: `spellFailed` with `attribute`); `checkSpellRequirements(hero, spell, form, state?, slot?)` reports the
  seal as `attribute` — for that slot when `slot` is given, otherwise when every prepared copy of the spell in
  that form is sealed; `validateTactics` warns "its scroll slot is sealed"; `scrollSlotsNow(hero, state?)` is the
  number of open slots as the fight computes it.
* **Belt items**: only consumables usable in combat; a stack shrinks by one (`uses > 1`: counted in
  `ItemInstance.charges`); a lantern hanging on the belt is not an action. Run-level effects (feed, extract,
  gold…) do nothing in a fight; `coatWeapon` coats the main hand (the coating loses one fight at the end of each
  fight); `light` changes the fight's light.
* **Flee**: `clamp(fleeChance − 5 × (enemies − 1) + 10 × failed attempts, 5, 95)`, a third of that on one
  useless leg (R5); 0 where `canFlee` is false, both legs are useless or the hero has `berserker_heart`.
  Failure: the turn and +8 stress. Success ends the fight as `fled`: no XP, no loot (contract-6).
* **Rule flags the engine implements**: `iron_flesh` (never severed), `eldritch_sight` (sight requirements and the
  `blind` status ignored), `blood_magic` (every essence cost — tomes and rune skills — is paid in torso HP),
  `berserker_heart` (no `flee`, no `defend`: rules skip them, the flee command is rejected), `lantern_bearer`
  (the torch burns half as fast in a fight), `cannot_be_surprised`, `ignore_darkness_stress`,
  `crits_cause_hemorrhage` (the hero's crits open a heavy bleed), `extended_reach`. `ghoul_hunger`, `martyrdom`,
  `glass_cannon`, `grave_pact` work through their triggers and (conditional) modifiers.
* **Corpses**: a creature with `leavesCorpse` that is not gibbed leaves one; `consumeCorpse` uses one up
  (`corpse_explosion`, `bone_thrall`, the acolyte's `raise_dead`; a `consumeCorpse` that finds none stops the
  rest of its effect list). `ghoul_hunger` is the tree's `kill` trigger: it devours the corpse of what was just
  killed (and only that one) and heals 8% of max HP.
* **XP**: Σ `xp × XP_MULT × (1 + 0.3 × (level − 1))` of the slain × `xpGain` (also on a defeat; a flight pays nothing). Creatures
  summoned during a fight give neither XP nor loot.

**Descriptions for tooltips** (`describe.ts`, exported from sim/combat): `describeSpell(spellId, form, hero?)`
and `describeSkill(skillId, hero?)` return `{ name, summary, lines }`, each line `{ kind: 'effect' | 'target' |
'accuracy' | 'cost' | 'requirement', text, met? }` in reading order. Without a hero the amounts are formulas
("2–4 + 0.1× Intellect fire damage", "1.25× weapon pierce damage"); with one they are his numbers (attributes,
spell power or physical damage, the weapon that grants the skill) and every requirement and payable cost carries
`met`, judged as `checkSpellRequirements` does outside a fight — a sealed scroll slot included (`describeSpell`
takes the slot as an optional fourth argument). Costs are the ones really paid (torso HP under `blood_magic`),
ammunition is checked against the belt, a status that outlasts the fight says "until it is treated", and a
heal the hero gives himself is shown through his `healingReceived`.

## 9. Balance

Measured with `src/sim/combat/balance.ts` on the real stats, items and body code, heroes with
`defaultTactics(origin)`. `balance.test.ts` runs the reference table on every test run and fails on any miss of
the targets that is not on the documented list below; `pnpm sim:balance` (tools) checks the `balance-targets`
block with its own hero builder.

**Archetypes.** *Starter*: level 1, the origin's kit exactly as `createHero` packs it. *Challenger* (`l4`):
level 4 (three tree points on the first allocatable nodes), the same kit, belt refilled at the Apothecary
(templar +3 vials +2 bandages +2 fire bombs; hunter +3 vials +2 bandages +6 bullets; occultist +4 vials
+2 bandages; gravedigger +4 vials +2 bandages +2 fire bombs). *Veteran* (`veteran(origin, 'l8' | 'l12' | 'l16')`, the
recipe of the `l8` / `l12` / `l16` tiers of `sim:balance`): the challenger raised to level 8, 12 or 16 (the last for
the Drowned Abbey, ADR 0029), its points on seeded
non-keystone nodes, **the kit's own bases** re-rolled as ilvl-4 magic, ilvl-6 rare or ilvl-8 rare items; six differently
rolled heroes per cell, so one lucky ring does not decide it. *3 in a row*: three depth-1 fights without a rest
room, with `fieldCare` between them (a bandage on a light bleed or a part below half, a vial on Death's Door,
below 65% HP or with a part below 40%); the numbers are per fight.

**The targets** (#338). Intended progression: Ossuary depth 1 ≈ levels 1–4, depth 2 ≈ level 8, depth 3 ≈
level 12; the Crimson Cathedral one tier later at equal depth, so its third level is fought one tier
under-levelled by the level-12 hero; the Drowned Abbey (ADR 0029) one tier later again (12 / 16 / 20), measured with
a level-16 veteran (`l16`: the kit's bases as rare items of item level 8) whom its third level meets one tier
under-levelled. At the intended tier a standard fight is won 85–95%, an elite
60–75%, a boss 45–65%; one tier under-levelled 20 points less; every origin within 15 points of its cell's
mean; standard fights 8–20 actions, bosses ≤ 35; no cell never lost or never won.

### The first level in detail (2000 fights per cell)

| scenario | origin | win | fled | actions | in 8–20 | HP lost | stress | wounds | items | on Death's Door |
|---|---|---|---|---|---|---|---|---|---|---|
| ossuary L1 combat, fresh starter | templar | 100% | 0% | 9.2 | 52% | 18% | 3.4 | 0.13 | 0.12 | 0% |
| ossuary L1 combat, 3 in a row | templar | 98% | 0% | 9.9 | 52% | 18% | 3.6 | 0.17 | 0.22 | 2% |
| ossuary L1 elite, fresh starter | templar | 66% | 0% | 23.8 | 25% | 51% | 32.4 | 1.48 | 1.45 | 26% |
| bone_warden, level 4 + supplies | templar | 58% | 0% | 35.4 | 8% | 53% | 32.2 | 1.54 | 2.56 | 15% |
| bone_warden, level 2 + 3 vials, 3 bandages | templar | 43% | 0% | 36.1 | 6% | 54% | 38.3 | 1.72 | 2.75 | 17% |
| ossuary L1 combat, fresh starter | hunter | 100% | 0% | 9.1 | 52% | 18% | 3.7 | 0.31 | 0.20 | 0% |
| ossuary L1 combat, 3 in a row | hunter | 96% | 0% | 9.7 | 55% | 18% | 4.4 | 0.33 | 0.26 | 3% |
| ossuary L1 elite, fresh starter | hunter | 56% | 0% | 21.4 | 33% | 42% | 33.9 | 1.55 | 1.35 | 26% |
| bone_warden, level 4 + supplies | hunter | 59% | 0% | 29.0 | 28% | 39% | 27.8 | 1.37 | 1.68 | 6% |
| bone_warden, level 2 + 3 vials, 3 bandages | hunter | 46% | 0% | 30.7 | 22% | 42% | 30.3 | 1.46 | 1.90 | 6% |
| ossuary L1 combat, fresh starter | occultist | 100% | 0% | 9.0 | 47% | 17% | 4.4 | 0.32 | 0.08 | 0% |
| ossuary L1 combat, 3 in a row | occultist | 98% | 0% | 9.9 | 48% | 16% | 4.9 | 0.34 | 0.08 | 1% |
| ossuary L1 elite, fresh starter | occultist | 61% | 0% | 26.4 | 17% | 45% | 46.9 | 2.09 | 0.35 | 17% |
| bone_warden, level 4 + supplies | occultist | 53% | 0% | 31.3 | 18% | 42% | 37.2 | 1.88 | 0.60 | 3% |
| bone_warden, level 2 + 3 vials, 3 bandages | occultist | 42% | 0% | 33.3 | 12% | 47% | 46.8 | 2.11 | 0.93 | 9% |
| ossuary L1 combat, fresh starter | gravedigger | 100% | 0% | 10.1 | 66% | 10% | 3.2 | 0.22 | 0.08 | 0% |
| ossuary L1 combat, 3 in a row | gravedigger | 98% | 0% | 10.2 | 67% | 9% | 2.6 | 0.18 | 0.08 | 1% |
| ossuary L1 elite, fresh starter | gravedigger | 83% | 0% | 19.1 | 56% | 25% | 18.4 | 1.12 | 0.38 | 10% |
| bone_warden, level 4 + supplies | gravedigger | 73% | 0% | 28.3 | 29% | 23% | 13.9 | 0.75 | 0.57 | 2% |
| bone_warden, level 2 + 3 vials, 3 bandages | gravedigger | 57% | 0% | 31.2 | 20% | 28% | 17.9 | 1.06 | 0.73 | 3% |

* A fresh starter does not lose a standard fight; the third in a row is won 96–98%, at the cost of about a fifth
  of max HP, 3–5 stress and some of the belt per fight.
* The lone grave knight: 56–83%, mean 66% (the gravedigger keeps burying one-armed when the knight takes an arm,
  ADR 0024). The Bone Warden at level 4 with supplies: 53–73%, mean 61%; at level 2 with three vials and three
  bandages: 42–57%, mean 47%; at level 3, 53%. These single fights carry a thinner belt than a road brings: see
  "The first boss as a road reaches him" for the number he is tuned to (57% for a healthy level-3 arrival).
  Since ADR 0024 the Warden reads 4–6 points higher here than on the road: most of his long fights cost an arm,
  and a maimed hero now fights on.
* Standard fights run 9–10 actions (all sides), the elite 19–26, the first boss 28–36.
* ≈ 1200 simulated fights per second with events kept (one core, these long fights included).

### Every level at its intended tier

The reference run: `deepTable(TIER_FIGHTS)`, 240 fights per origin and cell, veterans (six rolls per origin);
win per origin, mean, mean actions.

| scenario | templar | hunter | occultist | gravedigger | mean | actions |
|---|---|---|---|---|---|---|
| ossuary L1 combat, starter | 100% | 100% | 100% | 100% | 100% | 9 |
| ossuary L1 elite, starter | 66% | 61% | 65% | 82% | 68% | 22 |
| ossuary L1 boss, l4 | 53% | 57% | 52% | 73% | 59% | 32 |
| ossuary L2 combat, l8 | 90% | 97% | 96% | 95% | 94% | 17 |
| ossuary L2 elite, l8 | 82% | 72% | 66% | 78% | 74% | 27 |
| ossuary L2 boss, l8 | 74% | 84% | 45% | 51% | 64% | 29 |
| ossuary L3 combat, l12 | 96% | 97% | 98% | 85% | 94% | 18 |
| ossuary L3 elite, l12 | 75% | 74% | 79% | 70% | 74% | 28 |
| ossuary L3 boss, l12 | 60% | 63% | 65% | 55% | 61% | 23 |
| crimson_cathedral L1 combat, l8 | 86% | 96% | 90% | 93% | 91% | 18 |
| crimson_cathedral L1 elite, l8 | 62% | 87% | 73% | 68% | 72% | 22 |
| crimson_cathedral L1 boss, l8 | 57% | 71% | 57% | 71% | 64% | 27 |
| crimson_cathedral L2 combat, l12 | 93% | 95% | 95% | 83% | 92% | 17 |
| crimson_cathedral L2 elite, l12 | 71% | 71% | 67% | 58% | 67% | 25 |
| crimson_cathedral L2 boss, l12 | 65% | 72% | 66% | 73% | 69% | 29 |
| crimson_cathedral L3 combat, l12 (one tier under) | 74% | 80% | 84% | 65% | 76% | 20 |
| crimson_cathedral L3 elite, l12 (one tier under) | 56% | 43% | 55% | 42% | 49% | 26 |
| crimson_cathedral L3 boss, l12 (one tier under) | 48% | 38% | 45% | 39% | 42% | 30 |
| drowned_abbey L1 combat, l12 | 93% | 95% | 92% | 87% | 92% | 17 |
| drowned_abbey L1 elite, l12 | 70% | 67% | 67% | 62% | 66% | 20 |
| drowned_abbey L1 boss, l12 | 57% | 60% | 60% | 54% | 58% | 28 |
| drowned_abbey L2 combat, l16 | 84% | 95% | 88% | 87% | 89% | 17 |
| drowned_abbey L2 elite, l16 | 69% | 75% | 75% | 65% | 71% | 20 |
| drowned_abbey L2 boss, l16 | 49% | 59% | 43% | 49% | 50% | 31 |
| drowned_abbey L3 combat, l16 (one tier under) | 67% | 81% | 78% | 57% | 71% | 19 |
| drowned_abbey L3 elite, l16 (one tier under) | 46% | 53% | 47% | 38% | 46% | 24 |
| drowned_abbey L3 boss, l16 (one tier under) | 28% | 42% | 27% | 32% | 32% | 34 |

### What misses the targets

`tierMisses()` checks the table above strictly (nothing rounded away) and `KNOWN_MISSES` in `balance.ts` pins the
result: a new miss fails the test, and so does a listed one that no longer misses.

| cell | what | measured | target |
|---|---|---|---|
| ossuary L1 combat, starter | templar never lost | 100% | no cell at 100% |
| ossuary L1 combat, starter | hunter never lost | 100% | no cell at 100% |
| ossuary L1 combat, starter | occultist never lost | 100% | no cell at 100% |
| ossuary L1 combat, starter | gravedigger never lost | 100% | no cell at 100% |
| ossuary L1 combat, starter | mean | 100% | 85–95% |
| ossuary L2 boss, l8 | hunter | 84% | 49–79% (mean ± 15) |
| ossuary L2 boss, l8 | occultist | 45% | 49–79% (mean ± 15) |
| crimson_cathedral L2 boss, l12 | mean | 69% | 45–65% |
| crimson_cathedral L3 combat, l12 (one tier under) | mean | 76% | 65–75% |

* **The fresh standard fight of the first level is never lost** (five entries: the mean and every origin at
  100%; the occultist joined with ADR 0024, who now kicks on when the dagger arm goes). WAIVED by the coordinator (#801): a healthy new hero should not die in room one, so this cell may read
  97–100%; "no cell at 100%" applies from the third fight of a run on, where attrition shows (96–98% as the third
  in a row, asserted below 99.5% for every origin in `balance.test.ts`).
* **The Rat Mother and the level-8 hunter**: she lies behind her litter and he shoots over it; at speed 128 he
  gives her and her brood two turns for the three the others give them. Neither her damage (24 → 28: his number
  did not move) nor her brood's pace (a litter every 8 turns instead of 6: 82%) nor more HP (118: the templar
  lost 14 points, he 5) brings him in without taking the others out. He is the answer to this boss, a point or
  two past the ±15; pinned. Since ADR 0024 the occultist is the other end of the same cell: at the edge before
  (48% against 48–78), 45% with the boss tier's damage raised (1.55 → 1.6).
* **The Bleeding Saint at level 12** (ADR 0024): 63% → 69% (band 45–65). She is the boss a maimed hero gains most
  against (her embrace takes arms, and kicking on finishes her); the boss tier's knob is set for the Warden's
  arrivals, not for her. Her own numbers are the next tuning step.
* **The Cathedral's third level** is fought one tier under-levelled by the best hero the yardstick has; its
  rooms read 76% (band 65–75: +1.5 with ADR 0024, standard tiers were not compensated) and no longer run over
  20 actions. The occultist and the gravedigger at the Bride, listed here until pass 3, are inside (the shovel
  scales and the Bride burns less readily, see below): 48 / 38 / 45 / 39.
* By tools' own yardstick (`sim:balance`, six hero sets per origin and tier with other tree picks and gear
  rolls) the same cells read within a few points: every mean in band except the Cathedral's second-level elites
  at 59% (target 60–75; 68% here) and the third-level rooms at 20.9 actions. In its hero sets the level-12
  gravedigger was the low origin throughout before pass 3 (28–49% where the others stood at 44–76%); with the
  shovel scaling he reads 48–84% (the others 46–96%).

Everything else is inside: every mean, every action count and every origin of the other intended-tier cells
(standard 9–20 actions, bosses 23–32), the first room apart.

**After ADR 0024** `pnpm sim:balance --fights 200` reads 0 errors and 1 warning (the under-levelled Cathedral
rooms at 20+ actions); the Cathedral's second-level elites are inside at 62%. Intended-tier means: Ossuary L1
elite 65%, L1 boss (l4) 58%, L2 93 / 68 / 61%, L3 93 / 68 / 52%; Cathedral L1 89 / 67 / 62%, L2 87 / 62 / 63%,
L3 (one tier under) elite 48%, boss 40% (combat / elite / boss). The table below is pass 3's.

### The same cells by `pnpm sim:balance` (200 fights per origin and cell)

| level, kind @ tier | before: mean (templar / hunter / occultist / gravedigger), actions | after: mean (templar / hunter / occultist / gravedigger), actions |
|---|---|---|
| ossuary L1 combat @ starter | **100%** (100 / 100 / 100 / 100), 9 | **100%** (100 / 100 / 100 / 99), 10 |
| ossuary L1 elite @ starter | **69%** (74 / 72 / 61 / 69), 20 | **65%** (70 / 55 / 61 / 73), 24 |
| ossuary L1 boss @ l4 | **54%** (52 / 70 / 55 / 40), 31 | **55%** (56 / 48 / 49 / 65), 32 |
| ossuary L2 combat @ l8 | **95%** (92 / 97 / 100 / 91), 16 | **93%** (91 / 96 / 95 / 91), 18 |
| ossuary L2 elite @ l8 | **45%** (41 / 71 / 42 / 25), 37 | **70%** (68 / 68 / 82 / 62), 29 |
| ossuary L2 boss @ l8 | **1%** (1 / 2 / 0 / 0), 40 | **58%** (60 / 78 / 52 / 44), 30 |
| ossuary L3 combat @ l12 | **88%** (97 / 95 / 98 / 63), 25 | **92%** (91 / 96 / 96 / 84), 18 |
| ossuary L3 elite @ l12 | **20%** (25 / 37 / 19 / 2), 44 | **66%** (64 / 75 / 71 / 56), 30 |
| ossuary L3 boss @ l12 | **0%** (0 / 0 / 0 / 0), 34 | **54%** (48 / 60 / 62 / 48), 24 |
| crimson_cathedral L1 combat @ l8 | **99%** (99 / 100 / 100 / 100), 7 | **89%** (90 / 91 / 89 / 87), 18 |
| crimson_cathedral L1 elite @ l8 | **86%** (88 / 99 / 100 / 59), 14 | **69%** (61 / 87 / 69 / 62), 23 |
| crimson_cathedral L1 boss @ l8 | **39%** (39 / 68 / 43 / 8), 33 | **56%** (46 / 58 / 62 / 57), 29 |
| crimson_cathedral L2 combat @ l12 | **98%** (100 / 98 / 100 / 95), 12 | **86%** (85 / 93 / 93 / 72), 19 |
| crimson_cathedral L2 elite @ l12 | **57%** (80 / 77 / 69 / 3), 27 | **59%** (63 / 68 / 56 / 48), 27 |
| crimson_cathedral L2 boss @ l12 | **1%** (0 / 3 / 0 / 0), 48 | **57%** (52 / 67 / 54 / 56), 31 |
| crimson_cathedral L3 combat @ l12 (one tier under) | **75%** (88 / 78 / 93 / 41), 25 | **71%** (66 / 79 / 82 / 56), 21 |
| crimson_cathedral L3 elite @ l12 (one tier under) | **14%** (27 / 20 / 10 / 0), 32 | **46%** (46 / 52 / 51 / 34), 27 |
| crimson_cathedral L3 boss @ l12 (one tier under) | **0%** (0 / 0 / 0 / 0), 32 | **35%** (30 / 29 / 46 / 34), 31 |

"Before" is main at the start of pass 2 (`2d76d30`, before the leg ruling and the occultist's tome; one hero per
origin and tier then), "after" this tip with the yardstick main has now (several hero sets per tier). The block
below holds the strict targets (and the waived first room at 97–100%), so `sim:balance` warns on what it
measures outside them.

**Known open cells of `sim:balance`** (0 errors, 1 warning at 200 fights per origin and cell, after ADR 0024):

| cell | reads | target | what it is |
|---|---|---|---|
| l12 crimson_cathedral d3 combat | 20.2 actions (win 74%) | 8–20 (one tier under) | the under-levelled row; 20.0 actions and 76% in the reference run, its mean pinned in `KNOWN_MISSES` |
| starter / l4 crimson_cathedral d1 elite | the templar lowest | not an intended tier | a matchup, traced below |

The Cathedral's second-level elites (59% before ADR 0024) read 62%.
Pass 3 took this list from six warnings to two: the level-12 hunter and the gravedigger no longer stand 30
points apart at the later bosses.

**The low-level templar against the executioner** (200 fights traced, level-4 challenger, light 80; coordinator
#917). He won 11%, the gravedigger 46%, the occultist 48%. Per fight he took 14 turns: 6.2 of them healing (vial
on a torso below 35%: 2.7; bandage and vial on Death's Door: 3.5), 2.1 on the stance, 2.0 on the shield bash,
and 3.5 on a sword blow. The executioner landed 195 damage, 116 of it on the torso (46 HP): each of his rounds
costs about what a vial gives back, so the rules kept him alive and idle until the belt was empty. He dealt 55
of the 155 HP he had to: 23 through the riposte (2.6 answers), 32 with everything else; the bash did 5.8 and
stunned once in five. No rule misfired, nothing ignores his guard, and his limbs went about as the others' did
(a leg in 97% of his fights, 81% and 93% of theirs; the weapon arm in 67%, 46% and 63%). What was wrong was one default rule: "bash the elite that is not
stunned" spends a turn in three on the weakest thing he can do. Without it he wins 24% at level 4 (starter 15%)
and 71% at level 8, and nothing changes against the grave knight or the Warden; the rule is gone from the
default list. The rest is the matchup, at a level the room is not meant for: without the riposte rules he wins
3%.


### The Drowned Abbey (ADR 0029)

The third dungeon, tuned to the Cathedral's shape one tier higher: its first level at level 12, its second at level
16, its third at level 16 one tier under (targets 20 points lower). Both yardsticks; `sim:balance` at 200 fights per
origin and cell:

| level, kind @ tier | reference (`deepTable`): mean (templar / hunter / occultist / gravedigger), actions | `sim:balance`: mean (origin range), actions | band |
|---|---|---|---|
| drowned_abbey L1 combat @ l12 | **92%** (93 / 95 / 92 / 87), 17 | **90%** (86–95), 18 | 85–95%, 8–20 |
| drowned_abbey L1 elite @ l12 | **66%** (70 / 67 / 67 / 62), 20 | **65%** (60–70), 20 | 60–75% |
| drowned_abbey L1 boss @ l12 | **58%** (57 / 60 / 60 / 54), 28 | **53%** (48–64), 28 | 45–65%, ≤ 35 |
| drowned_abbey L2 combat @ l16 | **89%** (84 / 95 / 88 / 87), 17 | **88%** (84–96), 17 | 85–95%, 8–20 |
| drowned_abbey L2 elite @ l16 | **71%** (69 / 75 / 75 / 65), 20 | **70%** (64–76), 20 | 60–75% |
| drowned_abbey L2 boss @ l16 | **50%** (49 / 59 / 43 / 49), 31 | **52%** (40–68), 31 | 45–65%, ≤ 35 |
| drowned_abbey L3 combat @ l16 (one tier under) | **71%** (67 / 81 / 78 / 57), 19 | **72%** (62–84), 19 | 65–75%, 8–20 |
| drowned_abbey L3 elite @ l16 (one tier under) | **46%** (46 / 53 / 47 / 38), 24 | **49%** (46–55), 23 | 40–55% |
| drowned_abbey L3 boss @ l16 (one tier under) | **32%** (28 / 42 / 27 / 32), 34 | **33%** (24–46), 34 | 25–45%, ≤ 35 |

Every cell is inside its band with every origin within 15 points of the mean: no entry was added to
`KNOWN_MISSES`, and `sim:balance` reads 0 errors and the one warning it read before (the Cathedral's under-levelled
rooms at 20+ actions). The Ossuary's and the Cathedral's cells did not move: the reference rows are measured on
their own seeded streams (the abbey's rows are appended to `TIER_ROWS`), and `sim:balance` fights what was added
after the MVP — the abbey, the `l16` tier — in a second pass, so the 90 rows and 360 cells of the older matrix keep
their fight seeds and are identical bit for bit.

How it was brought there (each step measured, 240–300 fights per origin):

* **Depth grows gently.** Four levels and two item levels on kit bases move the yardstick's hero less than a level
  of the abbey can be allowed to: the level-16 veteran is 5 points ahead of the level-12 one in the first level's
  rooms (96 / 91 %), 14 against the eel, 20 against the Abbess. With the first attempt (+30 % damage a level, a
  fourth body from the second level, an escort for the eel) the second level read 54 / 36 / 56 % and the third
  17 / 7 / 22 %. Now: three bodies in every standard room of levels 1–3 (a fourth body costs about 40 points and
  five more actions; four stand from level 4), +27 % damage a level, no HP.
* **One body, one weight.** The first rooms ranged from 100 % in seven actions (two monks) to 59 % for the
  gravedigger (three fishmen). The monk hits harder now (8–11, 34 HP), the fishman is a little slower and thinner
  (speed 110, 24 HP, a weaker net), and no room of the first level has two bodies: the six tables read 83–92 %.
* **The eel horror.** Its self-healing bite was worth 13 points and all of them against slow heroes: removed. A bite
  that takes limbs takes a two-hander first: it is aimed at the trunk (`calledShot` torso ×3: the gravedigger +11,
  the others +1 to +5). A slow, heavy eel (speed 84, +35 % damage) suits a hero who digs in better than a quick one
  (his gap to the mean −14 → −7). Slime that closes cuts (bleed 90) and a wet hide (fire 20) take the hunter and
  the occultist from the top of the cell to its middle: 70 / 67 / 67 / 62. Alone on the first two levels; any
  escort costs about 25 points, so the third level mixes a lone eel with an eel and a fishman.
* **A wet hide** (fire 25 on the three of the rank and file) is what brought the occultist's Volley in: the
  third-level rooms read 65 / 83 / 88 / 59 without it.
* **The Abbess** does not scale with level (`scaling` 0 / 0): her phases are the growth (`minLevel`). The second
  phase costs the level-16 hero about 15 points against the first level's fight, the third about 17 more.
* **The gravedigger** is the low origin throughout at level 16 (one shovel base for life, see "Open balance
  questions"): −14 in the under-levelled third-level rooms is the thinnest margin of the nine cells. He does best
  against monks (undead: `bury` makes them falter) and worst against fishmen, so the third level's tables lean on
  monks.
* **Flooded rooms** (sim-world, `DungeonDef.flood`: speed −6 % more, dodge −6 for the fight) are not in these cells:
  a flooded standard room at tier reads 87 % (93 dry), a flooded elite room 57 % (66), the under-levelled third level
  58 % (71) and 36 % (46). The first numbers tried (−10 %, −8) cost twice that.

### What pass 2 changed

Rules (engine):

* **Quick actions**: a `gauge` effect a combatant puts on itself during its own turn is what remains in its
  gauge when the turn ends (`Fight.tempo`). `dig_in` and `riposte_stance` give +500: a stance costs half a turn.
* **R5, the dark loses patience** (rulings #709, #939; `ESCALATION_START` 10 / 13 / 15 for a standard, elite
  or boss fight, `ESCALATION_STEP` 0.25, `ESCALATION_DOOR_STEP` 10): from that own turn of the hero every packet
  of HP damage, from either side, ticks included, is raised by 25% per hero turn since (+25%, +50%…); creatures
  no longer heal, their running `regen` ends (`statusExpired`) and none takes hold on them afterwards
  (`statusResisted`); a hero at Death's Door refuses a deathblow 10 points less often per step. What the hero
  does for himself still works: vials, spells, his own `regen`. The kind of a fight is the highest tier among
  the enemies it began with (`fightKind`). The log says so once; `escalation(state)` is the read for the HUD
  (`startsAtTurn` now depends on the fight). A fight that can be neither won nor lost ends. See "Fight length
  and the stress budget" below for how the starts were chosen.
* **Flight on one leg** (R5): one useless leg leaves a third of the flee chance; two leave none.
* **One enemy frightens only so much** (`STRESS_CAP_PER_ENEMY` 15 / 25 / 40 / 60 by tier, counted per combatant
  in `tally.stressBy`): a grave knight alone can no longer take a mind from 30 to 177. The measure is the stress
  that lands, after the hero's resistance (a vulnerable mind fills it sooner, never past it) and before what the
  landing sets off (a virtue's relief or a heart attack's reset do not refund it).
* **One fight frightens only so much** (ruling #939; `FIGHT_STRESS_BUDGET` 60 / 80 / 100 for a standard, elite
  or boss fight, counted in `tally.stressTotal` the same way): every source draws on it, the enemies' dread,
  wounds, Death's Door, the dark and an affliction's gnawing alike. 200 is a heart attack, so a hero dies of
  fear only if he walked in already frayed. A creature does not spend a turn on dread that can no longer land.
  The `stress` event carries `reason: 'deathsDoor'` for the shock of the Door and `actor` when someone did it
  (contract-11).
* **A blow that lands does at least 1**, through any armour and a raised guard (the guard's rounding could eat
  the last point).
* **One riposte per attack**: a flurry that lands three times on a bearer of `riposte` is answered once (the
  Choir's three bites fed the templar three counters a turn).
* **Where a summon stands**: a swarm goes to the front rank (nothing that bites hides behind whoever bred it),
  a fighter steps in front of the casters, anything else joins at the back; everyone who makes room gets a
  `move` event before the `summon`. The Rat Mother's fight starts with her brood in front.
* A hero who dies is refreshed like a living one (his body never holds more HP in a part than his max allows).
* Events for everything a plate shows (ui-battle): `statusExpired.severity` for bleeds, an `essence` event when
  a recompute clamps essence, `partDamaged` when a part's maximum moves or a phase heals a part.
* Sealed scroll slots (§8).

Heroes (`src/data/skills`):

* **Default rules** (ruling #709): at most 8 per origin, naming only what the kit carries (a fresh hero's list
  has no warning and no "waits until"); healing is keyed to Death's Door and to the **head and torso below 35%**
  of their own maximum (`VITAL_PCT`), never to the total; the occultist's Volley is the tome, paid in essence.
* **Gravedigger**: `dig_in` is a quick two-turn stance (guard 70%, regen 7, cooldown 3) and the default rules
  use it against elites, bosses and crowds; `bury` reaches rank 2 (a long haft), hits for 1.4× weapon with 20%
  armour pierce, **marks** its target for 3 turns (+25% damage from everything: the second blow is the heavy
  one) and knocks 250 off its gauge; the dead falter on top (4–6). The ×1.45 against undead is gone: the shovel
  is no longer only good against the dead.
* **Templar**: `riposte_stance` is quick and answers at 100% of the basic attack (was 75%); `slash` 1.1×,
  `lunge` 1.25×.
* **Hunter**: `point_blank` 1.4× (was 1.7×). Pass 3 tried 1.35× against the level-8 hunter's lead over a lone
  executioner: it took as much from the starter, who is the low origin; the executioner got 5 HP instead.
* **The shovel scales** (pass 3): `bury` deals 0.8× weapon + 0.4 per point of Vitality (was 1.4× weapon). At
  the starter's 12 Vitality that is what it was; at 18 it is about a fifth more. The gravedigger has one shovel
  base for life and no physical damage near his start of the tree, so at level 12 he read 15–17 points under
  the others in the Cathedral; with this he is inside ±15 in every cell.
* **No bandage in a fight** (pass 3): the "Death's Door → bandage" rule is gone from every default list.
* By ruling #502 (sim-character's data): a mangled leg costs 25% speed (was 50%), a severed one 35%; the
  occultist's kit holds a tome of Ember Volley instead of the scroll.

Enemies (`src/data/enemies`, `tuning.ts`):

* Tier multipliers: damage 1.15 / 1.25 / 1.45 / 1.55 (minion / normal / elite / boss; were 1.1 / 1.2 / 1.3 /
  1.45), elite HP ×1.25. Level scaling: +2% HP and +26% damage per level for the Ossuary's rank and file, +0% /
  +34% in the Cathedral, +3% / +18% for the grave knight and the mimic, +2% / +7% for the executioner, +10% /
  +10% for bosses (were 18 / 12 and 22 / 14): depth makes fights sharper, not longer.
* The Cathedral's rank and file: +25% HP, +20% damage (it is the second dungeon); its first-level rooms hold
  three bodies; the executioner 129 HP, faster and surer, nearly flat with depth (+2% HP, +7% damage per
  level: his company does the scaling), and his chop goes for legs (it took arms, and with them every
  two-hander).
* Bosses, each shorter and sharper: Bone Warden 116 HP, +14% damage (pass 3: was 112 and +12%, see "The first boss as a road reaches him"); Rat Mother 106 (was 210), +24%, slower
  brood; Choir of Teeth 94 (was 290); Vicar 132, +10%; Bleeding Saint 80 (was 200), +68%, 45 fire resist,
  embraces more and heals less, her pilgrims and the Bride's grooms leave after 4 turns; Red Bride 118 (was
  250), +36%, fire weakness 8 (was 20: the Volley carried the occultist 15 points above the rest), alone at the start (her groom at depth-3 numbers was the fight); heals, stress cries and stacked
  heavy bleeds of the later four cut.
* Groups: three or four bodies in the second- and third-level rooms; the knight's retinue three; third-level
  elite groups lost a body (the Cathedral's tribunal is the executioner and a vampire thrall: with a priest
  behind him the hunter, who shoots priests, and the templar, who cannot reach them, stood 40 points apart);
  the twin elites wait below the third level.

### Fight length and the stress budget (pass 3, ruling #939)

Measured over the reference rows (150 fights per origin and cell, 10 800 fights, heroes walking in at 0 stress).

| kind | hero turns p50 / p75 / p90 / p95, before | after | all actions p50 / p90 / p95, before | after | fights that escalate |
|---|---|---|---|---|---|
| standard | 6 / 8 / 11 / 13 | 5 / 8 / 10 / 12 | 14 / 36 / 48 | 14 / 33 / 41 | 19% |
| elite | 12 / 16 / 21 / 23 | 12 / 15 / 17 / 19 | 27 / 48 / 54 | 26 / 41 / 45 | 56% |
| boss | 14 / 19 / 22 / 25 | 14 / 17 / 19 / 20 | 31 / 52 / 57 | 29 / 44 / 47 | 54% |

* **The start.** With one start at the hero's 20th turn, a tenth of elite and boss fights ran past 21–22 hero
  turns (48–52 actions of all sides) with nothing changing on the way. The asked rule, "the earliest hero turn
  that at most 10% of intended-tier boss fights reach", gives the 22nd turn: later than the 20 it was to
  replace, because bosses are tuned to take 14 hero turns at the median. So the starts are set at the MEDIAN of
  each kind (the turn after which half of the intended-tier fights are already over): 13 for elites, 15 for
  bosses, and the 90th percentile for standard rooms (10), which are short unless something is wrong. The ramp
  (+25% a turn, and 10 points off the deathblow refusal a turn) decides what is left within about five hero
  turns: p95 is start + 5 or 6.
* **What a duel looks like.** Against a lone elite the 13th hero turn is displayed turn ~26; the fight is over
  by displayed turn ~38 in 95% of cases (was ~46). "Decided by displayed turn 30" would need a start at the
  hero's 9th or 10th turn, which is before the median elite fight ends: it would be a timer on every fight
  rather than an end to the stalled ones, and it costs the slow origins 10+ points. Not done.
* **Who pays.** Escalation favours whoever kills fast. The hero keeps his own `regen` now (it ended with the
  creatures' before: that hit only the gravedigger's `dig_in`), and the win rates of the table above include all
  of it.

| stress a fight adds | p50 / p90 / p95 / max, before | after | by source per fight, before | after |
|---|---|---|---|---|
| standard | 17 / 79 / 129 / 227 | 16 / 60 / 60 / 60 | wound + Death's Door 12.2, dread 12.1, crit 3.3, horror 1.5 | dread 11.0, wound 4.2, crit 2.8, Death's Door 2.2, horror 1.5 |
| elite | 51 / 181 / 193 / 248 | 51 / 80 / 80 / 80 | wound + Death's Door 46.7, dread 17.3, horror 5.4, crit 4.8, affliction 1.6 | wound 14.7, dread 14.5, Death's Door 12.6, horror 5.4, crit 3.8 |
| boss | 72 / 181 / 194 / 240 | 71 / 100 / 100 / 100 | wound + Death's Door 46.5, dread 22.5, horror 11.9, crit 6.4, affliction 1.8 | dread 19.7, Death's Door 17.3, wound 13.4, horror 11.9, crit 5.3 |

Before, the per-enemy cap held what it was meant to (dread 17 of an elite's 40), and the rest came from what was
not capped: a ruined limb and each entry to Death's Door, which a long losing fight repeats. That is the 20 → 192
of the playtest. 448 of the 10 800 fights gave a heart attack to a hero who had walked in calm; now none can:
the budget is below 100 in a standard or elite fight (no resolve test from a calm mind either) and at 100 for a
boss.

### The first boss as a road reaches him (ruling #1093)

The Warden is tuned on arrivals, not on the reference table: sim-world's `measureExpeditions` (640 first
expeditions, its bot, its shops and rooms) records the level and health of every hero who opens the boss door.

| Bone Warden | main before pass 3 | pass 3 rules, Warden unchanged | pass 3, Warden 116 HP and +14% | ADR 0024: improvised attacks, boss tier ×1.6 |
|---|---|---|---|---|
| level-3 arrivals at ≥ 90% HP, default bot | 60% | 60% (194 of 321) | **57%** (182 of 321) | **57%** (182 of 318) |
| the same, fight-avoiding bot | – | 59% (185 of 314) | 54% (168 of 314) | – |
| level-2 arrivals (about one in eight) | – | 44% | 44% (19 of 43) | 47% (20 of 43) |
| first expedition: survive / reach / kill | 70 / 58 / 33 | 71 / 58 / 34 | 69 / 58 / 32 | 70 / 58 / 32 |
| veteran: survive / reach / kill, extract from depth 2 | 65 / 73 / 51, 16% | 63 / 73 / 51, 14% | 60 / 73 / 47, 14% | 62 / 73 / 49, 15% |

The target is 55–58% for a healthy level-3 arrival. Pass 3 by itself left him where he was (the stress budget
and the lists without a bandage rule give back what the earlier escalation takes); four HP and two points of
damage bring him into the band. `sim:expeditions` reads 0 out of band and no edge on this tip (640 per tier).
With ADR 0024 the boss tier's damage was set on this row: ×1.65 put healthy level-3 arrivals at 56%, ×1.7 at 49%
(first expedition killing him 27%), ×1.6 at 57%. `sim:expeditions` reads 0 out of band; one edge, the veteran's
healthy-standard death share at 27% (95% interval 22–33%, band ≤ 25%; 22% before).

**The limb cliff** (ADR 0024; `limbCliffTable`, printed by `LIMBS=600 pnpm vitest run
src/sim/combat/limbs.bench.test.ts`, asserted loosely in `balance.test.ts`; a level-3 hero with three vials and
three bandages, 600 fights per origin, templar / hunter / occultist / gravedigger):

| he arrives | wins before ADR 0024 | mean | wins after | mean |
|---|---|---|---|---|
| whole | 44 / 50 / 40 / 55 | 47% | 53 / 53 / 46 / 60 | 53% |
| with the right leg mangled | 25 / 14 / 14 / 15 | 17% | 31 / 17 / 12 / 17 | 19% |
| with the weapon arm mangled | 0 / 35 / 19 / 0 | 14% | 13 / 44 / 27 / 7 | 23% |

One ruined leg costs thirty points: at −25% speed the Warden takes four turns for the hero's three. A ruined
weapon arm used to end the templar's and the gravedigger's fight before it started (their skills need the sword
and the shovel: they punched for 5–7). Now the templar clubs, butts, kicks and charges at his Strength and keeps
his shield bash; the gravedigger swings the shovel one-armed (×0.75, no `dig_in`) and wins 7%. His fight is the
planted shovel, and letting him dig in one-armed moved his whole-hero cells 15–20 points (he loses an arm in most
long fights) for 6 points here, so it was not done. The hunter loses least: the pistol is in his other hand and
his cleaver's bleeds mean nothing to a boss of bones. The whole hero gains six points because most of his long
fights cost the arm; on the road (above) the boss tier's damage takes that back. This is the state a player who
lost a limb in room five reaches him in; the rest prompt and the gate warning say what would mend it (sim-world,
#1059).

### Why heroes died (the finding behind ruling #502)

1100 deaths over 6-fight gauntlets on the first level: heroes reached Death's Door at 18% of total HP and died
at 16%; the Door opened through the head in a fifth of the cases, and a rule that raised the deathblow resist
of a mostly whole body changed nothing. What killed was **limbs**: a limb holds 13% of max HP, two ordinary hits
mangle it; at death 62–82% of heroes had lost the weapon arm, a third to a half had entered the fatal fight
with a leg gone, and a fight entered with the weapon arm gone was won 44–68% instead of ~95%. Halving the speed
penalty of a ruined leg alone moved the Warden from 46% to 61% for a level-2 hero. Default rules that spend a
turn and a bandage to save a limb at 35% or 50% HP made every cell worse.

**Tactics matter** (1500 fights each):

| hero, fight | tactics | win |
|---|---|---|
| templar (challenger) vs Bone Warden | default (riposte stance against bosses) | 64% |
| | default without the `riposte_stance` rules | 31% |
| | no rules at all (fallback only, never drinks) | 24% |
| | + "`brace` whenever no guard is up" | 38% |
| | healing keyed to total HP < 35% instead of head / torso | 62% |
| gravedigger (challenger) vs Bone Warden | default (digs in) | 68% |
| | without the `dig_in` rules | 46% |
| gravedigger (starter) vs grave knight | default / without `dig_in` | 78% / 60% |
| occultist (starter), L1 standard | default (casts) | 100%, 9 actions, −17% HP |
| | dagger only | 80%, 19 actions, −35% HP |
| occultist (starter) vs grave knight | default / dagger only | 68% / 6% |

**Builds matter**:

| hero, fight | build | win |
|---|---|---|
| templar (starter) vs grave knight | kit | 71% |
| | without mail, helm and shield | 49% |
| hunter (starter) vs grave knight | 12 bullets on the belt | 60% |
| | no bullets | 7% |
| gravedigger vs Bone Warden | level 4 + supplies | 70% |
| | level 1 kit | 58% |
| templar (starter), L1 standard | light 100 | 100%, −18% HP, 3.4 stress |
| | light 0 (pitch black) | 86%, −29% HP, 24.1 stress |
| templar (challenger), standard rooms | Ossuary level 1 / 2 / 3 | 100% / 65% / 38% |

The strict targets for `pnpm sim:balance` (out-of-band cells are its warnings; `--strict` fails on them):

```balance-targets
[
  {"tier": "starter", "dungeon": "ossuary", "depth": 1, "kind": "combat", "win": [0.97, 1], "turns": [8, 20], "note": "waiver #801: a fresh starter's first standard room may read 97-100%; the 85-95% of #338 applies from the third fight of a run"},
  {"tier": "starter", "dungeon": "ossuary", "depth": 1, "kind": "elite", "win": [0.6, 0.75], "note": "#338 target at the intended tier"},
  {"tier": "l4", "dungeon": "ossuary", "depth": 1, "kind": "boss", "win": [0.45, 0.65], "turns": [8, 35], "note": "#338 target at the intended tier"},
  {"tier": "l8", "dungeon": "ossuary", "depth": 2, "kind": "combat", "win": [0.85, 0.95], "turns": [8, 20], "note": "#338 target at the intended tier"},
  {"tier": "l8", "dungeon": "ossuary", "depth": 2, "kind": "elite", "win": [0.6, 0.75], "note": "#338 target at the intended tier"},
  {"tier": "l8", "dungeon": "ossuary", "depth": 2, "kind": "boss", "win": [0.45, 0.65], "turns": [8, 35], "note": "#338 target at the intended tier"},
  {"tier": "l12", "dungeon": "ossuary", "depth": 3, "kind": "combat", "win": [0.85, 0.95], "turns": [8, 20], "note": "#338 target at the intended tier"},
  {"tier": "l12", "dungeon": "ossuary", "depth": 3, "kind": "elite", "win": [0.6, 0.75], "note": "#338 target at the intended tier"},
  {"tier": "l12", "dungeon": "ossuary", "depth": 3, "kind": "boss", "win": [0.45, 0.65], "turns": [8, 35], "note": "#338 target at the intended tier"},
  {"tier": "l8", "dungeon": "crimson_cathedral", "depth": 1, "kind": "combat", "win": [0.85, 0.95], "turns": [8, 20], "note": "#338 target at the intended tier"},
  {"tier": "l8", "dungeon": "crimson_cathedral", "depth": 1, "kind": "elite", "win": [0.6, 0.75], "note": "#338 target at the intended tier"},
  {"tier": "l8", "dungeon": "crimson_cathedral", "depth": 1, "kind": "boss", "win": [0.45, 0.65], "turns": [8, 35], "note": "#338 target at the intended tier"},
  {"tier": "l12", "dungeon": "crimson_cathedral", "depth": 2, "kind": "combat", "win": [0.85, 0.95], "turns": [8, 20], "note": "#338 target at the intended tier"},
  {"tier": "l12", "dungeon": "crimson_cathedral", "depth": 2, "kind": "elite", "win": [0.6, 0.75], "note": "#338 target at the intended tier"},
  {"tier": "l12", "dungeon": "crimson_cathedral", "depth": 2, "kind": "boss", "win": [0.45, 0.65], "turns": [8, 35], "note": "#338 target at the intended tier"},
  {"tier": "l12", "dungeon": "crimson_cathedral", "depth": 3, "kind": "combat", "win": [0.65, 0.75], "turns": [8, 20], "note": "one tier under-levelled: 20 points below the #338 target"},
  {"tier": "l12", "dungeon": "crimson_cathedral", "depth": 3, "kind": "elite", "win": [0.4, 0.55], "note": "one tier under-levelled: 20 points below the #338 target"},
  {"tier": "l12", "dungeon": "crimson_cathedral", "depth": 3, "kind": "boss", "win": [0.25, 0.45], "turns": [8, 35], "note": "one tier under-levelled: 20 points below the #338 target"},
  {"tier": "l12", "dungeon": "drowned_abbey", "depth": 1, "kind": "combat", "win": [0.85, 0.95], "turns": [8, 20], "note": "#338 target at the intended tier (ADR 0029)"},
  {"tier": "l12", "dungeon": "drowned_abbey", "depth": 1, "kind": "elite", "win": [0.6, 0.75], "note": "#338 target at the intended tier (ADR 0029)"},
  {"tier": "l12", "dungeon": "drowned_abbey", "depth": 1, "kind": "boss", "win": [0.45, 0.65], "turns": [8, 35], "note": "#338 target at the intended tier (ADR 0029)"},
  {"tier": "l16", "dungeon": "drowned_abbey", "depth": 2, "kind": "combat", "win": [0.85, 0.95], "turns": [8, 20], "note": "#338 target at the intended tier (ADR 0029)"},
  {"tier": "l16", "dungeon": "drowned_abbey", "depth": 2, "kind": "elite", "win": [0.6, 0.75], "note": "#338 target at the intended tier (ADR 0029)"},
  {"tier": "l16", "dungeon": "drowned_abbey", "depth": 2, "kind": "boss", "win": [0.45, 0.65], "turns": [8, 35], "note": "#338 target at the intended tier (ADR 0029)"},
  {"tier": "l16", "dungeon": "drowned_abbey", "depth": 3, "kind": "combat", "win": [0.65, 0.75], "turns": [8, 20], "note": "one tier under-levelled: 20 points below the #338 target (ADR 0029)"},
  {"tier": "l16", "dungeon": "drowned_abbey", "depth": 3, "kind": "elite", "win": [0.4, 0.55], "note": "one tier under-levelled: 20 points below the #338 target (ADR 0029)"},
  {"tier": "l16", "dungeon": "drowned_abbey", "depth": 3, "kind": "boss", "win": [0.25, 0.45], "turns": [8, 35], "note": "one tier under-levelled: 20 points below the #338 target (ADR 0029)"}
]
```

### Experience (ruling #801)

`XP_MULT` 4: a creature is worth four times its `EnemyDef.xp` (+30% per level beyond the first, then the hero's
`xpGain`). A road through the Ossuary's first level holds about three standard fights (1–8; elites can be walked
around) of ≈ 25 base XP each, so a new hero reaches level 3 (323 XP) by the boss room, and the Bone Warden
(150 base) makes level 4. sim-world's rooms pay XP besides (14 × depth for a resolved curio, trap, event,
shrine or used rest), so a careful road arrives at level 3 too. A fight that ends in flight pays
nothing (contract-6): no `xp` event, `CombatResult.xp` 0, whatever fell before the hero ran.

### Global knobs (`tuning.ts`)

`ENEMY_HP_MULT` 1 / 1 / 1.25 / 1 and `ENEMY_DAMAGE_MULT` 1.15 / 1.25 / 1.62 / 1.6 (minion / normal / elite /
boss; elite and boss were 1.45 / 1.55 until ADR 0024, which moved win chance from intact heroes to maimed ones)
multiply every creature of a tier; `EnemyDef.scaling` adds HP and damage per level beyond the first (see
"Enemies" above; per creature in the tables of §11; the Drowned Abbey: +0 % / +27 % for its rank and file with +63 %
damage at level 1, +4 % / +12 % for the eel horror, nothing for the Abbess, whose phases grow instead), stress attacks half the damage rate. Level = dungeon depth
(+ what `rollEncounter` adds in darkness).

### Open balance questions

* **DECIDED (user, ADR 0024): the limb cliff.** A maimed hero fights with what is left (§4 "Fighting with what is
  left"); the weapon arm still costs most of a boss fight (mean 53% → 23%) but no origin is at 0. Still open: the
  mangled leg (19%), and the gravedigger maimed (7%, see the table). A rest that sets a limb or a cheaper field
  kit are sim-world's levers.
* The pinned misses above: the Rat Mother's hunter and occultist, the Bleeding Saint at level 12, the Cathedral's
  third-level rooms.
* The hunter is the low origin as a starter (56% against the first elites, the others 69–73) and the high one
  at level 8; his speed and gear scale faster than the others' kits. A flatter curve is tree and item work.
* The yardstick keeps kit bases at every tier. Real runs find better bases, so real heroes at level 8–12 are
  stronger than these; expect to raise the later levels once `sim:expeditions` shows what gear a run brings.
  The shovel has a single base (7–12, the starter): a gravedigger who wants his own skills cannot upgrade it
  (data/items); `bury` scaling with Vitality stands in for that.
* Expedition-level targets (survive / reach / kill the first boss) are sim-world's bench; the per-fight side of
  it is "The first boss as a road reaches him" above (57% for healthy level-3 arrivals, asked 55–58%) and the
  3-in-a-row row (97%).
* The endless depths (4+) are untested: +25–30% damage per level is steep there, and the twin-elite encounters
  start at depth 4.
* Scroll charges still make a scroll-only caster a one-fight nuke; the occultist's tome is the answer in the
  kit, bought scrolls are a per-fight consumable.

## 10. Contract additions and decisions

Additive changes to the shared contract made by sim-combat:

* Post-MVP item durability (ADR 0031, `src/sim/combat/wear.ts`): the hero's gear wears by fixed amounts (no rolls):
  1 per skill used from a held item, 1 per landed physical blow to each armour piece / shield covering the hit part,
  1 to a held shield when a guard soaks a blow, plus `wearGear` effects. Crossing *worn* (below 25 %: ×0.9 damage
  through `heroUse`, ×0.9 armour) or *broken* (0: the item gives nothing, a broken weapon disarms, ADR 0024) emits
  `itemWorn` and a log line and recomputes the hero (`refreshHero`). `skillSources` and `mainGrip` skip broken items.

* `CombatState.tally?: CombatTally` (`src/sim/types.ts`): the bookkeeping the engine needs between `next()`
  calls — stress and wound ids at the start (for `CombatResult`), the torch clock, flee attempts,
  `heroLayers` (the hero's uncollapsed stat layers) and `heroBlind` (the Blind penalty inside them).
* `extended_reach` was proposed here and landed with contract-2 (foundation).
* `statusExpired.severity?` (set for bleeds), so a view can tell which of two bleeds ended.
* `CombatTally.stressBy?` (stress per enemy, for the cap) and `TacticProblem.severity` `'info'` (a rule that only
  waits for an item or a spell).
* `checkSpellRequirements(hero, spell, form, state?, slot?)`: the optional fifth argument answers for one
  prepared slot (sealed slots, contract-5).
* ADR 0024 (the limb cliff): `IMPROVISED_SKILLS` / `ImprovisedSkillId` in `src/data/ids.ts` (a separate block;
  `SkillId` now includes `ImprovisedSkillId`, `HeroSkillId` and `HERO_SKILLS` are unchanged); in
  `src/sim/types.ts` the type `BodyAnim`, `SkillDef.bodyAnim?`, and `skillUsed.bodyAnim?` / `skillUsed.limb?`
  (a `CreaturePartId`). New exports of sim/combat: `mainGrip`, `isDisarmed`, `improvisedSkills`.
* **post-MVP hirelings (ADR 0030, additive)**: `Combatant.kind` gains `'hireling'` and `Combatant.classId?`;
  `CombatContext.party?: PartyState`; `FighterDef` (= `EnemyDef` without an id) and `HirelingClassDef`;
  `HirelingSkillId` (`hireling_*`) joins `SkillId`. `Combatant.stress` and `deathsDoor`, hero-only until now, are
  used by hirelings too (`stress` / `deathsDoor` events may name a hireling). New exports of sim/combat:
  `companyReport`, `buildHireling`, `hirelingMaxHp`, `hirelingPartMaxHp`, `BACK_RANK_MELEE`,
  `COMPANY_ENEMY_HP_PCT`, `HIRELING_STRESS`, `HIRELING_BROKEN`, `HERO_STRESS_HIRELING_FELL`. No event type was
  added: every consumer's exhaustive switch compiles unchanged.

* ADR 0029 (the Drowned Abbey): `STATUSES` + `drowning`, `ELITES` + `eel_horror` (appended in `src/data/ids.ts`);
  in `src/sim/types.ts` `StatusDef.tickStress?`, `BossPhaseDef.minLevel?` and `EnemySkillUse.recheck?` (sim-combat's), `DungeonDef.unlock?`,
  `DungeonDef.flood?` / `FloodDef` and `MapNode.flooded?` (sim-world's). `phasesAt(def, level)` in
  `sim/combat/damage.ts` is the list of phases in force. `VETERAN_TIERS.l16` and three rows of `TIER_ROWS` in
  `balance.ts`.

Decisions worth an ADR (all implemented and tested):

1. **One call = one combatant's turn**, status ticks included; the opening rides on the first call; a fight may
   end in its opening.
2. **Vital-part death for creatures, torso/head → Death's Door for the hero**: total HP is a bar, parts are the
   rule. Effective HP of a creature is roughly its trunk; limbs buy debuffs and overflow.
3. **Bosses cannot die with a phase unseen** (the killing blow triggers the phase).
4. **DoT ticks never roll the hero's deathblow**; only blows kill. Light bleeds do not stack.
5. **Creatures have no stress bar**: stress "damage" against them is a loss of ATB gauge, only for the tags the
   effect names.
6. **Prose is hashed, not rolled**: the log never consumes the fight's rng.
7. **Enemy intents are always truthful**: chosen at the end of the creature's turn, re-announced when the field
   makes them impossible.
8. **Lost parts weaken, they do not disarm**: `disablesSkills` is for special skills; every creature keeps a
   plain attack (data test).
9. **The fallback never spends ammo or picks a stance**; rules that would do nothing are skipped.
10. **Default tactics live in `src/data/skills/tactics.ts`** and are what the balance table is measured with
    (`OriginDef.tactics` should be these lists).
11. Hero stats in a fight are folded from uncollapsed layers stored in the state (`tally.heroLayers`), so
    conditional modifiers are exact and a resumed fight computes the same numbers.
12. **A stance is a quick action** (half a turn), through a `gauge` effect on oneself; any skill can be made
    quick the same way.
13. **Summons stand where they can be reached**: swarms in front, fighters in front of casters.
15. **No fight lasts for ever** (R5): from the hero's 10th / 13th / 15th turn (standard / elite / boss) damage
    climbs for both sides, creatures stop healing and the Door grows heavier; the read for the HUD is
    `escalation(state)`.
17. **No fight breaks a calm mind by itself**: 60 / 80 / 100 stress at most per fight, from every source.
16. **The life bars are the head and the torso**: default rules, `fieldCare` and the HUD watch them, not the total.
14. **Nothing in the state is shared** (a JSON copy of what sim/stats hands out; the fuzz walks the graph).
18. **Every depth has one tuned level**, `tunedLevel(dungeon, depth, what = 'rooms' | 'boss')` (defined in
    `src/data/enemies/encounters.ts`, re-exported by `sim/combat`; ruling #958): the level the balance targets
    of §9 are measured at (a test compares it with `TIER_ROWS`), and the one definition of "at tier". Nobody
    else derives the number.

    | dungeon | depth 1 | depth 2 | depth 3 | further |
    |---|---|---|---|---|
    | Ossuary | 1 (its boss: 4) | 8 | 12 | +4 per depth |
    | Crimson Cathedral | 8 | 12 | 16 | +4 per depth |
    | Drowned Abbey | 12 | 16 | 20 | +4 per depth |

    `'rooms'` and `'boss'` differ only on the first level of the Ossuary: a fresh hero enters it at level 1 and
    wins its standard rooms, and its Warden expects the level-3-to-4 hero those rooms make of him. A hero one
    tier (four levels) below the tuned level wins about 20 points less often (the `under` row of the table).
19. **A maimed hero fights with what is left** (ADR 0024): makeshift grips (a free hand takes up a one-hander, a
    two-hander goes one-armed, no stances), improvised attacks while disarmed, armless creatures kick and bite;
    `skillUsed.bodyAnim` / `limb` say what the body does. The elite and boss tiers hit harder in exchange, so the
    difficulty moves from maimed heroes to whole ones instead of falling.

## 11. Content tables

Printed from the registries. Damage is at level 1 before the tier multiplier; `×N` after a status = stacks;
`(n)` after a status = potency; `Nt` = turns; `cd` = cooldown in own turns; skills marked `*` have a `when`
condition.

### Statuses

| id | kind | stacking | resist | per turn | while active | default potency |
|---|---|---|---|---|---|---|
| `bleed` | debuff, persistent | stack ≤ 2 | bleed | potency × stacks blood loss | – | 2 |
| `blight` | debuff, persistent | stack ≤ 5 | blight | potency × stacks blight | – | 2 |
| `burn` | debuff | stack ≤ 3 | fire | potency × stacks fire | – | 2 |
| `frostbite` | debuff | refresh | frost | – | speed -25% more, dodge -10 | 25 |
| `shocked` | debuff | refresh | shock | – | accuracy -10 | 25 |
| `stun` | debuff | refresh | – | loses the turn | – | 1 |
| `blind` | debuff | refresh | – | – | accuracy -35, dodge -10 | 35 |
| `marked` | debuff | refresh | – | – | damageTaken +25% inc, dodge -5 | 25 |
| `guard` | buff | max | – | – | – | 40 |
| `riposte` | buff | refresh | – | – | – | 70 |
| `regen` | buff | refresh | – | heals potency | – | 3 |
| `hallowed` | buff | refresh | – | – | stressResist +30, resistOccult +30, resistHoly +30, damage +25% inc (cond.) | 1 |
| `frenzy` | buff | refresh | – | – | damage +30% inc, speed +15% inc, damageTaken +20% inc, accuracy -5 | 1 |
| `drowning` | debuff | refresh | – | potency × stacks blunt, +3 stress (hero) | accuracy -10, dodge -10 | 2 |

### Hero skills

| id | from | target | acc | cost | effects | priority |
|---|---|---|---|---|---|---|
| `slash` | sword | one enemy, rank 1 | 90 | – | 1.1× weapon weapon; light bleed 3t 20% | 10 |
| `lunge` | sword | one enemy, rank 1–2 | 86 (crit +8) | cd 2 | 1.25× weapon pierce (pierce 25%) | 12 |
| `riposte_stance` | sword | self | – | cd 3 | riposte 2t (100) (self); guard 1t (25) (self); gauge 500 | 0 |
| `cleave` | greatsword | all enemies, rank 1–2 | 86 | – | 0.8× weapon weapon; light bleed 3t 15% | 11 |
| `overhead_smash` | greatsword | one enemy, rank 1 | 80 | cd 3 | 1.5× weapon weapon (sever +15%); stun 1t 40% | 13 |
| `hack` | axe | one enemy, rank 1 | 88 | – | 1× weapon weapon; light bleed 3t 50% | 10 |
| `rend_limb` | axe | one enemy, rank 1 | 82 | cd 2 | called arm/leg/wing/tail ×5; 1.2× weapon weapon (sever +45%); heavy bleed 30% | 12 |
| `crush` | mace | one enemy, rank 1 | 88 | – | 1× weapon weapon (pierce 35%); fracture 20% | 10 |
| `skull_bash` | mace | one enemy, rank 1 | 78 | cd 3 | called head ×6; 0.95× weapon weapon (pierce 20%); stun 1t 55% | 12 |
| `thrust` | spear | one enemy, rank 1–2 | 90 | – | 1× weapon weapon | 10 |
| `impale` | spear | one enemy, rank 1–2 | 84 | cd 2 | 1.2× weapon weapon (pierce 75%); light bleed 3t 35% | 12 |
| `stab` | dagger | one enemy, rank 1 | 92 (crit +20) | – | 1× weapon weapon | 10 |
| `gouge_eye` | dagger | one enemy, rank 1 | 78 (crit +10) | cd 3 | called head ×8; 0.8× weapon weapon; blind 2t 75%; eyeInjured 30% | 11 |
| `reap` | scythe | all enemies, any rank | 85 | – | 0.6× weapon weapon; light bleed 3t 20% | 10 |
| `harvest` | scythe | one enemy, rank 1–2 | 88 | – | 1.05× weapon weapon (execute <25%; sever +20%) | 9 |
| `saw` | cleaver | one enemy, rank 1 | 88 | – | 0.95× weapon weapon; heavy bleed 40%; light bleed 3t 30% | 10 |
| `trick_shift` | cleaver | self | – | – | buff "Trick Stance" (fight): damage +15% inc, speed -8% more [extended_reach] (self) | 0 |
| `dig_in` | shovel | self | – | cd 3 | guard 2t (70) (self); regen 2t (7) (self); stress -2 (self); gauge 500 | 0 |
| `bury` | shovel | one enemy, rank 1–2 | 87 | – | 0.8× weapon + 0.4×VIT blunt (pierce 20%); 4–6 stress (vs undead ×1); gauge -250; marked 3t | 10 |
| `shoot` | firearm | one enemy, any rank | 86 (crit +5) | 1 bullet, cd 1 | 1× weapon weapon (pierce 30%); cleanse guard/riposte; gauge -250 50% | 0 |
| `point_blank` | firearm | one enemy, rank 1 | 95 | 1 bullet, cd 3 | 1.4× weapon weapon (pierce 30%); push 1 60%; cleanse guard/riposte | 0 |
| `shield_bash` | shield | one enemy, rank 1 | 88 | cd 3 | 2–4 + 1× weapon blunt; stun 1t 35% | 6 |
| `brace` | shield | self | – | cd 1 | guard 1t (60) (self) | 0 |
| `burn` | torch | one enemy, rank 1 | 86 | – | 2–4 + 1× weapon fire; burn 3t 60% | 5 |
| `ember_strike` | rune | one enemy, rank 1 | 88 | 12 essence, cd 3 | 2–4 + 1.2× weapon fire; burn 3t 80% | 14 |
| `rime_cut` | rune | one enemy, rank 1 | 88 | 12 essence, cd 3 | 2–4 + 1.2× weapon frost; frostbite 2t 85% | 14 |
| `arc_lash` | rune | all enemies, rank 1–2 | 90 | 15 essence, cd 3 | 2–4 + 0.85× weapon shock; shocked 2t 60% | 14 |
| `blood_spray` | rune | one enemy, rank 1 | 88 | 12 essence, cd 3 | 1.15× weapon weapon; heavy bleed 50%; heal 5–8 (self) | 14 |
| `smite` | rune | one enemy, rank 1 | 90 | 12 essence, cd 3 | 2–4 + 1.15× weapon holy (vs undead ×1.5, vampire ×1.5, eldritch ×1.3); stress -4 (self) | 14 |
| `void_rend` | rune | one enemy, rank 1–2 | 88 | 15 essence, cd 3 | 2–4 + 1.2× weapon occult; marked 3t; stress +2 (self) | 14 |
| `unarmed_strike` | basic | one enemy, rank 1 | 85 | – | 3–5 + 0.2×STR blunt | 1 |
| `defend` | basic | self | – | – | guard 1t (40) (self); stress -1 (self) | 0 |
| `flee` | basic | self | – | – | AGI check | 0 |
| `punch` | improvised | one enemy, rank 1 | 82 | – | 0–2 + 0.6×STR blunt | 2 |
| `stump_bash` | improvised | one enemy, rank 1 | 78 | cd 2 | 1–3 + 0.7×STR blunt; stun 1t 10% | 4 |
| `kick` | improvised | one enemy, rank 1 | 78 | – | called leg ×2; 0–3 + 0.65×STR blunt; gauge -150 40% | 3 |
| `headbutt` | improvised | one enemy, rank 1 | 74 | cd 2 | called head ×3; 0–3 + 0.55×STR + 0.15×VIT blunt; stun 1t 20% | 5 |
| `bite` | improvised | one enemy, rank 1 | 80 | – | 0–2 + 0.5×STR pierce; light bleed 3t 35% | 3 |
| `shoulder_charge` | improvised | one enemy, rank 1 | 72 | cd 3 | 0–3 + 0.6×STR + 0.2×VIT blunt; push 1 50%; gauge -250 50% | 6 |

### Spells

| id | target | acc | effects | requirements | scroll | tome (+ requirements) |
|---|---|---|---|---|---|---|
| `ember_volley` | 3 random hits, any rank | 90 | 2–4 + 0.1×INT fire; burn 2t 25% | sight | 3 charges | 15 essence, cd 2 (+ INT ≥ 13) |
| `pyre` | one enemy, any rank | 92 | 12–16 + 0.3×INT fire; burn 3t (3) | INT ≥ 12, sight | 2 charges | 24 essence, cd 3 (+ INT ≥ 15, catalyst) |
| `rime_shard` | one enemy, any rank | 92 | 7–10 + 0.2×INT frost; frostbite 2t 90% | sight | 3 charges | 12 essence, cd 1 (+ INT ≥ 12) |
| `grave_chill` | all enemies, any rank | – | 4–6 + 0.15×INT frost; frostbite 2t 70% | INT ≥ 13 | 2 charges | 27 essence, cd 4 (+ INT ≥ 16) |
| `storm_litany` | 2 random hits, any rank | 95 | 7–10 + 0.2×INT shock; shocked 2t 60% | both arms | 2 charges | 21 essence, cd 3 (+ INT ≥ 14) |
| `lux_benedicta` | all enemies, any rank | – | light +25 (self); 3–5 + 0.2×WIL holy (vs undead ×2.5, vampire ×2.5); blind 2t 40% | WIL ≥ 12 | 2 charges | 18 essence, cd 4 (+ WIL ≥ 14) |
| `rite_of_mending` | self | – | heal 10–14 + 0.3×WIL; cleanse bleed | – | 3 charges | 24 essence, cd 4 (+ WIL ≥ 14, catalyst) |
| `consecrate` | all enemies, any rank | – | hallowed 4t (self); 2–4 + 0.15×WIL holy (vs undead ×3, vampire ×3, eldritch ×2) | WIL ≥ 13, stress ≤ 99 | 2 charges | 21 essence, cd 5 (+ WIL ≥ 15) |
| `sanguine_lance` | one enemy, any rank | 94 | 12–16 + 0.25×INT pierce (pierce 60%); light bleed 3t 50% | sight | 3 charges, 5 HP | 7 HP, cd 1 (+ INT ≥ 12) |
| `hemoplague` | all enemies, any rank | – | heavy bleed 70%; blight 3t ×2 80% | – | 2 charges, 7 HP | 9 HP, cd 4 (+ INT ≥ 14) |
| `blood_pact` | self | – | essence +10; buff "Blood Pact" 4t: damage +30% inc, spellPower +30, lifesteal +8 | – | 2 charges, 9 HP | 12 HP, cd 6 |
| `whispers_of_the_void` | all enemies, any rank | – | 9–13 + 0.2×INT occult; 12–18 stress (vs human ×1, cultist ×1, beast ×1, vampire ×0.5); stress +5 (self) | stress ≥ 100 | 2 charges | 18 essence, cd 3 (+ INT ≥ 14) |
| `eldritch_gaze` | one enemy, any rank | – | 8–11 + 0.2×INT occult; marked 3t; stun 1t 45% | sight, stress ≥ 40 | 2 charges | 18 essence, cd 3 (+ INT ≥ 14, catalyst) |
| `corpse_explosion` | all enemies, any rank | – | consumes a corpse; 9–13 + 0.2×INT pierce; blight 3t 50% | corpse | 2 charges | 18 essence, cd 2 (+ INT ≥ 13) |
| `bone_thrall` | self | – | consumes a corpse; summon summoned_bone_thrall 6t | corpse | 1 charges | 30 essence, cd 6 (+ INT ≥ 14, catalyst) |
| `sanctuary` | self | – | guard 2t (60); regen 3t (4); stress -8 | WIL ≥ 12, free hand | 1 charges | 27 essence, cd 6 (+ WIL ≥ 14) |
| `sight_beyond` | self | – | cleanse blind; reveal intents; buff "Sight Beyond" 5t: accuracy +15, dodge +10, critChance +8 [eldritch_sight] | – | 2 charges | 15 essence, cd 5 (+ INT ≥ 12) |
| `umbral_step` | self | – | buff "Umbral Step" 2t: dodge +35, critChance +35, fleeChance +40 | AGI ≥ 12 | 2 charges | 15 essence, cd 4 (+ AGI ≥ 14) |

### Creatures

| id | tier | plan | tags | HP | speed | dodge | armour | resists | skills | xp | loot |
|---|---|---|---|---|---|---|---|---|---|---|---|
| `skeleton_soldier` | normal | humanoid | undead | 22 | 92 | 4 | 1–2 | bleed 100, blight 100, holy -30, occult 25 | rusty_slash, shield_shove | 12 | enemy_normal |
| `skeleton_archer` | normal | humanoid | undead | 17 | 104 | 8 | 0 | bleed 100, blight 100, holy -30, occult 25 | bone_arrow, aimed_shot, bow_bash | 12 | enemy_normal |
| `ghoul` | normal | humanoid | undead, beast | 26 | 108 | 8 | 0 | blight 60, holy -20 | ghoul_claw, ghoul_bite, ghoul_howl | 15 | enemy_normal |
| `bone_rat_swarm` | minion | swarm | swarm, beast | 10 | 114 | 12 | 0 | blight 50 | swarm_gnaw, swarm_overrun | 8 | enemy_minion |
| `crypt_acolyte` | normal | humanoid | human, cultist | 18 | 96 | 6 | 0 | occult 30 | dark_bolt, grave_whisper, bone_mend, raise_dead* | 15 | enemy_normal |
| `grave_knight` | elite | humanoid | undead | 96 | 88 | 3 | 3–4 | bleed 100, blight 100, holy -30, occult 25, frost 30, fire 20 | grave_cleave, crushing_blow, shield_wall*, deathly_presence | 45 | enemy_elite |
| `blood_cultist` | normal | humanoid | human, cultist | 28 | 100 | 8 | 0 | – | sacrificial_knife, blood_frenzy*, dark_chant | 13 | enemy_normal |
| `flagellant_zealot` | normal | humanoid | human, cultist | 35 | 104 | 5 | 0 | bleed 40 | scourge, self_flagellate*, ecstatic_wail | 15 | enemy_normal |
| `beast_hound` | normal | beast | beast | 29 | 126 | 14 | 0 | – | hound_bite, hound_maul*, hound_howl | 14 | enemy_normal |
| `crimson_priest` | normal | humanoid | human, cultist | 25 | 98 | 6 | 0 | occult 30 | blood_bolt, transfusion, hemorrhage_curse, sermon_of_blood | 17 | enemy_normal |
| `vampire_thrall` | normal | humanoid | vampire, undead | 35 | 114 | 14 | 0 | bleed 60, holy -35, fire -20, occult 20 | draining_bite, claw_flurry, mesmerize | 18 | enemy_normal |
| `executioner` | elite | humanoid | human | 129 | 88 | 2 | 1–2–3 | – | executioner_chop, headsman_swing, chain_drag, condemn* | 50 | enemy_elite |
| `bone_warden` | boss | boss (2 ranks) | undead | 116 | 90 | 0 | 2–3–4 | bleed 100, blight 100, holy -25, occult 25, frost 25 | warden_glaive, warden_sweep, bone_cage*, rattling_roar, call_the_interred* | 150 | boss_bone_warden |
| `rat_mother` | boss | boss (2 ranks) | beast, swarm | 106 | 94 | 2 | 0–1–2 | blight 80, fire -20 | mother_gnaw, tail_lash, birth_brood, plague_breath, mother_squeal | 260 | boss_rat_mother |
| `choir_of_teeth` | boss | boss (2 ranks) | eldritch, undead | 94 | 98 | 0 | 0–1–2–3–4 | bleed 100, blight 60, occult 40, holy -25, shock -15 | gnashing, tentacle_lash, choir_dirge, swallow, discord | 400 | boss_choir_of_teeth |
| `vicar_sanguis` | boss | boss | human, cultist | 132 | 98 | 6 | 1–2 | occult 30, bleed 30 | censer_swing, crimson_bolt, blood_sermon, sanguine_blessing* | 160 | boss_vicar_sanguis |
| `bleeding_saint` | boss | boss (2 ranks) | eldritch, cultist | 80 | 92 | 0 | 1–2–3–5 | bleed 100, occult 40, holy 30, fire 45 | stigmata, martyr_embrace, saint_tears, call_pilgrims, false_miracle* | 280 | boss_bleeding_saint |
| `red_bride` | boss | boss | vampire, undead | 118 | 106 | 10 | 0–2 | bleed 70, occult 30, holy -30, fire -8, frost 20 | talon_waltz, bridal_kiss, veil_dance, bride_mesmerize, call_groom* | 420 | boss_red_bride |
| `tidebound_abbess` | boss | boss (2 ranks) | undead, aquatic | 165 | 96 | 2 | 1–2–3 | bleed 80, blight 60, frost 50, occult 30, holy -20, shock -20 | anchor_flail, undertow*, bells_beneath, flood_the_nave, call_the_drowned* | 300 | boss_tidebound_abbess |
| `mimic` | elite | amorphous | eldritch, beast | 55 | 96 | 0 | 3–4 | blight 60 | mimic_chomp, mimic_tongue, mimic_spit | 40 | mimic |
| `summoned_bone_thrall` | minion | humanoid | undead | 26 | 100 | 5 | 1 | bleed 100, blight 100, holy -30, occult 25 | thrall_strike, thrall_shove | 0 | – |
| `drowned_monk` | normal | humanoid | undead, aquatic | 34 | 94 | 3 | 1 | bleed 70, blight 100, fire 25, frost 50, shock -25, holy -25, occult 20 | bell_flail, drag_under*, drowned_toll | 22 | enemy_normal |
| `fishman` | normal | humanoid | beast, aquatic | 24 | 110 | 10 | 0–1 | bleed 30, fire 25, frost 40, shock -25 | trident_thrust, gaff_hook, cast_net | 22 | enemy_normal |
| `abyssal_priest` | normal | humanoid | human, cultist, aquatic | 21 | 98 | 6 | 0 | fire 25, frost 50, occult 30, shock -25 | brine_bolt, call_the_tide, benediction_of_salt, litany_of_the_deep | 25 | enemy_normal |
| `eel_horror` | elite | boss | beast, aquatic | 120 | 84 | 6 | 0–1–2 | bleed 90, fire 20, frost 40, blight 30, shock -25 | lamprey_bite, constrict, pull_under*, eel_thrash | 60 | enemy_elite |

### Boss phases

| boss | parts (hp share, * = vital) | phase | at HP% | heals | bonus | skills |
|---|---|---|---|---|---|---|
| `bone_warden` | crown of skulls 12*, marrow lantern 48*, glaive arm 10, grasping arm 10, left pillar-leg 10, right pillar-leg 10 | `unbound` — The Bone Warden, Unbound | 50 | 10% | speed +20%, damage +15%, damageTaken +10% | warden_glaive, marrow_storm, warden_sweep, rattling_roar, call_the_interred |
| `rat_mother` | blind head 14*, heaving flank 36*, brood sac 18, left forepaw 9, right forepaw 9, tail 14 | `ravenous` — The Rat Mother, Ravenous | 40 | 12% | speed +25%, damage +20% | mother_gnaw, tail_lash, plague_breath, mother_squeal |
| `choir_of_teeth` | conductor 34*, great maw 18, soprano mouths 12, bass mouths 12, toothed tongue 10, wall of jaws 14 | `chorus` — The Choir of Teeth, Second Verse | 60 | 0% | stressDealt +25%, speed +10% | (same) |
|  |  | `crescendo` — The Choir of Teeth, Crescendo | 30 | 8% | damage +25%, speed +15% | crescendo, gnashing, tentacle_lash, swallow, choir_dirge, discord |
| `vicar_sanguis` | mitred head 14*, vestments 40*, censer arm 12, chalice arm 12, left leg 11, right leg 11 | `beast` — The Vicar-Beast | 50 | 20% | speed +15%, damage +15%, dodge +8, resistFire -25, resistHoly -25 | vicar_rend, vicar_pounce, vicar_gorge, blood_howl |
| `bleeding_saint` | haloed head 14*, pierced heart 38*, left nailed hand 12, right nailed hand 12, thorned embrace 12, reliquary frame 12 | `unbound` — The Bleeding Saint, Unnailed | 50 | 15% | speed +20%, damage +20% | rain_of_blood, martyr_embrace, stigmata, saint_tears, false_miracle |
| `red_bride` | veiled face 13*, bodice 37*, left talon 11, ring hand 11, left leg 9, right leg 9, train of the gown 10 | `unveiled` — The Red Bride, Unveiled | 66 | 0% | critChance +10, stressDealt +30%, speed +8% | talon_waltz, bridal_kiss, bride_shriek, bride_mesmerize, veil_dance, call_groom |
|  |  | `feast` — The Red Bride, at Her Feast | 33 | 12% | damage +25%, speed +12%, dodge -6 | wedding_feast, talon_waltz, bridal_kiss, bride_shriek, bride_mesmerize |
| `tidebound_abbess` | drowned face 13*, sodden habit 35*, Pearl of the Tide 14, anchor arm 11, bell hand 11, skirt of tentacles 16 | `high_tide` — The Tidebound Abbess, at High Tide | 55 | 10% | speed +15%, damage +15% | anchor_flail, riptide, undertow, flood_the_nave, bells_beneath, call_the_drowned |
|  |  | `pearl` — The Tidebound Abbess, Unveiled (from level 2) | 30 | 8% | stressDealt +25%, damage +10% | anchor_flail, pearl_gaze, riptide, undertow, flood_the_nave, bells_beneath |
|  |  | `deluge` — The Tidebound Abbess, Called Home (from level 3) | 12 | 6% | damage +15%, speed +10% | anchor_flail, deluge, pearl_gaze, riptide, undertow |

### Enemy skills

| id | target | acc | cd | effects |
|---|---|---|---|---|
| `enemy_rusty_slash` | one enemy, rank 1 | 85 | – | 4–7 slash; light bleed 3t 20%; wear gear 1 |
| `enemy_shield_shove` | one enemy, rank 1 | 85 | 3 | 2–4 blunt; stun 1t 20% |
| `enemy_bone_arrow` | one enemy, any rank (from rank 2/3/4) | 82 | – | 4–7 pierce |
| `enemy_aimed_shot` | one enemy, any rank (from rank 2/3/4) | 80 | 3 | called head ×4; 6–10 pierce |
| `enemy_bow_bash` | one enemy, rank 1 (from rank 1) | 85 | – | 2–4 blunt |
| `enemy_ghoul_claw` | one enemy, rank 1 | 85 | – | called head ×2; 5–8 slash; light bleed 3t 35% |
| `enemy_ghoul_bite` | one enemy, rank 1 | 80 | 2 | 6–9 pierce; blight 3t ×1 35%; heal 2–4 (self) |
| `enemy_ghoul_howl` | one enemy, any rank | – | 4 | 7–10 stress |
| `enemy_swarm_gnaw` | 2 random hits, rank 1 | 86 | – | 2–3 pierce; blight 3t ×1 10% |
| `enemy_swarm_overrun` | 3 random hits, rank 1 | 85 | 3 | 1–2 pierce; stress +2 |
| `enemy_dark_bolt` | one enemy, any rank | 88 | – | 5–8 occult |
| `enemy_grave_whisper` | one enemy, any rank | – | 2 | 8–11 stress |
| `enemy_bone_mend` | one ally, any rank | – | 3 | heal 8–12 |
| `enemy_raise_dead` | self | – | 5 | consumes a corpse; summon skeleton_soldier |
| `enemy_grave_cleave` | one enemy, rank 1 | 85 | – | 9–13 slash; light bleed 3t 30% |
| `enemy_crushing_blow` | one enemy, rank 1 | 80 | 3 | 12–17 blunt (pierce 30%); stun 1t 30%; fracture 25%; wear gear 3 |
| `enemy_shield_wall` | self | – | 3 | guard 1t (50); riposte 1t (70) |
| `enemy_deathly_presence` | one enemy, any rank | – | 4 | 9–12 stress |
| `enemy_sacrificial_knife` | one enemy, rank 1 | 85 | – | 5–8 slash; light bleed 3t 40% |
| `enemy_blood_frenzy` | self | – | 5 | frenzy 3t |
| `enemy_dark_chant` | one enemy, any rank | – | 3 | 5–8 stress |
| `enemy_scourge` | 2 random hits, rank 1 | 85 | – | 3–5 slash; light bleed 3t 30% |
| `enemy_self_flagellate` | self | – | 4 | 3–5 slash; frenzy 3t |
| `enemy_ecstatic_wail` | one enemy, any rank | – | 3 | 8–11 stress |
| `enemy_hound_bite` | one enemy, rank 1 | 85 | – | called leg ×2; 6–9 pierce; light bleed 3t 30% |
| `enemy_hound_maul` | one enemy, rank 1 | 82 | 3 | 8–12 slash; heavy bleed 15%; light bleed 3t 40% |
| `enemy_hound_howl` | one enemy, any rank | – | 4 | 5–8 stress; marked 2t 50% |
| `enemy_blood_bolt` | one enemy, any rank | 88 | – | 6–9 occult; heal 2–4 (self) |
| `enemy_transfusion` | one ally, any rank | – | 3 | heal 10–14 |
| `enemy_hemorrhage_curse` | one enemy, any rank | – | 4 | heavy bleed 60%; marked 3t |
| `enemy_sermon_of_blood` | one enemy, any rank | – | 3 | 9–12 stress |
| `enemy_draining_bite` | one enemy, rank 1 | 82 | 2 | called head/torso ×2; 6–9 pierce; heal 5–8 (self); light bleed 3t 40% |
| `enemy_claw_flurry` | 2 random hits, rank 1 | 86 | – | 3–5 slash; light bleed 3t 20% |
| `enemy_mesmerize` | one enemy, any rank | – | 4 | 6–9 stress; stun 1t 30% |
| `enemy_executioner_chop` | one enemy, rank 1 | 82 | – | called leg ×2.5; 11–16 slash (sever +30%); heavy bleed 20%; light bleed 3t 30% |
| `enemy_headsman_swing` | one enemy, rank 1 | 75 | 4 | called head ×5; 14–20 slash |
| `enemy_chain_drag` | one enemy, rank 1–2 | 85 | 3 | 5–8 blunt; stun 1t 30% |
| `enemy_condemn` | one enemy, any rank | – | 4 | 8–11 stress; marked 3t |
| `enemy_warden_glaive` | one enemy, rank 1–2 | 85 | – | 9–13 slash; light bleed 3t 35% |
| `enemy_warden_sweep` | all enemies, any rank | 82 | 3 | 6–9 blunt; stun 1t 15% |
| `enemy_bone_cage` | self | – | 6 | guard 2t (35) |
| `enemy_rattling_roar` | all enemies, any rank | – | 4 | 10–14 stress |
| `enemy_call_the_interred` | self | – | 6 | summon skeleton_soldier |
| `enemy_marrow_storm` | 4 random hits, any rank | 84 | 3 | 3–5 pierce; light bleed 3t 25% |
| `enemy_mother_gnaw` | one enemy, rank 1 | 85 | – | 8–11 pierce; blight 3t ×1 40% |
| `enemy_tail_lash` | all enemies, any rank | 85 | 3 | 6–9 blunt; stun 1t 25% |
| `enemy_birth_brood` | self | – | 6 | summon bone_rat_swarm |
| `enemy_plague_breath` | all enemies, any rank | 92 | 4 | 4–6 blight; blight 3t ×1 70% |
| `enemy_mother_squeal` | all enemies, any rank | – | 4 | 7–10 stress |
| `enemy_gnashing` | 3 random hits, rank 1 | 85 | – | 4–6 pierce; light bleed 3t 30% |
| `enemy_tentacle_lash` | one enemy, rank 1–2 | 85 | – | 7–10 slash; light bleed 3t 30% |
| `enemy_choir_dirge` | all enemies, any rank | – | 4 | 8–11 stress |
| `enemy_swallow` | one enemy, rank 1 | 78 | 4 | 11–15 blunt; stun 1t 30%; stress +4; wear gear 2 |
| `enemy_discord` | one enemy, any rank | – | 4 | shocked 2t 70%; blind 2t 50%; stress +5 |
| `enemy_crescendo` | all enemies, any rank | 95 | 4 | 8–11 occult; stress +5 |
| `enemy_censer_swing` | one enemy, rank 1 | 85 | – | 8–12 blunt; burn 2t 40% |
| `enemy_crimson_bolt` | one enemy, any rank | 90 | – | 8–11 occult; light bleed 3t 40% |
| `enemy_blood_sermon` | all enemies, any rank | – | 3 | 7–10 stress |
| `enemy_sanguine_blessing` | self | – | 5 | regen 3t (5) |
| `enemy_vicar_rend` | 2 random hits, rank 1 | 86 | – | 5–8 slash; light bleed 3t 40% |
| `enemy_vicar_pounce` | one enemy, rank 1 | 80 | 3 | 10–14 blunt; stun 1t 35%; heavy bleed 30% |
| `enemy_vicar_gorge` | one enemy, rank 1 | 82 | 3 | 9–13 pierce; heal 10–14 (self); light bleed 3t 50% |
| `enemy_blood_howl` | all enemies, any rank | – | 4 | 8–11 stress; frenzy 3t (self) |
| `enemy_stigmata` | one enemy, any rank | – | – | 4–7 occult; heavy bleed 35% |
| `enemy_martyr_embrace` | one enemy, rank 1 | 82 | 3 | 9–13 pierce; light bleed 3t 50%; heal 6–9 (self) |
| `enemy_saint_tears` | all enemies, any rank | – | 3 | 7–10 stress |
| `enemy_call_pilgrims` | self | – | 5 | summon blood_cultist 4t |
| `enemy_false_miracle` | all allies, any rank | – | 5 | heal 8–11; frenzy 2t |
| `enemy_rain_of_blood` | all enemies, any rank | 95 | 3 | 5–8 occult; light bleed 3t 40%; stress +3 |
| `enemy_talon_waltz` | 3 random hits, rank 1 | 86 | 2 | 4–7 slash; light bleed 3t 30% |
| `enemy_bridal_kiss` | one enemy, rank 1 | 85 | – | called head/torso ×2; 8–11 pierce; heal 3–5 (self); light bleed 3t 35% |
| `enemy_veil_dance` | self | – | 4 | buff "Veil Dance" 2t: dodge +20; riposte 2t (45) |
| `enemy_bride_mesmerize` | one enemy, any rank | – | 4 | 7–10 stress; stun 1t 35% |
| `enemy_call_groom` | self | – | 7 | summon vampire_thrall 4t |
| `enemy_bride_shriek` | all enemies, any rank | – | 4 | 8–11 stress; shocked 2t 40% |
| `enemy_wedding_feast` | one enemy, rank 1 | 82 | 4 | 12–16 pierce; heal 8–12 (self); heavy bleed 40%; stress +5 |
| `enemy_anchor_flail` | one enemy, rank 1–2 | 85 | – | 10–14 blunt; fracture 15%; wear gear 2 |
| `enemy_undertow` | one enemy, rank 1 | 84 | 3 | 6–9 blunt; drowning 2t (3) 75%; stress +4 |
| `enemy_bells_beneath` | all enemies, any rank | – | 4 | 8–11 stress |
| `enemy_flood_the_nave` | all enemies, any rank | 92 | 4 | 5–8 frost; frostbite 2t 40%; wear gear 1 (armour and weapon); light −8 (self) |
| `enemy_call_the_drowned` | self | – | 6 | summon drowned_monk 4t |
| `enemy_riptide` | 3 random hits, rank 1 | 86 | 2 | 4–7 slash; light bleed 3t 30% |
| `enemy_pearl_gaze` | one enemy, any rank | 92 | 3 | 9–13 occult; stress +5; marked 2t 50% |
| `enemy_deluge` | all enemies, any rank | 95 | 4 | 8–11 frost; drowning 2t (3) 60%; stress +4; wear gear 2 (armour and weapon); light −10 (self) |
| `enemy_mimic_chomp` | one enemy, rank 1 | 85 | – | called arm ×4; 9–13 pierce (sever +20%); light bleed 3t 40% |
| `enemy_mimic_tongue` | one enemy, rank 1–2 | 85 | 3 | 5–8 blunt; stun 1t 35% |
| `enemy_mimic_spit` | one enemy, any rank | 88 | 3 | 5–8 blight; blight 3t ×2 60%; wear gear 3 (armour and weapon) |
| `enemy_thrall_strike` | one enemy, rank 1 | 88 | – | 5–8 slash |
| `enemy_thrall_shove` | one enemy, rank 1 | 85 | 3 | 3–5 blunt; stun 1t 25% |
| `enemy_bell_flail` | one enemy, rank 1 | 85 | – | 8–11 blunt |
| `enemy_drag_under` | one enemy, rank 1 | 82 | 3 | 3–5 blunt; drowning 2t (3) 75%; stress +4 |
| `enemy_drowned_toll` | one enemy, any rank | – | 4 | 6–9 stress |
| `enemy_trident_thrust` | one enemy, rank 1–2 | 85 | – | 5–8 pierce (pierce 20%) |
| `enemy_gaff_hook` | one enemy, rank 1 | 85 | 2 | called leg ×2.5; 5–8 slash; light bleed 3t 40%; heavy bleed 15%; gauge -150 30% |
| `enemy_cast_net` | one enemy, any rank | – | 4 | buff "Netted" 2t: dodge -12, speed -10% more |
| `enemy_brine_bolt` | one enemy, any rank | 88 | – | 6–9 frost; frostbite 2t 20% |
| `enemy_call_the_tide` | all enemies, any rank | 92 | 4 | 4–6 frost; frostbite 2t 30%; wear gear 1 (armour and weapon); light −5 (self) |
| `enemy_benediction_of_salt` | one ally, any rank | – | 3 | heal 8–11 |
| `enemy_litany_of_the_deep` | one enemy, any rank | – | 3 | 8–11 stress |
| `enemy_lamprey_bite` | one enemy, rank 1 | 85 | – | called torso ×3; 10–14 pierce; light bleed 3t 40% |
| `enemy_constrict` | one enemy, rank 1 | 84 | 3 | called leg ×2; 6–9 blunt; buff "Coiled" 2t: accuracy -15, dodge -15; fracture 15%; wear gear 2 |
| `enemy_pull_under` | one enemy, rank 1 | 80 | 4 | 5–8 blunt; drowning 2t (3) 80%; stress +5 |
| `enemy_eel_thrash` | all enemies, any rank | 82 | 4 | 5–7 blunt; stun 1t 15% |

### Hireling skills (src/data/hirelings; damage at level 1, +9 % per level)

| Skill | Class | From ranks | Aims at | Effect |
|---|---|---|---|---|
| `hireling_cut` | sellsword | 1–2 | enemy rank 1 | 5–8 slash, acc 88, light bleed 15 % |
| `hireling_shield_rush` | sellsword | 1 | enemy rank 1 | 3–5 blunt, acc 84, stun 30 %, stagger −150; cd 3; needs the shield arm |
| `hireling_hold_the_line` | sellsword | any | self | guard 45 % for 2 turns; cd 3; below 60 % HP; needs the shield arm |
| `hireling_shot` | marksman | 2–4 | any enemy | 5–9 pierce, acc 80; needs the gun arm |
| `hireling_aimed_shot` | marksman | 2–4 | any enemy | 8–12 pierce, acc 78, crit +15, head ×4, stagger −120 50 %; cd 3; needs the gun arm |
| `hireling_stiletto` | marksman | 1 | enemy rank 1 | 2–4 pierce, acc 82 |
| `hireling_scourge` | flagellant | 1–2 | enemy ranks 1–2 | 4–7 slash, acc 86, light bleed 50 % |
| `hireling_mortify` | flagellant | any | self | 3–4 to the own body, +35 % damage for 3 turns, −12 own stress; cd 4; at ≥ 45 % HP |
| `hireling_litany` | flagellant | any | the whole party | −6 stress each (the hero too); cd 4; only when somebody is frightened |
| `hireling_tincture` | plague doctor | any | the worst-off of the party | heal 4–7 + 0.3 × INT, cleanse bleed / blight / burn; cd 1; when somebody is under 80 % HP or carries one |
| `hireling_lancet` | plague doctor | 1–3 | enemy ranks 1–2 | 3–5 pierce, acc 84, blight 50 % |
| `hireling_miasma_flask` | plague doctor | any | every enemy | 2–3 blight, acc 90, blight 60 %; cd 4 |

### Encounters

| id | dungeon | kind | depths | weight | creatures (front → back) |
|---|---|---|---|---|---|
| `oss_two_soldiers` | ossuary | combat | 1 | 10 | skeleton_soldier, skeleton_soldier |
| `oss_soldier_archer` | ossuary | combat | 1 | 10 | skeleton_soldier, skeleton_archer |
| `oss_ghoul_rats` | ossuary | combat | 1 | 8 | ghoul, bone_rat_swarm |
| `oss_rat_tide` | ossuary | combat | 1 | 6 | bone_rat_swarm, bone_rat_swarm, bone_rat_swarm |
| `oss_soldier_acolyte` | ossuary | combat | 1 | 7 | skeleton_soldier, crypt_acolyte |
| `oss_lone_ghoul` | ossuary | combat | 1 | 4 | ghoul |
| `oss_patrol` | ossuary | combat | 1–2 | 5 | skeleton_soldier, skeleton_soldier, skeleton_archer |
| `oss_ghoul_pack` | ossuary | combat | 2 | 8 | ghoul, ghoul, bone_rat_swarm, bone_rat_swarm |
| `oss_firing_line` | ossuary | combat | 2 | 8 | skeleton_soldier, skeleton_archer, skeleton_archer |
| `oss_tended_dead` | ossuary | combat | 2 | 8 | skeleton_soldier, ghoul, crypt_acolyte |
| `oss_gravediggers` | ossuary | combat | 2 | 6 | ghoul, ghoul, crypt_acolyte |
| `oss_levy` | ossuary | combat | 3+ | 8 | skeleton_soldier, skeleton_archer, crypt_acolyte |
| `oss_feeding` | ossuary | combat | 3+ | 8 | ghoul, ghoul, bone_rat_swarm, bone_rat_swarm |
| `oss_deep_choir` | ossuary | combat | 3+ | 7 | skeleton_soldier, ghoul, skeleton_archer, crypt_acolyte |
| `oss_necropolis` | ossuary | combat | 3+ | 6 | ghoul, skeleton_soldier, crypt_acolyte |
| `oss_plague_run` | ossuary | combat | 3+ | 5 | bone_rat_swarm, bone_rat_swarm, ghoul, skeleton_archer |
| `oss_grave_knight` | ossuary | elite | 1 | 10 | grave_knight |
| `oss_knight_and_squire` | ossuary | elite | 2 | 9 | grave_knight, skeleton_archer |
| `oss_knight_retinue` | ossuary | elite | 2 | 8 | grave_knight, skeleton_soldier, skeleton_archer |
| `oss_knight_vigil` | ossuary | elite | 3+ | 10 | grave_knight, skeleton_soldier, crypt_acolyte |
| `oss_twin_knights` | ossuary | elite | 4+ | 4 | grave_knight, grave_knight |
| `boss_bone_warden` | ossuary | boss | 1 | 1 | bone_warden |
| `boss_rat_mother` | ossuary | boss | 2 | 1 | bone_rat_swarm, rat_mother |
| `boss_choir_of_teeth` | ossuary | boss | 3 | 1 | choir_of_teeth |
| `cat_two_cultists` | crimson_cathedral | combat | 1 | 10 | blood_cultist, blood_cultist |
| `cat_cultist_hound` | crimson_cathedral | combat | 1 | 9 | blood_cultist, beast_hound, beast_hound |
| `cat_zealot_priest` | crimson_cathedral | combat | 1 | 8 | flagellant_zealot, blood_cultist, crimson_priest |
| `cat_kennel` | crimson_cathedral | combat | 1 | 6 | beast_hound, beast_hound, beast_hound |
| `cat_lone_thrall` | crimson_cathedral | combat | 1 | 4 | vampire_thrall, blood_cultist |
| `cat_cultist_priest` | crimson_cathedral | combat | 1 | 6 | blood_cultist, blood_cultist, crimson_priest |
| `cat_congregation` | crimson_cathedral | combat | 2 | 8 | blood_cultist, blood_cultist, crimson_priest |
| `cat_procession` | crimson_cathedral | combat | 2 | 8 | flagellant_zealot, flagellant_zealot, crimson_priest |
| `cat_hunt` | crimson_cathedral | combat | 2 | 8 | beast_hound, beast_hound, blood_cultist |
| `cat_thrall_and_keepers` | crimson_cathedral | combat | 2 | 8 | vampire_thrall, blood_cultist, crimson_priest |
| `cat_two_thralls` | crimson_cathedral | combat | 2 | 5 | vampire_thrall, vampire_thrall, blood_cultist |
| `cat_high_mass` | crimson_cathedral | combat | 3+ | 8 | flagellant_zealot, blood_cultist, crimson_priest |
| `cat_wedding_party` | crimson_cathedral | combat | 3+ | 8 | vampire_thrall, vampire_thrall, crimson_priest |
| `cat_blood_hunt` | crimson_cathedral | combat | 3+ | 7 | beast_hound, beast_hound, flagellant_zealot |
| `cat_vigil` | crimson_cathedral | combat | 3+ | 6 | vampire_thrall, flagellant_zealot, crimson_priest |
| `cat_penitents` | crimson_cathedral | combat | 3+ | 5 | flagellant_zealot, flagellant_zealot, beast_hound |
| `cat_executioner` | crimson_cathedral | elite | 1 | 10 | executioner |
| `cat_executioner_and_hound` | crimson_cathedral | elite | 2 | 6 | executioner, beast_hound |
| `cat_public_execution` | crimson_cathedral | elite | 2 | 10 | executioner, blood_cultist |
| `cat_tribunal` | crimson_cathedral | elite | 3+ | 10 | executioner, vampire_thrall |
| `cat_two_headsmen` | crimson_cathedral | elite | 4+ | 4 | executioner, executioner |
| `boss_vicar_sanguis` | crimson_cathedral | boss | 1 | 1 | vicar_sanguis |
| `boss_bleeding_saint` | crimson_cathedral | boss | 2 | 1 | blood_cultist, bleeding_saint |
| `boss_red_bride` | crimson_cathedral | boss | 3 | 1 | red_bride |
| `mimic` | ossuary | special | 1+ | 1 | mimic |
| `special_mimic` | ossuary | special | 1+ | 1 | mimic |
| `mimic_cathedral` | crimson_cathedral | special | 1+ | 1 | mimic |
| `ambush_grave_robbers` | ossuary | special | 1+ | 1 | ghoul, ghoul |
| `ambush_cult_cell` | crimson_cathedral | special | 1+ | 1 | blood_cultist, blood_cultist, flagellant_zealot |
| `abb_pall_bearers` | drowned_abbey | combat | 1 | 10 | drowned_monk, drowned_monk, fishman |
| `abb_vespers` | drowned_abbey | combat | 1 | 8 | drowned_monk, fishman, abyssal_priest |
| `abb_low_mass` | drowned_abbey | combat | 1 | 7 | drowned_monk, drowned_monk, abyssal_priest |
| `abb_three_brothers` | drowned_abbey | combat | 1 | 7 | drowned_monk, drowned_monk, drowned_monk |
| `abb_fishers` | drowned_abbey | combat | 1 | 4 | fishman, fishman, abyssal_priest |
| `abb_shoal` | drowned_abbey | combat | 1 | 4 | fishman, fishman, fishman |
| `abb_procession` | drowned_abbey | combat | 2 | 8 | drowned_monk, drowned_monk, abyssal_priest |
| `abb_catch` | drowned_abbey | combat | 2 | 8 | drowned_monk, fishman, abyssal_priest |
| `abb_hunting_party` | drowned_abbey | combat | 2 | 6 | fishman, fishman, drowned_monk |
| `abb_deep_shoal` | drowned_abbey | combat | 2 | 6 | fishman, fishman, fishman |
| `abb_net_menders` | drowned_abbey | combat | 2 | 6 | fishman, fishman, abyssal_priest |
| `abb_undertow` | drowned_abbey | combat | 3+ | 8 | drowned_monk, drowned_monk, fishman |
| `abb_compline` | drowned_abbey | combat | 3+ | 6 | drowned_monk, drowned_monk, abyssal_priest |
| `abb_reef` | drowned_abbey | combat | 3+ | 8 | drowned_monk, fishman, abyssal_priest |
| `abb_spawning` | drowned_abbey | combat | 3+ | 5 | fishman, fishman, drowned_monk |
| `abb_chapter` | drowned_abbey | combat | 3+ | 5 | drowned_monk, drowned_monk, drowned_monk |
| `abb_high_water` | drowned_abbey | combat | 4+ | 6 | drowned_monk, drowned_monk, fishman, abyssal_priest |
| `abb_black_tide` | drowned_abbey | combat | 4+ | 4 | fishman, fishman, fishman, drowned_monk |
| `abb_eel_horror` | drowned_abbey | elite | 1 | 10 | eel_horror |
| `abb_eel_risen` | drowned_abbey | elite | 2 | 10 | eel_horror |
| `abb_eel_deep` | drowned_abbey | elite | 3+ | 6 | eel_horror |
| `abb_eel_and_fisher` | drowned_abbey | elite | 3+ | 10 | eel_horror, fishman |
| `abb_eel_pool` | drowned_abbey | elite | 4+ | 6 | eel_horror, fishman, abyssal_priest |
| `abb_two_eels` | drowned_abbey | elite | 4+ | 4 | eel_horror, eel_horror |
| `boss_tidebound_abbess` | drowned_abbey | boss | 1+ | 1 | tidebound_abbess |
