# ADR 0024: The limb cliff — a maimed hero fights with what is left

* Status: accepted (user decision, coordinator #3; measured and tuned on the branch that landed it)
* Date: 2026-11-29

## Context

ADR 0023 left the limb cliff as an open design question. Losing the weapon arm took the templar and the gravedigger
to a 0 % fight against the Bone Warden (level 3, three vials and three bandages; 600 fights per origin), and in
play to some 30 turns of "you swing at the skeleton and cut only air": a mangled arm made the hand's items
unusable, a two-hander needed both arms, and what was left was `unarmed_strike` (3–5 + 0.2 × STR). The user decided:
a hero who has lost arms, hands or other parts must still be able to try to fight with what is left. Not a
guaranteed success, but some kind of blunt damage.

The measurement that shaped this ADR: **the weapon arm goes MID-fight in about half of all elite and boss fights**
(ADR 0023: 62–82 % of the dead had lost it). So any rule that lifts an arriving-disarmed hero off 0 % also lifts
every long fight of a whole hero. With the first version of the attacks, whole-hero elite and boss cells rose by
5–8 points (Ossuary L2 elite at level 8 72 → 78 %, Cathedral L1 boss 61 → 69 %, the first elite 67 → 75 %). The
shift barely depended on how strong the attacks were. Fights are won at the end, against an enemy that is already
hurt, so a few points of damage after the arm goes finish it. How well a hero does when he arrives already
disarmed depended on the attacks' strength much more.

## Decision

* **Improvised attacks** (`IMPROVISED_SKILLS` in `src/data/ids.ts`; defs and the rule table in
  `src/data/skills/improvised.ts`; engine in `src/sim/combat/improvised.ts`). They are granted only while the hero
  is **disarmed**: the main-hand weapon cannot be used (no weapon, its arm ruined, a two-hander with no arm at all,
  a one-hander whose other hand is full). Each one needs a body part that still works:

  | id | body needs | acc | damage | riders | cd | priority |
  |---|---|---|---|---|---|---|
  | `punch` | a usable arm | 82 | 0–2 + 0.6 × STR blunt | – | – | 2 |
  | `stump_bash` | a mangled arm, or a severed one without a gripping prosthetic | 78 | 1–3 + 0.7 × STR blunt | stun 10 %; **recoil** 35 %: a light bleed on the stump | 2 | 4 |
  | `kick` | both legs working | 78 | 0–3 + 0.65 × STR blunt, aims low | stagger −150 gauge 40 % | – | 3 |
  | `headbutt` | always | 74 | 0–3 + 0.55 × STR + 0.15 × VIT blunt, aims high | stun 20 %; **recoil** 25 %: 1–3 to the own head, never below 1 HP | 2 | 5 |
  | `bite` | no usable arm | 80 | 0–2 + 0.5 × STR pierce | light bleed 35 % | – | 3 |
  | `shoulder_charge` | both legs working | 72 | 0–3 + 0.6 × STR + 0.2 × VIT blunt | push 1 rank 50 %, stagger −250 50 % | 3 | 6 |

  They are not weapon blows. `physDamage` does not scale them (`scale: 'none'`). Strength does, and Vitality a
  little for the two whole-body blows. They also gain +2 % per level beyond the first (`IMPROVISED_LEVEL_STEP`).
  At 14 Strength (the templar) they hit about as hard as his sword. At 10 (everyone else) they hit like bare
  hands, which keeps the low-Strength hunter and occultist from finding them better than their weapons. The
  fallback rotates through them by priority and cooldown. A tactic rule may name them, and it waits (an `info`)
  until the weapon is lost.
* **Makeshift grips.** A one-handed main-hand weapon whose arm is ruined is taken up by the other hand, when that
  hand works and holds nothing (`OFF_HAND_GRIP`: −15 accuracy, ×0.8 damage). A two-hander with only one arm left
  that has a full grip (not a hook) and nothing else in the hands is swung one-armed (`ONE_ARM_GRIP`: −10 accuracy, ×0.75 damage). A makeshift
  grip strikes but cannot hold a stance or a guard (`riposte_stance`, `dig_in`). With `dig_in` allowed one-armed,
  the gravedigger who loses an arm mid-fight won 15–20 points more of his elite fights.
* **Armless creatures** (`src/sim/combat/enemy-ai.ts`): a creature with arms, none of them working, drops its armed
  skills (swing, thrust, stab, shoot, throw, claw). `enemy_kick`, `enemy_headbutt` and `enemy_bite` take their share
  of its choices. They deal `IMPROVISED_FOE_SHARE` (0.8) of the lost skills' mean damage, and the arm-loss
  penalties still apply on top, so this costs the creature a little and mostly changes what it looks like.
* **Renderers get the body, not just the family.** `SkillDef.bodyAnim` and `skillUsed.bodyAnim` / `skillUsed.limb`
  are new optional fields. `BodyAnim` is `'punch' | 'kick' | 'headbutt' | 'bite' | 'stump_bash' |
  'shoulder_charge' | 'off_hand'`. `limb` is the part used: the stump's arm, the kicking leg, `head`, or `armL` for
  a weapon in the left hand. `unarmed_strike` carries one too. `anim` stays a `SkillAnim`, so the battle scene
  that knows only `slam` and `bite` keeps working.
* **The game is no easier: the difficulty moves.** The elite and boss tiers of `ENEMY_DAMAGE_MULT` go from 1.45 /
  1.55 to 1.62 / 1.6, so the tier means of the reference table return to their frozen values. A hero who keeps his
  arms now pays a little of what a maimed one gets back. The boss tier is set on the Warden's arrivals
  (ADR 0023: a healthy level-3 arrival wins 55–58 %), not on the table.

## Consequences

* Measured (`docs/systems/combat.md` §9, "The limb cliff"). At the Bone Warden, level 3, with the weapon arm
  mangled, the templar / hunter / occultist / gravedigger win **13 / 44 / 27 / 7 %, mean 23 %** (was 0 / 35 / 19 /
  0, mean 14 %). Whole, they win 53 / 53 / 46 / 60, mean 53 % (was 47 %: this boss rises because most of his long
  fights cost an arm). With a mangled leg the mean is 19 % (was 17). `sim:balance --fights 200` reads 0 errors and
  1 warning (was 2): the Cathedral's second-level elites came into band at 62 %. `sim:expeditions` is back on its frozen
  numbers: the first expedition survives 70 %, reaches the boss 58 % and kills it 32 % (was 69 / 58 / 32). A
  healthy level-3 arrival beats the Warden 57 % of the time. The veteran reads 62 / 73 / 49 %, and his
  healthy-standard death share is 27 %, an *edge* inside sampling noise.
* The hunter loses least: his pistol is in the other hand, and his cleaver's bleeds mean nothing to a boss of
  bones. The gravedigger loses most. His fight is the planted shovel (`dig_in`), which needs both arms. Making it
  one-armed moves his whole-hero cells far more than his maimed one, so it was not done.
* `KNOWN_MISSES` changes. The occultist joins the waived first room at 100 %. The Rat Mother's occultist falls under
  the spread (her cell's other pinned origin is the hunter). The Bleeding Saint at level 12 reads 69 % (band
  45–65; her embrace takes arms, and kicking on finishes her). The under-levelled Cathedral rooms read 75.5 %
  (band 65–75). Her own numbers are the next tuning step. The global boss knob belongs to the Warden.
* GDD §4.1 still says that a mangled arm makes "two-handers unusable". That sentence now reads: two-handers work
  one-armed at a penalty, and a free hand takes up a one-hander.
* Not done: changing the off hand mid-fight (dropping a shield to take up the sword), a one-armed stance, and
  improvised attacks for beasts. A beast has no arms to lose, and its bite is already its attack.
