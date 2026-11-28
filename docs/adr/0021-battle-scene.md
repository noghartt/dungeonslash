# ADR 0021: The battle scene — sim one action ahead, a pure timeline, a presenter, scene-owned sound

* Status: accepted (implements ADR 0004, 0009 and 0017 for fights)
* Date: 2026-11-28

## Context

The sim resolves a whole turn per call (ADR 0015); the player must *watch* it: walk-in, swing, impact, blood, numbers,
sound, HUD bars dropping at the moment of the blow. Pausing, 1×/2×/4× speed and skipping must never change an
outcome, a save may be taken at any moment, and the HUD (Preact) and the canvas (art, FX, sound) are written by
different workers. Code: `src/render/scenes/battle/`, HUD `src/ui/battle/`, screen `src/ui/screens/battle.tsx`.

## Decision

* **The sim runs one action ahead; the presentation lags behind it.** `BattleSession` (`session.ts`) asks for the
  next action through the game controller (`game.advanceCombat()`, `driver.ts`) only when nothing is playing, nothing
  is queued, the fight is not paused and the battle screen is showing. The events come back on `appEvents 'combat'`
  and are queued as batches. The store is therefore always the fight *as resolved*, and a save or a reload between any
  two frames is valid; a fight resumed from a save waits paused ("The fight goes on.") until the player looks at it.
* **A batch becomes a pure timeline** (`timeline.ts`): `buildTimeline(events, ctx)` returns cues `{t, op}` (focus,
  anim, move, event, banner, end) from the events and the actors' animation timings, in ms at 1×. It decides *when*,
  never *what*: every event of the batch becomes exactly one `event` cue in the sim's order (tested), so the
  presentation cannot change or lose a state change.
* **A presenter plays it** (`presenter.ts`): runs due cues once and in order on a clock the caller scales (speed),
  stops when not advanced (pause), and `skip()` runs what is left at once with `instant = true`: state is applied, sound
  and flourish are dropped.
* **The HUD reads the presented fight, not the resolved one.** `applyEvent` (`view.ts`) moves a working `BattleView`
  forward cue by cue, published as signals (`view`, `log`, `banner`, `rule`, `spent`…); bars, belt stacks and scroll
  charges change when the blow lands on screen. When a timeline ends, the view is replaced by the state at rest
  (`rest`), re-read live so orders given during the animation are not lost. Layout numbers (floor 270, slots, plate
  heights, HUD-safe strips) live in `layout.ts`, shared by scene and HUD (ADR 0018).
* **The scene owns combat sound timing**: when it presents an event it calls `playCues(combatCue(event, combatants))`
  and keeps the cancel handles (≤ 48), cancelled on skip, rebuild and exit (ADR 0017: `combatSfx: false`). Skipped events
  are silent by design.
* **Hit-stop is a clock split**: `update(dt)` returns `fx` (particles keep running) and `action` (actors and timeline,
  scaled by the FX system's `timeScale`, 0 during an impact freeze).
* **Seams to the art areas.** The room is `createBattleBackdrop` (`backdrop-port.ts`) over `src/render/env`'s
  `createBackdrop`: four steps (`begin` → draw decals and actors into the albedo → `addHeroLight` → `finish`) with a reused frame buffer, the hero's lantern snapped
  to a 4 px grid so footprints stay cached, and fixtures that follow the light meter (ADR 0018). Blood, sparks and
  numbers come from `fxForCombatEvent` / `playFx` (`src/render/fx`) fed an `EventLook` (combatants, the batch, side
  tests). Actors are `ActorSprite`s (ADR 0018) created through the registry; the scene maps sim part conditions to
  `PartVisual`, severs parts into gibs, and plays `transform` for phase changes.
* **Shared frames are read-only.** Ossuary sprite frames come from art-ossuary's shared cache (`FRAMES` in `sprites/ossuary/actor.ts`, 32 MB
  of trimmed frames; the scene clears it on exit; the hero and the Cathedral sprites cache elsewhere) and head crops for plates and the portrait are shared canvases: consumers never draw
  into them. A lit frame is composed at most 15 times a second (or at once on an impact); other ticks re-present the
  cached picture with the shake offset.
* **Debug and test hooks**: `data-*` on `battle-hud` (busy, paused, speed, turn, outcome), `window.__dsBattle`
  (`state`, `pauseAfter(type, ms)`, `perf`, `bench`); scenarios `battle-basic`, `-commands`, `-gore`, `-resume`.

## Consequences

* Speed, pause and skip are free and safe; resume after a reload needs no animation state in the save.
* The HUD can briefly disagree with `__ds.state()` (the store is one action ahead); e2e assertions about fights must
  wait for `data-busy="false"`.
* Two copies of "what a combatant looks like" exist, the sim's `Combatant` and the presented `BattleView`; `applyEvent`
  must keep up with every new event type or the HUD drifts until the next rest (a sync at rest bounds the error).
* A sound belongs to the scene that animates it: any other host of `advanceCombat` (a headless runner) is silent
  unless it plays cues itself.
* The 15 fps lit frame and the shared caches are a deliberate performance trade; the `perf()` hook measures it, the
  numbers belong to Phase 4.
