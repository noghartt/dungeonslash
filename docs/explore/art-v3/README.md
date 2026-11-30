# Art direction v3 — exploration (research, nothing adopted yet)

Question: how do we reach the dark, detailed gothic pixel look of the user's references (Mournfall, AI "pixel style"
landscapes, classic crawlers) in our first-person view, with grand places and large rooms, while staying original?
Brief and references: `local/design-ref/v3/` (local, uncommitted: the references are copyrighted).

| Report | Lead angle | Model |
|---|---|---|
| [astra-technical.md](astra-technical.md) | measurements, Mournfall teardown, renderer options with costs, asset pipeline mechanics; proof: [astra/aperture.png](astra/aperture.png) (our renderer opening onto the causeway matte) | GPT-6.2 Astra (high) |
| [opus-art-direction.md](opus-art-direction.md) | value / composition deconstruction, gap analysis, catalogue of hero views per dungeon, originality, style rules v3 draft; [opus/hero-value-plans.png](opus/hero-value-plans.png), [opus/ours-notan.png](opus/ours-notan.png) | Opus 5.5 (xhigh) |
| [fable-art-direction.md](fable-art-direction.md) | independent third study (seven laws, places modelled on real sites, the sexton identity, v3 deltas, slice "The Descent"), then §9: a second opinion on the two above and rulings on every open decision; [fable/value-plans.png](fable/value-plans.png) | Fable 5.2 (high) |

Frame studies: [concepts/](concepts/README.md) (first code-painted concepts, the flat "drawing" counter-example)
and [frames/](frames/README.md) (six kinds of frame × Astra, Fable, Opus at xhigh, side-by-side comparisons).

## Where both agree

* **Resolution is not the gap.** Our 640×360 grid is cleaner and as fine as any reference; most references are
  painted / AI "pixel style" with mixed pixel sizes. Keep true pixel art, one pixel size, the palette; take the
  *painting* (value plan, lit far plane, fog, backlight, scale), not the texture.
* **The gap is the picture plan:** crushed values (≈ 80 % of our battle stage under L\* 10, `stone[0]` alone 21 %;
  `sceneLook()` cuts the ambient to 0.68×, v2 #1 asks for ≥ 60 % in the darkest steps), no lit far plane, small
  closed boxes with no sky, prompts over the vanishing point.
* **Grand spaces: keep the grid raycaster** and extend it — sky panorama, painted mattes seen through openings
  (proved: 22 % of the frame, ~0.2 ms), backlit directional fog, light shafts, gaze pitch, long hero maps,
  reflections. Sectors or WebGL only if the design needs reachable stacked spaces (weeks, not days).
* **Hybrid assets:** procedural where the art is systemic (textures, wear, gore, FX, light), authored where it is a
  hero (set pieces, mattes, view models, enemy key shapes) as palette-indexed sources baked at build time; runtime
  relight, wounds, stumps and gibs stay. AI generation only for concept exploration, never shipped unrepainted.
  ADR 0002 changes from "all art is code" to "all art is processed by code".
* **Mournfall:** borrow the fidelity hierarchy (calm world, rich figures, richest view model) and chunky iconic
  enemies; avoid unlit sticker sprites, mixed pixel grids, a painted gun in a pixel world, generic prompt designs.
* **v2 #1 must be replaced** by plane-based value targets (near frame dark, far silhouettes lifted, focal contrast).

## Where they differ (decisions to take)

| Topic | Astra | Opus |
|---|---|---|
| Enemy production | hand-authored layered parts (Aseprite), baked per rank, painted torso under each limb | "volume proxies": primitives posed by our rigs, rendered per rank and relit, then procedural detail |
| Proportions | keep v2 (7–7.5 heads) | 6–6.5 heads, signature shape ≥ 15 % of the silhouette |
| First slice | Drowned Abbey: split-gate vista, broken-roof nave, drowned monk, lantern, light gauge | "Gate to Nave": Gravenhold gate vista of the Crimson Cathedral, 16–20-cell nave, blood cultist, lantern + longsword, battle hero panel |
| Our hook | "a cathedral as an injured body" (rib arches, split bell mouths, tide notches) | "the body as an offering" (ex-votos, anatomical plates), warm near / cold far, one shape per dungeon |
| Value metric | display luma per plane (near ≤ 24, far 28–80) | CIE L\* over the stage (median 12–22, ≤ 15 % near-black, `stone[0]` ≤ 5 %) |

Also flagged (Opus): the hero's tricorn (Bloodborne) and the zealot's capirote (Blasphemous) are borrowed silhouettes.

## Fable's rulings (§9.4 of its report; proposals, not adopted)

| Decision | Ruling |
|---|---|
| Enemy production | Opus's relit volume proxy for the body + authored bitmaps for head, hands, weapon head and signature shape at ranks 1 and 3, on Astra's part contract; a proxy-only vs proxy-plus-keys bake-off inside the slice |
| Proportions | humans 6 heads, grunts 5–5.5, elites 6.5, bosses ≥ 7 (rank-4 head 9 → 11 px) |
| First slice | "The Descent": Cathedral gate vista → Long Gallery → Charnel Well → shrouded skeleton → bell lantern + spade → hero plate; then Opus's nave, then Astra's Abbey; Astra's acceptance tests |
| Signature hook | "one flame is yours" + the bell, carried by a sexton identity (bell, candle, spade); offerings for the body UI and shrines; one wound per place |
| Value metric | per plane (Astra), masks from the G-buffer, in L\* (Opus), light tests in brilliance (L\* under-reads crimson and violet); < L\* 10: ≤ 55 % in fights, ≤ 40 % in halls and vistas; `stone[0]` ≤ 5 % |
| Tricorn hero | change the outfit, not just the hat: candle-brim hat and a sexton's tool; keep the coat and pistol |
| Capirote zealot | a bell worn as a helm |
