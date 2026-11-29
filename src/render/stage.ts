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
 * multiples from 2× up, fractional below, never cropped.
 *
 * Everything that touches the DOM is inside `createStage`; `computeScale`, `computeLayout` and `FixedStepLoop` are
 * pure and unit-tested.
 */
import { VIEW_H, VIEW_W } from '../data/ids';
import { computeLayout, createFrameLayer } from './frame';
import type { StageLayout } from './frame';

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
  /** Switch scenes: `exit()` the current one, `enter()` the next (null = blank stage). */
  setScene(scene: Scene | null): void;
  start(): void;
  stop(): void;
  /** Advance by exactly `ms` of fixed steps and render once, regardless of the clock (tests, screenshots). */
  advance(ms: number): void;
  /** Recompute the layout from the window size (also called on window resize and devicePixelRatio changes). */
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
  Object.assign(root.style, { position: 'fixed', left: '0', top: '0', overflow: 'hidden', background: '#000' });
  Object.assign(canvas.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', display: 'block', imageRendering: 'pixelated' });
  Object.assign(overlay.style, { position: 'absolute', left: '0', top: '0', width: `${VIEW_W}px`, height: `${VIEW_H}px`, transformOrigin: '0 0', overflow: 'hidden' });
  root.append(canvas, overlay);
  parent.append(root);
  // the frame and the wall around the game, behind it
  const frameLayer = createFrameLayer(parent, root);

  const g = canvas.getContext('2d', { alpha: false });
  if (!g) throw new Error('Canvas2D is not available');
  g.imageSmoothingEnabled = false;
  g.fillStyle = '#000';
  g.fillRect(0, 0, VIEW_W, VIEW_H);

  let layout: StageLayout = computeLayout(VIEW_W, VIEW_H, 1);
  let scene: Scene | null = null;
  let running = false;
  let rafId = 0;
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
    if (!running) return;
    loop.tick(now);
    rafId = win.requestAnimationFrame(frame);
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
      rafId = win.requestAnimationFrame(frame);
    },
    stop() {
      running = false;
      win.cancelAnimationFrame(rafId);
    },
    advance(ms) {
      loop.advance(ms);
    },
    resize() {
      // the layout viewport without scrollbars; innerWidth / innerHeight as the fallback (and the cap)
      const el = doc.documentElement;
      const vw = Math.min(win.innerWidth || Infinity, el.clientWidth || Infinity);
      const vh = Math.min(win.innerHeight || Infinity, el.clientHeight || Infinity);
      layout = computeLayout(Number.isFinite(vw) ? vw : VIEW_W, Number.isFinite(vh) ? vh : VIEW_H, win.devicePixelRatio);
      const next = layout.scale;
      root.style.width = `${layout.w}px`;
      root.style.height = `${layout.h}px`;
      root.style.left = `${layout.x}px`;
      root.style.top = `${layout.y}px`;
      overlay.style.transform = `scale(${next})`;
      root.style.setProperty('--ds-scale', String(next));
      root.dataset.scale = String(next);
      root.dataset.frame = String(layout.frame.band);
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
      doc.removeEventListener('visibilitychange', onVisibility);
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
  // a hidden tab stops requestAnimationFrame; forget the gap instead of fast-forwarding through it
  const onVisibility = (): void => loop.reset();
  win.addEventListener('resize', onWindowResize);
  doc.addEventListener('visibilitychange', onVisibility);
  stage.resize();
  return stage;
}
