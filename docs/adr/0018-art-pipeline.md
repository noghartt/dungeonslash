# ADR 0018: Art pipeline of record — one palette, relight on the albedo's own ramp, one staging, contracts per art area

* Status: accepted (implements ADR 0002 and 0009; amended by ADR 0036: three v2 accent ramps join the palette and
  pre-lit v2 sprites get a softened relight)
* Date: 2026-11-28

## Context

Several art workers (toolkit, hero and monsters, environments, FX, icons/UI) draw in parallel without seeing each
other's output, and the UI authors build against icon and sprite functions before the art exists. ADR 0002 and 0009
fixed the approach; the decisions below are what made the pieces fit. The style bible is `docs/ART_DIRECTION.md`;
the style frame (`src/render/pixel/styleframe/`) is the bar every new asset is compared with.

## Decision

* **One master palette** (`src/render/pixel/palette.ts`): named dark→light ramps (stone, bone, blood, rust, flesh,
  gold, sick, violet, teal, steel…), `stone[0]` is ink. Art is drawn into `PixelBuffer`s (no smoothing, alpha 0 or
  255) and the last step of every frame is `quantize()`, so on-screen pixels are palette colours (`art:check` measures
  it). The DOM theme (`src/ui/theme.css`) uses only palette colours (`theme.test.ts` fails on others).
* **Material-preserving relight** (`relight.ts`). Scenes are drawn fully lit (albedo) and multiplied by a stepped,
  dithered `LightMap`; a lit pixel **stays on its own ramp** and picks the step whose luminance the light reaches
  (bone stays bone, steel steel, blood blood) instead of RGB-multiplying. Named exceptions only: *sink* (below a
  ramp's floor everything falls into cold stone), *hot* (in the hottest band of warm light, l > 1.08, stone step ≥ 3 hops onto tan limestone),
  *moon* (cold light cools pale surfaces), *tint* (coloured light recolours onto its own ramp). Non-palette pixels
  (translucent fog) fall back to a multiply and are clamped afterwards. Emissives (flames, eyes, glass, magic) are
  masked out of lighting.
* **One staging for exploration and battle** (`OSSUARY_LAYOUT`, `HUD_SAFE`, `SLOTS` in `styleframe/ossuary.ts`;
  ART_DIRECTION §4.1): top strip y 0–16 and bottom deck y 290–360 are HUD-safe, stage 16–290, **floor line y 270**
  for every combatant's feet, hero home x 140, enemy ranks 1–4 at x 332/412/492/572, humanoids **90 px** tall.
  Only the style-frame Ossuary hall exists so far, drawn at detail scale 1.5 for this staging.
* **The light meter** (0–100, GDD §9.1) drives the hero's light and the room's fixtures together (`lightLevel()`:
  hero radius `50 + 140·m`, sconces and candles go out as the band darkens), and **actors keep a light floor**
  (`AMBIENT_ACTOR_FLOOR` ≈ 0.5, applied through the actors' occlusion mask) so a fight reads at every level.
* **Gallery framework**: any `src/render/**/gallery.ts` exporting `galleryEntries: GalleryEntry[]` is picked up by
  `import.meta.glob` in `src/dev/gallery.ts` (and the catalog); nobody edits the gallery page. Canvases carry
  `data-asset="<group>/<id>"`, `?t=` freezes time, `window.__gallery` feeds `art:check` (ADR 0010).
* **Actors**: `ActorSprite` (`src/render/sprites/types.ts`) is what the battle scene sees: base animations plus every
  `SkillAnim`, a fallback chain per animation, `impact`/`release` markers the scene syncs damage, FX and sound to,
  attach points, part visuals (`ok/hurt/mangled/severed`), detachable gibs, conditions. Actors draw their albedo
  facing right (enemies flipped), anchor between the feet, and flag emissive and occlusion pixels. `RigActor` implements
  it on the paper-doll rig from a `RigDef` plus one clip per animation. Monster areas register by exporting
  `actors` from `src/render/sprites/<area>/actors.ts` (glob-collected, checked against `CREATURES`); a creature
  without art gets the style-frame skeleton (`placeholder === true`).
* **Icon seam** (`src/render/icons/index.ts`): fixed signatures and sizes (`itemIcon(baseId, {rarity})` at 24 px per
  cell, `skillIcon`, `statusIcon`, `bodyDiagram`…), cached shared canvases, deterministic, no DOM work at import. UI
  was written against placeholders; art-ui replaces the drawing, not the signatures.
* **UI skin by CSS custom properties**: the inventory CSS reads `--ds-skin-*` (slot, cell, well images) with
  fallbacks to the flat theme, so skinned art can be switched on without touching components.

## Consequences

* Mixed art areas look like one game, and lighting never turns bone into mud; the cost is a relight table per
  palette/light class and a hard rule that all art enters through the palette.
* Environment art (`src/render/env` does not exist yet) must follow the same rule: generate rooms at detail scale 1.5
  for this staging and never upscale a rendered layer.
* The staging and light meter are defined in the Ossuary style frame (`styleframe/ossuary.ts`), not in the toolkit
  proper; other dungeons must conform to its constants rather than import a neutral module.
* At the time of writing the icon drawings and the `--ds-skin-*` provider are placeholders/unset in main (art-ui is
  in progress), and most monsters still use the placeholder skeleton.
* Visual quality is judged by looking at generated PNGs (ADR 0010); `art:check` only catches broken art.
