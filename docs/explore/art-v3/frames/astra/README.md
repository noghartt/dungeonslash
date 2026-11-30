# Six plates from Gravenhold — Astra

A walk from the gallows, through the Ossuary, Cathedral and Abbey, to a fire where the sexton has put the spade down. These are concept frames, not changes to the game renderer. [Six 160×90 value studies](value-studies.png) preceded the paintings. Each final uses a single **640×360** lattice of opaque RGB pixels. The `@2x.png` companions repeat those pixels exactly. No imported imagery, models or captures.

| Plate | Scene, references and technique | What still falls short |
|---|---|---|
| [01 · Arrival: Gallows Turn](01-arrival-gallows-turn.png) | A lamp bearer approaches Gravenhold under the blood moon. The keep grows out of one stepped headland: its west wall descends to a switchback and the hamlet. Interlocking leaf lobes share a deep shadow; only the moonward tips catch gold. Refs 02, 04, 06, 13. | The roofs repeat more than houses built into a real hillside would. The moon has a conspicuous circular halo. |
| [02 · Great hall: Highwater Transept](02-hall-highwater-transept.png) | A punt passes a drowned bell. Paired spring stones, crossing, breach and punt retain the first painting’s layout. Flat flutes and chips describe stone above a tide stain; below it the same piers bend in the water. Backlit towers nearly dissolve into the far bank. Refs 10, 14. | The arcade is still too intact for a drowned ruin; compared with 14, there are few places where the silhouette itself has fallen away. |
| [03 · First-person exploration: Passage of Names](03-exploration-passage-of-names.png) | A brass lantern and a foreshortened blade bracket the Ossuary gate. Keyed planes separate cuff, knuckle, cap and wick. Empty niches give the skull courses breathing room; the perspective hand tablets lead through cool floor light. Refs 03, 09. | Too many skulls offer the same view of the socket. The gate reads sooner than the anatomy of the gripping hands. |
| [04 · Battle: The Choir Tax](04-battle-choir-tax.png) | The Cathedral toll keeper raises a pike; his hand reliquary projects towards the player. His socket, ribs, broken hem, links and knee hinge are drawn directly on the native grid. The axe porter leans into the sword lane while the distant cantor lifts both hands. The top and bottom iron strips remain clear. Refs 01, 11 and Mournfall. | The rose still competes with the skull for first attention. The rear ranks have less weight than the Mournfall foes. |
| [05 · Boss reveal: The Tide Dowager](05-reveal-the-tide-dowager.png) | The Abbess closes her fingers over the lantern bail. Red glass lights the cuff and one cheek against green clerestory light. Her train and anchor displace the water; the reflection uses the actual figure, including its pearls, face and flame, cut into horizontal steps. Refs 11, 14. | The wake reads better than the weight of the upper robe. The shoulder and crown are still formal and symmetrical. |
| [06 · Respite: The Wax Orchard](06-respite-wax-orchard.png) | A sexton warms a bare palm and a gloved one beneath hanging wax hands, hearts and eyes. The cold helmet dome turns at a hard brow, then the fire picks out the visor, mail, leather and fingers. Refs 12, 08. | The seated pose is legible but the knees feel posed rather than relaxed. The offering cord is easy to miss at play size. |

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

### Measurements

Whole native images, including 04’s HUD reservation. P5/50/95 and dark share use CIE L\*. Bands are `<10 / 10–20 / 20–35 / 35–55 / ≥55` (independently rounded percentages). E/C is mean lightness in outer 12% strips divided by mean central lightness. D25 is the share of gradient energy in the busiest quarter of 16×16 tiles. The last column measures how often a pixel matches its horizontal neighbour **exactly**, first pass → revision; it tracks removal of grain, not artistic quality.

| Plate | L\* P5 / median / P95 | L\* <4 | Bands % | E/C | Top/bottom | D25 | Colours | Equal neighbours % |
|---|---:|---:|---|---:|---:|---:|---:|---:|
| 01 | 9.7 / 24.3 / 56.9 | 0.00% | 9/28/35/21/7 | .51 | 2.01 | .49 | 64 | 67.1 → 80.9 |
| 02 | 4.1 / 18.8 / 67.2 | 0.00% | 28/29/20/15/8 | .19 | 1.62 | .54 | 64 | 49.5 → 69.9 |
| 03 | 4.6 / 21.3 / 46.6 | 2.42% | 19/26/36/18/2 | .28 | .81 | .56 | 47 master | 57.7 → 81.9 |
| 04 | 9.9 / 15.1 / 51.6 | 0.31% | 24/36/20/17/3 | .31 | 1.34 | .65 | 54 master | 70.5 → 81.9 |
| 05 | 6.6 / 21.0 / 49.0 | 0.00% | 20/29/32/15/4 | .29 | 1.41 | .70 | 64 | 68.7 → 76.8 |
| 06 | 8.9 / 23.0 / 48.2 | 0.00% | 8/35/34/21/2 | .41 | 1.11 | .47 | 64 | 65.9 → 77.6 |

### Repaint and verify

From this directory, with Python, Pillow and NumPy:

```sh
export PYTHONDONTWRITEBYTECODE=1
python3 studies.py
python3 plates.py        # optional plate numbers, e.g. 2 5
python3 audit.py
```

`studio.py` is the native-grid paint box. `landscape.py`, `headland.py`, `masonry.py` and `stonecuts.py` build the places; `figures.py`, `cutouts.py` and `graver.py` paint the actors and hand-scale details. `audit.py` uses the study’s `opus/measure.py` and `bands.py` and verifies the six opaque natives, palettes and exact 2× companions.

### Palette proposals (not changes to the master palette)

03 and 04 use only `src/render/pixel/palette.ts`. For the other four, 64 opaque RGB swatches per climate preserve transitions the master lacks: coral dusk, pale flood light, red glass in deep water, and ashwood in amber firelight. Sublinear frequency weights retain rare emissive swatches. Measured dark → light, hex RGB without `#`:

**01 · Coral dusk**
```
171013 1d1a1e 2f1a2f 282223 3a202f 2d282a 462437 342c23 372f35 412f38 3d3429 582c3c 3e3840 49373f 63303d 4a3a2f 543e4a 703745 4a424d 4f433f 5c4339 5a4352 803e4a a93b13 634a4f 66523c 8c454f 6a4e5d 984b50 715a42 9b4c5a 7d5759 765967 ab5057 a75261 7f5e73 906251 89636d 846779 be5a5c b75d67 936a7c 956c6a c2636d a27056 8f738a d76663 a17383 ce6973 af7a5e cd7553 ad7a83 d87079 a87e93 ed7168 c77b84 fe776e eb8561 f4922d fc878c ec9861 ff9c71 ffafab fed1ae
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
120e14 0f1829 1c181d 251d22 1d2633 29252a 352621 342c2f 26313e 4a2c22 413431 2d3949 383a41 523d34 394451 673b3c 623f28 4f4542 414e5d 60493d 7c472e 525157 704f3c 4c5a69 575b64 6a5a53 82583c bb4a22 9a523c 576574 65656d 876149 79665f 98643f 667482 986c51 787276 c3683b 917766 b07545 8b7c7a 738393 ad7a59 f57128 768ea9 a58770 c48758 b58c71 9a9289 db854a ac9b94 cd9876 dd9b5e ff9c35 96adc3 c4af9c e4aa79 f5ab5f f7b68a d2cbbc f5cea6 ffd266 f1e6e5 fff2ad
```
