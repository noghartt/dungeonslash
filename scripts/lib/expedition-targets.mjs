// Expedition-level target bands. Defaults come from the balance brief (#357); docs/systems/world.md ("Expedition targets", written by
// sim-world) overrides them with a fenced block   ```expedition-targets   containing a JSON array like
//   [{ "scenario": "first", "survived": [0.55, 0.65], "reachedBoss": [0.45, 0.55], "killedBoss": [0.25, 0.35], "healthyStandardDeathShare": [0, 0.25] },
//    { "scenario": "veteran", "killedBoss": [0.5, 0.6], "extractedFromDepth2": [0.05, 1], "healthyStandardDeathShare": [0, 0.25] }]
// Scenarios: first = the first expedition of a new hero (bot depth limit 1) · veteran = level 4, one tier of gear, +300 gold (depth limit 2);
// l8 / l12 as in sim:balance. Old names are accepted: `tier` for `scenario` (fresh = first, l4 = veteran), survive/reachBoss/killBoss/
// extractFromD2/healthyDeaths for the metrics below. Metrics (fractions of the scenario's expeditions unless noted):
//   survived                    extracted by any means (boss aftermath, exit room, return bell)
//   reachedBoss / killedBoss    entered the depth-1 boss room / killed the first boss
//   reachedDepth2               got to depth >= 2         extractedFromDepth2   extracted after reaching depth >= 2
//   greedDeathShare             INFORMATION ONLY by ruling (#801; not a default target — measure it with a greedy bot: `--policy '{"greed":1}'`): share of DEATHS where the hero entered the fatal room below 50 % HP, starving or at light < 20
//   healthyStandardDeathShare   share of DEATHS in a standard room (combat) entered with >= 70 % HP: the "unfair" kind the brief wants rare
import { existsSync, readFileSync } from 'node:fs';

export const METRICS = ['survived', 'reachedBoss', 'killedBoss', 'reachedDepth2', 'extractedFromDepth2', 'greedDeathShare', 'healthyStandardDeathShare'];
const METRIC_ALIASES = { survive: 'survived', reachBoss: 'reachedBoss', killBoss: 'killedBoss', reachD2: 'reachedDepth2', extractFromD2: 'extractedFromDepth2', greedDeaths: 'greedDeathShare', healthyDeaths: 'healthyStandardDeathShare', healthyStandardDeaths: 'healthyStandardDeathShare' };
export const SCENARIO_ALIASES = { fresh: 'first', l4: 'veteran' };

export const DEFAULT_EXPEDITION_TARGETS = [
  { scenario: 'first', survived: [0.55, 0.65], reachedBoss: [0.45, 0.55], killedBoss: [0.25, 0.35], healthyStandardDeathShare: [0, 0.25], note: 'first expedition of a new hero (brief #357)' },
  { scenario: 'veteran', killedBoss: [0.5, 0.6], extractedFromDepth2: [0.05, 1], healthyStandardDeathShare: [0, 0.25], note: 'level-4 hero with one tier of gear (brief #357)' },
];

/** Canonical form of one entry: `scenario` (not `tier`), canonical metric names. */
export function normalizeTarget(entry) {
  const out = {};
  for (const [k, v] of Object.entries(entry)) {
    if (k === 'tier' || k === 'scenario') out.scenario = SCENARIO_ALIASES[v] ?? v;
    else out[METRIC_ALIASES[k] ?? k] = v;
  }
  return out;
}

export function loadExpeditionTargets(path = 'docs/systems/world.md') {
  if (existsSync(path)) {
    const m = /```expedition-targets\s*\n([\s\S]*?)```/.exec(readFileSync(path, 'utf8'));
    if (m) {
      let t;
      try { t = JSON.parse(m[1]); } catch (e) { throw new Error(`${path}: the expedition-targets block is not valid JSON (${e.message})`); }
      if (!Array.isArray(t)) throw new Error(`${path}: the expedition-targets block must be a JSON array`);
      return { targets: t.map(normalizeTarget), source: path };
    }
  }
  return { targets: DEFAULT_EXPEDITION_TARGETS, source: 'built-in defaults (brief #357)' };
}
