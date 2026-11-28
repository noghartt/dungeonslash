# DungeonSlash — Art Direction (style bible)

Owner: art-toolkit. Read with ADR 0002 (all art is code) and ADR 0009 (renderer, lighting). Every rule here is
implemented in `src/render/pixel/` and demonstrated in `/gallery.html` (`#palette`, `#toolkit`, `#styleframe`).
**The style frame is the bar**: `src/render/pixel/styleframe/` (hunter, skeleton_soldier, Ossuary hall). If your art
does not sit next to it without looking foreign, it is not done.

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

82 colours in 10 ramps (`palette.ts`: `RAMPS` hex, `PAL` packed, `PALETTE_HEX` flat list, refs `'bone.5'`). Each ramp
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

Colour roles used everywhere (keep consistent across UI, icons and world):

* **Rarity**: common `bone[5]`, magic `teal[6]`, rare `gold[6]`, cursed `violet[6]`, relic `blood[6]`.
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
| Portrait | 48×48 | bust from the hero rig, framed |
| Body diagram | 48×96 | parts coloured by condition |
| UI frames | corner 9, border 5 (iron) / 7 (bone), padding ≥ 3 | `frames.ts`; buttons ≥ 16 tall |
| Fonts | canvas: 3×5 (`font.ts`, ×2 for damage numbers); DOM: Silkscreen / Tiny5 body, Jacquard 12/24 + Jacquarda Bastarda 9 titles | text never smaller than the 3×5 font |

### 4.1 Two framings of every room

The same diorama is generated in two framings by one generator (`OssuaryLayout` in `styleframe/ossuary.ts`):

* **Room / exploration view** (`ROOM_LAYOUT`, `styleframe/ossuary_room`): the whole hall; horizon 170, wall foot
  y 258, feet line y 330; architecture at detail scale 1 (7 px skulls).
* **Battle view** (`BATTLE_LAYOUT`, `styleframe/ossuary_battle`, guides in `styleframe/ossuary_battle_guides`): the
  camera pushed in. Wall details ×1.5 (10 px skulls, 33×13 masonry, 64 px pillars), horizon 116, wall foot y 196,
  the floor band is the lower third of the stage, foreground silhouettes frame left/right.

**Battle HUD-safe areas** (`BATTLE_HUD`): top strip **y 0–28** (turn order), bottom **y 276–360** (hero panel, belt,
combat log). The stage is **y 28–276**; art continues under the HUD (it is covered, not cropped) but nothing that
matters lives there.

**Battle slots** (`BATTLE_SLOTS`), all on one **floor line y 264**: hero home x 150 (the attacker steps in to ~236
for melee), enemy ranks 1–4 at x **334, 424, 512, 596** (~88 px apart; a size-2 enemy takes two slots). Heads sit
around y 174; **damage numbers and callouts live in y ~60–160** above them (3×5 font ×2 with an ink outline, rising
~20 px and dithering out over ~1.4 s). Bosses may rise into the top strip.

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
* **No**: faces, hands, metal, small sprites/icons features under ~16 px, outlines, text. No random noise
  dithering, no full-screen checkerboards, no semi-transparent pixels in sprites (alpha is 0 or 255).

## 7. Lighting model (ADR 0009)

* Draw the scene **fully lit** (albedo). Then `LightMap.render(lights, t).apply(scene, emissive)`: per pixel
  `ambient × vignette + Σ stepped(falloff_i) × colour_i`, clamped at `maxLight` 1.6, multiplied into the albedo.
* **Ambient**: dungeon `[0.11, 0.10, 0.17]` (cold violet); `AMBIENT.crypt`/`pitch` presets. Darkness must never be
  pure black on architecture: shapes stay faintly readable.
* **Lights** (`LIGHT.*`): torch `[1.2, .93, .68]` r≈175 falloff 1.8 + a squashed floor pool (squash .4); candle
  r≈30 intensity .5; lantern r≈90; moon `[.55, .68, .9]`; ghost, eldritch, blight, blood, muzzle (impact flashes,
  ~160 ms). `flicker` 0.08–0.25 with a `seed` (deterministic in time). The hero's torch radius follows the run's light
  meter (radiant ≥ 76 → ~180 px … dark → ~60 px, pitch-black → ambient only + `AMBIENT.pitch`).
* **Stepped**: 6–7 bands per light with a narrow dithered edge (`steps` 6–7, `edge` 0.3–0.45): flat bands, crisp
  dithered transitions. Wider edges turn overlapping lights into checkerboard noise. Never smooth gradients.
* **Stage fill**: the fight must always read. A broad, dim, warm-neutral light over the stage (the third static light
  in `lightMapFor()` of the style frame) keeps actors ≥ ~45 % lit even far from torches. Darkness affects the *room*, not readability of
  the combatants.
* **Emissive**: flames, candle and lantern glass, undead eyes, magic glyphs, the rose window: mark them unlit with
  `blitEmissive(dst, mask, src, x, y, colours)` or draw them after `apply()`. Each actor module exports its emissive
  colours (`HERO_EMISSIVE`, `SKELETON_EMISSIVE`).
* Static lights go in `lm.setStatic([...])` once; only dynamic lights are re-rendered per frame.
* **Palette clamp last** (`quantize(frame)`); a lit frame must be 100 % on-palette (art:check measures it).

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
* **Decapitation**: neck stump pulse (2–4 px of ichor at 10 fps), skull/head gib arcs up and rolls, big burst.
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
  the battle scene when to apply hit, sparks, sound and gore. Strikes get a **smear trail** (`drawSmearTrail`:
  swept area of the outer blade over the last ~90 ms, bone-white leading edge, dithered tail).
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
* **Atmospheric perspective**: each layer further back is darker, bluer, lower contrast, with fog bands.
* **Ossuary vocabulary**: walls of femur heads (round knobs in staggered courses) banded with skull courses, skull
  crosses and pyramids in niches; clustered gothic pillars with skull capitals; pointed arches with voussoirs; candle
  clusters with wax puddles on ledges and floors; iron sconces with pitch torches; gibbet cages, chains, hooks; broken
  coffins; bone piles; tattered crimson banners with the eye sigil; a rose window as the cold light source.
* **Crimson Cathedral vocabulary** (next biome, same rules): red marble and blood-stained stone (`blood` + `stone`),
  tall lancet windows of `blood`/`violet` glass, tarnished gilt (`gold[2–4]`), blood fonts and channels, flagellant
  hooks, censers, crimson drapery; shadows lean `violet`.
* Every room keeps its stage strip (room view: around y 300–340; battle view: y 196–276) free of tall props in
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
* Titles in blackletter (Jacquard / Jacquarda Bastarda), body in Silkscreen/Tiny5, numbers in the 3×5 canvas font
  with an ink outline (`textBuffer`). Text colours from §3. Hover = 1-step lighter frame + `gold[3]` inner glow line;
  pressed = 1 px down; disabled = `stone` ramp only.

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
| `styleframe/` | reference implementations: `humanoid.ts` (standard 90 px skeleton), `parts.ts` (`pt`, `along`, `limb` incl. twin bones, `drawBlade`), `hero.ts`, `skeleton-soldier.ts`, `gore.ts` (decals, bursts, `gibFlight`), `ossuary.ts` (`OssuaryLayout`, `ROOM_LAYOUT`, `BATTLE_LAYOUT`, `BATTLE_HUD`, `BATTLE_SLOTS`, `renderOssuary`, `renderOssuaryBattle`) |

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
