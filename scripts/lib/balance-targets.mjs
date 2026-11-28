// Balance target bands. Defaults come from the Phase 2 brief; docs/systems/combat.md can override them with a fenced
// block   ```balance-targets   containing a JSON array of
//   { "tier": "starter", "depth": 1, "kind": "combat", "win": [0.85, 0.95], "turns": [8, 20], "note": "…" }
// (`dungeon` optional; `win` and `turns` optional; first matching entry wins).
import { existsSync, readFileSync } from 'node:fs';

export const DEFAULT_TARGETS = [
  { tier: 'starter', depth: 1, kind: 'combat', win: [0.85, 0.95], turns: [8, 20], note: 'depth-1 standard fight ≈ 90% wins with attrition' },
  { tier: 'starter', depth: 1, kind: 'elite', win: [0.65, 0.75], turns: [8, 20], note: 'elite ≈ 65–75%' },
  { tier: 'l4', depth: 1, kind: 'boss', win: [0.5, 0.6], turns: [8, 30], note: 'first boss ≈ 50–60% at level ~4' },
];

export function loadTargets(path = 'docs/systems/combat.md') {
  if (existsSync(path)) {
    const m = /```balance-targets\s*\n([\s\S]*?)```/.exec(readFileSync(path, 'utf8'));
    if (m) {
      try {
        const t = JSON.parse(m[1]);
        if (!Array.isArray(t)) throw new Error('not an array');
        return { targets: t, source: path };
      } catch (e) { throw new Error(`${path}: the balance-targets block is not valid JSON (${e.message})`); }
    }
  }
  return { targets: DEFAULT_TARGETS, source: 'built-in defaults (brief)' };
}

export const targetFor = (targets, cell) => targets.find((t) => t.tier === cell.tier && t.depth === cell.depth && t.kind === cell.kind && (!t.dungeon || t.dungeon === cell.dungeon));

/** 'LOW' / 'HIGH' / null for a value against [lo, hi]. */
export const band = (v, range) => (!range ? null : v < range[0] ? 'LOW' : v > range[1] ? 'HIGH' : null);
