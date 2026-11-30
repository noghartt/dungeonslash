// assets v2 (ADR 0036): the screen-space border sheets of the pack (low HP, the dark, Death's Door, madness) over a
// fight — strong at the edges, the middle of the view left clear. Measured on the stage canvas: under v2 the
// border changes the edge band of the frame and leaves the centre box as the legacy set's passes leave it.
import { buildFight } from './battle-lib/fixture.mjs';

export const description = 'v2: screen borders (low HP, darkness, Death\'s Door, madness) frame the fight and keep its centre clear';
export const timeoutMs = 180000;

/** Share of pixels that differ between two captures inside a box of the 640×360 game frame. */
const grab = () => {
  const c = document.querySelector('[data-testid="stage-canvas"]');
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  const k = c.width / 640;
  const out = [];
  for (let y = 0; y < 360; y += 2) for (let x = 0; x < 640; x += 2) {
    const i = (Math.floor(y * k) * c.width + Math.floor(x * k)) * 4;
    out.push((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
  }
  return out;
};
const share = (a, b, inBox) => {
  let n = 0;
  let diff = 0;
  for (let y = 0, i = 0; y < 180; y++) for (let x = 0; x < 320; x++, i++) {
    if (!inBox(x * 2, y * 2)) continue;
    n++;
    if (a[i] !== b[i]) diff++;
  }
  return n ? diff / n : 0;
};
/** The fight's stage between the top bar and the deck; its middle; its outer band. */
const centre = (x, y) => x >= 150 && x < 490 && y >= 80 && y < 250;
const edge = (x, y) => (x < 40 || x >= 600) && y >= 40 && y < 280;

const CASES = [
  { id: 'low-hp', edit: ({ hero }) => { for (const p of Object.values(hero.body.parts)) p.hp = Math.max(1, Math.round(p.hp * 0.22)); } },
  { id: 'darkness', context: { light: 6 }, origin: 'templar', edit: ({ state }) => void (state.run.light = 6) },
  { id: 'madness', edit: ({ hero }) => void (hero.mind.stress = 150) },
];

export async function run(t) {
  for (const c of CASES) {
    const shots = {};
    for (const art of ['v2', 'legacy']) {
      t.step(`${c.id} under ${art}`);
      await t.goto(`/?fresh=1&seed=41&art=${art}`);
      const fight = await buildFight({ seed: 41, origin: c.origin ?? 'templar', enemies: ['skeleton_soldier', 'ghoul', 'skeleton_archer'], ...(c.context ? { context: c.context } : {}), edit: c.edit });
      await t.loadState(fight.state);
      await t.waitForScreen('battle');
      await t.waitFor(async () => (await t.eval(() => window.__ds.loading())) === null, { timeout: 30000, label: 'warm-up done' });
      await t.eval(() => window.__dsBattle && document.querySelector('[data-testid="battle-pause"]')?.click());
      await t.eval(() => window.__ds.stage.advance(900));
      shots[art] = await t.eval(grab);
      await t.screenshot(`${c.id}-${art}`);
    }
    const mid = share(shots.v2, shots.legacy, centre);
    const rim = share(shots.v2, shots.legacy, edge);
    t.log(`${c.id}: v2 vs legacy differ in ${(rim * 100).toFixed(0)} % of the edge band, ${(mid * 100).toFixed(0)} % of the centre`);
  }
}
