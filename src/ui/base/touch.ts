/**
 * Touch input for the whole UI (ADR 0027 "Touch input"). The mouse path stays exactly what it was; every helper here
 * acts only when the pointer that pressed is a finger.
 *
 * * **Which pointer?** `e.pointerType === 'touch'` is the signal, per event. Events without one (click, focus,
 *   contextmenu on older engines) fall back to the type of the last `pointerdown` anywhere (`lastPointerType`),
 *   tracked by one capture listener installed when this module loads in a browser. `coarsePointer()` is only a
 *   layout hint (`matchMedia('(pointer: coarse)')`); `<html data-input="touch|mouse">` mirrors the last pointer
 *   for CSS.
 * * **Long press** (`LongPress`, pure and unit-tested; `pressGesture` / `useLongPress` on top): ≈ 500 ms without
 *   moving more than ≈ 8 CSS px and without lifting the finger. When it fires, the click the lift would produce is
 *   swallowed (`suppressNextClick`) and the browser's own long-press menu is refused (`contextmenu` is prevented for
 *   touch; the CSS sets `-webkit-touch-callout: none`). It is the touch spelling of a right click.
 * * **Tap**: a press that lifts before the long press fires and did not move: `pressGesture`'s `onTap`.
 * * **Tap assist** (bigger hit areas without changing any look): a finger's tap that lands on nothing live (no
 *   button, field, item, drop target, chart…) clicks the nearest small control within `ASSIST_RADIUS` view px —
 *   the nearest one wins, so an enlarged area never takes a tap from a real control or from another enlarged one.
 *   A control hidden behind something (a modal's backdrop) is never a candidate.
 */
import { signal } from '@preact/signals';
import { useRef } from 'preact/hooks';

export const LONG_PRESS_MS = 500;
/** Movement (CSS px) that turns a press into a drag / pan and cancels the long press. */
export const TOUCH_SLOP = 8;

// --- which pointer -----------------------------------------------------------------------------------------------

let lastType = 'mouse';
let lastDownAt = -Infinity;
let installed = false;

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : 0);

/** 'touch' once a finger pressed last, else 'mouse' (reactive: key hints, Shift-only tooltip extras). */
export const inputKind = signal<'touch' | 'mouse'>('mouse');

/** The pointer type of the last press anywhere ('mouse' before any). */
export function lastPointerType(): string {
  return lastType;
}

/** Was this event made by a finger? Events without a pointer type ask the last press. */
export function isTouch(e?: { pointerType?: string } | null): boolean {
  const t = e && typeof e.pointerType === 'string' && e.pointerType !== '' ? e.pointerType : lastType;
  return t === 'touch';
}

/** The last press was a finger, less than `ms` ago (focus, click and contextmenu that follow a tap). */
export function recentTouch(ms = 1000): boolean {
  return lastType === 'touch' && now() - lastDownAt < ms;
}

/** Layout hint: the primary pointer is coarse (a phone or a tablet). */
export function coarsePointer(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
}

/** Record a press (called by the capture listener; exposed for tests and synthetic input). */
export function notePress(pointerType: string, at = now()): void {
  lastType = pointerType || 'mouse';
  lastDownAt = at;
  const kind = lastType === 'touch' ? 'touch' : 'mouse';
  if (inputKind.peek() !== kind) inputKind.value = kind;
  if (typeof document !== 'undefined') document.documentElement.dataset['input'] = lastType === 'touch' ? 'touch' : 'mouse';
}

/** Install the global listeners once (pointer type tracking, no browser long-press menu on touch). */
export function installTouchInput(win: Window = window): void {
  if (installed) return;
  installed = true;
  win.addEventListener('pointerdown', (e) => notePress(e.pointerType), true);
  // Android Chrome turns a long press into `contextmenu`: the long-press recogniser answers it instead, and the
  // browser's own menu (copy image…) never shows. Text fields keep theirs.
  win.addEventListener(
    'contextmenu',
    (e) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (isTouch(e as MouseEvent & { pointerType?: string })) e.preventDefault();
    },
    true,
  );
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  installTouchInput(window);
  installTapAssist(window);
}

// --- tap assist ------------------------------------------------------------------------------------------------

/** How far (view px) from a small control a finger's tap still counts as on it: a 13 px button gets ≈ 25 px. */
export const ASSIST_RADIUS = 6;
/** Controls that may be reached by a near miss. */
const ASSIST_TARGETS = '.ds-btn:not(:disabled), .inv-menu__entry, .bt-slot:not(:disabled), .ds-tab, .map-move, .ds-village-notice, [data-touch-target]';
/** A press on one of these is the press of something live: the assist leaves it alone. */
const LIVE = 'button, a[href], input, select, textarea, label, [role="button"], [role="tab"], [data-drop], .inv-item, .ds-tree, .ds-modal, .inv-menu-veil, .inv-window, [data-drag-ui], .ds-village__hotspot';

/** Distance from a point to a rectangle (0 inside). */
export function rectDistance(x: number, y: number, r: { left: number; top: number; right: number; bottom: number }): number {
  const dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
  const dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
  return Math.hypot(dx, dy);
}

/** The nearest candidate within `radius` of a point (`rects` in the same space), or -1. Pure. */
export function nearestWithin(x: number, y: number, rects: readonly { left: number; top: number; right: number; bottom: number }[], radius: number): number {
  let best = -1;
  let bestD = Infinity;
  rects.forEach((r, i) => {
    const d = rectDistance(x, y, r);
    if (d <= radius && d < bestD) {
      best = i;
      bestD = d;
    }
  });
  return best;
}

function installTapAssist(win: Window): void {
  let press: { id: number; x: number; y: number; at: number; live: boolean } | null = null;
  win.addEventListener(
    'pointerdown',
    (e) => {
      if (e.pointerType !== 'touch' || !e.isPrimary) {
        press = null;
        return;
      }
      const t = e.target instanceof Element ? e.target : null;
      press = { id: e.pointerId, x: e.clientX, y: e.clientY, at: now(), live: !t || !t.closest('.ds-stage__ui') || !!t.closest(LIVE) };
    },
    true,
  );
  win.addEventListener(
    'pointerup',
    (e) => {
      const p = press;
      press = null;
      if (!p || p.live || e.pointerId !== p.id) return;
      if (now() - p.at > LONG_PRESS_MS || Math.hypot(e.clientX - p.x, e.clientY - p.y) > TOUCH_SLOP) return;
      const root = document.querySelector('.ds-stage__ui');
      if (!root) return;
      const scale = root.getBoundingClientRect().width / 640 || 1;
      const els = [...root.querySelectorAll<HTMLElement>(ASSIST_TARGETS)];
      const rects = els.map((el) => el.getBoundingClientRect());
      const i = nearestWithin(e.clientX, e.clientY, rects, ASSIST_RADIUS * scale);
      const el = els[i];
      const r = rects[i];
      if (!el || !r || r.width === 0) return;
      // only what the player can actually see there (not a button behind a modal or a window)
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!top || !(el === top || el.contains(top))) return;
      el.click();
    },
    true,
  );
  win.addEventListener('pointercancel', () => (press = null), true);
}

// --- the long-press recogniser (pure) ---------------------------------------------------------------------------

export interface LongPressConfig {
  delay?: number;
  slop?: number;
  /** Injected timers (tests). */
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export type PressEnd = 'tap' | 'hold' | 'moved' | 'cancelled';

/**
 * One press: `start` arms a timer; `move` beyond the slop cancels it; `end` says what the press was. `onHold` runs
 * when the timer fires (the press is then a hold whatever happens next).
 */
export class LongPress {
  private readonly delay: number;
  private readonly slop: number;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;
  private timer: unknown = null;
  private x0 = 0;
  private y0 = 0;
  private state: 'idle' | 'pressing' | 'held' | 'moved' | 'cancelled' = 'idle';

  constructor(
    private readonly onHold: (x: number, y: number) => void,
    cfg: LongPressConfig = {},
  ) {
    this.delay = cfg.delay ?? LONG_PRESS_MS;
    this.slop = cfg.slop ?? TOUCH_SLOP;
    this.setTimer = cfg.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = cfg.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  }

  get fired(): boolean {
    return this.state === 'held';
  }

  get active(): boolean {
    return this.state === 'pressing';
  }

  start(x: number, y: number): void {
    this.stop();
    this.x0 = x;
    this.y0 = y;
    this.state = 'pressing';
    this.timer = this.setTimer(() => {
      this.timer = null;
      if (this.state !== 'pressing') return;
      this.state = 'held';
      this.onHold(this.x0, this.y0);
    }, this.delay);
  }

  /** Returns false once the press has moved too far to be a hold or a tap. */
  move(x: number, y: number): boolean {
    if (this.state === 'moved') return false;
    if (this.state !== 'pressing') return this.state === 'held';
    if (Math.hypot(x - this.x0, y - this.y0) > this.slop) {
      this.stop();
      this.state = 'moved';
      return false;
    }
    return true;
  }

  end(): PressEnd {
    const s = this.state;
    this.stop();
    this.state = 'idle';
    if (s === 'held') return 'hold';
    if (s === 'pressing') return 'tap';
    if (s === 'moved') return 'moved';
    return 'cancelled';
  }

  cancel(): void {
    this.stop();
    if (this.state !== 'idle') this.state = 'cancelled';
  }

  private stop(): void {
    if (this.timer !== null) this.clearTimer(this.timer);
    this.timer = null;
  }
}

// --- DOM helpers -------------------------------------------------------------------------------------------------

/** Swallow the next click (the one a lifted long press would produce), at most `ms` from now. */
export function suppressNextClick(ms = 800, win: Window = window): void {
  const swallow = (e: Event): void => {
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    done();
  };
  const done = (): void => {
    win.removeEventListener('click', swallow, true);
    win.removeEventListener('dblclick', swallow, true);
    clearTimeout(timer);
  };
  win.addEventListener('click', swallow, true);
  win.addEventListener('dblclick', swallow, true);
  const timer = setTimeout(done, ms);
}

export interface PressHandlers {
  /** The finger stayed put for the long-press time (the following click is swallowed). */
  onHold?: (clientX: number, clientY: number) => void;
  /** The finger lifted in place before the long press fired. */
  onTap?: (clientX: number, clientY: number) => void;
  /** The finger moved beyond the slop (a drag or a pan took over). */
  onMove?: () => void;
  delay?: number;
  slop?: number;
}

/**
 * Follow one touch press from its `pointerdown` (window listeners for that pointer id only). Returns a function
 * that cancels it (e.g. when a drag starts). Does nothing (and returns a no-op) for a mouse or pen press.
 */
export function pressGesture(e: PointerEvent, h: PressHandlers): () => void {
  if (!isTouch(e)) return () => {};
  const id = e.pointerId;
  const lp = new LongPress(
    (x, y) => {
      suppressNextClick();
      h.onHold?.(x, y);
    },
    { ...(h.delay !== undefined ? { delay: h.delay } : {}), ...(h.slop !== undefined ? { slop: h.slop } : {}) },
  );
  let last = { x: e.clientX, y: e.clientY };
  const move = (ev: PointerEvent): void => {
    if (ev.pointerId !== id) return;
    last = { x: ev.clientX, y: ev.clientY };
    if (!lp.move(ev.clientX, ev.clientY) && !lp.fired) {
      h.onMove?.();
      cleanup();
    }
  };
  const up = (ev: PointerEvent): void => {
    if (ev.pointerId !== id) return;
    const how = lp.end();
    cleanup();
    if (how === 'tap') h.onTap?.(last.x, last.y);
  };
  const cancel = (ev: PointerEvent): void => {
    if (ev.pointerId !== id) return;
    lp.cancel();
    cleanup();
  };
  const cleanup = (): void => {
    lp.cancel();
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('pointercancel', cancel, true);
  };
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', cancel, true);
  lp.start(e.clientX, e.clientY);
  return cleanup;
}

/**
 * `onPointerDown` props for a long press on touch (the mouse keeps its right click):
 * `<div {...useLongPress((x, y) => openMenu(x, y))} />`.
 */
export function useLongPress(onHold: (clientX: number, clientY: number) => void, opts: Omit<PressHandlers, 'onHold'> = {}): { onPointerDown: (e: PointerEvent) => void } {
  const latest = useRef(onHold);
  latest.current = onHold;
  const optsRef = useRef(opts);
  optsRef.current = opts;
  return {
    onPointerDown: (e: PointerEvent) => {
      if (!isTouch(e)) return;
      pressGesture(e, { ...optsRef.current, onHold: (x, y) => latest.current(x, y) });
    },
  };
}
