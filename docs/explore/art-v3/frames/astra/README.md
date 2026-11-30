# Six plates from Gravenhold — Astra

A walk from the gallows, through two churches and a charnel house, to a fire where the sexton has finally put the spade down. These are **concept frames**, not changes to the game renderer. Every mark comes from code, without source photographs, sampled art, imported models or composited game captures.

[First marks: six 160×90 value studies](value-studies.png), in reading order. Each final is painted on **one native 640×360 lattice**; the companion `@2x.png` only repeats pixels. No HUD decoration or text is baked over the battle's reserved iron bands.

| Kind / plate | Scene and painting decision | What still falls short |
|---|---|---|
| [01 · Arrival: Gallows Turn](01-arrival-gallows-turn.png) | Just above Gravenhold the track makes a last turn; a lamp, cottage lights and the gatehouse sit at three different scales. Three warped density fields in perspective catch the blood moon along their sunward edges. Refs 02, 04, 06. | The roof clusters and keep still read more like miniatures than a place one could enter. |
| [02 · Great hall: Highwater Transept](02-hall-highwater-transept.png) | A punt passes a drowned bell inside the Abbey. A breach reveals towers across the water. I paired each pier with the next pier’s springing height, then displaced their *actual painted reflection* by the local wave field. Refs 10, 14. | The back wall remains more ordered and less eroded than the ruins in 14. |
| [03 · Exploration: Passage of Names](03-exploration-passage-of-names.png) | Lantern in one fist, bright fuller in the other; bone courses narrow to a grated Ossuary exit. Floor and vault carry perspective-mapped mortar; skulls have recessed sockets, cheek planes and jaws. Refs 03, 09. | Still too many intact skulls facing the same way. The hand reads as armour and leather before it reads as anatomy. |
| [04 · Battle: The Choir Tax](04-battle-choir-tax.png) | A Cathedral spear-bearer demands his toll with a votive hand on his shield. A cantor raises both arms behind him; the axe porter sets his feet wide. Layered cheek guards, lames, bones and vestments over three separately posed rigs. Refs 01, 11, Mournfall. | The weight shift and shapes of the cloth are stiffer than Mournfall’s front-rank enemies. |
| [05 · Boss reveal: The Tide Dowager](05-reveal-the-tide-dowager.png) | The Abbess lifts her red lamp; the other hand lets the anchor drag. Shell ribs, a pearl pinned to her breast, and two surfacing feelers make a liturgical figure rather than a wizard with a spell. Refs 11, 14. | The lamp colours the sleeve, but loses intensity too abruptly outside it. The robe reads more like a formal effigy than sodden moving fabric. |
| [06 · Respite: The Wax Orchard](06-respite-wax-orchard.png) | The vigil-keeper warms two hands beneath wax hands, hearts and eyes. The small flame is a torn advected heat field, not concentric silhouettes. A blue-grey moon and the far firs stay cool. Refs 12, 08. | The seated figure and offerings are small at play size, and the grass less varied than the ground in 12. |

**Closest technique:** the depth-layered cloud painting in 01. High-frequency changes affect a cloud's *lit boundary*, not all the pixels in the sky. That leaves broad, quiet shadow masses and makes the distant keeper and the nearby trees read at once. Surface texture alone did not do that for the first iteration of the hall.

### Critique ledger

Compared each iteration at play size against two nearest mood frames and the earlier flat concepts; also inspected the native pixels at 2×. The comparisons and reference crops stay outside git.

| Plate | First comparison → change | Second comparison → change | Third comparison → change |
|---|---|---|---|
| 01 | Grey concentric cloud blobs and a floating castle → side-lit cloud banks, blood moon and rock spur | Keep still ended on a ruler line; track was too clean → footings, talus, roadside boulders | Lost the left framing tree; bright roofs competed with sky → lock canopy seed, subdue roof specular, cut a gate into rock |
| 02 | A silver wall reflected in silver water → stronger distance falloff, cold shadow and deeper near water | Windows repeated at one brightness → broken apse opening, drowned bell and weeds | Unsupported arches through the breach → join actual pairs of capitals in depth; ground the far towers |
| 03 | Same head on every shelf, pipe forearms → varied crania and femur courses, overlapping scratched lames | The floor had hardly any scale and cap looked punched with polka dots → smaller perspective flags and pierced brass diamonds | Flat blocks between ceiling ribs → continuous cylindrical vault texture under the ribs |
| 04 | Brown uniform, no contact → crimson torn mantle, gait shadows, split shoulder plates | Tiny rose clipped by vault, sword hid a combatant → open choir arch, separate silhouettes, hand reliquary | Jaunty floating step and smooth pole legs → grounded stance, knee cups, shaped greaves, authored near-rank skull |
| 05 | Face and wall had comparable contrast → lower the room exposure, bring the dark coif in around face | Teal quantization swallowed the red glass → protect rare swatches, red spill, embroidered panel, ripple the hem into the pool | Bare cylindrical cuffs and static skirt → analytic limb surfaces, lamp-side stitches, anchor, pearl and feelers |
| 06 | Main trees had blunt stumps, and fire/field blended → raised roots and cooler distance | Quantization killed the wick; no lived-in space around fire → protect emissives, stack cut wood, set down spade | Keeper appeared one-armed → separate the far warming hand, strap the mantle and bend a thin plume across the clearing |

### Measurements

Whole 640×360 plates **including** the iron HUD reservation. P5/50/95 and dark share use CIE L\*; five bands are `<10 / 10–20 / 20–35 / 35–55 / ≥55` in independently rounded percent. E/C is mean L\* on outer 12% strips divided by mean L\* of centre region, not a vignette strength. D25 is fraction of gradient energy in busiest quarter of 16×16 tiles.

| Plate | L\* P5 / median / P95 | L\* <4 | Bands % | E/C | Top/bottom | D25 | Colours |
|---|---:|---:|---|---:|---:|---:|---:|
| 01 | 9.8 / 23.1 / 58.3 | 0.10% | 10/29/38/17/7 | .61 | 1.77 | .42 | 64 |
| 02 | 5.5 / 16.2 / 59.9 | 3.75% | 26/35/21/12/7 | .22 | 1.58 | .51 | 64 |
| 03 | 4.2 / 21.3 / 50.9 | 4.87% | 21/25/33/19/2 | .29 | .80 | .48 | 51 master |
| 04 | 8.6 / 15.1 / 46.6 | 0.55% | 24/38/22/14/2 | .33 | 1.31 | .57 | 64 master |
| 05 | 8.0 / 16.2 / 42.9 | 0.00% | 19/36/34/9/2 | .31 | 1.31 | .58 | 64 |
| 06 | 11.9 / 25.1 / 46.6 | 0.00% | 3/28/41/26/2 | .49 | 1.02 | .42 | 64 |

### Repaint and verify

From this directory, in an environment with Python, Pillow and NumPy:

```sh
export PYTHONDONTWRITEBYTECODE=1
python3 studies.py
python3 plates.py        # optional plate numbers, e.g. 2 5
python3 audit.py
```

`studio.py` rasterizes local relief fields, articulated tapers, glows and clipped materials; `landscape.py`, `masonry.py` and `figures.py` contain scene-scale brushes. `audit.py` uses the study's `opus/measure.py` and `bands.py`, checks opacity, dimensions, palette and exact integer replication, and prints the metrics and swatches.

### Palette proposals (not master-palette additions)

03 and 04 clamp to `src/render/pixel/palette.ts`. The other four need more intermediate coral, blue-green or cool umber than the master supplies. Rather than spread 92 swatches over a frame, each climate gets **64 opaque RGB swatches**. Sampling occupied colour bins with sublinear frequency weights keeps rare details (especially the red glass and fire core) when clustering. Dark → light, hex RGB without the `#`:

**01 · Coral dusk**
```
0c0709 181213 1e1a1d 301b2c 272225 392032 312521 342b2a 482537 352e36 413430 3c353d 582d3b 433a44 493c39 693540 533f34 4d404c 554440 7c3d49 594750 5e4a3d 664942 a93b13 5f4c5b 874544 8c4552 675249 6e515d 6b566b 974c58 974e4a 7a5846 745a50 7a5c6a a6535d 846455 7b6478 b8575b 8a6470 b25b66 866b80 956b5d aa6b40 bd626c 966d79 cc6061 92768e b26f7a cb6972 e26650 de6b65 f06c55 c87d4c db737a eb7069 fc745a ed7e84 f87d76 f4922c fd8a8e e99660 ff9b9c fdd0ad
```
**02 · Flood light**
```
010607 050c0e 071417 0a1a1d 081d22 0f2224 0a242b 13292b 0f2c32 1a302c 12333a 183336 1e3a3b 173c42 204246 1a444a 27423b 2a404c 204b50 2c4b47 324953 2b5255 235459 37534a 345959 2b5d62 2e656b c54116 396463 386b6d 316d72 397376 45716f 357a81 3f7b7c 4d7d7b 448284 548587 478a8c 5c8b7d 4c9294 58918e 668f9e 799375 539c9d 64a29c 6c9fad 58a7a7 67b0aa 5eb3b4 6cbbb5 62bec0 ff9f2f 70c3bc 6acbcd 75ccc2 89c6d0 84cec4 78d6cf 7ee0e1 91ddd7 85eff1 a0e8eb d8ebbf
```
**05 · Deep water and red glass**
```
061213 081a1e 0d2428 2c1d1f 112c30 2b292c 442927 183539 642421 32393a 1d4043 523634 7f2e24 224a4e 6c3834 3f4643 2d4c4a 265458 833c37 9d3a23 5d4a48 375b57 4a574a 2d5e63 804d43 984740 49655d 376a6d c14d33 646757 567165 3e7a7c 866e5e ac6452 dd5e3d 5c7f73 9e7363 7a7f64 498c8e 708677 628e84 bb795a e7754d 99896f df7c25 7d9281 df7e68 56a1a5 72a391 8ba187 ca9281 96a193 a6a182 7cb0a5 94b098 a9b7a2 88c0b3 c3c5b1 94d4c7 b3d4b4 f3d3a2 d9dbc4 b0e9cc b6fcec
```
**06 · Ashwood and amber**
```
140e0a 1d1510 131720 281d16 1d242b 31251d 252c31 3b2c23 472c1c 2e3336 443429 3e3a35 333d44 5a3722 523c2d 48433c 3f4951 5d4433 6d4328 524a42 6c4c36 4b555c 7a4c2d 5c534b 6c5441 615c5a 90542e 835738 566066 bb4a22 7a5c44 6a6665 786555 896449 636c72 96633d 7d7169 996e4b 737678 8c725d a97044 c96c3a aa7a54 86827a 9e8169 f57128 bc8452 8d8d85 db834c bf8c63 a49585 9b96a4 cf9259 d39a70 b1a496 e2a060 ff9c35 c0b3a9 f5ad65 fdbd74 e1c99a ffd266 ffd580 fff2ad
```
