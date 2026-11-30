# ADR 0034: Glossary terms — hoverable words, nested tooltips that lock, and a Codex

* Status: accepted
* Date: 2026-12-10

## Context

Playtesters did not understand the game's words: stats (dodge against accuracy, deathblow resistance, injury
resistance), attributes and what they drive, statuses, buffs, wounds, the mind, light bands, the flat / increased /
more layers. The words appear everywhere (the sheet, item tooltips, the battle HUD, the tree, the gate), each
written by its owner as plain text, and nothing explained them. Paradox games solve this with highlighted words in
any text that show a tooltip on hover; words inside that tooltip are themselves hoverable, and the tooltip
"locks" (after a moment, or on a key) so the mouse can move into it.

## Decision

### Glossary data (`src/data/glossary/`, pure, DOM-free)

* One `GlossaryEntry` per concept: `id` (snake_case), `title`, short `body` in markup, `category`, optional `see`
  links and search `aliases`. Ids: `attr_str`…`attr_lck`, `stat_<snake key>` (`stat_dodge`, `stat_resist_bleed`,
  `stat_max_hp`), `status_<id>`, `wound_<snake id>`, `trauma_<id>`, `affliction_<id>`, `virtue_<id>`,
  `light_<band>`, `rarity_<rarity>`, `hireling_<class>`, and hand-written concepts (`light`, `hunger`, `stress`,
  `deaths_door`, `atb`, `ranks`, `tactics`, `belt`, `scroll_slots`, `rarity`, `durability`, `worn`, `broken`,
  `extraction`, `death`, `death_debt`, `permadeath`, `company`, `hireling`, `flea_market`, `fair_value`, `tree`,
  `keystone`, `body_parts`, `xp`, `stat_layers`, `layer_flat|increased|more`, …). Helpers `statTermId`, `woundTermId`…
  build ids; nothing else should.
* **Generated where data exists** (`generated.ts`), so the text cannot drift: attribute entries list what each point
  gives from `ATTRIBUTE_SCALING`; stat entries take their label, base, attribute scaling and cap from the stat
  formulas (only a one-line intro is hand-written); statuses, wounds, traumas, afflictions and virtues take their
  name, description and modifier lines from their defs (`modifierMarkup` turns the stat a modifier names into a
  term), treatments, Surgeon and Chapel prices, act-out chances and stress per turn; light bands from
  `LIGHT_MODIFIERS`; hireling classes from their defs. The concept entries (`concepts.ts`) are hand-written, clear
  first, in the game's voice, with numbers interpolated from `ids.ts` constants.
* A unit test asserts that every `AttributeId`, `StatKey`, `StatusId`, `WoundId`, trauma, affliction, virtue, light
  band, rarity and hireling class has an entry, that every inline reference and every `see` link resolves, and that
  the tutorial's contract ids exist.
* Importing `src/sim/stats/formulas.ts` and `src/sim/items/format.ts` from `src/data/glossary` is the one place data
  reads sim: both are pure tables over `data/ids`; it is what keeps the numbers single-sourced.

### Markup

`{t:id}` renders the entry's title, `{t:id|label}` a custom label; `\{ \} \| \\` escape. `parseMarkup` (pure)
returns text and term segments; malformed markup is literal text; an unknown id is plain text (its label or its words)
and is reported (`onUnknown`; the UI warns once per id in development). `stripMarkup` gives the plain words (logs,
aria, search), `term(id, label)` / `escapeMarkup` build markup safely. **Formatters stay plain**: sim lines
("+5% dodge", "inflict bleed") are used by logs and tests; the UI turns them into markup with `linkTerms(plain)`
(stat and attribute labels of both formatters, Death's Door, stress, wound / trauma / affliction names, statuses
after inflict / gain / cure), which escapes the text first. "damage" and "light" alone are too common to link.

### UI (`src/ui/base/term.tsx`, `tooltip.tsx`)

* `<RichText text>` (props exactly `{ text: string }`, the tutorial's contract), `<Term id label? class?>children`,
  `<LinkedText text>` (= `RichText(linkTerms(text))`), `<TermTip entry>`. Terms are gilt with a dotted underline
  (`.ds-term`); `.ds-term--quiet` keeps the colour of where it stands (rarity words, tag chips, coloured gain / loss
  lines) and only the dotted line marks it.
* **Nested tooltips** live in the one tooltip layer: level 0 is the existing `tooltip` signal (every `showTooltip`
  call keeps working), levels 1–3 are `nestedTips` (`MAX_TIP_LEVELS` = 4). A box that contains terms **locks**:
  after `LOCK_MS` = 600 ms (a gilt fill runs along its foot, steps of 50 ms), at once on the `lockTip` action, or on a
  click on its term. A locked box takes the pointer (`pointer-events: auto`); unlocked boxes never do, so every old
  tooltip behaves as before. Hovering a term inside a locked box opens the next level after `TERM_HOVER_MS` = 150 ms.
* **Closing**: a level is held by its anchor, and when locked by its box; holding a level holds every level below it.
  When the mouse holds less than is open, the levels above close after `GRACE_MS` = 300 ms (the time to cross the gap
  from an anchor to its box); an unlocked level closes with its anchor as before. Boundary events come before the move,
  so the stack reads the position from capture `pointerout` / `pointerover` too. While a locked tip waits out its
  grace, another anchor on the pointer's way does not take over (its tip shows when the stack closes, if the pointer
  or the pad's focus is still on it). A press outside every box closes the stack; a press inside a box closes the
  levels above it.
* **Dense grids** pass `showTooltip(…, { lock: 'key' })`: inventory cells lock only by the key (a "Shift: lock" hint
  shows), so a pointer moving on across the grid is never caught by a box that waited for it; the passive tree's tip,
  which stands at the far side of the chart, is `lock: 'key'` with `grace: 1500`.
* **The lock key**: a new action `lockTip`, default **Shift**, context `inspect` (live everywhere). Shift is also
  Compare (inventory context); the contexts never meet in the conflict check, and over an item both happen: the tip
  compares and locks, which is what a player holding Shift wants. No pad default (confirm pins a focused term).
* **Touch**: a tip with terms is locked from the start; a tap on a term in the page toggles its tip (locked), a tap on
  a term inside a box opens the next level (again: closes it and those above). A finger's box takes only the taps on
  its terms: any other tap goes through to what lies beneath, exactly as touch tooltips always behaved, and closes the
  stack (an item tooltip over the grid never blocks the next tap). Terms count as live for the tap assist.
* **Keyboard / pad**: terms in the page are focusable (`tabindex=0`, `role=button`); focus shows the tip after the
  hover delay (the pad's hover emulation does the same), Enter / Space / confirm pins it. Terms inside tooltip boxes
  are not focusable; the keyboard and pad path to nested entries is the **Codex**, where a term's click / confirm opens
  its entry (`TermAction` context).

### Where terms appear

The character sheet (every stat and attribute tooltip starts with the glossary's lines, then the breakdown; the
resolve row), the body & mind tab (wound, status, affliction, virtue, trauma names; stress; traumas title; bonus
lines), item tooltips (rarity word, stat lines, affixes, spell lines, tags, set name, requirements, durability and
worn / broken), battle status icons (the full glossary body) and plates, the hero's Death's Door, health and meter
notes, spell descriptions, curses, hireling plates; the passive tree's node rule, modifier, delta and conditional
lines and the keystone kind; the run HUD (light band, hunger, gold, vital part, boons, warnings); the gate's loadout
warnings (each names the concept it is about); shop services; the flea line; the village hero summary (traumas,
debt, conditions); the company detail (class, line, stress, body, role). Battle log lines stay plain.

### The Codex (`src/ui/codex/`)

All entries by category with a search box (title, aliases, plain body; title matches first), the selected entry with
its category, rich body and see-also links. A character-screen tab (`codex`, order 60) and a window from Settings
(`settings-codex` → `codex-window`). Test ids `codex-search`, `codex-list`, `codex-entry-<id>`, `codex-view`,
`codex-title`, `codex-body`, `codex-see-<id>`, `codex-none`.

## Consequences

* New player-facing rules text should use `{t:…}` markup (or `LinkedText` for formatter output) and add an entry when
  it names a concept the glossary lacks; the coverage test catches new statuses, stats, wounds and mind states.
* A tooltip with terms now takes the pointer once locked; code that relied on tooltips never intercepting the pointer
  must keep its tips term-free or use `lock: 'key'`.
* Every `<Term>` subscribes to the tooltip signals (to draw itself lit while open): fine for the few dozen on a screen.
* Nested levels are not focusable by keyboard or pad; the Codex is their accessible path.
* Tests: `src/data/glossary/glossary.test.ts` (parser: nesting, escapes, malformed and unknown ids; coverage;
  references; drift; `linkTerms`; search), e2e `glossary-nested` (sheet stat → lock by delay → second and third level
  → back into the first → all closed; Shift lock; attribute terms; Codex search, term links, see-also; the Codex window
  from Settings) and `glossary-nested-phone` (the same by taps on an iPhone: levels by taps on terms, a tap on an open term closes its
  levels, other taps go through and close the stack; a term tap in the Codex).
