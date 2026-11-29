import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { isAction } from '../../app/input/bindings';
import { uiSound } from '../../app/ui-sound';
import { Button } from './button';
import { hintSuffix } from './key-hint';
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

/** A window over a dimmed screen: container contents, confirmations, new game. */
export function Modal({ open, title, onClose, footer, testid, width, variant = 'default', children }: ModalProps) {
  const windowRef = useRef<HTMLDivElement>(null);
  // the latest onClose without re-running the effect (and stealing focus) on every render of the parent
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    uiSound('open');
    const onKey = (event: KeyboardEvent): void => {
      const close = onCloseRef.current;
      if (close && isAction(event, 'back')) {
        event.stopPropagation();
        uiSound('close');
        close();
      }
    };
    document.addEventListener('keydown', onKey);
    // where the focus was: it goes back there when the window closes (keyboard and pad players are not dropped
    // onto the page body)
    const before = document.activeElement as HTMLElement | null;
    // move focus into the window so keyboard users are not stranded behind it: a field first, else a button
    const body = windowRef.current;
    const first = body?.querySelector<HTMLElement>('input, select, textarea') ?? body?.querySelector<HTMLElement>('.ds-modal__body button, .ds-modal__footer button, button');
    first?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      const now = document.activeElement;
      if (before && before !== document.body && before.isConnected && (!now || now === document.body || !now.isConnected || body?.contains(now))) before.focus({ preventScroll: true });
    };
  }, [open]);

  if (!open) return null;
  return (
    <div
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
