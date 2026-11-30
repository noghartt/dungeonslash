// assets v2 (ADR 0036): limb loss on a painted actor. A rank whose sheet has a body-part mask (`r1.parts.png`)
// loses a severed part for real — the engine cuts it out of the cel and paints the stump — at every gore setting.
// Measured on the stage canvas: the box where the sword arm of the nearest skeleton soldier hangs holds far fewer
// figure pixels once the arm is severed.
import { buildFight } from './battle-lib/fixture.mjs';

export const description = 'v2: a severed limb is cut out of the painted actor (body-part masks), under every gore setting';
export const timeoutMs = 180000;

async function stage(t, { art, sever, gore }) {
  await t.goto(`/?fresh=1&seed=53&art=${art}`);
  // the gore setting, as the player sets it (it is saved with the settings and read at boot)
  await t.newGame({ seed: 53 });
  await t.navigate('settings');
  await t.waitForScreen('settings');
  await t.click(`settings-gore-${gore}`);
  t.assert((await t.eval(() => window.__ds.settings().gore)) === gore, `the gore setting is ${gore}`);
  const f = await buildFight({ seed: 53, origin: 'templar', enemies: ['skeleton_soldier', 'skeleton_soldier', 'skeleton_soldier'] });
  // the hero's shield (seen from behind, it fills the lower left of the view) would cover the measured boxes
  f.state.hero.inventory.equipment.offHand = null;
  const foes = f.state.run.room.combat.combatants.filter((c) => c.kind === 'enemy');
  sever.forEach((parts, i) => {
    for (const id of parts) {
      const p = foes[i].parts.find((x) => x.id === id);
      p.condition = 'severed';
      p.hp = 0;
    }
  });
  await t.loadState(f.state);
  await t.waitForScreen('battle');
  await t.waitFor(async () => (await t.eval(() => window.__ds.loading())) === null, { timeout: 30000, label: 'warm-up done' });
  // still the fight while every soldier stands at rest (the measured boxes are where a STANDING soldier's arms are)
  const resting = () => window.__dsBattle.actors().every((a) => a.pose === 'idle');
  for (let tries = 0; ; tries++) {
    await t.click('battle-pause');
    await t.eval(() => window.__ds.stage.advance(60));
    if (await t.eval(resting)) break;
    t.assert(tries < 40, 'the soldiers come to rest');
    await t.click('battle-pause');
    await t.sleep(250);
  }
}

/** Pixels of the stage canvas that are not near-black inside a box of the 640×360 frame (the figure against the dark hall). */
const lit = (box) => {
  const c = document.querySelector('[data-testid="stage-canvas"]');
  const k = c.width / 640;
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let n = 0;
  for (let y = box.y; y < box.y + box.h; y++) for (let x = box.x; x < box.x + box.w; x++) {
    const i = (Math.floor(y * k) * c.width + Math.floor(x * k)) * 4;
    if (d[i] + d[i + 1] + d[i + 2] > 150) n++;
  }
  return n;
};

/** Where the rank-1 soldier's sword arm hangs (the viewer's left of the figure) and where its shield is. */
const SWORD = { x: 78, y: 96, w: 44, h: 96 };
const SHIELD = { x: 196, y: 150, w: 50, h: 70 };

export async function run(t) {
  t.step('whole soldiers (v2)');
  await stage(t, { art: 'v2', sever: [], gore: 'full' });
  const art = await t.eval(() => window.__ds.art());
  t.assert(art.problems.length === 0, `the pack has no problems: ${art.problems.join('; ')}`);
  const whole = { sword: await t.eval(lit, SWORD), shield: await t.eval(lit, SHIELD) };
  await t.screenshot('v2-whole');
  t.assert(whole.sword > 250 && whole.shield > 800, `the whole soldier holds a sword and a shield: ${JSON.stringify(whole)}`);

  for (const gore of ['full', 'reduced', 'off']) {
    t.step(`sword arm of the first, shield arm of the second, a leg of the third severed (v2, gore ${gore})`);
    await stage(t, { art: 'v2', sever: [['armR'], ['armL'], ['legL']], gore });
    const cut = { sword: await t.eval(lit, SWORD), shield: await t.eval(lit, SHIELD) };
    await t.screenshot(`v2-severed-gore-${gore}`);
    t.assert(cut.sword < whole.sword * 0.45, `gore ${gore}: the sword arm is gone from the first soldier: ${cut.sword} lit pixels against ${whole.sword}`);
    t.assert(cut.shield > whole.shield * 0.8, `gore ${gore}: its shield arm is still there: ${cut.shield} against ${whole.shield}`);
  }

  t.step('the same wounds under the legacy set (its own limb loss)');
  await stage(t, { art: 'legacy', sever: [['armR'], ['armL'], ['legL']], gore: 'full' });
  await t.screenshot('legacy-severed');
}
