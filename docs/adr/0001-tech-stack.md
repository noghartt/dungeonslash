# ADR 0001: Tech stack — Vite + TypeScript + Preact + Canvas2D, no game engine

* Status: accepted
* Date: 2026-11-28

## Context

DungeonSlash is a browser game whose gameplay is mostly **management UI** (grid inventory, equipment, skill tree,
shops, tactics) around an **autobattle** that is watched, not controlled. Art must be generated in code (ADR 0002).
Many agents implement it in parallel, so the stack must be one every agent knows well, with few moving parts.

Options considered: Phaser 3 (scenes, tweens, Light2D; UI in canvas is painful, its lighting wants normal maps),
PixiJS (WebGL sprites; needs a tween/UI story anyway), plain Canvas2D + DOM UI.

## Decision

* **Vite 8 + TypeScript 7 (strict)**, pnpm, Vitest; a nix flake dev shell provides Node 22.
* **Preact + @preact/signals** for all UI/HUD (DOM overlay). Inventories, trees and tooltips are far easier and
  more accessible in the DOM.
* **Canvas2D** for the game view at a fixed **640×360** internal resolution, integer-scaled with
  `image-rendering: pixelated`. Lighting, particles and gore are done with offscreen canvases and compositing
  (ADR 0009). No game engine dependency.
* **puppeteer-core** driving the locally installed Chrome for smoke tests and screenshots (`pnpm smoke`).
* Multi-page Vite build: `index.html` (game), `gallery.html` (art review), `jukebox.html` (audio review).

## Consequences

* Full control of the pixel pipeline; nothing hidden behind an engine. We write our own small tween/animation
  helpers.
* The DOM HUD is laid out in the same 640×360 virtual space (scaled with the canvas) so pixel fonts and frames
  stay crisp and aligned with the game view.
* If performance ever requires WebGL (thousands of particles, heavy lighting), the renderer can move to a WebGL2
  backend behind the same scene interface without touching sim or UI.
