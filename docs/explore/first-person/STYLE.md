# DungeonSlash in first person (2.5D) — style and tech concept

Status: **adopted as the art direction** (merged into `main`); built first as a catalog — see `REPORT.md` for what
was built and measured. Read with `BRIEF.md`,
`docs/ART_DIRECTION.md` (the master palette, lighting, gore and outline rules stay), `docs/GDD.md`.
Code: `src/render/fp/**`, page `/fp-catalog.html` (`src/dev/fp-catalog.ts`).

## 0. Style rules v2 (binding)

All first-person art follows **`docs/ART_DIRECTION.md` §0 "Style rules v2"** (19 numbered rules; reviews cite them as
"v2 #n"). In short, for this renderer:

* **Values**: 4 planes (dark near frame → full-contrast subject → mid masonry → fog), ≥ 60 % of the frame in the
  darkest 3 steps; the focal enemy or a lit opening at the vanishing point is the brightest, most saturated spot.
  The catalog frames are too mid-grey: lower the ambient and unlit stone 1–2 steps.
* **Light**: cold `night` / `teal` ambient against warm torch pools; shadows take the other light's colour; fog
  toward `night[1–2]`; from 4 cells on, silhouettes and light only (no mortar, no texture noise).
* **AO**: dark 2–4 px band at every wall–floor / wall–ceiling seam and corner; a contact ellipse under every
  billboard.
* **Billboards** straight-on at eye level (tops only below `HORIZON_Y`); humans 7–7.5 heads, scale from
  `FP_FOCAL / dist`; ranks 3–4 outline in `night[1]` / `stone[1]` instead of ink; 1 px cold or warm rim.
* **View models** ≤ ¼ of the screen, aimed at the vanishing point, foreshortened, warm-lit from below-right with
  a cold rim; ≤ 1 wind-up frame.
* **Detail density** (#19): enriched, highly detailed art everywhere — big shapes → medium → micro detail
  (cracks, moss, grime, rivets, engravings, drips, cloth folds), grouped inside clear value planes, fading with
  distance, with calm rest areas.
* **Palette**: §4's "no new colours" is superseded by one additive ramp, `night` 0–9 (cold indigo-slate).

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
  y 128 (`HORIZON_Y`, a y-shear pitch; the bottom HUD deck covers floor, not faces). Rooms may pitch the gaze:
  the cathedral nave looks up (horizon 158) so the glass and rose window show, the size-2 boss fight even more
  (horizon 172). Movement is cell to cell with 90° turns (grid crawler); `scenes/ossuary_walk` shows a one-cell step
  with a head bob.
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
5. **World-space lighting** (§5) into a per-pixel RGB light buffer, then the material-preserving relight (the same
   tables as `src/render/pixel/relight.ts`), **fog** and the **palette clamp** fused in one pass (three passes cost
   ~14 ms; the fused pass is tested pixel-for-pixel against `LightMap.apply` + `quantize`). Every pixel of a final
   frame is a master-palette colour. One deliberate deviation: in very hot warm light, stone stays on tan limestone
   (`bone[2–4]`) instead of falling back to pale grey, so close torch pools have no cold core.
6. **Wall shadows**: each light gets a 1-D shadow map over the grid, so pillars, corners and closed doors cast hard
   shadows; gates and raised doors let light through (switchable per scene / per light).

Budget: ≤ 8 ms per frame for the renderer core at 480×270. Measured: 3.5–8.9 ms in Node, 3.8–7.5 ms in headless
Chrome (REPORT.md §4).

## 4. Palette and textures

* **One palette**: the master palette (`src/render/pixel/palette.ts`, ART_DIRECTION §3): the original 82 colours
  plus the v2 `night` ramp (10 colours) for moonlit stone, night sky, cold fog and cold shadows.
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
* **Fog**: distance fog toward a cold violet-black (`stone[1–2]`) with a stepped, Bayer-dithered transition, denser
  near the floor, darkened with the ambient (a pitch-black room's far end must not glow); emissives keep 60 % through
  fog. Fog wisps are alpha billboards blended before the clamp (ART_DIRECTION: fog is the one blended thing).
* Lights per room: 3–12 (`FpLight`), each costs 0.3–1 ms per frame (full-screen torch ≈ 1 ms).
* **Actor light floor** (ART_DIRECTION §7): enemies never sink below ~50 % in battle so the fight reads at light 0.

## 6. Enemies and sprite scale per distance

* Battle ranks become distances: rank 1..4 at `RANK_DIST = 1.5, 2.5, 3.5, 4.5` cells, **fanned** laterally
  (`RANK_LANE = −0.62, +0.66, −0.50, +0.18`) so the four ranks tile the screen without overlapping (measured with
  the real sprites: rank 1 x 27–163, rank 3 163–211, rank 4 210–293, rank 2 291–358 of 480) and the right fifth
  stays free for the weapon view model. The battle hall is 3 cells wide, the camera in the middle row. Wide
  enemies may override their lane (the rat swarm is ~1.3 units wide). Size-2 bosses take two lanes / two ranks:
  they stand at 2.0 centred and fill the frame (the camera pitches up).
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

* **Exploration**: top-left iron plate with the light meter (a burning torch icon whose flame shrinks per band, a
  10-segment bar, the band name) and a counts strip (rations, torches, gold, level); top-right a compass + minimap
  of the level DAG on a parchment card; a slim bottom deck (y 216–270, a centre plaque only): off-hand slot and
  belt quick slots; the view models rise beside it. Below light 25 the screen edges darken.
* **Battle** (as built: `hud/battle.ts`; plates 74 / 60 / 46 / 38 px wide for ranks 1–4, damage numbers ×2 font,
  ×3 for crits, rise and fade over ~1.1 s): top strip (y 0–16) the **turn-order strip** (portraits of the hero and the enemies in ATB order);
  enemy plates float above each enemy (HP bar, part-damage pips, statuses, intent icon), scaled per rank
  (smaller plates further away); **damage numbers** pop at the struck body part; bottom deck: hero panel (HP,
  essence, stress, a mini body diagram), belt, scrolls, speed / pause / flee; the combat log is a 2–3-line
  strip above the deck (2 lines in the battle frames so it crosses only the rank-1 enemy's shins).
* **Inventory overlay** (Dungeonbound-like): the view stays visible in the centre, darkened by a Bayer veil; the iron-framed
  backpack grid (24×24 cells, item silhouettes by size from `docs/systems/items.md`), pockets, belt, secure pouch and
  the equipment doll sit over it; the forge / shop panels use the same frame.

## 10. What changes in the GDD and what stays

* **Stays**: the whole sim (`src/sim/**`), all data, ids, combat rules (ATB, ranks 1–4, body parts, statuses), the
  grid inventory, the level map DAG, light/hunger, the art palette and rules, procedural audio.
* **Changes (presentation only)**: ranks → distances (§6); a room becomes a small grid map generated from the room
  type (corridor + hall; treasure room, shrine, rest alcove, nave) instead of a side-view diorama; the hero is seen
  only through view models and the HUD body diagram (equipment visuals move to the inventory doll and the hands);
  the level map stays a DAG screen between rooms (no free roaming between rooms in the MVP).

## 11. Where it lives (src/render/fp)

| Module | What |
|---|---|
| `types.ts` | shared constants (FP_W/H, FOV, focal, TEX, EYE_HEIGHT, HORIZON_Y, RANK_DIST/LANE/PX_PER_UNIT) and types (FpSprite, FpTexture, FpLight, FpPoint, FpDecals) |
| `core/` | map + ASCII builder, DDA raycast with see-through hits and thin doors, walls / floor / ceiling casting, decals, billboards + points with z-buffer, world light with shadows, fog, fused relight/clamp; `renderFpFrame`, `project` |
| `env/` | 24 textures (13 Ossuary, 11 Cathedral) and 17 props drawn natively per scale; `drawFlame`, `drawSkull` |
| `actors/` | `ossuary/` (skeleton_soldier, ghoul, bone_rat_swarm), `cathedral/` (blood_cultist, executioner, vicar_sanguis, vicar_sanguis_beast); 6 states × 4 ranks, gibs in 8 rotations; `index.ts` dispatches by id |
| `viewmodels/` | longsword, gravedigger_shovel, flintlock_pistol, lantern, torch, grimoire_catalyst; hands per origin; idle / attack / shoot / cast / raise_light |
| `fx/` | falling-sand `SandGrid` (wall + floor modes), ballistic `ParticleSystem`, `GoreWorld`, cellular fire, fog wisps, dust |
| `hud/` | exploration HUD, battle HUD, inventory overlay, 49 item icons at their grid sizes |
| `scenes/` | the composed frames (`FP_SCENES`), staging kit, perf test |
