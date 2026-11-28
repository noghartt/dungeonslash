import type { CSSProperties, ComponentChildren } from 'preact';

export interface PanelProps {
  /** Heading in the title bar; omit for a bare frame. */
  title?: ComponentChildren;
  /** Right side of the title bar (close button, counters). */
  actions?: ComponentChildren;
  /** `dark`: recessed · `blood`: danger / death · `plain`: thin frame without studs (nested boxes). */
  variant?: 'default' | 'dark' | 'blood' | 'plain';
  class?: string;
  style?: CSSProperties;
  testid?: string;
  children?: ComponentChildren;
}

/** The framed box every window, card and plate is built from. */
export function Panel({ title, actions, variant = 'default', class: cls, style, testid, children }: PanelProps) {
  const classes = ['ds-panel', variant !== 'default' ? `ds-panel--${variant}` : '', cls ?? ''].filter(Boolean).join(' ');
  return (
    <section class={classes} style={style} data-testid={testid}>
      {(title !== undefined || actions !== undefined) && (
        <header class="ds-panel__title">
          <span>{title}</span>
          {actions !== undefined && <span class="ds-row">{actions}</span>}
        </header>
      )}
      <div class="ds-panel__body">{children}</div>
    </section>
  );
}
