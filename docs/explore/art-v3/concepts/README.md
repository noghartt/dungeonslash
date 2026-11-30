# Six target frames · the parish of the missing hand

These are composed stills, **not screenshots of new playable rooms**. Drawn from an empty indexed canvas, not traced from a screenshot or generated from a reference image. The intended reading order is *landmark → pilgrimage → ritual → personal cost*: the same upright lancet becomes a castle opening, a cage in a helmet, and finally a case around a missing hand. The windows, not the mortar, should survive thumbnail size.

| | |
|---|---|
|[![Gate road](01-gate-road.png)](01-gate-road@2x.png)|[![The nave](02-nave.png)](02-nave@2x.png)|
|[![Flooded cloister](03-flooded-cloister.png)](03-flooded-cloister@2x.png)|[![Charnel rotunda](04-charnel-rotunda.png)](04-charnel-rotunda@2x.png)|
|[![Bell bearer](05-bell-bearer.png)](05-bell-bearer@2x.png)|[![Ex-voto shrine](06-ex-voto-shrine.png)](06-ex-voto-shrine@2x.png)|

### 01 · V1 — Gate road

The road contracts to a person, then a gate; the steepest verticals are reserved for the cathedral. Violet sky and hill fog separate the roofline from the gold-lit houses. **Revision:** broke the bilateral row of identical gables, added bridge coping and slit belfries, then lifted the distant indigo without lifting the nearest plaster. **Limit:** the nearer house fronts still face the viewer too squarely; this is a better reference for the *skyline* than for a walkable street layout.

### 02 · C1 — The nave

Nine shrinking pier stations imply a two-cell rhythm over eighteen cells. The vanishing point is below the rose, so the aisle is a narrow approach under a large vault. The bent figure occupies less vertical space than a single lancet. **Revision:** added split banners, pew ends and lead to the glass; separated the distant side aisles from the near void. **Limit:** the ribs describe the transverse arches more convincingly than a full intersecting stone vault. The beam is intentionally a hard lighting study, not a finished volumetric effect.

### 03 · A1 — Flooded cloister

The moon has two shapes: one clean circle above water, one displaced streak below. Roof, roots, two rows of arches, the monk's knuckles and one sacred-red lamp set the distances without a second warm light. **Revision:** fractured the near-left span, added drowned stones, then repainted the cheek and scapular against the reflection. **Limit:** the view across the ambulatory is deliberately broadside. A turn into the walk would need its own strong recession plan. The hood reads best at 2×.

### 04 · O1 — Charnel rotunda

The near passage crops a curved drum of skull shelves. The shaft joins the oculus to a bone-tree: ribs wrap its vertebral trunk, and wax limbs hang on either side like petitions. The candles measure the height of the display. **Revision:** replaced the botanical trunk with a rib cage and captive skull, gave the tunnel a jointed lip, then separated the floor from the tunnel shadow. **Limit:** the rows of small sockets communicate a charnel wall en masse; the individual skull forms and distant limbs are schematic.

### 05 · Fight — The bell bearer (`blood_cultist`)

The rank-one cultist wears the emptied bell, not a pointed hood; one pale cheek shows through its cage. The detached clapper is carried by a short chain. The forward hand catches the lantern side of the light while the back shoulder takes a cold edge. Three contact shadows tie the ranks to the hall. The lantern fret, blade fuller, cuff and glove are close enough to read as another scale of object; the deck stays empty. **Revision:** opened the face, separated the hands, engraved the equipment and limited the ink in the broad dark folds. **Limit:** the rear ranks repeat the same stance. These are a staging reference, not three independently authored sprite poses or a limb rig.

### 06 · Ex-voto shrine — The exchanged hand

The wall records its donors: individual eyes, calves, hands and hearts hang by strings with little tally tags. The mounted silver hand has a halo but no owner. A loose eye on the table is close enough to touch. A narrow cold window reads behind the warm wax and gilt, rather than another lantern hung symmetrically above the altar. **Revision:** separated the fingers at the halo, added wax drips, a donor plate and cut tags, then drew native-pixel contours around the casts. **Limit:** some hanging hearts can read as leaves at first glance. Their vessels need a more pronounced fork before this becomes an item vocabulary.

## Value and grid checks

Native **640×360** RGB interpreted as sRGB, CIE L\* per `../opus/measure.py`; upper/lower = mean L\* of top third divided by mean L\* of bottom third, as in `../opus/bands.py`. Full frame unless indicated; the fight stage excludes y < 16 and y ≥ 290. Percentages are area, not a percentage of the palette. Every native frame has **100%** of pixels in the master palette. All twelve dimensions and all 2× pixel repeats are checked.

| Frame | Median L\* | L\* < 4 % | L\* < 10 % | `stone[0]` % | Upper/lower |
|---|---:|---:|---:|---:|---:|
| 01 Gate road | 15.19 | 0.16 | 28.94 | 0.00 | 1.21 |
| 02 Nave | 15.08 | 0.52 | 20.06 | 0.05 | 1.37 |
| 03 Flooded cloister | 20.90 | 0.00 | 6.32 | 0.00 | 1.86 |
| 04 Rotunda | 16.83 | 0.44 | 32.01 | 0.38 | 1.05 |
| 05 Fight, with iron frame | 15.08 | 1.73 | 27.18 | 1.73 | 0.84 |
| 05 Fight, stage only | 15.08 | 2.27 | 30.52 | 2.27 | 0.90 |
| 06 Shrine | 15.08 | 3.18 | 31.57 | 1.75 | 0.79 |

The exterior, nave and rotunda clear the upper/lower minimum of 0.8. The shrine intentionally has its warm working surface **below** the viewer. Median, near-black, ink and below-10 limits pass in every frame and on the fight stage alone.

## Reproduce

From repo root, with Python 3, Pillow and NumPy (or use `nix shell 'nixpkgs#python3Packages.pillow' 'nixpkgs#python3Packages.numpy' 'nixpkgs#python3'` with a shared Python package path):

```sh
python3 docs/explore/art-v3/concepts/render.py
python3 docs/explore/art-v3/concepts/check.py
```

`paint.py` parses the actual master swatches from `src/render/pixel/palette.ts`. All coverage is binary on the native grid. The last material/light pass quantizes to integer ramp steps, not RGB blends. Gradients use hard bands (no dither required); coherent fields describe cloud and mineral shapes, not a noise overlay on exported RGB. Indexed PNG → nearest-neighbour 2×; no browser smoothing or post-export grading.

Optional independent browser proof (set `CHROME_PATH` if `PI_DURABLE_CHROME` is not available):

```sh
nix develop -c pnpm install
nix develop -c node docs/explore/art-v3/concepts/browser-proof.mjs /tmp/ds-concept-proof
```

The proof renders the native sources as CSS-pixelated images at 1280×720 in headless Chrome. All six captures were compared in RGB against the checked-in `@2x.png` and matched exactly. No source or shared-contract changes.
