#!/usr/bin/env node
// Self-test of the verification tools: each tool must PASS good fixture input and CATCH bad input
// (blank canvas, off-palette pixels, silent/clipping audio, page errors, bad boundaries, failing scenarios).
// Fixture pages live in scripts/fixtures/pages (served statically); outputs go to artifacts/selftest/.
// Usage: pnpm tools:selftest
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { BOUNDARY_FIXTURES } from './fixtures/boundaries.mjs';
import { dirname, join, resolve } from 'node:path';
import { measure, seamAt } from './lib/audio.mjs';
import { prepareOutDir } from './lib/outdir.mjs';
import { Canvas, imageStats, scaleNearest } from './lib/image.mjs';
import { checkBurial, checkDeath, checkEvents, checkState, collectItems, diffLedger, ledger } from './lib/sim-invariants.mjs';
import { createSimLoader } from './lib/sim-loader.mjs';
import { classify } from './lib/expedition-classify.mjs';
import { launchBrowser, watchPage } from './lib/browser.mjs';
import { Driver } from './lib/driver.mjs';
import { ORIGINS, TIERS, archetypeProblems, buildHero } from './lib/sim-archetypes.mjs';
import { decodePng, encodePng } from './lib/png.mjs';
import { c, table } from './lib/report.mjs';
import { startStatic } from './lib/server.mjs';

const OUT = 'artifacts/selftest';
prepareOutDir(OUT);
const results = [];
for (const [variant, files] of Object.entries(BOUNDARY_FIXTURES)) {
  for (const [rel, text] of Object.entries(files)) {
    const f = join(OUT, 'boundaries', variant, rel);
    mkdirSync(dirname(f), { recursive: true });
    writeFileSync(f, text);
  }
}
const check = async (name, fn) => {
  try { await fn(); results.push({ name, ok: true }); } catch (e) { results.push({ name, ok: false, msg: e.message }); }
};
const must = (cond, msg) => { if (!cond) throw new Error(msg); };
const REPO = process.cwd();
const sh = (args, { cwd, env } = {}) => new Promise((done) => {
  const p = spawn(process.execPath, args, { cwd, env: { ...process.env, NO_COLOR: '1', MINI_BUG: '', ...env } });
  let out = '';
  p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d));
  p.on('close', (code) => done({ code, out }));
});
const json = (p) => JSON.parse(readFileSync(p, 'utf8'));

// ---- libraries --------------------------------------------------------------------------------------------------
await check('lib/png: encode/decode round trip + scale + stats', () => {
  const cv = new Canvas(5, 4, [10, 20, 30, 255]);
  cv.set(1, 1, [200, 100, 50, 255]); cv.set(2, 2, [0, 0, 0, 0]);
  const back = decodePng(encodePng(5, 4, cv.data));
  must(back.width === 5 && back.height === 4 && Buffer.compare(back.data, cv.data) === 0, 'pixels differ after round trip');
  const up = scaleNearest(cv.data, 5, 4, 3);
  must(up.width === 15 && up.data[(3 * 15 + 3) * 4] === 200, 'scaleNearest wrong');
  const st = imageStats(cv.data);
  must(st.colors === 2 && st.transparent === 1, `stats: colors=${st.colors} transparent=${st.transparent}`);
});
await check('lib/audio: measure + seam on synthetic signals', () => {
  const sr = 8000, n = sr * 2;
  const sine = new Float32Array(n).map((_, i) => 0.5 * Math.sin((2 * Math.PI * 100 * i) / sr));
  const m = measure([sine, sine], sr);
  must(Math.abs(m.peakDb - -6.02) < 0.1 && Math.abs(m.rmsDb - -9.03) < 0.1, `peak/rms ${m.peakDb} ${m.rmsDb}`);
  const ref = new Float32Array(48000 * 3).map((_, i) => 0.5 * Math.sin((2 * Math.PI * 1000 * i) / 48000));
  const l = measure([ref, ref], 48000).lufs; // BS.1770: a mono 0 dBFS 1 kHz sine is -3.01 LUFS; stereo-identical, 0.5 amplitude => -6.0
  must(Math.abs(l - -6.0) < 0.3, `lufs of a 1 kHz 0.5-amplitude stereo sine should be ~ -6.0, got ${l}`);
  must(m.clipRuns === 0 && m.silentFraction === 0 && m.dcMax < 1e-3, 'clean sine flagged');
  const hot = sine.map((v) => Math.max(-1, Math.min(1, v * 4)));
  must(measure([hot], sr).clipRuns > 0, 'clipping not detected');
  must(measure([new Float32Array(n)], sr).silentFraction === 1, 'silence not detected');
  must(measure([sine.map((v) => v + 0.3)], sr).dcMax > 0.29, 'DC not detected');
  must(seamAt([sine], sr, 1).ratio < 3, 'continuous sine should have no seam');
  const cut = new Float32Array(n).map((_, i) => 0.5 * Math.sin((2 * Math.PI * 100 * (i < sr ? i : i + 17)) / sr));
  must(seamAt([cut], sr, 1).jump > 0.2, 'phase jump at the barline should be detected');
});

// ---- sim tooling (sim:fuzz, sim:balance) against the miniature sim in scripts/fixtures/sim-mini -----------------------
const MINI = ['--sim-root', 'scripts/fixtures/sim-mini', '--out', `${OUT}/sim`];
await check('sim invariants: a healthy state is clean, every corruption is reported', async () => {
  const loader = await createSimLoader({ root: 'scripts/fixtures/sim-mini' });
  try {
    const mini = await loader.load('src/sim/mini');
    const env = { itemSize: mini.itemSize, baseOf: mini.baseOf, acceptsItem: mini.acceptsItem, validateBody: mini.validateBody, validateLevel: mini.validateLevel, xpToNext: mini.xpToNext, partMaxHp: mini.partMaxHp, maxHp: () => 60 };
    const cp = (x) => JSON.parse(JSON.stringify(x));
    const fresh = () => { const st = mini.newGame({ seed: 3 }); mini.buy(st, 'market', st.village.shops.market.offers[0].item.id, 2); return st; };
    must(checkState(fresh(), env).length === 0, `fresh state flagged: ${checkState(fresh(), env)}`);
    const cases = {
      'overlap': (st) => { const g = st.hero.inventory.equipment.backpack.contents; g.items.push({ x: 0, y: 0, item: { ...cp(st.hero.inventory.pockets.items[0].item), id: 'zz1' } }, { x: 0, y: 0, item: { ...cp(st.hero.inventory.pockets.items[0].item), id: 'zz2' } }); },
      'sticks out': (st) => { st.village.stash.items.push({ x: 9, y: 11, item: mini.generateItem('sword', { ids: st.ids }, { ilvl: 1 }) }); },
      'appears twice': (st) => { const it = st.hero.inventory.pockets.items[0].item; st.village.stash.items.push({ x: 0, y: 0, item: cp(it) }); },
      'shared reference': (st) => { st.village.stash.items.push({ x: 0, y: 0, item: st.hero.inventory.pockets.items[0].item }); },
      'NaN': (st) => { st.hero.body.parts.head.hp = NaN; },
      'gold = -5': (st) => { st.village.gold = -5; },
      'stack 99': (st) => { st.hero.inventory.pockets.items[0].item.stack = 99; },
      'two-handed': (st) => { st.hero.inventory.equipment.mainHand = { ...st.hero.inventory.equipment.mainHand }; mini.baseOf(st.hero.inventory.equipment.mainHand).weapon.hands = 2; st.hero.inventory.equipment.offHand = mini.generateItem('sword', { ids: st.ids }, { ilvl: 1 }); },
      'fits': (st) => { st.hero.inventory.equipment.head = mini.generateItem('sword', { ids: st.ids }, { ilvl: 1 }); },
      'nesting rule': (st) => { const sat = st.hero.inventory.equipment.backpack; sat.contents.items.push({ x: 0, y: 0, item: mini.generateItem('satchel', { ids: st.ids }, { ilvl: 1 }) }); },
      'stash is': (st) => { st.village.vaultLevel = 2; },
      'xpToNext': (st) => { st.hero.xp = 99999; },
      'function': (st) => { st.flags.f = () => 1; },
      'is a Date': (st) => { st.flags.d = new Date(0); },
      'stress': (st) => { st.hero.mind.stress = 250; },
      'is not a node of the map': (st) => { mini.enterDungeon(st, 'ossuary'); st.run.previous = 'ghost'; },
    };
    for (const [needle, corrupt] of Object.entries(cases)) {
      const st = fresh();
      let msgs;
      try { corrupt(st); msgs = checkState(st, env).join('\n'); } finally { mini.baseOf({ baseId: 'sword' }).weapon.hands = 1; }
      must(msgs.includes(needle), `corruption "${needle}" not detected; got:\n${msgs || '(nothing)'}`);
    }
    // scroll slots (contract-5, rulings #476/#477)
    {
      const withSlots = (scrolls, stat, phase) => { const st = fresh(); st.hero.inventory.scrolls = scrolls; if (phase) { st.run = { status: 'room', room: { phase }, map: { nodes: [] } }; } return checkState(st, { ...env, scrollSlots: () => stat, validateLevel: undefined }).filter((m) => m.includes('scroll slots')); };
      const sc = () => ({ ...cp(fresh().hero.inventory.equipment.mainHand), baseId: 'ruby', id: 'zscroll' }); // any instance, only presence matters
      must(withSlots([], 1).length === 1, 'too few slots must be flagged');
      must(withSlots([null], 1).length === 0, 'equal length is fine');
      must(withSlots([null, null, sc()], 1).length === 0, 'holes before a sealed scroll are fine (#477)');
      must(withSlots([sc(), null], 1).length === 1, 'a trailing empty slot beyond the stat must be flagged outside fights');
      must(withSlots([sc(), null, null], 1).length === 1, '[C,null,null]@1 outside a fight is rejected (#592)');
      must(withSlots([sc(), null, null], 1, 'combat').length === 0, '[C,null,null]@1 during a live fight is accepted (frozen list)');
      must(withSlots([null, null, sc()], 1).length === 0, '[null,null,C]@1 (interior gap, occupied last) is accepted');
      must(withSlots([sc(), null], 1, 'combat').length === 0, 'the list is frozen in a fight: length >= stat is enough');
      must(withSlots([null], 2, 'combat').length === 1, 'too few slots in a fight is still flagged');
    }
    // map flags (contract-6 / contract-9)
    {
      const st = fresh(); mini.enterDungeon(st, 'ossuary');
      const run = st.run;
      const msgs = (edit) => { const c = cp(st); edit(c.run); return checkState(c, { ...env, validateLevel: undefined }).join('\n'); };
      must(msgs((r) => { r.map.nodes[0].fled = true; r.map.nodes[0].visited = false; }).includes('fled but not visited'), 'fled without visited');
      must(msgs((r) => { const n = r.map.nodes[0]; n.fled = true; n.visited = true; r.room = { nodeId: n.id, type: n.type, phase: 'prompt', loot: null }; r.position = n.id; r.status = 'room'; }).includes('inside the fled room'), 'in a fled room');
      must(msgs((r) => { const n = r.map.nodes.find((x) => x.type !== 'trap'); n.trapDetected = true; }).includes('not a trap room'), 'trapDetected on a non-trap');
      void run;
    }
    // the burial kit, exact (R4b): per-base charity accounting across stash + naked hero
    {
      const kit = new Map([['ruby', 1], ['ration', 1]]);
      const a0 = fresh();
      const mk = (id, baseId, stack, charity, x = 0, y = 0) => ({ x, y, item: { ...cp(a0.hero.inventory.pockets.items[0].item), id, baseId, stack, charity: charity || undefined, rotated: false } });
      const dead = (edit) => { const c = cp(a0); c.hero.inventory.equipment.backpack = null; c.hero.inventory.pockets.items = []; edit(c); return c; };
      const base = (edit) => { const c = cp(a0); edit?.(c); return c; };
      must(checkBurial(a0, dead(() => {}), kit).length === 0, 'nothing added is fine');
      must(checkBurial(a0, dead((c) => c.village.stash.items.push(mk('k1', 'ruby', 1, true, 5, 5), mk('k2', 'ration', 1, true, 6, 5))), kit).length === 0, 'the kit in the stash is legal');
      must(checkBurial(a0, dead((c) => c.hero.inventory.pockets.items.push(mk('k1', 'ruby', 1, true))), kit).length === 0, 'kit overflow onto the naked hero (stash full) is legal');
      must(checkBurial(a0, dead((c) => c.village.stash.items.push(mk('k1', 'ruby', 99, false, 5, 5))), kit).some((m) => m.includes('not charity')), 'a 99-stack of ordinary rubies is illegal');
      must(checkBurial(a0, dead((c) => c.village.stash.items.push(mk('k1', 'ruby', 99, true, 5, 5))), kit).some((m) => m.includes('the burial kit has 1')), '99 charity rubies exceed the kit');
      must(checkBurial(a0, dead((c) => c.village.stash.items.push(mk('k1', 'ruby', 1, true, 5, 5), mk('k2', 'ruby', 1, true, 6, 5))), kit).some((m) => m.includes('the burial kit has 1')), 'two charity rubies exceed the kit count of one');
      must(checkBurial(a0, dead((c) => c.village.stash.items.push(mk('k1', 'sword', 1, true, 5, 5))), kit).some((m) => m.includes('the burial kit has 0')), 'a base outside the kit is illegal even as charity');
      const withOrdinary = base((c) => c.village.stash.items.push(mk('o1', 'ration', 3, false, 7, 7)));
      must(checkBurial(withOrdinary, (() => { const c = cp(withOrdinary); c.village.stash.items.find((p) => p.item.id === 'o1').item.stack = 4; return c; })(), kit).some((m) => m.includes('ordinary stack')), 'an ordinary stack may not grow');
      const withCharity = base((c) => c.village.stash.items.push(mk('c1', 'ration', 1, true, 7, 7)));
      must(checkBurial(withCharity, (() => { const c = cp(withCharity); c.village.stash.items.find((p) => p.item.id === 'c1').item.stack = 2; return c; })(), kit).length === 0, 'a charity stack may grow by the kit (same-charity merge)');
      must(checkBurial(withOrdinary, (() => { const c = cp(withOrdinary); c.village.stash.items.find((p) => p.item.id === 'o1').x = 8; return c; })(), kit).some((m) => m.includes('was changed')), 'a moved stash item is illegal');
      must(checkBurial(withOrdinary, (() => { const c = cp(withOrdinary); c.village.stash.items = c.village.stash.items.filter((p) => p.item.id !== 'o1'); return c; })(), kit).some((m) => m.includes('left the stash')), 'a vanished stash item is illegal');
      must(checkBurial(a0, dead((c) => { c.village.stash.h = 13; }), kit).some((m) => m.includes('grid itself changed')), 'a stash grid header change is illegal');
    }
    // events
    must(checkEvents([{ type: 'combatStart' }, { type: 'death', target: 'a' }, { type: 'turnStart', actor: 'a' }, { type: 'combatEnd' }]).some((m) => m.includes('dead combatant')), 'dead actor not detected');
    must(checkEvents([{ type: 'combatStart' }, { type: 'turnStart', actor: 'a' }]).some((m) => m.includes('without combatEnd')), 'missing combatEnd not detected');
    // ledger + death rule
    const st = fresh(); const before = ledger(st);
    st.hero.inventory.pockets.items.pop();
    must(Object.keys(diffLedger(before, ledger(st))).length === 1, 'ledger diff wrong');
    const a = fresh(); const b = JSON.parse(JSON.stringify(a)); mini.die({ ...b, run: { status: 'map', ended: null, room: null } , meta: b.meta, village: b.village, hero: b.hero, lastRun: null }, 'damage');
    must(checkDeath(a, b).length === 0, `legit death flagged: ${checkDeath(a, b)}`);
    b.hero.inventory.equipment.backpack = a.hero.inventory.equipment.backpack;
    must(checkDeath(a, b).some((m) => m.includes('not in the secure pouch')), 'kept backpack after death not detected');
    // burial kit overflow onto the naked hero (stash full): charity units that are new are legal, anything else is not
    const naked = (extra) => { const c = cp(a); c.hero.inventory.equipment.backpack = null; c.hero.inventory.pockets.items = []; c.hero.inventory.equipment.mainHand = null; c.hero.inventory.equipment.pouch = a.hero.inventory.equipment.pouch; extra(c); return c; };
    const kitUnit = (st, over = {}) => ({ x: 0, y: 0, item: { ...cp(a.hero.inventory.pockets.items[0].item), id: 'kit1', baseId: 'ration', stack: 1, charity: true, ...over } });
    must(checkDeath(a, naked((c) => c.hero.inventory.pockets.items.push(kitUnit(c)))).length === 0, 'a new charity unit on the naked hero is legal (stash full)');
    must(checkDeath(a, naked((c) => c.hero.inventory.pockets.items.push(kitUnit(c, { charity: false })))).some((m) => m.includes('not burial-kit charity')), 'a non-charity survivor is illegal');
    must(checkDeath(a, naked((c) => c.hero.inventory.pockets.items.push(kitUnit(c, { id: a.hero.inventory.pockets.items[0].item.id })))).some((m) => m.includes('already carried before the death')), 'a charity-flagged item that was carried before the death is illegal');
    must(checkDeath(a, naked((c) => c.hero.inventory.pockets.items.push(kitUnit(c, { stack: 30 })))).some((m) => m.includes('charity units on the hero')), 'a huge "kit" is illegal');
  } finally { await loader.close(); }
});
await check('sim:fuzz passes the correct miniature sim (and is deterministic)', async () => {
  const r = await sh(['scripts/sim-fuzz.mjs', ...MINI, '--seeds', '8']);
  must(r.code === 0 && /sim:fuzz ok/.test(r.out) && /expeditions/.test(r.out), r.out);
});
for (const [bug, kind, needle] of [
  ['nondeterministic', 'non-deterministic', 'different state'], ['overlap', 'invariant', 'holds both'], ['nan', 'invariant', 'NaN'], ['throw', 'exception', 'boom in resolveRoom'],
  ['mutate_on_fail', 'failed-action-changed-state', 'changed the state'], ['dup_item', 'invariant', 'shared reference'], ['death_keeps', 'death-rule', 'secure pouch'],
  ['endless_fight', 'step-budget', 'did not trigger'], ['negative_gold', 'invariant', 'gold ='], ['stuck_map', 'stuck', 'availableMoves is empty'],
  ['no_xp_levelup', 'invariant', 'level-up lost'], ['cycle', 'invariant', 'is a cycle'], ['bigint', 'invariant', 'is a bigint'], ['hidden_fn', 'invariant', 'non-enumerable'], ['undefined_prop', 'invariant', 'is undefined'], ['query_throws', 'exception', 'cannot read properties'], ['map_corrupt', 'invariant', 'has no exits'], ['shared_ref', 'invariant', 'shared reference'], ['stash_change', 'invariant', 'stash changed'], ['bad_event', 'combat-events', 'NaN'],
]) {
  await check(`sim:fuzz catches ${bug}`, async () => {
    const r = await sh(['scripts/sim-fuzz.mjs', ...MINI, '--seeds', '14'], { env: { MINI_BUG: bug } });
    must(r.code === 1, `expected exit 1, got ${r.code}:\n${r.out}`);
    must(r.out.includes(needle), `output should mention "${needle}":\n${r.out}`);
    const seed = /FAIL seed (\d+)/.exec(r.out)?.[1];
    must(seed && r.out.includes(`pnpm sim:fuzz --seed ${seed}`), 'repro command missing');
    const art = json(`${OUT}/sim/fuzz/${seed}.json`);
    must(art.kind === kind && art.step > 0 && art.recentActions.length > 0 && (art.stateAfter || kind === 'non-deterministic' || ['cycle', 'bigint'].includes(bug)), `artifact incomplete: kind ${art.kind}, expected ${kind}`);
  });
}
for (const [variant, why] of [['poor', 'legitimate rejected purchases (not_enough_gold)'], ['decap', 'a vital-part death with HP left on other parts']]) {
  await check(`sim:fuzz does not flag correct behaviour: ${why}`, async () => {
    const r = await sh(['scripts/sim-fuzz.mjs', ...MINI, '--seeds', '10'], { env: { MINI_BUG: variant } });
    must(r.code === 0 && /sim:fuzz ok/.test(r.out), r.out);
    if (variant === 'poor') must(/not_enough_gold/.test(r.out), 'the bot should have tried (and been refused) at least one purchase');
  });
}
for (const variant of ['debt', 'debt_broke']) {
  await check(`sim:fuzz accepts the death debt as the events describe it (${variant}: fee from the bank, unpaid rest becomes village.debt, sales repay first)`, async () => {
    const r = await sh(['scripts/sim-fuzz.mjs', ...MINI, '--seeds', '16'], { env: { MINI_BUG: variant } });
    must(r.code === 0 && /sim:fuzz ok/.test(r.out), r.out);
  });
}
for (const [bug, needle] of [['debt_silent', 'account for a deathFee of 0'], ['debt_wrong', 'account for a deathFee of 10'], ['debt_sell_bug', 'debt to repay first'], ['bank_dupe', 'money created'], ['debt_forgive', 'money created'], ['bank_mid_run', 'may change only when the hero dies'], ['debt_mid_run', 'may change only when the hero dies']]) {
  await check(`sim:fuzz catches banked-gold / debt changes the events do not explain (${bug})`, async () => {
    const r = await sh(['scripts/sim-fuzz.mjs', ...MINI, '--seeds', '16'], { env: { MINI_BUG: bug } });
    must(r.code === 1 && r.out.includes(needle), r.out);
  });
}
await check('sim:fuzz does not hang when a replay gets stuck (flaky sim)', async () => {
  const r = await sh(['scripts/sim-fuzz.mjs', ...MINI, '--seeds', '2', '--max-steps', '400'], { env: { MINI_BUG: 'flaky_stuck' } });
  must(r.code === 1 && /non-deterministic/.test(r.out), r.out);
});
await check('sim:fuzz --bot sim drives botStep under the harness (and catches a bug through it); a sim without a bot is a usage error', async () => {
  const ok = await sh(['scripts/sim-fuzz.mjs', ...MINI, '--bot', 'sim', '--seeds', '6']);
  must(ok.code === 0 && /sim-bot/.test(ok.out) && /moveTo/.test(ok.out) && /sim:fuzz ok/.test(ok.out), ok.out);
  const bad = await sh(['scripts/sim-fuzz.mjs', ...MINI, '--bot', 'sim', '--seeds', '10'], { env: { MINI_BUG: 'nan' } });
  must(bad.code === 1 && /NaN/.test(bad.out) && /resolveRoom\(rest\)/.test(bad.out), bad.out);
  must((await sh(['scripts/sim-fuzz.mjs', ...MINI, '--bot', 'sim', '--seeds', '2'], { env: { MINI_BUG: 'no_bot' } })).code === 2, 'missing bot export must be exit 2');
  must((await sh(['scripts/sim-fuzz.mjs', ...MINI, '--bot', 'nope'])).code === 2, 'unknown --bot');
});
await check('sim:fuzz power-ups (--attrs, --hero-level, --lifeline) are optional and skipped on sims without the APIs; shared refs are tolerated only on request', async () => {
  const r = await sh(['scripts/sim-fuzz.mjs', ...MINI, '--seeds', '4', '--lifeline', '--hero-level', '3', '--attrs', '5']);
  must(r.code === 0, r.out);
  const shared = await sh(['scripts/sim-fuzz.mjs', ...MINI, '--seeds', '6'], { env: { MINI_BUG: 'dup_item' } });
  must(shared.code === 1 && /shared reference/.test(shared.out), shared.out);
  const lenient = await sh(['scripts/sim-fuzz.mjs', ...MINI, '--seeds', '6', '--allow-shared-refs'], { env: { MINI_BUG: 'dup_item' } });
  must(/duplicated item|appears twice/.test(lenient.out) || lenient.code === 1, 'with shared refs tolerated the duplicate id must still be reported:\n' + lenient.out);
  const cyc = await sh(['scripts/sim-fuzz.mjs', ...MINI, '--seeds', '6', '--allow-shared-refs'], { env: { MINI_BUG: 'cycle' } });
  must(cyc.code === 1 && /cycle/.test(cyc.out), 'cycles must still fail in lenient mode:\n' + cyc.out);
});
await check('sim:fuzz rejects NaN / negative / fractional --attrs and --hero-level', async () => {
  for (const bad of [['--attrs', 'x'], ['--attrs', '-3'], ['--attrs', '1.5'], ['--hero-level', '0'], ['--hero-level', 'NaN']]) must((await sh(['scripts/sim-fuzz.mjs', ...MINI, '--seeds', '1', ...bad])).code === 2, `${bad} should be a usage error`);
});
await check('sim:fuzz enforces the R7 debt rules read from src/data/ids.ts (--r7 on): shares, cap; auto stays off for a sim that does not use them', async () => {
  const ok = await sh(['scripts/sim-fuzz.mjs', ...MINI, '--seeds', '24', '--r7', 'on'], { env: { MINI_BUG: 'r7_ok' } });
  must(ok.code === 0 && /sim:fuzz ok/.test(ok.out), ok.out);
  for (const [bug, needle] of [['r7_fee_too_big', 'DEATH_FEE_BANK_SHARE_PCT'], ['r7_no_cap', 'exceeds DEBT_CAP'], ['r7_repay_all', 'debt to repay first']]) {
    const r = await sh(['scripts/sim-fuzz.mjs', ...MINI, '--seeds', '24', '--r7', 'on'], { env: { MINI_BUG: bug } });
    must(r.code === 1 && r.out.includes(needle), `${bug}: expected exit 1 mentioning ${needle}:\n${r.out}`);
  }
  // auto: the mini does not mention the constants, so the plain rules apply and the same "violations" are not violations of THOSE rules
  const auto = await sh(['scripts/sim-fuzz.mjs', ...MINI, '--seeds', '12'], { env: { MINI_BUG: 'r7_repay_all' } });
  must(auto.code === 0, auto.out);
  must((await sh(['scripts/sim-fuzz.mjs', ...MINI, '--r7', 'maybe'])).code === 2, 'bad --r7 value');
});
await check('sim:fuzz accepts a correct flee (slip past: node fled+visited, position stays, no XP, stress event) and catches each broken rule (contract-6)', async () => {
  for (const variant of ['flee_ok', 'flee_virtue']) { // flee_virtue: the retreat's resolve test found a virtue, the net stress delta is negative
    const ok = await sh(['scripts/sim-fuzz.mjs', ...MINI, '--seeds', '20'], { env: { MINI_BUG: variant } });
    must(ok.code === 0 && /sim:fuzz ok/.test(ok.out), `${variant}: ${ok.out}`);
  }
  for (const [bug, needle] of [['flee_not_marked', 'is not marked fled'], ['flee_position', 'must stay on the fled node'], ['flee_xp', 'granted XP'], ['flee_no_stress', "reason 'fled'"], ['flee_refight', 'fled']]) {
    const r = await sh(['scripts/sim-fuzz.mjs', ...MINI, '--seeds', '20'], { env: { MINI_BUG: bug } });
    must(r.code === 1 && r.out.includes(needle), `${bug}: expected exit 1 mentioning "${needle}":\n${r.out}`);
  }
});
await check('sim:fuzz allows the burial kit to ADD to the stash at death (stash_burial) but not to displace what is there (stash_burial_displace)', async () => {
  const ok = await sh(['scripts/sim-fuzz.mjs', ...MINI, '--seeds', '30'], { env: { MINI_BUG: 'stash_burial' } });
  must(ok.code === 0, ok.out);
  const bad = await sh(['scripts/sim-fuzz.mjs', ...MINI, '--seeds', '30'], { env: { MINI_BUG: 'stash_burial_displace' } });
  must(bad.code === 1 && /left the stash|was changed/.test(bad.out), bad.out);
  const loot = await sh(['scripts/sim-fuzz.mjs', ...MINI, '--seeds', '30'], { env: { MINI_BUG: 'stash_burial_loot' } });
  must(loot.code === 1 && /not charity/.test(loot.out), loot.out);
});
await check('sim:fuzz validates its arguments and turns a stub thrown by an env check into "not implemented" (exit 3)', async () => {
  for (const bad of [['--seeds', '0'], ['--seeds', 'abc'], ['--expeditions', '0']]) must((await sh(['scripts/sim-fuzz.mjs', ...MINI, ...bad])).code === 2, `${bad} should be a usage error`);
  const r = await sh(['scripts/sim-fuzz.mjs', ...MINI, '--seeds', '2'], { env: { MINI_BUG: 'ni_validate' } });
  must(r.code === 3 && r.out.includes('area not implemented: sim/body.validateBody'), r.out);
});
await check('sim:expeditions reports the funnel, reads ```expedition-targets, and fails --strict / on a stuck bot / without a bot', async () => {
  const r = await sh(['scripts/sim-expeditions.mjs', ...MINI, '--runs', '12', '--scenarios', 'first,veteran']);
  must(r.code === 0 && /survive/.test(r.out) && /deaths by class/.test(r.out) && /sim:expeditions ok/.test(r.out), r.out);
  const j = json(`${OUT}/sim/expeditions.json`);
  must(j.summary.length === 2 && j.summary[0].n === 48 && j.summary[0].perOrigin.templar.n === 12 && j.runs.length === 96, 'expeditions.json shape');
  must(j.summary[0].reachedBoss > 0 && j.summary[0].killedBoss > 0 && j.summary[0].tier === 'first' && j.summary[1].tier === 'veteran', 'the mini bot reaches and kills the boss');
  const f = `${OUT}/world.md`;
  writeFileSync(f, '```expedition-targets\n[{"scenario":"first","survived":[0,0.1],"note":"custom bad band"}]\n```\n');
  const t = await sh(['scripts/sim-expeditions.mjs', ...MINI, '--runs', '8', '--scenarios', 'fresh', '--targets', f, '--strict']);
  must(t.code === 1 && /survived HIGH/.test(t.out) && /custom bad band/.test(t.out), t.out);
  writeFileSync(f, '```expedition-targets\n[{"tier":"fresh","survive":[0,0.1]}]\n```\n'); // the old names keep working
  const old = await sh(['scripts/sim-expeditions.mjs', ...MINI, '--runs', '8', '--scenarios', 'first', '--targets', f, '--strict']);
  must(old.code === 1 && /survived HIGH/.test(old.out), old.out);
  // a death on ENTERING a room (run.room is cleared by die()) is attributed to that room, read from the roomEntered event
  const ent = await sh(['scripts/sim-expeditions.mjs', ...MINI, '--runs', '8', '--scenarios', 'first', '--out', `${OUT}/sim-entry`], { env: { MINI_BUG: 'entry_death' } });
  must(ent.code === 0, ent.out);
  const je = json(`${OUT}/sim-entry/expeditions.json`);
  const dead = je.runs.filter((r) => r.outcome === 'dead');
  must(dead.length === je.runs.length && dead.every((r) => r.entry?.roomType === 'boss' && r.reachedBoss === true && r.rooms === 2 && r.deathClass === 'hazard'), `fatal entries must be attributed to the room entered: ${JSON.stringify(dead.slice(0, 2))}`);
  // ...and a death on entering a STANDARD room is a hazard, not "a healthy hero deathblown in a fight" (#796)
  const entc = await sh(['scripts/sim-expeditions.mjs', ...MINI, '--runs', '8', '--scenarios', 'first', '--out', `${OUT}/sim-entry2`], { env: { MINI_BUG: 'entry_death_combat' } });
  const jc = json(`${OUT}/sim-entry2/expeditions.json`);
  must(entc.code === 0 && jc.runs.every((r) => r.outcome !== 'dead' || (r.entry?.roomType === 'combat' && r.deathClass === 'hazard')) && jc.summary[0].deathClasses.healthy === 0, `entry deaths into standard rooms are hazards: ${JSON.stringify(jc.summary[0].deathClasses)}`);
  const stuck = await sh(['scripts/sim-expeditions.mjs', ...MINI, '--runs', '2', '--scenarios', 'first', '--max-steps', '5']);
  must(stuck.code === 1 && /exceeded 5 bot actions/.test(stuck.out), stuck.out);
  must((await sh(['scripts/sim-expeditions.mjs', ...MINI, '--runs', '2'], { env: { MINI_BUG: 'no_bot' } })).code === 2, 'no bot → usage error');
  for (const bad of [['--runs', '0'], ['--scenarios', 'god'], ['--origins', 'bard'], ['--policy', '[1]'], ['--policy', '{bad']]) must((await sh(['scripts/sim-expeditions.mjs', ...MINI, ...bad])).code === 2, `${bad} should be a usage error`);
  const inv = await sh(['scripts/sim-expeditions.mjs', ...MINI, '--runs', '6', '--scenarios', 'first', '--check'], { env: { MINI_BUG: 'nan' } });
  must(inv.code === 1 && /NaN/.test(inv.out), '--check must surface invariant violations:\n' + inv.out);
});
await check('expedition death classes: greed, overreach (standard room above the hero\'s tier, #904), healthy, hurt, boss, elite, hazard', () => {
  const fight = { action: 'advanceCombat' }, enter = { action: 'moveTo' };
  const e = (o) => ({ hpPct: 0.9, light: 80, starving: false, level: 4, depth: 1, roomType: 'combat', ...o });
  const eq = (got, want, why) => must(got === want, `${why}: got ${got}, want ${want}`);
  eq(classify(e({}), fight), 'healthy', 'a healthy level-4 hero in a depth-1 standard room');
  eq(classify(e({ hpPct: 0.6 }), fight), 'hurt', 'a hurt hero in a standard room');
  eq(classify(e({ hpPct: 0.3 }), fight), 'greed', 'pushing on while badly hurt');
  eq(classify(e({ light: 10 }), fight), 'greed', 'in the dark');
  eq(classify(e({ depth: 2, level: 4 }), fight), 'overreach', 'level 4 in a depth-2 standard room (intended level band 5–8)');
  eq(classify(e({ depth: 2, level: 5 }), fight), 'healthy', 'level 5 is inside depth 2\'s band');
  eq(classify(e({ depth: 2, level: 4, roomType: 'elite' }), fight), 'overreach', 'an elite room above the tier');
  eq(classify(e({ depth: 3, level: 8 }), fight), 'overreach', 'level 8 in a depth-3 room (band 9–12)');
  eq(classify(e({ depth: 2, level: 4, roomType: 'boss' }), fight), 'boss', 'bosses are bosses, not overreach');
  eq(classify(e({ depth: 2, level: 4 }), enter), 'hazard', 'dying on entry is a hazard');
  eq(classify(e({ roomType: 'trap' }), fight), 'hazard', 'a trap room');
  eq(classify(null, fight), 'unknown', 'no entry');
});
await check('sim:balance validates numeric axes and demands events when keepEvents is set', async () => {
  for (const bad of [['--fights', '0'], ['--depths', ''], ['--kinds', 'combat,fun'], ['--light', '500'], ['--tiers', '']]) must((await sh(['scripts/sim-balance.mjs', ...MINI, ...bad])).code === 2, `${bad} should be a usage error`);
  const r = await sh(['scripts/sim-balance.mjs', ...MINI, '--fights', '3', '--depths', '1', '--tiers', 'starter'], { env: { MINI_BUG: 'no_events' } });
  must(r.code === 1 && r.out.includes('no events although keepEvents'), r.out);
});
await check('sim:fuzz --seed replays one seed verbosely; unimplemented areas exit 3 cleanly', async () => {
  const v = await sh(['scripts/sim-fuzz.mjs', ...MINI, '--seed', '4', '-v']);
  must(v.code === 0 && /\n\s+\d+ moveTo\(/.test(v.out), v.out);
  const n = await sh(['scripts/sim-fuzz.mjs', ...MINI, '--seeds', '3'], { env: { MINI_BUG: 'not_implemented' } });
  must(n.code === 3 && n.out.includes('area not implemented: sim/stats.createHero'), n.out);
  const b = await sh(['scripts/sim-balance.mjs', ...MINI, '--fights', '2'], { env: { MINI_BUG: 'not_implemented' } });
  must(b.code === 0 || b.code === 3, b.out); // the mini only fakes newGame; balance uses createHero (works): just must not crash
});
await check('sim:balance prints the matrix, bands and writes balance.json', async () => {
  const r = await sh(['scripts/sim-balance.mjs', ...MINI, '--fights', '40', '--depths', '1,3', '--tiers', 'starter,l4']);
  must(r.code === 0 && /win HIGH/.test(r.out) && /deaths by cause/.test(r.out), r.out);
  const j = json(`${OUT}/sim/balance.json`);
  must(j.summary.length === 24 && j.cells.length === 96 && j.summary[0].dungeon === 'ossuary' && j.summary[0].perOrigin.templar !== undefined, 'balance.json shape');
  must(j.summary.some((x) => x.deaths.damage > 0), 'no deaths recorded');
  must(j.cells.filter((x) => x.tier === 'starter').every((x) => x.heroVariants === 1) && j.cells.filter((x) => x.tier === 'l4').every((x) => x.heroVariants >= 1), 'deterministic tiers collapse to one hero');
  // encounter weights are respected (mini: a 80% / b 15% / c 5%), not flattened to one fight per distinct encounter
  const cell = j.cells.find((x) => x.tier === 'starter' && x.origin === 'templar' && x.dungeon === 'ossuary' && x.depth === 1 && x.kind === 'combat');
  const tot = Object.values(cell.encounters).reduce((a, b) => a + b, 0);
  const share = (k) => (cell.encounters[`ossuary_combat_${k}`] ?? 0) / tot;
  must(share('a') > 0.6 && share('a') < 0.95 && share('c') < 0.15 && share('b') > 0.03, `encounter shares not weighted: ${JSON.stringify(cell.encounters)}`);
});
await check('sim:balance refuses archetypes that carry their level-1 health into a higher tier', async () => {
  const r = await sh(['scripts/sim-balance.mjs', ...MINI, '--fights', '3', '--depths', '1', '--tiers', 'l4'], { env: { MINI_BUG: 'hurt_archetype' } });
  must(r.code === 0, `restoreHero should heal the archetype, got ${r.code}:\n${r.out}`);
});
await check('sim:balance archetypes are at full health for every real tier and origin', async () => {
  const loader = await createSimLoader({ root: process.cwd() });
  try {
    const api = { rngMod: await loader.load('src/core/rng'), stats: await loader.load('src/sim/stats/index'), items: await loader.load('src/sim/items/index'), body: await loader.load('src/sim/body/index'), inventory: await loader.load('src/sim/inventory/index') };
    api.balance = loader.exists('src/sim/combat/balance') ? await loader.load('src/sim/combat/balance') : null;
    for (const tier of Object.keys(TIERS)) for (const origin of ORIGINS) {
      const hero = buildHero(api, origin, tier, 1);
      const bad = archetypeProblems(api, hero);
      must(bad.length === 0, `${tier}/${origin}: ${bad.join(', ')}`);
    }
  } catch (e) {
    if (!/not implemented/.test(e.message)) throw e; // sim areas still stubbed: nothing to check yet
  } finally { await loader.close(); }
});
await check('sim:balance builds several distinct heroes per origin x tier for the levelled tiers and spreads the fights over them', async () => {
  const r = await sh(['scripts/sim-balance.mjs', ...MINI, '--fights', '24', '--depths', '1', '--tiers', 'l8', '--heroes', '4']);
  must(r.code === 0, r.out);
  const j = json(`${OUT}/sim/balance.json`);
  must(j.cells.every((x) => x.heroVariants >= 2 && x.n === 24), `l8 cells should use several hero variants: ${JSON.stringify(j.cells.slice(0, 2).map((x) => x.heroVariants))}`);
  must((await sh(['scripts/sim-balance.mjs', ...MINI, '--heroes', '0'])).code === 2, '--heroes 0 is a usage error');
});
await check('sim:balance reads target bands from a ```balance-targets block and --strict fails on out-of-band cells', async () => {
  const f = `${OUT}/targets.md`;
  writeFileSync(f, 'text\n```balance-targets\n[{"tier":"starter","dungeon":"ossuary","depth":1,"kind":"boss","win":[0.3,0.4],"turns":[1,2],"note":"custom"}]\n```\n');
  const r = await sh(['scripts/sim-balance.mjs', ...MINI, '--fights', '40', '--depths', '1', '--tiers', 'starter', '--targets', f, '--strict']);
  must(r.code === 1 && /starter ossuary d1 boss: win HIGH, turns HIGH/.test(r.out) && /custom/.test(r.out) && !/starter ossuary d1 combat:/.test(r.out) && !/crimson_cathedral d1 boss:/.test(r.out), r.out);
});
for (const [bug, needle] of [['stalemate', 'stalemate'], ['nan_hp', 'NaN']]) {
  await check(`sim:balance catches ${bug}`, async () => {
    const r = await sh(['scripts/sim-balance.mjs', ...MINI, '--fights', '5', '--depths', '1', '--tiers', 'starter'], { env: { MINI_BUG: bug } });
    must(r.code === 1 && r.out.includes(needle), r.out);
  });
}
await check('sim:balance rejects unknown tiers / origins', async () => {
  must((await sh(['scripts/sim-balance.mjs', ...MINI, '--tiers', 'god'])).code === 2, 'unknown tier');
  must((await sh(['scripts/sim-balance.mjs', ...MINI, '--origins', 'bard'])).code === 2, 'unknown origin');
});

// ---- boundaries -------------------------------------------------------------------------------------------------
await check('check:boundaries passes the good fixture', async () => {
  const r = await sh(['scripts/check-boundaries.mjs', '--root', `${OUT}/boundaries/good`]);
  must(r.code === 0, r.out);
});
await check('check:boundaries catches every violation in the bad fixture', async () => {
  const r = await sh(['scripts/check-boundaries.mjs', '--root', `${OUT}/boundaries/bad`]);
  must(r.code === 1, 'expected exit 1');
  for (const rule of ['import', 'math-random', 'date-now', 'new-date', 'perf-now', 'document', 'window', 'storage', 'navigator', 'default-export']) must(r.out.includes(`: ${rule}:`), `rule ${rule} not reported`);
  must(!/engine\.ts:10:/.test(r.out), 'boundaries:allow pragma was ignored');
  must(/engine\.ts:13: import.*render/.test(r.out), "Vite root-absolute '/src/render/...' import not caught");
  must(/engine\.ts:14: document/.test(r.out) && /engine\.ts:15: math-random/.test(r.out), 'globalThis.* access not caught');
  must(/engine\.ts:1: import/.test(r.out), 'file:line missing');
});
await check('check:boundaries passes on the repository itself', async () => {
  const r = await sh(['scripts/check-boundaries.mjs']);
  must(r.code === 0, r.out);
});

// ---- browser tools against fixture pages ------------------------------------------------------------------------
const server = await startStatic('scripts/fixtures/pages');
const U = server.url;
const scen = ['--scenarios', 'scripts/fixtures/scenarios'];
try {
  await check('art:check passes a clean gallery', async () => {
    const r = await sh(['scripts/art-check.mjs', '--url', U, '--out', `${OUT}/art-good`, '--determinism']);
    must(r.code === 0, r.out);
    const rep = json(`${OUT}/art-good/report.json`);
    must(rep.summary.assets === 6 && rep.summary.errors === 0 && rep.summary.warnings === 0, JSON.stringify(rep.summary));
  });
  await check('art:check catches blank / size / single-colour / off-palette / dark / washed-out', async () => {
    const r = await sh(['scripts/art-check.mjs', '--url', U, '--page', '/gallery.html?variant=bad', '--out', `${OUT}/art-bad`]);
    must(r.code === 1, 'expected exit 1');
    const flags = Object.fromEntries(json(`${OUT}/art-bad/report.json`).assets.map((a) => [a.key, a.flags.map((f) => f.code)]));
    for (const [k, code] of [['bad/blank', 'blank'], ['bad/wrong_size', 'size-mismatch'], ['bad/mono', 'single-colour'], ['bad/off_palette', 'off-palette'], ['bad/all_black', 'all-black'], ['bad/washed_out', 'washed-out']]) must(flags[k]?.includes(code), `${k} should be flagged ${code}, got ${flags[k]}`);
    must(flags['good_a/thing_0'].length === 0, 'good asset flagged');
  });
  await check('art:check --allow downgrades a flag; --strict fails on warnings', async () => {
    const a = await sh(['scripts/art-check.mjs', '--url', U, '--page', '/gallery.html?variant=bad', '--out', `${OUT}/art-allow`, 'bad']);
    must(a.code === 1, 'blank is still an error');
    const g = await sh(['scripts/art-check.mjs', '--url', U, '--page', '/gallery.html?variant=bad', '--out', `${OUT}/art-strict`, '--allow', 'blank:bad/blank', '--allow', 'size-mismatch:bad/wrong_size']);
    must(g.code === 0, 'allowing both errors should pass:\n' + g.out);
    const s = await sh(['scripts/art-check.mjs', '--url', U, '--page', '/gallery.html?variant=bad', '--out', `${OUT}/art-strict`, '--allow', 'blank:bad/blank', '--allow', 'size-mismatch:bad/wrong_size', '--strict']);
    must(s.code === 1, '--strict should fail on warnings');
  });
  await check('art:check --determinism catches non-reproducible art', async () => {
    const r = await sh(['scripts/art-check.mjs', '--url', U, '--page', '/gallery.html?variant=flaky', '--out', `${OUT}/art-flaky`, '--determinism']);
    must(r.code === 1 && r.out.includes('non-deterministic'), r.out);
  });
  await check('art:check fails on a gallery page error', async () => {
    const r = await sh(['scripts/art-check.mjs', '--url', U, '--page', '/gallery.html?variant=crash', '--out', `${OUT}/art-crash`]);
    must(r.code === 1 && r.out.includes('fixture gallery exploded'), r.out);
  });
  await check('art:check rejects empty / malformed manifests (zero checks must not pass, even without --strict)', async () => {
    for (const v of ['empty', 'nopalette', 'emptygroup', 'badsize']) {
      const r = await sh(['scripts/art-check.mjs', '--url', U, '--page', `/gallery.html?variant=${v}`, '--out', `${OUT}/art-${v}`]);
      must(r.code === 1 && r.out.includes('malformed window.__gallery'), `variant ${v}: expected exit 1 + "malformed window.__gallery":\n${r.out}`);
    }
    const r = await sh(['scripts/art-check.mjs', '--url', U, '--out', `${OUT}/art-nogroup`, 'nope']);
    must(r.code === 1 && r.out.includes('unknown group'), 'unknown group selection must fail');
  });
  await check('art:check exits 3 (not 1) for a placeholder gallery without window.__gallery', async () => {
    const r = await sh(['scripts/art-check.mjs', '--url', U, '--page', '/gallery.html?variant=placeholder', '--out', `${OUT}/art-placeholder`]);
    must(r.code === 3 && r.out.includes('gallery not implemented'), r.out);
  });
  await check('art:check does NOT treat a blank / crashed / missing gallery page as "not implemented"', async () => {
    for (const [page, needle] of [['/gallery.html?variant=blank_nogallery', '__gallery.ready'], ['/gallery.html?variant=crash_nogallery', 'registering'], ['/no-such-gallery.html', '__gallery']]) {
      const r = await sh(['scripts/art-check.mjs', '--url', U, '--page', page, '--out', `${OUT}/art-nogal`]);
      must(r.code === 1 && r.out.includes(needle) && !r.out.includes('not implemented'), `${page}: expected exit 1 mentioning "${needle}":\n${r.code} ${r.out}`);
    }
  });
  await check('art:check fails on __gallery.errors (draws that threw)', async () => {
    const r = await sh(['scripts/art-check.mjs', '--url', U, '--page', '/gallery.html?variant=draw_error', '--out', `${OUT}/art-draw`]);
    must(r.code === 1 && r.out.includes('__gallery.errors: good_a/thing_0: draw threw'), r.out);
  });
  await check('audio:check rejects an empty jukebox', async () => {
    const r = await sh(['scripts/audio-check.mjs', '--url', U, '--page', '/jukebox.html?variant=empty', '--out', `${OUT}/audio-empty`]);
    must(r.code === 1 && r.out.includes('no tracks registered'), r.out);
    const u = await sh(['scripts/audio-check.mjs', '--url', U, '--out', `${OUT}/audio-unknown`, 'nope']);
    must(u.code === 1 && u.out.includes('unknown id'), 'unknown id selection must fail');
  });
  await check('tools never write into or delete a directory they do not own (temp project: --out src|.|..|scripts|/|sentinel)', async () => {
    // a throw-away "project" with files that must survive; tools run with it as cwd (never probe the real repository)
    const proj = resolve(`${OUT}/proj`);
    const files = { 'package.json': '{}', 'src/main.tsx': 'x', 'scripts/tool.mjs': 'y', 'report.json': 'precious', 'src/report.json': 'precious', 'scripts/report.json': 'precious', 'sentinel/keep.txt': 'precious' };
    for (const [f, text] of Object.entries(files)) { mkdirSync(dirname(join(proj, f)), { recursive: true }); writeFileSync(join(proj, f), text); }
    const T = (n) => join(REPO, 'scripts', n);
    const scenAbs = ['--scenarios', join(REPO, 'scripts/fixtures/scenarios')];
    const probes = [[T('art-check.mjs')], [T('audio-check.mjs')], [T('e2e.mjs'), ...scenAbs, 'flow']];
    for (const [tool, ...rest] of probes) {
      for (const out of ['sentinel', 'src', '.', '..', 'scripts', '/']) {
        const r = await sh([tool, '--url', U, '--out', out, ...rest], { cwd: proj });
        must(r.code !== 0 && /refusing/.test(r.out), `${tool} --out ${out} should refuse:\n${r.out}`);
      }
    }
    for (const [f, text] of Object.entries(files)) must(readFileSync(join(proj, f), 'utf8') === text, `${f} was modified`);
    must(!existsSync(join(proj, 'src/.ds-tool-output')) && !existsSync(join(proj, 'sentinel/.ds-tool-output')), 'marker written into a refused directory');
    // a group named '..' must not escape --out
    const esc = await sh([T('art-check.mjs'), '--url', U, '--page', '/gallery.html?variant=dots', '--out', 'out/art'], { cwd: proj });
    must(esc.code === 0, `dots variant should run:\n${esc.out}`);
    must(existsSync(join(proj, 'out/art/x/_sheet.png')), 'sheet of group ".." should land in out/art/x/');
    must(!existsSync(join(proj, 'out/_sheet.png')) && !existsSync(join(proj, '_sheet.png')), 'a dot-segment group escaped --out');
    must(readFileSync(join(proj, 'report.json'), 'utf8') === 'precious', 'report.json outside --out was overwritten');
    // an owned directory is reused and cleared; unrelated siblings of an e2e scenario survive
    const owned = `${OUT}/owned`;
    const a = await sh(['scripts/art-check.mjs', '--url', U, '--out', owned]);
    must(a.code === 0, a.out);
    writeFileSync(`${owned}/stale.txt`, 'x');
    const b = await sh(['scripts/art-check.mjs', '--url', U, '--out', owned]);
    must(b.code === 0 && !existsSync(`${owned}/stale.txt`), 'owned dir should be cleared on rerun');
    const e = `${OUT}/e2e-keep`;
    await sh(['scripts/e2e.mjs', '--url', U, ...scen, '--out', e, 'flow']);
    await sh(['scripts/e2e.mjs', '--url', U, ...scen, '--out', e, 'bad-assert']);
    must(existsSync(`${e}/flow/log.txt`) && existsSync(`${e}/bad-assert/log.txt`), 'e2e must only reset the scenario it runs');
  });
  await check('audio:check passes clean audio', async () => {
    const r = await sh(['scripts/audio-check.mjs', '--url', U, '--out', `${OUT}/audio-good`]);
    must(r.code === 0, r.out);
  });
  await check('audio:check catches silence / clipping / DC / loop seam', async () => {
    const r = await sh(['scripts/audio-check.mjs', '--url', U, '--page', '/jukebox.html?variant=bad', '--out', `${OUT}/audio-bad`]);
    must(r.code === 1, 'expected exit 1');
    const flags = Object.fromEntries(json(`${OUT}/audio-bad/report.json`).items.map((i) => [`${i.kind}/${i.id}`, i.flags.map((f) => f.code)]));
    for (const [k, code] of [['track/silent_track', 'silent'], ['track/clipping_track', 'clipping'], ['track/dc_track', 'dc-offset'], ['track/seam_track', 'seam-click'], ['sfx/silent_sfx', 'silent'], ['sfx/clipping_sfx', 'clipping']]) must(flags[k]?.includes(code), `${k} should be flagged ${code}, got ${flags[k]}`);
    must(flags['track/good_track'].length === 0 && flags['sfx/good_sfx'].length === 0, 'good items flagged');
  });
  await check('audio:check fails on a jukebox page error', async () => {
    const r = await sh(['scripts/audio-check.mjs', '--url', U, '--page', '/jukebox.html?variant=crash', '--out', `${OUT}/audio-crash`]);
    must(r.code === 1 && r.out.includes('fixture jukebox exploded'), r.out);
  });
  await check('smoke passes a clean page, fails on a page error', async () => {
    const ok = await sh(['scripts/smoke.mjs', '--url', U, '--out', `${OUT}/smoke`, '/app.html']);
    must(ok.code === 0, ok.out);
    const bad = await sh(['scripts/smoke.mjs', '--url', U, '--out', `${OUT}/smoke`, '/app.html?variant=crash']);
    must(bad.code === 1 && bad.out.includes('fixture app exploded'), bad.out);
  });
  await check('e2e: full flow scenario passes (type, click, drag, waitFor, screenshots)', async () => {
    const r = await sh(['scripts/e2e.mjs', '--url', U, ...scen, '--out', `${OUT}/e2e`, 'flow']);
    must(r.code === 0, r.out);
  });
  await check('e2e: scenarios exporting slow=true run only by name, with --slow, or alone with --only-slow', async () => {
    const dir = ['--scenarios', 'scripts/fixtures/scenarios-slow', '--url', U, '--out', `${OUT}/e2e-slow`];
    const dflt = await sh(['scripts/e2e.mjs', ...dir]);
    must(dflt.code === 0 && /ok\s+fast/.test(dflt.out) && !/ok\s+slow/.test(dflt.out) && /skipped slow scenarios: slow/.test(dflt.out), dflt.out);
    const only = await sh(['scripts/e2e.mjs', ...dir, '--only-slow']);
    must(only.code === 0 && /ok\s+slow/.test(only.out) && !/ok\s+fast/.test(only.out), only.out);
    const all = await sh(['scripts/e2e.mjs', ...dir, '--slow']);
    must(all.code === 0 && /ok\s+slow/.test(all.out) && /ok\s+fast/.test(all.out), all.out);
    const named = await sh(['scripts/e2e.mjs', ...dir, 'slow']);
    must(named.code === 0 && /ok\s+slow/.test(named.out), named.out);
    must(/\[slow\]/.test((await sh(['scripts/e2e.mjs', ...dir, '--list'])).out), '--list marks slow scenarios');
  });
  await check('driver disposes every ElementHandle (200 clicks / hovers / drags / texts leave none alive) and the DOM stays flat', async () => {
    const browser = await launchBrowser();
    try {
      const page = await browser.newPage();
      const sink = watchPage(page);
      const created = new Set(), disposed = new Set();
      // count every handle puppeteer hands out and every dispose()
      const track = (h) => { if (h && typeof h.dispose === 'function' && !created.has(h)) { created.add(h); const d = h.dispose.bind(h); h.dispose = async () => { disposed.add(h); return d(); }; } return h; };
      for (const m of ['$', 'waitForSelector']) { const orig = page[m].bind(page); page[m] = async (...a) => track(await orig(...a)); }
      const t = new Driver({ page, sink, outDir: `${OUT}/driver-leak`, baseUrl: U });
      await t.goto('/clicks.html');
      const cdp = await page.createCDPSession();
      await cdp.send('Memory.getDOMCounters').catch(() => null);
      const nodes0 = (await cdp.send('Memory.getDOMCounters')).nodes;
      for (let i = 0; i < 200; i++) {
        await t.click('count-btn');
        if (i % 10 === 0) { await t.hover('count-btn'); await t.text('count-btn'); await t.exists('count-btn'); await t.clickIfPresent('count-btn', { timeout: 200 }); await t.drag('from', 'to'); await t.type('name', 'x'); await t.box('to'); }
      }
      await cdp.send('HeapProfiler.collectGarbage'); // text nodes of the counter are garbage, not leaks: collect before counting
      const nodes1 = (await cdp.send('Memory.getDOMCounters')).nodes;
      must(created.size >= 200, `handles were created (${created.size})`);
      must(disposed.size === created.size, `${created.size - disposed.size} of ${created.size} ElementHandles were never disposed`);
      must(nodes1 - nodes0 < 50, `DOM nodes grew from ${nodes0} to ${nodes1} over 200 clicks`);
      must((await t.state()).n >= 200, 'the clicks happened');
    } finally { await browser.close(); }
  });
  await check('e2e: clickIfPresent handles optional elements (confirm modals) both ways', async () => {
    const r = await sh(['scripts/e2e.mjs', '--url', U, ...scen, '--out', `${OUT}/e2e`, 'optional-click']);
    must(r.code === 0, r.out);
  });
  await check('e2e: drag works when the page must scroll so both ends fit on screen', async () => {
    const r = await sh(['scripts/e2e.mjs', '--url', U, ...scen, '--out', `${OUT}/e2e`, 'drag-scroll']);
    must(r.code === 0, r.out);
  });
  for (const [name, expect] of [
    ['bad-drag-far', 'cannot both be on screen'],
    ['bad-assert', 'assertState failed: seed is 99'], ['bad-timeout', 'not reached within'], ['bad-crash', 'fixture app exploded'],
    ['bad-console', 'fixture console error'], ['bad-hang', 'ready not true'], ['bad-blank', 'single flat colour'], ['bad-missing', 'not visible'],
  ]) {
    await check(`e2e: ${name} fails with a useful message`, async () => {
      const r = await sh(['scripts/e2e.mjs', '--url', U, ...scen, '--out', `${OUT}/e2e`, name]);
      must(r.code === 1 && r.out.includes(expect), `expected exit 1 and "${expect}":\n${r.out}`);
      must(readFileSync(`${OUT}/e2e/${name}/log.txt`, 'utf8').length > 0, 'log.txt missing');
      readFileSync(`${OUT}/e2e/${name}/dom.html`, 'utf8');
    });
  }
} finally {
  await server.close();
}

table(['check', 'result'], results.map((r) => [r.name, r.ok ? c.green('pass') : c.red('FAIL')]));
for (const r of results.filter((x) => !x.ok)) console.log(c.red(`\n${r.name}:\n${r.msg}`));
const bad = results.filter((r) => !r.ok).length;
console.log(bad ? c.red(`\ntools:selftest: ${bad} failed`) : c.green(`\ntools:selftest: all ${results.length} passed`));
process.exit(bad ? 1 : 0);
