# ADR 0033: Controller support and input rebinding — named actions, one press path, spatial focus

* Status: accepted
* Date: 2026-12-08

## Context

Every keyboard shortcut of the game was an `event.key` comparison inside the component that used it (≈ 12 window /
element `keydown` listeners: Escape and I in the shell, C / T / Escape in the village and at the gate, E in the
dungeon HUDs, Space / Enter / 1–6 in battle, R / E / Q / Space / Delete / Shift in the inventory layer, R / Escape
while dragging, + / − on the tree, Escape in modals). Nothing could be rebound, and a gamepad could not play at all:
the UI is a Preact overlay of buttons, item grids drawn as cells, a canvas tree with invisible hit buttons and
hover-only previews (tooltips, the map's path, the tree's path, the inventory's "hovered item" keys). Touch already
had its own complete path (ADR 0027) that must keep working, and the mouse path must not change.

## Decision

### Actions (`src/app/input/actions.ts`, pure)

* An **action** is a named thing the player does, with a label, a group (for the Controls page), the **contexts** it
  listens in, default **keys** and default **pad inputs**: `confirm, back, menu, sheet, tabPrev, tabNext, inspect,
  navUp/Down/Left/Right, character, tree, equipment, pause, skip, speedDown, speedUp, flee, belt1..6, rotate,
  equipItem, quickMove, openContainer, discard, compare, itemMenu, zoomIn, zoomOut`.
* **Keyboard defaults are exactly the old keys** (Escape, I, C, T, E, Space, Enter, 1–6, R, E, Q, Space, Delete /
  Backspace, Shift, + / =, −). Actions a pad needs and the keyboard never had (confirm, the four directions, tabs,
  menu, inspect, speed, flee, item menu) have no default key: Enter, Tab and the arrows keep their browser meaning.
  Keys are normalised `KeyboardEvent.key` values (one lower-case character, `Space`, or the key's name), matched as
  before on `key`, not `code`.
* **Pad defaults** (W3C standard mapping): A confirm · B back · X rotate (inventory) and inspect · Y item menu
  (inventory) and flee (battle) · LB / RB previous / next tab · Start the settings menu (village / dungeon) and
  pause (battle) · View the equipment sheet · D-pad and left stick the four directions · LT / RT slower / faster in
  battle, zoom out / in on the tree. Stick directions count past 0.5; held directions repeat after 380 ms every
  110 ms.
* **Contexts and conflicts**: two actions may share a binding only when their contexts never meet (`global` meets
  all). The same contexts **gate dispatch**: a screen has screen contexts (`screenContexts`: title, village (+ gate),
  dungeon (map, room, aftermath, death, extraction), battle, tree, settings, and `sheet` for character / stash /
  shop); an action fires only where one of its contexts is live (`actionLive`; `global`, `inventory` and `inspect`
  are live everywhere). So Menu (title, village, dungeon, settings) on `+` never fires on the tree where `+` zooms.
* **Item actions take a shared key first.** An item action (inventory context) and a screen action may share a key
  (by default E is Equip item and Equipment, Space Open container and Pause; rebinding can add more, e.g. Equipment on
  R). That is not a clash, by a rule both the check and the dispatch follow: the inventory layer listens in the
  capture phase and marks a press it used (`preventDefault`); every screen handler ignores a handled press. Over an
  item the item action has the key, anywhere else the screen action. The Controls page lists these shared keys
  (`sharedWithItems`). With the defaults this means E over an item equips it without also opening the equipment. So Space is both pause (battle) and open container (inventory), E both equipment (dungeon) and equip item
  (inventory), Start both menu and pause, as they always were. `conflicts` / `allConflicts` find clashes (the
  defaults have none, unit-tested).
* **Rebinding** (`rebind`): two slots per action per device; a new binding that clashes is **swapped**: the action
  that had it gets the slot's previous binding (or loses it when the slot was empty), and the Controls page says so.
  The displaced binding is checked against the resulting table: where it would clash for the action that receives
  it (Pause's Space handed to the global Sheet would meet Open container), that slot is emptied instead and the page
  names the action left without it (`unbound`). Stored key names are bounded (one character, or a capitalised name
  of ≤ 24 letters / digits) and labels are looked up in a `Map` / own properties, never inherited ones.
* **Persistence**: `Settings.controls?: ControlBindings` (optional; `sim/types.ts`, additive), only the actions
  that differ from the defaults, sanitised on load (unknown actions, foreign values, duplicates and extra slots
  dropped). Old settings load unchanged; `SETTINGS_VERSION` is unchanged. The General tab's Defaults keeps the
  controls; Controls → Reset drops them.

### One press path (`src/app/input/bindings.ts`, `index.ts`)

* Every handler asks `isAction(event, id)` instead of comparing keys, reading the live binding table (a computed
  signal of the settings), so a rebinding applies everywhere at once. A real key is **never an action while an IME
  composes** (`isComposing`, keyCode 229 — also the Escape that cancels a composition), and **in a text field (input,
  textarea, select, contenteditable) only the native Escape counts, as Back**: rebound shortcuts there are typing
  (Back on R does not close the New Hunt window while a name is typed).
* A **pad press** becomes, for the actions of the pressed input: the directions move the focus, confirm clicks the
  focused element, the tab actions step the nearest tab row — and **every other action is dispatched as a synthetic
  `keydown`** on the focused element carrying the action list (`dsActions`) and an empty `key`. The existing
  handlers answer it with their own capture / bubble order, modal guards and typing guards; code that still
  compares `key` (text fields, the doll's arrows) never mistakes it for a key. Pad events skip the battle deck's
  "a focused button answers Space / Enter" guard, since a pad button is never the button's own key.
* Widget-local keys stay local, not actions: Enter / Escape in text fields (tactics, tree search, split amount),
  the equipment doll's arrows / Home / End, the rotate layer's dialog keys.

### Gamepad (`src/app/input/gamepad.ts`)

Gamepads have no button events: a `requestAnimationFrame` loop polls `navigator.getGamepads()` **only while a pad is
connected** (started by `gamepadconnected`, and at boot if one is already there; it ends itself when none is left).
`readPad` / `padPresses` are pure (edges, repeats, **releases**; buttons held when a pad appears are not presses).
A release sends a synthetic `keyup` with the button's actions, so **hold actions** (compare) end with the button.
When the page is hidden (`visibilitychange`, `pagehide`) polling stops and everything held is released; when it
shows again every pad is read afresh (what is still held is not a press, no overdue repeats). A disconnect releases
that pad's inputs; the inventory layer drops compare when it unmounts. It is its own
loop, not the stage's: input must work while the stage is held or behind the loading screen, and it costs nothing
without a pad.

### Spatial focus (`src/app/input/focus-nav.ts`, geometry in `spatial.ts`)

* The pad works in the **top layer**: the rotate layer, else the last modal (focus is trapped there), else the item
  menu, else the UI overlay.
* **Candidates**: enabled, visible focusables (`button, input, select, textarea, a, [tabindex], [data-nav]`), never
  `disabled`, `aria-disabled="true"`, `tabindex=-1` (except pad places), `inert` or `aria-hidden`, plus the
  inventory's **places**: grid cells, equipment / scroll slots, drop zones and free-standing item tiles (shop
  offers). Places get `tabindex=-1` when the pad lands on them (no Tab-order change).
* **Move**: nearest candidate in the direction — along-axis distance + 2 × sideways gap (+ a tiny centre tie-break);
  a grid of cells is therefore walked cell by cell. Screens may take a direction first (`registerPadHandler`): the
  **tree** walks the whole constellation from the focused node and pans to nodes off the chart. A range input takes
  left / right as its value, a select cycles its options. Focus returns to the latest live place the pad was on
  when a menu or a window closes.
* **Hover emulation**: the pad has no pointer, so the element under the focused element's centre and its ancestors
  receive `pointerenter` / `pointerleave` as from a mouse. Tooltips, the map's path preview, the tree's path and
  the inventory's hovered item (its R / E / Q / Delete actions) follow the focus with no per-screen code; the hover
  is withdrawn when the mouse moves (more than 4 px) or presses.
* **Items** (`src/ui/inventory/pad.ts`): A on a place with an item picks it up as a sticky drag grabbed at that
  cell; the directions then move it with the focus (only across drop places); A drops it through the mouse's own
  `finishDrag` (same sim checks, tints and ghost); X rotates (the rotate action reaches the drag's key handler);
  B puts it back; Y opens the item menu at the item. Shop offers are bought by carrying them into a bag.
* **Confirm** re-checks its target at the press: a focused control that became disabled, `aria-disabled`, hidden or
  covered is never activated — the focus moves to one that can be, without pressing it. Otherwise confirm =
  `click()` on the focused element (a keyboard-style click, `detail` 0: tree nodes allocate, map rooms
  enter, buildings open as for the keyboard).

### The modal stack (`src/ui/base/modal.tsx`, rules in `modal-stack.ts`)

Open `Modal`s form a stack with one document listener: **only the top window owns Back** (it closes, or — when it
must be answered — swallows the press, so nothing behind it closes), **Tab / Shift+Tab cycle inside it**, and when the
top window closes the focus returns to the element that opened it. A Back the top window answers (closing or
swallowing) is used up: `stopPropagation` and `preventDefault`, so Back on Enter never also presses the focused button (a window closing under another leaves the focus
alone). The pad's layer is the top of that stack (`data-modal-seq`), not the last window in document order.

Scrolling lists inside windows (the Changelog, the Graveyard) are focusable (`tabindex=0`, labelled), so they are in
the Tab cycle; a focused list scrolls with the arrow keys, Home / End and Page keys (natively) and with the pad's up /
down (a focused scroll list takes them until its end, then the focus moves on).

### Rebinding capture

A keyboard capture takes every key (keydown, keyup, keypress) first and lets none through. A pad capture takes every
pad press (`capturePad`); the keyboard then reaches only the capture window's own controls — Tab cycles its buttons,
Enter / Space press them, Esc cancels — and nothing reaches the game behind it. IME keys are never captured.

### New Hunt name

A pad cannot type: a small die button beside the name field (`newgame-random-name`, pixel die drawn in code) rolls a
name from a short list (`src/ui/screens/hunter-names.ts`; cosmetic, outside the seeded game).

### Modality, focus ring, glyphs

* `modality` (`pointer | keyboard | pad`, mirrored on `<html data-modality>`): pointer presses and moves set
  `pointer`, trusted non-modifier keys `keyboard`, pad presses `pad`.
* `<FocusRing>` (`src/ui/base/focus-ring.tsx`): one pixel frame (gilt line in a void outline, bone studs) over the
  focused element in view coordinates, above modals and the inventory layer, under tooltips; shown in pad modality,
  and in keyboard modality only where the browser says `:focus-visible`; **never for mouse or touch**. A focused
  cell under an item rings the item.
* `<KeyHint action>` / `hintText` / `hintSuffix` show the action's key, or in pad modality its **pad glyph**, drawn
  in code in the master palette (`src/ui/base/pad-glyph.ts`: coloured face buttons, shoulder / trigger plates,
  Start / View pills, D-pad and stick glyphs). Button titles that named keys ("Close (Esc)", "Pause (Space)") and
  the belt slots' numbers follow the bindings.

### Ownership

The action layer lives in `src/app/input/` (app shell, like `settings.ts` and `ui-sound.ts`: it is installed at
boot and used by `app/` and `ui/` alike); DOM pieces that are UI (ring, glyphs, hints, the Controls page, the
inventory and tree pad handlers) live in `src/ui/`.

### Tests

Unit: `actions.test.ts` (defaults, sanitising, resolution, conflicts, swaps, unsafe displacements, screen gating,
bounded names), `spatial.test.ts` (geometry), `gamepad.test.ts` (readings, edges, repeats, releases, release-all on
hide), `modal-stack.test.ts` (top-only Back, mandatory windows, Tab cycling), `hunter-names.test.ts`, `app.test.ts`
(persistence, old settings, `isAction`, composition, text fields, gating). e2e:
`input-rebind` (rebind rotate, use it in the stash, reload, swap, cancel, reset; Back on R while typing a name,
Tab trapped in the window, IME Escape, focus back to the opener, a rebound key on the village's Hero button),
`input-guards` (trusted keys: Equipment on R in a merchant room — one R over an item only rotates it, away from items
it opens the equipment; Back on Enter with Begin focused closes New Hunt without beginning; Changelog and Graveyard
lists reached by Tab and scrolled to their last entry by keyboard, Back returning the focus to the title button) and `gamepad-navigate` (a stub
standard pad from `scripts/scenarios/pad-lib/pad.mjs`: title → new hunt → village, a shop, an item moved and
rotated, a battle paused and sped up; plus confirm on a control that became unavailable, a direction held across a hidden
page, the die's name, a pad capture with the keyboard fenced off, compare held on L3 and dropped on release and on
hide, the smithy's repair row, Y queueing the flight).

## Consequences

* Rebinding applies to every screen at once; adding a shortcut now means adding an action (and a default).
* A pad press travels as a synthetic key event: handlers must use `isAction`, never `event.key`, or pads (and
  rebinding) will not reach them. Synthetic events are untrusted, so the browser's own default actions (Enter
  clicking a button) never fire for them; confirm is done by `click()` instead.
* Hover emulation dispatches synthetic pointer events; a handler that relies on `pointerenter` coordinates gets
  the element's centre.
* The pad cannot type: the die names a new hunter; other text fields (tree search, tactics numbers) are not reachable
  by typing with a pad.
* Pads without the standard mapping are read as if they had it (button indices); remapping them is the player's
  job in Controls. No vibration, no per-pad profiles, one shared binding table for all pads.
* Not verified on real hardware: the pad is a stub in headless Chrome (`gamepad-navigate`).
