# ADR 0025: First-person view adopted — the fp renderer at the stage's 640×360, adapters between scenes and art

* Status: accepted (supersedes the side-view staging of ADR 0009 and the scene half of ADR 0021 for the dungeon;
  the sim, the session / timeline / presenter of ADR 0021 and the app shell of ADR 0012 are unchanged; amended by
  ADR 0036: the adapters ask the v2 pack first and fall back to this art per asset)
* Date: 2026-11-29

## Context

The exploration `docs/explore/first-person/` built a 2.5D raycast renderer (`src/render/fp`, catalog page
`/fp-catalog.html`, 480×270) and recommended keeping the side view for the MVP. The user decided otherwise: the game
is a first-person gothic dungeon (Castlevania / Bloodborne / Blasphemous), richly detailed. The catalog was merged
into `main`, but the game itself (`src/render/scenes`, `src/app`) still drew the side-view dioramas on a 640×360
stage under a Preact UI laid out in 640×360 virtual pixels (ADR 0001, 0009, 0012). A dozen art workers were
rewriting `src/render/fp/**` at the same time, each behind an API that did not exist yet.

Three things had to be decided: the internal resolution, how the UI sits over the view, and how the scenes talk to
art that is still moving.

## Decision

* **The game renders the fp view at the stage's 640×360 with the catalog's focal length** (`FP_FOCAL`, ≈ 343 px).
  It is not a rescale of the 480×270 frames: the same pixels per world unit, a wider field of view (≈ 86° instead
  of 70°), horizon row 172. Consequences that make it the choice:
  * every billboard authored for a rank distance still blits 1:1 (no resampling of enemies, props or flames);
  * one renderer pixel is one UI pixel: no mixed pixel sizes, the whole frame scales by whole multiples as before
    (`computeScale` untouched), dither patterns never moiré;
  * the Preact UI overlays unchanged; no screen had to be laid out again, the e2e scenarios stayed valid.
  Rejected: 480×270 scaled 4/3 into the stage (uneven pixels, Bayer moiré); a 480×270 canvas under a 640×360 UI
  (two pixel sizes, one of them fractional at most window sizes); a 480×270 window inside a 640×360 frame (a
  quarter of the width lost); raising `FP_W` to 640 (every catalog frame, test and view model is authored at 480).
  Cost: 1.78× the pixels. Measured in headless Chrome on an M4 Pro: 10–12 ms per composed frame in a fight (core
  8–10 ms), composed at 15 fps and presented from a cached canvas in between — under 20 % of a core.
* **Screen-space passes are size-agnostic**: anything drawn over the frame (view models, hero auras, mind effects)
  uses `frame.w` / `frame.h`. `FpCamera.cx` says where the view axis is for `project` / `unproject`;
  `Stage.reframe(w, h, horizon)` (fp/scenes/kit) re-frames a staging without touching what was placed. View models
  authored in the 480×270 box hang from the game frame's bottom corners (`handOffset`).
* **The HUD stays Preact; the canvas draws the world.** Bars, plates, deck, log, prompts and inventories are
  `src/ui`. The canvas adds only what is pinned to the world or the moment: damage numbers and outcome words at the
  wound, the turn marker, edge pulses. `render/scenes/battle/layout.ts` keeps its names (`STAGE`, `slotX`,
  `platePosition`) and now answers with projected spots; the scene publishes head positions in `battle.heights`.
* **Ranks are distances** (STYLE.md §6): rank 1–4 at 1.5 / 2.5 / 3.5 / 4.5 cells, fanned by `RANK_LANE`; a size-2
  boss on the axis; allies at the left edge. A melee attacker steps to 1.05 cells; the hero's own step is a lean of
  the camera. The hero is hands, weapon and light; clips without hands (kick, headbutt, bite, a blow taken, death)
  move the view (`bodyLurch`).
* **Scenes talk to art through adapters** (`src/render/scenes/fp/`), one file per seam, so an art API can land or
  change without touching a scene:

  | Adapter | Scene asks | Behind it |
  |---|---|---|
  | `place.ts` | the place of the game state, staged for a light value | fp/scenes `stagePlace` (env): room type × dungeon, seed / variant / room state, a free lane for the fan |
  | `actors.ts` | this creature at this battle rank, in this pose, as wounded as the presented combatant; clip timings; part anchors; gibs; face chips | fp/actors registry: `renderFpActor`, `fpActorClip`, `fpBodyFromCombatant` |
  | `hero.ts` | the hero's look from `Hero` + presented limbs, statuses, buffs; the clip of an action from its events (`skillUsed.bodyAnim / limb`, spell, item); the view's layers, lights and camera part | fp/viewmodels: `deriveHeroAppearance`, `heroClip`, `renderHeroView` |
  | `effects.ts` | "this happened there": hits, whole spells from the cast gesture, fields, auras, dissolves, hero screen auras | fp/fx/combat: `fxFrame`, `fxAreaFrame`, `spellAttackFrame`, `drawScreenFx` |
  | `common.ts` | how a frame is lit, edge pulses, the mind's hold on the picture and on the hands | fp/fx/mind: `mindFxOf`, `applyMindFx`, `mindStinger`, `mindSway` |
  | `gore.ts` | blood the scene itself puts down (pools), by the gore setting | fp/fx `GoreWorld` |
  | `warmup.ts` | everything a dungeon level will ask for, as small steps with an urgency | the same adapter calls the scenes make |

  The look of the hero and of the place is DERIVED every composed frame from the sim state (equipment, coating,
  limbs as presented by the fight, stress, Death's Door, the light meter): nothing visual is stored.
* **Light is the hero's.** The hero light is added by the scene, not by the room: a pool at the eye whose radius
  follows the light meter and whose colour, steadiness and strength follow the light source carried, the flame in
  the hand (or at the belt), and the glow of a coated blade. fp/core resolves stone in cold light to the `night`
  ramp and fogs toward night (style rules v2): warm pools on indigo stone.
* **Gore is the room's.** One `GoreWorld` per fight on the room's map, fed by the sim's `gore` / `dismember`
  events at the wounded part's world point; decals stay for the fight.
* **A loading screen warms the art** (`src/app/loading.ts`, `warm.ts`, `scenes/loading.ts`): procedural art is made
  on first use and cached; made mid-fight it costs frames. Jobs are lists of small steps run in ≤ 10 ms slices: at
  boot (tables, title) and whenever the hero stands in a dungeon level whose stones, halls, hands and creatures
  were not made this session. The screen waits only for what the first frames need (the stones, one hall, a few
  cels of the hands at rest, every creature standing at every rank: about a second); the rest — every cel of every
  pose, the other halls, the hands' clips, some seven seconds of work for a level today — is made afterwards in
  the background, 5 ms per frame, in the order a fight shows it. What is not made in time is made when first
  shown. While a job runs the stage shows the loading scene (a candle niche relit by its flame, a bar of blood)
  and the screen stays mounted but hidden, so state reads work and nothing can be clicked. A step that throws is
  reported and skipped: warming is an optimisation, never a gate.
* **Settings reach every adapter.** Gore `off` / `reduced` / `full` is passed to place stains, the gore world, every
  fx sample and the scenes' own pools (one policy: none / a small stain at once / poured over time); screen shake
  off stills the shakes, the flinch of the view and the mind's moving passes.

## Consequences

* The side-view battle and room scenes are gone from the game; `src/render/env`, `src/render/sprites`,
  `src/render/fx` remain for the title, the village, the level map, the hero's HUD portrait (the paper doll still
  shows gear the first person cannot) and `fxForCombatEvent`'s wording of numbers and words.
* Far ranks are small and depth occludes (REPORT.md §5): plates, the fan and the turn marker carry readability.
  Rank 4's plate rides above rank 3's; a boss's bar is fixed.
* Entering a dungeon costs a loading screen of about a second (tools wait on the screen behind it with 5 s
  timeouts: what it waits for must stay small) and some seconds of background work. e2e scenarios wait on test ids
  as before; `__ds.loading()` tells tools a job is running; `?loading=N` pins the screen for screenshots
  and `?dungeon=&room=&choice=` walks a new game into a room or a fight.
* The adapters are thin now (every art API landed during this work); they stay the only place where scenes name
  art functions, so the art can keep changing behind them. A creature without art of its own borrows a billboard
  inside the registry, not in the scenes.
* The view-model cache is keyed by the light value: the hands are rendered for six light grades (`viewLight`), not
  for every point the torch burns down, and the mind's sway is applied at blit time.
* Performance headroom on slow devices is thin (a full frame is ~12 ms on a fast laptop). Next levers: cache the
  static light pass per room (the camera stands still in a fight), skip rows under opaque HUD strips.
