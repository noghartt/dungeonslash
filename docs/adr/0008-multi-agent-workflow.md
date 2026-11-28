# ADR 0008: Multi-agent workflow — coordinator + isolated workers + cross-family reviewers

* Status: accepted
* Date: 2026-11-28

## Context

The game is built by a swarm of AI agents of different model families working in parallel.

## Decision

* A **coordinator** plans, writes the design docs, splits work by directory ownership
  (`docs/ARCHITECTURE.md`), merges branches and runs reviews. It does not implement features itself.
* Each **worker** runs in its own git worktree/branch, owns a set of directories, commits, and reports. Shared
  contracts (`sim/types.ts`, `data/ids.ts`) only receive additive changes.
* Model assignment: hard/architectural and creative work (art, animation, audio) on Fable 5.2 (high),
  GPT-6.2 Astra (high) or Opus 5.5 (xhigh); contained implementation on Sonnet 5.5 or Gemini 4 Neon.
* **Reviewers run on a different model family** from the author (e.g. Codex Astra reviews Anthropic work,
  Opus/Fable reviews Codex/Gemini work), about one review per two to four authored branches, before or right
  after merge.
* Visual and audio work is verified in the browser: headless Chrome screenshots (`pnpm smoke`) and Cua Driver
  playtests.
* `TODO.md` is the progress board; every decision gets an ADR.

## Consequences

* Merge conflicts concentrate on shared contracts; the coordinator reconciles them.
* Phases gate on merged, reviewed, green (`typecheck`, `test`, `build`, `smoke`) main.
