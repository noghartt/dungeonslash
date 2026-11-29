// A stub standard gamepad for e2e scenarios (ADR 0033). The page's `navigator.getGamepads()` returns one pad
// whose buttons and axes the scenario sets; `gamepadconnected` wakes the game's poller. Presses are held for a few
// animation frames, so the poller (one read per frame) sees them, then released.
//
//   import { connectPad, press, padGoto, focused } from './pad-lib/pad.mjs';
//   await connectPad(t);
//   await press(t, 'down');            // a, b, x, y, lb, rb, lt, rt, select, start, ls, rs, up, down, left, right
//   await padGoto(t, 'title-new-game'); // walk the focus there with the D-pad (fails if it cannot)
//   await press(t, 'a');
//   await hold(t, 'ls'); …; await release(t, 'ls');   // hold actions

export const BUTTONS = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, select: 8, start: 9, ls: 10, rs: 11, up: 12, down: 13, left: 14, right: 15, home: 16 };

/** Install the stub pad in the page and announce it. */
export async function connectPad(t) {
  await t.eval(() => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
    const pad = { id: 'DungeonSlash stub (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: 0, buttons, axes: [0, 0, 0, 0], vibrationActuator: null };
    window.__dsPad = pad;
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad, null, null, null] });
    const ev = new Event('gamepadconnected');
    Object.defineProperty(ev, 'gamepad', { value: pad });
    window.dispatchEvent(ev);
  });
  // the poller reads the pad once (buttons held on arrival are not presses) before presses count
  await t.sleep(120);
}

/** Press and release a button (or tilt a stick: `{ axis: 0, value: -1 }`). */
export async function press(t, button, { times = 1, hold = 70, gap = 70 } = {}) {
  for (let i = 0; i < times; i++) {
    await t.eval(
      (b, index) => {
        const pad = window.__dsPad;
        if (typeof b === 'object') pad.axes[b.axis] = b.value;
        else pad.buttons[index] = { pressed: true, touched: true, value: 1 };
        pad.timestamp += 1;
      },
      button,
      typeof button === 'string' ? BUTTONS[button] : -1,
    );
    await t.sleep(hold);
    await t.eval(
      (b, index) => {
        const pad = window.__dsPad;
        if (typeof b === 'object') pad.axes[b.axis] = 0;
        else pad.buttons[index] = { pressed: false, touched: false, value: 0 };
        pad.timestamp += 1;
      },
      button,
      typeof button === 'string' ? BUTTONS[button] : -1,
    );
    await t.sleep(gap);
  }
}

/** Hold a button down (until `release`): hold actions (compare) and held directions (repeats). */
export async function hold(t, button) {
  await t.eval((index) => {
    window.__dsPad.buttons[index] = { pressed: true, touched: true, value: 1 };
    window.__dsPad.timestamp += 1;
  }, BUTTONS[button]);
  await t.sleep(70);
}

/** Let a held button go. */
export async function release(t, button) {
  await t.eval((index) => {
    window.__dsPad.buttons[index] = { pressed: false, touched: false, value: 0 };
    window.__dsPad.timestamp += 1;
  }, BUTTONS[button]);
  await t.sleep(70);
}

/** The focused element: its test id (or a cell's), its view rectangle, whether the focus ring is on it. */
export async function focused(t) {
  return t.eval(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return null;
    const r = el.getBoundingClientRect();
    return { testid: el.getAttribute('data-testid') ?? '', tag: el.tagName, x: r.left + r.width / 2, y: r.top + r.height / 2, ring: !!document.querySelector('[data-testid="focus-ring"]') };
  });
}

/** Walk the focus to an element with the D-pad: each step presses the direction that most closes the distance. */
export async function padGoto(t, testid, { max = 30 } = {}) {
  for (let i = 0; i < max; i++) {
    const f = await focused(t);
    if (f?.testid === testid) return f;
    const target = await t.eval((id) => {
      const el = document.querySelector(`[data-testid="${id}"]`);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }, testid);
    t.assert(target, `${testid} is on the screen`);
    if (!f) {
      await press(t, 'down');
      continue;
    }
    const dx = target.x - f.x;
    const dy = target.y - f.y;
    const h = dx > 0 ? 'right' : 'left';
    const v = dy > 0 ? 'down' : 'up';
    const [first, second] = Math.abs(dx) > Math.abs(dy) ? [h, v] : [v, h];
    await press(t, first);
    // nothing that way (a wide element straddles the line): try the other axis
    if ((await focused(t))?.testid === f.testid && (first === h ? dy : dx) !== 0) await press(t, second);
  }
  const f = await focused(t);
  t.assert(f?.testid === testid, `the pad reached ${testid} (focus on ${f?.testid ?? 'nothing'})`);
  return f;
}
