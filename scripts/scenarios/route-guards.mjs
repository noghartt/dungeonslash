// Route guards (play-astra bugs 5 and 8): a URL hash typed by the player is answered with the hash of the screen
// actually shown, and inside a run the shop is the peddler whatever building the link names.
import { roomFixture } from './run-lib/fixture.mjs';

export const description = 'typed hashes: refused / corrected ones are rewritten; in a merchant room every shop link is the peddler';
export const timeoutMs = 90000;

export async function run(t) {
  const hash = () => t.eval(() => window.location.hash);
  const type = async (h) => {
    await t.eval((value) => {
      window.location.hash = value;
    }, h);
    await t.sleep(120); // hashchange is asynchronous
    return hash();
  };
  const noErrors = async () => t.assert((await t.eval(() => window.__ds.errors.length)) === 0, 'no page errors');

  t.step('no game yet: game screens are refused and the URL says title');
  await t.goto('/?fresh=1&seed=5');
  await t.waitForScreen('title');
  t.assert((await type('#/village')) === '#/title', `refused hash rewritten, got ${await hash()}`);
  t.assert((await type('#/nowhere')) === '#/title', `unknown hash rewritten, got ${await hash()}`);
  t.assert((await t.screen()) === 'title', 'still on the title');

  t.step('village: a peddler link is the market; a dungeon screen is refused and the shown screen stays');
  await t.newGame({ seed: 5, origin: 'templar', name: 'Hash' });
  await t.waitForScreen('village');
  t.assert((await type('#/shop?building=peddler')) === '#/shop?building=market', `peddler link in the village, got ${await hash()}`);
  await t.waitForScreen('shop');
  t.assert((await t.eval(() => document.querySelector('.shop-screen')?.getAttribute('data-building'))) === 'market', 'the market counter is shown');
  t.assert((await type('#/battle')) === '#/shop?building=market', `refused hash keeps the shown screen, got ${await hash()}`);
  t.assert((await type('#/shop?building=chapel')) === '#/shop?building=chapel', 'a village shop link is followed');
  await t.screenshot('village-chapel');

  t.step('merchant room: every shop link is the peddler, never a village counter');
  const fixture = await roomFixture({ type: 'merchant', seed: 52, origin: 'gravedigger' });
  await t.loadState(fixture.state);
  await t.waitForScreen('room');
  for (const asked of ['#/shop?building=peddler', '#/shop?building=market', '#/shop?building=chapel']) {
    await t.eval(() => window.__ds.back());
    const shown = await type(asked);
    t.assert(shown === '#/shop?building=peddler', `${asked} in a merchant room → ${shown}`);
    t.assert(JSON.stringify(await t.eval(() => window.__ds.params())) === '{"building":"peddler"}', `params for ${asked}`);
  }
  t.assert((await type('#/stash')) === '#/shop?building=peddler', `no vault in a run, got ${await hash()}`);
  t.assert((await type('#/village')) === '#/shop?building=peddler', `no village in a run, got ${await hash()}`);
  await t.assertState('still in the merchant room, nothing changed', (s) => s.run?.room?.type === 'merchant' && s.run.status === 'room');
  await t.screenshot('merchant-shop-link');
  await noErrors();
}
