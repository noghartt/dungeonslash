// Film the negatives once without titles, then print the same edit in three different apertures.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { launchBrowser } from './browser.mjs';
import { resolveBase } from './server.mjs';
import { shoot, stepFrames } from './capture.mjs';
import { cardOverlay, checkPage, openPage, pad, renderShotAudio } from './trailer-kit.mjs';
import { negative } from './trailer-social-states.mjs';
import { dragItemId, PACK_HOLE } from './trailer-states.mjs';

// Beats of the Abbey's 56 bpm, triple-time organ. Entries are [negative, beats, title].
export const edits = {
  hook: [
    ['head', 1, 'Heads roll.'],
    ['arm', 1, 'Limbs fly.'],
    ['eel', 2, 'The Eel Horror waits.'],
    ['flood', 2, 'The Abbey floods.'],
    ['drown', 2, 'The dead drag you under.'],
    ['rules', 1.5, 'Write the rules.'],
    ['pack', 1.5, 'Pack the grid.'],
    ['sign', 1.5, 'Hire a company.'],
    ['march', 2.5, 'Watch them fight.'],
    ['abbess', 4, 'Deeper descents. New phases.'],
    ['end', 2.5, 'Play free in your browser.'],
  ],
  company: [
    ['march', 3, 'Four enter together.'],
    ['sign', 2, 'Sign at the Gate.'],
    ['line', 2, 'Set the marching order.'],
    ['allies', 2, 'They fight beside you.'],
    ['care', 3, 'Keep them alive.'],
    ['end', 2, 'Play free in your browser.'],
  ],
};
export const plans = Object.fromEntries(
  Object.entries(edits).map(([key, cut]) => {
    let beat = 0;
    const frame = () => Math.round((beat * 1800) / 56);
    return [
      key,
      cut.map(([id, b, caption]) => {
        const start = frame();
        beat += b;
        return { id, caption, start, frames: frame() - start };
      }),
    ];
  }),
);
const negs = [
  ...new Set(
    Object.values(edits)
      .flat()
      .map(([id]) => id),
  ),
];
const sel = (id) => `[data-testid="${id}"]`;
async function take(browser, base, id, frames, dir) {
  const { state, members } = await negative(id);
  const dungeon = state?.run?.dungeon;
  const { page, sink } = await openPage(
    browser,
    base,
    '/?fresh=1&tutorial=off&seed=12&new=1&origin=templar' + (dungeon ? '&dungeon=' + dungeon : ''),
    { audioSeconds: 190 },
  );
  const nav = (screen, tab) => page.evaluate((s, t) => window.__ds.navigate(s, t ? { tab: t } : undefined), screen, tab);
  const click = async (s) => {
    await page.click(s);
    await page.evaluate(() => window.__vt.presented());
  };
  const pos = async (s, fx = 0.5, fy = 0.5) =>
    page.$eval(
      s,
      (e, x, y) => {
        const r = e.getBoundingClientRect();
        return { x: r.left + x * r.width, y: r.top + y * r.height };
      },
      fx,
      fy,
    );
  let from, to, n;
  try {
    const shown = await page.evaluate((s) => window.__ds.loadState(s ?? { ...window.__ds.state(), hero: null, run: null }), state);
    for (let i = 0; i < 180 && (await page.$('[data-testid="loading"]')); i++) {
      await stepFrames(page, 2);
      await page.evaluate(() => window.__vt.presented());
    }
    if (id === 'end') await page.evaluate(cardOverlay, 'end');
    if (dungeon && id !== 'care') {
      if (shown !== 'battle') throw Error(`${id}: expected battle, got ${shown}`);
      const seek = { head: 759, arm: 198, march: 160, allies: 275, eel: 64, flood: 36 }[id];
      if (seek) await stepFrames(page, seek);
      else {
        const selector =
          id === 'abbess' ? '[data-def="tidebound_abbess"][data-phase="0"]' : '[data-testid="battle-hero"] [data-status="drowning"]';
        let f = 0;
        while (!(await page.$(selector)) && f < 4800) {
          await stepFrames(page, 6);
          f += 6;
        }
        if (f >= 4800) throw Error(`${id}: no event found`);
        console.log(`${id} cue at ${f}`);
      }
    } else if (id === 'pack') {
      await nav('stash');
      await stepFrames(page, 4);
      from = await pos(sel('inv-item-' + dragItemId(state)), 0.62, 0.62);
      to = await pos(sel(`backpack-cell-${PACK_HOLE.x + 1}-${PACK_HOLE.y + 1}`), 0.1, 0.7);
      await page.mouse.move(from.x, from.y);
    } else if (id === 'rules') {
      await nav('character', 'tactics');
      await stepFrames(page, 4);
      n = await page.$$eval('[data-rule-index]', (es) => es.length);
    } else if (['sign', 'line', 'care'].includes(id)) {
      if (id === 'sign') {
        await nav('dungeon_select');
        await stepFrames(page, 4);
        await click(sel('dungeon_select-open-company'));
      } else await nav('character', 'company');
      await stepFrames(page, 4);
      if (id === 'sign') {
        const offer = await page.$eval('[data-testid^="company-offer-"]', (e) => e.dataset.testid.slice(14));
        await click(sel('company-pick-' + offer));
      }
      if (id === 'care') await click(sel('company-pick-' + members[0].id));
    }
    const at = await page.evaluate(() => window.__vt.audioTime());
    for (let k = 0; k < frames; k++) {
      if (id === 'sign' && k === 20) await click(sel('company-hire'));
      if (id === 'line' && k === 24) {
        const arrow = await page.$eval(sel('company-down-hero'), (e) => (e.disabled ? 'up' : 'down'));
        await click(sel(`company-${arrow}-hero`));
      }
      if (id === 'care' && k === 37) await click(sel('company-treat-blood_vial'));
      if (id === 'pack') {
        if (k === 3) await page.mouse.down();
        if (k >= 4 && k <= 28) {
          const t = (k - 4) / 24;
          await page.mouse.move(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t);
        }
        if (k === 30) await page.mouse.up();
      }
      if (id === 'rules') {
        if (k === 3) await click(sel('tactics-add'));
        if (k === 12) await page.select(sel(`tactics-rule-${n}-cond-0-kind`), 'enemyAtRank');
        if (k === 21) await page.select(sel(`tactics-rule-${n}-action-value`), 'lunge');
        if (k === 33) await click(sel('tactics-save'));
      }
      await stepFrames(page, 1);
      await shoot(page, join(dir, pad(k) + '.png'));
      // A second negative of the exact same instant, before the DOM plates are laid over
      // the sprite. Used only for the field-note detail strip; the full view keeps the HUD.
      if (dungeon && id !== 'care') {
        const canvas = await page.$eval('[data-testid="stage-canvas"]', (el) => el.toDataURL('image/png'));
        writeFileSync(join(dir, `detail-${pad(k)}.png`), Buffer.from(canvas.split(',')[1], 'base64'));
      }
    }
    await checkPage(page, sink, id);
    const a = (await renderShotAudio(page, [{ id, at, len: frames / 30 }]))[id];
    writeFileSync(join(dir, 'sound.f32'), Buffer.from(a.data.buffer));
  } finally {
    await page.close();
  }
}
export async function runSocial(values) {
  const work = resolve(values.work ?? 'artifacts/social-work'),
    out = resolve(values.out === 'docs/media' ? 'artifacts/social/cuts' : values.out);
  mkdirSync(out, { recursive: true });
  const selected =
    values.shots === undefined
      ? negs
      : values.shots
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
  const base = await resolveBase(values.url, process.cwd());
  let browser;
  try {
    browser = await launchBrowser({ width: 1280, height: 720 });
    for (const id of selected) {
      if (!negs.includes(id)) throw Error(`Unknown social negative: ${id}`);
      const frames = Math.max(
        ...Object.values(plans)
          .flat()
          .filter((s) => s.id === id)
          .map((s) => s.frames),
        id === 'head' ? 76 : 0,
      );
      const dir = join(work, id);
      mkdirSync(dir, { recursive: true });
      console.log('Filming', id, frames);
      await take(browser, base, id, frames, dir);
    }
    if (!values['no-mux']) {
      const { printCuts } = await import('./trailer-social-print.mjs');
      await printCuts(browser, base, work, out);
    }
    return 0;
  } finally {
    await browser?.close();
    await base.close();
  }
}
