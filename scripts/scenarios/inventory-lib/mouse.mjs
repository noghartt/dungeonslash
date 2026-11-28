// Mouse helpers for the inventory scenarios on top of the e2e driver (right click, double click, shift-drag,
// rotate while dragging). Selectors are data-testids only.
const sel = (testid) => `[data-testid="${testid}"]`;

export async function centre(t, testid) {
  const h = await t.waitForTestId(testid);
  await h.evaluate((e) => e.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  const b = await h.boundingBox();
  if (!b) t.fail(`${testid} has no box`);
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, box: b };
}

/** Point inside an element at fractions of its size (0..1). */
export async function pointIn(t, testid, fx = 0.5, fy = 0.5) {
  const { box } = await centre(t, testid);
  return { x: box.x + box.width * fx, y: box.y + box.height * fy };
}

export async function rightClick(t, testid) {
  t.log(`right click ${testid}`);
  const p = await centre(t, testid);
  await t.page.mouse.click(p.x, p.y, { button: 'right' });
  await t.sleep(60);
  await t.checkErrors();
}

export async function doubleClick(t, testid) {
  t.log(`double click ${testid}`);
  const p = await centre(t, testid);
  await t.page.mouse.click(p.x, p.y, { count: 2 });
  await t.sleep(80);
  await t.checkErrors();
}

/**
 * Drag with options: `shift` (split), `rotate` (press R mid-way), `from`/`to` may be test ids or {x,y}.
 * `fromAt` picks the grab point inside the source (fractions), default its centre.
 */
export async function dragItem(t, from, to, { shift = false, rotate = false, fromAt = [0.5, 0.5], toAt = [0.5, 0.5], steps = 10, holdShot } = {}) {
  t.log(`drag ${typeof from === 'string' ? from : JSON.stringify(from)} -> ${typeof to === 'string' ? to : JSON.stringify(to)}${shift ? ' (shift)' : ''}${rotate ? ' (rotate)' : ''}`);
  const a = typeof from === 'string' ? await pointIn(t, from, ...fromAt) : from;
  const m = t.page.mouse;
  const k = t.page.keyboard;
  if (shift) await k.down('Shift');
  await m.move(a.x, a.y);
  await m.down();
  await t.sleep(30);
  await m.move(a.x + 6, a.y + 6, { steps: 3 });
  if (shift) await k.up('Shift');
  if (rotate) {
    await k.press('r');
    await t.sleep(30);
  }
  const b = typeof to === 'string' ? await pointIn(t, to, ...toAt) : to;
  await m.move(b.x, b.y, { steps });
  await t.sleep(60);
  if (holdShot) await t.screenshot(holdShot);
  await m.up();
  await t.sleep(60);
  await t.checkErrors();
}

export const exists = async (t, testid) => (await t.page.$(sel(testid))) !== null;
