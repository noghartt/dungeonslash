/**
 * Glossary terms in UI text (ADR 0034). `<RichText text="Raised by {t:attr_agi}." />` renders glossary markup:
 * every `{t:id}` / `{t:id|label}` becomes a `<Term>`, a highlighted word whose tooltip explains it. A term's tooltip
 * is itself rich text, so its terms open the next level (nested tooltips, see `tooltip.tsx`).
 *
 * * Mouse: hover → the tip after `TERM_HOVER_MS`; it locks after `LOCK_MS` (or on Shift / a click) so the mouse can
 *   move into it and hover the terms inside.
 * * Touch: a tap opens a term's tip already locked; a tap on a term inside it opens the next level; a tap outside
 *   closes them (tooltip.tsx).
 * * Keyboard / pad: terms outside tooltips are focusable; focus shows the tip, Enter / confirm pins it. Every entry is
 *   also in the Codex (character sheet tab, Settings), where the terms of an entry lead to their entries.
 */
import { createContext } from 'preact';
import type { ComponentChildren } from 'preact';
import { useContext, useLayoutEffect, useRef } from 'preact/hooks';
import { glossaryEntry, idWords, linkTerms, parseGlossaryText } from '../../data/glossary';
import type { GlossaryEntry } from '../../data/glossary';
import { GLOSSARY_CATEGORY_LABELS } from '../../data/glossary/types';
import { clickFromTouch, focusFromTouch, isTouch } from './touch';
import { closeTipsFrom, hideTooltip, levelOfAnchor, lockTipLevel, nestedTips, showNestedTip, showTooltip, tipLevelOf, tooltip, touchTip, viewPoint } from './tooltip';
import './term.css';

/** Hover time before a term's tip opens (a pointer crossing a line of text opens nothing). */
export const TERM_HOVER_MS = 150;

/**
 * A place that answers a term's click itself (the Codex: the click opens that entry there). Hover tooltips work as
 * everywhere; a click, a tap or confirm calls this instead of pinning the tooltip.
 */
export const TermAction = createContext<((id: string) => void) | null>(null);

const warned = new Set<string>();

/** Development warning for a term id the glossary does not know (it is shown as plain text). */
function warnUnknown(id: string, source: string): void {
  if (warned.has(id)) return;
  warned.add(id);
  if (import.meta.env?.DEV) console.warn(`[glossary] unknown term "${id}" in: ${source.slice(0, 80)}`);
}

/** Glossary markup as text and terms. Props: exactly `{ text }` (the tutorial's contract). */
export function RichText({ text }: { text: string }) {
  const segments = parseGlossaryText(text, warnUnknown);
  if (segments.length === 1 && segments[0]?.kind === 'text') return <>{segments[0].text}</>;
  return <>{segments.map((s, i) => (s.kind === 'text' ? s.text : <Term key={i} id={s.id} label={s.label} />))}</>;
}

/**
 * Plain text from a sim formatter ("+5% dodge", "inflict bleed") with the stats, attributes and statuses it names
 * turned into terms (`linkTerms`). For strings that carry no markup of their own.
 */
export function LinkedText({ text }: { text: string }) {
  return <RichText text={linkTerms(text)} />;
}

/** What a term's tooltip shows: the entry's body (rich text) and its category. */
export function TermTip({ entry }: { entry: GlossaryEntry }) {
  return (
    <div class="ds-term-tip" data-testid={`term-tip-${entry.id}`}>
      <RichText text={entry.body} />
      <div class="ds-term-tip__cat ds-caps">{GLOSSARY_CATEGORY_LABELS[entry.category]}</div>
    </div>
  );
}

export interface TermProps {
  id: string;
  /** Shown instead of the entry's title. */
  label?: string;
  /** Shown instead of the label (an icon and a word, a value). */
  children?: ComponentChildren;
  class?: string;
}

/** One highlighted, hoverable word (see the file comment). An unknown id is plain text. */
export function Term({ id, label, children, class: cls }: TermProps) {
  const ref = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gesture = useRef<(() => void) | null>(null);
  const entry = glossaryEntry(id);
  const action = useContext(TermAction);

  useLayoutEffect(() => {
    // focusable in the page, not inside a tooltip box (the pointer and taps reach those)
    if (ref.current) ref.current.tabIndex = ref.current.closest('.ds-tooltip-layer') ? -1 : 0;
    return () => {
      if (timer.current !== null) clearTimeout(timer.current);
      gesture.current?.();
      const el = ref.current;
      if (el && tooltip.peek()?.owner === el) hideTooltip();
    };
  }, []);

  if (!entry) {
    warnUnknown(id, label ?? id);
    return <>{children ?? label ?? idWords(id)}</>;
  }

  const cancel = (): void => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  };
  /** Open this term's tip at its level (0 outside tooltips, parent + 1 inside one). */
  const open = (opts: { lock?: boolean; touch?: { x: number; y: number } } = {}): void => {
    const el = ref.current;
    if (!el || !el.isConnected) return;
    const parent = tipLevelOf(el);
    const content = <TermTip entry={entry} />;
    if (parent < 0) {
      showTooltip(el, content, entry.title, el, opts.touch ? { touch: opts.touch } : {});
      if (opts.lock) lockTipLevel(0);
    } else {
      showNestedTip(parent + 1, el, entry.id, content, entry.title, { ...(opts.touch ? { touch: opts.touch } : {}), ...(opts.lock ? { locked: true } : {}) });
    }
  };
  const later = (): void => {
    cancel();
    timer.current = setTimeout(() => {
      timer.current = null;
      open();
    }, TERM_HOVER_MS);
  };
  const isOpen = (): boolean => {
    const el = ref.current;
    return !!el && (tooltip.peek()?.owner === el || levelOfAnchor(el) > 0);
  };

  // read the signals so the open term is drawn lit
  const openNow = !!ref.current && (tooltip.value?.owner === ref.current || nestedTips.value.some((n) => n.el === ref.current));

  return (
    <span
      ref={ref}
      class={`ds-term ${openNow ? 'ds-term--open' : ''} ${cls ?? ''}`}
      data-term={entry.id}
      data-testid={`term-${entry.id}`}
      role="button"
      onPointerEnter={(e) => {
        if (!isTouch(e)) later();
      }}
      onPointerLeave={(e) => {
        if (isTouch(e)) return;
        cancel();
        const el = ref.current;
        if (!el) return;
        const level = levelOfAnchor(el);
        if (level > 0) {
          if (!nestedTips.peek()[level - 1]?.locked) closeTipsFrom(level);
        } else hideTooltip(el);
      }}
      onPointerDown={(e) => {
        const el = ref.current;
        // a finger on a term in the page: tap toggles its tip (locked: its terms can be tapped); inside a box the click does it
        if (el && isTouch(e) && tipLevelOf(el) < 0 && !action) gesture.current = touchTip(e, el, (at) => open({ touch: at, lock: true }), 'tap');
      }}
      onClick={(e) => {
        e.stopPropagation();
        const el = ref.current;
        if (!el) return;
        cancel();
        if (action && tipLevelOf(el) < 0) {
          gesture.current?.();
          closeTipsFrom(0);
          action(entry.id);
          return;
        }
        if (clickFromTouch(e)) {
          if (tipLevelOf(el) < 0) return; // the touch gesture above answered it
          const level = levelOfAnchor(el);
          if (level > 0) closeTipsFrom(level);
          else open({ touch: viewPoint(e.clientX, e.clientY), lock: true });
          return;
        }
        // mouse, keyboard, pad confirm: open now and pin
        if (isOpen() && tooltip.peek()?.owner === el) lockTipLevel(0);
        else if (isOpen()) lockTipLevel(levelOfAnchor(el));
        else open({ lock: true });
      }}
      onKeyDown={(e) => {
        // widget-local: Enter / Space on a focused term pins it, like a click
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          ref.current?.click();
        }
      }}
      onFocus={() => {
        if (!focusFromTouch() && ref.current && tipLevelOf(ref.current) < 0) later();
      }}
      onBlur={() => {
        cancel();
        if (ref.current && tooltip.peek()?.owner === ref.current) hideTooltip(ref.current);
      }}
    >
      {children ?? label ?? entry.title}
    </span>
  );
}
