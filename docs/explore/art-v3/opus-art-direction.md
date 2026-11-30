# Art direction v3 — why the references work, what our frames lack, and how we get there

Branch `pi-durable/1796004410298-bg396`. Author: the art-direction researcher (lead angle: art direction; a parallel
report by the technical researcher covers measurements, Mournfall's tech, renderer options and pipeline mechanics in
more depth). Answers `local/design-ref/v3/BRIEF.md` Q1–Q8. Nothing in `src/` changed.

Evidence: every reference (`ref-01…14`), Mournfall frames `f-02/03/04/11/19/23/25` + the contact sheet + 1080p
crops pulled from the video (146 s and others), every current-game shot named in the brief (`final-*` and
`docs/media/shot-*`), looked at one by one; measurements by the scripts in `docs/explore/art-v3/opus/` (run on the
lossless `orig/` PNGs and on our frames downscaled to their native 640×360, HUD bands cropped). Reference pixels
and crops stay in `/tmp`; the only images committed are our own: `opus/hero-value-plans.png` (value plans of the
proposed hero views, drawn from scratch with the master palette) and `opus/ours-notan.png` (our frames in 5 value
bands). Web sources: only pages opened with web_fetch; 31 quoted claims verified verbatim against their pages
(`opus/sources.jsonl`).

---

## 0. The answer in one page

**What makes the references work (the five things that matter):**

1. **A value plan of 3–4 big masses where darkness is *coloured charcoal*, not black.** Reference stages have a
   median CIE L\* of 10–45 (Mournfall 13–16) and keep only 2–50 % of the pixels under L\* 10 (Mournfall 10–16 %).
   The dark masses are frames (trees, walls, arches); the light masses are the sky, the fog or the focal.
2. **A lit far plane and a focal light at the vanishing point, framed by a dark near frame (repoussoir).** Depth
   reads because the far plane is *lighter* than the near one (backlit fog, sky, an opening): in 12 of 15
   references the top third is brighter than the bottom third (ratio 1.03–2.21). Leading lines (path, carpet, blade)
   run to the focal; a tiny figure or a giant thing (moon, castle, tree) gives the scale.
3. **One hue family per picture plus one small complementary accent.** Blue + a brown horse (ref-05), red + a cyan
   blade (ref-07), teal + one red berry (ref-14), slate + coral sky + a red portal (ref-06), grey + green
   ghost-fire + crimson robes (Mournfall). Ramps rotate 30–120° from dark to light (violet darks → cyan or yellow
   lights) and keep chroma *low in the darks*, high only where the light falls.
4. **Figure/ground by fidelity.** The subject carries the micro-detail, the saturation and the crisp silhouette;
   the ground stays calm and low-frequency. In Mournfall the busiest quarter of the screen holds 70–81 % of all
   edge energy: the world is a quiet grey stage, the sprites and the gun are the show.
5. **Iconic, chunky silhouettes.** Mournfall's enemies are ~5–6 heads tall with big skulls, pauldrons, hands,
   wings, halos and hoods: each reads as a shape at 40 px. Big shapes first, ornament second.

**Top five gaps in our frames (ranked, measured):**

1. **Crushed values.** 57–85 % of our battle stage (≈ 80 % typical) is under L\* 10 (refs ≈ 25 %, Mournfall
   ≈ 12 %); near-black (L\* < 4) is 48–50 % (refs median ≈ 13 %); the ink colour `stone[0]` alone covers
   **21 %** of the stage; median L\* 3–10 (4–5 typical). The ambient is cut to 0.68× on purpose
   (`src/render/scenes/fp/common.ts` `sceneLook`) and v2 #1's "≥ 60 % in the darkest 3 steps" lands on L\* 1–10.
2. **No far plane, no light from above.** Rooms fog to `night[1–2]` from 2.6 to 7.9 cells (`placeFog`,
   `src/render/fp/scenes/rooms-atlas.ts`); top/bottom brightness 0.54–0.57 in the Ossuary fights, 0.30–1.03 over
   all six (12 of 15 refs: 1.03–2.21): black ceilings, black far ends, the light only in floor pools.
3. **Small boxes.** Every room is a box of 7 × 7–10 cells (walls included: 5 cells wide inside) with one wall
   height (1.6–2.85 u), no sky (a void ceiling is painted `fog.voidColor`), a fixed horizon; nothing in the game
   can show a great place.
4. **Texture without architecture, figures without light.** The same brick everywhere, few big structural shapes;
   actors are evenly lit by the actor light floor (no terminator, weak rims), anatomically thin (7.5 heads) and
   read as lines at ranks 3–4; view models are big flat-shaded tubes instead of the most detailed object on screen.
5. **HUD over the focal.** Room prompts sit exactly on the vanishing point (all three room shots); HUD reds and
   bright text out-contrast the scene.

**Direction for grand spaces:** keep the grid raycaster and the 640×360 1:1 frame (ADR 0025), and extend it into a
"raycaster+": a sky panorama and moon (R1), painted matte layers seen through openings (R2), per-cell wall heights
(R3), a per-view gaze pitch (R4), reflective water/wet floors (R5), directional "backlit" fog (R6), god-ray fans
(R7), palette cycling (R8), long hero maps (R9) and a cached high-quality still for the static fight camera (R10).
Our camera is still most of the time (fights, cell steps, 90° turns): we can compose *pictures*, which free-camera
3D (Mournfall, Shadowglass) cannot. Real 3D/WebGL is not needed for any hero view in §5 except pits seen from above
and room-over-room.

**Direction for assets:** a hybrid. Procedural where the art is systemic (textures, wear, gore, FX, light); authored
where it is a hero (set pieces, mattes, view models, boss and enemy key shapes), stored as palette-indexed sources in
the repo and processed by code. Enemies move from 2-D capsule rigs to **volume proxies** (SDF/mesh primitives
rendered natively per rank, relit by the room, outlined, then detailed by our existing procedural passes). AI image
generation only as concept/reference, never shipped unrepainted (copyright, consistency, community). ADR 0002 changes
from "all art is code" to "all art is processed by code".

**Vertical slice — "Gate to Nave":** the Gravenhold gate vista of the Crimson Cathedral under the blood moon; the
Cathedral nave as a great hall (16+ cells, 6 u vault, rose window); the `blood_cultist` reworked (4 ranks, idle /
attack / hit / death, severed arm, decapitation); the lantern + longsword view model; the battle hero panel. Pass =
the v3 metrics in §8.1 measured by `opus/measure.py` and `opus/bands.py`, a 160×90 thumbnail/notan review against
`opus/hero-value-plans.png`, and the existing gates (typecheck, test, build, art:check, budget).

---

## 1. Method and caveats

* **Value** = CIE L\* (0 black … 100 white), computed from sRGB. Bands for notans: < 10, 10–20, 20–35, 35–55, > 55.
  Our palette for orientation: `stone[0]` L\* 1, `stone[2]` 6, `night[1]` 5, `night[2]` 10, `night[3]` 17,
  `night[4]` 24, `night[5]` 32, `bone[5]` 77, `gold[6]` 85, `night[9]` 84.
* **Stage only**: ref-01 and Mournfall frames are cropped to their play area (HUD bars removed); our frames to
  y 16–290 of 640×360 (battle) or y 23–302 (rooms; the prompt panel is in, which flatters us).
* **Effective palette** `k`: smallest median-cut palette that reproduces the image with mean ΔE < 4. Meaningful for
  clean images; inflated by JPEG/AI noise (ref-03/04/11 hit the cap).
* **Pixel grid**: autocorrelation of the edge signal in 192-px tiles; we report the period, the share of tiles that
  agree (± 0.5 px) and the peak prominence. Control: our ×2 frame → period 2.0, agreement 1.00, prominence 0.88.
  Refs 02/05/07/10/12 are small JPEG reposts (387–414 px wide): their only periodicity is the JPEG 8-px block, so
  their grid is *inconclusive*.
* **Detail clustering**: share of the total edge energy held by the busiest 25 % of 16×16 tiles, and the share of
  near-flat tiles. Caveat: black voids count as "calm", which flatters our frames.

### 1.1 Measurements

| Image | median L\* | % < L\* 10 | % < L\* 25 | p95 L\* | top / bottom | k (ΔE < 4) | busiest-25 % share | calm tiles | grid (period · agree · prominence) |
|---|---|---|---|---|---|---|---|---|---|
| ref-01 Mournfall still (stage) | 14 | 20 | 94 | 29 | 1.10 | 8 | 0.55 | 0.01 | 3.0 · 1.00 · 0.45 (sprite crop) |
| ref-02 forest path | 15 | 42 | 67 | 41 | 0.70 | 48 | 0.43 | 0.06 | inconclusive |
| ref-03 classic crawler | 29 | 23 | 45 | 67 | 1.03 | 256* | 0.38 | 0.01 | 3.5 · 0.56 · 0.21 |
| ref-04 Shadowglass | 31 | 25 | 40 | 90 | 1.31 | 256* | 0.52 | 0.11 | **4.8 · 0.88 · 0.54** (true grid) |
| ref-05 snow canyon | 21 | 35 | 54 | 74 | 0.14 | 16 | 0.46 | 0.11 | inconclusive |
| ref-06 red-sky castle | 24 | 27 | 55 | 52 | 1.79 | 32 | 0.63 | 0.18 | 10.2 · **0.05** · 0.05 (mixed) |
| ref-07 crimson field | 27 | 13 | 42 | 52 | 1.03 | 128 | 0.41 | 0.08 | inconclusive |
| ref-08 hooded figure | 40 | 25 | 40 | 96 | 1.95 | 96 | 0.55 | 0.16 | 4.0 · 0.51 · 0.10 (mixed) |
| ref-09 street + spire | 16 | 45 | 58 | 65 | 1.52 | 128 | 0.62 | 0.23 | 6.0 · **0.08** · 0.07 (mixed) |
| ref-10 colossal tree | 45 | 2 | 21 | 85 | 1.32 | 48 | 0.46 | 0.03 | painterly, no grid |
| ref-11 wizard hall | 10 | 50 | 81 | 46 | 0.74 | 192* | 0.54 | 0.10 | 2.1 · 0.86 · 0.12 (soft ×2) |
| ref-12 campfire knight | 27 | 8 | 46 | 71 | 1.44 | 128 | 0.40 | 0.02 | inconclusive |
| ref-13 graveyard hunter | 24 | 12 | 51 | 80 | 2.21 | 16 | 0.66 | 0.27 | 3.3 · 0.68 · 0.08 (weak) |
| ref-14 drowned ruins | 18 | 4 | 59 | 50 | 1.30 | 12 | 0.54 | 0.19 | 3.65 · 0.86 · 0.25 |
| Mournfall video, 7 frames | 13–16 | 10–16 | 91–95 | 25–32 | 1.12–1.20 | 8–12 | **0.70–0.81** | 0.21–0.36 | sprites ≈ 2.9 px at 1080p |
| **ours**, 6 battle frames | **3–10** | **57–85** | 80–96 | 23–53 | **0.30–1.03** | 8–24 | 0.60–0.73 | 0.08–0.24 | 1 (native) |
| **ours**, 3 room frames (panel in) | 6–10 | 45–63 | 83–92 | 37–51 | 0.65–0.88 | 12–24 | 0.55–0.65 | 0.03–0.20 | 1 (native) |

\* noise-bound. Our ramp usage on the battle stage (exact, palette-indexed): `stone` 49 %, `night` 38–42 %, `bone`
2–4 %, `blood` 1–4 %, `rust` 2–3 %; top steps `stone[0]` 21 %, `night[1]` 15–23 %, `stone[1]` 13–16 %, `night[0]`
13 %. Near-black (L\* < 4): ours 48–50 % of the battle stage, references 0–36 % (median ≈ 13), Mournfall 1 %.
Isolated single pixels (Bayer speckle) in surfaces darker than L\* 15: 2.2–3.8 %. Every frame shows 73–93
distinct colours, i.e. nearly the whole 92-colour palette (UI overlays add a few off-palette pixels).

**Hue shift of the references** (12-colour median cut, sorted by L\*): ref-05 runs h 300° (violet) at L\* 2 → 285°
at L\* 16 → 253° (cyan-blue) at L\* 68, chroma rising 9 → 32 with the light; ref-14 h 245° → 215°, chroma 6 → 17;
ref-12 neutral-violet darks → red mids (h 14–29°) → yellow lights (h 72°); ref-09 violet-magenta darks
(h 290–324°) → yellow-green lights (h 66–81°); ref-07 everything in h 7–46°, darker = redder. Mournfall's world is
achromatic (C\* 2–6, h 250–330°): the sprites own all the colour.

---

## 2. Q1 — Deconstructing the look

### 2.1 Image by image

| Ref | What it really is | Value plan | Palette and light | Composition (horizon · frame · focal · scale) | What we take |
|---|---|---|---|---|---|
| 01 | Mournfall still. World, sprites and gun on one ~3-px grid at 1914 px (≈ 640×360 internal), HUD at full resolution; the HUD differs from the video's, so probably a later build or a mock-up | One flat charcoal band (65 % in L\* 10–20) under a flat sky; sprites and gun are the only mids | Achromatic violet-grey world; crimson-magenta robes, bone, green eye glints, one green ghost-fire | Horizon ≈ 51 %; brazier on the vanishing point, skeleton on the left third, gun bottom-right; no frame | Figure/ground by fidelity and saturation; the focal emissive on the axis; chunky enemy design |
| 02 | AI "pixel style" landscape (small repost) | Dark tree walls both sides (42 % < L\* 10), mid path, light moon + snow peaks | Teal-green shadow, rust trunks, warm lantern pool vs cold moon; moon-lit cloud rims | Vertical; trees as a V-shaped repoussoir; the S-path leads to a tiny figure with a lantern on the lower third; moon + peak at the vanishing point | Two lights at the two ends of the depth axis; the tiny figure as scale; a path as a leading line |
| 03 | Classic crawler, coarse grid (~3.5 px), noisy textures | Mid-heavy, little dark | Saturated greens/teals, bright brass lantern | VP 56 %, symmetric corridor, barred window at the VP; huge lantern and dagger view models; ornate frame | The frame as a window; view models big and chunky. Not its noise or saturation |
| 04 | Project Shadowglass key art: real-time 3D with pixel stabilisation ([80.lv](https://80.lv/articles/interview-how-project-shadowglass-creates-its-impossible-fully-3d-pixel-art-look)); the only reference on a clean uniform grid (4.8 px → ~400×225) | Dark canopy frame (25 % < L\* 10) round a bright sky (27 % > L\* 55) | Daylight, pink clouds, aerial perspective lightens and blues the castle | Horizon 53 %; trees frame top and sides; castle on the right third; path leads in | Repoussoir canopy; aerial perspective done properly. Not daylight |
| 05 | Pixel landscape (small repost) | Inverted: dark maroon sky, bright snow ground (top/bottom 0.14) | One blue ramp (violet darks → cyan lights) + a brown horse: the only warm | V-shaped canyon funnels to a rider at the vanishing point; horse ears = first-person anchor | The monochrome ramp + one complementary accent; a view-model "anchor" can be tiny |
| 06 | AI pixel style (fake signature; mixed pixel sizes, grid agreement 0.05) | Castle as the dark-mid mass against the brightest band (sky) — backlit | Cold slate stone vs hot coral sky; a small red glow in the portcullis | Low horizon (~69 %); castle centred, cut against the light; ruined base and rocks lead in | Backlit silhouette; a red accent in the gate = our "sacred red" budget |
| 07 | Pixel/AI hybrid, vertical | Mid-heavy, low darks | Monochrome red-orange, one cyan blade | Horizon ~58 %; blossom trees arch over a pagoda on the left third; the blade bisects the frame toward it | Complementary accent on the view model; the weapon as a leading line |
| 08 | AI pixel style (mixed sizes) | Inverted: bright mint fog (37 % > L\* 55), dark figure and tree frame | Fog-desaturated planes, pink and ochre leaves | Figure on the centre-left, back to us; trees as repoussoir; birds for scale | Atmospheric perspective toward a *light* fog; silhouette read in 2–3 low-contrast darks |
| 09 | AI pixel style (mixed sizes), vertical | Dark street walls (45 % < L\* 10), mid sunlit hill, violet sky | Violet shadows → yellow-green lights; a torch top-left | Street canyon to a cathedral on a forested hill; the sword runs to the spire | Our village: dark street frame, the cathedral as the far lit thing |
| 10 | Painterly (not pixel) | Bright (2 % < L\* 10) | Teal shadow vs gold rays | Low camera, Rückenfigur on a cliff, a colossal glowing tree, radial god rays | Impossible scale + a figure from behind; god-ray fans |
| 11 | AI pixel style, soft ×2 | Dark hall (50 % < L\* 10), mid figure, fireball brightest | Indigo/violet dark, warm candles; the fireball lights the face warm, the robe stays cold | Enemy fills 85 % of the height; the blade crosses the bottom | The fight at rank 1: the enemy as the subject, its own emissive as key light |
| 12 | Painterly pixel style | Mid-dominant, warm | Analogous mauve/rust/orange; moon and fire; the knight cooled | Huge moon as the scale cue, campfire lower right, figure from behind | Our rest room: two warm lights, one cool figure |
| 13 | AI pixel style (weak grid) | 3 planes: dark near tomb and tree, mid figure and graves, flat far cathedral silhouette, lightest sky | Near-neutral, small red mushrooms as accent | Horizon ~60 %; hunter from behind on the right third; spire on the vanishing point | The far cathedral as a single flat fog value (matte); Gravenhold's graveyard |
| 14 | AI pixel style on a fairly regular grid (3.65 px) | Mid-dark teal, almost no black (4 % < L\* 10), lit fog behind | One teal ramp (k = 12), one red berry | Waterline at 50 %, mirrored arches; vines hang as a top repoussoir; figure half-submerged | **The Drowned Abbey**: reflections, a light fog behind, a single red |
| MF video | Mournfall gameplay | Charcoal world (≈ 73 % in L\* 10–20) under a flat sky | Grey world; crimson, pink-red, teal, bone sprites; green ghost-fires; painted brass/bone guns | Horizon ≈ 52 %; braziers and gates on axis; crowds; ritual carpet as a gold leading line | See §3 |

### 2.2 What makes them work (cross-cutting, with the evidence)

1. **Value plan first, detail second.** Squint any reference and 3–4 masses remain (notan bands: refs spread over
   4–5 bands, typically 10–45 % in each of two or three). Detail never breaks a mass: inside the dark tree wall of
   ref-02 everything stays in 2 bands. Ours: 57–85 % in one band, the darkest (`opus/ours-notan.png`).
2. **The dark is a colour.** Reference darks sit at L\* 5–15 with hue (indigo, teal, maroon) and chroma 1–9; pure
   black is an accent (outlines, a doorway). Our darks are `stone[0–1]`/`night[0–1]` (L\* 1–5).
3. **Light from the far end or from above.** The far plane is lit (sky, backlit fog, an opening) and silhouettes are
   dark-on-light at distance, light-on-dark near (Gurney's atmospheric value shift; Slynyrd: "the closest plane is
   the most saturated with strongest contrast between light and shadow"
   — [Pixelblog 62](https://www.slynyrd.com/blog/2026/5/27/pixelblog-62-landscape-backgrounds)). Even the dungeon
   reference (ref-11) puts candles and a fireplace in the background.
4. **Two lights at the two ends of the depth axis.** A cold key far/high (moon, sky, fog) against a warm local light
   near (lantern, campfire, torch, fireball): refs 02, 09, 11, 12, 13 and Mournfall (green fire far, warm brass
   gun near). v2 #2 has this; our frames lose the far half.
5. **Framing.** Edge columns are darker than the centre in 12 of 15 refs (edge/centre 0.34–0.77); arches, trees,
   pillars and hanging vines bracket the view (repoussoir). We already have dark edges (0.41–0.59) — but our centre
   is dark too.
6. **One hue family + one accent.** See §0, point 3. Effective palettes of the strongest pieces are tiny: ref-14 12,
   ref-13 16, ref-05 16, ref-06 32, Mournfall 8–12 (k at ΔE < 4); Slynyrd builds deep landscapes with 16 colours.
7. **Scale through a known small thing.** A lantern-bearer (02), a rider (05), a figure from behind (10, 12, 13), a
   carpet, crowds (Mournfall). Big things need a small thing next to them.
8. **Detail where the eye rests.** In first person the eye rests on the centre and on the hands. Mournfall puts its
   highest fidelity on the gun (constant, warm, ornate) and the enemies; the world is calm. ref-03 and ref-07 give
   the view model a quarter of the frame.
9. **Silhouette economy.** Mournfall's seraph = wings + thorn halo + beak skull + teal flame tail; the brute = white
   pauldrons on a black body; the demon = horns + bat wings. Proportions are heroic-cartoon (head ≈ 1/5–1/6 of the
   height), so heads, hands and weapons read at 40–60 px.

### 2.3 True pixel art vs painterly / AI "pixel style" — which we target

* **Measured.** Only ref-04 (real-time 3D with a pixel-stable pipeline) sits on a clean uniform grid (period 4.8,
  88 % agreement, prominence 0.54); ref-14 is close (3.65, 86 %, 0.25); ref-01 sprites are on a 3-px grid. Refs 06,
  08, 09, 13 have mixed pixel sizes (agreement 0.05–0.68, prominence < 0.11): they are painted images with a pixel
  *texture*. Refs 02/05/07/10/12 are too small and compressed to tell; ref-10 is plainly painterly.
* **What the AI pixel style really contributes** is painting: value plans, atmospheric perspective, backlight, soft
  fog, scale. Its pixel texture (blocks of different sizes, no clusters, no outlines) is a side effect.
* **For us:** keep **true pixel art** — one pixel size, palette-locked, 1:1 with the UI (ADR 0025), clean clusters,
  ordered dither only where v2 #13 allows. Mixed pixel sizes would break `art:check`, the relight tables and the
  font grid, and would look cheap next to real pixel art. Take the *painting* from the AI images, not the texture:
  **"paint big, pixel small"** — design every view as a value painting (big masses, lit far plane, one accent),
  then execute it in clean pixel clusters.
* **Resolution is not our problem.** Reference grids sit at 254–640 px wide (ref-08 ≈ 254, ref-14 ≈ 280,
  ref-04 ≈ 400, ref-01 ≈ 640). Our 640×360 is as fine as the finest of them. Keep it.

---

## 3. Q2 — Mournfall, reverse-engineered (art angle)

**What it is.** A browser game: the dev's post (day 2, built with the Astra model) links a `chatgpt.site` page
([x.com/dottermon](https://x.com/dottermon/status/2096736581960802540)). Real 3D, free mouse-look and movement, which
engine/library is the technical report's question.

**How it is probably built, layer by layer:**

| Layer | Evidence | Likely method |
|---|---|---|
| World | Box geometry, crenellations, cones for roofs; dark stone textures point-sampled (floor texels roughly 13 px at 1080p, 3 tiles measured), almost no lighting variation, fog, flat dark sky, a flat moon disc, stars; white seam lines on the floor | Low-poly geometry with tiled low-res textures, ambient-dominated lighting |
| Enemies | Detailed pixel-art billboards (≈ 2.9 px per art pixel at 1080p), saturated, ink outlines, light baked from the top-left, *not* relit by the scene; heroic-cartoon proportions; Diablo/Darkest-Dungeon-flavoured undead, demons, seraphs | Generated images with a pixel-art prompt, background removed, downscaled; a few frames per pose |
| Guns, hands | Smooth high-resolution shading, specular brass and bone, leather glove; no pixel clusters (in ref-01 downsampled onto the 3-px grid) | Painted/generated images in screen space |
| FX | Green flame sprites with a big blocky glow disc, crisp green vector rings on the floor, red pixel gore piles, diamond XP gems | Sprites + vector decals |
| HUD | Trajan-style serif + condensed sans, thin gold rules on near-black bars, one red "madness" orb (video); ref-01 shows a far more ornate painted HUD (flask in red glass, purple orb, framed skill icons) | DOM/vector UI over the canvas |

**Why the mixed fidelity works:** every layer has its own job and its own frequency, so they never compete. World =
low frequency, achromatic, dark-mid (ground). Enemies = mid-frequency pixel art, saturated (figures). Gun = highest
fidelity, warm, always present (the self). HUD = crisp vector (clearly not diegetic). The eye sorts them at once.

**Why it does not fully work:** the world is unlit (no pools, no shadows, no AO), so the sprites look pasted on —
no contact shadows, no shared light, no rim from the green fires; sprite pixel sizes differ between enemy types;
the painted gun is a different medium from the pixel enemies; floor seams; and the designs are generic
"AI-dark-fantasy" (anyone can prompt the same skeleton). It looks like a promising day-2 prototype, not a style.

**Borrow:** the fidelity hierarchy (calm world, rich figures, richest view model); chunky iconic silhouettes; the
emissive on the axis (ghost-fire on the vanishing point); a ritual carpet as the leading line; the restrained HUD
palette (near-black, a hairline of gold, one glass orb of colour).
**Avoid:** unlit stickers; mixed pixel grids; a painterly view model in a pixel world (it breaks ADR 0025's one
pixel size); a flat world; generic prompt-designs.

---

## 4. Q3 — Gap analysis (ranked)

| # | Gap | Evidence | Cause in our code / rules | Fix (rule) | Cost |
|---|---|---|---|---|---|
| 1 | **Crushed values** | battle stage 57–85 % < L\* 10 (≈ 80 typical), `stone[0]` 21 %, median L\* 3–10 (refs ≈ 24, Mournfall 15), p95 23–53 | `sceneLook()` ambient × 0.68/0.72 (`src/render/scenes/fp/common.ts`); v2 #1 "≥ 60 % in the darkest 3 steps" (= L\* 1–10); fog void `night[1]` | v3 #1: median 12–22, ≤ 40 % < L\* 10, ≤ 15 % < L\* 4, `stone[0]` ≤ 5 %; darkest environment step `night[2]` | Low: ambient, fog colours, relight sink floor |
| 2 | **No lit far plane, no light from above** | top/bottom 0.54–0.57 in the Ossuary fights (0.30–1.03 over six) vs 1.03–2.21 in 12 of 15 refs; room ends fogged 88 % at 7.9 cells | `placeFog` start 2.6 / end 7.9 / max 0.88, colour `night[2]` (Cathedral `violet[1]`) (`rooms-atlas.ts`); black ceilings; the light lives in floor pools only | v3 #2/#3: every view has a far light in the central third; fog lightens toward it (backlit haze); a cold high light per room | Low–medium (R6) |
| 3 | **Small boxes, no sky** | rooms 7 rows × 7–10 columns, one `wallHeight` 1.6–2.85 per map; ceiling 0 = `fog.voidColor`; horizon fixed at 172 / 186 | `FpMap` has one wall height (`core/map.ts`), no sky pass, no matte; room generator is a corridor box | R1–R4, R9 + hero room templates (§5) | Medium |
| 4 | **Texture without architecture** | the same brick on every wall; few piers, ribs, arches; 2–4 % isolated Bayer pixels in darks (speckle) | three wall materials repeated (`rooms-atlas.ts` legend); dithered light bands in the dark | v3 #5: big structural shapes per view; no dither below L\* 10; texture noise ≤ 1 step in shadow | Medium (env art) |
| 5 | **Figures evenly lit, thin** | rank-1 skeleton reads as bone-tan cut-out; ranks 3–4 read as lines; boss limbs are capsules (`shot-bone-warden`) | actor light floor ≈ 50 % (`AMBIENT_ACTOR_FLOOR`); v2 #9 7.5 heads; 2-D capsule rigs | v3 #7/#8: 6–6.5 heads, signature shape, terminator + rim from the room's key; volume proxies (§6) | High |
| 6 | **View models flat** | coat sleeve and pistol = large tubes in 2–3 tones; little ornament | `viewmodels/` parts drawn as solids | v3 #9: the view model is the most detailed object, ≥ 6 value steps, engraved/stitched | Medium |
| 7 | **HUD over the focal** | room prompt covers the vanishing point in all three room shots; red bars and bright text out-contrast the scene | prompt panel centred at the top (`ROOM_HORIZON` was lowered to work round it) | v3 #11: keep x 200–440 × y 40–230 clear in rooms; side panel or bottom card | Low (UI) |
| 8 | **Biomes look alike** | all three rooms blue-grey (`night` + `stone` ≈ 80 %); the Abbey has no water; the Cathedral shows no vault | one cold grade for every biome; no water surface in the renderer | v3 #4 per-biome hue key; R5 water | Medium |
| 9 | **Gore reads as noise** | spray of single red pixels across the frame (`final-gore`) | droplet size 1 px | v3 #10: 2–4 px clusters, streaks along motion | Low |
| 10 | **Originality risks** | hero portrait in a tricorn; capirote zealot | Bloodborne hunter / Blasphemous Nazarene silhouettes | §7 | Low |

What we already do better than the references: true pixel art on one grid, palette discipline, a real light model
(stepped, material-preserving relight, shadows), gore that runs down walls, a cohesive UI. The problem is not craft;
it is the picture plan.

---

## 5. Q4 — Great places

### 5.1 How grandeur works in a first-person pixel frame

* **Distance makes height.** A thing of height h at distance d covers `FP_FOCAL · h / d` px. With our eye at 0.5 u
  a 6-u vault shows 118 px above the horizon at 16 cells, 79 px at 24: a long nave *shows* its height; a short one
  cuts it off. Grand rooms are long rooms.
* **Repetition makes distance.** Arches, piers, columns, pews shrinking toward the vanishing point (Piranesi's
  [Carceri](https://en.wikipedia.org/wiki/Carceri_d'invenzione), a cistern colonnade). A grid raycaster is at its best
  with repeated cells.
* **Compression → release.** Enter through something low and dark (a 1.25-u tunnel, a door), then open into the
  tall lit space. The near frame doubles as repoussoir.
* **Look up.** A pitched gaze (horizon low on screen) is what makes ceilings, skies and spires read.
* **A known small thing.** A candle, a kneeling cultist, a pew, a tiny figure on the road.
* **A colossal thing.** A 6–10-u statue is one tall billboard — no renderer change: a weeping saint in the apse,
  a drowned saint whose head and hands break the water, a bone colossus in the rotunda. Against a 0.85-u human it
  reads as the scale of the place.
* **The sublime is architectural** in Bloodborne and the Souls games: decay "in high relief against grand spaces"
  ([Kill Screen](https://www.killscreen.com/understanding-sublime-architecture-bloodborne/)).
* **A far glow is enough** in a pared-down world (Lunacid: "a mysterious glow off in the distance … is suddenly the
  most fascinating thing in the world" — [PC Gamer](https://www.pcgamer.com/lunacid-brings-fromsoftwares-original-rpg-series-into-the-21st-century/)).

### 5.2 What the renderer must be able to do

| Id | Capability | What it gives | Fit / cost (art view; the technical report sizes it) |
|---|---|---|---|
| R1 | **Sky panorama** where a ray finds no ceiling / above lower walls: cylindrical, indexed by ray angle, drawn first; moon disc, clouds lit on the moon side | Exteriors, open cloisters, oculi, broken roofs | Cheap; the void ceiling already exists ([raycaster sky](https://wynnliam.github.io/raycaster/news/tutorial/2019/04/09/raycaster-part-03.html)) |
| R2 | **Matte layers**: 1–3 painted far set pieces (city, cathedral on its hill, mountains, flooded nave beyond a grille) at fixed far distances with parallax on cell steps | Vistas through windows, doors, broken walls | Cheap; `env/causeway.ts` already paints a 4-plane vista |
| R3 | **Per-cell wall heights** (and raised/sunk floors) | Drums, apses, clerestories, low tunnels into tall halls, ruins | Medium: rays continue past low walls ([permadi](https://permadi.com/tutorial/raycast/rayc14.html)); map format change |
| R4 | **Per-view gaze pitch** (y-shear exists via `horizon`) | Naves, rose windows, oculi, spires | Exploration only: in fights the rank-1 feet must stay above the deck (y 290) |
| R5 | **Reflective floors** (water, wet marble, blood font): mirror the column's wall slice and sky below its base line, 1–2 steps darker, row ripples | The Drowned Abbey's signature; the Cathedral's blood font | Cheap in a column renderer |
| R6 | **Directional, backlit fog**: fog colour from dark to a lit haze by angle to the room's far key light and by height; geometric falloff | Depth by value; lit far planes | Cheap; replaces the flat `night[2]` fog |
| R7 | **God-ray fans** from high windows / oculi (exist as `lightShaft` sprites) | Cathedral and rotunda shafts | Exists; needs fan layouts |
| R8 | **Palette cycling** for water, glass shimmer, fire, blood channels | Motion in stills at no frame cost ([Ferrari, GDC](https://www.gdcvault.com/play/1023586/8-Bit-8-Bitish-Graphics(GDC)) | Cheap; our frame is palette-indexed at the end |
| R9 | **Long hero maps** (16–24 cells deep) with a fog start ≥ 6 cells | Height through distance | Content work |
| R10 | **Composed still**: the fight camera does not move, so render the static environment once at high quality (more light bands, AO, soft shadows) and cache it | Quality where the player stares longest | Cheap; ADR 0025 already lists "cache the static light pass" |

### 5.3 Hero compositions — the catalogue

Value plans of six of them (our own block-ins, 160×90 × 3): `docs/explore/art-v3/opus/hero-value-plans.png`
(script `opus/value_plans.py`).

**The Ossuary — catacombs of bone** (key: ivory bone and tallow against indigo; accent: teal ghost-light)

| View | What you see on entering | Horizon · frame · focal · scale · backdrop | Renderer | Reach |
|---|---|---|---|---|
| **O1 Charnel rotunda** | From a low tunnel into a drum of stacked skulls rising into the dark; a moon shaft from an oculus far above falls on a reliquary bone-tree ringed by candles | Gaze up (horizon ≈ y 230); tunnel arch as the near frame (ink + cold rim); the oculus and shaft are the brightest; candles and a kneeling acolyte for scale; sky through the oculus | R1, R3, R4, R7 | Raycaster+ |
| **O2 Gallery of loculi** | A straight 20-cell catacomb of repeating arches, loculi shelves with shrouded dead, candle niches on alternating bays, a red-lit gate at the far end in backlit haze | Horizon 172–186; first arch darkest; red gate at the vanishing point; the arch rhythm is the scale | R6, R9 | **Today** (+ fog change) |
| **O3 Bone pit** | From a ledge, the Bone Warden's pit below: bone piles, chains, a giant skeleton | Gaze down; ledge lip as the frame | Sunk floors seen from above | Needs sectors / 3D |

**The Crimson Cathedral — blood cult** (key: crimson glass and violet shadow; accent: one cold moon shaft)

| View | What you see on entering | Horizon · frame · focal · scale · backdrop | Renderer | Reach |
|---|---|---|---|---|
| **C1 The nave** | From the west door: a 3-cell nave 16–20 cells deep, piers every 2 cells, red lancets on both sides, rib vault at 6 u, at the end the altar under a huge rose window; a red runner to the altar | Gaze up (horizon ≈ y 230); near piers as repoussoir; rose window = brightest shape; pews and a kneeling cultist for scale | R4, R6, R7, R9 (tall walls work today with one map height) | **Near today** |
| **C2 Chapter of the blood font** | An octagonal chapter house, a fan vault, the font in the middle mirroring the rose window; the Vicar beyond it | Horizon 172; font reflection as the focal | R3, R5 | Raycaster+ |
| **C3 Bell tower stair** | Looking up a square shaft of stairs and bells to a patch of blood-moon sky | Steep pitch | Sky + tall shaft (R1, R3, R4) | Raycaster+ (no stairs geometry; stairs as wall textures) |

**The Drowned Abbey — tide-sunk cloister** (key: verdigris teal and pearl; accent: one red votive lamp)

| View | What you see on entering | Horizon · frame · focal · scale · backdrop | Renderer | Reach |
|---|---|---|---|---|
| **A1 Flooded cloister** | A cloister walk; the garth is black water mirroring the arcades and the moon; vines hang from the broken vault; a drowned monk wades across | Horizon at the waterline (≈ 50 %); near piers + vines as frame; moon and its reflection; the monk for scale; lit teal sky | R1, R5, R6, R8 | Raycaster+ |
| **A2 Sunken nave** | Half-submerged pews, water 0.3 u deep, shafts through a broken roof into the water, a colossal drowned saint whose head and hands break the surface behind the altar, the Abbess before it with her red lamp | Horizon 172; shafts as the light; the red lamp the only warm-red | R1, R5, R7 (sprites cut at the waterline) | Raycaster+ |
| **A3 Cistern colonnade** | A forest of columns in water receding in a grid, the hero's lantern the only warm light, the eel's coil breaking the surface | Horizon 50 %; columns fade toward a lit haze; lantern low-left | R5, R6, R8, R9 | **Near today** (columns are cells) |

**Gravenhold and exteriors** (key: violet night and blood moon; accent: gold windows)

| View | What you see | Horizon · frame · focal · scale · backdrop | Renderer | Reach |
|---|---|---|---|---|
| **V1 Gate road** | The causeway to the Gravedigger's Gate; the Crimson Cathedral on its hill cut against the blood moon; houses framing; fog band at the hill foot | Horizon ≈ 60–65 %; houses as repoussoir; moon + cathedral the focal; a tiny figure on the road | R1, R2 (+ near street raycast) | Near today (`env/causeway.ts` exists) |
| **V2 Graveyard below the cathedral** | Tombstones and yews near, mid fog band, the cathedral silhouette as one flat fog value, sky lightest (ref-13 plan) | Horizon 60 %; tombstones as frame | R1, R2 | Raycaster+ |
| **V3 Title: the cathedral on its crag** | A backlit silhouette against a cloud-torn blood-moon sky, a red glow at the doors (ref-06 plan, not ref-06's style) | Low horizon; the crag as the base | Painted matte (2-D) | Today (title is 2-D) |

### 5.4 Which path

| Path | Grand spaces it reaches | Cost and risk | Fit |
|---|---|---|---|
| **Raycaster+ (R1–R10)** | O1, O2, C1, C2, C3, A1–A3, V1–V3: everything above except pits seen from above | Weeks, incremental, each R testable alone; keeps the relight, dither, palette clamp and 1:1 billboards | Best: sim untouched, 640×360 stage, Preact HUD, static fight camera |
| Build-style sectors / portals ([Sanglard](https://fabiensanglard.net/duke3d/build_engine_internals.php)) | + slopes, sunk floors, non-grid walls | Rewrite of the map format, generator and renderer core | Only if exploration becomes free-roaming |
| Real 3D (WebGL), low-res target + palette LUT | Everything incl. room-over-room | Largest: every environment becomes models; per-pixel relight/dither move to shaders; low-res 3D shimmers in motion ([tesseractc.at](https://tesseractc.at/shadowglass)) and needs stabilisation work ([Shadowglass](https://80.lv/articles/interview-how-project-shadowglass-creates-its-impossible-fully-3d-pixel-art-look)) | Not now |
| Pre-composed views (Eye of the Beholder: "the game computes no perspective" — [codex](https://codex.dungeoneye.net/eob2/view)) | Any single view, perfectly composed | No free turning between authored views | As a *mode*: boss arenas and vistas could be hand-composed stills |

**Recommendation:** raycaster+, in the order R6 → R1 → R2 → R4 → R9 (the first slice) → R5/R8 (Abbey) → R3 (Ossuary
rotunda, Cathedral chapter). Rough cost (art-side estimate; the technical report sizes it): R1, R2, R6, R8, R10
1–2 agent-days each, R4 and R7 under a day (they exist), R5 2–3 days, R3 4–6 days (map format, generator, ray
continuation, tests), R9 2–4 days of content per hero template — about 3–4 agent-weeks for the capabilities. Frame
cost: sky, matte, fog and cycling are per-pixel lookups; R3 lengthens rays and R5 re-reads wall columns, the two to
watch against today's 10–12 ms composed fight frame (ADR 0025) and the 15 fps compose budget; the fight's static
camera lets R10 pay for them once. Treat every room type as a *composition template*: the entry camera, horizon, near frame,
focal light and far plane are authored; the generator varies what lies between.

---

## 6. Q5 — The asset pipeline, from the art side

| Option | Quality ceiling | Consistency | Agents can make / review | Animation (4 ranks × idle/attack/hit/death, wounds, severed limbs, gibs) | Originality / licence | Effort |
|---|---|---|---|---|---|---|
| Runtime procedural (today) | Medium: capsules and polygons read as toys at rank 1 (`shot-bone-warden`) | High | Yes / yes | Excellent (rigs, severing) | Clean | High per asset; boot cost (ADR 0025 loading screen) |
| Procedural, baked at build time | Same, plus hand overrides on the baked PNGs | High | Yes / yes (PNG diffs) | Same | Clean | Medium |
| Hand-authored pixel art (Aseprite in repo) | Highest with a skilled artist | Artist-dependent | Review yes; make only small things (sprite DSL) | Very costly at 4 ranks × states × wound variants | Clean | Needs a human artist |
| AI generation + cleanup (grid snap, palette, outline, fix) | High for stills | Weak across ranks, states, angles | Via APIs (e.g. [Retro Diffusion](https://retrodiffusion.ai/learn-more) claims a true 1× grid and palette lock) / by eye | Weak (frames drift) | No copyright in purely AI output ([USCO](https://blogs.loc.gov/copyright/2025/05/a-i-art-and-copyright-the-human-element-that-makes-all-the-difference/)); Steam disclosure ([summary](https://9to5ai.tech/steam-ai-generated-games-policy-valve-microsoft-epic)); pixel artists' hostility (Kirokaze's page: "NO AI") | Low per image, high cleanup |
| 3D → pixel sprites ([Dead Cells](https://www.gamedeveloper.com/production/art-design-deep-dive-using-a-3d-pipeline-for-2d-animation-in-i-dead-cells-i-)) | Medium-high | High | Meshes in code / scripted Blender; review by PNG | Excellent (skeletal; hide parts to sever); native per rank | Clean | Medium; flicker cleanup (Dead Cells never solved it); auto-sprites can read blurry ([Prodeus thread](https://steamcommunity.com/app/964800/discussions/0/3371531430943794364/?ctp=2)) |

**Recommendation (art):**

* **Environments**: keep procedural textures (tiling, variants, wear, gore decals, relight) but bake them at build
  time; author the *hero set pieces* (rose window, altar, bone tree, abbess statue, the gate) and the *mattes / sky*
  as palette-indexed sources. Every room template names its hero piece.
* **Enemies**: replace 2-D capsule rigs by **volume proxies**: SDF or low-poly primitives posed by the existing
  skeletons, rendered natively at each rank size into the palette with the room's lights (terminator and rim come
  free, ranks stay 1:1), outlined by `post.ts`, then dressed by the current procedural detail passes (cloth folds,
  rivets, wounds). Severing = not rendering a subtree (already the model). This keeps "art is code", gives volume
  and relit figures, and is something agents can build and review.
* **View models**: few, seen constantly: author them as the highest-detail assets (hand-placed clusters over a
  volume proxy), 6 light grades as today.
* **AI images**: allowed for concept exploration and reference boards only; anything that ships is repainted on our
  grid and palette.
* **ADRs**: 0002 ("all art is code" → "all art is processed by code; palette-indexed sources may live in the repo");
  0018 (build-time bake, source assets checked by `art:check`, frame metrics); 0025 (raycaster+ capabilities, hero
  composition templates); 0010 (frame metrics in verification).

---

## 7. Q6 — Originality

### 7.1 The signatures of the inspirations

| Source | Signature | Keep the principle | Do not copy |
|---|---|---|---|
| Darkest Dungeon | Flat woodcut/comic style, "pooling blacks", hard edges, empty eyes, a pinch of cute; side-view intimacy; manuscripts, Dürer, Mignola ([80.lv](https://80.lv/articles/red-hook-studios-talks-about-the-creation-of-darkest-dungeon), [Game Developer](https://www.gamedeveloper.com/audio/road-to-the-igf-red-hook-studios-i-darkest-dungeon-i-)) | Iconic simplification for readability; the torch as mood | The Mignola flat-black look, the torch bar UI |
| Bloodborne | Victorian gothic city, verticality, spires, fog, moon; architecture as the protagonist ([Kill Screen](https://www.killscreen.com/understanding-sublime-architecture-bloodborne/)) | The sublime: small figure, huge architecture | Tricorn + coat hunter, saw-cleaver, the Yharnam skyline |
| Blasphemous | Andalusian Catholic baroque; Goya, Murillo, Velázquez, Bacon; local folklore as the way to be original ([PCZ](https://www.pczone.co.uk/interview-blasphemous-2-art-director-enrique-cabeza/)) | Root the gothic in a specific culture | Capirote penitents, the thorned Penitent One |
| Barony | First-person real-time "3D pixel art", Nethack systems ([Giant Bomb](https://giantbomb.com/wiki/Games/Barony)) | Grid first-person can carry a roguelike | Bright cartoon dungeon textures |
| Eye of the Beholder | Framed, pre-composed depth rows; hands as UI | The view as a framed picture | — |
| Lunacid | PS1 King's Field: moonlit underworld, glows in the dark | The far glow as the reward | PS1 vertex jitter |
| Fear & Hunger | Limb-targeting, bleak, Berserk/Silent Hill ([interview](https://darkrpgs.home.blog/2019/03/08/interview-with-miro-haverinen-the-creator-of-the-dark-rpg-fear-hunger/)) | Bodies as the system | — |
| Mournfall | Grey world, saturated pixel undead, painted brass gun, gold HUD | The fidelity hierarchy | Generic prompt-designs |

A warning from the genre: The Last Faith's pixel art is praised and the game criticised for doing things "because
FromSoftware … did them first" ([PC Gamer](https://www.pcgamer.com/the-last-faith-review/)).

### 7.2 Our own hooks

* **Theme — "the body as an offering".** Our system is body parts; the gothic has a ready motif for it: the
  **ex-voto** (wax and silver limbs, eyes, hearts hung at shrines) and the **anatomical plate** (Vesalius-style
  engraving). Shrines are walls of wax limbs; the body diagram is an anatomical ex-voto plate; relic items are
  reliquary hands and eyes; severed enemy parts become offerings in the next shrine. Nobody in the reference set owns
  this.
* **Lighting signature — "warm near, cold far, light at both ends".** The hero carries the only warm light (the
  lantern/torch is the light meter); every hero view has one *cold, high, far* light (oculus, rose window, broken
  roof, moon). Near forms are warm-lit on indigo; far forms are dark silhouettes in a lit cold haze. As the light
  meter falls, the warm circle shrinks and the far cold light remains: the picture tells the resource.
* **Shape language per dungeon.** Ossuary: the *socket* (circles in courses — skulls, femur heads, oculus, candle
  rings). Cathedral: the *lancet* (verticals, pointed arches, rib fans, blades). Abbey: the *mandorla* — an arch
  and its reflection make a vesica, the Pearl's eye shape; horizontals of water. Village: the *gable and spire*
  against the moon. Our UI frame: reliquary tracery (the view as the centre panel of an altarpiece).
* **Palette signature — "indigo and tallow, crimson is sacred".** The world is cold indigo-slate (`night`), the
  only warm is tallow/candle (`gold`, `bone`), crimson is reserved for blood and the sacred (v2 #3 stays). Per
  dungeon one key: Ossuary ivory bone, Cathedral crimson glass + violet shadow, Abbey verdigris teal + pearl, village
  violet + blood moon.
* **Enemy signature shapes to own** (proposals): the zealot loses the capirote for a *bell-cage* hood (the Abbey's
  bells echo it); the hero portrait loses the tricorn for a *pilgrim's hood and lantern*; the Bone Warden becomes an
  *ossuary architecture* (a walking reliquary with a skull-course torso) rather than tube limbs.

---

## 8. Q7 — Proposal

### 8.1 Style rules v3 (deltas to v2, measurable)

Measured on the stage (HUD bands cropped) of a frame at light ≥ 76 unless stated; scripts in
`docs/explore/art-v3/opus/` (to be folded into `art:check`).

| v3 | Amends | Rule | Measure / pass |
|---|---|---|---|
| **#1 Value floor** | v2 #1 (replaces "≥ 60 % in the darkest 3 steps") | Darkness is coloured: the dungeon lives in `night[2–4]` (L\* 10–24), not in `stone[0–1]`. Ink is for outlines and true voids. | median L\* 12–22; ≤ 40 % of pixels < L\* 10; ≤ 15 % < L\* 4 (near-black; refs 0–36 %, median ≈ 13; ours 48–50 %); `stone[0]` ≤ 5 %; p95 ≥ 45 (12 of 14 refs pass). At light 26–50: median ≥ 8; at ≤ 25: the far light (#2) still present |
| **#2 Lit far plane** | v2 #5 | Every view has a far light (opening, window, sky, fire, glowing gate) in the central third (x 213–427, y 40–230); fog lightens toward it (backlit haze) and darkens elsewhere | the brightest non-emissive-FX 2 % region is in the central third; fog colour toward the key ≥ 2 steps lighter than the near walls' mean |
| **#3 Light from above or beyond** | v2 #2 | Hero views carry a cold high/far key (moon, oculus, rose window, broken roof) against the hero's warm near light | top third mean L\* ≥ 0.8 × bottom third in exteriors, naves, rotundas; ≥ 0.6 elsewhere |
| **#4 One key hue + one accent** | v2 #3, §3 | Per biome a key ramp family and one accent; the accent ≤ 5 % of the stage and on the focal; crimson ≤ 3 % outside gore | ramp shares (`ramps.py`): key family ≥ 60 % of chromatic pixels; ≤ 40 colours cover 95 % of the stage |
| **#5 Architecture before texture** | v2 #6, #13, #19 | Each view shows ≥ 2 structural big shapes (piers, arches, ribs, niches) in strong value against their ground; surface noise ≤ 1 step in shadow; no Bayer dither in surfaces darker than L\* 10 | isolated single pixels in L\* < 15 ≤ 1 % (today 2.2–3.8 %); notan of the view shows 3–5 bands each ≥ 3 % |
| **#6 Scale cue** | new | Every hero view pairs a known small thing (figure, candle, pew, door) with a structure ≥ 4 human heights (≥ 3.4 u) | checklist in the room template |
| **#7 Proportions** | v2 #9 | Enemies 6–6.5 heads (head = H / 6.25); shoulders 2.2 heads; hands and weapons +20 %; each enemy owns a signature shape ≥ 15 % of its silhouette (hood, wings, halo, crown, cleaver) | ink-fill test at 32 px tall: identity readable |
| **#8 Figures in the room's light** | v2 #12, §7 actor floor | Actors are lit by the room's key with a terminator (lit : shadow 50/50–70/30) and a ≥ 1 px rim toward the far light; the actor floor lifts only the shadow side; contact shadow always | ≥ 4 ramp steps between darkest shadow and brightest light on rank 1–2 actors |
| **#9 The view model is the richest object** | v2 #18 | ≥ 3 materials, ornament (engraving, stitching, rivets), ≥ 6 value steps, warm-lit by the hero's light with a cold rim; bounding box 8–15 % of the stage | review + value-step count |
| **#10 Gore in clusters** | v2 #15 | Droplets 2–4 px clusters with a streak along the motion; no lone 1-px red pixels except the leading glint | isolated `blood` pixels ≤ 10 % of blood pixels in a spray frame |
| **#11 HUD leaves the focal** | §4.1, §11 | In rooms nothing opaque in x 200–440 × y 40–230; HUD chroma and contrast below the focal's except alarms | layout test |
| **#12 Sky** | new (replaces §10's flat sky notes) | Sky = vertical ramp of 3–5 steps with Bayer transitions; the moon is the brightest disc (`night[9]` / `bone[7]`, blood moon `blood[6–7]` + `blood[2–3]` halo); clouds lit on the moon side; a fog band at the horizon lighter than the ground | review |
| **#13 Reflections** | new | Water and wet floors mirror walls/sky 1–2 steps darker, 1-px ripple offsets every 2–4 rows, palette-cycled | review |
| **#14 Pixel integrity** | v2, §4 | One pixel size, palette only, sprites native per rank. No AI or painted asset ships unless it is redrawn on our grid and palette | `art:check` palette 100 %; grid control = 1.00 agreement |

### 8.2 Resolution and renderer

* **Keep 640×360, 1:1 with the UI** (ADR 0025). Reference grids are 254–640 px wide; our density is not the gap.
* **Raycaster+** (§5.2), composition templates per room type, cached composed stills for fights.
* **Two framings**: battle keeps horizon 172 (feet above the deck); exploration hero views pitch per template
  (y 172–240).

### 8.3 Roadmap

| Step | What | Done when |
|---|---|---|
| 0 | **Vertical slice "Gate to Nave"** (below) | Acceptance criteria pass |
| 1 | Roll the value grade (v3 #1–#3) and the HUD rule (#11) to every existing room and fight | metrics pass on `final-*` regenerated shots |
| 2 | Composition templates for all room types × 3 dungeons (entry, frame, far light, hero piece) | each template has a value plan |
| 3 | Abbey: R5 water + R8 cycling + A1/A3 | the Abbey is recognisable in a 160×90 thumbnail |
| 4 | Ossuary: R3 heights + O1 rotunda; O2 gallery | idem |
| 5 | Enemy roster on volume proxies, dungeon by dungeon (bosses first: they are the frame-fillers) | v3 #7/#8 on every enemy |
| 6 | Village and title on R1/R2 (V1–V3) | idem |

### 8.4 The vertical slice — "Gate to Nave"

| Piece | Content | Acceptance criteria |
|---|---|---|
| **Vista** | V1: Gravenhold gate road, the Crimson Cathedral on its hill against the blood moon, houses framing, fog band, a tiny figure | v3 #1–#4, #6, #12; notan reads as the V1 value plan in `hero-value-plans.png`; moon is the brightest disc |
| **Great hall** | C1: the nave, 16–20 cells, 6-u vault, clerestory lancets, rose window, red runner, pews, kneeling cultist; gaze pitched up on entry, horizon 172 in the fight | v3 #1–#6, #11; at 160×90 a viewer names "a cathedral nave" in 5 s; frame ≤ the current composed-frame budget in headless Chrome |
| **Enemy** | `blood_cultist` on a volume proxy: 4 ranks × idle / attack / hit / death, severed arm, decapitation, gibs | v3 #7, #8, #10; ranks 1:1; ink-fill test at 32 px; side by side with the Mournfall crimson skeleton at rank 1 it reads as richer *and* lit by the room |
| **View model** | Lantern (off hand, the warm light) + longsword (main hand), idle / attack with smear | v3 #9; the lantern's light visibly drives the scene's warm pool |
| **HUD panel** | Battle hero panel: portrait, anatomical ex-voto body plate, HP / stress, in reliquary tracery | v3 #11; numbers legible at 1×; the panel's contrast stays below the focal's |
| **All** | Deterministic, 100 % palette, typecheck / test / build / art:check green | Metrics table of §1.1 regenerated for the slice, next to the references |

---

## 9. Q8 — How to keep researching

### 9.1 Study list (opened)

Craft:
* Slynyrd, Pixelblog 62 — landscape backgrounds, atmospheric perspective with ≤ 16 colours:
  https://www.slynyrd.com/blog/2026/5/27/pixelblog-62-landscape-backgrounds
* Slynyrd, Pixelblog 6 — light and shadow: https://www.slynyrd.com/blog/2018/6/15/pixelblog-6-light-and-shadow
* Saint11 (Pedro Medeiros), pixel art tutorials: https://saint11.art/blog/pixel-art-tutorials/
* James Gurney, atmospheric distance and value: http://gurneyjourney.blogspot.com/2013/07/atmospheric-distance-and-value.html
  and reverse atmospheric perspective: http://gurneyjourney.blogspot.com/2007/09/reverse-atmospheric-perspective.html
* Mark Ferrari, "8 Bit & '8 Bitish' Graphics — Outside the Box" (colour cycling): https://www.gdcvault.com/play/1023586/8-Bit-8-Bitish-Graphics(GDC
  and the Living Worlds demo: https://www.effectgames.com/demos/worlds/
* Concepts: repoussoir https://en.wikipedia.org/wiki/Repoussoir · tenebrism https://en.wikipedia.org/wiki/Tenebrism ·
  Piranesi's Carceri https://en.wikipedia.org/wiki/Carceri_d'invenzione · Friedrich's Rückenfigur
  https://en.wikipedia.org/wiki/Wanderer_Above_the_Sea_of_Fog

Art direction of the inspirations:
* Darkest Dungeon: https://80.lv/articles/red-hook-studios-talks-about-the-creation-of-darkest-dungeon ·
  https://www.gamedeveloper.com/audio/road-to-the-igf-red-hook-studios-i-darkest-dungeon-i-
* Blasphemous (Enrique Cabeza): https://www.pczone.co.uk/interview-blasphemous-2-art-director-enrique-cabeza/
* Bloodborne's architecture: https://www.killscreen.com/understanding-sublime-architecture-bloodborne/
* Fear & Hunger (Miro Haverinen): https://darkrpgs.home.blog/2019/03/08/interview-with-miro-haverinen-the-creator-of-the-dark-rpg-fear-hunger/
* Lunacid: https://www.pcgamer.com/lunacid-brings-fromsoftwares-original-rpg-series-into-the-21st-century/
* Barony: https://giantbomb.com/wiki/Games/Barony
* Cautionary: The Last Faith review: https://www.pcgamer.com/the-last-faith-review/

First-person pixel rendering:
* Eye of the Beholder II view codex: https://codex.dungeoneye.net/eob2/view
* Project Shadowglass interview: https://80.lv/articles/interview-how-project-shadowglass-creates-its-impossible-fully-3d-pixel-art-look
  and a replication write-up: https://tesseractc.at/shadowglass
* Variable-height raycasting (permadi): https://permadi.com/tutorial/raycast/rayc14.html · raycaster skies:
  https://wynnliam.github.io/raycaster/news/tutorial/2019/04/09/raycaster-part-03.html · Build engine portals:
  https://fabiensanglard.net/duke3d/build_engine_internals.php

Pipelines and policy:
* Dead Cells 3D → pixel: https://www.gamedeveloper.com/production/art-design-deep-dive-using-a-3d-pipeline-for-2d-animation-in-i-dead-cells-i-
* Prodeus sprite debate: https://steamcommunity.com/app/964800/discussions/0/3371531430943794364/?ctp=2
* Retro Diffusion (vendor claims): https://retrodiffusion.ai/learn-more
* US Copyright Office on AI authorship: https://blogs.loc.gov/copyright/2025/05/a-i-art-and-copyright-the-human-element-that-makes-all-the-difference/
* Steam AI disclosure summary: https://9to5ai.tech/steam-ai-generated-games-policy-valve-microsoft-epic

Artists to study for atmosphere and light: Kirokaze (https://www.tumblr.com/kirokazepixel, and the Retronator
feature https://medium.com/retronator-magazine/sci-fi-and-fantasy-of-kirokaze-7b628fc8c7f7, which also names
Waneella and 1041uuu as atmosphere masters); Waneella (https://waneella.com/); Mark Ferrari (above).

### 9.2 Reference board (structure)

Keep `local/design-ref/` (uncommitted), one folder per question, every image with a one-line note "what to take":

1. `value-plans/` — notans of references next to ours (`opus/notan.py`), sorted by composition type (corridor,
   hall, vista, close fight).
2. `far-light/` — lit far planes and backlit silhouettes.
3. `scale/` — small thing + huge thing pairs.
4. `palettes/` — one key + one accent; each with its ramp extraction (`opus/ramps_ref.py`).
5. `figures/` — silhouettes at 32 / 64 / 128 px, ink-filled.
6. `view-models/` — hands and weapons, with their share of the frame.
7. `materials/` — bone, wet stone, glass, wax, water: how each looks under warm and cold light.
8. `ui-frames/` — reliquaries, altarpieces, manuscript borders.
9. `per-dungeon/` — Ossuary, Cathedral, Abbey, Gravenhold: architecture photos (Sedlec, Capuchin crypt, Wells and
   Reims naves, flooded cloisters, Basilica Cistern), plus the hero value plan.
10. `anti/` — what we do not want (mixed pixel sizes, unlit stickers, generic prompt-skeletons, copied silhouettes).

Review ritual: every new view goes through (a) a 160×90 thumbnail, (b) a 5-band notan, (c) the metrics of §8.1,
(d) side by side with its board folder.

---

## Appendix — scripts (`docs/explore/art-v3/opus/`)

| Script | What |
|---|---|
| `measure.py` | value, chroma, warm/cool, palette k, grid score, detail clustering, focal centroid (JSON jobs) |
| `grid.py` | pixel-grid period / agreement / prominence by autocorrelation |
| `bands.py` | 5-band value shares, edge/centre and top/bottom ratios |
| `ramps.py` | exact master-palette ramp and step usage of our frames |
| `ramps_ref.py` | 12-colour median-cut ramps (L\*, C\*, hue) of a reference |
| `notan.py` | 5-band notan sheet (commit only our frames) |
| `value_plans.py` | the hero value plans (`hero-value-plans.png`) |

Run with `nix shell --impure --expr 'with import <nixpkgs> {}; python3.withPackages (p: [p.numpy p.pillow])' -c
python3 <script> …`; reference images are read from `local/design-ref/v3/orig/` and never copied into the repo.
