# ADR 0035: The tutorial — guided tours as data, a spotlight that never hides its subject, hints once

* Status: accepted
* Date: 2026-12-10

## Context

Players said the game explains nothing: a new hunter lands in Gravenhold with a grid inventory, a belt that is the
only thing usable in a fight, a secure pouch, seven attributes, a passive tree, tactics instead of an attack button,
light, hunger, extraction and a costly death — and no word about any of it. The game is played with a mouse, a finger
(ADR 0027), a keyboard and a gamepad (ADR 0033) in a 640×360 view; every existing e2e scenario, smoke run, trailer
and art tool drives the UI headless and must not meet a tour it does not expect.

## Decision

### Three tours and eight hints, as data (`src/ui/tutorial/tours.ts`, `hints.ts`)

* **First steps** (16 steps, in Gravenhold): the village and its buildings, the hero panel, the Gate; the sheet's
  equipment, the grid (drag, rotate, long-press on a phone), the belt, pockets and the pouch; attributes and stats;
  the passive tree; tactics. **Into the dark** (7, at the first level map): the map, room types, light and torches,
  hunger and rations, extraction, what death costs (pouch, Gravedigger debt, permadeath). **First blood** (8, in the
  first fight): autobattle, turn order, enemy plates and intents, the body, belt and scrolls, speed / pause / flee,
  stress, the log.
* A step is `{ id, title, text, anchor?, route?, task? }`. **Anchors are `data-testid`s** (their union is the spotlight;
  `battle-enemy-*` takes every element whose id starts so) — the app's test ids are the tour's map, so a tour breaks
  loudly in e2e when a screen renames one. An info step names its screen (`route`) and the tour goes there when the
  step begins (closing a side screen for the phase's own screen; a refused screen ends the tour).
* **Tasks** wait for the player to do the thing, read from the route and the state (`done(ctx)`): open the sheet,
  drag something into the secure pouch, open the tree, choose the first room. Each has **Show me**, which does it for
  the player through the same paths the UI uses (`navigate`, `game.act(moveItem …)` after a `canPlace` dry run on a
  clone, `game.moveTo`). A task already done when reached is passed; Back skips back over done tasks (it would
  otherwise land on one and bounce forward).
* **Hints** (`wound`, `affliction`, `level_up`, `worn_gear`, `hireling`, `flea_market`, `abbey`, `room_choice`): a
  small card beside the first of its anchors on screen (or under the top strip), "Got it" / "No hints". Shown once,
  never during a tour, only on calm screens (not battle, death, loading); a hint not dismissed leaves with its screen
  and comes back when its moment comes again.
* **Voice**: plain first, gothic second, one to four sentences (unit-tested). Key concepts carry glossary markup
  `{t:id}` / `{t:id|label}` (the ids agreed with the glossary work). They are rendered in ONE place,
  `src/ui/tutorial/text.tsx` `renderTourText`: today a fallback that strips the markup to its words; when the
  glossary's `RichText` lands the body becomes `<RichText text={text} />`.

### When tours come (`src/ui/tutorial/layer.tsx` `checkTriggers`, every 300 ms while the tutorial is on)

A tour starts where it begins (`startsOn`: the village with a hero and no run; the level map; a battle with a fight)
when it was not seen, nothing covers the screen (loading, another window) and no tour runs. Only a player's **first**
tour is offered first ("New to the dark?" — *Show me the way* / *I know the way*, which marks every tour seen); later
tours start by themselves with their own Skip. So a new hunter gets the offer right after New Hunt, before the village
can be used, and an existing player with an old save gets it once, wherever the save resumes.

### The layer: spotlight, card, input

* **Spotlight**: one box at the padded anchor whose shadow dims everything else, framed gilt-in-void with bone corner
  studs (the focus ring's language). An info step dims 72 %, a task 50 % (the screen must stay workable).
* **Card placement** (`place.ts`, pure, tested over a sweep of the view): below, above, right, left of the anchor —
  the first side with room, sliding along it to stay inside the 640×360 view; with no room anywhere, the spot that
  hides the least of the anchor. The card is measured before it is shown. The view is the same 640×360 on a phone,
  so the same rule holds there (checked by `tutorial-phone` on every card).
* **Input**: an info step, the offer and the skip prompt are windows of the **modal stack** (`useModalLayer`, new in
  `src/ui/base/modal.tsx`; the layer carries `ds-modal`): Back answers there first, Tab cycles in the card, the pad's
  focus layer is the card, the main button gets the focus, clicks outside the card are taken. A **key fence** keeps
  every other key from the screen behind (the battle's Space / 1–6 / Enter, the pad's Start), wherever the focus is.
  A **task** joins the stack for Back only (no focus trap, no click blocking, no `ds-modal`): the player works the
  screen with any device while Back still opens the skip prompt. Back / Esc = the **skip prompt** (*Keep going* /
  *Leave this tour* / *Leave all tours*; Back there = keep going); the offer swallows Back (it must be answered).
* **The first fight waits**: the battle tour pauses the fight (`battle.togglePause`) when it starts and resumes it
  when it ends, if it was the one that paused it.

### Progress and switches (`src/app/tutorial.ts`, pure part `tutorial-progress.ts`)

* `Settings.tutorial?: { seen?, hints?, hintsOff? }` (`sim/types.ts`, additive, by interface merging in its own
  block): with the settings, not the save — it belongs to the player, survives New Hunt and permadeath. Sanitised on
  load (unknown ids, duplicates dropped; an empty block is not stored); `SETTINGS_VERSION` unchanged; the General
  tab's Defaults keeps it.
* Settings → **Tutorial**: hints on / off, which tours were seen, **Replay the tutorial** (forgets tours and hints,
  keeps the hints switch; in Gravenhold the first tour starts at once, without the offer). The title shows **Replay
  the tutorial** once any tour was seen; the village has a `?` button that does the same there.
* **Off switch for tools**: `?tutorial=off|on` (session only, never stored) and `__ds.tutorial`
  (`state()`, `set('on' | 'off' | null)`, `start(tour, step?)`, `step(n)`, `end(all?)`, `replay()`); `?tour=<id>&step=N`
  opens a tour at a step at boot (screenshots). **Automation browsers default to off** (`navigator.webdriver`): the
  e2e runner, smoke, the trailer and art tools never meet a tour unless the URL says `?tutorial=on`, with no change to
  any existing scenario or tool. Real players never have `webdriver` set.

### Tests

Unit: `src/app/tutorial.test.ts` (sanitising, marks, offer rule, sequencing incl. Back over done tasks, runtime,
persistence through the settings, the session override), `src/ui/tutorial/place.test.ts` (sides, corners, a sweep of
anchors over the view, the no-room fallback), `text.test.ts` (markup fallback), `tours.test.ts` (content rules, known
glossary ids, hint moments on a real new game). e2e: `tutorial-first-steps` (offer after New Hunt, Esc on the offer,
mouse and Enter, Back, Esc → skip prompt → keep going, the tasks done by hand incl. a real drag into the pouch,
remembered across a reload, Settings → Tutorial, replay without offer, Leave all tours, the flea-market hint, the
title's replay), `tutorial-battle` (the map tour, a room chosen by hand, the fight paused and fenced from Space / 1 /
the pad's Start, A / B on the pad, resumed after), `tutorial-phone` (all three tours by taps on `iphone-landscape`).
All three check on every card that it is visible, inside the view and clear of its spotlight.

## Consequences

* New players are walked through the loop's first hour in about two minutes, and can leave at every step.
* Tours are tied to test ids: renaming one breaks the tutorial scenarios (wanted: the anchor would silently vanish
  otherwise — a missing anchor shows the card centred with no spotlight).
* Show me acts for the player (a real item moved, a real room entered): the tour never fakes a state.
* The trigger is a 300 ms poll, not an event: simple and robust against every way a screen can be reached, at the cost
  of a short delay (≤ 0.3 s) before a tour appears.
* Headless tools see no tutorial by default; anything that wants it must ask (`?tutorial=on`).
* Not verified on real devices or a real pad (headless Chrome emulation, the stub pad of ADR 0033).
