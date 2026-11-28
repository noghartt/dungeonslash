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
 * Everything that touches the DOM is inside `createStage`; `computeScale` and `FixedStepLoop` are pure and
 * unit-tested.
 */
import { VIEW_H, VIEW_W } from '../data/ids';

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
  /** Recompute the scale from the window size (also called on window resize). */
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
 * below that the largest fractional scale that fits (ADR 0009 "fractional only when the window is smaller than
 * 2×"). "Whole" is measured in DEVICE pixels, which is what keeps pixels square and even: on a display with
 * `devicePixelRatio` 2 a 1.5× CSS scale is a crisp 3× on the panel.
 */
export function computeScale(windowW: number, windowH: number, devicePixelRatio = 1): number {
  const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  const fit = Math.min(windowW / VIEW_W, windowH / VIEW_H);
  if (!Number.isFinite(fit) || fit <= 0) return 1;
  const deviceFit = fit * dpr;
  if (deviceFit >= 2) return Math.floor(deviceFit) / dpr;
  return fit;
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

  const g = canvas.getContext('2d', { alpha: false });
  if (!g) throw new Error('Canvas2D is not available');
  g.imageSmoothingEnabled = false;
  g.fillStyle = '#000';
  g.fillRect(0, 0, VIEW_W, VIEW_H);

  let scale = 1;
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
      return scale;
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
      const next = computeScale(win.innerWidth, win.innerHeight, win.devicePixelRatio);
      scale = next;
      const w = Math.round(VIEW_W * next);
      const h = Math.round(VIEW_H * next);
      root.style.width = `${w}px`;
      root.style.height = `${h}px`;
      // centred on whole pixels: a half-pixel offset would blur every scaled pixel
      root.style.left = `${Math.max(0, Math.floor((win.innerWidth - w) / 2))}px`;
      root.style.top = `${Math.max(0, Math.floor((win.innerHeight - h) / 2))}px`;
      overlay.style.transform = `scale(${next})`;
      root.style.setProperty('--ds-scale', String(next));
      root.dataset.scale = String(next);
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
      resizeListeners = [];
      root.remove();
    },
  };

  const onWindowResize = (): void => stage.resize();
  // a hidden tab stops requestAnimationFrame; forget the gap instead of fast-forwarding through it
  const onVisibility = (): void => loop.reset();
  win.addEventListener('resize', onWindowResize);
  doc.addEventListener('visibilitychange', onVisibility);
  stage.resize();
  return stage;
}
