/**
 * The stage: one 640×360 canvas, scaled to the window in whole multiples with nearest-neighbour sampling, a
 * fixed-step main loop and scene switching (ADR 0009). The Preact UI is an overlay laid out in the same 640×360
 * virtual space and scaled with the canvas (ADR 0001), so one CSS pixel of the UI is one canvas pixel.
 *
 *   const stage = createStage({ parent: document.getElementById('app')! });
 *   stage.setScene(titleScene);      // exit() the old scene, enter(ctx) the new one
 *   stage.start();
 *   render(<App />, stage.overlay);  // UI root
 *
 * Around the game the stage keeps a frame layer (src/render/frame): a canvas behind it covering the window on the
 * game's own pixel grid — an ornamental gothic frame in the margin the scale leaves and a dark wall beyond. Where the
 * game sits and how much frame fits is `computeLayout` (src/render/frame/layout.ts, ADR 0026): whole device-pixel
 * multiples from 2× up, fractional below, never cropped. On phones (ADR 0027) the window is measured through the
 * visual viewport (toolbars that slide, an on-screen keyboard), the game stays inside the safe area (notch, home
 * indicator) and takes the largest scale that fits; touches on the stage never pan or zoom the page.
 *
 * Everything that touches the DOM is inside `createStage`; `computeScale`, `computeLayout` and `FixedStepLoop` are
 * pure and unit-tested.
 */
import { VIEW_H, VIEW_W } from '../data/ids';
import { computeLayout, createFrameLayer, measureViewport } from './frame';
import type { Insets, StageLayout } from './frame';

export { VIEW_H, VIEW_W };

/** Fixed simulation step of scenes: 60 updates per second. */
export const STEP_MS = 1000 / 60;

export interface SceneContext {
  stage: Stage;
  /** Internal resolution. */
  width: number;
  height: number;
}

/**
 * A scene owns the canvas while it is active (ADR 0009).
 *  - `enter(ctx)` once when it becomes active: build caches, reset timers.
 *  - `update(dtMs)` zero or more times per frame with a FIXED `dtMs` (STEP_MS): advance animation and particles.
 *  - `render(g)` once per frame: draw the whole 640×360 frame (the stage does not clear for you).
 *  - `exit()` once when it is replaced: drop references, stop sounds.
 * Scenes never mutate game state; they read it and play events.
 */
export interface Scene {
  enter(ctx: SceneContext): void;
  update(dtMs: number): void;
  render(g: CanvasRenderingContext2D): void;
  exit(): void;
}

export interface Stage {
  readonly canvas: HTMLCanvasElement;
  readonly g: CanvasRenderingContext2D;
  /** The element the UI renders into: 640×360 CSS pixels, scaled like the canvas, above it. */
  readonly overlay: HTMLElement;
  /** Current scale factor (CSS pixels per internal pixel). */
  readonly scale: number;
  /** Where the game sits in the window and which frame surrounds it (src/render/frame/layout.ts). */
  readonly layout: StageLayout;
  readonly scene: Scene | null;
  /** Milliseconds of scene time simulated so far (sum of fixed steps). */
  readonly timeMs: number;
  /** Frames rendered so far. */
  readonly frame: number;
  readonly running: boolean;
  /** Started, but held (page hidden, the rotate-your-device layer up…): no updates, no frames until released. */
  readonly paused: boolean;
  /** Switch scenes: `exit()` the current one, `enter()` the next (null = blank stage). */
  setScene(scene: Scene | null): void;
  start(): void;
  stop(): void;
  /**
   * Hold (`on`) or release the main loop for a named reason; the loop runs while it is started and nothing holds
   * it. The stage itself holds it as `'hidden'` while the page is not visible. `advance()` works regardless.
   */
  hold(reason: string, on: boolean): void;
  /** Advance by exactly `ms` of fixed steps and render once, regardless of the clock (tests, screenshots). */
  advance(ms: number): void;
  /**
   * Recompute the layout from the window size (also called on window / visual-viewport resize, orientation and
   * devicePixelRatio changes, and when a text field loses the focus).
   */
  resize(): void;
  /** Called after every scale change. Returns the unsubscribe function. */
  onResize(listener: (scale: number) => void): () => void;
  /** Convert client (mouse) coordinates to internal 640×360 coordinates. */
  toView(clientX: number, clientY: number): { x: number; y: number };
  /** Stop the loop, exit the scene, remove the DOM nodes and listeners. */
  destroy(): void;
}

/**
 * Scale (CSS pixels per internal pixel) for a window: the largest whole multiple that fits, when at least 2× fits;
 * below that a fractional scale that fits the game and (when it keeps ≥ 1 device pixel per pixel) a frame band
 * around it (ADR 0009 "fractional only when the window is smaller than 2×"). "Whole" is measured in DEVICE pixels,
 * which is what keeps pixels square and even: on a display with `devicePixelRatio` 2 a 1.5× CSS scale is a crisp 3×
 * on the panel. The full layout (position, frame) is `computeLayout`.
 */
export function computeScale(windowW: number, windowH: number, devicePixelRatio = 1): number {
  return computeLayout(windowW, windowH, devicePixelRatio).scale;
}

export interface LoopCallbacks {
  update(dtMs: number): void;
  render(): void;
}

/**
 * Fixed-step accumulator: feed it frame timestamps, it calls `update(stepMs)` as many times as the elapsed time
 * holds (at most `maxSteps` per frame, the rest is dropped so a stalled tab does not spiral) and `render()` once.
 */
export class FixedStepLoop {
  private last: number | null = null;
  private accumulator = 0;
  /** Simulated time in milliseconds. */
  timeMs = 0;
  frames = 0;

  constructor(
    private readonly callbacks: LoopCallbacks,
    readonly stepMs: number = STEP_MS,
    readonly maxSteps: number = 5,
  ) {}

  /** One animation frame at clock time `nowMs`. Returns the number of updates run. */
  tick(nowMs: number): number {
    if (this.last === null) this.last = nowMs;
    const elapsed = Math.max(0, nowMs - this.last);
    this.last = nowMs;
    this.accumulator += elapsed;
    let steps = 0;
    // the epsilon absorbs float drift of 60 Hz timestamps so a steady display gets one update per frame
    while (this.accumulator >= this.stepMs - 1e-6 && steps < this.maxSteps) {
      this.callbacks.update(this.stepMs);
      this.accumulator -= this.stepMs;
      this.timeMs += this.stepMs;
      steps++;
    }
    if (steps === this.maxSteps && this.accumulator >= this.stepMs) this.accumulator = 0;
    if (this.accumulator < 0) this.accumulator = 0;
    this.callbacks.render();
    this.frames++;
    return steps;
  }

  /** Run exactly ⌊ms / stepMs⌉ updates and one render, ignoring the clock. */
  advance(ms: number): number {
    const steps = Math.max(0, Math.round(ms / this.stepMs));
    for (let i = 0; i < steps; i++) {
      this.callbacks.update(this.stepMs);
      this.timeMs += this.stepMs;
    }
    this.callbacks.render();
    this.frames++;
    return steps;
  }

  /** Forget the last timestamp (after a pause) so the next tick does not see a huge gap. */
  reset(): void {
    this.last = null;
    this.accumulator = 0;
  }
}

export interface StageOptions {
  /** Element the stage is mounted into. */
  parent: HTMLElement;
  /** Reports errors thrown by a scene (default: rethrow, which stops the loop). */
  onError?: (error: unknown, phase: 'enter' | 'update' | 'render' | 'exit') => void;
  /** Safe-area insets to use instead of the browser's `env(safe-area-inset-*)` (tools, tests). */
  safeArea?: Partial<Insets> | null;
}

/** A text field that brings up an on-screen keyboard. */
function isEditable(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'TEXTAREA') return true;
  if (tag === 'INPUT') return !/^(button|checkbox|radio|range|submit|reset|color|file|image)$/i.test((el as HTMLInputElement).type);
  return (el as HTMLElement).isContentEditable === true;
}

export function createStage(options: StageOptions): Stage {
  const { parent } = options;
  const doc = parent.ownerDocument;
  const win = doc.defaultView ?? window;

  const root = doc.createElement('div');
  root.className = 'ds-stage';
  root.dataset.testid = 'stage';
  const canvas = doc.createElement('canvas');
  canvas.className = 'ds-stage__canvas';
  canvas.width = VIEW_W;
  canvas.height = VIEW_H;
  canvas.dataset.testid = 'stage-canvas';
  const overlay = doc.createElement('div');
  overlay.className = 'ds-stage__ui';
  overlay.dataset.testid = 'ui-root';
  // layout that the stage depends on is set inline, so it works on pages without the UI theme (dev pages)
  // `touch-action: none`: a touch on the game is the game's (taps, long presses, drags) — the browser neither pans
  // nor pinch- or double-tap-zooms the page from it and never cancels a pointer for a pan of its own. A scroll
  // container INSIDE the UI still pans natively (touch-action is intersected only up to the nearest scroller).
  Object.assign(root.style, { position: 'fixed', left: '0', top: '0', overflow: 'hidden', background: '#000', touchAction: 'none' });
  Object.assign(canvas.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', display: 'block', imageRendering: 'pixelated' });
  Object.assign(overlay.style, { position: 'absolute', left: '0', top: '0', width: `${VIEW_W}px`, height: `${VIEW_H}px`, transformOrigin: '0 0', overflow: 'hidden' });
  root.append(canvas, overlay);
  parent.append(root);
  // the frame and the wall around the game, behind it
  const frameLayer = createFrameLayer(parent, root);
  // reads `env(safe-area-inset-*)` (notch, home indicator; needs `viewport-fit=cover`) as computed padding
  const safeProbe = doc.createElement('div');
  safeProbe.setAttribute('aria-hidden', 'true');
  safeProbe.style.cssText =
    'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;' +
    'padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
  parent.append(safeProbe);
  const readSafeArea = (): Partial<Insets> | null => {
    if (options.safeArea) return options.safeArea;
    if (typeof win.getComputedStyle !== 'function') return null;
    const cs = win.getComputedStyle(safeProbe);
    const px = (v: string): number => Number.parseFloat(v) || 0;
    return { top: px(cs.paddingTop), right: px(cs.paddingRight), bottom: px(cs.paddingBottom), left: px(cs.paddingLeft) };
  };

  const g = canvas.getContext('2d', { alpha: false });
  if (!g) throw new Error('Canvas2D is not available');
  g.imageSmoothingEnabled = false;
  g.fillStyle = '#000';
  g.fillRect(0, 0, VIEW_W, VIEW_H);

  let layout: StageLayout = computeLayout(VIEW_W, VIEW_H, 1);
  let scene: Scene | null = null;
  let running = false;
  let rafId = 0;
  const holds = new Set<string>();
  /** what the last layout was computed from: an event that changes none of it costs nothing */
  let measured = '';
  let lastSize: { w: number; h: number } | null = null;
  let resizeListeners: ((scale: number) => void)[] = [];

  const guard = (phase: 'enter' | 'update' | 'render' | 'exit', fn: () => void): void => {
    if (!options.onError) return fn();
    try {
      fn();
    } catch (error) {
      options.onError(error, phase);
    }
  };

  const loop = new FixedStepLoop({
    update: (dt) => {
      const s = scene;
      if (s) guard('update', () => s.update(dt));
    },
    render: () => {
      const s = scene;
      if (s) guard('render', () => s.render(g));
    },
  });

  const frame = (now: number): void => {
    if (!running || holds.size > 0) return;
    loop.tick(now);
    rafId = win.requestAnimationFrame(frame);
  };

  // desktop: the layout viewport without scrollbars, innerWidth / innerHeight as the fallback (and the cap);
  // phones: the visual viewport where it says otherwise, and no squeezing under a keyboard (`measureViewport`)
  const measure = (): { w: number; h: number } => {
    const el = doc.documentElement;
    const vv = win.visualViewport;
    return measureViewport({
      innerW: win.innerWidth,
      innerH: win.innerHeight,
      clientW: el.clientWidth,
      clientH: el.clientHeight,
      visual: vv ? { width: vv.width, height: vv.height, scale: vv.scale } : null,
      editing: isEditable(doc.activeElement),
      last: lastSize,
    });
  };

  const stage: Stage = {
    canvas,
    g,
    overlay,
    get scale() {
      return layout.scale;
    },
    get layout() {
      return layout;
    },
    get scene() {
      return scene;
    },
    get timeMs() {
      return loop.timeMs;
    },
    get frame() {
      return loop.frames;
    },
    get running() {
      return running;
    },
    get paused() {
      return running && holds.size > 0;
    },
    setScene(next) {
      if (next === scene) return;
      const previous = scene;
      scene = null;
      if (previous) guard('exit', () => previous.exit());
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
      g.imageSmoothingEnabled = false;
      if (next) {
        guard('enter', () => next.enter({ stage, width: VIEW_W, height: VIEW_H }));
        scene = next;
      } else {
        g.fillStyle = '#000';
        g.fillRect(0, 0, VIEW_W, VIEW_H);
      }
    },
    start() {
      if (running) return;
      running = true;
      loop.reset();
      if (holds.size === 0) rafId = win.requestAnimationFrame(frame);
    },
    stop() {
      running = false;
      win.cancelAnimationFrame(rafId);
    },
    hold(reason, on) {
      const held = holds.size > 0;
      if (on) holds.add(reason);
      else holds.delete(reason);
      if (!running || held === holds.size > 0) return;
      win.cancelAnimationFrame(rafId);
      if (holds.size === 0) {
        // forget the gap instead of fast-forwarding through it
        loop.reset();
        rafId = win.requestAnimationFrame(frame);
      }
    },
    advance(ms) {
      loop.advance(ms);
    },
    resize() {
      const size = measure();
      lastSize = size;
      const safe = readSafeArea();
      layout = computeLayout(size.w, size.h, win.devicePixelRatio, { safe });
      measured = measureKey(size, layout);
      const next = layout.scale;
      root.style.width = `${layout.w}px`;
      root.style.height = `${layout.h}px`;
      root.style.left = `${layout.x}px`;
      root.style.top = `${layout.y}px`;
      overlay.style.transform = `scale(${next})`;
      root.style.setProperty('--ds-scale', String(next));
      root.dataset.scale = String(next);
      root.dataset.frame = String(layout.frame.band);
      root.dataset.compact = String(layout.compact);
      frameLayer.update(layout);
      watchDpr();
      for (const listener of resizeListeners) listener(next);
    },
    onResize(listener) {
      resizeListeners = [...resizeListeners, listener];
      return () => {
        resizeListeners = resizeListeners.filter((l) => l !== listener);
      };
    },
    toView(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      return {
        x: ((clientX - rect.left) / (rect.width || 1)) * VIEW_W,
        y: ((clientY - rect.top) / (rect.height || 1)) * VIEW_H,
      };
    },
    destroy() {
      stage.stop();
      stage.setScene(null);
      win.removeEventListener('resize', onWindowResize);
      win.removeEventListener('orientationchange', onOrientation);
      win.removeEventListener('pageshow', onViewportEvent);
      win.visualViewport?.removeEventListener('resize', onViewportEvent);
      win.visualViewport?.removeEventListener('scroll', onViewportEvent);
      doc.removeEventListener('focusout', onFocusOut);
      doc.removeEventListener('visibilitychange', onVisibility);
      for (const t of settleTimers) clearTimeout(t);
      win.cancelAnimationFrame(viewportRaf);
      safeProbe.remove();
      dprQuery?.removeEventListener('change', onWindowResize);
      dprQuery = null;
      resizeListeners = [];
      frameLayer.destroy();
      root.remove();
    },
  };

  const onWindowResize = (): void => stage.resize();
  // moving the window to a screen with another pixel ratio (or zooming) changes devicePixelRatio, which a resize
  // event does not always report: a media query on the current ratio fires when it stops matching
  let dprQuery: MediaQueryList | null = null;
  let dprWatched = 0;
  function watchDpr(): void {
    const dpr = win.devicePixelRatio || 1;
    if (dpr === dprWatched || typeof win.matchMedia !== 'function') return;
    dprQuery?.removeEventListener('change', onWindowResize);
    dprWatched = dpr;
    dprQuery = win.matchMedia(`(resolution: ${dpr}dppx)`);
    dprQuery.addEventListener('change', onWindowResize);
  }
  const measureKey = (size: { w: number; h: number }, l: StageLayout): string => `${size.w}x${size.h}@${l.dpr}|${l.safe.top},${l.safe.right},${l.safe.bottom},${l.safe.left}`;
  /** Lay out again only if the window, the pixel ratio or the safe area really changed. */
  const remeasure = (): void => {
    const size = measure();
    const probe = computeLayout(size.w, size.h, win.devicePixelRatio, { safe: readSafeArea() });
    if (measureKey(size, probe) !== measured) stage.resize();
  };
  // Phone browsers fire visual-viewport `resize` AND `scroll` on every frame while a toolbar slides or a keyboard
  // rises: one measurement per animation frame, and nothing at all (no layout, no listeners, no frame repaint) when
  // the numbers did not change. What does change still goes through the frame layer's burst logic.
  let viewportRaf = 0;
  const onViewportEvent = (): void => {
    if (viewportRaf) return;
    viewportRaf = win.requestAnimationFrame(() => {
      viewportRaf = 0;
      remeasure();
    });
    // a hidden page runs no animation frames: measure once it is back (`visibilitychange` does)
  };
  // turning a phone: some browsers report the new size only after the turn animation
  const settleTimers = new Set<ReturnType<typeof setTimeout>>();
  const settle = (ms: number): void => {
    const t = setTimeout(() => {
      settleTimers.delete(t);
      remeasure();
    }, ms);
    settleTimers.add(t);
  };
  const onOrientation = (): void => {
    onViewportEvent();
    settle(250);
    settle(700);
  };
  // the on-screen keyboard is gone (or going): undo whatever the browser scrolled to show the field, and measure again
  const onFocusOut = (): void => {
    const undo = (): void => {
      if (isEditable(doc.activeElement)) return;
      if (win.scrollX !== 0 || win.scrollY !== 0) win.scrollTo(0, 0);
      remeasure();
    };
    settle(0);
    const t = setTimeout(() => {
      settleTimers.delete(t);
      undo();
    }, 350);
    settleTimers.add(t);
  };
  // a hidden page (another tab, the phone locked, the app switched away) runs nothing: the loop is held, and on the
  // way back the gap is forgotten instead of fast-forwarded through
  const onVisibility = (): void => {
    stage.hold('hidden', doc.visibilityState === 'hidden');
    if (doc.visibilityState !== 'hidden') remeasure();
  };
  win.addEventListener('resize', onWindowResize);
  win.addEventListener('orientationchange', onOrientation);
  win.addEventListener('pageshow', onViewportEvent);
  win.visualViewport?.addEventListener('resize', onViewportEvent);
  win.visualViewport?.addEventListener('scroll', onViewportEvent);
  doc.addEventListener('focusout', onFocusOut);
  doc.addEventListener('visibilitychange', onVisibility);
  if (doc.visibilityState === 'hidden') holds.add('hidden');
  stage.resize();
  return stage;
}
