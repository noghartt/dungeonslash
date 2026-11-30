# Art v3 — frame study: six kinds of frame × three painters

Three models painted the same six kinds of frame independently, in code, from the same brief
(`local/design-ref/v3/FRAMES-BRIEF.md`, local): match the look of the user's references (dense, atmospheric pixel
art), not flat drawings. Each ran at xhigh thinking (the highest pi-durable accepts) in its own session and
worktree, with coordinator feedback between passes. All 18 frames are 640×360 on one pixel grid, with a nearest `@2x`.
Fable and Opus use the master palette only; Astra used per-frame palettes of ≤ 64 colours on 01, 02, 05 and 06
(its README lists them as palette proposals) and the master palette on 03 and 04.

| Kind | Side by side (Astra · Fable · Opus) | Strongest (coordinator's read) |
|---|---|---|
| 1 Arrival vista | [compare/01-vista.png](compare/01-vista.png) | Opus's sky (the passage nearest any reference) and Fable's street framing; Astra's reads most as landscape painting |
| 2 Great hall | [compare/02-great-hall.png](compare/02-great-hall.png) | Astra's flooded transept and Fable's drowned colossus (after its pass: a bell-lantern in the gloved hand, the giant rimmed against the window) |
| 3 Exploration | [compare/03-exploration.png](compare/03-exploration.png) | Fable and Opus (tie): real skull geometry lit by the lantern, crisp view models |
| 4 Battle | [compare/04-battle.png](compare/04-battle.png) | Fable: lit far plane, lantern light on the cultists, readable poses; Astra's lunging skeleton has the most energy |
| 5 Boss reveal | [compare/05-boss-reveal.png](compare/05-boss-reveal.png) | Fable's Abbess (yoke of bells, red lamp) is the most original; Opus's rebuilt Abbess (scallop crown, lamp-lit face) now rivals it; Astra's has the most readable face |
| 6 Respite | [compare/06-respite.png](compare/06-respite.png) | Fable: the hero's own hands at the fire, a candle-lit shrine and ex-votos, made for first person |

All 18 on one sheet: [compare/all.png](compare/all.png) (rows = kinds, columns = Astra, Fable, Opus).

Per-painter folders, with scripts, measurements, per-frame critiques and rebuild commands:
[astra/](astra/README.md) · [fable/](fable/README.md) · [opus/](opus/README.md).

## What the study says about the pipeline (all three converged)

* **Environments: real geometry + real light at the native grid, then quantise to the palette.** Fable's sphere
  tracer and Opus's numpy ray caster (frames 2 and 3) gave the densest "painted pixel" passages: small real
  geometry (skulls as spheres, ribs, pews) lit by shadowed point lights, with AO and fog converging on a lit far
  plane, gives hundreds of clusters with correct shadows for free. Our fp raycaster already works this way; the
  gap is materials, light and the far plane, not the method.
* **Skies and vistas: 2-D layered painting** (posterised cloud masses lit toward the moon, mattes) controls
  composition and silhouette best (Opus 01, Astra 01).
* **Figures, hands and faces need authored silhouettes plus hand-placed cluster detail.** Primitive- or
  relief-built figures read stiff or "vector" in every set; they work only where a silhouette was drawn on purpose
  (Fable's Abbess and cultist, Astra's dowager and keeper, Opus's lantern and sword hand). This supports the reports'
  hybrid: lit volume for the body, authored keys for head, hands, weapon and signature shape.
* **No noise glaze.** A screen-wide texture over everything (Astra's first pass) reads as a filtered photo; texture
  must live in form-following clusters, with calm rest areas.
* **Palette gaps reported:** nothing between `blood[7]` (L\* 55) and the golds for a hot cloud edge; `violet` stops
  at L\* 56 (Fable); Astra proposes per-frame extensions for coral skies and mint fog.
