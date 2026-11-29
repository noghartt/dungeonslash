# DungeonSlash in first person (2.5D): exploration report

Branch `explore/first-person-catalog-durable` (from `main` @ 388e2d5 + the brief commit 21eee5e, with the art-kit
branch `pi-durable/1795892257621-sw28-0` merged in for the master palette and pixel toolkit). Nothing was merged
into `main`, nothing pushed. Concept and rules: `STYLE.md`. Page: `/fp-catalog.html`.

## 1. What was built

All art is generated in TypeScript at runtime, all frames are deterministic (`?t=` freezes them) and 100 % on the
82-colour master palette.

| Area | Code | Content |
|---|---|---|
| Renderer core | `src/render/fp/core` | Grid map with tile-stack walls of any height, thin doors and gates, ASCII map builder. DDA raycast that continues through see-through texels (gates, arches, tracery). Textured walls, floor and ceiling casting, floor and per-face wall decals. Depth-sorted billboards clipped per column and per pixel, z-buffered particles with streaks. World-space point lights stepped into 6 bands with Bayer edges, wall shadows. Stepped fog, fused relight + fog + palette clamp. `project` / `unproject` helpers. 70+ tests. |
| Environments | `src/render/fp/env` | Ossuary: bone wall, skull niche, catacomb brick and base, loculi, crypt door, iron gate, arch opening, pillar, flagstone (+ drain), barrel vault, ceiling of skulls. Crimson Cathedral: red marble and blood-stained ashlar, wainscot, stained-glass lancet (64×128, emissive), rose window, column cluster, banner wall, flagellant hooks, checker marble, blood channel, rib vault. 17 props drawn natively per scale (coffins, candles, bone pile, skull pyramid, sconce, gibbet, chests, shrine, chain, pew, altar, candelabra, banner, censer, flagellant hook). |
| Enemies | `src/render/fp/actors` | Front-view billboards: `skeleton_soldier`, `ghoul`, `bone_rat_swarm`, `blood_cultist`, `executioner`, boss `vicar_sanguis` (human) and `vicar_sanguis_beast` (size 2). Each is generated natively at the 4 rank sizes (no bitmap resampling) in 6 states: idle (loop), hit, severed_arm, decapitated, eye_gouged, dead. Head and arm gibs in 8 rotations. |
| View models | `src/render/fp/viewmodels` | Longsword, gravedigger shovel (2H), flintlock pistol (muzzle flash lights the room), lantern (belt-hung or raised), torch, grimoire. Hands and sleeves for templar / hunter / occultist / gravedigger. Idle sway, attack with smear, shoot, cast, raise_light, all at 10 fps. |
| Particles / fluids | `src/render/fp/fx` | Noita-style falling-sand `SandGrid`: blood runs down wall faces in rivulets and pools on floors, then clots and dries over ~15 s; ichor, bone chips, dust, wax, embers. Only awake 16×16 chunks are stepped. Ballistic particles that deposit into the sand grids. `GoreWorld` (bursts, arterial pulses, gibs, gore settings off / reduced / full). Cellular fire (torch, candle, brazier, campfire). Fog wisps and dust motes. 58 tests. |
| HUD | `src/render/fp/hud` | Exploration HUD (light meter, counts, compass, parchment minimap of the level DAG, slim belt deck). Battle HUD (turn-order strip, rank-scaled enemy plates with part pips, damage numbers, hero panel with body diagram, belt, scrolls, controls, gory 2-line log). Dungeonbound-like inventory overlay (equipment doll, rucksack grid, pockets, belt, reliquary pouch, held item and tooltip). 49 item icons at their real grid sizes. |
| Scenes | `src/render/fp/scenes` | 12 composed 480×270 frames (below), a staging kit, and a perf test. |
| Catalog page | `fp-catalog.html`, `src/dev/fp-catalog.ts` | Gallery contract (`window.__gallery`, `canvas[data-asset]`, `#group`, `?t=`) plus `window.__fpPerf` (per-entry draw time). Collects every `src/render/fp/**/catalog.ts`. Groups: scenes, textures, props, enemies, viewmodels, particles, hud, core. 174 assets. |
| Build config | `vite.config.ts` | **One line** changed: `fpCatalog: r('./fp-catalog.html')` added to `rollupOptions.input`. |

Shared contracts: `src/render/fp/types.ts` is new (owned by this exploration). `src/sim/**`, `src/data/**`,
`src/app/**`, `src/ui/**`, `scripts/**` and `src/render/pixel/**` are unchanged.

Size: about 25 k lines under `src/render/fp` + `src/dev/fp-catalog.ts`, tests and catalog files included.

Verification at the end: `typecheck` ok, `test` 701 passed (55 files), `check:boundaries` ok, `build` ok,
`art:check --page /fp-catalog.html --determinism` 174 assets with 0 errors, 0 warnings, 0 page errors and
identical pixels on a second render. `smoke '/fp-catalog.html#scenes' '/fp-catalog.html'` ok.

## 2. Screenshots

Committed copies (480×270 frames and contact sheets) in
`/Users/noghartt/www/dungeonslash-fp-catalog-durable/docs/explore/first-person/shots/`:

* `ossuary_corridor_light100.png`, `ossuary_corridor_light40.png`, `ossuary_corridor_light0.png`: exploration at
  radiant / shadowy / pitch black (sconces and candles follow the band; at 0 only a guttering candle, the moon shaft
  and emissives remain).
* `ossuary_battle_decapitation.png`: ghoul (rank 1) decapitated with a red arterial spray and the head gib in the
  air; a skeleton (rank 2) with a severed arm and black ichor; a skeleton (rank 3); the rat swarm (rank 4). Also
  the longsword strike with its smear, battle HUD, plates, damage number and log.
* `ossuary_battle_light10.png`: the same fight at light 10 (actor light floor).
* `treasure_room.png`, `shrine.png`, `rest_campfire.png`
* `cathedral_nave.png` (vicar at the altar)
* `cathedral_battle_vicar.png` (beast form, severed arm, pistol flash)
* `inventory_overlay.png`
* `ossuary_walk.png` (t=0 of the one-cell step)
* `_sheet_<group>.png` for every group (`_sheet_enemies.png` + `_sheet_enemies_2.png`).

Regenerate with `nix develop -c pnpm build && nix develop -c pnpm art:check --page /fp-catalog.html` →
`/Users/noghartt/www/dungeonslash-fp-catalog-durable/artifacts/art/<group>/` (per-asset PNG + `_sheet.png`).
Page screenshot: `/Users/noghartt/www/dungeonslash-fp-catalog-durable/screenshots/fp-catalog.html_scenes.png`.

## 3. Comparison with the current side-view plan

| | Side view (ADR 0009, style frame) | First person (this branch) |
|---|---|---|
| **Body-part damage** | Every actor is ~90 px, in profile: the far arm is hidden behind the body, eyes are one pixel column. The hero's own wounds and equipment are visible on the hero. | Enemies face the camera, so both arms, both eyes and the head read. Rank 1 is ~194 px and rank 2 ~117 px, so a severed arm, gouged eye or decapitation is unmistakable, far beyond the side view. Ranks 3–4 (~83 / ~65 px) are at side-view size. A small enemy at rank 4 (the rat swarm, ~85×25 px) reads mostly through its plate. **The hero is not seen**: equipment and wounds move to the inventory doll, the HUD body diagram and the view models (a severed arm could drop a view-model hand). |
| **Rank readability** | Four ranks side by side on one floor line, nothing occludes. | Depth occludes. Readable only with the fanned lanes and plates. A size-2 boss fills the frame and hides the ranks behind it. |
| **Atmosphere** | Strong diorama (rose window, layered vaults). | Stronger immersion: torch pools on the floor, wall shadows, fog depth, the light meter felt directly, blood running down the wall in front of you. |
| **Gore pillar** | Decals on one floor strip, drips on a back wall. | Same rules but in texture space on every face. The sand sim ports back to side view unchanged (wall drips and floor pools are 2-D anyway). |
| **Art cost** | One side-view rig per enemy, animated by rig poses; dioramas per biome. | Each enemy needs a new front view generated at 4 sizes × 6 states (the side-view rigs cannot be reused). Each biome needs a texture set and props instead of dioramas, plus view models per weapon. In exchange, rooms are small grid maps assembled from textures and props, so a new room type is cheap. |
| **Code cost** | Built / being built by the swarm. | Renderer core ~4 k lines (incl. tests), all fp code ~25 k lines incl. catalog and tests. A real integration still needs the screen flow (room grid generation per room type, movement, room → battle transition), the battle scene playing `CombatEvent`s with view-model attacks, and the HUD in `ui/` (Preact) instead of canvas. |
| **Sim** | | Untouched: same `GameState`, `CombatEvent`s, ranks 1–4, body parts, inventory. Only presentation changes. |

## 4. Performance (480×270, Apple M4 Pro)

**Renderer core** (`renderFpFrame`: raycast, sprites, light, compose):
* Node: 5.0–5.4 ms on the test hall (5 lights, 8 sprites, 21 points). In the scenes it runs 3.5–8.9 ms; the light
  pass is the cost (0.9–6.1 ms, about 0.3–1 ms per light).
* Headless Chrome 158 (`/fp-catalog.html#core`, `window.__fpPerf`, median of live redraws): `raycast_test`
  7.5 ms, `_light40` 6.7 ms, `_light0` 3.8 ms, `nave_test` 5.6 ms. Inside the 8 ms budget.

**Full scenes** (stage: fx sims, flames, fog, sprites + core + view models + HUD + clamp):

| scene | Node total (core) ms | Chrome median / p90 ms | lights |
|---|---|---|---|
| ossuary_corridor_light100 | 12.3 (7.1) | 12.7 / 14.0 | 10 |
| ossuary_corridor_light40 | 10.9 (5.6) | 10.3 / 11.8 | 8 |
| ossuary_corridor_light0 | 12.1 (3.8) | 8.1 / 9.0 | 3 |
| ossuary_battle_decapitation | 18.1 (7.8) | 14.5 / 20.8 | 9 |
| treasure_room | 14.9 (8.7) | 14.5 / 17.0 | 5 |
| shrine | 13.3 (8.9) | 13.4 / 15.7 | 5 |
| rest_campfire | 7.3 (5.2) | 7.5 / 8.3 | 3 |
| cathedral_nave | 13.9 (7.6) | 13.1 / 14.4 | 10 |
| cathedral_battle_vicar | 14.9 (7.2) | 13.4 / 15.9 | 10 |
| inventory_overlay | 14.1 (7.0) | 10.9 / 11.7 | 10 |
| ossuary_battle_light10 | 9.5 (3.5) | 8.0 / 8.8 | 4 |
| ossuary_walk | 14.4 (8.3) | 10.5 / 11.8 | 10 |

How these were measured: Node is `src/render/fp/scenes/perf.test.ts` (mean of 16 frames at 15 fps). Chrome is
`window.__fpPerf` sampled 60 times while the page animates; the times include `putImageData`.

* Full frames cost 8–15 ms in the browser on a fast laptop. The art direction already re-composes at 12–15 fps
  (8–12 fps pixel animation) and presents the cached frame on other RAF ticks, so this fits: ≤ 20 % of a core at
  15 fps. A mid-range phone may be 3–5× slower (≈ 30–70 ms), which is still workable at 12 fps but leaves little
  headroom.
* The gore sim is cheap per frame (0.4 ms average, p95 1 ms). Rewinding is expensive (a jump from 0 to 5 s is
  95 ms), which matters only for `?t=` and catalog loops.
* Memory: a floor decal buffer is 64 texels per cell, so a 16×16-cell room is 4 MB. Wall faces are allocated only
  when hit.

## 5. Risks

1. **Far-rank readability.** Occlusion and small far sprites are the main loss against the side view. They need
   fanned lanes, plates, focus highlights, and maybe a camera that pans or leans toward the acting enemy. Rank-4
   swarms and small enemies are weak.
2. **Losing the hero on screen.** The GDD's paper-doll equipment visuals and the hero's mangled limbs are a selling
   point of the side view. In first person they live only in UI (doll, body diagram) and the hands.
3. **Performance headroom** on low-end devices with many lights. Mitigations: cap dynamic lights, cache the static
   light pass per room (static camera during battle), move to a worker or WebGL if needed.
4. **Art volume.** Every enemy at 4 native sizes × 6 states front view, plus textures per biome. The generators keep
   this parametric, but quality varies: the rats look a bit like hamsters from the front, the ghoul torso is smooth.
5. **Integration work.** Room grid generation, movement, transitions and HUD in Preact are new UI work. The sim
   stays as it is.
6. **Known asset gaps.** No per-cell wall heights and no ceiling decals. Candle flames baked into textures do not
   animate. Fog wisps are flat layers. Scroll icons are generic. The inventory overlay layout is fixed (the scenes
   cut panels from it).

## 6. Recommendation

The first-person view works. With this toolkit it reaches a detailed gothic look (see the corridor, treasure room
and nave frames) and makes gore read better up close than the side view can. **I would still not switch the MVP to
it.** The side view keeps all four ranks readable at a glance and keeps the hero (equipment, severed limbs) on
screen, which are core to pillars 1 and 3. It is also what the swarm is already building.

Instead:

1. **Keep the side view for the MVP**, and port the Noita-style blood (`fx/sand.ts`, `fx/gore.ts`: wall rivulets,
   floor pools, deposits) into the side-view fx. It is renderer-agnostic and is the single biggest visual win
   from this exploration.
2. **Revisit first person after the MVP** as an exploration mode for corridors and non-combat rooms (treasure,
   shrine, rest, curio), where it is strongest and the rank problem does not exist. Battles would cut to the side
   view, or be tried in first person behind a setting.
3. If the team wants first person for everything anyway, the next spike is a playable room: grid movement, a battle
   playing real `CombatEvent`s with view-model attacks and enemy hit and death transitions, measured on a mid-range
   phone.

## 7. How to look at it

```sh
cd /Users/noghartt/www/dungeonslash-fp-catalog-durable
nix develop -c pnpm install
nix develop -c pnpm dev          # → http://localhost:5173/fp-catalog.html  (#scenes, #enemies, …; ?t=0 freezes time)
```
