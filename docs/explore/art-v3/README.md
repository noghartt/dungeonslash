# Art direction v3 — exploration (research, nothing adopted yet)

Question: how do we reach the dark, detailed gothic pixel look of the user's references (Mournfall, AI "pixel style"
landscapes, classic crawlers) in our first-person view, with grand places and large rooms, while staying original?
Brief and references: `local/design-ref/v3/` (local, uncommitted: the references are copyrighted).

| Report | Lead angle | Model |
|---|---|---|
| [astra-technical.md](astra-technical.md) | measurements, Mournfall teardown, renderer options with costs, asset pipeline mechanics; proof: [astra/aperture.png](astra/aperture.png) (our renderer opening onto the causeway matte) | GPT-6.2 Astra (high) |
| [opus-art-direction.md](opus-art-direction.md) | value / composition deconstruction, gap analysis, catalogue of hero views per dungeon, originality, style rules v3 draft; [opus/hero-value-plans.png](opus/hero-value-plans.png), [opus/ours-notan.png](opus/ours-notan.png) | Opus 5.5 (xhigh), standing in for Fable 5.2 (account rate-limited) |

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
