# Assets v2 — the generated gothic-gore set: contract, pipeline, budget

Status: in progress (vertical slice: the Ossuary). Decision record: `docs/adr/0036-assets-v2.md`. The legacy
procedural art stays the fallback for every asset v2 does not have, and the player picks the set in Settings
(`artSet: 'legacy' | 'v2'`).

## 1. Layout (the contract between the asset workers and the runtime)

```
assets/v2/                      shipped, committed, small (true 1x pixel art on the v2 palette, PNG + JSON)
  actors/<creatureId>/          one folder per sim creature id (src/data/ids.ts), e.g. skeleton_soldier
    actor.json                  see §2.1
    r1.png r2.png r3.png r4.png sheets per battle rank (rank 1 nearest)
    r1.emit.png …               optional emissive masks (same size; any opaque pixel = unlit / glowing)
    r1.parts.png …              optional body-part masks (same size; a part colour per pixel: limb loss, §2.1)
  env/<dungeonId>/              textures and props per dungeon (ossuary, crimson_cathedral, drowned_abbey)
    env.json                    see §2.2
    tex/<textureId>.png         64×64 (walls may be 64×128), tiling; legacy ids (OSSUARY_TEXTURE_IDS…) override legacy
    props/<propId>.png (+ .emit.png)   sheet (frames in a row), legacy PROP_IDS override legacy props
  viewmodels/<id>/              hero first-person layers, see §2.3 (ids: lantern, longsword, …)
  fx/<id>/                      effect sheets, see §2.4
  backdrops/<id>.png            vistas / skies / mattes seen through openings
  icons/                        icon atlases + icons.json, see §2.5 (items, relics, skills, spells, statuses, wounds)
  ui/                           the UI skin atlas + ui.json, see §2.5 (`--ds-skin-*` frames and images)
  scenes/<id>/                  full-screen painted scenes, see §2.6 (title, village, map, loading, interiors)
scripts/assets/                 the pipeline (tools, manifests, packer)
  manifests/<class>/<id>.json   how each asset was made: prompts, refs, model, seed, cleanup params (§3)
local/assets-v2/                NOT committed (main checkout): raw downloads, videos, frames, spend ledger
```

Every PNG in `assets/v2` is RGBA with binary alpha (0 or 255) and every opaque pixel is a colour of
`scripts/assets/palette-v2.hex` (the 91 master colours + the 9-colour v2 extension: frost `#5d8fc0 #9cc4e4 #e6f4ff`,
ember `#e8462a #ff7a36 #ffb35c`, crimson `#9e0f24 #d4182e #ff3a44`). `scripts/assets/check.py` verifies this.

## 2. File formats

### 2.1 actor.json

```json
{
  "id": "skeleton_soldier",
  "heightUnits": 0.85,
  "ranks": {
    "1": { "file": "r1.png", "emit": "r1.emit.png", "cellW": 180, "cellH": 210, "anchorX": 90, "anchorY": 204 },
    "2": { "file": "r2.png", "cellW": 110, "cellH": 128, "anchorX": 55, "anchorY": 124 },
    "3": { "...": "..." }, "4": { "...": "..." }
  },
  "clips": {
    "idle":   { "row": 0, "frames": 6, "fps": 8,  "loop": true },
    "attack": { "row": 1, "frames": 8, "fps": 10, "impactFrame": 4 },
    "hit":    { "row": 2, "frames": 3, "fps": 10 },
    "dying":  { "row": 3, "frames": 8, "fps": 10 }
  },
  "lights": [ { "frame": "all", "x": 0.1, "y": 0.6, "color": "#ffb35c", "radius": 1.2, "flicker": 0.3 } ]
}
```

* Sheet = rows of clips × columns of frames, every cell `cellW × cellH`, the same cell for every clip of a rank.
  `anchorX/anchorY` = the point between the feet, in cell pixels (constant across frames: normalise per frame).
* Size per rank: the figure's height in px = `heightUnits × 343 / dist`, dist = 1.5 / 2.5 / 3.5 / 4.5 cells
  (a 0.85-unit human: 194 / 117 / 83 / 65 px). Each rank is re-pixelized from the high-res source at its own height
  (never shrink the rank-1 pixels).
* Optional per rank: `"dist"` = the distance the sheet is authored for when the creature does not stand at its
  rank's distance — a size-2 boss stands centred at 2.0 at rank 1 (the registry's `fpEnemyDistance`), the hero's
  summoned thrall close in front of the camera (`ALLY_STANCE`, 1.15 / 1.5). The figure is then
  `heightUnits × 343 / dist` px tall and the cel's `pxPerUnit` is `343 / dist` (drawn 1:1 where it stands).
* Clips: `idle` (loop) and `attack` are required; `hit`, `dying`, `cast`, `block`, `dodge` optional. Missing clips
  fall back inside v2 (`cast`→`attack`, `block`/`dodge`→`idle`, `hit`→ idle frame 0 with a flinch offset,
  `dead` = last `dying` frame); a creature with no `actor.json` uses its legacy billboard.
* Wounds: the runtime overlays blood (decals, drips) from the sim's wound state; optional extra rows
  `idle_wounded`, `dying_headless` may be added later.
* `lights` (optional) are glows the actor carries (eye glow, a lantern): unit offsets from the anchor.

**Limb loss: body-part masks (`rN.parts.png`, optional, additive).** Beside a rank's sheet lies a mask of the same
size: every opaque pixel says which body part the sheet's pixel under it belongs to, by colour (palette colours;
pixels left clear are the trunk, which is never cut):

| part (sim id) | colour | | part | colour |
|---|---|---|---|---|
| `head` | `#ff3a44` | | `tail` | `#874f96` |
| `armL` (also `foreL`) | `#5d8fc0` | | `wingL` / `wingR` | `#eba52e` / `#f8cf58` |
| `armR` (also `foreR`) | `#9cc4e4` | | `extraHead` / `maw` | `#e8462a` / `#ff7a36` |
| `legL` (also `hindL`) | `#52652c` | | `extraArmL` / `extraArmR` | `#337066` / `#7cbfa0` |
| `legR` (also `hindR`) | `#9da347` | | `tentacle` | `#ab72b4` |

LEFT AND RIGHT ARE THE CREATURE'S OWN: facing the viewer, its left arm is on the viewer's right. What an arm holds
(a sword, a shield) is marked as that arm. The mask is found by its name beside the sheet (like `.emit.png`), or
named per rank (`"parts": "r1.parts.png"`); the legend lives in `src/render/v2/types.ts` (`V2_PART_COLORS`).

With a mask, a part the sim severs is **cut out of every cel that marks it**, the stump is painted along the cut,
and the part flies off as a gib made of the figure's own pixels (the part as it stands in idle frame 0). Cutting
happens at every gore setting (a missing sword arm is information); how wet the cut looks follows the setting. A
cel the mask leaves unmarked (a pose the tool could not read, a body on the floor) is shown uncut with the painted
stump of before; a rank without a mask keeps the legacy gib.

Make the masks with `python scripts/assets/part_masks.py assets/v2/actors/<id> --review out.png` — a silhouette
heuristic per cell (trunk axis tracked up from the feet, the head above the neck, the legs below the skirts, the
rest flooded from both flanks as the arms), tuned by a few numbers in the actor's manifest (`"parts": { neck,
hip, legTop, trunk, clips, skip … }`, see the script's header). LOOK at the review sheet: it cannot know that a
shield held across the hip belongs to the arm, and it misreads wind-up frames where an arm crosses the head —
leave such frames unmarked (`skip`) or repaint them by hand (the mask is a plain PNG; only the colours matter).
Working example: `skeleton_soldier` (idle, hit and the strike frames of the attack).

### 2.2 env.json

```json
{
  "dungeon": "ossuary",
  "textures": { "bone_wall": { "file": "tex/bone_wall.png", "frames": 1 }, "flagstone": { "file": "tex/flagstone.png" } },
  "props": {
    "sconce_torch": { "file": "props/sconce_torch.png", "emit": "props/sconce_torch.emit.png",
                      "frameW": 48, "frameH": 96, "frames": 8, "fps": 10, "pxPerUnit": 128,
                      "anchorX": 24, "anchorY": 95, "lights": [ { "x": 0, "y": 0.62, "kind": "torch" } ] }
  },
  "backdrop": "backdrops/ossuary_vista.png"
}
```

* Textures: 64 texels per cell; walls tile horizontally, floors and ceilings both ways (verify seams with
  `scripts/assets/check.py --tile`). **Animated textures** (water, a flame in a niche): `"frames": n, "fps": f`
  with the frames laid out in a row (the PNG is `n × 64` wide; frame 0 is the still; the `.emit.png` is laid out
  the same way) — the runtime plays them by time, each tile at its own fps. A texture's emissive pixels glow: the
  engine adds a small halo of their colour on the stone around them. A flame painted in a tile can be made to
  flicker in code: `python scripts/assets/animate_tex.py flame assets/v2/env/<dungeon> <textureId> [--frames 4]
  [--fps 6]` (it leans and shortens the emissive pixels row by row and writes the sheets and `env.json`; working
  example: the Ossuary's `skull_niche`). `check.py` accepts a texture `frames × 64` wide when `env.json` says so.
  The file may lie anywhere in the dungeon's folder (`"file": "water/flooded_flags.png"`): the path in `env.json`
  is what counts.
* **An animated floor under an aisle.** The middle lane of a room is its own floor tile (`aisle_inlay`,
  `aisle_walkboard`, `aisle_trap`, `aisle_steps`). Three ways to keep water moving there: (1) paint the aisle tile
  with CLEAR texels where the floor shows (gaps between planks, the flags beside an inlay) — the runtime lays it
  over every frame of the floor (`fp/env/pavements.ts laidOver`; a floor tile is never left with a hole); (2) give the aisle tile
  `frames` of its own; (3) ship no aisle tile for that room type — the procedural pavement is then drawn on every
  frame of the painted floor. An opaque still aisle tile covers the floor and stands still.
* In a room, `__dsRoom.tiles()` lists the animated tiles of the map and the frame each shows now.
* Props: authored at `pxPerUnit` (128 px per world unit), resampled nearest-neighbour by the runtime; the size in
  world units comes from `PROP_INFO` of the legacy prop with the same id (or `w`/`h` in env.json for new props).
  Light `kind` uses the legacy light kinds (`candle`, `torch`, …) so flicker and the light meter keep working.

### 2.3 Hero view models (`viewmodels/<id>/viewmodel.json`)

```json
{ "id": "lantern", "hand": "off", "corner": "bottom-left", "file": "sheet.png", "emit": "sheet.emit.png",
  "frameW": 220, "frameH": 200, "offsetX": 0, "offsetY": 0,
  "clips": { "idle": { "row": 0, "frames": 8, "fps": 8, "loop": true },
             "slash": { "row": 1, "frames": 8, "fps": 12, "impactFrame": 4 } },
  "lights": [ { "x": 120, "y": 90, "color": "#ffb35c", "radius": 3, "flicker": 0.25 } ] }
```

* Frames are authored for the 640×360 game frame and hang from a corner (`offsetX/offsetY` from that corner).
* Clip names are the legacy `ViewAnimId`s (`idle`, `slash`, `thrust`, `smash`, `cast`, `block`, `raise_light`,
  `walk`…); a missing clip falls back to `idle` inside v2 or to the legacy hands when the item has no v2 model.
* `hand`: `off` (lantern / torch / shield), `main` (one-handed weapon), `both`.
* Optional (additive): `deckLift: false` — the frames are composed for the whole frame with the battle HUD deck
  over their bottom (sleeves run on under it), so a fight does not lift them onto the deck's top edge;
  `lights[].track: { <clip>: [[x, y], …] }` — the light's point per frame of a clip (the flame moves with the
  lantern); `clips.<id>.hold: true` — a one-shot whose last frame stays (`raise_light`);
  `clips.<id>.mirrored: true | [frame, …]` — frames painted for the other hand and flipped (the right bare hand):
  the runtime turns their light (`scenes/fp/v2-view-art.ts relightMirrored`). See
  `assets/v2/viewmodels/README.md`.
* Strike smears: paint them in the packer's steel smear steps (`SMEAR_COLORS`, emissive, behind the blade) as
  before; the runtime redraws a strike row's smear by the weapon's class — blade frost, axe a heavy warm crescent,
  blunt a dull broken whoosh, pole a narrow streak, dagger a thin flick, firearm a star of ember rays around the
  painted muzzle flash (`v2StrikeStyle`).

### 2.4 FX (`fx/<id>/fx.json`)

```json
{ "id": "blood_burst", "file": "sheet.png", "frameW": 96, "frameH": 96, "frames": 8, "fps": 15,
  "anchorX": 48, "anchorY": 48, "blend": "normal", "emissive": false, "space": "world" }
```

* `space`: `world` (at a point, scaled by distance like a billboard, `pxPerUnit` given), `screen` (screen-space
  overlays: border vignettes, Death's Door frame, low-HP pulse). `blend`: `normal` or `add` (glows, fire, holy).
* Optional (additive):
  * `"scale": 2` (screen sheets, integer 1..4) — the sheet is authored at 1/scale of the frame and drawn that many
    times larger, nearest-neighbour: every border of the pack is 320×180 with `"scale": 2` (the game's 2 px
    cluster; a quarter of the memory of a 640×360 sheet);
  * `"ground": true` (world sheets) — the sheet stands on the floor under the point it plays at (a seal, bones
    climbing out of the floor): anchor it at its floor point;
  * `"over": true`, `"gore": true|false`, `"loop"` as before.
* `replaces` names what the sheet plays for (§5): a legacy effect id (`slash`, `pyre`, `bleed`…), and
  `flight:<spell>` (the carrier of a spell crossing the hall; a looping sheet), `cast:<spell>` (the sign gathering
  in the hand; absent: the flight sheet, growing), `death:<creature tag>` (what a kind of creature leaves),
  `screen:<role>` (a role of the screen pass).
* Effects can also be code (the runtime's light passes: god rays, the glare of flames; border creep) — the pack is
  for what reads better drawn (blood bursts, sparks, smoke, spell bursts, borders).
* The whole fx layer is covered (a unit test fails when an effect id, a spell's flight, a creature tag's death or a
  hero status loses its sheet): `python scripts/assets/pack_fx.py [--only ids] [--review dir]` paints every sheet
  and its manifest; it refuses a border that reaches into the middle of the view.

### 2.5 Icons and UI skin (`icons/icons.json`, `ui/ui.json`)

```json
{ "sheets": { "items": "items.png", "relics": "relics.png", "skills": "skills.png", "small": "small.png" },
  "icons": { "item/longsword": ["items", 0, 0, 24, 96], "relic/aldrics_oath": ["relics", 48, 0, 24, 96],
             "skill/slash": ["skills", 0, 0, 24, 24], "skill/enemy_bite": ["skills", 24, 0, 24, 24],
             "spell/pyre": ["skills", 48, 0, 24, 24], "status/bleed": ["small", 0, 0, 12, 12] } }
```

```json
{ "sheets": { "skin": "skin.png" },
  "frames": { "panel-iron": { "at": ["skin", 0, 0, 44, 44], "slice": [8, 8, 8, 8], "fill": true, "repeat": "repeat", "pad": 1 } },
  "images": { "cell": ["skin", 44, 0, 24, 24], "portrait-frame-48": ["skin", 68, 0, 48, 48] } }
```

* Icon keys are `<family>/<id>`, values `[sheet, x, y, w, h]`. Sizes are the icon seam's (ADR 0018) and are not
  negotiable: `item/<ItemBaseId>` and `relic/<relicId>` are `(w·24) × (h·24)` of the base, UNROTATED, with a 2 px
  clear margin (the engine draws the rarity glow and corners there — never bake a rarity cue); `skill/<id>`,
  `skill/enemy_<family>` (the pictogram families of `skillFamily`, src/render/icons/art/skills.ts) and
  `spell/<id>` are 24 × 24; `status/`, `wound/`, `mind/`, `attr/`, `ui/` are 12 × 12. A picture of another size is
  never shown. A relic without a picture shows its base's; an enemy skill shows its family's.
* Skin frames are CSS `border-image` sources: `slice` = top, right, bottom, left in source pixels and MUST equal
  the slices of the procedural frame of that name (src/render/icons/skin/frames.ts) — the image may be any size
  that leaves a centre; images (tiles, bar strips, seals, dividers) must have the procedural image's size, except
  `ghost-*` (centred, any size) and `portrait-frame-<32|48|64>` (square, laid over the hero's bust).
* Packers: `scripts/assets/pack_icons.py` (`build` cuts sheets of many icons on chroma green and reduces them,
  `small` renders the hand-pixelled 12 px icons of `scripts/assets/icons_small/small.py`, `pack` writes the
  atlases) and `scripts/assets/pack_skin.py` (needs `dump_legacy_skin.mjs` for the procedural sizes and slices).

### 2.6 Scenes (`scenes/<id>/scene.json`)

The screens that are not first-person dungeon art: the animated **title**, the **village** hub, the level **map**'s
desk and vellum, the **loading** niche, the shop **interiors**. Contract, table of scenes and how to make one:
`assets/v2/scenes/README.md`; packer `scripts/assets/pack_scenes.py`; manifests `scripts/assets/manifests/scenes/`.

```json
{ "id": "title", "images": { "base": "base.png", "zones": "zones.png" },
  "loop": { "files": ["loop-0.png"], "frames": 36, "perFile": 6, "fps": 6, "frameW": 640, "frameH": 360 },
  "marks": { "rose": [[483, 126, 29, 29]] }, "colors": { "sky": "#7e121a" } }
```

* `images`: named stills at the size their screen is built for (640×360; interiors 320×180; the map's vellum
  624×220; the loading niche 240×204). `loop`: delta frames over the still (transparent = the still shows), rows of
  `perFile` frames per sheet, bounded like every clip. `marks`: named point / rect lists where the code animates the
  still. `colors`: the colours of the zone and building masks (`zones.png`, `ids.png`).
* Screen-space art carries its own night — except the map's desk / vellum and the loading niche, which are painted
  evenly lit because their scenes relight them with their own candles.

## 3. Pipeline

1. **Generate** (paid calls only through `python3 scripts/assets/fal.py run --tag <worker> --asset <id> …`,
   which enforces the budget and logs to `local/assets-v2/spend.jsonl`):
   * stills: `fal-ai/nano-banana-pro/edit` ($0.15) with style references only (our own generated frames, never the
     user's copyrighted references), `--resolution 2K`, `--safety_tolerance 6`; or Codex `gpt-image-2` (free on the
     plan: `codex exec … --image a.png,b.png - < prompt.md` with `$imagegen` on the first line) for sprites on green
     and textures. Prompt = per-asset paragraph + the shared paragraph of `scripts/assets/style.md`.
   * clips: `kling/v4/image-to-video` ($0.157/s; best detail; `end_image_url` = start for seamless loops) or
     `alibaba/wan-3.0/image-to-video` ($0.05/s; softer). 3–5 s per clip, `resolution 720p`, locked camera prompt.
   * **Content filters (measured):** Nano Banana Pro rejects (HTTP 422 `content_policy_violation`, not billed) any
     prompt with gore words (gore, gutted, flayed, wet blood…) AND any input image showing blood — even at
     `safety_tolerance "6"`. Use `--sync` to see the reason. What passes: "grim, macabre, old bones, rot, dark red
     stains". Seedream 5.5 edit ($0.03) accepted the same bloody input and prompt: use it to relight / darken / make
     variants (wound states) of OUR OWN images (it copies its input closely, which is what a variant needs). Codex
     runs locally (no upload) and may take the style anchor as a reference.
   * **Gore stays engine-drawn** on top of v2 sprites (blood decals, drips, sprays, gibs, stumps): it must obey the
     gore setting (off / reduced / full), which baked-in gore cannot. Sprites carry only "grim" (stains, rot, bone).
   * **Style anchor** (value plan, light, palette of the slice): `docs/assets-v2/style-anchor-ossuary.jpg` (our own
     generated frame; fal copy, Seedream-safe only because it shows blood:
     `https://v3b.fal.media/files/b/0ab48c51/XY5h-b2CQbQfDAlSQ7l9s_style-anchor-dark.png`). Blood-free style refs that
     Nano Banana accepts: `https://v3b.fal.media/files/b/0ab48c27/rN65vIlDWzjUdWKcaIoDQ_03-explore-ossuary-gallery.png`,
     `https://v3b.fal.media/files/b/0ab48c27/baPh0qJqcsejwbpSSe4ak_04-battle-crimson-vespers.png` (brighter than the
     target: ask for darkness, or darken afterwards with Seedream).
   * **Values:** in-world assets (textures, props, actors) are ALBEDO-ish: evenly readable form light plus a rim,
     not baked into darkness — the engine's lighting makes the room dark and the light pools (ADR 0036). Screen-space
     assets (view models, backdrops, title/village) carry the full dark value plan of the anchor.
2. **Clean** (Python with numpy + pillow + `ppa` is ready at `/tmp/ppa-venv/bin/python` / `/tmp/ppa-venv/bin/ppa` — put `/tmp/ppa-venv/bin` first on PATH; `nix shell nixpkgs#ffmpeg …` to extract frames; python deps via
   `nix shell --impure --expr 'with import <nixpkgs> {}; python3.withPackages (p: [p.numpy p.pillow])'`):
   * `postprocess.py src out1x preview [--chroma] [-w CELL] --palette scripts/assets/palette-v2.hex` — stills
     (needs `ppa` from the uv venv, see the script header);
   * `video2sprite.py frames out --cell <px> [--nokey] --palette scripts/assets/palette-v2.hex` — clips with one
     grid and one palette for all frames;
   * normalise every frame by its bbox to a fixed foot anchor (no size drift), retime attacks (hold anticipation,
     2–3 fast strike frames, longer recovery), pick 6–10 frames per clip.
3. **Pack**: one packer per class (`scripts/assets/pack_actor.py`, `pack_env.py`, `pack_viewmodel.py`, `pack_fx.py`, owned by the worker of that class) assembles frames into the sheets and JSON of §2 and writes the emissive masks
   (auto: flame / glass / eye hues above a luminance threshold, then hand-checked). After an actor is packed,
   `scripts/assets/part_masks.py` writes its body-part masks (§2.1, limb loss).
4. **Check**: `scripts/assets/check.py assets/v2` (palette, binary alpha, sizes per rank, anchors inside cells,
   tiling seams); then in-engine: `nix develop -c pnpm build && nix develop -c pnpm smoke '<routes>'` with the v2
   setting, and the gallery's v2 group.
5. **Provenance**: every manifest records model, endpoint, request id, date, prompt, refs, cost; `assets/v2/PROVENANCE.md`
   is generated from the manifests (Steam / itch.io AI-content disclosure).

## 4. Budget

fal.ai: under $35 for the whole assets-v2 work (ledger + caps in `local/assets-v2/budgets.json`, `fal.py spend`).
Slice caps: enemies $9, env $4, view models $4, fx $3, tests $1. Codex image generation uses the ChatGPT plan.

## 5. How the runtime reads the pack (ADR 0036; code `src/render/v2`, adapters `src/render/scenes/fp`)

Look at your assets in the engine: `nix develop -c pnpm build`, then `pnpm smoke '/gallery.html#v2'` (every asset
of the pack, per rank and clip, tiled textures, anchors) and
`pnpm smoke '/?fresh=1&seed=3&new=1&dungeon=ossuary&room=combat&choice=fight'` (add `&art=legacy` for the other
set). In the page, `__ds.art()` says which set is drawn, what the pack holds, what is decoded and every problem
found (`problems`: a file skipped or patched, and why). A unit test fails on any problem of the committed pack.

* **Discovery.** Everything is found by its files; the FOLDER names the asset (`actors/ghoul`, `fx/blood_burst`),
  an `id` that disagrees is reported. A `<name>.emit.png` beside a sheet is picked up even when the JSON does not
  name it. A file that is wrong loses only its own asset, which then falls back to the legacy art.
* **Numbers are bounded.** Anything that plays has 1..64 frames at 1..60 fps and lasts at most 20 s (rows 0..63);
  a clip, prop, texture or effect outside that is rejected with a reason, never clamped (a still may say
  `"fps": 0`). A JSON file that does not parse loses its own asset and is reported; an `id` that is not its folder
  is replaced by the folder's name.
* **Sheets are checked against their JSON** when decoded, and one that cannot deliver loses its asset AS A WHOLE
  (never half v2, never an exception in a frame; `__ds.art().problems` says why): a texture that is not 64 wide
  and n·64 tall — exactly 64×64 for floors and ceilings; an actor rank, view model or prop sheet too small for a
  clip row or its frames; an effect sheet too small for its frame count.
* **Painted figures keep their value plan.** Actors (`baked` grade ≥ 2) are relit by STEPS, not by luminance:
  every step of a ramp moves as far as the ramp's middle step does under that light, so painted folds stay apart,
  and a coloured light (the Cathedral's red) never recolours their materials (`fp/core paintedRelightTable`).
* **Actors.** A rank without a (whole) sheet is the legacy billboard in everything — sprite, clip timings, height
  and anchors together (ship all four). Cels are trimmed
  to their ink, so empty margin costs nothing; keep `anchorX/anchorY` constant across frames. The figure must be
  `heightUnits × 343 / dist` px tall: plates, damage numbers and the engine's wound marks are placed by
  `heightUnits`. A boss form with its own legacy figure needs its own folder (`vicar_sanguis_beast`).
  `impactFrame` is 0-based. `lights`: `x` / `y` are world units from the anchor, `y` upward from the feet; at most
  two burn. A light FOLLOWS THE EMISSIVE MASK when the rank has one: it is out on a cel without emissive pixels
  (eyes shut, gone dark in `dying`), and an actor's single light sits at the centroid of the cel's emissive pixels
  (the head that rears takes its glow along). Without a mask it burns where authored and never on a `dying*` row. Poses without a row are made up inside v2 (§2.1); `idle_wounded` (shown under 40 % HP)
  and `dying_headless` are used when present. Sheets are pre-lit art: the engine eases its relight for them and
  adds a halo around `.emit.png` pixels.
* **Wall textures.** A 64×64 wall tile is raised the way the procedural one is: 48 rows of `catacomb_brick` above
  it, the bottom 16 rows of `catacomb_brick_base` under it (the Ossuary's walls are 1.75–2.3 units tall, the panel
  repeats above 128 rows). A painted tile is never stacked on procedural stone: without painted `catacomb_brick` /
  `catacomb_brick_base` it repeats itself. A wall that is **not** 64×64 (a 64×128 panel) is used whole, its bottom
  row on the floor. Painted tiles are not weathered by the engine (`aged`): their values are yours. The niche's
  candle light sits at the lowest row of `skull_niche.emit.png`.
* **Props.** A prop is looked up in the pack of the dungeon it is staged in, then in the pack of its own biome
  (the legacy prop's), and nowhere else: `env/drowned_abbey` may paint its own `coffin`, and what a shared prop
  looks like never depends on which dungeons were visited. `pxPerUnit` is the truth for size (`frameW / pxPerUnit` world units); `anchorX/anchorY` is the floor
  point, wall mount or hanging point, as for the legacy prop. `lights` say where the prop burns and like which
  legacy fire; omit the field to inherit the legacy prop's lights, `[]` for none. When the light band puts a
  fixture out, the first frame is shown with its emissive pixels removed — paint the wick / bracket under the flame.
* **Backdrop.** Shown where the frame looks at nothing (through an opening, a missing ceiling), unlit and unfogged,
  its middle on the view axis at the horizon row: author it 640×360.
* **View models.** Every item a hand holds resolves to a model (`src/render/scenes/fp/v2-hands.ts`): its own (a
  relic's or a hint's `model`), else its base's (`viewmodels/<baseId>`), else its CLASS's (`V2_CLASS_MODELS`: sword →
  `longsword`, greatsword → `bastard_sword`, axe → `bearded_axe` / `executioner_axe`, mace → `mace` / `warhammer`,
  spear → `spear` / `halberd`, dagger → `stiletto`, scythe, cleaver, shovel, firearm → `flintlock_pistol`, shield →
  `wooden_buckler`, torch, catalyst → `grimoire_catalyst`, lantern) — the first the pack has for the hand it needs:
  `"hand": "main"` for a one-handed weapon, `"both"` for a two-handed one (it stands for both arms and replaces both
  arms' procedural layers), `"off"` for what the off hand carries. A light source (lantern, torch, censer) is the
  pack's only while it burns. An empty, whole hand is the bare fist (`hand_main` / `hand_off`). A hurt or missing
  hand, and a weapon the off hand took up from a ruined arm, stay procedural.
  * *Gestures:* a clip that sets the thing in hand aside — `drink`, `use_item`, `throw`, `cast`, `punch` — is played
    by the bare hand of its side when the hand's own model has no row for it (rows `throw_knife` for throwing knives,
    `cast_holy` for a templar's or a holy item's spell, else `throw` / `cast`); `pray` and `bandage` by `hands`
    (`"hand": "both"`, when both arms are whole); the body's blows (`kick`, `headbutt`, `bite`, `shoulder_charge`) by
    `body_<clip>`, drawn over the hands in place of the procedural boot / brow / jaws / shoulder. A light source with
    no `cast` row raises its light for a spell (its `raise_light`, not held).
  * *Loading:* a level fetches only the models of the hero's hands at rest (a weapon's sheet is tens of megabytes
    decoded); a model asked for later (a weapon picked up mid-run, a gesture of the bare hands, the two-armed
    `hands`, a body blow) is fetched then, the hand staying procedural until it arrives. (Creatures are staged per
    room and effects decoded on first use: ADR 0036 "Loading", `src/render/v2/resident.ts`.)
  * *Placement:* in a fight the cel hangs from the top of the HUD deck (y 290) instead of the frame's bottom edge —
    unless the model says `deckLift: false` (frames composed for the whole 640×360 frame, the deck over the
    sleeves): then it hangs from the frame's bottom in rooms and fights alike.
  * *Lights* are in cel pixels and ride their `track` (the point on the frame of the clip being shown, else
    `x` / `y`). The hero's own carried light is the light that says `"hero": true` — while its `kind`, if it names
    one, is the kind of light source the hero carries; when no light says so, the model's first. The hero's flame
    (scaled by the light meter) burns there; other lights are plain small lights.
  * *Clips:* a clip the model lacks: strikes (`slash` / `thrust` / `smash`) stand in for each other, anything else
    is the idle loop; a clip the procedural hands give to the other arm (a `block` is the off arm's) is played by
    this model when the other arm's v2 model has no row for it and this one does (the sword blocks while the
    lantern hangs); a `death` without a row lowers the hand out of the frame. `hold: true`: the last frame stays
    until the next clip. The row's length and `impactFrame` (0-based) drive the battle timeline — the pack's
    slash lands at 333 ms, its thrust at 250 ms.
  * *Stills for review:* in a paused fight, `__dsBattle.playHero('<ViewAnimId>', agoMs)` shows a clip as if begun
    `agoMs` ago and returns its length and impact.
* **FX.** `replaces` lists legacy effect ids (`FxId`: keys of `EFFECTS` in `src/render/fp/fx/combat`, e.g. `slash`,
  `pierce`, `blunt`, `pyre`, `bleed`, `burn`): the sheet plays where that effect lands, at its natural size
  (`pxPerUnit`), instead of the procedural billboards and points — or over them with `"over": true`; the procedural
  effect's lights are kept. `add` / `emissive` sheets are unlit, halo, and cast a brief light of their own colour.
  * *What travels.* A spell is the pack's from the hand to the impact: `flight:<spell>` is its carrier (a looping
    sheet riding the procedural path, with the procedural trail of motes and light), `cast:<spell>` the sign
    gathering in the hand (absent: the flight sheet, growing); from the moment it lands the impact sheet IS the
    impact. A carrier near the eye is drawn at most 2 screen pixels per sheet pixel.
  * *Variants by kind.* `death:<tag>` (`undead`, `beast`, `human`, `cultist`, `vampire`, `eldritch`, `swarm`,
    `aquatic`): the first tag of the creature the pack has a sheet for, else the plain `death` sheet. The
    figure's own dissolve (its pixels coming apart) is always kept; the sheet plays with it, scaled to the body
    (author it for a 0.85-unit figure, anchored at the floor point).
  * *Gore.* `"gore": true` (default for ids containing `blood` / `gore`): never played with the gore setting off —
    the procedural layer then plays a wet blow's dry self (`slash` / `pierce` / `bite` → `blunt`) and the sheet that
    replaces THAT is shown; a bloody `death:<tag>` is passed over for the next tag or the plain sheet. At full gore
    `blood_burst` (found by id) plays under the dry spark of a wet blow, and where a spell of blood lands.
  * `replaces` is indexed by space and id: one legacy id may have a world sheet and a screen sheet (`bleed` = the
    blood aura on a creature and the border on the hero's view); within one space an id is claimed once (tested).
* **The hero's own side (screen space).** Statuses the hero bears (`bleed`, `blight`, `burn`, `frostbite`,
  `shocked`, `regen`, `hallowed`…) and the one-shots of their own body (`heal`, `block`, `parry`, `potion`, a spell
  cast on oneself) play the SCREEN sheet that replaces the id. Screen sheets take a role by id or by
  `screen:<role>`: `vignette`, `darkness` (light ≤ 25), `madness` (stress ≥ 100 or afflicted), `low_hp` (< 35 % HP),
  `deaths_door`, `hurt`, `heal`, `trap` (a trap sprung in a room).
  * *Fitted to the view.* A frame-sized sheet is fitted to what the player sees — in a fight between the top strip
    and the deck: its top half hangs from the view's top, its bottom half stands on the view's bottom (not
    rescaled). Author one-shots that belong near the hands in the LOWER half of the sheet.
  * *Creeping.* A looping border is thinned from the inside by its state (`v2ScreenStrength`): a state that has
    just begun is a thin frame, at its worst the whole sheet. So paint the border for the worst case, strong at
    the rim, and keep the middle of the sheet empty (`pack_fx.py` checks x 72..248, y 46..134 of 320×180).
  * *`add` sheets are light:* a pixel shows where it is brighter than the frame under it and never darkens one.
  * *Layered, not replacing:* the borders lie OVER the procedural mind passes (which grade the whole picture: the
    pool of the hero's light, grain, the drained colour of stress). Only the two plain edge pulses are replaced:
    a `hurt` / `heal` sheet stands in for the procedural pulse of a blow taken / a heal received.
* **The air of a room (ambience; `src/render/scenes/fp/v2-ambient.ts`).** Staged for every v2 place from what the
  stage knows — nothing to author per room:
  * *Shafts of light* through the openings of the map, as a light pass (`v2/lighting.ts shaftPass`): a ceiling
    tile whose id contains `oculus` / `grate`, a cell open to the sky, a wall tile whose id contains `window` (with
    an emissive mask) or `grille`. Painted tiles keep the legacy id, so a new texture of a window gets its shaft
    for free. The Ossuary and the Abbey also let the night in through cracks of the vault (seeded per room). The
    shaft lights what is seen through it, stipples the lit air, puts a pool on the floor and a few motes in it;
    its colour is the dungeon's outer light (moon / blood / ghost). In a room where a fight is staged the light
    falls short of the lane the fan stands in.
  * *Glare:* every flame that burns on the stage (`Stage.fires`: torches, candles, braziers, the camp fire, v2
    fixtures by their `lights`) lifts what lies around it on screen (`glarePass`).
  * *Sheets found by id:* `ember_drift` and `smoke_puff` over torches, braziers and camp fires; `torch_flame` as
    the flame of a legacy fixture the pack has no prop for; `dust_motes` in the nearest shaft; `water_drip` in
    the Drowned Abbey.
* **`raise_light`.** The hands' clip (procedural, and the lantern's row with `hold`) is played when the hero looks
  into the dark: on walking into a room at light ≤ 50, when the light sinks into a darker band, on a search /
  inspection check (perception, search power, trap sense), and as a fight begins in the dark — raised at the
  clip's pace, held, lowered by playing it backwards.
* **Tools for stills.** In a paused fight: `__dsBattle.playFx({ id, on: 1..4 | 'hero', spell?, aura?, status?,
  tags?, agoMs? })`, `clearFx()`, `fxDrawn()` (what was drawn by sheets / by the procedural layer, and the screen
  roles with their reach); in a room: `__dsRoom.ambient()`, `__dsRoom.hands()`. The e2e scenarios `v2-fx`,
  `v2-rooms`, `v2-screen-borders`, `v2-limbs` and `raise-light` leave stills of all of it in `artifacts/e2e/`.
* **Icons and skin** (src/render/v2/icons.ts; the icon seam src/render/icons and the skin provider src/ui/art ask
  it first). The atlases are fetched once, at boot or at the first question under the v2 set; until they arrive,
  for whatever the pack lacks, and under `legacy`, the procedural art is shown. Cached icon canvases keep their
  identity and are REPAINTED IN PLACE when the set is switched or the atlas arrives; whoever copies an icon's
  pixels into its own canvas lists `useIconsVersion()` (src/ui/base/icon.tsx; `<Icon>` does) or `iconsVersion()`
  in its effect. The rarity cue, the body diagram, tree nodes, mind / attribute / UI glyphs, the cursors and the
  hero's bust stay procedural under both sets (state-driven or drawn for 12 px). `gallery.html#icons` and `#ui`
  show the pack (`v2_*` sheets); a unit test checks every rectangle, size and slice of the committed pack.
* **Scenes** (`src/render/v2/scenes.ts`; drawn by `src/render/env/v2`, the map scene and the loading scene). Their
  stills are decoded per scene, never all at once: the boot brings the loading niche, then the title; a screen asks
  for its own scene when it is entered (`requestV2Scenes(['village'])`; a level's loading screen waits for the map's
  desk); the rest follows one scene at a time while the page is idle (`prefetchV2Scenes`). A loop load that the art
  set left behind stops between its sheets and never writes over a newer load of the same scene. Marks are whole
  pixels within ±1280 (sizes ≥ 0): a wrong point is dropped and reported, and every draw loop walks only the part
  of a rect that lies on its buffer; a screen whose still is missing,
  undecoded or of another size is the procedural one — as a whole (the village never shows a painted street under
  procedural hit boxes: without `base.png`, `ids.png` and all eight building colours it is legacy). The title's
  loop is fetched after its still, sheet by sheet, into storage of its own (sparse delta frames, not the shared
  image store), starts on its first frame — which is the still — and is freed under the legacy set. Motion that is
  not in the loop is code working ON the palette (a pixel steps along its own ramp, rows of the painting shift by
  whole pixels): `src/render/env/v2/fx.ts`. Gallery: `gallery.html#v2`, entries `scene_*`.

## 6. Audio (ADR 0037; generation `scripts/assets/eleven.py` + `scripts/assets/audio/`, runtime `src/audio`)

Generated music and effects (ElevenLabs), the synth of ADR 0003 / 0017 as the per-id fallback and as the
`legacy` value of `Settings.soundSet`. Style: OST "8-bit / 16-bit synth gothic" (chip / sample-synth instruments
playing gothic material, minor modes, loopable, instrumental); SFX "16-bit, PS1-style" (short, crunchy, low-fi;
no long tails unless the id needs one). Prompts never name artists, bands, songs, composers or games.

```
assets/v2/audio/
  audio.json                      the index (below); the runtime loads only what it lists
  music/<trackId>.ogg             one file per track id; the file loops seamlessly from loopStart to its end
  sfx/<sfxId>/<n>.ogg             1–3 takes per sfx id (n = 1, 2, 3); the runtime picks one at random per play
scripts/assets/eleven.py          budget-guarded wrapper + ledger (local/assets-v2/eleven-spend.jsonl)
scripts/assets/audio/             the pipeline (prompt manifest, convert, loop, loudness, review page builder)
scripts/assets/manifests/audio/<music|sfx>/<id>.json   provenance: prompts, model, seed, request ids, credits, takes, date
local/assets-v2/audio/            NOT committed: raw mp3 downloads, rejected takes, review pages
```

Ids are those of `src/data/ids.ts` (`MUSIC_TRACKS`, `SFX_IDS`). `audio.json`:

```json
{
  "version": 1,
  "music": {
    "battle": { "file": "music/battle.ogg", "loopStart": 4.21, "gain": 0.8 }
  },
  "sfx": {
    "hit_flesh": { "files": ["sfx/hit_flesh/1.ogg", "sfx/hit_flesh/2.ogg"], "gain": 1.0 },
    "torch_crackle": { "files": ["sfx/torch_crackle/1.ogg"], "gain": 0.6, "loop": true }
  }
}
```

* Paths are relative to `assets/v2/audio/`. `gain` default 1 (clamped 0..4); `loop` default false (SFX only;
  informational — `audio.sfx` plays one pass); `loopStart` seconds, default 0 (a value at or past the end is 0).
* Encoding: Ogg Opus; music stereo 48 kHz 112 kb/s, SFX mono 48 kHz 64 kb/s (stereo only if the id needs it).
* Music: the file plays from 0, then loops `[loopStart, end]` (`AudioBufferSourceNode.loopStart`,
  `loopEnd = buffer.duration`); the end must flow into `loopStart` (cut on a bar line, crossfade baked in). Opus
  has encoder pre-skip: measure seams on the DECODED ogg. Loudness −16 LUFS integrated (±1), true peak ≤ −1 dBTP.
* SFX: peak normalized to −1 dBFS, then the index's `gain` balances ids against each other (the synth's tiers for
  reference: UI ≈ 0.31 peak, hover 0.2, material foley 0.65, combat / gore 0.95, before the master compressor).
  Leading silence < 5 ms.
* Missing ids are fine: every id not in the index (or whose files fail) plays the synth.

How the runtime reads it (`src/audio/pack.ts`, `bank.ts`, `index.ts`):

* **Discovery**: Vite globs `/assets/v2/audio/audio.json` (as text) and `/assets/v2/audio/**/*.ogg` (as URLs,
  emitted hashed into `dist/assets`). An index entry whose file is not in the pack is dropped with a problem, so
  commit the files and the index together; so is a number out of range (clamped). Problems:
  `__ds.audio().engine.pack.problems` (the shipped pack must have none: `pack.test.ts`), and in the jukebox. The
  build never inlines an `.ogg` into the JS (`assetsInlineLimit` in `vite.config.ts`), however short.
* **Loading**: nothing before `init()` (but a requested track's bytes) and nothing under the legacy set; effects
  decode in the background after `init()`; a track decodes on first play, with a 1.5 s grace before that play
  falls back to the synth; three decoded tracks stay resident (one on a coarse-pointer device). A browser that
  cannot decode Ogg Opus (some Safari / iOS versions; probed once with an embedded 170-byte clip) plays the synth
  under either set and fetches nothing.
* **Listen**: `nix develop -c pnpm build && pnpm preview`, open `/jukebox.html` — the ◆ marks ids with files, the
  Synth / v2 switch flips the plates, section 04 plays every take and loop seam and collects keep / reject
  verdicts as JSON. `/jukebox.html?pack=fixture` is the test fixture, not the pack (local builds only: the
  `DS_DEPLOY=1` build leaves it out).

## 7. Audio generation (ElevenLabs; pipeline `scripts/assets/audio`, pack `assets/v2/audio`; contract §6)

The audio v2 set (generated OST + SFX, the synth stays the per-id fallback) is made with the ElevenLabs API through
the `elevenlabs` CLI. Every paid call goes through **`scripts/assets/eleven.py run --tag music|sfx --asset <id>
sfx|music|plan --json '<body>' --out <file>`**: it projects the cost and refuses past the caps of
`local/assets-v2/eleven-budgets.json`, logs one line per call to `local/assets-v2/eleven-spend.jsonl`, and prints
the JSON error of any non-2xx answer (429 "2 concurrent requests" is retried by the pipeline, unbilled). SFX answers
carry a `character-cost` header; music answers do not, so music is logged at the measured **13.75 credits per second
of requested audio** (composition plans are free); `eleven.py spend` prints the ledger next to the usage API's own
totals (they agree). Python: `/tmp/ppa-venv/bin/python` (numpy, scipy, soundfile, pyloudnorm, matplotlib); ffmpeg
from `nix shell nixpkgs#ffmpeg` (found automatically). Raw downloads, alternates, plots and the listening page live in
`local/assets-v2/audio` and `local/assets-v2/review/audio` (not committed).

**Music** (`music_v2_5`: ~1,240 credits per 90 s take, ~230 per loop pass):
1. `music_plans.json`: one composition plan per track — a shared palette (16-bit chiptune, square/pulse leads,
   triangle bass, noise drums, low-fi sampled organ and choir, gothic minor) on the first chunk, the track's own
   styles, tempo and key per chunk, a shared negative list (vocals, modern genres, real orchestra…). Plans name
   instruments, modes and hardware eras, never artists, works or games.
2. `gen_music.py take <track> <n> --seed S` composes a plan (stored for inpainting), PCM 48 kHz.
   Conditioning a track on the title (`--cond song:start:end:strength`, even `low`) pulled it onto the title's
   tempo and texture, so the shipped takes are unconditioned; the palette comes from the shared styles.
3. `analyze.py` (tempo by onset autocorrelation, loudness, spectrogram with the plan's chunk boundaries) and
   `music_picks.json` (chosen take, looped alternates, why).
4. `loop.py pass <track> <n>` (paid): the beat grid of the take puts the loop start `a` on the beat nearest the
   plan's main-section boundary and the loop end `e` a whole number of beats later, before the last ("Turnaround")
   chunk; body + glue is a multiple of 12 beats (keeps the bar phase for 3/4 and 4/4). One inpainting call
   `[take e-6 s..e kept] + [glue, generated] + [take a..a+6 s kept]` writes the transition back to the start.
   `loop.py build` splices it in (the "kept" chunks come back re-synthesised: same spectrum, different phase, up to
   ±30 ms shift — aligned by log-spectral lag, 240 ms equal-power splice), ends the file in the copy of the loop
   start, sets `loopStart = a + 3 s`, bakes a 120 ms seam crossfade, normalises to −16 LUFS (true peak ≤ −1 dBTP) and
   encodes Opus stereo 112 kb/s. The seam is measured on the decoded file and drawn (`work/music/*_seam.png`).
   Victory and death are a sting followed by a ~22–28 s loop: the file plays the sting once from 0, then loops.

**SFX** (`eleven_text_to_sound_v3`, ~12 credits per second; v2 is deprecated and only needed for `loop: true`):
1. `sfx_prompts.json`: per id a short concrete prompt, duration (0.5 s UI … 3 s bells), prompt influence, family,
   and a shared style suffix per kind (`sfx`, `ui`, `voice`, `jingle`, `bell`: "retro 16-bit console … mid-1990s
   32-bit console era sample, crunchy low-bitrate, dry and punchy, no music, no speech").
2. `gen_sfx.py [ids] [--start K --takes N]` writes 48 kHz WAV takes (4 per id, 3 for UI).
3. `process_sfx.py sheet` draws contact sheets per family; `pick_sfx.py` keeps the 3 most mutually consistent takes
   of each id (feature distance) after the manual decisions of the sheet review (`MANUAL`: re-rolled prompts,
   excluded takes, the `deaths_door` composite of a heartbeat take and a bell take).
4. `process_sfx.py build`: mono; lead trimmed to 2 ms before −40 dB re peak; tail trimmed 30 ms after the last
   window above −50 dB (−60 dB for bells) with a 15–250 ms fade; **grit**: sample-and-hold to 22.05 kHz (no
   anti-alias filter), one-pole low-pass at 14 kHz, 12-bit quantisation; Opus mono 64 kb/s with the peak at −1 dBFS
   measured on the decoded file.

**Pack**: `build_pack.py` copies the picks to `assets/v2/audio` (`music/<track>.ogg`, `sfx/<id>/1..3.ogg`), writes
`audio.json` (music `gain` 1; SFX `gain` per id = its family's base — the synth's premaster tiers for files
peaked at −1 dBFS: hover 0.22, UI 0.33, foley 0.6, stings 0.75, spells 0.8, voices 0.85, combat/gore 1 — times a
loudness correction of at most ±2 dB from its loudest 100 ms against the family median, never above 1) and the provenance
manifests `scripts/assets/manifests/audio/{music,sfx}/<id>.json` (prompts, model, seeds, request and song ids,
credits, every take kept or rejected and why, processing). `check_pack.py` checks the pack against the contract
(ids, files, codec, channels, loudness, peaks, lead-in, seams on the decoded files). `review.py` writes the
listening page with a WebAudio loop test.

**Regenerate one id**: SFX — edit its entry in `sfx_prompts.json`, `gen_sfx.py <id> --start <next n> --takes 4`,
`process_sfx.py sheet <id>` and look, `pick_sfx.py <id>` (add a MANUAL note if needed), `process_sfx.py build <id>`,
`build_pack.py`, `check_pack.py`. Music — edit its plan, `gen_music.py take <track> <next n> --seed <new>`,
`analyze.py`, `loop.py pass` + `loop.py build`, set the take in `music_picks.json`, `build_pack.py`, `check_pack.py`.
Swapping to an already looped alternate needs no paid call.
