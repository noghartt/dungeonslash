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
  env/<dungeonId>/              textures and props per dungeon (ossuary, crimson_cathedral, drowned_abbey)
    env.json                    see §2.2
    tex/<textureId>.png         64×64 (walls may be 64×128), tiling; legacy ids (OSSUARY_TEXTURE_IDS…) override legacy
    props/<propId>.png (+ .emit.png)   sheet (frames in a row), legacy PROP_IDS override legacy props
  viewmodels/<id>/              hero first-person layers, see §2.3 (ids: lantern, longsword, …)
  fx/<id>/                      effect sheets, see §2.4
  backdrops/<id>.png            vistas / skies / mattes seen through openings, title and village scenes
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
* Clips: `idle` (loop) and `attack` are required; `hit`, `dying`, `cast`, `block`, `dodge` optional. Missing clips
  fall back inside v2 (`cast`→`attack`, `block`/`dodge`→`idle`, `hit`→ idle frame 0 with a flinch offset,
  `dead` = last `dying` frame); a creature with no `actor.json` uses its legacy billboard.
* Wounds: the runtime overlays blood (decals, drips) from the sim's wound state and keeps legacy gibs for severed
  parts; optional extra rows `idle_wounded`, `dying_headless` may be added later.
* `lights` (optional) are glows the actor carries (eye glow, a lantern): unit offsets from the anchor.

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
  `scripts/assets/check.py --tile`). Animated textures (water) may have `frames` laid out in a row.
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

### 2.4 FX (`fx/<id>/fx.json`)

```json
{ "id": "blood_burst", "file": "sheet.png", "frameW": 96, "frameH": 96, "frames": 8, "fps": 15,
  "anchorX": 48, "anchorY": 48, "blend": "normal", "emissive": false, "space": "world" }
```

* `space`: `world` (at a point, scaled by distance like a billboard, `pxPerUnit` given), `screen` (screen-space
  overlays: border vignettes, Death's Door frame, low-HP pulse). `blend`: `normal` or `add` (glows, fire, holy).
* Effects can also be code (the runtime's v2 FX layer: glow sprites, god rays, light pools, border pulses) — the
  pack is for what reads better drawn (blood bursts, gore chunks, sparks, smoke, spell bursts).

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
   (auto: flame / glass / eye hues above a luminance threshold, then hand-checked).
4. **Check**: `scripts/assets/check.py assets/v2` (palette, binary alpha, sizes per rank, anchors inside cells,
   tiling seams); then in-engine: `nix develop -c pnpm build && nix develop -c pnpm smoke '<routes>'` with the v2
   setting, and the gallery's v2 group.
5. **Provenance**: every manifest records model, endpoint, request id, date, prompt, refs, cost; `assets/v2/PROVENANCE.md`
   is generated from the manifests (Steam / itch.io AI-content disclosure).

## 4. Budget

fal.ai: under $35 for the whole assets-v2 work (ledger + caps in `local/assets-v2/budgets.json`, `fal.py spend`).
Slice caps: enemies $9, env $4, view models $4, fx $3, tests $1. Codex image generation uses the ChatGPT plan.
