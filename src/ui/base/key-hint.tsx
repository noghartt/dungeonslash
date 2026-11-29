/**
 * Input hints that follow the bindings and the device (ADR 0033): `<KeyHint action>` shows the action's key
 * ("R", "Esc") — or, when a pad was used last, its pad glyph; `hintText(action)` is the same as words for titles
 * and tooltips ("Esc", "B"). Both read the live bindings, so a rebound key shows everywhere.
 */
import { bindings } from '../../app/input/bindings';
import { keyLabel, padLabel } from '../../app/input/actions';
import type { ActionId, PadInput } from '../../app/input/actions';
import { modality } from '../../app/input/modality';
import { Icon } from './icon';
import { padGlyph } from './pad-glyph';

/** The action's first key (or pad button in pad modality) as words; '' when unbound. */
export function hintText(action: ActionId, pad = modality.value === 'pad'): string {
  const r = bindings.value;
  if (pad) {
    const p = r.gamepad[action][0];
    if (p) return padLabel(p);
  }
  const k = r.keyboard[action][0];
  return k ? keyLabel(k) : '';
}

/** " (Esc)" for a title, or '' when the action has no binding to show. */
export function hintSuffix(action: ActionId): string {
  const t = hintText(action);
  return t ? ` (${t})` : '';
}

export interface KeyHintProps {
  action: ActionId;
  class?: string;
  /** Shown when the action has no binding on the device in use (default nothing). */
  fallback?: string;
}

export function KeyHint({ action, class: cls, fallback }: KeyHintProps) {
  const r = bindings.value;
  if (modality.value === 'pad') {
    const p = r.gamepad[action][0] as PadInput | undefined;
    if (p) return <Icon source={padGlyph(p)} class={`ds-keyhint ds-keyhint--pad ${cls ?? ''}`} title={padLabel(p)} />;
  }
  const k = r.keyboard[action][0];
  if (!k) return fallback ? <span class={`ds-keyhint ${cls ?? ''}`}>{fallback}</span> : null;
  return <span class={`ds-keyhint ${cls ?? ''}`}>{keyLabel(k)}</span>;
}
