# v2 hero view models

Built by `scripts/assets/pack_viewmodel.py` from the manifests in `scripts/assets/manifests/viewmodels/`
(`<id>.json` = provenance, `<id>.pack.json` = frame pick, retiming, smears, emissive and light rules).

| id | hand | corner | frame | clips (frames @ fps) |
|---|---|---|---|---|
| `lantern` | off | bottom-left | 151 x 300 | `idle` 8 @ 8 loop · `raise_light` 6 @ 10 hold · `walk` 8 @ 10 loop |
| `longsword` | main | bottom-right | 613 x 360 | `idle` 8 @ 4 loop · `slash` 9 @ 12 impact 4 · `thrust` 9 @ 12 impact 3 · `block` 8 @ 10 impact 2 · `walk` 8 @ 10 loop |

Frames are authored for the 640 x 360 game frame at 1 px = 1 game pixel and hang from their corner with
`offsetX = offsetY = 0`: the frame's bottom edge is the bottom of the screen (y 360), its left (lantern) or right
(longsword) edge the screen's edge. At rest the readable part (lantern, fist, blade) sits above the HUD deck
(y < 290) and outside the duel box of ART rule v3 #18 (lantern x < 112, blade x > 470); the sleeves run on under
the deck to the corner, so the same frames also work without a deck (rooms).

Fields beyond `docs/ASSETS_V2.md` §2.3 (all additive, all optional for a reader):

* `deckLift: false` — the frames are composed for the whole 640 x 360 frame WITH the battle HUD deck in mind: the
  hand hangs from the screen's bottom edge in rooms and in fights alike, and in a fight the deck (y 290-360) covers
  the sleeves. A runtime that lifts view models onto the deck top in a fight (`dy = deckTop - frameH`, like the
  procedural fight stance) must not lift these, or the lantern rises to mid-frame and the blade leaves the top.

* `clips.<id>.hold: true` — a non-looping clip whose last frame stays until the next clip (`raise_light`, as the
  legacy renderer holds it).
* `lights[].track` — `{ <clip>: [[x, y], ...] }`, the light's point on every frame of that clip (frame pixels; the
  flame moves with the lantern). `lights[].x / y` are the first idle frame's point.
* `lights[].kind` (`"lantern"`, a legacy `LightSourceKind`) and `lights[].hero: true` (the hero's own light: the scene
  scales it by the light meter, like `ViewLight.hero`).
* `sheet.emit.png` marks the flame, the lit glass and the candle (lantern) and the slash smear (longsword); the idle
  glint on the blade is reflected light and is not emissive.
