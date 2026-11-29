# ADR 0027: Phones and tablets — the same game in a small window, laid out by a thumb's rules

* Status: accepted (amends the scale policy of ADR 0026 for small windows; extends the stage of ADR 0012 and the
  audio unlock of ADR 0017)
* Date: 2026-12-05

## Context

The game is a 640×360 canvas with a Preact overlay, scaled into the window (ADR 0009, 0026). It was built and tested
with a mouse at desktop sizes. On a phone the same page had these problems:

* **The frame cost size where there was none to give.** ADR 0026 gives up a whole scale step for the frame from 2
  device px up. An 844×390 @3 iPhone got 3 device px (1.0 CSS px per view px) with a slim band although 3.25 fit;
  a 915×412 @2.625 Android got 2 device px (0.76 CSS px per view px, a third of the screen unused); a 740×360 @4
  phone got 0.75 although an exact 1.0 fit.
* **Held upright** the game is a band 0.6 CSS px per view px high: nothing can be read or hit.
* **The page behaved like a document**: pinch and double-tap zoomed it, a drag rubber-banded or pulled-to-refresh,
  a long press selected text or opened the iOS callout, the notch and the home indicator covered the game, the
  browser's sliding toolbars and the on-screen keyboard changed the window without the layout following (or
  recovering).
* **Sound never started on a touch screen.** The unlock listened to `pointerdown` / `keydown` and removed itself
  after the first one; a touch's `pointerdown` is not a user activation (only `pointerup` / `touchend` / `click`
  are), so the AudioContext was created suspended and nothing ever resumed it.
* **Nothing reacted to the page being hidden** except `requestAnimationFrame` stopping by itself: music kept
  playing in an Android background tab, and the save was written only on `pagehide`, which a locked phone or a
  switched-away app often never fires.

The goal: fully playable on iOS Safari and Android Chrome with the same procedural art and the same build.

## Decision

### Layout (`src/render/frame/layout.ts`, pure, `computeLayout(viewW, viewH, dpr, { safe, compactBelow })`)

* **Compact windows.** When the framed policy of ADR 0026 would leave the game below **1.25 CSS px per view px**
  (`COMPACT_BELOW`; the game smaller than 800×450 CSS px), the window is *compact*: the game takes the **largest
  scale that fits**, and the frame gets only the margin that is left over anyway — the full band, the slim band, the
  hairline or (the usual case on a phone in landscape: the height decides, the wall shows left and right) nothing.
  A band is never drawn below 1 device px per view px. The rule is a pure size rule, not a device sniff: a small
  desktop window is compact too (800×600 @1 now shows 1.25× bare instead of 1.175× with a band), and tablets in
  landscape (1180×820 @2, 1024×768 @2: 1.5 CSS px, the full frame) and every desktop size of ADR 0026 from
  1.25 CSS px up are exactly as before. Because the test is the *framed result*, there is no cliff where compact
  ends: a slightly larger window loses at most the frame's own cost.
* **Fractional scales on phones: yes, when they pay.** A compact window keeps a whole number of device pixels when
  the exact fit would be less than **5 %** bigger (`COMPACT_WHOLE_WITHIN`); otherwise it takes the fractional fit,
  snapped down to the 1/40 step that keeps the game rect on whole device pixels. At 2–4 device px per view px
  an uneven pixel column is a fraction of a millimetre, while the gain is what a thumb needs: 844×390 @3 → 3.25
  (+8 %), 932×430 @3 → 3.575 (+19 %), 915×412 @2.625 → 3 (+50 % over the framed 2), 740×360 @4 → 4 (+33 %),
  667×375 @2 → 2 (2.08 fit: 4 % is not worth it). The canvas stays `image-rendering: pixelated`; DOM text is
  antialiased by the browser at the fractional scale.
* **Safe area.** `safe` = `env(safe-area-inset-*)` (read by the stage from a probe element; `viewport-fit=cover`).
  The game rect is fitted to and centred in the safe rect; margins for the frame are measured to the window edge,
  so the frame and the wall run under the notch and the home indicator.
* **`rotateAdvised(layout)`**: portrait and below **0.9 CSS px per view px** (`ROTATE_BELOW`). Phones upright are
  0.56–0.67; tablets upright (768×1024: 1.2, 820×1180: 1.275) are playable and are not asked.
* **`measureViewport(probe)`**: the layout viewport as in ADR 0026 on a desktop; the **visual viewport** where it is
  unscaled and differs by more than a pixel (sliding toolbars); and while a text field has the focus a window that
  only got shorter **keeps its last size** — the keyboard covers the game instead of squeezing it (the browser pans
  the field into view), and the layout is measured again when the field loses the focus.

### Stage (`src/render/stage.ts`)

* Listens to `visualViewport` `resize` **and** `scroll`, `orientationchange` (measured again 250 and 700 ms later:
  some browsers report the new size late), `pageshow` and `focusout` (which also scrolls the window back to 0,0 if
  the browser moved it for the keyboard). These go through one measurement per animation frame and do **nothing**
  when window, pixel ratio and safe area are unchanged — no layout, no listeners, no frame repaint; a real change
  still passes the frame layer's burst logic (stretch now, repaint when the burst settles).
* `touch-action: none` on the stage root: a touch on the game never pans or zooms the page and is never cancelled
  for a browser pan. Scroll containers inside the UI still pan natively (touch-action is intersected only up to the
  nearest scroller).
* `stage.hold(reason, on)` / `stage.paused`: the loop runs while started and not held. The stage holds itself as
  `'hidden'` while `document.visibilityState` is hidden. The battle is driven only by `Scene.update` (no timers:
  `src/render/scenes/battle` was checked and not changed), so a held stage means a paused fight.

### Page (`index.html`)

Viewport `width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, user-scalable=no,
viewport-fit=cover` (the scale limits also stop iOS zooming into the 8 px name field); `html, body`:
`overscroll-behavior: none`, `touch-action: none`, no selection, no callout, no tap highlight, no text autosizing;
`body` fixed to the viewport; `input, textarea, [contenteditable]` keep selection and the callout.

### Shell chrome (`src/app/mobile.ts`, art in `src/render/frame/shell-art.ts`, gallery `#frame`)

* **Rotate layer** (`[data-testid="shell-rotate"]`): when `rotateAdvised` on a device whose primary pointer is
  coarse, a layer covers the window: the same wall, a candle-lit plaque in the frame's slim band (`plaqueArt`,
  `wallAround`), a picture of the device being turned, and the words and buttons as DOM text in the bundled fonts on
  the plaque's pixel grid. Buttons: **Fullscreen** (where the API exists) and **Play upright** (dismisses it until
  the window stops being upright-and-small; for players with a rotation lock). On an iPhone in Safari (no
  Fullscreen API, not installed) a line points to Add to Home Screen instead. While it is up it is a **modal
  dialog**: the stage is held (`'rotate'`) and `inert` (nothing under it can be focused or clicked), the focus
  sits on a dialog action, key presses other than the dialog's own stop at the window (the game's Escape / I / C /
  T shortcuts do not hear them), and the focus returns to where it was when the layer leaves. A narrow desktop
  window is never asked.
* **Fullscreen toggle** (`[data-testid="shell-fullscreen"]`): a 30 px iron plate with gilt brackets in a 44 px touch
  target at the top right corner of the safe area — shown on touch devices with the Fullscreen API (Android Chrome,
  iPadOS), not in an installed app, and only where the **whole touch target** (not just the picture) is clear of
  the game and its frame and inside the window (`cornerTarget`, pure: at 640×440 @2 the game starts 40 px down and
  a 44 px target would take touches meant for its top edge, so there is no toggle). Entering
  fullscreen then tries `screen.orientation.lock('landscape')` and ignores a refusal.
* Safari's `gesturestart` is cancelled.

### Home-screen app

`public/manifest.webmanifest`: `display: fullscreen` (`display_override: [fullscreen, standalone]`), `orientation:
landscape`, name DungeonSlash, colours `#050408` (palette `stone[0]`); `apple-mobile-web-app-capable`,
`…-status-bar-style: black-translucent`, `mobile-web-app-capable`, `theme-color`. This is the only fullscreen an
iPhone offers. Icons (`public/icons`: 192, 512, maskable 512, apple-touch 180) are **rendered from the title
backdrop** by `scripts/make-icons.mjs` through the gallery in headless Chrome and committed. **No service worker**:
the game is a single small bundle, and a cache that can serve a stale build is not worth offline play yet.

### Audio and lifecycle (`src/app/lifecycle.ts`, `src/audio/index.ts`)

* Unlock listeners (`pointerdown`, `pointerup`, `touchend`, `click`, `keydown`, capture) stay for the session and
  call `audio.init()` whenever the context is not `running`: created-but-suspended, suspended, or iOS's
  `interrupted`. `init()` resumes any non-running context.
* `audio.suspend()` when the page is hidden (`visibilitychange`, `pagehide`), `audio.resume()` when it is visible
  again (`visibilitychange`, `pageshow`). These record the **wish** (asleep / awake); `src/audio/sleep.ts`
  reconciles the context with it on every `statechange` and whenever a resume / suspend it asked for settles,
  because `context.resume()` / `suspend()` settle later — in both orders: a page hidden again before a pending
  resume lands (or a gesture's resume landing on a phone just locked) is suspended the moment it arrives instead
  of playing on unseen, and a page shown again before a pending suspend lands is resumed the moment that arrives
  instead of staying silent until the next tap. The gesture path is not deferred: `init()` calls
  `context.resume()` synchronously in the handler. Waking resumes only a context that has run (or
  that iOS interrupted); one still waiting for its first gesture is left alone, and where the browser wants a
  gesture for a resume, the next tap does it. Music and effects are unchanged.
* The game is saved on `visibilitychange → hidden`, `pagehide` and `freeze`.

### Tooling

`scripts/lib/devices.mjs` (presets; viewport + pixel ratio + touch emulation + user agent + safe-area insets through
CDP, and capabilities: `fullscreen: false` on the iPhone presets, `standalone: true` for a home-screen app),
`pnpm smoke --device <name>`, e2e `export const device`, driver `tap` / `longPress` / `touchDrag` /
`setDevice`, and `scripts/scenarios/mobile-layout.mjs` (seven devices, both ways up). The tool browser has no
autoplay gate, so the scenario checks the audio unlock in a second browser that has one (finger down: context not
running; finger up: running, no further input). See `docs/TESTING.md`.

## Touch input (src/ui)

Touch input lives in `src/ui/base/touch.ts`; the mouse path is unchanged. A press is a finger when
`e.pointerType === 'touch'` (or, for events without one, when the last pointerdown was); `inputKind` and
`<html data-input>` mirror it for hints and CSS, and `(pointer: coarse)` is only a layout hint. The rule for every
element: **a tap acts; a tap on something that does nothing shows its tooltip; a long press (500 ms, cancelled by
8 CSS px of movement) is the right click** — the item menu on items, the tooltip on buttons. The click after a long
press is swallowed and the browser's callout and context menu are suppressed. Touch tooltips (`touchTip`,
`tipHandlers`) sit above or beside the finger, never under it (`placeTip`), and a press elsewhere dismisses them.
Things that act (village buildings, map rooms, tree nodes) are picked by the first tap and act on a second tap or an
explicit button (nameplate button, tree pick bar), so nothing is reachable only by hover and nothing important happens
by accident. A dragged item follows only its own finger, drawn 12 view px above it, and the drop target is read at the
item, not at the fingertip; a second finger can press Rotate (R) or Put back (Esc) on the touch bar, and menu entries
cover double click (Take / To the Vault), shift-drag (Split…), R (Rotate) and the other item keys. The tree pans with
one finger and pinches between its discrete zoom levels. Small controls keep their look: a finger tap that lands on
nothing interactive presses the nearest small control within 6 view px. Hover styles sit behind
`@media (hover: hover)`; items, the tree and window handles set `touch-action: none` while `.ds-scroll` lists still
pan. `scripts/scenarios/mobile-touch*.mjs` (helpers in `scripts/scenarios/touch-lib/`) cover all of this with CDP
touch events, with the mouse and keyboard fenced off.

## Consequences

* Phones in landscape show the game at 0.9–1.15 CSS px per view px (2.6–4 device px), edge to edge in height, with
  the wall left and right and usually no frame; held upright they are asked to turn. In a browser tab the toolbars
  cost height (an iPhone in Safari landscape: roughly 0.9 — an estimate, not measured); installed to the home screen, or fullscreen on Android,
  the game gets the whole screen.
* Compact phones often run at a fractional device scale: pixel columns are uneven by one device pixel. Judged
  acceptable at phone densities; a small desktop window at 1× was already fractional below 2× under ADR 0026.
* Small desktop windows (game below 800×450 CSS px) lose their frame and gain its size; `layout.test.ts` and
  `stage.test.ts` were amended for exactly those sizes (390×844 @3, 672×392, 700×400 @2, 600×340 @2).
* Tablets upright (820×1180) show the game bare across the full width with the wall above and below: the frame is
  free only where both margins hold it.
* iOS ignores the manifest's `orientation` (a home-screen app still turns with the device): the rotate layer is what
  keeps an iPhone in landscape, and "Play upright" what lets a locked one through.
* The fullscreen toggle is absent where no corner is free (an exact 16:9 window) and on iPhones (no API).
* Not verified on real hardware by this change: everything was measured in headless Chrome with device emulation
  (`mobile-layout`), which has no sliding toolbars, no real keyboard and no iOS audio session. Known unknowns: iOS
  honours the ringer switch for Web Audio (silent with the switch on; left as the platform default), and
  `visualViewport` behaviour under an iOS keyboard is covered by unit tests of `measureViewport` only.
* The UI's hit targets are still 640×360 view pixels: a 16 px inventory cell is 16–18 CSS px on a phone. Making
  them usable by touch is the touch-input work's subject, not the shell's.
