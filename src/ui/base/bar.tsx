import type { CSSProperties } from 'preact';
import { clamp } from '../../core/math';

export interface BarProps {
  value: number;
  max: number;
  /** Colour scheme. */
  kind?: 'hp' | 'essence' | 'stress' | 'xp' | 'light' | 'atb';
  /** Text over the bar; `true` = "value/max". */
  label?: string | boolean;
  /** Draw a tick every `segment` units of value (HP pips, stress 100 threshold with segment 100). */
  segment?: number;
  /** A thin marker at this value (resolve threshold, light band edge). */
  marker?: number;
  size?: 'thin' | 'normal' | 'tall';
  /** Width in pixels; default: stretch. */
  width?: number;
  /** Override the fill colour (body-part state colours); the bar then stays flat instead of using the skin's strip. */
  color?: string;
  title?: string;
  testid?: string;
  class?: string;
}

/** A hard-edged pixel meter: HP, essence, stress, XP, light, ATB. */
export function Bar({ value, max, kind = 'hp', label, segment, marker, size = 'normal', width, color, title, testid, class: cls }: BarProps) {
  const safeMax = max > 0 ? max : 1;
  const pct = clamp((value / safeMax) * 100, 0, 100);
  const style: Record<string, string> = { '--bar-pct': `${pct}%` };
  if (width !== undefined) style['width'] = `${width}px`;
  if (color) style['--bar-fill'] = color;
  // ticks are positioned in pixels, so they need a known width
  const segmented = segment !== undefined && segment > 0 && width !== undefined;
  if (segmented) style['--bar-seg'] = `${Math.max(2, Math.round(((width - 2) * segment) / safeMax))}px`;
  const classes = ['ds-bar', `ds-bar--${kind}`, size !== 'normal' ? `ds-bar--${size}` : '', segmented ? 'ds-bar--segmented' : '', color ? 'ds-bar--flat' : '', cls ?? '']
    .filter(Boolean)
    .join(' ');
  const text = label === true ? `${Math.round(value)}/${Math.round(max)}` : label || '';
  return (
    <div
      class={classes}
      style={style as CSSProperties}
      title={title}
      role="meter"
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={max}
      data-testid={testid}
      data-value={value}
      data-max={max}
    >
      <div class="ds-bar__back" />
      <div class="ds-bar__fill" />
      {marker !== undefined && <div class="ds-bar__marker" style={{ left: `${clamp((marker / safeMax) * 100, 0, 100)}%` }} />}
      {text && <div class="ds-bar__label">{text}</div>}
    </div>
  );
}
