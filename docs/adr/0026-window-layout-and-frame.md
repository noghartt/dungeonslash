# ADR 0026: The game in the window — whole device-pixel layout, a gothic frame in the margin, a wall beyond

* Status: accepted (refines ADR 0009 "integer-scaled, fractional only below 2×" and the stage of ADR 0012)
* Date: 2026-12-01

## Context

A player on the live site saw the top HUD strip run off the right edge (the MENU button cut to "ME") and the game
crowd the window border. Two causes:

* **The HUD strip was wider than the view.** The 640×360 overlay was scaled correctly with the canvas, but the run
  HUD (`src/ui/run`) is one non-wrapping flex row with `overflow: hidden` whose parts all keep their width; once the
  Equip shortcut and wound pips joined it, a hero with two wounds made it 658 px long and the last button was
  clipped by the view. Nothing on the stage side could have caught it.
* **Nothing separated the game from the window.** The stage centred the largest whole-multiple game on flat black;
  a window a little larger than 2× left a few pixels of black at the edges, so the game looked jammed against the
  browser frame. The scale also read `innerWidth/innerHeight` (which would include a scrollbar, should one ever appear), and a
  `devicePixelRatio` change (moving the window to another screen, zoom) that fires no resize was never noticed.

The user asked for every screen size to work, nothing cut or touching the edge, and ideally a rich gothic frame
around the game, drawn in code like the rest of the art.

## Decision

* **Layout policy** (`src/render/frame/layout.ts`, pure, `computeLayout(viewW, viewH, dpr)`):
  * the scale is counted in device pixels per view pixel; from 2 up it is the **largest whole number that fits the
    game with at least the slim band around it** — the game is always framed, so a window that is an exact
    multiple (fullscreen 1920×1080 → 2×, 2560×1440 → 3×) gives up one scale step for the frame (amended at the
    user's request: the frame is part of the look). Only a window of exactly 2× (1280×720) stays bare, because the
    game never drops below 2 whole device pixels for a frame;
  * the margin left over picks the frame: the **full band** (16 view px; its candles, crest, sconces and pendant
    stick out a further 14 px on each axis that has room for them), the **slim band** (8), a **hairline** (3), or
    none;
  * between 1 and 2 device px the scale is fractional (pixelated, as before) and sized for the game *and* the
    widest band that keeps it at ≥ 1 device px; below 1 device px the bare game fills the window. Fractional scales
    snap down to 1/40, which keeps both sides of the game rect whole device pixels;
  * the game rect is placed on whole device pixels; it always lies inside the window.
  `computeScale` (stage.ts) is now `computeLayout(…).scale`.
* **The stage** measures the layout viewport (`documentElement.clientWidth/Height`, capped by `innerWidth/Height`),
  re-lays out on `resize` and on a `matchMedia('(resolution: …dppx)')` change, and exposes `stage.layout`
  (`__ds.stage.layout()`). Canvas and Preact overlay still share one rect and one transform, so every pointer
  mapping (`stage.toView`, `viewRect`, the inventory's `toView` / `stageScale`, tooltips, modals) is unchanged.
* **The frame layer** (`src/render/frame/layer.ts`): one canvas behind the stage covering the window **in whole view
  pixels on the game's own pixel grid**, CSS-scaled by the same factor with nearest-neighbour sampling, so the
  frame's pixels are the game's pixels. It is repainted only when the grid or the frame tier changes; during a
  burst of resizes (a window being dragged) the last picture is stretched into place and repainted when the burst
  settles. A repaint costs 5–15 ms at common sizes (≈ 40 ms for the largest grids).
* **The art** (`art.ts`, `wall.ts`, DOM-free, master palette, gallery `#frame`): a height/material grid shaded from
  its neighbours with the key light upper left, so carving reads the same on every side — an iron rim with rivets,
  a trefoil blind arcade (top, bottom) and twisted colonettes (sides) in carved stone on a hue-shifted ramp (night
  darks into neutral stone lights, v2 #10), a gilt bead fillet against the game, iron-bound corner blocks with
  skulls, an eye-sigil keystone (the frame's only crimson, v2 #3) under a gabled crest, a MEMENTO MORI bronze
  tablet with a skull-and-femurs pendant, rosette bosses, and candles / sconces whose flames (the only near-white,
  v2 #4) cast stepped warm light with dithered band edges (v2 #13) on the frame and the wall. The wall is dark
  irregular ashlar centred on the game with a contact shadow and a vignette that sinks toward the window edges
  without going flat black.
* **The run HUD strip** (`src/ui/run`) fits the view in every state: gaps and the light meter tightened, at most two
  wound pips (+N, the tooltip lists all), and the dungeon name is the part that gives way last.
* **Guard**: `scripts/scenarios/shell-layout.mjs` sweeps eight viewports (game inside the window, overlay scaled
  with the canvas, no UI element outside the view, the HUD strip never overflowing with four wounds) and drags an
  item and checks a tooltip at an offset 2× layout and a fractional one; `layout.test.ts` covers 23 viewports.

## Consequences

* The frame appears at every size from 2× up except a window of exactly 2×; its size changes in steps with the
  window: usually the full ornate frame, sometimes a slim band. Fullscreen costs one scale step for it.
* e2e scenarios keep running at 1280×720, an exact 2×: the game sits at (0, 0) with no frame, as before.
* The wall and frame are static (no candle flicker): one paint per size, no per-frame cost.
* A portrait phone shows the game in a band across the middle with the wall above and below; the game is never
  rotated or cropped.
