# Six plates from Gravenhold — Astra

A walk from the gallows, through the Ossuary, Cathedral and Abbey, to a fire where the sexton has put the spade down. These are concept frames, not changes to the game renderer. [Six 160×90 value studies](value-studies.png) preceded the paintings. Each final uses a single **640×360** lattice of opaque RGB pixels. The `@2x.png` companions repeat those pixels exactly. No imported imagery, models or captures.

| Plate | Scene, references and technique | What still falls short |
|---|---|---|
| [01 · Arrival: Gallows Turn](01-arrival-gallows-turn.png) | The traveller’s hood, satchel, swinging cloak and lamp separate against the road. A wooded rock slope descends from the keep through fog to eleven houses, including an inn with lit windows and a low porch. Rounded leaf sprays leave sky between the forks. Refs 02, 04, 06, 08, 13. | The nearest buildings imply a settlement better than the distant roofs, which still share one pitch. The moon’s halo is conspicuously circular. |
| [02 · Great hall: Highwater Transept](02-hall-highwater-transept.png) | A punt passes a drowned bell. Paired spring stones, crossing, breach and punt retain the first painting’s layout. Flat flutes and chips describe stone above a tide stain; below it the same piers bend in the water. Backlit towers nearly dissolve into the far bank. Refs 10, 14. | The arcade is still too intact for a drowned ruin; compared with 14, there are few places where the silhouette itself has fallen away. |
| [03 · First-person exploration: Passage of Names](03-exploration-passage-of-names.png) | A brass lantern and a foreshortened blade bracket the Ossuary gate. Keyed planes separate cuff, knuckle, cap and wick. Empty niches give the skull courses breathing room; the perspective hand tablets lead through cool floor light. Refs 03, 09. | Too many skulls offer the same view of the socket. The gate reads sooner than the anatomy of the gripping hands. |
| [04 · Battle: The Choir Tax](04-battle-choir-tax.png) | The Cathedral toll keeper leans into a thrust, weight over the forward knee. The thin butt of the pike disappears behind the shield-side shoulder; its socket and ridged blade grow wider towards the player. His socket, ribs, broken hem, links and knee hinge are drawn directly on the native grid. The axe porter leans into the sword lane while the distant cantor lifts both hands. The top and bottom iron strips remain clear. Refs 01, 11 and Mournfall. | The rose still competes with the skull for first attention. The rear ranks have less weight than the Mournfall foes. |
| [05 · Boss reveal: The Tide Dowager](05-reveal-the-tide-dowager.png) | The Abbess closes her fingers over the lantern bail. Red glass lights the cuff and one cheek against green clerestory light. Her train and anchor displace the water; the reflection uses the actual figure, including its pearls, face and flame, cut into horizontal steps. Refs 11, 14. | The wake reads better than the weight of the upper robe. The shoulder and crown are still formal and symmetrical. |
| [06 · Respite: The Wax Orchard](06-respite-wax-orchard.png) | A sexton sits on a fallen wall stone, one elbow on the knee and chin against the glove. Only the bare palm reaches out. Cold light runs along the high shoulder and bowed helm, amber along the visor, wrist and palm. The wax offerings hang from an open fork. Refs 12, 08. | The straight far boot still feels rigid; the small wax eyes are hard to distinguish from the hearts at play size. |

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

### Measurements

Whole native images, including 04’s HUD reservation. P5/50/95 and dark share use CIE L\*. Bands are `<10 / 10–20 / 20–35 / 35–55 / ≥55` (independently rounded percentages). E/C is mean lightness in outer 12% strips divided by mean central lightness. D25 is the share of gradient energy in the busiest quarter of 16×16 tiles. The last column measures how often a pixel matches its horizontal neighbour **exactly**, first pass → revision; it tracks removal of grain, not artistic quality.

| Plate | L\* P5 / median / P95 | L\* <4 | Bands % | E/C | Top/bottom | D25 | Colours | Equal neighbours % |
|---|---:|---:|---|---:|---:|---:|---:|---:|
| 01 | 10.1 / 28.3 / 57.6 | 0.00% | 1/32/32/28/7 | .50 | 1.92 | .45 | 64 | 67.1 → 78.4 |
| 02 | 4.1 / 18.8 / 67.2 | 0.00% | 28/29/20/15/8 | .19 | 1.62 | .54 | 64 | 49.5 → 69.9 |
| 03 | 4.6 / 21.3 / 46.6 | 2.42% | 19/26/36/18/2 | .28 | .81 | .56 | 47 master | 57.7 → 81.9 |
| 04 | 9.9 / 15.1 / 51.6 | 0.31% | 24/36/20/17/3 | .30 | 1.34 | .66 | 54 master | 70.5 → 82.1 |
| 05 | 6.6 / 21.0 / 49.0 | 0.00% | 20/29/32/15/4 | .29 | 1.41 | .70 | 64 | 68.7 → 76.8 |
| 06 | 7.6 / 24.2 / 47.4 | 0.00% | 7/37/31/23/2 | .40 | 1.13 | .46 | 64 | 65.9 → 77.6 |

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
181013 1f1a20 2d1b29 292427 36212b 442536 332d30 3a2d24 402f3f 3a3536 5a2d3d 47353b 44382d 4a3944 6d3445 4f4035 494051 523f49 5a4150 753b43 6e422f 594c3e 82404b 614955 6c4d5c 844b2f 625366 924752 705544 725665 9a4d4d 80585b a4505e 845f47 7d5e67 9a5a41 766074 ae5654 856072 b65c67 bf5b5c 936b4f 8b6b78 c4646e 927283 a47554 9e7576 d76762 9d7888 d16c75 cd7353 b17d81 ed7168 aa8194 c67e83 d38269 fe776e fe8432 eb8561 fd888c fe9e56 ff9d70 ffafab febd79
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
161114 151621 221d22 1d2632 2c2528 352e31 263140 47342e 453346 323a47 453a39 6c3418 364352 593e33 474449 424e5c 574b48 514b69 634b3d 734932 4c5460 8b4824 844f35 505c6a 655956 7a5841 935633 cf4622 556575 5f6673 7a6359 916547 a56139 657280 787173 bc6536 8c7566 6f7b8a b07347 a2785f ff661f 958177 778798 ca7a49 c2855c 9b9288 bc9176 e5894e 9299b0 d59569 b49d92 9dacba b0aca8 f5a561 ffa82b d2af92 e1ad80 b1b9c3 d2cbbc ffc97e f5cea6 ffde60 f1e6e5 fff8af
```
