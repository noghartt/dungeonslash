/**
 * The shell's chrome for phones and tablets (ADR 0027), outside the game rect and outside `src/ui`:
 *
 *  - the ROTATE layer (`[data-testid="shell-rotate"]`): a phone held upright shows the 640×360 game as a band a
 *    thumb wide, so on a touch device in portrait with the game below 0.9 CSS px per view px (`rotateAdvised`) a
 *    layer covers the window — the wall, a candle-lit plaque (src/render/frame/shell-art.ts) and, as DOM text in the
 *    bundled pixel fonts on the plaque's own pixel grid, what to do: turn the device, go fullscreen (where the
 *    browser can; that also turns the view on Android), or play upright anyway. While it is up it is a modal
 *    dialog: the stage loop is held (`stage.hold('rotate')`, nothing happens unseen), the game under it is `inert`
 *    (no focus, no clicks), the focus sits on a dialog action, key presses do not reach the game's shortcuts, and
 *    the focus goes back where it was when the layer leaves.
 *  - the FULLSCREEN toggle (`[data-testid="shell-fullscreen"]`): a small iron plate in the window's top right
 *    corner, on the wall — shown on touch devices where the Fullscreen API exists (Android Chrome, iPadOS), where
 *    the page is not already a home-screen app and where its whole 44 px touch target is clear of the game and
 *    its frame (`cornerTarget`). Entering
 *    fullscreen tries `screen.orientation.lock('landscape')` (Android only allows it in fullscreen; failures are
 *    ignored). iPhones have no Fullscreen API: there the web app manifest (Add to Home Screen) is the way.
 *  - page gestures: Safari's `gesturestart` (pinch) is cancelled; pan / zoom of the page itself is switched off in
 *    CSS (index.html, `touch-action` on the stage).
 */
import { ROTATE_MIN_COLS, ROTATE_MIN_ROWS, ROTATE_PICTURE_H, cornerTarget, fullscreenGlyph, rotateAdvised, rotateArt } from '../render/frame';
import type { StageLayout } from '../render/frame';
import { putBuffer } from '../render/pixel/canvas';
import type { Stage } from '../render/stage';

export interface MobileShell {
  /** The rotate layer is up (and the stage held). */
  readonly rotating: boolean;
  /** The fullscreen toggle is shown. */
  readonly fullscreenOffered: boolean;
  destroy(): void;
}

export interface MobileShellOptions {
  stage: Stage;
  /** Element the layers are mounted into (the stage's parent). */
  parent: HTMLElement;
  /** Reports unexpected errors (painting the art). */
  onError?: (error: unknown) => void;
}

// vendor-prefixed fullscreen (iPadOS Safari before 16.4) and the parts of ScreenOrientation TypeScript leaves out
interface FullscreenDoc {
  fullscreenEnabled?: boolean;
  webkitFullscreenEnabled?: boolean;
  fullscreenElement?: Element | null;
  webkitFullscreenElement?: Element | null;
  exitFullscreen?: () => Promise<void> | void;
  webkitExitFullscreen?: () => Promise<void> | void;
}
interface FullscreenEl {
  requestFullscreen?: (options?: { navigationUI?: string }) => Promise<void> | void;
  webkitRequestFullscreen?: () => Promise<void> | void;
}
interface LockableOrientation {
  lock?: (orientation: string) => Promise<void>;
  unlock?: () => void;
}

/** CSS px of the fullscreen glyph (15 art px on whole device pixels) and of its touch target. */
const GLYPH_PX = 30;
const TOUCH_PX = 44;

const TEXT_TITLE = 'Turn your device';
const TEXT_BODY = 'The crypt is wider than it is tall: hold the device on its side.';
const TEXT_IOS = 'Share, then Add to Home Screen, plays without the browser bars.';

export function installMobileShell({ stage, parent, onError }: MobileShellOptions): MobileShell {
  const doc = parent.ownerDocument;
  const win = doc.defaultView ?? window;
  const fsDoc = doc as unknown as FullscreenDoc;
  const fsEl = doc.documentElement as unknown as FullscreenEl;
  const media = (query: string): boolean => typeof win.matchMedia === 'function' && win.matchMedia(query).matches;

  const canFullscreen = (): boolean => (fsDoc.fullscreenEnabled ?? fsDoc.webkitFullscreenEnabled ?? false) && !!(fsEl.requestFullscreen ?? fsEl.webkitRequestFullscreen);
  const isFullscreen = (): boolean => !!(fsDoc.fullscreenElement ?? fsDoc.webkitFullscreenElement);
  /** Launched from the home screen: no browser bars to get rid of. */
  const isInstalled = (): boolean => media('(display-mode: fullscreen)') || media('(display-mode: standalone)') || (win.navigator as { standalone?: boolean }).standalone === true;
  /** The primary pointer is a finger: the device can be turned. */
  const isHandheld = (): boolean => media('(pointer: coarse)');
  const hasTouch = (): boolean => media('(any-pointer: coarse)') || (win.navigator.maxTouchPoints ?? 0) > 0;
  const isIos = (): boolean => /iPhone|iPad|iPod/.test(win.navigator.userAgent) || (win.navigator.maxTouchPoints > 1 && /Macintosh/.test(win.navigator.userAgent));

  const orientation = (): LockableOrientation | null => (win.screen?.orientation as unknown as LockableOrientation | undefined) ?? null;
  const toggleFullscreen = async (): Promise<void> => {
    try {
      if (isFullscreen()) {
        orientation()?.unlock?.();
        await (fsDoc.exitFullscreen ?? fsDoc.webkitExitFullscreen)?.call(doc);
        return;
      }
      if (fsEl.requestFullscreen) await fsEl.requestFullscreen.call(doc.documentElement, { navigationUI: 'hide' });
      else await fsEl.webkitRequestFullscreen?.call(doc.documentElement);
      // only works in fullscreen, and only on Android; everywhere else it rejects (or does not exist)
      await orientation()?.lock?.('landscape');
    } catch {
      // refused (no user activation, not allowed here, the lock is unsupported): the player keeps what they had
    }
  };

  // ---- the fullscreen toggle ---------------------------------------------------------------------------------------
  const fsButton = doc.createElement('button');
  fsButton.type = 'button';
  fsButton.dataset.testid = 'shell-fullscreen';
  fsButton.setAttribute('aria-label', 'Fullscreen');
  Object.assign(fsButton.style, {
    position: 'fixed',
    display: 'none',
    width: `${TOUCH_PX}px`,
    height: `${TOUCH_PX}px`,
    padding: '0',
    margin: '0',
    border: '0',
    background: 'transparent',
    appearance: 'none',
    alignItems: 'center',
    justifyContent: 'center',
    touchAction: 'manipulation',
    cursor: 'pointer',
    opacity: '0.9',
    zIndex: '5',
  });
  const fsCanvas = doc.createElement('canvas');
  fsCanvas.width = 15;
  fsCanvas.height = 15;
  Object.assign(fsCanvas.style, { display: 'block', imageRendering: 'pixelated', pointerEvents: 'none' });
  fsButton.append(fsCanvas);
  parent.append(fsButton);
  let glyphDrawn: boolean | null = null;
  const drawGlyph = (active: boolean): void => {
    if (glyphDrawn === active) return;
    glyphDrawn = active;
    const g = fsCanvas.getContext('2d');
    if (g) putBuffer(g, fullscreenGlyph(active));
    fsButton.setAttribute('aria-pressed', active ? 'true' : 'false');
    fsButton.setAttribute('aria-label', active ? 'Leave fullscreen' : 'Fullscreen');
  };
  fsButton.addEventListener('click', () => void toggleFullscreen());

  // ---- the rotate layer --------------------------------------------------------------------------------------------
  const layer = doc.createElement('div');
  layer.dataset.testid = 'shell-rotate';
  layer.setAttribute('role', 'dialog');
  layer.setAttribute('aria-modal', 'true');
  layer.setAttribute('aria-label', TEXT_TITLE);
  Object.assign(layer.style, { position: 'fixed', left: '0', top: '0', width: '100%', height: '100%', display: 'none', overflow: 'hidden', background: '#050408', touchAction: 'none', zIndex: '10' });
  const art = doc.createElement('canvas');
  art.width = 1;
  art.height = 1;
  art.setAttribute('aria-hidden', 'true');
  Object.assign(art.style, { position: 'absolute', left: '0', top: '0', display: 'block', imageRendering: 'pixelated', pointerEvents: 'none' });
  // the words: laid out in the plaque's art pixels and scaled with it, like the game's own overlay
  const words = doc.createElement('div');
  Object.assign(words.style, {
    position: 'absolute',
    transformOrigin: '0 0',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    boxSizing: 'border-box',
    padding: `${ROTATE_PICTURE_H + 7}px 8px 6px`,
    gap: '4px',
    textAlign: 'center',
    fontFamily: 'var(--ds-font-body, sans-serif)',
    fontSize: '8px',
    lineHeight: '9px',
    color: 'var(--ds-bone, #e4d9b8)',
  });
  const title = doc.createElement('h2');
  title.dataset.testid = 'shell-rotate-title';
  title.textContent = TEXT_TITLE;
  Object.assign(title.style, { margin: '0', font: '16px/16px var(--ds-font-heading, monospace)', fontWeight: '400', color: 'var(--ds-gold, #f8cf58)', textShadow: '1px 1px 0 #050408' });
  const body = doc.createElement('p');
  body.textContent = TEXT_BODY;
  Object.assign(body.style, { margin: '0', maxWidth: '140px' });
  const hint = doc.createElement('p');
  hint.dataset.testid = 'shell-rotate-hint';
  hint.textContent = TEXT_IOS;
  Object.assign(hint.style, { margin: '0', maxWidth: '140px', color: 'var(--ds-bone-dim, #ae9e7c)' });
  const buttons = doc.createElement('div');
  Object.assign(buttons.style, { display: 'flex', flexDirection: 'column', gap: '4px', marginTop: 'auto', width: '132px' });
  const makeButton = (testid: string, label: string, primary: boolean): HTMLButtonElement => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = primary ? 'ds-btn ds-btn--primary' : 'ds-btn';
    b.dataset.testid = testid;
    b.textContent = label;
    // a thumb's height at the plaque's 2× (the theme's button is 16)
    Object.assign(b.style, { minHeight: '20px', width: '100%', touchAction: 'manipulation' });
    return b;
  };
  const goFullscreen = makeButton('shell-rotate-fullscreen', 'Fullscreen', true);
  const dismiss = makeButton('shell-rotate-dismiss', 'Play upright', false);
  buttons.append(goFullscreen, dismiss);
  words.append(title, body, hint, buttons);
  layer.append(art, words);
  parent.append(layer);
  goFullscreen.addEventListener('click', () => void toggleFullscreen());

  let rotating = false;
  let fullscreenOffered = false;
  /** "Play upright": stays until the window stops being upright-and-small (then the question may come again). */
  let dismissed = false;
  let painted = '';
  /** what had the focus when the layer came up */
  let focusBefore: HTMLElement | null = null;
  const stageRoot = stage.canvas.parentElement;

  const focusAction = (): void => {
    const action = goFullscreen.style.display === 'none' ? dismiss : goFullscreen;
    action.focus({ preventScroll: true });
  };
  /** The layer is a modal dialog: the game under it cannot be focused, clicked or reached by its shortcuts. */
  const setModal = (on: boolean): void => {
    if (on) {
      const active = doc.activeElement;
      focusBefore = active instanceof win.HTMLElement && active !== doc.body ? active : null;
      if (stageRoot) {
        stageRoot.inert = true;
        stageRoot.setAttribute('aria-hidden', 'true');
      }
      focusAction();
      return;
    }
    if (stageRoot) {
      stageRoot.inert = false;
      stageRoot.removeAttribute('aria-hidden');
    }
    const back = focusBefore;
    focusBefore = null;
    if (layer.contains(doc.activeElement)) (doc.activeElement as HTMLElement).blur();
    if (back && back.isConnected) back.focus({ preventScroll: true });
  };
  // Keys while the layer is up: the dialog's own (Tab between its actions, Enter / Space on them) pass; everything
  // else stops here, before the game's shortcuts (Escape, I, the screens' own keys) hear it. Capture on the window,
  // installed before any of them.
  const DIALOG_KEYS = new Set(['Tab', 'Enter', ' ', 'Spacebar', 'Shift']);
  const onKey = (event: KeyboardEvent): void => {
    if (!rotating) return;
    if (DIALOG_KEYS.has(event.key) && layer.contains(event.target as Node | null)) return;
    event.stopImmediatePropagation();
    // nothing to type into or scroll here; browser shortcuts (with a modifier) keep working
    if (!event.ctrlKey && !event.metaKey && !event.altKey && !/^F\d+$/.test(event.key)) event.preventDefault();
    if (event.type === 'keydown' && !layer.contains(doc.activeElement)) focusAction();
  };
  for (const type of ['keydown', 'keyup', 'keypress'] as const) win.addEventListener(type, onKey, true);

  let paintedPanel: { x: number; y: number; w: number; h: number } | null = null;

  const paintRotate = (l: StageLayout): void => {
    // art px on whole device pixels, as large as shows the whole plaque
    const dev = Math.max(1, Math.floor(Math.min((l.viewW * l.dpr) / ROTATE_MIN_COLS, (l.viewH * l.dpr) / ROTATE_MIN_ROWS)));
    const k = dev / l.dpr;
    const cols = Math.max(1, Math.ceil(l.viewW / k));
    const rows = Math.max(1, Math.ceil(l.viewH / k));
    const key = `${cols}x${rows}`;
    let panel = paintedPanel;
    if (key !== painted || !panel) {
      const made = rotateArt(cols, rows);
      panel = made.panel;
      paintedPanel = panel;
      painted = key;
      art.width = cols;
      art.height = rows;
      const g = art.getContext('2d', { alpha: false });
      if (g) putBuffer(g, made.buf);
    }
    Object.assign(art.style, { width: `${cols * k}px`, height: `${rows * k}px` });
    Object.assign(words.style, { left: `${panel.x * k}px`, top: `${panel.y * k}px`, width: `${panel.w}px`, height: `${panel.h}px`, transform: `scale(${k})` });
  };

  const update = (): void => {
    const l = stage.layout;
    const fullscreen = isFullscreen();
    const offer = canFullscreen() && !isInstalled();

    // the rotate layer
    const advised = rotateAdvised(l) && isHandheld();
    if (!advised) dismissed = false;
    const show = advised && !dismissed;
    if (show) {
      try {
        paintRotate(l);
      } catch (error) {
        onError?.(error);
      }
      goFullscreen.style.display = offer && !fullscreen ? '' : 'none';
      hint.style.display = !offer && isIos() && !isInstalled() ? '' : 'none';
    }
    if (show !== rotating) {
      rotating = show;
      layer.style.display = show ? 'block' : 'none';
      doc.documentElement.dataset.rotate = show ? 'true' : 'false';
      stage.hold('rotate', show);
      setModal(show);
    } else if (show && !layer.contains(doc.activeElement)) {
      // the focused action went away (Fullscreen is no longer offered): stay in the dialog
      focusAction();
    }

    // the fullscreen toggle: the window's top right corner, if its whole touch target is clear of game and frame
    const mDev = Math.max(1, Math.round((GLYPH_PX * l.dpr) / 15));
    const glyph = (15 * mDev) / l.dpr;
    const target = !show && hasTouch() && (fullscreen || offer) ? cornerTarget(l, Math.max(TOUCH_PX, glyph), glyph) : null;
    const offered = target !== null;
    if (target) {
      drawGlyph(fullscreen);
      Object.assign(fsCanvas.style, { width: `${glyph}px`, height: `${glyph}px` });
      Object.assign(fsButton.style, { left: `${target.x}px`, top: `${target.y}px`, width: `${target.size}px`, height: `${target.size}px` });
    }
    if (offered !== fullscreenOffered) {
      fullscreenOffered = offered;
      fsButton.style.display = offered ? 'flex' : 'none';
    }
  };

  dismiss.addEventListener('click', () => {
    dismissed = true;
    update();
  });

  const offResize = stage.onResize(update);
  const onFullscreenChange = (): void => {
    // some browsers report the new window size only after this event
    stage.resize();
    update();
  };
  const onGesture = (event: Event): void => event.preventDefault();
  doc.addEventListener('fullscreenchange', onFullscreenChange);
  doc.addEventListener('webkitfullscreenchange', onFullscreenChange);
  // Safari's own pinch gesture events (not part of touch-action on older versions)
  doc.addEventListener('gesturestart', onGesture);
  update();

  return {
    get rotating() {
      return rotating;
    },
    get fullscreenOffered() {
      return fullscreenOffered;
    },
    destroy() {
      offResize();
      doc.removeEventListener('fullscreenchange', onFullscreenChange);
      doc.removeEventListener('webkitfullscreenchange', onFullscreenChange);
      doc.removeEventListener('gesturestart', onGesture);
      for (const type of ['keydown', 'keyup', 'keypress'] as const) win.removeEventListener(type, onKey, true);
      if (rotating) {
        stage.hold('rotate', false);
        setModal(false);
      }
      delete doc.documentElement.dataset.rotate;
      layer.remove();
      fsButton.remove();
    },
  };
}
