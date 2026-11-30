# Six reference frames — Fable 5.2

Six kinds of frame painted in code for the art-v3 question: can we reach the dense, lit, atmospheric pixel look of
the user's references (not flat "drawings") on our own grid and palette? Brief: `local/design-ref/v3/FRAMES-BRIEF.md`.

All six are **native 640×360, one pixel grid, master palette only** (`src/render/pixel/palette.ts`; no per-frame
palette was needed), no anti-aliasing (one ray / one sample per pixel), `@2x` is a nearest-neighbour double.
Contact sheet: [`sheet.png`](sheet.png). Value plans made first: [`thumbs/sheet.png`](thumbs/sheet.png).

| # | Kind | Scene | Place |
|---|---|---|---|
| 1 | Arrival vista | [The Gate Road](01-vista-gate-road@2x.png): Gravenhold under the blood moon, the Crimson Cathedral on its crag | Gravenhold / Cathedral |
| 2 | Great hall | [The Sunken Nave](02-hall-sunken-nave@2x.png): the colossal drowned saint holds the Abbess and her lamp in its hand | Drowned Abbey |
| 3 | First-person exploration | [The Gallery of Loculi](03-explore-ossuary-gallery@2x.png): bell-lantern and sharpened spade | Ossuary |
| 4 | Battle | [Vespers](04-battle-crimson-vespers@2x.png): masked cultist, bell-helmed zealot, priest with the chalice | Crimson Cathedral |
| 5 | Close encounter | [The Tidebound Abbess](05-boss-tidebound-abbess@2x.png): veil, yoke of bells, red lamp, anchor | Drowned Abbey |
| 6 | Respite | [The Wayside Shrine](06-respite-wayside-shrine@2x.png): campfire and ex-votos against the moonlit gallows | Gravenhold |

![1](01-vista-gate-road@2x.png)
![2](02-hall-sunken-nave@2x.png)
![3](03-explore-ossuary-gallery@2x.png)
![4](04-battle-crimson-vespers@2x.png)
![5](05-boss-tidebound-abbess@2x.png)
![6](06-respite-wayside-shrine@2x.png)

## The technique: paint with light, land on the grid

The first attempt at frame 1 was a 2-D matte of polygons with rim lines (what the counter-example does). It came out
on the wrong side of the gap: gabled clip-art, flat fills, light as an outline. Everything after that follows one
rule: **shapes and materials are hard-edged and evaluated once per screen pixel; light is real and smooth; the
palette does the banding.**

1. **A small sphere tracer** (`rm.py`, numpy): the scene is a list of signed-distance functions (boxes, prisms,
   piers, arches, vault ribs, domain-repeated skulls, a heightfield for ground). One ray per pixel of the 640×360 grid
   gives depth, position, normal, material. No supersampling, so every silhouette lands on the pixel grid.
2. **Procedural materials in world space, with hard thresholds** (`paint2d.py`: masonry, slates, setts, voronoi rock;
   per-block tone, dark joints, chips, moss, tide lines). Features fade to their mean colour when they get smaller
   than a pixel (a per-hit pixel footprint), so far walls stay calm and near ones are dense.
3. **Real light**: hemispheric ambient × ambient occlusion, point lights with soft sphere-traced shadows (lantern,
   candles, fire, lamp), a directional moon with shadows, analytic window beams, a specular term for wet stone and
   water, depth haze whose colour is taken from the lit far plane (fog converges on the light, not on black).
   Volumetric shafts are marched along the view rays (frame 2); water is a second trace along reflected rays whose
   direction is jittered per screen row, which breaks the mirror image into dashes (frames 2, 5).
4. **Figures, props and view models are relief sprites** (`fig.py`): parts (capsules, ellipses, pillowed polygons,
   cloth with a fold function) carry an albedo and a small height field, merge through a z-buffer, and are lit by the
   same lights given in screen space. Light is quantized into 4–7 bands with ragged edges, creases between parts are
   darkened, a 1-px outline goes round the silhouette. Details (trims, masks, belts, rivets) are added "on top".
5. **Quantize to the master palette** in OKLab (`px.quantize`), ordered dither only where a mask allows (in the end
   only frame 1: its fog band and the moon's halo), a coloured tone floor instead of black, then **orphan pixels are removed**
   (`px.despeckle`) and focal details are placed as palette pixels (eyes, flames, glass, tiny offerings, rivets).

Nothing here runs in the game: it is an offline painter (10–25 s per frame, `build.sh` rebuilds all in ~90 s).

## Measurements

`check.py` (uses `opus/measure.py` and the band thresholds of `opus/bands.py`; frame 4 is measured on its stage,
y 16–290). Targets from the analyses: median L\* ≥ 12 for interiors (exteriors higher), near-black (L\* < 4) ≤ 15 %,
a lit far plane, dark near frame (edge / centre < 1).

| Frame | median L\* | < L\* 4 | < L\* 10 | p95 L\* | bands % (<10, 10-20, 20-35, 35-55, >55) | edge / centre | colours used | colours for 95 % | k (dE<4) | busiest-25 % share | calm tiles | orphan px % |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 01 vista | 15.1 | 0.0 % | 35.5 % | 44.1 | 35 / 28 / 27 / 8 / 2 | 0.70 | 51 | 19 | 16 | 0.63 | 0.14 | 0.53 |
| 02 hall | 15.7 | 0.0 % | 12.6 % | 67.8 | 13 / 44 / 21 / 14 / 8 | 0.31 | 59 | 21 | 16 | 0.60 | 0.09 | 0.00 |
| 03 explore | 15.7 | 3.7 % | 24.8 % | 42.5 | 25 / 43 / 26 / 3 / 3 | 0.85 | 64 | 24 | 16 | 0.52 | 0.04 | 0.00 |
| 04 battle (stage) | 15.1 | 0.3 % | 41.5 % | 44.1 | 41 / 30 / 19 / 7 / 3 | 0.63 | 59 | 24 | 16 | 0.61 | 0.20 | 0.05 |
| 05 boss | 12.8 | 0.1 % | 8.4 % | 43.1 | 8 / 59 / 24 / 7 / 1 | 0.50 | 63 | 20 | 12 | 0.61 | 0.14 | 0.01 |
| 06 respite | 15.9 | 0.2 % | 27.7 % | 50.9 | 28 / 35 / 26 / 8 / 3 | 0.35 | 64 | 22 | 16 | 0.63 | 0.18 | 0.09 |

All six: 640×360, 100 % palette colours, `@2x` an exact nearest double (asserted by `check.py`). For comparison the
references sit at median L\* 10–45 with k = 12–32 for the strongest ones; our current game frames at median 3–10 with
48–50 % near-black.

## Frame by frame

### 1 · Arrival vista — The Gate Road
* **Scene.** From the rise outside Gravenhold: the road drops between timbered houses to the Gravedigger's Gate;
  beyond the roofs the Crimson Cathedral (one tower whole, one a stump with a crane) stands on its crag against the
  blood moon; a gibbet cage frames the right, a lit window and the sexton's-guild sign (spade and bell) the left; a
  lantern-bearer walks down toward the gate.
* **References.** ref-06 (back-lit landmark on torn clouds), ref-09 (dark street to a far lit building), ref-02
  (lantern figure, two lights at the two ends of the depth axis), ref-13 (flat hazed far silhouette, near frame).
* **Technique.** Sky, moon and clouds are 2-D (posterized noise: a lit sheet of a few broad banks, paler than the sky
  toward the moon, and a dark deck of large masses in front; each deck gets a lit band a few pixels deep on the edge
  that faces the moon, from a distance transform and the edge normal; flat bands, no dither). Town, road, crag
  and cathedral are sphere-traced and really back-lit (the cathedral's hill is a 2-D matte laid over the far ground): lit roof planes, the houses' shadows across the road, a
  specular "moon road" on wet setts, haze that converges on the sky colour. A cool fill separates the far planes.
* **Critique passes.** (1) 2-D polygon version = the counter-example again → rebuilt in 3-D. (2) street canyon hid
  the landmark → camera on a rise, gibbet instead of a second house. (3) moon smothered by cloud, crag a flat plate,
  cathedral one tone → moon cleared, crag reshaped, cool fill and moon rims, fog band. (4) sky blotchy → larger
  masses with a flow direction. (5) figure unreadable → relief sprite seen from behind with its own light; values
  lifted without losing the dark frame. (6, coordinator's note) the lit cloud edges were thin red ribbons and the
  cathedral sat too close in value to the disc → fewer, broader banks with a lit edge band; a darker core and contour
  where the cathedral stands in front of the moon. (7, coordinator's second note) a flat "saucer" under the cathedral
  turned out to be a bug in its distance field (the aisle's lean-to roof was an unbounded slab) → bounded; the far
  ground is now a 2-D wooded hill that comes down on both sides behind the roofs, with the fog band at its foot; the
  dark deck's lit side became a broad under-lit belly instead of a thin line.
* **Falls short.** The cathedral's detail is thin at this size (flat planes, slits for glass) and it is low in
  contrast left of the moon; the clouds are flat banks with a lit edge, not modelled volumes; the two street houses are
  too alike; the far town is lights without roofs; the fog band and the moon's halo are the only dithered areas (0.5 % orphan pixels).

### 2 · Great hall — The Sunken Nave
* **Scene.** The Drowned Abbey's nave flooded to the pier bases, the vault fallen over two bays. A colossal saint
  (built of drums, halo bitten, one arm gone) stands before the east window and holds out a hand on which the
  Abbess stands with her red lamp: the only red, and the scale. Near left, the hero's gloved hand holds up the
  bell-lantern (the same view model as in the gallery); its light falls on the glove and on the broken pier beside
  him. Small bells hang from the vault.
* **References.** ref-14 (teal ramp, lit fog behind, mirror water in dashes, one red), ref-10 (colossal thing +
  tiny figure, light from above).
* **Technique.** `nave.py` (arcade wall with pointed openings, round piers with shafts, pointed vault with ribs,
  aisles) traced with a 430-px lens and the horizon at y 232 (gaze up). Moon through the fallen bays is a real
  shadowed light; through the right-hand clerestory it is analytic (lancet-shaped pools on the left piers); both
  are marched as shafts. Water = second trace along reflected rays, jittered per row. No dither at all.
* **Critique passes.** (1) wide lens made a corridor and a blob of a statue → longer lens, piers as frame, the hole
  further east. (2) a hard diagonal edge of light across the saint, black sides → window beams, softer shafts, more
  ambient, rim on the saint. (3) a fallen bell in the near water read as a bottle → reshaped; lamp reflection; weed
  on the water. (4, coordinator's note) the bell still read as a murky green-orange blob → dropped; in its place the
  lantern view model in a gloved hand and a broken pier of pale coursed stone that takes its light (a shadowed point
  light at the lantern's place in the world); the saint held back as one dark shape with a pearl rim from the window.
* **Falls short.** The saint is now a flat dark shape with a rim and little inner modelling; the near pier reads
  as a wall because its curve is too broad for the frame; shafts are soft glows, not the crisp fans of ref-10; the pews are unreadable; the near right arcade is a large calm dark area.

### 3 · First-person exploration — The Gallery of Loculi
* **Scene.** A barrel-vaulted catacomb whose bays are stacked with skulls and courses of femur ends, tallow candles
  on the pilasters, an iron gate at the end with ghost-light behind it mirrored in a wet floor. Left hand: the
  bell-lantern (a lantern under a brass bell). Right hand: the sexton's spade, edge ground sharp.
* **References.** ref-03 (lantern + blade crawler, big view models), ref-11 (warm near / cold far interior), ref-07
  (one cold blade against a warm field).
* **Technique.** Every skull and femur knob is real geometry (domain-repeated spheres with hashed size and gaps), so
  the lantern models hundreds of them with shadows and occlusion; sockets, nasal and teeth are a material in each
  skull's local coordinates. Lantern (shadowed), six candles, ghost-light through the bars (shadowed), specular
  floor broken into dashes. View models are relief sprites; the blade is its own sprite lit cooler, so steel reads
  against bone.
* **Critique passes.** (1) near pilasters were flat orange slabs, the gate too far, stone too clean → camera moved
  into the bay, shorter gallery, chips and mottling, dashed reflection. (2) hands and blade the same brown as the
  bones → indigo sleeve, darker leather, blade re-lit as cold steel with rust. (3) blade planes split, frame edges
  held back.
* **Falls short.** The fists are lumps (no drawn fingers worth the name); the skull courses are too regular; the
  nearest skulls are still brighter than the centre (edge / centre 0.85); banding on the vault is a smooth contour.

### 4 · Battle — Vespers
* **Scene.** The Crimson Cathedral's nave: a masked cultist lunging (porcelain mask with one bleeding eye, knife
  raised, stole with gold orphreys, hand-bell and vial on a rope belt), a flagellant with **a bell worn as a helm**
  swinging a scourge, a priest in mitre and cope holding up a chalice of light; red glass over the altar as the lit
  far plane; candle stands; a wine runner with a gold border as the leading line. Hero: bell-lantern and a sword
  with a bell for a pommel. HUD bands are plain iron with rivets.
* **References.** ref-01 and the Mournfall frames (chunky figures that own the colour in a calm world, emissive on
  the axis), ref-11 (rank-1 enemy lit by fire).
* **Technique.** `nave.py` with crimson glass and banners; the three figures are relief sprites built at their
  final size from one set of parts (`enemies.py`), placed by projecting world positions (3.55 / 5.5 / 9.6 m away
  → 174 / 112 / 64 px tall), lit by the lantern from the front and rimmed by the glass, fogged by depth.
* **Critique passes.** (1) figure sheet: details vanished under the robe's relief and the bodies were blobs →
  "on top" parts, slimmer proportions, calmer cloth noise. (2) red figures on a red world → stone cooled, runner
  darkened, red light confined to the apse, priest brought to rank 4, sword widened. (3) values lifted (median
  10.8 → 15.1), scourge made visible.
* **Falls short.** Poses are stiff and the anatomy schematic next to hand-drawn sprites; three enemies, not a crowd;
  the hero's fists are muddled; the near side walls are plain.

### 5 · Close encounter — The Tidebound Abbess
* **Scene.** She rises out of the nave's black water, the east window behind her head like a nimbus: a drowned veil
  over a face with two pearl points for eyes, a circlet of pearls, a **yoke of bells** across her shoulders, the
  red votive lamp held before her breast (it lights chin, wimple and the folds on its side), an anchor carried
  crown-up like a crozier; her image and the lamp's on the water.
* **References.** ref-11 (one large enemy lit by what it carries), ref-14 (the place), ref-08 / ref-13 (dark figure
  read in a few low-contrast darks against a lit haze).
* **Technique.** Backdrop = the abbey scene from 1 m above the water, pushed back with haze. One relief sprite
  (`abbess.py`, ~60 parts); lights: the lamp as a point light in screen space plus an under-glow, cold rims from
  the window, a little moon. Mirror image = the sprite's rows flipped at the waterline, offset and gapped per row.
* **Critique passes.** (1) a flat red flag of light, a dark face, tyre-like sleeves → lamp moved to the breast,
  light re-balanced, rings off. (2) the habit a black block → deeper folds, moon fill, under-glow. (3) red key
  strengthened, fold rhythm broken, lamp bloom up.
* **Falls short.** The face is too mild; the arms are tubes; the lamp's light is still smaller than ref-11's
  fireball; the yoke is a straight bar; her reflection is crude.

### 6 · Respite — The Wayside Shrine
* **Scene.** A hilltop above Gravenhold: campfire, a stone shrine whose niche glows with candles round a saint,
  **ex-votos** (wax hands, hearts, legs, painted eyes) hung in the niche and on cords from the old tree; the
  sexton's spade planted with the bell-lantern hung on it; his hands held to the fire. Beyond: cold fog, the
  village's roofs, the gallows cut against the moon.
* **References.** ref-12 (campfire, big moon, tree frame, warm figure-ground), ref-02 (warm pool against a cold
  moon), ref-13 (foliage masses with sky holes).
* **Technique.** Ground, shrine, tree and kit traced and lit by the fire with shadows; sky, valley, canopy
  (noise masses + leaf clusters, undersides lit), flames (thresholded warped noise) and sparks are 2-D; small
  offerings are hand-made bitmaps, large ones relief sprites.
* **Critique passes.** (1) the shrine faced away and looked like a kiln, the canopy was wallpaper, the moon hidden
  → shrine turned with a lit niche, gallows on the moon, darker canopy masses. (2) a bug scattered leaves over
  everything, hands were blobs → fixed; large offerings, grave markers, fire rim on the hands. (3) hands moved
  apart to frame the fire.
* **Falls short.** The hands are mittens; the saint is a pawn; the right third is empty ground; the valley is
  a few flat bands.

## What got closest to the references

1. **Real geometry + real light at the native grid, materials hard-edged** (frames 2 and 3). Smooth light over
   hard-edged, per-pixel materials quantizes into exactly the clusters the references show; real small geometry
   (skulls as spheres) gives "hundreds of clusters" with correct shadow for free. This is the technique to keep.
2. **Fog that converges on the lit far plane**, and **a coloured tone floor**: these two alone move the value
   plan from ours (median 3–10) to the references' (12–16) without losing a dark near frame.
3. **Relief sprites with banded light and details "on top"** are good for robed figures, props and metal; they are
   weakest at hands, faces and gesture, where authored pixels would still win (the small hand-made bitmaps of
   frame 6 read better per pixel than the computed hands).
4. Pure 2-D polygon mattes with rim lines did **not** work (frame 1, first pass).

Palette notes (no proposal needed): the 92 colours carried all six; the tone floor keeps `stone0-1`, `night0`,
`blood0`, `violet0` out of masses. Felt gaps: nothing between `blood7` (L\* 55) and the golds for a hot cloud edge,
and `violet` stops at L\* 56, so the vista's sky cannot go lighter than it is without leaving the family.

## Files

| File | What |
|---|---|
| `px.py` | palette loader, noise, 2-D shapes, canvas, OKLab quantizer with masked dither, despeckle, stats |
| `paint2d.py` | masonry, slates, setts, clouds, leaf clusters, grass, rims, gradients |
| `rm.py` | sphere tracer: SDF primitives, camera, G-buffer, AO, soft shadows, lights |
| `nave.py`, `abbey.py` | the gothic nave as an SDF; the Drowned Abbey scene (materials, light, water, shafts) |
| `fig.py`, `viewmodels.py`, `enemies.py`, `abbess.py` | relief sprites; hands, bell-lantern, spade, sword; the parish; the boss |
| `f1_vista.py` … `f6_respite.py` | the six frames |
| `thumbs.py`, `thumbs/` | the 160×90 value plans made first |
| `check.py`, `measurements.md`, `build.sh` | assertions, numbers, rebuild |

```
cd docs/explore/art-v3/frames/fable
nix shell --impure --expr 'with import <nixpkgs> {}; python3.withPackages (p: [p.numpy p.scipy p.pillow])' -c ./build.sh
```
