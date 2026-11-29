// The mini sim's `measureExpeditions` (same output shape as src/sim/run/expeditions.ts) for the sim:expeditions reporter tests.
import { botStep, createBot, newGame } from '../mini.mjs';

export function measureExpeditions({ seeds, scenario, seed0 = 1, policy = {}, onRun }) {
  const origins = ['templar', 'hunter', 'occultist', 'gravedigger'];
  const out = { scenario, n: 0, survived: 0, reachedBoss: 0, killedBoss: 0, reachedDepth2: 0, extractedFromDepth2: 0, healthyStandardDeaths: 0, deaths: 0, stuck: 0, deathCauses: {}, deathRooms: {}, meanRooms: 0, meanFights: 0, byOrigin: Object.fromEntries(origins.map((o) => [o, { n: 0, survived: 0, killedBoss: 0 }])) };
  for (let i = 0; i < seeds; i++) {
    const seed = seed0 + i, origin = origins[i % 4];
    const state = newGame({ seed, origin });
    const bot = createBot(seed, policy);
    let entered = false, steps = 0, reachedBoss = false, rooms = 0;
    while (steps++ < 4000) {
      const s = botStep(state, bot);
      if (s.ok && s.action === 'enterDungeon') entered = true;
      if (s.action === 'moveTo' && state.run?.room) { rooms++; if (state.run.room.type === 'boss') reachedBoss = true; }
      if (entered && !state.run) break;
    }
    const last = state.lastRun, o = out.byOrigin[origin];
    onRun?.({ seed, origin, outcome: last?.outcome === 'extracted' ? 'extracted' : last ? 'dead' : 'stuck', deathClass: last?.outcome === 'dead' ? 'boss' : undefined, reachedBoss, rooms });
    out.n++; o.n++;
    if (!last) out.stuck++;
    else if (last.outcome === 'extracted') { out.survived++; o.survived++; } else { out.deaths++; out.deathCauses.deathblow = (out.deathCauses.deathblow ?? 0) + 1; out.deathRooms.combat = (out.deathRooms.combat ?? 0) + 1; }
    if (reachedBoss) out.reachedBoss++;
    if ((last?.counters.bossesKilled ?? 0) > 0) { out.killedBoss++; o.killedBoss++; }
    out.meanRooms += rooms;
  }
  for (const k of ['survived', 'reachedBoss', 'killedBoss', 'reachedDepth2', 'extractedFromDepth2']) out[k] = Math.round((1000 * out[k]) / Math.max(1, out.n)) / 1000;
  out.meanRooms = Math.round((10 * out.meanRooms) / Math.max(1, out.n)) / 10;
  return out;
}
