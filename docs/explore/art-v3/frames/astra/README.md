# Six plates from Gravenhold — Astra

A walk from the gallows, through the Ossuary, Cathedral and Abbey, to a fire where the sexton has put the spade down. These are concept frames, not changes to the game renderer. [Six 160×90 value studies](value-studies.png) preceded the paintings. Each final uses a single **640×360** lattice of opaque RGB pixels. The `@2x.png` companions repeat those pixels exactly. No imported imagery, models or captures.

| Plate | Scene, references and technique | What still falls short |
|---|---|---|
| [01 · Arrival: Gallows Turn](01-arrival-gallows-turn.png) | The traveller’s hood, satchel, swinging cloak and lamp separate against the road. A wooded rock slope descends from the keep through fog to a hamlet of low thatched byres, timber cottages, a gabled inn and a potter’s lean-to against a bottle kiln. Rounded leaf sprays leave sky between the forks. Refs 02, 04, 06, 08, 13. | The distant roofs merge into the fog more convincingly than the nearest fence merges into its verge. The moon’s halo is conspicuously circular. |
| [02 · Great hall: Highwater Transept](02-hall-highwater-transept.png) | A punt passes a drowned bell. Paired spring stones, crossing, breach and punt retain the first painting’s layout. Flat flutes and chips describe stone above a tide stain; below it the same piers bend in the water. Backlit towers nearly dissolve into the far bank. Refs 10, 14. | The arcade is still too intact for a drowned ruin; compared with 14, there are few places where the silhouette itself has fallen away. |
| [03 · First-person exploration: Passage of Names](03-exploration-passage-of-names.png) | A brass lantern and a foreshortened blade bracket the Ossuary gate. Keyed planes separate cuff, knuckle, cap and wick. Empty niches give the skull courses breathing room; the perspective hand tablets lead through cool floor light. Refs 03, 09. | Too many skulls offer the same view of the socket. The gate reads sooner than the anatomy of the gripping hands. |
| [04 · Battle: The Choir Tax](04-battle-choir-tax.png) | The Cathedral toll keeper leans into a thrust, weight over the forward knee. The thin butt of the pike disappears behind the shield-side shoulder; its socket and ridged blade grow wider towards the player. His socket, ribs, broken hem, links and knee hinge are drawn directly on the native grid. The axe porter leans into the sword lane while the distant cantor lifts both hands. The top and bottom iron strips remain clear. Refs 01, 11 and Mournfall. | The dusty rose recedes behind the skull, but the rear ranks have less weight than the Mournfall foes. |
| [05 · Boss reveal: The Tide Dowager](05-reveal-the-tide-dowager.png) | The Abbess closes her fingers over the lantern bail. Red glass lights the cuff and one cheek against green clerestory light. Her train and anchor displace the water; the reflection uses the actual figure, including its pearls, face and flame, cut into horizontal steps. Refs 11, 14. | The wake reads better than the weight of the upper robe. The shoulder and crown are still formal and symmetrical. |
| [06 · Respite: The Wax Orchard](06-respite-wax-orchard.png) | A sexton sits on a fallen wall stone, one elbow on the knee and chin against the glove. Only the bare palm reaches out. Cold light runs along the high shoulder and bowed helm, amber along the visor, wrist and palm. Six large wax casts hang from an open fork: split fingers, notched hearts and almond-shaped eyes separated by empty ties. Refs 12, 08. | The far boot still feels rigid, and the smoother wax hearts have less surface character than the hands. |

**Closest technique: 02’s flooded arcade.** One set of stone marks does three jobs: a hard silhouette in front, a low-contrast repeat in the breach, and a broken reflection. The punt reads against a quiet horizontal strip without making it unnaturally bright. Of the figure treatments, 04’s near-rank skull holds up best under a 4× crop: each socket, tooth and gap between ribs is a cluster rather than a change in grain.

### Critique ledger

The first pass (`cfe96d0`) found the value plans and poses, but a shared surface texture obscured the materials. For this revision I compared native 4× crops of stone, canopy and water, then checked the figures and all six 2× paintings against their nearest references and the flat counterexamples. Comparison images stay outside git.

| Plate | Material pass | Depth and silhouette pass | Focal-detail check |
|---|---|---|---|
| 01 | Break cloud banks into discrete lit lips and shadow; replace road stipple with laid stones. | A base pasted below the keep still floated: rebuild the whole keep, gate, wall and spur together. | Group the sprays into lobes with a short rim, not parallel scratches. Ground roofs with cast shadows. |
| 02 | Keep the plan; remove continuous chatter from arch faces and water. | The first simplified joints and waves made a grid. Chip only parts of courses; let local wave fronts break up the reflection. | Add relief at capitals and the old tide line, and floating leaves in drifts rather than covering the channel. |
| 03 | Reduce repeated bright sockets and vault texture. | Warm bone and cool flags previously collapsed together; light flags by their centres and haze the last bays. | Incised hand tablets taper towards the gate. Leave the strongest metal edge with the player. |
| 04 | Remove grain from the stage and reserve screen bands. | The front rig still looked like a collection of tubes: key a single asymmetrical silhouette, then cut the robe, bones and weapon separately. | Stamp an angled death mask, cloth-over-mail collar, fluted shoulder and hinge; isolate the ink and edge light from the walls. |
| 05 | Remove all-over water speckle. Turn the face and wimple in separate, broad steps. | A near-tangent hand and floating train persisted. Centre the lamp under the fist; clip the hem to the surface and reflect the isolated figure. | Separate the fingers from the rigid bail, deepen the cuff shadow, catch reflected glass on the cheek, break ellipses around the anchor. |
| 06 | Reserve broad cold air behind the flame. | Replace the rig with a seated figure built around the gap between arms and breast. Give the near cloak a single shadow shape. | Distinguish skin from glove, cold steel from leather, and connected groups of mail from the dark undercoat; carry fire light down the far boot. |

**Silhouette and landscape pass** (after `158fc31`): checked 01/04/06 at play size, 2× and in detail crops. In 01 and 06, overlapping lens-shaped leaves replaced the flat tiles: four local values turn each tuft, with a few curled margins catching light. Compared the open branches of refs 02/08/12; pulled a branch away from the sexton’s outline when it merged with the helm. In 01, replaced 43 scattered houses with seven far roofs and four larger cottages at the bend. Moved the traveller forward so both boots read against cobbles rather than grass. In 04, the first lowered blade looked like a short knife; exposing the receding shaft and bending the loaded knee made it read as a thrust. In 06, separating the chin-resting glove from the warming palm mattered more than adding metal highlights. Strengthened the window, lamp and fire pools locally; 02, 03 and 05 are byte-for-byte unchanged from `158fc31`.

**Final focal pass:** changed three local motifs without moving the actors. The byres’ sagging eaves and kiln’s round stack break the repeated gable line. In 04 the rose retains its surrounding light but loses its gold facet edges: P95 L\* inside its 35 px radius fell from 78.2 to 51.6; the skull crop (x 223–244, y 104–123) stayed at 78.2. In 06 the larger pendants keep clear space between their silhouettes rather than crowding eleven small objects onto the cord.

### Measurements

Whole native images, including 04’s HUD reservation. P5/50/95 and dark share use CIE L\*. Bands are `<10 / 10–20 / 20–35 / 35–55 / ≥55` (independently rounded percentages). E/C is mean lightness in outer 12% strips divided by mean central lightness. D25 is the share of gradient energy in the busiest quarter of 16×16 tiles. The last column measures how often a pixel matches its horizontal neighbour **exactly**, first pass → revision; it tracks removal of grain, not artistic quality.

| Plate | L\* P5 / median / P95 | L\* <4 | Bands % | E/C | Top/bottom | D25 | Colours | Equal neighbours % |
|---|---:|---:|---|---:|---:|---:|---:|---:|
| 01 | 10.1 / 28.3 / 57.6 | 0.00% | 1/32/33/27/7 | .49 | 1.92 | .46 | 64 | 67.1 → 78.5 |
| 02 | 4.1 / 18.8 / 67.2 | 0.00% | 28/29/20/15/8 | .19 | 1.62 | .54 | 64 | 49.5 → 69.9 |
| 03 | 4.6 / 21.3 / 46.6 | 2.42% | 19/26/36/18/2 | .28 | .81 | .56 | 47 master | 57.7 → 81.9 |
| 04 | 9.9 / 15.1 / 51.6 | 0.31% | 24/36/20/18/2 | .30 | 1.33 | .64 | 53 master | 70.5 → 82.6 |
| 05 | 6.6 / 21.0 / 49.0 | 0.00% | 20/29/32/15/4 | .29 | 1.41 | .70 | 64 | 68.7 → 76.8 |
| 06 | 7.6 / 24.4 / 47.9 | 0.00% | 7/32/37/22/2 | .40 | 1.13 | .47 | 64 | 65.9 → 77.6 |

### Repaint and verify

From this directory, with Python, Pillow and NumPy:

```sh
export PYTHONDONTWRITEBYTECODE=1
python3 studies.py
python3 plates.py        # optional plate numbers, e.g. 2 5
python3 audit.py
```

`studio.py` is the native-grid paint box. `landscape.py`, `headland.py`, `hamlet.py` and `orchard.py` build the exteriors; `masonry.py` and `stonecuts.py` build the interiors. `figures.py`, `cutouts.py` and `graver.py` paint the actors and their details; `pose.py` places painted limbs at their pivots with nearest-neighbour sampling before the figure gets its single outline. `audit.py` uses the study’s `opus/measure.py` and `bands.py` and verifies the six opaque natives, palettes and exact 2× companions.

### Palette proposals (not changes to the master palette)

03 and 04 use only `src/render/pixel/palette.ts`. For the other four, 64 opaque RGB swatches per climate preserve transitions the master lacks: coral dusk, pale flood light, red glass in deep water, and ashwood in amber firelight. Sublinear frequency weights retain rare emissive swatches. Measured dark → light, hex RGB without `#`:

**01 · Coral dusk**
```
181013 1f1a20 2d1b29 292427 36212b 442536 332d30 3a2d24 402f3f 3a3536 5a2d3d 47353b 44382d 4a3944 6d3445 4f4035 494051 523f49 5a4150 753b43 6e422f 594c3e 82404b 624a56 844b2f 6d505f 924752 705544 665568 9a4d4d 7b5a63 a4505e 845e47 785e6f 845b73 9a5a41 ae5654 846573 8c6766 b65c67 bf5b5c 946b4f 8d6c79 c4646e 937282 a47554 9e7577 d76762 9d7888 d16c75 cd7353 b27f82 ed7168 aa8194 c67e83 cc7f68 fe776e fe8432 eb8561 fd888c fe9e56 ff9d70 ffafab febd79
```
**02 · Flood light**
```
051013 071519 091a1e 081d22 112322 0c2429 102b30 182b27 163234 223027 12333a 1e3730 1b383c 183c42 204245 1c464c 26453a 2a4a49 234d52 355245 2a5458 295c61 345b5d 3d5d4f 306467 c54116 3b6364 366b6c 346f73 436e6b 3c7375 4c7668 3e7979 4b7a79 447f80 547f89 56857a 4d8887 478d90 5b8d86 5f8e9c 529493 6b9077 5c9792 819475 579e9d 66a59f 5da9a8 5bb1b3 6fb0ab 66b4b0 5bb8bb 6dbcb6 ff9f2f 71c1ba 78c7bc 82c4cf 78cdc4 79d1cf 7fe9ea 92e5dd 9fefec d8ebbf a7f4fb
```
**05 · Deep water and red glass**
```
06171c 091c21 0d242a 112e32 17373c 353235 612f28 1e4144 2d4643 274d4f 444745 275356 674741 804239 375957 2b5c61 4c5a4c ba3e22 475b5a 366464 685953 c44930 4b6a5e 855a56 396e71 546b6e 945f4b 41797b ab6052 50796e 657864 d05e48 9c6e60 488484 ff603d 7d8464 698977 4c9091 5b8d89 c9735d 72958a be8170 ff744b 9e8e70 65a097 58a5a5 d28770 9c9b82 8ca28b fe885d 77ab93 75afa5 f29574 ff9d2f ffa067 84c0b2 acb6a6 ffac8c 8cd7c8 b5d6b5 efd98e afedcd d1e9c7 affaff
```
**06 · Ashwood and amber**
```
161114 151621 221d22 1d2632 2e262a 263140 373033 43322d 413740 313b48 4d3933 6c3418 384452 5d4032 4c4444 424e5d 634a3c 514b69 734932 5d4f4d 4c5461 8b4824 854e35 505c6a 79553b 655a5a 915634 cf4622 556375 765e51 5f6774 a45d35 8a634e 677381 7c6f6d a06942 bc6536 707c8c 8e7768 b47547 a2795f ff661f 907e7c 7a8a9a cf7d4b be845d 999088 af9481 c09174 9299b0 ec894b d89463 99adc0 a6acb0 cbac98 ffa82b f6a662 e0ad82 b1b9c3 d4b7a4 d3cbbc ffc97e ffde60 fff8af
```
