# assets/v2/scenes — the painted full-screen scenes

One folder per scene, a `scene.json` and its PNGs (true 1× pixel art on `palette-v2`, 8-bit palette PNGs, binary
alpha). Made by `scripts/assets/pack_scenes.py build` from the recipes (`pack`) of
`scripts/assets/manifests/scenes/<id>.json`; read by `src/render/v2/scenes.ts`; drawn by the screens' own code in
`src/render/env/v2/` (title, village, interiors, map desk, loading niche). Every scene falls back to the procedural
art while its files are missing, undecoded, of another size, or the player's art set is *Classic*.

| scene | files | what the code does with it |
|---|---|---|
| `title` | `base.png` 640×360, `zones.png` (sky / mist), `loop-0…5.png` | the key art; a 36-frame, 6 fps seamless loop (delta frames: the coat, the lantern and its embers, the bell, crows, chimney smoke); cloud shadow and mist veils, guttering windows, the rose window, ash are code |
| `village` | `base.png` 640×360, `ids.png` (one colour per building) | the hub: hit areas, focus polygons, nameplates and the gold hover rim come from `ids.png`; fires waver, smoke curls, windows gutter, cloud shadow, mist, puddles, crows are code |
| `map` | `desk.png` 640×360, `vellum.png` 624×220 | the level map's desk and blank chart, painted evenly lit: the scene's light map makes the candle light, burns flames on `marks.candle`, draws inks / sigils / soot on the vellum |
| `loading` | `niche.png` 240×204 | the loading screen's niche, evenly lit: the scene's candle (flame on `marks.wick`) lights it |
| `interiors` | `<building>.png` 320×180 × 8 | the shop rooms with their keepers (vignette rows 68..146); candles gutter (`marks.lights.<id>`), fires waver (`marks.fire.<id>`) |

## scene.json

```json
{
  "id": "title",
  "images": { "base": "base.png", "zones": "zones.png" },
  "loop": { "files": ["loop-0.png", "loop-1.png"], "frames": 36, "perFile": 6, "fps": 6, "frameW": 640, "frameH": 360 },
  "marks": { "rose": [[483, 126, 29, 29]], "lights": [[459, 320, 6, 6]] },
  "colors": { "sky": "#7e121a", "mist": "#506682" }
}
```

* The **folder** names the scene. `images`: named stills. A still of a size the screen was not built for is
  refused (the screen stays procedural) and listed in `__ds.art().problems`.
* `loop`: delta frames over the scene's still — a transparent pixel means "the still shows" — laid out as rows of
  `perFile` frames per sheet (a sheet is at most 4096 px wide), `x` / `y` where a frame lies on the scene (default
  0, 0). Bounds as for every clip of the pack: 1..64 frames, 1..60 fps, at most 20 s; a loop outside them is dropped
  with a reason and the still is still shown. The title scene repaints 12 times a second: use an fps that divides 12.
  At run time a loop is fetched sheet by sheet after its still, kept as sparse frames (8 bytes per changed pixel:
  the title's 36 frames are about 2 MB, not 33 MB), and freed when the player switches to *Classic*.
* `marks`: named lists of 1..8 numbers in scene pixels (at most 64 names × 512 points): where the code animates
  the still. What a name means is its scene's business (`torch` / `forge` / `lamp` / `smoke` / `puddles` rects,
  `door.<building>` / `label.<building>` points, `candle` / `wick` points, `lights` rects of windows that gutter).
* `colors`: named `#rrggbb` palette colours: the colours of `zones.png` (`sky`, `mist`) and of `ids.png`
  (`ids.<building>`, all eight or the village stays procedural as a whole).

## Making or changing a scene

1. Stills with Codex (`gpt-image-2`, free), a clip only where motion cannot be made in code (the title's loop: Kling
   with `end_image_url` = the start image). Prompts, references and request ids go into the manifest.
2. `python scripts/assets/pack_scenes.py build --raw <raw material dir> [--only <id>] [--review <dir>]` reduces the
   stills to the game's grid on the palette, builds `zones.png` / `ids.png` from the manifest's polygons and sky
   flood, finds small lit windows, turns a clip into stabilised delta frames (a pixel is in the loop only where the
   clip really moves, and changes only when the clip has moved away from what it last showed — no quantiser
   flicker), and writes `scene.json`.
3. `python scripts/assets/check.py assets/v2`; then look at it in the engine: `pnpm build`,
   `pnpm smoke '/?art=v2' '/?fresh=1&seed=3&new=1&art=v2'`, `gallery.html#v2` (entries `scene_*`), and
   `node scripts/assets/capture_scenes.mjs --frames 72 --step 83.34 --out <dir> '/?art=v2' title` for frames of the
   canvas alone (`pack_scenes.py gif|strip` turns them into review material).
