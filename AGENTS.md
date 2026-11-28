# Agent notes for DungeonSlash

* Read `docs/GDD.md`, `docs/ARCHITECTURE.md` and the ADRs in `docs/adr/` before changing code.
* Run tools through the nix dev shell: `nix develop -c pnpm <script>` (install, typecheck, test, build, smoke).
* Touch only the directories your task owns (ownership table in `docs/ARCHITECTURE.md`). Shared contracts
  (`src/sim/types.ts`, `src/data/ids.ts`) get additive changes only; report them in your answer.
* `src/sim` and `src/data` stay DOM-free and deterministic (seeded RNG from `src/core/rng.ts`).
* No external assets: art and audio are generated in code. Verify visuals with `pnpm build && pnpm smoke <routes>`
  and look at `screenshots/*.png`.
* Before finishing: `typecheck`, `test` and `build` pass; commit on your branch with `area: summary` messages.
