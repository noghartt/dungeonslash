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
| `pnpm sim:expeditions [--runs N]` | sim-world's bot plays first expeditions of new / veteran heroes: survival, boss reach/kill, extraction from depth 2, deaths by class (greed vs unfair) vs the `expedition-targets` bands | – |
| `pnpm verify` | **the merge gate**: typecheck + test + boundaries + build + smoke ×3 + **every** e2e scenario in `scripts/scenarios/` | – |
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
`pnpm verify` runs **all** non-slow scenarios in `scripts/scenarios/` (a scenario exporting `slow = true` is skipped by default; `pnpm e2e --slow | --only-slow | <name>` runs it) (so a merge cannot hide a broken feature flow; keep each scenario fast and deterministic): `boot`, `playthrough` (the whole loop as a player: shop → Gate → Ossuary → every room, fights through the real battle scene at 4× → boss/death/extraction → sell + treat → a second expedition; asserts the run and battle HUDs equal the state at checkpoints and no `__ds.errors`; `PLAYTHROUGH_SEED` / `PLAYTHROUGH_ORIGIN` soak other games), `shell-walk` (new game → village → settings → gate → dungeon, the placeholder flow while the sim is stubbed, save + reload + Continue) and every feature scenario; run one by name with `pnpm e2e <name>`. Driver helpers for the shell: `t.phase()`, `t.waitForPhase(name)`, `t.reload()`.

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
supplies = sim-combat's `challenger`), `l8`, `l12` (the challenger levelled with `stats.grantXp`, points spent on seeded random
allocatable tree nodes, gear = the kit's base ids regenerated with `items.generateItem` at the tier's ilvl/rarity); `starter`/
`challenger` come from `src/sim/combat/balance.ts` — the builders the bands are written for — with a generic fallback) × **encounters** (every fight index rolls its own encounter — `dungeon.rollEncounter`, so the table weights hold — and all archetypes face the same rolls; until sim-world's lands, the weighted `data/enemies` tables instantiated at the depth) run through `combat.simulateFight(hero, encounter, seed, {keepEvents: true})`.
Flags: `--fights N` per cell (default 100), `--heroes K` (heroes built per origin × tier with different tree picks / gear rolls, fights spread over them; default 6 — levelled tiers vary, `starter`/`l4` are deterministic and collapse to one), `--depths 1,2,3`, `--tiers`, `--origins`, `--kinds
combat,elite,boss`, `--dungeons`, `--light` (80), `--max-turns` (500), `--detail` (every cell), `--strict`, `--seed`.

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

## `pnpm sim:expeditions [--runs N]`

The expedition-level yardstick (per-fight balance is `sim:balance`): **sim-world's bot** (`createBot`/`botStep`, default policy,
depth limit 1 for `first`, 2 for `veteran`, override with `--policy '{"maxDepth":2,…}'`) plays the *first expedition* of a hero —
buying supplies from the starting gold, entering the Ossuary, … until it is back in the village — for `--runs` seeds per scenario ×
origin (default 100 → 800 expeditions in ≈ 20 s; `--expeditions K` plays K in a row with the same hero). Scenarios
(`--scenarios first,veteran`, aliases `fresh`/`l4`): `first` = a new hero with its kit; `veteran` = level 4, one tier of gear
(ilvl-2 magic), +300 gold; `l8`, `l12` = the `sim:balance` recipes inside a real `GameState`. Reported per scenario (and per origin):

| column | meaning |
|---|---|
| survived | extracted by any means (boss aftermath, exit room, return bell) |
| reached boss / killed boss | entered the depth-1 boss room / the first boss was killed (`counters.bossesKilled > 0`) |
| depth 2 / extracted from d2 | got to depth ≥ 2 / extracted after depth ≥ 2 |
| deaths by class | **greed**: entered the fatal room below 50 % HP, starving or at light < 20 · **overreach** (ruling #904): died in a standard room (combat/elite) at a depth whose intended level band is above the hero's level — depth d is tuned for levels 4(d−1)+1…4d, so level 4 at depth 2 overreaches — counted with greed, never as an "unfair" death · **hurt**: standard room entered at 50–70 % HP · **boss** · **elite** · **healthy**: died *in the fight* of a standard room entered with ≥ 70 % HP (the "unfair" kind; dying on entry — starvation tick, hidden trap — is a hazard) · **hazard**: trap/event/curio… |

**Bands**: the ```expedition-targets block of `docs/systems/world.md` (sim-world's "Expedition targets"; same shape and metric names
as its `measureExpeditions`), else the brief's defaults:

````
```expedition-targets
[{"scenario": "first", "survived": [0.55, 0.65], "reachedBoss": [0.45, 0.55], "killedBoss": [0.25, 0.35], "healthyStandardDeathShare": [0, 0.25]},
 {"scenario": "veteran", "killedBoss": [0.5, 0.6], "extractedFromDepth2": [0.05, 1], "healthyStandardDeathShare": [0, 0.25]}]
```
````

Metrics: `survived reachedBoss killedBoss reachedDepth2 extractedFromDepth2 greedDeathShare healthyStandardDeathShare` (fractions of the
scenario's first expeditions; the death shares are fractions of deaths); `tier`/`survive`/`killBoss`/… are accepted aliases. Out-of-band
metrics are warnings (`--strict` fails; the gate does not use it until balance pass 2 has landed); errors (exit 1): a bot expedition
over `--max-steps` actions ("stuck"), a bot that reports `stuck`, an exception, and with `--check` any invariant violation of
`sim:fuzz` after any step. Exit 3 = not implemented. `artifacts/sim/expeditions.json` keeps every expedition (outcome, depth, death
class, cause, entry condition). This tool measures independently of `measureExpeditions` (src/sim/run/expeditions.ts, used by
sim-world's bench): the two should agree within sampling noise — a persistent gap means one of them is wrong.

## `pnpm verify`

Runs typecheck, test, boundaries, build, smoke (`/`, `/gallery.html#styleframe` — one group, the full gallery is slow and `art:check` covers every group —, `/jukebox.html`) and `pnpm e2e` (all scenarios); prints one line
per step and a final table; failing steps show the first failure (25 lines of context). `--full` adds `art:check`, `audio:check` and a short `sim:fuzz` (a step that exits 3 = "not implemented yet": sim stubs throw, or `/gallery.html` still has no `window.__gallery`, is *skipped*; `--require-all` turns the skip into a failure; **implied by `--full`** now that nothing is stubbed, `--allow-skip` opts out);
`--only a,b`, `--skip a,b`, `--bail` are available. smoke/e2e/art/audio are skipped when the build failed. This is the
gate before every merge.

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
* Gallery: `/gallery.html#<group>`, `?t=<ms>`, `<canvas data-asset="<group>/<id>" data-group="<group>">` at native size,
  `window.__gallery = { ready, groups, assets: {id, group, w, h}[], palette: '#rrggbb'[] }`.
* Jukebox: `/jukebox.html`, `data-testid="track-<id>" | "sfx-<id>"`, `window.__jukebox = { ready, tracks, sfx,
  renderTrack(id, seconds, intensity?), renderSfx(id), loopSeconds?, introSeconds? }`.
