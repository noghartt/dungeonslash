// Film clean masters, then let social-stills compose from the same frozen pixels in every aspect.
import { join } from 'node:path';
import { openPage, checkPage, shootCatalog, filmCard } from './trailer-kit.mjs';
import { stepFrames, shoot } from './capture.mjs';
import { richState } from './trailer-states.mjs';
import { FIGHTS } from './trailer-fights.mjs';
import { buildFight } from '../scenarios/battle-lib/fixture.mjs';
import { buildCompany } from '../scenarios/company-lib/fixture.mjs';
import { abbeyVillage, prepareForAbbey, roomFixture, fightOutcome } from '../scenarios/run-lib/fixture.mjs';

export async function scenes(browser, base, dir, work) {
  const take = async (page, id) => {
    await page.evaluate(() => {
      for (const a of document.getAnimations()) {
        a.pause();
        a.currentTime = 1000;
      }
    });
    await shoot(page, join(dir, `${id}.png`));
    console.log(`shot: ${id}`);
  };
  async function session(fn, query = '') {
    const { page, sink } = await openPage(browser, base, '/?fresh=1&seed=12' + query);
    try {
      await page.evaluate(() => document.fonts.ready);
      await fn(page);
      await checkPage(page, sink, 'stills');
    } finally {
      await page.close();
    }
  }
  const load = async (p, s) => {
    await p.evaluate((st) => window.__ds.loadState(st), s);
    await stepFrames(p, 2);
    for (let i = 0; await p.evaluate(() => !!window.__ds.loading()); i++) {
      if (i > 1800) throw Error('art warmup stalled');
      await stepFrames(p, 1);
    }
  };
  const nav = async (p, s, params) => {
    const actual = await p.evaluate((s, v) => window.__ds.navigate(s, v), s, params);
    if (actual !== s) throw Error(`expected ${s}, got ${actual}`);
    await stepFrames(p, 3);
  };
  const tid = (id) => `[data-testid="${id}"]`;
  const click = async (p, selector) => {
    await p.$eval(selector, (e) => e.click());
    await stepFrames(p, 3);
  };
  const until = async (p, selector, extra = 0) => {
    for (let frame = 0; frame < 7200; frame += 4) {
      if (await p.$eval('body', (e, q) => !!e.querySelector(q), selector)) {
        console.log(`${selector} at ${frame}+${extra}`);
        await stepFrames(p, extra);
        return;
      }
      await stepFrames(p, 4);
    }
    throw Error(`never saw ${selector}`);
  };
  // Enter the title on the virtual clock: its flickering sky must not inherit real boot time.
  await filmCard(browser, base, 'title-screen', [{ still: 'title', at: 47 }], { fps: 30, outDir: dir });
  await session(async (p) => {
    const rich = await richState();
    const vault = rich.village.stash.items,
      candle = vault.findIndex((i) => i.item.baseId === 'candelabra');
    rich.hero.inventory.equipment.backpack.contents.items.push({ ...vault.splice(candle, 1)[0], x: 2, y: 0 });
    await load(p, rich);
    await nav(p, 'stash');
    await take(p, 'inventory');
    await load(p, await abbeyVillage());
    await nav(p, 'tree');
    await take(p, 'passives');
    await load(p, rich);
    await nav(p, 'character', { tab: 'tactics' });
    await take(p, 'tactics');
    await nav(p, 'character', { tab: 'sheet' });
    for (const q of [tid('sheet-stat-dodge'), `[data-tip-level="0"] ${tid('term-stat_accuracy')}`]) {
      const point = await p.$eval(q, (e) => {
        const r = e.getBoundingClientRect();
        return [r.x + r.width / 2, r.y + r.height / 2];
      });
      await p.mouse.move(...point, { steps: 8 });
      await p.evaluate(() => window.__vt.presented());
      await stepFrames(p, 30);
      await p.evaluate(() => window.__vt.presented());
    }
    await until(p, tid('tooltip-1'));
    await take(p, 'glossary');
    await p.mouse.move(1, 1);
    await nav(p, 'character', { tab: 'codex' });
    await click(p, tid('codex-entry-stress'));
    await take(p, 'codex');
    await nav(p, 'shop', { building: 'market' });
    await click(p, tid('shop-tab-flea'));
    await click(p, tid('shop-flea-list'));
    await click(p, 'button.flea-pick__row');
    await click(p, tid('shop-flea-preset-120'));
    await take(p, 'flea-market');
    rich.hero.inventory.equipment.mainHand.wear = 65;
    rich.hero.inventory.equipment.chest.wear = 72;
    await load(p, rich);
    await nav(p, 'shop', { building: 'smithy' });
    await click(p, tid('shop-tab-services'));
    await take(p, 'repair');
    await load(p, await abbeyVillage());
    await nav(p, 'dungeon_select');
    await take(p, 'gate');
    await click(p, tid('dungeon_select-open-company'));
    await click(p, '[data-testid^="company-offer-"] [data-testid^="company-pick-"]');
    await take(p, 'hire');
    await load(p, (await buildCompany()).state);
    await nav(p, 'character', { tab: 'company' });
    await take(p, 'company');
    const map = await roomFixture({
      type: 'rest',
      dungeon: 'drowned_abbey',
      prepare: prepareForAbbey,
      minRow: 3,
      accept: (_, s) => s.run.map.nodes.some((n) => n.revealed && n.flooded),
    });
    const run = map.state.run;
    run.room = null;
    run.status = 'map';
    run.position = run.map.nodes.find((n) => n.next.includes(map.nodeId) && n.visited).id;
    await load(p, map.state);
    await p.hover('[data-testid^="map-node-"][data-flooded="true"]');
    await stepFrames(p, 20);
    await take(p, 'abbey-map');
  });
  for (const [id, key, frame] of [
    ['gore', 'ossuary', 777],
    ['deaths-door', 'dark', 536],
  ]) {
    const spec = FIGHTS[key];
    const fight = await buildFight(spec.fight);
    await session(async (p) => {
      await p.evaluate((st) => window.__ds.loadState(st), fight.state);
      await stepFrames(p, frame + 1);
      await take(p, id);
    }, `&new=1&origin=${spec.fight.origin}&${spec.boot}`);
  }
  for (const boss of [false, true]) {
    const dungeon = 'drowned_abbey';
    const fight = await buildFight({
      seed: 12,
      dungeon,
      prepare: prepareForAbbey,
      enemies: boss ? ['tidebound_abbess'] : ['drowned_monk', 'fishman', 'abyssal_priest'],
      context: { dungeon, light: 90, ...(boss ? { roomType: 'boss', canFlee: false } : {}) },
      pick: (ev) =>
        ev.some((e) =>
          boss ? e.type === 'phaseChange' : e.type === 'statusApplied' && e.status === 'drowning' && e.target === 'hero',
        ),
    });
    await session(async (p) => {
      await load(p, fight.state);
      await until(
        p,
        boss ? '[data-def="tidebound_abbess"][data-phase="0"]' : '[data-testid="battle-hero"] [data-status="drowning"]',
        boss ? 9 : 3,
      );
      await take(p, boss ? 'abbess' : 'drowning');
      // Keep the gameplay plate intact; for the cover use its painted canvas without HUD text.
      if (boss) {
        await stepFrames(p, 36);
        await p.$eval('[data-testid="battle-hud"]', (e) => (e.style.visibility = 'hidden'));
        await shoot(p, join(work, 'cover.png'));
      }
    }, '&new=1&origin=templar&dungeon=drowned_abbey');
  }
  await session(async (p) => {
    await load(p, (await buildCompany({ at: 'fight' })).state);
    await stepFrames(p, 152); // turn 3: a strike lands, with the formation visible on the left.
    await take(p, 'company-fight');
  }, '&new=1&dungeon=ossuary');
  await session(async (p) => {
    const fx = await roomFixture({
      type: 'elite',
      seed: 21,
      name: 'Ysolde',
      origin: 'hunter',
      minRow: 2,
      before: ({ state }) => {
        state.mode = 'permadeath';
        state.hero.body.parts.torso.hp = 2;
        state.hero.body.parts.head.hp = 1;
      },
      accept: (r, s, sim) => r.phase === 'combat' && fightOutcome(s, sim) === 'dead',
    });
    await load(p, fx.state);
    await p.evaluate(() => {
      // The Graveyard records a local calendar day. Use the release date rather than
      // the filming date; leave all explicit date construction and the sim clock alone.
      const WallDate = window.Date;
      window.Date = class extends WallDate {
        constructor(...args) {
          super(...(args.length ? args : [2026, 10, 29, 12]));
        }
      };
      window.__ds.save();
      for (let n = 0; n < 3000 && window.__ds.state().run.room?.phase === 'combat'; n++) window.__ds.game.advanceCombat();
      window.__ds.game.finishBattle();
      window.Date = WallDate;
    });
    await stepFrames(p, 150);
    await click(p, tid('death-bury'));
    await click(p, tid('title-graveyard'));
    await take(p, 'graveyard');
  }, '&new=1&dungeon=ossuary');
  await shootCatalog(browser, base, 'actors', [{ asset: 'actors/bestiary_rank4', scale: 2, still: 'bestiary' }], {
    outDir: work,
  });
}
