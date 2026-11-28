// R5 "the dark loses patience": the HUD counts down to it, announces it once and then carries the bonus beside the
// turn counter, as sim/combat's escalation(state) says.
import { advanceUntil, buildFight } from './battle-lib/fixture.mjs';

export const description = 'battle: the escalation tag (countdown, banner, bonus) follows the sim';
export const timeoutMs = 180000;

export async function run(t) {
  t.step('a stalemate: a hero who cannot hurt an armoured elite much, and who is kept alive');
  await t.goto('/?fresh=1&seed=41');
  let fight = null;
  for (const enemies of [['grave_knight'], ['grave_knight', 'crypt_acolyte'], ['bone_warden']]) {
    fight = await buildFight({
      seed: 41,
      origin: 'templar',
      enemies,
      context: { roomType: enemies[0] === 'bone_warden' ? 'boss' : 'elite', canFlee: enemies[0] !== 'bone_warden' },
      belt: { greater_blood_vial: 3 },
      pick: (events) => events.filter((e) => e.type === 'turnStart' && e.actor === 'hero').length >= 23,
    }).catch(() => null);
    if (fight) break;
  }
  t.assert(!!fight, 'a fight that lasts 23 hero turns was found');
  t.log(`fight seed ${fight.fightSeed}: ${JSON.stringify(fight.final)}`);
  await t.loadState(fight.state);
  await t.waitForScreen('battle');
  await t.waitForTestId('battle-hud');
  await t.click('battle-speed-4');
  t.assert(!(await t.exists('battle-escalation')), 'no tag at the start');

  t.step('the countdown');
  await advanceUntil(t, async () => t.exists('battle-escalation'), { step: 200, label: 'the tag appears' });
  const soon = await t.eval(() => ({ ...document.querySelector('[data-testid="battle-escalation"]').dataset, text: document.querySelector('[data-testid="battle-escalation"]').textContent }));
  t.assert(soon.state === 'soon' && /^in [123]$/.test(soon.text), `countdown: ${JSON.stringify(soon)}`);
  await t.hover('battle-escalation');
  await t.screenshot('countdown');

  t.step('it begins: banner once, then the bonus');
  let banner = null;
  for (let i = 0; i < 4000; i++) {
    await t.eval(() => window.__ds.stage.advance(100));
    const b = await t.eval(() => { const el = document.querySelector('[data-testid="battle-banner"]'); return el ? { tone: el.dataset.tone, text: el.textContent } : null; });
    if (b?.tone === 'dark') { banner = b; break; }
    if ((await t.screen()) !== 'battle') break;
  }
  t.assert(banner && /loses patience/.test(banner.text), `the banner: ${JSON.stringify(banner)}`);
  await t.screenshot('begins');
  const tag = await t.eval(() => ({ ...document.querySelector('[data-testid="battle-escalation"]').dataset, text: document.querySelector('[data-testid="battle-escalation"]').textContent }));
  t.assert(tag.state === 'active' && tag.text === '+10%' && tag.bonus === '10', `the tag: ${JSON.stringify(tag)}`);
  for (let i = 0; i < 600; i++) {
    await t.eval(() => window.__ds.stage.advance(100));
    const now = await t.eval(() => document.querySelector('[data-testid="battle-escalation"]')?.dataset.bonus);
    if (Number(now) >= 30 || (await t.screen()) !== 'battle') break;
  }
  await t.hover('battle-escalation');
  await t.screenshot('later');
  const later = await t.eval(() => document.querySelector('[data-testid="battle-escalation"]')?.textContent);
  t.assert(/^\+[2-9]0%$/.test(later ?? ''), `the bonus grew: ${later}`);
}
