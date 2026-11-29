// Permadeath (ADR 0028): a hunt chosen as Permadeath in the new-game modal carries a skull on the title and in the
// village; its hero dies (a doomed fight, run-lib fixture) and nobody comes: no Gravedigger, no bill, no Wake button.
// The save is erased the moment the death is committed (a reload on the death screen finds no hunt to continue), the
// hero goes into the Graveyard (its own storage key), viewable from the title. On a phone too.
import { fightOutcome, roomFixture } from './run-lib/fixture.mjs';

export const description = 'permadeath: chosen at New Hunt (skull on title + village), death ends the hunt (no fee, save erased at once, reload cannot resume), Graveyard on the title lists the fallen (desktop + phone)';
export const timeoutMs = 150000;

const weaken = ({ state }) => {
  state.mode = 'permadeath';
  state.hero.body.parts.torso.hp = 2;
  state.hero.body.parts.head.hp = 1;
};

async function doomed(name, seed) {
  return roomFixture({ type: 'elite', seed, origin: 'hunter', name, minRow: 2, before: weaken, accept: (room, st, sim) => room.phase === 'combat' && fightOutcome(st, sim) === 'dead' });
}

async function fightToDeath(t) {
  // the fight is driven through the debug hook; the save must be gone the moment the death is committed, before the
  // battle scene has even finished (no autosave, no page-hide save may keep the hunt)
  return t.eval(() => {
    // flush the debounced autosave first (a real hunt is long saved by the time it reaches a fight): the save being
    // erased below is THIS hunt's, not whatever the tab had saved before it
    if (!window.__ds.save() || !JSON.parse(localStorage.getItem('ds.save')).data.huntId) throw new Error('the hunt was not saved');
    for (let k = 0; k < 3000; k++) {
      const s = window.__ds.state();
      if (!s.run?.room || s.run.room.phase !== 'combat') break;
      window.__ds.game.advanceCombat();
    }
    const slot = JSON.parse(localStorage.getItem('ds.save') ?? 'null');
    // the slot is replaced by the hunt's tombstone `{ buried: huntId }`, not merely removed (ADR 0028)
    const saved = slot && typeof slot.buried === 'string' && slot.buried === window.__ds.state().huntId ? 'tombstone' : JSON.stringify(slot);
    window.__ds.game.finishBattle();
    return { saved, graves: JSON.parse(localStorage.getItem('ds.graveyard') ?? 'null') };
  });
}

export async function run(t) {
  t.step('New Hunt: the mode toggle explains both, defaults to Mortal, Permadeath picked');
  await t.goto('/?fresh=1&seed=21');
  t.assert(await t.eval(() => window.__ds.simReady()), 'sim/run must be implemented for this scenario');
  await t.eval(() => localStorage.removeItem('ds.graveyard'));
  await t.waitForScreen('title');
  t.assert(!(await t.exists('title-graveyard')), 'no Graveyard button while nobody has fallen');
  await t.click('title-new-game');
  await t.waitForTestId('newgame');
  t.assert((await t.eval(() => document.querySelector('[data-testid="newgame-mode-text"]')?.getAttribute('data-mode'))) === 'standard', 'Mortal by default');
  t.assert(/Gravedigger drags you home/.test(await t.text('newgame-mode-text')), 'Mortal is explained');
  await t.type('newgame-name', 'Ysolde');
  await t.click('newgame-mode-permadeath');
  t.assert(/dead stay dead/.test(await t.text('newgame-mode-text')), 'Permadeath is explained');
  await t.screenshot('newgame-permadeath');
  await t.click('newgame-begin');
  await t.waitForScreen('village');
  await t.assertState('a permadeath hunt', (s) => s.mode === 'permadeath' && s.hero?.name === 'Ysolde');
  t.assert(await t.exists('village-hero-permadeath'), 'the village shows the skull');
  await t.screenshot('village-skull');
  await t.eval(() => window.__ds.game.quitToTitle());
  await t.waitForScreen('title');
  t.assert((await t.eval(() => document.querySelector('[data-testid="title-save-info"]')?.getAttribute('data-mode'))) === 'permadeath', 'the title save line says Permadeath');
  t.assert(/Permadeath/.test(await t.text('title-save-info')), 'in words');
  await t.screenshot('title-save-permadeath');

  t.step('another tab buries this hunt: this tab leaves it and never saves it again');
  await t.click('title-continue');
  await t.waitForScreen('village');
  const huntId = (await t.state()).huntId;
  t.assert(typeof huntId === 'string' && huntId.length > 8, `the app gave the hunt an id: ${huntId}`);
  await t.eval((id) => {
    localStorage.setItem('ds.graveyard', JSON.stringify({ version: 1, fallen: [], buried: [id] }));
    localStorage.removeItem('ds.save');
    window.dispatchEvent(new StorageEvent('storage', { key: 'ds.graveyard' }));
  }, huntId);
  await t.waitForScreen('title');
  await t.assertState('the buried hunt is gone from this tab', (s) => s.hero === null);
  t.assert((await t.eval(() => window.__ds.save())) === false && (await t.eval(() => localStorage.getItem('ds.save'))) === null, 'nothing to save');
  await t.eval(() => localStorage.removeItem('ds.graveyard'));

  t.step('a standard hunt still has no skull');
  await t.newGame({ seed: 21, name: 'Mortal' });
  await t.waitForScreen('village');
  t.assert(!(await t.exists('village-hero-permadeath')), 'no skull on a standard hunt');

  t.step('the doomed fight: nobody comes');
  const fx = await doomed('Ysolde', 21);
  await t.loadState(fx.state);
  await t.waitForScreen('battle');
  const died = await fightToDeath(t);
  t.assert(died.saved === 'tombstone', `the save slot became the hunt's tombstone the moment the hero died: ${died.saved}`);
  t.assert(died.graves?.fallen?.[0]?.name === 'Ysolde', `the Graveyard keeps her: ${JSON.stringify(died.graves)}`);
  await t.waitForScreen('death');
  await t.waitForTestId('death-permadeath');
  const dead = await t.state();
  t.assert(dead.run.status === 'dead' && dead.lastRun.permadeath === true, 'a permadeath death');
  t.assert(!dead.lastRun.deathFee && !(dead.village.debt ?? 0), 'no bill, no debt');
  t.assert(!(await t.exists('death-fee')) && !(await t.exists('death-return')) && !(await t.exists('death-pouch')), 'no receipt, no pouch, no Wake in Gravenhold');
  t.assert(/dead stay dead/i.test(await t.text('death-epitaph')), 'the epitaph says so');
  const entry = died.graves.fallen[0];
  t.assert(entry.origin === 'hunter' && entry.dungeon === 'ossuary' && entry.depth === dead.run.depth && entry.level === dead.hero.level && entry.cause === dead.lastRun.cause && /^\d{4}-\d{2}-\d{2}$/.test(entry.date), `the entry: ${JSON.stringify(entry)}`);
  await t.sleep(4500); // the slow reveal
  await t.screenshot('death-permadeath');
  await t.sleep(400);
  t.assert(await t.eval(() => typeof JSON.parse(localStorage.getItem('ds.save') ?? '{}').buried === 'string'), 'still only the tombstone after the autosave delay');

  t.step('Rest in the dark: back to the title, nothing to continue');
  await t.click('death-bury');
  await t.waitForScreen('title');
  await t.assertState('the session forgot the hunt', (s) => s.hero === null && s.run === null);
  t.assert(await t.eval(() => document.querySelector('[data-testid="title-continue"]')?.disabled === true), 'Continue is disabled');
  t.assert(!(await t.exists('title-save-info')), 'no save line');
  t.assert(/\(1\)/.test(await t.text('title-graveyard')), 'the Graveyard holds one');

  t.step('a reload on the death screen cannot resurrect the hunt');
  const fx2 = await doomed('Aldric', 40);
  await t.loadState(fx2.state);
  await t.waitForScreen('battle');
  const died2 = await fightToDeath(t);
  t.assert(died2.saved === 'tombstone', `a tombstone at once again: ${died2.saved}`);
  await t.waitForScreen('death');
  await t.goto('/');
  await t.waitForScreen('title');
  await t.assertState('nothing was loaded', (s) => s.hero === null);
  t.assert((await t.eval(() => localStorage.getItem('ds.save.corrupt'))) === null, 'the tombstone slot is read as empty, never quarantined as a corrupt save');
  t.assert(await t.eval(() => document.querySelector('[data-testid="title-continue"]')?.disabled === true), 'no Continue after the reload');
  await t.click('title-graveyard');
  await t.waitForTestId('graveyard');
  const names = await t.eval(() => [...document.querySelectorAll('[data-testid^="graveyard-entry-"]')].map((e) => e.getAttribute('data-name')));
  t.assert(JSON.stringify(names) === JSON.stringify(['Aldric', 'Ysolde']), `the Fallen, newest first: ${names}`);
  t.assert(/Ossuary/.test(await t.text('graveyard-entry-0')), 'where she fell');
  await t.screenshot('graveyard');
  await t.press('Escape');
  t.assert(!(await t.exists('graveyard')), 'Esc closes the Graveyard');

  t.step('on a phone');
  await t.setDevice('iphone-landscape');
  await t.sleep(300);
  await t.tap('title-graveyard');
  await t.waitForTestId('graveyard');
  await t.screenshot('graveyard-phone');
  await t.tap('graveyard-close');
  const fx3 = await doomed('Maud', 60);
  await t.loadState(fx3.state);
  await t.waitForScreen('battle');
  await fightToDeath(t);
  await t.waitForScreen('death');
  await t.sleep(4500);
  await t.screenshot('death-permadeath-phone');
  const box = await t.eval(() => {
    const r = document.querySelector('[data-testid="death-bury"]').getBoundingClientRect();
    return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: innerWidth, h: innerHeight };
  });
  t.assert(box.l >= 0 && box.t >= 0 && box.r <= box.w && box.b <= box.h, `the button is on the phone's screen: ${JSON.stringify(box)}`);
  await t.tap('death-bury');
  await t.waitForScreen('title');
  t.assert(/\(3\)/.test(await t.text('title-graveyard')), 'three fallen');
}
