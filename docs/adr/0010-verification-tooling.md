# ADR 0010: Verification tooling — measure what agents cannot see or hear

* Status: accepted
* Date: 2026-11-28

## Context

The game is built by AI agents that cannot look at the screen or listen to the speakers. ADR 0002/0003 make all art and
audio procedural, so correctness has to be established by *measuring* the output and by *looking at generated
artifacts* (PNGs) with image-capable tools. The existing `pnpm smoke` only proves a page loads. Reviewers and the
coordinator need one trustworthy gate per merge, and each feature team needs a cheap way to prove its work end to end.

## Decision

All tooling lives in `scripts/` as dependency-free Node ESM on top of `puppeteer-core`, `vite` and node built-ins
(no new packages; PNG encoding/decoding uses `node:zlib`), with shared helpers in `scripts/lib/`.

* **Page contracts** (`window.__ds`, `window.__gallery`, `window.__jukebox`, `data-testid`, `?seed`, `?t`) are the only
  coupling between tools and the product; they are listed in `docs/TESTING.md`.
* **`pnpm e2e`**: scenario modules (`scripts/scenarios/*.mjs`) driven through a small API (`goto/click/type/press/drag/
  waitForScreen/waitFor/assertState/screenshot/step`). A scenario fails on assertion, timeout **or any page error**,
  screenshots must not be one flat colour, and every run leaves numbered screenshots, a log, the final state and — on
  failure — a DOM dump. One scenario per UI feature is part of that feature's definition of done.
* **`pnpm art:check`**: exports every gallery canvas as an upscaled PNG and a labelled contact sheet per group and lints
  blank / single colour / off-palette / too dark / washed out / wrong declared size / non-deterministic output. Errors
  (blank, size, missing, page error) fail the run; style warnings do not unless `--strict`, because a linter cannot
  judge taste — the sheet is for eyes.
* **`pnpm audio:check`**: renders every track and SFX with `OfflineAudioContext` *in the page* (same graph as live
  playback), analyses the samples in node (peak, RMS, approximate LUFS, DC, silence, clipping, loop seam across the
  barline) and plots waveform + spectrogram PNGs. Silence, clipping, NaN, wrong duration and page errors fail the run.
* **`pnpm check:boundaries`**: a dependency-free static scan enforcing the layer rules of `docs/ARCHITECTURE.md`
  (sim/data DOM-free and deterministic, no default exports outside page roots), reporting `file:line`.
* **`pnpm verify`** is the merge gate: typecheck, test, boundaries, build, smoke of the three pages, every e2e scenario;
  `--full` adds art/audio checks. **`pnpm tools:selftest`** proves each tool against synthetic fixture pages that contain
  deliberately broken inputs, so a tool that silently stops catching defects is itself caught.
* **`pnpm sim:fuzz`** and **`pnpm sim:balance`** (Phase 2): the TypeScript sim is loaded through Vite's SSR loader (no build,
  no new dependency). A seeded bot plays whole expeditions through the public run/village/inventory API with
  invariants checked after every call (JSON/aliasing, grids, item conservation, `ok:false` ⇒ unchanged state, death rule,
  determinism by replaying the seed and comparing per-step hashes, stuck detection); a failure prints the seed, step,
  recent actions and the repro command and writes `artifacts/sim/fuzz/<seed>.json`. The balance matrix runs archetypes ×
  encounters through `simulateFight` and compares aggregates to target bands (defaults from the brief, overridable by a
  ```balance-targets block in `docs/systems/combat.md`). Both exit 3 ("area not implemented") while the contract stubs
  throw, which `verify --full` treats as a skip until `--require-sim`. A miniature sim with injectable bugs
  (`scripts/fixtures/sim-mini`) lets the selftest prove the tools catch each defect class.
* **`pnpm sim:expeditions`** reports the expedition funnel (survive / reach boss / kill boss / extract from depth 2, healthy-standard deaths) measured by sim-world's `measureExpeditions` — one definition of the veteran and of the death classes, owned by the sim — against an `expedition-targets` block in `docs/systems/world.md`, so game-feel targets ("brutal but not hopeless") are numbers a branch can be checked against.
* Headless Chrome is found via `CHROME_PATH` / `PI_DURABLE_CHROME` / well-known locations. Manual, real-browser
  playtests (Cua Driver) are Phase 4 and complement, not replace, these scripts.

## Consequences

* Agents get measurable, reproducible evidence (seeded games, frozen `?t=` animation time, seeded audio noise) and
  artifacts to look at; reviewers can re-run the same command.
* Owners must keep the page contracts stable (additive changes only) and give interactive elements `data-testid`.
* Lint thresholds are heuristics and will be tuned (`--allow`, `art-check.config.json`) as real content lands.
* Later phases reuse `scripts/lib/` for a headless sim balance/fuzz runner and full-playthrough scenarios.
