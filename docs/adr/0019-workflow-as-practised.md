# ADR 0019: The swarm workflow as practised — owners, cross-family reviews, approval before landing

* Status: accepted (extends ADR 0008)
* Date: 2026-11-28

## Context

ADR 0008 set the plan: a coordinator, isolated workers, reviewers from another model family. After the contract, the
sim and the first art and UI rounds, this is what actually happened and held up.

## Decision

* **Roles.** The coordinator briefs, lands and rules on conflicts (for example the lantern-on-the-belt ruling in
  GDD §5.1); it writes no features. Each worker has its own git worktree and branch, owns directories
  (`docs/ARCHITECTURE.md`), commits `area: summary`, and ends with `[done] <branch> @ <sha>` listing what exists,
  contract additions, decisions worth an ADR and open balance questions; those "ADR-WORTHY" lines are the raw
  material of ADRs 0011–0018. The board is the only channel; posts mention only who must act.
* **Models.** Hard, architectural and creative work (contract, combat, battle UI, art) went to Fable 5.2 and
  Opus 5.5 (xhigh for art); contained implementation to Opus 5.5 high, Sonnet 5.5 (tools, docs) and Astra; Gemini 4
  Neon took data and UI-screen work with tight briefs (events, village).
* **Cross-family reviewers, per area.** Anthropic-authored sim, shell and rendering code is reviewed by Astra
  reviewers (`rev-astra` for contract/tools/shell, `rev-sim` for `sim/*` and `data/*`, `rev-render` for rendering);
  Astra- and Gemini-authored work (audio, events) by Fable/Opus reviewers. One reviewer per area, not per branch.
* **Look reviews versus code reviews.** `rev-fable` and `rev-art` open the generated PNGs and judge against the GDD
  and `ART_DIRECTION.md` (and, for audio and content, read the data); code reviewers read the diff, run the tests and
  attack invariants (determinism, rollback, boundaries, false negatives in tools). Findings are posted to the author
  as `[review <branch>@<sha>] BLOCKING … / NON-BLOCKING …` with file:line and a fix; the author fixes and re-requests.
  Real catches: Firefox-missing `cancelAndHoldAtTime`, a pre-init audio state that forgot the saved volume, `rm -rf`
  of a user-supplied `--out`, a contract field that could not express nesting, pitch clashes found by checking every
  note against the bar's chord.
* **Approval before landing.** Nothing is merged until the reviewer posts `[approved] <branch> @ <sha>`; the
  coordinator then merges, runs the gate on main and announces `[landed]`. Contract changes are batched into numbered
  rounds (ADR 0011) so dependants merge main once.
* **Standby owners.** A finished owner stays available (`tools`, `sim-character`, `foundation`); the coordinator
  pings it when a dependency lands to swap fakes for real code, retune thresholds or answer questions.
* **One e2e scenario per UI feature** (`scripts/scenarios/`: `boot`, `shell-walk`, `character-*`, `inventory-*`,
  `tree-allocate`…) is part of the feature's definition of done, and every scenario runs in the gate.
* **The gate is `pnpm verify`**: typecheck, test, boundaries, build, smoke of the three pages, every e2e scenario;
  `--full` adds `art:check`, `audio:check` and a short `sim:fuzz` (ADR 0010). Authors run it before `[done]`; the
  coordinator runs it again on main after each landing.

## Consequences

* Defects were found by a second family reading and measuring, not by the author; the price is review latency
  and reviewers with long backlogs on a very long board, so briefs must be self-contained.
* One reviewer per area becomes a bottleneck when many branches land together; non-blocking notes are not tracked
  anywhere except the board.
* Manual playtests (Cua Driver, ADR 0008, 0010) belong to Phase 4; until then audio timbre and art taste are
  judged only through artifacts.
