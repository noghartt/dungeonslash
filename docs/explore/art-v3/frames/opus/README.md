# Six reference frames — Opus 5.5

Brief: `local/design-ref/v3/FRAMES-BRIEF.md`. Six kinds of frame painted **in code** (Python, numpy, Pillow), one
pixel grid each: **all six are native 640×360** (no 320×180 doubling), quantised to the **master palette**
(`src/render/pixel/palette.ts`, parsed at run time; frames 02 and 05 restrict themselves to a subset of it — no
per-frame palette proposal was needed). Each PNG has a nearest-neighbour `@2x`. `sheet.png` shows the six at 1×;
`thumbs/NN-thumb.png` are the 160×90 value plans painted before each frame.

![sheet](sheet.png)

| # | Kind | Scene | Dungeon | File |
|---|---|---|---|---|
| 01 | Arrival vista | The gibbet road above Gravenhold; the Crimson Cathedral on its crag under the blood moon | Gravenhold + Cathedral | `01-vista-gibbet-road.png` |
| 02 | Great hall | The sunken nave: shafts through the broken vault, a colossal drowned saint (head and hands) in a vesica window, a monk with the red lamp for scale | Drowned Abbey | `02-hall-sunken-nave.png` |
| 03 | 12.3 | 0.7 | 24.2 | 37.7 | 0.94 | 1.28 | 24 / 54 / 16 / 5 / 1 | 57 | 1.1 | (151, 236) lantern |
| 04 | 15.2 | 13.7 | 37.7 | 37.7 | 1.94 | 0.67 | 38 / 31 / 24 / 5 / 2 | 68 | 0.7 | (254, 105) rose window |
| 05 | 12.8 | 6.5 | 23.3 | 37.7 | 1.63 | 1.07 | 23 / 58 / 13 / 5 / 0 | 46 | 5.6 | (380, 124) face + window |
| 06 | 15.1 | 4.9 | 24.9 | 26.6 | 0.96 | 0.92 | 25 / 45 / 27 / 1 / 2 | 66 | 0.3 | (293, 235) fire |

## Technique (shared)

* `pix.py` — the paint-then-pixelate toolkit. A float **linear-RGB canvas at 2× the grid** (1280×720); every call
  takes target-pixel coordinates. Value fields (fbm / ridged / Worley noise, Voronoi "facet" rock, distance-transform
  pillows and true capsule/ellipsoid normals for figures), lights as Lambert sums, glows, fog. A parallel **dither
  allowance** field is painted with the colour (sky, fog, glow falloffs carry it; surfaces do not). Then
  area-downsample → **CIE Lab nearest-colour quantisation**, with a 2-colour **ordered Bayer 4×4 dither between
  ramp neighbours only** where the allowance is > 0 and never below L\* 10 (v3 #5) → **orphan-pixel cleanup** outside
  dither zones and protected details → hand-placed details on the final indexed grid (`Grid`: flames, eyes,
  glints, rivets, crows, the tiny lantern-bearer, the HUD strips).
* `rt.py` — a tiny numpy **ray caster** for interiors: axis-aligned planes with cut-out functions (arcades,
  lancets, a vesica window, a gate's bars, loculi, a ragged wall top), boxes, vertical cylinders, a pointed barrel
  vault with holes. Hits give position, normal, material and (u, v); materials are procedural in (u, v)
  (ashlar, skull/femur relief with tangent-space bump normals, marble lozenges, a runner, stained glass); light =
  point lights with falloff + a directional key whose visibility is tested against "sky holes" (the broken vault,
  a clerestory lancet, a doorway), **ray-marched shafts**, distance fog toward a backlit haze colour, **mirror
  water** (a second trace with ripple-perturbed reflected rays).
* `mesh.py` — flat-shaded 3-D blocks (boxes, gabled/lean-to roofs, pyramids, prisms) projected with the
  painter's algorithm, for architecture seen from afar (frame 01's cathedral).
* `figs.py` — painted figures in figure space (units of height): parts as polygons / capsules / ellipsoids, lit as
  volumes by a key, a rim toward the far light, cloth folds as a warped stripe field, per-rank fog, contact shadow.

Run: `nix shell --impure --expr 'with import <nixpkgs> {}; python3.withPackages (p: [p.numpy p.pillow p.scipy])' -c
sh build.sh` (each frame 10–40 s). `metrics.py FILE.png [--stage]` prints the numbers below (same L\* maths as
`docs/explore/art-v3/opus/measure.py` / `bands.py`).

## Measurements

L\* over the whole 640×360 (frame 04: the stage only, y 16–290). Bands = % of pixels in L\* <10 / 10–20 / 20–35 /
35–55 / >55. "iso dark" = isolated single pixels among pixels darker than L\* 15 (v3 #5 asks ≤ 1 %). Bright 2 % =
centroid of the brightest 2 % (the focal light). Every pixel of every frame is a master-palette colour.

| # | median L\* | % < L\* 4 | % < L\* 10 | p95 | top / bottom | edge / centre | bands | colours | iso dark % | bright 2 % at |
|---|---|---|---|---|---|---|---|---|---|---|
| 01 | 15.2 | 0.5 | 11.1 | 54.9 | 2.00 | 0.61 | 11 / 62 / 16 / 10 / 0 | 45 | 0.8 | (393, 106) moon |
| 02 | 12.8 | 0.0 | 10.6 | 57.0 | 1.22 | 0.58 | 11 / 67 / 16 / 1 / 5 | 43 | 3.5 | (270, 150) window + aisle |
| 03 | 12.3 | 0.7 | 24.2 | 37.7 | 0.94 | 1.28 | 24 / 54 / 16 / 5 / 1 | 57 | 1.1 | (151, 236) lantern |
| 04 | 15.2 | 13.7 | 37.7 | 37.7 | 1.94 | 0.67 | 38 / 31 / 24 / 5 / 2 | 68 | 0.7 | (254, 105) rose window |
| 05 | 12.8 | 6.5 | 23.3 | 37.7 | 1.63 | 1.07 | 23 / 58 / 13 / 5 / 0 | 46 | 5.6 | (380, 124) face + window |
| 06 | 15.1 | 4.9 | 24.9 | 26.6 | 0.96 | 0.92 | 25 / 45 / 27 / 1 / 2 | 66 | 0.3 | (293, 235) fire |

All six pass the brief's value targets (median ≥ 12, near-black ≤ 15 %). Frame 03's edge/centre > 1 is on purpose:
the near walls are lit by the hero's lantern (warm near), the centre holds the cold far light. Frames 02 and 05
still exceed v3 #5's 1 % speckle limit (water ripples and fog at L\* 10–17).

## Per frame

### 01 — Arrival vista: the gibbet road (refs 06, 13, 02, 04)
Value plan: a calm lit sky with the blood moon right of centre, the Crimson Cathedral as a backlit mass on a
faceted crag, Gravenhold's roofs (scattered houses sorted back to front, gable + lit roof plane + gold windows),
the road as the pale leading line with a 20-px lantern-bearer in a warm pool, the gibbet and a dead tree as
repoussoir, the near heath lifted to night.2–3 with readable clusters. **Second pass (coordinator feedback):**
* the cathedral is now built in 3-D (`mesh.py`: flat-shaded boxes, gabled and lean-to roofs, pyramids, an
  octagonal apse; painter's algorithm) — twin west towers with setbacks and corner pinnacles, nave roof ridge,
  aisles with lean-to roofs, seven buttresses with pinnacles and flyers, a transept with pinnacled gables, a
  crossing tower with an octagonal spire, choir and chevet — shaded by face (west front dark, flank mid, roofs
  lighter), a 1-px warm rim toward the moon and a cold one on the left tops, a few lit red/gold lancets and two
  roses; the crag under it is faceted with tall cliff cells and warm clusters on the faces turned to the moon;
* the sky is calm (a dithered gradient, the hue step violet→blood dithered through cross-ramp pairs) with **two
  cloud masses** — a heavy bank across the top whose lumpy underside is lit coral (with a hot rim) over the moon,
  and a flat-based cumulus on the right lit on its top — instead of streaks everywhere;
* the bottom half is lifted (bottom-half share under L\* 10: 43 % → 17 %, bottom-third mean L\* 8.2 → 11.8):
  grass in tufts (fans of blades from one root, dark, tips caught by the moon, warm near the road), stones with a
  lit top rim, the road's crown catching the moon, a warm pool round the lantern-bearer and his shadow running
  toward us.
**Falls short:** the crag's top is hidden by the cathedral so the "hill" reads as a dark mound, not a cliff; the
top cloud bank is a little flat (a lid) away from the moon; the moon's maria are blotchy; the village carpet is
uniform in scale.

### 02 — Great hall: the sunken nave (refs 10, 14, 13)
Ray-cast nave 8 × 30 cells, clustered piers, pointed arcades onto lit aisles, triforium and clerestory openings, a
rib vault; water mirrors everything; the far end is a vesica window with tracery (the brightest field) behind a
colossal saint whose veiled head and two raised hands break the water, framed by a chancel arch of three lit
orders; a monk with the one red lamp on a pole wades between the pews (25 px, hood, rope belt, red on the folds
that face the lamp, wake rings, the lamp's reflection in broken strokes). **Second pass (coordinator feedback):**
the eight ragged holes and their "pipe" beams are gone — one web panel fell between two transverse ribs (a
window you can see, straight parallel edges) and its shaft is air: a Bayer blend of the haze and the next step
up, no internal streaks, the moon no longer lights the vault's own underside (the solid block at the top of the
beam), landing as a pale pool with glints on the water by the monk; the near frame is calm (surface detail and
value fall off within ~7–18 cells of the eye, darker, moss at the waterline) so the detail sits in the lit far
arch and the monk; the water's reflection is broken by whole-row ripples so the window and the arch reflect in
horizontal strokes. **Falls short:** the saint's head is small and egg-like next to the hands; the beam is wide
rather than slender; the aisle windows at the frame edges are flat bright slabs.

### 03 — First-person exploration: gallery of loculi (refs 03, 09, 07, 11)
Ray-cast catacomb (2 wide, barrel vault, bays of 2): walls of skull courses over two rows of femur ends seen
end-on, each a bump with sockets, nasal hole and teeth (tangent-space normals from the analytic relief), loculi
with shrouds, candle niches on alternating bays, a teal ghost-light behind a barred gate (lit far plane at the
vanishing point). The hero's brass lantern (left: cap with vents, cage, glass with a flame and soot, fist on the
bail ring, wool sleeve) is the warm key; the longsword (right: warm bevel toward the lantern, teal bevel toward the
gate, fuller with gold runes, guard with ball quillons, a gloved fist from the palm side with the thumb over, steel
cuff and a buckled bracer) runs toward the gate. **Falls short:** the floor is plain; the mid-distance walls still repeat one
skull course. **Second pass:** the skull relief folds into a calm bone value beyond ~3–6 cells (no dot grid), the two
nearest candle niches are dark (no white sticks at the corners), the sleeve is dark wool, the right wall falls
away from the lantern (warm left, cool right).

### 04 — Battle: the crimson nave (refs 01 + Mournfall, 11, 06)
Ray-cast nave (piers, arcades, banners with the cult sigil, rib vault, black/red marble lozenges, a runner with a
gold border, sconces on the piers, an altar) and an apse of three red lancets and a rose as emissive stained glass
(Worley panes in leading, gold and violet pieces): the lit far plane on the axis. Four enemies at the game's rank
distances (194 / 130 / 83 / 65 px), four poses: the cultist lunging with a sickle knife (hooded, a screaming
blood-painted face lit from below, a clawed hand reaching at the viewer), the executioner shouldering a cleaver-axe
(sack hood, apron, chain), the zealot in a bell helm whipping a scourge (our replacement for the capirote), the
priest raising a glowing chalice at the altar. Torch (left) and flanged mace (right) rise from the HUD; HUD = plain
riveted iron strips with a tarnished-gold hairline. **Falls short:** the figures are the closest to the
counter-example's "vector" feel of all six — clean capsule limbs, regular fold stripes, the executioner's torso a
box; the ref-11 wizard has painted folds and a lit face of far higher density. The cold moon shaft barely reads.
**Second pass:** the torch rises higher, gripped by a gloved fist (four fingers across the stave, thumb over,
knuckle lights from the flame) on a dark wool sleeve with a turned cuff; the halo ring round the flame is gone.
**Third pass (coordinator):** rank 1 has a hard terminator from the torch (figs.py `terminator`), the torch
warms his near edge, the rose window behind draws a hot red/gold rim on his far side and hood; the executioner
stands in contrapposto (weight on one straight leg, the other out and bent, the torso leaning to the axe) and the
zealot leans into his swing (figs.py `lean`, a shear of the body above the hips).

### 05 — Boss reveal: the Tidebound Abbess (refs 11, 14, 08)
The only frame without the ray caster: four flat-value depth layers of columns and arches in teal fog (ref 14), a
great pointed window with tracery and quarry glazing as the backlight, the water mirror built by flipping the
painted layers with ripple offsets. The Abbess fills 80 % of the height: a wet black habit with sheen streaks and
the lamp's red caught only on the fold ridges that face it, a bell-hung vesica veil with lace (her signature shape
and the Abbey's mandorla), an oval wimple red on the lamp side and teal on the window side, a pale drowned face
with closed eyes running water, the Pearl reliquary, a chatelaine of verdigris bells, the anchor chain wound round
her forearm into the water, two tentacles of the high tide. **Falls short:** the habit still reads partly as a
striped curtain; her left arm is a plain tube; the bells are tiny; the background left half is generic.
**Second pass:** no ordered dither below L\* 13–17 (speckle 14 % → 5.9 %).
**Third pass (coordinator: she was the weakest figure):** `abbess_v2` — a scallop **shell crown** of eleven
verdigris ribs with bells on its rim behind the head; a readable drowned face (sunken sockets with blank pale
eyes, brows, a nose ridge lit by the lamp, a half-open mouth, water running from the eyes, barnacles on the far
cheek) in an oval wimple; shoulders and a veil with a silhouette; the raised arm with its hanging sleeve and a
fist on the lamp ring; the other forearm across the waist, a pale hand on the anchor chain; every part lit by two
lights — the lamp's red in four stepped clusters on the near side and the fold ridges facing it, the window's
teal on the far-side folds — with a 1 px teal rim (red on the lamp side); her reflection breaks in row ripples.

### 06 — Respite: the chapel of ex-votos (refs 12, 02, 13)
Ray-cast roofless chapel (ragged wall tops, a pointed doorway): the fire is a strong point light, the offering
ledge carries candles and wax drips, the cold night is a painted backdrop looked up by ray direction (pale moon,
clouds lit on its side, mist band, a far spire and roofs, graves) seen over the broken back wall and through the
door, with a cold light patch and haze pouring in. Three strings of offerings along the left wall — wax and silver
hearts (one painted with a wound), eyes, legs, arms, hands — lit by the fire with distance; the sexton seated with
his back to us (wide hat with a candle stub on the brim, coat with a satchel strap, spade leaning): our hook "the
body as an offering" and Fable's sexton identity, not a tricorn. **Falls short:** the hook still deserves a closer wall;
the floor's cold patch is weak; the figure is a silhouette with a rim and no interior detail. **Second and third passes:**
offerings a third larger; the sexton now has a firelit side (a hard terminator down the coat, warm on the left,
cold folds on the right); the near walls fall into the dark away from the fire (the near frame darkest and
calmest), the cold haze only beyond the fire; no ordered dither below L\* 13–17 (speckle 7.4 % → 0.3 %).

## Which technique got closest

**The ray caster with procedural materials and real light (frames 02 and 03)** came closest to the references'
look: perspective, rhythm and light that lands in the right places come for free, and the pixel texture emerges
from quantising a lit, noise-textured surface (the skull walls of 03 and the shafts/vesica/mirror of 02 are the
densest, most "painted" passages in the set). **Pure 2-D layered painting (01, 05)** gives the most control over
composition and silhouette (the blood-moon sky of 01 is the closest single passage to a reference, ref 06) but
needs much more hand work to reach the same density in the land and figures. **Painted figures from primitives
(04, 05, the view models)** are the weakest link: primitives + pillow normals give volume and correct light, but
the clean shapes stay closer to the counter-example than to ref 11; figures want authored silhouettes and
hand-placed cluster detail on top (the faces of the cultist and the Abbess, the lantern, the sword hand — where
details were placed by hand — are where they work).
