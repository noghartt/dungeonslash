// Title extras (ADR 0028): the pixel GitHub mark links to the source in a new tab; the version in the footer opens the
// Changelog (every version, newest first, the newest = the game's version), which scrolls and closes with Esc and with
// its close button; on a phone the same by taps.
import { phone, tap } from './touch-lib/touch.mjs';

export const description = 'title: GitHub link (href, new tab, label), Changelog modal lists every version newest first, scrolls, closes (Esc, x, tap on a phone)';
export const timeoutMs = 60000;

const changelogInfo = () => {
  const entries = [...document.querySelectorAll('[data-testid^="changelog-entry-"]')];
  const body = document.querySelector('[data-testid="changelog-list"]');
  const win = document.querySelector('[data-testid="changelog"]')?.getBoundingClientRect();
  return {
    versions: entries.map((e) => e.getAttribute('data-version')),
    bullets: entries.map((e) => e.querySelectorAll('li').length),
    scrollable: body ? body.scrollHeight > body.clientHeight : false,
    inside: win ? win.top >= 0 && win.left >= 0 && win.bottom <= innerHeight && win.right <= innerWidth : false,
  };
};

const newerFirst = (a, b) => {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
};

export async function run(t) {
  t.step('the GitHub link');
  await t.goto('/?fresh=1&seed=1');
  await t.waitForScreen('title');
  const link = await t.eval(() => {
    const a = document.querySelector('[data-testid="title-github"]');
    const r = a?.getBoundingClientRect();
    return a ? { tag: a.tagName, href: a.getAttribute('href'), target: a.getAttribute('target'), rel: a.getAttribute('rel'), label: a.getAttribute('aria-label'), canvas: !!a.querySelector('canvas'), w: r.width, h: r.height, inside: r.right <= innerWidth && r.bottom <= innerHeight } : null;
  });
  t.assert(link, 'there is a GitHub link');
  t.assert(link.tag === 'A' && link.href === 'https://github.com/noghartt/dungeonslash', `href: ${link.href}`);
  t.assert(link.target === '_blank' && /noopener/.test(link.rel) && /noreferrer/.test(link.rel), `new tab, no opener: ${link.target} ${link.rel}`);
  t.assert(link.label === 'Source on GitHub', `accessible label: ${link.label}`);
  t.assert(link.canvas, 'the mark is a pixel icon drawn in code');
  t.assert(link.inside, 'the link lies inside the window');
  await t.hover('title-github');
  await t.sleep(200);
  const tip = await t.eval(() => document.querySelector('.ds-tooltip-layer')?.textContent ?? '');
  t.assert(/Source on GitHub/.test(tip), `tooltip: "${tip}"`);
  await t.screenshot('title');

  t.step('the Changelog opens from the version in the footer');
  const foot = await t.text('title-changelog');
  const version = await t.eval(() => window.__ds.state && document.querySelector('[data-testid="title-changelog"]')?.textContent?.match(/v(\d+\.\d+\.\d+)/)?.[1]);
  t.assert(version, `the footer shows the version: "${foot}"`);
  await t.click('title-changelog');
  await t.waitForTestId('changelog');
  const info = await t.eval(changelogInfo);
  t.log(`changelog: ${info.versions.join(', ')}`);
  t.assert(info.versions.length >= 5, `every version is listed: ${info.versions}`);
  t.assert(info.versions[0] === version, `the newest entry is the game's version (${info.versions[0]} vs ${version})`);
  for (let i = 1; i < info.versions.length; i++) t.assert(newerFirst(info.versions[i - 1], info.versions[i]), `newest first: ${info.versions[i - 1]} before ${info.versions[i]}`);
  t.assert(info.bullets.every((n) => n > 0), `every version has bullets: ${info.bullets}`);
  t.assert(info.scrollable, 'the list scrolls inside the modal');
  t.assert(info.inside, 'the modal lies inside the window');
  await t.screenshot('changelog');
  await t.eval(() => {
    const b = document.querySelector('[data-testid="changelog-list"]');
    b.scrollTop = b.scrollHeight;
  });
  await t.screenshot('changelog-end');

  t.step('Esc closes it, and so does the close button');
  await t.press('Escape');
  t.assert(!(await t.exists('changelog')), 'Esc closed the changelog');
  t.assert((await t.screen()) === 'title', 'still on the title');
  await t.click('title-changelog');
  await t.waitForTestId('changelog');
  await t.click('changelog-close');
  t.assert(!(await t.exists('changelog')), 'the close button closed it');

  t.step('on a phone, by taps');
  await phone(t);
  await t.sleep(300);
  const phoneLink = await t.eval(() => {
    const r = document.querySelector('[data-testid="title-github"]').getBoundingClientRect();
    return { w: r.width, h: r.height, inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight };
  });
  t.assert(phoneLink.inside, `the link is on the phone's screen: ${JSON.stringify(phoneLink)}`);
  t.assert(phoneLink.w >= 28 && phoneLink.h >= 28, `a finger-sized link: ${phoneLink.w}×${phoneLink.h} CSS px`);
  await tap(t, 'title-changelog');
  await t.waitForTestId('changelog');
  const phoneInfo = await t.eval(changelogInfo);
  t.assert(phoneInfo.inside && phoneInfo.versions[0] === version, 'the changelog fits the phone');
  await t.screenshot('changelog-phone');
  await tap(t, 'changelog-close');
  t.assert(!(await t.exists('changelog')), 'a tap on the close button closed it');
  await t.screenshot('title-phone');
}
