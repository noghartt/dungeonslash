# DungeonSlash in first person (2.5D) — style and tech concept

Status: exploration (branch `explore/first-person-catalog-durable`). Not adopted. Read with `BRIEF.md`,
`docs/ART_DIRECTION.md` (the master palette, lighting, gore and outline rules stay), `docs/GDD.md`.
Code: `src/render/fp/**`, page `/fp-catalog.html` (`src/dev/fp-catalog.ts`).

## 1. The idea

The same game — same sim, same rules, same autobattle, same grid inventory — seen through the hunter's eyes. Barony /
Eye of the Beholder / Wolfenstein lineage for the space (a grid dungeon, textured walls, floor and ceiling casting,
billboards), Noita for the matter (blood that sprays, runs down the stones and pools; bone chips that bounce; embers),
Dungeonbound for the overlay inventory over the view, and the gothic detail of Blasphemous / Bloodborne / Darkest
Dungeon in every texture. The hero never moves during a fight: the four enemy ranks stand at four distances.

## 2. Resolution and camera

* **Internal resolution 480×270** (16:9), integer-scaled ×4 to 1920×1080 (×2 to 960×540, ×3 to 1440×810).
  Why not 640×360: a raycaster+floor caster costs per pixel (480×270 = 56 % of the pixels), and chunkier pixels
  read as deliberate pixel art in first person (textures magnify near the camera anyway); 320×180 is too coarse
  for rank-4 enemies (≈ 50 px tall) to show a severed arm or a gouged eye. 480×270 keeps the 3×5 font legible
  and the rank-4 enemy at ~65 px, roughly the side-view's actor size.
* **Camera**: horizontal FOV 70° (`FP_FOV`), focal `FP_FOCAL` ≈ 343 px, eye height 0.5 (`EYE_HEIGHT`), horizon at
  y 128 (`HORIZON_Y`, a y-shear pitch; the bottom HUD deck covers floor, not faces). Movement is cell to cell with
  90° turns (grid crawler); the catalog only shows still / animated frames.
* **Grid**: one cell = 1 × 1 world units (~2 m), **64 texels per unit** (`TEX`). Wall height per biome:
  Ossuary 1.0–1.25 (low catacomb vaults), Crimson Cathedral 2–3 (tall nave). Walls are stacks of 64×64 tiles,
  bottom tile first (base course / dado, then wall, then frieze / glass), repeated upward.

## 3. Renderer (src/render/fp/core)

1. **DDA raycast per column** against the cell grid; per column it keeps a list of hits so **see-through texels**
   (alpha 0: iron gates, arches, broken masonry, window tracery) show what lies behind (painter's order back to
   front). **Thin walls** (doors, gates) sit in the middle of a cell (Wolfenstein offset).
2. **Floor and ceiling casting** per row (horizontal spans), textured per cell (floor map + ceiling map), with a
   world-space **floor decal layer** (persistent blood, wax, debris; 64 texels per cell) sampled over the floor.
3. **Billboards** (`FpSprite`): props, enemies, gibs, particles, flames; depth-sorted back to front, clipped
   per column by the **z-buffer**; scale = `(FP_FOCAL / d) / pxPerUnit` — exactly 1:1 when the sprite was authored
   for that distance (the enemy at a rank distance always draws 1:1, no resampling noise).
4. **G-buffer per pixel**: albedo (palette colours, fully lit), world position / depth, a normal class
   (N/S/E/W wall, floor, ceiling, billboard), emissive mask, actor mask (light floor).
5. **World-space lighting** (§5) into a per-pixel RGB light buffer, then `LightMap.apply` (material-preserving
   relight from `src/render/pixel/relight.ts`), then emissives, then **fog**, then **palette clamp**. Every pixel
   of a final frame is a master-palette colour.

Budget: ≤ 8 ms per frame in the browser for the renderer core at 480×270 (measured, see REPORT.md).

## 4. Palette and textures

* **One palette**: the 82-colour master palette (`src/render/pixel/palette.ts`, ART_DIRECTION §3). No new colours.
* Textures are generated in TypeScript with `prng` / `fbm2` noise, drawn into `PixelBuffer`s at **64×64** (walls,
  floors, ceilings), **no outlines** on architecture (ART_DIRECTION §5), light from the upper left baked as a gentle
  bevel only (the world lights do the rest). Keep wear noise under half a ramp step (relight mottle rule).
* **Ossuary**: walls of stacked femur heads and skull courses, skull niches with candle stubs, catacomb brick
  (running bond, mortar `stone[2]`), loculi (burial shelves with shrouded bodies), crypt doors (iron-banded oak),
  iron gates (see-through), pointed arches; floors of worn flagstones with bone grit and drains; ceilings of
  ribbed barrel vault with soot. Props: coffins (closed / broken), candle clusters with wax puddles, bone piles,
  skull pyramids, iron sconces with pitch torches, gibbet cage, chains, treasure chest, shrine, campfire.
* **Crimson Cathedral**: red marble and blood-stained ashlar, **blood-red stained-glass lancets** (emissive
  `blood`/`violet`/`gold` glass with lead cames, a cold moon behind), clustered columns, pews, crimson banners with
  the eye sigil, an altar with candelabra, flagellant hooks with chains, blood channels in the floor, a rose window;
  floors of red and black checker marble; ceilings of rib vaults with tarnished gilt bosses; shadows lean `violet`.

## 5. Light, fog and the light meter

* Every light is a **point in world space** (`FpLight`: x, y, z, radius in cells, colour, flicker, seed). Per
  pixel: `ambient + Σ stepped(falloff(dist)) · colour · facing`, stepped into 6–7 bands with Bayer-dithered edges
  (ART_DIRECTION §7: the same stepped, dithered falloff, but measured in world space so a torch pool lies flat on
  the floor and climbs the walls correctly).
* **The hero's light** sits at the camera (held torch or lantern, slightly right and below the eye). Its radius
  follows the run's light meter: `r = 1.2 + 4.8·m` cells (`m = light/100`), none at 0. Bands (GDD §9.1):
  radiant ≥ 76 (every sconce and candle burns), dim ≥ 51, shadowy ≥ 26 (sconces dimmer, half the candles out),
  dark ≥ 1 (sconces out, a guttering candle or two), pitch black 0 (no hero light; only emissives, the moon through
  glass and the enemies' eyes).
* **Fog**: distance fog toward a cold violet-black (`stone[1–2]`) with a dithered transition, denser near the floor;
  fog wisps as blended billboards (ART_DIRECTION: fog is the one blended thing, clamped to palette after).
* **Actor light floor** (ART_DIRECTION §7): enemies never sink below ~50 % in battle so the fight reads at light 0.

## 6. Enemies and sprite scale per distance

* Battle ranks become distances: rank 1..4 at `RANK_DIST = 1.5, 2.5, 3.5, 4.5` cells, staggered laterally
  (`RANK_LANE`) so a rank does not fully hide the one behind. Size-2 bosses take two lanes / two ranks: they stand
  at 2.0 centred and fill the frame.
* Pixels per world unit at rank r: `FP_FOCAL / RANK_DIST[r]` ≈ 229 / 137 / 98 / 76. A 0.85-unit human is
  **194 / 117 / 83 / 65 px** tall. Every enemy is **generated natively at each of the 4 sizes** (rig / generator with a
  scale parameter, not a resampled bitmap), so details, outlines (1 px ink) and dither stay crisp at every rank.
* Frames per enemy and rank: `idle` (loop, 8–12 fps), `hit` (bone-white flash, recoil), `dismembered` (severed arm;
  `decapitated`; `eye_gouged`), `dead` (collapsed on the floor). Gibs (head, arm) are separate sprites for the fx
  layer. Bosses: `vicar_sanguis` human (robed priest with a blood-soaked cane-axe) and beast (hulking werewolf-like
  form, size 2).
* Enemies face the camera (front / three-quarter view), not side view: the front view shows both arms, both eyes and
  the head, which is exactly what dismemberment needs.

## 7. View models

* Screen space, lower corners: main hand bottom-right, off hand bottom-left, drawn after world lighting, lit by
  the hero's own light (warm, ≥ 70 %) so they read; 1 px ink outline; a two-handed weapon (shovel) is held by both
  hands in the lower centre-right.
* Weapons: `longsword`, `gravedigger_shovel`, `flintlock_pistol`, `lantern`, `torch`, `grimoire_catalyst`
  (+ gloved / bare hands for each origin). Sizes: a one-hand weapon view model ~110–170 px tall.
* Animation (8–12 fps, round positions): idle sway (breath bob 1–2 px, slow figure-eight), `attack` (wind-up →
  strike with a smear crescent → recover; the sword sweeps across the frame), `shoot` (pistol recoil + muzzle
  flash that lights the scene for ~160 ms), `cast` (grimoire pages flip, violet glow), torch/lantern flame
  emissive with flicker.

## 8. Gore, particles and fluids (Noita flavour)

* **Falling sand in texture space**: walls and floors carry a decal grid at 64 texels per cell. Blood is a liquid
  cellular automaton (falls, slides diagonally, spreads sideways on flat floor, thins, clots over time to
  `blood[1–2]`), so a spray that hits a wall runs down it in rivulets and pools at its foot; bone chips and dust
  are powder (fall, pile, stop). Deterministic: the sim is stepped at a fixed 60 Hz from a seed, so `?t=` gives
  the same picture.
* **Ballistic 3D particles**: droplets (with a 1 px streak), mist puffs, bone chips and gibs fly in world space,
  bounce once, and **deposit** into the wall/floor decal grid where they land. Embers rise from fires, sparks from
  iron. Drawn as z-buffered points / tiny billboards; emissive for embers and sparks.
* **Fire**: flame billboards (torches, candles, campfire) animated in a small cellular fire (heat field → `gold`
  ramp), emissive, with matching `FpLight`s.
* Blood colours, decal persistence and the gore setting (`off | reduced | full`) follow ART_DIRECTION §8.

## 9. HUD (exploration and battle)

* **Exploration**: top-left light meter (a burning torch icon with the band name), depth / level, rations, torches,
  gold; top-right a compass + minimap of the level DAG (a small parchment card); bottom deck (y 216–270, 54 px):
  belt quick slots and the off-hand icon; the view models rise above the deck.
* **Battle**: top strip (y 0–16) the **turn-order strip** (portraits of the hero and the enemies in ATB order);
  enemy plates float above each enemy (HP bar, part-damage pips, statuses, intent icon), scaled per rank
  (smaller plates further away); **damage numbers** pop at the struck body part; bottom deck: hero panel (HP,
  essence, stress, a mini body diagram), belt, scrolls, speed / pause / flee; the combat log is a 3-line
  strip above the deck that fades.
* **Inventory overlay** (Dungeonbound-like): the view stays visible, darkened and blurred-by-dither; the iron-framed
  backpack grid (24×24 cells, item silhouettes by size from `docs/systems/items.md`), pockets, belt, secure pouch and
  the equipment doll sit over it; the forge / shop panels use the same frame.

## 10. What changes in the GDD and what stays

* **Stays**: the whole sim (`src/sim/**`), all data, ids, combat rules (ATB, ranks 1–4, body parts, statuses), the
  grid inventory, the level map DAG, light/hunger, the art palette and rules, procedural audio.
* **Changes (presentation only)**: ranks → distances (§6); a room becomes a small grid map generated from the room
  type (corridor + hall; treasure room, shrine, rest alcove, nave) instead of a side-view diorama; the hero is seen
  only through view models and the HUD body diagram (equipment visuals move to the inventory doll and the hands);
  the level map stays a DAG screen between rooms (no free roaming between rooms in the MVP).
