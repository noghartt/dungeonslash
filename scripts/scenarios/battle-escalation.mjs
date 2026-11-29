// R5 "the dark loses patience": the HUD counts down to it, announces it once and then carries the bonus beside the
// turn counter, as sim/combat's escalation(state) says. When it starts and how steep it is are the sim's numbers
// (they differ by the kind of fight): nothing here assumes them.
import { advanceUntil, buildFight, simEscalation } from './battle-lib/fixture.mjs';

export const description = 'battle: the escalation tag (countdown, banner, bonus) follows the sim';
export const timeoutMs = 180000;

const tagOf = (t) =>
  t.eval(() => {
    const el = document.querySelector('[data-testid="battle-escalation"]');
    return el ? { ...el.dataset, text: el.textContent } : null;
  });

/** Stop at rest and compare the tag with the sim's own answer for the state shown. */
async function compare(t, label) {
  await t.click('battle-pause');
  await t.click('battle-skip').catch(() => undefined);
  const paused = await t.eval(() => window.__dsBattle.state());
  if ((await t.screen()) !== 'battle' || paused.outcome) return null;
  const want = await simEscalation(await t.state());
  const tag = await tagOf(t);
  const pct = Math.round(want.damageBonus * 100);
  if (want.active) {
    t.assert(tag?.state === 'active' && tag.text === `All blows +${pct}%` && Number(tag.bonus) === pct, `${label}: the tag says the sim's +${pct}%: ${JSON.stringify(tag)}`);
  } else {
    const left = want.startsAtTurn - want.heroTurn;
    if (left >= 1 && left <= 5) t.assert(tag?.state === 'soon' && Number(tag.left) === left, `${label}: the fuse shows the sim's ${left} turns: ${JSON.stringify(tag)}`);
    else t.assert(tag === null, `${label}: no tag ${left} turns before: ${JSON.stringify(tag)}`);
  }
  await t.click('battle-pause');
  return { want, tag };
}

export async function run(t) {
  t.step('a stalemate: a hero who cannot hurt an armoured elite much, and who is kept alive');
  await t.goto('/?fresh=1&seed=41');
  let fight = null;
  for (const enemies of [['grave_knight'], ['grave_knight', 'crypt_acolyte'], ['bone_warden']]) {
    const context = { roomType: enemies[0] === 'bone_warden' ? 'boss' : 'elite', canFlee: enemies[0] !== 'bone_warden' };
    const probe = await buildFight({ seed: 41, origin: 'templar', enemies, context, belt: { greater_blood_vial: 3 } });
    const starts = (await simEscalation(probe.state)).startsAtTurn;
    fight = await buildFight({
      seed: 41,
      origin: 'templar',
      enemies,
      context,
      belt: { greater_blood_vial: 3 },
      // long enough to see the fuse, the start and the bonus grow twice
      pick: (events) => events.filter((e) => e.type === 'turnStart' && e.actor === 'hero').length >= starts + 3,
    }).catch(() => null);
    if (fight) {
      t.log(`${enemies.join(' + ')}: the dark loses patience on the hero's turn ${starts}`);
      break;
    }
  }
  t.assert(!!fight, 'a fight that outlasts the dark\'s patience was found');
  t.log(`fight seed ${fight.fightSeed}: ${JSON.stringify(fight.final)}`);
  await t.loadState(fight.state);
  await t.waitForScreen('battle');
  await t.waitForTestId('battle-hud');
  await t.click('battle-speed-4');
  t.assert(!(await t.exists('battle-escalation')), 'no tag at the start');

  t.step('the countdown');
  await advanceUntil(t, async () => t.exists('battle-escalation'), { step: 200, label: 'the tag appears' });
  const soon = await tagOf(t);
  // a fuse of the hero's own turns, no number beside the counter of everybody's actions; the log says it in words
  t.assert(soon.state === 'soon' && soon.text === 'Patience' && Number(soon.left) === 5, `countdown: ${JSON.stringify(soon)}`);
  const pips = await t.eval(() => [document.querySelectorAll('[data-testid="battle-escalation"] .bt-esc__pip').length, document.querySelectorAll('[data-testid="battle-escalation"] .bt-esc__pip--left').length]);
  t.assert(pips[0] === 5 && pips[1] === 5, `five pips, five left: ${pips}`);
  const said = await t.eval(() => [...document.querySelectorAll('[data-testid="battle-log"] .bt-log__line')].map((e) => e.textContent).filter((x) => /grows restless/.test(x)));
  t.assert(said.length === 1 && /In 5 of your turns/.test(said[0]), `the log announces the countdown once: ${JSON.stringify(said)}`);
  await advanceUntil(t, async () => Number((await tagOf(t))?.left) <= 3, { step: 100, label: 'the fuse burns' });
  await compare(t, 'fuse');
  await t.hover('battle-escalation');
  await t.screenshot('countdown');

  t.step('it begins: banner once, then the bonus');
  let banner = null;
  for (let i = 0; i < 4000; i++) {
    await t.eval(() => window.__ds.stage.advance(100));
    const b = await t.eval(() => {
      const el = document.querySelector('[data-testid="battle-banner"]');
      return el ? { tone: el.dataset.tone, text: el.textContent } : null;
    });
    if (b?.tone === 'dark') {
      banner = b;
      break;
    }
    if ((await t.screen()) !== 'battle') break;
  }
  t.assert(banner && /loses patience/.test(banner.text), `the banner: ${JSON.stringify(banner)}`);
  await t.screenshot('begins');
  const first = await compare(t, 'first step');
  t.assert(first?.want.active && first.want.damageBonus > 0, `it runs: ${JSON.stringify(first?.want)}`);

  t.step('it grows with the hero\'s turns');
  await advanceUntil(t, async (s, screen) => screen !== 'battle' || Number((await tagOf(t))?.bonus) > Number(first.tag.bonus), { step: 100, label: 'the bonus grows' });
  const later = await compare(t, 'later');
  t.assert(later && later.want.damageBonus > first.want.damageBonus, `the bonus grew: ${first.tag.text} → ${later?.tag?.text}`);
  await t.hover('battle-escalation');
  await t.screenshot('later');
}
