// Expedition-level target bands. Defaults come from the balance brief (#357); docs/systems/world.md can override them with a
// fenced block   ```expedition-targets   containing a JSON array like
//   [{ "tier": "fresh", "survive": [0.55, 0.65], "reachBoss": [0.45, 0.55], "killBoss": [0.25, 0.35], "greedDeaths": [0.5, 1], "healthyDeaths": [0, 0.2] },
//    { "tier": "l4", "killBoss": [0.5, 0.6], "extractFromD2": [0.05, 1] }]
// Metrics (fractions of expeditions unless noted):
//   survive        extracted (by any means: boss aftermath, exit room, return bell)
//   reachBoss      entered the depth-1 boss room         killBoss   killed a boss (depth 1 for a first run)
//   extractFromD2  extracted after reaching depth >= 2    reachD2    reached depth >= 2
//   greedDeaths    share of DEATHS where the hero entered the fatal room hurt (< 50 % HP), starving or in the dark (light < 20)
//   healthyDeaths  share of DEATHS in a standard room (combat) entered healthy: the "unfair" kind the brief wants rare
import { existsSync, readFileSync } from 'node:fs';

export const DEFAULT_EXPEDITION_TARGETS = [
  { tier: 'fresh', survive: [0.55, 0.65], reachBoss: [0.45, 0.55], killBoss: [0.25, 0.35], greedDeaths: [0.5, 1], healthyDeaths: [0, 0.2], note: 'first expedition of a new hero (brief #357)' },
  { tier: 'l4', killBoss: [0.5, 0.6], extractFromD2: [0.05, 1], greedDeaths: [0.5, 1], healthyDeaths: [0, 0.2], note: 'level-4 hero with one tier of gear (brief #357)' },
];

export function loadExpeditionTargets(path = 'docs/systems/world.md') {
  if (existsSync(path)) {
    const m = /```expedition-targets\s*\n([\s\S]*?)```/.exec(readFileSync(path, 'utf8'));
    if (m) {
      let t;
      try { t = JSON.parse(m[1]); } catch (e) { throw new Error(`${path}: the expedition-targets block is not valid JSON (${e.message})`); }
      if (!Array.isArray(t)) throw new Error(`${path}: the expedition-targets block must be a JSON array`);
      return { targets: t, source: path };
    }
  }
  return { targets: DEFAULT_EXPEDITION_TARGETS, source: 'built-in defaults (brief #357)' };
}

export const METRICS = ['survive', 'reachBoss', 'killBoss', 'reachD2', 'extractFromD2', 'greedDeaths', 'healthyDeaths'];
