import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { composing, isAction } from '../../app/input/bindings';
import { uiSound } from '../../app/ui-sound';
import { Button } from './button';
import { hintSuffix } from './key-hint';
import { ModalStack, backOutcome, cycleIndex } from './modal-stack';
import { Panel } from './panel';

export interface ModalProps {
  open: boolean;
  title?: ComponentChildren;
  /** Called by the close button, Escape and a click on the backdrop. Omit for a modal that must be answered. */
  onClose?: () => void;
  /** Buttons at the bottom right. */
  footer?: ComponentChildren;
  /** `data-testid` of the window; the close button is `<testid>-close`, the backdrop `<testid>-backdrop`. Required. */
  testid: string;
  /** Width of the window in pixels. */
  width?: number;
  variant?: 'default' | 'blood';
  children?: ComponentChildren;
}

// --- the modal stack -------------------------------------------------------------------------------------------
// Only the top-most open window owns Back and the focus: one press closes one window (a window that must be
// answered swallows it), Tab / Shift+Tab cycle inside it, and when it closes the focus goes back to what opened it.

interface StackEntry {
  win: HTMLElement | null;
  close: () => (() => void) | undefined;
  opener: HTMLElement | null;
}

const stack = new ModalStack<StackEntry>();
let listening = false;

const TABBABLE = 'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])';

function tabbables(win: HTMLElement): HTMLElement[] {
  return [...win.querySelectorAll<HTMLElement>(TABBABLE)].filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && el.getAttribute('aria-disabled') !== 'true';
  });
}

/** The top window's key handling (one document listener for all windows). Exported for tests. */
export function onModalKey(event: KeyboardEvent): void {
  const top = stack.top();
  if (!top || event.defaultPrevented) return;
  if (event.key === 'Tab' && !composing(event) && top.win) {
    const list = tabbables(top.win);
    event.preventDefault();
    list[cycleIndex(list.indexOf(document.activeElement as HTMLElement), list.length, event.shiftKey)]?.focus();
    return;
  }
  if (!isAction(event, 'back')) return;
  // the top window answers Back; one that must be answered swallows it (nothing behind it may close)
  const close = top.close();
  const outcome = backOutcome({ closable: !!close });
  if (outcome === 'pass') return;
  // closed or swallowed, the press is used up: no other handler and no native activation (Back on Enter must not
  // also click the focused button)
  event.stopPropagation();
  event.preventDefault();
  if (outcome !== 'close' || !close) return;
  uiSound('close');
  close();
}

/** The open windows, bottom first (tests, tools). */
export function modalDepth(): number {
  return stack.size;
}

/** A window over a dimmed screen: container contents, confirmations, new game. */
export function Modal({ open, title, onClose, footer, testid, width, variant = 'default', children }: ModalProps) {
  const windowRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  // the latest onClose without re-running the effect (and stealing focus) on every render of the parent
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    uiSound('open');
    if (!listening) {
      listening = true;
      document.addEventListener('keydown', onModalKey);
    }
    // where the focus was: it goes back there when this window closes as the top one
    const opener = document.activeElement as HTMLElement | null;
    const body = windowRef.current;
    const entry: StackEntry = { win: body, close: () => onCloseRef.current, opener: opener && opener !== document.body ? opener : null };
    const seq = stack.push(entry);
    // the pad's focus navigation takes the window with the highest number as its layer
    if (backdropRef.current) backdropRef.current.dataset['modalSeq'] = String(seq);
    // move focus into the window so keyboard users are not stranded behind it: a field first, else a button
    const first = body?.querySelector<HTMLElement>('input, select, textarea') ?? body?.querySelector<HTMLElement>('.ds-modal__body button, .ds-modal__footer button, button');
    first?.focus();
    return () => {
      if (!stack.remove(seq).wasTop) return;
      const now = document.activeElement;
      const back = entry.opener;
      if (back && back.isConnected && (!now || now === document.body || !now.isConnected || body?.contains(now))) back.focus({ preventScroll: true });
    };
  }, [open]);

  if (!open) return null;
  return (
    <div
      ref={backdropRef}
      class="ds-modal"
      role="dialog"
      aria-modal="true"
      data-testid={`${testid}-backdrop`}
      onPointerDown={(event) => {
        if (event.target === event.currentTarget && onClose) {
          uiSound('close');
          onClose();
        }
      }}
    >
      <div ref={windowRef} class="ds-modal__window" style={width ? { width: `${width}px` } : undefined}>
        <Panel
          title={title}
          variant={variant}
          testid={testid}
          actions={
            onClose ? (
              <Button testid={`${testid}-close`} size="small" variant="ghost" sound="close" onClick={onClose} title={`Close${hintSuffix('back')}`}>
                x
              </Button>
            ) : undefined
          }
        >
          <div class="ds-modal__body ds-scroll">{children}</div>
          {footer !== undefined && <div class="ds-modal__footer">{footer}</div>}
        </Panel>
      </div>
    </div>
  );
}
