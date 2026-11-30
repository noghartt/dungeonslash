# v2 hero view models

Built by `scripts/assets/pack_viewmodel.py` from the manifests in `scripts/assets/manifests/viewmodels/`
(`<id>.json` = provenance, `<id>.pack.json` = frame pick, retiming, smears, emissive and light rules).

| id | hand | corner | frame | clips (frames @ fps) |
|---|---|---|---|---|
| `bastard_sword` | both | bottom-right | 409 x 321 | `idle` 8 @ 4 loop · `slash` 10 @ 12 impact 4 · `block` 8 @ 10 impact 2 · `walk` 8 @ 10 loop |
| `bearded_axe` | main | bottom-right | 417 x 323 | `idle` 8 @ 4 loop · `slash` 10 @ 12 impact 4 · `block` 8 @ 10 impact 2 · `walk` 8 @ 10 loop |
| `blunderbuss` | off | bottom-left | 255 x 283 | `idle` 8 @ 4 loop · `shoot` 8 @ 10 impact 1 · `reload` 14 @ 10 impact 10 · `walk` 8 @ 10 loop |
| `body_bite` | both | bottom-left | 640 x 360 | `idle` 1 @ 1 loop · `bite` 9 @ 10 impact 3 |
| `body_headbutt` | both | top-center | 640 x 138 | `idle` 1 @ 1 loop · `headbutt` 8 @ 10 impact 2 |
| `body_kick` | both | bottom-center | 152 x 189 | `idle` 1 @ 1 loop · `kick` 8 @ 10 impact 2 |
| `body_shoulder_charge` | both | bottom-right | 136 x 197 | `idle` 1 @ 1 loop · `shoulder_charge` 8 @ 10 impact 2 |
| `executioner_axe` | both | bottom-right | 382 x 353 | `idle` 8 @ 4 loop · `smash` 12 @ 12 impact 5 · `block` 8 @ 10 impact 2 · `walk` 8 @ 10 loop |
| `flintlock_pistol` | off | bottom-left | 225 x 239 | `idle` 8 @ 4 loop · `shoot` 8 @ 10 impact 1 · `reload` 14 @ 10 impact 10 · `walk` 8 @ 10 loop |
| `gravedigger_shovel` | both | bottom-right | 371 x 359 | `idle` 8 @ 4 loop · `smash` 12 @ 12 impact 5 · `block` 8 @ 10 impact 2 · `walk` 8 @ 10 loop |
| `grimoire_catalyst` | off | bottom-left | 201 x 268 | `idle` 8 @ 6 loop · `cast` 11 @ 10 impact 6 · `walk` 8 @ 10 loop |
| `halberd` | both | bottom-right | 387 x 360 | `idle` 8 @ 4 loop · `smash` 12 @ 12 impact 5 · `thrust` 10 @ 12 impact 3 · `block` 8 @ 10 impact 2 · `walk` 8 @ 10 loop |
| `hand_main` | main | bottom-right | 315 x 299 | `idle` 4 @ 2 loop · `punch` 6 @ 12 impact 2 · `throw` 8 @ 10 impact 3 · `throw_knife` 8 @ 10 impact 3 · `walk` 4 @ 5 loop |
| `hand_off` | off | bottom-left | 357 x 262 | `idle` 4 @ 2 loop · `punch` 6 @ 12 impact 2 · `cast` 8 @ 8 impact 5 · `cast_holy` 8 @ 8 impact 5 · `drink` 8 @ 6 impact 4 · `use_item` 6 @ 6 impact 3 · `walk` 4 @ 5 loop |
| `hands` | both | bottom-center | 504 x 246 | `idle` 1 @ 1 loop · `pray` 13 @ 10 impact 7 · `bandage` 14 @ 10 impact 10 |
| `hatchet` | main | bottom-right | 403 x 315 | `idle` 8 @ 4 loop · `slash` 10 @ 12 impact 4 · `block` 8 @ 10 impact 2 · `walk` 8 @ 10 loop |
| `holy_censer` | off | bottom-left | 221 x 265 | `idle` 12 @ 8 loop · `cast` 11 @ 10 impact 5 |
| `kite_shield` | off | bottom-left | 191 x 257 | `idle` 8 @ 4 loop · `block` 8 @ 10 impact 2 · `punch` 7 @ 12 impact 2 · `walk` 8 @ 10 loop |
| `lantern` | off | bottom-left | 151 x 300 | `idle` 8 @ 8 loop · `raise_light` 6 @ 10 hold · `walk` 8 @ 10 loop |
| `longsword` | main | bottom-right | 406 x 338 | `idle` 8 @ 4 loop · `slash` 9 @ 12 impact 4 · `thrust` 9 @ 12 impact 3 · `block` 8 @ 10 impact 2 · `walk` 8 @ 10 loop |
| `mace` | main | bottom-right | 363 x 354 | `idle` 8 @ 4 loop · `smash` 12 @ 12 impact 5 · `block` 8 @ 10 impact 2 · `walk` 8 @ 10 loop |
| `morning_star` | main | bottom-right | 368 x 360 | `idle` 8 @ 4 loop · `smash` 12 @ 12 impact 5 · `block` 8 @ 10 impact 2 · `walk` 8 @ 10 loop |
| `ritual_dagger` | main | bottom-right | 275 x 239 | `idle` 8 @ 4 loop · `thrust` 10 @ 12 impact 3 · `block` 8 @ 10 impact 2 · `walk` 8 @ 10 loop |
| `rusted_shortsword` | main | bottom-right | 403 x 314 | `idle` 8 @ 4 loop · `slash` 10 @ 12 impact 4 · `thrust` 10 @ 12 impact 3 · `block` 8 @ 10 impact 2 · `walk` 8 @ 10 loop |
| `serrated_cleaver` | main | bottom-right | 404 x 319 | `idle` 8 @ 4 loop · `slash` 10 @ 12 impact 4 · `block` 8 @ 10 impact 2 · `walk` 8 @ 10 loop |
| `spear` | main | bottom-right | 304 x 308 | `idle` 8 @ 4 loop · `thrust` 10 @ 12 impact 3 · `block` 8 @ 10 impact 2 · `walk` 8 @ 10 loop |
| `stiletto` | main | bottom-right | 270 x 246 | `idle` 8 @ 4 loop · `thrust` 10 @ 12 impact 3 · `block` 8 @ 10 impact 2 · `walk` 8 @ 10 loop |
| `torch` | off | bottom-left | 121 x 265 | `idle` 8 @ 10 loop · `raise_light` 6 @ 10 hold · `walk` 8 @ 10 loop |
| `war_scythe` | both | bottom-right | 415 x 322 | `idle` 8 @ 4 loop · `slash` 10 @ 12 impact 4 · `block` 8 @ 10 impact 2 · `walk` 8 @ 10 loop |
| `warhammer` | both | bottom-right | 376 x 359 | `idle` 8 @ 4 loop · `smash` 12 @ 12 impact 5 · `block` 8 @ 10 impact 2 · `walk` 8 @ 10 loop |
| `wooden_buckler` | off | bottom-left | 182 x 256 | `idle` 8 @ 4 loop · `block` 8 @ 10 impact 2 · `punch` 7 @ 12 impact 2 · `walk` 8 @ 10 loop |
| `zweihander` | both | bottom-right | 416 x 323 | `idle` 8 @ 4 loop · `slash` 10 @ 12 impact 4 · `block` 8 @ 10 impact 2 · `walk` 8 @ 10 loop |

Which model a hand shows (`src/render/scenes/fp/v2-hands.ts`, docs/ASSETS_V2.md §5): an item's own model (relic /
hint `model`), else its base's (the folder name is the item base id), else its class's (`V2_CLASS_MODELS`: the
generic sword / greatsword / axe / mace / spear / dagger / scythe / cleaver / shovel / firearm / shield / torch /
catalyst models are the base models above) — the first with the hand it needs: `main` (one-handed), `both`
(two-handed: one model for both arms), `off`. An empty whole hand is `hand_main` / `hand_off`. Gestures that set the
thing in hand aside are rows of the bare hands (`drink`, `use_item`, `throw` / `throw_knife`, `cast` / `cast_holy`,
`punch`); `pray` and `bandage` are `hands` (both arms); the body's blows are `body_kick`, `body_headbutt`,
`body_bite`, `body_shoulder_charge`. Light sources carry their hero light (`torch`: `kind: torch`, `holy_censer`:
`kind: censer`, both `hero: true`, the point tracked on the flame / coals), the grimoire a small violet light.

Shields are seen from BEHIND, as in first-person games: the forearm lies across the kite shield's back under its
buckled forearm strap with the fist on the hand grip; the fist holds the buckler by its centre grip, inside the
hollow of the boss;
the painted / domed front faces the enemy (at most a sliver of paint past the rim when the kite shield is raised).

The expansion models (everything but `lantern` and `longsword`) are Codex stills animated in code — keyframed
whole-pixel shifts and RotSprite-like turns of the stills, drawn smears (slash / smash), thrust streaks, muzzle
flashes and smoke, a drawn torch flame loop, glow pulses (grimoire sigil, censer coals, spell orb, scroll, prayer),
moved parts (the censer swinging under the fist, the jaws of a bite) — by `pack_viewmodel.py` (seq objects, see
`build_frame`); sheets are written as indexed PNGs (exact palette colours, ~3x smaller). Models centred on the frame
(`hands`, `body_kick`, `body_headbutt`) carry the `offsetX` that puts them back where they were drawn.

**A sword is one straight object.** Image models draw the first-person hilt BENT at the fist: the grip below the
fist and the pommel run steeper than the blade (every sword guard of the first pass came out 10-18 px off the line at
1x, however the prompt asked). Check it on every still (a line fitted to the blade's row midpoints must run through
the pommel's centre) and fix it before pixelizing: `pack_viewmodel.py straighten` turns the blade of the hi-res
source about the point where it leaves the crossguard until its axis runs through the pommel (blade, guard centre,
grip and pommel on one line; the hand and hilt stay as painted). A thrust seen from behind hides the grip and pommel
behind the fist instead of letting them hang. The fist closes AROUND the grip (fingers wrapped, the grip never drawn
across the front of the fingers), the crossguard is a thick bar square to the blade. Pixelizing a thin lit edge at a
slant breaks it into dashes and stair-steps ("jagged", "serrated"): `pack_viewmodel.py blade` redraws a straight
blade on the 1x sprite — straight fitted edges, a straight taper into the point, one unbroken rim per edge (gold on
the lantern side, cold steel on the other) — and keeps the painted inside. Never turn a finished sword cel by a
fraction of a pixel in a clip: move it by whole pixels and draw a new key pose instead. The `longsword` (first made
from video frames) is now made like the expansion models too: five straight Codex key poses, its strikes whole-pixel
shifts of them with drawn smears and streaks. The runtime draws cels unrotated at whole pixels, so what the sheet
shows is what the player sees.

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
* `sheet.emit.png` marks the flame, the lit glass and the candle (lantern) and the slash smear and thrust streaks
  (longsword); the idle glint on the blade is reflected light and is not emissive.
