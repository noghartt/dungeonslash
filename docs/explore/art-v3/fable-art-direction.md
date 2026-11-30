# Art direction v3 — third report (Fable), art-direction lead

Answers `local/design-ref/v3/BRIEF.md`. Sections 1–8 were written **before** reading the other two reports
(`astra-technical.md`, `opus-art-direction.md`, `README.md`); section 9 is the second opinion on them.
Lead questions: Q1 (the look), Q3 (gaps), Q4 (great places), Q6 (originality), Q7 (rules v3), Q8 (study list).
Q2 and Q5 are answered briefly, as far as the rulings in section 9 need them.

Evidence: every reference (14 stills), the Mournfall contact sheet, three of its frames and 1:1 crops of its enemy
and gun, six integration shots and three media shots of our game, each looked at one by one; measurements on 26
frames (scripts in `/tmp/fable`, method in §1.1); 39 web pages read (§8), 22 quoted claims checked verbatim
against their pages (`fable/sources.jsonl`). Our own output only is committed:
`fable/value_plans.py` → `fable/value-plans.png` (six composition thumbnails, 100 % on the master palette),
`fable/dither-hatch.png`, `fable/value-plans.txt`.

Terms used throughout. **Stage**: the frame without the HUD strips (rows 17–289 of 360 in a fight). **Luma**:
Rec.601 on sRGB values, 0–1. **Brilliance**: the largest of R, G, B, 0–1 (what a saturated red or violet light is
judged by; its luma is low). **Near frame**: dark foreground shapes at the picture's edges (repoussoir).
**Destination**: the lit place the eye is led to (a door, a window, a shaft of light, the sky behind a landmark).
**Lattice**: the pixel grid an image is drawn on.

## 0. Verdict

1. **Our frames are not too bright, they are crushed.** The stage of a fight has a median luma of 0.04–0.065;
   the darkest references sit at 0.11–0.15, all fourteen at a median of 0.23. Four near-black colours (`stone[0]`
   ink, `stone[1]`, `night[0]`, `night[1]`) fill 65–70 % of our stage, ink alone 20–27 %. Style rule v2 #1 asked
   for "≥ 60 % in the darkest 3 steps"; it was obeyed and overshot, and it is the wrong lever.
2. **The references are lit from the far end; we are lit from the camera.** In 10 of 14 references the far plane
   (sky, mist, moonlit snow, a glowing arch) is the *lightest* large shape and the foreground is the darkest. Ours
   is the reverse: the hero's light falls on the nearest walls, fog pulls everything beyond 2.6 cells toward
   `night[2]`, and the far wall is the blackest thing on screen. This single inversion is most of "flat and small".
3. **What the user likes in the AI images is their painting, not their pixels.** Big value shapes, one dominant hue
   with one complementary accent, a tiny figure before a huge thing. Their pixels are defective (no stable lattice,
   mixed sizes). Target: true single-lattice pixel art at 640×360 with a painter's value plan.
4. **Compose shots, not rooms.** Twelve of the fourteen references are composed pictures, not captures of play,
   and a grid crawler whose hero stands still in a fight is the one kind of first-person game that can be
   composed like one. Every room archetype needs an authored arrival shot (camera cell, facing, horizon row, a
   four-value thumbnail). Six are drawn in `fable/value-plans.png`.
5. **Great places need a handful of renderer additions, not a new renderer**: a matte pass where the frame is
   void, fog that can go *lighter*, a horizon that tilts on entry, a planar water mirror; per-cell heights last,
   because the first halls do not need them (§9.3).
6. **Originality: stop wearing two other games' hats.** The tricorn-and-mask hunter is Bloodborne's cover; the
   capirote flagellant is Blasphemous' logo. Proposed identity: **the sexton** — the parish officer who digs the
   graves, rings the bell and keeps the candles. Three objects (bell, candle, spade), one shape (the coffin-lancet),
   one palette signature (tallow, verdigris, oxblood on blue-black), one lighting law (*one flame is yours; every
   other light belongs to the place*), one rendering signature (engraver's hatch instead of the Bayer checker).
7. **The open decisions are ruled in §9.4**: enemies as a relit volume body with authored head, hands and
   signature shape; 6 heads; the Ossuary descent as the first slice; the bell and the one flame as the hook; a
   value metric per plane in L\* with every light test in brilliance; the tricorn outfit and the capirote go.

## 1. Q1 — What makes the references work

### 1.1 Method

Looked first, measured second, and only where a number could settle a disagreement between the eye and a rule.
All frames reduced to 640 px on the long side (box filter). HUD cropped from Mournfall and from our frames.

* value: luma percentiles, share below 0.12 (≈ `stone[0–3]`, `night[0–2]`), share above 0.35 and 0.55, mean of an
  edge band (outer 16 % on each side) against the brightest 1/5 × 1/5 window, mean of the top / middle / bottom
  third;
* detail: gradient energy in 40 px tiles; which tiles are calm, how light they are, correlation of a tile's
  luma with its detail;
* hue: chroma-weighted share of twelve 30° hue bins among pixels with chroma > 0.10;
* our frames only: exact colour counts on the stage (they are 100 % palette);
* lattice: Fourier peak of the row / column edge energy on the lossless files.

### 1.2 Image by image

`p50 / p95` = median and 95th-percentile luma; `dark` = share below 0.12.

| Ref | What it is, on inspection | p50 / p95 / dark | Value plan | Hue plan | The device that carries it |
|---|---|---|---|---|---|
| 01 Mournfall | 3D arena; enemies are small pixel sprites (source ≈ 46 × 69 px; the skull is ≈ 1/5 of the height, the head *mass* with its hood ≈ 30 %; 5 materials × 3–4 tones) | .14 / .25 / 30 % | The world is one narrow dark-grey band (luma .08–.25; blacks are *lifted*, 5th percentile .083). Enemies, gun and HUD hold everything above it | World: 3 % of pixels have any chroma. Crimson robes and one green fire carry all colour | Subject separated from world by chroma and by value range, not by darkness |
| 02 forest path | High-detail pixel painting (387 px file) | .14 / .38 / 45 % | Pines = black frame (≈ half the picture); lit path; pale mountain; mid-dark sky still *lighter* than the trees | Rust-orange path and trunks against slate-teal sky (69 / 31) | One axis: path → figure → lantern → mountain → moon. Figure is 6 % of the height |
| 03 crawler | True low-res texture-mapped corridor, view ≈ 213 px wide | .24 / .63 / 22 % | Hands brightest and simplest; walls mid; corridor darkens with distance | Orange hands against green-blue stone | View models are the two most saturated shapes on screen, 5–6 colours each |
| 04 Shadowglass | 3D rendered on a ≈ 400 × 225 lattice with a painted sky | .26 / .88 / 25 % | Near canopy near-black (edge band .23), centre .50, sky window .86 | Pink-gold sky, violet sea, green frame | Frame-in-frame; castle is a hazed mid-value silhouette on the right third |
| 05 snow canyon | Pixel painting | .19 / .67 / 40 % | Inverted: sky darkest (top third .08), snow lightest (bottom third .46) | 100 % cyan-azure, one rust accent (the horse) | A "V" of canyon walls points at a rider 2 % of the height; the only warm thing is *you* |
| 06 castle | AI "pixel" image, no stable lattice | .23 / .47 / 30 % | Mid-grey castle backlit by a salmon sky; ground darkest | Slate-indigo + salmon (34 / 44); stone looks green by contrast | Low eye: sea horizon 70 % down, towers cross it. The gate's red glow repeats the sky |
| 07 katana | AI video frame; blade drawn coarser than the field | .23 / .48 / 21 % | Lightest band at the horizon behind a dark pagoda | 99 % crimson, the blade the only cyan | View model = the complement of the world; it also is the leading diagonal |
| 08 hooded figure | AI "pixel", mixed pixel sizes | .37 / .95 / 27 % | Black figure on the *lightest* area of the picture (mist .90) | Grey-green mist, pink blossom accents in the frame | Contre-jour: the subject is the darkest shape, the ground behind it the lightest |
| 09 street | AI video frame | .15 / .61 / 46 % | Near house black with one flame; lit cobbles; cathedral pale and high | Violet shadow against yellow-green light | The destination stands *above* the street, top right; the sword points at it |
| 10 great tree | Digital painting, not pixel art | .40 / .83 / 10 % | Dark ledge and figure, radiant centre | Teal against gold | The subject is too big for the frame; rays from one point; figure 8 % of the height |
| 11 wizard | AI "pixel", low-res frame | .11 / .41 / 55 % | Fireball .49 on a .12 surround (ratio 4.1); robe mid; hall dark blue | Violet robe against orange fire, blue hall | Enemy at bust length (≈ 90 % of the height); three warm lights in a triangle |
| 12 campfire | Ink-and-flat-colour illustration with hatching | .25 / .67 / 11 % | Moon and fire lightest; plum darks; no black | Plum to orange (99 % warm), grey armour the neutral | A moon 30 % of the picture's width; hatch lines model the bark |
| 13 graveyard | AI "pixel" | .23 / .78 / 19 % | Black tomb and tree; lit grass; cathedral as a flat 2-value silhouette; pale sky | Near-greyscale (3 % chroma) with yellow grass and red dots | Far plane in two values only; figure dark against fog |
| 14 drowned ruin | AI "pixel" | .17 / .44 / 8 % | No black at all (5th percentile .11); mist behind the temple, repeated in the water | 89 % teal, green weed, one red flower | The light shape appears twice (sky and reflection); water is horizontal dashes |

### 1.3 As a whole: seven laws

1. **Full range, few groups.** Median luma 0.11–0.40 (median of the set 0.23), 95th percentile 0.25–0.95 (median
   0.62), share below 0.12 between 8 % and 55 % (median 26 %). None of them is a black picture. "Dark" is carried
   by *where* the darks are (the frame, the ground) and by low chroma, not by quantity.
2. **Backlight.** The lightest large shape is behind the subject or at the end of the path (02, 04, 06, 07, 08,
   09, 10, 12, 13, 14). The subject is a dark mass against it (08, 13, 10) or is lit by a second, local, warm
   light (11, 12). Only 03 and 05 light the near ground.
3. **Calm light, busy dark.** The quiet areas are the light ones — sky, mist, snow, water (mean luma of the calmest
   quarter of tiles: .42–.48 in 04, 08, 13). The dark frame carries the busy silhouettes: leaves, branches,
   rubble. Detail is not "where the light falls"; it is in the edges of the dark shapes.
4. **One hue owns the picture, one complement accents it.** 05: cyan + one rust horse. 07: crimson + one cyan
   blade. 14: teal + one red flower. 06: two hues, nothing else. The accent is small (≤ 5 % of the area), is the
   most saturated thing, and sits on the subject or in the player's hand.
5. **Depth in planes that get lighter and plainer.** Each plane further back has fewer values (the cathedral in
   13: two), less contrast, and moves toward the sky's hue and value. Slynyrd states the same rule for pixel
   backgrounds: "saturation reduces with each receding plane, while lightness increases … the hue shifts more to
   the color of the sky" (Pixelblog 62, §8).
6. **Scale is told by three things together**: a human figure 2–8 % of the picture's height, a thing cropped by the
   picture's edge because it does not fit, and a horizon placed low (06, 09, 10: we look up).
7. **A line leads in.** A path, a canyon, a blade, a row of lights starts at the bottom edge and ends at the
   destination.

### 1.4 True pixel art, 3D-pixel, AI "pixel style"

| Kind | In the set | How to tell | What it implies for us |
|---|---|---|---|
| True pixel art on one lattice | 03; the Mournfall enemies (each on its own lattice, scaled) | A stable period in the edge spectrum; a few ramps; every cluster placed | This is the craft target. Our frame already has the property that matters: world, actors, hands and UI on one 640 × 360 lattice (ADR 0025) |
| 3D rendered on a low-res lattice | 04 (≈ 400 × 225); Mournfall's world | Stable lattice, perspective exact, texture detail sub-pixel far away | What our raycaster already is. Lesson from 04: it looks like a painting because of the *sky matte and the frame*, not because of the technique |
| AI or filtered "pixel style" (provenance as given in the brief; a lattice test shows the defect, not the author) | 06, 08, 13, 14 (stills), 07, 09, 11 (video frames) | No stable lattice, pixel size differs between objects (07: blade coarser than leaves; 08: 4 px against 8 px), gradients of 20+ tones inside one "pixel-art" surface, glyph-like nonsense detail | Use as **composition and colour keys only**. Never as texture or sprite source without re-drawing on our lattice and palette |
| Painting / illustration | 10, 12, and 02 / 05 in spirit | Brush or ink shapes, soft or hatched edges | Take the value plans, the hatching (12), the oversized moon |

Which one to target: **true pixel art, one lattice, master palette — painted like the right-hand rows.** The user's
taste is consistent across all four kinds, so the lattice is not what he responds to; the picture-making is. The
mixed-lattice look is also the one thing in the set that reads "generated" at a glance, cannot be animated
consistently, and cannot carry a wound state or a severed limb. Two measurable guards for anything authored
outside code (rule v3 #26): lattice test (one period, the frame's own) and 100 % palette with ≤ 1 % orphan pixels
(a pixel with no 4-neighbour of its own colour).

What "painted" means in pixels, concretely: organic cluster edges instead of rectangles and capsules; four tones
per material with a cast shadow instead of two tones and a bevel; a far plane in two values; a sky. Our code today
draws with `fillRect`, `capsule`, `fillPolygon` and `hash3` noise (for example `env/hamlet.ts`, `env/abbey.ts`):
axis-aligned, symmetric, evenly dense. That is the "programmer geometry" tell, and it is independent of whether
art is code.

## 2. Q2 — Mournfall, as an art director sees it (short)

* **Why it reads**: the world is a grey stage (3–5 % chromatic pixels, luma .08–.33) and the enemies are the only
  saturated, full-range things on it. Each enemy is one identity hue + bone + dark metal, about 5 heads tall by
  its skull but with a head mass (hood included) of 30 % of its height, big hands, a mass of cloth. At 46 × 69 source pixels every cluster is a
  decision; scaled 4× on screen it looks crafted. Ours spends 194 px of height on thin tubes (§3, gap 4).
* **Why it is weaker than it first looks**: 40 % of a frame is empty sky and empty floor; there is no near frame,
  no destination, no composition (the camera roams). Three pixel densities meet (sprite, world, gun), and the
  sprites ignore the world's light, so they sit on the picture like stickers. The gun: in the still it lies on a
  ≈ 3 px lattice (Fourier peak 3.02 px on a gun-only crop, 1914 / 3 ≈ 638 columns), in the video it is smooth;
  either way it is a many-tone painting, not palette art.
* **Borrow**: subject / world separation by chroma; one identity hue per enemy family; mass and bigger heads; one
  accent light colour that marks places (their green fire); numerals large, labels small.
* **Avoid**: unlit sprites; mixed densities; a vector serif HUD over pixels; "skull on everything" as ornament
  (it is the default output of every image model and belongs to nobody).

## 3. Q3 — Gap analysis, ranked

Measured on our stage crops; references in brackets.

| # | Gap | Evidence | Cause in our rules / code | Fix |
|---|---|---|---|---|
| 1 | **Crushed values.** The picture lives in four near-blacks | Fights: median .043–.065 [.11–.40], 95th percentile .20–.37 [.25–.95], below .12: 79–91 % [8–55 %]. Exact counts on `final-fight-hunter`: 3 colours cover 50 % of the stage, 9 cover 90 %; `night[1]` 23 %, ink 21 %, `stone[1]` 13 %, `night[0]` 13 %. Ink is 20–27 % of every fight stage although §12 says "no pure-black architecture" | v2 #1 ("≥ 60 % in the darkest 3 steps"); `sceneLook()` scales the ambient by 0.68 (`src/render/scenes/fp/common.ts:18`); void pixels are painted `voidColor` | Rule v3 #1: a band, not a floor (median .10–.20, below-.12 share 35–65 %, steps 0–1 ≤ 30 %). Ambient back to ≥ 1.0 × with the blue kept; void is never ink where a matte can show |
| 2 | **No backlight, no destination.** The far end is the darkest plane | Thirds (top / middle / bottom) .05 / .09 / .08; brightest window .16–.25 luma in ordinary fights [.36–.90]. Calm tiles are black (.03) [.16–.48 in 8 of 13]; luma and detail correlate at +.85–.89 [−.25 … +.5]: nothing unlit has any form | Fog starts at 2.6 cells, ends at 7.9, 88 % toward `night[2]` / `violet[1]` (`placeFog`, `fp/scenes/rooms-atlas.ts:22`); rooms are 6–8 cells long, so the end wall is ≈ 70 % fogged to luma .11. The hero light is a pool at the eye, radius up to 5.7 cells (`scenes/fp/hero.ts:220`), so the *nearest* walls are the brightest stone (see the tan columns of `final-room-crimson_cathedral`) | A lit destination in every shot (v3 #20). Fog toward a lighter haze in halls and exteriors (v3 #5). Hero light shaped forward: side walls within 1.5 cells stay ≤ band 3 |
| 3 | **The space is a box.** No height contrast, no opening, nothing beyond | One `wallHeight` per map (`fp/core/map.ts`), 1.6–2.85 by room type; halls 3 cells wide; void = flat colour (`fp/core/compose.ts:217`); no sky pass. `final-room-drowned_abbey` is a brick alcove: nothing is drowned | The renderer has no per-cell height and no backdrop | §4.5: five additions. Until then even one `u` (open ceiling) cell with a matte behind it changes a room |
| 4 | **Figures are mannequins.** Thin, evenly lit, 7.5 heads | Native crop of the rank-1 skeleton: limbs are constant-width tubes in one tone with a light edge; no cast shadow; head 26 px of 194. The acolyte and the zealot at rank 2 are brown-violet on black. Mournfall's hooded skeleton fills about half of its bounding box; ours about a quarter | v2 #9 (7–7.5 heads); 2-tone `MAT` shading; actors relit by a world whose ambient is ×0.68 and fogged from 2.6 cells; rim is 1 step, 1 px | v3 #9 (6 heads, mass), #12 (four tones, one cast shadow, a rim from the place's light on the back edge), actors exempt from fog up to rank 4 |
| 5 | **View models are the darkest, flattest, most intrusive shapes.** | `final-fight-hunter`: the pistol and sleeve are large polygons of 2–3 dark tones and cross the rank-1 enemy's legs; `final-gore`: the sword arm covers the centre of the frame. In 03, 07, 09, 11 and Mournfall the hand prop is the most saturated, most detailed, brightest foreground object | v2 #1 puts "the view-model glove" in the darkest plane; v2 #18 caps it at `stone[5]` / `rust[3]` | v3 #18: the hand prop belongs to the subject plane; a "duel box" it must stay out of at rest |
| 6 | **One hue.** Indigo plus bone | Chromatic pixels 10–18 % of a fight stage, half of them azure; the warm share is the enemy's bone and loincloth | No rule gives a place a second hue or an accent; v2 #2 confines saturated warm to torch radii that are tiny on screen | v3 #23: a triad per biome (dominant / secondary / accent ≤ 6 %) |
| 7 | **Texture as wallpaper.** One 64 × 64 tile at one density on every wall | `final-room-ossuary`: the same brick course on three walls and the ceiling; specks of lighter mortar read as noise; no pier, plinth, string course or niche rhythm | v2 #19 sets a *minimum* detail budget per 8 × 8 px and no macro tier | v3 #19: bays of three cells (pier / panel / niche), stains larger than a tile, micro-contrast ≤ 1 step off the focus |
| 8 | **The UI sits on the picture.** | The event panel covers the top-centre — the vanishing point and everything a tall room would show — in all three room shots; the fight deck takes rows 290–360 as flat dark rectangles | Layout, not art rules | v3 #24: panels dock to a side third; the destination box is never covered |
| 9 | **Nothing is small and far, nothing is huge.** | Props are furniture at human scale within 5 cells | No rule | v3 #21 |
| 10 | **Gore reads as confetti.** | `final-gore`: single-pixel red dots across a third of the frame, bone gibs as straight sticks | v2 #15 describes the right shapes; the frame does not show them at this distance | Clusters ≥ 3 px with a dark core at rank 1; fewer, larger, slower |
| 11 | **Biome identity rests on textures alone.** | The abbey frame differs from the ossuary frame by teal mortar | — | Each biome gets a light direction and a spatial idea (§4), not only a tile set |

What is already right and must be kept: the single lattice; native art per rank (the Shadowglass developer
arrives at the same need: "characters and objects sometimes have to look very different far away than they do up
close … That means multiple versions of assets"); stepped light; the material-preserving relight; blood as the
most saturated colour; the title screen, which is our one true vista (moon behind the cathedral, a small hunter)
and already follows laws 2, 6 and 7.

## 4. Q4 — A catalogue of great places

Format per shot: **H** horizon row (of 360; 172 is level), **frame** near shapes, **light** the destination and
its colour, **scale**, **backdrop**, **needs** (renderer items of §4.5). Every hall has a second framing for the
fight: the same shot at horizon 172, the enemy ranks (1.5–4.5 cells) standing between the camera and the
destination (beyond 6 cells), so that the place is the fight's backdrop and its light is the enemies' rim. Thumbnails of six of them:
`fable/value-plans.png` (order: O1, O2 / C1, A1 / A2, V1), measured in `fable/value-plans.txt`: median luma
.10–.18, below-.12 share 44–66 %, focal brilliance .49–.59 at 3.4–4.3 × the edge band. They are plans, not art:
flat shapes without lit detail, so the two darkest (C1, V1) sit a point over rule v3 #1's dark share and under
its 95th percentile.

Real places are named as models because they are public, specific and not another game.

### 4.1 The Ossuary — low, warm points in cold stone; light falls *down a shaft*

| Shot | Composition |
|---|---|
| **O1 The Charnel Well** (great hall) | Seen from the mouth of a 1-unit tunnel into a shaft 3 units high. **H** 172 rising to 235 over 600 ms on entry (the look up). **Frame**: the tunnel's arch, 30–35 % of the stage, with a warm rim from the hero's flame on its inner edge. **Light**: the moon itself in an oculus; one hatched cold shaft down the middle landing on a pyramid of bones; a bone chandelier hangs *in* the shaft as a dark shape (model: Sedlec — "a chandelier of bones … hangs from the center of the nave with garlands of skulls draping the vault"). **Scale**: candles on three ledges, smaller with height (≥ 20 points); one figure on the far side at ≤ 50 px. **Backdrop**: the oculus (matte). **Needs** R2, R5, R6, and R1 or the cheaper frame of §9.3.6 |
| **O2 The Long Gallery** (the vista a catacomb can have) | Fourteen cells of burial shelves, 1.25 high. **H** 176. **Frame**: a toppled coffin lid bottom-left, a hanging chain right. **Light**: a pale door at the vanishing point (the Well beyond it), each slab of depth one step *lighter*; candles alternate sides and converge on the door. **Scale**: a figure crosses the door once as you arrive (≤ 24 px). **Needs** R3 only; buildable today |
| **O3 The Bone Chapel** (boss room) | Two units high; the chandelier at 1.5 units wide over the arena; the back wall carries the parish arms in bone (spade and bell — ours, where Sedlec has the Schwarzenbergs'); garlands of skulls sag from the vault to the piers. **H** 200. **Light**: the chandelier's ring of candles is the only warm light and hangs above the boss, so the boss is lit from above and behind. **Needs** R1, R7 |

### 4.2 The Crimson Cathedral — tall; light is coloured and lies *on the floor*

| Shot | Composition |
|---|---|
| **C1 The Nave of Glass** (great hall) | The Sainte-Chapelle idea: "walls, which appear to be almost entirely made of stained glass". Lancets 3 units tall between thin dark piers on both sides. **H** 235 (two thirds down: 65 % of the stage is wall and vault). **Frame**: two column bases at the edges, a censer on its chain top-left. **Light**: the rose over the altar at the vanishing point (the largest emissive); crimson and violet patches of light on the floor, lancet-shaped, leading to it. **Scale**: rows of kneeling figures 6–10 cells away, 4–12 px. **Needs** R1, R8 |
| **C2 The Bleeding Reredos** (boss) | Behind the altar a saint 3–4 units tall whose head is cut by the top of the frame; a single lancet behind the head as a halo; blood from the hands runs in floor channels *toward the camera* (leading lines with a wet glint). **Frame**: we look through a wrought-iron rood screen (a see-through thin wall, which the raycaster has). **H** 215. **Scale**: the boss at its feet. **Needs** R1, R7 |
| **C3 The Great Thurible** (the crossing) | A censer the height of a man swings across the transept on a rope from the lantern tower (model: the Botafumeiro, 1.93 m, swinging at up to 68 km/h). Its ember is a moving warm-crimson light; its smoke trail is hatched. **H** 245. The one hall whose focal point *moves*; in a fight it passes behind rank 4 every four seconds. **Needs** R1, R7, a pendulum billboard with an `FpLight` |

### 4.3 The Drowned Abbey — light comes *from below*, and everything exists twice

| Shot | Composition |
|---|---|
| **A1 The Cistern Nave** (great hall) | Model: the Basilica Cistern, "a forest of 336 marble columns, each 9 metres high", standing in water. Thin columns every 2 cells, 2 units tall, in black water that mirrors them: the room reads 4 units tall for the price of 2. **H** 172 (the far edge of the water is the picture's middle; the thumbnail mirrors about the horizon for simplicity, the renderer about each waterline, R4). **Frame**: a dark arch and hanging weed. **Light**: a breach in the vault at the vanishing point, pale teal, repeated in the water; ripples of light on the *vault* (caustics). **Scale**: a monk waist-deep with a taper, and his reflection. **Needs** R1, R3, R4 |
| **A2 The Drowned Belfry** (vista) | Through three broken cloister arches: left the moon and its road of light on the water, centre a bell tower standing alone in the sea (model: the Kalyazin belfry, which "continues to tower above the waters"), right a boat with the one warm point. **H** 172. **Frame**: the arcade itself, ≈ 40 % of the stage. **Backdrop**: sky, sea, tower as three matte planes. **Needs** R2, R4 |
| **A3 The Chapter House at high tide** (boss) | An octagon around one central pier that fans into the vault (English chapter houses: "octagonal and other near-circular plans are an English speciality"), knee-deep. The Abbess's bells hang from the ribs at different heights; tide lines band the walls (`limpet_course` exists). **Light**: the Pearl under the water lights faces from *below* — the only biome lit upward. **H** 205. **Needs** R1, R4, R7 |

### 4.4 Gravenhold and the roads

| Shot | Composition |
|---|---|
| **V1 The Causeway** (arrival) | **H** 225: 60 % sky. The cathedral on its crag in the right third, standing *inside* a blood moon ≥ 64 px across (the title screen's idea, kept). Four planes: sky, far hills, crag, hamlet. **Frame**: two gate posts and a lantern on a beam. **Line**: the road from the bottom edge to the gate. **Scale**: the gravedigger with a lantern on the road, ≤ 30 px; lit windows. The matte exists (`fp/env/causeway.ts`); it needs re-composing to this plan. **Needs** R2 |
| **V2 The Climb** (street) | Reference 09's idea. A street of leaning houses, the near-left wall black with one torch; the west front rises above the roofs at the top of the street behind two planes of haze. **H** 250. **Needs** R1, R2 |
| **V3 The Lych-gate** (the dungeon's mouth) | A roofed churchyard gate ("lych": corpse; the "lych bell" was "the hand-bell rung before a corpse") frames a slope of graves covered in hundreds of grave candles, the ossuary door glowing cold beyond. The sea of small warm lights is our candle motif at the scale of a landscape. **H** 190. **Needs** R2, many emissive points (cheap) |

### 4.5 What the renderer must do

| # | Addition | Used by | Where it lands | Size |
|---|---|---|---|---|
| R1 | **Per-cell wall and ceiling height**: a tall cell seen over a low one, a tunnel opening into a hall | O1, O3, C1–C3, A1, A3, V2 | `fp/core/map.ts` (`wallHeight` → per cell), `raycast.ts` (keep casting past walls lower than the tallest, as it already does past see-through texels), `world.ts` (`rasterWalls`, `rasterFlats` per-cell `ceilH`) | The large one |
| R2 | **Matte pass**: where the G-buffer is void, sample a backdrop made of 2–4 planes indexed by facing (four views, we turn in 90° steps) with a few pixels of parallax per step | O1, A2, V1–V3 | `fp/core/compose.ts:217` (today `out[i] = voidColor`) | Small |
| R3 | **Fog that can go lighter, on a chosen ramp** | O2, A1, all exteriors | `fp/core/fog.ts`: `nearestOwnOrStone` only knows the pixel's own ramp and `stone`; add the fog's ramp (`night`, `teal`, `violet`) | Small |
| R4 | **Planar water mirror**: a floor pixel flagged as water shows what stands above it, flipped about the foot of the wall that ends its column, one step darker, rows shifted into dashes | A1–A3 | A pass over the G-buffer: for water pixel (x, y) the source row is 2·(horizon + eye·focal / `columnDepth[x]`) − y (`gbuffer.ts` already keeps `columnDepth`); billboards mirror about their own foot row. The axis is the object's waterline, which tends to the horizon only far away | Small |
| R5 | **Horizon per shot, animated on entry** | O1, C1 | `Stage.reframe(w, h, horizon)` exists (`fp/scenes/kit.ts:159`); add the stepped tilt | Tiny |
| R6 | **Shafts in world space, behind actors**, drawn with the hatch | O1, C1 | fx layer; the side view had them | Small |
| R7 | **Tall and hanging billboards** (statues 3–4 units, chandeliers, bells), allowed to leave the frame | O3, C2, C3, A3 | sprites; check clipping at the top edge | Tiny |
| R8 | **Window light on the floor**: lancet-shaped coloured patches | C1 | emissive-tinted floor decals plus one tinted area light per bay | Small |

**Recommended path: keep the raycaster.** Everything above is 2.5D. Real 3D (WebGL, a low-res target) would buy
free cameras, which this game does not have, and would cost the single lattice, the deterministic CPU frame and
the relight. The game's constraint — a still camera at a known cell — is the reason it can look like the
references at all (§0.4).

## 5. Q5 — Pipeline, the art director's position (short)

* What ADR 0002 protects is worth keeping: deterministic, palette-locked, reviewable, no borrowed assets. What it
  costs is visible in gap 4 and in §1.4's last paragraph: figures and buildings drawn as geometry and noise.
* **Position**: keep the *properties*, drop the monopoly of the *method*. An asset is admissible if it is on the
  640 × 360 lattice, 100 % on the master palette, reproducible from the repository, and ours. Where its pixels come
  from — a generator in TypeScript, a hand-placed indexed bitmap, a generated image redrawn and snapped — is a
  per-asset choice judged by the result. Light, fog, relight, fluids, particles, wound compositing and mattes'
  parallax stay runtime code: that is what code does better than any artist.
* **Bake at build time** whatever does not depend on run state, so entering a level no longer costs seconds of
  generation (ADR 0025's warm-up).
* For enemies: the rig, the wound system and the gibs are the asset that took the work and they are good; the
  *part pictures* hung on the rig are the weak link. Change the parts, keep the rig (section 9 rules on how).

## 6. Q6 — Originality

### 6.1 What each inspiration owns

| Game | Its signature (what a screenshot is recognised by) | Source | Take | Leave |
|---|---|---|---|---|
| Darkest Dungeon | "Dark pooling blacks, gritty, loose coloring, and a flat overall style"; hard-edged ink; heroes with shadowed eyes; ≈ 5 heads with "a pinch of 'cute' — to help make the characters iconic"; red, black and parchment; the torch meter. Sources named by its artist: illuminated manuscripts, medieval woodcuts, Dürer, Mignola | Bourassa, Game Developer and Mash Those Buttons interviews | Light as a resource shown in the picture; iconic proportions | Comic ink line, eyeless faces, the red-black-parchment trio |
| Bloodborne | A Victorian-gothic city whose "architecture as a collective entity clamors for space"; spires on everything; the hunter: tricorn, half-mask, caped coat, saw and pistol; eyes and insight; pale moon to blood moon | Kill Screen (Barzan) | Verticality; the destination towering above the street | The hunter's outfit; eyes as a sigil; trick weapons |
| Blasphemous | Seville's Holy Week turned into a game: the thorned conical helm; Murillo, Goya, Ribera, Velázquez, Zurbarán; gilt altarpieces; weeping statues; executions | Cabeza in Frieze and game-news | Looking at *one* real devotional culture closely instead of "gothic" in general | The capirote, thorns, penitence as the theme |
| Barony | Blocky, bright, readable first-person co-op; charm by chunkiness | baronygame.com | The lineage (first-person roguelike), nothing visual | — |
| Mournfall | Pixel billboards in a grey 3D arena, green ghost-fire, a skull gun | §2 | Chroma separation | Skulls as default ornament |
| Others worth knowing | Fear & Hunger (limb loss and dread as system, murky hand-drawn dungeon); Lunacid (first-person dark fantasy "inspired by Shadow Tower and King's Field"); Project Shadowglass ("walking inside a piece of 2D pixel art") | Wikipedia, Steam, 80.lv | F&H: our mechanical cousin — do not share its brown murk. Shadowglass: sky, frame, assets per distance | — |

Their common method is the lesson: each took **one specific, real visual culture** and stayed inside it. Ours is
currently "gothic in general" plus two borrowed costumes.

### 6.2 Ours: the sexton

A sexton is "an officer of a church … charged with the maintenance of its buildings and/or an associated
cemetery": he digs the graves, rings the bell, trims the candles. The game already says this without having
drawn it: the Gravedigger's Gate, the gravedigger origin and his shovel, the Return Bell, the torch that burns
down, the Chapel of Ash, a monk with a bell flail, an Abbess with bells. The identity is not a new story; it is
the existing one made visible.

| Hook | Proposal | Measurable form |
|---|---|---|
| **Three objects** | **Bell, candle, spade** (with the coffin as the spade's product). They recur at every scale: icon, hand prop, room furniture, architecture, boss | v3 #25: every shot shows at least one of them at prop scale or larger |
| **Hand prop** | The **lych-lantern**: a lantern in the profile of a handbell, the flame where the clapper would be. It is the light meter, in the hand, and the Return Bell's sibling | The only `gold[6–7]` in a frame besides candles |
| **Hero silhouette** | The **candle-brim hat** in place of the tricorn: a flat wide brim with three to five candle stubs and wax run over the edge. Goya painted himself in one: "his night painting hat, affixed with a 'halo' of candles". It shows the light meter on the hero's head in every portrait | Brim ≥ 1.6 heads wide; stubs burn down with the meter's five bands |
| **Shape** | The **coffin-lancet**: a pointed opening made of straight cuts — an elongated hexagon, shoulders at a quarter of its height — for everything that is the village's, the hero's and the UI's (doors, niches, slots, plates, shields). Curved stone tracery (ogee, trefoil, rose) is reserved for what is sacred and hostile. Carpentry against masonry | UI and village: no curved outlines; dungeon sacred architecture: no chamfered arches |
| **Palette signature** | **Tallow, verdigris, oxblood on blue-black.** All metal of the world is green bronze (`teal[2–5]` with `sick` streaks): bells, doors, clasps, statues, with green tears running down the stone below each. Clean steel exists only in the hero's hands. Gold exists only as flame. Wax-white (`bone[6–7]`) is the one pale solid | `steel[5–8]` only on view models and hero-side UI; `gold[5–7]` emissive only (already v2 #4) |
| **Material motif** | **Tallow**: generations of candles have built flowstone of wax down ledges, skulls, saints. Where there is wax, it is (or was) safe | Wax runs on ≥ 1 ledge per lit shot |
| **Lighting law** | **One flame is yours.** The only warm light the player does not find burning in a safe place is his own. Every other light belongs to the place and has the place's hue: moon-pale in the Ossuary, crimson in the Cathedral, sea-green from below in the Abbey. Nothing hostile glows warm. In a fight every enemy is therefore warm on the planes that face you and rimmed in the place's colour from behind: the two lights are the two sides | v3 #2 and #12 |
| **Rendering signature** | **Engraver's hatch** instead of the Bayer checker on light-band edges, fog steps, skies and shafts: 45° lines, period 4 px (`fable/dither-hatch.png`, used in all six plans). Dürer, Holbein's Dance of Death ("technically the most marvelous woodcuts ever made"), Doré. Darkest Dungeon cites woodcuts and draws comic ink; nobody in the set hatches | v3 #13; an experiment with a gate, not a certainty |
| **Sigils** | Parish: spade and bell under a crescent. Blood cult: the **wound** — a vertical almond (the side-wound of late-medieval devotional images) — in place of the eye, which is Bloodborne's | No eye sigils |

One sentence for the pitch: *a sexton's candle in a bone-white, blood-glass, drowned world.*

## 7. Q7 — Style rules v3 and the vertical slice

### 7.1 Deltas to `docs/ART_DIRECTION.md` §0 (v2)

Rules not listed stand as written. Numbers are measured on the stage (HUD excluded) of the final frame.

| v3 # | Status | Rule |
|---|---|---|
| 1 | **replaces v2 #1** | **Value plan.** Four planes in this order: *near frame* (darkest), *subject*, *mid*, *destination* (lit; the lightest large shape unless the subject carries the light). Median luma **0.10–0.20**. Share below 0.12: **35–65 %** (v2 produced 79–91 %). Colours of steps 0–1 of `stone` and `night`: **≤ 30 %** (today 65–70 %); ink ≤ 5 % outside outlines. 95th percentile ≥ 0.40. One connected light shape ≥ 2 % of the stage whose brilliance is ≥ 0.50 and ≥ 3 × the edge band's. Tunnels (height ≤ 1.25, no opening) may drop the median to 0.08. Numbers hold at light ≥ 76; in the lower bands the median may fall with the hero's flame, the destination stays |
| 2 | amends | **Two lights, owned.** Warm (`gold`, `rust`, tan) is the hero's flame and votive candles only. The second light is the place's: Ossuary `night` / `teal`, Cathedral `blood` / `violet`, Abbey `teal` / `sick` from below. Hostile emissives never use `gold` |
| 5 | **replaces v2 #5** | **Atmospheric perspective has a direction.** In halls ≥ 6 cells deep and in all exteriors each cell of distance moves colour toward a haze that is *lighter* than the near frame (`night[4–6]`, `violet[3]`, `teal[4]`). Only tunnels fog toward dark, and they still end in a lit destination. From 4 cells on: silhouettes and light only (kept). Actors are exempt from fog up to rank 4 |
| 8 | amends | **Horizon per shot**: tunnels 172–180, halls 205–250 (we look up), pits 110–130. A hall's horizon moves from 172 to its value in ≤ 6 steps over ≈ 600 ms on entry |
| 9 | **replaces v2 #9** | **Proportions carry rank.** Humans **6 heads**; grunts and common undead 5–5.5; elites 6.5 with shoulders 2.3 heads; bosses ≥ 7. Hands 0.8 head, weapon heads × 1.25. Head at ranks 1–4: 32 / 20 / 14 / 11 px (v2: 26 / 16 / 11 / 9). Silhouette covers ≥ 45 % of its bounding box (≥ 33 % for bare skeletons, which therefore get a shroud, a shield or a hood) |
| 11 | amends | **Selective outline**: ink on the shadow side and underside; on the lit side the darkest step of the adjacent material. Ranks 3–4 as in v2 |
| 12 | amends | **Form and rim.** Four tones per material (shadow, mid, lit, accent) and ≥ 1 cast-shadow shape per figure (head on chest, arm on body). Every actor carries a 1–2 px rim in the place's light on its back edge, on both sides when the destination is behind it |
| 13 | amends | **Hatch, not checker**, on light-band edges, fog steps, skies, shafts: 45°, period 4, ≤ 3 levels between neighbouring steps. Bayer only for stipple transparency. Never on faces, hands, view models (kept). Adopted only if it passes the slice's review at 1 × and 3 × |
| 18 | **replaces v2 #18** | **The hand prop is a subject.** ≥ 5 ramp steps, a highlight of luma ≥ 0.6 on metal, glove up to `stone[7]` / `rust[5]`, the densest detail on screen (no 6 × 6 px area without a feature). At rest it stays out of the **duel box** (x 22–62 %, y 10–75 % of the stage); strike frames may cross it for ≤ 200 ms. Each hand ≤ 14 % of the stage. Axis toward the vanishing point (kept) |
| 19 | amends | **Detail has a macro tier and a contrast cap.** Walls are composed in bays of three cells (pier / panel / niche); no two adjacent cells show the same tile; stains and runs span ≥ 96 px. Off the focus, micro-detail ≤ 1 ramp step. At least one **calm light** area: ≥ 6 % of the stage, luma ≥ 0.25, detail below 40 % of the frame's mean |
| 20 | new | **Shots, not rooms.** Each room archetype has an arrival shot: camera cell, facing, horizon, and a committed 160 × 90 four-value thumbnail. Checklist: near frame on ≥ 2 sides covering 20–35 % of the stage; destination in the middle third; a leading line from the bottom edge to it; a scale cue |
| 21 | new | **Scale.** Every hall and vista has ≥ 1 human-size thing at ≥ 6 cells (≤ 50 px) and ≥ 1 thing cut by the frame's edge. On exteriors the moon is ≥ 64 px across |
| 22 | new | **Sky and matte.** Exteriors: sky ≥ 40 % of the stage, the horizon broken by ≥ 1 landmark, 3–4 planes of ≤ 3 values each, every further plane lighter and nearer the sky's hue. The moon is the only near-white |
| 23 | new | **A triad per place**, by chroma-weighted share of chromatic pixels: dominant 55–70 %, secondary 20–35 %, accent ≤ 6 % of the stage and the most saturated. Ossuary: `night` / `bone` / flame-gold. Cathedral: `blood` / `violet` / `gold`. Abbey: `teal` / `sick` / one `blood` point. Gravenhold: `violet` / `night` / `blood` moon + window `gold` |
| 24 | new | **The UI leaves the picture alone.** No panel covers the destination box (middle third × rows 60–230); event panels dock to the left or right third; frames follow §6.2's shape and bronze |
| 25 | new | **Motifs.** ≥ 1 of bell / candle / spade-coffin per shot. Banned as signatures: eye sigils, capirotes and thorned helms, tricorn with half-mask, skulls used as generic trim outside the Ossuary |
| 26 | new | **One lattice, any origin.** Authored bitmaps are indexed to the master palette at 1 px = 1 frame pixel; nothing is scaled or rotated at run time except by the renderer's own projection; rank reductions are baked and re-outlined. Checks: one lattice period, 100 % palette, ≤ 1 % orphan pixels, ≤ 5 tones per material |

`art:check` should report rule 1's five numbers and rule 23's shares for every scene, as it reports palette
percentage today. The measuring code is ≈ 40 lines (`fable/value_plans.py`, `measure`).

### 7.2 Resolution and renderer

640 × 360 stays (the references that are real games sit at 213–640 columns; ours is at the fine end, which the
enemy detail needs). The raycaster stays, with R1–R8.

### 7.3 Vertical slice: "The Descent"

One continuous arrival: causeway → gate → gallery → well → first fight. It is the first five minutes of every run
and it attacks the hardest case (a low, dark biome) rather than the easy one (any tall nave with glass looks
good).

| Piece | Content | Accepted when |
|---|---|---|
| Vista | **V1 The Causeway**, the cathedral inside the moon as the promised place | Rule 22 holds; median luma .10–.20; a figure ≤ 30 px on the road; two planes shift on the step forward; no panel in the destination box |
| Great hall | **O1 The Charnel Well**, entered from **O2** | A low tunnel mouth and a 3-unit shaft in one frame (R1, or a see-through arch wall: §9.3.6); the moon visible through the oculus (R2); a hatched shaft that passes behind actors; ≥ 20 candle points on three ledges; the look-up on entry; rule 1's numbers; composed frame ≤ 12 ms on the machine of ADR 0025 |
| Enemy | The skeleton soldier redrawn as **the shrouded dead** (5.5 heads, hooded shroud, tower shield) at four ranks with idle / attack / hit / death, severed arm, decapitation, lost eye | Rule 9, 11, 12; next to the v2 skeleton at equal size a reviewer who has not seen either names the missing part correctly at rank 4 (65 px) for arm and head; its ink-filled silhouette is told from the cultist's |
| View model | The **lych-lantern** (left) and the sexton's spade (right) | Rule 18; the lantern's flame shows the meter's five bands; idle footprint outside the duel box |
| HUD panel | The hero plate and one event panel, in bronze coffin-lancet frames, the panel docked left | Rule 24; 0 px over the destination box; fight deck ≤ 18 % of the screen; theme test passes |
| The whole | A board: the slice's four frames beside references 02, 11 and 14, all in greyscale at equal size | Three reviewers can name the four planes of each slice frame; `typecheck`, `test`, `build`, determinism hold |

## 8. Q8 — Study list and the reference board

Only pages opened with `web_fetch` during this work.

**How the inspirations were made**

* Chris Bourassa on Darkest Dungeon — stark shadows, hard edges, proportions revised "to keep the characters from
  becoming bobble-headed": <https://mashthosebuttons.com/2013/11/a-talk-with-darkest-dungeons-chris-bourassa/>;
  manuscripts, woodcuts, Dürer, "dark pooling blacks":
  <https://www.gamedeveloper.com/audio/road-to-the-igf-red-hook-studios-i-darkest-dungeon-i->
* Enrique Cabeza on Blasphemous — "we tried to emulate the Spanish religious art of centuries ago":
  <https://www.game-news.co.uk/review/UK/3659/Interview/Enrique-Cabeza-Creative-Art-Director-of-Blasphemous>;
  the painters and the pointed hats: <https://www.frieze.com/article/how-video-game-blasphemous-embraces-catholic-gothic-tradition>
* Bloodborne's architecture as mannerism and Piranesi: <https://www.killscreen.com/understanding-sublime-architecture-bloodborne/>
* Dead Cells, 3D models rendered "in low resolution, without any anti-aliasing":
  <https://www.gamedeveloper.com/production/art-design-deep-dive-using-a-3d-pipeline-for-2d-animation-in-i-dead-cells-i->
* Project Shadowglass, assets per distance, toon light, palette:
  <https://80.lv/articles/interview-how-project-shadowglass-creates-its-impossible-fully-3d-pixel-art-look>;
  an outsider's reconstruction and why low-res 3D shimmers when the camera moves (ours does not move):
  <https://tesseractc.at/shadowglass>
* Neighbours: <https://www.baronygame.com/>, <https://store.steampowered.com/app/1745510/Lunacid/>,
  <https://en.wikipedia.org/wiki/Fear_%26_Hunger>

**Pixel craft**

* Slynyrd, atmospheric perspective and layered backgrounds:
  <https://www.slynyrd.com/blog/2018/11/16/pixelblog-11-landscape-pixeling>,
  <https://www.slynyrd.com/blog/2026/5/27/pixelblog-62-landscape-backgrounds>
* Derek Yu, selective outlining and dithering: <https://www.derekyu.com/makegames/pixelart.html>
* Saint11's tutorial index: <https://saint11.art/blog/pixel-art-tutorials/>
* Mark Ferrari, "8 Bit & '8 Bitish' Graphics" (colour cycling: animated water, fire and fog without frames —
  our palette pipeline could do it): <https://www.gdcvault.com/play/1023586/8-Bit-8-Bitish-Graphics>

**Picture-making**

* <https://en.wikipedia.org/wiki/Repoussoir>, <https://en.wikipedia.org/wiki/R%C3%BCckenfigur>,
  <https://en.wikipedia.org/wiki/Notan>, <https://en.wikipedia.org/wiki/Tenebrism>
* Scale and the vast interior: Piranesi's prisons <https://en.wikipedia.org/wiki/Carceri_d%27invenzione>;
  John Martin, "minute figures placed in imposing landscapes" <https://en.wikipedia.org/wiki/John_Martin_(painter)>;
  Doré <https://en.wikipedia.org/wiki/Gustave_Dor%C3%A9>; Beksiński <https://en.wikipedia.org/wiki/Zdzis%C5%82aw_Beksi%C5%84ski>
* Line and hatch: Holbein's Dance of Death <https://en.wikipedia.org/wiki/Danse_Macabre>; Harry Clarke (glass
  with the leading as drawing; a model for the Cathedral's windows) <https://en.wikipedia.org/wiki/Harry_Clarke>

**Real places (models for §4)**

* Ossuary: <https://en.wikipedia.org/wiki/Sedlec_Ossuary>
* Cathedral: <https://en.wikipedia.org/wiki/Sainte-Chapelle>, <https://en.wikipedia.org/wiki/Botafumeiro>
* Abbey: <https://en.wikipedia.org/wiki/Basilica_Cistern>, <https://en.wikipedia.org/wiki/Kalyazin_Bell_Tower>,
  <https://en.wikipedia.org/wiki/Mont-Saint-Michel>, <https://en.wikipedia.org/wiki/Chapter_house>
* Village: <https://en.wikipedia.org/wiki/Lychgate>, <https://en.wikipedia.org/wiki/Sexton_(office)>,
  Goya's candle hat <https://en.wikipedia.org/wiki/Self-Portrait_at_an_Easel>, the capirote and why it is not
  ours <https://en.wikipedia.org/wiki/Capirote>

**Renderer**

* Floor and ceiling casting: <https://lodev.org/cgtutor/raycasting2.html>; how Doom, Heretic and Hexen treat the
  sky as a texture behind the world: <https://doomwiki.org/wiki/Sky>

**Organising the board** (`local/design-ref/`, never committed). Sort by *the question a picture answers*, not by
game: `01-value` (greyscale thumbnails only), `02-light` (backlight, shafts, coloured glass, light from below),
`03-scale`, `04-places/<biome>` (real buildings and pre-1900 art first: public, specific, nobody's game),
`05-figures` (silhouette sheets), `06-hands`, `07-frames-ui`, `08-refused` (mixed-lattice AI images, other games'
signatures — kept to know what to avoid). Each entry gets a 160 × 90 four-value reduction, one line "we take", one
line "we leave". A picture that cannot fill both lines is not a reference.

## 9. Second opinion on the two earlier reports

Read after sections 1–8 were drafted: `astra-technical.md` (Astra), `opus-art-direction.md` (Opus), `README.md`.

### 9.1 Where all three agree, and what that is worth

Three reports measured the same frames with three different yardsticks and reached the same finding, which
makes it the safest statement in the whole exploration:

| Finding | Astra | Opus | This report |
|---|---|---|---|
| The fight stage is crushed | 70–80 % below display luma 24; 80–86 % on steps 0–2 | 57–85 % below L\* 10; `stone[0]` 21 % | 79–91 % below luma .12; ink 20–27 %; four colours fill 65–70 % |
| The far plane must be lifted, v2 #1 replaced | "lift *only* the back plane" | lit far plane, backlit fog | the destination; fog toward light |
| Resolution and lattice are not the gap; keep true pixel art; generated images are keys, not assets | yes | yes | yes |
| Keep the raycaster; add sky / matte through openings | proved it (`astra/aperture.png`, 22 % of the frame, ≈ 0.2 ms) | "raycaster+" R1–R10 | R1–R8 |
| A still camera lets us compose pictures; rooms need authored views | "state the camera envelope to art" | composition templates | shots, not rooms (v3 #20) |
| Prompts must leave the vanishing point | yes | yes | yes (v3 #24) |
| Hybrid assets; ADR 0002 keeps its principles and loses "everything at run time" | yes | yes | yes |

Unplanned agreements are stronger evidence than planned ones. Without seeing each other's work: Opus and I drew
almost the same catalogue (charnel rotunda / well, gallery of loculi, nave of glass, cistern colonnade, the gate
road with the cathedral in the moon); all three reports put a **bell** into their hook (Astra's split bell mouths
and bell-mouth bezel, Opus's bell-cage hood, my bell / lych-lantern); all three reserve the one warm light for the
hero (Astra's "one amber pool where the player's surviving flame reaches", Opus's "warm near, cold far", my "one
flame is yours"); Opus and I both wrote *tallow* into the palette signature. Treat these as decided.

### 9.2 Where I disagree, and why

**With Astra**

* *"Ordinary fights: retain 60–80 % on steps 0–2"* and *no general lift*. Fights are where the player looks
  longest and they are our darkest frames. The two references that are fights sit far above us: ref-11 has 50–55 %
  below L\* 10 / luma .12, Mournfall 10–30 %. Astra's caution is right in its mechanism — lift planes, not the
  ambient multiplier, or the subject flattens — and I withdraw my gap-table wording "ambient back to ≥ 1.0 ×" in
  favour of it. But the target for a fight must move too (§9.4, value metric).
* *Proportions stay 7–7.5 heads.* At rank 4 that is a 9 px head: an eye is one pixel, and "an eye is lost" is a
  rule of this game. See the ruling.
* *First slice in the Drowned Abbey.* It is the third dungeon, the least seen, and it puts the one new surface
  type (water) and a new exterior into the first step.
* *"A cathedral as an injured body"* is a good rule for places and too quiet for a signature: a missing voussoir
  does not identify a screenshot. Kept as a rule (§9.4).

**With Opus**

* *"≤ 40 % below L\* 10" for every frame.* The only dungeon-fight reference (ref-11) is at 50 %. A torch-lit
  fight in a catacomb may be darker than a vista; the band needs two tiers.
* *First slice in the Cathedral.* It proves the easy case. Our Cathedral frames are already our best; the
  measured failure is worst in the Ossuary, which every run starts in. If a low bone catacomb can be made grand,
  the nave follows in days on the same renderer additions; the reverse does not hold.
* *Volume proxies alone.* They repair the light on a figure (terminator, rim, native ranks) and not its drawing:
  a capsule man rendered in 3D is a better-lit capsule man. Astra names what is missing: "a large negative shape
  around the arm, crooked load-bearing leg, cloth tension". See the ruling.
* *"The body as an offering" as the lead theme.* The best single idea in either report for the body UI and the
  shrines — it ties the look to the mechanic. As the *lead* it walks back into Blasphemous' well: ex-votos are
  Iberian devotional baroque. Kept, redrawn in another idiom (§9.4).
* *The hero in a pilgrim's hood.* The hood is the most common silhouette in the set (refs 08, 13, Mournfall's
  skeletons, our own acolyte and cultist). The hero should be the one horizontal among pointed things: a brim.
* A fact: Opus reads Mournfall's enemies as "5–6 heads"; I first wrote 3.5. Both, depending on what is counted:
  the skull is ≈ 1/5 of the height, the head mass with its hood ≈ 30 %. Corrected in §1.2 and §2. The lesson is
  the mass, not the ratio.

### 9.3 What both missed

1. **Luma and L\* under-read crimson and violet, our two sacred hues.** `blood[6]` has luma .355 and L\* 44 but a
   brilliance of .77. A rose window or a blood moon drawn in its own colour fails Opus's "p95 L\* ≥ 45" and any
   luma test of "is there a light?"; teams tuning to such a gate would drift to gold and white and lose the
   Cathedral. Measured on my own plans: nave, focal luma .29 against brilliance .52; causeway, .23 against .49.
   Every light test must use brilliance (§9.4).
2. **Calm must be light.** In our frames a tile's detail and its luma correlate at +.85–.89: form exists only
   where the torch falls, and every calm area is black. Opus notes the black voids flatter the clustering
   numbers; Astra allows "≥ 30 % deliberately calm area". Neither says which value it must have. The references'
   calm areas are sky, mist, snow and water (v3 #19).
3. **The hero's light is shaped against the picture.** A pool at the eye lights the nearest side walls most —
   the opposite of a dark near frame. Neither report touches `scenes/fp/hero.ts`. Shape it forward.
4. **v2 #18 is why the hands are dark.** Both ask for richer view models; the rule that caps the glove at
   `stone[5]` / `rust[3]` and files it under "near frame" is the cause. Plus a placement rule: the duel box.
5. **Far ranks are fogged.** Fog starts at 2.6 cells; ranks 3 and 4 stand at 3.5 and 4.5 and are pulled 15 % and
   32 % toward `night[2]` before any light reaches them. Exempt actors, or start the fog behind rank 4.
6. **The rotunda does not need per-cell heights.** Opus lists the charnel rotunda under R3 and Astra prices
   per-cell wall tops at 4–8 days. A see-through thin wall with the existing `arch_opening` texture one cell in
   front of the camera *is* the tunnel mouth: the hall behind it can have one height (gallery and well are
   separate rooms, so separate maps, each with its own). The Ossuary's great hall is reachable with the matte
   pass and a tilt.
7. **The mirror is nearly free** if it reads the G-buffer (`columnDepth` gives each column's waterline; R4). I had
   the axis wrong in my first draft (the horizon); Opus's wording ("below its base line") is the correct one.
8. **A rendering signature.** Nobody proposed one. The engraver's hatch (§6.2) costs one threshold matrix and is
   compatible with Opus's "no dither below L\* 10".
9. **A material signature**: green bronze as the world's only metal, steel only in the hero's hands.

### 9.4 Rulings on the open decisions

| Decision | Ruling | Reason |
|---|---|---|
| **Enemy production** | **Both, split by what each does well, on Astra's part contract.** The *body* (trunk, limbs, cloth: large, simple, deforming) is Opus's volume proxy: rendered natively per rank, relit by the room, which gives terminator, rim and cast shadow. The *drawing* (head or skull with its hood, hands, weapon head, the signature shape) is authored: small indexed bitmaps (a head is 32 × 32 at rank 1) at two native sizes — rank 1 and rank 3; ranks 2 and 4 are reductions of ≤ 1.4 × with a re-outline, never 3 ×. Both layers obey Astra's contract: part ids and anchors, painted surface under every removable part, wounds and stumps composited *before* one exterior outline. The authored pieces are sprite-DSL grids or indexed PNGs — ADR 0002 already allows the first "where hand placement matters". Tie-break inside the slice: build the slice enemy proxy-only and proxy + authored keys; if proxy-only passes the 32 px identity test and beats the v2 figure in a blind pairing, authored keys are reserved for elites and bosses | The project has rigs, wounds and gibs that work and no staff pixel artist; a full hand-drawn roster at 4 ranks × poses × wounds has no workforce, and a proxy has no face. Authoring ≈ 8 small bitmaps per family is a load agents with eyes, the user, or a commissioned artist can each carry |
| **Proportions** | **6 heads for humans; 5–5.5 for grunts and common undead; 6.5 for elites; ≥ 7 for bosses** (v3 #9). Opus's range, made a hierarchy; plus his "signature shape ≥ 15 % of the silhouette" | Rank-4 head 11 px instead of 9: the eye, the jaw and a missing head read. Precedent: Darkest Dungeon's "pinch of cute" for icons, then proportions pulled back "to keep the characters from becoming bobble-headed". Taller = nobler = more dangerous gives rank a shape. Not Mournfall's hooded mass: too cute for horror, and limbs too short to sever legibly |
| **First vertical slice** | **"The Descent"**: the gate vista (the Cathedral in the blood moon — Opus's V1 and mine are the same picture; the matte exists) → the Long Gallery → the Charnel Well → the shrouded skeleton → lych-lantern and spade → hero plate. **Second**, on the same renderer additions: Opus's nave. **Third**: Astra's Abbey with the mirror. From Astra's slice I take the acceptance tests as written (blind review ≥ 4 of 5 in 2 s, eye ± 0.1 u and yaw ± 5° without seams, cold-load and p95 budgets) | First minutes of every run; our worst measured frames; the hard case; no per-cell heights (§9.3.6) and no water in step one. Two of three reports already chose the gate vista |
| **Signature hook** | **Lead: "one flame is yours" and the bell** — the two things all three reports reached independently — carried by **the sexton** (bell, candle, spade). **Body theme: Opus's offering**, drawn in the parish idiom: wax limbs at shrines (the same tallow as the candles) and the HUD body diagram as an engraved **brass effigy** that dents, greens and loses rivets with wounds. **Places: Astra's injury rule** — every hero place has exactly one wound (a missing voussoir, a split bell, a fallen bay). **Shapes: Opus's one per dungeon** for the sacred architecture (socket, lancet, mandorla), my coffin-lancet for what is the hero's, the village's and the UI's | A hook must be recognisable in one screenshot and belong to nobody in the set: a bell-shaped lantern and a single warm flame in a cold-lit world do both, and the game's own nouns (Gravedigger's Gate, Return Bell, torch meter, Chapel of Ash) already say it. The three proposals do not compete; they sit at three levels (light and object, body, place) |
| **Value metric** | **Three parts.** (1) *Unit*: CIE L\* (Opus) for darkness — perceptual, and his script exists; my luma numbers convert (.10–.20 ≈ L\* 9–20). (2) *Structure*: per plane (Astra), with masks taken **automatically from the G-buffer** — near = non-actor depth < 2 u, subject = actor mask, far = depth ≥ 6 u or matte — so no hand-tagging: near median L\* ≤ 9; far median L\* 11–34 and ≥ 5 above the near; far spread (p90 − p10) ≤ 14; subject spread ≥ 20 (Astra's bounds converted from display luma 24 / 28–80 / +12 / 32 / 45). (3) *Light*: every "is there a light?" test in **brilliance** (max of R, G, B): one connected shape ≥ 2 % of the stage at ≥ .50 and ≥ 3 × the near frame. Global guards for comparing with references: median L\* 12–22 in halls and vistas, ≥ 9 in tunnel fights; below L\* 10: ≤ 40 % in halls and vistas, **≤ 55 % in fights**; below L\* 4: ≤ 15 %; `stone[0]` ≤ 5 % | Totals cannot tell a dark frame from a crushed one (Astra's point: Mournfall and our fight both pass v2 #1); planes can, and our renderer knows its planes. L\* and luma both fail the Cathedral's own colour (§9.3.1). Two tiers because the one fight reference sits at 50 % |
| **Tricorn hero** | **Change the outfit, not just the hat.** A tricorn is an 18th-century hat and nobody's property; tricorn + cloth half-mask + caped long coat + saw-cleaver + flintlock is the cover of Bloodborne, and `shot-cathedral-cleaver` shows all five. Replace hat and mask with the **candle-brim hat** and a bare or scarfed face; turn the "cleaver" into a sexton's tool (turf spade, billhook, mattock); keep the coat and the pistol | The hero is seen only in the portrait, the doll, the title and the village: cheap to change, and every screenshot stops reading as a demake |
| **Capirote zealot** | **Replace with a bell.** Opus proposes a bell-cage hood; I rule a **bell-helm**: a cracked bell worn over the head, its clapper chain to the chest, the whip made of bell rope. A flared solid with a loop on top reads at 65 px; a cage reads as a blob with holes | The cone is a living garment of penitent brotherhoods, Blasphemous' logo, and outside Spain is misread as a Klan hood: three costs, no gain. The bell ties the zealot to the Abbess's bells and the hero's lantern |

### 9.5 Taken from the other reports into this one's rules

* From Opus: palette cycling for water, glass and fire (his R8); the cached composed still for fights (R10); fog
  starting behind rank 4 on long maps (R9); gore clusters with a number (isolated `blood` pixels ≤ 10 % of a
  spray); no dither below L\* 10 and ≤ 1 % isolated pixels in darks; the signature shape ≥ 15 % of a silhouette.
* From Astra: the asset contract of his §5 word for word; "aperture 20–40 % of the visible world, framing
  15–35 %" (the same band as v3 #20); the warning that a 32 × 32-cell map costs 16 MiB per decal buffer — long
  halls keep decals to the fight zone; "not every vanishing point needs to glow" (ref-03) — the destination may be
  a *shape* against light as well as a light; "backlit glass is not a view through an opening" — the nave of glass
  therefore also gets one real aperture (the open west door behind, or a broken clerestory bay).
* Corrections made to sections 1–8 after cross-reading, both factual: the head count of Mournfall's sprites; the
  mirror's axis. Opinions in 1–8 stand as first written; where I changed my mind it is said here (the ambient
  wording, §9.2).

### 9.6 The order I would build in

1. `art:check --value`: the plane metric from the G-buffer and the brilliance test. Small, and it comes first
   because it makes every later step measurable and shows today's failure in numbers.
2. Without new renderer features: fog toward a lighter haze on the `night` ramp, fog start behind rank 4, actors
   exempt, hero light shaped forward, ink out of the stage, prompts docked to a side, v3 #18 on the two existing
   hand props. Re-shoot the six integration frames and compare.
3. The matte pass (Astra's proof made view-dependent) and the tilt: gate vista, Long Gallery, Charnel Well.
4. The slice enemy both ways (proxy; proxy + authored keys) and the tie-break.
5. Hatch against Bayer on the slice at 1 × and 3 ×; adopt or drop.
6. Nave, then Abbey with the mirror; per-cell heights only when a shot is refused without them.
