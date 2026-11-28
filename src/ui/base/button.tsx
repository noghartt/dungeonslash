import type { CSSProperties, ComponentChildren } from 'preact';
import { audio } from '../../app/audio-port';
import type { SfxId } from '../../data/ids';

export interface ButtonProps {
  /** Stable id for tests and tools (`data-testid`). Required: every interactive element has one. */
  testid: string;
  onClick?: (event: MouseEvent) => void;
  disabled?: boolean;
  variant?: 'default' | 'primary' | 'ghost';
  size?: 'small' | 'normal' | 'large';
  /** Full width of its container. */
  block?: boolean;
  /** Toggled / chosen state (origin picker, speed buttons). */
  selected?: boolean;
  /** Native tooltip; for rich ones wrap the button in `<Tooltip>`. */
  title?: string;
  /** Sound on click (default `ui_click`); null = silent. */
  sfx?: SfxId | null;
  type?: 'button' | 'submit';
  class?: string;
  style?: CSSProperties;
  children?: ComponentChildren;
}

export function Button({
  testid,
  onClick,
  disabled = false,
  variant = 'default',
  size = 'normal',
  block = false,
  selected = false,
  title,
  sfx = 'ui_click',
  type = 'button',
  class: cls,
  style,
  children,
}: ButtonProps) {
  const classes = [
    'ds-btn',
    variant !== 'default' ? `ds-btn--${variant}` : '',
    size !== 'normal' ? `ds-btn--${size}` : '',
    block ? 'ds-btn--block' : '',
    selected ? 'ds-btn--selected' : '',
    cls ?? '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <button
      type={type}
      class={classes}
      style={style}
      title={title}
      disabled={disabled}
      aria-pressed={selected ? 'true' : undefined}
      data-testid={testid}
      onClick={(event) => {
        if (sfx) audio.sfx(sfx);
        onClick?.(event);
      }}
      onPointerEnter={() => {
        if (!disabled) audio.sfx('ui_hover', { volume: 0.5 });
      }}
    >
      {children}
    </button>
  );
}
