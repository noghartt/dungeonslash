# DungeonSlash — Art Direction (style bible)

Owner: art-toolkit. Read with ADR 0002 (all art is code) and ADR 0009 (renderer, lighting). Every rule here is
implemented in `src/render/pixel/` and demonstrated in `/gallery.html` (`#palette`, `#toolkit`, `#styleframe`).
**The style frame is the bar**: `src/render/pixel/styleframe/` (hunter, skeleton_soldier, Ossuary hall). If your art
does not sit next to it without looking foreign, it is not done.

## 0. Style rules v2 — first person (binding for all art)

The first-person 2.5D view (`src/render/fp/**`, `docs/explore/first-person/STYLE.md`) is the art direction. These
rules sit on top of everything below; where they disagree with a side-view rule, **v2 wins**. References (the user's
mood images, links, distilled notes) live in a local, uncommitted page: `local/design-ref/index.html`. Reviews cite
rules by number ("v2 #7").

Look: Castlevania stone and candles, Bloodborne's Victorian hunters, Blasphemous' tenebrism (figures emerging from
black; Goya, Velázquez, Bacon), Darkest Dungeon's "stark shadows and hard edges". Cold moonlit night against warm
fire; crimson only for blood and the sacred.

1. **Value first.** Every frame has 4 value planes: *near frame* (darkest: near walls, pillars, the view-model
   glove; `stone`/`night` 0–2), *subject* (the focal enemy or lit pool: full contrast), *mid* (lit masonry, steps
   3–6), *far* (fog, ≤ 2 values). At least 60 % of the screen sits in the darkest 3 steps. Squint / grayscale test:
   the highest contrast on screen is the focal enemy or the light source.
2. **Two lights.** Cold ambient key (moon / night: `night`, `teal`, `violet`) against warm local light (torch,
   candle: `gold`, `rust`, bone-tan). Shadows take the colour of the *other* light, never neutral grey or black.
   Saturated warm only inside a torch radius.
3. **Crimson budget.** `blood[5–7]` only for blood and gore, sacred things (stained glass, eye-sigil banners, wax
   seals) and the blood moon. Nothing else is redder than blood; crimson cloth ≤ `blood[4]` when lit.
4. **Near-white is emissive only**: `gold[6–7]`, `teal[7]`, `bone[7]` glints. Lit stone peaks at `stone[8]` /
   `night[8]` / `bone[5]`.
5. **Atmospheric perspective** per cell of distance: contrast shrinks and hue moves toward the fog colour (dungeon:
   `night[1–2]`; exteriors: violet / crimson haze). From 4 cells on: silhouettes and light only, no mortar or
   texture. The exception is the focus: a lit opening or the focal enemy at the vanishing point is the brightest,
   most saturated spot, framed by dark near walls (repoussoir).
6. **Detail falloff**: near = cracks, chips, 1 px lit top edges on blocks; mid = blocks and mortar; far = flat
   tones. Far texture noise ≤ 1 ramp step.
7. **Contact shadow / AO**: the darkest ramp step (not ink) in a 2–4 px band at wall–floor and wall–ceiling seams,
   inner corners, under arches and ledges; every billboard (enemy, prop) gets a squashed dark contact ellipse at
   its feet, darkest at the contact. Nothing floats.
8. **Perspective**: one-point, horizon = eye height (`HORIZON_Y`). Billboards are drawn straight-on at eye level:
   tops visible only below the horizon (coffin lids, tables), undersides only above it (arches, chandeliers). Never
   bake a different perspective into a sprite.
9. **Proportions**: humans 7–7.5 heads (head = H / 7.5); elites and knights 8 heads, shoulders 2 heads wide; ghouls
   hunched ~6. Rank heights 194 / 117 / 83 / 65 px → head ≈ 26 / 16 / 11 / 9 px. Scale = `FP_FOCAL / dist × world
   height` (human 0.85 u, door 1.0 u, longsword 0.55 u), never hand-scaled.
10. **Hue shift**: darker steps lean indigo / violet (cross into `night` / `violet`), lighter steps lean yellow
    (`bone` / `gold`). No pure-value darkening, no pillow shading; lit : shadow 60/40–70/30; sharp terminator.
11. **Outlines**: 1 px around the silhouette of actors, props, gibs and view models, never inside. Ranks 1–2 ink
    (`stone[0]`); ranks 3–4 `night[1]` / `stone[1]` (the outline fogs with distance). Environments never outlined.
12. **Rim light**: 1 px (2 px max at rank 1) on the edge facing the back light: cold rim `teal[5]` / `night[7]`
    toward moon and fog, warm rim `gold[4]` / `rust[6]` toward a torch. Break it where the surface faces the
    viewer. Dark figures (hooded knights, cultists) keep the body in 2–3 low-contrast darks and read through rim and
    emissive accents (eyes, an ember-lit blade).
13. **Dither**: ordered Bayer only, and only on light-band edges, fog transitions, sky / large gradients and god-ray
    shafts (diagonal 25 % stripes, passing behind actors). Between adjacent ramp steps only, ≤ 3 levels. Never on
    faces, hands, view models or moving sprite interiors.
14. **Silhouette**: every pose passes the ink-fill test; each enemy owns a shape (hood point, horns, tricorn,
    cleaver). Weapons in the clear, never across the face.
15. **Gore**: pooled body `blood[3–5]`, shadow `blood[1–2]`, a 1 px wet glint `blood[7]` on the lit side only.
    Shapes: the core stretches along the motion, droplets elongate along their velocity, gravity curves slow drops;
    arterial spray = 3 pulses ~120 ms apart; stumps = `bone[5–6]` tip + `blood[2]` ring + `flesh[2–3]` fibres;
    undead = clotted `blood[1–3]`. Splats fly away from the blow, run down walls, persist. Never pink, never flat
    orange-red blobs (§8 still applies).
16. **Animation** (10 fps, round positions): enemy attack = anticipation 2–3 frames held 200–300 ms (a readable
    telegraph) → smear 1–2 frames (opaque crescent in the 2 brightest steps, `bone[7]` / `steel[8]` leading edge,
    no blur) → impact held 100–150 ms with hit-stop, 1–2 frames of white flash, 2–4 px knockback → follow-through →
    recovery *longer* than the strike (3–5 frames) with a 1 px overshoot. Player view model: ≤ 1 wind-up frame
    (≤ 100 ms) — the first frame after input is the strike or the smear. Idle: 1–2 px breath, cloth lags 1–2
    frames. Death: impact → sag → fall → one bounce → hold 300 ms.
17. **FX and auras**: a tinted near-white core + ≤ 3 rings, each 1 step dimmer, the outer ring dithered; every
    light-emitting effect spawns a tinted `FpLight` for its life. Heal: `sick` / `teal` motes rising and a band of
    light climbing the body; holy: `gold[6–7]` vertical rays; occult: `violet` around an ink core; fire: the 5-step
    `gold` ramp plus rising embers. 8–16 frames at 12–16 fps, emissive.
18. **View models**: ≤ ¼ of the screen (one-handed ≈ ⅛ of its area), anchored to the bottom edge, the weapon axis
    aimed toward the vanishing point (± 20°), foreshortened (hand and pommel big and detailed, tip thin). Lit warm
    by the hero's light from below-right plus a cold rim from the scene; glove / leather ≤ `stone[5]` / `rust[3]`;
    a blade is a dark core with a 1 px bright edge streak.
19. **Detail density — enriched, highly detailed.** Nothing is a flat fill: every surface, prop, actor, item and
    UI frame carries three tiers of detail — *big shapes* (silhouette, value groups) → *medium* (blocks, plates,
    folds, straps, planks) → *micro* (1–2 px cracks, chips, moss, grime, soot, rivets, nail heads, engravings,
    stitching, drips, rust flecks, wax runs, scratches on blades). Minimum budget: no 8×8 px area of a near wall /
    floor texture, prop or rank-1–2 actor without a feature; every costume part has a secondary detail (buckle,
    rivet row, hem tear, embroidery, blood stain); every item icon has wear (edge chips, engraving, patina).
    Detail must never break the value grouping (#1): inside a group micro-detail stays within ±1 ramp step in
    shadow and ±2 steps in light; it concentrates where the light falls and on the focal subject, and fades with
    distance (#6). Detail is clusters oriented to the form (cracks follow mortar and stress, moss on top edges and
    in the damp at the floor, grime collects low and in corners, drips run down, folds radiate from pull points),
    never random single-pixel noise; leave ~30 % calm rest areas so the busy parts read. Reference: the user's
    images (`local/design-ref`) — dense brick, moss and rubble, but every area still reads as one value.

Sources the numbers come from: Slynyrd Pixelblog 6, 11, 17, 62 (light, atmospheric perspective, anatomy); Pixeli
rules 13, 24, 44 (dither, lighting scenarios, attacks and impacts); Saint11 animation articles; Pirat, "Gun modeling
for FPP" (view-model scale and direction); the Eye of the Beholder II view codex (depth rows, distance darkening).
Links and notes: `local/design-ref/index.html` (local).

## 1. The look in one paragraph

Neo-gothic, cryptic, gory. Dark dungeons lit by fire: deep blue-violet shadow, warm pools of torchlight with hard,
stepped, dithered falloff, a cold accent light (moon through stained glass, ghost-fire eyes). Rich architectural
detail that only reveals itself where light falls. Small, sharp, readable figures with a crisp ink silhouette.
Blood is dark and wet, stays on the floor, and is the most saturated thing on screen. References: Blasphemous
(scale, layered parallax, gold-on-black), Darkest Dungeon (side-view staging, chunky readable heroes, torch meter),
Bloodborne (hunters, tricorns, saw-cleavers, Victorian gothic), Castlevania (stone, candles, stained glass).

## 2. Pipeline (how a frame is made)

```
PixelBuffer art (sprites, rigs, procedural)          all DOM-free, deterministic, seeded
  -> post passes per asset (outline, rim, shade, swaps)
  -> scene albedo = everything drawn FULLY LIT
  -> x LightMap (ambient + stepped dithered lights)   LightMap.apply(scene, emissiveMask)
  -> emissive art drawn unlit (flames, eyes, glass, magic) + overlays (shafts, dust, embers)
  -> foreground silhouettes
  -> quantize() palette clamp                         every on-screen pixel is a master-palette colour
  -> putImageData / canvas
```

`LitFrame` (`scene.ts`) wraps the lighting steps. Static layers are built once and cached; per frame only actors,
particles, fog and lights are redrawn. Never use `Math.random()` (use `prng(seed)`, `noise3`, `fbm2` from
`prng.ts`) and never `ctx.fillRect` with smoothing for art: draw into PixelBuffers.

## 3. Master palette

92 colours in 11 ramps (`palette.ts`: `RAMPS` hex, `PAL` packed, `PALETTE_HEX` flat list, refs `'bone.5'`). Each ramp
runs dark → light and is **hue-shifted**: shadows lean cold (blue/violet), lights lean warm (yellow). Use only these
colours. A new colour is a palette change (ask art-toolkit/coordinator), never a one-off hex.

| Ramp | 0 → max (hex) | Use |
|---|---|---|
| `stone` 0–10 | `050408 0b0a10 13111a 1c1a25 272432 353141 46414f 5a5462 736c78 8f8892 aea7aa` | `stone[0]` = **ink** (outlines, voids, eye sockets). 1–3 the darkness the dungeon lives in; 4–7 cut stone, cloth, mortar; 8–10 lit stone, fog, dust |
| `bone` 0–7 | `2e2620 4a3e31 6b5c47 8d7c60 ae9e7c cbbd98 e4d9b8 f5efda` | bone, teeth, skulls, parchment, wax, UI text. 7 = highlight / hit-flash colour |
| `blood` 0–7 | `140306 260509 3e080f 5c0c14 7e121a a11b1f c42f27 e2543c` | 0–2 clotted/dried/undead ichor, 3–5 pooled, 6–7 fresh arterial + wet glints. Also crimson cloth, wax seals |
| `rust` 0–7 | `150d0a 24160f 382216 4f301d 6a4126 875531 a66c3d c38a52` | rust, leather, wood, earth; torch-lit stone resolves here |
| `flesh` 0–5 | `2c1c1d 4d3230 74504a 9a7262 bd9680 dbbca2` | skin (pale, bloodless), raw meat with `blood` |
| `gold` 0–7 | `2a1406 4f240a 7a3a0e a65514 cf7a1c eba52e f8cf58 fff0a8` | fire, candles, embers, brass, gold. 5–7 only for flame cores and emissive glass |
| `sick` 0–7 | `0b130c 142116 22331d 374a25 52652c 748235 9da347 c9c867` | blight, bile, poison, moss, rot |
| `violet` 0–6 | `120a1a 21122e 341b45 4b275e 663879 874f96 ab72b4` | eldritch/occult magic, void, bruises, stained glass |
| `teal` 0–7 | `08141a 0f2429 17373a 22504f 337066 4e967f 7cbfa0 b8e6cc` | ghost light, frost, moonlight, undead eyes (`teal[7]`), stained glass |
| `steel` 0–8 | `0e1014 191c23 272b34 3a3f4a 535965 727985 9aa0a9 c6cacf eef0f0` | blades, armour, chains, iron, silver, quicksilver |
| `night` 0–9 | `06070f 0c1020 141b31 1e2943 2a3a57 3a4d6b 506682 6d849b 93a8b8 c4d3d8` | (v2) cold indigo-slate: moonlit stone and slate, night sky, cold fog and the cold side of every form (0–2 the indigo dark between torches, 3–6 moonlit stone, 7–9 pale moon haze, cold rims) |

Colour roles used everywhere (keep consistent across UI, icons and world):

* **Rarity**: common `bone[5]`, magic `teal[6]`, rare `gold[6]`, cursed `violet[6]`, relic `rust[7]` (copper; never
  `blood`, which means danger). Rare and relic are close in 3×5 text: always pair the text colour with the item's
  frame/glow colour as the second cue (relics get the bone frame + copper glow, rares the iron frame + gold glow).
* **Damage/status**: slash/pierce/blunt `bone[7]`, bleed `blood[6]`, blight `sick[6]`, fire/burn `gold[5]`,
  frost `teal[7]`, shock `steel[8]`, holy/hallowed `gold[7]`, occult/void `violet[6]`, stress `violet[5]`,
  heal/regen `sick[5]`, guard/riposte `steel[6]`, marked `blood[7]`, stun `bone[7]`, blind `stone[8]`.
* **UI text**: primary `bone[6]`, secondary `bone[4]`, disabled `stone[7]`, danger `blood[6]`, gold `gold[6]`.

`gallery.html#palette` shows every ramp and how each behaves under the dungeon light (`lit_ramps`).

## 4. Scale and proportions (internal 640×360)

Everything is designed at 1× in game pixels; the screen is integer-scaled (2× = 1280×720, 3× = 1920×1080).
Never mix pixel scales (no 2× sprites in a 1× scene, no sub-pixel positions: round actor roots). The fight is the
show: actors are big enough that equipment pieces, a missing arm, a lost eye or a severed head read at 1×
(Darkest-Dungeon staging, ≈ 25 % of the screen height).

| Thing | Size (px) | Notes |
|---|---|---|
| Hero / humanoids | **90 tall** (crown 84 + hat/helm ~6) | head **14** (eyes/helmets must read), shoulders y−63, hips y−42, legs 20+20, arms 15+14+5 (`styleframe/humanoid.ts`) |
| Small enemies | 24–40 | rats, swarms (draw swarms as 3–7 bodies) |
| Common enemies | 70–100 | skeletons (~88 with helm, hunched ~80), ghouls (hunched), hounds (long, low), cultists |
| Elites | ~110 | grave_knight, executioner: wider shoulders, bigger weapons |
| Bosses | 140–200 tall, ≤ 260 wide | may leave the top of the frame; parts sized for dismemberment |
| Actor canvas | hero 144×128 origin (62, 122); skeleton 128×120 origin (64, 114) | origin = between the feet; room for weapons, wind-ups and smears |
| Item grid cell | **24×24** | icon canvas = 24·w × 24·h (1×1 24², 1×2 24×48, 2×2 48², 3×2 72×48); 1 px clear margin inside the cell, outline included |
| Status / wound icons | 12×12 | 1 px ink outline, readable at 1× |
| Skill / spell icons | 24×24 | |
| Portrait | 32 / 48 / 64 | `heroPortrait(look, { size, frame })`: a bust drawn for its size (not a scaled sprite), same look as the doll |
| Body diagram | 48×96 | parts coloured by condition |
| UI frames | corner 9, border 5 (iron) / 7 (bone), padding ≥ 3 | `frames.ts`; buttons ≥ 16 tall |
| Fonts | canvas: 3×5 (`font.ts`, ×2 for damage numbers); DOM: VT323 headings/names/buttons, Tiny5 body, Silkscreen caps; blackletter for the logo and ceremony banners only (§11) | text never smaller than the 3×5 font |

### 4.1 Screen layout and staging (one room, one framing)

The same staging serves exploration and battle (`OSSUARY_LAYOUT`, `HUD_SAFE`, `SLOTS` in `styleframe/ossuary.ts`;
`gallery.html#styleframe` → `ossuary_battle_guides`):

| Band | y | What lives there |
|---|---|---|
| Top HUD strip | 0–16 | turn order, light meter (art runs under it, nothing important) |
| Stage | 16–290 | the room and the fight |
| Enemy plates + damage numbers | ~110–170 | float above the heads (heads at ~y 180); bosses may rise into the top strip. Damage numbers always carry a 1 px ink outline (`textBuffer`); plates sit on an opaque backing (iron 9-slice), never directly on the bone wall |
| Floor line | **270** | every combatant's feet (one line); the floor band is the lower third of the stage |
| Bottom HUD deck | 290–360 | hero panel (portrait, 48×96 body diagram), belt, scrolls, combat log, controls; the floor keeps running under it for HUD-less scenes |

Slots on the floor line: hero home x **140** (a melee attacker steps in to ~236 to strike), enemy ranks 1–4 at x
**332, 412, 492, 572** (80 px apart; a size-2 enemy takes two slots). Rooms are generated at detail scale 1.5 for this
staging (10 px skulls, 33×13 masonry, 64 px pillars, wall foot y 205, horizon 135): never upscale a rendered layer,
regenerate it with the layout's `k`.

## 5. Light direction, shading, outlines

* **Key light comes from the upper left of the screen.** Rigs are authored facing right; `renderRig(..., {flipX})`
  mirrors the light for left-facing actors so the light stays upper-left on screen. Hand-drawn DSL parts that will be
  flipped (heads, helmets) are lit from the top so they work both ways.
* **Shading = materials** (`materials.ts`, `MAT.*`): 3–4 tones per surface — shadow, mid, lit, optional specular
  sliver for metal/bone/wet blood. `shader(MAT.steel)` for capsules, `tone(m, s)` for polygons. No pillow shading
  (dark rim on every side); light falls on one side, shadow on the other.
* **Far side one step darker**: far limbs/props use `shift −1` (`limb(..., shift)` or `shade(buf, −1)`).
* **Rim light**: `renderRig` adds a 1-step rim on the light-facing silhouette edge (`rimLight`, default 1).
* **Outlines**: every actor, prop, gib and icon gets a **1 px ink (`stone[0]`) outline around the whole silhouette**,
  4-connected (`outline()`; `renderRig` does it for the composed figure, not per part). Inner lines use the ramp's dark
  tones, never ink (except sockets, mouths, holes). Environments (walls, floors, far layers) have **no outlines**.
  Foreground silhouettes are ink with a warm/cold rim taken from the light map.
* Thin parts (ribs, chains, bars) at a 2 px pitch: 1 px of material + 1 px gap; the outline pass inks the gaps.

## 6. Dithering

Only ordered Bayer dithering (`dither.ts`: `bayer4`, `bayer8`, `ditherStep`, `ditherRamp`, `PixelBuffer.stipple`,
`blitDithered`). It never crawls between frames.

* **Yes**: light-band edges (automatic in `LightMap`), thin dust/smoke, volumetric shafts, large gradients (far
  vaults, sky, vignettes), stipple transparency (fades, ghosts, smear tails), soft materials (`soft: true`: cloth,
  stone) at band edges, wear on large stone surfaces.
* **Fog and mist** are the one exception to "no blending": draw them translucent into the albedo
  (`PixelBuffer.blend`) before lighting; the light map tints them and the final palette clamp turns them into soft
  banded wisps. Stippled fog over large areas reads as noise.
* **No**: faces, hands, metal, small sprites/icons features under ~16 px, outlines, text.
* Reference icons (vial 1×1, longsword 1×3, cuirass 2×2, 12 px bleed/blight status) are in `#toolkit` → `icons`. No random noise
  dithering, no full-screen checkerboards, no semi-transparent pixels in sprites (alpha is 0 or 255).

## 7. Lighting model (ADR 0009)

* Draw the scene **fully lit** (albedo). Then `LightMap.render(lights, t).apply(scene, emissive)`: per pixel
  `ambient × vignette + Σ stepped(falloff_i) × colour_i`, clamped at `maxLight` 1.6.
* **Material-preserving relight** (`relight.ts`, the default `apply` mode): a lit palette colour **stays on its own
  ramp** and only picks the step whose luminance the light reaches. Bone stays bone up to `bone[7]` under any torch,
  steel stays steel, blood stays blood. The only exceptions are named hops: **sink** (below a ramp's darkest step
  every material falls into the cold dark of `stone`), **fire** (in the hottest band of warm light, stone from step 3
  up hops onto tan limestone `bone[2–4]`, never darker than the stone step it replaces — the pool of firelight
  follows the light band, not the pixel, and its Bayer edge returns to grey; rust is only for flame halos and sconce
  niches), **moon** (cold light cools
  bone/flesh mid-tones toward `stone`), **tint** (strongly coloured light — ghost teal, eldritch violet, blight,
  blood — recolours what it lights well onto its ramp). Gold appears only on emissives. `gallery.html#palette` →
  `lit_ramps` shows every ramp under every light. Keep texture noise (wear, mottling) under half a ramp step so light
  cannot flip pixels between steps (mottle).
* **Ambient**: dungeon `[0.11, 0.10, 0.17]` (cold violet), pitch `[0.05, 0.045, 0.09]`. Darkness is never pure
  black on architecture.
* **Lights** (`LIGHT.*`): torch `[1.15, .98, .80]` r≈220 falloff 1.8 **plus a squashed warm pool on the floor
  below it** (squash .32); candle r≈38 intensity .5; the hero's lantern/torch (+ a floor pool); moon `[.55, .68, .9]`
  through the window **plus a cold pool where the shaft lands**; ghost, eldritch, blight, blood; muzzle/impact
  flashes (~160 ms). `flicker` 0.08–0.25 with a `seed` (deterministic in time).
* **The light meter** (0–100, GDD §9.1) drives the hero's light **and the room's fixtures together**
  (`lightLevel()` in the style frame): hero light radius `50 + 140·m` px (none at 0, the lantern glass goes dark);
  ambient from pitch to crypt over 0–40; radiant/dim (≥ 51): every sconce and candle burns; shadowy (26–50): sconces
  dimmer, half the candles out; dark (1–25) and pitch-black (0): sconces unlit, one or two guttering candles with
  tiny pools. The window (moonlight) always stays. Stage fill `0.2 + 0.55·m`, vignette `0.45 + 0.4·(1 − m)`.
  References: `ossuary_battle` (100), `ossuary_battle_light40`, `ossuary_battle_light0`, `ossuary_room` (exploring).
* **Actor light floor**: actors never sink below `AMBIENT_ACTOR_FLOOR` (~50 %, cold-neutral; `apply(…, { floorMask })`
  with the actors' occlusion mask) — at every light level the fight reads; dark materials stay dark, silhouettes,
  rims, eyes and masks still read.
* **Stepped**: 6–7 bands per light with a narrow dithered edge (`steps` 6–7, `edge` 0.3–0.45).
* **Stage fill**: a broad, dim, warm-neutral light over the stage; with the actor light floor the fight always reads.
* **Emissive**: flames, candle and lantern glass, undead eyes (`teal[7]`), magic, the rose window: mark them with
  `blitEmissive(dst, mask, src, x, y, colours)` or draw them after `apply()`. Each actor exports its emissive colours
  (`HERO_EMISSIVE`, `SKELETON_EMISSIVE`).
* Volumetric overlays (moon shafts, god rays) are drawn after lighting but **pass behind actors** (occlusion mask);
  wall-foot fog is drawn before the actors, floor fog after them.
* Static lights go in `lm.setStatic([...])` once; footprints of dynamic lights are cached (≈11–18 ms per 640×360
  frame in Node for the style frame). Pixel animation steps at 8–12 fps, so a scene re-composes and re-lights its
  frame at most ~12–15 times per second and presents the cached frame on the other RAF ticks; never rebuild static
  layers per frame.
* **Palette clamp last** (`quantize(frame)`): a lit frame is 100 % on-palette (art:check measures it).

## 8. Gore

Gore is the payoff of the fight: readable, wet, persistent, never cartoonish. All gore respects the gore setting
(`off | reduced | full`, GDD §12).

* **Blood colours**: living (`'fresh'`): rim `blood[2]`, body `blood[4–5]`, light `blood[6]`, wet glint `blood[7]`.
  Undead / old (`'undead'`): `blood[1–4]`, glint `blood[6]` (darker, clotted). Eldritch ichor: `swapRamp(…, 'blood',
  'violet' | 'teal')`. Blight/bile: `'sick'`. Skeletons bleed grave-ichor from their sinew, plus bone chips and dust.
* **Decals persist for the whole fight** (floor buffer, drawn under actors): splats (`splatDecal`, directional: they
  fly away from the blow), pools (`poolDecal`, under the dead, can grow), drag smears (`drawSmear`), wall drips
  (`drawWallDrips`). Floor decals are squashed vertically (0.45) for the perspective floor. Droplets that land join the
  decal layer.
* **Bursts** (`drawBurst`): droplets with a 1 px trailing streak, a mist puff (≤ 420 ms, stipple), bone chips;
  ballistic (gravity 0.00042 px/ms²), deterministic from a seed.
* **Hit**: 2 frames of dithered bone-white flash (`renderRig({flash})`), 4–6 px knockback, hit-stop 60–100 ms, a
  short impact light (muzzle colour) for heavy blows, screen shake on crits/dismemberment.
* **Dismemberment** (`renderRig({severed})`): the limb and everything below it disappear; a **stump** is drawn at the
  joint (torn flesh ring, bone end, drip; undead: splintered bone + clotted ichor). The severed part becomes a **gib**
  rendered from the same rig subtree (`renderRig({only})`, e.g. `renderSkeletonGib`), flying on a ballistic arc,
  rotating in 45° steps, bouncing once, rolling to rest and staying (`gibFlight()` in `styleframe/gore.ts`, a pure
  function of time).
* **Decapitation**: sever at the `head` joint so the neck stays as a 2–3 px vertebra nub with a white tip and an
  ichor ring on top; nothing (pauldron, hood, weapon) may sit above it. The skull/head gib arcs up and rolls; big
  burst from the cut.
* Skeletons and other undead leave `undead` blood (pools, streaks) — fresh red only for the living. Drag smears
  breathe in width, break into gaps and dither out at the end; no ruler-straight lines.
* **Settings**: `reduced` = ½ droplets, no mist, gibs fade after landing, no pools grow; `off` = no blood (dust puffs
  `stone[7–9]`, bone chips only), severing still removes the limb (it is game information) with a dark stump.
* Gore never covers UI or the actors' faces for more than a few frames.

## 9. Animation

* Pixel animation is **frame-stepped at 8–12 fps** (`stepTime(t, fps)`, `Clip.fps`), positions rounded: no sub-pixel
  drift or jitter. Secondary motion (capes, coats, tabards, banners, chains) uses `osc()` at 8–10 fps.
* Rigs (`rig.ts`): `skeleton()` of bones (offsets in rest-pose screen coordinates), parts (DSL sprite or draw
  callback) with z-order, `solve()` FK, `renderRig()`. **Pose angles: + = forward** for every bone (a hanging arm
  swings forward, the spine leans forward, a foot/weapon tips up).
* **Idle**: 1.2–1.8 s loops; 1 px root bob on the breath; small counter-rotations (head vs torso); jaw chatter etc.
* **Attack clip**: anticipation (~25 %) → strike (fast, `ease.in`) → follow-through → recover; `marks.impact` tells
  the battle scene when to apply hit, sparks, sound and gore. Strikes get a **smear trail** (`drawSmearTrail`): only
  the blade-tip arc, a crescent ≤ 3 px thick, 1 px bone-white leading edge, dithered tail, gone after ~2 frames.
  Wind-ups keep the face readable: raise the weapon behind the head, never across it.
* **Hit**: flash + knockback clip (~0.7 s). **Death**: collapse, parts may detach. Poses stay readable as
  silhouettes (test: fill the figure ink — can you still tell the action?).

## 10. Environments (2.5D dioramas)

Layers back → front (all at 1×, parallax by integer offsets): far vault (darkest, bluest, haziest) → mid arcade →
main wall → perspective floor → props → actors and gore → lit fog → foreground silhouettes (ink + rim, parallax > 1).

* **Floor perspective**: per layout `horizon`, `wallY` (wall/floor line) and vanishing point x = 320; a floor row at
  depth z (1 at the wall, smaller nearer) is at `y = horizon + (wallY − horizon) / z`, world X at `x = 320 + X / z`.
  Flagstones in running bond, mortar `stone[2]`, lit near lip, cracks, wear noise.
* **Detail scale `k`**: the battle framing redraws the same room with every architectural measure ×1.5 (bigger
  skulls, knobs, blocks, candles, flames, light radii). Never upscale a rendered layer — regenerate it.
* **Atmospheric perspective**: each layer further back is darker, bluer, lower contrast, with fog bands. The back
  wall is a back layer: keep its albedo one to two steps below the actors' materials (the Ossuary bone wall uses
  `bone[1–3]` knobs and skulls dimmed 2–3 steps) so an ivory boss still separates from an ivory wall.
* **Ossuary vocabulary**: walls of femur heads (round knobs in staggered courses) banded with skull courses, skull
  crosses and pyramids in niches; clustered gothic pillars with skull capitals; pointed arches with voussoirs; candle
  clusters with wax puddles on ledges and floors; iron sconces with pitch torches; gibbet cages, chains, hooks; broken
  coffins; bone piles; tattered crimson banners with the eye sigil; a rose window as the cold light source.
* **Crimson Cathedral vocabulary** (next biome, same rules): red marble and blood-stained stone (`blood` + `stone`),
  tall lancet windows of `blood`/`violet` glass, tarnished gilt (`gold[2–4]`), blood fonts and channels, flagellant
  hooks, censers, crimson drapery; shadows lean `violet`.
* **Village / exteriors** (Gravenhold under the blood moon): sky = vertical dithered ramp `violet[0]` → `violet[2]`
  near the horizon with sparse `bone[6]` stars; the **blood moon** is a disc of `blood[5–7]` with a `blood[2]` halo
  ring and a soft `blood` tint light on roofs (tint hop); silhouettes of roofs, spires and gallows in `stone[1–3]` with
  `violet` rim; windows are emissive `gold[5–6]` rectangles with a squashed warm pool below; ground fog in
  `stone[7–9]` blended; buildings get torches by their doors (same torch light). Clickable buildings: 1 px `gold[4]`
  rim on hover. No daylight anywhere in the game.
* Every room keeps its stage strip (floor band y 205–290) free of tall props in
  front of actors. Fog at the wall foot is drawn behind actors, fog over the floor in front of them; volumetric
  shafts pass behind actors (`occlude` mask) so the fight stays crisp.

## 11. UI ornament language

Gothic tracery, bone and wrought iron, wax seals, candle-lit parchment (`frames.ts`, `gallery.html#toolkit`).

* **Wrought iron** (`ironFrame()`): ink edge, 3-step steel bevel lit top-left, rivets, rust flecks; corner bosses.
  Default for panels, tooltips, item slots (24×24 slot = 9-slice of the iron frame).
* **Bone** (`boneFrame()`): femur shafts with knuckled joints, skull corners. Ossuary / death / relic UI.
* **Parchment** (`parchmentPanel()`): `bone[4–6]` mottled paper, burnt ragged edges (`rust[2–4]` → ink). Events,
  scrolls, lore, the level map.
* **Wax seal** (`waxSeal()`): `blood` wax with a stamped sigil; recolour with `swapRamp` for factions/rarity.
* **Tracery dividers** (`divider(width, 'iron' | 'bone')`): quatrefoil bosses, dithered tapering ends.
* Numbers on the canvas in the 3×5 font with an ink outline (`textBuffer`; ×2 for damage numbers). Text colours
  from §3. Hover = 1-step lighter frame + `gold[3]` inner glow line; pressed = 1 px down; disabled = `stone` ramp
  only.

**Text rules (DOM).** The font roles live in `src/ui/theme.css` (`--ds-font-*` / `--ds-text-*`, enforced by
`src/ui/theme.test.ts`); use the role, never a face name. The rule is legibility first: blackletter capitals misread
at UI sizes (T→V, O→D, U→N: "Vemplar", "YON DIED"), so **anything the player must read is set in a plain pixel
face, and blackletter is ceremony only.**

| Role (`--ds-font-…`) | Face, size | Use |
|---|---|---|
| `heading` | VT323 16 px | headings, panel and tooltip titles, buttons, names (heroes, items, creatures) |
| `body` | Tiny5 8 px | body text, descriptions, choice labels, event prose in panels |
| `caps` | Silkscreen 8 px | caps labels, tabs, counters, stat keys |
| `prose` | VT323 16 px | the combat log and longer narrative lines |
| `big` | Pixelify Sans 16 px | large friendly text (never digits below 16 px) |
| `display` | Jacquarda Bastarda 9, 36 px (18 px for `title`) | ceremony banners only: YOU DIED, VICTORY, phase banners |
| `script` | Jacquarda Bastarda 9, 18 px | ceremonial flourishes, never information |
| `logo` | Jacquard 24, 48 px | the game's logo only |
| `ornament` | Jacquard 12 | drop caps and seals; never information |

Each face is crisp only at whole multiples of its design size; do not set intermediate sizes. A new screen picks a
role; a readable role must never name a blackletter face (the theme test fails).

## 12. Do / Don't

**Do**
* Use palette ramps and `MAT` materials; shift along a ramp to shade.
* Give every actor/prop/icon a 1 px ink outline around the silhouette; keep internal lines in ramp darks.
* Light from the upper left; far side one step darker; rim on the lit edge.
* Keep silhouettes readable at 1× (squint test) and actors readable in the darkest room (stage fill).
* Make blood the most saturated colour on screen; let it persist.
* Animate at 8–12 fps with round positions; anticipation before every strike; smears on fast swings.
* Seed everything (`prng(seed)`, `noise3`); cache static layers; add a gallery entry for every asset.

**Don't**
* No light that changes a material's identity (bone turning copper, steel turning pink): relight within the ramp.
* No off-palette colours, no anti-aliasing, no semi-transparent sprite pixels, no canvas smoothing or blur.
* No pure-black architecture (ink is for outlines and voids), no full-bright flat scenes.
* No outlines on backgrounds; no outlines per part inside a figure.
* No pillow shading, no random-noise dither, no gradient banding without dither on large areas.
* No sub-pixel motion, no mixed pixel scales, no rotation of large detailed sprites by arbitrary angles (rotate
  small parts; use rigs).
* No comedy gore (no cartoon splashes, no bright pink); no gore over UI.
* No `Math.random()`; no external images.

## 13. Toolkit API (src/render/pixel)

| Module | What |
|---|---|
| `palette.ts` | `RAMPS`, `PAL`, `PALETTE_HEX`/`PALETTE_U32`, `INK`, `color('bone.5')`, `ramp(name, i)`, `shiftColor`, `rampOf`, `rgba`, `hexToU32`, `quantizeColor`, `quantizeLut`, `isOnPalette`, `mix` |
| `prng.ts` | `prng(seed)` (`next/int/range/chance/pick/jitter/fork`), `hash3`, `noise3`, `smoothNoise`, `valueNoise2`, `fbm2` |
| `buffer.ts` | `PixelBuffer` (`get/set/plot/blend/stipple`, `fillRect/strokeRect/hline/vline/line/polyline`, `fillEllipse/strokeEllipse/fillCircle`, `fillPolygon`, `capsule`, `blit` (flip, map, clipToDest), `blitRotated` (nearest, pixel-perfect), `blitDithered`, `crop/clone/bounds/map`) |
| `dither.ts` | `BAYER4/8`, `bayer4/8`, `ditherStep`, `ditherPick`, `ditherRamp` |
| `post.ts` | `outline` (ink/selective, 4/8-conn.), `rim`, `shade`, `swapRamp`, `recolor`, `silhouette`, `flash`, `quantize`, `dropShadow` |
| `sprite.ts` | DSL: `parseSprite(rows, legend)`, `sprite()`, `lazySprite()`, `gridRows`, `flipX/flipY`, `pad` |
| `materials.ts` | `MAT` presets, `tone`, `shader`, `matColor`, `verticalTone` |
| `rig.ts` | `skeleton`, `solve`, `renderRig`/`drawRig` (parts, z, severed → stumps, only → gibs, outline, rim, flash, flipX), `Clip`/`sampleClip`/`clipProgress`, `lerpPose`/`addPoses`, `ease`, `osc`, `stepTime`, `drawSmearTrail`, `defaultStump`, `subtree`/`hiddenBones` |
| `light.ts` | `LightMap` (`render`, `setStatic`, `apply(scene, emissive)`, `at`, `debugInto`), `LIGHT`, `AMBIENT`, `blitEmissive`, `flickerAt` |
| `scene.ts` | `LitFrame` (albedo → light → present with clamp) |
| `nine-slice.ts`, `frames.ts` | `NineSlice`, `drawNineSlice`, `nineSliceBuffer`, `buildNineSlice`; `ironFrame`, `boneFrame`, `parchmentPanel`, `waxSeal`, `divider` |
| `font.ts` | 3×5 font: `drawText`, `textWidth`, `textBuffer` |
| `canvas.ts`, `cache.ts` | `bufferToCanvas`, `putBuffer`, `drawBuffer`, `canvasFor`, `cachedCanvas`; `ArtCache`, `cachedBuffer` |
| `relight.ts` | material-preserving relight: `relightColor`, `relightEntry`, `lightClass`, tables used by `LightMap.apply` |
| `styleframe/` | reference implementations: `humanoid.ts` (standard 90 px skeleton), `parts.ts` (`pt`, `along`, `limb` incl. twin bones, `drawBlade`), `hero.ts`, `skeleton-soldier.ts`, `gore.ts` (decals, bursts, `gibFlight`), `ossuary.ts` (`OssuaryLayout`, `OSSUARY_LAYOUT`, `HUD_SAFE`, `SLOTS`, `lightLevel`, `renderOssuary(t, { scene, light, guides })`) |

## 14. Gallery and verification

* Every art area adds `src/render/<area>/gallery.ts` exporting `galleryEntries: GalleryEntry[]`
  (`{ id, group, w, h, scale?, animated?, label?, draw(ctx, tMs) }`, type from `src/render/pixel`). It is picked up
  automatically; never edit `src/dev/gallery.ts`. Use your area name as `group` (`actors`, `env`, `fx`, `icons`, `ui`).
* `gallery.html#<group>` shows one group, `?t=<ms>` freezes time; `window.__gallery` exposes `ready`, `groups`,
  `assets`, `palette`, `t`, `errors`. Make **t = 0 the most representative frame** of an animated entry (art:check
  and reviewers look at it): offset loops so t = 0 is the strike, the recoil, the gore, not a neutral pose.
* Debug-only canvases that are intentionally off-palette (raw light maps, true-colour comparisons) end in
  `_lightmap` or say so in their label.
* Verify: `nix develop -c pnpm build && nix develop -c pnpm smoke '/gallery.html#<group>'`, then
  `nix develop -c pnpm art:check <group>` (palette %, blank/flat/too dark) and **look** at the PNGs with an image
  reader. Compare side by side with `#styleframe`. Iterate until it matches.
