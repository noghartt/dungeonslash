# Architecture decision records

One file per decision, format in [`0000-template.md`](0000-template.md) (Status / Date / Context / Decision /
Consequences). Decisions are recorded as built: an ADR describes what the code does, and names its known costs.
Read these with `docs/GDD.md` and `docs/ARCHITECTURE.md` before changing code.

| # | Title | Status | Summary |
|---|---|---|---|
| [0001](0001-tech-stack.md) | Tech stack | accepted | Vite + TypeScript + Preact DOM overlay + Canvas2D at 640×360; no game engine. |
| [0002](0002-procedural-art.md) | Procedural art | accepted | All art is generated in code: master palette, sprite DSL, rigs, post passes, gallery page. |
| [0003](0003-procedural-audio.md) | Procedural audio | accepted | WebAudio synth, sequencer and SFX generated in code behind a small stable API (see 0017). |
| [0004](0004-deterministic-sim.md) | Deterministic, DOM-free sim | accepted | Pure seeded sim; combat resolved step by step into typed events (refined by 0015). |
| [0005](0005-inventory-model.md) | Inventory model | accepted | Grid inventory with nested containers, belt-only combat use and a secure pouch (rules in 0014). |
| [0006](0006-body-and-mind.md) | Body and mind | accepted | Per-part HP, persistent wounds, stress, afflictions and traumas. |
| [0007](0007-death-and-extraction.md) | Death and extraction | accepted | Death loses carried gear, keeps pouch, stash and progression; billed Gravedigger patch-up (addendum); opt-in permadeath in 0028. |
| [0008](0008-multi-agent-workflow.md) | Multi-agent workflow | accepted | Coordinator, isolated workers, cross-family reviewers (as practised: 0019). |
| [0009](0009-rendering.md) | Rendering | accepted | 640×360 2.5D dioramas lit by a dithered light map (implemented per 0018). |
| [0010](0010-verification-tooling.md) | Verification tooling | accepted | Measure what agents cannot see or hear: e2e, art/audio checks, boundaries, fuzz, balance, `verify`. |
| [0011](0011-shared-sim-contract.md) | Shared sim contract | accepted | `ids.ts` + `types.ts` + per-area stubs; JSON state, mutating actions and pure queries; additive numbered rounds. |
| [0012](0012-app-shell.md) | App shell | accepted | Clone-on-update store with poisoned nested transactions, guarded quarantining save, pure flow machine, `window.__ds`. |
| [0013](0013-stat-layering.md) | Stat layering | accepted | flat → increased → more, percent-bonus stats, `contextualStat`, deduplicated relic keystones, build changes never refill. |
| [0014](0014-inventory-rules.md) | Inventory rules | accepted | Undo-log transactions, `canPlace` as exact dry run, access table, stack caps, local armour, locked pouch, belt lantern. |
| [0015](0015-combat-rules.md) | Combat rules of record | accepted | One call = one turn, one rng stream, vital parts and Death's Door, truthful intents, flee flow, default tactics, balance targets. |
| [0016](0016-text-events-as-data.md) | Text events as data | accepted | Prices paid on choice, flags cleared on payoff, once per expedition, closed effect vocabulary, shared art props. |
| [0017](0017-audio-implementation.md) | Audio implementation | accepted | Sampled rank bank with phase-locked loops, one reverb, voice caps, loudness tiers, a single audio director. |
| [0018](0018-art-pipeline.md) | Art pipeline of record | accepted | One palette and relight on the albedo's ramp, one staging, light meter, gallery globs, actor and icon contracts. |
| [0019](0019-workflow-as-practised.md) | Workflow as practised | accepted | Owners, cross-family code and look reviews, approval before landing, standby owners, `verify` gate. |
| [0020](0020-world-simulation.md) | World simulation | accepted | Label-seeded level DAGs with variety rules, one expedition flow, ordered room ticks, atomic village actions, patched-up death. |
| [0021](0021-battle-scene.md) | Battle scene | accepted | Sim one action ahead, pure timeline + presenter, HUD reads the presented fight, scene-owned sound, env/fx seams, read-only shared frames. |
| [0022](0022-sealed-slots-and-slipping-past.md) | Sealed slots, slipping past | accepted | Scroll slots beyond the stat are sealed, never displaced; a successful flee passes the room (no spoils, 10 stress). |
| [0023](0023-balance-by-measurement.md) | Balance by measurement | accepted | Per-fight and per-expedition yardsticks read their bands from the docs; limbs, not numbers, were the cause; XP ×4; never stranded (burial kit). |
| [0024](0024-the-limb-cliff.md) | The limb cliff | accepted | A disarmed hero punches, kicks, butts, bites and clubs with the stump; a free hand takes up a one-hander; armless creatures kick; elite/boss damage raised so the difficulty moves, not falls. |
| [0025](0025-first-person-view.md) | First-person view adopted | accepted | The fp renderer at the stage's 640×360 with the catalog's focal length, Preact HUD unchanged on top, ranks as distances, scene↔art adapters, hero-owned light, loading screen with chunked warm-up. |
| [0026](0026-window-layout-and-frame.md) | The game in the window | accepted | Largest whole device-pixel scale of the bare game, the margin picks a gothic frame tier (full / slim / hairline), a wall beyond; never cropped; HUD strip fits the view. |
| [0027](0027-mobile.md) | Phones and tablets | accepted | Small windows are compact: the largest scale that fits (fractional when it pays ≥ 5 %), the frame only where it is free; safe area, visual viewport, keyboard; rotate layer, fullscreen toggle, web app manifest; audio unlock and hidden-page lifecycle; touch tooling. |
| [0028](0028-permadeath-and-title-extras.md) | Permadeath and title extras | accepted | Opt-in permadeath on the save (`GameState.mode`): no Gravedigger, the save slot becomes a tombstone in the death's own commit, the fallen go to a Graveyard key; changelog data is the version's single source; pixel GitHub link. |
| [0029](0029-the-drowned-abbey.md) | The Drowned Abbey | accepted | The third dungeon: the eel horror is its elite, one boss with a phase more each level (`minLevel`), `drowning`, flooded rooms, opened by the Cathedral's first boss; tuned 12 / 16 / 20 with a new `l16` yardstick tier, older numbers bit-identical. |
| [0030](0030-hirelings.md) | Hirelings | accepted | A company of up to three: creature-shaped fighters with a class and a fixed kit, the line as formation, their own once-a-fight Death's Door, enemies 45–50 % harder to hurt per hireling standing (weighed, and gone when they fall) so that hiring is not a trap on one level (measured; a descent with two or three is the accepted exception), plates down the left edge; additive state, the single-hero numbers unmoved. |
| [0031](0031-item-durability.md) | Item durability | accepted | Weapons, shields, firearms and armour wear by fixed amounts (no rolls), are worn below 25 % and broken at 0 (no stats, armour, skills; a broken weapon leaves the body attacks); repaired at Iron & Ichor or with a field repair kit; old saves load whole. |
| [0032](0032-flea-market.md) | The flea market | accepted | A simulated crowd buys Vault items listed at the Pale Market (fee ∝ (ask/fair)⁴, chance falls with the ask, at the restock); per-base price pressure folded at each restock drives every merchant; never below list; no-arbitrage test. |
| [0033](0033-controller-and-rebinding.md) | Controller support and input rebinding | accepted | Named actions with default keys (the old ones) and standard-pad buttons, rebinding with swap on clash in Settings → Controls, pad presses as synthetic action key events, spatial focus with hover emulation, pad pick / place in grids, focus ring and pad glyphs only for keyboard / pad players. |
| [0034](0034-glossary-terms.md) | Glossary terms | accepted | `{t:id}` markup in any UI text renders hoverable terms; their tooltips nest up to four levels and lock after 0.6 s or on Shift (touch: tap to pin, tap inside for the next level); entries generated from the data where it exists, coverage-tested; a searchable Codex on the character screen and in Settings. |
| [0035](0035-tutorial-tours.md) | The tutorial | accepted | Three guided tours as data anchored to test ids (spotlight, a card placed never over its anchor, tasks with Show me), offered once with "I know the way", one-shot hints, progress in the settings, modal-stack input with a key fence; off by default for automation browsers and `?tutorial=off`. |
