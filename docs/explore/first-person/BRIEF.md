# Exploration brief: DungeonSlash in a first-person 2.5D view — an asset catalog

You are the lead of a separate exploration session for **DungeonSlash**. A swarm in another session is building the
game in its current form; this session must not interfere with it. Your job is to show the user, with real
generated pixels, how the game would look if it were seen **in first person, 2.5D**, in the spirit of **Barony**,
**Noita** and **Dungeonbound** (https://store.steampowered.com/app/5200620/Dungeonbound/), with a detailed gothic art
style (Bloodborne, Castlevania, Blasphemous, Darkest Dungeon). The deliverable is an **asset catalog** (a dev page
of assets and composed scene frames) plus a short design write-up, not the game.

## Where you work (isolation rules)

* Repository checkout: `/Users/noghartt/www/dungeonslash-fp-catalog`, branch `explore/first-person-catalog`
  (made from `main` @ 388e2d5). Work and commit ONLY here. Never touch `/Users/noghartt/www/dungeonslash` (main),
  never merge into main, never push, never edit other worktrees, never post on the other session's swarm board.
* You may READ other worktrees for reference, e.g. the art toolkit and style bible that are not in main yet:
  `/Users/noghartt/.config/pi/agent/experimental/durable-sessions/d38253a1d6917ead02e44502/1795892257621-c5a0afee-f74d-4c64-9df2-e932db8ebf6e/worktrees/sw28-0`
  (branch `pi-durable/1795892257621-sw28-0`: `docs/ART_DIRECTION.md`, `src/render/pixel/**` palette, sprite DSL,
  rig, light map, dithering, style frame). You may `git merge pi-durable/1795892257621-sw28-0` into your branch to
  build on that toolkit and palette (recommended: one consistent palette), but do not change that branch.
* Files you own on this branch: `src/render/fp/**`, `src/dev/fp-catalog.ts` (+ `src/dev/fp-catalog/**`),
  `fp-catalog.html`, `docs/explore/first-person/**`, and one line in `vite.config.ts` to add the page to
  `rollupOptions.input` (say so in your write-up). Do not change `src/sim/**`, `src/data/**`, `src/app/**`,
  `src/ui/**` or `scripts/**`.

## Read first (context of the game)

`AGENTS.md`, `docs/GDD.md` (pitch, pillars, §4 body parts and gore, §5 autobattle with ranks 1–4, §7 grid inventory,
§9 dungeons, rooms, light bands, §10 village, §11 screens/HUD, §12 presentation), `docs/ARCHITECTURE.md`,
`docs/adr/0002-procedural-art.md`, `docs/adr/0009-rendering.md`, `docs/adr/0010-verification-tooling.md`,
`docs/TESTING.md`, `docs/systems/items.md` (item bases and sizes), and the canonical ids in `src/data/ids.ts`
(dungeons `ossuary` / `crimson_cathedral`, enemies, bosses, items, room types, light bands).

The current plan is a side-view Darkest-Dungeon diorama at 640×360. Hard rules that stay: **no external assets** —
all art is generated in TypeScript at runtime; deterministic (seeded PRNG, `?t=<ms>` freezes time); pixel art at a
low internal resolution, integer-scaled; DOM/canvas code only in `src/render`/`src/dev`; no new dependencies.

## The view to explore

* **First person, 2.5D**: a grid dungeon rendered with a raycaster or a fixed-step "corridor" renderer (Barony /
  Eye of the Beholder / Wolfenstein lineage): textured walls, floor and ceiling casting, doors, arches, billboard
  sprites for props and creatures, depth-sorted, distance fog, per-pixel-ish dynamic torchlight following the run's
  light meter (bands radiant ≥ 76, dim ≥ 51, shadowy ≥ 26, dark ≥ 1, pitch black 0).
* **Noita-flavoured matter**: a small falling-sand / particle layer for blood that sprays, drips down walls and pools
  on the floor, gibs and bone chips that bounce, embers and fire, dust and fog wisps. Gore is a pillar of the game.
* **Autobattle in first person**: the hero does not move during a fight. The 1–4 enemy ranks become DISTANCES in
  front of the camera (rank 1 close and big, rank 4 far and small, two lanes for size-2 bosses); the hero's
  equipped weapon / off hand are view models in the lower corners (longsword, gravedigger shovel, flintlock pistol,
  lantern, torch, grimoire) with idle sway and attack animations; hits show on enemy body parts (severed arm,
  decapitation, eye gouged), damage numbers and the turn-order strip float in the frame.
* **Dungeonbound-like inventory**: the grid inventory, belt, equipment doll and forge-style panels as overlays over
  the first-person frame (show one composed overlay frame using item silhouettes from `docs/systems/items.md`
  sizes; the UI itself is not your job, just how it would sit on top of the view).
* Choose and justify the internal resolution (e.g. 640×360 like now, or 480×270 / 320×180 for chunkier pixels).

## Deliverables

1. `docs/explore/first-person/STYLE.md`: the concept — camera, grid/cell size, renderer approach, lighting model,
   palette (reuse the art-kit master palette if you merged it), texture sizes, sprite scale per distance, view-model
   rules, gore/particle rules, HUD layout for exploration and for battle, what of the GDD changes (ranks → distance,
   room presentation, map) and what stays (the sim is untouched).
2. `src/render/fp/**`: the prototype renderer and generators — texture generators per biome (Ossuary bone-stacked
   walls, skull niches, catacomb brick, crypt doors and iron gates, coffins, candles; Crimson Cathedral blood-red
   stained glass, pews, banners, altar, flagellant hooks), floor and ceiling textures, props as billboards, enemy
   billboards at 4 distances with idle / hit / dismembered / dead frames (at least `skeleton_soldier`, `ghoul`,
   `bone_rat_swarm`, `blood_cultist`, `executioner`, and one boss: `vicar_sanguis` in human and beast form),
   view models, the particle/fluid layer, light and fog. Pure helpers (math, PRNG use, raycast) get Vitest tests.
3. `fp-catalog.html` + `src/dev/fp-catalog.ts`: a catalog page that FOLLOWS THE GALLERY CONTRACT so the existing
   tools work on it (`window.__gallery = { ready, groups, assets: {id, group, w, h}[], palette, t, errors }`,
   `<canvas data-asset="<group>/<id>" data-group="<group>">`, `#<group>` shows one group, `?t=<ms>` freezes time;
   read `src/dev/gallery.ts` on the art-kit branch and `scripts/art-check.mjs`). Groups, for example: `textures`,
   `props`, `enemies` (each at the 4 distances), `viewmodels`, `particles`, `scenes` (full frames: Ossuary corridor at
   light 100 / 40 / 0; a first-person battle against 4 enemies by rank with a decapitation and a blood spray; a
   treasure room with a chest; a shrine; a rest campfire; a Crimson Cathedral nave; the inventory overlay frame).
4. `docs/explore/first-person/REPORT.md`: what was built, screenshots list (absolute paths), honest comparison with
   the current side-view plan (readability of body-part damage, cost, performance per frame measured in node and in
   the browser, risks), and a recommendation.

## How to run it

* Fan out with subagents (your harness's subagent / background-agent tooling; one worktree is enough if they own
  disjoint directories, otherwise give each its own `git twig new` worktree off this branch and merge their
  branches). A good split: (a) renderer core: raycaster, floor/ceiling casting, sprites, fog, light; (b) environment
  textures and props for both biomes; (c) creatures at distances + boss + view models and their animation;
  (d) particles / fluids / gore and fire; (e) the catalog page, scene compositions and verification. You integrate,
  keep one palette and one scale, and judge every image yourself.
* Tools: `nix develop -c pnpm install` once, then `nix develop -c pnpm typecheck`, `test`, `check:boundaries`,
  `build`, `smoke '/fp-catalog.html#scenes'`, and `nix develop -c pnpm art:check --page /fp-catalog.html [group…]`
  (writes `artifacts/art/<group>/_sheet.png`). LOOK at the PNGs with your image-capable read tool and iterate until
  it genuinely looks like a detailed gothic first-person dungeon, not programmer art: expect many rounds. Short web
  research on the references (Barony, Noita's falling-sand tech, Dungeonbound, Bloodborne interiors) is welcome.
* Commit on `explore/first-person-catalog` with `area: summary` messages (e.g. `render/fp: raycaster with floor
  casting`). typecheck, test, check:boundaries and build must pass at the end.

When you are done, tell the user (in your own pane) what exists, where the screenshots and the report are, and how to
open the page (`nix develop -c pnpm dev` → `http://localhost:5173/fp-catalog.html`).
