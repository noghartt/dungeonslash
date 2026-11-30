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

- [x] Browser playtests in headless Chrome: play-opus (six passes: templar and occultist journeys on fixed seeds),
      play-astra (stress programme, 10-expedition soak, boss save/reload); every finding routed, fixed and re-tested
- [x] Verification gate: `pnpm verify --full` all green on main (typecheck, unit tests, layer boundaries, build, smoke,
      31 e2e scenarios incl. a seeded `playthrough`, art lint 373 assets, audio check 66 items, `sim:fuzz`,
      `sim:expeditions`)
- [x] Balance passes 2, 2b and 3 (FROZEN for this build). `sim:expeditions`, 640 per tier, 0 out of band: first
      expedition 69 % survive / 58 % reach the boss / 32 % kill it; level-4 veteran 61 % / 73 % / 47 %, 14 % extract
      from depth 2; healthy-standard death share 11 % and 22 % (target ≤ 25 %)
- [x] Rules added from the playtests: sealed scroll slots, death debt (fee takes half the Vault, debt capped at 300,
      half of income repays), burial kit, flee slips past, trap rooms never free, map variety, never-stranded shops,
      event risk telegraphed, stalemate escalation, per-fight stress budget, tuned level shown before descending,
      XP for non-combat rooms and used rests (contracts 2–12, ADRs 0007 addendum, 0020–0023)
- [x] Cross-family reviews of every landed branch (rev-astra, rev-sim, rev-render code; rev-fable, rev-art look)
- [ ] Human checks no agent could do: LISTEN to the OST and SFX (only measured so far); a real-browser session
      (Cua Driver needs macOS Accessibility + Screen Recording permission: `cua-driver permissions grant`)
- [ ] Performance pass on slow hardware (boot-time sprite generation; battle frame is 9 ms mean / 14 ms p95 in
      headless Chrome on this machine)

## Known open items (not blocking, recorded at the freeze)

- Limb cliff: DECIDED (user) and landed, ADR 0024 (docs/systems/combat.md §4 "Fighting with what is left", §9): a
  disarmed hero punches, clubs with the stump, kicks, butts, bites and charges by what the body still has; a free
  hand takes up a one-hander, a two-hander goes one-armed; armless creatures kick and bite; elite/boss damage ×1.62 /
  ×1.6 so the difficulty moves rather than falls. Level-3 Warden with the weapon arm mangled: 13 / 44 / 27 / 7 %
  (was 0 / 35 / 19 / 0). Still open: one mangled leg 19 %, the maimed gravedigger 7 %, the Bleeding Saint at level
  12 reads 69 % (pinned), GDD §4.1 "two-handers unusable" needs the new sentence.
- `sim:balance`: 0 errors, 1 warning after ADR 0024 (the under-levelled Cathedral L3 rooms at 20.2 actions); pinned
  misses in the reference table: the Rat Mother's level-8 hunter (84 %) and occultist (45 %) against a 64 % mean,
  the Bleeding Saint at level 12 (69 %), Cathedral L3 rooms (76 %, band 65–75).
- The hunter is the low origin as a starter (first elite 56 % vs 66–75 %) and the high one at level 8.
- Endless depths (4+) and the Crimson Cathedral's deeper levels are only sanity-checked.
- The scripted `playthrough` player (naive, no wound care) dies in both of its expeditions: the game is harsh on
  careless play by design; the measured numbers above are for a careful proxy.

## Post-MVP backlog (v0.5.0)

- [x] Drowned Abbey biome (`drowned_abbey`): creatures, the Tidebound Abbess with level-gated phases, drowning,
      flooded rooms, 10 events, uniques, `dungeon_abbey` score and SFX; unlocks after the Cathedral's first boss (ADR 0029,
      ADR 0017 addendum)
- [x] Hirelings / party of up to 4 (ADR 0030)
- [x] Item durability and repair (ADR 0031)
- [x] Permadeath mode, Graveyard (ADR 0028)
- [x] Flea-market style player-driven prices (ADR 0032)
- [x] Controller support, rebinding (ADR 0033)
- [x] Title: GitHub link and Changelog modal; version 0.5.0 (ADR 0028)
- [x] Player feedback: glossary terms with nested tooltips + Codex (ADR 0034); tutorial tours and hints (ADR 0035)

### Open after the post-MVP round

- Nobody has listened to the abbey score / SFX or played with a real gamepad (headless stub only).
- Abbey thin margins: gravedigger −14 of the mean in L3 rooms (limit ±15), L3 boss 34 actions (limit 35); occultist
  kills the Abbess 6 % in expeditions; flooded rooms have no upside; no abbey affixes.
- Hirelings: a matched veteran descending with 2–3 hirelings survives 52–54 % vs 62 % alone (accepted, ADR 0030);
  no stance choice, no in-fight healing of hirelings by the hero, no Chapel/Surgeon for them, `sim:fuzz` does not hire.
- Flea-market constants are first guesses; no multi-expedition economy measurement.
- No smoke route into the abbey (locked on a fresh save; screenshots come from `run-abbey`).

## Open decisions (need the user)

- ~~FIRST: the limb cliff.~~ DECIDED by the user: a hero who lost arms or other parts still fights with what is
  left (blunt improvised attacks, not a guaranteed success). Landed as ADR 0024; see "Known open items".
- ~~Death rule / permadeath~~: DECIDED, opt-in permadeath at New Hunt (ADR 0028); default unchanged.
- ~~Single hero vs. party~~: DECIDED, hero + up to 3 hirelings (ADR 0030).
- Camera: 2.5D side-view dioramas (Darkest Dungeon / Blasphemous) for rooms and battles, map as a DAG
  (ADR 0009). Isometric exploration would be a larger change.
