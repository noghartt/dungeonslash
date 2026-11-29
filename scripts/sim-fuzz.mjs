#!/usr/bin/env node
// Expedition fuzzer: a seeded bot plays whole runs through the public sim API and every call is checked against the
// invariants in scripts/lib/sim-invariants.mjs. See docs/TESTING.md "sim:fuzz".
//
// Usage: pnpm sim:fuzz [--seeds N] [--seed S] [--from S0] [--expeditions K] [--max-depth D] [-v]
//   --seeds N        play seeds S0 … S0+N−1 (default 20, S0 = 1)        --seed S   play exactly seed S (add -v for a trace)
//   --expeditions K  expeditions per seed (default 3; each is village → dungeon → extract/death → village)
//   --max-depth D    the bot stops descending at this depth (default 6)  --max-steps N  action budget per expedition (2500)
//   --hero-level L   start at level L (default 1)   --lifeline  heal to full between rooms (the diver persona always does)
//   --bot own|sim    own = this tool's bot (default); sim = sim-world's `botStep` under the same invariant harness
//   --attrs N        add N to every base attribute (a tough hero reaches bosses, deep and endless levels)
//   --allow-shared-refs  triage: tolerate objects shared between two places of the state (cycles still fail)
//   --no-determinism skip the second run that compares per-step state hashes
//   --sim-root DIR   load the sim from DIR/src/sim (default: this repository; the selftest points it at a fixture)
//   --out DIR        artifact root (default artifacts/sim); failures write <out>/fuzz/<seed>.json
// Exit: 0 all seeds clean · 1 an invariant failed · 3 a sim area is not implemented yet (stubs) · 2 usage / setup error.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parseCli } from './lib/args.mjs';
import { ensureOutDir, resetChild } from './lib/outdir.mjs';
import { c, table } from './lib/report.mjs';
import { createSimLoader } from './lib/sim-loader.mjs';
import { AreaNotImplemented, FuzzFailure, makeEnv, playSeed } from './lib/sim-fuzz.mjs';

const { values } = parseCli({
  seeds: { type: 'string', default: '20', description: 'number of seeds' },
  seed: { type: 'string', description: 'play only this seed' },
  from: { type: 'string', default: '1', description: 'first seed' },
  expeditions: { type: 'string', default: '3', description: 'expeditions per seed' },
  'max-depth': { type: 'string', default: '6', description: 'deepest level the bot dives to' },
  'max-steps': { type: 'string', default: '2500', description: 'actions per expedition before "stuck"' },
  'hero-level': { type: 'string', default: '1', description: 'level the hero starts at (grantXp): a strong bot reaches deeper levels' },
  r7: { type: 'string', default: 'auto', description: "enforce the R7 debt rules (bank share, repay share, DEBT_CAP from src/data/ids.ts): 'auto' = when src/sim uses the constants, 'on', 'off'" },
  bot: { type: 'string', default: 'own', description: "'own' (this tool's bot, default) or 'sim' (sim-world's botStep under the same harness)" },
  attrs: { type: 'string', default: '0', description: 'add N to every base attribute before the first expedition (a tough hero reaches deep levels)' },
  lifeline: { type: 'boolean', description: 'every persona heals to full between rooms (the diver always does): reaches bosses and deep levels' },
  'no-determinism': { type: 'boolean', description: 'skip the replay hash comparison' },
  'allow-shared-refs': { type: 'boolean', description: 'triage mode: do not fail on objects shared between two places of the state (cycles still fail)' },
  'sim-root': { type: 'string', description: 'root containing src/sim (default: repository)' },
  out: { type: 'string', default: 'artifacts/sim', description: 'artifact root' },
  v: { type: 'boolean', short: 'v', description: 'print every action' },
}, process.argv.slice(2), 'Usage: sim-fuzz.mjs [--seeds N] [--seed S]');

if (!['auto', 'on', 'off'].includes(values.r7)) { console.error("sim:fuzz: --r7 must be auto, on or off"); process.exit(2); }
if (!['own', 'sim'].includes(values.bot)) { console.error("sim:fuzz: --bot must be 'own' or 'sim'"); process.exit(2); }
const seeds = values.seed !== undefined ? [Number(values.seed)] : Array.from({ length: Number(values.seeds) }, (_, i) => Number(values.from) + i);
if (seeds.length === 0 || seeds.some((s) => !Number.isInteger(s) || s < 0)) { console.error('sim:fuzz: --seeds / --seed / --from must give at least one non-negative integer seed'); process.exit(2); }
for (const [k, min] of [['hero-level', 1], ['attrs', 0]]) if (!Number.isInteger(Number(values[k])) || Number(values[k]) < min) { console.error(`sim:fuzz: --${k} must be an integer >= ${min}`); process.exit(2); }
for (const k of ['expeditions', 'max-depth', 'max-steps']) if (!Number.isInteger(Number(values[k])) || Number(values[k]) < 1) { console.error(`sim:fuzz: --${k} must be a positive integer`); process.exit(2); }
const opts = { simBot: values.bot === 'sim', attrs: Number(values.attrs), heroLevel: Number(values['hero-level']), lifeline: values.lifeline, expeditions: Number(values.expeditions), maxDepth: Number(values['max-depth']), maxSteps: Number(values['max-steps']), verbose: values.v, log: (m) => console.log(m) };

const AREAS = { run: 'src/sim/run/index', village: 'src/sim/village/index', inventory: 'src/sim/inventory/index', body: 'src/sim/body/index', dungeon: 'src/sim/dungeon/index', items: 'src/sim/items/index', stats: 'src/sim/stats/index' };

let loader;
let code = 0;
const failures = [];
const rows = [];
const totals = { expeditions: 0, deaths: 0, extractions: 0, fights: 0, steps: 0, maxDepth: 0, bought: 0, sold: 0, rejected: {}, rooms: {}, actions: {} };
const t0 = Date.now();
try {
  loader = await createSimLoader({ root: values['sim-root'] ?? process.cwd() });
  const api = {};
  for (const [name, path] of Object.entries(AREAS)) {
    if (loader.exists(path)) api[name] = await loader.load(path);
    else if (['run', 'dungeon', 'items'].includes(name)) { console.error(c.red(`sim:fuzz: ${path} not found under ${loader.root}`)); process.exit(2); }
  }
  if (values.bot === 'sim' && (typeof api.run.createBot !== 'function' || typeof api.run.botStep !== 'function')) { console.error(c.red('sim:fuzz: --bot sim needs sim/run to export createBot and botStep')); process.exit(2); }
  // the sim's own burial kit (R4b): base → units, read from src/sim/run/flow; fixtures without one fall back to a 12-unit cap
  if (loader.exists('src/sim/run/flow')) { try { const flow = await loader.load('src/sim/run/flow'); if (Array.isArray(flow.BURIAL_KIT)) api.burialKit = new Map(flow.BURIAL_KIT.map(([base, n]) => [base, n])); } catch { /* optional */ } }
  const ids = loader.exists('src/data/ids') ? await loader.load('src/data/ids') : {};
  const env = makeEnv(api);
  // R7 (contract-10) debt constants are READ from src/data/ids.ts, never copied; a sim without them (the mini fixture) means "100 % / no cap"
  env.burialKit = api.burialKit ?? null;
  env.consts = { bankShare: ids.DEATH_FEE_BANK_SHARE_PCT ?? 100, repayShare: ids.DEBT_REPAY_SHARE_PCT ?? 100, debtCap: ids.DEBT_CAP ?? Infinity };
  // --r7 auto: enforce the softened debt rules only when the sim actually uses the constants (a sim that has not implemented R7 yet keeps the plain rules)
  const usesR7 = (() => {
    const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : /\.(ts|mjs|js)$/.test(e.name) && !/\.test\./.test(e.name) && e.name !== 'types.ts' ? [join(d, e.name)] : []));
    try { return walk(join(loader.root, 'src/sim')).some((f) => /DEBT_CAP|DEBT_REPAY_SHARE_PCT|DEATH_FEE_BANK_SHARE_PCT/.test(readFileSync(f, 'utf8'))); } catch { return false; }
  })();
  const r7 = values.r7 === 'on' || (values.r7 === 'auto' && usesR7);
  if (!r7) env.consts = { bankShare: 100, repayShare: 100, debtCap: Infinity };
  env.r7 = r7;
  env.allowSharedRefs = Boolean(values['allow-shared-refs']);
  if (!env.baseOf || !env.itemSize) { console.error(c.red('sim:fuzz: sim/items must export baseOf and itemSize')); process.exit(2); }
  ensureOutDir(values.out);
  const fuzzDir = resetChild(values.out, 'fuzz');

  for (const seed of seeds) {
    const ts = Date.now();
    let res;
    try {
      res = playSeed(api, env, seed, { ...opts, check: true });
      if (!values['no-determinism']) {
        let again;
        try { again = playSeed(api, env, seed, { ...opts, check: false, verbose: false }); }
        catch (e2) {
          if (!(e2 instanceof FuzzFailure)) throw e2;
          throw new FuzzFailure('non-deterministic', [`the replay of the same seed failed differently from the first run: ${e2.messages[0]}`, 'the first run was clean, so the sim behaves differently on identical input'], { seed, step: e2.step, expedition: e2.expedition, persona: e2.persona, recent: e2.recent, actions: e2.actions, stateBefore: e2.stateBefore, stateAfter: e2.stateAfter, hashes: e2.hashes });
        }
        if (again.finalHash !== res.finalHash || again.hashes.length !== res.hashes.length || again.hashes.some((h, i) => h !== res.hashes[i])) {
          const i = res.hashes.findIndex((h, k) => h !== again.hashes[k]);
          throw new FuzzFailure('non-deterministic', [`the same seed gave a different state at step ${i < 0 ? Math.min(res.hashes.length, again.hashes.length) : i + 1} (hash ${res.hashes[i]} vs ${again.hashes[i]}); first run's action there: ${res.actions[i < 0 ? 0 : i] ?? '?'}`, 'something in sim reads Math.random / Date.now / an unseeded source or iterates an unordered structure'], { seed, step: i + 1, expedition: -1, persona: res.stats.persona, recent: res.actions.slice(Math.max(0, (i < 0 ? 0 : i) - 12), (i < 0 ? 0 : i) + 1), actions: res.actions, stateBefore: null, stateAfter: null, hashes: res.hashes });
        }
      }
    } catch (e) {
      if (e instanceof AreaNotImplemented) {
        console.log(c.yellow(`sim:fuzz: area not implemented: ${e.message}`));
        console.log('          the contract stubs still throw; nothing to fuzz yet (exit 3). Re-run after the sim areas land.');
        code = 3;
        break;
      }
      if (e instanceof FuzzFailure) {
        failures.push(e);
        const file = join(fuzzDir, `${e.seed}.json`);
        mkdirSync(fuzzDir, { recursive: true });
        writeFileSync(file, JSON.stringify({ seed: e.seed, kind: e.kind, step: e.step, expedition: e.expedition, persona: e.persona, messages: e.messages, recentActions: e.recent, actions: e.actions, events: e.events ?? null, stateBefore: e.stateBefore, stateAfter: e.stateAfter, hashes: e.hashes, repro: `pnpm sim:fuzz --seed ${e.seed} -v` }, null, 2));
        console.log(`${c.red('FAIL')} seed ${e.seed}  ${e.kind} at step ${e.step} (expedition ${e.expedition + 1}, persona ${e.persona})`);
        for (const m of e.messages) console.log(c.red(`     ${String(m).split('\n').join('\n     ')}`));
        if (e.recent?.length) console.log(c.dim(`     last actions: ${e.recent.join(' → ')}`));
        console.log(c.dim(`     repro: pnpm sim:fuzz --seed ${e.seed} -v    artifact: ${relative(process.cwd(), file)}`));
        rows.push([seed, c.red('FAIL'), e.step, '-', '-', '-', '-', `${Date.now() - ts} ms`]);
        continue;
      }
      throw e;
    }
    const s = res.stats;
    rows.push([seed, c.green('ok'), res.steps, `${s.expeditions}: ${s.extractions}x/${s.deaths}†`, s.maxDepth, s.fights, s.persona, `${Date.now() - ts} ms`]);
    totals.steps += res.steps; totals.expeditions += s.expeditions; totals.deaths += s.deaths; totals.extractions += s.extractions; totals.fights += s.fights;
    totals.flees = (totals.flees ?? 0) + (s.flees ?? 0); totals.maxDepth = Math.max(totals.maxDepth, s.maxDepth); totals.bought += s.bought; totals.sold += s.sold;
    for (const k of ['rejected', 'rooms', 'actions']) for (const [a, n] of Object.entries(s[k])) totals[k][a] = (totals[k][a] ?? 0) + n;
    if (values.v) console.log('');
  }
} catch (e) {
  console.error(c.red(`sim:fuzz: ${e.stack ?? e.message}`));
  code = 2;
} finally {
  await loader?.close();
}

if (code === 0 || failures.length) {
  if (rows.length && (seeds.length > 1 || failures.length)) { console.log(''); table(['seed', 'result', 'steps', 'expeditions (extract/death)', 'depth', 'fights', 'persona', 'time'], rows); }
  if (totals.expeditions) {
    const top = (o, n = 6) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${k} ${v}`).join(', ');
    console.log(`\n${totals.expeditions} expeditions: ${totals.extractions} extracted, ${totals.deaths} died; ${totals.fights} fights, ${totals.steps} checked actions, deepest level ${totals.maxDepth}; bought ${totals.bought}, sold ${totals.sold}`);
    console.log(c.dim(`flee checks (slip past a fight, contract-6): ${totals.flees ?? 0}`));
    console.log(c.dim(`rooms entered: ${top(totals.rooms, 12)}`));
    console.log(c.dim(`actions: ${top(totals.actions, 10)}`));
    if (Object.keys(totals.rejected).length) console.log(c.dim(`rejected (ok:false, state unchanged): ${top(totals.rejected, 8)}`));
  }
  if (failures.length > 1) {
    // failure classes: same kind + same first message once ids and numbers are blanked: one bug usually fails many seeds
    const classes = new Map();
    for (const f of failures) {
      const sig = `${f.kind}: ${String(f.messages[0]).replace(/[#@]?\b[a-z]*[0-9][0-9a-z]*\b/gi, '#').replace(/\s+/g, ' ').slice(0, 110)}`;
      const e = classes.get(sig) ?? { n: 0, seeds: [] };
      e.n++; if (e.seeds.length < 6) e.seeds.push(f.seed);
      classes.set(sig, e);
    }
    console.log('\nfailure classes (same kind and message shape):');
    for (const [sig, e] of [...classes].sort((a, b) => b[1].n - a[1].n)) console.log(`  ${String(e.n).padStart(3)} × ${sig}   seeds ${e.seeds.join(', ')}`);
  }
  if (failures.length) code = 1;
  console.log(failures.length ? c.red(`\nsim:fuzz FAILED: ${failures.length}/${seeds.length} seeds (${failures.map((f) => f.seed).join(', ')}) -> ${values.out}/fuzz/<seed>.json`) : c.green(`\nsim:fuzz ok: ${seeds.length} seed(s), ${((Date.now() - t0) / 1000).toFixed(1)} s`));
}
process.exit(code);
