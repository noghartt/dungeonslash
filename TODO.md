# DungeonSlash — TODO

Progress board. `[ ]` open · `[~]` in progress · `[x]` done. Owners in brackets. See `docs/ARCHITECTURE.md` for
phases and ownership.

## Phase 0 — Setup [coordinator]

- [x] Repo, nix dev shell, Vite + TS + Preact + Vitest, multi-page build, headless-Chrome smoke script
- [x] GDD, architecture + ownership map, ADRs 0001–0009, this board

## Phase 1 — Foundation

- [x] [foundation] `core/`: seeded RNG, typed event bus, store + signals bridge, save/load with versioning, ids
- [x] [foundation] `sim/types.ts` — full domain contract; `data/ids.ts` — canonical IDs from the GDD
- [x] [foundation] `render/stage.ts` — 640×360 canvas, integer scaling, main loop, scene interface
- [x] [foundation] `app/` — router, screens skeleton, game-flow state machine, settings
- [x] [foundation] `ui/theme.css` + base components (panel, button, tooltip, bar), pixel fonts bundled
- [x] [foundation] module stubs with signatures for every `sim/*` area + tests for core
- [x] [art-toolkit] `docs/ART_DIRECTION.md` + master palette
- [x] [art-toolkit] `render/pixel/`: sprite DSL, offscreen cache, outline/dither/shade, 9-slice frames
- [x] [art-toolkit] style frame: one hero, one skeleton, one Ossuary room with torch lighting, in the gallery
- [x] [audio] synth engine, instruments, sequencer, cathedral reverb
- [x] [audio] 8 music tracks + ~60 SFX, jukebox page

## Phase 1b — Verification tooling [tools]

- [x] `pnpm verify` gate, `e2e` scenario runner, `art:check`, `audio:check`, `check:boundaries`, selftest (ADR 0010)
- [x] validate against the real app shell / gallery / jukebox (`verify --full` green on main)
- [x] `sim:fuzz` (bot-played runs, invariants) and `sim:balance` (seeded fight statistics) tools
- [x] real fuzz/balance runs (`sim:fuzz` green in `verify --full`; `sim:balance`, `sim:expeditions` reporting)

## Phase 2 — Systems and content

- [x] [content-events] ≥36 text events (`data/events/`)

- [x] [sim-character] stats aggregation (flat/increased/more), leveling, origins
- [x] [sim-character] passive tree data (~200 nodes, notables, keystones) + allocation/respec rules
- [x] [sim-character] body/wounds/stress/afflictions/virtues/traumas
- [x] [sim-items] item bases (GDD §7.5), affixes, rarities, tags/synergies, sets, loot tables, prices
- [x] [sim-items] grid inventory ops, rotation, stacking, nested containers, equipment rules, stash
- [x] [sim-combat] ATB engine, hit locations, armour coverage, wounds/dismemberment, statuses, stress
- [x] [sim-combat] tactics (gambits) AI, weapon skills, runes/oils, scrolls/tomes + requirements
- [x] [sim-combat] enemies + bosses for Ossuary and Crimson Cathedral, encounter tables, balance sim
- [x] [sim-world] level DAG generation, room types, events, curios, traps, shrines, rest, merchant
- [x] [sim-world] run flow: light, hunger, descend/extract, death; village services (shops, vault, chapel, surgeon)
- [x] [art-actors] hero paper-doll with equipment visuals, wounds and missing limbs; animation set
- [x] [art-actors] 12 enemies + 6 bosses, dismemberment parts and gibs
- [x] [art-world] Ossuary + Crimson Cathedral dioramas (room variants), props, level-map art, village scene
- [x] [art-world] lighting presets, particles (blood, fog, embers, dust), decals, shake, hit-stop
- [x] [art-ui] icons for every item base, status/wound icons, UI frames/ornaments, cursors, body diagram

## Phase 3 — UI and integration

- [x] [ui-inventory] drag-and-drop grids, rotation, container modals, equipment paper doll, stash, shops
- [x] [ui-character] skill tree view (pan/zoom/search/path preview), character sheet, body diagram, tactics editor
- [x] [ui-battle] battle scene playing CombatEvents, battle HUD, combat log, speed/pause/flee
- [x] [ui-flow] title/new game, village hub, dungeon select, level map, room scene + event/loot panels,
      boss aftermath, death and extraction screens, settings, save/load

## Phase 4 — Playtest and polish

- [ ] Browser playtests (headless Chrome + Cua Driver), bug bash
- [x] Balance pass 2 landed: per-fight bands for all depths/tiers (`sim:balance`), expedition targets in band (`sim:expeditions`: first 56/63/27 survive/reach/kill, veteran boss kill 47 %, 14 % extract from depth 2), limb/kit/tome rulings
- [x] Balance pass 2b landed (R5 escalation, one-leg flight, per-enemy stress cap, vital-part default tactics); death economy R7, event risk R8, burial kit R6 landed
- [~] Open balance work: per-fight stress budget, earlier/steeper R5, `tunedLevel` + under-levelled warning before descending, XP for careful routes, better expedition proxy/classifier [sim-combat, sim-world, ui-run, ui-village]
- [ ] Human checks nobody could do: listen to the OST/SFX; real-browser session (Cua Driver needs macOS Accessibility + Screen Recording permission)
- [x] Sealed scroll slots, death debt, flee slips past, trap rooms, never-stranded shops + burial kit, map variety (contracts 4–9)
- [x] Playtests: play-opus (templar + occultist journeys), play-astra (stress programme, 10-expedition soak); findings routed and fixed
- [x] tools-final landed: `verify --full` ALL GREEN on main (typecheck, tests, boundaries, build, smoke, 30 e2e incl. `playthrough`, art 373 assets, audio 66 items, fuzz, expeditions)
- [ ] tools follow-up (deferred check): R7 repayment split on `returnToVillage` after a death in `sim:fuzz` [tools]
- [x] Cross-family code reviews of every landed branch (rev-astra, rev-sim, rev-render, rev-fable, rev-art)
- [ ] Performance pass (boot-time sprite generation, particles)

## Post-MVP backlog

- [ ] Drowned Abbey biome (`drowned_abbey`)
- [ ] Hirelings / party of up to 4
- [ ] Item durability and repair
- [ ] Permadeath mode
- [ ] Flea-market style player-driven prices
- [ ] Controller support, rebinding

## Open decisions (need the user)

- Death rule: default is Tarkov-style gear loss with hero survival (ADR 0007). Permadeath as an option?
- Single hero vs. party: MVP is a single hero.
- Camera: 2.5D side-view dioramas (Darkest Dungeon / Blasphemous) for rooms and battles, map as a DAG
  (ADR 0009). Isometric exploration would be a larger change.
