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
| `pnpm sim:fuzz [--seeds N] [--seed S]` | a bot plays whole expeditions through `src/sim/run`; every call is checked against the sim invariants; seeded and deterministic | – |
| `pnpm sim:balance [--fights N]` | hero archetypes × encounters through `simulateFight`: win rate, fight length, damage, deaths by cause vs target bands | – |
| `pnpm sim:expeditions [--seeds N]` | reports sim-world's `measureExpeditions` (new / veteran heroes with its bot): survival, boss reach/kill, extraction from depth 2, healthy-standard death share vs the `expedition-targets` bands | – |
| `pnpm verify` | **the merge gate**: typecheck + test + boundaries + build + smoke ×3 + **every** e2e scenario in `scripts/scenarios/` | – |
| `pnpm social:stills [--only group,…]` | films the social image pack in `artifacts/social/stills/`: `shots`, `keyart`, `cards`, `x-set`, `carousel` (PNG + PDF), `index` (contact page and sheet). Layout groups reuse the clean masters. | `build`, Chrome |
| `pnpm trailer --cut social` | films the Drowned Abbey hook, company spot and reply loop; square/portrait field notes pair a HUD-free battle detail with the complete game plate. The `-full` feed alternatives show only one uncropped, full-width 1080×608 game frame (3× nearest then area resampling). MP4s, GIF, caption timings and contact sheets: `artifacts/social/cuts/` | `build`, ffmpeg |
| `pnpm trailer [--shots id,…] [--only video\|stills]` | not a check: films `docs/media/` (the trailer, its GIF and poster, the README screenshots) from seeded fights on a virtual clock (`scripts/lib/capture.mjs`), with the game's own sound; reproducible | `build`, ffmpeg |
| `pnpm trailer --cut walkthrough [--shots id,…] [--no-mux]` | Films the captioned 0.5.0 walkthrough in `artifacts/social/walkthrough/`: 720p and 1080p MP4s, poster, chapters, shot list and contact sheet. `--shots` replaces selected footage and audio; `--no-mux` leaves them in the work cache for a later `--only mux` print. | `build`, ffmpeg |
| `pnpm trailer --cut full [--shots id,…]` | not a check: the full trailer (`docs/media/trailer-full.mp4` + `trailer-full-poster.png`): the village, the vault and the grid inventory, tactics, the map, fights, the body, extraction, with captions; the UI is driven by CDP mouse input on the same virtual clock (`scripts/lib/trailer-full.mjs`, states from `scripts/lib/trailer-states.mjs`) | `build`, ffmpeg |
| `pnpm trailer --cut v2 [--out dir] [--shots id,…] [--no-mux \| --only mux]` | not a check: the ~30 s painted-art cut for the feeds (`scripts/lib/trailer-v2.mjs`, states from `scripts/lib/trailer-v2-states.mjs`): the animated title, Gravenhold, the Ossuary, the Cathedral, the Abbey and the Abbess, every page pinned to `?art=v2&sound=v2`, each fight's pack files decoded before it is filmed (an effect the procedural layer draws, or a file let go, is reported per shot), the score the v2 pack's own `title` and `boss` files cut on their beats, normalised to −14 LUFS / ≤ −1 dBTP on the decoded AAC. 1920×1080 (the 1280×720 film ×1.5 nearest: every game pixel 3×3) and 1080×1080 MP4s, poster, contact sheet (a frame every 2 s), shot list; default `artifacts/trailer-v2/` | `build`, ffmpeg |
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
   * sim / data → unit tests plus `pnpm check:boundaries`; sim areas also run `pnpm sim:fuzz` (and `sim:balance` for combat/items/stats changes) once the areas they need have landed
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

`--device <name>` opens the routes as a phone or tablet (presets in `scripts/lib/devices.mjs`: `iphone-landscape`
844×390 @3, `iphone-portrait`, `iphone-max-landscape`, `iphone-se-landscape` 667×375 @2, `android-landscape`
915×412 @2.625, `android-dense-landscape` 740×360 @4, `ipad-landscape` 1180×820 @2, `ipad-classic-landscape`, each
with a `-portrait` twin; `--device list` prints them): viewport, pixel ratio, touch emulation, a mobile user agent and
the safe-area insets of the notch. The screenshot is `screenshots/<route>@<device>.png`, scaled to stay within 2000 px
so image tools can read it (`--full-res` keeps device pixels):

```sh
pnpm build && pnpm smoke --device iphone-landscape '/' '/?fresh=1&seed=1&new=1'
pnpm smoke --device iphone-portrait '/'        # the rotate-your-device layer
```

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

**Phones and tablets** (ADR 0027): a scenario that exports `device` (a preset name or
`{ width, height, deviceScaleFactor, isMobile, hasTouch, isLandscape, userAgent?, safeArea? }`) runs with touch
emulation, a mobile user agent and safe-area insets; the driver then offers real touches — `t.tap(testid)`,
`t.longPress(testid, ms = 550)`, `t.touchDrag(from, to)` (pointer events with `pointerType: 'touch'`) — and
`t.setDevice(name)` to turn or swap the device in place. Details and caveats (no `contextmenu` on a long press, the
click that follows it) are in `scripts/scenarios/README.md` § Touch devices. `mobile-layout` is the shell's scenario:
seven devices in landscape and upright — the game inside the window and the safe area, no page scroll, the rotate layer
exactly on phones held upright (a modal dialog: game inert, shortcuts deaf, focus restored), a new hunt started by
taps, the keyboard not squeezing the game, the fullscreen toggle (its whole touch target clear of the game; absent
without the Fullscreen API — the `iphone-*` presets — and in a home-screen app), hidden-page save / pause / audio
suspend (also hidden → visible → hidden in one breath), the audio unlock under the real autoplay policy (a second,
gated browser: finger down does not start the context, finger up does), the manifest and its icons. The UI's touch input is covered by
`mobile-touch` (title → village, item tooltip, long-press menu, touch drag with on-screen rotate, character sheet),
`mobile-touch-tree` (pinch, pan, pick, allocate) and `mobile-touch-run` (map, battle) — they set up the phone
themselves and use `scripts/scenarios/touch-lib/` (CDP touches, pinch); any mouse or keyboard input fails them.

**Gamepad** (ADR 0033): headless Chrome has no pad, so `scripts/scenarios/pad-lib/pad.mjs` stubs one in the page —
`connectPad(t)` replaces `navigator.getGamepads()` with a standard-mapping pad and fires `gamepadconnected`;
`press(t, 'a' | 'b' | 'x' | 'y' | 'lb' | 'rb' | 'lt' | 'rt' | 'select' | 'start' | 'up' | 'down' | 'left' | 'right')`
holds a button for a few frames (the game polls once per animation frame) and releases it; `focused(t)` reads the
focused element and whether the focus ring is up; `padGoto(t, testid)` walks the focus there with the D-pad and fails
if it cannot. `gamepad-navigate` drives title → new hunt → village → market (pick / carry / rotate / drop, buy by
carrying, item menu) → settings tabs → tree nodes → battle pause and speed with it; `input-rebind` covers Settings →
Controls with the keyboard.

Rule for UI workers: **ship one scenario per feature** with your feature, add `data-testid` to every interactive
element, keep scenarios seeded (`?seed=N`, `t.newGame({seed})`, `t.loadState(state)` to jump into a situation).
`pnpm verify` runs **all** non-slow scenarios in `scripts/scenarios/` (a scenario exporting `slow = true` is skipped by default; `pnpm e2e --slow | --only-slow | <name>` runs it) (so a merge cannot hide a broken feature flow; keep each scenario fast and deterministic): `boot`, `playthrough` (the whole loop as a player: shop → Gate → Ossuary → every room, fights through the real battle scene at 4× → boss/death/extraction → sell + treat → a second expedition; asserts the run and battle HUDs equal the state at checkpoints and no `__ds.errors`; `PLAYTHROUGH_SEED` / `PLAYTHROUGH_ORIGIN` soak other games), `shell-walk` (new game → village → settings → gate → dungeon, the placeholder flow while the sim is stubbed, save + reload + Continue) and every feature scenario (`run-abbey`: the Drowned Abbey from the locked Gate to the Abbess's High Tide, ADR 0029; post-MVP: `title-extras`, `run-death-permadeath` (ADR 0028), `inventory-repair`, `inventory-repair-phone` (ADR 0031), `village-flea-market` (ADR 0032), `input-rebind`, `input-guards`, `gamepad-navigate` (ADR 0033), `village-hire`, `battle-party`, `company-phone`, `company-gamepad` (ADR 0030), `glossary-nested`, `glossary-nested-phone` (ADR 0034), `tutorial-first-steps`, `tutorial-battle`, `tutorial-phone` (ADR 0035), `settings-art-set` (ADR 0036: the art set persists, applies without a reload and changes the frame; `window.__ds.art()` says which set is drawn, what the pack holds and what is decoded; `?art=legacy|v2` pins the set for a smoke route)); run one by name with `pnpm e2e <name>`. Driver helpers for the shell: `t.phase()`, `t.waitForPhase(name)`, `t.reload()`.

**The tutorial** (ADR 0035): tours and hints are **off by default in automation browsers** (`navigator.webdriver`, set
by puppeteer: e2e, smoke, trailer, art tools), so no scenario meets a tour it did not ask for. A scenario (or a smoke
route) that wants them adds `?tutorial=on`; `?tutorial=off` turns them off in a real browser; `?tour=<id>&step=N` opens
a tour at a step (screenshots of one card); `__ds.tutorial` reads and drives them (`state()`, `set`, `start`, `step`,
`end`, `replay`). The tutorial's own scenarios — `tutorial-first-steps`, `tutorial-battle`, `tutorial-phone` — use
`scripts/scenarios/tutorial-lib/tour.mjs` (`tourInfo`, `assertCardPlaced`: visible, inside the view, clear of its
spotlight; `waitForStep`, `walkTour`).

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

## `pnpm sim:fuzz [--seeds N] [--seed S]`

A seeded bot plays whole expeditions through the **public** sim API and the harness checks the invariants after every
call. TypeScript is loaded through Vite's SSR loader (`scripts/lib/sim-loader.mjs`), so it runs the real `src/` code
with no build step (~1 s startup). Flags: `--seeds N` (default 20, from `--from`, default 1), `--seed S` (one seed, add
`-v` for the action-by-action trace), `--expeditions K` (default 3 per seed), `--max-depth D` (bot stops descending,
default 6), `--max-steps` (budget per expedition), `--no-determinism`, `--out`. **Reaching the deep game**: a level-1 hero with
random tree picks dies at the first bosses, so the interesting flows (aftermath, descend, endless depths) need a stronger bot:
`--lifeline` (heal to full between rooms through sim/body; the *diver* persona always does), `--attrs N` (add N to every base
attribute before the first expedition: `--attrs 40` reaches depth 8–10 and ≈90 % extractions), `--hero-level L` (grantXp).
`--bot sim` drives sim-world's `botStep` instead of this tool's bot, under the same invariants. `--r7 auto|on|off` controls the R7 debt rules (bank share on death, repay share of every gain, `DEBT_CAP`), whose constants are READ from `src/data/ids.ts`: `auto` (default) enforces them as soon as `src/sim` uses the constants. `--allow-shared-refs` is a
triage switch: objects shared between two places of the state are tolerated (cycles never are) so that deeper bugs show
while a known aliasing bug is being fixed. With several failures the tool prints **failure classes** (same kind and message
shape, with example seeds) so one bug is one line. Typical deep soak:
`pnpm sim:fuzz --seeds 150 --lifeline --attrs 40 --max-depth 10 --expeditions 4` (≈ 4 min).

**The bot** (one of three personas per seed: cautious / greedy / diver) loops: village (spend passive points, shop for
rations/torches/bandages with `village.buy`, `sell`, services, vault/pouch upgrades, random inventory moves —
`equip/unequip/rotate/splitStack/quickMove/moveItem/prepareScroll`) → `enterDungeon` → on the map `availableMoves` +
`moveTo`; in a room `resolveRoom(<an enabled choice id>)`; `advanceCombat` (+ occasional `commandCombat`); loot with
`inventory.quickMove` then `leaveRoom`; `useItem` for rations, torches, bandages; after a boss `canExtract` /
`descend` / `extract`; on death or extraction `returnToVillage`. Only `GameState` and the public functions are used.

**Checked after every action** (`scripts/lib/sim-invariants.mjs`, unit-tested by the selftest):

| check | meaning |
|---|---|
| JSON | state is plain data a save can restore: no NaN/Infinity, functions, symbols, BigInt, class instances, accessors, **non-enumerable properties**, `undefined` values (a save drops them), cycles, and no object shared by two places (a save would split it). Checked first: a non-serializable state is reported alone, as a seed artifact, before any structural walk |
| grids | every grid (pockets, equipped belt/backpack/pouch, stash, loot, nested containers): positive integer size, ids and `owner` consistent, items in bounds, no overlap (rotation aware), slot grids one item per slot, filters, stack ≤ `maxStack`, container nesting rule (strictly smaller area), `stashOnly`, equipment slot fit, two-hander blocks the off hand, scroll slots (contract-5, rulings #476/#477: `scrolls.length ≥ scrollSlots`; outside a fight it equals the stat or exceeds it with an occupied last slot — sealed scrolls stay, empty holes before them are fine, only trailing empties are trimmed) |
| ids / duplicates | every item instance id appears once in the whole state, shop stock included |
| hero | level 1..60, `0 ≤ xp < xpToNext`, points ≥ 0, stress 0..200, one of affliction/virtue, `validateBody` empty, part HP within `[0, partMaxHp]`, severed ⇒ 0 HP |
| village | gold is a non-negative integer, stash `10 × (12 + 4·vaultLevel)`, vault/pouch levels, meta counters |
| run | status ↔ room ↔ phase consistency, position on the map, `validateLevel` empty, light 0..100, hunger/counters sane, `dead`/`extracted` ⇒ `ended` + `lastRun` |
| combat | HP within part max, Σ parts = HP, gauge/essence/cooldowns in range, **hero combatant mirrored into `hero.body` / `hero.mind`**, event stream well-formed (one `combatStart`, no action by the dead, one `combatEnd`, finite amounts) |
| `ok:false` | a failed action must leave the state **byte-identical** |
| item conservation | pure inventory moves (`moveItem`, `quickMove`, `equip`, `rotate`, `splitStack`, …) change no base-id count; `buy`/`sell` change exactly the bought/sold count and gold by exactly `paid`/`gained`; `useItem` never creates items |
| run isolation | stash and shops are frozen during an expedition (the one exception: on the dying step the Gravedigger's burial kit — `BURIAL_KIT` of src/sim/run/flow.ts, read by the tool — may appear, checked EXACTLY by `checkBurial` over the stash and the naked hero: per base, charity units added ≤ the kit's count; every new item charity; the stash grid header unchanged; every old stash item still there, same cell, same flags, stack never smaller; only charity stacks may grow, an ordinary stack never does); banked gold and `village.debt` are reconciled EXACTLY per step: an ordinary step changes neither; the dying step lowers the bank by the `deathFee` events and raises the debt by `debtAdded`; the extracting step (and the return home, which also banks a dead hero's secure-pouch coins) raises the bank by the `deposited` events and lowers the debt by `debtRepaid`, and never creates money (bank gain + debt repaid ≤ coins that left the bags); `lastRun.deathFee = feePaid + debtAdded`; village sales repay the debt before they raise the bank |
| flee (contract-6, R1 of #661) | a successful flee slips PAST the room: the node is `fled` **and** `visited`, `run.position` stays on it, `run.room` cleared, status `map`, no XP granted, a `stress` event with reason `fled` (> 0), a fled node is never enterable again (the bot asks; the sim must refuse and change nothing), no hero inside a fled room; a death by the retreat's own stress is judged by the death rules instead |
| map flags | `fled` without `visited`, `trapDetected` on a non-trap node, and trap knowledge that disappears within a level (contract-9) are violations |
| death | after death only the secure pouch and its contents remain of the carried/equipped items, plus NEW `charity: true` burial-kit units on the naked hero when the stash is full (≤ 12; a survivor that is not charity, or a charity unit that existed before the death, is a violation) |
| no stuck state | per-expedition action budget, a fight may not outlive 700 actions, `moveTo`/`resolveRoom`/`leaveRoom`/`advanceCombat` that leave the state unchanged 4× in a row, a room with no enabled choice where `leaveRoom` fails, status `map` without `availableMoves` |
| determinism | every seed is played twice; the per-step state hashes must be identical (reports the first diverging step and action) |

**On failure** it prints the seed, step, persona, the violated invariant(s), the last 14 actions and the command to
reproduce (`pnpm sim:fuzz --seed S -v`; the bot is deterministic, so the seed is the minimal repro), and writes
`artifacts/sim/fuzz/<seed>.json` (all actions, the state before and after the failing action, hash trace, recent
events). Exit codes: **0** clean · **1** invariant failed · **2** setup/usage error · **3** a sim area is not implemented
yet (the contract stubs throw): it prints `area not implemented: sim/<area>.<fn>`. `pnpm verify --full` runs
`sim:fuzz --seeds 5` and **skips** it on exit 3; add `--require-all` once all areas have landed so that it fails instead.

## `pnpm sim:balance [--fights N]`

Matrix of hero **archetypes** (`scripts/lib/sim-archetypes.mjs`: 4 origins × tiers `starter` (origin kit, L1), `l2` (level 2 + supplies), `l4` (level 4 + shop
supplies = sim-combat's `challenger`), `l8`, `l12`, `l16` (the challenger levelled with `stats.grantXp`, points spent on seeded random
allocatable tree nodes, gear = the kit's base ids regenerated with `items.generateItem` at the tier's ilvl/rarity); `starter`/
`challenger` come from `src/sim/combat/balance.ts` — the builders the bands are written for — with a generic fallback) × **encounters** (every fight index rolls its own encounter — `dungeon.rollEncounter`, so the table weights hold — and all archetypes face the same rolls; until sim-world's lands, the weighted `data/enemies` tables instantiated at the depth) run through `combat.simulateFight(hero, encounter, seed, {keepEvents: true})`.
Flags: `--fights N` per cell (default 100), `--heroes K` (heroes built per origin × tier with different tree picks / gear rolls, fights spread over them; default 6 — levelled tiers vary, `starter`/`l4` are deterministic and collapse to one), `--depths 1,2,3`, `--tiers`, `--origins`, `--kinds
combat,elite,boss`, `--dungeons` (default all three: `ossuary,crimson_cathedral,drowned_abbey`), `--light` (80), `--max-turns` (500), `--detail` (every cell), `--strict`, `--seed`.

Fight seeds are numbered in the order the cells are fought. What was added after the MVP (the Drowned Abbey, the `l16` tier; ADR 0029)
is fought in a **second pass**, so every cell of the older matrix keeps its seeds and reads the same numbers as before the addition
(`LATE_DUNGEONS` / `LATE_TIERS` in the script; keep `l16` the last key of `TIERS`). A later addition goes into the late lists too.

The table aggregates over the 4 origins (one row per tier × dungeon × depth × kind): **win** (and the min–max range across origins), mean/p90 **turns**
(= actions), **HP lost** (% of max), **stress** gained, **wounds**, **severed** limbs, consumables used and **deaths by
cause** (share of lost fights, from the hero's `death` event). `artifacts/sim/balance.json` has every cell.

**Target bands**: the built-in defaults are the brief's (starter d1 combat 85–95 % win, elite 65–75 %, l4 d1 boss
50–60 %, 8–20 actions); `docs/systems/combat.md` overrides them with a fenced block

````
```balance-targets
[{"tier": "starter", "dungeon": "ossuary", "depth": 1, "kind": "combat", "win": [0.85, 0.95], "turns": [8, 20], "note": "…"}]
```
````

Cells outside a band show `win LOW/HIGH`, `turns LOW/HIGH`; an **origin outlier** is flagged when one origin wins ≥ 25 pp
less than the average (every origin must be viable). **Errors** (exit 1): a fight reaching `--max-turns` (stalemate),
event-stream violations, bad hero state after a fight (NaN, HP out of range, `validateBody`), `simulateFight` modifying its
input hero, a replayed fight (every 25th) that differs, an exception. Band deviations are warnings (`--strict` fails on
them): balance is a judgement, not a gate. Exit 3 = area not implemented, as for `sim:fuzz`.

## `pnpm sim:expeditions [--seeds N]`

The expedition-level yardstick (per-fight balance is `sim:balance`) is a **reporter of one measurement**: sim-world's
`measureExpeditions` (`src/sim/run/expeditions.ts`) — its bot, its veteran builder (`makeVeteran`: level 4, one gear tier, +300 gold,
depth limit 2) and its death classification live THERE, so there is a single number (ruling #914; the old per-run CLI with its own
`advanceHero` veteran and classifier is gone). The tool runs every scenario the sim knows (`EXPEDITION_SCENARIOS`): `first` (a new hero,
depth limit 1), `veteran` and `abbey` (ADR 0029: `makeAbbeyVeteran`, level 12 in rare ilvl-6 gear, sent to the Drowned Abbey, depth limit 1)
(`--scenarios first,veteran,abbey`, aliases `fresh`/`l4`) for `--seeds N` expeditions each (default 640, spread over the four origins; `--runs M`
= M per origin), prints survived / reached boss / killed boss / depth 2 / extracted from d2 / deaths with the healthy-standard share /
per-origin survival and boss kills / death causes and rooms, and compares them with the bands.

**Bands**: the ```expedition-targets block of `docs/systems/world.md` (the definitions of "healthy" and the classes are in its §8), else
the brief's defaults. Shape and metric names are those of `measureExpeditions`:

````
```expedition-targets
[{"scenario": "first", "survived": [0.55, 0.7], "reachedBoss": [0.55, 0.65], "killedBoss": [0.25, 0.35], "healthyStandardDeathShare": [0, 0.25]},
 {"scenario": "veteran", "killedBoss": [0.45, 0.6], "extractedFromDepth2": [0.1, 0.2], "healthyStandardDeathShare": [0, 0.25]}]
```
````

Metrics: `survived reachedBoss killedBoss reachedDepth2 extractedFromDepth2 healthyStandardDeathShare` (old names `tier`, `survive`,
`killBoss`… are accepted; `greedDeathShare` is no longer measured here). Every band is judged against the **95 % Wilson interval** of the estimate (ruling #1093): `in band` (estimate inside), `edge` (outside, but the interval still reaches the band — within sampling noise: printed with n and the interval, never counted), `OUT` (the whole interval is outside: a warning, and what `--strict` fails on); at n = 640 the standard error of a 70 % share is ~1.8 points. Stuck
expeditions are errors; exit 3 = not implemented; exit 2 = usage, or a sim without `measureExpeditions`. Try other bots with
`--policy '{"greed":1}'`. `artifacts/sim/expeditions.json` keeps the summary. The independent oracle of the bot's play is `sim:fuzz --bot sim`
(invariants after every step).

## `pnpm verify`

Runs typecheck, test, boundaries, build, smoke (`/`, `/gallery.html#styleframe` — one group, the full gallery is slow and `art:check` covers every group —, `/jukebox.html`) and `pnpm e2e` (all scenarios); prints one line
per step and a final table; failing steps show the first failure (25 lines of context). `--full` adds `art:check`, `audio:check` and a short `sim:fuzz` (a step that exits 3 = "not implemented yet": sim stubs throw, or `/gallery.html` still has no `window.__gallery`, is *skipped*; `--require-all` turns the skip into a failure; **implied by `--full`** now that nothing is stubbed, `--allow-skip` opts out);
`--only a,b`, `--skip a,b`, `--bail` are available. smoke/e2e/art/audio are skipped when the build failed. This is the
gate before every merge.

## `node scripts/make-icons.mjs`

Not a check: renders the home-screen icons (`public/icons/icon-192.png`, `icon-512.png`, `icon-maskable-512.png`,
`apple-touch-icon.png`) from the title backdrop in the gallery (`/gallery.html?t=0#env`, frozen clock) through headless
Chrome. Needs a build; run it again when the title art changes and commit the PNGs (then build again so `dist/` has them).

## The tools' own tests

`pnpm tools:selftest` runs each tool against synthetic fixtures in `scripts/fixtures/` (a fake gallery, jukebox and
game exposing the real hooks, each with deliberately broken variants: blank canvas, off-palette pixels, silent and
clipping audio, a page error, failing scenarios, boundary violations; and `sim-mini`, a miniature sim with 15 injectable
bugs — `MINI_BUG=overlap|dup_item|death_keeps|stuck_map|nondeterministic|…` — for `sim:fuzz` / `sim:balance`) and asserts that good input passes and bad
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
  Shell (ADR 0026, 0027): `__ds.stage.layout()`, `__ds.stage.paused()`, `__ds.shell()` (`rotating`,
  `fullscreenOffered`), `__ds.audio().context`, `?safe=top,right,bottom,left` (safe-area insets by hand),
  `[data-testid="stage" | "ui-root" | "stage-frame" | "shell-rotate" | "shell-fullscreen"]`.
* Gallery: `/gallery.html#<group>`, `?t=<ms>`, `<canvas data-asset="<group>/<id>" data-group="<group>">` at native size,
  `window.__gallery = { ready, groups, assets: {id, group, w, h}[], palette: '#rrggbb'[] }`.
* Jukebox: `/jukebox.html`, `data-testid="track-<id>" | "sfx-<id>"`, `window.__jukebox = { ready, tracks, sfx,
  renderTrack(id, seconds, intensity?), renderSfx(id), loopSeconds?, introSeconds? }`.
