#!/usr/bin/env node
// The merge gate: typecheck + test + check:boundaries + build + smoke (3 pages) + all e2e scenarios, with a compact summary.
// Each step's full output goes to artifacts/verify/<step>.log; a failing step prints its last lines.
//
// Usage: pnpm verify [--full] [--only a,b] [--skip a,b] [--bail]
//   --full   also run art:check, audio:check and a short sim:fuzz and sim:expeditions (need the real gallery/jukebox/sim)
//   --only   run just these steps          --skip  leave these out          --bail  stop at the first failure
//   --require-all  a step that exits 3 ("not implemented yet": sim stubs, placeholder gallery) FAILS instead of being skipped (alias --require-sim);
//                  implied by --full (opt out with --allow-skip)
// Steps: typecheck, test, boundaries, build, smoke, e2e, art, audio, fuzz, expeditions  (smoke/e2e/art/audio are skipped if build failed)
import { spawn } from 'node:child_process';
import { createWriteStream, mkdirSync } from 'node:fs';
import { parseCli } from './lib/args.mjs';
import { c, table } from './lib/report.mjs';

const { values } = parseCli({
  full: { type: 'boolean', description: 'also run art:check and audio:check' },
  only: { type: 'string', description: 'comma-separated steps to run' },
  skip: { type: 'string', description: 'comma-separated steps to skip' },
  bail: { type: 'boolean', description: 'stop at the first failure' },
  'require-all': { type: 'boolean', description: 'a step that exits 3 (area / gallery not implemented yet) fails instead of being skipped' },
  'require-sim': { type: 'boolean', description: 'alias of --require-all' },
  'allow-skip': { type: 'boolean', description: 'with --full: a step that exits 3 (not implemented) is skipped again instead of failing' },
}, process.argv.slice(2), 'Usage: verify.mjs [--full] [--only a,b] [--skip a,b] [--bail]');

const STEPS = [
  { name: 'typecheck', cmd: ['pnpm', 'typecheck'] },
  { name: 'test', cmd: ['pnpm', 'test'] },
  { name: 'boundaries', cmd: ['pnpm', 'check:boundaries'] },
  { name: 'build', cmd: ['pnpm', 'build'] },
  // the gallery smoke loads ONE group (the full page has 200+ assets and takes ~30 s); art:check covers every group in --full
  { name: 'smoke', cmd: ['pnpm', 'smoke', '/', '/gallery.html#styleframe', '/jukebox.html'], needs: 'build' },
  { name: 'e2e', cmd: ['pnpm', 'e2e'], needs: 'build' }, // ALL scenarios in scripts/scenarios: a merge cannot hide a broken feature flow
  { name: 'art', cmd: ['pnpm', 'art:check'], needs: 'build', full: true, skipCode: 3 },
  { name: 'audio', cmd: ['pnpm', 'audio:check'], needs: 'build', full: true },
  { name: 'fuzz', cmd: ['pnpm', 'sim:fuzz', '--seeds', '8'], full: true, skipCode: 3 },
  { name: 'expeditions', cmd: ['pnpm', 'sim:expeditions', '--runs', '10'], full: true, skipCode: 3 }, // reports against the targets; out-of-band is a warning here
];
const only = values.only?.split(',');
const skip = values.skip?.split(',') ?? [];
const steps = STEPS.filter((s) => (only ? only.includes(s.name) : s.full ? values.full : true) && !skip.includes(s.name));
for (const n of [...(only ?? []), ...skip]) if (!STEPS.some((s) => s.name === n)) { console.error(`verify: unknown step "${n}"`); process.exit(2); }

// everything is implemented now: --full means every step must really run (a skipped step fails) unless --allow-skip
const requireAll = Boolean(values['require-all'] || values['require-sim'] || (values.full && !values['allow-skip']));
mkdirSync('artifacts/verify', { recursive: true });
const run = (step) => new Promise((resolve) => {
  const log = createWriteStream(`artifacts/verify/${step.name}.log`);
  const tail = [];
  const t0 = Date.now();
  const child = spawn(step.cmd[0], step.cmd.slice(1), { env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' } });
  const onData = (d) => { log.write(d); for (const l of d.toString().split('\n')) { if (l.trim()) tail.push(l); } if (tail.length > 60) tail.splice(0, tail.length - 60); };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  child.on('error', (e) => { onData(`spawn failed: ${e.message}\n`); log.end(); resolve({ code: 127, ms: Date.now() - t0, tail }); });
  child.on('close', (code) => { log.end(); resolve({ code, ms: Date.now() - t0, tail }); });
});

const results = [];
for (const step of steps) {
  const dep = step.needs && results.find((r) => r.name === step.needs);
  if (dep && !dep.ok && !dep.skipped) { results.push({ name: step.name, ok: false, skipped: true, ms: 0, note: `skipped (${step.needs} failed)` }); continue; }
  process.stdout.write(`${c.dim('...')} ${step.name} `);
  const r = await run(step);
  if (step.skipCode !== undefined && r.code === step.skipCode && !requireAll) {
    console.log(`${c.yellow('skip')} (${(r.ms / 1000).toFixed(1)} s): ${r.tail.find((l) => /not implemented/.test(l))?.trim() ?? 'area not implemented'}`);
    results.push({ name: step.name, ok: true, skipped: true, ms: r.ms });
    continue;
  }
  const ok = r.code === 0;
  console.log(`${ok ? c.green('ok') : c.red('FAIL')} (${(r.ms / 1000).toFixed(1)} s)`);
  results.push({ name: step.name, ok, ms: r.ms, tail: r.tail, cmd: step.cmd.join(' ') });
  if (!ok) {
    // show the first failure (e.g. a failing e2e scenario among many passing ones), not just the last lines of the log
    const first = r.tail.findIndex((l) => /^\s*(FAIL|ERROR|FAILED)\b|\berror TS\d+|AssertionError|✗|× /.test(l));
    const shown = first >= 0 ? r.tail.slice(first, first + 25) : r.tail.slice(-25);
    console.log(c.dim(shown.map((l) => '    | ' + l).join('\n')));
    console.log(c.dim(`    full log: artifacts/verify/${step.name}.log`));
    if (values.bail) break;
  }
}

console.log('');
table(['step', 'result', 'time'], results.map((r) => [r.name, r.skipped ? c.yellow('skip') : r.ok ? c.green('pass') : c.red('FAIL'), `${(r.ms / 1000).toFixed(1)} s`]));
const failed = results.filter((r) => !r.ok && !r.skipped);
console.log(failed.length ? c.red(`\nverify: FAILED (${failed.map((f) => f.name).join(', ')})`) : c.green('\nverify: all green'));
process.exit(failed.length ? 1 : 0);
