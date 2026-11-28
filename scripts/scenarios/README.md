# e2e scenarios

`pnpm e2e [name…]` runs every `scripts/scenarios/*.mjs` (or just the named ones) in headless Chrome against
`vite preview` of `dist/` (so `pnpm build` first), one fresh incognito browser context per scenario.
Use `--url http://localhost:5173` to run against `pnpm dev` instead, `--headed` to watch, `--list` to list.

## Anatomy of a scenario

```js
// scripts/scenarios/new-game.mjs
export const description = 'title -> name the hero -> village';   // shown by --list
export const timeoutMs = 30000;                                     // optional, default 60 000
export const viewport = { width: 1280, height: 720 };               // optional
export const ignoreErrors = [];                                     // optional RegExp[] of tolerated page errors

export async function run(t) {
  t.step('open the title screen');
  await t.goto('/?fresh=1&seed=1');             // waits for window.__ds.ready
  await t.waitForScreen('title');

  t.step('create a hero');
  await t.type('name-input', 'Aldric');
  await t.click('start-btn');
  await t.waitForScreen('village');
  await t.assertState('hero is named', (s) => s.hero.name === 'Aldric');
  await t.screenshot('village');
}
```

Scenarios are plain ES modules with **named** exports (`run` is required). Fail by throwing or by any driver
assertion; a scenario also fails on **any** page error (uncaught exception, `console.error`, failed request,
HTTP ≥ 400, anything pushed to `window.__ds.errors`), checked after every driver action and at the end.

## Driver API (`t`)

| call | does |
|---|---|
| `t.step(label)` | names the phase (log + failure messages) |
| `t.goto(path, {ready='__ds', timeout})` | navigate (path relative to the server root), wait for `window.<ready>.ready`; `ready:false` skips |
| `t.click(testid)` / `t.hover(testid)` | wait for `[data-testid]` to be visible, scroll into view, click/hover |
| `t.type(testid, text, {clear=true})` | focus, clear, type |
| `t.press(key, {times})` | keyboard (`'Enter'`, `'Escape'`, `'ArrowDown'` …) |
| `t.drag(fromTestid, toTestid \| {x,y})` | pointer down on the centre of the first, move in steps, release over the second |
| `t.waitForScreen(name)` | polls `__ds.screen()` |
| `t.waitFor(fn(state, screen), {timeout, label})` | polls until `fn(await __ds.state())` is truthy (fn runs in node) |
| `t.assertState(label, fn(state, screen))` | immediate assertion on the current state |
| `t.state()` / `t.screen()` | current `GameState` JSON / screen name |
| `t.newGame(opts)` / `t.navigate(screen, params)` / `t.loadState(state)` | `window.__ds` shortcuts for setup (skip UI you are not testing) |
| `t.clickIfPresent(testid, {timeout})` | click an optional element (confirm modal) if it appears, return whether it did |
| `t.exists(testid)` / `t.text(testid)` / `t.testIds()` | DOM queries via `data-testid` |
| `t.screenshot(name, {selector, allowBlank})` | `NN-name.png`; **fails if the image is one flat colour** |
| `t.assertCanvasPainted(selector='canvas')` | canvas has more than one colour |
| `t.eval(fn, ...args)` | run code in the page |
| `t.assert(cond, msg)`, `t.log(msg)`, `t.sleep(ms)` | helpers |

## Slow scenarios

A scenario that takes minutes should `export const slow = true;`: `pnpm e2e` (and so `pnpm verify`) skips it and prints the name;
run it with `pnpm e2e <name>`, `pnpm e2e --slow` (everything) or `pnpm e2e --only-slow`. `playthrough` (≈ 20 s: shop → Gate → Ossuary → every
room through the real battle scene → death/extraction → sell/treat → a second expedition) is not slow and runs in the default gate; set
`PLAYTHROUGH_SEED` / `PLAYTHROUGH_ORIGIN` to soak other games. Its "player" (`playthrough-lib/ui-player.mjs`) drives the UI by test ids only.

## Conventions

* One scenario per feature, named after it (`inventory-drag.mjs`, `skill-tree-allocate.mjs`). Keep each under ~30 s.
* Select by `data-testid` only; add the attribute to your component instead of selecting by text or CSS.
* Seed everything: `?fresh=1&seed=N`, or `t.newGame({seed})`, so runs are reproducible. Use `t.loadState` to jump
  straight to the situation under test (a late-game inventory, a dying hero).
* Prefer `waitFor`/`waitForScreen` over `sleep`.
* Take a `screenshot` at every point where *looking* matters, then **read the PNGs** before reporting done.
* Fixtures for the tools themselves live in `scripts/fixtures/` (a fake game exposing the same hooks).

## Artifacts

`artifacts/e2e/<scenario>/`: `NN-<name>.png` screenshots, `log.txt` (every action with timestamps), `console.txt`,
`state.json` (final state, or state at failure), and on failure `failure.png` + `dom.html`.
