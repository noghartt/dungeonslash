#!/usr/bin/env node
// Expedition-level report: sim-world's bot plays the FIRST expedition of fresh heroes (and of stronger tiers) and the tool
// reports survival, depth-1 boss reach/kill rate, extraction from depth 2, and WHY heroes die (greed vs unfair deaths)
// against the targets in docs/systems/world.md (```expedition-targets block) or the built-in defaults. See docs/TESTING.md.
//
// Usage: pnpm sim:expeditions [--runs N] [--scenarios first,veteran] [--origins templar,…] [--policy '{"maxDepth":2}'] [--seed S] [--strict]
//   --runs N       expeditions per (scenario, origin)       --expeditions K   consecutive expeditions per hero (default 1)
//   --scenarios    first (new hero, kit, bot depth limit 1) · veteran (level 4, ilvl 2 magic gear, +300 gold, depth limit 2) · l8 · l12
//                  (aliases: fresh = first, l4 = veteran; --tiers is the old name)      --policy JSON   overrides sim-world's BotPolicy
//   --max-steps N  bot action budget per expedition (default 6000; exceeding it is an error: stuck)    --targets FILE   (docs/systems/world.md)
//   --strict       out-of-band metrics fail      --check   also run the sim:fuzz invariants after every bot step (slow)
//   --sim-root DIR load the sim from DIR/src (selftest)       --out DIR   artifact root (artifacts/sim): expeditions.json
// Exit: 0 ok · 1 errors (stuck / exceptions / invariants) or --strict out-of-band · 3 area not implemented · 2 usage.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCli } from './lib/args.mjs';
import { METRICS, SCENARIO_ALIASES, loadExpeditionTargets } from './lib/expedition-targets.mjs';
import { isNotImplemented } from './lib/not-implemented.mjs';
import { ensureOutDir } from './lib/outdir.mjs';
import { c, fmt, pct, table } from './lib/report.mjs';
import { ORIGINS, TIERS, advanceHero, restoreHero } from './lib/sim-archetypes.mjs';
import { makeEnv } from './lib/sim-fuzz.mjs';
import { checkState } from './lib/sim-invariants.mjs';
import { createSimLoader } from './lib/sim-loader.mjs';

const { values } = parseCli({
  runs: { type: 'string', default: '100', description: 'expeditions per (tier, origin)' },
  expeditions: { type: 'string', default: '1', description: 'consecutive expeditions per hero' },
  scenarios: { type: 'string', description: 'first, veteran, l8, l12 (default first,veteran)' },
  tiers: { type: 'string', description: 'old name of --scenarios' },
  origins: { type: 'string', default: ORIGINS.join(','), description: 'origins' },
  policy: { type: 'string', default: '{}', description: "JSON overrides of sim-world's BotPolicy" },
  seed: { type: 'string', default: '1', description: 'base seed' },
  'max-steps': { type: 'string', default: '6000', description: 'bot actions per expedition' },
  targets: { type: 'string', default: 'docs/systems/world.md', description: 'file with an ```expedition-targets block' },
  strict: { type: 'boolean', description: 'out-of-band metrics fail' },
  check: { type: 'boolean', description: 'run the state invariants after every step (slow)' },
  'sim-root': { type: 'string', description: 'root containing src/ (default: repository)' },
  out: { type: 'string', default: 'artifacts/sim', description: 'artifact root' },
}, process.argv.slice(2), 'Usage: sim-expeditions.mjs [--runs N]');

const list = (s) => s.split(',').map((x) => x.trim()).filter(Boolean);
const bad = (m) => { console.error(`sim:expeditions: ${m}`); process.exit(2); };
// the expedition tiers: `fresh` is the untouched new hero; the others reuse the balance tiers but with the same kit-level supplies
const EXP_TIERS = { first: { level: 1, gear: 'kit', depth: 1 }, veteran: { level: 4, gear: { ilvl: 2, rarity: 'magic' }, gold: 300, depth: 2 }, l8: { ...TIERS.l8, gold: 300, depth: 3 }, l12: { ...TIERS.l12, gold: 300, depth: 3 } };
const cfg = { runs: Number(values.runs), expeditions: Number(values.expeditions), tiers: list(values.scenarios ?? values.tiers ?? 'first,veteran').map((t) => SCENARIO_ALIASES[t] ?? t), origins: list(values.origins), seed: Number(values.seed), maxSteps: Number(values['max-steps']) };
if (!Number.isInteger(cfg.runs) || cfg.runs < 1 || !Number.isInteger(cfg.expeditions) || cfg.expeditions < 1 || !Number.isInteger(cfg.maxSteps) || cfg.maxSteps < 1 || !Number.isInteger(cfg.seed) || cfg.seed < 0) bad('--runs, --expeditions, --max-steps must be positive integers and --seed a non-negative integer');
for (const t of cfg.tiers) if (!EXP_TIERS[t]) bad(`unknown scenario "${t}" (${Object.keys(EXP_TIERS).join(', ')}; aliases fresh, l4)`);
for (const o of cfg.origins) if (!ORIGINS.includes(o)) bad(`unknown origin "${o}" (${ORIGINS.join(', ')})`);
if (!cfg.tiers.length || !cfg.origins.length) bad('--scenarios and --origins must not be empty');
let policy;
try { policy = JSON.parse(values.policy); if (policy === null || typeof policy !== 'object' || Array.isArray(policy)) throw new Error('not an object'); } catch (e) { bad(`--policy must be a JSON object (${e.message})`); }

const classify = (entry, step) => {
  // `entry` = the hero's condition when it entered the room it died in
  if (!entry) return 'unknown';
  if (entry.hpPct < 0.5 || entry.starving || entry.light < 20) return 'greed';
  // dying while ENTERING a room (a starvation tick, a lethal hidden trap, a heart attack) is a hazard, never "a healthy hero deathblown in a fight"
  if (step && step.action !== 'advanceCombat') return 'hazard';
  if (entry.roomType === 'boss') return 'boss';
  if (entry.roomType === 'elite') return 'elite';
  if (entry.roomType === 'combat') return entry.hpPct >= 0.7 ? 'healthy' : 'hurt';
  return 'hazard';
};

let loader;
let code = 0;
const errors = [];
const warnings = [];
const info = [];
const results = [];
try {
  loader = await createSimLoader({ root: values['sim-root'] ?? process.cwd() });
  const need = (p) => { if (!loader.exists(p)) bad(`${p} not found under ${loader.root}`); return loader.load(p); };
  const api = { run: await need('src/sim/run/index'), stats: await need('src/sim/stats/index'), items: await need('src/sim/items/index'), rngMod: await need('src/core/rng') };
  for (const [k, p] of [['body', 'src/sim/body/index'], ['inventory', 'src/sim/inventory/index'], ['dungeon', 'src/sim/dungeon/index'], ['village', 'src/sim/village/index']]) api[k] = loader.exists(p) ? await loader.load(p) : null;
  if (typeof api.run.createBot !== 'function' || typeof api.run.botStep !== 'function') bad('sim/run must export createBot and botStep (sim-world\'s bot)');
  const env = makeEnv(api);
  const { targets, source } = loadExpeditionTargets(values.targets);
  ensureOutDir(values.out);
  const t0 = Date.now();

  const hpPctOf = (state) => {
    const hero = state.hero;
    const maxHp = env.maxHp?.(hero, state);
    if (!maxHp || !env.partMaxHp) return 1;
    let hp = 0, max = 0;
    for (const [id, bp] of Object.entries(hero.body.parts)) { hp += bp.hp; max += env.partMaxHp(maxHp, id); }
    return max ? hp / max : 1;
  };

  for (const tier of cfg.tiers) for (const origin of cfg.origins) {
    const runs = [];
    for (let i = 0; i < cfg.runs; i++) {
      const seed = cfg.seed * 1_000_003 + ORIGINS.indexOf(origin) * 10_007 + i;
      const state = api.run.newGame({ seed, origin, name: `${origin}-${i}` });
      if (tier !== 'first') {
        advanceHero(api, state.hero, EXP_TIERS[tier], seed, { rng: api.rngMod.seedRng(seed), ids: state.ids });
        restoreHero(api, state.hero);
        state.village.gold += EXP_TIERS[tier].gold ?? 0;
      }
      const bot = api.run.createBot(seed, { maxDepth: EXP_TIERS[tier].depth, ...policy });
      for (let k = 0; k < cfg.expeditions; k++) {
        const rec = { tier, origin, seed, index: k, outcome: null, method: null, depth: 1, reachedBoss: false, killedBoss: false, rooms: 0, steps: 0, deathClass: null, cause: null, killer: null, entry: null };
        let entry = null, entered = false;
        for (let steps = 0; ; steps++) {
          if (steps >= cfg.maxSteps) { rec.outcome = 'stuck'; errors.push(`${tier}/${origin} seed ${seed}: expedition ${k + 1} exceeded ${cfg.maxSteps} bot actions (last: ${rec.lastAction})`); break; }
          const before = state.run ? { hpPct: hpPctOf(state), light: state.run.light, starving: state.run.hunger?.starving ?? false } : null;
          let step;
          try { step = api.run.botStep(state, bot); }
          catch (e) { if (isNotImplemented(e)) throw e; rec.outcome = 'error'; errors.push(`${tier}/${origin} seed ${seed}: botStep threw ${e.message}`); break; }
          rec.steps++;
          rec.lastAction = step.action;
          if (values.check) { const errs = checkState(state, env); if (errs.length) { errors.push(`${tier}/${origin} seed ${seed} after ${step.action}: ${errs.slice(0, 3).join('; ')}`); rec.outcome = 'error'; break; } }
          if (step.ok && step.action === 'enterDungeon') entered = true;
          // the room the hero walked into, from the run events: a fatal entry (starvation tick, heart attack, a lethal hidden trap)
          // clears `run.room` in die(), yet it is the room the hero died in, entered with the vitals read BEFORE the step
          const roomEv = step.ok ? (step.runEvents ?? []).find((e) => e.type === 'roomEntered') : undefined;
          if (roomEv) {
            rec.rooms++;
            entry = { ...before, roomType: roomEv.roomType };
            if (roomEv.roomType === 'boss' && (state.run?.depth ?? 1) === 1) rec.reachedBoss = true;
          }
          if (state.run) { rec.depth = Math.max(rec.depth, state.run.depth); if ((state.run.counters?.bossesKilled ?? 0) > 0) rec.killedBoss = true; }
          if (state.run?.status === 'dead' && !rec.outcome) { rec.outcome = 'dead'; rec.cause = state.run.ended?.cause ?? null; rec.killer = state.lastRun?.killer ?? null; rec.entry = entry; rec.deathClass = classify(entry, step); }
          if (state.run?.status === 'extracted' && !rec.outcome) { rec.outcome = 'extracted'; rec.method = state.run.ended?.method ?? null; }
          if (entered && !state.run) break; // returnToVillage
          if (step.action === 'stuck') { rec.outcome = 'stuck'; errors.push(`${tier}/${origin} seed ${seed}: the bot reports "stuck" (${step.reason ?? '?'})`); break; }
        }
        runs.push(rec);
        if (rec.outcome === 'dead' || rec.outcome === 'stuck' || rec.outcome === 'error' || !state.hero) { if (cfg.expeditions > 1 && rec.outcome === 'dead') { /* the hero lives on: death keeps the hero (ADR 0007) */ } else break; }
      }
    }
    results.push({ tier, origin, runs });
  }

  // ---- aggregate ---------------------------------------------------------------------------------------------------
  const share = (a, f) => (a.length ? a.filter(f).length / a.length : 0);
  const metrics = (rs) => {
    const deaths = rs.filter((r) => r.outcome === 'dead');
    return {
      n: rs.length,
      survived: share(rs, (r) => r.outcome === 'extracted'),
      reachedBoss: share(rs, (r) => r.reachedBoss),
      killedBoss: share(rs, (r) => r.killedBoss),
      reachedDepth2: share(rs, (r) => r.depth >= 2),
      extractedFromDepth2: share(rs, (r) => r.outcome === 'extracted' && r.depth >= 2),
      deaths: deaths.length,
      greedDeathShare: deaths.length ? deaths.filter((r) => r.deathClass === 'greed').length / deaths.length : null,
      healthyStandardDeathShare: deaths.length ? deaths.filter((r) => r.deathClass === 'healthy').length / deaths.length : null,
      deathClasses: Object.fromEntries(['greed', 'hurt', 'boss', 'elite', 'healthy', 'hazard', 'unknown'].map((k) => [k, deaths.filter((r) => r.deathClass === k).length])),
      causes: deaths.reduce((o, r) => ((o[r.cause ?? 'unknown'] = (o[r.cause ?? 'unknown'] ?? 0) + 1), o), {}),
      meanRooms: rs.length ? rs.reduce((a, r) => a + r.rooms, 0) / rs.length : 0,
      meanDepth: rs.length ? rs.reduce((a, r) => a + r.depth, 0) / rs.length : 0,
      meanSteps: rs.length ? rs.reduce((a, r) => a + r.steps, 0) / rs.length : 0,
    };
  };
  const summary = [];
  const rows = [];
  for (const tier of cfg.tiers) {
    const first = results.filter((r) => r.tier === tier).flatMap((r) => r.runs.filter((x) => x.index === 0));
    const m = metrics(first);
    const tgt = targets.find((t) => t.scenario === tier);
    const flags = [];
    for (const key of METRICS) {
      const range = tgt?.[key];
      if (!range || m[key] === null || m[key] === undefined) continue;
      if (m[key] < range[0]) flags.push(`${key} LOW ${pct(m[key], 0)} < ${pct(range[0], 0)}`);
      else if (m[key] > range[1]) flags.push(`${key} HIGH ${pct(m[key], 0)} > ${pct(range[1], 0)}`);
    }
    // information only: how greedy deaths look (a careful proxy has none; try --policy '{"greed":1}')
    if (m.greedDeathShare !== null && !tgt?.greedDeathShare) info.push(`${tier}: greed deaths ${pct(m.greedDeathShare, 0)} of ${m.deaths} (information only)`);
    if (flags.length) warnings.push(`${tier}: ${flags.join('; ')}${tgt?.note ? ` (${tgt.note})` : ''}`);
    const perOrigin = Object.fromEntries(cfg.origins.map((o) => { const rs = results.find((r) => r.tier === tier && r.origin === o)?.runs.filter((x) => x.index === 0) ?? []; return [o, metrics(rs)]; }));
    summary.push({ tier, ...m, perOrigin, flags, target: tgt ?? null });
    const dc = m.deathClasses;
    rows.push([tier, m.n, pct(m.survived, 0), pct(m.reachedBoss, 0), pct(m.killedBoss, 0), pct(m.reachedDepth2, 0), pct(m.extractedFromDepth2, 0), fmt(m.meanRooms), fmt(m.meanDepth, 2), `${m.deaths}: greed ${dc.greed}, hurt ${dc.hurt}, boss ${dc.boss}, elite ${dc.elite}, healthy ${dc.healthy}, hazard ${dc.hazard}`, flags.length ? c.yellow(flags.join('; ')) : tgt ? c.green('in band') : '']);
  }
  console.log(`sim:expeditions  ${results.reduce((a, r) => a + r.runs.length, 0)} expeditions (${cfg.runs}/scenario×origin) in ${((Date.now() - t0) / 1000).toFixed(1)} s; bot policy ${JSON.stringify(policy)}; targets: ${source}\n`);
  table(['scenario', 'n', 'survived', 'reached boss', 'killed boss', 'depth 2', 'extracted from d2', 'rooms', 'depth', 'deaths by class', 'band'], rows);
  console.log('');
  table(['scenario', 'origin', 'n', 'survived', 'reached boss', 'killed boss', 'depth 2', 'deaths: greed/hurt/boss/elite/healthy/hazard', 'top causes'],
    summary.flatMap((s) => cfg.origins.map((o) => { const m = s.perOrigin[o]; const d = m.deathClasses; return [s.tier, o, m.n, pct(m.survived, 0), pct(m.reachedBoss, 0), pct(m.killedBoss, 0), pct(m.reachedDepth2, 0), `${d.greed}/${d.hurt}/${d.boss}/${d.elite}/${d.healthy}/${d.hazard}`, Object.entries(m.causes).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k} ${v}`).join(', ') || '-']; })));
  writeFileSync(join(values.out, 'expeditions.json'), JSON.stringify({ config: cfg, policy, targetsSource: source, summary, warnings, errors, runs: results.flatMap((r) => r.runs.map(({ lastAction, ...x }) => x)) }, null, 2));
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
  for (const w of warnings) console.log(`${c.yellow('warn ')} ${w}`);
  for (const i of info) console.log(`${c.dim('info ')} ${i}`);
  for (const e of [...new Set(errors)].slice(0, 20)) console.log(`${c.red('ERROR')} ${e}`);
  const fail = errors.length > 0 || (values.strict && warnings.length > 0);
  console.log(fail ? c.red(`\nsim:expeditions FAILED: ${errors.length} errors, ${warnings.length} out-of-band -> ${values.out}/expeditions.json`) : c.green(`\nsim:expeditions ok: ${errors.length} errors, ${warnings.length} out-of-band -> ${values.out}/expeditions.json`));
  code = fail ? 1 : 0;
}
process.exit(code);
