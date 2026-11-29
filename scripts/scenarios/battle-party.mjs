// A fight with a company (ADR 0030): the hirelings have plates down the left edge (the column is the formation,
// the hero's own slim row among them), take their own turns in the strip and the log, are hit and can die there —
// and at every pause the plates show exactly what the sim state says. The fight is the sim's own: a real run with
// three hirelings walked into its first combat room.
import { advanceUntil, assertUnscrolled, hudNumbers, simNumbers } from './battle-lib/fixture.mjs';
import { buildCompany } from './company-lib/fixture.mjs';

export const description = 'battle: a hero with three hirelings — company plates = the formation, their turns in the strip and the log, HUD = sim at every pause';
export const timeoutMs = 180000;

/** What the company column must show at rest, from a GameState. */
function simCompany(state) {
  const combat = state.run.room.combat;
  const side = combat.combatants.filter((c) => c.kind === 'hireling');
  return {
    allies: side.map((c) => [c.id, Math.max(0, c.hp), c.maxHp, Math.round(c.stress), c.alive ? c.rank : 0, c.alive]).sort(),
    line: combat.combatants.filter((c) => c.alive && (c.kind === 'hero' || c.kind === 'hireling')).sort((a, b) => a.rank - b.rank).map((c) => c.id).join(','),
    heroRank: combat.combatants.find((c) => c.kind === 'hero').rank,
  };
}

async function hudCompany(t) {
  return t.eval(() => {
    const plates = [...document.querySelectorAll('[data-testid^="battle-ally-"]')].filter((e) => e.dataset.testid !== 'battle-ally-hero');
    return {
      allies: plates.map((e) => [e.dataset.testid.slice('battle-ally-'.length), Number(e.dataset.hp), Number(e.dataset.max), Number(e.dataset.stress), e.dataset.alive === 'true' ? Number(e.dataset.rank) : 0, e.dataset.alive === 'true']).sort(),
      line: document.querySelector('[data-testid="battle-company"]')?.dataset.line ?? '',
      heroRank: Number(document.querySelector('[data-testid="battle-ally-hero"]')?.dataset.rank),
    };
  });
}

export async function run(t) {
  t.step('a fight with three hirelings (built with the real sim)');
  const { state, members } = await buildCompany({ at: 'fight' });
  await t.goto('/?fresh=1&seed=5');
  await t.loadState(state);
  await t.waitForScreen('battle');
  await t.waitForTestId('battle-hud');
  await t.waitForTestId('battle-company');
  await t.assertCanvasPainted('[data-testid="stage-canvas"]');
  for (const m of members) t.assert(await t.exists(`battle-ally-${m.id}`), `a plate for ${m.name} the ${m.classId}`);
  t.assert(await t.exists('battle-ally-hero'), "the hero's own row stands in the column");
  // the enemies still have their plates over their heads; no hireling got one there, and none stands on the stage
  const start = await t.state();
  for (const c of start.run.room.combat.combatants) {
    const plate = await t.exists(`battle-enemy-${c.id}`);
    t.assert(plate === (c.side === 'enemy'), `${c.name}: a plate over the head only for an enemy (${plate})`);
  }
  const cast = await t.eval(() => window.__dsBattle.actors().map((a) => a.id));
  for (const m of members) t.assert(!cast.includes(m.id), `${m.name} is not a billboard on the stage`);
  // the column is the formation: top to bottom = rank 1…
  const tops = await t.eval(() => [...document.querySelectorAll('[data-testid^="battle-ally-"]')].map((e) => ({ rank: Number(e.dataset.rank), top: e.getBoundingClientRect().top })).sort((a, b) => a.top - b.top).map((r) => r.rank));
  t.assert(JSON.stringify(tops) === JSON.stringify([1, 2, 3, 4]), `the column lists the line by rank: ${tops.join(',')}`);
  // the column stays inside the stage and clear of the top strip and the deck
  const box = await t.eval(() => {
    const scale = document.querySelector('[data-testid="battle-hud"]').getBoundingClientRect().width / 640;
    const origin = document.querySelector('[data-testid="battle-hud"]').getBoundingClientRect();
    return [...document.querySelectorAll('[data-testid^="battle-ally-"]')].map((e) => {
      const r = e.getBoundingClientRect();
      return { l: (r.left - origin.left) / scale, t: (r.top - origin.top) / scale, r: (r.right - origin.left) / scale, b: (r.bottom - origin.top) / scale };
    });
  });
  for (const b of box) t.assert(b.l >= 0 && b.t >= 17 && b.r <= 100 && b.b <= 285, `a company row sits in the left strip of the stage (${JSON.stringify(b)})`);
  // every hireling is in the turn strip sooner or later; the first chips already show the company
  const strip = await t.eval(() => [...document.querySelectorAll('[data-testid^="battle-turn-"]')].map((e) => e.dataset.combatant).filter(Boolean));
  t.assert(strip.some((id) => members.some((m) => m.id === id)), `the turn strip shows the company (${strip.join(',')})`);
  await t.eval(() => window.__ds.stage.advance(600));
  await t.screenshot('opening');

  t.step('a hireling acts: its plate is the one lit, the log tells it by name');
  await t.eval(() => window.__dsBattle.pauseAfter('skillUsed', 120));
  let acted = null;
  for (let guard = 0; guard < 60 && !acted; guard++) {
    await advanceUntil(t, (s) => s.paused || !s.active || !!s.outcome, { step: 120, label: 'a skill is shown' });
    const now = await t.eval(() => document.querySelector('[data-testid^="battle-ally-"][data-now="true"]')?.dataset.testid ?? null);
    if (now && now !== 'battle-ally-hero') acted = now.slice('battle-ally-'.length);
    else {
      await t.eval(() => window.__dsBattle.pauseAfter('skillUsed', 120));
      await t.click('battle-pause');
    }
  }
  t.assert(acted, 'a hireling took a turn');
  const who = members.find((m) => m.id === acted);
  await t.screenshot('a-hireling-acts');
  await t.click('battle-skip').catch(() => undefined);
  const log = await t.eval(() => [...document.querySelectorAll('[data-testid="battle-log"] .bt-log__line')].map((e) => e.textContent));
  t.log(`log: ${log.slice(-4).join(' | ')}`);
  await t.click('battle-pause');

  t.step('speed 4×: at every pause the company plates equal the sim');
  await t.click('battle-speed-4');
  let pauses = 0;
  let named = log.some((line) => members.some((m) => line.includes(m.name)));
  for (let guard = 0; guard < 200; guard++) {
    await t.eval(() => window.__ds.stage.advance(450));
    const s = await t.eval(() => window.__dsBattle.state());
    if ((await t.screen()) !== 'battle' || !s.active || s.outcome) break;
    await t.click('battle-pause');
    await t.click('battle-skip').catch(() => undefined);
    const paused = await t.eval(() => window.__dsBattle.state());
    if ((await t.screen()) !== 'battle' || paused.outcome) break;
    const now = await t.state();
    if (!now.run?.room?.combat) break;
    const want = simCompany(now);
    const hud = await hudCompany(t);
    t.assert(JSON.stringify(hud) === JSON.stringify(want), `pause ${pauses + 1} (turn ${paused.turn}): company ${JSON.stringify(hud)} = sim ${JSON.stringify(want)}`);
    // the rest of the HUD still tells the truth with a company on the field (the enemies' plates, the hero's bars)
    const all = simNumbers(now);
    const shown = await hudNumbers(t);
    all.others = all.others.filter(([id]) => !members.some((m) => m.id === id));
    t.assert(JSON.stringify(shown) === JSON.stringify(all), `pause ${pauses + 1}: HUD ${JSON.stringify(shown)} = sim ${JSON.stringify(all)}`);
    // the stored company is the fight's (sim/run mirrors it after every action): a save here would hold them as they are
    for (const m of now.party.members) {
      const c = now.run.room.combat.combatants.find((x) => x.id === m.id);
      const hp = Object.values(m.parts).reduce((sum, p) => sum + p.hp, 0);
      t.assert(c && hp === Math.max(0, c.hp) && m.stress === Math.round(c.stress), `${m.name}: the stored hireling (${hp} HP, stress ${m.stress}) is the one in the fight (${c?.hp}, ${c?.stress})`);
    }
    const lines = await t.eval(() => [...document.querySelectorAll('[data-testid="battle-log"] .bt-log__line')].map((e) => e.textContent));
    named = named || lines.some((line) => members.some((m) => line.includes(m.name)));
    if (pauses === 1) await t.screenshot('mid-fight');
    pauses += 1;
    await t.click('battle-pause');
  }
  t.log(`pauses checked: ${pauses}; first hireling to act: ${who?.name}`);
  t.assert(pauses >= 2, `the company was compared with the sim at ${pauses} pauses`);
  t.assert(named, 'the log named a hireling');
  await assertUnscrolled(t);

  t.step('the fight ends: the company is settled in the state');
  if (await t.eval(() => window.__dsBattle.state().paused)) await t.click('battle-pause');
  await advanceUntil(t, (s, screen) => screen !== 'battle' || !s?.active, { step: 400, label: 'the battle screen is left' });
  const end = await t.state();
  t.assert(!end.run?.room?.combat, 'the fight is gone from the state');
  if (end.run && end.run.status !== 'dead') {
    const fallen = end.run.fallen ?? [];
    t.assert(end.party.members.length + fallen.length === members.length, `everyone is either in the company or among the fallen (${end.party.members.length} + ${fallen.length})`);
    for (const m of end.party.members) t.assert(m.parts.torso.hp > 0 && m.parts.head.hp > 0, `${m.name} left the fight alive`);
  } else t.assert(Array.isArray(end.lastRun?.company) && end.lastRun.company.length === members.length, 'a dead hero: the summary tells what became of each hireling');
  await t.screenshot('after');
}
