# Agent notes for DungeonSlash

* Read `docs/GDD.md`, `docs/ARCHITECTURE.md` and the ADRs in `docs/adr/` before changing code.
* Run tools through the nix dev shell: `nix develop -c pnpm <script>` (install, typecheck, test, build, smoke).
* Touch only the directories your task owns (ownership table in `docs/ARCHITECTURE.md`). Shared contracts
  (`src/sim/types.ts`, `src/data/ids.ts`) get additive changes only; report them in your answer.
* `src/sim` and `src/data` stay DOM-free and deterministic (seeded RNG from `src/core/rng.ts`).
* Art is generated in code (the legacy set) or comes from the v2 pack: generated images cleaned to palette pixel
  art by `scripts/assets` and committed under `assets/v2` (contract `docs/ASSETS_V2.md`, ADR 0036); nothing else is
  an asset, and nothing in code names a pack file (it is discovered; every asset falls back to the legacy art).
  Audio is synthesized in code or comes from the v2 audio pack under `assets/v2/audio` (ADR 0037, `docs/ASSETS_V2.md`
  § 6), with the synth as the per-id fallback (`?sound=legacy|v2` pins the set; listen in `/jukebox.html`). Verify visuals with `pnpm build && pnpm smoke <routes>` (`?art=legacy|v2` pins the
  set) and look at `screenshots/*.png`.
* Before finishing: `typecheck`, `test` and `build` pass; commit on your branch with `area: summary` messages.
