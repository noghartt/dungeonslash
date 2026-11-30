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
// export const device = 'iphone-landscape';                        // optional: run as a phone / tablet (see "Touch devices")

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
| `t.tap(testid \| {x,y})` | **touch**: a finger down and up on the centre of the element (see "Touch devices") |
| `t.longPress(testid \| {x,y}, ms = 550)` | **touch**: a finger down on the centre, held still `ms`, lifted |
| `t.touchDrag(fromTestid \| {x,y}, toTestid \| {x,y}, {steps = 12, hold = 80, press = 0})` | **touch**: finger down on the first, held, moved in steps, held, lifted over the second |
| `t.setDevice(nameOrDevice)` / `t.device` | swap or turn the emulated device in place (no reload) / the current one |

## Touch devices

A scenario that exports `device` runs as a phone or tablet instead of a 1280×720 desktop with a mouse:

```js
export const device = 'iphone-landscape';   // a preset of scripts/lib/devices.mjs
// or: export const device = { width: 844, height: 390, deviceScaleFactor: 3, isMobile: true, hasTouch: true, isLandscape: true,
//                             userAgent: '…', safeArea: { top: 0, right: 47, bottom: 21, left: 47 }, fullscreen: false, standalone: false };
```

The runner applies the viewport and pixel ratio, **touch emulation** (the page sees `(pointer: coarse)`, `(hover: none)`,
`navigator.maxTouchPoints = 5` and real touch events), a mobile user agent and the safe-area insets
(`env(safe-area-inset-*)`, CDP `Emulation.setSafeAreaInsetsOverride`). Presets (CSS px @ pixel ratio; each also as
`…-portrait`): `iphone-landscape` 844×390 @3 (notch 47 left/right, home indicator 21), `iphone-max-landscape` 932×430 @3,
`iphone-se-landscape` 667×375 @2, `android-landscape` 915×412 @2.625, `android-dense-landscape` 740×360 @4,
`ipad-landscape` 1180×820 @2, `ipad-classic-landscape` 1024×768 @2. They are the whole screen (a home-screen app or
fullscreen); for a browser tab with toolbars pass your own object. `pnpm smoke --device list` prints them.

A device also carries what it **can do**: `fullscreen: false` takes the Fullscreen API away (`document.fullscreenEnabled`
false, no `requestFullscreen`) — every `iphone-*` preset has it, as a real iPhone has none, so there the shell shows no
fullscreen toggle and the rotate layer shows the Add-to-Home-Screen hint; `standalone: true` makes the page a home-screen
app (`navigator.standalone`, `(display-mode: standalone)`). Capabilities are stubbed in every new document; taking one away
works at once with `t.setDevice`, getting one back needs a `t.goto`.

* `t.tap`, `t.longPress`, `t.touchDrag` send **real touches** (`page.touchscreen` → CDP `Input.dispatchTouchEvent`): the page
  gets `touchstart` / `touchmove` / `touchend` and pointer events with `pointerType: 'touch'`. After a tap Chrome adds the
  compatibility `mousedown` and a `click` (with `pointerType: 'touch'`), so a plain button works with `t.tap`.
  Order observed: `pointerdown`, `touchstart`, `pointerup`, `touchend`, `mousedown`, `click`.
* **A long press is just a long touch here**: headless Chrome sends no `contextmenu` for it and still sends the `click`
  when the finger lifts. A UI long press must therefore be its own timer on `pointerdown` (which is also what iOS needs)
  and must swallow the click that follows.
* `t.click`, `t.hover`, `t.drag` keep sending **mouse** events on a device too (a tablet with a mouse); use the touch
  helpers to test touch. The touch helpers fail with a clear message in a scenario without `device`.
* `t.touchDrag`: both ends must be on screen; `press` (ms) holds the finger still before moving, for UIs that pick an
  item up on a long press.
* `t.setDevice('iphone-portrait')` turns the device as a player would (resize + orientation, no reload).
* `t.screenshot` on a device scales the image to stay within 2000 px so image tools can open it (an iPhone at @3 is
  2532 px wide); `{ fullRes: true }` keeps device pixels.
* **Audio and gestures**: the tool browser runs without the autoplay gate (`--autoplay-policy=no-user-gesture-required`),
  and `page.evaluate` / `t.eval` count as a user gesture anyway — so "the audio context runs" proves nothing about the
  unlock in an ordinary scenario. `mobile-layout` checks it in a second browser (`launchBrowser({ gatedAudio: true })`),
  reading the page only through CDP `Runtime.evaluate` with `userGesture: false` until the finger is lifted.
* The shell's own state: `__ds.stage.layout()` (`scale`, `compact`, `safe`, `frame`…), `__ds.stage.paused()`,
  `__ds.shell()` → `{ rotating, fullscreenOffered }`, `__ds.audio().context`; DOM: `[data-testid="shell-rotate"]`,
  `shell-rotate-dismiss`, `shell-rotate-fullscreen`, `shell-fullscreen`. In portrait on a phone preset the rotate layer
  covers the game and the stage is held: tap `shell-rotate-dismiss` first, or stay in landscape.

## The tutorial

Tours and hints never appear in these browsers unless asked for: automation (`navigator.webdriver`) defaults them to
off. Add `?tutorial=on` to `t.goto` to meet them, and use `tutorial-lib/tour.mjs` to read and walk them (ADR 0035).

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
