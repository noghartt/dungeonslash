# ADR 0009: 640×360 Canvas2D renderer, 2.5D side-view dioramas, compositing-based lighting

* Status: accepted
* Date: 2026-11-28

## Context

"2.5D pixel art", dark low-light dungeons with great detail, gore, Darkest Dungeon / Blasphemous / Castlevania feel.

## Decision

* Internal resolution 640×360, integer-scaled (fractional only when the window is smaller than 2×).
* **2.5D** = side-view dioramas with depth: parallax back layers (vaults, arches, stained glass), back wall,
  perspective floor (rows drawn with vertical scaling), props at depth, actors, foreground silhouettes (pillars,
  chains, cages) with parallax, volumetric light shafts and fog. The level map is a hand-drawn-looking parchment /
  bone-inlaid DAG.
* **Lighting**: scene drawn fully lit into a buffer; a light map (ambient darkness + additive stepped radial lights:
  torch, candles, spells, muzzle flashes) is multiplied over it, with ordered dithering at band edges for a pixel
  look. The hero's torch radius follows the run's light meter.
* **Scene interface**: `{ enter(ctx), update(dtMs), render(g), exit() }` on a single main loop
  (`requestAnimationFrame`, fixed-step updates).
* **Gore and juice**: particle system (blood droplets, mist, gibs), persistent decals on the floor buffer,
  screen shake, hit-stop, flashes; all scaled by the gore/shake settings.

## Consequences

* Simple, fast, fully pixel-controlled. Heavy effects must use cached offscreen canvases.
