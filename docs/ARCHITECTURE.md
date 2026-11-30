# DungeonSlash — Architecture

Read with `docs/GDD.md` (what the game is) and `docs/adr/` (why it is built this way).

## Commands

Everything runs inside the nix dev shell (Node 22, pnpm, python3):

```sh
nix develop -c pnpm install        # once per checkout / worktree
nix develop -c pnpm dev            # dev server (http://localhost:5173, /gallery.html, /catalog.html, /jukebox.html)
nix develop -c pnpm typecheck      # tsc --noEmit (TypeScript 7)
nix develop -c pnpm test           # vitest (src/**/*.test.ts)
nix develop -c pnpm build          # typecheck + vite build (multi-page: index, gallery, catalog, jukebox)
nix develop -c pnpm smoke '/' '/gallery.html#ossuary'   # headless Chrome: screenshots/ + fail on page errors
nix develop -c pnpm verify [--full]  # merge gate: typecheck, test, boundaries, build, smoke, e2e (--full: art + audio)
nix develop -c pnpm e2e [scenario]   # browser scenarios (scripts/scenarios/), artifacts/e2e/
nix develop -c pnpm art:check        # gallery lint + contact sheets, artifacts/art/
nix develop -c pnpm audio:check      # offline render + measurements + spectrograms, artifacts/audio/
nix develop -c pnpm check:boundaries # sim/data layer rules
nix develop -c pnpm sim:fuzz [--seeds N]   # bot-played expeditions through the sim, invariants + determinism
nix develop -c pnpm sim:balance [--fights N] # seeded fight matrix vs balance targets (docs/systems/combat.md)
nix develop -c pnpm sim:expeditions [--seeds N] # bot-played expeditions vs expedition targets (docs/systems/world.md)
nix develop -c pnpm trailer [--shots id,…] # film docs/media (trailer.mp4 + README screenshots) from the build; needs ffmpeg
nix develop -c pnpm trailer --cut full     # the full trailer (trailer-full.mp4 + poster): how the game plays, UI driven
```

Verification tooling is described in `docs/TESTING.md` (ADR 0010).

`pnpm smoke` needs a build first. Screenshots land in `screenshots/` (git-ignored); look at them with an image-capable
read tool to verify visuals.

## Layers

```
assets/v2/   the generated art pack (ADR 0036, contract docs/ASSETS_V2.md): PNG sheets + JSON per creature, dungeon,
             view model and effect; true 1x pixel art on the palette; discovered by src/render/v2, never named in code
scripts/assets/  the pipeline that makes it: budget-guarded generation, cleanup to palette pixel art, packers,
             check.py, manifests (provenance) per asset
src/
  core/      engine-agnostic utilities: seeded RNG, typed event bus, store, save/load, ids, math
  data/      content definitions (pure data + small pure helpers): items, affixes, enemies, skills, spells,
             tree, dungeons, events, shops. Canonical IDs live in src/data/ids.ts
  sim/       pure game logic, no DOM, deterministic given (state, seed, commands). Unit-tested.
    types.ts   shared domain types (THE contract between all teams)
    stats/     attribute + stat aggregation, leveling, skill-tree allocation
    body/      body parts, wounds, stress, afflictions, traumas
    items/     item generation, affixes, rarity, loot tables, tags/sets synergies, prices
    inventory/ grid placement, rotation, stacking, containers, equipment rules
    combat/    autobattle engine: ATB, AI/tactics, skills, spells, statuses, events
    dungeon/   level generation (DAG), rooms, events, traps, curios, light/hunger
    run/       expedition flow: enter, move, resolve room, boss, descend/extract, death
    village/   services: shops, vault upgrades, chapel, surgeon
  render/    Canvas2D pixel renderer (640x360 internal). The dungeon is first-person (ADR 0025)
    stage.ts   canvas, integer scaling, main loop, scene interface
    frame/     where the game sits in the window (layout policy) and the gothic frame + wall around it (ADR 0026)
    pixel/     palette, sprite DSL, offscreen helpers, outline/dither/shade, 9-slice (art toolkit)
    fp/        the first-person 2.5D renderer and its art (docs/explore/first-person/STYLE.md):
      core/      grid map, DDA raycast, floor/ceiling casting, billboards, world-space stepped light, fog, relight
      env/       wall / floor / ceiling textures and props per biome
      actors/    enemy billboards at the 4 rank distances (poses, wounds), gibs; registry in actors/index.ts
      viewmodels/ the hero in first person: hands, weapons, light sources, clips; `HeroAppearance`
      fx/        falling-sand blood, particles, gore world, fire, fog; combat/ spells, hits, auras; mind/ stress
      items/, hud/ item icons and inspect portraits; canvas HUD widgets of the catalog
      scenes/    staging kit (`Stage`), room atlas (`stagePlace`), composed catalog frames
    sprites/   side-view characters and monsters (title, village, the hero's HUD portrait)
    env/       side-view dioramas: title, village, level-map art
    fx/        side-view particles and decals; `fxForCombatEvent` (what a combat event says in numbers and words)
    icons/     item icons, status/wound icons, UI ornaments
    v2/        the v2 pack at runtime (ADR 0036): parse + discover (pure), the chosen art set and decoded images
               (`artEpoch`, `onArtChange`), loader (browser only), actor clips, cels (billboards, textures, view-model
               and effect cels, cached), the lighting model's numbers; gallery group `v2`. Scenes never import it:
               the fp adapters and fp/env ask it first and fall back to the procedural art per asset
    scenes/    what the stage runs behind each screen: battle (plays CombatEvents: session, timeline, presenter,
               first-person scene), room / death (first person), map, village; fp/ = the game frame (640x360)
               and the adapters between scenes and fp art (place, actors, hero, effects, warm-up)
  audio/     WebAudio synth, instruments, sequencer, music tracks, SFX; the v2 sample bank (pack.ts, bank.ts)
  ui/        Preact components (HUD, screens, inventory grids, tree view, shops), theme.css
  app/       bootstrap, screen router, game-flow state machine, settings (incl. the art set), loading screen +
             asset warm-up (procedural art made ahead; the v2 pack's images fetched and decoded per dungeon level)
  dev/       dev pages: gallery.ts (all art), catalog/ (browsable art catalog + area progress), jukebox.ts (all audio)
```

### Rules between layers

* `sim/` and `data/` never import from `render/`, `ui/`, `audio/` or touch the DOM. They must run under Vitest
  (node environment).
* All randomness goes through `core/rng.ts` (seeded). No `Math.random()` in `sim/`.
* `render/` and `audio/` consume sim **types and events**; they never mutate game state.
* `ui/` reads state from the store and calls sim **actions**; it never reimplements rules.
* Combat is **resolved by the sim one action at a time**: `engine.next(): CombatEvent[]`. The battle scene
  animates the returned events, then asks for the next. Player commands (flee, use belt item, pause) go into the
  engine as queued commands. Same seed + same commands ⇒ same fight.
* Game state is a single serializable `GameState` object (no class instances, no functions, no Maps) so it can be
  saved as JSON. Content (item bases, enemies, …) is referenced **by ID**, never embedded.

## Ownership (one owner per file)

Parallel workers each own directories. Touch only what you own. If you need a change in a file you do not own
(especially `src/sim/types.ts` and `src/data/ids.ts`), make the **smallest additive** change (new type / new field
with a default / new ID at the end of a list), keep it in a clearly separate block, and say so in your final answer
so the coordinator can reconcile merges. Never rename or delete shared types or IDs.

| Area | Owner (phase) |
|---|---|
| scaffold, docs, `vite.config.ts`, `package.json` (dependencies) | coordinator |
| `scripts/`, `package.json` scripts, `docs/TESTING.md`, `src/dev/harness/` | tools (P1+) |
| `core/`, `sim/types.ts`, `sim/defaults.ts`, `data/ids.ts`, `app/`, `render/stage.ts`, `ui/theme.css` (base) | foundation (P1) |
| `render/pixel/`, `docs/ART_DIRECTION.md`, `dev/gallery.ts` (framework) | art-toolkit (P1) |
| `audio/`, `dev/jukebox.ts` | audio (P1) |
| `sim/stats/`, `sim/body/`, `data/tree/`, `data/origins/`, `data/body/`, `docs/systems/character.md` | sim-character (P2) |
| `sim/items/`, `sim/inventory/`, `data/items/`, `data/affixes/`, `data/sets/`, `docs/systems/items.md` | sim-items (P2) |
| `sim/combat/`, `data/enemies/`, `data/skills/`, `data/spells/`, `docs/systems/combat.md` | sim-combat (P2) |
| `sim/dungeon/`, `sim/run/`, `sim/village/`, `data/dungeons/`, `data/shops/`, `docs/systems/world.md` | sim-world (P2) |
| `data/events/` | content-events (P2) |
| `render/sprites/` | art-actors (P2) |
| `render/env/`, `render/fx/` | art-world (P2) |
| `render/icons/`, `ui/art/` | art-ui (P2) |
| `ui/` screens and HUD, `render/scenes/` | UI/integration (P3) |
| `render/v2/`, the v2 branches of `render/scenes/fp/` and `render/fp/{core,env,scenes}`, `scripts/scenarios/settings-art-set.mjs` | assets-v2 runtime |
| `assets/v2/actors/`, `scripts/assets/pack_actor.py`, `scripts/assets/manifests/actors/` | assets-v2 enemies |
| `assets/v2/env/`, `assets/v2/backdrops/`, `scripts/assets/pack_env.py`, `scripts/assets/manifests/env/` | assets-v2 env |
| `assets/v2/viewmodels/`, `scripts/assets/pack_viewmodel.py`, `scripts/assets/manifests/viewmodels/` | assets-v2 view models |
| `assets/v2/fx/`, `scripts/assets/pack_fx.py`, `scripts/assets/part_masks.py` (body-part masks of actors: limb loss), `scripts/assets/animate_tex.py` (flicker frames of a tile's flame), `scripts/assets/manifests/fx/`, `src/render/scenes/fp/{effects,common,v2-wounds,v2-ambient}.ts`, `src/render/v2/lighting.ts` | assets-v2 fx |
| `assets/v2/scenes/`, `scripts/assets/pack_scenes.py`, `scripts/assets/capture_scenes.mjs`, `scripts/assets/manifests/scenes/`, `src/render/v2/scenes.ts`, `src/render/env/v2/` (title, village, map desk, loading niche, interiors in v2) | assets-v2 scenes |
| `src/audio/{pack,bank}.ts` and the v2 paths of `src/audio/index.ts`, `src/dev/jukebox*` (listening desk, `fixture/`), the sound-set setting (`soundSet` in `src/app/settings.ts`, Settings → Sound), `scripts/scenarios/{audio-v2,settings-sound-set}.mjs` | assets-v2 audio runtime |
| `assets/v2/audio/`, `scripts/assets/eleven.py`, `scripts/assets/audio/`, `scripts/assets/manifests/audio/` | assets-v2 audio generation |
| `docs/ASSETS_V2.md`, `scripts/assets/{fal,check,postprocess,video2sprite}.py`, `scripts/assets/style.md`, `palette-v2.hex` | coordinator |

Package dependencies are added only by the coordinator (ask in your answer); prefer writing small utilities.

## Conventions

* TypeScript strict, ES modules, no default exports (except Preact page roots if needed), named exports only.
* File names `kebab-case.ts`; types `PascalCase`; IDs `snake_case` strings; stat keys `camelCase`.
* Tests next to code: `foo.ts` + `foo.test.ts`. Sim logic needs tests; renderers need a gallery entry.
* Art is generated in code or comes from the v2 pack under `assets/v2`, processed by `scripts/assets` (ADR 0002,
  0036); audio is synthesized in code or comes from the v2 audio pack under `assets/v2/audio` (ADR 0003, 0037).
  No other external assets. Fonts: bundled OFL pixel fonts only.
* Keep functions pure where possible; mutate `GameState` only inside sim actions.
* Commit messages: `area: summary` (e.g. `sim/combat: ATB turn order and hit locations`).

## Phases

1. **Foundation** (parallel): foundation code · art toolkit + art direction + style frame · audio engine + score.
2. **Systems and content** (parallel): sim-character · sim-items · sim-combat · sim-world · art-actors · art-world ·
   art-ui. Reviewers check each merge.
3. **UI and integration** (parallel): inventory/equipment/stash/shops · skill tree + character sheet · battle scene +
   HUD · village/dungeon flow screens.
4. **Playtest and polish**: browser playtests (headless Chrome / Cua Driver), balance passes, bug fixes, reviews.

Progress is tracked in `TODO.md`; decisions in `docs/adr/`.
