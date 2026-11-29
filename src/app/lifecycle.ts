/**
 * The page's life on a phone (ADR 0027): hidden pages save and fall silent, visible ones sound again, and every
 * gesture the browser accepts for audio is offered to the engine until it really runs.
 *
 *  - SAVE on `visibilitychange → hidden`, `pagehide` and `freeze`: a phone that is locked or an app that is switched
 *    away often never fires `pagehide` / `unload` at all before the tab is discarded.
 *  - AUDIO sleeps while the page is hidden (Android keeps playing a background tab, iOS interrupts it and may not
 *    give it back) and wakes on `visibilitychange → visible` / `pageshow`.
 *  - UNLOCK: browsers only start an AudioContext inside a user gesture, and they disagree which events count —
 *    a mouse `pointerdown` and `keydown` on desktop; `pointerup`, `touchend` and `click` (not the touch's
 *    `pointerdown`) on Android Chrome and iOS Safari. The listeners stay for the whole session and are idempotent:
 *    while the context runs they do nothing; a context left suspended or 'interrupted' (iOS after a call, or when a
 *    resume without a gesture was refused) is tried again on the next one.
 *
 * The stage holds its own loop while the page is hidden (src/render/stage.ts); a battle is driven by that loop, so
 * a fight never runs unseen.
 */
import type { AudioPort } from './audio-port';

/** The events that may carry the user activation an AudioContext needs, across desktop, Android and iOS. */
export const UNLOCK_EVENTS = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const;

type Listener = (event: Event) => void;
interface Target {
  addEventListener(type: string, listener: Listener, options?: boolean | AddEventListenerOptions): void;
  removeEventListener(type: string, listener: Listener, options?: boolean | EventListenerOptions): void;
}

export interface LifecycleDeps {
  win: Target;
  doc: Target & { readonly visibilityState: string };
  /** Write the save now. */
  save: () => unknown;
  audio: Pick<AudioPort, 'init' | 'state' | 'suspend' | 'resume'>;
}

/** Install the listeners; returns the function that removes them. */
export function installLifecycle({ win, doc, save, audio }: LifecycleDeps): () => void {
  const off: (() => void)[] = [];
  const on = (target: Target, type: string, listener: Listener, capture = false): void => {
    target.addEventListener(type, listener, capture);
    off.push(() => target.removeEventListener(type, listener, capture));
  };

  const hide = (): void => {
    save();
    audio.suspend?.();
  };
  const show = (): void => {
    audio.resume?.();
  };
  on(doc, 'visibilitychange', () => (doc.visibilityState === 'hidden' ? hide() : show()));
  on(win, 'pagehide', hide);
  on(win, 'pageshow', () => {
    if (doc.visibilityState !== 'hidden') show();
  });
  // Page Lifecycle (Chrome): a frozen tab may be discarded without another event
  on(doc, 'freeze', () => void save());

  const unlock = (): void => {
    // 'none': not created yet; 'suspended' / 'interrupted': created or put to sleep outside an accepted gesture
    if (doc.visibilityState !== 'hidden' && audio.state?.() !== 'running') void audio.init();
  };
  for (const type of UNLOCK_EVENTS) on(win, type, unlock, true);

  return () => {
    for (const stop of off.splice(0)) stop();
  };
}
