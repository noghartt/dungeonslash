import { describe, expect, it } from 'vitest';
import { UNLOCK_EVENTS, installLifecycle } from './lifecycle';

/** A window / document that only knows events (the node environment has EventTarget and Event). */
function page() {
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const log: string[] = [];
  let context = 'none';
  const audio = {
    init: () => {
      log.push('init');
      // a browser that accepts the gesture starts the context
      context = 'running';
    },
    state: () => context,
    suspend: () => {
      log.push('suspend');
      if (context === 'running') context = 'suspended';
    },
    resume: () => {
      log.push('resume');
      if (context === 'suspended') context = 'running';
    },
  };
  const uninstall = installLifecycle({ win, doc, save: () => log.push('save'), audio });
  const hide = (): void => {
    doc.visibilityState = 'hidden';
    doc.dispatchEvent(new Event('visibilitychange'));
  };
  const show = (): void => {
    doc.visibilityState = 'visible';
    doc.dispatchEvent(new Event('visibilitychange'));
  };
  return { win, doc, log, audio, uninstall, hide, show, setContext: (s: string) => (context = s), take: () => log.splice(0) };
}

describe('installLifecycle', () => {
  it('saves and silences when the page is hidden, sounds again when it is back', () => {
    const p = page();
    p.hide();
    expect(p.take()).toEqual(['save', 'suspend']);
    p.show();
    expect(p.take()).toEqual(['resume']);
    // a phone that is locked may fire pagehide instead (or as well): saved again, harmlessly
    p.win.dispatchEvent(new Event('pagehide'));
    expect(p.take()).toEqual(['save', 'suspend']);
    p.win.dispatchEvent(new Event('pageshow'));
    expect(p.take()).toEqual(['resume']);
    // a frozen tab may be discarded without another word
    p.doc.dispatchEvent(new Event('freeze'));
    expect(p.take()).toEqual(['save']);
    // pageshow of a page still hidden (prerender, a background tab restored) does not wake the audio
    p.doc.visibilityState = 'hidden';
    p.win.dispatchEvent(new Event('pageshow'));
    expect(p.take()).toEqual([]);
  });

  it('offers every gesture to the audio engine until its context runs, then leaves it alone', () => {
    for (const type of UNLOCK_EVENTS) {
      const p = page();
      p.win.dispatchEvent(new Event(type));
      expect(p.take(), type).toEqual(['init']);
      // running: further gestures cost nothing
      for (const again of UNLOCK_EVENTS) p.win.dispatchEvent(new Event(again));
      expect(p.take(), type).toEqual([]);
    }
    expect(UNLOCK_EVENTS).toEqual(expect.arrayContaining(['touchend', 'click', 'pointerup', 'keydown', 'pointerdown']));
  });

  it('tries again when the browser refused the first gesture (a touch pointerdown) or interrupted the context (iOS)', () => {
    const p = page();
    // the browser does not count this event as a user activation: the context is created but stays suspended
    p.audio.init = () => {
      p.log.push('init');
      p.setContext('suspended');
    };
    p.win.dispatchEvent(new Event('pointerdown'));
    expect(p.take()).toEqual(['init']);
    // the same touch ends: this one counts
    p.audio.init = () => {
      p.log.push('init');
      p.setContext('running');
    };
    p.win.dispatchEvent(new Event('touchend'));
    expect(p.take()).toEqual(['init']);
    p.win.dispatchEvent(new Event('click'));
    expect(p.take()).toEqual([]);
    // a phone call: iOS leaves the context 'interrupted'; the next tap brings it back
    p.setContext('interrupted');
    p.win.dispatchEvent(new Event('touchend'));
    expect(p.take()).toEqual(['init']);
  });

  it('removes its listeners', () => {
    const p = page();
    p.uninstall();
    p.hide();
    p.win.dispatchEvent(new Event('pagehide'));
    p.win.dispatchEvent(new Event('click'));
    expect(p.take()).toEqual([]);
  });
});
