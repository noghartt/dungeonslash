# ADR 0002: All art is generated in code (procedural pixel art)

* Status: accepted (amended by ADR 0036: art may also come from the generated v2 pack, processed by code; this
  procedural art stays as the legacy set and as the fallback of every asset)
* Date: 2026-11-28

## Context

No image-generation tools are available to the agents, and hand-made PNGs cannot be reviewed or changed in parallel
by text-based agents. The game needs a lot of art: a hero with visible equipment and missing limbs, ~20 enemies,
6 bosses, 2+ dungeon biomes, a village, ~120 item icons, UI frames, gore.

## Decision

All visuals are produced by TypeScript at runtime (cached to offscreen canvases at boot or on first use):

1. **A single master palette** (`src/render/pixel/palette.ts`, documented in `docs/ART_DIRECTION.md`). Every
   generator draws with palette ramps; a final quantize step keeps colours on-palette.
2. **Sprite DSL** for hand-authored pixel art (palette-indexed string grids) — used for icons, faces, ornaments and
   details where hand placement matters.
3. **Procedural generators** with parameters and a seeded RNG — used for variety: weapon/armour icons by
   material/shape, dungeon tiles and walls, props, backgrounds, particles.
4. **Paper-doll rigs** for humanoids and monsters: body parts drawn per part, posed by a small skeleton,
   animated procedurally (idle breathing, attack, hit, death). Equipment draws onto the parts; a missing limb is
   simply not drawn (a stump + blood is drawn instead). Dismembered parts become physics gibs.
5. **Post-process passes**: 1px dark outline, ordered dithering for gradients/light falloff, palette clamp.
6. A **gallery page** (`/gallery.html`) renders every asset for review; agents verify visuals by screenshot.

## Consequences

* Art is diffable, reviewable and parallelizable; variants (rarities, biome tints, damage states) are cheap.
* Quality depends on careful generators and a strong style guide; the art-toolkit phase establishes a
  **style frame** (one hero, one enemy, one room) that every later art task must match.
* Boot time includes sprite generation; generators must be fast and cache results.
