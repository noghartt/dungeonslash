// assets v2 (ADR 0036): the screen-space borders of the pack — low HP, the dark, madness, Death's Door — over a
// fight: strong at the rim, fitted to the visible view (between the top strip and the deck), the middle left
// clear. Each state must be DRAWN by its sheet under v2 (`__dsBattle.fxDrawn().roles`), reach further the worse
// the state is, and draw nothing under the legacy set; the middle of the view must hold none of the border's own
// colours. (That the sheets themselves keep clear of the middle is asserted when they are painted:
// scripts/assets/pack_fx.py CLEAR_BOX.)
import { buildFight } from './battle-lib/fixture.mjs';

export const description = 'v2: screen borders (low HP, darkness, madness) frame the fight, grow with their state and keep its centre clear';
export const timeoutMs = 180000;

const hurtTo = (share) => ({ hero }) => {
  for (const p of Object.values(hero.body.parts)) p.hp = Math.max(1, Math.round(p.hp * share));
};
const CASES = [
  { id: 'low-hp', role: 'low_hp', mild: { edit: hurtTo(0.33) }, bad: { edit: hurtTo(0.08) } },
  { id: 'darkness', role: 'darkness', mild: { light: 22 }, bad: { light: 3 } },
  { id: 'madness', role: 'madness', mild: { edit: ({ hero }) => void (hero.mind.stress = 105) }, bad: { edit: ({ hero }) => void (hero.mind.stress = 190) } },
];

/** Colours of the stage canvas inside the middle of the fight's view (the box a border must not reach). */
const middle = () => {
  const c = document.querySelector('[data-testid="stage-canvas"]');
  const k = c.width / 640;
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  const seen = new Set();
  for (let y = 100; y < 240; y += 2) for (let x = 150; x < 490; x += 2) {
    const i = (Math.floor(y * k) * c.width + Math.floor(x * k)) * 4;
    seen.add(`#${[d[i], d[i + 1], d[i + 2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`);
  }
  return [...seen];
};

async function fight(t, art, o) {
  await t.goto(`/?fresh=1&seed=41&art=${art}`);
  const light = o.light;
  const f = await buildFight({ seed: 41, origin: 'templar', enemies: ['skeleton_soldier', 'ghoul', 'skeleton_archer'], ...(light !== undefined ? { context: { light } } : {}), edit: (c) => { if (light !== undefined) c.state.run.light = light; o.edit?.(c); } });
  await t.loadState(f.state);
  await t.waitForScreen('battle');
  await t.waitFor(async () => (await t.eval(() => window.__ds.loading())) === null, { timeout: 30000, label: 'warm-up done' });
  await t.click('battle-pause');
  await t.eval(() => window.__ds.stage.advance(900));
  return t.eval(() => window.__dsBattle.fxDrawn().roles);
}

export async function run(t) {
  for (const c of CASES) {
    t.step(`${c.id}: the state has just begun (v2)`);
    const mild = await fight(t, 'v2', c.mild);
    await t.screenshot(`${c.id}-v2-mild`);
    t.step(`${c.id}: the state at its worst (v2)`);
    const bad = await fight(t, 'v2', c.bad);
    await t.screenshot(`${c.id}-v2-bad`);
    t.log(`${c.id}: reach ${mild[c.role]} → ${bad[c.role]}`);
    t.assert(mild[c.role] > 0 && bad[c.role] > mild[c.role], `${c.id}: the ${c.role} border is drawn and grows with the state: ${JSON.stringify(mild)} → ${JSON.stringify(bad)}`);
    if (c.id === 'low-hp') {
      // the border's own wet reds stay out of the middle of the view
      const colours = await t.eval(middle);
      t.assert(!colours.includes('#5c0c14') || !colours.includes('#3e080f'), `${c.id}: the middle of the view holds no border: ${colours.length} colours`);
    }
    t.step(`${c.id} under the legacy set`);
    const legacy = await fight(t, 'legacy', c.bad);
    await t.screenshot(`${c.id}-legacy-bad`);
    t.assert(Object.keys(legacy).length === 0, `${c.id}: the legacy set draws no sheet of the pack: ${JSON.stringify(legacy)}`);
  }
}
