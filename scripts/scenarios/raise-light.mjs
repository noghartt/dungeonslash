// The hero's `raise_light` clip (the lantern or torch lifted to look) is played where the game looks into the
// dark: on walking into a room at shadowy light or below, and as a fight begins there — and not in a well-lit
// room. Checked under both art sets through the scenes' own hooks (`__dsRoom.hands()`), with stills.
import { buildFight } from './battle-lib/fixture.mjs';
import { roomFixture } from './run-lib/fixture.mjs';

export const description = 'raise_light: the hero lifts their light on entering a dark room and as a fight begins in the dark (v2 and legacy)';
export const timeoutMs = 180000;

async function idle(t) {
  await t.waitFor(async () => (await t.eval(() => window.__ds.loading())) === null, { timeout: 40000, label: 'the loading screen is gone' });
}

/** The hands' clip every `step` ms of stage time for `total` ms, from now (the page's own clock runs on between calls). */
async function watch(t, total, step, shotAt, shot) {
  const seen = [];
  for (let ms = 0; ms < total; ms += step) {
    seen.push(await t.eval((d) => { window.__ds.stage.advance(d); return window.__dsRoom.hands(); }, step));
    if (shotAt !== undefined && ms >= shotAt && shot) {
      await t.screenshot(shot);
      shot = null;
    }
  }
  return seen;
}

export async function run(t) {
  // a hunter with a lantern in the off hand (the painted lantern of the pack has its own `raise_light` row)
  const lantern = ({ state, hero, sim }) => {
    hero.inventory.equipment.offHand = sim.items.createItem('lantern', { rng: sim.rng.seedRng(3), ids: state.ids });
  };
  const room = (seed, light) => roomFixture({ type: 'treasure', seed, origin: 'hunter', accept: (r) => r.detail.type === 'treasure' && !r.detail.mimic, before: lantern, edit: ({ state }) => void (state.run.light = light) });
  const bright = await room(5, 95);
  const dark = await room(9, 30);
  for (const art of ['v2', 'legacy']) {
    t.step(`${art}: a well-lit room`);
    await t.goto(`/?fresh=1&seed=5&art=${art}`);
    await t.loadState(bright.state);
    await t.waitForScreen('room');
    const lit = await watch(t, 600, 100);
    await idle(t);
    lit.push(...(await watch(t, 2400, 200)));
    t.assert(!lit.includes('raise_light'), `${art}: no light is raised in a radiant room: ${lit.join(',')}`);

    // the level's art is warm now: the next room is on screen at once, and the hero walks into it
    t.step(`${art}: walking into a dark room`);
    await t.loadState(dark.state);
    await t.waitForScreen('room');
    const seen = await watch(t, 4200, 150, 600, `${art}-room-light-raised`);
    t.log(`${art} dark room, the hands every 150 ms: ${seen.map((x) => (x === 'raise_light' ? 'R' : x ? 'x' : '.')).join('')}`);
    const up = seen.filter((x) => x === 'raise_light').length;
    t.assert(up >= 7, `${art}: the light is raised for over a second on entering a dark room: ${up} of ${seen.length} samples`);
    t.assert(seen[0] !== 'raise_light', `${art}: not before the hero has stepped in`);
    t.assert(seen[seen.length - 1] !== 'raise_light', `${art}: and it comes down again`);
    await t.screenshot(`${art}-room-light-lowered`);

    t.step(`${art}: a fight begins in the dark`);
    const fight = await buildFight({ seed: 41, origin: 'hunter', enemies: ['skeleton_soldier', 'ghoul'], context: { light: 8 }, edit: ({ state, hero, items, ctx }) => { state.run.light = 8; hero.inventory.equipment.offHand = items.createItem('lantern', ctx); } });
    await t.loadState(fight.state);
    await t.waitForScreen('battle');
    await t.click('battle-pause');
    await t.screenshot(`${art}-fight-begins-dark`);
  }
}
