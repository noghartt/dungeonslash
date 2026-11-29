// A "player" that drives the REAL UI by test ids only (clicks, the battle scene at 4× with `stage.advance`), choosing from the
// game state like a cautious human would. Used by the `playthrough` scenario; not a scenario itself (sub-folder: skipped by the runner).
import { advanceUntil, hudNumbers, simNumbers } from '../battle-lib/fixture.mjs';
import { dragItem } from '../inventory-lib/mouse.mjs';

const totalHp = (s) => Object.values(s.hero.body.parts).reduce((a, p) => a + p.hp, 0);
export const carried = (s, baseId) => {
  let n = 0;
  const visit = (it) => { if (it.baseId === baseId) n += it.stack; for (const p of it.contents?.items ?? []) visit(p.item); };
  for (const p of s.hero.inventory.pockets.items) visit(p.item);
  for (const it of Object.values(s.hero.inventory.equipment)) if (it) for (const p of it.contents?.items ?? []) visit(p.item);
  return n;
};
/** Units owned in the village: carried plus the Vault (a purchase that does not fit the bags goes to the stash). */
export const owned = (s, baseId) => {
  let n = carried(s, baseId);
  const visit = (it) => { if (it.baseId === baseId) n += it.stack; for (const p of it.contents?.items ?? []) visit(p.item); };
  for (const p of s.village.stash.items) visit(p.item);
  return n;
};
/** Hero HP as a fraction of its maximum, read from the HUD the player sees (falls back to 1). */
export async function hpFraction(t) {
  return t.eval(() => { const h = document.querySelector('[data-testid="hud-hero"]'); return h ? Number(h.dataset.hp) / Math.max(1, Number(h.dataset.max)) : 1; });
}

/** The run HUD must say what the state says (HP, stress, light, carried gold). */
export async function checkRunHud(t, s, where) {
  if (!(await t.exists('hud-hero'))) return false;
  const hud = await t.eval(() => ({
    hp: Number(document.querySelector('[data-testid="hud-hero"]')?.dataset.hp),
    stress: Number(document.querySelector('[data-testid="hud-hero"]')?.dataset.stress),
    light: Number(document.querySelector('[data-testid="hud-light"]')?.dataset.light),
    gold: Number(document.querySelector('[data-testid="hud-gold"]')?.dataset.gold),
  }));
  const want = { hp: totalHp(s), stress: s.hero.mind.stress, light: Math.round(s.run.light), gold: carried(s, 'gold_coins') };
  const bad = Object.entries(want).filter(([k, v]) => Math.abs(hud[k] - v) > 1).map(([k, v]) => `${k}: HUD ${hud[k]} vs state ${v}`);
  t.assert(bad.length === 0, `${where}: the run HUD disagrees with the state (${bad.join('; ')})`);
  return true;
}

const PREFER = ['fight', 'open', 'search', 'inspect', 'rest', 'vigil', 'pray', 'take', 'descend', 'ladder', 'climb'];
const AVOID = new Set(['desecrate', 'offer_blood', 'force', 'smash']);

function pickChoice(room) {
  const ok = (room.prompt?.choices ?? []).filter((c) => c.enabled);
  for (const id of PREFER) { const c = ok.find((x) => x.id === id); if (c) return c; }
  return ok.find((c) => !AVOID.has(c.id) && c.id !== 'leave') ?? null;
}

function pickMove(s, moves, hurt) {
  const byId = new Map(s.run.map.nodes.map((n) => [n.id, n]));
  const weight = (n) => (hurt ? { rest: 6, exit: 6, event: 1, curio: 1, treasure: 1, shrine: 1, merchant: 1, combat: 0.3, trap: 0.2, elite: 0.05, boss: 0.5 } : { elite: 0.3, trap: 0.5, rest: 0.8 })[n.type] ?? 1;
  return [...moves].sort((a, b) => weight(byId.get(b)) - weight(byId.get(a)))[0];
}

/**
 * Play the current expedition to its end through the UI. `opts`: label, maxActions, shots (screenshot budget), battleChecks (HUD =
 * sim at this many pauses of the first fights), descend (take the ladder after a boss when healthy). Returns a summary.
 */
export async function playRun(t, opts = {}) {
  const sum = { rooms: 0, fights: 0, roomTypes: {}, reachedBoss: false, killedBoss: false, outcome: null, depth: 1, hudChecks: 0, battleChecks: 0, shots: 0, actions: 0 };
  const taken = new Set();
  // one screenshot per kind of moment (map, battle, loot, aftermath, extraction, death), within an overall budget
  const settle = async (ms = 2200) => { await t.eval(() => window.__ds.stage.advance(1800)); await t.sleep(ms); }; // canvas fades follow the stage clock, DOM banners real time // let banners and fades finish before looking
  const shot = async (name) => { if (!taken.has(name) && sum.shots < (opts.shots ?? 8)) { taken.add(name); sum.shots++; await t.screenshot(`${opts.label ?? 'run'}-${name}`); } };
  let sameFor = 0, last = '';
  for (let n = 0; n < (opts.maxActions ?? 400); n++) {
    sum.actions = n;
    const phase = await t.phase();
    if (phase === 'village') break;
    const s = await t.state();
    const sig = `${phase}|${s.run?.position}|${s.run?.room?.phase}|${s.run?.room?.log?.length}|${totalHp(s)}`;
    sameFor = sig === last ? sameFor + 1 : 0;
    last = sig;
    t.assert(sameFor < 25, `the player is stuck in phase "${phase}" (${sig})`);
    if (s.run) { sum.depth = Math.max(sum.depth, s.run.depth); if (s.run.counters.bossesKilled > 0) sum.killedBoss = true; }
    switch (phase) {
      case 'map': {
        if (await checkRunHud(t, s, 'map')) sum.hudChecks++;
        const run = s.run;
        const nodes = run.map.nodes;
        const moves = run.position === null ? nodes.filter((x) => x.row === 0).map((x) => x.id) : nodes.find((x) => x.id === run.position).next;
        const hp = await hpFraction(t);
        // a human rings the bell when badly hurt and a bell is carried
        if (hp < 0.3 && carried(s, 'return_bell') > 0 && (await t.exists('map-return-bell'))) {
          const enabled = await t.eval(() => document.querySelector('[data-testid="map-return-bell-wrap"]')?.dataset.enabled === 'true');
          if (enabled) { await t.click('map-return-bell'); await t.click('return-bell-ring'); await t.waitFor((st) => st.run?.status === 'extracted', { label: 'the bell rang' }); break; }
        }
        const id = pickMove(s, moves, hp < 0.55);
        sum.roomTypes[nodes.find((x) => x.id === id).type] = (sum.roomTypes[nodes.find((x) => x.id === id).type] ?? 0) + 1;
        if (n === 0 || sum.rooms === 0) await shot('map');
        await t.click(`map-move-${id}`);
        await t.waitFor((st) => st.run?.position === id || !st.run || ['dead', 'extracted'].includes(st.run.status), { label: `walked into ${id}`, timeout: 8000 });
        sum.rooms++;
        break;
      }
      case 'room': {
        const room = s.run.room;
        if (await checkRunHud(t, s, `room ${room.type}`)) sum.hudChecks++;
        if (room.type === 'boss') sum.reachedBoss = sum.reachedBoss || s.run.depth === 1;
        const key = (st) => JSON.stringify([st.run?.status, st.run?.room?.phase, st.run?.room?.prompt?.choices?.map((c) => c.id + c.enabled), st.run?.room?.log?.length, st.run?.room?.loot?.items?.length]);
        const before = key(s);
        if (room.phase === 'loot') {
          await shot('loot');
          if (room.loot?.items?.length && (await t.exists('loot-take-all'))) await t.click('loot-take-all');
          await t.sleep(120);
          if (await t.eval(() => document.querySelector('[data-testid="room-leave"]')?.disabled === false)) { await t.click('room-leave'); }
        } else if (room.phase === 'prompt') {
          const c = pickChoice(room);
          if (c) { await t.click(`room-choice-${c.id}`); }
          else if (await t.eval(() => document.querySelector('[data-testid="room-leave"]')?.disabled === false)) await t.click('room-leave');
          else t.fail(`room ${room.type} (${room.nodeId}): no enabled choice and Move on is disabled`);
        } else if (room.phase === 'done') {
          await t.click('room-leave');
        }
        await t.waitFor((st) => key(st) !== before || !st.run || ['dead', 'extracted'].includes(st.run?.status), { label: `the ${room.type} room reacted`, timeout: 8000 }).catch(async () => { await t.sleep(300); });
        break;
      }
      case 'battle': {
        await t.waitForTestId('battle-hud');
        sum.fights++;
        if (await t.exists('battle-speed-4')) await t.click('battle-speed-4');
        if (sum.fights === 1) await shot('battle');
        let pauses = 0;
        const wantChecks = opts.battleChecks ?? 2;
        for (let guard = 0; guard < 400; guard++) {
          await t.eval(() => window.__ds.stage.advance(450));
          const b = await t.eval(() => window.__dsBattle?.state() ?? null);
          if ((await t.screen()) !== 'battle' || !b?.active || b.outcome) break;
          if (sum.battleChecks < wantChecks && guard % 3 === 2) {
            await t.click('battle-pause');
            await t.click('battle-skip').catch(() => undefined);
            const paused = await t.eval(() => window.__dsBattle.state());
            if ((await t.screen()) !== 'battle' || paused.outcome) break;
            const st = await t.state();
            if (st.run?.room?.combat) {
              const hud = await hudNumbers(t), want = simNumbers(st);
              t.assert(JSON.stringify(hud) === JSON.stringify(want), `fight ${sum.fights}, turn ${paused.turn}: battle HUD ${JSON.stringify(hud)} ≠ sim ${JSON.stringify(want)}`);
              sum.battleChecks++; pauses++;
            }
            await t.click('battle-pause');
          }
        }
        // a fight that ended while we held it paused (the outcome banner shows) must be released to move on
        if ((await t.screen()) === 'battle' && (await t.eval(() => window.__dsBattle?.state()?.paused))) await t.click('battle-pause');
        await advanceUntil(t, (b, screen) => screen !== 'battle' || !b?.active, { step: 400, max: 240000, label: `fight ${sum.fights} over` });
        break;
      }
      case 'aftermath': {
        sum.killedBoss = true;
        await settle();
        await shot('aftermath');
        const hp = await hpFraction(t);
        if (opts.descend && hp > 0.7 && s.run.depth < 2) { await t.click('aftermath-descend'); await t.waitFor((st) => st.run?.depth === 2, { label: 'descended' }); }
        else { await t.click('aftermath-return'); await t.waitForScreen('extraction'); }
        break;
      }
      case 'extraction': sum.outcome = 'extracted'; await settle(); await shot('extraction'); await t.click('extraction-return'); break;
      case 'death': sum.outcome = 'dead'; await settle(5400); await shot('death'); await t.click('death-return'); break; // the death screen reveals itself over ~4.8 s of CSS animation
      default: t.fail(`unexpected phase "${phase}" during the expedition`);
    }
  }
  t.assert((await t.phase()) === 'village', `the expedition ended (phase ${await t.phase()}) within ${opts.maxActions ?? 400} actions`);
  const end = await t.state();
  sum.outcome ??= end.lastRun?.outcome ?? 'unknown';
  sum.depth = Math.max(sum.depth, end.lastRun?.depth ?? 1);
  return sum;
}

/** Buy units of `wants` ({baseId: count}) at the Market through the shop UI; returns what was bought. */
export async function shop(t, building, wants) {
  await t.click(`village-building-${building}`);
  await t.waitForScreen('shop');
  await t.waitForTestId('shop-list');
  const bought = {};
  for (const [baseId, count] of Object.entries(wants)) {
    for (let i = 0; i < count; i++) {
      const s = await t.state();
      const offer = s.village.shops[building]?.offers.find((o) => o.item.baseId === baseId && o.price <= s.village.gold);
      if (!offer) break;
      const before = owned(s, baseId), gold = s.village.gold;
      await t.click(`shop-buy-${offer.item.id}`);
      await t.waitFor((st) => st.village.gold < gold && owned(st, baseId) === before + 1, { label: `bought one ${baseId}` });
      bought[baseId] = (bought[baseId] ?? 0) + 1;
    }
  }
  await t.screenshot(`shop-${building}`);
  await t.click('shop-back');
  await t.waitForScreen('village');
  return bought;
}

/** Sell carried valuables at the Market by dragging them onto the counter; returns the gold gained. */
export async function sellValuables(t) {
  const VALUABLES = new Set(['ruby', 'sapphire', 'onyx', 'silver_chalice', 'candelabra', 'ancient_coin', 'bone_reliquary', 'saint_finger_bone', 'vial_of_ichor', 'oil_painting']);
  const s0 = await t.state();
  const goldBefore = s0.village.gold;
  const grab = [];
  const visit = (it) => { if (VALUABLES.has(it.baseId)) grab.push(it); for (const p of it.contents?.items ?? []) visit(p.item); };
  for (const p of s0.hero.inventory.pockets.items) visit(p.item);
  for (const it of Object.values(s0.hero.inventory.equipment)) if (it?.contents) for (const p of it.contents.items) visit(p.item);
  if (!grab.length) return 0;
  await t.click('village-building-market');
  await t.waitForScreen('shop');
  let sold = 0;
  for (const it of grab.slice(0, 3)) {
    const present = await t.exists(`inv-item-${it.id}`);
    if (!present) continue;
    const gold = (await t.state()).village.gold;
    await dragItem(t, `inv-item-${it.id}`, 'shop-sell');
    await t.waitFor((st) => st.village.gold > gold, { label: `sold ${it.baseId}` });
    sold++;
  }
  await t.screenshot('sold');
  await t.click('shop-back');
  await t.waitForScreen('village');
  const gained = (await t.state()).village.gold - goldBefore;
  t.log(`sold ${sold} valuables for ${gained} gold`);
  return gained;
}

/** Pay for the first enabled service of a building (vigil, wound care…); returns the gold paid. */
export async function treat(t, building) {
  const gold = (await t.state()).village.gold;
  await t.click(`village-building-${building}`);
  await t.waitForScreen('shop');
  const idx = await t.eval(() => { const b = [...document.querySelectorAll('[data-testid^="shop-service-"]')].find((e) => !/-row-/.test(e.dataset.testid) && !e.disabled); return b ? b.dataset.testid : null; });
  let paid = 0;
  if (idx) {
    await t.click(idx);
    await t.waitFor((st) => st.village.gold < gold, { label: `${building} service paid` });
    paid = gold - (await t.state()).village.gold;
  }
  await t.screenshot(`treat-${building}`);
  await t.click('shop-back');
  await t.waitForScreen('village');
  return paid;
}
