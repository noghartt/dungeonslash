import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { audio } from '../../app/audio-port';
import { Button } from './button';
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
    audio.sfx('ui_open');
    const onKey = (event: KeyboardEvent): void => {
      const close = onCloseRef.current;
      if (event.key === 'Escape' && close) {
        event.stopPropagation();
        audio.sfx('ui_close');
        close();
      }
    };
    document.addEventListener('keydown', onKey);
    // move focus into the window so keyboard users are not stranded behind it: a field first, else a button
    const body = windowRef.current;
    const first = body?.querySelector<HTMLElement>('input, select, textarea') ?? body?.querySelector<HTMLElement>('.ds-modal__body button, .ds-modal__footer button, button');
    first?.focus();
    return () => document.removeEventListener('keydown', onKey);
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
          audio.sfx('ui_close');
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
              <Button testid={`${testid}-close`} size="small" variant="ghost" sfx="ui_close" onClick={onClose} title="Close (Esc)">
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
