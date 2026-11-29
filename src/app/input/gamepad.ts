/**
 * Gamepad polling (ADR 0033). Pads have no events for buttons: while at least one pad is connected a
 * requestAnimationFrame loop reads `navigator.getGamepads()`, turns the readings into presses (`padPresses`, pure)
 * and hands them to a listener. Nothing runs while no pad is connected. Only pads with the W3C "standard" mapping
 * (or any pad whose first buttons look like it) are read; buttons by index (`PAD_BUTTONS`), stick directions past
 * `STICK_THRESHOLD`.
 */
import { PAD_AXES, PAD_BUTTONS } from './actions';
import type { PadInput } from './actions';

export const STICK_THRESHOLD = 0.5;
/** Held direction: first repeat after this long, then every `REPEAT_MS`. */
export const REPEAT_DELAY_MS = 380;
export const REPEAT_MS = 110;
const REPEATING = new Set<PadInput>(['up', 'down', 'left', 'right', 'lsUp', 'lsDown', 'lsLeft', 'lsRight', 'rsUp', 'rsDown', 'rsLeft', 'rsRight']);

/** Which inputs are held right now on one pad. */
export type PadReading = ReadonlySet<PadInput>;

export interface PadMemory {
  /** `repeats` Infinity: held since before the pad was read (never a press, never repeats until let go). */
  held: Map<PadInput, { since: number; repeats: number }>;
}

export function newPadMemory(): PadMemory {
  return { held: new Map() };
}

/** The inputs held on a Gamepad-like object. */
export function readPad(pad: { buttons: readonly { pressed: boolean; value?: number }[]; axes: readonly number[] }): Set<PadInput> {
  const out = new Set<PadInput>();
  PAD_BUTTONS.forEach((name, i) => {
    const b = pad.buttons[i];
    if (b && (b.pressed || (b.value ?? 0) > 0.5)) out.add(name);
  });
  const [lx = 0, ly = 0, rx = 0, ry = 0] = pad.axes;
  const axis = (v: number, neg: PadInput, pos: PadInput): void => {
    if (v <= -STICK_THRESHOLD) out.add(neg);
    else if (v >= STICK_THRESHOLD) out.add(pos);
  };
  axis(lx, PAD_AXES[0], PAD_AXES[1]);
  axis(ly, PAD_AXES[2], PAD_AXES[3]);
  axis(rx, PAD_AXES[4], PAD_AXES[5]);
  axis(ry, PAD_AXES[6], PAD_AXES[7]);
  return out;
}

export interface PadPress {
  input: PadInput;
  /** A held direction's auto-repeat (not a new press). */
  repeat: boolean;
  /** The input was let go (hold actions such as compare end on it). */
  release?: boolean;
}

/** New presses, repeats of held directions and releases between the memory and a reading at `now`; updates the memory. */
export function padPresses(memory: PadMemory, reading: PadReading, now: number): PadPress[] {
  const out: PadPress[] = [];
  for (const input of reading) {
    const h = memory.held.get(input);
    if (!h) {
      memory.held.set(input, { since: now, repeats: 0 });
      out.push({ input, repeat: false });
    } else if (REPEATING.has(input)) {
      const due = h.since + REPEAT_DELAY_MS + h.repeats * REPEAT_MS;
      if (now >= due) {
        h.repeats++;
        out.push({ input, repeat: true });
      }
    }
  }
  for (const input of [...memory.held.keys()]) {
    if (reading.has(input)) continue;
    memory.held.delete(input);
    out.push({ input, repeat: false, release: true });
  }
  return out;
}

/** Let go of everything a memory holds (hide, disconnect): the releases to report; the memory is emptied. */
export function releaseAll(memory: PadMemory): PadPress[] {
  const out = [...memory.held.keys()].map((input) => ({ input, repeat: false, release: true }));
  memory.held.clear();
  return out;
}

export interface PadPollerOptions {
  win?: Window;
  /** Called for every press of every connected pad. */
  onPress: (press: PadPress, pad: Gamepad) => void;
  /** Called on connect / disconnect with the number of pads. */
  onPads?: (count: number) => void;
}

/** Start listening for pads; returns a stop function. */
export function startPadPolling({ win = window, onPress, onPads }: PadPollerOptions): () => void {
  const nav = win.navigator as Navigator & { getGamepads?: () => (Gamepad | null)[] };
  const memories = new Map<number, PadMemory>();
  let frame = 0;
  let stopped = false;
  /** The page is hidden: no polling; held inputs were released and pads are read afresh when it shows again. */
  let asleep = win.document?.visibilityState === 'hidden';

  const pads = (): Gamepad[] => {
    try {
      return (nav.getGamepads?.() ?? []).filter((p): p is Gamepad => !!p && p.connected !== false);
    } catch {
      return [];
    }
  };

  const dropAll = (padFor: (index: number) => Gamepad | null): void => {
    for (const [index, m] of memories) {
      const pad = padFor(index);
      for (const press of releaseAll(m)) if (pad) onPress(press, pad);
    }
    memories.clear();
  };
  const lastPads = new Map<number, Gamepad>();

  const tick = (): void => {
    frame = 0;
    if (stopped || asleep) return;
    const list = pads();
    if (list.length === 0) {
      dropAll((i) => lastPads.get(i) ?? null);
      lastPads.clear();
      return; // no pad: the loop ends until the next `gamepadconnected`
    }
    for (const pad of list) lastPads.set(pad.index, pad);
    const now = win.performance.now();
    for (const pad of list) {
      let m = memories.get(pad.index);
      if (!m) {
        m = newPadMemory();
        // buttons already held when the pad appears (the press that woke it, or one held across a hidden page) are
        // not presses, and a held direction does not start repeating either: it must be let go first
        for (const input of readPad(pad)) m.held.set(input, { since: now, repeats: Number.POSITIVE_INFINITY });
        memories.set(pad.index, m);
        continue;
      }
      for (const press of padPresses(m, readPad(pad), now)) onPress(press, pad);
    }
    frame = win.requestAnimationFrame(tick);
  };

  const wake = (): void => {
    onPads?.(pads().length);
    if (!frame && !stopped && !asleep) frame = win.requestAnimationFrame(tick);
  };
  const onDisconnect = (e: Event): void => {
    const pad = (e as GamepadEvent).gamepad;
    if (pad) {
      const m = memories.get(pad.index);
      if (m) for (const press of releaseAll(m)) onPress(press, pad);
      memories.delete(pad.index);
      lastPads.delete(pad.index);
    }
    onPads?.(pads().length);
  };
  // hidden: stop polling and let go of everything held (no repeat deadlines survive); shown: start over, reading
  // every pad as new (what is held then is not a press)
  const sleep = (): void => {
    if (asleep) return;
    asleep = true;
    if (frame) win.cancelAnimationFrame(frame);
    frame = 0;
    dropAll((i) => lastPads.get(i) ?? null);
  };
  const resume = (): void => {
    if (win.document?.visibilityState === 'hidden') return;
    asleep = false;
    memories.clear();
    wake();
  };
  const onVisibility = (): void => (win.document?.visibilityState === 'hidden' ? sleep() : resume());
  win.addEventListener('gamepadconnected', wake);
  win.addEventListener('gamepaddisconnected', onDisconnect);
  win.document?.addEventListener('visibilitychange', onVisibility);
  win.addEventListener('pagehide', sleep);
  win.addEventListener('pageshow', resume);
  // a pad connected before the page loaded is announced on its first press in most browsers; ask once anyway
  if (pads().length > 0) wake();
  return () => {
    stopped = true;
    if (frame) win.cancelAnimationFrame(frame);
    win.removeEventListener('gamepadconnected', wake);
    win.removeEventListener('gamepaddisconnected', onDisconnect);
    win.document?.removeEventListener('visibilitychange', onVisibility);
    win.removeEventListener('pagehide', sleep);
    win.removeEventListener('pageshow', resume);
  };
}
