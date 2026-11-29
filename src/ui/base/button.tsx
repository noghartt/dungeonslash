import type { CSSProperties, ComponentChildren } from 'preact';
import { uiSound } from '../../app/ui-sound';
import type { UiSound } from '../../app/ui-sound';
import { isTouch } from './touch';

export interface ButtonProps {
  /** Stable id for tests and tools (`data-testid`). Required: every interactive element has one. */
  testid: string;
  onClick?: (event: MouseEvent) => void;
  disabled?: boolean;
  /** `primary`: the main action · `danger`: destructive (discard, desecrate) · `ghost`: no frame. */
  variant?: 'default' | 'primary' | 'danger' | 'ghost';
  size?: 'small' | 'normal' | 'large';
  /** Full width of its container. */
  block?: boolean;
  /** Toggled / chosen state (origin picker, speed buttons). */
  selected?: boolean;
  /** Native tooltip; for rich ones wrap the button in `<Tooltip>`. */
  title?: string;
  /** Sound on click (default 'click'; 'close' for back / cancel, 'purchase', 'sell'…); null = silent. */
  sound?: UiSound | null;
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
  sound = 'click',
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
        if (sound) uiSound(sound);
        onClick?.(event);
      }}
      onPointerEnter={(event) => {
        // a finger has no hover: the press itself clicks
        if (!disabled && !isTouch(event)) uiSound('hover');
      }}
    >
      {children}
    </button>
  );
}
