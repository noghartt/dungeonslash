#!/usr/bin/env node
// Expedition-level REPORTER (ruling #914): one measurement, one number. It runs sim-world's `measureExpeditions` (src/sim/run/expeditions.ts: the
// veteran builder, the bot, the death classification all live THERE) for the scenarios `first` and `veteran` and compares the result with the
// ```expedition-targets block of docs/systems/world.md (or the built-in defaults). The independent oracle of the bot play is `sim:fuzz`.
//
// Bands are judged against the 95 % Wilson interval of each estimate (ruling #1093): `in`, `edge` (outside by less than sampling noise: printed), `OUT` (the
// whole interval is outside: fails with --strict).
// Usage: pnpm sim:expeditions [--seeds N | --runs M] [--scenarios first,veteran] [--policy '{"maxDepth":2}'] [--seed S] [--strict]
//   --seeds N      expeditions per scenario, spread over the four origins (default 640)       --runs M   M per origin (= --seeds 4·M)
//   --scenarios    first (new hero, depth limit 1) · veteran (level 4, one gear tier, +300 gold, depth limit 2); aliases fresh, l4
//                  · abbey (level 12, rare ilvl-6 gear, +600 gold, the Drowned Abbey, depth limit 1; ADR 0029). Default: all the sim knows.
//   --policy JSON  overrides sim-world's BotPolicy (e.g. '{"greed":1}' for a greedy bot)      --seed S   first seed (default 1)
//   --targets FILE the file holding the block (default docs/systems/world.md)               --strict   out-of-band metrics fail
//   --sim-root DIR load the sim from DIR/src (selftest)      --out DIR  artifact root (artifacts/sim): expeditions.json
// Exit: 0 ok · 1 --strict out-of-band or stuck expeditions · 3 area not implemented · 2 usage (also: the sim has no `measureExpeditions`).
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCli } from './lib/args.mjs';
import { METRICS, SCENARIO_ALIASES, loadExpeditionTargets } from './lib/expedition-targets.mjs';
import { isNotImplemented } from './lib/not-implemented.mjs';
import { ensureOutDir } from './lib/outdir.mjs';
import { c, fmt, pct, table } from './lib/report.mjs';
import { createSimLoader } from './lib/sim-loader.mjs';
import { judgeShare } from './lib/stats.mjs';

const { values } = parseCli({
  seeds: { type: 'string', description: 'expeditions per scenario (default 640)' },
  runs: { type: 'string', description: 'expeditions per origin and scenario (= --seeds 4·M)' },
  scenarios: { type: 'string', description: 'first, veteran, abbey (aliases fresh, l4); default: every scenario the sim knows' },
  policy: { type: 'string', default: '{}', description: "JSON overrides of sim-world's BotPolicy" },
  seed: { type: 'string', default: '1', description: 'first seed' },
  targets: { type: 'string', default: 'docs/systems/world.md', description: 'file with an ```expedition-targets block' },
  strict: { type: 'boolean', description: 'out-of-band metrics fail' },
  'sim-root': { type: 'string', description: 'root containing src/ (default: repository)' },
  out: { type: 'string', default: 'artifacts/sim', description: 'artifact root' },
}, process.argv.slice(2), 'Usage: sim-expeditions.mjs [--seeds N]');

const bad = (m) => { console.error(`sim:expeditions: ${m}`); process.exit(2); };
const list = (s) => s.split(',').map((x) => x.trim()).filter(Boolean);
const seeds = values.seeds !== undefined ? Number(values.seeds) : values.runs !== undefined ? 4 * Number(values.runs) : 640;
const seed0 = Number(values.seed);
if (!Number.isInteger(seeds) || seeds < 1) bad('--seeds / --runs must be a positive integer');
if (!Number.isInteger(seed0) || seed0 < 0) bad('--seed must be a non-negative integer');
let policy;
try { policy = JSON.parse(values.policy); if (policy === null || typeof policy !== 'object' || Array.isArray(policy)) throw new Error('not an object'); } catch (e) { bad(`--policy must be a JSON object (${e.message})`); }

let loader;
let code = 0;
const info = [];
const warnings = [];
const results = [];
try {
  loader = await createSimLoader({ root: values['sim-root'] ?? process.cwd() });
  if (!loader.exists('src/sim/run/expeditions')) bad('src/sim/run/expeditions not found: the reporter needs sim-world\'s measureExpeditions');
  const mod = await loader.load('src/sim/run/expeditions');
  if (typeof mod.measureExpeditions !== 'function') bad('src/sim/run/expeditions does not export measureExpeditions');
  // the scenarios the sim knows (`EXPEDITION_SCENARIOS`; a sim without the list knows the first two)
  const known = Array.isArray(mod.EXPEDITION_SCENARIOS) && mod.EXPEDITION_SCENARIOS.length ? [...mod.EXPEDITION_SCENARIOS] : ['first', 'veteran'];
  const scenarios = values.scenarios === undefined ? known : list(values.scenarios).map((t) => SCENARIO_ALIASES[t] ?? t);
  if (!scenarios.length || scenarios.some((s) => !known.includes(s))) bad(`--scenarios must be a list of ${known.join(', ')} (got "${values.scenarios}")`);
  const { targets, source } = loadExpeditionTargets(values.targets);
  ensureOutDir(values.out);
  const t0 = Date.now();
  // per-expedition records (sim-world's `onRun`, when the sim provides it): death classes per origin and a full dump in expeditions.json
  const runRecords = {};
  for (const scenario of scenarios) {
    const recs = (runRecords[scenario] = []);
    results.push(mod.measureExpeditions({ seeds, scenario, seed0, policy, onRun: (r) => recs.push(r) }));
  }
  const rows = [];
  const summary = [];
  for (const st of results) {
    const healthy = st.healthyStandardDeaths ?? st.deathClasses?.healthy ?? 0; // sim-world's classes (#954) when present
    const metrics = { ...st, healthyStandardDeathShare: st.deaths ? healthy / st.deaths : null, greedDeathShare: st.deaths && st.deathClasses ? (st.deathClasses.greed ?? 0) / st.deaths : null };
    const tgt = targets.find((t) => t.scenario === st.scenario);
    // judged against the 95 % interval of the estimate (ruling #1093): in band / edge (within sampling noise, printed) / OUT (interval wholly outside, fails --strict)
    const flags = [], edges = [], verdicts = {};
    const sampleOf = (key) => (key === 'healthyStandardDeathShare' || key === 'greedDeathShare' ? st.deaths : st.n);
    for (const key of METRICS) {
      const range = tgt?.[key];
      const v = metrics[key];
      if (!range || v === null || v === undefined) continue;
      const j = judgeShare(v, sampleOf(key), range);
      verdicts[key] = j;
      if (j.verdict === 'in') continue;
      const text = `${key} ${j.side} ${pct(v, 1)} (n ${j.n}, 95 % ${pct(j.interval[0], 1)}–${pct(j.interval[1], 1)}) vs ${pct(range[0], 0)}–${pct(range[1], 0)}`;
      (j.verdict === 'out' ? flags : edges).push(text);
    }
    if (flags.length) warnings.push(`${st.scenario}: OUT: ${flags.join('; ')}${tgt?.note ? ` (${tgt.note})` : ''}`);
    for (const e of edges) info.push(`${st.scenario}: edge (within sampling noise): ${e}`);
    summary.push({ scenario: st.scenario, ...metrics, flags, edges, verdicts, target: tgt ?? null });
    rows.push([st.scenario, st.n, pct(st.survived, 0), pct(st.reachedBoss, 0), pct(st.killedBoss, 0), pct(st.reachedDepth2, 0), pct(st.extractedFromDepth2, 0), fmt(st.meanRooms), `${st.deaths}${st.deathClasses ? ': ' + Object.entries(st.deathClasses).map(([k, v]) => `${k} ${v}`).join(', ') : ''} (healthy-standard ${st.healthyStandardDeaths ?? st.deathClasses?.healthy ?? '-'}${metrics.healthyStandardDeathShare === null ? '' : `, ${pct(metrics.healthyStandardDeathShare, 0)}`}), stuck ${st.stuck ?? 0}`, flags.length ? c.red(`OUT: ${flags.join('; ')}`) : edges.length ? c.yellow(`edge: ${edges.map((e) => e.split(' ')[0]).join(', ')}`) : tgt ? c.green('in band') : '']);
  }
  console.log(`sim:expeditions  ${results.reduce((a, r) => a + r.n, 0)} expeditions (${seeds}/scenario, seeds from ${seed0}) in ${((Date.now() - t0) / 1000).toFixed(1)} s via measureExpeditions; bot policy ${JSON.stringify(policy)}; targets: ${source}\n`);
  table(['scenario', 'n', 'survived', 'reached boss', 'killed boss', 'depth 2', 'extracted from d2', 'rooms', 'deaths', 'band'], rows);
  console.log('');
  table(['scenario', 'origin', 'n', 'survived', 'killed boss'], results.flatMap((st) => Object.entries(st.byOrigin ?? {}).map(([o, v]) => [st.scenario, o, v.n, pct(v.n ? v.survived / v.n : 0, 0), pct(v.n ? v.killedBoss / v.n : 0, 0)])));
  for (const st of results) {
    const recs = (runRecords[st.scenario] ?? []).filter((r) => r.outcome === 'dead' && r.deathClass);
    if (!recs.length) continue;
    const classes = [...new Set(recs.map((r) => r.deathClass))].sort();
    console.log('');
    table([`${st.scenario}: deaths by class`, ...classes, 'deaths'], [...new Set(recs.map((r) => r.origin))].sort().map((o) => { const rs = recs.filter((r) => r.origin === o); return [o, ...classes.map((k) => rs.filter((r) => r.deathClass === k).length), rs.length]; }));
  }
  for (const st of results) if (st.underLevelledDeaths !== undefined) console.log(c.dim(`${st.scenario}: underLevelledDeaths ${st.underLevelledDeaths} (information only, not judged: #996)`));
  for (const st of results) console.log(c.dim(`${st.scenario}: causes ${JSON.stringify(st.deathCauses ?? {})} · rooms ${JSON.stringify(st.deathRooms ?? {})}`));
  writeFileSync(join(values.out, 'expeditions.json'), JSON.stringify({ seeds, seed0, policy, targetsSource: source, summary, warnings, runs: runRecords }, null, 2));
} catch (e) {
  if (isNotImplemented(e)) {
    console.log(c.yellow(`sim:expeditions: area not implemented: ${String(e.message).replace(/^not implemented:\s*/, '')}`));
    code = 3;
  } else {
    console.error(c.red(`sim:expeditions: ${e.stack ?? e.message}`));
    code = 2;
  }
} finally {
  await loader?.close();
}
if (code === 0) {
  console.log('');
  for (const w of warnings) console.log(`${c.red('OUT  ')} ${w}`);
  for (const i of info) console.log(`${c.yellow('edge ')} ${i}`);
  const stuck = results.reduce((a, r) => a + (r.stuck ?? 0), 0);
  if (stuck) console.log(`${c.red('ERROR')} ${stuck} expedition(s) got stuck (neither dead nor extracted)`);
  const fail = stuck > 0 || (values.strict && warnings.length > 0);
  console.log(fail ? c.red(`\nsim:expeditions FAILED: ${stuck} stuck, ${warnings.length} out-of-band -> ${values.out}/expeditions.json`) : c.green(`\nsim:expeditions ok: ${warnings.length} out of band (${results.length ? 'edges are printed, not counted' : ''}) -> ${values.out}/expeditions.json`));
  code = fail ? 1 : 0;
}
process.exit(code);
