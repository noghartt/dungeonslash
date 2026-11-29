#!/usr/bin/env node
// Balance matrix: hero archetypes (origin × tier) × encounters (dungeon × depth × kind) through `simulateFight`.
// Reports win rate, fight length, HP / stress lost, wounds, severed limbs, consumables used and deaths by cause, flags
// cells outside the target bands, and checks fight invariants (event stream, hero state, determinism, no stalemates).
// See docs/TESTING.md "sim:balance".
//
// Usage: pnpm sim:balance [--fights N] [--depths 1,2,3] [--tiers starter,l4] [--origins templar,…] [--kinds combat,elite,boss]
//                         [--dungeons ossuary,crimson_cathedral,drowned_abbey] [--seed S] [--light L] [--max-turns T] [--detail] [--strict]
//   --fights N       fights per (origin, tier, dungeon, depth, kind) cell (default 100)
//   --heroes K       heroes built per origin × tier (default 6; different tree picks and gear rolls, fights are spread over them;
//                    deterministic tiers such as starter and l4 collapse to one hero)
//   (every fight index rolls its own encounter with dungeon.rollEncounter, so encounter weights are respected)
//   --light L        run light at fight start (default 80 = 'dim')      --max-turns T   stalemate guard (default 500)
//   --detail         also print every cell (default: aggregated over origins and dungeons, with the origin spread)
//   --strict         warnings (out-of-band cells, origin outliers) fail too     --out DIR   artifact root (artifacts/sim)
//   (tiers `starter` and `l4` use src/sim/combat/balance.ts when present: the builders the targets are written for;
//    encounters come from dungeon.rollEncounter, or the data/enemies tables until sim-world's lands)
//   --sim-root DIR   load the sim from DIR/src (selftest fixtures)
// Exit: 0 ok · 1 errors (invariant violations, stalemates, exceptions) · 3 sim area not implemented · 2 usage/setup.
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCli } from './lib/args.mjs';
import { band, loadTargets, targetFor } from './lib/balance-targets.mjs';
import { isNotImplemented } from './lib/not-implemented.mjs';
import { ensureOutDir } from './lib/outdir.mjs';
import { c, fmt, pct, table } from './lib/report.mjs';
import { ORIGINS, TIERS, archetypeProblems, buildHero } from './lib/sim-archetypes.mjs';
import { mulberry32 } from './lib/sim-fuzz.mjs';
import { hashSeed } from './lib/sim-hash.mjs';
import { checkEvents, checkHero, checkJson } from './lib/sim-invariants.mjs';
import { createSimLoader } from './lib/sim-loader.mjs';

const { values } = parseCli({
  fights: { type: 'string', default: '100', description: 'fights per cell' },
  depths: { type: 'string', default: '1,2,3', description: 'comma-separated depths' },
  tiers: { type: 'string', default: Object.keys(TIERS).join(','), description: 'hero tiers' },
  origins: { type: 'string', default: ORIGINS.join(','), description: 'origins' },
  kinds: { type: 'string', default: 'combat,elite,boss', description: 'encounter kinds' },
  dungeons: { type: 'string', default: 'ossuary,crimson_cathedral,drowned_abbey', description: 'dungeons' },
  seed: { type: 'string', default: '1', description: 'base seed' },
  light: { type: 'string', default: '80', description: 'run light at fight start' },
  'max-turns': { type: 'string', default: '500', description: 'stalemate guard' },
  'determinism-every': { type: 'string', default: '25', description: 're-run every Nth fight and compare events (0 = off)' },
  heroes: { type: 'string', default: '6', description: 'heroes built per origin × tier (distinct tree picks / gear rolls), fights are spread over them' },
  detail: { type: 'boolean', description: 'print every cell' },
  strict: { type: 'boolean', description: 'warnings fail too' },
  'sim-root': { type: 'string', description: 'root containing src/ (default: repository)' },
  out: { type: 'string', default: 'artifacts/sim', description: 'artifact root' },
  targets: { type: 'string', default: 'docs/systems/combat.md', description: 'file with a ```balance-targets block' },
}, process.argv.slice(2), 'Usage: sim-balance.mjs [--fights N]');

const list = (s) => s.split(',').map((x) => x.trim()).filter(Boolean);
const num = (s) => list(s).map(Number);
const cfg = {
  fights: Number(values.fights), heroes: Number(values.heroes), depths: num(values.depths), tiers: list(values.tiers), origins: list(values.origins),
  kinds: list(values.kinds), dungeons: list(values.dungeons), seed: Number(values.seed), light: Number(values.light), maxTurns: Number(values['max-turns']),
  detEvery: Number(values['determinism-every']),
};
for (const t of cfg.tiers) if (!TIERS[t]) { console.error(`sim:balance: unknown tier "${t}" (${Object.keys(TIERS).join(', ')})`); process.exit(2); }
for (const o of cfg.origins) if (!ORIGINS.includes(o)) { console.error(`sim:balance: unknown origin "${o}" (${ORIGINS.join(', ')})`); process.exit(2); }
const bad = (m) => { console.error(`sim:balance: ${m}`); process.exit(2); };
if (!cfg.depths.length || cfg.depths.some((d) => !Number.isInteger(d) || d < 1)) bad('--depths must be a non-empty list of positive integers');
for (const k of ['fights', 'heroes', 'maxTurns']) if (!Number.isInteger(cfg[k]) || cfg[k] < 1) bad(`--${k === 'maxTurns' ? 'max-turns' : k} must be a positive integer`);
if (!Number.isInteger(cfg.seed) || cfg.seed < 0) bad('--seed must be a non-negative integer');
if (!Number.isFinite(cfg.light) || cfg.light < 0 || cfg.light > 100) bad('--light must be 0..100');
if (!Number.isInteger(cfg.detEvery) || cfg.detEvery < 0) bad('--determinism-every must be a non-negative integer');
for (const k of ['tiers', 'origins', 'kinds', 'dungeons']) if (!cfg[k].length) bad(`--${k} must not be empty`);
for (const k of cfg.kinds) if (!['combat', 'elite', 'boss'].includes(k)) bad(`unknown kind "${k}" (combat, elite, boss)`);

const hpOf = (hero) => Object.values(hero.body.parts).reduce((a, p) => a + p.hp, 0);
const sha = (s) => createHash('sha1').update(s).digest('hex').slice(0, 12);
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
const quantile = (a, q) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };

let loader;
let encounterSource = '-';
let code = 0;
const errors = [];
const warnings = [];
const cells = [];
try {
  loader = await createSimLoader({ root: values['sim-root'] ?? process.cwd() });
  const need = (p) => { if (!loader.exists(p)) { console.error(c.red(`sim:balance: ${p} not found under ${loader.root}`)); process.exit(2); } return loader.load(p); };
  const api = { stats: await need('src/sim/stats/index'), items: await need('src/sim/items/index'), combat: await need('src/sim/combat/index'), dungeon: await need('src/sim/dungeon/index'), rngMod: await need('src/core/rng') };
  api.balance = loader.exists('src/sim/combat/balance') ? await loader.load('src/sim/combat/balance') : null;
  api.body = loader.exists('src/sim/body/index') ? await loader.load('src/sim/body/index') : null;
  api.inventory = loader.exists('src/sim/inventory/index') ? await loader.load('src/sim/inventory/index') : null;
  api.enemies = loader.exists('src/data/enemies/index') ? await loader.load('src/data/enemies/index') : null;
  const body = loader.exists('src/sim/body/index') ? await loader.load('src/sim/body/index') : null;
  const env = { validateBody: body?.validateBody, partMaxHp: body?.partMaxHp, xpToNext: api.stats.xpToNext, maxHp: (h) => api.stats.computeStats?.(h, { light: cfg.light })?.stats?.maxHp, baseOf: () => ({}), itemSize: () => ({ w: 1, h: 1 }) };
  const { targets, source } = loadTargets(values.targets);
  ensureOutDir(values.out);

  // One encounter ROLL per fight index f, shared by every hero archetype (paired comparisons): weights are respected
  // exactly as dungeon.rollEncounter / the encounter tables define them, not flattened to "each distinct encounter once".
  const rollEncounter = (dungeon, depth, kind, f) => {
    const seed = hashSeed(cfg.seed, dungeon, depth, kind, f);
    try {
      const enc = api.dungeon.rollEncounter(dungeon, depth, kind, cfg.light, api.rngMod.seedRng(seed));
      encounterSource = 'dungeon.rollEncounter';
      return enc;
    } catch (e) {
      // sim-world's rollEncounter not landed yet: a weighted pick from the combat tables, instantiated at the depth
      if (!isNotImplemented(e) || !api.enemies?.encountersFor) throw e;
      const table = api.enemies.encountersFor(dungeon, depth, kind);
      if (!table.length) throw new Error(`no ${kind} encounters for ${dungeon} depth ${depth}`);
      let t = mulberry32(seed).next() * table.reduce((a, d) => a + d.weight, 0), k = 0;
      while (k < table.length - 1 && (t -= table[k].weight) > 0) k++;
      encounterSource = 'data/enemies tables, weighted (dungeon.rollEncounter not implemented yet)';
      return api.enemies.instantiateEncounter(table[k], depth);
    }
  };
  // fail early (and cleanly as "not implemented") when the encounter source is missing entirely
  for (const dungeon of cfg.dungeons) for (const depth of cfg.depths) for (const kind of cfg.kinds) rollEncounter(dungeon, depth, kind, 0);

  const t0 = Date.now();
  let fightNo = 0;
  // Fight seeds are numbered in the order the cells are fought. What was added after the MVP (the Drowned Abbey, the
  // level-16 tier; ADR 0029) is fought in a SECOND pass, so every cell that existed before keeps its seeds and reads
  // the same numbers as before the addition.
  const LATE_DUNGEONS = ['drowned_abbey'];
  const LATE_TIERS = ['l16'];
  const isLate = (tier, dungeon) => LATE_TIERS.includes(tier) || LATE_DUNGEONS.includes(dungeon);
  for (const late of [false, true]) for (const tier of cfg.tiers) for (const origin of cfg.origins) {
    if (!cfg.dungeons.some((dungeon) => isLate(tier, dungeon) === late)) continue;
    // several heroes per origin × tier (different tree picks and gear rolls): one strong or weak roll must not decide a cell. Tiers whose
    // builder is deterministic (starter, l4) yield identical heroes: duplicates are dropped.
    const heroes = [];
    for (let k = 0; k < cfg.heroes; k++) {
      const hero = buildHero(api, origin, tier, cfg.seed + k * 7919);
      const json = JSON.stringify(hero);
      if (heroes.some((h) => h.json === json)) continue;
      if (api.body) { const bad = archetypeProblems(api, hero); if (bad.length) errors.push(`archetype ${tier}/${origin} #${k + 1} is not at full health after building: ${bad.join(', ')}`); }
      heroes.push({ hero, json, maxHp0: hpOf(hero) });
    }
    for (const dungeon of cfg.dungeons) for (const depth of cfg.depths) for (const kind of cfg.kinds) {
      if (isLate(tier, dungeon) !== late) continue;
      const cell = { tier, origin, dungeon, depth, kind, heroVariants: heroes.length, n: 0, wins: 0, fled: 0, stalemates: 0, turns: [], hpLost: [], stress: [], wounds: [], severed: [], consumed: [], deaths: {}, encounters: {} };
      for (let f = 0; f < cfg.fights; f++) {
        const enc = rollEncounter(dungeon, depth, kind, f);
        const { hero, json: hero0, maxHp0 } = heroes[f % heroes.length];
        const seed = cfg.seed * 100003 + fightNo++;
        const opts = { keepEvents: true, maxTurns: cfg.maxTurns, context: { light: cfg.light, dungeon, depth, roomType: kind, ambush: 'none', canFlee: kind !== 'boss' } };
        let fr;
        try {
          fr = api.combat.simulateFight(hero, enc, seed, opts);
        } catch (e) {
          if (isNotImplemented(e)) throw e;
          errors.push(`${tier}/${origin} ${dungeon} d${depth} ${kind} seed ${seed}: simulateFight threw ${e.message}`);
          continue;
        }
        const where = `${tier}/${origin} ${dungeon} d${depth} ${kind} fight seed ${seed}`;
        if (f < heroes.length && JSON.stringify(hero) !== hero0) errors.push(`${where}: simulateFight modified its input hero (it must work on a copy)`);
        cell.n++;
        cell.encounters[enc.encounterId ?? enc.enemies.map((e) => e.id).join('+')] = (cell.encounters[enc.encounterId ?? enc.enemies.map((e) => e.id).join('+')] ?? 0) + 1;
        const ev = Array.isArray(fr.events) ? fr.events : [];
        const evErrs = ev.length ? checkEvents(ev) : ['simulateFight returned no events although keepEvents:true was passed'];
        if (evErrs.length) errors.push(`${where}: ${evErrs.slice(0, 3).join('; ')}`);
        const heroErrs = [...checkHero({ hero: fr.hero }, env), ...(fightNo % 10 === 0 ? checkJson(fr.hero) : [])];
        if (heroErrs.length) errors.push(`${where}: hero after the fight: ${heroErrs.slice(0, 3).join('; ')}`);
        if (fr.outcome === 'victory') cell.wins++;
        else if (fr.outcome === 'fled') cell.fled++;
        if (fr.turns >= cfg.maxTurns) { cell.stalemates++; errors.push(`${where}: stalemate, ${fr.turns} turns (maxTurns ${cfg.maxTurns}) and the fight did not end`); }
        cell.turns.push(fr.turns);
        cell.hpLost.push(maxHp0 ? (maxHp0 - hpOf(fr.hero)) / maxHp0 : 0);
        cell.stress.push(fr.result?.stressGained ?? 0);
        cell.wounds.push(fr.result?.woundsTaken?.length ?? 0);
        cell.severed.push(Math.max(ev.filter((e) => e.type === 'dismember' && e.target === 'hero' && e.kind === 'sever').length, (fr.result?.woundsTaken ?? []).filter((w) => w.type === 'severed').length));
        cell.consumed.push(ev.filter((e) => e.type === 'itemConsumed' && e.reason === 'used').length);
        if (fr.outcome === 'defeat') {
          const d = ev.find((e) => e.type === 'death' && e.target === 'hero');
          const cause = d ? d.cause : 'unknown';
          cell.deaths[cause] = (cell.deaths[cause] ?? 0) + 1;
        }
        if (cfg.detEvery > 0 && fightNo % cfg.detEvery === 0) {
          const again = api.combat.simulateFight(hero, enc, seed, opts);
          if (sha(JSON.stringify(again.events ?? [])) !== sha(JSON.stringify(ev)) || again.turns !== fr.turns) errors.push(`${where}: not deterministic (same hero, encounter and seed gave different events)`);
        }
      }
      cells.push(cell);
    }
  }

  // ---- aggregate: (tier, depth, kind) over origins and dungeons -----------------------------------------------------
  const groups = new Map();
  for (const cell of cells) {
    const k = `${cell.tier}|${cell.dungeon}|${cell.depth}|${cell.kind}`;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(cell);
  }
  const rows = [];
  const summary = [];
  for (const [k, cs] of groups) {
    const [tier, dungeon, depth, kind] = k.split('|');
    const n = cs.reduce((a, x) => a + x.n, 0);
    const sum = (f) => cs.reduce((a, x) => a + f(x), 0);
    const win = n ? sum((x) => x.wins) / n : 0;
    const perOrigin = {};
    for (const o of cfg.origins) { const oc = cs.filter((x) => x.origin === o); const on = oc.reduce((a, x) => a + x.n, 0); perOrigin[o] = on ? oc.reduce((a, x) => a + x.wins, 0) / on : 0; }
    const turns = cs.flatMap((x) => x.turns);
    const deaths = {};
    for (const x of cs) for (const [cause, v] of Object.entries(x.deaths)) deaths[cause] = (deaths[cause] ?? 0) + v;
    const cellInfo = { tier, dungeon, depth: Number(depth), kind };
    const tgt = targetFor(targets, cellInfo);
    const flags = [];
    const bw = band(win, tgt?.win), bt = band(mean(turns), tgt?.turns);
    if (bw) flags.push(`win ${bw}`);
    if (bt) flags.push(`turns ${bt}`);
    const spread = Math.max(...Object.values(perOrigin)) - Math.min(...Object.values(perOrigin));
    const lo = Math.min(...Object.values(perOrigin));
    if (cfg.origins.length > 1 && win > 0.05 && win < 0.98 && lo < win - 0.25) flags.push(`origin outlier (${Object.entries(perOrigin).sort((a, b) => a[1] - b[1])[0][0]} ${pct(lo, 0)})`);
    if (flags.length) warnings.push(`${tier} ${dungeon} d${depth} ${kind}: ${flags.join(', ')}${tgt ? ` (target win ${tgt.win ? pct(tgt.win[0], 0) + '–' + pct(tgt.win[1], 0) : '-'}, turns ${tgt.turns?.join('–') ?? '-'}; ${tgt.note ?? ''})` : ''}`);
    const topDeath = Object.entries(deaths).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([cause, v]) => `${cause} ${pct(v / (n - sum((x) => x.wins) || 1), 0)}`).join(', ');
    const row = {
      tier, dungeon, depth: Number(depth), kind, fights: n, win, fled: sum((x) => x.fled) / n, perOrigin, turnsMean: mean(turns), turnsP90: quantile(turns, 0.9),
      hpLost: mean(cs.flatMap((x) => x.hpLost)), stress: mean(cs.flatMap((x) => x.stress)), wounds: mean(cs.flatMap((x) => x.wounds)), severed: mean(cs.flatMap((x) => x.severed)),
      consumed: mean(cs.flatMap((x) => x.consumed)), deaths, stalemates: sum((x) => x.stalemates), flags, target: tgt ?? null,
    };
    summary.push(row);
    rows.push([tier, dungeon, depth, kind, n, win < 0.01 ? c.red(pct(win, 0)) : pct(win, 0), `${pct(Math.min(...Object.values(perOrigin)), 0)}–${pct(Math.max(...Object.values(perOrigin)), 0)}`, fmt(row.turnsMean), fmt(row.turnsP90, 0), pct(row.hpLost, 0), fmt(row.stress, 1), fmt(row.wounds, 2), fmt(row.severed, 2), fmt(row.consumed, 1), topDeath || '-', flags.length ? c.yellow(flags.join('; ')) : tgt ? c.green('in band') : '']);
  }
  rows.sort((a, b) => cfg.tiers.indexOf(a[0]) - cfg.tiers.indexOf(b[0]) || cfg.dungeons.indexOf(a[1]) - cfg.dungeons.indexOf(b[1]) || a[2] - b[2] || cfg.kinds.indexOf(a[3]) - cfg.kinds.indexOf(b[3]));
  console.log(`sim:balance  ${cells.reduce((a, x) => a + x.n, 0)} fights (${cfg.fights}/cell, ${cells.length} cells) in ${((Date.now() - t0) / 1000).toFixed(1)} s; targets: ${source}; encounters: ${encounterSource}\n`);
  table(['tier', 'dungeon', 'depth', 'kind', 'fights', 'win', 'origin range', 'turns', 'p90', 'HP lost', 'stress', 'wounds', 'severed', 'items used', 'deaths by cause', 'band'], rows);
  if (values.detail) {
    console.log('');
    table(['tier', 'origin', 'dungeon', 'd', 'kind', 'win', 'turns', 'HP lost', 'stress', 'wounds', 'severed', 'deaths'], cells.map((x) => [x.tier, x.origin, x.dungeon, x.depth, x.kind, pct(x.wins / x.n, 0), fmt(mean(x.turns)), pct(mean(x.hpLost), 0), fmt(mean(x.stress), 1), fmt(mean(x.wounds), 2), fmt(mean(x.severed), 2), Object.entries(x.deaths).map(([k, v]) => `${k}:${v}`).join(' ') || '-']));
  }
  writeFileSync(join(values.out, 'balance.json'), JSON.stringify({ config: cfg, targetsSource: source, summary, cells: cells.map(({ turns, hpLost, stress, wounds, severed, consumed, ...x }) => ({ ...x, turnsMean: mean(turns), hpLost: mean(hpLost), stress: mean(stress), wounds: mean(wounds), severed: mean(severed), consumed: mean(consumed) })), warnings, errors }, null, 2));
} catch (e) {
  if (isNotImplemented(e)) {
    console.log(c.yellow(`sim:balance: area not implemented: ${String(e.message).replace(/^not implemented:\s*/, '')}`));
    console.log('             the contract stubs still throw; nothing to measure yet (exit 3). Re-run after the sim areas land.');
    code = 3;
  } else {
    console.error(c.red(`sim:balance: ${e.stack ?? e.message}`));
    code = 2;
  }
} finally {
  await loader?.close();
}
if (code === 0) {
  console.log('');
  for (const w of warnings) console.log(`${c.yellow('warn ')} ${w}`);
  for (const e of [...new Set(errors)].slice(0, 25)) console.log(`${c.red('ERROR')} ${e}`);
  if (errors.length > 25) console.log(c.red(`… ${errors.length - 25} more errors`));
  const fail = errors.length > 0 || (values.strict && warnings.length > 0);
  console.log(fail ? c.red(`\nsim:balance FAILED: ${errors.length} errors, ${warnings.length} warnings -> ${values.out}/balance.json`) : c.green(`\nsim:balance ok: ${errors.length} errors, ${warnings.length} warnings -> ${values.out}/balance.json`));
  code = fail ? 1 : 0;
}
process.exit(code);
