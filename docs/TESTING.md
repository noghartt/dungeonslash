# DungeonSlash — Testing & verification tooling

Agents cannot see or hear the game, so every claim ("the inventory renders", "the boss theme is not clipping") must be
backed by a tool that **measures** it and leaves **artifacts you then look at** (screenshots, contact sheets,
spectrograms). Rationale and design: `docs/adr/0010-verification-tooling.md`. Everything runs through the nix shell:
`nix develop -c pnpm <script>`.

| Script | Proves | Needs |
|---|---|---|
| `pnpm typecheck` / `test` / `build` | types, unit tests (`src/**/*.test.ts`), production bundle | – |
| `pnpm check:boundaries` | layer rules (sim/data stay DOM-free and deterministic), no stray default exports | – |
| `pnpm smoke <routes…>` | each page loads in headless Chrome without errors, screenshot per route | `build` |
| `pnpm e2e [scenario…]` | a user flow works end to end (clicks, drags, state asserts), screenshots as evidence | `build` |
| `pnpm art:check [group…]` | every gallery asset renders, is on-palette, readable, the declared size | `build` |
| `pnpm audio:check [id…]` | every track/SFX renders, is audible, not clipping, loops cleanly | `build` |
| `pnpm verify` | **the merge gate**: typecheck + test + boundaries + build + smoke ×3 + e2e boot | – |
| `pnpm tools:selftest` | the tools themselves still pass good input and catch bad input | – |

`build` first, always: the browser tools serve `dist/` with `vite preview`. To test a running dev server instead, pass
`--url http://localhost:5173` (e2e, art:check, audio:check, smoke all accept it).

## Before you post "[done]"

1. `pnpm verify` is green (it prints a compact table; each step's full log is in `artifacts/verify/<step>.log`).
2. Run the tool for **your** area and **open the artifacts with an image-capable read tool**:
   * art → `pnpm art:check <your-group>` and read `artifacts/art/<group>/_sheet.png` (+ individual `<id>.png`)
   * audio → `pnpm audio:check <ids>` and read `artifacts/audio/tracks|sfx/<id>.png`
   * UI / flow → add or update a scenario in `scripts/scenarios/` (see below), run `pnpm e2e <name>` and read the PNGs in
     `artifacts/e2e/<name>/`
   * sim / data → unit tests plus `pnpm check:boundaries`
3. Paste the relevant summary table (or its key lines) into your "[done]" post. A green tool does not replace
   looking: lint catches *broken*, only your eyes catch *ugly*.

`artifacts/` and `screenshots/` are git-ignored; never commit them.

## `pnpm check:boundaries`

Static scan of `src/` (comments and string literals ignored) printing `file:line: rule: message`; exit 1 on findings.

* `src/sim/**` and `src/data/**` must not import `render/`, `ui/`, `audio/`, `app/`, `dev/`, `main`, or `preact`,
  `@preact/*`, `vite`, `puppeteer*`; must not reference `document`, `window`, `navigator`, `localStorage`,
  `sessionStorage`, `requestAnimationFrame`, `Math.random`, `Date.now`, `new Date()` (no argument), `performance.now`,
  `crypto.getRandomValues/randomUUID`. Randomness comes from `core/rng.ts`, time is passed in.
* No `export default` anywhere in `src/` except page roots (files named by a `<script src>` in a root `*.html`, e.g.
  `src/main.tsx`) or files with `// boundaries:allow-default-export`.
* A genuine exception: `// boundaries:allow <rule>` on the same or previous line (rules: `import`, `document`, `window`,
  `math-random`, `date-now`, `new-date`, `perf-now`, `storage`, `navigator`, `raf`, `crypto-random`, `default-export`).
  Say why in the same comment. Known limit: a regex literal containing quotes or `//` can confuse the comment stripper.

## `pnpm smoke <routes…>`

Opens each route (`'/'`, `'/gallery.html#ossuary'`, `'#/village'`) in headless Chrome, waits for the page's ready flag
(`window.__ds` / `__gallery` / `__jukebox`, whichever the page defines), waits `WAIT_MS` (default 1500), saves
`screenshots/<route>.png`, and fails on uncaught exceptions, `console.error`, failed/404 requests or `__ds.errors`.
It proves "loads and does not throw", nothing more — look at the screenshot.

## `pnpm e2e [scenario…]`

Runs `scripts/scenarios/*.mjs` (all, or the named ones) in a fresh incognito browser context each. **How to write a
scenario, the full driver API and conventions: `scripts/scenarios/README.md`.** Summary:

```js
export const description = 'title -> new game -> village';
export async function run(t) {
  await t.goto('/?fresh=1&seed=1');           // waits for window.__ds.ready
  await t.click('new-game');                  // data-testid selectors only
  await t.waitForScreen('village');
  await t.assertState('has a hero', (s) => s.hero !== null);
  await t.screenshot('village');              // fails if the image is one flat colour
}
```

A scenario fails on a thrown assert/timeout **or any page error** (checked after every action). Artifacts in
`artifacts/e2e/<scenario>/`: `NN-<name>.png` screenshots, `log.txt` (every action, timestamped), `console.txt`,
`state.json` (final state; on failure the state at failure), and on failure `failure.png` + `dom.html` (the DOM at the
moment of failure — grep it for the `data-testid` you expected). Flags: `--url`, `--headed`, `--list`, `--timeout`,
`--scenarios <dir>`. Set `E2E_VERBOSE=1` to stream the log.

Rule for UI workers: **ship one scenario per feature** with your feature, add `data-testid` to every interactive
element, keep scenarios seeded (`?seed=N`, `t.newGame({seed})`, `t.loadState(state)` to jump into a situation).
`pnpm verify` runs only `boot`; run your own scenarios by name.

## `pnpm art:check [group…]`

Opens `/gallery.html?t=<ms>#<group>` per group (animation frozen via `?t=`, default 0 so results are reproducible),
and for each `<canvas data-asset>`:

* writes `artifacts/art/<group>/<id>.png` (nearest-neighbour upscaled, alpha preserved, `--scale` overrides) and
  `artifacts/art/<group>/_sheet.png` — a labelled contact sheet (id, native size, scale; red/yellow frames mark
  errors/warnings; checkerboard shows transparency)
* lints it and prints a table of flagged assets (`--all` prints everything); full data in `artifacts/art/report.json`

| flag | level | meaning |
|---|---|---|
| `blank` | **error** | canvas empty / fully transparent |
| `size-mismatch` | **error** | canvas size differs from `__gallery.assets` `w`×`h` |
| `missing` | **error** | declared asset has no canvas on the page |
| `non-deterministic` | **error** | (`--determinism`) two renders at the same `?t=` differ |
| page errors | **error** | exceptions / console.error / failed requests |
| `single-colour` | warn | one flat colour (swatches may be legitimate) |
| `off-palette` | warn | pixels not on the master palette (`--tolerance N` per-channel, `--max-off-palette F`); lists worst colours with the nearest palette entry |
| `all-black` | warn | mean luma < 0.03 and max < 0.1 |
| `washed-out` | warn | contrast (p95−p5 luma) < 0.1 at mean luma > 0.45 |
| `undeclared` | warn | canvas not listed in `__gallery.assets` |

Soft-alpha pixels are palette-checked by their RGB; `softAlphaPct` in the report shows how much there is. Exit 1 on
errors (and on warnings with `--strict`). Intentional exceptions: `--allow code:glob` or
`scripts/art-check.config.json` `{ "allow": [{ "code": "single-colour", "asset": "ui/swatch_*", "reason": "…" }] }`.

## `pnpm audio:check [id…]`

Opens `/jukebox.html`, renders each track (`--seconds`, default 20, `--intensity`) and SFX **offline in the page** via
`window.__jukebox.renderTrack/renderSfx`, measures in node and writes `artifacts/audio/tracks|sfx/<id>.png` (waveform
with RMS envelope and clipped columns in red, over a log-frequency spectrogram, 40 Hz–Nyquist, 90 dB range, time axis
in seconds) and `artifacts/audio/report.json`.

| column | meaning |
|---|---|
| peak / rms dB | dBFS of the sample peak / RMS over the whole buffer |
| LUFS | approximate integrated loudness (BS.1770 K-weighting, gated) — compare tracks with each other (spread > 8 LU warns) |
| dc | largest per-channel mean (warn > 0.02) |
| silent | share of 50 ms windows below `--silence-db` (default −60) |
| clip | runs of ≥ 2 consecutive samples at ≥ 0.999, or any sample > 1.0 |
| seam | step across the loop barline (see below) |

Errors (exit 1): `silent`, `clipping` (> `--max-clip` runs, default 0), `nan`, `duration` (≠ requested), `render`
exception, page errors. Warnings: `dc-offset`, `too-quiet`/`too-loud`, `mostly-silent`, `seam-click`, `seam-level`,
`long-sfx`, loudness balance (`--strict` fails on them). **Loop seam**: if the jukebox exposes
`__jukebox.loopSeconds[id]` (length of the repeating region) and optionally `introSeconds[id]`, one render of
intro + loop + 0.5 s is made (`--max-seconds` caps it, default 180) and the sample step across the barline at
t = intro + loop is compared with the local step (a click shows as a large ratio). `--full` makes that render the one
the metrics come from. How to read a plot: waveform should look like music (dynamics, no flat-topped red columns);
the spectrogram shows *where* the energy is — bass/organ at the bottom, bells/chimes as horizontal lines high up,
noise (hits, gore) as vertical smears, section changes as visible texture changes.

## `pnpm verify`

Runs typecheck, test, boundaries, build, smoke (`/`, `/gallery.html`, `/jukebox.html`) and `e2e boot`; prints one line
per step and a final table; failing steps show their last 25 log lines. `--full` adds `art:check` and `audio:check`;
`--only a,b`, `--skip a,b`, `--bail` are available. smoke/e2e/art/audio are skipped when the build failed. This is the
gate before every merge.

## The tools' own tests

`pnpm tools:selftest` runs each tool against synthetic fixtures in `scripts/fixtures/` (a fake gallery, jukebox and
game exposing the real hooks, each with deliberately broken variants: blank canvas, off-palette pixels, silent and
clipping audio, a page error, failing scenarios, boundary violations) and asserts that good input passes and bad
input is caught with the right flag. Run it after touching anything in `scripts/`.

## Manual / real-browser playtests (Phase 4)

These tools are headless and scripted. Phase 4 playtests of feel, pacing, readability and bugs the scripts cannot
anticipate use a real browser, driven interactively with **Cua Driver** (screenshots, real mouse and keyboard) on top of
`window.__ds` for state inspection; findings that can be automated afterwards become e2e scenarios. Phase 4 also adds a
headless balance/fuzz runner over the sim (thousands of seeded fights and bot-played runs checking invariants) and
full-playthrough scenarios; `scripts/lib/` (server, browser, driver, png, image, audio) is built to be reused for them.

## Page contracts the tools rely on

* Game: `window.__ds = { ready, screen(), state(), navigate(screen, params?), newGame({name?, origin?, seed?}),
  loadState(state), errors: string[] }`, URL `?seed=N`, `?fresh=1`, `data-testid` on interactive elements.
* Gallery: `/gallery.html#<group>`, `?t=<ms>`, `<canvas data-asset="<group>/<id>" data-group="<group>">` at native size,
  `window.__gallery = { ready, groups, assets: {id, group, w, h}[], palette: '#rrggbb'[] }`.
* Jukebox: `/jukebox.html`, `data-testid="track-<id>" | "sfx-<id>"`, `window.__jukebox = { ready, tracks, sfx,
  renderTrack(id, seconds, intensity?), renderSfx(id), loopSeconds?, introSeconds? }`.
